const mongoose = require("mongoose");

const periodSlotSchema = new mongoose.Schema(
  {
    periodNumber: {
      type: Number,
      required: true,
      unique: true,
      min: 1,
    },

    name: {
      type: String,
      required: true,
      trim: true,
    },

    startTime: {
      type: String,
      required: true,
      trim: true,
      match: /^([01]\d|2[0-3]):([0-5]\d)$/, // HH:MM (24-hour format)
    },

    endTime: {
      type: String,
      required: true,
      trim: true,
      match: /^([01]\d|2[0-3]):([0-5]\d)$/, // HH:MM (24-hour format)
    },

    isBreak: {
      type: Boolean,
      default: false,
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

const PeriodSlot = mongoose.model("PeriodSlot", periodSlotSchema);

module.exports = PeriodSlot;
