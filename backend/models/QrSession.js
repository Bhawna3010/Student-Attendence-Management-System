const mongoose = require("mongoose");

/**
 * QrSession
 * A time-boxed QR attendance session for one lecture
 * (class section + subject + date + period). The QR payload is derived from
 * `secret` and rotates every `rotateSeconds`, so screenshots expire quickly.
 * `secret` is never returned to clients (select: false).
 */
const checkInSchema = new mongoose.Schema(
  {
    studentId: { type: mongoose.Schema.Types.ObjectId, ref: "Student", required: true },
    userId: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null },
    method: { type: String, enum: ["qr", "manual"], default: "qr" },
    at: { type: Date, default: Date.now },
  },
  { _id: false }
);

const qrSessionSchema = new mongoose.Schema(
  {
    teacherId: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
    academicSessionId: { type: mongoose.Schema.Types.ObjectId, ref: "AcademicSession", required: true },
    classSectionId: { type: mongoose.Schema.Types.ObjectId, ref: "ClassSection", required: true },
    subjectId: { type: mongoose.Schema.Types.ObjectId, ref: "Subject", required: true },
    date: { type: String, required: true }, // YYYY-MM-DD
    periodNumber: { type: Number, required: true, min: 1 },
    secret: { type: String, required: true, select: false },
    rotateSeconds: { type: Number, default: 20, min: 5, max: 120 },
    expiresAt: { type: Date, required: true },
    status: { type: String, enum: ["Active", "Closed", "Expired"], default: "Active" },
    closedAt: { type: Date, default: null },
    closedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null },
    markedAbsentCount: { type: Number, default: 0 },
    checkInCount: { type: Number, default: 0 },
    checkIns: { type: [checkInSchema], default: [] },
  },
  { timestamps: true }
);

// Only one Active session per lecture.
qrSessionSchema.index(
  { classSectionId: 1, subjectId: 1, date: 1, periodNumber: 1 },
  {
    unique: true,
    name: "qr_one_active_per_lecture",
    partialFilterExpression: { status: "Active" },
  }
);
qrSessionSchema.index({ teacherId: 1, createdAt: -1 });
qrSessionSchema.index({ status: 1, classSectionId: 1 });

module.exports = mongoose.model("QrSession", qrSessionSchema);
