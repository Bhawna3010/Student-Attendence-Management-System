/**
 * Notification Controller
 * File: backend/controllers/notificationController.js
 *
 * Every user acts on their OWN notifications only (scoped by req.user.userId).
 * Admin-only endpoints expose delivery/scheduler status and let an admin
 * run a scheduler job or send a test email on demand.
 */
const mongoose = require("mongoose");
const Notification = require("../models/Notification");
const User = require("../models/User");
const { sendEmail, isEmailConfigured } = require("../utils/notify");
const scheduler = require("../utils/notificationScheduler");

const TYPES = Notification.schema.path("type").enumValues;
const JOBS = ["lowAttendance", "pendingAttendance", "dailySummary"];

function currentUserId(req) {
  return req.user?.userId || req.user?.id || req.user?._id;
}

function toPositiveInt(value, fallback, max) {
  const n = Number.parseInt(value, 10);
  if (!Number.isFinite(n) || n < 1) return fallback;
  return Math.min(n, max);
}

// GET /api/notifications?status=unread|all&type=&page=&limit=
exports.listNotifications = async (req, res) => {
  try {
    const userId = currentUserId(req);
    const status = req.query.status === "unread" ? "unread" : "all";
    const type = typeof req.query.type === "string" ? req.query.type.trim() : "";
    if (type && !TYPES.includes(type)) {
      return res.status(400).json({ message: `Invalid notification type '${type}'.` });
    }
    const page = toPositiveInt(req.query.page, 1, 100000);
    const limit = toPositiveInt(req.query.limit, 20, 100);

    const filter = { userId };
    if (status === "unread") filter.isRead = false;
    if (type) filter.type = type;

    const [items, total, unreadCount] = await Promise.all([
      Notification.find(filter)
        .sort({ createdAt: -1, _id: -1 })
        .skip((page - 1) * limit)
        .limit(limit)
        .select("-__v -dedupeKey")
        .lean(),
      Notification.countDocuments(filter),
      Notification.countDocuments({ userId, isRead: false }),
    ]);

    res.json({
      items,
      pagination: { page, limit, total, totalPages: Math.max(1, Math.ceil(total / limit)) },
      unreadCount,
      types: TYPES,
    });
  } catch (error) {
    console.error("List notifications error:", error.message);
    res.status(500).json({ message: "Error fetching notifications." });
  }
};

// GET /api/notifications/unread-count
exports.getUnreadCount = async (req, res) => {
  try {
    const count = await Notification.countDocuments({ userId: currentUserId(req), isRead: false });
    res.json({ count });
  } catch (error) {
    console.error("Unread count error:", error.message);
    res.status(500).json({ message: "Error fetching unread count." });
  }
};

// POST /api/notifications/:id/read
exports.markRead = async (req, res) => {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) return res.status(404).json({ message: "Notification not found." });
    const doc = await Notification.findOneAndUpdate(
      { _id: req.params.id, userId: currentUserId(req) },
      { $set: { isRead: true } },
      { returnDocument: "after" }
    )
      .select("-__v -dedupeKey")
      .lean();
    if (!doc) return res.status(404).json({ message: "Notification not found." });
    res.json({ notification: doc });
  } catch (error) {
    console.error("Mark read error:", error.message);
    res.status(500).json({ message: "Error updating notification." });
  }
};

// POST /api/notifications/read-all
exports.markAllRead = async (req, res) => {
  try {
    const result = await Notification.updateMany(
      { userId: currentUserId(req), isRead: false },
      { $set: { isRead: true } }
    );
    res.json({ updated: result.modifiedCount || 0 });
  } catch (error) {
    console.error("Mark all read error:", error.message);
    res.status(500).json({ message: "Error updating notifications." });
  }
};

// DELETE /api/notifications/:id
exports.deleteNotification = async (req, res) => {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) return res.status(404).json({ message: "Notification not found." });
    const result = await Notification.deleteOne({ _id: req.params.id, userId: currentUserId(req) });
    if (result.deletedCount === 0) return res.status(404).json({ message: "Notification not found." });
    res.json({ deleted: true });
  } catch (error) {
    console.error("Delete notification error:", error.message);
    res.status(500).json({ message: "Error deleting notification." });
  }
};

// ---------------------------------------------------------------------
// Admin
// ---------------------------------------------------------------------

// GET /api/notifications/admin/status
exports.getAdminStatus = async (req, res) => {
  try {
    const status = scheduler.getStatus();
    res.json({
      emailConfigured: isEmailConfigured(),
      schedulerRunning: status.schedulerRunning,
      lastRuns: status.lastRuns,
      lastResults: status.lastResults,
      settings: status.settings,
    });
  } catch (error) {
    console.error("Notification status error:", error.message);
    res.status(500).json({ message: "Error fetching notification status." });
  }
};

// POST /api/notifications/admin/run { job }
exports.runJobNow = async (req, res) => {
  try {
    const job = req.body?.job;
    if (!JOBS.includes(job)) {
      return res.status(400).json({ message: `job must be one of: ${JOBS.join(", ")}.` });
    }
    const result = await scheduler.runJob(job, { now: new Date(), force: true, verbose: true });
    res.json({ ...result, created: result.created || 0 });
  } catch (error) {
    console.error("Run notification job error:", error.message);
    res.status(500).json({ message: "Error running notification job." });
  }
};

// POST /api/notifications/admin/test-email { to? }
exports.sendTestEmail = async (req, res) => {
  try {
    let to = typeof req.body?.to === "string" ? req.body.to.trim() : "";
    if (to && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(to)) {
      return res.status(400).json({ message: "Please provide a valid email address." });
    }
    if (!to) {
      const me = await User.findById(currentUserId(req)).select("email").lean();
      to = me?.email || "";
    }
    if (!isEmailConfigured()) {
      return res.json({
        sent: false,
        emailConfigured: false,
        to,
        message: "SMTP not configured. Add SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASS and SMTP_FROM to backend/.env and restart the server.",
      });
    }
    if (!to) return res.status(400).json({ message: "No recipient email address available." });
    const status = await sendEmail(
      to,
      "Attendify: test email",
      "This is a test email from Attendify. If you can read this, email notifications are working.\n\n— Attendify"
    );
    res.json({
      sent: status === "sent",
      emailConfigured: true,
      to,
      status,
      message: status === "sent" ? `Test email sent to ${to}.` : `Sending to ${to} failed. Check the SMTP settings and the server log.`,
    });
  } catch (error) {
    console.error("Test email error:", error.message);
    res.status(500).json({ message: "Error sending test email." });
  }
};
