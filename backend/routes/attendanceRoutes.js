const express = require("express");
const Attendance = require("../models/Attendance");
const Student = require("../models/Student");
const authorize = require("../middleware/authorize");
const periodController = require("../controllers/periodAttendanceController");

const router = express.Router();
router.use(express.json());

// =====================================================================
// PHASE 2C: PERIOD-WISE ATTENDANCE ENDPOINTS
// =====================================================================

// 1. Bulk Period Attendance Save (Admin & Teacher with Assignment Scoping)
router.post(
  "/period/save-bulk",
  authorize("admin", "teacher"),
  periodController.saveBulkPeriodAttendance
);

// 2. Period Attendance Roster (Admin & Teacher with Assignment Scoping)
router.get(
  "/period",
  authorize("admin", "teacher"),
  periodController.getPeriodRoster
);

// 3. Period-Wise Reports & Defaulter List (Admin & Teacher with Assignment Scoping)
router.get(
  "/reports/period-wise",
  authorize("admin", "teacher"),
  periodController.getPeriodWiseReports
);

// 4. Student Portal Scoped Period Attendance (Authenticated Student)
router.get(
  "/my-period-attendance",
  authorize("student", "admin", "teacher"),
  periodController.getMyPeriodAttendance
);

// 5. Individual Student Attendance Summary & 75% Calculation
router.get(
  "/student/:id/summary",
  authorize("admin", "teacher", "student"),
  periodController.getStudentSummary
);

// =====================================================================
// LEGACY ATTENDANCE ENDPOINTS (Preserved for Backward Compatibility)
// =====================================================================

// Get Logged-in Student's Own Legacy Daily Attendance & Stats
router.get("/my-attendance", authorize("student", "teacher", "admin"), async (req, res) => {
  try {
    const student = await Student.findOne({ email: req.user.email });

    if (!student) {
      return res.status(200).json({
        student: null,
        message: "No student roster profile found for this email address.",
        stats: {
          total: 0,
          present: 0,
          absent: 0,
          percentage: "0.0",
        },
        attendance: [],
      });
    }

    const records = await Attendance.find({ studentId: student._id }).sort({ date: -1 });

    const total = records.length;
    const present = records.filter((r) => r.status === "Present").length;
    const absent = records.filter((r) => r.status === "Absent").length;
    const percentage = total > 0 ? ((present / total) * 100).toFixed(1) : "0.0";

    res.status(200).json({
      student: {
        id: student._id,
        name: student.name,
        rollNo: student.rollNo,
        className: student.className,
        email: student.email,
      },
      stats: {
        total,
        present,
        absent,
        percentage,
      },
      attendance: records,
    });
  } catch (error) {
    console.log("Error fetching my-attendance:", error);
    res.status(500).json({
      message: "Error fetching attendance",
      error: error.message,
    });
  }
});

// Save or Update Legacy Attendance (Daily)
router.post("/save", authorize("admin", "teacher"), async (req, res) => {
  try {
    const { studentId, date, status } = req.body;

    if (!studentId || !date || !status) {
      return res.status(400).json({
        message: "studentId, date, and status are required fields.",
      });
    }

    const attendance = await Attendance.findOneAndUpdate(
      {
        studentId: studentId,
        date: date,
      },
      {
        $set: {
          status: status,
          isLegacy: true,
        },
      },
      {
        upsert: true,
        returnDocument: "after",
      }
    );

    res.status(200).json({
      message: "Attendance saved successfully",
      attendance: attendance,
    });
  } catch (error) {
    console.log("Save attendance error:", error);

    res.status(500).json({
      message: "Error saving attendance",
      error: error.message,
    });
  }
});

// Get Attendance by Date (Daily)
router.get("/date/:date", authorize("admin", "teacher"), async (req, res) => {
  try {
    const attendance = await Attendance.find({
      date: req.params.date,
    }).populate("studentId", "name rollNo className");

    res.status(200).json(attendance);
  } catch (error) {
    console.log("Error fetching attendance by date:", error);

    res.status(500).json({
      message: "Error fetching attendance",
      error: error.message,
    });
  }
});

// Get All Attendance (Admin and Teacher)
router.get("/", authorize("admin", "teacher"), async (req, res) => {
  try {
    const attendance = await Attendance.find().populate(
      "studentId",
      "name rollNo className"
    );

    res.status(200).json(attendance);
  } catch (error) {
    res.status(500).json({
      message: "Error fetching attendance",
      error: error.message,
    });
  }
});

module.exports = router;
