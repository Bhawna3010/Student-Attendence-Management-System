/**
 * Leave management routes (mounted at /api/leaves behind authMiddleware)
 */
const express = require("express");
const authorize = require("../middleware/authorize");
const leaveController = require("../controllers/leaveController");

const router = express.Router();

// Submit: student (self) or parent (linked child)
router.post("/", authorize("student", "parent"), leaveController.createLeave);

// List (role-scoped) and counts
router.get("/", authorize("admin", "teacher", "student", "parent"), leaveController.listLeaves);
router.get("/stats", authorize("admin", "teacher", "student", "parent"), leaveController.getLeaveStats);

// Review: admin, or teacher assigned to the student's class (checked in controller)
router.put("/:id/decision", authorize("admin", "teacher"), leaveController.decideLeave);

// Cancel: the requester, only while Pending (checked in controller)
router.put("/:id/cancel", authorize("student", "parent"), leaveController.cancelLeave);

module.exports = router;
