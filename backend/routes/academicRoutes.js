const express = require("express");
const authorize = require("../middleware/authorize");
const academicController = require("../controllers/academicController");

const router = express.Router();

// =====================================================================
// 1. ACADEMIC SESSIONS ROUTES
// =====================================================================
router.post(
  "/sessions",
  authorize("admin"),
  academicController.createSession
);
router.get(
  "/sessions",
  authorize("admin", "teacher"),
  academicController.getSessions
);
router.get(
  "/sessions/:id",
  authorize("admin", "teacher"),
  academicController.getSessionById
);
router.put(
  "/sessions/:id",
  authorize("admin"),
  academicController.updateSession
);
router.put(
  "/sessions/:id/activate",
  authorize("admin"),
  academicController.activateSession
);
router.delete(
  "/sessions/:id",
  authorize("admin"),
  academicController.deleteSession
);

// =====================================================================
// 2. DEPARTMENTS ROUTES
// =====================================================================
router.post(
  "/departments",
  authorize("admin"),
  academicController.createDepartment
);
router.get(
  "/departments",
  authorize("admin", "teacher"),
  academicController.getDepartments
);
router.get(
  "/departments/:id",
  authorize("admin", "teacher"),
  academicController.getDepartmentById
);
router.put(
  "/departments/:id",
  authorize("admin"),
  academicController.updateDepartment
);
router.delete(
  "/departments/:id",
  authorize("admin"),
  academicController.deleteDepartment
);

// =====================================================================
// 3. CLASS SECTIONS ROUTES
// =====================================================================
router.post(
  "/classes",
  authorize("admin"),
  academicController.createClassSection
);
router.get(
  "/classes",
  authorize("admin", "teacher"),
  academicController.getClassSections
);
router.get(
  "/classes/:id",
  authorize("admin", "teacher"),
  academicController.getClassSectionById
);
router.get(
  "/classes/:id/students",
  authorize("admin", "teacher"),
  academicController.getClassSectionStudents
);
router.put(
  "/classes/:id",
  authorize("admin"),
  academicController.updateClassSection
);
router.delete(
  "/classes/:id",
  authorize("admin"),
  academicController.deleteClassSection
);

// =====================================================================
// 4. SUBJECTS ROUTES
// =====================================================================
router.post(
  "/subjects",
  authorize("admin"),
  academicController.createSubject
);
router.get(
  "/subjects",
  authorize("admin", "teacher"),
  academicController.getSubjects
);
router.get(
  "/subjects/:id",
  authorize("admin", "teacher"),
  academicController.getSubjectById
);
router.put(
  "/subjects/:id",
  authorize("admin"),
  academicController.updateSubject
);
router.delete(
  "/subjects/:id",
  authorize("admin"),
  academicController.deleteSubject
);

// =====================================================================
// 5. PERIOD SLOTS ROUTES
// =====================================================================
router.post(
  "/period-slots",
  authorize("admin"),
  academicController.createPeriodSlot
);
router.get(
  "/period-slots",
  authorize("admin", "teacher"),
  academicController.getPeriodSlots
);
router.get(
  "/period-slots/:id",
  authorize("admin", "teacher"),
  academicController.getPeriodSlotById
);
router.put(
  "/period-slots/:id",
  authorize("admin"),
  academicController.updatePeriodSlot
);
router.delete(
  "/period-slots/:id",
  authorize("admin"),
  academicController.deletePeriodSlot
);

// =====================================================================
// 6. TEACHER ASSIGNMENTS ROUTES
// =====================================================================
router.post(
  "/teacher-assignments",
  authorize("admin"),
  academicController.createTeacherAssignment
);
router.get(
  "/teacher-assignments",
  authorize("admin", "teacher"),
  academicController.getTeacherAssignments
);
router.get(
  "/teacher-assignments/:id",
  authorize("admin", "teacher"),
  academicController.getTeacherAssignmentById
);
router.put(
  "/teacher-assignments/:id",
  authorize("admin"),
  academicController.updateTeacherAssignment
);
router.delete(
  "/teacher-assignments/:id",
  authorize("admin"),
  academicController.deleteTeacherAssignment
);

module.exports = router;
