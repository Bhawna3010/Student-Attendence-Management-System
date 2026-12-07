const mongoose = require("mongoose");
const User = require("../models/User");
const Student = require("../models/Student");
const Attendance = require("../models/Attendance");
const AcademicSession = require("../models/AcademicSession");
const Department = require("../models/Department");
const ClassSection = require("../models/ClassSection");
const Subject = require("../models/Subject");
const PeriodSlot = require("../models/PeriodSlot");
const TeacherAssignment = require("../models/TeacherAssignment");
const TimetableSlot = require("../models/TimetableSlot");
const Substitution = require("../models/Substitution");

const {
  calculateAttendanceStats,
  getDayOfWeek,
} = require("./periodAttendanceController");

const { isValidObjectId, escapeRegex } = require("../utils/validators");

/**
 * Format today's date as YYYY-MM-DD
 */
function getTodayDateString() {
  const d = new Date();
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

// =====================================================================
// 1. ADMIN DASHBOARD DATA
// =====================================================================
exports.getAdminDashboardData = async (req, res) => {
  try {
    const todayStr = req.query.date || getTodayDateString();

    // 1. Academic Counts
    const [
      totalStudents,
      totalTeachers,
      totalDepartments,
      totalClassSections,
      totalSubjects,
      totalTimetableSlots,
      activeSession,
    ] = await Promise.all([
      Student.countDocuments(),
      User.countDocuments({ role: "teacher", isApproved: { $ne: false } }),
      Department.countDocuments({ status: "Active" }),
      ClassSection.countDocuments({ status: "Active" }),
      Subject.countDocuments({ status: "Active" }),
      TimetableSlot.countDocuments({ status: "Active" }),
      AcademicSession.findOne({ isCurrent: true, status: "Active" }) ||
        AcademicSession.findOne({ status: "Active" }),
    ]);

    // 2. Today's Attendance Overview (Period-Wise)
    const todayPeriodRecords = await Attendance.find({
      date: todayStr,
      isLegacy: { $ne: true },
    }).populate("studentId", "name rollNo className");

    let todayStats = calculateAttendanceStats(todayPeriodRecords);

    // Fallback check: if no period records for today, inspect if any legacy attendance exists for today
    let todayTotal = todayPeriodRecords.length;
    let presentToday = todayStats.present;
    let absentToday = todayStats.absent;
    let lateToday = todayStats.late;
    let excusedToday = todayStats.excused;
    let attendanceRate = todayStats.percentage;

    if (todayTotal === 0) {
      const todayLegacyRecords = await Attendance.find({
        date: todayStr,
        isLegacy: true,
      });
      if (todayLegacyRecords.length > 0) {
        todayTotal = todayLegacyRecords.length;
        presentToday = todayLegacyRecords.filter((r) => r.status === "Present").length;
        absentToday = todayLegacyRecords.filter((r) => r.status === "Absent").length;
        attendanceRate =
          todayTotal > 0
            ? Number(((presentToday / todayTotal) * 100).toFixed(2))
            : 0.0;
      }
    }

    // 3. Class-Wise Attendance Summary for Active Classes
    const activeClasses = await ClassSection.find({ status: "Active" })
      .populate("departmentId", "name code")
      .sort({ name: 1, section: 1 });

    const classWiseSummary = await Promise.all(
      activeClasses.map(async (cls) => {
        const studentCount = await Student.countDocuments({
          classSectionId: cls._id,
        });

        const classTodayRecords = await Attendance.find({
          classSectionId: cls._id,
          date: todayStr,
          isLegacy: { $ne: true },
        });

        const stats = calculateAttendanceStats(classTodayRecords);

        return {
          classSectionId: cls._id,
          name: cls.name,
          degree: cls.degree,
          semester: cls.semester,
          section: cls.section,
          department: cls.departmentId,
          totalStudents: studentCount,
          todayTotalMarked: classTodayRecords.length,
          todayPresent: stats.present,
          todayAbsent: stats.absent,
          todayLate: stats.late,
          todayExcused: stats.excused,
          todayAttendanceRate: stats.percentage,
        };
      })
    );

    // 4. Institutional Defaulter Summary (< 75% Attendance)
    const allStudents = await Student.find()
      .populate("classSectionId", "name section")
      .select("name rollNo className email classSectionId");

    const defaultersList = [];
    let studentsWithRecordsCount = 0;

    await Promise.all(
      allStudents.map(async (stu) => {
        const stuRecords = await Attendance.find({
          studentId: stu._id,
          isLegacy: { $ne: true },
        });

        if (stuRecords.length > 0) {
          studentsWithRecordsCount++;
          const stats = calculateAttendanceStats(stuRecords);
          if (stats.isDefaulter) {
            defaultersList.push({
              studentId: stu._id,
              name: stu.name,
              rollNo: stu.rollNo,
              className: stu.className,
              classSection: stu.classSectionId,
              totalLectures: stats.totalLectures,
              attended: stats.attended,
              percentage: stats.percentage,
              requiredLecturesTo75: stats.requiredLecturesTo75,
            });
          }
        }
      })
    );

    // Sort defaulters ascending by attendance percentage (most critical first)
    defaultersList.sort((a, b) => a.percentage - b.percentage);

    // 5. Recent Attendance Activity
    const recentActivity = await Attendance.find({ isLegacy: { $ne: true } })
      .populate("studentId", "name rollNo className")
      .populate("subjectId", "name code")
      .populate("classSectionId", "name section")
      .populate("markedBy", "name email")
      .sort({ createdAt: -1, date: -1 })
      .limit(10);

    res.status(200).json({
      role: "admin",
      academicSession: activeSession
        ? {
            id: activeSession._id,
            name: activeSession.name,
            startDate: activeSession.startDate,
            endDate: activeSession.endDate,
            isCurrent: activeSession.isCurrent,
            status: activeSession.status,
          }
        : null,
      counts: {
        totalStudents,
        totalTeachers,
        totalDepartments,
        totalClassSections,
        totalSubjects,
        totalTimetableSlots,
      },
      todayAttendance: {
        date: todayStr,
        totalMarked: todayTotal,
        present: presentToday,
        absent: absentToday,
        late: lateToday,
        excused: excusedToday,
        percentage: attendanceRate,
      },
      classWiseSummary,
      defaulterSummary: {
        totalDefaulters: defaultersList.length,
        totalAnalyzedStudents: studentsWithRecordsCount,
        defaulters: defaultersList.slice(0, 10), // Return top 10 defaulters for dashboard overview
      },
      recentActivity,
    });
  } catch (error) {
    console.error("Admin dashboard fetch error:", error);
    res.status(500).json({
      message: "Error fetching admin dashboard data.",
      error: error.message,
    });
  }
};

// =====================================================================
// 2. TEACHER DASHBOARD DATA
// =====================================================================
exports.getTeacherDashboardData = async (req, res) => {
  try {
    const teacherId = req.user.userId || req.user.id || req.user._id;

    // Check teacher parameter scoping / IDOR guard
    if (req.query.teacherId && req.query.teacherId !== teacherId.toString()) {
      return res.status(403).json({
        message: "Forbidden. You are not authorized to view another teacher's dashboard.",
      });
    }

    // Class Section Access Check: if a specific class is requested, verify teacher assignment
    if (req.query.classSectionId) {
      if (!isValidObjectId(req.query.classSectionId)) {
        return res.status(400).json({ message: "Invalid classSectionId format." });
      }
      const hasClassAssignment = await TeacherAssignment.findOne({
        teacherId,
        classSectionId: req.query.classSectionId,
        status: "Active",
      });
      const hasClassSlot = await TimetableSlot.findOne({
        teacherId,
        classSectionId: req.query.classSectionId,
        status: "Active",
      });
      if (!hasClassAssignment && !hasClassSlot) {
        return res.status(403).json({
          message: "Forbidden. You are not assigned to view statistics for this class section.",
        });
      }
    }

    const todayStr = req.query.date || getTodayDateString();
    const dayOfWeek = req.query.dayOfWeek || getDayOfWeek(todayStr);

    // 1. Fetch Teacher's Active Assignments
    const assignments = await TeacherAssignment.find({
      teacherId,
      status: "Active",
    })
      .populate({
        path: "classSectionId",
        select: "name degree semester section departmentId",
        populate: { path: "departmentId", select: "name code" },
      })
      .populate("subjectId", "name code type credits")
      .populate("academicSessionId", "name isCurrent");

    // Extract unique classes and subjects
    const classMap = new Map();
    const subjectMap = new Map();

    for (const a of assignments) {
      if (a.classSectionId) {
        const cId = a.classSectionId._id.toString();
        if (!classMap.has(cId)) {
          classMap.set(cId, a.classSectionId);
        }
      }
      if (a.subjectId) {
        const sId = a.subjectId._id.toString();
        if (!subjectMap.has(sId)) {
          subjectMap.set(sId, a.subjectId);
        }
      }
    }

    const assignedClasses = Array.from(classMap.values());
    const assignedSubjects = Array.from(subjectMap.values());

    // 2. Fetch Teacher's Timetable for Today
    // Substitutions today: lectures this teacher hands over, and lectures they cover
    const todaySubstitutions = await Substitution.find({
      date: todayStr,
      status: "Active",
      $or: [{ originalTeacherId: teacherId }, { substituteTeacherId: teacherId }],
    })
      .populate("originalTeacherId", "name")
      .populate("substituteTeacherId", "name")
      .lean();
    const coveredAway = new Map(
      todaySubstitutions
        .filter((sub) => String(sub.originalTeacherId?._id || sub.originalTeacherId) === String(teacherId))
        .map((sub) => [String(sub.timetableSlotId), sub])
    );
    const covering = todaySubstitutions.filter(
      (sub) => String(sub.substituteTeacherId?._id || sub.substituteTeacherId) === String(teacherId)
    );

    const ownSlots = await TimetableSlot.find({
      teacherId,
      dayOfWeek,
      status: "Active",
    })
      .populate("classSectionId", "name degree semester section")
      .populate("subjectId", "name code type")
      .populate("academicSessionId", "name isCurrent")
      .sort({ periodNumber: 1 });
    const coveringSlots = covering.length
      ? await TimetableSlot.find({ _id: { $in: covering.map((sub) => sub.timetableSlotId) }, status: "Active" })
          .populate("classSectionId", "name degree semester section")
          .populate("subjectId", "name code type")
          .populate("academicSessionId", "name isCurrent")
      : [];
    const coveringBySlot = new Map(covering.map((sub) => [String(sub.timetableSlotId), sub]));
    const todayTimetableSlots = [
      ...ownSlots.filter((slot) => !coveredAway.has(String(slot._id))),
      ...coveringSlots,
    ].sort((x, y) => x.periodNumber - y.periodNumber);

    // Check which slots have attendance already recorded for today
    const timetableWithAttendanceStatus = await Promise.all(
      todayTimetableSlots.map(async (slot) => {
        const hasAttendance = await Attendance.exists({
          classSectionId: slot.classSectionId?._id || slot.classSectionId,
          subjectId: slot.subjectId?._id || slot.subjectId,
          periodNumber: slot.periodNumber,
          date: todayStr,
          isLegacy: { $ne: true },
        });

        return {
          _id: slot._id,
          dayOfWeek: slot.dayOfWeek,
          periodNumber: slot.periodNumber,
          classSection: slot.classSectionId,
          subject: slot.subjectId,
          isAttendanceMarked: Boolean(hasAttendance),
          // Set when this teacher is covering the lecture for a colleague today
          isSubstitute: coveringBySlot.has(String(slot._id)),
          originalTeacher: coveringBySlot.get(String(slot._id))?.originalTeacherId?.name || null,
          roomNo: coveringBySlot.get(String(slot._id))?.roomNo || slot.roomNo,
        };
      })
    );

    // Pending attendance slots
    const pendingAttendance = timetableWithAttendanceStatus.filter(
      (slot) => !slot.isAttendanceMarked
    );

    // 3. Today's Attendance Marked by this Teacher
    const todayMarkedRecords = await Attendance.find({
      markedBy: teacherId,
      date: todayStr,
      isLegacy: { $ne: true },
    }).populate("subjectId", "name code");

    const todayAttendanceSummary = calculateAttendanceStats(todayMarkedRecords);

    // 4. Class-wise statistics for assigned classes
    const classWiseStats = await Promise.all(
      assignedClasses.map(async (cls) => {
        const studentCount = await Student.countDocuments({
          classSectionId: cls._id,
        });

        // Query period records for this class across this teacher's assigned subjects
        const assignedSubjectIds = assignments
          .filter(
            (a) =>
              a.classSectionId &&
              a.classSectionId._id.toString() === cls._id.toString() &&
              a.subjectId
          )
          .map((a) => a.subjectId._id);

        const classRecords = await Attendance.find({
          classSectionId: cls._id,
          subjectId: { $in: assignedSubjectIds },
          isLegacy: { $ne: true },
        });

        const stats = calculateAttendanceStats(classRecords);

        return {
          classSectionId: cls._id,
          name: cls.name,
          section: cls.section,
          semester: cls.semester,
          department: cls.departmentId,
          enrolledStudents: studentCount,
          totalLecturesConducted: stats.totalLectures,
          averageAttendanceRate: stats.percentage,
        };
      })
    );

    res.status(200).json({
      role: "teacher",
      teacherId,
      todayDate: todayStr,
      dayOfWeek,
      assignedClasses,
      assignedSubjects,
      todayTimetable: timetableWithAttendanceStatus,
      pendingAttendance,
      todayAttendance: {
        date: todayStr,
        totalMarked: todayMarkedRecords.length,
        present: todayAttendanceSummary.present,
        absent: todayAttendanceSummary.absent,
        late: todayAttendanceSummary.late,
        excused: todayAttendanceSummary.excused,
        percentage: todayAttendanceSummary.percentage,
      },
      classWiseStats,
    });
  } catch (error) {
    console.error("Teacher dashboard fetch error:", error);
    res.status(500).json({
      message: "Error fetching teacher dashboard data.",
      error: error.message,
    });
  }
};

// =====================================================================
// 3. STUDENT DASHBOARD DATA
// =====================================================================
exports.getStudentDashboardData = async (req, res) => {
  try {
    if (!req.user || !req.user.email) {
      return res.status(401).json({ message: "Authentication required." });
    }

    // Always resolve strictly from authenticated JWT email
    const student = await Student.findOne({
      email: new RegExp(`^${escapeRegex(req.user.email.trim())}$`, "i"),
    })
      .populate({
        path: "classSectionId",
        select: "name degree semester section departmentId",
        populate: { path: "departmentId", select: "name code" },
      })
      .populate("academicSessionId", "name isCurrent");

    if (!student) {
      return res.status(200).json({
        role: "student",
        student: null,
        message: "No student roster profile found for this user account.",
        overall: {
          totalLectures: 0,
          present: 0,
          absent: 0,
          late: 0,
          excused: 0,
          attended: 0,
          percentage: 0.0,
          isEligible: false,
          isDefaulter: false,
          requiredLecturesTo75: 0,
          marginLectures: 0,
        },
        subjectWise: [],
        todayTimetable: [],
        recentAttendance: [],
        legacy: {
          totalDays: 0,
          presentDays: 0,
          absentDays: 0,
          percentage: 0.0,
        },
      });
    }

    // IDOR Tampering Prevention: if studentId passed, verify it matches own student ID
    if (
      req.query.studentId &&
      isValidObjectId(req.query.studentId) &&
      req.query.studentId !== student._id.toString()
    ) {
      return res.status(403).json({
        message: "Forbidden. You cannot view another student's dashboard data.",
      });
    }

    const todayStr = req.query.date || getTodayDateString();
    const dayOfWeek = req.query.dayOfWeek || getDayOfWeek(todayStr);

    // 1. Period-Wise Attendance Records for Student
    const periodQuery = {
      studentId: student._id,
      isLegacy: { $ne: true },
    };

    if (req.query.academicSessionId && isValidObjectId(req.query.academicSessionId)) {
      periodQuery.academicSessionId = req.query.academicSessionId;
    }

    const periodRecords = await Attendance.find(periodQuery)
      .populate("subjectId", "name code type credits")
      .sort({ date: -1, periodNumber: 1 });

    const overall = calculateAttendanceStats(periodRecords);

    // 2. Subject-Wise Breakdown
    const subjectMap = new Map();
    periodRecords.forEach((rec) => {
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

    // 3. Today's Timetable for Enrolled Class Section
    let todayTimetable = [];
    if (student.classSectionId) {
      const classId = student.classSectionId._id || student.classSectionId;
      todayTimetable = await TimetableSlot.find({
        classSectionId: classId,
        dayOfWeek,
        status: "Active",
      })
        .populate("subjectId", "name code type")
        .populate("teacherId", "name email")
        .sort({ periodNumber: 1 });
    }

    // 4. Separate Legacy Attendance Records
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
      role: "student",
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
      academicSession: student.academicSessionId || null,
      overall,
      subjectWise,
      todayDate: todayStr,
      dayOfWeek,
      todayTimetable,
      recentAttendance: periodRecords.slice(0, 10),
      legacy: {
        totalDays: legacyTotal,
        presentDays: legacyPresent,
        absentDays: legacyAbsent,
        percentage: legacyPercentage,
      },
    });
  } catch (error) {
    console.error("Student dashboard fetch error:", error);
    res.status(500).json({
      message: "Error fetching student dashboard data.",
      error: error.message,
    });
  }
};

// =====================================================================
// 4. UNIFIED ROLE-BASED DASHBOARD DISPATCHER: GET /api/dashboard/stats
// =====================================================================
exports.getDashboardStats = async (req, res) => {
  if (!req.user || !req.user.role) {
    return res.status(401).json({ message: "Authentication required." });
  }

  if (req.user.role === "admin") {
    return exports.getAdminDashboardData(req, res);
  } else if (req.user.role === "teacher") {
    return exports.getTeacherDashboardData(req, res);
  } else if (req.user.role === "student") {
    return exports.getStudentDashboardData(req, res);
  } else {
    return res.status(403).json({ message: "Forbidden: Unsupported role." });
  }
};
