/**
 * QR Code Attendance Controller
 * File: backend/controllers/qrController.js
 *
 * Teachers/admins open a time-boxed QR session for one lecture. The QR payload
 * (`ATTENDIFY:<sessionId>:<token>`) and a 6-digit manual code are derived from a
 * per-session secret and the current time window, so they rotate every
 * `rotateSeconds` and screenshots stop working quickly. Students check in and
 * a Present attendance record is created for that lecture.
 */
const crypto = require("crypto");
const QrSession = require("../models/QrSession");
const Attendance = require("../models/Attendance");
const Student = require("../models/Student");
const AcademicSession = require("../models/AcademicSession");
const ClassSection = require("../models/ClassSection");
const Subject = require("../models/Subject");
const TeacherAssignment = require("../models/TeacherAssignment");
const TimetableSlot = require("../models/TimetableSlot");
const { findActiveSubstitution } = require("../utils/substitution");
const { logBestEffortAuditEvent } = require("../utils/auditLogger");
const { isValidObjectId, isValidDateFormat } = require("../utils/validators");

const PAYLOAD_PREFIX = "ATTENDIFY";
const DEFAULT_ROTATE_SECONDS = 20;
const DEFAULT_DURATION_MINUTES = 10;
const MIN_DURATION_MINUTES = 2;
const MAX_DURATION_MINUTES = 60;

// ---------------------------------------------------------------------
// Token helpers
// ---------------------------------------------------------------------
function windowIndex(rotateSeconds, nowMs = Date.now()) {
  return Math.floor(nowMs / 1000 / rotateSeconds);
}

function computeToken(secret, win) {
  return crypto.createHmac("sha256", secret).update(`token:${win}`).digest("hex").slice(0, 16);
}

function computeManualCode(secret, win) {
  const digest = crypto.createHmac("sha256", secret).update(`manual:${win}`).digest();
  return String(digest.readUInt32BE(0) % 1000000).padStart(6, "0");
}

function safeEqual(a, b) {
  const ba = Buffer.from(String(a));
  const bb = Buffer.from(String(b));
  return ba.length === bb.length && crypto.timingSafeEqual(ba, bb);
}

/** Accept the current window and the previous one only. */
function matchesWindow(secret, rotateSeconds, value, fn) {
  const current = windowIndex(rotateSeconds);
  return [current, current - 1].some((w) => safeEqual(fn(secret, w), value));
}

// ---------------------------------------------------------------------
// Rate limiting (in-memory, per user): max 10 check-in attempts per minute
// ---------------------------------------------------------------------
const RATE_LIMIT_MAX = 10;
const RATE_LIMIT_WINDOW_MS = 60 * 1000;
const attemptLog = new Map();

function isRateLimited(userId) {
  const now = Date.now();
  const key = String(userId);
  const recent = (attemptLog.get(key) || []).filter((t) => now - t < RATE_LIMIT_WINDOW_MS);
  if (recent.length >= RATE_LIMIT_MAX) {
    attemptLog.set(key, recent);
    return true;
  }
  recent.push(now);
  attemptLog.set(key, recent);
  // Opportunistic cleanup to keep the map small
  if (attemptLog.size > 5000) {
    for (const [k, list] of attemptLog) {
      if (!list.some((t) => now - t < RATE_LIMIT_WINDOW_MS)) attemptLog.delete(k);
    }
  }
  return false;
}

/** Exposed for tests only. */
exports._resetRateLimit = () => attemptLog.clear();

// ---------------------------------------------------------------------
// Shared helpers
// ---------------------------------------------------------------------
function isAdmin(req) {
  return req.user?.role === "admin";
}

function isOwnerOrAdmin(req, session) {
  return isAdmin(req) || String(session.teacherId?._id || session.teacherId) === String(req.user?.userId);
}

/** Marks a session Expired if its lifetime has passed. Returns the (possibly updated) session. */
async function refreshExpiry(session) {
  if (session && session.status === "Active" && new Date(session.expiresAt).getTime() <= Date.now()) {
    await QrSession.updateOne({ _id: session._id, status: "Active" }, { $set: { status: "Expired" } });
    session.status = "Expired";
  }
  return session;
}

async function expireStaleSessions(filter = {}) {
  await QrSession.updateMany(
    { ...filter, status: "Active", expiresAt: { $lte: new Date() } },
    { $set: { status: "Expired" } }
  );
}

async function isTeacherAssigned(teacherId, academicSessionId, classSectionId, subjectId) {
  const assignment = await TeacherAssignment.findOne({
    teacherId,
    classSectionId,
    subjectId,
    academicSessionId,
    status: "Active",
  }).select("_id");
  if (assignment) return true;
  const slot = await TimetableSlot.findOne({
    teacherId,
    classSectionId,
    subjectId,
    academicSessionId,
    status: "Active",
  }).select("_id");
  return !!slot;
}

function serializeSession(s) {
  const obj = typeof s.toObject === "function" ? s.toObject() : s;
  const cls = obj.classSectionId && obj.classSectionId.name !== undefined ? obj.classSectionId : null;
  const sub = obj.subjectId && obj.subjectId.code !== undefined ? obj.subjectId : null;
  const teacher = obj.teacherId && obj.teacherId.name !== undefined ? obj.teacherId : null;
  return {
    _id: obj._id,
    teacherId: teacher ? teacher._id : obj.teacherId,
    teacherName: teacher ? teacher.name : undefined,
    academicSessionId: obj.academicSessionId?._id || obj.academicSessionId,
    classSectionId: cls ? cls._id : obj.classSectionId,
    classSection: cls ? { _id: cls._id, name: cls.name } : null,
    subjectId: sub ? sub._id : obj.subjectId,
    subject: sub ? { _id: sub._id, code: sub.code, name: sub.name } : null,
    date: obj.date,
    periodNumber: obj.periodNumber,
    rotateSeconds: obj.rotateSeconds,
    expiresAt: obj.expiresAt,
    status: obj.status,
    closedAt: obj.closedAt,
    markedAbsentCount: obj.markedAbsentCount || 0,
    checkInCount: obj.checkInCount || 0,
    createdAt: obj.createdAt,
  };
}

const POPULATE = [
  { path: "classSectionId", select: "name" },
  { path: "subjectId", select: "code name" },
  { path: "teacherId", select: "name" },
];

async function loadOwnedSession(req, res, { withSecret = false } = {}) {
  const { id } = req.params;
  if (!isValidObjectId(id)) {
    res.status(400).json({ message: "Invalid QR session id." });
    return null;
  }
  let query = QrSession.findById(id);
  if (withSecret) query = query.select("+secret");
  const session = await query;
  if (!session) {
    res.status(404).json({ message: "QR session not found." });
    return null;
  }
  if (!isOwnerOrAdmin(req, session)) {
    res.status(403).json({ message: "Forbidden. You can only manage QR sessions you started." });
    return null;
  }
  await refreshExpiry(session);
  return session;
}

// =====================================================================
// POST /api/qr/sessions
// =====================================================================
exports.createSession = async (req, res) => {
  try {
    const { academicSessionId, classSectionId, subjectId, date, periodNumber } = req.body || {};
    let { durationMinutes } = req.body || {};

    if (!academicSessionId || !classSectionId || !subjectId || !date || periodNumber === undefined || periodNumber === null) {
      return res.status(400).json({
        message: "academicSessionId, classSectionId, subjectId, date and periodNumber are required.",
      });
    }
    for (const [key, val] of Object.entries({ academicSessionId, classSectionId, subjectId })) {
      if (!isValidObjectId(val)) return res.status(400).json({ message: `Invalid ${key} format.` });
    }
    if (!isValidDateFormat(date)) {
      return res.status(400).json({ message: "Invalid date format. Expected YYYY-MM-DD." });
    }
    const numericPeriod = Number(periodNumber);
    if (!Number.isInteger(numericPeriod) || numericPeriod < 1 || numericPeriod > 24) {
      return res.status(400).json({ message: "periodNumber must be a positive integer." });
    }
    durationMinutes = durationMinutes === undefined || durationMinutes === null || durationMinutes === ""
      ? DEFAULT_DURATION_MINUTES
      : Number(durationMinutes);
    if (!Number.isFinite(durationMinutes) || durationMinutes < MIN_DURATION_MINUTES || durationMinutes > MAX_DURATION_MINUTES) {
      return res.status(400).json({
        message: `durationMinutes must be between ${MIN_DURATION_MINUTES} and ${MAX_DURATION_MINUTES}.`,
      });
    }

    const [acadSession, classSection, subject] = await Promise.all([
      AcademicSession.findById(academicSessionId).select("_id name"),
      ClassSection.findById(classSectionId).select("_id name status"),
      Subject.findById(subjectId).select("_id code name status"),
    ]);
    if (!acadSession) return res.status(404).json({ message: "Academic session not found." });
    if (!classSection || classSection.status === "Archived") {
      return res.status(404).json({ message: "Class section not found or is archived." });
    }
    if (!subject || subject.status === "Inactive") {
      return res.status(404).json({ message: "Subject not found or is inactive." });
    }

    if (req.user.role === "teacher") {
      const assigned =
        (await isTeacherAssigned(req.user.userId, academicSessionId, classSectionId, subjectId)) ||
        Boolean(
          await findActiveSubstitution({
            teacherId: req.user.userId,
            classSectionId,
            subjectId,
            date,
            periodNumber: numericPeriod,
          })
        );
      if (!assigned) {
        return res.status(403).json({
          message: "Forbidden. You are not actively assigned to teach this class section and subject.",
        });
      }
    }

    const lectureFilter = { classSectionId, subjectId, date, periodNumber: numericPeriod };
    await expireStaleSessions(lectureFilter);

    const existing = await QrSession.findOne({ ...lectureFilter, status: "Active" }).populate(POPULATE);
    if (existing) {
      if (!isOwnerOrAdmin(req, existing)) {
        return res.status(409).json({
          message: "Another instructor already has an active QR session for this lecture.",
        });
      }
      return res.status(200).json({ message: "An active QR session already exists for this lecture.", resumed: true, session: serializeSession(existing) });
    }

    let created;
    try {
      created = await QrSession.create({
        teacherId: req.user.userId,
        academicSessionId,
        classSectionId,
        subjectId,
        date,
        periodNumber: numericPeriod,
        secret: crypto.randomBytes(32).toString("hex"),
        rotateSeconds: DEFAULT_ROTATE_SECONDS,
        expiresAt: new Date(Date.now() + durationMinutes * 60 * 1000),
        status: "Active",
      });
    } catch (err) {
      if (err && err.code === 11000) {
        const race = await QrSession.findOne({ ...lectureFilter, status: "Active" }).populate(POPULATE);
        if (race) {
          return res.status(200).json({ message: "An active QR session already exists for this lecture.", resumed: true, session: serializeSession(race) });
        }
      }
      throw err;
    }

    await logBestEffortAuditEvent({
      actorUserId: req.user.userId,
      actorRole: req.user.role,
      action: "QR_SESSION_START",
      entityType: "QrSession",
      entityId: created._id,
      metadata: {
        classSectionId,
        subjectId,
        date,
        periodNumber: numericPeriod,
        durationMinutes,
        expiresAt: created.expiresAt.toISOString(),
      },
    });

    const populated = await QrSession.findById(created._id).populate(POPULATE);
    return res.status(201).json({ message: "QR session started.", resumed: false, session: serializeSession(populated) });
  } catch (error) {
    console.error("QR session create error:", error);
    return res.status(500).json({ message: "Error starting QR session.", error: error.message });
  }
};

// =====================================================================
// GET /api/qr/sessions
// =====================================================================
exports.listSessions = async (req, res) => {
  try {
    const filter = {};
    if (!isAdmin(req)) filter.teacherId = req.user.userId;
    await expireStaleSessions(filter);

    const { status } = req.query;
    if (status) {
      if (!["Active", "Closed", "Expired"].includes(status)) {
        return res.status(400).json({ message: "status must be Active, Closed or Expired." });
      }
      filter.status = status;
    }
    const limit = Math.min(Math.max(parseInt(req.query.limit, 10) || 20, 1), 100);

    const sessions = await QrSession.find(filter).sort({ createdAt: -1 }).limit(limit).populate(POPULATE);
    return res.status(200).json({ sessions: sessions.map(serializeSession) });
  } catch (error) {
    console.error("QR session list error:", error);
    return res.status(500).json({ message: "Error loading QR sessions.", error: error.message });
  }
};

// =====================================================================
// GET /api/qr/sessions/:id/token
// =====================================================================
exports.getToken = async (req, res) => {
  try {
    const session = await loadOwnedSession(req, res, { withSecret: true });
    if (!session) return;

    const base = {
      sessionId: session._id,
      rotateSeconds: session.rotateSeconds,
      expiresAt: session.expiresAt,
      status: session.status,
      checkInCount: session.checkInCount || 0,
      serverTime: new Date().toISOString(),
    };
    if (session.status !== "Active") {
      return res.status(200).json({ ...base, payload: null, manualCode: null, secondsRemaining: 0 });
    }

    const nowMs = Date.now();
    const win = windowIndex(session.rotateSeconds, nowMs);
    const windowEndMs = (win + 1) * session.rotateSeconds * 1000;
    const token = computeToken(session.secret, win);
    return res.status(200).json({
      ...base,
      payload: `${PAYLOAD_PREFIX}:${session._id}:${token}`,
      manualCode: computeManualCode(session.secret, win),
      secondsRemaining: Math.max(0, Math.round((windowEndMs - nowMs) / 100) / 10),
      sessionSecondsRemaining: Math.max(0, Math.floor((new Date(session.expiresAt).getTime() - nowMs) / 1000)),
    });
  } catch (error) {
    console.error("QR token error:", error);
    return res.status(500).json({ message: "Error generating QR token.", error: error.message });
  }
};

// =====================================================================
// GET /api/qr/sessions/:id
// =====================================================================
exports.getSessionDetails = async (req, res) => {
  try {
    const session = await loadOwnedSession(req, res);
    if (!session) return;
    await session.populate(POPULATE);

    const students = await Student.find({ classSectionId: session.classSectionId._id, status: "Active" })
      .select("_id name rollNo email")
      .sort({ rollNo: 1 })
      .lean();
    const attendance = await Attendance.find({
      studentId: { $in: students.map((s) => s._id) },
      date: session.date,
      subjectId: session.subjectId._id,
      periodNumber: session.periodNumber,
    })
      .select("studentId status remarks createdAt")
      .lean();

    const attMap = new Map(attendance.map((a) => [String(a.studentId), a]));
    const checkInMap = new Map((session.checkIns || []).map((c) => [String(c.studentId), c]));

    const roster = students.map((st) => {
      const ci = checkInMap.get(String(st._id));
      const att = attMap.get(String(st._id));
      return {
        studentId: st._id,
        name: st.name,
        rollNo: st.rollNo,
        email: st.email,
        checkedIn: !!ci,
        checkedInAt: ci ? ci.at : null,
        method: ci ? ci.method : null,
        attendanceStatus: att ? att.status : null,
      };
    });

    roster.sort((a, b) => {
      if (a.checkedIn !== b.checkedIn) return a.checkedIn ? -1 : 1;
      if (a.checkedIn) return new Date(b.checkedInAt) - new Date(a.checkedInAt);
      return String(a.rollNo).localeCompare(String(b.rollNo), undefined, { numeric: true });
    });

    const checkedInCount = roster.filter((r) => r.checkedIn).length;
    return res.status(200).json({
      session: serializeSession(session),
      roster,
      stats: {
        enrolled: roster.length,
        checkedIn: checkedInCount,
        markedOther: roster.filter((r) => !r.checkedIn && r.attendanceStatus).length,
        waiting: roster.filter((r) => !r.checkedIn && !r.attendanceStatus).length,
      },
    });
  } catch (error) {
    console.error("QR session details error:", error);
    return res.status(500).json({ message: "Error loading QR session.", error: error.message });
  }
};

// =====================================================================
// POST /api/qr/sessions/:id/close
// =====================================================================
exports.closeSession = async (req, res) => {
  try {
    const session = await loadOwnedSession(req, res);
    if (!session) return;
    const markAbsent = req.body?.markAbsent === true || req.body?.markAbsent === "true";

    if (session.status === "Closed") {
      return res.status(409).json({ message: "This QR session is already closed." });
    }

    let markedAbsentCount = 0;
    if (markAbsent) {
      const students = await Student.find({ classSectionId: session.classSectionId, status: "Active" }).select("_id").lean();
      const existing = await Attendance.find({
        studentId: { $in: students.map((s) => s._id) },
        date: session.date,
        subjectId: session.subjectId,
        periodNumber: session.periodNumber,
      })
        .select("studentId")
        .lean();
      const hasRecord = new Set(existing.map((a) => String(a.studentId)));
      const docs = students
        .filter((s) => !hasRecord.has(String(s._id)))
        .map((s) => ({
          studentId: s._id,
          academicSessionId: session.academicSessionId,
          classSectionId: session.classSectionId,
          subjectId: session.subjectId,
          periodNumber: session.periodNumber,
          date: session.date,
          status: "Absent",
          markedBy: req.user.userId,
          remarks: "QR session closed - not checked in",
          isLegacy: false,
        }));
      if (docs.length > 0) {
        try {
          const inserted = await Attendance.insertMany(docs, { ordered: false });
          markedAbsentCount = inserted.length;
        } catch (err) {
          // Duplicate key errors mean a record appeared concurrently; never overwrite it.
          if (err && (err.code === 11000 || Array.isArray(err.writeErrors))) {
            markedAbsentCount = err.insertedDocs?.length ?? err.result?.insertedCount ?? 0;
          } else {
            throw err;
          }
        }
      }
    }

    const wasStatus = session.status;
    session.status = "Closed";
    session.closedAt = new Date();
    session.closedBy = req.user.userId;
    session.markedAbsentCount = (session.markedAbsentCount || 0) + markedAbsentCount;
    await session.save();

    await logBestEffortAuditEvent({
      actorUserId: req.user.userId,
      actorRole: req.user.role,
      action: "QR_SESSION_CLOSE",
      entityType: "QrSession",
      entityId: session._id,
      metadata: {
        classSectionId: String(session.classSectionId),
        subjectId: String(session.subjectId),
        date: session.date,
        periodNumber: session.periodNumber,
        previousStatus: wasStatus,
        checkInCount: session.checkInCount,
        markAbsent,
        markedAbsentCount,
      },
    });

    await session.populate(POPULATE);
    return res.status(200).json({
      message: markAbsent
        ? `QR session closed. ${markedAbsentCount} student(s) marked absent.`
        : "QR session closed.",
      markedAbsentCount,
      session: serializeSession(session),
    });
  } catch (error) {
    console.error("QR session close error:", error);
    return res.status(500).json({ message: "Error closing QR session.", error: error.message });
  }
};

// =====================================================================
// POST /api/qr/checkin (student)
// =====================================================================
function parseCheckinBody(body) {
  const b = body || {};
  let { code, sessionId, manualCode } = b;
  if (code && typeof code === "object") {
    sessionId = sessionId || code.sessionId;
    manualCode = manualCode || code.manualCode;
    code = undefined;
  }
  if (typeof code === "string") {
    const trimmed = code.trim();
    if (trimmed.toUpperCase().startsWith(`${PAYLOAD_PREFIX}:`)) {
      const parts = trimmed.split(":");
      if (parts.length !== 3) return { error: true };
      return { kind: "qr", sessionId: parts[1], token: parts[2] };
    }
    const digits = trimmed.replace(/\s+/g, "");
    if (/^\d{6}$/.test(digits)) return { kind: "manual", sessionId, manualCode: digits };
    return { error: true };
  }
  if (manualCode !== undefined && manualCode !== null) {
    const digits = String(manualCode).replace(/\s+/g, "");
    if (!/^\d{6}$/.test(digits)) return { error: true };
    return { kind: "manual", sessionId, manualCode: digits };
  }
  return { error: true, missing: true };
}

function fail(res, status, errorCode, message, extra = {}) {
  return res.status(status).json({ code: errorCode, message, ...extra });
}

exports.checkIn = async (req, res) => {
  try {
    if (isRateLimited(req.user.userId)) {
      return fail(res, 429, "RATE_LIMITED", "Too many attempts. Please wait a minute and try again.");
    }

    const parsed = parseCheckinBody(req.body);
    if (parsed.error) {
      return fail(
        res,
        400,
        "INVALID_CODE",
        parsed.missing ? "A QR code or 6-digit code is required." : "That code is not a valid attendance code."
      );
    }
    if (parsed.sessionId && !isValidObjectId(parsed.sessionId)) {
      return fail(res, 400, "INVALID_CODE", "That code is not a valid attendance code.");
    }

    const student = await Student.findOne({ userId: req.user.userId }).select("_id name rollNo classSectionId status").lean();

    let session = null;
    if (parsed.sessionId) {
      session = await QrSession.findById(parsed.sessionId).select("+secret");
      if (!session) return fail(res, 400, "INVALID_CODE", "This QR code does not belong to any attendance session.");
      await refreshExpiry(session);
      if (session.status !== "Active") {
        return fail(
          res,
          410,
          "EXPIRED",
          session.status === "Closed"
            ? "This attendance session has been closed by the instructor."
            : "This attendance session has expired."
        );
      }
      const ok =
        parsed.kind === "qr"
          ? matchesWindow(session.secret, session.rotateSeconds, parsed.token, computeToken)
          : matchesWindow(session.secret, session.rotateSeconds, parsed.manualCode, computeManualCode);
      if (!ok) {
        return fail(
          res,
          400,
          "INVALID_CODE",
          parsed.kind === "qr"
            ? "This QR code is no longer valid. Scan the live code shown in class."
            : "Incorrect or outdated code. Enter the code currently shown in class."
        );
      }
    } else {
      // Manual code without a session id: resolve among Active sessions of the student's class.
      if (!student || !student.classSectionId) {
        return fail(res, 403, "NOT_ENROLLED", "Your account is not linked to an enrolled class section.");
      }
      await expireStaleSessions({ classSectionId: student.classSectionId });
      const candidates = await QrSession.find({ classSectionId: student.classSectionId, status: "Active" }).select("+secret");
      if (candidates.length === 0) {
        return fail(res, 404, "NO_ACTIVE_SESSION", "There is no active QR attendance session for your class right now.");
      }
      session = candidates.find((c) =>
        matchesWindow(c.secret, c.rotateSeconds, parsed.manualCode, computeManualCode)
      );
      if (!session) {
        return fail(res, 400, "INVALID_CODE", "Incorrect or outdated code. Enter the code currently shown in class.");
      }
    }

    // Enrollment check
    if (!student) {
      return fail(res, 403, "NOT_ENROLLED", "No student record is linked to your account.");
    }
    if (String(student.classSectionId) !== String(session.classSectionId)) {
      return fail(res, 403, "NOT_ENROLLED", "You are not enrolled in the class this QR code belongs to.");
    }
    if (student.status !== "Active") {
      return fail(res, 403, "NOT_ENROLLED", `Your enrollment status is ${student.status}; check-in is not allowed.`);
    }

    await session.populate([
      { path: "classSectionId", select: "name" },
      { path: "subjectId", select: "code name" },
    ]);
    const lecture = {
      sessionId: session._id,
      classSection: { _id: session.classSectionId._id, name: session.classSectionId.name },
      subject: { _id: session.subjectId._id, code: session.subjectId.code, name: session.subjectId.name },
      date: session.date,
      periodNumber: session.periodNumber,
    };

    const existing = await Attendance.findOne({
      studentId: student._id,
      date: session.date,
      subjectId: session.subjectId._id,
      periodNumber: session.periodNumber,
    }).select("status createdAt");
    if (existing) {
      return fail(res, 409, "ALREADY_MARKED", `Your attendance for this lecture is already recorded as ${existing.status}.`, {
        status: existing.status,
        lecture,
      });
    }

    let record;
    try {
      record = await Attendance.create({
        studentId: student._id,
        academicSessionId: session.academicSessionId,
        classSectionId: session.classSectionId._id,
        subjectId: session.subjectId._id,
        periodNumber: session.periodNumber,
        date: session.date,
        status: "Present",
        markedBy: session.teacherId,
        remarks: "QR check-in",
        isLegacy: false,
      });
    } catch (err) {
      if (err && err.code === 11000) {
        const dup = await Attendance.findOne({
          studentId: student._id,
          date: session.date,
          subjectId: session.subjectId._id,
          periodNumber: session.periodNumber,
        }).select("status");
        return fail(res, 409, "ALREADY_MARKED", `Your attendance for this lecture is already recorded as ${dup?.status || "marked"}.`, {
          status: dup?.status || null,
          lecture,
        });
      }
      throw err;
    }

    const method = parsed.kind === "qr" ? "qr" : "manual";
    const checkedInAt = record.createdAt || new Date();
    await QrSession.updateOne(
      { _id: session._id },
      {
        $inc: { checkInCount: 1 },
        $push: { checkIns: { studentId: student._id, userId: req.user.userId, method, at: checkedInAt } },
      }
    );

    await logBestEffortAuditEvent({
      actorUserId: req.user.userId,
      actorRole: req.user.role || "student",
      action: "QR_CHECKIN",
      entityType: "Attendance",
      entityId: record._id,
      metadata: {
        qrSessionId: String(session._id),
        studentId: String(student._id),
        classSectionId: String(lecture.classSection._id),
        subjectId: String(lecture.subject._id),
        date: session.date,
        periodNumber: session.periodNumber,
        method,
      },
    });

    return res.status(201).json({
      code: "CHECKED_IN",
      message: "Attendance marked Present.",
      status: "Present",
      checkedInAt,
      method,
      student: { _id: student._id, name: student.name, rollNo: student.rollNo },
      lecture,
    });
  } catch (error) {
    console.error("QR check-in error:", error);
    return res.status(500).json({ message: "Error recording check-in.", error: error.message });
  }
};

// Internal helpers exported for tests/demo data
exports._internals = { computeToken, computeManualCode, windowIndex, PAYLOAD_PREFIX };
