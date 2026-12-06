/**
 * Leave Management Controller
 * File: backend/controllers/leaveController.js
 *
 * - Students apply for their own leave; parents apply for a linked child.
 * - Admins, or teachers with an Active TeacherAssignment in the student's class,
 *   approve or reject.
 * - Approving links the leave to attendance: existing non-legacy "Absent"
 *   records of that student inside the leave range become "Excused".
 */
const mongoose = require("mongoose");
const LeaveRequest = require("../models/LeaveRequest");
const Student = require("../models/Student");
const User = require("../models/User");
const Attendance = require("../models/Attendance");
const TeacherAssignment = require("../models/TeacherAssignment");
const TimetableSlot = require("../models/TimetableSlot");
const { logBestEffortAuditEvent, runInTransaction } = require("../utils/auditLogger");
const { notifyUsers } = require("../utils/notify");
const { isValidObjectId, isValidDateFormat, escapeRegex } = require("../utils/validators");

const MAX_LEAVE_DAYS = 30;
const MAX_PAST_DAYS = 7;
const MAX_REASON = 500;

// ---------------------------------------------------------------------
// Date helpers (all dates are "YYYY-MM-DD" strings, compared lexically)
// ---------------------------------------------------------------------
function localToday() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

function toUtc(dateStr) {
  return Date.UTC(Number(dateStr.slice(0, 4)), Number(dateStr.slice(5, 7)) - 1, Number(dateStr.slice(8, 10)));
}

function addDays(dateStr, n) {
  return new Date(toUtc(dateStr) + n * 86400000).toISOString().slice(0, 10);
}

/** Inclusive day count between two YYYY-MM-DD strings. */
function daysBetween(from, to) {
  return Math.round((toUtc(to) - toUtc(from)) / 86400000) + 1;
}

function isStrictDate(str) {
  if (!isValidDateFormat(str)) return false;
  // Reject impossible dates such as 2026-02-31 that Date() silently rolls over
  return new Date(toUtc(str)).toISOString().slice(0, 10) === str;
}

function formatRange(from, to) {
  return from === to ? from : `${from} to ${to}`;
}

function httpError(status, message) {
  const err = new Error(message);
  err.statusCode = status;
  return err;
}

// ---------------------------------------------------------------------
// Scope helpers
// ---------------------------------------------------------------------

/** Student document belonging to the logged-in student user (userId link, then email). */
async function findStudentForUser(user) {
  if (!user?.userId) return null;
  let student = isValidObjectId(user.userId) ? await Student.findOne({ userId: user.userId }) : null;
  if (student) return student;
  let email = user.email;
  if (!email) {
    const dbUser = await User.findById(user.userId).select("email");
    email = dbUser?.email;
  }
  if (!email) return null;
  return Student.findOne({ email: new RegExp(`^${escapeRegex(email)}$`, "i") });
}

async function getLinkedStudentIds(userId) {
  const parent = await User.findById(userId).select("linkedStudentIds role");
  if (!parent || parent.role !== "parent") return [];
  return (parent.linkedStudentIds || []).map(String);
}

/** Class sections in which the teacher has an Active assignment. */
async function getTeacherClassIds(teacherId) {
  // Same rule as attendance marking: an Active assignment OR an Active timetable slot
  const [assigned, scheduled] = await Promise.all([
    TeacherAssignment.distinct("classSectionId", { teacherId, status: "Active" }),
    TimetableSlot.distinct("classSectionId", { teacherId, status: "Active" }),
  ]);
  return [...new Set([...assigned, ...scheduled].map(String))];
}

/**
 * Mongo filter restricting leave requests to what the current user may see.
 * Returns null when the user can see nothing.
 */
async function buildScopeFilter(req) {
  const { role, userId } = req.user;
  if (role === "admin") return {};
  if (role === "student") {
    const student = await findStudentForUser(req.user);
    return student ? { studentId: student._id } : null;
  }
  if (role === "parent") {
    const ids = await getLinkedStudentIds(userId);
    return ids.length ? { studentId: { $in: ids.map((id) => new mongoose.Types.ObjectId(id)) } } : null;
  }
  if (role === "teacher") {
    const classIds = await getTeacherClassIds(userId);
    if (!classIds.length) return null;
    const studentIds = await Student.distinct("_id", { classSectionId: { $in: classIds } });
    return studentIds.length ? { studentId: { $in: studentIds } } : null;
  }
  return null;
}

async function canReview(req, student) {
  if (req.user.role === "admin") return true;
  if (req.user.role !== "teacher" || !student?.classSectionId) return false;
  const classIds = await getTeacherClassIds(req.user.userId);
  return classIds.includes(String(student.classSectionId));
}

/** User ids of the student's own account and every parent linked to the student. */
async function getStudentAudience(student) {
  const ids = [];
  if (student.userId) ids.push(String(student.userId));
  else if (student.email) {
    const u = await User.findOne({ email: String(student.email).toLowerCase(), role: "student" }).select("_id");
    if (u) ids.push(String(u._id));
  }
  const parents = await User.find({ role: "parent", linkedStudentIds: student._id }).select("_id");
  parents.forEach((p) => ids.push(String(p._id)));
  return ids;
}

function populateLeave(query) {
  return query
    .populate({
      path: "studentId",
      select: "name rollNo className classSectionId userId",
      populate: { path: "classSectionId", select: "name section semester" },
    })
    .populate("requestedBy", "name role email")
    .populate("reviewedBy", "name role");
}

function serializeLeave(doc) {
  const leave = doc.toObject ? doc.toObject() : doc;
  return { ...leave, days: daysBetween(leave.fromDate, leave.toDate) };
}

// =====================================================================
// POST /api/leaves
// =====================================================================
exports.createLeave = async (req, res) => {
  try {
    const { role, userId } = req.user;
    const { studentId, fromDate, toDate, type, reason } = req.body || {};

    // 1. Resolve whose leave this is
    let student;
    if (role === "student") {
      student = await findStudentForUser(req.user);
      if (!student) {
        return res.status(404).json({ message: "No student profile is linked to your account." });
      }
      if (studentId && String(studentId) !== String(student._id)) {
        return res.status(403).json({ message: "Students can only apply for their own leave." });
      }
    } else if (role === "parent") {
      if (!studentId || !isValidObjectId(studentId)) {
        return res.status(400).json({ message: "A valid studentId (your child) is required." });
      }
      const linked = await getLinkedStudentIds(userId);
      if (!linked.includes(String(studentId))) {
        return res.status(403).json({ message: "You can only apply for leave for your linked children." });
      }
      student = await Student.findById(studentId);
      if (!student) return res.status(404).json({ message: "Student not found." });
    } else {
      return res.status(403).json({ message: "Only students and parents can submit leave requests." });
    }

    // 2. Validate fields
    if (!isStrictDate(fromDate) || !isStrictDate(toDate)) {
      return res.status(400).json({ message: "fromDate and toDate must be valid dates in YYYY-MM-DD format." });
    }
    if (fromDate > toDate) {
      return res.status(400).json({ message: "fromDate must be on or before toDate." });
    }
    const days = daysBetween(fromDate, toDate);
    if (days > MAX_LEAVE_DAYS) {
      return res.status(400).json({ message: `A leave request can cover at most ${MAX_LEAVE_DAYS} days.` });
    }
    const earliest = addDays(localToday(), -MAX_PAST_DAYS);
    if (fromDate < earliest) {
      return res.status(400).json({
        message: `Leave cannot start more than ${MAX_PAST_DAYS} days in the past (earliest ${earliest}).`,
      });
    }
    if (!LeaveRequest.LEAVE_TYPES.includes(type)) {
      return res.status(400).json({ message: `type must be one of: ${LeaveRequest.LEAVE_TYPES.join(", ")}.` });
    }
    const cleanReason = typeof reason === "string" ? reason.trim() : "";
    if (!cleanReason) return res.status(400).json({ message: "A reason is required." });
    if (cleanReason.length > MAX_REASON) {
      return res.status(400).json({ message: `Reason must be at most ${MAX_REASON} characters.` });
    }

    // 3. Reject overlap with another Pending/Approved leave
    const overlap = await LeaveRequest.findOne({
      studentId: student._id,
      status: { $in: ["Pending", "Approved"] },
      fromDate: { $lte: toDate },
      toDate: { $gte: fromDate },
    });
    if (overlap) {
      return res.status(409).json({
        message: `This overlaps an existing ${overlap.status.toLowerCase()} leave (${formatRange(overlap.fromDate, overlap.toDate)}).`,
        conflictingLeaveId: overlap._id,
      });
    }

    const leave = await LeaveRequest.create({
      studentId: student._id,
      requestedBy: userId,
      requesterRole: role,
      fromDate,
      toDate,
      type,
      reason: cleanReason,
    });

    await logBestEffortAuditEvent({
      actorUserId: userId,
      actorRole: role,
      action: "LEAVE_SUBMITTED",
      entityType: "LeaveRequest",
      entityId: leave._id,
      metadata: { studentId: String(student._id), fromDate, toDate, type, days },
    });

    // 4. Notify reviewers: teachers assigned to the class + admins
    try {
      const teacherIds = student.classSectionId
        ? await TeacherAssignment.distinct("teacherId", { classSectionId: student.classSectionId, status: "Active" })
        : [];
      const admins = await User.find({ role: "admin", isApproved: { $ne: false } }).select("_id");
      await notifyUsers([...teacherIds, ...admins.map((a) => a._id)], {
        type: "LEAVE_SUBMITTED",
        title: `Leave request: ${student.name}`,
        message: `${type} leave for ${formatRange(fromDate, toDate)} (${days} day${days === 1 ? "" : "s"}) awaits review.`,
        link: "/leaves",
        severity: "info",
        dedupeKey: `leave:${leave._id}:submitted`,
      });
    } catch (notifyErr) {
      console.error("[leaves] submit notification failed:", notifyErr.message);
    }

    const populated = await populateLeave(LeaveRequest.findById(leave._id));
    return res.status(201).json({ message: "Leave request submitted.", leave: serializeLeave(populated) });
  } catch (error) {
    console.error("Create leave error:", error);
    return res.status(500).json({ message: "Error submitting leave request.", error: error.message });
  }
};

// =====================================================================
// GET /api/leaves?status=&studentId=&from=&to=
// =====================================================================
exports.listLeaves = async (req, res) => {
  try {
    const { status, studentId, from, to } = req.query;
    const scope = await buildScopeFilter(req);
    if (!scope) return res.status(200).json({ leaves: [], count: 0 });

    const filter = { ...scope };
    if (status) {
      if (!LeaveRequest.LEAVE_STATUSES.includes(status)) {
        return res.status(400).json({ message: "Invalid status filter." });
      }
      filter.status = status;
    }
    if (studentId) {
      if (!isValidObjectId(studentId)) return res.status(400).json({ message: "Invalid studentId." });
      // Intersect with scope: requesting a student outside scope yields nothing
      const sid = String(studentId);
      if (scope.studentId) {
        const allowed = scope.studentId.$in ? scope.studentId.$in.map(String) : [String(scope.studentId)];
        if (!allowed.includes(sid)) return res.status(200).json({ leaves: [], count: 0 });
      }
      filter.studentId = new mongoose.Types.ObjectId(sid);
    }
    if (from) {
      if (!isStrictDate(from)) return res.status(400).json({ message: "Invalid from date." });
      filter.toDate = { $gte: from };
    }
    if (to) {
      if (!isStrictDate(to)) return res.status(400).json({ message: "Invalid to date." });
      filter.fromDate = { $lte: to };
    }

    const leaves = await populateLeave(LeaveRequest.find(filter).sort({ createdAt: -1 }).limit(500));
    return res.status(200).json({ leaves: leaves.map(serializeLeave), count: leaves.length });
  } catch (error) {
    console.error("List leaves error:", error);
    return res.status(500).json({ message: "Error fetching leave requests.", error: error.message });
  }
};

// =====================================================================
// GET /api/leaves/stats
// =====================================================================
exports.getLeaveStats = async (req, res) => {
  try {
    const counts = { pending: 0, approved: 0, rejected: 0, cancelled: 0, total: 0 };
    const scope = await buildScopeFilter(req);
    if (scope) {
      const rows = await LeaveRequest.aggregate([
        { $match: scope },
        { $group: { _id: "$status", count: { $sum: 1 } } },
      ]);
      rows.forEach((r) => {
        counts[String(r._id).toLowerCase()] = r.count;
        counts.total += r.count;
      });
    }
    return res.status(200).json({ ...counts, canReview: ["admin", "teacher"].includes(req.user.role) });
  } catch (error) {
    console.error("Leave stats error:", error);
    return res.status(500).json({ message: "Error fetching leave stats.", error: error.message });
  }
};

// =====================================================================
// PUT /api/leaves/:id/decision  { decision: "Approved"|"Rejected", comment }
// =====================================================================
exports.decideLeave = async (req, res) => {
  try {
    const { id } = req.params;
    const { decision, comment } = req.body || {};
    if (!isValidObjectId(id)) return res.status(400).json({ message: "Invalid leave id." });
    if (!["Approved", "Rejected"].includes(decision)) {
      return res.status(400).json({ message: 'decision must be "Approved" or "Rejected".' });
    }
    const cleanComment = typeof comment === "string" ? comment.trim() : "";
    if (cleanComment.length > MAX_REASON) {
      return res.status(400).json({ message: `Comment must be at most ${MAX_REASON} characters.` });
    }

    const leave = await LeaveRequest.findById(id);
    if (!leave) return res.status(404).json({ message: "Leave request not found." });
    const student = await Student.findById(leave.studentId);
    if (!student) return res.status(404).json({ message: "Student for this leave no longer exists." });

    if (!(await canReview(req, student))) {
      return res.status(403).json({ message: "Forbidden. You are not assigned to this student's class." });
    }
    if (leave.status !== "Pending") {
      return res.status(409).json({ message: `This leave request is already ${leave.status.toLowerCase()}.` });
    }

    // Atomic: status flip (guarded on Pending) + attendance linking
    const result = await runInTransaction(async (session) => {
      const updated = await LeaveRequest.findOneAndUpdate(
        { _id: leave._id, status: "Pending" },
        {
          $set: {
            status: decision,
            reviewedBy: req.user.userId,
            reviewedAt: new Date(),
            reviewComment: cleanComment,
          },
        },
        { session, returnDocument: "after" }
      );
      if (!updated) throw httpError(409, "This leave request was already decided.");

      let linked = 0;
      if (decision === "Approved") {
        const upd = await Attendance.updateMany(
          {
            studentId: leave.studentId,
            isLegacy: { $ne: true },
            date: { $gte: leave.fromDate, $lte: leave.toDate },
            status: "Absent",
          },
          { $set: { status: "Excused", remarks: `Approved leave (${leave.type})` } },
          { session }
        );
        linked = upd.modifiedCount || 0;
        await LeaveRequest.updateOne({ _id: leave._id }, { $set: { linkedAttendanceCount: linked } }, { session });
      }
      return { linked };
    });

    await logBestEffortAuditEvent({
      actorUserId: req.user.userId,
      actorRole: req.user.role,
      action: decision === "Approved" ? "LEAVE_APPROVED" : "LEAVE_REJECTED",
      entityType: "LeaveRequest",
      entityId: leave._id,
      metadata: {
        studentId: String(student._id),
        fromDate: leave.fromDate,
        toDate: leave.toDate,
        linkedAttendanceCount: result.linked,
      },
    });

    try {
      const audience = await getStudentAudience(student);
      const approved = decision === "Approved";
      await notifyUsers(audience, {
        type: "LEAVE_DECISION",
        title: `Leave ${approved ? "approved" : "rejected"}: ${student.name}`,
        message:
          `${leave.type} leave for ${formatRange(leave.fromDate, leave.toDate)} was ${approved ? "approved" : "rejected"}.` +
          (approved && result.linked ? ` ${result.linked} absence${result.linked === 1 ? "" : "s"} marked as excused.` : "") +
          (cleanComment ? ` Comment: ${cleanComment}` : ""),
        link: "/leaves",
        severity: approved ? "success" : "danger",
        email: true,
        dedupeKey: `leave:${leave._id}:decision`,
      });
    } catch (notifyErr) {
      console.error("[leaves] decision notification failed:", notifyErr.message);
    }

    const populated = await populateLeave(LeaveRequest.findById(leave._id));
    return res.status(200).json({
      message:
        decision === "Approved"
          ? `Leave approved. ${result.linked} attendance record${result.linked === 1 ? "" : "s"} excused.`
          : "Leave rejected.",
      linkedAttendanceCount: result.linked,
      leave: serializeLeave(populated),
    });
  } catch (error) {
    if (error.statusCode) return res.status(error.statusCode).json({ message: error.message });
    console.error("Decide leave error:", error);
    return res.status(500).json({ message: "Error recording leave decision.", error: error.message });
  }
};

// =====================================================================
// PUT /api/leaves/:id/cancel  (requester, only while Pending)
// =====================================================================
exports.cancelLeave = async (req, res) => {
  try {
    const { id } = req.params;
    if (!isValidObjectId(id)) return res.status(400).json({ message: "Invalid leave id." });
    const leave = await LeaveRequest.findById(id);
    if (!leave) return res.status(404).json({ message: "Leave request not found." });
    if (String(leave.requestedBy) !== String(req.user.userId)) {
      return res.status(403).json({ message: "Only the person who submitted this request can cancel it." });
    }
    if (leave.status !== "Pending") {
      return res.status(409).json({ message: `Only pending requests can be cancelled (this one is ${leave.status.toLowerCase()}).` });
    }
    const updated = await LeaveRequest.findOneAndUpdate(
      { _id: leave._id, status: "Pending" },
      { $set: { status: "Cancelled" } },
      { returnDocument: "after" }
    );
    if (!updated) return res.status(409).json({ message: "This leave request was already decided." });

    await logBestEffortAuditEvent({
      actorUserId: req.user.userId,
      actorRole: req.user.role,
      action: "LEAVE_CANCELLED",
      entityType: "LeaveRequest",
      entityId: leave._id,
      metadata: { studentId: String(leave.studentId), fromDate: leave.fromDate, toDate: leave.toDate },
    });

    const populated = await populateLeave(LeaveRequest.findById(leave._id));
    return res.status(200).json({ message: "Leave request cancelled.", leave: serializeLeave(populated) });
  } catch (error) {
    console.error("Cancel leave error:", error);
    return res.status(500).json({ message: "Error cancelling leave request.", error: error.message });
  }
};

// Shared helpers for other controllers (parent portal calendar, roster integration)
exports.daysBetween = daysBetween;
exports.localToday = localToday;
