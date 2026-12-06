/**
 * QR attendance routes
 * Mounted at /api/qr (authMiddleware applied in app.js)
 */
const express = require("express");
const authorize = require("../middleware/authorize");
const qr = require("../controllers/qrController");

const router = express.Router();

// Teacher / admin: QR session lifecycle
router.post("/sessions", authorize("admin", "teacher"), qr.createSession);
router.get("/sessions", authorize("admin", "teacher"), qr.listSessions);
router.get("/sessions/:id/token", authorize("admin", "teacher"), qr.getToken);
router.get("/sessions/:id", authorize("admin", "teacher"), qr.getSessionDetails);
router.post("/sessions/:id/close", authorize("admin", "teacher"), qr.closeSession);

// Student: check in with scanned payload or 6-digit manual code
router.post("/checkin", authorize("student"), qr.checkIn);

module.exports = router;
