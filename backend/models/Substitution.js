const mongoose = require("mongoose");

/**
 * A one-off substitute teacher assignment for a single dated occurrence of a
 * weekly TimetableSlot. Slot details (session, class, subject, day, period)
 * are denormalised at creation time so conflict queries stay cheap.
 */
const substitutionSchema = new mongoose.Schema(
  {
    academicSessionId: { type: mongoose.Schema.Types.ObjectId, ref: "AcademicSession", required: true },
    timetableSlotId: { type: mongoose.Schema.Types.ObjectId, ref: "TimetableSlot", required: true },
    classSectionId: { type: mongoose.Schema.Types.ObjectId, ref: "ClassSection", required: true },
    subjectId: { type: mongoose.Schema.Types.ObjectId, ref: "Subject", required: true },
    dayOfWeek: { type: String, required: true },
    periodNumber: { type: Number, required: true },
    date: { type: String, required: true, match: /^\d{4}-\d{2}-\d{2}$/ }, // YYYY-MM-DD
    originalTeacherId: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
    substituteTeacherId: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
    roomNo: { type: String, default: "", trim: true }, // optional room override for this date
    reason: { type: String, default: "", trim: true, maxlength: 300 },
    status: { type: String, enum: ["Active", "Cancelled"], default: "Active" },
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null },
    cancelledBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null },
    cancelledAt: { type: Date, default: null },
  },
  { timestamps: true }
);

// Only one Active substitution per slot occurrence
substitutionSchema.index(
  { timetableSlotId: 1, date: 1 },
  { unique: true, partialFilterExpression: { status: "Active" } }
);

// A substitute cannot cover two lectures in the same dated period
substitutionSchema.index(
  { substituteTeacherId: 1, date: 1, periodNumber: 1 },
  { unique: true, partialFilterExpression: { status: "Active" } }
);

substitutionSchema.index({ date: 1, periodNumber: 1, status: 1 });
substitutionSchema.index({ originalTeacherId: 1, date: 1 });

const Substitution = mongoose.model("Substitution", substitutionSchema);

module.exports = Substitution;
