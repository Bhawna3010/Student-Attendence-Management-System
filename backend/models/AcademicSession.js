const mongoose = require("mongoose");

const academicSessionSchema = new mongoose.Schema(
  {
    name: {
      type: String,
      required: true,
      unique: true,
      trim: true,
    },

    startDate: {
      type: Date,
      required: true,
    },

    endDate: {
      type: Date,
      required: true,
    },

    isCurrent: {
      type: Boolean,
      default: false,
    },

    status: {
      type: String,
      enum: ["Upcoming", "Active", "Archived"],
      default: "Active",
    },
  },
  {
    timestamps: true,
  }
);

// Ensure index on active status
academicSessionSchema.index({ isCurrent: 1 });

const AcademicSession = mongoose.model("AcademicSession", academicSessionSchema);

module.exports = AcademicSession;
