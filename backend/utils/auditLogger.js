const crypto = require("crypto");
const mongoose = require("mongoose");
const AuditLog = require("../models/AuditLog");
const AuditMetadata = require("../models/AuditMetadata");

const GENESIS_HASH = "0000000000000000000000000000000000000000000000000000000000000000";

const SENSITIVE_KEYS = new Set([
  "password",
  "passwordhash",
  "token",
  "jwt",
  "secret",
  "authorization",
  "creditcard",
  "ssn",
  "refreshtoken",
  "accesstoken",
  "apikey",
]);

/**
 * Validates and retrieves the HMAC secret from environment.
 * Strict Rule: Fails securely if secret is missing or less than 32 bytes.
 */
function getAuditHmacSecret() {
  const secret = process.env.AUDIT_HMAC_SECRET;
  if (!secret || typeof secret !== "string" || secret.trim().length < 32) {
    throw new Error(
      "CRITICAL SECURITY CONFIGURATION ERROR: AUDIT_HMAC_SECRET is missing or insufficient (minimum 32 bytes required). Server cannot record or verify audit logs."
    );
  }
  return secret.trim();
}

/**
 * Recursively redacts sensitive keys (passwords, tokens, credentials) from metadata.
 */
function sanitizeAuditMetadata(obj, depth = 0) {
  if (depth > 6) return "[DEPTH_EXCEEDED]";
  if (obj === null || obj === undefined) return obj;
  if (typeof obj !== "object") return obj;

  if (Array.isArray(obj)) {
    return obj.map((item) => sanitizeAuditMetadata(item, depth + 1));
  }

  const clean = {};
  for (const [key, val] of Object.entries(obj)) {
    const lowerKey = key.toLowerCase().replace(/[^a-z0-9]/g, "");
    if (SENSITIVE_KEYS.has(lowerKey)) {
      clean[key] = "[REDACTED]";
    } else if (val && typeof val === "object") {
      clean[key] = sanitizeAuditMetadata(val, depth + 1);
    } else {
      clean[key] = val;
    }
  }
  return clean;
}

/**
 * Deterministic canonical JSON serialization.
 * Alphabetically sorts all object keys at every level to guarantee identical byte representations.
 */
function canonicalJsonStringify(obj) {
  if (obj === null || obj === undefined) return "null";
  if (typeof obj === "number" || typeof obj === "boolean") return JSON.stringify(obj);
  if (typeof obj === "string") return JSON.stringify(obj);
  if (obj instanceof Date) return JSON.stringify(obj.toISOString());
  if (Array.isArray(obj)) {
    return "[" + obj.map(canonicalJsonStringify).join(",") + "]";
  }
  if (typeof obj === "object") {
    const sortedKeys = Object.keys(obj).sort();
    const entries = sortedKeys.map((key) => {
      return JSON.stringify(key) + ":" + canonicalJsonStringify(obj[key]);
    });
    return "{" + entries.join(",") + "}";
  }
  return JSON.stringify(obj);
}

/**
 * Computes the cryptographic HMAC-SHA256 signature for an audit log entry.
 */
function computeAuditHash({
  sequence,
  eventId,
  actorUserId,
  actorRole,
  action,
  entityType,
  entityId,
  timestamp,
  metadata,
  previousHash,
  keyVersion,
}) {
  const secret = getAuditHmacSecret();
  const canonicalPayload = canonicalJsonStringify({
    action: String(action || ""),
    actorRole: String(actorRole || ""),
    actorUserId: actorUserId ? String(actorUserId) : null,
    entityId: entityId !== null && entityId !== undefined ? String(entityId) : null,
    entityType: String(entityType || ""),
    eventId: String(eventId || ""),
    keyVersion: String(keyVersion || "v1"),
    metadata: metadata || {},
    previousHash: String(previousHash || ""),
    sequence: Number(sequence),
    timestamp: timestamp instanceof Date ? timestamp.toISOString() : new Date(timestamp).toISOString(),
  });

  return crypto
    .createHmac("sha256", secret)
    .update(canonicalPayload, "utf8")
    .digest("hex");
}

/**
 * Records an audit event using an existing Mongoose transaction session.
 * Guarantees atomic sequence allocation and non-forking chain advancement.
 *
 * @param {object} session Active Mongoose ClientSession (must be in transaction)
 * @param {object} eventData
 * @returns {Promise<object>} Created AuditLog document
 */
async function recordAuditEvent(session, eventData) {
  if (!session || typeof session.inTransaction !== "function" || !session.inTransaction()) {
    throw new Error("recordAuditEvent requires an active transactional Mongoose session.");
  }

  const {
    eventId = crypto.randomUUID(),
    actorUserId = null,
    actorRole = "system",
    action,
    entityType,
    entityId = null,
    timestamp = new Date(),
    requestId = null,
    metadata = {},
  } = eventData;

  if (!action || !entityType) {
    throw new Error("action and entityType are required for audit logging.");
  }

  // Idempotency Check: if eventId already recorded, return existing record
  const existingRecord = await AuditLog.findOne({ eventId }).session(session);
  if (existingRecord) {
    return existingRecord;
  }

  // 1. Fetch or initialize the singleton chain head
  let meta = await AuditMetadata.findOne({ _id: "AUDIT_CHAIN_HEAD" }).session(session);
  if (!meta) {
    const initialized = await AuditMetadata.create(
      [
        {
          _id: "AUDIT_CHAIN_HEAD",
          lastSequence: 0,
          headHash: GENESIS_HASH,
          keyVersion: process.env.AUDIT_KEY_VERSION || "v1",
          updatedAt: timestamp,
        },
      ],
      { session }
    );
    meta = initialized[0];
  }

  const sequence = meta.lastSequence + 1;
  const previousHash = meta.headHash;
  const keyVersion = process.env.AUDIT_KEY_VERSION || "v1";
  const sanitizedMetadata = sanitizeAuditMetadata(metadata);
  const normalizedEntityId = entityId != null ? entityId.toString() : null;

  // 2. Compute cryptographic HMAC-SHA256 hash
  const hash = computeAuditHash({
    sequence,
    eventId,
    actorUserId,
    actorRole,
    action,
    entityType,
    entityId: normalizedEntityId,
    timestamp,
    metadata: sanitizedMetadata,
    previousHash,
    keyVersion,
  });

  // 3. Insert immutable AuditLog entry in the same session
  const created = await AuditLog.create(
    [
      {
        eventId,
        sequence,
        actorUserId,
        actorRole,
        action,
        entityType,
        entityId: normalizedEntityId,
        timestamp,
        requestId,
        metadata: sanitizedMetadata,
        previousHash,
        hash,
        keyVersion,
      },
    ],
    { session }
  );

  // 4. Update AuditMetadata singleton in the same session with OCC condition
  const updateResult = await AuditMetadata.updateOne(
    { _id: "AUDIT_CHAIN_HEAD", lastSequence: meta.lastSequence },
    {
      $set: {
        lastSequence: sequence,
        headHash: hash,
        lastEventId: eventId,
        keyVersion,
        updatedAt: timestamp,
      },
    },
    { session }
  );

  if (updateResult.matchedCount === 0) {
    throw new Error("Concurrent write conflict detected on AUDIT_CHAIN_HEAD. Transaction will retry.");
  }

  return created[0];
}

/**
 * Executes a transactional operation with automatic write-conflict retries and exponential backoff.
 *
 * @param {Function} workFn Function receiving (session) and returning promise
 * @param {object} options
 * @param {number} options.maxRetries Maximum attempts (default 10)
 * @param {number} options.baseBackoffMs Initial backoff in milliseconds (default 50)
 */
async function runInTransaction(workFn, options = {}) {
  const maxRetries = options.maxRetries || 10;
  const baseBackoffMs = options.baseBackoffMs || 50;

  for (let attempt = 1; attempt <= maxRetries; attempt++) {
    const session = await mongoose.startSession();
    try {
      session.startTransaction();
      const result = await workFn(session);
      await session.commitTransaction();
      return result;
    } catch (error) {
      if (session.inTransaction()) {
        await session.abortTransaction().catch(() => {});
      }

      const hasLabel = (label) => {
        if (typeof error.hasErrorLabel === "function") {
          return error.hasErrorLabel(label);
        }
        if (error.errorLabels instanceof Set) {
          return error.errorLabels.has(label);
        }
        if (Array.isArray(error.errorLabels)) {
          return error.errorLabels.includes(label);
        }
        if (error.errorResponse && Array.isArray(error.errorResponse.errorLabels)) {
          return error.errorResponse.errorLabels.includes(label);
        }
        return false;
      };

      const isTransient =
        hasLabel("TransientTransactionError") ||
        hasLabel("UnknownTransactionCommitResult");

      const isWriteConflict =
        error.code === 112 ||
        error.codeName === "WriteConflict" ||
        (error.errorResponse && error.errorResponse.code === 112) ||
        (error.message && error.message.includes("WriteConflict")) ||
        (error.message && error.message.includes("Concurrent write conflict")) ||
        (error.message && error.message.includes("Please retry your operation"));

      if ((isTransient || isWriteConflict) && attempt < maxRetries) {
        const delay =
          Math.min(1500, baseBackoffMs * Math.pow(1.5, attempt - 1)) +
          Math.random() * 50;
        await new Promise((resolve) => setTimeout(resolve, delay));
        continue;
      }
      throw error;
    } finally {
      await session.endSession().catch(() => {});
    }
  }
}

/**
 * Autonomous audit logger: wraps recordAuditEvent inside an atomic transaction.
 * Use for standalone mutations or when caller does not manage a Mongoose session.
 */
async function logAuditEvent(eventData) {
  return runInTransaction(async (session) => {
    return await recordAuditEvent(session, eventData);
  });
}

/**
 * Best-effort audit logger for non-blocking read/export events.
 * Executes in a standalone transaction; logs errors to stderr without crashing the caller.
 */
async function logBestEffortAuditEvent(eventData) {
  try {
    return await logAuditEvent(eventData);
  } catch (err) {
    console.error("Non-blocking audit log failure:", err.message);
    return null;
  }
}

module.exports = {
  GENESIS_HASH,
  getAuditHmacSecret,
  canonicalJsonStringify,
  sanitizeAuditMetadata,
  computeAuditHash,
  recordAuditEvent,
  runInTransaction,
  logAuditEvent,
  logBestEffortAuditEvent,
};
