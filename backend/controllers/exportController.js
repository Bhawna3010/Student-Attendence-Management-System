const mongoose = require("mongoose");
const Attendance = require("../models/Attendance");
const Student = require("../models/Student");
const AcademicSession = require("../models/AcademicSession");
const ClassSection = require("../models/ClassSection");
const Subject = require("../models/Subject");
const User = require("../models/User");
const TeacherAssignment = require("../models/TeacherAssignment");
const { logBestEffortAuditEvent } = require("../utils/auditLogger");

const {
  isValidObjectId,
  isValidDateFormat,
  escapeRegex,
} = require("../utils/validators");

const {
  streamCsvResponse,
  serializeCsvRow,
} = require("../utils/csvHelper");

const {
  calculateAttendanceStats,
  getDayOfWeek,
} = require("./periodAttendanceController");

/**
 * Helper: Retrieves active teacher assignments for scoped authorization.
 * Strict Rule: TeacherAssignment is the EXCLUSIVE authority. TimetableSlot is NEVER used
 * to grant export authorization.
 */
async function getTeacherAllowedAssignments(teacherUserId) {
  const assignments = await TeacherAssignment.find({
    teacherId: teacherUserId,
    status: "Active",
  }).select("classSectionId subjectId");

  const allowedClassIds = [
    ...new Set(assignments.map((a) => a.classSectionId.toString())),
  ];
  const allowedSubjectIds = [
    ...new Set(assignments.map((a) => a.subjectId.toString())),
  ];

  return {
    assignments,
    allowedClassIds,
    allowedSubjectIds,
    hasAssignment(classSectionId, subjectId) {
      if (!classSectionId) return false;
      return assignments.some((a) => {
        const cMatch = a.classSectionId.toString() === classSectionId.toString();
        if (!cMatch) return false;
        if (subjectId) {
          return a.subjectId.toString() === subjectId.toString();
        }
        return true;
      });
    },
  };
}

/**
 * Helper: Strict Student Identity Resolution Protocol (Read-Only)
 * 1. Authenticates JWT userId and confirms role === "student".
 * 2. Primary: Student.findOne({ userId: user._id })
 * 3. Fallback: Normalized email match. Requires exactly 1 candidate.
 * 4. Anti-Hijacking: Verifies candidate is not linked to another user account.
 * 5. Strictly Read-Only: Does NOT modify Student or link userId in Substep 5A.
 */
async function resolveStudentIdentity(reqUser) {
  if (!reqUser || !reqUser.userId) {
    return {
      error: {
        status: 401,
        message: "Unauthorized. Authentication token is missing user identity.",
      },
    };
  }

  const user = await User.findById(reqUser.userId);
  if (!user) {
    return {
      error: {
        status: 401,
        message: "Unauthorized. User account not found.",
      },
    };
  }

  if (user.role !== "student") {
    return {
      error: {
        status: 403,
        message: "Forbidden. Only registered student accounts may export personal attendance.",
      },
    };
  }

  // 1. Primary Resolution by userId
  const studentByUserId = await Student.findOne({
    userId: user._id,
    status: { $ne: "Deleted" },
  });

  if (studentByUserId) {
    return { student: studentByUserId };
  }

  // 2. Legacy Email Fallback (Exact & Unambiguous)
  const normalizedEmail = (user.email || "").trim().toLowerCase();
  if (!normalizedEmail) {
    return {
      error: {
        status: 404,
        message: "No student roster profile found for this user account.",
      },
    };
  }

  const candidates = await Student.find({
    email: new RegExp(`^${escapeRegex(normalizedEmail)}$`, "i"),
    status: { $ne: "Deleted" },
  });

  if (candidates.length === 0) {
    return {
      error: {
        status: 404,
        message: "No student roster profile found for this user account.",
      },
    };
  }

  if (candidates.length > 1) {
    return {
      error: {
        status: 409,
        message: `Ambiguous student identity: multiple student roster records found with email '${normalizedEmail}'. Automated export rejected. Institutional Administrator resolution required.`,
      },
    };
  }

  const candidate = candidates[0];

  // 3. Anti-Hijacking Check: Ensure candidate does not belong to another user account
  const candidateUserId =
    candidate.userId ||
    (typeof candidate.get === "function" ? candidate.get("userId") : null) ||
    candidate._doc?.userId;

  if (candidateUserId && candidateUserId.toString() !== user._id.toString()) {
    return {
      error: {
        status: 403,
        message: "Security violation. This student record is already linked to another distinct user account.",
      },
    };
  }

  // Strictly Read-Only: Return verified candidate without modifying DB
  return { student: candidate };
}

// =====================================================================
// 1. GET /api/export/attendance/period-wise
// =====================================================================
exports.exportPeriodAttendance = async (req, res) => {
  try {
    const {
      academicSessionId,
      classSectionId,
      subjectId,
      startDate,
      endDate,
      status,
    } = req.query;

    const query = {};

    // Role-based scoping
    if (req.user?.role === "teacher") {
      const teacherInfo = await getTeacherAllowedAssignments(req.user.userId);
      const { allowedClassIds, allowedSubjectIds, hasAssignment } = teacherInfo;

      if (allowedClassIds.length === 0) {
        return res.status(403).json({
          message: "Forbidden. You have no active class assignments.",
        });
      }

      if (classSectionId) {
        if (!allowedClassIds.includes(classSectionId.toString())) {
          return res.status(403).json({
            message: "Forbidden. You are not assigned to this class section.",
          });
        }
        if (subjectId) {
          if (!hasAssignment(classSectionId, subjectId)) {
            return res.status(403).json({
              message: "Forbidden. You are not assigned to this class section and subject combination.",
            });
          }
          query.classSectionId = classSectionId;
          query.subjectId = subjectId;
        } else {
          // Scope to subjects assigned to this teacher for this class section
          const teacherSectionSubjects = teacherInfo.assignments
            .filter((a) => a.classSectionId.toString() === classSectionId.toString())
            .map((a) => a.subjectId.toString());
          query.classSectionId = classSectionId;
          query.subjectId = { $in: teacherSectionSubjects };
        }
      } else {
        query.classSectionId = { $in: allowedClassIds };
        if (subjectId) {
          if (!allowedSubjectIds.includes(subjectId.toString())) {
            return res.status(403).json({
              message: "Forbidden. You are not assigned to this subject.",
            });
          }
          query.subjectId = subjectId;
        } else {
          query.subjectId = { $in: allowedSubjectIds };
        }
      }
    } else {
      // Admin: unrestricted filtering
      if (classSectionId) {
        if (!isValidObjectId(classSectionId)) {
          return res.status(400).json({ message: "Invalid classSectionId format." });
        }
        query.classSectionId = classSectionId;
      }
      if (subjectId) {
        if (!isValidObjectId(subjectId)) {
          return res.status(400).json({ message: "Invalid subjectId format." });
        }
        query.subjectId = subjectId;
      }
    }

    if (academicSessionId) {
      if (!isValidObjectId(academicSessionId)) {
        return res.status(400).json({ message: "Invalid academicSessionId format." });
      }
      query.academicSessionId = academicSessionId;
    }

    if (startDate && endDate) {
      if (!isValidDateFormat(startDate) || !isValidDateFormat(endDate)) {
        return res.status(400).json({ message: "Invalid date format. Expected YYYY-MM-DD." });
      }
      query.date = { $gte: startDate, $lte: endDate };
    } else if (startDate) {
      if (!isValidDateFormat(startDate)) {
        return res.status(400).json({ message: "Invalid startDate format. Expected YYYY-MM-DD." });
      }
      query.date = { $gte: startDate };
    } else if (endDate) {
      if (!isValidDateFormat(endDate)) {
        return res.status(400).json({ message: "Invalid endDate format. Expected YYYY-MM-DD." });
      }
      query.date = { $lte: endDate };
    }

    if (status && ["Present", "Absent", "Late", "Excused"].includes(status)) {
      query.status = status;
    }

    const headers = [
      "Date",
      "Day",
      "Period",
      "Class Section",
      "Subject Code",
      "Subject Name",
      "Teacher Name",
      "Roll No",
      "Student Name",
      "Status",
      "Remarks",
    ];

    const cursor = Attendance.find(query)
      .populate("studentId", "name rollNo className email")
      .populate("subjectId", "name code")
      .populate("classSectionId", "name")
      .populate("markedBy", "name")
      .sort({ date: -1, periodNumber: 1, "studentId.rollNo": 1 })
      .cursor();

    const filename = `attendance_period_wise_${new Date().toISOString().slice(0, 10)}.csv`;

    await streamCsvResponse(res, {
      filename,
      headers,
      cursor,
      transformRow: (doc) => [
        doc.date || "",
        doc.date ? getDayOfWeek(doc.date) : "",
        doc.periodNumber != null ? `P${doc.periodNumber}` : "",
        doc.classSectionId?.name || doc.studentId?.className || "",
        doc.subjectId?.code || "",
        doc.subjectId?.name || "",
        doc.markedBy?.name || "",
        doc.studentId?.rollNo || "",
        doc.studentId?.name || "",
        doc.status || "",
        doc.remarks || "",
      ],
    });

    await logBestEffortAuditEvent({
      actorUserId: req.user?.userId || null,
      actorRole: req.user?.role || "anonymous",
      action: "EXPORT_PERIOD_ATTENDANCE",
      entityType: "Attendance",
      entityId: classSectionId || null,
      metadata: {
        academicSessionId: academicSessionId || null,
        classSectionId: classSectionId || null,
        subjectId: subjectId || null,
        startDate: startDate || null,
        endDate: endDate || null,
        status: status || null,
      },
    });
  } catch (error) {
    console.error("Export period attendance error:", error?.message || error);
    if (!res.headersSent) {
      return res.status(500).json({
        message: "Error generating period-wise attendance export.",
        ...(process.env.NODE_ENV === "development" ? { error: error.message } : {}),
      });
    }
    if (!res.writableEnded) {
      res.destroy(error);
    }
  }
};

// =====================================================================
// 2. GET /api/export/attendance/summary
// =====================================================================
exports.exportAttendanceSummary = async (req, res) => {
  try {
    const {
      academicSessionId,
      classSectionId,
      subjectId,
      startDate,
      endDate,
    } = req.query;

    const query = {};

    // Role-based scoping
    if (req.user?.role === "teacher") {
      const teacherInfo = await getTeacherAllowedAssignments(req.user.userId);
      const { allowedClassIds, allowedSubjectIds, hasAssignment } = teacherInfo;

      if (allowedClassIds.length === 0) {
        return res.status(403).json({
          message: "Forbidden. You have no active class assignments.",
        });
      }

      if (classSectionId) {
        if (!allowedClassIds.includes(classSectionId.toString())) {
          return res.status(403).json({
            message: "Forbidden. You are not assigned to this class section.",
          });
        }
        if (subjectId) {
          if (!hasAssignment(classSectionId, subjectId)) {
            return res.status(403).json({
              message: "Forbidden. You are not assigned to this class section and subject combination.",
            });
          }
          query.classSectionId = classSectionId;
          query.subjectId = subjectId;
        } else {
          const teacherSectionSubjects = teacherInfo.assignments
            .filter((a) => a.classSectionId.toString() === classSectionId.toString())
            .map((a) => a.subjectId.toString());
          query.classSectionId = classSectionId;
          query.subjectId = { $in: teacherSectionSubjects };
        }
      } else {
        query.classSectionId = { $in: allowedClassIds };
        if (subjectId) {
          if (!allowedSubjectIds.includes(subjectId.toString())) {
            return res.status(403).json({
              message: "Forbidden. You are not assigned to this subject.",
            });
          }
          query.subjectId = subjectId;
        } else {
          query.subjectId = { $in: allowedSubjectIds };
        }
      }
    } else {
      if (classSectionId) {
        if (!isValidObjectId(classSectionId)) {
          return res.status(400).json({ message: "Invalid classSectionId format." });
        }
        query.classSectionId = classSectionId;
      }
      if (subjectId) {
        if (!isValidObjectId(subjectId)) {
          return res.status(400).json({ message: "Invalid subjectId format." });
        }
        query.subjectId = subjectId;
      }
    }

    if (academicSessionId) {
      if (!isValidObjectId(academicSessionId)) {
        return res.status(400).json({ message: "Invalid academicSessionId format." });
      }
      query.academicSessionId = academicSessionId;
    }

    if (startDate && endDate) {
      if (!isValidDateFormat(startDate) || !isValidDateFormat(endDate)) {
        return res.status(400).json({ message: "Invalid date format. Expected YYYY-MM-DD." });
      }
      query.date = { $gte: startDate, $lte: endDate };
    } else if (startDate) {
      if (!isValidDateFormat(startDate)) {
        return res.status(400).json({ message: "Invalid startDate format. Expected YYYY-MM-DD." });
      }
      query.date = { $gte: startDate };
    } else if (endDate) {
      if (!isValidDateFormat(endDate)) {
        return res.status(400).json({ message: "Invalid endDate format. Expected YYYY-MM-DD." });
      }
      query.date = { $lte: endDate };
    }

    // Determine target students
    const studentFilter = { status: "Active" };
    if (query.classSectionId) {
      studentFilter.classSectionId = query.classSectionId;
    }
    const students = await Student.find(studentFilter)
      .populate("classSectionId", "name")
      .sort({ rollNo: 1 });

    // Fetch attendance records matching query
    const records = await Attendance.find(query).select(
      "studentId status date periodNumber"
    );

    // Map records by student
    const studentRecordsMap = new Map();
    students.forEach((st) => {
      studentRecordsMap.set(st._id.toString(), {
        student: st,
        records: [],
      });
    });

    records.forEach((rec) => {
      const sId = rec.studentId ? rec.studentId.toString() : null;
      if (sId && studentRecordsMap.has(sId)) {
        studentRecordsMap.get(sId).records.push(rec);
      }
    });

    const rows = [];
    studentRecordsMap.forEach((entry) => {
      const st = entry.student;
      const stats = calculateAttendanceStats(entry.records);
      const classSectionName = st.classSectionId?.name || st.className || "";

      rows.push([
        st.rollNo || "",
        st.name || "",
        st.email || "",
        classSectionName,
        stats.totalLectures,
        stats.attended,
        stats.present,
        stats.absent,
        stats.late,
        stats.excused,
        `${stats.percentage}%`,
        stats.isEligible ? "Eligible" : "Ineligible",
        stats.isDefaulter ? "Defaulter" : "Clear",
      ]);
    });

    const headers = [
      "Roll No",
      "Student Name",
      "Email",
      "Class Section",
      "Total Lectures",
      "Attended Lectures",
      "Present",
      "Absent",
      "Late",
      "Excused",
      "Attendance %",
      "Eligibility Status",
      "Defaulter Status",
    ];

    const filename = `attendance_summary_${new Date().toISOString().slice(0, 10)}.csv`;

    await streamCsvResponse(res, {
      filename,
      headers,
      rows,
    });

    await logBestEffortAuditEvent({
      actorUserId: req.user?.userId || null,
      actorRole: req.user?.role || "anonymous",
      action: "EXPORT_ATTENDANCE_SUMMARY",
      entityType: "Attendance",
      entityId: classSectionId || null,
      metadata: {
        academicSessionId: academicSessionId || null,
        classSectionId: classSectionId || null,
        subjectId: subjectId || null,
        startDate: startDate || null,
        endDate: endDate || null,
      },
    });
  } catch (error) {
    console.error("Export attendance summary error:", error?.message || error);
    if (!res.headersSent) {
      return res.status(500).json({
        message: "Error generating attendance summary export.",
        ...(process.env.NODE_ENV === "development" ? { error: error.message } : {}),
      });
    }
    if (!res.writableEnded) {
      res.destroy(error);
    }
  }
};

// =====================================================================
// 3. GET /api/export/attendance/defaulters
// =====================================================================
exports.exportDefaulters = async (req, res) => {
  try {
    const {
      academicSessionId,
      classSectionId,
      subjectId,
      startDate,
      endDate,
      threshold,
    } = req.query;

    const thresholdVal =
      threshold !== undefined && !isNaN(Number(threshold))
        ? Number(threshold)
        : 75.0;

    const query = {};

    // Role-based scoping
    if (req.user?.role === "teacher") {
      const teacherInfo = await getTeacherAllowedAssignments(req.user.userId);
      const { allowedClassIds, allowedSubjectIds, hasAssignment } = teacherInfo;

      if (allowedClassIds.length === 0) {
        return res.status(403).json({
          message: "Forbidden. You have no active class assignments.",
        });
      }

      if (classSectionId) {
        if (!allowedClassIds.includes(classSectionId.toString())) {
          return res.status(403).json({
            message: "Forbidden. You are not assigned to this class section.",
          });
        }
        if (subjectId) {
          if (!hasAssignment(classSectionId, subjectId)) {
            return res.status(403).json({
              message: "Forbidden. You are not assigned to this class section and subject combination.",
            });
          }
          query.classSectionId = classSectionId;
          query.subjectId = subjectId;
        } else {
          const teacherSectionSubjects = teacherInfo.assignments
            .filter((a) => a.classSectionId.toString() === classSectionId.toString())
            .map((a) => a.subjectId.toString());
          query.classSectionId = classSectionId;
          query.subjectId = { $in: teacherSectionSubjects };
        }
      } else {
        query.classSectionId = { $in: allowedClassIds };
        if (subjectId) {
          if (!allowedSubjectIds.includes(subjectId.toString())) {
            return res.status(403).json({
              message: "Forbidden. You are not assigned to this subject.",
            });
          }
          query.subjectId = subjectId;
        } else {
          query.subjectId = { $in: allowedSubjectIds };
        }
      }
    } else {
      if (classSectionId) {
        if (!isValidObjectId(classSectionId)) {
          return res.status(400).json({ message: "Invalid classSectionId format." });
        }
        query.classSectionId = classSectionId;
      }
      if (subjectId) {
        if (!isValidObjectId(subjectId)) {
          return res.status(400).json({ message: "Invalid subjectId format." });
        }
        query.subjectId = subjectId;
      }
    }

    if (academicSessionId) {
      if (!isValidObjectId(academicSessionId)) {
        return res.status(400).json({ message: "Invalid academicSessionId format." });
      }
      query.academicSessionId = academicSessionId;
    }

    if (startDate && endDate) {
      if (!isValidDateFormat(startDate) || !isValidDateFormat(endDate)) {
        return res.status(400).json({ message: "Invalid date format. Expected YYYY-MM-DD." });
      }
      query.date = { $gte: startDate, $lte: endDate };
    } else if (startDate) {
      if (!isValidDateFormat(startDate)) {
        return res.status(400).json({ message: "Invalid startDate format. Expected YYYY-MM-DD." });
      }
      query.date = { $gte: startDate };
    } else if (endDate) {
      if (!isValidDateFormat(endDate)) {
        return res.status(400).json({ message: "Invalid endDate format. Expected YYYY-MM-DD." });
      }
      query.date = { $lte: endDate };
    }

    const studentFilter = { status: "Active" };
    if (query.classSectionId) {
      studentFilter.classSectionId = query.classSectionId;
    }
    const students = await Student.find(studentFilter)
      .populate("classSectionId", "name")
      .sort({ rollNo: 1 });

    const records = await Attendance.find(query).select(
      "studentId status date periodNumber"
    );

    const studentRecordsMap = new Map();
    students.forEach((st) => {
      studentRecordsMap.set(st._id.toString(), {
        student: st,
        records: [],
      });
    });

    records.forEach((rec) => {
      const sId = rec.studentId ? rec.studentId.toString() : null;
      if (sId && studentRecordsMap.has(sId)) {
        studentRecordsMap.get(sId).records.push(rec);
      }
    });

    const rows = [];
    studentRecordsMap.forEach((entry) => {
      const st = entry.student;
      const stats = calculateAttendanceStats(entry.records);
      const isDefaulter = stats.percentage < thresholdVal;

      if (isDefaulter) {
        const classSectionName = st.classSectionId?.name || st.className || "";
        const shortfall = Math.max(0, thresholdVal - stats.percentage);
        const shortfallStr = Number(shortfall.toFixed(2)) + "%";

        const needed =
          thresholdVal === 75.0
            ? stats.requiredLecturesTo75
            : Math.max(
                0,
                Math.ceil(
                  (thresholdVal * stats.totalLectures - 100 * stats.attended) /
                    (100 - thresholdVal)
                )
              );

        rows.push([
          st.rollNo || "",
          st.name || "",
          st.email || "",
          classSectionName,
          stats.totalLectures,
          stats.attended,
          `${stats.percentage}%`,
          shortfallStr,
          needed,
        ]);
      }
    });

    const headers = [
      "Roll No",
      "Student Name",
      "Email",
      "Class Section",
      "Total Lectures",
      "Attended Lectures",
      "Attendance %",
      "Shortfall %",
      "Lectures Needed for 75%",
    ];

    const filename = `attendance_defaulters_${new Date().toISOString().slice(0, 10)}.csv`;

    await streamCsvResponse(res, {
      filename,
      headers,
      rows,
    });

    await logBestEffortAuditEvent({
      actorUserId: req.user?.userId || null,
      actorRole: req.user?.role || "anonymous",
      action: "EXPORT_DEFAULTER_LIST",
      entityType: "Attendance",
      entityId: classSectionId || null,
      metadata: {
        academicSessionId: academicSessionId || null,
        classSectionId: classSectionId || null,
        subjectId: subjectId || null,
        threshold: thresholdVal,
      },
    });
  } catch (error) {
    console.error("Export defaulters error:", error?.message || error);
    if (!res.headersSent) {
      return res.status(500).json({
        message: "Error generating defaulters export.",
        ...(process.env.NODE_ENV === "development" ? { error: error.message } : {}),
      });
    }
    if (!res.writableEnded) {
      res.destroy(error);
    }
  }
};

// =====================================================================
// 4. GET /api/export/students/directory (Admin Only)
// =====================================================================
exports.exportStudentDirectory = async (req, res) => {
  try {
    const {
      academicSessionId,
      classSectionId,
      departmentId,
      semester,
      status,
    } = req.query;

    const studentQuery = {};

    if (academicSessionId) {
      if (!isValidObjectId(academicSessionId)) {
        return res.status(400).json({ message: "Invalid academicSessionId format." });
      }
      studentQuery.academicSessionId = academicSessionId;
    }

    if (classSectionId) {
      if (!isValidObjectId(classSectionId)) {
        return res.status(400).json({ message: "Invalid classSectionId format." });
      }
      studentQuery.classSectionId = classSectionId;
    }

    if (semester !== undefined && semester !== null && semester !== "") {
      studentQuery.semester = Number(semester);
    }

    if (status) {
      studentQuery.status = status;
    }

    // Filter by departmentId if provided
    if (departmentId) {
      if (!isValidObjectId(departmentId)) {
        return res.status(400).json({ message: "Invalid departmentId format." });
      }
      const deptClasses = await ClassSection.find({ departmentId }).select("_id");
      const deptClassIds = deptClasses.map((c) => c._id);
      if (studentQuery.classSectionId) {
        // If both classSectionId and departmentId are passed, verify classSection belongs to dept
        const classMatch = deptClassIds.some(
          (id) => id.toString() === studentQuery.classSectionId.toString()
        );
        if (!classMatch) {
          studentQuery.classSectionId = new mongoose.Types.ObjectId(); // yields empty result
        }
      } else {
        studentQuery.classSectionId = { $in: deptClassIds };
      }
    }

    const headers = [
      "Roll No",
      "Full Name",
      "Email",
      "Phone",
      "Department",
      "Semester",
      "Section",
      "Academic Session",
      "Status",
    ];

    const cursor = Student.find(studentQuery)
      .populate("academicSessionId", "name")
      .populate({
        path: "classSectionId",
        select: "name departmentId section semester",
        populate: { path: "departmentId", select: "name code" },
      })
      .sort({ rollNo: 1 })
      .cursor();

    const filename = `student_directory_${new Date().toISOString().slice(0, 10)}.csv`;

    await streamCsvResponse(res, {
      filename,
      headers,
      cursor,
      transformRow: (doc) => [
        doc.rollNo || "",
        doc.name || "",
        doc.email || "",
        doc.phone || "",
        doc.classSectionId?.departmentId?.name || "",
        doc.semester != null ? doc.semester : (doc.classSectionId?.semester ?? ""),
        doc.section || doc.classSectionId?.section || "",
        doc.academicSessionId?.name || "",
        doc.status || "Active",
      ],
    });

    await logBestEffortAuditEvent({
      actorUserId: req.user?.userId || null,
      actorRole: req.user?.role || "anonymous",
      action: "EXPORT_STUDENT_DIRECTORY",
      entityType: "Student",
      entityId: classSectionId || null,
      metadata: {
        academicSessionId: academicSessionId || null,
        classSectionId: classSectionId || null,
        departmentId: departmentId || null,
        semester: semester || null,
        status: status || null,
      },
    });
  } catch (error) {
    console.error("Export student directory error:", error?.message || error);
    if (!res.headersSent) {
      return res.status(500).json({
        message: "Error generating student directory export.",
        ...(process.env.NODE_ENV === "development" ? { error: error.message } : {}),
      });
    }
    if (!res.writableEnded) {
      res.destroy(error);
    }
  }
};

// =====================================================================
// 5. GET /api/export/my-attendance (Student Only)
// =====================================================================
exports.exportMyAttendance = async (req, res) => {
  try {
    const { academicSessionId, subjectId, startDate, endDate } = req.query;

    // Strict identity resolution protocol (read-only)
    const result = await resolveStudentIdentity(req.user);
    if (result.error) {
      return res.status(result.error.status).json({
        message: result.error.message,
      });
    }

    const student = result.student;

    const query = { studentId: student._id };

    if (academicSessionId) {
      if (!isValidObjectId(academicSessionId)) {
        return res.status(400).json({ message: "Invalid academicSessionId format." });
      }
      query.academicSessionId = academicSessionId;
    }

    if (subjectId) {
      if (!isValidObjectId(subjectId)) {
        return res.status(400).json({ message: "Invalid subjectId format." });
      }
      query.subjectId = subjectId;
    }

    if (startDate && endDate) {
      if (!isValidDateFormat(startDate) || !isValidDateFormat(endDate)) {
        return res.status(400).json({ message: "Invalid date format. Expected YYYY-MM-DD." });
      }
      query.date = { $gte: startDate, $lte: endDate };
    } else if (startDate) {
      if (!isValidDateFormat(startDate)) {
        return res.status(400).json({ message: "Invalid startDate format. Expected YYYY-MM-DD." });
      }
      query.date = { $gte: startDate };
    } else if (endDate) {
      if (!isValidDateFormat(endDate)) {
        return res.status(400).json({ message: "Invalid endDate format. Expected YYYY-MM-DD." });
      }
      query.date = { $lte: endDate };
    }

    const headers = [
      "Date",
      "Day",
      "Period",
      "Subject Code",
      "Subject Name",
      "Status",
      "Remarks",
    ];

    const cursor = Attendance.find(query)
      .populate("subjectId", "name code")
      .sort({ date: -1, periodNumber: 1 })
      .cursor();

    const filename = `my_attendance_${student.rollNo}_${new Date().toISOString().slice(0, 10)}.csv`;

    await streamCsvResponse(res, {
      filename,
      headers,
      cursor,
      transformRow: (doc) => [
        doc.date || "",
        doc.date ? getDayOfWeek(doc.date) : "",
        doc.periodNumber != null ? `P${doc.periodNumber}` : "",
        doc.subjectId?.code || "",
        doc.subjectId?.name || "",
        doc.status || "",
        doc.remarks || "",
      ],
    });

    await logBestEffortAuditEvent({
      actorUserId: req.user?.userId || null,
      actorRole: req.user?.role || "student",
      action: "EXPORT_STUDENT_LEDGER",
      entityType: "Student",
      entityId: student._id,
      metadata: {
        studentId: student._id,
        rollNo: student.rollNo,
        academicSessionId: academicSessionId || null,
        subjectId: subjectId || null,
      },
    });
  } catch (error) {
    console.error("Export my attendance error:", error?.message || error);
    if (!res.headersSent) {
      return res.status(500).json({
        message: "Error generating personal attendance export.",
        ...(process.env.NODE_ENV === "development" ? { error: error.message } : {}),
      });
    }
    if (!res.writableEnded) {
      res.destroy(error);
    }
  }
};
