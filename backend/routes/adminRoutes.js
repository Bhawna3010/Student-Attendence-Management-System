const express = require("express");
const User = require("../models/User");
const authorize = require("../middleware/authorize");
const { recordAuditEvent, runInTransaction } = require("../utils/auditLogger");

const router = express.Router();

// Enforce admin-only access for all routes in this router
router.use(authorize("admin"));

// List all users with their assigned roles and approval status
router.get("/users", async (req, res) => {
  try {
    const users = await User.find(
      {},
      "name email role isApproved createdAt updatedAt"
    ).sort({ createdAt: -1 });
    res.status(200).json(users);
  } catch (error) {
    res.status(500).json({ message: "Error listing users", error: error.message });
  }
});

// Update a user's role
router.put("/users/:id/role", async (req, res) => {
  try {
    const { role } = req.body;
    if (!role || !["admin", "teacher", "student", "parent"].includes(role)) {
      return res.status(400).json({
        message: "Invalid role. Role must be one of: 'admin', 'teacher', 'student', 'parent'.",
      });
    }

    let updatedUser;
    await runInTransaction(async (session) => {
      const user = await User.findById(req.params.id).session(session);
      if (!user) {
        const err = new Error("User not found");
        err.statusCode = 404;
        throw err;
      }

      // Safety: prevent demoting oneself if the user is the only admin
      if (user._id.toString() === req.user.userId && role !== "admin") {
        const adminCount = await User.countDocuments({ role: "admin" }).session(session);
        if (adminCount <= 1) {
          const err = new Error("Action prohibited: Cannot demote the sole administrator of the institution.");
          err.statusCode = 400;
          throw err;
        }
      }

      const previousRole = user.role;
      user.role = role;
      // If promoted to teacher or admin by an administrator, automatically set approved to true
      if (role === "admin" || role === "teacher") {
        user.isApproved = true;
      }
      await user.save({ session });

      await recordAuditEvent(session, {
        actorUserId: req.user.userId,
        actorRole: req.user.role,
        action: "USER_ROLE_CHANGE",
        entityType: "User",
        entityId: user._id,
        metadata: {
          previousRole,
          newRole: role,
          isApproved: user.isApproved,
        },
      });

      updatedUser = user;
    });

    res.status(200).json({
      message: `User role updated successfully to '${role}'.`,
      user: {
        id: updatedUser._id,
        name: updatedUser.name,
        email: updatedUser.email,
        role: updatedUser.role,
        isApproved: updatedUser.isApproved,
      },
    });
  } catch (error) {
    const status = error.statusCode || 500;
    res.status(status).json({ message: error.message || "Error updating user role", error: error.message });
  }
});

// Approve a pending teacher account
router.put("/users/:id/approve", async (req, res) => {
  try {
    let approvedUser;
    await runInTransaction(async (session) => {
      const user = await User.findById(req.params.id).session(session);
      if (!user) {
        const err = new Error("User not found");
        err.statusCode = 404;
        throw err;
      }

      user.isApproved = true;
      await user.save({ session });

      await recordAuditEvent(session, {
        actorUserId: req.user.userId,
        actorRole: req.user.role,
        action: "USER_APPROVE",
        entityType: "User",
        entityId: user._id,
        metadata: {
          approvedRole: user.role,
          email: user.email,
        },
      });

      approvedUser = user;
    });

    res.status(200).json({
      message: `Teacher ${approvedUser.name} (${approvedUser.email}) approved successfully.`,
      user: {
        id: approvedUser._id,
        name: approvedUser.name,
        email: approvedUser.email,
        role: approvedUser.role,
        isApproved: approvedUser.isApproved,
      },
    });
  } catch (error) {
    const status = error.statusCode || 500;
    res.status(status).json({ message: error.message || "Error approving teacher", error: error.message });
  }
});

module.exports = router;
