const User = require("../models/User");

/**
 * Reusable Role-Based Authorization Middleware
 * Usage:
 *   router.delete("/:id", authorize("admin"), handler);
 *   router.post("/save", authorize("admin", "teacher"), handler);
 *
 * Enforces role restrictions at the HTTP layer and returns 403 Forbidden
 * if the authenticated user lacks the required permission or if a teacher
 * account is pending administrator approval.
 */
const authorize = (...allowedRoles) => {
  return async (req, res, next) => {
    try {
      if (!req.user) {
        return res.status(401).json({
          message: "Unauthorized. Authentication is required.",
        });
      }

      // Look up fresh user data if role is missing or to verify active approval status
      if (req.user.userId) {
        const dbUser = await User.findById(req.user.userId).select("role isApproved");
        if (dbUser) {
          req.user.role = dbUser.role || req.user.role;
          req.user.isApproved = dbUser.isApproved !== false;

          // Block unapproved teachers from accessing teacher resources
          if (dbUser.role === "teacher" && dbUser.isApproved === false) {
            return res.status(403).json({
              message: "Forbidden. Your teacher account is pending administrator approval.",
              pendingApproval: true,
            });
          }
        }
      }

      const userRole = req.user.role;

      if (!userRole) {
        return res.status(401).json({
          message: "Unauthorized. User role could not be determined.",
        });
      }

      if (!allowedRoles.includes(userRole)) {
        return res.status(403).json({
          message: `Forbidden. Role '${userRole}' is not authorized to access this resource.`,
          requiredRoles: allowedRoles,
        });
      }

      next();
    } catch (error) {
      console.error("Role authorization error:", error);
      return res.status(500).json({
        message: "Internal server authorization error",
      });
    }
  };
};

module.exports = authorize;
