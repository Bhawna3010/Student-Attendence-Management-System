const express = require("express");
const authorize = require("../middleware/authorize");
const auditLogController = require("../controllers/auditLogController");

const router = express.Router();

// Enforce Admin-only access for all audit log endpoints
router.use(authorize("admin"));

// Immutability Guard: Reject any mutation attempts with HTTP 405 Method Not Allowed
router.use((req, res, next) => {
  if (["PUT", "PATCH", "DELETE", "POST"].includes(req.method)) {
    return res.status(405).json({
      message: "Method Not Allowed. Audit log records are strictly immutable and cannot be created, updated, or deleted via API.",
    });
  }
  next();
});

// 1. Verify complete cryptographic hash chain integrity
router.get("/verify-chain", auditLogController.verifyChain);

// 2. Query paginated and filtered audit logs
router.get("/", auditLogController.getAuditLogs);

// 3. Get single audit log entry by ID
router.get("/:id", auditLogController.getAuditLogById);

module.exports = router;
