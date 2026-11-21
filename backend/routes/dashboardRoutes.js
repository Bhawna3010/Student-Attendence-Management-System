const express = require("express");
const authorize = require("../middleware/authorize");
const dashboardController = require("../controllers/dashboardController");

const router = express.Router();

// 1. Unified Dashboard Stats Endpoint (Dispatches strictly according to JWT role)
router.get(
  "/stats",
  authorize("admin", "teacher", "student"),
  dashboardController.getDashboardStats
);

// 2. Admin-Dedicated Dashboard Route
router.get(
  "/admin",
  authorize("admin"),
  dashboardController.getAdminDashboardData
);

// 3. Teacher-Dedicated Dashboard Route
router.get(
  "/teacher",
  authorize("teacher", "admin"),
  dashboardController.getTeacherDashboardData
);

// 4. Student-Dedicated Dashboard Route
router.get(
  "/student",
  authorize("student", "admin", "teacher"),
  dashboardController.getStudentDashboardData
);

module.exports = router;
