const mongoose = require("mongoose");
const Attendance = require("../models/Attendance");
const Student = require("../models/Student");
const AcademicSession = require("../models/AcademicSession");
const ClassSection = require("../models/ClassSection");
const Subject = require("../models/Subject");
const PeriodSlot = require("../models/PeriodSlot");
const TeacherAssignment = require("../models/TeacherAssignment");
const { findActiveSubstitution } = require("../utils/substitution");
const TimetableSlot = require("../models/TimetableSlot");
const { recordAuditEvent, runInTransaction } = require("../utils/auditLogger");
// Parent portal / leave management integration (additive)
const LeaveRequest = require("../models/LeaveRequest");
const User = require("../models/User");
const { notifyUsers } = require("../utils/notify");

/**
 * Parent absence alerts (additive, best-effort): one notification per parent
 * per Absent record. Never throws — it must not affect the attendance save.
 */
async function notifyParentsOfAbsences({ records, subject, periodNumber, date, subjectId }) {
  try {
    const absentIds = [
      ...new Set((records || []).filter((r) => r && r.status === "Absent").map((r) => String(r.studentId))),
    ];
    if (absentIds.length === 0) return;
    const parents = await User.find({ role: "parent", linkedStudentIds: { $in: absentIds } })
      .select("_id linkedStudentIds")
      .lean();
    if (parents.length === 0) return;
    const students = await Student.find({ _id: { $in: absentIds } }).select("name").lean();
    const nameById = new Map(students.map((s) => [String(s._id), s.name]));
    const subjectLabel = subject?.name || subject?.code || "Lecture";

    for (const sid of absentIds) {
      const parentIds = parents
        .filter((p) => (p.linkedStudentIds || []).some((id) => String(id) === sid))
        .map((p) => p._id);
      if (parentIds.length === 0) continue;
      await notifyUsers(parentIds, {
        type: "ABSENCE_ALERT",
        title: `Absent: ${nameById.get(sid) || "your child"}`,
        message: `${subjectLabel} · Period ${periodNumber} on ${date}`,
        link: "/dashboard",
        severity: "warning",
        email: true,
        dedupeKey: `absence:${sid}:${date}:${subjectId}:${periodNumber}`,
      });
    }
  } catch (err) {
    console.error("[attendance] parent absence alert failed:", err.message);
  }
}

const {
  isValidObjectId,
  isValidDateFormat,
  escapeRegex,
} = require("../utils/validators");

/**
 * Helper: Computes standard attendance statistics and defaulter criteria.
 * Formula:
 * - Attended = Present + Late
 * - Attendance Percentage = ((Present + Late) / Total) * 100
 * - Defaulter Threshold = 75.0%
 * - Required Lectures to reach 75%:
 *     (Attended + x) / (Total + x) >= 0.75  ==>  x >= 3*Total - 4*Attended
 */
function calculateAttendanceStats(records) {
  const total = records.length;
  let present = 0;
  let absent = 0;
  let late = 0;
  let excused = 0;

  for (const r of records) {
    if (r.status === "Present") present++;
    else if (r.status === "Absent") absent++;
    else if (r.status === "Late") late++;
    else if (r.status === "Excused") excused++;
  }

  const attended = present + late;
  const percentage =
    total > 0 ? Number(((attended / total) * 100).toFixed(2)) : 0.0;
  const purePresentPercentage =
    total > 0 ? Number(((present / total) * 100).toFixed(2)) : 0.0;

  const isEligible = percentage >= 75.0;
  const isDefaulter = percentage < 75.0;

  const requiredLecturesTo75 = isDefaulter
    ? Math.max(0, Math.ceil(3 * total - 4 * attended))
    : 0;

  const marginLectures =
    isEligible && total > 0
      ? Math.max(0, Math.floor((4 * attended - 3 * total) / 3))
      : 0;

  return {
    totalLectures: total,
    present,
    absent,
    late,
    excused,
    attended,
    percentage,
    purePresentPercentage,
    isEligible,
    isDefaulter,
    requiredLecturesTo75,
    marginLectures,
  };
}

/**
 * Helper: Converts date string (YYYY-MM-DD) to Day of Week ("Monday".."Saturday")
 */
function getDayOfWeek(dateStr) {
  const days = [
    "Sunday",
    "Monday",
    "Tuesday",
    "Wednesday",
    "Thursday",
    "Friday",
    "Saturday",
  ];
  const d = new Date(dateStr + "T12:00:00Z");
  return days[d.getUTCDay()];
}

// =====================================================================
// 1. POST /api/attendance/period/save-bulk
// =====================================================================
exports.saveBulkPeriodAttendance = async (req, res) => {
  try {
    const {
      academicSessionId,
      classSectionId,
      subjectId,
      periodNumber,
      date,
      records,
    } = req.body;

    // Validate required top-level parameters
    if (
      !academicSessionId ||
      !classSectionId ||
      !subjectId ||
      periodNumber === undefined ||
      periodNumber === null ||
      !date ||
      !records
    ) {
      return res.status(400).json({
        message:
          "academicSessionId, classSectionId, subjectId, periodNumber, date, and records are required.",
      });
    }

    if (!isValidObjectId(academicSessionId)) {
      return res.status(400).json({ message: "Invalid academicSessionId format." });
    }
    if (!isValidObjectId(classSectionId)) {
      return res.status(400).json({ message: "Invalid classSectionId format." });
    }
    if (!isValidObjectId(subjectId)) {
      return res.status(400).json({ message: "Invalid subjectId format." });
    }
    if (!isValidDateFormat(date)) {
      return res.status(400).json({
        message: "Invalid date format. Expected YYYY-MM-DD.",
      });
    }

    const numericPeriod = Number(periodNumber);
    if (isNaN(numericPeriod) || numericPeriod < 1) {
      return res.status(400).json({
        message: "periodNumber must be a positive integer greater than or equal to 1.",
      });
    }

    if (!Array.isArray(records) || records.length === 0) {
      return res.status(400).json({
        message: "records must be a non-empty array of student attendance items.",
      });
    }

    // 1. Verify Academic Entities exist
    const session = await AcademicSession.findById(academicSessionId);
    if (!session) {
      return res.status(404).json({ message: "Academic Session not found." });
    }

    const classSection = await ClassSection.findById(classSectionId);
    if (!classSection || classSection.status === "Archived") {
      return res.status(404).json({ message: "Class Section not found or is archived." });
    }

    const subject = await Subject.findById(subjectId);
    if (!subject || subject.status === "Inactive") {
      return res.status(404).json({ message: "Subject not found or is inactive." });
    }

    // 2. Verify Period Slot exists in institutional schedule
    const periodSlot = await PeriodSlot.findOne({
      periodNumber: numericPeriod,
      status: "Active",
    });
    if (!periodSlot) {
      return res.status(400).json({
        message: `Invalid period number ${numericPeriod}: No active institutional period slot configured.`,
      });
    }

    // 3. Verify Server-Side Teacher Assignment (IDOR Prevention)
    // A teacher covering this exact lecture as an approved substitute is also allowed.
    const activeSubstitution =
      req.user?.role === "teacher"
        ? await findActiveSubstitution({
            teacherId: req.user.userId,
            classSectionId,
            subjectId,
            date,
            periodNumber: numericPeriod,
          })
        : null;
    if (req.user?.role === "teacher" && !activeSubstitution) {
      const teacherUserId = req.user.userId;
      const assignment = await TeacherAssignment.findOne({
        teacherId: teacherUserId,
        classSectionId: classSectionId,
        subjectId: subjectId,
        status: "Active",
      });

      const timetableAssigned = await TimetableSlot.findOne({
        teacherId: teacherUserId,
        classSectionId: classSectionId,
        subjectId: subjectId,
        status: "Active",
      });

      if (!assignment && !timetableAssigned) {
        return res.status(403).json({
          message:
            "Forbidden. You are not actively assigned to teach this class section and subject.",
        });
      }
    }

    // 4. Verify Timetable Slot Consistency
    const dayOfWeek = getDayOfWeek(date);
    if (dayOfWeek !== "Sunday") {
      const scheduledSlot = await TimetableSlot.findOne({
        academicSessionId,
        classSectionId,
        dayOfWeek,
        periodNumber: numericPeriod,
      });

      if (scheduledSlot) {
        if (scheduledSlot.status === "Cancelled") {
          return res.status(400).json({
            message: `Invalid timetable slot: Period ${numericPeriod} on ${dayOfWeek} has been cancelled.`,
          });
        }

        if (scheduledSlot.subjectId.toString() !== subjectId.toString()) {
          return res.status(409).json({
            message: `Timetable collision: Period ${numericPeriod} on ${dayOfWeek} is scheduled for a different subject.`,
          });
        }

        if (
          req.user?.role === "teacher" &&
          !activeSubstitution &&
          scheduledSlot.teacherId.toString() !== req.user.userId.toString()
        ) {
          return res.status(403).json({
            message: `Timetable collision: Period ${numericPeriod} on ${dayOfWeek} is assigned to another instructor.`,
          });
        }
      }
    }

    // 5. Validate Student Records & Class Membership
    const allowedStatuses = ["Present", "Absent", "Late", "Excused"];
    const failedRecords = [];
    const validCandidates = [];

    records.forEach((rec, idx) => {
      if (!rec || !rec.studentId || !isValidObjectId(rec.studentId)) {
        failedRecords.push({
          index: idx,
          studentId: rec?.studentId || null,
          reason: "Invalid or missing studentId format.",
        });
        return;
      }

      if (!rec.status || !allowedStatuses.includes(rec.status)) {
        failedRecords.push({
          index: idx,
          studentId: rec.studentId,
          reason: `Invalid status "${rec?.status}". Supported: ${allowedStatuses.join(", ")}.`,
        });
        return;
      }

      validCandidates.push(rec);
    });

    // Check enrolled students in this class section
    const candidateIds = validCandidates.map((r) => r.studentId);
    const enrolledStudents = await Student.find({
      _id: { $in: candidateIds },
      classSectionId: classSectionId,
      status: "Active",
    }).select("_id");

    const enrolledSet = new Set(enrolledStudents.map((s) => s._id.toString()));
    const recordsToProcess = [];

    validCandidates.forEach((rec) => {
      if (!enrolledSet.has(rec.studentId.toString())) {
        failedRecords.push({
          studentId: rec.studentId,
          reason: "Student is not actively enrolled in this class section.",
        });
      } else {
        recordsToProcess.push(rec);
      }
    });

    // If all records failed validation
    if (recordsToProcess.length === 0) {
      return res.status(400).json({
        message: "Bulk attendance processing failed. No valid records to save.",
        totalStudents: records.length,
        savedCount: 0,
        updatedCount: 0,
        failedCount: failedRecords.length,
        failedRecords,
      });
    }

    // 6. Check existing attendance to accurately differentiate saved vs updated
    const existingAttendances = await Attendance.find({
      studentId: { $in: recordsToProcess.map((r) => r.studentId) },
      date,
      subjectId,
      periodNumber: numericPeriod,
    }).select("studentId");

    const existingStudentIdSet = new Set(
      existingAttendances.map((a) => a.studentId.toString())
    );

    let savedCount = 0;
    let updatedCount = 0;

    const operations = recordsToProcess.map((rec) => {
      const isExisting = existingStudentIdSet.has(rec.studentId.toString());
      if (isExisting) {
        updatedCount++;
      } else {
        savedCount++;
      }

      return {
        updateOne: {
          filter: {
            studentId: rec.studentId,
            date,
            subjectId,
            periodNumber: numericPeriod,
          },
          update: {
            $set: {
              academicSessionId,
              classSectionId,
              status: rec.status,
              markedBy: req.user.userId || null,
              remarks: rec.remarks ? String(rec.remarks).trim() : "",
              isLegacy: false,
            },
          },
          upsert: true,
        },
      };
    });

    // 7. Atomic Bulk Operation & Transactional Audit Event
    await runInTransaction(async (session) => {
      await Attendance.bulkWrite(operations, { ordered: false, session });
      await recordAuditEvent(session, {
        actorUserId: req.user?.userId || null,
        actorRole: req.user?.role || "system",
        action: "ATTENDANCE_BULK_SAVE",
        entityType: "Attendance",
        entityId: classSectionId,
        metadata: {
          academicSessionId,
          classSectionId,
          subjectId,
          periodNumber: numericPeriod,
          date,
          totalRecords: records.length,
          savedCount,
          updatedCount,
          failedCount: failedRecords.length,
        },
      });
    });

    // Parent absence alerts: fire-and-forget after the committed save (never blocks or fails it)
    try {
      notifyParentsOfAbsences({
        records: recordsToProcess,
        subject,
        periodNumber: numericPeriod,
        date,
        subjectId,
      }).catch(() => {});
    } catch (alertErr) {
      console.error("[attendance] could not schedule parent alerts:", alertErr.message);
    }

    res.status(200).json({
      message: "Bulk period attendance processed successfully.",
      totalStudents: records.length,
      savedCount,
      updatedCount,
      failedCount: failedRecords.length,
      failedRecords,
      lecture: {
        academicSessionId,
        classSectionId,
        subjectId,
        periodNumber: numericPeriod,
        date,
      },
    });
  } catch (error) {
    console.error("Bulk attendance save error:", error);
    res.status(500).json({
      message: "Error processing bulk period attendance.",
      error: error.message,
    });
  }
};

// =====================================================================
// 2. GET /api/attendance/period (Roster with Lecture Status)
// =====================================================================
exports.getPeriodRoster = async (req, res) => {
  try {
    const { classSectionId, subjectId, date, periodNumber, academicSessionId } =
      req.query;

    if (!classSectionId || !subjectId || !date || periodNumber === undefined) {
      return res.status(400).json({
        message:
          "classSectionId, subjectId, date, and periodNumber are required query parameters.",
      });
    }

    if (!isValidObjectId(classSectionId) || !isValidObjectId(subjectId)) {
      return res.status(400).json({ message: "Invalid classSectionId or subjectId format." });
    }
    if (!isValidDateFormat(date)) {
      return res.status(400).json({ message: "Invalid date format. Expected YYYY-MM-DD." });
    }

    const numericPeriod = Number(periodNumber);
    if (isNaN(numericPeriod) || numericPeriod < 1) {
      return res.status(400).json({ message: "periodNumber must be a positive integer." });
    }

    // Teacher Scoping Rule (substitutes covering this lecture are allowed):
    const rosterSubstitution =
      req.user?.role === "teacher"
        ? await findActiveSubstitution({
            teacherId: req.user.userId,
            classSectionId,
            subjectId,
            date,
            periodNumber: numericPeriod,
          })
        : null;
    if (req.user?.role === "teacher" && !rosterSubstitution) {
      const teacherUserId = req.user.userId;
      const assignment = await TeacherAssignment.findOne({
        teacherId: teacherUserId,
        classSectionId,
        subjectId,
        status: "Active",
      });
      const timetableAssigned = await TimetableSlot.findOne({
        teacherId: teacherUserId,
        classSectionId,
        subjectId,
        status: "Active",
      });

      if (!assignment && !timetableAssigned) {
        return res.status(403).json({
          message:
            "Forbidden. You are not actively assigned to teach this class section and subject.",
        });
      }
    }

    // Fetch Class Section and Subject details
    const classSection = await ClassSection.findById(classSectionId)
      .populate("departmentId", "name code")
      .populate("academicSessionId", "name isCurrent");

    if (!classSection) {
      return res.status(404).json({ message: "Class Section not found." });
    }

    const subject = await Subject.findById(subjectId);
    if (!subject) {
      return res.status(404).json({ message: "Subject not found." });
    }

    // Fetch enrolled students
    const students = await Student.find({
      classSectionId,
      status: "Active",
    }).sort({ rollNo: 1 });

    // Fetch marked attendance for this lecture
    const attendances = await Attendance.find({
      classSectionId,
      subjectId,
      date,
      periodNumber: numericPeriod,
    }).populate("markedBy", "name email");

    const attMap = new Map();
    attendances.forEach((a) => {
      attMap.set(a.studentId.toString(), a);
    });

    const roster = students.map((s) => {
      const att = attMap.get(s._id.toString());
      return {
        studentId: s._id,
        name: s.name,
        rollNo: s.rollNo,
        className: s.className,
        email: s.email,
        status: att ? att.status : null,
        remarks: att ? att.remarks : "",
        attendanceId: att ? att._id : null,
        markedBy: att?.markedBy ? { name: att.markedBy.name, email: att.markedBy.email } : null,
        isMarked: Boolean(att),
      };
    });

    // Leave integration (additive): flag students covered by an Approved leave on this date
    try {
      const leaves = await LeaveRequest.find({
        studentId: { $in: students.map((s) => s._id) },
        status: "Approved",
        fromDate: { $lte: date },
        toDate: { $gte: date },
      })
        .select("studentId type fromDate toDate")
        .lean();
      const leaveByStudent = new Map(leaves.map((l) => [String(l.studentId), l]));
      roster.forEach((entry) => {
        const l = leaveByStudent.get(String(entry.studentId));
        entry.onLeave = Boolean(l);
        if (l) entry.leave = { id: l._id, type: l.type, fromDate: l.fromDate, toDate: l.toDate };
      });
    } catch (leaveErr) {
      console.error("[attendance] roster leave lookup failed:", leaveErr.message);
      roster.forEach((entry) => {
        entry.onLeave = false;
      });
    }

    res.status(200).json({
      lecture: {
        academicSession: classSection.academicSessionId,
        classSection: {
          id: classSection._id,
          name: classSection.name,
          section: classSection.section,
          semester: classSection.semester,
          department: classSection.departmentId,
        },
        subject: {
          id: subject._id,
          name: subject.name,
          code: subject.code,
          type: subject.type,
        },
        date,
        periodNumber: numericPeriod,
        totalStudents: students.length,
        markedCount: attendances.length,
        unmarkedCount: students.length - attendances.length,
      },
      roster,
    });
  } catch (error) {
    console.error("Get period roster error:", error);
    res.status(500).json({ message: "Error fetching period roster.", error: error.message });
  }
};

// =====================================================================
// 3. GET /api/attendance/student/:id/summary (Attendance Summary & 75%)
// =====================================================================
exports.getStudentSummary = async (req, res) => {
  try {
    const studentId = req.params.id;
    if (!isValidObjectId(studentId)) {
      return res.status(400).json({ message: "Invalid student ID format." });
    }

    const student = await Student.findById(studentId).populate(
      "classSectionId",
      "name section semester departmentId"
    );

    if (!student) {
      return res.status(404).json({ message: "Student not found." });
    }

    // Role Scoping:
    // Student: can only view their own summary
    if (req.user?.role === "student") {
      if (
        !req.user.email ||
        student.email.toLowerCase() !== req.user.email.toLowerCase()
      ) {
        return res.status(403).json({
          message: "Forbidden. Students are only authorized to view their own attendance summary.",
        });
      }
    }

    // Teacher: can only view students enrolled in classes they teach
    if (req.user?.role === "teacher") {
      if (student.classSectionId) {
        const teacherUserId = req.user.userId;
        const assignment = await TeacherAssignment.findOne({
          teacherId: teacherUserId,
          classSectionId: student.classSectionId._id || student.classSectionId,
          status: "Active",
        });
        const timetableAssigned = await TimetableSlot.findOne({
          teacherId: teacherUserId,
          classSectionId: student.classSectionId._id || student.classSectionId,
          status: "Active",
        });

        if (!assignment && !timetableAssigned) {
          return res.status(403).json({
            message: "Forbidden. You are not assigned to this student's class section.",
          });
        }
      }
    }

    // Period-wise records query
    const periodQuery = {
      studentId: student._id,
      isLegacy: { $ne: true },
    };
    if (req.query.academicSessionId && isValidObjectId(req.query.academicSessionId)) {
      periodQuery.academicSessionId = req.query.academicSessionId;
    }

    const records = await Attendance.find(periodQuery)
      .populate("subjectId", "name code type credits")
      .sort({ date: -1, periodNumber: 1 });

    const overall = calculateAttendanceStats(records);

    // Subject-wise grouping
    const subjectMap = new Map();
    records.forEach((rec) => {
      const subId = rec.subjectId ? rec.subjectId._id.toString() : "unassigned";
      if (!subjectMap.has(subId)) {
        subjectMap.set(subId, {
          subject: rec.subjectId
            ? {
                id: rec.subjectId._id,
                name: rec.subjectId.name,
                code: rec.subjectId.code,
                type: rec.subjectId.type,
              }
            : null,
          records: [],
        });
      }
      subjectMap.get(subId).records.push(rec);
    });

    const subjectWise = [];
    subjectMap.forEach((entry) => {
      const subStats = calculateAttendanceStats(entry.records);
      subjectWise.push({
        subject: entry.subject,
        ...subStats,
      });
    });

    // Separate Legacy Attendance Calculation
    const legacyRecords = await Attendance.find({
      studentId: student._id,
      isLegacy: true,
    });

    const legacyTotal = legacyRecords.length;
    const legacyPresent = legacyRecords.filter((r) => r.status === "Present").length;
    const legacyAbsent = legacyRecords.filter((r) => r.status === "Absent").length;
    const legacyPercentage =
      legacyTotal > 0
        ? Number(((legacyPresent / legacyTotal) * 100).toFixed(2))
        : 0.0;

    res.status(200).json({
      student: {
        id: student._id,
        name: student.name,
        rollNo: student.rollNo,
        className: student.className,
        email: student.email,
        section: student.section,
        semester: student.semester,
        classSection: student.classSectionId,
      },
      formula: {
        definition:
          "Attendance percentage = ((Present + Late) / Total Conducted Lectures) * 100",
        defaulterThreshold: 75.0,
        requiredLecturesFormula:
          "ceil(3 * Total - 4 * Attended) where Attended = Present + Late",
      },
      overall,
      subjectWise,
      legacy: {
        totalDays: legacyTotal,
        presentDays: legacyPresent,
        absentDays: legacyAbsent,
        percentage: legacyPercentage,
      },
    });
  } catch (error) {
    console.error("Get student summary error:", error);
    res.status(500).json({ message: "Error calculating student summary.", error: error.message });
  }
};

// =====================================================================
// 4. GET /api/attendance/my-period-attendance (Student Portal Scoped)
// =====================================================================
exports.getMyPeriodAttendance = async (req, res) => {
  try {
    if (!req.user || !req.user.email) {
      return res.status(401).json({ message: "Authentication required." });
    }

    // Always resolve the student profile strictly from the authenticated JWT email
    const student = await Student.findOne({
      email: new RegExp(`^${escapeRegex(req.user.email.trim())}$`, "i"),
    }).populate("classSectionId", "name section semester departmentId");

    if (!student) {
      return res.status(200).json({
        student: null,
        message: "No student roster profile found for this email address.",
        summary: null,
        records: [],
      });
    }

    // Build scoped query
    const query = {
      studentId: student._id,
      isLegacy: { $ne: true },
    };

    if (req.query.subjectId && isValidObjectId(req.query.subjectId)) {
      query.subjectId = req.query.subjectId;
    }

    if (req.query.date && isValidDateFormat(req.query.date)) {
      query.date = req.query.date;
    } else if (req.query.startDate && req.query.endDate) {
      query.date = { $gte: req.query.startDate, $lte: req.query.endDate };
    } else if (req.query.month && /^\d{4}-\d{2}$/.test(req.query.month)) {
      query.date = new RegExp(`^${escapeRegex(req.query.month)}`);
    }

    if (
      req.query.status &&
      ["Present", "Absent", "Late", "Excused"].includes(req.query.status)
    ) {
      query.status = req.query.status;
    }

    if (req.query.academicSessionId && isValidObjectId(req.query.academicSessionId)) {
      query.academicSessionId = req.query.academicSessionId;
    }

    const records = await Attendance.find(query)
      .populate("subjectId", "name code type credits")
      .sort({ date: -1, periodNumber: 1 });

    // Calculate full profile summary across all period records
    const allPeriodRecords = await Attendance.find({
      studentId: student._id,
      isLegacy: { $ne: true },
    }).populate("subjectId", "name code type");

    const summary = calculateAttendanceStats(allPeriodRecords);

    // Subject-wise summary
    const subjectMap = new Map();
    allPeriodRecords.forEach((rec) => {
      const subId = rec.subjectId ? rec.subjectId._id.toString() : "unassigned";
      if (!subjectMap.has(subId)) {
        subjectMap.set(subId, {
          subject: rec.subjectId
            ? {
                id: rec.subjectId._id,
                name: rec.subjectId.name,
                code: rec.subjectId.code,
                type: rec.subjectId.type,
              }
            : null,
          records: [],
        });
      }
      subjectMap.get(subId).records.push(rec);
    });

    const subjectWise = [];
    subjectMap.forEach((entry) => {
      subjectWise.push({
        subject: entry.subject,
        ...calculateAttendanceStats(entry.records),
      });
    });

    res.status(200).json({
      student: {
        id: student._id,
        name: student.name,
        rollNo: student.rollNo,
        className: student.className,
        email: student.email,
        section: student.section,
        semester: student.semester,
        classSection: student.classSectionId,
      },
      summary,
      subjectWise,
      records,
    });
  } catch (error) {
    console.error("Get my period attendance error:", error);
    res.status(500).json({
      message: "Error fetching student period attendance.",
      error: error.message,
    });
  }
};

// =====================================================================
// 5. GET /api/attendance/reports/period-wise (Period Reports & Defaulters)
// =====================================================================
exports.getPeriodWiseReports = async (req, res) => {
  try {
    const {
      academicSessionId,
      departmentId,
      classSectionId,
      subjectId,
      startDate,
      endDate,
      status,
      onlyDefaulters,
    } = req.query;

    const query = {
      isLegacy: { $ne: true },
    };

    // Teacher Scoping Rule:
    if (req.user?.role === "teacher") {
      const teacherUserId = req.user.userId;
      const assignments = await TeacherAssignment.find({
        teacherId: teacherUserId,
        status: "Active",
      });
      const timetableSlots = await TimetableSlot.find({
        teacherId: teacherUserId,
        status: "Active",
      });

      const allowedClassIds = [
        ...new Set([
          ...assignments.map((a) => a.classSectionId.toString()),
          ...timetableSlots.map((t) => t.classSectionId.toString()),
        ]),
      ];
      const allowedSubjectIds = [
        ...new Set([
          ...assignments.map((a) => a.subjectId.toString()),
          ...timetableSlots.map((t) => t.subjectId.toString()),
        ]),
      ];

      // IDOR validation
      if (classSectionId) {
        if (!allowedClassIds.includes(classSectionId)) {
          return res.status(403).json({
            message: "Forbidden. You are not assigned to this class section.",
          });
        }
        query.classSectionId = classSectionId;
      } else {
        query.classSectionId = { $in: allowedClassIds };
      }

      if (subjectId) {
        if (!allowedSubjectIds.includes(subjectId)) {
          return res.status(403).json({
            message: "Forbidden. You are not assigned to this subject.",
          });
        }
        query.subjectId = subjectId;
      } else {
        query.subjectId = { $in: allowedSubjectIds };
      }
    } else {
      // Admin: unrestricted filtering
      if (classSectionId && isValidObjectId(classSectionId)) {
        query.classSectionId = classSectionId;
      }
      if (subjectId && isValidObjectId(subjectId)) {
        query.subjectId = subjectId;
      }
    }

    if (academicSessionId && isValidObjectId(academicSessionId)) {
      query.academicSessionId = academicSessionId;
    }

    if (startDate && endDate) {
      query.date = { $gte: startDate, $lte: endDate };
    } else if (startDate) {
      query.date = { $gte: startDate };
    } else if (endDate) {
      query.date = { $lte: endDate };
    }

    if (status && ["Present", "Absent", "Late", "Excused"].includes(status)) {
      query.status = status;
    }

    // Fetch attendance records matching filters
    const records = await Attendance.find(query)
      .populate("studentId", "name rollNo className email classSectionId")
      .populate("subjectId", "name code type")
      .sort({ date: -1, periodNumber: 1 });

    // Target class sections to get complete student roster (including 0% attendance students)
    const classFilter = query.classSectionId
      ? { classSectionId: query.classSectionId }
      : {};
    const enrolledStudents = await Student.find({
      ...classFilter,
      status: "Active",
    }).sort({ rollNo: 1 });

    // Map records by student
    const studentRecordsMap = new Map();
    enrolledStudents.forEach((st) => {
      studentRecordsMap.set(st._id.toString(), {
        student: {
          id: st._id,
          name: st.name,
          rollNo: st.rollNo,
          className: st.className,
          email: st.email,
        },
        records: [],
      });
    });

    // Also include any students in records not in active enrolled query
    records.forEach((rec) => {
      if (rec.studentId) {
        const sId = rec.studentId._id.toString();
        if (!studentRecordsMap.has(sId)) {
          studentRecordsMap.set(sId, {
            student: {
              id: rec.studentId._id,
              name: rec.studentId.name,
              rollNo: rec.studentId.rollNo,
              className: rec.studentId.className,
              email: rec.studentId.email,
            },
            records: [],
          });
        }
        studentRecordsMap.get(sId).records.push(rec);
      }
    });

    // Calculate student-wise stats
    const studentStats = [];
    const defaulters = [];

    studentRecordsMap.forEach((entry) => {
      const stats = calculateAttendanceStats(entry.records);
      const studentObj = {
        student: entry.student,
        ...stats,
      };

      studentStats.push(studentObj);
      if (stats.isDefaulter) {
        defaulters.push(studentObj);
      }
    });

    // Calculate subject-wise stats
    const subjectMap = new Map();
    records.forEach((rec) => {
      const subId = rec.subjectId ? rec.subjectId._id.toString() : "unassigned";
      if (!subjectMap.has(subId)) {
        subjectMap.set(subId, {
          subject: rec.subjectId
            ? {
                id: rec.subjectId._id,
                name: rec.subjectId.name,
                code: rec.subjectId.code,
                type: rec.subjectId.type,
              }
            : null,
          records: [],
        });
      }
      subjectMap.get(subId).records.push(rec);
    });

    const subjectStats = [];
    subjectMap.forEach((entry) => {
      subjectStats.push({
        subject: entry.subject,
        ...calculateAttendanceStats(entry.records),
      });
    });

    // Overall stats across all records
    const overallStats = calculateAttendanceStats(records);

    const returnStudentList =
      onlyDefaulters === "true" || onlyDefaulters === true
        ? defaulters
        : studentStats;

    res.status(200).json({
      filters: {
        academicSessionId: academicSessionId || null,
        classSectionId: classSectionId || null,
        subjectId: subjectId || null,
        startDate: startDate || null,
        endDate: endDate || null,
        status: status || null,
      },
      overallStats,
      subjectStats,
      studentStats: returnStudentList,
      defaulters,
      defaulterCount: defaulters.length,
      totalStudents: studentStats.length,
    });
  } catch (error) {
    console.error("Get period reports error:", error);
    res.status(500).json({
      message: "Error generating period-wise attendance reports.",
      error: error.message,
    });
  }
};

// Export shared helper functions for unified calculation consistency
exports.calculateAttendanceStats = calculateAttendanceStats;
exports.getDayOfWeek = getDayOfWeek;
