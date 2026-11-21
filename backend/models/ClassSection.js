const mongoose = require("mongoose");

const classSectionSchema = new mongoose.Schema(
  {
    academicSessionId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "AcademicSession",
      required: true,
    },

    departmentId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Department",
      required: true,
    },

    degree: {
      type: String,
      required: true,
      trim: true,
    },

    year: {
      type: Number,
      required: true,
      min: 1,
      max: 6,
    },

    semester: {
      type: Number,
      required: true,
      min: 1,
      max: 12,
    },

    section: {
      type: String,
      required: true,
      trim: true,
      uppercase: true,
      default: "A",
    },

    name: {
      type: String,
      required: true,
      trim: true,
    },

    capacity: {
      type: Number,
      default: 60,
      min: 1,
    },

    status: {
      type: String,
      enum: ["Active", "Archived"],
      default: "Active",
    },
  },
  {
    timestamps: true,
  }
);

// Prevent duplicate class sections in the same academic session, department, and semester
classSectionSchema.index(
  { academicSessionId: 1, departmentId: 1, semester: 1, section: 1 },
  { unique: true }
);

const ClassSection = mongoose.model("ClassSection", classSectionSchema);

module.exports = ClassSection;
