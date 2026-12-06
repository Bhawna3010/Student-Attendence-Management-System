const mongoose = require("mongoose");

/**
 * Leave application submitted by a student (for themselves) or a parent
 * (for a linked child). Reviewed by an admin or a teacher assigned to the
 * student's class. Approved leave excuses matching Absent attendance records.
 */
const LEAVE_TYPES = ["Medical", "Personal", "Family", "Event", "Other"];
const LEAVE_STATUSES = ["Pending", "Approved", "Rejected", "Cancelled"];
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

const leaveRequestSchema = new mongoose.Schema(
  {
    studentId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Student",
      required: true,
      index: true,
    },
    requestedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },
    requesterRole: {
      type: String,
      enum: ["student", "parent"],
      required: true,
    },
    fromDate: { type: String, required: true, match: DATE_RE },
    toDate: { type: String, required: true, match: DATE_RE },
    type: { type: String, enum: LEAVE_TYPES, required: true },
    reason: { type: String, required: true, trim: true, maxlength: 500 },
    status: { type: String, enum: LEAVE_STATUSES, default: "Pending", index: true },
    reviewedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null },
    reviewedAt: { type: Date, default: null },
    reviewComment: { type: String, default: "", trim: true, maxlength: 500 },
    linkedAttendanceCount: { type: Number, default: 0 },
  },
  { timestamps: true }
);

leaveRequestSchema.index({ studentId: 1, status: 1, fromDate: 1, toDate: 1 });

const LeaveRequest = mongoose.model("LeaveRequest", leaveRequestSchema);

LeaveRequest.LEAVE_TYPES = LEAVE_TYPES;
LeaveRequest.LEAVE_STATUSES = LEAVE_STATUSES;

module.exports = LeaveRequest;
