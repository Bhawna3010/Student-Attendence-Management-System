const mongoose = require("mongoose");

const subjectSchema = new mongoose.Schema(
  {
    name: {
      type: String,
      required: true,
      trim: true,
    },

    code: {
      type: String,
      required: true,
      uppercase: true,
      trim: true,
    },

    departmentId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Department",
      required: true,
    },

    semester: {
      type: Number,
      required: true,
      min: 1,
      max: 12,
    },

    type: {
      type: String,
      enum: ["Theory", "Practical", "Tutorial", "Lab"],
      default: "Theory",
    },

    credits: {
      type: Number,
      default: 4,
      min: 1,
    },

    weeklyLectures: {
      type: Number,
      default: 3,
      min: 1,
    },

    status: {
      type: String,
      enum: ["Active", "Inactive"],
      default: "Active",
    },
  },
  {
    timestamps: true,
  }
);

// Prevent duplicate subject code in the same department
subjectSchema.index({ code: 1, departmentId: 1 }, { unique: true });

const Subject = mongoose.model("Subject", subjectSchema);

module.exports = Subject;
