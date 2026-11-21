const express = require("express");
const bcrypt = require("bcryptjs");
const jwt = require("jsonwebtoken");
const User = require("../models/User");
const authMiddleware = require("../middleware/auth");
const {
  recordAuditEvent,
  runInTransaction,
  logBestEffortAuditEvent,
} = require("../utils/auditLogger");

const router = express.Router();

// Helper to escape regex special characters safely
function escapeRegex(string) {
  return string.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

// Helper to mask emails for anonymous failure logging
function maskEmail(email) {
  if (!email || typeof email !== "string") return "unknown";
  const parts = email.split("@");
  if (parts.length !== 2) return "[INVALID_EMAIL]";
  const name = parts[0];
  const domain = parts[1];
  const maskedName = name.length > 2 ? name[0] + "***" + name[name.length - 1] : name[0] + "***";
  return `${maskedName}@${domain}`;
}

// Register User (Public)
router.post("/register", async (req, res) => {
  try {
    const { name, email, password, role } = req.body;

    const trimmedEmail = typeof email === "string" ? email.trim() : "";

    // Validate required fields
    if (!name || !trimmedEmail || !password) {
      return res.status(400).json({
        message: "Please fill all fields",
      });
    }

    // Role Security: Disallow self-registration as admin
    let userRole = "student"; // Secure default role for public registration
    let isApproved = true;

    if (role !== undefined && role !== null && role !== "") {
      const sanitizedRole = String(role).toLowerCase().trim();

      if (sanitizedRole === "admin") {
        return res.status(400).json({
          message: "Registration as 'admin' is prohibited. Administrator accounts must be provisioned securely.",
        });
      }

      if (sanitizedRole === "teacher") {
        userRole = "teacher";
        // Publicly registered teachers require administrator approval before gaining faculty permissions
        isApproved = false;
      } else if (sanitizedRole === "student") {
        userRole = "student";
        isApproved = true;
      } else {
        return res.status(400).json({
          message: "Invalid role specified. Public registration allows only 'student' or 'teacher'.",
        });
      }
    }

    // Check if user already exists (case-insensitive check with escaped regex)
    const escapedRegisterEmail = escapeRegex(trimmedEmail);
    const existingUser = await User.findOne({
      email: new RegExp(`^${escapedRegisterEmail}$`, "i"),
    });

    if (existingUser) {
      return res.status(400).json({
        message: "User already exists",
      });
    }

    // Hash password
    const hashedPassword = await bcrypt.hash(password, 10);

    // Create user (normalize email to lowercase on new registrations)
    const normalizedEmail = trimmedEmail.toLowerCase();
    let user;

    await runInTransaction(async (session) => {
      user = new User({
        name: name.trim(),
        email: normalizedEmail,
        password: hashedPassword,
        role: userRole,
        isApproved: isApproved,
      });

      await user.save({ session });

      await recordAuditEvent(session, {
        actorRole: "anonymous",
        action: "AUTH_REGISTER",
        entityType: "User",
        entityId: user._id,
        metadata: {
          name: user.name,
          email: user.email,
          role: userRole,
          isApproved: isApproved,
        },
      });
    });

    const successMessage = isApproved
      ? "User registered successfully"
      : "Teacher account registered successfully. Your account is pending administrator approval before you can log in.";

    res.status(201).json({
      message: successMessage,
      user: {
        id: user._id,
        name: user.name,
        email: user.email,
        role: user.role,
        isApproved: user.isApproved,
      },
    });
  } catch (error) {
    console.log("Register error:", error);

    res.status(500).json({
      message: "Server error",
      error: error.message,
    });
  }
});

// Login User
router.post("/login", async (req, res) => {
  try {
    const { email, password } = req.body;

    // Check fields
    if (!email || !password) {
      return res.status(400).json({
        message: "Please enter email and password",
      });
    }

    const trimmedEmail = typeof email === "string" ? email.trim() : "";
    if (!trimmedEmail) {
      return res.status(400).json({
        message: "Please enter email and password",
      });
    }

    // Exact, escaped, case-insensitive email lookup
    const escapedEmail = escapeRegex(trimmedEmail);
    const emailRegex = new RegExp(`^${escapedEmail}$`, "i");

    // Check for potential duplicate accounts matching this email case-insensitively
    const matchedUsers = await User.find({ email: emailRegex });

    if (matchedUsers.length === 0) {
      await logBestEffortAuditEvent({
        actorRole: "anonymous",
        action: "AUTH_LOGIN_FAILURE",
        entityType: "User",
        entityId: null,
        metadata: {
          email: maskEmail(trimmedEmail),
          reason: "INVALID_CREDENTIALS",
        },
      });
      return res.status(401).json({
        message: "Invalid email or password",
      });
    }

    // Do not silently authenticate an ambiguous account
    if (matchedUsers.length > 1) {
      await logBestEffortAuditEvent({
        actorRole: "anonymous",
        action: "AUTH_LOGIN_FAILURE",
        entityType: "User",
        entityId: null,
        metadata: {
          email: maskEmail(trimmedEmail),
          reason: "AMBIGUOUS_EMAIL_MATCH",
        },
      });
      return res.status(409).json({
        message: "Multiple accounts found matching this email address. Please contact the administrator.",
      });
    }

    const user = matchedUsers[0];

    // Compare password
    const isPasswordCorrect = await bcrypt.compare(
      password,
      user.password
    );

    if (!isPasswordCorrect) {
      await logBestEffortAuditEvent({
        actorUserId: user._id,
        actorRole: user.role || "anonymous",
        action: "AUTH_LOGIN_FAILURE",
        entityType: "User",
        entityId: user._id,
        metadata: {
          email: maskEmail(user.email),
          reason: "INVALID_CREDENTIALS",
        },
      });
      return res.status(401).json({
        message: "Invalid email or password",
      });
    }

    // Enforce approval for teachers (unapproved teachers cannot log in)
    if (user.role === "teacher" && user.isApproved === false) {
      await logBestEffortAuditEvent({
        actorUserId: user._id,
        actorRole: user.role,
        action: "AUTH_LOGIN_FAILURE",
        entityType: "User",
        entityId: user._id,
        metadata: {
          email: maskEmail(user.email),
          reason: "PENDING_APPROVAL",
        },
      });
      return res.status(403).json({
        message: "Your teacher account is pending administrator approval. Please contact the administrator.",
        pendingApproval: true,
      });
    }

    // Ensure user has a valid role (fallback for legacy records)
    const effectiveRole = user.role || "teacher";

    // Log successful authentication event
    await logBestEffortAuditEvent({
      actorUserId: user._id,
      actorRole: effectiveRole,
      action: "AUTH_LOGIN_SUCCESS",
      entityType: "User",
      entityId: user._id,
      metadata: {
        email: user.email,
        role: effectiveRole,
      },
    });

    // Create JWT token with role embedded in payload
    const token = jwt.sign(
      {
        userId: user._id,
        email: user.email,
        role: effectiveRole,
      },
      process.env.JWT_SECRET,
      {
        expiresIn: "1d",
      }
    );

    res.status(200).json({
      message: "Login successful",
      token: token,
      user: {
        id: user._id,
        name: user.name,
        email: user.email,
        role: effectiveRole,
        isApproved: user.isApproved !== false,
      },
    });
  } catch (error) {
    console.log("Login error:", error);

    res.status(500).json({
      message: "Server error",
      error: error.message,
    });
  }
});

// Current User Profile Verification
router.get("/me", authMiddleware, async (req, res) => {
  try {
    const user = await User.findById(req.user.userId).select("-password");
    if (!user) {
      return res.status(404).json({ message: "User not found" });
    }
    res.status(200).json({
      id: user._id,
      name: user.name,
      email: user.email,
      role: user.role,
      isApproved: user.isApproved !== false,
    });
  } catch (error) {
    res.status(500).json({ message: "Server error", error: error.message });
  }
});

module.exports = router;
