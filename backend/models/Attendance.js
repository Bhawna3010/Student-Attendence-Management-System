const mongoose = require("mongoose");

const attendanceSchema = new mongoose.Schema(
  {
    studentId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Student",
      required: true,
    },

    academicSessionId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "AcademicSession",
      default: null,
    },

    classSectionId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "ClassSection",
      default: null,
    },

    subjectId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Subject",
      default: null,
    },

    periodNumber: {
      type: Number,
      default: null,
    },

    date: {
      type: String,
      required: true,
    },

    status: {
      type: String,
      enum: ["Present", "Absent", "Late", "Excused"],
      required: true,
    },

    markedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      default: null,
    },

    remarks: {
      type: String,
      default: "",
      trim: true,
    },

    isLegacy: {
      type: Boolean,
      default: false,
    },
  },
  {
    timestamps: true,
  }
);

// 1. Period-Wise Unique Constraint:
// A student cannot have duplicate attendance for the same date, subject, and period.
attendanceSchema.index(
  { studentId: 1, date: 1, subjectId: 1, periodNumber: 1 },
  {
    unique: true,
    name: "period_wise_attendance_unique",
    partialFilterExpression: {
      subjectId: { $type: "objectId" },
      periodNumber: { $type: "number" },
    },
  }
);

// 2. Legacy Records Unique Constraint:
// Historical records with isLegacy: true retain uniqueness on { studentId, date }.
attendanceSchema.index(
  { studentId: 1, date: 1 },
  {
    unique: true,
    name: "legacy_attendance_unique",
    partialFilterExpression: { isLegacy: true },
  }
);

// 3. Query Optimization:
// Fast lookup of lecture rosters by class section, subject, date, and period.
attendanceSchema.index(
  { classSectionId: 1, subjectId: 1, date: 1, periodNumber: 1 },
  { name: "class_subject_date_period_idx" }
);

const Attendance = mongoose.model("Attendance", attendanceSchema);

module.exports = Attendance;
