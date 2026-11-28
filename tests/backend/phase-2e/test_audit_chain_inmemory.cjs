/**
 * Phase 2E Step 5B: In-Memory Audit Chain Cryptographic Integrity Test Suite
 * File: tests/backend/phase-2e/test_audit_chain_inmemory.cjs
 *
 * Pure in-memory verification engine and test suite for audit chain integrity.
 * Requires ZERO database connectivity. Operates entirely on in-memory record arrays.
 *
 * Coverage:
 * 1. Valid linear chains from genesis
 * 2. Sequence gap detection (missing intermediate sequence)
 * 3. Broken previousHash linkage detection
 * 4. Payload tampering detection (action, actor, entity, metadata, timestamp)
 * 5. Hash tampering detection (modified digest)
 * 6. Duplicate sequence numbers detection
 * 7. Invalid event IDs (null, empty, malformed UUID)
 * 8. Date canonicalization edge cases (Date object vs ISO string, milliseconds, V1 metadata behavior)
 * 9. Unauthenticated observed boundary handling (segmented chain analysis across missing sequence gaps)
 * 10. Empty chain baseline verification
 */

const crypto = require("crypto");
const assert = require("assert");

// Constants
const GENESIS_HASH = "0000000000000000000000000000000000000000000000000000000000000000";
const TEST_HMAC_SECRET = process.env.AUDIT_HMAC_SECRET || "test-audit-hmac-secret-key-32-chars-long!!";

// UUID v4 pattern
const UUID_V4_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

/**
 * Deterministic canonical JSON serialization.
 * Alphabetically sorts all object keys at every nesting level.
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
 * Computes HMAC-SHA256 hash for an in-memory audit entry.
 */
function computeRecordHash(entry, secret = TEST_HMAC_SECRET) {
  if (!secret || secret.length < 32) {
    throw new Error("HMAC secret must be at least 32 characters.");
  }
  const canonicalPayload = canonicalJsonStringify({
    action: String(entry.action || ""),
    actorRole: String(entry.actorRole || ""),
    actorUserId: entry.actorUserId ? String(entry.actorUserId) : null,
    entityId: entry.entityId !== null && entry.entityId !== undefined ? String(entry.entityId) : null,
    entityType: String(entry.entityType || ""),
    eventId: String(entry.eventId || ""),
    keyVersion: String(entry.keyVersion || "v1"),
    metadata: entry.metadata || {},
    previousHash: String(entry.previousHash || ""),
    sequence: Number(entry.sequence),
    timestamp: entry.timestamp instanceof Date ? entry.timestamp.toISOString() : new Date(entry.timestamp).toISOString(),
  });

  return crypto.createHmac("sha256", secret).update(canonicalPayload, "utf8").digest("hex");
}

/**
 * Factory to generate an in-memory audit record with genuine cryptographic hash.
 */
function createInMemoryRecord(overrides = {}, secret = TEST_HMAC_SECRET) {
  const sequence = overrides.sequence !== undefined ? overrides.sequence : 1;
  const previousHash = overrides.previousHash !== undefined ? overrides.previousHash : GENESIS_HASH;
  const eventId = overrides.eventId !== undefined ? overrides.eventId : crypto.randomUUID();
  const timestamp = overrides.timestamp !== undefined ? overrides.timestamp : new Date("2026-11-21T12:00:00.000Z");

  const record = {
    sequence,
    eventId,
    actorUserId: overrides.actorUserId !== undefined ? overrides.actorUserId : "user_admin_01",
    actorRole: overrides.actorRole !== undefined ? overrides.actorRole : "admin",
    action: overrides.action !== undefined ? overrides.action : "TEST_ACTION",
    entityType: overrides.entityType !== undefined ? overrides.entityType : "TestEntity",
    entityId: overrides.entityId !== undefined ? overrides.entityId : "ENTITY_001",
    timestamp,
    metadata: overrides.metadata !== undefined ? overrides.metadata : { detail: "standard_test" },
    previousHash,
    keyVersion: overrides.keyVersion || "v1",
  };

  record.hash = overrides.hash !== undefined ? overrides.hash : computeRecordHash(record, secret);
  return record;
}

/**
 * Pure In-Memory Audit Chain Verifier.
 *
 * @param {Array<object>} records Ordered or un-ordered array of audit record objects
 * @param {object} options
 * @param {string} [options.hmacSecret] Secret key for HMAC computation
 * @param {number} [options.startSequence=1] Starting expected sequence
 * @param {string} [options.expectedGenesisHash=GENESIS_HASH] Expected prior hash for first record
 * @param {boolean} [options.strictEventId=true] Validate UUID v4 format
 * @param {boolean} [options.allowObservedBoundaries=false] Perform segmented analysis across known gaps
 * @returns {object} Verification report
 */
function verifyAuditChainInMemory(records, options = {}) {
  const secret = options.hmacSecret || TEST_HMAC_SECRET;
  const startSequence = options.startSequence !== undefined ? options.startSequence : 1;
  const initialPrevHash = options.expectedGenesisHash !== undefined ? options.expectedGenesisHash : GENESIS_HASH;
  const strictEventId = options.strictEventId !== undefined ? options.strictEventId : true;
  const allowObservedBoundaries = options.allowObservedBoundaries === true;

  if (!Array.isArray(records) || records.length === 0) {
    return {
      verified: true,
      totalRecords: 0,
      latestSequence: 0,
      headHash: initialPrevHash,
      message: "Audit chain is empty. Zero records to verify.",
      verifiedAt: new Date().toISOString(),
    };
  }

  // Sort by sequence for evaluation
  const sorted = [...records].sort((a, b) => a.sequence - b.sequence);
  const totalCount = sorted.length;

  // Segmented boundary handling mode
  if (allowObservedBoundaries) {
    const segments = [];
    const gaps = [];
    let currentSegment = [];

    for (let i = 0; i < sorted.length; i++) {
      const rec = sorted[i];
      if (currentSegment.length === 0) {
        currentSegment.push(rec);
      } else {
        const lastRec = currentSegment[currentSegment.length - 1];
        if (rec.sequence === lastRec.sequence + 1) {
          currentSegment.push(rec);
        } else {
          // Gap observed
          gaps.push({ from: lastRec.sequence + 1, to: rec.sequence - 1 });
          segments.push(currentSegment);
          currentSegment = [rec];
        }
      }
    }
    if (currentSegment.length > 0) {
      segments.push(currentSegment);
    }

    // Verify each segment internally
    const segmentResults = [];
    let allSegmentsInternallyValid = true;

    for (let sIdx = 0; sIdx < segments.length; sIdx++) {
      const seg = segments[sIdx];
      const segStartSeq = seg[0].sequence;
      const segExpectedPrev = seg[0].previousHash;

      const segResult = verifyAuditChainInMemory(seg, {
        hmacSecret: secret,
        startSequence: segStartSeq,
        expectedGenesisHash: segExpectedPrev,
        strictEventId,
        allowObservedBoundaries: false,
      });

      segmentResults.push({
        segmentIndex: sIdx,
        startSequence: segStartSeq,
        endSequence: seg[seg.length - 1].sequence,
        recordCount: seg.length,
        verified: segResult.verified,
        error: segResult.error || null,
      });

      if (!segResult.verified) {
        allSegmentsInternallyValid = false;
      }
    }

    return {
      verified: allSegmentsInternallyValid && gaps.length === 0,
      isSegmented: gaps.length > 0,
      allSegmentsInternallyValid,
      totalRecords: totalCount,
      segmentCount: segments.length,
      segments: segmentResults,
      unauthenticatedGaps: gaps,
      type: gaps.length > 0 ? "UNAUTHENTICATED_BOUNDARY_GAP" : "CONTINUOUS_CHAIN",
      verifiedAt: new Date().toISOString(),
    };
  }

  // Standard continuous chain verification
  let expectedSequence = startSequence;
  let expectedPrevHash = initialPrevHash;
  let verifiedCount = 0;
  let lastRecord = null;
  const seenSequences = new Set();
  const seenEventIds = new Set();

  for (let i = 0; i < sorted.length; i++) {
    const record = sorted[i];

    // Check duplicate sequence
    if (seenSequences.has(record.sequence)) {
      return {
        verified: false,
        error: `Duplicate sequence number detected: sequence ${record.sequence} already exists in chain.`,
        failedSequence: record.sequence,
        failedEventId: record.eventId,
        type: "DUPLICATE_SEQUENCE",
        verifiedCount,
        totalCount,
        verifiedAt: new Date().toISOString(),
      };
    }
    seenSequences.add(record.sequence);

    // Check eventId validity
    if (strictEventId) {
      if (!record.eventId || typeof record.eventId !== "string" || !UUID_V4_REGEX.test(record.eventId)) {
        return {
          verified: false,
          error: `Invalid eventId at sequence ${record.sequence}: '${record.eventId}' is not a valid UUID v4.`,
          failedSequence: record.sequence,
          failedEventId: record.eventId,
          type: "INVALID_EVENT_ID",
          verifiedCount,
          totalCount,
          verifiedAt: new Date().toISOString(),
        };
      }
      if (seenEventIds.has(record.eventId)) {
        return {
          verified: false,
          error: `Duplicate eventId detected at sequence ${record.sequence}: eventId '${record.eventId}' already used.`,
          failedSequence: record.sequence,
          failedEventId: record.eventId,
          type: "DUPLICATE_EVENT_ID",
          verifiedCount,
          totalCount,
          verifiedAt: new Date().toISOString(),
        };
      }
      seenEventIds.add(record.eventId);
    }

    // 1. Sequence monotonicity check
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

    // 2. Hash continuity check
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

    // 3. Cryptographic integrity check
    let recalculatedHash;
    try {
      recalculatedHash = computeRecordHash(record, secret);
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

  return {
    verified: true,
    totalRecords: verifiedCount,
    latestSequence: lastRecord.sequence,
    headHash: lastRecord.hash,
    keyVersion: lastRecord.keyVersion,
    verifiedAt: new Date().toISOString(),
  };
}

// =====================================================================
// TEST RUNNER
// =====================================================================

function runInMemoryAuditTests() {
  console.log("==================================================================");
  console.log("🧪 IN-MEMORY AUDIT CHAIN CRYPTOGRAPHIC INTEGRITY TEST SUITE");
  console.log("   (Running pure in-memory tests with ZERO database connectivity)");
  console.log("==================================================================\n");

  let passedTests = 0;

  // -------------------------------------------------------------------
  // TEST 1: Empty chain baseline verification
  // -------------------------------------------------------------------
  console.log("▶ Test 1: Empty chain baseline verification...");
  {
    const report = verifyAuditChainInMemory([]);
    assert.strictEqual(report.verified, true, "Empty chain must verify");
    assert.strictEqual(report.totalRecords, 0, "Total records must be 0");
    assert.strictEqual(report.headHash, GENESIS_HASH, "Head hash must be genesis hash");
    console.log("  ✔ Passed: Empty chain verifies with 0 records and genesis hash");
    passedTests++;
  }

  // -------------------------------------------------------------------
  // TEST 2: Valid linear chain from genesis (Sequences 1..5)
  // -------------------------------------------------------------------
  console.log("\n▶ Test 2: Valid linear chain from genesis (Sequences 1..5)...");
  {
    const chain = [];
    let prevHash = GENESIS_HASH;

    for (let seq = 1; seq <= 5; seq++) {
      const rec = createInMemoryRecord({
        sequence: seq,
        previousHash: prevHash,
        action: `ACTION_${seq}`,
        entityId: `ENTITY_${seq}`,
        metadata: { step: seq },
      });
      chain.push(rec);
      prevHash = rec.hash;
    }

    const report = verifyAuditChainInMemory(chain);
    assert.strictEqual(report.verified, true, `Chain must verify: ${report.error}`);
    assert.strictEqual(report.totalRecords, 5, "Total records must be 5");
    assert.strictEqual(report.latestSequence, 5, "Latest sequence must be 5");
    assert.strictEqual(report.headHash, chain[4].hash, "Head hash must match sequence 5 hash");
    console.log("  ✔ Passed: 5-record linear chain verified cryptographically");
    passedTests++;
  }

  // -------------------------------------------------------------------
  // TEST 3: Sequence gap detection (Missing intermediate sequence 3)
  // -------------------------------------------------------------------
  console.log("\n▶ Test 3: Sequence gap detection (Missing sequence 3)...");
  {
    const chain = [];
    const rec1 = createInMemoryRecord({ sequence: 1, previousHash: GENESIS_HASH, action: "STEP_1" });
    const rec2 = createInMemoryRecord({ sequence: 2, previousHash: rec1.hash, action: "STEP_2" });
    // Skip sequence 3, jump directly to sequence 4
    const rec4 = createInMemoryRecord({ sequence: 4, previousHash: rec2.hash, action: "STEP_4" });

    chain.push(rec1, rec2, rec4);

    const report = verifyAuditChainInMemory(chain);
    assert.strictEqual(report.verified, false, "Chain with sequence gap must fail verification");
    assert.strictEqual(report.type, "SEQUENCE_GAP_OR_OUT_OF_ORDER", "Error type must be SEQUENCE_GAP_OR_OUT_OF_ORDER");
    assert.strictEqual(report.failedSequence, 4, "Failed sequence must be sequence 4");
    assert.strictEqual(report.verifiedCount, 2, "Exactly 2 records must have passed before failure");
    console.log("  ✔ Passed: Sequence gap correctly detected at sequence 4 (expected sequence 3)");
    passedTests++;
  }

  // -------------------------------------------------------------------
  // TEST 4: Broken previousHash linkage detection
  // -------------------------------------------------------------------
  console.log("\n▶ Test 4: Broken previousHash linkage detection...");
  {
    const rec1 = createInMemoryRecord({ sequence: 1, previousHash: GENESIS_HASH, action: "STEP_1" });
    // Intentionally inject invalid previousHash
    const corruptedPrevHash = "ffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffff";
    const rec2 = createInMemoryRecord({
      sequence: 2,
      previousHash: corruptedPrevHash,
      action: "STEP_2",
    });

    const report = verifyAuditChainInMemory([rec1, rec2]);
    assert.strictEqual(report.verified, false, "Chain with broken hash linkage must fail");
    assert.strictEqual(report.type, "BROKEN_PREVIOUS_HASH_LINK", "Error type must be BROKEN_PREVIOUS_HASH_LINK");
    assert.strictEqual(report.failedSequence, 2, "Failed sequence must be 2");
    console.log("  ✔ Passed: Broken previousHash linkage correctly rejected at sequence 2");
    passedTests++;
  }

  // -------------------------------------------------------------------
  // TEST 5: Payload tampering detection (Altered action, actor, entity, metadata, timestamp)
  // -------------------------------------------------------------------
  console.log("\n▶ Test 5: Payload tampering detection across all fields...");
  {
    const fieldsToTamper = [
      { field: "action", tamperedVal: "MALICIOUS_ACTION" },
      { field: "actorRole", tamperedVal: "superadmin" },
      { field: "actorUserId", tamperedVal: "attacker_user_99" },
      { field: "entityType", tamperedVal: "ForgedEntity" },
      { field: "entityId", tamperedVal: "HACKED_ENTITY" },
      { field: "timestamp", tamperedVal: new Date("2020-01-01T00:00:00.000Z") },
      { field: "metadata", tamperedVal: { injected: "backdoor" } },
    ];

    for (const item of fieldsToTamper) {
      const rec = createInMemoryRecord({ sequence: 1, previousHash: GENESIS_HASH });
      // Mutate field after hash was computed
      rec[item.field] = item.tamperedVal;

      const report = verifyAuditChainInMemory([rec]);
      assert.strictEqual(report.verified, false, `Tampering ${item.field} must fail verification`);
      assert.strictEqual(report.type, "PAYLOAD_TAMPERING_DETECTED", `Error type must be PAYLOAD_TAMPERING_DETECTED for ${item.field}`);
      assert.strictEqual(report.failedSequence, 1, "Failed sequence must be 1");
    }
    console.log(`  ✔ Passed: Cryptographic HMAC detected tampering across ${fieldsToTamper.length} distinct fields`);
    passedTests++;
  }

  // -------------------------------------------------------------------
  // TEST 6: Hash tampering detection (Altered digest with intact payload)
  // -------------------------------------------------------------------
  console.log("\n▶ Test 6: Hash tampering detection (Altered digest with intact payload)...");
  {
    const rec = createInMemoryRecord({ sequence: 1, previousHash: GENESIS_HASH });
    // Flip bits in the hash
    rec.hash = "deadbeef" + rec.hash.substring(8);

    const report = verifyAuditChainInMemory([rec]);
    assert.strictEqual(report.verified, false, "Tampered hash must fail verification");
    assert.strictEqual(report.type, "PAYLOAD_TAMPERING_DETECTED", "Error type must indicate hash mismatch");
    console.log("  ✔ Passed: Hash tampering detected when stored digest is forged");
    passedTests++;
  }

  // -------------------------------------------------------------------
  // TEST 7: Duplicate sequence numbers detection
  // -------------------------------------------------------------------
  console.log("\n▶ Test 7: Duplicate sequence numbers detection...");
  {
    const rec1a = createInMemoryRecord({ sequence: 1, previousHash: GENESIS_HASH, action: "STEP_1A" });
    const rec1b = createInMemoryRecord({ sequence: 1, previousHash: GENESIS_HASH, action: "STEP_1B" });

    const report = verifyAuditChainInMemory([rec1a, rec1b]);
    assert.strictEqual(report.verified, false, "Duplicate sequence must fail verification");
    assert.strictEqual(report.type, "DUPLICATE_SEQUENCE", "Error type must be DUPLICATE_SEQUENCE");
    assert.strictEqual(report.failedSequence, 1, "Failed sequence must be 1");
    console.log("  ✔ Passed: Duplicate sequence 1 rejected immediately");
    passedTests++;
  }

  // -------------------------------------------------------------------
  // TEST 8: Invalid event IDs detection (Null, empty, malformed UUID)
  // -------------------------------------------------------------------
  console.log("\n▶ Test 8: Invalid event IDs detection (Null, empty, malformed UUID)...");
  {
    const invalidEventIds = [
      null,
      "",
      "not-a-uuid",
      "12345",
      "g0000000-0000-4000-8000-000000000000", // invalid hex
      "00000000-0000-1000-8000-000000000000", // v1 uuid, not v4
    ];

    for (const invalidId of invalidEventIds) {
      const rec = createInMemoryRecord({
        sequence: 1,
        previousHash: GENESIS_HASH,
        eventId: invalidId,
      });

      const report = verifyAuditChainInMemory([rec], { strictEventId: true });
      assert.strictEqual(report.verified, false, `Event ID '${invalidId}' must fail validation`);
      assert.strictEqual(report.type, "INVALID_EVENT_ID", "Error type must be INVALID_EVENT_ID");
    }
    console.log(`  ✔ Passed: All ${invalidEventIds.length} invalid eventId variants rejected`);
    passedTests++;
  }

  // -------------------------------------------------------------------
  // TEST 9: Date canonicalization edge cases (Date object vs ISO string)
  // -------------------------------------------------------------------
  console.log("\n▶ Test 9: Date canonicalization edge cases...");
  {
    const isoString = "2026-11-21T18:30:45.123Z";
    const dateObj = new Date(isoString);

    // 1. Timestamp as Date object vs ISO string must yield identical hash
    const recDateObj = {
      sequence: 1,
      eventId: crypto.randomUUID(),
      actorUserId: "user1",
      actorRole: "admin",
      action: "DATE_TEST",
      entityType: "DateEntity",
      entityId: "D_01",
      timestamp: dateObj,
      metadata: {},
      previousHash: GENESIS_HASH,
      keyVersion: "v1",
    };
    const hashFromDate = computeRecordHash(recDateObj);

    const recDateStr = {
      ...recDateObj,
      timestamp: isoString,
    };
    const hashFromStr = computeRecordHash(recDateStr);

    assert.strictEqual(
      hashFromDate,
      hashFromStr,
      "Hash computed from Date object must identically match hash from ISO-8601 string"
    );

    // 2. Canonical JSON stringify sorting order check
    const unorderedObj = { zebra: 1, apple: 2, mango: 3, banana: 4 };
    const orderedString = canonicalJsonStringify(unorderedObj);
    assert.strictEqual(
      orderedString,
      '{"apple":2,"banana":4,"mango":3,"zebra":1}',
      "Keys must be alphabetically sorted at all levels"
    );

    // 3. Nested object key ordering
    const nestedUnordered = { z: { b: 1, a: 2 }, a: [3, 2, 1] };
    const nestedString = canonicalJsonStringify(nestedUnordered);
    assert.strictEqual(
      nestedString,
      '{"a":[3,2,1],"z":{"a":2,"b":1}}',
      "Nested keys must be alphabetically sorted recursively"
    );

    console.log("  ✔ Passed: Deterministic date and recursive key canonicalization verified");
    passedTests++;
  }

  // -------------------------------------------------------------------
  // TEST 10: Unauthenticated observed boundary handling across missing sequence gaps
  // -------------------------------------------------------------------
  console.log("\n▶ Test 10: Unauthenticated observed boundary handling (Segmented Chain Analysis)...");
  {
    // Simulate real production state: Segment A (seq 1..3), Missing Gap (seq 4..6), Segment B (seq 7..9)
    const segmentA = [];
    let prevA = GENESIS_HASH;
    for (let s = 1; s <= 3; s++) {
      const rec = createInMemoryRecord({ sequence: s, previousHash: prevA, action: `SEG_A_${s}` });
      segmentA.push(rec);
      prevA = rec.hash;
    }

    const segmentB = [];
    // Segment B has its own starting previousHash (as observed in production after missing sequences)
    let prevB = "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";
    for (let s = 7; s <= 9; s++) {
      const rec = createInMemoryRecord({ sequence: s, previousHash: prevB, action: `SEG_B_${s}` });
      segmentB.push(rec);
      prevB = rec.hash;
    }

    const combinedChain = [...segmentA, ...segmentB];

    // Under standard strict continuous check: MUST FAIL due to sequence gap
    const strictReport = verifyAuditChainInMemory(combinedChain, { allowObservedBoundaries: false });
    assert.strictEqual(strictReport.verified, false, "Strict continuous check must fail across gap");
    assert.strictEqual(strictReport.type, "SEQUENCE_GAP_OR_OUT_OF_ORDER", "Strict check reports SEQUENCE_GAP_OR_OUT_OF_ORDER");

    // Under segmented boundary analysis:
    const segmentedReport = verifyAuditChainInMemory(combinedChain, { allowObservedBoundaries: true });
    assert.strictEqual(segmentedReport.isSegmented, true, "Must be flagged as segmented");
    assert.strictEqual(segmentedReport.allSegmentsInternallyValid, true, "Both segments must be internally valid");
    assert.strictEqual(segmentedReport.segmentCount, 2, "Must identify exactly 2 segments");
    assert.strictEqual(segmentedReport.unauthenticatedGaps.length, 1, "Must identify exactly 1 gap");
    assert.strictEqual(segmentedReport.unauthenticatedGaps[0].from, 4, "Gap starts at sequence 4");
    assert.strictEqual(segmentedReport.unauthenticatedGaps[0].to, 6, "Gap ends at sequence 6");
    assert.strictEqual(segmentedReport.verified, false, "Overall chain is unverified due to unauthenticated gap");
    assert.strictEqual(segmentedReport.type, "UNAUTHENTICATED_BOUNDARY_GAP", "Type must be UNAUTHENTICATED_BOUNDARY_GAP");

    console.log("  ✔ Passed: Segmented boundary analysis successfully authenticated disconnected blocks and classified gap (4..6)");
    passedTests++;
  }

  console.log("\n==================================================================");
  console.log(`🎉 ALL ${passedTests} IN-MEMORY AUDIT INTEGRITY TESTS PASSED`);
  console.log("==================================================================\n");
}

// Module export for reusability
module.exports = {
  GENESIS_HASH,
  TEST_HMAC_SECRET,
  canonicalJsonStringify,
  computeRecordHash,
  createInMemoryRecord,
  verifyAuditChainInMemory,
  runInMemoryAuditTests,
};

// Execute if run directly
if (require.main === module) {
  runInMemoryAuditTests();
}
