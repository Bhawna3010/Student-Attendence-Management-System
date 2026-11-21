const AuditLog = require("../models/AuditLog");
const { verifyAuditChain } = require("../utils/verifyAuditChain");
const { isValidObjectId, isValidDateFormat } = require("../utils/validators");

// =====================================================================
// 1. GET /api/audit-logs (Admin Only, Filtered & Paginated)
// =====================================================================
exports.getAuditLogs = async (req, res) => {
  try {
    const {
      page = 1,
      limit = 50,
      action,
      actorUserId,
      actorRole,
      entityType,
      entityId,
      startDate,
      endDate,
    } = req.query;

    const pageNum = Math.max(1, parseInt(page, 10) || 1);
    const limitNum = Math.min(100, Math.max(1, parseInt(limit, 10) || 50));
    const skip = (pageNum - 1) * limitNum;

    const query = {};

    if (action) {
      query.action = action.trim();
    }
    if (actorRole) {
      query.actorRole = actorRole.trim();
    }
    if (actorUserId) {
      if (!isValidObjectId(actorUserId)) {
        return res.status(400).json({ message: "Invalid actorUserId format." });
      }
      query.actorUserId = actorUserId;
    }
    if (entityType) {
      query.entityType = entityType.trim();
    }
    if (entityId) {
      query.entityId = entityId.trim();
    }

    if (startDate && endDate) {
      if (!isValidDateFormat(startDate) || !isValidDateFormat(endDate)) {
        return res.status(400).json({ message: "Invalid date format. Expected YYYY-MM-DD." });
      }
      query.timestamp = {
        $gte: new Date(startDate + "T00:00:00.000Z"),
        $lte: new Date(endDate + "T23:59:59.999Z"),
      };
    } else if (startDate) {
      if (!isValidDateFormat(startDate)) {
        return res.status(400).json({ message: "Invalid startDate format. Expected YYYY-MM-DD." });
      }
      query.timestamp = { $gte: new Date(startDate + "T00:00:00.000Z") };
    } else if (endDate) {
      if (!isValidDateFormat(endDate)) {
        return res.status(400).json({ message: "Invalid endDate format. Expected YYYY-MM-DD." });
      }
      query.timestamp = { $lte: new Date(endDate + "T23:59:59.999Z") };
    }

    const [logs, total] = await Promise.all([
      AuditLog.find(query)
        .populate("actorUserId", "name email role")
        .sort({ sequence: -1 })
        .skip(skip)
        .limit(limitNum)
        .lean(),
      AuditLog.countDocuments(query),
    ]);

    res.status(200).json({
      logs,
      pagination: {
        total,
        page: pageNum,
        limit: limitNum,
        totalPages: Math.ceil(total / limitNum) || 1,
      },
    });
  } catch (error) {
    console.error("Get audit logs error:", error.message);
    res.status(500).json({ message: "Error fetching audit logs." });
  }
};

// =====================================================================
// 2. GET /api/audit-logs/verify-chain (Admin Only)
// =====================================================================
exports.verifyChain = async (req, res) => {
  try {
    const result = await verifyAuditChain();
    res.status(200).json(result);
  } catch (error) {
    console.error("Verify audit chain error:", error.message);
    res.status(500).json({
      verified: false,
      error: "Error verifying audit chain integrity: " + error.message,
    });
  }
};

// =====================================================================
// 3. GET /api/audit-logs/:id (Admin Only)
// =====================================================================
exports.getAuditLogById = async (req, res) => {
  try {
    if (!isValidObjectId(req.params.id)) {
      return res.status(400).json({ message: "Invalid audit log ID format." });
    }

    const log = await AuditLog.findById(req.params.id)
      .populate("actorUserId", "name email role")
      .lean();

    if (!log) {
      return res.status(404).json({ message: "Audit log entry not found." });
    }

    res.status(200).json(log);
  } catch (error) {
    console.error("Get audit log by ID error:", error.message);
    res.status(500).json({ message: "Error fetching audit log entry." });
  }
};
