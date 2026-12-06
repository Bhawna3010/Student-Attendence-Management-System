const mongoose = require("mongoose");

/**
 * In-app notification (also optionally delivered by email).
 * Created through backend/utils/notify.js — never directly from controllers.
 */
const notificationSchema = new mongoose.Schema(
  {
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
      index: true,
    },
    type: {
      type: String,
      enum: [
        "LOW_ATTENDANCE",
        "ABSENCE_ALERT",
        "PENDING_ATTENDANCE",
        "DAILY_SUMMARY",
        "LEAVE_SUBMITTED",
        "LEAVE_DECISION",
        "SUBSTITUTION",
        "QR_ATTENDANCE",
        "SYSTEM",
      ],
      default: "SYSTEM",
      index: true,
    },
    title: { type: String, required: true, trim: true },
    message: { type: String, required: true, trim: true },
    link: { type: String, default: "" }, // in-app route, e.g. "/leaves"
    severity: { type: String, enum: ["info", "success", "warning", "danger"], default: "info" },
    isRead: { type: Boolean, default: false, index: true },
    emailStatus: { type: String, enum: ["not_requested", "sent", "skipped", "failed"], default: "not_requested" },
    // Optional key to avoid duplicate notifications (e.g. one reminder per lecture per day)
    dedupeKey: { type: String, default: null },
  },
  { timestamps: true }
);

notificationSchema.index({ userId: 1, createdAt: -1 });
notificationSchema.index(
  { userId: 1, dedupeKey: 1 },
  { unique: true, partialFilterExpression: { dedupeKey: { $type: "string" } }, name: "notification_dedupe_unique" }
);

module.exports = mongoose.model("Notification", notificationSchema);
