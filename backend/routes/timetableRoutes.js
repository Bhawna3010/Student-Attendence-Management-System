const express = require("express");
const authorize = require("../middleware/authorize");
const timetableController = require("../controllers/timetableController");

const router = express.Router();

// Create Timetable Slot (Admin Only)
router.post(
  "/",
  authorize("admin"),
  timetableController.createTimetableSlot
);

// List Timetable Slots (Admin: all/filter, Teacher: own slots)
router.get(
  "/",
  authorize("admin", "teacher"),
  timetableController.getTimetableSlots
);

// Teacher's Personal Weekly Schedule (Teacher/Admin)
router.get(
  "/my-schedule",
  authorize("teacher", "admin"),
  timetableController.getMySchedule
);

// Class Section Weekly Timetable Matrix (Admin, Assigned Teachers, Enrolled Students)
router.get(
  "/class/:classSectionId",
  authorize("admin", "teacher", "student"),
  timetableController.getClassTimetable
);

// Get Timetable Slot by ID
router.get(
  "/:id",
  authorize("admin", "teacher"),
  timetableController.getTimetableSlotById
);

// Update Timetable Slot (Admin Only)
router.put(
  "/:id",
  authorize("admin"),
  timetableController.updateTimetableSlot
);

// Safe Soft Delete / Cancel Timetable Slot (Admin Only)
router.delete(
  "/:id",
  authorize("admin"),
  timetableController.deleteTimetableSlot
);

module.exports = router;
