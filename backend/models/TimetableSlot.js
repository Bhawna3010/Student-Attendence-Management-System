const mongoose = require("mongoose");

const timetableSlotSchema = new mongoose.Schema(
  {
    academicSessionId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "AcademicSession",
      required: true,
    },

    classSectionId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "ClassSection",
      required: true,
    },

    subjectId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Subject",
      required: true,
    },

    teacherId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },

    dayOfWeek: {
      type: String,
      enum: ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"],
      required: true,
    },

    periodNumber: {
      type: Number,
      required: true,
      min: 1,
    },

    roomNo: {
      type: String,
      default: "Main Hall",
      trim: true,
    },

    status: {
      type: String,
      enum: ["Active", "Cancelled"],
      default: "Active",
    },
  },
  {
    timestamps: true,
  }
);

// Conflict Prevention 1: A class section cannot have two lectures scheduled in the same period on the same day
timetableSlotSchema.index(
  { academicSessionId: 1, classSectionId: 1, dayOfWeek: 1, periodNumber: 1 },
  { unique: true }
);

// Conflict Prevention 2: A teacher cannot be scheduled for two different classes in the same period on the same day
timetableSlotSchema.index(
  { academicSessionId: 1, teacherId: 1, dayOfWeek: 1, periodNumber: 1 },
  { unique: true }
);

const TimetableSlot = mongoose.model("TimetableSlot", timetableSlotSchema);

module.exports = TimetableSlot;
