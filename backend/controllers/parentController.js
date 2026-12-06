/**
 * Parent Portal Controller
 * File: backend/controllers/parentController.js
 *
 * Admin: create / list / relink / delete parent accounts.
 * Parent: view linked children's attendance, month calendar and monthly CSV.
 * Every child-scoped endpoint returns 403 unless the student is in the
 * parent's linkedStudentIds.
 */
const bcrypt = require("bcryptjs");
const User = require("../models/User");
const Student = require("../models/Student");
const Attendance = require("../models/Attendance");
const LeaveRequest = require("../models/LeaveRequest");
const { calculateAttendanceStats, getDayOfWeek } = require("./periodAttendanceController");
const { logBestEffortAuditEvent } = require("../utils/auditLogger");
const { setCsvHeaders, serializeCsvRow } = require("../utils/csvHelper");
const { isValidObjectId } = require("../utils/validators");

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const MONTH_RE = /^\d{4}-(0[1-9]|1[0-2])$/;

function localToday() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

function monthBounds(month) {
  const [y, m] = month.split("-").map(Number);
  const lastDay = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return { start: `${month}-01`, end: `${month}-${String(lastDay).padStart(2, "0")}`, lastDay };
}

function addDays(dateStr, n) {
  const t = Date.UTC(Number(dateStr.slice(0, 4)), Number(dateStr.slice(5, 7)) - 1, Number(dateStr.slice(8, 10)));
  return new Date(t + n * 86400000).toISOString().slice(0, 10);
}

/** Compact summary shape used across the parent portal. */
function toSummary(stats) {
  return {
    rate: stats.percentage,
    attended: stats.attended,
    conducted: stats.totalLectures,
    eligible: stats.totalLectures > 0 ? stats.isEligible : true,
    needed: stats.requiredLecturesTo75,
    present: stats.present,
    absent: stats.absent,
    late: stats.late,
    excused: stats.excused,
  };
}

async function validateStudentIds(studentIds) {
  if (studentIds === undefined) return { ids: undefined };
  if (!Array.isArray(studentIds)) return { error: "studentIds must be an array." };
  const unique = [...new Set(studentIds.map(String))];
  if (unique.some((id) => !isValidObjectId(id))) return { error: "studentIds contains an invalid id." };
  if (unique.length) {
    const found = await Student.countDocuments({ _id: { $in: unique } });
    if (found !== unique.length) return { error: "One or more selected students do not exist." };
  }
  return { ids: unique };
}

function serializeParent(p) {
  return {
    _id: p._id,
    name: p.name,
    email: p.email,
    phone: p.phone || "",
    role: p.role,
    createdAt: p.createdAt,
    linkedStudentIds: (p.linkedStudentIds || []).map((s) => (s && s._id ? s._id : s)),
    children: (p.linkedStudentIds || [])
      .filter((s) => s && s._id)
      .map((s) => ({ _id: s._id, name: s.name, rollNo: s.rollNo, className: s.className })),
  };
}

/** Loads the student if it is linked to the logged-in parent, otherwise sends 400/403/404. */
async function loadLinkedChild(req, res) {
  const { studentId } = req.params;
  if (!isValidObjectId(studentId)) {
    res.status(400).json({ message: "Invalid student id." });
    return null;
  }
  const parent = await User.findById(req.user.userId).select("linkedStudentIds role");
  const linked = (parent?.linkedStudentIds || []).map(String);
  if (!parent || parent.role !== "parent" || !linked.includes(String(studentId))) {
    res.status(403).json({ message: "Forbidden. This student is not linked to your account." });
    return null;
  }
  const student = await Student.findById(studentId)
    .populate("classSectionId", "name section semester")
    .populate("academicSessionId", "name isCurrent");
  if (!student) {
    res.status(404).json({ message: "Student not found." });
    return null;
  }
  return student;
}

function studentProfile(s) {
  return {
    id: s._id,
    name: s.name,
    rollNo: s.rollNo,
    className: s.classSectionId?.name || s.className,
    semester: s.semester,
    section: s.section,
    status: s.status,
    classSection: s.classSectionId ? { id: s.classSectionId._id, name: s.classSectionId.name } : null,
    academicSession: s.academicSessionId ? { id: s.academicSessionId._id, name: s.academicSessionId.name } : null,
  };
}

// =====================================================================
// ADMIN: parent account management
// =====================================================================
exports.createParentAccount = async (req, res) => {
  try {
    const { name, email, password, phone, studentIds } = req.body || {};
    const cleanName = typeof name === "string" ? name.trim() : "";
    const cleanEmail = typeof email === "string" ? email.trim().toLowerCase() : "";
    if (!cleanName) return res.status(400).json({ message: "Name is required." });
    if (!EMAIL_RE.test(cleanEmail)) return res.status(400).json({ message: "A valid email is required." });
    if (typeof password !== "string" || password.length < 6) {
      return res.status(400).json({ message: "Password must be at least 6 characters." });
    }
    const { ids, error } = await validateStudentIds(studentIds ?? []);
    if (error) return res.status(400).json({ message: error });

    if (await User.exists({ email: cleanEmail })) {
      return res.status(409).json({ message: "An account with this email already exists." });
    }

    const parent = await User.create({
      name: cleanName,
      email: cleanEmail,
      password: await bcrypt.hash(password, 10),
      role: "parent",
      isApproved: true,
      phone: typeof phone === "string" ? phone.trim() : "",
      linkedStudentIds: ids,
    });

    await logBestEffortAuditEvent({
      actorUserId: req.user.userId,
      actorRole: req.user.role,
      action: "PARENT_ACCOUNT_CREATED",
      entityType: "User",
      entityId: parent._id,
      metadata: { email: cleanEmail, linkedStudentIds: ids },
    });

    const populated = await User.findById(parent._id).populate("linkedStudentIds", "name rollNo className");
    return res.status(201).json({ message: "Parent account created.", parent: serializeParent(populated) });
  } catch (error) {
    if (error && error.code === 11000) {
      return res.status(409).json({ message: "An account with this email already exists." });
    }
    console.error("Create parent error:", error);
    return res.status(500).json({ message: "Error creating parent account.", error: error.message });
  }
};

exports.listParentAccounts = async (req, res) => {
  try {
    const parents = await User.find({ role: "parent" })
      .select("name email phone role linkedStudentIds createdAt")
      .populate("linkedStudentIds", "name rollNo className")
      .sort({ name: 1 });
    return res.status(200).json({ parents: parents.map(serializeParent) });
  } catch (error) {
    console.error("List parents error:", error);
    return res.status(500).json({ message: "Error listing parent accounts.", error: error.message });
  }
};

exports.updateParentAccount = async (req, res) => {
  try {
    const { id } = req.params;
    if (!isValidObjectId(id)) return res.status(400).json({ message: "Invalid parent id." });
    const parent = await User.findById(id);
    if (!parent || parent.role !== "parent") return res.status(404).json({ message: "Parent account not found." });

    const { name, phone, studentIds } = req.body || {};
    if (name !== undefined) {
      const cleanName = typeof name === "string" ? name.trim() : "";
      if (!cleanName) return res.status(400).json({ message: "Name cannot be empty." });
      parent.name = cleanName;
    }
    if (phone !== undefined) parent.phone = typeof phone === "string" ? phone.trim() : "";
    const { ids, error } = await validateStudentIds(studentIds);
    if (error) return res.status(400).json({ message: error });
    const before = (parent.linkedStudentIds || []).map(String);
    if (ids !== undefined) parent.linkedStudentIds = ids;
    await parent.save();

    if (ids !== undefined) {
      await logBestEffortAuditEvent({
        actorUserId: req.user.userId,
        actorRole: req.user.role,
        action: "PARENT_STUDENTS_LINKED",
        entityType: "User",
        entityId: parent._id,
        metadata: { before, after: ids },
      });
    }

    const populated = await User.findById(parent._id).populate("linkedStudentIds", "name rollNo className");
    return res.status(200).json({ message: "Parent account updated.", parent: serializeParent(populated) });
  } catch (error) {
    console.error("Update parent error:", error);
    return res.status(500).json({ message: "Error updating parent account.", error: error.message });
  }
};

exports.deleteParentAccount = async (req, res) => {
  try {
    const { id } = req.params;
    if (!isValidObjectId(id)) return res.status(400).json({ message: "Invalid parent id." });
    const parent = await User.findById(id);
    if (!parent) return res.status(404).json({ message: "Parent account not found." });
    if (parent.role !== "parent") {
      return res.status(400).json({ message: "Only parent accounts can be deleted here." });
    }
    await User.deleteOne({ _id: parent._id, role: "parent" });
    await logBestEffortAuditEvent({
      actorUserId: req.user.userId,
      actorRole: req.user.role,
      action: "PARENT_ACCOUNT_DELETED",
      entityType: "User",
      entityId: parent._id,
      metadata: { email: parent.email },
    });
    return res.status(200).json({ message: "Parent account deleted." });
  } catch (error) {
    console.error("Delete parent error:", error);
    return res.status(500).json({ message: "Error deleting parent account.", error: error.message });
  }
};

// =====================================================================
// PARENT: self-service
// =====================================================================

// GET /api/parent/children
exports.getChildren = async (req, res) => {
  try {
    const parent = await User.findById(req.user.userId).select("name linkedStudentIds");
    const ids = parent?.linkedStudentIds || [];
    if (!ids.length) return res.status(200).json({ parent: { name: parent?.name || "" }, children: [] });

    const students = await Student.find({ _id: { $in: ids } })
      .populate("classSectionId", "name section semester")
      .populate("academicSessionId", "name isCurrent")
      .sort({ name: 1 });
    const records = await Attendance.find({ studentId: { $in: ids }, isLegacy: { $ne: true } }).select("studentId status date");

    const byStudent = new Map();
    records.forEach((r) => {
      const k = String(r.studentId);
      if (!byStudent.has(k)) byStudent.set(k, []);
      byStudent.get(k).push(r);
    });

    const today = localToday();
    const children = students.map((s) => {
      const recs = byStudent.get(String(s._id)) || [];
      return {
        ...studentProfile(s),
        summary: toSummary(calculateAttendanceStats(recs)),
        absentToday: recs.some((r) => r.date === today && r.status === "Absent"),
      };
    });
    return res.status(200).json({ parent: { name: parent.name }, children });
  } catch (error) {
    console.error("Parent children error:", error);
    return res.status(500).json({ message: "Error fetching children.", error: error.message });
  }
};

// GET /api/parent/children/:studentId/summary
exports.getChildSummary = async (req, res) => {
  try {
    const student = await loadLinkedChild(req, res);
    if (!student) return;

    const records = await Attendance.find({ studentId: student._id, isLegacy: { $ne: true } })
      .populate("subjectId", "name code type")
      .sort({ date: -1, periodNumber: 1 });
    const overall = calculateAttendanceStats(records);

    // Subject-wise grouping (same shape as getStudentSummary)
    const subjectMap = new Map();
    records.forEach((rec) => {
      const key = rec.subjectId ? String(rec.subjectId._id) : "unassigned";
      if (!subjectMap.has(key)) {
        subjectMap.set(key, {
          subject: rec.subjectId
            ? { id: rec.subjectId._id, name: rec.subjectId.name, code: rec.subjectId.code, type: rec.subjectId.type }
            : null,
          records: [],
        });
      }
      subjectMap.get(key).records.push(rec);
    });
    const subjectWise = [...subjectMap.values()]
      .map((e) => ({ subject: e.subject, ...calculateAttendanceStats(e.records) }))
      .sort((a, b) => String(a.subject?.name || "").localeCompare(String(b.subject?.name || "")));

    const slim = (r) => ({
      _id: r._id,
      date: r.date,
      day: getDayOfWeek(r.date),
      periodNumber: r.periodNumber,
      status: r.status,
      remarks: r.remarks || "",
      subject: r.subjectId ? { id: r.subjectId._id, name: r.subjectId.name, code: r.subjectId.code } : null,
    });

    const today = localToday();
    const recentFrom = addDays(today, -14);
    const recentRecords = records.slice(0, 15).map(slim);
    const recentAbsences = records.filter((r) => r.status === "Absent" && r.date >= recentFrom).slice(0, 20).map(slim);
    const todayAbsences = records.filter((r) => r.status === "Absent" && r.date === today).map(slim);

    const leaves = await LeaveRequest.find({ studentId: student._id })
      .sort({ createdAt: -1 })
      .limit(5)
      .select("fromDate toDate type status reviewComment linkedAttendanceCount createdAt");

    return res.status(200).json({
      student: studentProfile(student),
      overall,
      summary: toSummary(overall),
      subjectWise,
      recentRecords,
      recentAbsences,
      todayAbsences,
      leaves,
      today,
    });
  } catch (error) {
    console.error("Parent child summary error:", error);
    return res.status(500).json({ message: "Error fetching child summary.", error: error.message });
  }
};

/** Classify one day's records for the heatmap. */
function dayOutcome(d) {
  if (d.total === 0) return d.onLeave ? "leave" : "none";
  const attended = d.present + d.late;
  if (d.absent === 0 && d.excused === 0) return "present";
  if (attended === 0 && d.absent > 0) return "absent";
  if (attended === 0 && d.absent === 0) return "leave";
  return "mixed";
}

// GET /api/parent/children/:studentId/calendar?month=YYYY-MM
exports.getChildCalendar = async (req, res) => {
  try {
    const month = req.query.month || localToday().slice(0, 7);
    if (!MONTH_RE.test(month)) return res.status(400).json({ message: "month must be in YYYY-MM format." });
    const student = await loadLinkedChild(req, res);
    if (!student) return;

    const { start, end, lastDay } = monthBounds(month);
    const records = await Attendance.find({
      studentId: student._id,
      isLegacy: { $ne: true },
      date: { $gte: start, $lte: end },
    }).select("date status");

    const leaves = await LeaveRequest.find({
      studentId: student._id,
      status: "Approved",
      fromDate: { $lte: end },
      toDate: { $gte: start },
    }).select("fromDate toDate type");

    const leaveDays = new Set();
    leaves.forEach((l) => {
      for (let d = l.fromDate < start ? start : l.fromDate; d <= l.toDate && d <= end; d = addDays(d, 1)) {
        leaveDays.add(d);
      }
    });

    const days = [];
    for (let i = 1; i <= lastDay; i++) {
      const date = `${month}-${String(i).padStart(2, "0")}`;
      days.push({ date, present: 0, absent: 0, late: 0, excused: 0, total: 0, onLeave: leaveDays.has(date) });
    }
    records.forEach((r) => {
      const d = days[Number(r.date.slice(8, 10)) - 1];
      if (!d) return;
      d.total++;
      if (r.status === "Present") d.present++;
      else if (r.status === "Absent") d.absent++;
      else if (r.status === "Late") d.late++;
      else if (r.status === "Excused") d.excused++;
    });
    days.forEach((d) => {
      d.outcome = dayOutcome(d);
    });

    const monthStats = calculateAttendanceStats(records);
    return res.status(200).json({
      month,
      student: { id: student._id, name: student.name },
      days,
      leaveDays: [...leaveDays].sort(),
      leaves: leaves.map((l) => ({ id: l._id, fromDate: l.fromDate, toDate: l.toDate, type: l.type })),
      summary: toSummary(monthStats),
    });
  } catch (error) {
    console.error("Parent calendar error:", error);
    return res.status(500).json({ message: "Error fetching attendance calendar.", error: error.message });
  }
};

// GET /api/parent/children/:studentId/monthly-report?month=YYYY-MM  (CSV)
exports.getMonthlyReport = async (req, res) => {
  try {
    const month = req.query.month || localToday().slice(0, 7);
    if (!MONTH_RE.test(month)) return res.status(400).json({ message: "month must be in YYYY-MM format." });
    const student = await loadLinkedChild(req, res);
    if (!student) return;

    const { start, end } = monthBounds(month);
    const records = await Attendance.find({
      studentId: student._id,
      isLegacy: { $ne: true },
      date: { $gte: start, $lte: end },
    })
      .populate("subjectId", "name code")
      .sort({ date: 1, periodNumber: 1 });
    const stats = calculateAttendanceStats(records);

    const lines = [
      ["Attendance Report"],
      ["Student", student.name],
      ["Roll No", student.rollNo],
      ["Class", student.classSectionId?.name || student.className],
      ["Month", month],
      ["Lectures Conducted", stats.totalLectures],
      ["Attended (Present + Late)", stats.attended],
      ["Present", stats.present],
      ["Absent", stats.absent],
      ["Late", stats.late],
      ["Excused", stats.excused],
      ["Attendance Rate (%)", stats.percentage],
      [],
      ["Date", "Day", "Period", "Subject Code", "Subject", "Status", "Remarks"],
      ...records.map((r) => [
        r.date,
        getDayOfWeek(r.date),
        r.periodNumber,
        r.subjectId?.code || "",
        r.subjectId?.name || "",
        r.status,
        r.remarks || "",
      ]),
    ];

    setCsvHeaders(res, `attendance_${student.rollNo}_${month}.csv`);
    res.write("﻿");
    res.end(lines.map(serializeCsvRow).join(""));
  } catch (error) {
    console.error("Parent monthly report error:", error);
    if (!res.headersSent) {
      return res.status(500).json({ message: "Error generating monthly report.", error: error.message });
    }
    res.destroy(error);
  }
};
