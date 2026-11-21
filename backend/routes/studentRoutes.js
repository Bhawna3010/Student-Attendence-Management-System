const express = require("express");
const Student = require("../models/Student");
const AcademicSession = require("../models/AcademicSession");
const ClassSection = require("../models/ClassSection");
const TeacherAssignment = require("../models/TeacherAssignment");
const TimetableSlot = require("../models/TimetableSlot");
const User = require("../models/User");
const authorize = require("../middleware/authorize");
const { isValidObjectId, escapeRegex } = require("../utils/validators");
const { recordAuditEvent, runInTransaction } = require("../utils/auditLogger");

const router = express.Router();

// =====================================================================
// 1. GET /api/students/profile/me (Student's Own Profile)
// =====================================================================
// Relies on verified JWT userId/email; resolves identity securely
router.get(
  "/profile/me",
  authorize("student", "teacher", "admin"),
  async (req, res) => {
    try {
      let student = null;

      // 1. Try finding by userId first (preferred secure link)
      if (req.user.userId) {
        student = await Student.findOne({ userId: req.user.userId })
          .populate("classSectionId", "name degree semester section")
          .populate("academicSessionId", "name isCurrent");
      }

      // 2. If not found by userId, fallback to normalized email lookup
      if (!student && req.user.email) {
        const normalizedEmail = req.user.email.trim();
        const candidates = await Student.find({
          email: new RegExp(`^${escapeRegex(normalizedEmail)}$`, "i"),
        });

        if (candidates.length === 1) {
          const candidate = candidates[0];

          // If already linked to another user, block access to prevent identity hijacking
          if (
            candidate.userId &&
            req.user.userId &&
            candidate.userId.toString() !== req.user.userId.toString()
          ) {
            return res.status(403).json({
              message: "Student profile is already linked to another user account.",
            });
          }

          // Safely link unlinked student to current user account if role is student
          if (!candidate.userId && req.user.userId && req.user.role === "student") {
            try {
              await runInTransaction(async (session) => {
                const s = await Student.findById(candidate._id).session(session);
                if (s && !s.userId) {
                  s.userId = req.user.userId;
                  await s.save({ session });
                  await recordAuditEvent(session, {
                    actorUserId: req.user.userId,
                    actorRole: req.user.role,
                    action: "STUDENT_IDENTITY_LINK",
                    entityType: "Student",
                    entityId: s._id,
                    metadata: {
                      studentId: s._id,
                      userId: req.user.userId,
                      rollNo: s.rollNo,
                      type: "SELF_RESOLVE_AUTO_LINK",
                    },
                  });
                }
              });
            } catch (linkErr) {
              console.error("Auto-linking failed:", linkErr.message);
              // Non-fatal for read if concurrency conflict occurs
            }
          }

          student = await Student.findById(candidate._id)
            .populate("classSectionId", "name degree semester section")
            .populate("academicSessionId", "name isCurrent");
        } else if (candidates.length > 1) {
          return res.status(409).json({
            message: "Multiple student profiles match your email address. Please contact the administrator.",
          });
        }
      }

      if (!student) {
        return res.status(404).json({
          message: "No student profile found linked to your account email.",
          email: req.user.email,
        });
      }

      res.status(200).json(student);
    } catch (error) {
      res.status(500).json({
        message: "Error fetching student profile",
        error: error.message,
      });
    }
  }
);

// =====================================================================
// 2. GET /api/students/:id (Student Detail with Scoping & IDOR Prevention)
// =====================================================================
router.get(
  "/:id",
  authorize("admin", "teacher", "student"),
  async (req, res) => {
    try {
      if (!isValidObjectId(req.params.id)) {
        return res.status(400).json({ message: "Invalid student ID format." });
      }

      const student = await Student.findById(req.params.id)
        .populate("classSectionId", "name degree semester section")
        .populate("academicSessionId", "name isCurrent");

      if (!student) {
        return res.status(404).json({ message: "Student not found." });
      }

      // Student Role: Can only view their own record
      if (req.user.role === "student") {
        if (!student.email || student.email.toLowerCase() !== req.user.email.toLowerCase()) {
          return res.status(403).json({
            message: "Access denied: You can only view your own student record.",
          });
        }
        return res.status(200).json(student);
      }

      // Teacher Role: Strict Class Scoping
      if (req.user.role === "teacher") {
        if (!student.classSectionId) {
          return res.status(403).json({
            message: "Access denied: Student is not assigned to any active class section.",
          });
        }

        let teacherUserId = req.user.userId || req.user.id || req.user._id;
        if (!teacherUserId && req.user.email) {
          const u = await User.findOne({
            email: new RegExp(`^${escapeRegex(req.user.email)}$`, "i"),
          });
          if (u) teacherUserId = u._id;
        }

        const studentClassId = student.classSectionId._id || student.classSectionId;

        const [assignment, timetableAssigned] = await Promise.all([
          TeacherAssignment.findOne({
            teacherId: teacherUserId,
            classSectionId: studentClassId,
            status: "Active",
          }),
          TimetableSlot.findOne({
            teacherId: teacherUserId,
            classSectionId: studentClassId,
            status: "Active",
          }),
        ]);

        if (!assignment && !timetableAssigned) {
          return res.status(403).json({
            message: "Access denied: You are not assigned to teach this student's class.",
          });
        }

        return res.status(200).json(student);
      }

      // Admin Role: Full directory access
      res.status(200).json(student);
    } catch (error) {
      res.status(500).json({
        message: "Error fetching student details",
        error: error.message,
      });
    }
  }
);

// =====================================================================
// 3. GET /api/students (List Students with Scoping & Academic Filtering)
// =====================================================================
// Accessible by Admin (all students) and Teacher (strictly assigned classes)
router.get("/", authorize("admin", "teacher"), async (req, res) => {
  try {
    const { classSectionId, academicSessionId, status, search } = req.query;
    const query = {};

    if (academicSessionId) {
      if (!isValidObjectId(academicSessionId)) {
        return res.status(400).json({ message: "Invalid academicSessionId format." });
      }
      query.academicSessionId = academicSessionId;
    }

    if (status) {
      query.status = status;
    }

    if (search && typeof search === "string" && search.trim()) {
      const term = escapeRegex(search.trim());
      query.$or = [
        { name: new RegExp(term, "i") },
        { rollNo: new RegExp(term, "i") },
        { email: new RegExp(term, "i") },
      ];
    }

    // Role-Based Filtering
    if (req.user.role === "teacher") {
      let teacherUserId = req.user.userId || req.user.id || req.user._id;
      if (!teacherUserId && req.user.email) {
        const u = await User.findOne({
          email: new RegExp(`^${escapeRegex(req.user.email)}$`, "i"),
        });
        if (u) teacherUserId = u._id;
      }

      // Query active assignments and timetable slots for this teacher
      const [assignments, timetableSlots] = await Promise.all([
        TeacherAssignment.find({ teacherId: teacherUserId, status: "Active" }),
        TimetableSlot.find({ teacherId: teacherUserId, status: "Active" }),
      ]);

      const assignedClassSet = new Set();
      assignments.forEach((a) => {
        if (a.classSectionId) assignedClassSet.add(a.classSectionId.toString());
      });
      timetableSlots.forEach((t) => {
        if (t.classSectionId) assignedClassSet.add(t.classSectionId.toString());
      });

      const assignedClassIds = Array.from(assignedClassSet);

      // If teacher has no assigned classes, return empty roster
      if (assignedClassIds.length === 0) {
        return res.status(200).json([]);
      }

      // If teacher supplied a specific classSectionId in query, verify authorization
      if (classSectionId) {
        if (!isValidObjectId(classSectionId)) {
          return res.status(400).json({ message: "Invalid classSectionId format." });
        }
        if (!assignedClassSet.has(classSectionId.toString())) {
          return res.status(403).json({
            message: "Access denied: You are not assigned to teach this class section.",
          });
        }
        query.classSectionId = classSectionId;
      } else {
        // Otherwise, restrict to all assigned classes
        query.classSectionId = { $in: assignedClassIds };
      }
    } else {
      // Admin: can filter by classSectionId if provided
      if (classSectionId) {
        if (!isValidObjectId(classSectionId)) {
          return res.status(400).json({ message: "Invalid classSectionId format." });
        }
        query.classSectionId = classSectionId;
      }
    }

    const students = await Student.find(query)
      .populate("classSectionId", "name degree semester section capacity status")
      .populate("academicSessionId", "name isCurrent status")
      .sort({ rollNo: 1 });

    res.status(200).json(students);
  } catch (error) {
    res.status(500).json({
      message: "Error fetching students",
      error: error.message,
    });
  }
});

// =====================================================================
// 4. POST /api/students/add (Enroll Student — Admin Only)
// =====================================================================
router.post("/add", authorize("admin"), async (req, res) => {
  try {
    const {
      name,
      rollNo,
      email,
      className,
      academicSessionId,
      classSectionId,
      status,
    } = req.body;

    if (!name || !rollNo) {
      return res.status(400).json({
        message: "Student name and roll number are required.",
      });
    }

    // Check duplicate roll number (case-insensitive)
    const existingRoll = await Student.findOne({
      rollNo: new RegExp("^" + escapeRegex(rollNo.trim()) + "$", "i"),
    });
    if (existingRoll) {
      return res.status(409).json({
        message: `Student with roll number "${rollNo.trim()}" already exists.`,
      });
    }

    let resolvedClassName = className ? className.trim() : "";
    let resolvedSemester = null;
    let resolvedSection = null;
    let validSessionId = null;
    let validClassId = null;

    // Academic Reference Validation
    if (classSectionId || academicSessionId) {
      if (!academicSessionId || !isValidObjectId(academicSessionId)) {
        return res.status(400).json({
          message: "A valid academicSessionId is required when enrolling into an academic class.",
        });
      }
      if (!classSectionId || !isValidObjectId(classSectionId)) {
        return res.status(400).json({
          message: "A valid classSectionId is required when enrolling into an academic class.",
        });
      }

      // Verify academic session exists and is active/upcoming
      const session = await AcademicSession.findById(academicSessionId);
      if (!session) {
        return res.status(404).json({
          message: "Academic Session not found.",
        });
      }
      if (session.status !== "Active" && session.status !== "Upcoming") {
        return res.status(400).json({
          message: `Academic Session "${session.name}" is archived or inactive.`,
        });
      }

      // Verify class section exists and is active
      const classSec = await ClassSection.findById(classSectionId);
      if (!classSec) {
        return res.status(404).json({
          message: "Class Section not found.",
        });
      }
      if (classSec.status !== "Active") {
        return res.status(400).json({
          message: `Class Section "${classSec.name}" is archived or inactive.`,
        });
      }

      // Verify class section belongs to the selected academic session
      if (classSec.academicSessionId.toString() !== session._id.toString()) {
        return res.status(400).json({
          message: `Class Section "${classSec.name}" does not belong to Academic Session "${session.name}".`,
        });
      }

      validSessionId = session._id;
      validClassId = classSec._id;
      resolvedClassName = classSec.name;
      resolvedSemester = classSec.semester;
      resolvedSection = classSec.section;
    } else {
      // Legacy fallback (when older tests send plain className without academic refs)
      if (!resolvedClassName) {
        return res.status(400).json({
          message: "Either a valid classSectionId or a className must be provided.",
        });
      }
    }

    let savedStudent;
    await runInTransaction(async (session) => {
      const student = new Student({
        name: name.trim(),
        rollNo: rollNo.trim(),
        email: email ? email.trim().toLowerCase() : `${rollNo.trim().toLowerCase()}@example.com`,
        className: resolvedClassName,
        academicSessionId: validSessionId,
        classSectionId: validClassId,
        semester: resolvedSemester,
        section: resolvedSection,
        status: status || "Active",
      });

      savedStudent = await student.save({ session });

      await recordAuditEvent(session, {
        actorUserId: req.user.userId,
        actorRole: req.user.role,
        action: "STUDENT_ENROLL",
        entityType: "Student",
        entityId: savedStudent._id,
        metadata: {
          name: savedStudent.name,
          rollNo: savedStudent.rollNo,
          email: savedStudent.email,
          classSectionId: savedStudent.classSectionId,
          academicSessionId: savedStudent.academicSessionId,
          status: savedStudent.status,
        },
      });
    });

    res.status(201).json({
      message: "Student added successfully",
      student: savedStudent,
    });
  } catch (error) {
    const status = error.statusCode || 500;
    res.status(status).json({
      message: error.message || "Error adding student",
      error: error.message,
    });
  }
});

// =====================================================================
// 5. PUT /api/students/:id (Update Student — Admin Only)
// =====================================================================
router.put("/:id", authorize("admin"), async (req, res) => {
  try {
    if (!isValidObjectId(req.params.id)) {
      return res.status(400).json({ message: "Invalid student ID format." });
    }

    const {
      name,
      rollNo,
      email,
      className,
      academicSessionId,
      classSectionId,
      status,
    } = req.body;

    let updatedStudent;
    await runInTransaction(async (session) => {
      const student = await Student.findById(req.params.id).session(session);
      if (!student) {
        const err = new Error("Student not found");
        err.statusCode = 404;
        throw err;
      }

      // Check duplicate roll number if modified
      if (rollNo && rollNo.trim().toLowerCase() !== student.rollNo.toLowerCase()) {
        const existing = await Student.findOne({
          _id: { $ne: student._id },
          rollNo: new RegExp("^" + escapeRegex(rollNo.trim()) + "$", "i"),
        }).session(session);
        if (existing) {
          const err = new Error(`Another student with roll number "${rollNo.trim()}" already exists.`);
          err.statusCode = 409;
          throw err;
        }
        student.rollNo = rollNo.trim();
      }

      if (name) student.name = name.trim();
      if (email) student.email = email.trim().toLowerCase();
      if (status) student.status = status;

      // Academic Reference Validation
      if (classSectionId || academicSessionId) {
        const targetSessionId = academicSessionId || student.academicSessionId;
        const targetClassId = classSectionId || student.classSectionId;

        if (!targetSessionId || !isValidObjectId(targetSessionId)) {
          const err = new Error("A valid academicSessionId is required when assigning a class section.");
          err.statusCode = 400;
          throw err;
        }
        if (!targetClassId || !isValidObjectId(targetClassId)) {
          const err = new Error("A valid classSectionId is required.");
          err.statusCode = 400;
          throw err;
        }

        const [sessionDoc, classSec] = await Promise.all([
          AcademicSession.findById(targetSessionId).session(session),
          ClassSection.findById(targetClassId).session(session),
        ]);

        if (!sessionDoc) {
          const err = new Error("Academic Session not found.");
          err.statusCode = 404;
          throw err;
        }
        if (sessionDoc.status !== "Active" && sessionDoc.status !== "Upcoming") {
          const err = new Error(`Academic Session "${sessionDoc.name}" is archived or inactive.`);
          err.statusCode = 400;
          throw err;
        }

        if (!classSec) {
          const err = new Error("Class Section not found.");
          err.statusCode = 404;
          throw err;
        }
        if (classSec.status !== "Active") {
          const err = new Error(`Class Section "${classSec.name}" is archived or inactive.`);
          err.statusCode = 400;
          throw err;
        }

        if (classSec.academicSessionId.toString() !== sessionDoc._id.toString()) {
          const err = new Error(`Class Section "${classSec.name}" does not belong to Academic Session "${sessionDoc.name}".`);
          err.statusCode = 400;
          throw err;
        }

        student.academicSessionId = sessionDoc._id;
        student.classSectionId = classSec._id;
        student.className = classSec.name;
        student.semester = classSec.semester;
        student.section = classSec.section;
      } else if (className && !student.classSectionId) {
        // Legacy className update
        student.className = className.trim();
      }

      updatedStudent = await student.save({ session });

      await recordAuditEvent(session, {
        actorUserId: req.user.userId,
        actorRole: req.user.role,
        action: "STUDENT_UPDATE",
        entityType: "Student",
        entityId: updatedStudent._id,
        metadata: {
          name: updatedStudent.name,
          rollNo: updatedStudent.rollNo,
          email: updatedStudent.email,
          classSectionId: updatedStudent.classSectionId,
          academicSessionId: updatedStudent.academicSessionId,
          status: updatedStudent.status,
        },
      });
    });

    res.status(200).json({
      message: "Student updated successfully",
      student: updatedStudent,
    });
  } catch (error) {
    const status = error.statusCode || 500;
    res.status(status).json({
      message: error.message || "Error updating student",
      error: error.message,
    });
  }
});

// =====================================================================
// 6. DELETE /api/students/:id (Delete Student — Admin Only)
// =====================================================================
router.delete("/:id", authorize("admin"), async (req, res) => {
  try {
    if (!isValidObjectId(req.params.id)) {
      return res.status(400).json({ message: "Invalid student ID format." });
    }

    await runInTransaction(async (session) => {
      const student = await Student.findByIdAndDelete(req.params.id, { session });
      if (!student) {
        const err = new Error("Student not found");
        err.statusCode = 404;
        throw err;
      }

      await recordAuditEvent(session, {
        actorUserId: req.user.userId,
        actorRole: req.user.role,
        action: "STUDENT_DELETE",
        entityType: "Student",
        entityId: student._id,
        metadata: {
          name: student.name,
          rollNo: student.rollNo,
          email: student.email,
          classSectionId: student.classSectionId,
        },
      });
    });

    res.status(200).json({
      message: "Student deleted successfully",
    });
  } catch (error) {
    const status = error.statusCode || 500;
    res.status(status).json({
      message: error.message || "Error deleting student",
      error: error.message,
    });
  }
});

// =====================================================================
// 7. POST /api/students/:id/link-user (Admin Manual Identity Link)
// =====================================================================
router.post("/:id/link-user", authorize("admin"), async (req, res) => {
  try {
    const { id } = req.params;
    const { userId } = req.body;

    if (!isValidObjectId(id)) {
      return res.status(400).json({ message: "Invalid student ID format." });
    }
    if (!userId || !isValidObjectId(userId)) {
      return res.status(400).json({ message: "Valid userId is required." });
    }

    let linkedStudent;
    await runInTransaction(async (session) => {
      const student = await Student.findById(id).session(session);
      if (!student) {
        const err = new Error("Student not found.");
        err.statusCode = 404;
        throw err;
      }

      if (student.userId && student.userId.toString() !== userId.toString()) {
        const err = new Error("Student is already linked to a different user account.");
        err.statusCode = 409;
        throw err;
      }

      const targetUser = await User.findById(userId).session(session);
      if (!targetUser) {
        const err = new Error("Target user not found.");
        err.statusCode = 404;
        throw err;
      }

      if (targetUser.role !== "student") {
        const err = new Error("Target user must have 'student' role to be linked to a student roster record.");
        err.statusCode = 400;
        throw err;
      }

      const existingLinkedStudent = await Student.findOne({
        userId: targetUser._id,
        _id: { $ne: student._id },
      }).session(session);

      if (existingLinkedStudent) {
        const err = new Error("Target user is already linked to another student roster record.");
        err.statusCode = 409;
        throw err;
      }

      student.userId = targetUser._id;
      await student.save({ session });

      await recordAuditEvent(session, {
        actorUserId: req.user.userId,
        actorRole: req.user.role,
        action: "STUDENT_IDENTITY_LINK",
        entityType: "Student",
        entityId: student._id,
        metadata: {
          studentId: student._id,
          userId: targetUser._id,
          rollNo: student.rollNo,
          adminUserId: req.user.userId,
          type: "ADMIN_MANUAL_LINK",
        },
      });

      linkedStudent = student;
    });

    res.status(200).json({
      message: "Student linked to user account successfully.",
      student: linkedStudent,
    });
  } catch (error) {
    const status = error.statusCode || 500;
    res.status(status).json({
      message: error.message || "Error linking student to user account.",
      error: error.message,
    });
  }
});

module.exports = router;
