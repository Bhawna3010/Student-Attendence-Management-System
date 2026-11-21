const AuditLog = require("../models/AuditLog");
const AuditMetadata = require("../models/AuditMetadata");
const { computeAuditHash, GENESIS_HASH } = require("./auditLogger");

/**
 * Validates the complete cryptographic hash chain of the audit log.
 *
 * Traverses all AuditLog documents ordered by sequence and verifies:
 * 1. Sequence monotonicity (seq[i] === seq[i-1] + 1) -> detects gaps/deletions.
 * 2. Hash continuity (prevHash[i] === hash[i-1]) -> detects reordering/insertions.
 * 3. Cryptographic integrity (hash[i] === HMAC-SHA256(payload)) -> detects tampered data.
 * 4. Chain Head synchronization with AuditMetadata singleton.
 *
 * @param {object} options
 * @param {number} [options.batchSize=1000] Cursor batch size
 * @returns {Promise<object>} Verification report
 */
async function verifyAuditChain(options = {}) {
  const batchSize = options.batchSize || 1000;

  const totalCount = await AuditLog.countDocuments();
  if (totalCount === 0) {
    return {
      verified: true,
      totalRecords: 0,
      latestSequence: 0,
      headHash: GENESIS_HASH,
      message: "Audit chain is empty. Zero records to verify.",
      verifiedAt: new Date().toISOString(),
    };
  }

  let expectedSequence = 1;
  let expectedPrevHash = GENESIS_HASH;
  let verifiedCount = 0;
  let lastRecord = null;

  const cursor = AuditLog.find({}).sort({ sequence: 1 }).batchSize(batchSize).cursor();

  for await (const record of cursor) {
    // 1. Verify sequence monotonicity
    if (record.sequence !== expectedSequence) {
      return {
        verified: false,
        error: `Sequence discontinuity detected at position ${verifiedCount + 1}: expected sequence ${expectedSequence}, but found ${record.sequence}.`,
        failedSequence: record.sequence,
        failedEventId: record.eventId,
        type: "SEQUENCE_GAP_OR_OUT_OF_ORDER",
        verifiedCount,
        totalCount,
        verifiedAt: new Date().toISOString(),
      };
    }

    // 2. Verify previousHash linkage
    if (record.previousHash !== expectedPrevHash) {
      return {
        verified: false,
        error: `Hash chain linkage broken at sequence ${record.sequence}: expected previousHash '${expectedPrevHash}', but found '${record.previousHash}'.`,
        failedSequence: record.sequence,
        failedEventId: record.eventId,
        type: "BROKEN_PREVIOUS_HASH_LINK",
        verifiedCount,
        totalCount,
        verifiedAt: new Date().toISOString(),
      };
    }

    // 3. Verify cryptographic HMAC-SHA256 signature
    let recalculatedHash;
    try {
      recalculatedHash = computeAuditHash({
        sequence: record.sequence,
        eventId: record.eventId,
        actorUserId: record.actorUserId,
        actorRole: record.actorRole,
        action: record.action,
        entityType: record.entityType,
        entityId: record.entityId,
        timestamp: record.timestamp,
        metadata: record.metadata,
        previousHash: record.previousHash,
        keyVersion: record.keyVersion,
      });
    } catch (calcErr) {
      return {
        verified: false,
        error: `Failed to compute HMAC hash at sequence ${record.sequence}: ${calcErr.message}`,
        failedSequence: record.sequence,
        failedEventId: record.eventId,
        type: "HASH_COMPUTATION_ERROR",
        verifiedCount,
        totalCount,
        verifiedAt: new Date().toISOString(),
      };
    }

    if (record.hash !== recalculatedHash) {
      return {
        verified: false,
        error: `Cryptographic payload tampering detected at sequence ${record.sequence} (eventId: ${record.eventId}): stored hash '${record.hash}' does not match computed hash '${recalculatedHash}'.`,
        failedSequence: record.sequence,
        failedEventId: record.eventId,
        type: "PAYLOAD_TAMPERING_DETECTED",
        verifiedCount,
        totalCount,
        verifiedAt: new Date().toISOString(),
      };
    }

    expectedPrevHash = record.hash;
    expectedSequence = record.sequence + 1;
    verifiedCount++;
    lastRecord = record;
  }

  // 4. Verify chain head synchronization with AuditMetadata
  const meta = await AuditMetadata.findById("AUDIT_CHAIN_HEAD");
  if (meta) {
    if (meta.lastSequence !== lastRecord.sequence) {
      return {
        verified: false,
        error: `AuditMetadata sequence mismatch: metadata reports lastSequence ${meta.lastSequence}, but chain ends at sequence ${lastRecord.sequence}.`,
        failedSequence: lastRecord.sequence,
        type: "METADATA_SEQUENCE_MISMATCH",
        verifiedCount,
        totalCount,
        verifiedAt: new Date().toISOString(),
      };
    }
    if (meta.headHash !== lastRecord.hash) {
      return {
        verified: false,
        error: `AuditMetadata headHash mismatch: metadata reports headHash '${meta.headHash}', but chain ends with hash '${lastRecord.hash}'.`,
        failedSequence: lastRecord.sequence,
        type: "METADATA_HEAD_HASH_MISMATCH",
        verifiedCount,
        totalCount,
        verifiedAt: new Date().toISOString(),
      };
    }
  }

  return {
    verified: true,
    totalRecords: verifiedCount,
    latestSequence: lastRecord.sequence,
    headHash: lastRecord.hash,
    keyVersion: lastRecord.keyVersion,
    verifiedAt: new Date().toISOString(),
  };
}

module.exports = {
  verifyAuditChain,
};
