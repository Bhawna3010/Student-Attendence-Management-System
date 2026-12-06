/**
 * Express Application Factory & Configuration
 * File: backend/app.js
 * 
 * Houses all Express application initialization, middleware configuration,
 * route mounting, and health check endpoints.
 * Pure application instance: ZERO database connections, ZERO listeners, ZERO startup side effects.
 */

const express = require("express");
const cors = require("cors");
require("dotenv").config();
const authMiddleware = require("./middleware/auth");

const app = express();

// CORS Configuration - support production CLIENT_URL or fallback to open CORS
const allowedOrigins = process.env.CLIENT_URL
  ? process.env.CLIENT_URL.split(",").map((url) => url.trim().replace(/\/+$/, ""))
  : "*";

app.use(
  cors({
    origin: allowedOrigins === "*" ? "*" : allowedOrigins,
    credentials: true,
  })
);

// JSON body parser
app.use(express.json());

// Public Auth Routes (Login and Register)
const authRoutes = require("./routes/authRoutes");
app.use("/api/auth", authRoutes);

// Protected Student Routes (requires valid JWT token)
const studentRoutes = require("./routes/studentRoutes");
app.use("/api/students", authMiddleware, studentRoutes);

// Protected Attendance Routes (requires valid JWT token)
const attendanceRoutes = require("./routes/attendanceRoutes");
app.use("/api/attendance", authMiddleware, attendanceRoutes);

// Protected Admin Routes (requires valid JWT token + admin role)
const adminRoutes = require("./routes/adminRoutes");
app.use("/api/admin", authMiddleware, adminRoutes);

// Protected Academic Hierarchy Routes (requires valid JWT token)
const academicRoutes = require("./routes/academicRoutes");
app.use("/api/academic", authMiddleware, academicRoutes);

// Protected Timetable Routes (requires valid JWT token)
const timetableRoutes = require("./routes/timetableRoutes");
app.use("/api/timetable", authMiddleware, timetableRoutes);

// Protected Role-Based Dashboard Routes (requires valid JWT token)
const dashboardRoutes = require("./routes/dashboardRoutes");
app.use("/api/dashboard", authMiddleware, dashboardRoutes);

// Protected CSV Export Routes (requires valid JWT token)
const exportRoutes = require("./routes/exportRoutes");
app.use("/api/export", authMiddleware, exportRoutes);

// Protected Audit Logging Routes (requires valid JWT token + admin role)
const auditLogRoutes = require("./routes/auditLogRoutes");
app.use("/api/audit-logs", authMiddleware, auditLogRoutes);

// ---------------- Advanced feature modules ----------------
// QR code attendance (teacher sessions + student check-in)
app.use("/api/qr", authMiddleware, require("./routes/qrRoutes"));
// Analytics & trends
app.use("/api/analytics", authMiddleware, require("./routes/analyticsRoutes"));
// Notifications (in-app + email)
app.use("/api/notifications", authMiddleware, require("./routes/notificationRoutes"));
// Leave management
app.use("/api/leaves", authMiddleware, require("./routes/leaveRoutes"));
// Parent portal
app.use("/api/parent", authMiddleware, require("./routes/parentRoutes"));
// Substitute teachers & schedule calendar
app.use("/api/substitutions", authMiddleware, require("./routes/substitutionRoutes"));

// Health Check / Home Route
app.get("/", (req, res) => {
  res.status(200).json({
    status: "ok",
    message: "Student Attendance Management System API is running",
    timestamp: new Date().toISOString(),
  });
});

module.exports = app;
