/**
 * Analytics routes (mounted at /api/analytics behind authMiddleware)
 *   GET /overview               admin, teacher (teacher scoped to assignments)
 *   GET /student/:studentId     admin, teacher (teacher scoped to assignments)
 */
const express = require("express");
const authorize = require("../middleware/authorize");
const analyticsController = require("../controllers/analyticsController");

const router = express.Router();

router.get("/overview", authorize("admin", "teacher"), analyticsController.getOverview);
router.get("/student/:studentId", authorize("admin", "teacher"), analyticsController.getStudentTrend);

module.exports = router;
