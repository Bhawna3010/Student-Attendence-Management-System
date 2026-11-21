const express = require("express");
const authorize = require("../middleware/authorize");
const exportController = require("../controllers/exportController");

const router = express.Router();

/**
 * Phase 2E Substep 5A: Backend CSV Export Engine Routes
 * All routes are mounted behind authMiddleware at /api/export in server.js
 */

// 1. Period-wise attendance ledger export (Admin & Teacher)
router.get(
  "/attendance/period-wise",
  authorize("admin", "teacher"),
  exportController.exportPeriodAttendance
);

// 2. Class attendance summary export (Admin & Teacher)
router.get(
  "/attendance/summary",
  authorize("admin", "teacher"),
  exportController.exportAttendanceSummary
);

// 3. Defaulter watchlist export (Admin & Teacher)
router.get(
  "/attendance/defaulters",
  authorize("admin", "teacher"),
  exportController.exportDefaulters
);

// 4. Student directory export (Admin Only)
router.get(
  "/students/directory",
  authorize("admin"),
  exportController.exportStudentDirectory
);

// 5. Personal attendance ledger export (Student Only)
router.get(
  "/my-attendance",
  authorize("student"),
  exportController.exportMyAttendance
);

module.exports = router;
