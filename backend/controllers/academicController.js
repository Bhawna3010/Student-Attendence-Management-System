const AcademicSession = require("../models/AcademicSession");
const Department = require("../models/Department");
const ClassSection = require("../models/ClassSection");
const Subject = require("../models/Subject");
const PeriodSlot = require("../models/PeriodSlot");
const TeacherAssignment = require("../models/TeacherAssignment");
const TimetableSlot = require("../models/TimetableSlot");
const Student = require("../models/Student");
const User = require("../models/User");
const { recordAuditEvent, runInTransaction } = require("../utils/auditLogger");

const {
  isValidObjectId,
  isValidDateRange,
  isValidTimeRange,
  escapeRegex,
} = require("../utils/validators");

// =====================================================================
// 1. ACADEMIC SESSIONS CONTROLLERS
// =====================================================================

// Create Academic Session (Admin Only)
exports.createSession = async (req, res) => {
  try {
    const { name, startDate, endDate, isCurrent, status } = req.body;

    if (!name || !startDate || !endDate) {
      return res.status(400).json({
        message: "Session name, start date, and end date are required.",
      });
    }

    if (!isValidDateRange(startDate, endDate)) {
      return res.status(400).json({
        message: "Invalid date range: Start date must be earlier than end date.",
      });
    }

    const trimmedName = name.trim();
    const existing = await AcademicSession.findOne({
      name: new RegExp(`^${escapeRegex(trimmedName)}$`, "i"),
    });

    if (existing) {
      return res.status(409).json({
        message: `Academic Session "${trimmedName}" already exists.`,
      });
    }

    let createdSession;
    await runInTransaction(async (session) => {
      // If marked current, unset current flag on all other sessions
      if (isCurrent === true) {
        await AcademicSession.updateMany({}, { $set: { isCurrent: false } }, { session });
      }

      const academicSession = new AcademicSession({
        name: trimmedName,
        startDate: new Date(startDate),
        endDate: new Date(endDate),
        isCurrent: Boolean(isCurrent),
        status: status || "Active",
      });

      await academicSession.save({ session });

      await recordAuditEvent(session, {
        actorUserId: req.user?.userId || null,
        actorRole: req.user?.role || "admin",
        action: "SESSION_CREATE",
        entityType: "AcademicSession",
        entityId: academicSession._id,
        metadata: {
          name: academicSession.name,
          startDate: academicSession.startDate,
          endDate: academicSession.endDate,
          isCurrent: academicSession.isCurrent,
          status: academicSession.status,
        },
      });

      createdSession = academicSession;
    });

    res.status(201).json({
      message: "Academic Session created successfully.",
      session: createdSession,
    });
  } catch (error) {
    const status = error.statusCode || 500;
    res.status(status).json({ message: error.message || "Error creating session", error: error.message });
  }
};

// List Academic Sessions
exports.getSessions = async (req, res) => {
  try {
    const query = {};
    if (req.query.status) {
      query.status = req.query.status;
    }
    const sessions = await AcademicSession.find(query).sort({ startDate: -1 });
    res.status(200).json(sessions);
  } catch (error) {
    res.status(500).json({ message: "Error fetching sessions", error: error.message });
  }
};

// Get Session by ID
exports.getSessionById = async (req, res) => {
  try {
    if (!isValidObjectId(req.params.id)) {
      return res.status(400).json({ message: "Invalid session ID format." });
    }

    const session = await AcademicSession.findById(req.params.id);
    if (!session) {
      return res.status(404).json({ message: "Academic Session not found." });
    }

    res.status(200).json(session);
  } catch (error) {
    res.status(500).json({ message: "Error fetching session", error: error.message });
  }
};

// Update Academic Session (Admin Only)
exports.updateSession = async (req, res) => {
  try {
    if (!isValidObjectId(req.params.id)) {
      return res.status(400).json({ message: "Invalid session ID format." });
    }

    const { name, startDate, endDate, isCurrent, status } = req.body;

    let updatedSession;
    await runInTransaction(async (session) => {
      const academicSession = await AcademicSession.findById(req.params.id).session(session);
      if (!academicSession) {
        const err = new Error("Academic Session not found.");
        err.statusCode = 404;
        throw err;
      }

      if (name) {
        const trimmedName = name.trim();
        const existing = await AcademicSession.findOne({
          name: new RegExp(`^${escapeRegex(trimmedName)}$`, "i"),
          _id: { $ne: academicSession._id },
        }).session(session);
        if (existing) {
          const err = new Error(`Academic Session "${trimmedName}" already exists.`);
          err.statusCode = 409;
          throw err;
        }
        academicSession.name = trimmedName;
      }

      const effectiveStart = startDate ? new Date(startDate) : academicSession.startDate;
      const effectiveEnd = endDate ? new Date(endDate) : academicSession.endDate;

      if (!isValidDateRange(effectiveStart, effectiveEnd)) {
        const err = new Error("Invalid date range: Start date must be earlier than end date.");
        err.statusCode = 400;
        throw err;
      }

      academicSession.startDate = effectiveStart;
      academicSession.endDate = effectiveEnd;

      if (isCurrent !== undefined) {
        if (isCurrent === true) {
          await AcademicSession.updateMany(
            { _id: { $ne: academicSession._id } },
            { $set: { isCurrent: false } },
            { session }
          );
        }
        academicSession.isCurrent = Boolean(isCurrent);
      }

      if (status) {
        academicSession.status = status;
      }

      await academicSession.save({ session });

      await recordAuditEvent(session, {
        actorUserId: req.user?.userId || null,
        actorRole: req.user?.role || "admin",
        action: "SESSION_UPDATE",
        entityType: "AcademicSession",
        entityId: academicSession._id,
        metadata: {
          name: academicSession.name,
          startDate: academicSession.startDate,
          endDate: academicSession.endDate,
          isCurrent: academicSession.isCurrent,
          status: academicSession.status,
        },
      });

      updatedSession = academicSession;
    });

    res.status(200).json({
      message: "Academic Session updated successfully.",
      session: updatedSession,
    });
  } catch (error) {
    const status = error.statusCode || 500;
    res.status(status).json({ message: error.message || "Error updating session", error: error.message });
  }
};

// Activate Session (Admin Only)
exports.activateSession = async (req, res) => {
  try {
    if (!isValidObjectId(req.params.id)) {
      return res.status(400).json({ message: "Invalid session ID format." });
    }

    let activatedSession;
    await runInTransaction(async (session) => {
      const academicSession = await AcademicSession.findById(req.params.id).session(session);
      if (!academicSession) {
        const err = new Error("Academic Session not found.");
        err.statusCode = 404;
        throw err;
      }

      await AcademicSession.updateMany({}, { $set: { isCurrent: false } }, { session });
      academicSession.isCurrent = true;
      academicSession.status = "Active";
      await academicSession.save({ session });

      await recordAuditEvent(session, {
        actorUserId: req.user?.userId || null,
        actorRole: req.user?.role || "admin",
        action: "SESSION_ACTIVATE",
        entityType: "AcademicSession",
        entityId: academicSession._id,
        metadata: {
          name: academicSession.name,
        },
      });

      activatedSession = academicSession;
    });

    res.status(200).json({
      message: `Academic Session "${activatedSession.name}" is now the active session.`,
      session: activatedSession,
    });
  } catch (error) {
    const status = error.statusCode || 500;
    res.status(status).json({ message: error.message || "Error activating session", error: error.message });
  }
};

// Safe Soft Delete / Archive Session (Admin Only)
exports.deleteSession = async (req, res) => {
  try {
    if (!isValidObjectId(req.params.id)) {
      return res.status(400).json({ message: "Invalid session ID format." });
    }

    let archivedSession;
    let hasClasses = false;
    await runInTransaction(async (session) => {
      const academicSession = await AcademicSession.findById(req.params.id).session(session);
      if (!academicSession) {
        const err = new Error("Academic Session not found.");
        err.statusCode = 404;
        throw err;
      }

      // Check if referenced by classes
      const classCount = await ClassSection.countDocuments({
        academicSessionId: academicSession._id,
        status: { $ne: "Archived" },
      }).session(session);

      if (classCount > 0) {
        hasClasses = true;
      }

      academicSession.status = "Archived";
      academicSession.isCurrent = false;
      await academicSession.save({ session });

      await recordAuditEvent(session, {
        actorUserId: req.user?.userId || null,
        actorRole: req.user?.role || "admin",
        action: "SESSION_DELETE",
        entityType: "AcademicSession",
        entityId: academicSession._id,
        metadata: {
          name: academicSession.name,
          softDeleted: true,
          hadClasses: hasClasses,
        },
      });

      archivedSession = academicSession;
    });

    const msg = hasClasses
      ? `Academic Session "${archivedSession.name}" has active class sections. It has been safely archived instead of deleted.`
      : `Academic Session "${archivedSession.name}" has been archived.`;

    res.status(200).json({
      message: msg,
      session: archivedSession,
      softDeleted: true,
    });
  } catch (error) {
    const status = error.statusCode || 500;
    res.status(status).json({ message: error.message || "Error archiving session", error: error.message });
  }
};

// =====================================================================
// 2. DEPARTMENTS CONTROLLERS
// =====================================================================

// Create Department (Admin Only)
exports.createDepartment = async (req, res) => {
  try {
    const { name, code, description } = req.body;

    if (!name || !code) {
      return res.status(400).json({
        message: "Department name and code are required.",
      });
    }

    const upperCode = code.trim().toUpperCase();
    const existing = await Department.findOne({ code: upperCode });
    if (existing) {
      return res.status(409).json({
        message: `Department with code "${upperCode}" already exists.`,
      });
    }

    let createdDepartment;
    await runInTransaction(async (session) => {
      const department = new Department({
        name: name.trim(),
        code: upperCode,
        description: (description || "").trim(),
        status: "Active",
      });

      await department.save({ session });

      await recordAuditEvent(session, {
        actorUserId: req.user?.userId || null,
        actorRole: req.user?.role || "admin",
        action: "DEPT_CREATE",
        entityType: "Department",
        entityId: department._id,
        metadata: {
          name: department.name,
          code: department.code,
          status: department.status,
        },
      });

      createdDepartment = department;
    });

    res.status(201).json({
      message: "Department created successfully.",
      department: createdDepartment,
    });
  } catch (error) {
    const status = error.statusCode || 500;
    res.status(status).json({ message: error.message || "Error creating department", error: error.message });
  }
};

// List Departments
exports.getDepartments = async (req, res) => {
  try {
    const query = {};
    if (req.query.status) {
      query.status = req.query.status;
    } else if (req.user?.role !== "admin") {
      query.status = "Active";
    }
    const departments = await Department.find(query).sort({ code: 1 });
    res.status(200).json(departments);
  } catch (error) {
    res.status(500).json({ message: "Error fetching departments", error: error.message });
  }
};

// Get Department by ID
exports.getDepartmentById = async (req, res) => {
  try {
    if (!isValidObjectId(req.params.id)) {
      return res.status(400).json({ message: "Invalid department ID format." });
    }

    const department = await Department.findById(req.params.id);
    if (!department) {
      return res.status(404).json({ message: "Department not found." });
    }

    res.status(200).json(department);
  } catch (error) {
    res.status(500).json({ message: "Error fetching department", error: error.message });
  }
};

// Update Department (Admin Only)
exports.updateDepartment = async (req, res) => {
  try {
    if (!isValidObjectId(req.params.id)) {
      return res.status(400).json({ message: "Invalid department ID format." });
    }

    const { name, code, description, status } = req.body;

    let updatedDepartment;
    await runInTransaction(async (session) => {
      const department = await Department.findById(req.params.id).session(session);
      if (!department) {
        const err = new Error("Department not found.");
        err.statusCode = 404;
        throw err;
      }

      if (code) {
        const upperCode = code.trim().toUpperCase();
        const existing = await Department.findOne({
          code: upperCode,
          _id: { $ne: department._id },
        }).session(session);
        if (existing) {
          const err = new Error(`Department with code "${upperCode}" already exists.`);
          err.statusCode = 409;
          throw err;
        }
        department.code = upperCode;
      }

      if (name) department.name = name.trim();
      if (description !== undefined) department.description = description.trim();
      if (status) department.status = status;

      await department.save({ session });

      await recordAuditEvent(session, {
        actorUserId: req.user?.userId || null,
        actorRole: req.user?.role || "admin",
        action: "DEPT_UPDATE",
        entityType: "Department",
        entityId: department._id,
        metadata: {
          name: department.name,
          code: department.code,
          status: department.status,
        },
      });

      updatedDepartment = department;
    });

    res.status(200).json({
      message: "Department updated successfully.",
      department: updatedDepartment,
    });
  } catch (error) {
    const status = error.statusCode || 500;
    res.status(status).json({ message: error.message || "Error updating department", error: error.message });
  }
};

// Safe Soft Delete Department (Admin Only)
exports.deleteDepartment = async (req, res) => {
  try {
    if (!isValidObjectId(req.params.id)) {
      return res.status(400).json({ message: "Invalid department ID format." });
    }

    let deletedDepartment;
    await runInTransaction(async (session) => {
      const department = await Department.findById(req.params.id).session(session);
      if (!department) {
        const err = new Error("Department not found.");
        err.statusCode = 404;
        throw err;
      }

      // Soft delete by setting status to Inactive
      department.status = "Inactive";
      await department.save({ session });

      await recordAuditEvent(session, {
        actorUserId: req.user?.userId || null,
        actorRole: req.user?.role || "admin",
        action: "DEPT_DELETE",
        entityType: "Department",
        entityId: department._id,
        metadata: {
          name: department.name,
          code: department.code,
          softDeleted: true,
        },
      });

      deletedDepartment = department;
    });

    res.status(200).json({
      message: `Department "${deletedDepartment.name}" (${deletedDepartment.code}) has been set to Inactive.`,
      department: deletedDepartment,
      softDeleted: true,
    });
  } catch (error) {
    const status = error.statusCode || 500;
    res.status(status).json({ message: error.message || "Error deleting department", error: error.message });
  }
};

// =====================================================================
// 3. CLASS SECTIONS CONTROLLERS
// =====================================================================

// Helper to check if a teacher is authorized to access a given ClassSection
async function isTeacherAssignedToClass(teacherUserId, classSectionId) {
  const hasAssignment = await TeacherAssignment.exists({
    teacherId: teacherUserId,
    classSectionId: classSectionId,
    status: "Active",
  });
  if (hasAssignment) return true;

  const hasTimetableSlot = await TimetableSlot.exists({
    teacherId: teacherUserId,
    classSectionId: classSectionId,
    status: "Active",
  });
  return Boolean(hasTimetableSlot);
}

// Create Class Section (Admin Only)
exports.createClassSection = async (req, res) => {
  try {
    const {
      academicSessionId,
      departmentId,
      degree,
      year,
      semester,
      section,
      name,
      capacity,
    } = req.body;

    if (!academicSessionId || !departmentId || !degree || !year || !semester || !section) {
      return res.status(400).json({
        message: "academicSessionId, departmentId, degree, year, semester, and section are required.",
      });
    }

    if (!isValidObjectId(academicSessionId) || !isValidObjectId(departmentId)) {
      return res.status(400).json({ message: "Invalid session or department ID format." });
    }

    // Verify session and department exist
    const sessionDoc = await AcademicSession.findById(academicSessionId);
    if (!sessionDoc) {
      return res.status(404).json({ message: "Referenced Academic Session not found." });
    }

    const department = await Department.findById(departmentId);
    if (!department) {
      return res.status(404).json({ message: "Referenced Department not found." });
    }

    const upperSection = section.trim().toUpperCase();

    // Check compound uniqueness
    const existing = await ClassSection.findOne({
      academicSessionId,
      departmentId,
      semester,
      section: upperSection,
    });

    if (existing) {
      return res.status(409).json({
        message: `Class Section for Department "${department.code}", Semester ${semester}, Section "${upperSection}" already exists in this session.`,
      });
    }

    const formattedName =
      (name && name.trim()) ||
      `${degree.trim()} ${department.code} - Sem ${semester} (Sec ${upperSection})`;

    let createdClassSection;
    await runInTransaction(async (session) => {
      const classSection = new ClassSection({
        academicSessionId,
        departmentId,
        degree: degree.trim(),
        year: Number(year),
        semester: Number(semester),
        section: upperSection,
        name: formattedName,
        capacity: capacity ? Number(capacity) : 60,
        status: "Active",
      });

      await classSection.save({ session });

      await recordAuditEvent(session, {
        actorUserId: req.user?.userId || null,
        actorRole: req.user?.role || "admin",
        action: "CLASS_CREATE",
        entityType: "ClassSection",
        entityId: classSection._id,
        metadata: {
          name: classSection.name,
          academicSessionId: classSection.academicSessionId,
          departmentId: classSection.departmentId,
          semester: classSection.semester,
          section: classSection.section,
        },
      });

      createdClassSection = classSection;
    });

    res.status(201).json({
      message: "Class Section created successfully.",
      classSection: createdClassSection,
    });
  } catch (error) {
    const status = error.statusCode || 500;
    res.status(status).json({ message: error.message || "Error creating class section", error: error.message });
  }
};

// List Class Sections (Admin: all; Teacher: strictly scoped to assigned classes)
exports.getClassSections = async (req, res) => {
  try {
    const query = {};
    if (req.query.academicSessionId && isValidObjectId(req.query.academicSessionId)) {
      query.academicSessionId = req.query.academicSessionId;
    }
    if (req.query.departmentId && isValidObjectId(req.query.departmentId)) {
      query.departmentId = req.query.departmentId;
    }
    if (req.query.semester) {
      query.semester = Number(req.query.semester);
    }

    // Teacher Scoping Rule:
    // Teachers can only view class sections where they have active assignments or timetable slots
    if (req.user?.role === "teacher") {
      const teacherUserId = req.user.userId;
      const assignments = await TeacherAssignment.find({
        teacherId: teacherUserId,
        status: "Active",
      }).select("classSectionId");

      const timetableSlots = await TimetableSlot.find({
        teacherId: teacherUserId,
        status: "Active",
      }).select("classSectionId");

      const allowedClassIds = [
        ...new Set([
          ...assignments.map((a) => a.classSectionId.toString()),
          ...timetableSlots.map((t) => t.classSectionId.toString()),
        ]),
      ];

      query._id = { $in: allowedClassIds };
      query.status = "Active";
    }

    const classSections = await ClassSection.find(query)
      .populate("departmentId", "name code")
      .populate("academicSessionId", "name isCurrent")
      .sort({ semester: 1, section: 1 });

    res.status(200).json(classSections);
  } catch (error) {
    res.status(500).json({ message: "Error fetching class sections", error: error.message });
  }
};

// Get Class Section by ID
exports.getClassSectionById = async (req, res) => {
  try {
    if (!isValidObjectId(req.params.id)) {
      return res.status(400).json({ message: "Invalid class section ID format." });
    }

    // Teacher Scoping Check (IDOR prevention)
    if (req.user?.role === "teacher") {
      const authorized = await isTeacherAssignedToClass(req.user.userId, req.params.id);
      if (!authorized) {
        return res.status(403).json({
          message: "Forbidden. You are not assigned to this class section.",
        });
      }
    }

    const classSection = await ClassSection.findById(req.params.id)
      .populate("departmentId", "name code")
      .populate("academicSessionId", "name isCurrent");

    if (!classSection) {
      return res.status(404).json({ message: "Class Section not found." });
    }

    res.status(200).json(classSection);
  } catch (error) {
    res.status(500).json({ message: "Error fetching class section", error: error.message });
  }
};

// Get Students Enrolled in Class Section (Teacher scoped)
exports.getClassSectionStudents = async (req, res) => {
  try {
    if (!isValidObjectId(req.params.id)) {
      return res.status(400).json({ message: "Invalid class section ID format." });
    }

    // Teacher Scoping Check (IDOR prevention)
    if (req.user?.role === "teacher") {
      const authorized = await isTeacherAssignedToClass(req.user.userId, req.params.id);
      if (!authorized) {
        return res.status(403).json({
          message: "Forbidden. You are not assigned to view students in this class section.",
        });
      }
    }

    const classSection = await ClassSection.findById(req.params.id);
    if (!classSection) {
      return res.status(404).json({ message: "Class Section not found." });
    }

    // Query students linked to this section
    const students = await Student.find({
      classSectionId: classSection._id,
    }).sort({ rollNo: 1 });

    res.status(200).json({
      classSection: {
        id: classSection._id,
        name: classSection.name,
        semester: classSection.semester,
        section: classSection.section,
      },
      totalStudents: students.length,
      students,
    });
  } catch (error) {
    res.status(500).json({ message: "Error fetching class section students", error: error.message });
  }
};

// Update Class Section (Admin Only)
exports.updateClassSection = async (req, res) => {
  try {
    if (!isValidObjectId(req.params.id)) {
      return res.status(400).json({ message: "Invalid class section ID format." });
    }

    const { degree, year, semester, section, name, capacity, status } = req.body;

    let updatedClassSection;
    await runInTransaction(async (session) => {
      const classSection = await ClassSection.findById(req.params.id).session(session);
      if (!classSection) {
        const err = new Error("Class Section not found.");
        err.statusCode = 404;
        throw err;
      }

      if (section || semester) {
        const targetSem = semester ? Number(semester) : classSection.semester;
        const targetSec = section ? section.trim().toUpperCase() : classSection.section;

        const existing = await ClassSection.findOne({
          academicSessionId: classSection.academicSessionId,
          departmentId: classSection.departmentId,
          semester: targetSem,
          section: targetSec,
          _id: { $ne: classSection._id },
        }).session(session);

        if (existing) {
          const err = new Error(`Class Section for Semester ${targetSem}, Section "${targetSec}" already exists in this session.`);
          err.statusCode = 409;
          throw err;
        }

        classSection.semester = targetSem;
        classSection.section = targetSec;
      }

      if (degree) classSection.degree = degree.trim();
      if (year) classSection.year = Number(year);
      if (name) classSection.name = name.trim();
      if (capacity) classSection.capacity = Number(capacity);
      if (status) classSection.status = status;

      await classSection.save({ session });

      await recordAuditEvent(session, {
        actorUserId: req.user?.userId || null,
        actorRole: req.user?.role || "admin",
        action: "CLASS_UPDATE",
        entityType: "ClassSection",
        entityId: classSection._id,
        metadata: {
          name: classSection.name,
          semester: classSection.semester,
          section: classSection.section,
          status: classSection.status,
        },
      });

      updatedClassSection = classSection;
    });

    res.status(200).json({
      message: "Class Section updated successfully.",
      classSection: updatedClassSection,
    });
  } catch (error) {
    const status = error.statusCode || 500;
    res.status(status).json({ message: error.message || "Error updating class section", error: error.message });
  }
};

// Safe Soft Delete Class Section (Admin Only)
exports.deleteClassSection = async (req, res) => {
  try {
    if (!isValidObjectId(req.params.id)) {
      return res.status(400).json({ message: "Invalid class section ID format." });
    }

    let archivedClassSection;
    await runInTransaction(async (session) => {
      const classSection = await ClassSection.findById(req.params.id).session(session);
      if (!classSection) {
        const err = new Error("Class Section not found.");
        err.statusCode = 404;
        throw err;
      }

      classSection.status = "Archived";
      await classSection.save({ session });

      await recordAuditEvent(session, {
        actorUserId: req.user?.userId || null,
        actorRole: req.user?.role || "admin",
        action: "CLASS_DELETE",
        entityType: "ClassSection",
        entityId: classSection._id,
        metadata: {
          name: classSection.name,
          softDeleted: true,
        },
      });

      archivedClassSection = classSection;
    });

    res.status(200).json({
      message: `Class Section "${archivedClassSection.name}" has been safely archived.`,
      classSection: archivedClassSection,
      softDeleted: true,
    });
  } catch (error) {
    const status = error.statusCode || 500;
    res.status(status).json({ message: error.message || "Error archiving class section", error: error.message });
  }
};

// =====================================================================
// 4. SUBJECTS CONTROLLERS
// =====================================================================

// Helper to check if a teacher is authorized to access a given Subject
async function isTeacherAssignedToSubject(teacherUserId, subjectId) {
  const hasAssignment = await TeacherAssignment.exists({
    teacherId: teacherUserId,
    subjectId: subjectId,
    status: "Active",
  });
  if (hasAssignment) return true;

  const hasTimetableSlot = await TimetableSlot.exists({
    teacherId: teacherUserId,
    subjectId: subjectId,
    status: "Active",
  });
  return Boolean(hasTimetableSlot);
}

// Create Subject (Admin Only)
exports.createSubject = async (req, res) => {
  try {
    const {
      name,
      code,
      departmentId,
      semester,
      type,
      credits,
      weeklyLectures,
    } = req.body;

    if (!name || !code || !departmentId || !semester) {
      return res.status(400).json({
        message: "name, code, departmentId, and semester are required fields.",
      });
    }

    if (!isValidObjectId(departmentId)) {
      return res.status(400).json({ message: "Invalid department ID format." });
    }

    const department = await Department.findById(departmentId);
    if (!department) {
      return res.status(404).json({ message: "Referenced Department not found." });
    }

    const upperCode = code.trim().toUpperCase();

    // Check duplicate code in same department
    const existing = await Subject.findOne({
      code: upperCode,
      departmentId,
    });

    if (existing) {
      return res.status(409).json({
        message: `Subject with code "${upperCode}" already exists in Department "${department.code}".`,
      });
    }

    let createdSubject;
    await runInTransaction(async (session) => {
      const subject = new Subject({
        name: name.trim(),
        code: upperCode,
        departmentId,
        semester: Number(semester),
        type: type || "Theory",
        credits: credits ? Number(credits) : 4,
        weeklyLectures: weeklyLectures ? Number(weeklyLectures) : 3,
        status: "Active",
      });

      await subject.save({ session });

      await recordAuditEvent(session, {
        actorUserId: req.user?.userId || null,
        actorRole: req.user?.role || "admin",
        action: "SUBJECT_CREATE",
        entityType: "Subject",
        entityId: subject._id,
        metadata: {
          name: subject.name,
          code: subject.code,
          departmentId: subject.departmentId,
          semester: subject.semester,
        },
      });

      createdSubject = subject;
    });

    res.status(201).json({
      message: "Subject created successfully.",
      subject: createdSubject,
    });
  } catch (error) {
    const status = error.statusCode || 500;
    res.status(status).json({ message: error.message || "Error creating subject", error: error.message });
  }
};

// List Subjects (Admin: all or filtered; Teacher: strictly scoped to assigned subjects)
exports.getSubjects = async (req, res) => {
  try {
    const query = {};
    if (req.query.departmentId && isValidObjectId(req.query.departmentId)) {
      query.departmentId = req.query.departmentId;
    }
    if (req.query.semester) {
      query.semester = Number(req.query.semester);
    }
    if (req.query.type) {
      query.type = req.query.type;
    }

    // Teacher Scoping Rule:
    if (req.user?.role === "teacher") {
      const teacherUserId = req.user.userId;
      const assignments = await TeacherAssignment.find({
        teacherId: teacherUserId,
        status: "Active",
      }).select("subjectId");

      const timetableSlots = await TimetableSlot.find({
        teacherId: teacherUserId,
        status: "Active",
      }).select("subjectId");

      const allowedSubjectIds = [
        ...new Set([
          ...assignments.map((a) => a.subjectId.toString()),
          ...timetableSlots.map((t) => t.subjectId.toString()),
        ]),
      ];

      query._id = { $in: allowedSubjectIds };
      query.status = "Active";
    }

    const subjects = await Subject.find(query)
      .populate("departmentId", "name code")
      .sort({ semester: 1, code: 1 });

    res.status(200).json(subjects);
  } catch (error) {
    res.status(500).json({ message: "Error fetching subjects", error: error.message });
  }
};

// Get Subject by ID
exports.getSubjectById = async (req, res) => {
  try {
    if (!isValidObjectId(req.params.id)) {
      return res.status(400).json({ message: "Invalid subject ID format." });
    }

    // Teacher Scoping Check (IDOR prevention)
    if (req.user?.role === "teacher") {
      const authorized = await isTeacherAssignedToSubject(req.user.userId, req.params.id);
      if (!authorized) {
        return res.status(403).json({
          message: "Forbidden. You are not assigned to this subject.",
        });
      }
    }

    const subject = await Subject.findById(req.params.id).populate("departmentId", "name code");
    if (!subject) {
      return res.status(404).json({ message: "Subject not found." });
    }

    res.status(200).json(subject);
  } catch (error) {
    res.status(500).json({ message: "Error fetching subject", error: error.message });
  }
};

// Update Subject (Admin Only)
exports.updateSubject = async (req, res) => {
  try {
    if (!isValidObjectId(req.params.id)) {
      return res.status(400).json({ message: "Invalid subject ID format." });
    }

    const { name, code, semester, type, credits, weeklyLectures, status } = req.body;

    let updatedSubject;
    await runInTransaction(async (session) => {
      const subject = await Subject.findById(req.params.id).session(session);
      if (!subject) {
        const err = new Error("Subject not found.");
        err.statusCode = 404;
        throw err;
      }

      if (code) {
        const upperCode = code.trim().toUpperCase();
        const existing = await Subject.findOne({
          code: upperCode,
          departmentId: subject.departmentId,
          _id: { $ne: subject._id },
        }).session(session);
        if (existing) {
          const err = new Error(`Subject with code "${upperCode}" already exists in this department.`);
          err.statusCode = 409;
          throw err;
        }
        subject.code = upperCode;
      }

      if (name) subject.name = name.trim();
      if (semester) subject.semester = Number(semester);
      if (type) subject.type = type;
      if (credits) subject.credits = Number(credits);
      if (weeklyLectures) subject.weeklyLectures = Number(weeklyLectures);
      if (status) subject.status = status;

      await subject.save({ session });

      await recordAuditEvent(session, {
        actorUserId: req.user?.userId || null,
        actorRole: req.user?.role || "admin",
        action: "SUBJECT_UPDATE",
        entityType: "Subject",
        entityId: subject._id,
        metadata: {
          name: subject.name,
          code: subject.code,
          status: subject.status,
        },
      });

      updatedSubject = subject;
    });

    res.status(200).json({
      message: "Subject updated successfully.",
      subject: updatedSubject,
    });
  } catch (error) {
    const status = error.statusCode || 500;
    res.status(status).json({ message: error.message || "Error updating subject", error: error.message });
  }
};

// Safe Soft Delete Subject (Admin Only)
exports.deleteSubject = async (req, res) => {
  try {
    if (!isValidObjectId(req.params.id)) {
      return res.status(400).json({ message: "Invalid subject ID format." });
    }

    let deletedSubject;
    await runInTransaction(async (session) => {
      const subject = await Subject.findById(req.params.id).session(session);
      if (!subject) {
        const err = new Error("Subject not found.");
        err.statusCode = 404;
        throw err;
      }

      subject.status = "Inactive";
      await subject.save({ session });

      await recordAuditEvent(session, {
        actorUserId: req.user?.userId || null,
        actorRole: req.user?.role || "admin",
        action: "SUBJECT_DELETE",
        entityType: "Subject",
        entityId: subject._id,
        metadata: {
          name: subject.name,
          code: subject.code,
          softDeleted: true,
        },
      });

      deletedSubject = subject;
    });

    res.status(200).json({
      message: `Subject "${deletedSubject.name}" (${deletedSubject.code}) has been set to Inactive.`,
      subject: deletedSubject,
      softDeleted: true,
    });
  } catch (error) {
    const status = error.statusCode || 500;
    res.status(status).json({ message: error.message || "Error deleting subject", error: error.message });
  }
};

// =====================================================================
// 5. PERIOD SLOTS CONTROLLERS
// =====================================================================

// Create Period Slot (Admin Only)
exports.createPeriodSlot = async (req, res) => {
  try {
    const { periodNumber, name, startTime, endTime, isBreak } = req.body;

    if (periodNumber === undefined || !name || !startTime || !endTime) {
      return res.status(400).json({
        message: "periodNumber, name, startTime, and endTime are required.",
      });
    }

    if (!isValidTimeRange(startTime, endTime)) {
      return res.status(400).json({
        message: "Invalid time range: startTime must be earlier than endTime, in 24-hour HH:mm format.",
      });
    }

    const existing = await PeriodSlot.findOne({ periodNumber: Number(periodNumber) });
    if (existing) {
      return res.status(409).json({
        message: `Period Slot number ${periodNumber} already exists.`,
      });
    }

    let createdSlot;
    await runInTransaction(async (session) => {
      const slot = new PeriodSlot({
        periodNumber: Number(periodNumber),
        name: name.trim(),
        startTime: startTime.trim(),
        endTime: endTime.trim(),
        isBreak: Boolean(isBreak),
        status: "Active",
      });

      await slot.save({ session });

      await recordAuditEvent(session, {
        actorUserId: req.user?.userId || null,
        actorRole: req.user?.role || "admin",
        action: "PERIOD_SLOT_CREATE",
        entityType: "PeriodSlot",
        entityId: slot._id,
        metadata: {
          periodNumber: slot.periodNumber,
          name: slot.name,
          startTime: slot.startTime,
          endTime: slot.endTime,
          isBreak: slot.isBreak,
        },
      });

      createdSlot = slot;
    });

    res.status(201).json({
      message: "Period Slot created successfully.",
      slot: createdSlot,
    });
  } catch (error) {
    const status = error.statusCode || 500;
    res.status(status).json({ message: error.message || "Error creating period slot", error: error.message });
  }
};

// List Period Slots
exports.getPeriodSlots = async (req, res) => {
  try {
    const query = {};
    if (req.query.status) {
      query.status = req.query.status;
    }
    const slots = await PeriodSlot.find(query).sort({ periodNumber: 1 });
    res.status(200).json(slots);
  } catch (error) {
    res.status(500).json({ message: "Error fetching period slots", error: error.message });
  }
};

// Get Period Slot by ID
exports.getPeriodSlotById = async (req, res) => {
  try {
    if (!isValidObjectId(req.params.id)) {
      return res.status(400).json({ message: "Invalid period slot ID format." });
    }

    const slot = await PeriodSlot.findById(req.params.id);
    if (!slot) {
      return res.status(404).json({ message: "Period Slot not found." });
    }

    res.status(200).json(slot);
  } catch (error) {
    res.status(500).json({ message: "Error fetching period slot", error: error.message });
  }
};

// Update Period Slot (Admin Only)
exports.updatePeriodSlot = async (req, res) => {
  try {
    if (!isValidObjectId(req.params.id)) {
      return res.status(400).json({ message: "Invalid period slot ID format." });
    }

    const { periodNumber, name, startTime, endTime, isBreak, status } = req.body;

    let updatedSlot;
    await runInTransaction(async (session) => {
      const slot = await PeriodSlot.findById(req.params.id).session(session);
      if (!slot) {
        const err = new Error("Period Slot not found.");
        err.statusCode = 404;
        throw err;
      }

      if (periodNumber !== undefined && Number(periodNumber) !== slot.periodNumber) {
        const existing = await PeriodSlot.findOne({
          periodNumber: Number(periodNumber),
          _id: { $ne: slot._id },
        }).session(session);
        if (existing) {
          const err = new Error(`Period Slot number ${periodNumber} already exists.`);
          err.statusCode = 409;
          throw err;
        }
        slot.periodNumber = Number(periodNumber);
      }

      const effectiveStart = startTime ? startTime.trim() : slot.startTime;
      const effectiveEnd = endTime ? endTime.trim() : slot.endTime;

      if (!isValidTimeRange(effectiveStart, effectiveEnd)) {
        const err = new Error("Invalid time range: startTime must be earlier than endTime, in 24-hour HH:mm format.");
        err.statusCode = 400;
        throw err;
      }

      slot.startTime = effectiveStart;
      slot.endTime = effectiveEnd;

      if (name) slot.name = name.trim();
      if (isBreak !== undefined) slot.isBreak = Boolean(isBreak);
      if (status) slot.status = status;

      await slot.save({ session });

      await recordAuditEvent(session, {
        actorUserId: req.user?.userId || null,
        actorRole: req.user?.role || "admin",
        action: "PERIOD_SLOT_UPDATE",
        entityType: "PeriodSlot",
        entityId: slot._id,
        metadata: {
          periodNumber: slot.periodNumber,
          name: slot.name,
          startTime: slot.startTime,
          endTime: slot.endTime,
          status: slot.status,
        },
      });

      updatedSlot = slot;
    });

    res.status(200).json({
      message: "Period Slot updated successfully.",
      slot: updatedSlot,
    });
  } catch (error) {
    const status = error.statusCode || 500;
    res.status(status).json({ message: error.message || "Error updating period slot", error: error.message });
  }
};

// Safe Soft Delete Period Slot (Admin Only)
exports.deletePeriodSlot = async (req, res) => {
  try {
    if (!isValidObjectId(req.params.id)) {
      return res.status(400).json({ message: "Invalid period slot ID format." });
    }

    let deletedSlot;
    await runInTransaction(async (session) => {
      const slot = await PeriodSlot.findById(req.params.id).session(session);
      if (!slot) {
        const err = new Error("Period Slot not found.");
        err.statusCode = 404;
        throw err;
      }

      slot.status = "Inactive";
      await slot.save({ session });

      await recordAuditEvent(session, {
        actorUserId: req.user?.userId || null,
        actorRole: req.user?.role || "admin",
        action: "PERIOD_SLOT_DELETE",
        entityType: "PeriodSlot",
        entityId: slot._id,
        metadata: {
          periodNumber: slot.periodNumber,
          name: slot.name,
          softDeleted: true,
        },
      });

      deletedSlot = slot;
    });

    res.status(200).json({
      message: `Period Slot ${deletedSlot.periodNumber} (${deletedSlot.name}) set to Inactive.`,
      slot: deletedSlot,
      softDeleted: true,
    });
  } catch (error) {
    const status = error.statusCode || 500;
    res.status(status).json({ message: error.message || "Error deleting period slot", error: error.message });
  }
};

// =====================================================================
// 6. TEACHER ASSIGNMENTS CONTROLLERS
// =====================================================================

// Create Teacher Assignment (Admin Only)
exports.createTeacherAssignment = async (req, res) => {
  try {
    const { teacherId, classSectionId, subjectId, academicSessionId, isPrimary } = req.body;

    if (!teacherId || !classSectionId || !subjectId || !academicSessionId) {
      return res.status(400).json({
        message: "teacherId, classSectionId, subjectId, and academicSessionId are required.",
      });
    }

    if (
      !isValidObjectId(teacherId) ||
      !isValidObjectId(classSectionId) ||
      !isValidObjectId(subjectId) ||
      !isValidObjectId(academicSessionId)
    ) {
      return res.status(400).json({ message: "Invalid ID format in assignment payload." });
    }

    // Verify teacher exists and has teacher/admin role
    const teacherUser = await User.findById(teacherId);
    if (!teacherUser) {
      return res.status(404).json({ message: "Teacher account not found." });
    }
    if (!["teacher", "admin"].includes(teacherUser.role)) {
      return res.status(400).json({
        message: "Target user is a student and cannot be assigned as faculty.",
      });
    }
    if (teacherUser.role === "teacher" && teacherUser.isApproved === false) {
      return res.status(403).json({
        message: "Teacher account is pending approval and cannot be assigned courses.",
      });
    }

    // Verify class, subject, and session exist
    const [classSection, subject, sessionDoc] = await Promise.all([
      ClassSection.findById(classSectionId),
      Subject.findById(subjectId),
      AcademicSession.findById(academicSessionId),
    ]);

    if (!classSection) {
      return res.status(404).json({ message: "Class Section not found." });
    }
    if (!subject) {
      return res.status(404).json({ message: "Subject not found." });
    }
    if (!sessionDoc) {
      return res.status(404).json({ message: "Academic Session not found." });
    }

    // Check duplicate assignment
    const existing = await TeacherAssignment.findOne({
      teacherId,
      classSectionId,
      subjectId,
      academicSessionId,
    });

    if (existing) {
      return res.status(409).json({
        message: `Teacher "${teacherUser.name}" is already assigned to "${subject.name}" for "${classSection.name}".`,
      });
    }

    let createdAssignment;
    await runInTransaction(async (session) => {
      const assignment = new TeacherAssignment({
        teacherId,
        classSectionId,
        subjectId,
        academicSessionId,
        isPrimary: isPrimary !== undefined ? Boolean(isPrimary) : true,
        status: "Active",
      });

      await assignment.save({ session });

      await recordAuditEvent(session, {
        actorUserId: req.user?.userId || null,
        actorRole: req.user?.role || "admin",
        action: "TEACHER_ASSIGN_CREATE",
        entityType: "TeacherAssignment",
        entityId: assignment._id,
        metadata: {
          teacherId: assignment.teacherId,
          classSectionId: assignment.classSectionId,
          subjectId: assignment.subjectId,
          academicSessionId: assignment.academicSessionId,
          isPrimary: assignment.isPrimary,
        },
      });

      createdAssignment = assignment;
    });

    res.status(201).json({
      message: "Teacher assigned successfully.",
      assignment: createdAssignment,
    });
  } catch (error) {
    const status = error.statusCode || 500;
    res.status(status).json({ message: error.message || "Error creating teacher assignment", error: error.message });
  }
};

// List Teacher Assignments (Admin: all or filtered; Teacher: strictly own assignments)
exports.getTeacherAssignments = async (req, res) => {
  try {
    const query = {};

    if (req.user?.role === "teacher") {
      query.teacherId = req.user.userId;
      query.status = "Active";
    } else {
      if (req.query.teacherId && isValidObjectId(req.query.teacherId)) {
        query.teacherId = req.query.teacherId;
      }
      if (req.query.classSectionId && isValidObjectId(req.query.classSectionId)) {
        query.classSectionId = req.query.classSectionId;
      }
      if (req.query.subjectId && isValidObjectId(req.query.subjectId)) {
        query.subjectId = req.query.subjectId;
      }
    }

    const assignments = await TeacherAssignment.find(query)
      .populate("teacherId", "name email role isApproved")
      .populate({
        path: "classSectionId",
        select: "name degree semester section",
        populate: { path: "departmentId", select: "name code" },
      })
      .populate("subjectId", "name code type credits")
      .populate("academicSessionId", "name isCurrent")
      .sort({ createdAt: -1 });

    res.status(200).json(assignments);
  } catch (error) {
    res.status(500).json({ message: "Error fetching teacher assignments", error: error.message });
  }
};

// Get Teacher Assignment by ID
exports.getTeacherAssignmentById = async (req, res) => {
  try {
    if (!isValidObjectId(req.params.id)) {
      return res.status(400).json({ message: "Invalid assignment ID format." });
    }

    const assignment = await TeacherAssignment.findById(req.params.id)
      .populate("teacherId", "name email role isApproved")
      .populate("classSectionId", "name degree semester section")
      .populate("subjectId", "name code type credits")
      .populate("academicSessionId", "name isCurrent");

    if (!assignment) {
      return res.status(404).json({ message: "Teacher Assignment not found." });
    }

    // Teacher Scoping Check (IDOR prevention)
    if (
      req.user?.role === "teacher" &&
      assignment.teacherId?._id?.toString() !== req.user.userId
    ) {
      return res.status(403).json({
        message: "Forbidden. You are not authorized to view this assignment.",
      });
    }

    res.status(200).json(assignment);
  } catch (error) {
    res.status(500).json({ message: "Error fetching teacher assignment", error: error.message });
  }
};

// Update Teacher Assignment (Admin Only)
exports.updateTeacherAssignment = async (req, res) => {
  try {
    if (!isValidObjectId(req.params.id)) {
      return res.status(400).json({ message: "Invalid assignment ID format." });
    }

    const { isPrimary, status } = req.body;

    let updatedAssignment;
    await runInTransaction(async (session) => {
      const assignment = await TeacherAssignment.findById(req.params.id).session(session);
      if (!assignment) {
        const err = new Error("Teacher Assignment not found.");
        err.statusCode = 404;
        throw err;
      }

      if (isPrimary !== undefined) assignment.isPrimary = Boolean(isPrimary);
      if (status) assignment.status = status;

      await assignment.save({ session });

      await recordAuditEvent(session, {
        actorUserId: req.user?.userId || null,
        actorRole: req.user?.role || "admin",
        action: "TEACHER_ASSIGN_UPDATE",
        entityType: "TeacherAssignment",
        entityId: assignment._id,
        metadata: {
          isPrimary: assignment.isPrimary,
          status: assignment.status,
        },
      });

      updatedAssignment = assignment;
    });

    res.status(200).json({
      message: "Teacher Assignment updated successfully.",
      assignment: updatedAssignment,
    });
  } catch (error) {
    const status = error.statusCode || 500;
    res.status(status).json({ message: error.message || "Error updating teacher assignment", error: error.message });
  }
};

// Safe Soft Delete Teacher Assignment (Admin Only)
exports.deleteTeacherAssignment = async (req, res) => {
  try {
    if (!isValidObjectId(req.params.id)) {
      return res.status(400).json({ message: "Invalid assignment ID format." });
    }

    let deletedAssignment;
    await runInTransaction(async (session) => {
      const assignment = await TeacherAssignment.findById(req.params.id).session(session);
      if (!assignment) {
        const err = new Error("Teacher Assignment not found.");
        err.statusCode = 404;
        throw err;
      }

      assignment.status = "Inactive";
      await assignment.save({ session });

      await recordAuditEvent(session, {
        actorUserId: req.user?.userId || null,
        actorRole: req.user?.role || "admin",
        action: "TEACHER_ASSIGN_DELETE",
        entityType: "TeacherAssignment",
        entityId: assignment._id,
        metadata: {
          softDeleted: true,
        },
      });

      deletedAssignment = assignment;
    });

    res.status(200).json({
      message: "Teacher Assignment set to Inactive.",
      assignment: deletedAssignment,
      softDeleted: true,
    });
  } catch (error) {
    const status = error.statusCode || 500;
    res.status(status).json({ message: error.message || "Error deleting teacher assignment", error: error.message });
  }
};
