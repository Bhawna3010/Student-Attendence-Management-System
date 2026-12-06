/**
 * Smart timetable: substitutions, rooms and the dated schedule calendar.
 * File: backend/controllers/substitutionController.js
 */
const mongoose = require("mongoose");
const Substitution = require("../models/Substitution");
const Room = require("../models/Room");
const TimetableSlot = require("../models/TimetableSlot");
const AcademicSession = require("../models/AcademicSession");
const PeriodSlot = require("../models/PeriodSlot");
const TeacherAssignment = require("../models/TeacherAssignment");
const Attendance = require("../models/Attendance");
const User = require("../models/User");
const { logBestEffortAuditEvent } = require("../utils/auditLogger");
const { notifyUsers } = require("../utils/notify");
const { isValidObjectId, escapeRegex } = require("../utils/validators");

const { ROOM_TYPES, normalizeRoomName } = Room;

const VALID_DAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const WEEKDAY_NAMES = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const MAX_CALENDAR_DAYS = 42;

// ---------------------------------------------------------------------
// Small helpers
// ---------------------------------------------------------------------
function httpError(statusCode, message, extra = {}) {
  const err = new Error(message);
  err.statusCode = statusCode;
  err.extra = extra;
  return err;
}

function sendError(res, error, fallback) {
  const status = error.statusCode || 500;
  if (status >= 500) console.error(`[substitutions] ${fallback}:`, error);
  return res.status(status).json({
    message: status >= 500 ? fallback : error.message,
    ...(error.extra || {}),
    ...(status >= 500 ? { error: error.message } : {}),
  });
}

function isValidDateString(s) {
  if (typeof s !== "string" || !DATE_RE.test(s)) return false;
  const d = new Date(`${s}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
}

function weekdayOf(dateStr) {
  return WEEKDAY_NAMES[new Date(`${dateStr}T00:00:00Z`).getUTCDay()];
}

function addDays(dateStr, n) {
  const d = new Date(`${dateStr}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

function ymd(date) {
  return new Date(date).toISOString().slice(0, 10);
}

function localToday() {
  const now = new Date();
  const pad = (n) => String(n).padStart(2, "0");
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

function mondayOf(dateStr) {
  const dow = new Date(`${dateStr}T00:00:00Z`).getUTCDay(); // 0 = Sunday
  return addDays(dateStr, dow === 0 ? 1 : 1 - dow);
}

function formatDate(dateStr) {
  return new Date(`${dateStr}T00:00:00Z`).toLocaleDateString("en-GB", {
    weekday: "short", day: "numeric", month: "short", year: "numeric", timeZone: "UTC",
  });
}

function roomRegex(name) {
  return new RegExp(`^\\s*${escapeRegex(String(name).trim())}\\s*$`, "i");
}

function idOf(v) {
  if (!v) return null;
  return String(v._id || v);
}

async function getCurrentSession() {
  return (
    (await AcademicSession.findOne({ isCurrent: true }).lean()) ||
    (await AcademicSession.findOne({ status: "Active" }).sort({ startDate: -1 }).lean())
  );
}

async function getSessionForDate(dateStr) {
  const current = await getCurrentSession();
  if (current && ymd(current.startDate) <= dateStr && dateStr <= ymd(current.endDate)) return current;
  const day = new Date(`${dateStr}T00:00:00Z`);
  return (
    (await AcademicSession.findOne({ startDate: { $lte: day }, endDate: { $gte: day }, status: { $ne: "Archived" } }).lean()) ||
    current
  );
}

/**
 * Teachers who cannot take another lecture at (session, day, period) on `date`.
 * A teacher is busy when they have their own Active slot at that time that is
 * NOT substituted away on that date, or they already substitute elsewhere.
 * Returns Map(teacherId -> human readable reason).
 */
async function getBusyTeachers({ sessionId, dayOfWeek, periodNumber, date, ignoreSubstitutionId = null }) {
  const [ownSlots, subs] = await Promise.all([
    TimetableSlot.find({ academicSessionId: sessionId, dayOfWeek, periodNumber, status: "Active" })
      .populate("classSectionId", "name")
      .lean(),
    Substitution.find({
      date, periodNumber, status: "Active",
      ...(ignoreSubstitutionId ? { _id: { $ne: ignoreSubstitutionId } } : {}),
    })
      .populate("classSectionId", "name")
      .lean(),
  ]);

  const substitutedSlotIds = new Set(subs.map((s) => String(s.timetableSlotId)));
  const busy = new Map();
  for (const slot of ownSlots) {
    if (substitutedSlotIds.has(String(slot._id))) continue;
    busy.set(String(slot.teacherId), {
      kind: "OWN_SLOT",
      message: `teaches "${slot.classSectionId?.name || "another class"}" on ${dayOfWeek} during Period ${periodNumber}`,
      slotId: slot._id,
    });
  }
  for (const sub of subs) {
    busy.set(String(sub.substituteTeacherId), {
      kind: "SUBSTITUTION",
      message: `is already substituting for "${sub.classSectionId?.name || "another class"}" on ${date} during Period ${periodNumber}`,
      substitutionId: sub._id,
    });
  }
  return busy;
}

/**
 * Effective room occupancy for a dated period: Map(roomKey -> occupant info).
 * Weekly slots stay occupied on a date even when substituted (the lecture still
 * happens). A substitution with a room override moves the lecture to that room.
 */
async function getDatedRoomOccupancy({ sessionId, dayOfWeek, periodNumber, date }) {
  const [slots, subs] = await Promise.all([
    TimetableSlot.find({ academicSessionId: sessionId, dayOfWeek, periodNumber, status: "Active" })
      .populate("classSectionId", "name")
      .populate("subjectId", "name code")
      .populate("teacherId", "name")
      .lean(),
    date
      ? Substitution.find({ date, periodNumber, status: "Active" }).populate("substituteTeacherId", "name").lean()
      : [],
  ]);
  const subBySlot = new Map(subs.map((s) => [String(s.timetableSlotId), s]));
  const occupancy = new Map();
  for (const slot of slots) {
    const sub = subBySlot.get(String(slot._id));
    const room = (sub && sub.roomNo) || slot.roomNo || "Main Hall";
    occupancy.set(normalizeRoomName(room), {
      roomName: room,
      slotId: String(slot._id),
      class: slot.classSectionId?.name || "",
      subject: slot.subjectId?.name || "",
      teacher: (sub ? sub.substituteTeacherId?.name : slot.teacherId?.name) || "",
      substituted: Boolean(sub),
    });
  }
  return occupancy;
}

async function getWeeklyRoomOccupancy({ sessionId, dayOfWeek, periodNumber }) {
  return getDatedRoomOccupancy({ sessionId, dayOfWeek, periodNumber, date: null });
}

/** Room registry ∪ distinct room names used by Active timetable slots. */
async function getAllRooms(sessionId) {
  const [registered, usedNames] = await Promise.all([
    Room.find().sort({ name: 1 }).lean(),
    TimetableSlot.distinct("roomNo", { status: "Active", ...(sessionId ? { academicSessionId: sessionId } : {}) }),
  ]);
  const byKey = new Map(registered.map((r) => [r.nameKey, { ...r, registered: true }]));
  for (const name of usedNames) {
    if (!name) continue;
    const key = normalizeRoomName(name);
    if (!byKey.has(key)) {
      byKey.set(key, { _id: null, name, nameKey: key, building: "", capacity: null, type: null, status: "Active", registered: false });
    }
  }
  return [...byKey.values()].sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
}

function shapeSubstitution(sub, periodMap) {
  const period = periodMap ? periodMap.get(sub.periodNumber) : null;
  const person = (u) => (u && u._id ? { id: u._id, name: u.name, email: u.email } : u ? { id: u } : null);
  return {
    _id: sub._id,
    id: sub._id,
    date: sub.date,
    dayOfWeek: sub.dayOfWeek,
    periodNumber: sub.periodNumber,
    startTime: period?.startTime || null,
    endTime: period?.endTime || null,
    periodName: period?.name || `Period ${sub.periodNumber}`,
    timetableSlotId: idOf(sub.timetableSlotId),
    class: sub.classSectionId?._id ? { id: sub.classSectionId._id, name: sub.classSectionId.name } : { id: sub.classSectionId },
    subject: sub.subjectId?._id
      ? { id: sub.subjectId._id, name: sub.subjectId.name, code: sub.subjectId.code, type: sub.subjectId.type }
      : { id: sub.subjectId },
    originalTeacher: person(sub.originalTeacherId),
    substituteTeacher: person(sub.substituteTeacherId),
    roomNo: sub.roomNo || sub.timetableSlotId?.roomNo || "",
    roomOverride: sub.roomNo || "",
    originalRoomNo: sub.timetableSlotId?.roomNo || "",
    reason: sub.reason,
    status: sub.status,
    createdBy: person(sub.createdBy),
    cancelledBy: person(sub.cancelledBy),
    cancelledAt: sub.cancelledAt,
    createdAt: sub.createdAt,
  };
}

function populateSubstitution(query) {
  return query
    .populate("classSectionId", "name")
    .populate("subjectId", "name code type")
    .populate("originalTeacherId", "name email")
    .populate("substituteTeacherId", "name email")
    .populate("createdBy", "name")
    .populate("cancelledBy", "name")
    .populate("timetableSlotId", "roomNo dayOfWeek periodNumber");
}

async function loadPeriodMap() {
  const periods = await PeriodSlot.find().sort({ periodNumber: 1 }).lean();
  return new Map(periods.map((p) => [p.periodNumber, p]));
}

/** Loads + validates a slot occurrence (slot Active, date valid, weekday matches, within session). */
async function loadSlotOccurrence(timetableSlotId, date) {
  if (!timetableSlotId || !isValidObjectId(timetableSlotId)) throw httpError(400, "A valid timetableSlotId is required.");
  if (!isValidDateString(date)) throw httpError(400, "date must be a valid date in YYYY-MM-DD format.");

  const slot = await TimetableSlot.findById(timetableSlotId)
    .populate("classSectionId", "name capacity")
    .populate("subjectId", "name code type")
    .populate("teacherId", "name email")
    .lean();
  if (!slot) throw httpError(404, "Timetable slot not found.");
  if (slot.status !== "Active") throw httpError(400, "This timetable slot is cancelled and cannot be substituted.");

  const weekday = weekdayOf(date);
  if (weekday !== slot.dayOfWeek) {
    throw httpError(400, `Date Mismatch: ${date} is a ${weekday}, but this lecture is scheduled on ${slot.dayOfWeek}s.`, {
      conflictType: "DATE_MISMATCH",
    });
  }

  const session = await AcademicSession.findById(slot.academicSessionId).lean();
  if (!session) throw httpError(404, "Academic session for this slot was not found.");
  if (date < ymd(session.startDate) || date > ymd(session.endDate)) {
    throw httpError(400, `Date ${date} is outside academic session "${session.name}" (${ymd(session.startDate)} to ${ymd(session.endDate)}).`, {
      conflictType: "OUTSIDE_SESSION",
    });
  }
  return { slot, session };
}

async function approvedTeachersQuery() {
  return User.find({ role: "teacher", isApproved: { $ne: false } }).select("name email").sort({ name: 1 }).lean();
}

// =====================================================================
// SUBSTITUTIONS
// =====================================================================

// GET /api/substitutions?from=&to=&status=
exports.listSubstitutions = async (req, res) => {
  try {
    const { from, to, status } = req.query;
    const query = {};
    if (from) {
      if (!isValidDateString(from)) return res.status(400).json({ message: "Invalid 'from' date. Use YYYY-MM-DD." });
      query.date = { ...(query.date || {}), $gte: from };
    }
    if (to) {
      if (!isValidDateString(to)) return res.status(400).json({ message: "Invalid 'to' date. Use YYYY-MM-DD." });
      query.date = { ...(query.date || {}), $lte: to };
    }
    if (status) {
      if (!["Active", "Cancelled"].includes(status)) return res.status(400).json({ message: "status must be Active or Cancelled." });
      query.status = status;
    }
    if (req.user.role === "teacher") {
      query.$or = [{ originalTeacherId: req.user.userId }, { substituteTeacherId: req.user.userId }];
    }

    const [subs, periodMap] = await Promise.all([
      populateSubstitution(Substitution.find(query).sort({ date: 1, periodNumber: 1 }).limit(1000)).lean(),
      loadPeriodMap(),
    ]);
    res.status(200).json(subs.map((s) => shapeSubstitution(s, periodMap)));
  } catch (error) {
    sendError(res, error, "Error fetching substitutions");
  }
};

// GET /api/substitutions/available-teachers?timetableSlotId=&date=
exports.getAvailableTeachers = async (req, res) => {
  try {
    const { timetableSlotId, date } = req.query;
    const { slot, session } = await loadSlotOccurrence(timetableSlotId, date);

    const busy = await getBusyTeachers({
      sessionId: session._id, dayOfWeek: slot.dayOfWeek, periodNumber: slot.periodNumber, date,
    });
    const originalId = idOf(slot.teacherId);
    const teachers = (await approvedTeachersQuery()).filter((t) => String(t._id) !== originalId);
    const candidateIds = teachers.map((t) => t._id);

    const [loads, subjectAssignments] = await Promise.all([
      TimetableSlot.aggregate([
        { $match: { academicSessionId: session._id, status: "Active", teacherId: { $in: candidateIds } } },
        { $group: { _id: "$teacherId", count: { $sum: 1 } } },
      ]),
      TeacherAssignment.distinct("teacherId", {
        subjectId: slot.subjectId._id, status: "Active", teacherId: { $in: candidateIds },
      }),
    ]);
    const loadMap = new Map(loads.map((l) => [String(l._id), l.count]));
    const teachesSet = new Set(subjectAssignments.map(String));

    const available = [];
    const unavailable = [];
    for (const t of teachers) {
      const id = String(t._id);
      const entry = {
        id: t._id,
        name: t.name,
        email: t.email,
        teachesSubject: teachesSet.has(id),
        weeklyLoad: loadMap.get(id) || 0,
      };
      if (busy.has(id)) unavailable.push({ ...entry, reason: busy.get(id).message });
      else available.push(entry);
    }
    available.sort((a, b) =>
      Number(b.teachesSubject) - Number(a.teachesSubject) || a.weeklyLoad - b.weeklyLoad || a.name.localeCompare(b.name)
    );

    res.status(200).json({
      slot: {
        id: slot._id,
        date,
        dayOfWeek: slot.dayOfWeek,
        periodNumber: slot.periodNumber,
        class: slot.classSectionId?.name,
        subject: slot.subjectId?.name,
        originalTeacher: slot.teacherId?.name,
        roomNo: slot.roomNo,
      },
      teachers: available,
      unavailable,
    });
  } catch (error) {
    sendError(res, error, "Error fetching available teachers");
  }
};

// POST /api/substitutions  (admin)
exports.createSubstitution = async (req, res) => {
  try {
    const { timetableSlotId, date, substituteTeacherId } = req.body || {};
    const reason = String(req.body?.reason || "").trim().slice(0, 300);
    const roomOverride = String(req.body?.roomNo || "").trim().replace(/\s+/g, " ");

    if (!substituteTeacherId || !isValidObjectId(substituteTeacherId)) {
      return res.status(400).json({ message: "A valid substituteTeacherId is required." });
    }
    const { slot, session } = await loadSlotOccurrence(timetableSlotId, date);

    const substitute = await User.findById(substituteTeacherId).select("name email role isApproved").lean();
    if (!substitute) return res.status(404).json({ message: "Substitute teacher not found." });
    if (substitute.role !== "teacher") return res.status(400).json({ message: "The substitute must be a teacher account." });
    if (substitute.isApproved === false) {
      return res.status(400).json({ message: `Teacher "${substitute.name}" is pending approval and cannot be assigned.` });
    }
    if (String(substitute._id) === idOf(slot.teacherId)) {
      return res.status(400).json({ message: "The substitute must be different from the original teacher." });
    }

    // Occurrence already substituted?
    const existing = await Substitution.findOne({ timetableSlotId: slot._id, date, status: "Active" })
      .populate("substituteTeacherId", "name")
      .lean();
    if (existing) {
      return res.status(409).json({
        message: `Substitution Exists: This lecture on ${date} is already covered by "${existing.substituteTeacherId?.name || "another teacher"}". Cancel it first.`,
        conflictType: "SUBSTITUTION_EXISTS",
        existingSubstitutionId: existing._id,
      });
    }

    // CONFLICT DETECTION: substitute free at that dated period?
    const busy = await getBusyTeachers({
      sessionId: session._id, dayOfWeek: slot.dayOfWeek, periodNumber: slot.periodNumber, date,
    });
    const busyInfo = busy.get(String(substitute._id));
    if (busyInfo) {
      return res.status(409).json({
        message: `Teacher Collision: Teacher "${substitute.name}" ${busyInfo.message}.`,
        conflictType: busyInfo.kind === "OWN_SLOT" ? "TEACHER_COLLISION" : "SUBSTITUTE_COLLISION",
      });
    }

    // Room override must exist-if-registered, be Active and free on that date/period
    if (roomOverride && normalizeRoomName(roomOverride) !== normalizeRoomName(slot.roomNo)) {
      const room = await Room.findOne({ nameKey: normalizeRoomName(roomOverride) }).lean();
      if (room && room.status !== "Active") {
        return res.status(400).json({ message: `Room "${room.name}" is inactive and cannot be allocated.` });
      }
      const occupancy = await getDatedRoomOccupancy({
        sessionId: session._id, dayOfWeek: slot.dayOfWeek, periodNumber: slot.periodNumber, date,
      });
      const occupant = occupancy.get(normalizeRoomName(roomOverride));
      if (occupant && occupant.slotId !== String(slot._id)) {
        return res.status(409).json({
          message: `Room Collision: Room "${roomOverride}" is already in use by "${occupant.class}" (${occupant.subject}) on ${date} during Period ${slot.periodNumber}.`,
          conflictType: "ROOM_COLLISION",
        });
      }
    }

    let created;
    try {
      created = await Substitution.create({
        academicSessionId: session._id,
        timetableSlotId: slot._id,
        classSectionId: slot.classSectionId._id,
        subjectId: slot.subjectId._id,
        dayOfWeek: slot.dayOfWeek,
        periodNumber: slot.periodNumber,
        date,
        originalTeacherId: slot.teacherId._id,
        substituteTeacherId: substitute._id,
        roomNo: roomOverride && normalizeRoomName(roomOverride) !== normalizeRoomName(slot.roomNo) ? roomOverride : "",
        reason,
        status: "Active",
        createdBy: req.user.userId,
      });
    } catch (err) {
      if (err && err.code === 11000) {
        return res.status(409).json({
          message: "Conflict: a concurrent substitution was created for this lecture or teacher. Refresh and try again.",
          conflictType: "SUBSTITUTE_COLLISION",
        });
      }
      throw err;
    }

    await logBestEffortAuditEvent({
      actorUserId: req.user.userId,
      actorRole: req.user.role,
      action: "SUBSTITUTION_CREATE",
      entityType: "Substitution",
      entityId: created._id,
      metadata: {
        timetableSlotId: slot._id,
        date,
        periodNumber: slot.periodNumber,
        classSectionId: slot.classSectionId._id,
        subjectId: slot.subjectId._id,
        originalTeacherId: slot.teacherId._id,
        substituteTeacherId: substitute._id,
        roomNo: created.roomNo || slot.roomNo,
        reason,
      },
    });

    const when = `${formatDate(date)}, Period ${slot.periodNumber}`;
    const room = created.roomNo || slot.roomNo;
    await notifyUsers([substitute._id], {
      type: "SUBSTITUTION",
      title: "Substitute lecture assigned",
      message: `You will take ${slot.subjectId.name} for ${slot.classSectionId.name} on ${when} in ${room}, covering for ${slot.teacherId.name}.${reason ? ` Reason: ${reason}` : ""}`,
      link: "/calendar",
      severity: "info",
      email: true,
      dedupeKey: `substitution:${created._id}:create:sub`,
    });
    await notifyUsers([slot.teacherId._id], {
      type: "SUBSTITUTION",
      title: "Your lecture will be covered",
      message: `${substitute.name} will take your ${slot.subjectId.name} lecture for ${slot.classSectionId.name} on ${when}.`,
      link: "/calendar",
      severity: "info",
      email: true,
      dedupeKey: `substitution:${created._id}:create:orig`,
    });

    const [populated, periodMap] = await Promise.all([
      populateSubstitution(Substitution.findById(created._id)).lean(),
      loadPeriodMap(),
    ]);
    res.status(201).json({ message: "Substitute teacher assigned successfully.", substitution: shapeSubstitution(populated, periodMap) });
  } catch (error) {
    sendError(res, error, "Error creating substitution");
  }
};

// PUT /api/substitutions/:id/cancel  (admin)
exports.cancelSubstitution = async (req, res) => {
  try {
    if (!isValidObjectId(req.params.id)) return res.status(400).json({ message: "Invalid substitution ID format." });
    const sub = await Substitution.findById(req.params.id);
    if (!sub) return res.status(404).json({ message: "Substitution not found." });
    if (sub.status === "Cancelled") return res.status(400).json({ message: "This substitution is already cancelled." });

    sub.status = "Cancelled";
    sub.cancelledBy = req.user.userId;
    sub.cancelledAt = new Date();
    await sub.save();

    await logBestEffortAuditEvent({
      actorUserId: req.user.userId,
      actorRole: req.user.role,
      action: "SUBSTITUTION_CANCEL",
      entityType: "Substitution",
      entityId: sub._id,
      metadata: {
        timetableSlotId: sub.timetableSlotId,
        date: sub.date,
        periodNumber: sub.periodNumber,
        originalTeacherId: sub.originalTeacherId,
        substituteTeacherId: sub.substituteTeacherId,
        status: "Cancelled",
      },
    });

    const populated = await populateSubstitution(Substitution.findById(sub._id)).lean();
    const when = `${formatDate(sub.date)}, Period ${sub.periodNumber}`;
    const subject = populated.subjectId?.name || "lecture";
    const cls = populated.classSectionId?.name || "the class";
    await notifyUsers([sub.substituteTeacherId], {
      type: "SUBSTITUTION",
      title: "Substitute lecture cancelled",
      message: `You no longer need to take ${subject} for ${cls} on ${when}.`,
      link: "/calendar",
      severity: "warning",
      email: true,
      dedupeKey: `substitution:${sub._id}:cancel:sub`,
    });
    await notifyUsers([sub.originalTeacherId], {
      type: "SUBSTITUTION",
      title: "Substitution cancelled",
      message: `The substitution for your ${subject} lecture for ${cls} on ${when} was cancelled. The lecture is back on your schedule.`,
      link: "/calendar",
      severity: "warning",
      email: true,
      dedupeKey: `substitution:${sub._id}:cancel:orig`,
    });

    const periodMap = await loadPeriodMap();
    res.status(200).json({ message: "Substitution cancelled.", substitution: shapeSubstitution(populated, periodMap) });
  } catch (error) {
    sendError(res, error, "Error cancelling substitution");
  }
};

// GET /api/substitutions/calendar?from=&to=&classSectionId=&teacherId=
exports.getCalendar = async (req, res) => {
  try {
    let { from, to } = req.query;
    const { classSectionId } = req.query;
    let { teacherId } = req.query;

    if (!from) from = mondayOf(localToday());
    if (!isValidDateString(from)) return res.status(400).json({ message: "Invalid 'from' date. Use YYYY-MM-DD." });
    if (!to) to = addDays(from, 5);
    if (!isValidDateString(to)) return res.status(400).json({ message: "Invalid 'to' date. Use YYYY-MM-DD." });
    if (to < from) return res.status(400).json({ message: "'to' must not be before 'from'." });

    const dates = [];
    for (let d = from; d <= to; d = addDays(d, 1)) {
      dates.push(d);
      if (dates.length > MAX_CALENDAR_DAYS) {
        return res.status(400).json({ message: `Date range too large. Maximum is ${MAX_CALENDAR_DAYS} days.` });
      }
    }

    if (classSectionId && !isValidObjectId(classSectionId)) return res.status(400).json({ message: "Invalid classSectionId format." });
    if (teacherId && !isValidObjectId(teacherId)) return res.status(400).json({ message: "Invalid teacherId format." });

    // Teacher scoping: own lectures by default; a class they teach may be viewed whole
    if (req.user.role === "teacher") {
      const me = String(req.user.userId);
      if (classSectionId) {
        const teaches =
          (await TeacherAssignment.exists({ teacherId: me, classSectionId, status: "Active" })) ||
          (await TimetableSlot.exists({ teacherId: me, classSectionId, status: "Active" })) ||
          (await Substitution.exists({ substituteTeacherId: me, classSectionId, status: "Active" }));
        if (!teaches) {
          return res.status(403).json({ message: "Forbidden. You are not assigned to teach this class section." });
        }
        teacherId = undefined;
      } else {
        teacherId = me;
      }
    }

    const session = await getCurrentSession();
    const periods = await PeriodSlot.find({ status: { $ne: "Inactive" } }).sort({ periodNumber: 1 }).lean();
    if (!session) {
      return res.status(200).json({ from, to, dates, periods, occurrences: [], session: null });
    }

    const sessionStart = ymd(session.startDate);
    const sessionEnd = ymd(session.endDate);

    const slotQuery = { academicSessionId: session._id, status: "Active" };
    if (classSectionId) slotQuery.classSectionId = classSectionId;

    const subQuery = { academicSessionId: session._id, status: "Active", date: { $gte: from, $lte: to } };
    if (classSectionId) subQuery.classSectionId = classSectionId;

    const [slots, subs] = await Promise.all([
      TimetableSlot.find(slotQuery)
        .populate("classSectionId", "name")
        .populate("subjectId", "name code type")
        .populate("teacherId", "name email")
        .lean(),
      Substitution.find(subQuery).populate("substituteTeacherId", "name email").lean(),
    ]);

    const subKey = (slotId, date) => `${slotId}|${date}`;
    const subMap = new Map(subs.map((s) => [subKey(String(s.timetableSlotId), s.date), s]));
    const periodMap = new Map(periods.map((p) => [p.periodNumber, p]));

    let occurrences = [];
    for (const date of dates) {
      if (date < sessionStart || date > sessionEnd) continue;
      const dayOfWeek = weekdayOf(date);
      for (const slot of slots) {
        if (slot.dayOfWeek !== dayOfWeek) continue;
        const sub = subMap.get(subKey(String(slot._id), date)) || null;
        const period = periodMap.get(slot.periodNumber);
        const original = slot.teacherId ? { id: slot.teacherId._id, name: slot.teacherId.name } : null;
        const effective = sub && sub.substituteTeacherId
          ? { id: sub.substituteTeacherId._id, name: sub.substituteTeacherId.name }
          : original;
        occurrences.push({
          date,
          dayOfWeek,
          periodNumber: slot.periodNumber,
          startTime: period?.startTime || null,
          endTime: period?.endTime || null,
          slotId: slot._id,
          class: slot.classSectionId ? { id: slot.classSectionId._id, name: slot.classSectionId.name } : null,
          subject: slot.subjectId
            ? { id: slot.subjectId._id, name: slot.subjectId.name, code: slot.subjectId.code, type: slot.subjectId.type }
            : null,
          teacher: effective,
          originalTeacher: original,
          roomNo: (sub && sub.roomNo) || slot.roomNo || "Main Hall",
          originalRoomNo: slot.roomNo || "Main Hall",
          substitution: sub ? { id: sub._id, reason: sub.reason, roomNo: sub.roomNo || "" } : null,
          attendanceMarked: false,
        });
      }
    }

    if (teacherId) {
      const tid = String(teacherId);
      occurrences = occurrences.filter((o) => idOf(o.teacher?.id) === tid || idOf(o.originalTeacher?.id) === tid);
    }

    // Attendance marked? one grouped query over the visible classes and dates
    if (occurrences.length > 0) {
      const classIds = [...new Set(occurrences.map((o) => idOf(o.class?.id)).filter(Boolean))];
      const marked = await Attendance.aggregate([
        {
          $match: {
            date: { $gte: from, $lte: to },
            classSectionId: { $in: classIds.map((id) => new mongoose.Types.ObjectId(id)) },
          },
        },
        { $group: { _id: { c: "$classSectionId", s: "$subjectId", d: "$date", p: "$periodNumber" } } },
      ]);
      const markedSet = new Set(marked.map((m) => `${m._id.c}|${m._id.s}|${m._id.d}|${m._id.p}`));
      for (const o of occurrences) {
        o.attendanceMarked = markedSet.has(`${idOf(o.class?.id)}|${idOf(o.subject?.id)}|${o.date}|${o.periodNumber}`);
      }
    }

    occurrences.sort((a, b) => a.date.localeCompare(b.date) || a.periodNumber - b.periodNumber ||
      String(a.class?.name || "").localeCompare(String(b.class?.name || "")));

    res.status(200).json({
      from,
      to,
      dates,
      periods,
      session: { id: session._id, name: session.name, startDate: sessionStart, endDate: sessionEnd },
      filter: { classSectionId: classSectionId || null, teacherId: teacherId || null },
      occurrences,
    });
  } catch (error) {
    sendError(res, error, "Error building schedule calendar");
  }
};

// =====================================================================
// ROOMS
// =====================================================================

function parseRoomPayload(body, { partial = false } = {}) {
  const out = {};
  if (!partial || body.name !== undefined) {
    const name = String(body.name || "").trim().replace(/\s+/g, " ");
    if (!name) throw httpError(400, "Room name is required.");
    if (name.length > 80) throw httpError(400, "Room name must be at most 80 characters.");
    out.name = name;
  }
  if (body.building !== undefined) out.building = String(body.building || "").trim().slice(0, 80);
  if (body.capacity !== undefined && body.capacity !== "") {
    const capacity = Number(body.capacity);
    if (!Number.isInteger(capacity) || capacity < 1 || capacity > 2000) {
      throw httpError(400, "Capacity must be a whole number between 1 and 2000.");
    }
    out.capacity = capacity;
  }
  if (body.type !== undefined) {
    if (!ROOM_TYPES.includes(body.type)) throw httpError(400, `Room type must be one of: ${ROOM_TYPES.join(", ")}.`);
    out.type = body.type;
  }
  if (body.status !== undefined) {
    if (!["Active", "Inactive"].includes(body.status)) throw httpError(400, "Room status must be Active or Inactive.");
    out.status = body.status;
  }
  return out;
}

// GET /api/substitutions/rooms
exports.listRooms = async (req, res) => {
  try {
    const session = await getCurrentSession();
    const rooms = await getAllRooms(session?._id);
    const usage = session
      ? await TimetableSlot.aggregate([
          { $match: { academicSessionId: session._id, status: "Active" } },
          { $group: { _id: { $toLower: { $trim: { input: "$roomNo" } } }, count: { $sum: 1 } } },
        ])
      : [];
    const usageMap = new Map(usage.map((u) => [normalizeRoomName(u._id), u.count]));
    res.status(200).json(
      rooms.map((r) => ({
        _id: r._id,
        id: r._id,
        name: r.name,
        building: r.building || "",
        capacity: r.capacity,
        type: r.type,
        status: r.status,
        registered: r.registered,
        weeklySlots: usageMap.get(r.nameKey) || 0,
      }))
    );
  } catch (error) {
    sendError(res, error, "Error fetching rooms");
  }
};

// POST /api/substitutions/rooms (admin)
exports.createRoom = async (req, res) => {
  try {
    const data = parseRoomPayload(req.body || {});
    const dup = await Room.findOne({ nameKey: normalizeRoomName(data.name) }).lean();
    if (dup) return res.status(409).json({ message: `A room named "${dup.name}" already exists.` });

    let room;
    try {
      room = await Room.create(data);
    } catch (err) {
      if (err && err.code === 11000) return res.status(409).json({ message: `A room named "${data.name}" already exists.` });
      throw err;
    }
    await logBestEffortAuditEvent({
      actorUserId: req.user.userId, actorRole: req.user.role, action: "ROOM_CREATE", entityType: "Room", entityId: room._id,
      metadata: { name: room.name, building: room.building, capacity: room.capacity, type: room.type, status: room.status },
    });
    res.status(201).json({ message: "Room created.", room });
  } catch (error) {
    sendError(res, error, "Error creating room");
  }
};

// PUT /api/substitutions/rooms/:id (admin) — renames cascade to Active timetable slots
exports.updateRoom = async (req, res) => {
  try {
    if (!isValidObjectId(req.params.id)) return res.status(400).json({ message: "Invalid room ID format." });
    const room = await Room.findById(req.params.id);
    if (!room) return res.status(404).json({ message: "Room not found." });

    const data = parseRoomPayload(req.body || {}, { partial: true });
    const oldName = room.name;
    const renamed = data.name !== undefined && data.name !== oldName;
    if (renamed && normalizeRoomName(data.name) !== room.nameKey) {
      const dup = await Room.findOne({ nameKey: normalizeRoomName(data.name), _id: { $ne: room._id } }).lean();
      if (dup) return res.status(409).json({ message: `A room named "${dup.name}" already exists.` });
    }

    Object.assign(room, data);
    try {
      await room.save();
    } catch (err) {
      if (err && err.code === 11000) return res.status(409).json({ message: `A room named "${data.name}" already exists.` });
      throw err;
    }

    let slotsRenamed = 0;
    if (renamed) {
      const result = await TimetableSlot.updateMany(
        { status: "Active", roomNo: roomRegex(oldName) },
        { $set: { roomNo: room.name } }
      );
      slotsRenamed = result.modifiedCount || 0;
      await Substitution.updateMany({ status: "Active", roomNo: roomRegex(oldName) }, { $set: { roomNo: room.name } });
    }

    await logBestEffortAuditEvent({
      actorUserId: req.user.userId, actorRole: req.user.role, action: "ROOM_UPDATE", entityType: "Room", entityId: room._id,
      metadata: { previousName: oldName, changes: data, slotsRenamed },
    });
    res.status(200).json({ message: "Room updated.", room, slotsRenamed });
  } catch (error) {
    sendError(res, error, "Error updating room");
  }
};

// DELETE /api/substitutions/rooms/:id (admin) — blocked while in use
exports.deleteRoom = async (req, res) => {
  try {
    if (!isValidObjectId(req.params.id)) return res.status(400).json({ message: "Invalid room ID format." });
    const room = await Room.findById(req.params.id);
    if (!room) return res.status(404).json({ message: "Room not found." });

    const [slotCount, subCount] = await Promise.all([
      TimetableSlot.countDocuments({ status: "Active", roomNo: roomRegex(room.name) }),
      Substitution.countDocuments({ status: "Active", roomNo: roomRegex(room.name), date: { $gte: localToday() } }),
    ]);
    if (slotCount > 0 || subCount > 0) {
      const parts = [];
      if (slotCount) parts.push(`${slotCount} active timetable slot${slotCount === 1 ? "" : "s"}`);
      if (subCount) parts.push(`${subCount} upcoming substitution${subCount === 1 ? "" : "s"}`);
      return res.status(409).json({
        message: `Room "${room.name}" is in use by ${parts.join(" and ")}. Reassign them or mark the room Inactive instead.`,
        conflictType: "ROOM_IN_USE",
        count: slotCount + subCount,
        slotCount,
        substitutionCount: subCount,
      });
    }

    await room.deleteOne();
    await logBestEffortAuditEvent({
      actorUserId: req.user.userId, actorRole: req.user.role, action: "ROOM_DELETE", entityType: "Room", entityId: room._id,
      metadata: { name: room.name },
    });
    res.status(200).json({ message: `Room "${room.name}" deleted.` });
  } catch (error) {
    sendError(res, error, "Error deleting room");
  }
};

// GET /api/substitutions/rooms/availability?dayOfWeek=&periodNumber=  OR  ?date=&periodNumber=
exports.getRoomAvailability = async (req, res) => {
  try {
    const { date } = req.query;
    let { dayOfWeek } = req.query;
    const periodNumber = Number(req.query.periodNumber);
    if (!Number.isInteger(periodNumber) || periodNumber < 1) {
      return res.status(400).json({ message: "periodNumber is required and must be a positive integer." });
    }

    let session;
    if (date) {
      if (!isValidDateString(date)) return res.status(400).json({ message: "Invalid date. Use YYYY-MM-DD." });
      dayOfWeek = weekdayOf(date);
      session = await getSessionForDate(date);
    } else {
      if (!VALID_DAYS.includes(dayOfWeek)) {
        return res.status(400).json({ message: `Provide date, or dayOfWeek (one of ${VALID_DAYS.join(", ")}).` });
      }
      session = await getCurrentSession();
    }

    const period = await PeriodSlot.findOne({ periodNumber }).lean();
    const rooms = await getAllRooms(session?._id);
    let occupancy = new Map();
    if (session && dayOfWeek !== "Sunday") {
      occupancy = date
        ? await getDatedRoomOccupancy({ sessionId: session._id, dayOfWeek, periodNumber, date })
        : await getWeeklyRoomOccupancy({ sessionId: session._id, dayOfWeek, periodNumber });
    }
    // Rooms only referenced by an override (not in registry/slots) still appear
    for (const [key, occ] of occupancy) {
      if (!rooms.some((r) => r.nameKey === key)) {
        rooms.push({ name: occ.roomName, nameKey: key, capacity: null, type: null, status: "Active", registered: false, building: "" });
      }
    }

    const result = rooms.map((r) => {
      const occ = occupancy.get(r.nameKey);
      return {
        id: r._id || null,
        name: r.name,
        building: r.building || "",
        capacity: r.capacity,
        type: r.type,
        roomStatus: r.status,
        registered: r.registered,
        status: occ ? "occupied" : "free",
        occupiedBy: occ ? { class: occ.class, subject: occ.subject, teacher: occ.teacher, substituted: occ.substituted } : null,
      };
    });

    res.status(200).json({
      date: date || null,
      dayOfWeek,
      periodNumber,
      period: period ? { name: period.name, startTime: period.startTime, endTime: period.endTime, isBreak: period.isBreak } : null,
      rooms: result,
      freeCount: result.filter((r) => r.status === "free" && r.roomStatus === "Active").length,
      occupiedCount: result.filter((r) => r.status === "occupied").length,
    });
  } catch (error) {
    sendError(res, error, "Error checking room availability");
  }
};

// Exported for timetableController (room suggestions) and tests
exports._helpers = {
  getCurrentSession,
  getAllRooms,
  getWeeklyRoomOccupancy,
  getBusyTeachers,
  weekdayOf,
  isValidDateString,
};
