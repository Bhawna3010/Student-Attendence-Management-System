// Safely configure DNS fallback for ISPs requiring external resolvers (e.g. SRV record lookups)
try {
  require("node:dns/promises").setServers([
    "1.1.1.1",
    "8.8.8.8",
  ]);
} catch (dnsErr) {
  // Ignored in environments where custom DNS servers are restricted
}

const express = require("express");
const cors = require("cors");
require("dotenv").config();
const mongoose = require("mongoose");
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

// Health Check / Home Route
app.get("/", (req, res) => {
  res.status(200).json({
    status: "ok",
    message: "Student Attendance Management System API is running",
    timestamp: new Date().toISOString(),
  });
});

// Environment validation check
if (!process.env.JWT_SECRET) {
  console.warn("WARNING: JWT_SECRET environment variable is missing.");
}
if (!process.env.AUDIT_HMAC_SECRET) {
  console.warn("WARNING: AUDIT_HMAC_SECRET environment variable is missing.");
}

// MongoDB Connection
if (!process.env.MONGO_URI) {
  console.warn("WARNING: MONGO_URI environment variable is missing.");
} else {
  mongoose
    .connect(process.env.MONGO_URI)
    .then(() => {
      console.log("MongoDB connected successfully");
    })
    .catch((error) => {
      console.log("MongoDB connection error:", error.message);
    });
}

// Server Startup
const PORT = process.env.PORT || 5000;

if (require.main === module) {
  app.listen(PORT, () => {
    console.log(`Server is running on port ${PORT}`);
  });
}

module.exports = app;
