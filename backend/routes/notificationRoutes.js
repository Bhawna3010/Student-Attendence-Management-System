/**
 * Notification routes — mounted in app.js behind authMiddleware:
 *   app.use("/api/notifications", authMiddleware, require("./routes/notificationRoutes"))
 */
const express = require("express");
const authorize = require("../middleware/authorize");
const ctrl = require("../controllers/notificationController");

const router = express.Router();

// Admin (declared before "/:id" routes)
router.get("/admin/status", authorize("admin"), ctrl.getAdminStatus);
router.post("/admin/run", authorize("admin"), ctrl.runJobNow);
router.post("/admin/test-email", authorize("admin"), ctrl.sendTestEmail);

// Own notifications (any authenticated role)
router.get("/", ctrl.listNotifications);
router.get("/unread-count", ctrl.getUnreadCount);
router.post("/read-all", ctrl.markAllRead);
router.post("/:id/read", ctrl.markRead);
router.delete("/:id", ctrl.deleteNotification);

module.exports = router;
