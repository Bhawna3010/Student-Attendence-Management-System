# Phase 2E Step 5B — Audit Integrity Remediation Architecture Plan (Version 2.2.0)

**Date:** November 20, 2026  
**Document Version:** 2.2.0 (Hardened Production Architecture & Remediation Specification)  
**Execution Mode:** STRICTLY PLANNING ONLY (No Code Edits, No Database Writes, No Network Calls)  
**Target:** Cryptographic Audit Chain Integrity, Multi-Epoch Checkpointing, CAS Transactional Concurrency, Unauthenticated Observed Boundary Semantics, Backward-Compatible V1 Golden Vectors, Fail-Closed Test Identity Protection, and Least-Privilege Database Permissions  
**Database:** MongoDB Atlas 3-Node Replica Set (`atlas-ctj2w8-shard-0`, MongoDB v8.0.37)  
**Workspace:** `C:\Users\pc\Desktop\Student_Attendence_Management_System`

---

## 1. Absolute Planning Restrictions & Scope

In strict adherence to planning constraints:
1. **Zero source code modifications** are made in this turn.
2. **Zero environment file (`.env`) modifications** are made.
3. **Zero MongoDB writes, document mutations, resets, or repairs** are executed.
4. **Zero checkpoint documents or control records** are created.
5. **No database index changes** are performed.
6. **No database permissions or Atlas user roles** are altered.
7. **No test suites connecting to or mutating any database** are executed.
8. **The four protected orphan records, six preserved Step 2 fixtures, eight legacy attendance records, and all 40 existing audit records** remain 100% untouched.
9. **Zero credentials or HMAC secret values** are revealed or printed.
10. **Neither Step 5C nor Step 5D** has been initiated.
11. **Stage 1 implementation has NOT begun.**

---

## 2. Section A: Exact Epoch Boundaries, Transition Semantics & CAS Transaction

### 2.1 Cryptographic Model & Honest Boundary Semantics

- **Model Specification:** The system implements an **Epoch-Based Linear Hash Chain with Cryptographic Boundary Anchors**:
  $$H_i = \text{HMAC-SHA256}(K, P_i \parallel H_{i-1})$$
- **Rejection of Merkle Tree Claims:** RFC 6962 governs Certificate Transparency using Binary Merkle Trees ($O(\log N)$ inclusion proofs). Claiming RFC 6962 compliance for a linear hash chain is technically invalid.
- **Zero Fictional Repair:** Checkpointing **never claims to reconstruct, repair, or backfill** the 12 missing records (sequences 19–30). They were deleted during test harness execution and are permanently unrecoverable. Checkpointing formally anchors the existing state, records the historical gap, and establishes an independently verifiable forward chain.

---

### 2.2 Exact Epoch Boundaries & Structural Definitions

```mermaid
flowchart TD
    subgraph Epoch1["Epoch 1: Historical Development Phase (Permanently SEALED_COMPROMISED)"]
        S1["Seq 1<br/>(Genesis)"] --> S18["... Seq 18<br/>Hash: e13ef0..."]
        S18 -.->|PERMANENTLY MISSING GAP: Sequences 19-30| S31["Seq 31<br/>previousHash: ae10c7...<br/>(Unauthenticated Observed Boundary)"]
        S31 --> S52["... Seq 52<br/>Hash: 8c2043...<br/>EventId: 0f4de586..."]
    end

    subgraph Transition["Atomic Boundary Handshake (Multi-Document ACID Transaction with CAS)"]
        S52 ===|Anchors Seq 52 Hash| S53["Seq 53: Boundary Control Record<br/>(epoch: 2, isControlRecord: true)<br/>action: AUDIT_EPOCH_TRANSITION<br/>keyVersion: v2"]
        S53 -.->|Links| EpochReg["AuditEpoch Collection<br/>• Epoch 1: SEALED_COMPROMISED<br/>• Epoch 2: ACTIVE"]
    end

    subgraph Epoch2["Epoch 2: Active Production Chain (100% Strict Continuity)"]
        S53 ===|previousHash: Hash of Seq 53| S54["Seq 54: First Business Event<br/>(epoch: 2, isControlRecord: false)<br/>keyVersion: v2"]
        S54 --> S55["... Seq 55+"]
    end
```

#### A. Epoch 1 Definition (Historical)
- **Status:** Permanently `SEALED_COMPROMISED`.
- **Sequence Range:** Sequences 1 through 52 (40 existing records total).
- **Contained Gap:** Sequences 19 through 30 (12 unrecoverable deleted test records).
- **Start Hash:** Genesis Hash (`0000000000000000000000000000000000000000000000000000000000000000`).
- **End Hash:** Sequence 52 hash (`8c2043059b0040496eeb40d5980c019d5fe109199e362be9603bfb7ec6c47bea`).
- **Last Event ID:** `"0f4de586-dd56-4159-bd0f-7b75c22e7d98"`.
- **Key Version:** `"v1"`.

#### B. Sequence 53 Definition (Epoch Boundary Transition Control Record)
- **Namespace & Epoch Assignment:** Sequence 53 belongs to **Epoch 2** as its **Initial Control Anchor Record** (`epoch: 2`, `sequence: 53`, `isControlRecord: true`).
- **Action:** `"AUDIT_EPOCH_TRANSITION"`.
- **Actor Role:** `"system"`.
- **Actor User ID:** `"SYSTEM_MIGRATION_RUNNER"`.
- **Entity Type:** `"AuditEpoch"`.
- **Entity ID:** `"1"`.
- **Previous Hash:** `"8c2043059b0040496eeb40d5980c019d5fe109199e362be9603bfb7ec6c47bea"` (Strictly commits to Sequence 52).
- **Key Version:** `"v2"`.
- **Metadata Payload:**
  ```json
  {
    "transition": "EPOCH_1_TO_EPOCH_2",
    "sealedEpoch": 1,
    "sealedStatus": "SEALED_COMPROMISED",
    "sealedEndSequence": 52,
    "sealedEndHash": "8c2043059b0040496eeb40d5980c019d5fe109199e362be9603bfb7ec6c47bea",
    "missingSequences": [19, 20, 21, 22, 23, 24, 25, 26, 27, 28, 29, 30],
    "unrecoverableExitHash": "ae10c7f5e655127cc4562828dee3f716a3cb9d0ead30ef88fc1c71fffa11a02d",
    "firstNormalSequence": 54,
    "reason": "Seal compromised development calibration epoch and establish verified production chain."
  }
  ```

#### C. Epoch 2 Definition (Active)
- **Status:** `ACTIVE`.
- **Start Sequence:** 53 (Boundary Anchor Control Record).
- **First Normal Business Event:** Sequence 54 (`epoch: 2`, `isControlRecord: false`, `previousHash: hash(seq53)`).
- **Key Version:** `"v2"`.
- **Continuity Requirement:** Strictly unbroken linear sequence ($53, 54, 55, \dots$) with zero permitted gaps, missing sequences, or out-of-order records.

---

### 2.3 Checkpoint Transaction: Real Write Locking & CAS Atomicity

#### The Read-Only `findOne` Fallback Fallacy
In MongoDB WiredTiger multi-document transactions, a read operation (`findOne`) does **not** acquire an exclusive lock or prevent other concurrent transactions from reading or writing. If two concurrent requests execute `findOne`, both see `lastSequence === 52` and proceed to generate Sequence 53. If a normal business mutation runs concurrently with a naive checkpoint script, the business mutation can advance the head sequence between the checkpoint's `findOne` and its subsequent writes.

#### Rigorous CAS (Compare-And-Swap) Specification
To guarantee true atomic mutual exclusion, sequence stability, and concurrency protection, checkpoint execution must implement a **Real Conditional Write / CAS Operation on `AUDIT_CHAIN_HEAD` inside the ACID transaction**:

```javascript
/**
 * Atomic Checkpoint Transition Execution with Compare-And-Swap (CAS)
 * Executes inside MongoDB Atlas Replica Set Transaction
 */
async function executeEpoch1CheckpointTransaction(mongooseInstance, options = {}) {
  const session = await mongooseInstance.startSession();
  
  // Deterministic, idempotent stable event ID generated once before transaction attempts
  const stableEventId = options.stableEventId || crypto.randomUUID();
  const EXPECTED_PREV_SEQ = 52;
  const EXPECTED_PREV_HASH = "8c2043059b0040496eeb40d5980c019d5fe109199e362be9603bfb7ec6c47bea";
  const TARGET_SEQ = 53;

  try {
    const result = await session.withTransaction(async () => {
      // 1. REAL WRITE LOCK / CAS OPERATION ON AUDIT_CHAIN_HEAD
      // This atomic update acquires an exclusive intent-exclusive write lock on the document.
      // It will fail if lastSequence or headHash was modified by any concurrent writer.
      const casResult = await mongooseInstance.connection.collection("auditmetadatas").updateOne(
        {
          _id: "AUDIT_CHAIN_HEAD",
          lastSequence: EXPECTED_PREV_SEQ,
          headHash: EXPECTED_PREV_HASH
        },
        {
          $set: {
            lastSequence: TARGET_SEQ,
            // Temporary lock marker indicating transition in progress
            transitionInProgress: true,
            updatedAt: new Date()
          }
        },
        { session }
      );

      // Verify CAS match count
      if (casResult.matchedCount !== 1) {
        // Head was modified concurrently or does not match expected state
        const currentHead = await mongooseInstance.connection.collection("auditmetadatas")
          .findOne({ _id: "AUDIT_CHAIN_HEAD" }, { session });
        
        throw new Error(
          `CAS_PRECONDITION_FAILED: Expected AUDIT_CHAIN_HEAD at seq ${EXPECTED_PREV_SEQ} ` +
          `hash ${EXPECTED_PREV_HASH}. Actual state: seq ${currentHead ? currentHead.lastSequence : 'MISSING'}. ` +
          `A concurrent event advanced the head or preflight conditions were not met. Checkpoint aborted.`
        );
      }

      // 2. Prepare Sequence 53 Payload using Stable Event ID
      const seq53Payload = {
        eventId: stableEventId,
        sequence: TARGET_SEQ,
        epoch: 2,
        isControlRecord: true,
        actorUserId: "SYSTEM_MIGRATION_RUNNER",
        actorRole: "system",
        action: "AUDIT_EPOCH_TRANSITION",
        entityType: "AuditEpoch",
        entityId: "1",
        timestamp: new Date().toISOString(),
        metadata: {
          transition: "EPOCH_1_TO_EPOCH_2",
          sealedEpoch: 1,
          sealedStatus: "SEALED_COMPROMISED",
          sealedEndSequence: 52,
          sealedEndHash: EXPECTED_PREV_HASH,
          missingSequences: [19, 20, 21, 22, 23, 24, 25, 26, 27, 28, 29, 30],
          unrecoverableExitHash: "ae10c7f5e655127cc4562828dee3f716a3cb9d0ead30ef88fc1c71fffa11a02d",
          firstNormalSequence: 54,
          reason: "Seal compromised development calibration epoch and establish verified production chain."
        },
        previousHash: EXPECTED_PREV_HASH,
        keyVersion: "v2"
      };

      // 3. Compute Cryptographic Hash under Canonicalizer V2
      const seq53Hash = computeAuditHashV2(seq53Payload);
      seq53Payload.hash = seq53Hash;

      // 4. Insert Sequence 53 Control Record into auditlogs
      // Relies on unique compound index { sequence: 1 } and { eventId: 1 }
      await mongooseInstance.connection.collection("auditlogs").insertOne(
        seq53Payload,
        { session }
      );

      // 5. Insert Epoch 1 (SEALED_COMPROMISED) into auditepochs
      await mongooseInstance.connection.collection("auditepochs").insertOne(
        {
          epochNumber: 1,
          status: "SEALED_COMPROMISED",
          startSequence: 1,
          endSequence: 52,
          startHash: "0000000000000000000000000000000000000000000000000000000000000000",
          endHash: EXPECTED_PREV_HASH,
          missingSequences: [19, 20, 21, 22, 23, 24, 25, 26, 27, 28, 29, 30],
          incidentReport: {
            reason: "Deleted during Step 5B automated test harness teardown",
            recovered: false,
            unrecoverableExitHash: "ae10c7f5e655127cc4562828dee3f716a3cb9d0ead30ef88fc1c71fffa11a02d",
            observedBoundarySequence: 31
          },
          sealedAt: new Date()
        },
        { session }
      );

      // 6. Insert Epoch 2 (ACTIVE) into auditepochs
      await mongooseInstance.connection.collection("auditepochs").insertOne(
        {
          epochNumber: 2,
          status: "ACTIVE",
          startSequence: TARGET_SEQ,
          controlRecordSequence: TARGET_SEQ,
          controlRecordHash: seq53Hash,
          keyVersion: "v2",
          firstNormalSequence: 54,
          createdAt: new Date()
        },
        { session }
      );

      // 7. Finalize AUDIT_CHAIN_HEAD update with computed seq53Hash and clear lock marker
      const finalHeadUpdate = await mongooseInstance.connection.collection("auditmetadatas").updateOne(
        {
          _id: "AUDIT_CHAIN_HEAD",
          lastSequence: TARGET_SEQ,
          transitionInProgress: true
        },
        {
          $set: {
            headHash: seq53Hash,
            keyVersion: "v2",
            transitionInProgress: false,
            updatedAt: new Date()
          }
        },
        { session }
      );

      if (finalHeadUpdate.modifiedCount !== 1) {
        throw new Error("ATOMICITY_FAILURE: Failed to finalize AUDIT_CHAIN_HEAD state.");
      }

      return { sequence: TARGET_SEQ, hash: seq53Hash, eventId: stableEventId };
    }, {
      readConcern: { level: "majority" },
      writeConcern: { w: "majority", j: true }
    });

    return result;
  } finally {
    await session.endSession();
  }
}
```

#### Concurrency & Failure Recovery Analysis:
1. **Handling Concurrent Normal Audit Writers:**
   - Any normal business event attempting to append via `recordAuditEvent` executes an atomic conditional increment on `AUDIT_CHAIN_HEAD`.
   - If a normal business mutation executes while the checkpoint transaction holds the write lock on `AUDIT_CHAIN_HEAD`, MongoDB's lock manager queues the business mutation until the transaction commits or aborts, or throws a `WriteConflict` (error 112).
   - If the business mutation commits *before* the checkpoint script executes, `AUDIT_CHAIN_HEAD.lastSequence` advances to 53+. The checkpoint's CAS operation (`lastSequence: 52`) matches 0 documents (`matchedCount: 0`). The transaction immediately throws `CAS_PRECONDITION_FAILED` and aborts cleanly.
2. **Action on Concurrent Head Advancement:**
   - The checkpoint script halts execution immediately.
   - It performs zero inserts into `auditepochs` or `auditlogs`.
   - It emits a critical operator alert: `HEAD_ADVANCED_CONCURRENTLY: Live chain was modified during migration preflight. Sequence 52 is no longer the head. Aborting checkpoint.`
   - Manual operator intervention is required to inspect the newly appended business events and formulate an updated target sequence before re-attempting.
3. **Transaction Retries & Stable Event ID:**
   - Transient network glitches or `TransientTransactionError` trigger driver-level transaction retries.
   - Using `stableEventId` ensures that across retry attempts within the transaction wrapper, the exact same `eventId` is used.
   - If `AuditLog.insertOne` failed due to a unique index conflict (`E11000` on `sequence`), the transaction aborts without creating sequence holes. Blind retries without re-evaluating CAS conditions are strictly forbidden.

---

## 3. Section B: Historical Gap Acknowledgment & Boundary Classification

### 3.1 Unrecoverable Gap: Sequences 19 through 30

The investigation in `PHASE_2E_STEP_5B_AUDIT_CHAIN_ROOT_CAUSE_REPORT.md` proved that:
- Sequences 19–30 were inserted during the execution of `test_phase_2e_step5b_audit_logging.cjs`.
- In lines 771–773 of that test, the `finally` teardown block invoked:
  `mongoose.connection.collection("auditlogs").deleteMany({ _id: { $in: cleanup.auditLogIds } })`
- These documents were physically deleted from MongoDB Atlas storage.
- There are no replica set oplog records spanning back to that timestamp, no external cold storage backups containing these 12 ephemeral test events, and no task logs preserving the exact payloads.
- **Conclusion:** Sequences 19–30 are **permanently unrecoverable**.

---

### 3.2 Sequence 31 PreviousHash as an Unauthenticated Observed Boundary Value

> [!IMPORTANT]
> **Cryptographic Integrity Principle:**  
> In Sequence 31's stored document in MongoDB Atlas:
> - `sequence: 31`
> - `previousHash: "ae10c7f5e655127cc4562828dee3f716a3cb9d0ead30ef88fc1c71fffa11a02d"`
> 
> Because Sequence 30 was destroyed, **`seq31.previousHash` is an observed boundary value, NOT an independently authenticated hash of the missing Sequence 30 record.**

1. **Why It Cannot Be Independently Authenticated:**
   - In a valid hash chain, $H_i = \text{HMAC}(P_i \parallel H_{i-1})$. Verification of link $i$ requires having $P_{i-1}$ and $H_{i-2}$ to independently recompute $H_{i-1}$ and assert $H_{i-1} == \text{record}_i.previousHash$.
   - Because $P_{30}$ does not exist, we cannot independently verify whether `"ae10c7f5..."` was indeed the valid HMAC of Sequence 30, whether Sequence 30 was tampered with prior to deletion, or whether additional intermediate records existed.
2. **Honest Verifier Classification:**
   - The verifier must **never** describe the missing range (19–30) or the boundary at Sequence 31 as cryptographically verified.
   - The boundary between Sequence 18 and Sequence 31 must be explicitly flagged and reported as:
     `boundaryType: "UNAUTHENTICATED_OBSERVED_BOUNDARY"`.
3. **Absolute Document Preservation:**
   - The existing documents for Sequence 31 and Sequence 52 must be preserved **exactly as they exist in the database**.
   - No retroactive rewriting of `seq31.previousHash` or `seq31.hash`.
   - No synthetic Sequence 30 placeholder record inserted.

---

### 3.3 Verification Engine Mechanics (`verifyAuditChain`)

The verification engine traverses the database and structures its evaluation into distinct epoch assessments:

```javascript
/**
 * Epoch-Aware Audit Chain Verification Engine
 */
async function verifyAuditChain(mongooseInstance) {
  const auditLogs = await mongooseInstance.connection.collection("auditlogs")
    .find({})
    .sort({ sequence: 1 })
    .toArray();

  const auditEpochs = await mongooseInstance.connection.collection("auditepochs")
    .find({})
    .sort({ epochNumber: 1 })
    .toArray();

  const metadata = await mongooseInstance.connection.collection("auditmetadatas")
    .findOne({ _id: "AUDIT_CHAIN_HEAD" });

  const epoch1Meta = auditEpochs.find(e => e.epochNumber === 1);
  const epoch2Meta = auditEpochs.find(e => e.epochNumber === 2);

  const report = {
    overallVerified: false, // Invariant: Epoch 1 is compromised, so overallVerified is ALWAYS false
    status: "HISTORICAL_GAP_ACKNOWLEDGED",
    activeEpoch: epoch2Meta ? 2 : 1,
    epochs: []
  };

  // --- EPOCH 1 EVALUATION (Sequences 1 through 52) ---
  const epoch1Records = auditLogs.filter(r => r.sequence <= 52);
  let epoch1Valid = true;
  const verifiedSeq1To18 = [];
  const verifiedSeq31To52 = [];

  // 1. Verify Sequences 1 to 18 (Genesis up to gap)
  let expectedPrevHash = "0000000000000000000000000000000000000000000000000000000000000000";
  for (const record of epoch1Records.filter(r => r.sequence <= 18)) {
    if (record.previousHash !== expectedPrevHash) { epoch1Valid = false; break; }
    const computed = computeAuditHashV1(record);
    if (computed !== record.hash) { epoch1Valid = false; break; }
    expectedPrevHash = record.hash;
    verifiedSeq1To18.push(record.sequence);
  }

  // 2. Acknowledge Sequences 19 to 30 Gap
  const acknowledgedGap = [19, 20, 21, 22, 23, 24, 25, 26, 27, 28, 29, 30];

  // 3. Evaluate Sequence 31 as Unauthenticated Observed Boundary
  const seq31 = epoch1Records.find(r => r.sequence === 31);
  let seq31BoundaryValid = false;
  if (seq31) {
    // We verify internal consistency of Seq 31: its stored hash matches computeAuditHashV1(seq31)
    // using its observed previousHash, BUT previousHash itself cannot be verified against Seq 30.
    const computed31 = computeAuditHashV1(seq31);
    seq31BoundaryValid = (computed31 === seq31.hash);
  }

  // 4. Verify Sequences 31 to 52 (Resumed chain up to Epoch 1 seal)
  if (seq31 && seq31BoundaryValid) {
    expectedPrevHash = seq31.hash;
    verifiedSeq31To52.push(31);
    for (const record of epoch1Records.filter(r => r.sequence >= 32 && r.sequence <= 52)) {
      if (record.previousHash !== expectedPrevHash) { epoch1Valid = false; break; }
      const computed = computeAuditHashV1(record);
      if (computed !== record.hash) { epoch1Valid = false; break; }
      expectedPrevHash = record.hash;
      verifiedSeq31To52.push(record.sequence);
    }
  }

  report.epochs.push({
    epochNumber: 1,
    status: epoch1Meta ? epoch1Meta.status : "UNSEALED_COMPROMISED",
    verified: false, // Never reported as verified!
    missingSequences: acknowledgedGap,
    observedBoundarySequence: 31,
    boundaryClassification: "UNAUTHENTICATED_OBSERVED_BOUNDARY",
    verifiedCount: verifiedSeq1To18.length + verifiedSeq31To52.length, // 40
    startSequence: 1,
    endSequence: 52,
    endHash: expectedPrevHash
  });

  // --- EPOCH 2 EVALUATION (Sequence 53 onward) ---
  if (epoch2Meta) {
    const epoch2Records = auditLogs.filter(r => r.sequence >= 53);
    let epoch2Continuity = true;
    let expectedEpoch2PrevHash = epoch1Meta.endHash; // Must anchor exactly to Seq 52 hash

    for (let i = 0; i < epoch2Records.length; i++) {
      const record = epoch2Records[i];
      const expectedSeq = 53 + i;

      if (record.sequence !== expectedSeq || record.previousHash !== expectedEpoch2PrevHash) {
        epoch2Continuity = false;
        break;
      }

      if (record.keyVersion !== "v2") {
        epoch2Continuity = false;
        break;
      }

      const computed = computeAuditHashV2(record);
      if (computed !== record.hash) {
        epoch2Continuity = false;
        break;
      }

      expectedEpoch2PrevHash = record.hash;
    }

    report.epochs.push({
      epochNumber: 2,
      status: "ACTIVE",
      verified: epoch2Continuity,
      continuityIntact: epoch2Continuity,
      verifiedCount: epoch2Records.length,
      startSequence: 53,
      latestSequence: metadata.lastSequence
    });
  }

  return report;
}
```

---

## 4. Section C: Backward-Compatible Versioned Metadata Serialization & V1 Golden Vectors

### 4.1 Strict Version Dispatch (Zero Silent Fallback)

To eliminate downgrade attacks and ensure deterministic verification across different key versions:

```mermaid
flowchart TD
    Record["Audit Record for Hash Verification"] --> VCheck{"Inspect record.keyVersion"}
    VCheck -- "keyVersion === 'v1'" --> V1["Canonicalizer v1 (Legacy Engine)<br/>• Preserves byte-for-byte evaluation for seq 1..52<br/>• Reproduces historical Date handling (empty object / stripped)<br/>• Strictly read-only for historical logs"]
    VCheck -- "keyVersion === 'v2'" --> V2["Canonicalizer v2 (Modern Engine)<br/>• Explicit Date -> UTC ISO 8601 string<br/>• Stores EXACT string hashed<br/>• Strict validation: zero empty objects<br/>• Mandatory for all new writes"]
    VCheck -- "Other / Unknown / Undefined" --> Err["THROW FATAL ERROR<br/>UnsupportedKeyVersionError (Zero Silent Fallback)"]
```

```javascript
function verifyRecordHash(record) {
  let recalculatedHash;
  
  if (record.keyVersion === "v2") {
    recalculatedHash = computeAuditHashV2(record);
    if (recalculatedHash !== record.hash) {
      return { verified: false, error: "PAYLOAD_TAMPERING_DETECTED", sequence: record.sequence };
    }
  } else if (record.keyVersion === "v1") {
    recalculatedHash = computeAuditHashV1(record);
    if (recalculatedHash !== record.hash) {
      return { verified: false, error: "HISTORICAL_HASH_MISMATCH", sequence: record.sequence };
    }
  } else {
    throw new Error(`UNSUPPORTED_KEY_VERSION: Audit record sequence ${record.sequence} specifies invalid keyVersion '${record.keyVersion}'.`);
  }

  return { verified: true, sequence: record.sequence };
}
```

---

### 4.2 Golden Test Vectors from Existing Historical Records (`v1`)

Before implementing `v2`, the test harness must prove that `computeAuditHashV1` reproduces the exact hashes for **all 40 existing records** in the database.

#### Concrete Golden Test Vectors Captured from Live Database:

| Golden ID | Sequence | Event ID | Action | Stored Metadata Fragment | Stored Previous Hash | Expected Stored Hash (`hash`) | Historical Characteristic |
| :---: | :---: | :--- | :--- | :--- | :--- | :--- | :--- |
| **GV-01** | **1** | `53229b0f-897b-4ea4-bda0-112658fc11f2` | `TEACHER_LOGGED_IN` | `{"ipAddress":"::ffff:127.0.0.1","userAgent":"Mozilla/..."}` | Genesis (`00000000...`) | `6552bb774431f49b1caea6955a133cb66c5a083aa803bc3731a586071ef242e2` | Genesis event; verifies baseline HMAC canonical string. |
| **GV-02** | **18** | `68c34f41-e945-4203-b0fc-d8900600cfc2` | `EXPORT_ATTENDANCE_SUMMARY_CSV` | `{"exportFormat":"csv","filterCriteria":{...}}` | `ba36214156637e...` | `e13ef068d374493393ec9ee363fa3bcdaffce105d1a58ebbc1276a71e8476839` | Last surviving record before the gap. |
| **GV-03** | **31** | `5ca1fc23-d3cb-4fd9-85fc-3e3d489b421a` | `LOGIN_SUCCESS` | `{"ip":"::1"}` | `ae10c7f5e655127cc4562828dee3f716a3cb9d0ead30ef88fc1c71fffa11a02d` | `6c1032338db71d3d6ba2a865ce3510e82daeb786a3b2b8e30b65bf73e99b0c95` | Observed boundary record after the gap. |
| **GV-04** | **36** | `6256f082-c946-4cb7-9db6-b2580a58da81` | `EXPORT_ATTENDANCE_HISTORY_CSV` | `{ startDate: {}, endDate: {} }` (in-memory) | `74ee51ee389e17...` | `26c1368c281df69bb4062ef76e316d2b513c013482ee4187f5399ccfa221be4b` | Date serialization defect test case (empty `{}` metadata). |
| **GV-05** | **37** | `0c3e74bc-d9ee-474c-83b6-1d1dd68da6c2` | `EXPORT_ATTENDANCE_HISTORY_CSV` | `{ startDate: {}, endDate: {} }` (in-memory) | `26c1368c281df6...` | `1e94dcaa6970cb421a37cfae60fa70560a6a2aa57a54a72d3c5f212239eb876e` | Second Date serialization test case. |
| **GV-06** | **52** | `0f4de586-dd56-4159-bd0f-7b75c22e7d98` | `EXPORT_CLASS_ATTENDANCE_CSV` | `{"classId":"6afdd289a0aca640a7c369b9"}` | `6c1be87740e691...` | `8c2043059b0040496eeb40d5980c019d5fe109199e362be9603bfb7ec6c47bea` | Terminal record of Epoch 1; target anchor for Sequence 53. |

#### V1 In-Memory Test Suite Requirements:
1. `backend/test_audit_v1_golden_vectors.cjs`:
   - Runs strictly in-memory (loads JSON fixtures of the 40 historical records; zero DB connection).
   - Feeds all 40 records through `computeAuditHashV1`.
   - Asserts `computedHash === record.hash` for every record from 1 to 18 and 31 to 52.
   - **Stop Rule:** Any single mismatch between computed and stored hash immediately halts execution.

---

### 4.3 Modern Canonicalization Specification: Version 2 (`v2`)

`Canonicalizer v2` resolves the root-cause serialization flaw while preserving strict determinism:

1. **Valid `Date` Instance Serialization:**
   - Evaluated as: `val instanceof Date && !isNaN(val.getTime())`
   - Formatted as: `val.toISOString()` (strictly UTC `Z`, e.g. `"2026-11-20T10:00:00.000Z"`).
   - Invariant: The string produced in `sanitizeAuditMetadata` is identical to what is persisted in MongoDB and hashed.
2. **Invalid `Date` Instance Serialization:**
   - Evaluated as: `val instanceof Date && isNaN(val.getTime())`
   - Formatted as: `null`.
   - Never produces `"Invalid Date"`, never throws, and never produces `{}`.
3. **Timezone Offset Normalization:**
   - Local offsets (`2026-11-20T15:30:00+05:30`) are converted via `.toISOString()` to UTC `Z` (`"2026-11-20T10:00:00.000Z"`).
4. **Key Sorting & Redaction Priority:**
   - Object keys sorted lexicographically (Unicode code point order).
   - Sensitive credential keys (`password`, `token`, `secret`, `authorization`, `cookie`, `creditCard`) are replaced with `"[REDACTED]"` *before* serialization.
5. **Null vs Undefined:**
   - `null` preserved as `null`. `undefined` properties are omitted from canonicalization.
6. **Unsupported Types:**
   - Functions and Symbols: omitted from serialization.
   - BigInt: converted to string (`val.toString()`).

#### V2 Test Vectors Matrix:

| Vector ID | Scenario | Input Fragment | Sanitized & Stored Form | Canonical JSON Output | Assertions |
| :---: | :--- | :--- | :--- | :--- | :--- |
| **TV-01** | Valid UTC Date | `{ d: new Date("2026-11-20T10:00:00.000Z") }` | `{ d: "2026-11-20T10:00:00.000Z" }` | `{"d":"2026-11-20T10:00:00.000Z"}` | Stored string equals hashed string. |
| **TV-02** | Local Offset Normalization | `{ d: new Date("2026-11-20T15:30:00+05:30") }` | `{ d: "2026-11-20T10:00:00.000Z" }` | `{"d":"2026-11-20T10:00:00.000Z"}` | Normalized to UTC `Z`. |
| **TV-03** | Invalid Date Instance | `{ d: new Date("not-a-date") }` | `{ d: null }` | `{"d":null}` | Produces `null`, not `{}` or `"NaN"`. |
| **TV-04** | Nested Array of Dates | `{ a: [new Date("2027-01-01T00:00:00.000Z")] }` | `{ a: ["2027-01-01T00:00:00.000Z"] }` | `{"a":["2027-01-01T00:00:00.000Z"]}` | Array elements recursively transformed. |
| **TV-05** | Credential Redaction Priority | `{ password: "abc", date: new Date("2027-01-01T00:00:00Z") }` | `{ password: "[REDACTED]", date: "2027-01-01T00:00:00.000Z" }` | `{"date":"2027-01-01T00:00:00.000Z","password":"[REDACTED]"}` | Redacted before hashing; sorted keys. |
| **TV-06** | Null vs Undefined | `{ a: null, b: undefined }` | `{ a: null }` | `{"a":null}` | `null` preserved; `undefined` omitted. |
| **TV-07** | Tampering Invariant | Modify 1 char of persisted metadata | N/A | Verification fails | Recalculated hash fails with tampering flag. |

---

## 5. Section D: Hardened Test Database Identity & Deployment Protection Guard

### 5.1 Immediate Fail-Closed Validation & Safe URI Parsing

A robust test database guard must prevent test suites from running against production databases. The guard must handle:
1. Standard replica set URIs (`mongodb://host1:27017,host2:27017/dbname?replicaSet=rs0`).
2. DNS SRV connection strings (`mongodb+srv://user:pass@cluster.mongodb.net/dbname?retryWrites=true`).
3. Complete credential masking in all error messages and console output.
4. Immediate termination if `MONGO_URI` is missing, malformed, or ambiguous.
5. Absolute refusal to fall back to `MONGO_URI`.

```javascript
/**
 * Hardened Test Database Identity & Deployment Protection Guard
 * File: backend/utils/testGuard.js
 */
const dns = require("dns");
const { URL } = require("url");

const APPROVED_TEST_DB_NAMES = new Set([
  "student_attendance_test",
  "attendance_test",
  "studentattendance_test"
]);

/**
 * Safely sanitizes a MongoDB URI for error messages and logs.
 * Masks passwords, usernames, and authentication tokens.
 */
function sanitizeMongoUri(rawUri) {
  if (!rawUri || typeof rawUri !== "string") return "[EMPTY_OR_INVALID_URI]";
  try {
    // Replace username:password@ with ***:***@
    return rawUri.replace(/(mongodb(?:\+srv)?:\/\/)([^:]+):([^@]+)@/i, "$1***:***@");
  } catch (e) {
    return "[MALFORMED_URI_REDACTED]";
  }
}

/**
 * Robust URI parser handling both standard and SRV formats safely without regex vulnerabilities.
 */
function parseAndValidateMongoUri(rawUri, uriLabel) {
  if (!rawUri || typeof rawUri !== "string" || rawUri.trim().length === 0) {
    throw new Error(`CRITICAL_GUARD_FAILURE: ${uriLabel} is missing or empty. Execution halted.`);
  }

  const sanitized = sanitizeMongoUri(rawUri);
  let isSrv = false;
  let hosts = [];
  let dbName = "";

  try {
    if (rawUri.startsWith("mongodb+srv://")) {
      isSrv = true;
      const parsed = new URL(rawUri);
      hosts = [parsed.host.toLowerCase()];
      dbName = parsed.pathname ? parsed.pathname.replace(/^\//, "").split("?")[0] : "";
    } else if (rawUri.startsWith("mongodb://")) {
      isSrv = false;
      // Strip protocol
      const withoutProtocol = rawUri.replace(/^mongodb:\/\//, "");
      // Separate auth from hosts
      const atIndex = withoutProtocol.indexOf("@");
      const hostPartAndPath = atIndex !== -1 ? withoutProtocol.substring(atIndex + 1) : withoutProtocol;
      const slashIndex = hostPartAndPath.indexOf("/");
      
      const hostString = slashIndex !== -1 ? hostPartAndPath.substring(0, slashIndex) : hostPartAndPath;
      const pathAndQuery = slashIndex !== -1 ? hostPartAndPath.substring(slashIndex + 1) : "";
      
      hosts = hostString.split(",").map(h => h.trim().toLowerCase()).filter(Boolean);
      dbName = pathAndQuery ? pathAndQuery.split("?")[0] : "";
    } else {
      throw new Error(`Invalid protocol in ${uriLabel}. Must start with 'mongodb://' or 'mongodb+srv://'.`);
    }
  } catch (err) {
    throw new Error(
      `CRITICAL_GUARD_FAILURE: ${uriLabel} (${sanitized}) is malformed or could not be parsed: ${err.message}`
    );
  }

  if (hosts.length === 0) {
    throw new Error(`CRITICAL_GUARD_FAILURE: ${uriLabel} contains no valid host definitions. Redacted URI: ${sanitized}`);
  }

  if (!dbName || dbName.trim().length === 0) {
    throw new Error(`CRITICAL_GUARD_FAILURE: ${uriLabel} contains no explicit database name. Redacted URI: ${sanitized}`);
  }

  return { isSrv, hosts, dbName: dbName.trim(), sanitized };
}

/**
 * Enforces test isolation before any test setup or database connection.
 */
function enforceTestEnvironment(mongooseInstance) {
  // 1. Production NODE_ENV check
  if (process.env.NODE_ENV === "production") {
    throw new Error("CRITICAL_GUARD_FAILURE: Test suite execution rejected because NODE_ENV is set to 'production'!");
  }

  // 2. Production MONGO_URI must be present and parseable to establish cluster identity baseline
  const prodRawUri = process.env.MONGO_URI;
  if (!prodRawUri) {
    throw new Error("CRITICAL_GUARD_FAILURE: Production MONGO_URI is missing from environment. Cannot verify cluster separation.");
  }
  const prodIdentity = parseAndValidateMongoUri(prodRawUri, "MONGO_URI");

  // 3. Dedicated TEST_MONGO_URI must be explicitly set (ZERO FALLBACK)
  const testRawUri = process.env.TEST_MONGO_URI;
  if (!testRawUri) {
    throw new Error("CRITICAL_GUARD_FAILURE: TEST_MONGO_URI is missing. Test suites are forbidden from falling back to MONGO_URI.");
  }
  const testIdentity = parseAndValidateMongoUri(testRawUri, "TEST_MONGO_URI");

  // 4. Test database name must be in approved whitelist
  if (!APPROVED_TEST_DB_NAMES.has(testIdentity.dbName)) {
    throw new Error(
      `CRITICAL_GUARD_FAILURE: Test database '${testIdentity.dbName}' is NOT in the approved whitelist: [${Array.from(APPROVED_TEST_DB_NAMES).join(", ")}].`
    );
  }

  // 5. Database name collision check: Test DB name must NEVER equal Production DB name
  if (testIdentity.dbName.toLowerCase() === prodIdentity.dbName.toLowerCase()) {
    throw new Error(
      `CRITICAL_GUARD_FAILURE: TEST_MONGO_URI targets the production database name '${testIdentity.dbName}'. Physical database separation is mandatory!`
    );
  }

  // 6. Cluster Deployment Identity Resolution
  // If both test and prod point to the same cluster host or shard seeds:
  const commonHosts = testIdentity.hosts.filter(h => prodIdentity.hosts.includes(h));
  if (commonHosts.length > 0 || (testIdentity.isSrv && prodIdentity.isSrv && testIdentity.hosts[0] === prodIdentity.hosts[0])) {
    // When sharing a cluster, the database names MUST be strictly verified and distinct
    if (testIdentity.dbName === prodIdentity.dbName) {
      throw new Error(
        `CRITICAL_GUARD_FAILURE: Test URI and Production URI resolve to the same database on the same cluster! Aborting immediately.`
      );
    }
  }

  // 7. Active Connection Check (if Mongoose is already connected)
  if (mongooseInstance && mongooseInstance.connection && mongooseInstance.connection.readyState === 1) {
    const activeDbName = mongooseInstance.connection.db.databaseName;
    if (activeDbName !== testIdentity.dbName) {
      throw new Error(
        `CRITICAL_GUARD_FAILURE: Active Mongoose connection is attached to '${activeDbName}', but expected test database '${testIdentity.dbName}'. Terminating.`
      );
    }
  }

  return {
    verifiedTestDb: testIdentity.dbName,
    testSanitizedUri: testIdentity.sanitized,
    prodDbName: prodIdentity.dbName
  };
}

module.exports = {
  enforceTestEnvironment,
  parseAndValidateMongoUri,
  sanitizeMongoUri,
  APPROVED_TEST_DB_NAMES
};
```

---

### 5.2 Pre-Import Test Bootstrap Architecture

In Node.js CommonJS applications, importing models (`require('../models/Student')`) or controllers before configuring environment variables can cause Mongoose to connect implicitly to `MONGO_URI`.

To prevent accidental connections during module resolution:
1. **Dedicated Preload Hook (`backend/test_bootstrap.cjs`):**
   ```javascript
   // backend/test_bootstrap.cjs
   // Loaded via Node CLI or as the very first line of every test suite
   const path = require("path");
   require("dotenv").config({ path: path.resolve(__dirname, ".env") });

   // Set NODE_ENV to test
   process.env.NODE_ENV = "test";

   const mongoose = require("mongoose");
   const { enforceTestEnvironment } = require("./utils/testGuard");

   try {
     // Invokes guard immediately before any application module can be evaluated
     enforceTestEnvironment(mongoose);
   } catch (err) {
     console.error("\n=======================================================");
     console.error("FATAL TEST ENVIRONMENT GUARD VIOLATION:");
     console.error(err.message);
     console.error("=======================================================\n");
     process.exit(1);
   }
   ```
2. **Every Test Suite Entry Point:**
   ```javascript
   // At the top of tests/backend/phase-2e/test_phase_2e_step5b_audit_logging.cjs:
   require("./test_bootstrap.cjs"); // Enforces guard and environment locks
   const mongoose = require("mongoose");
   // Safe to import app modules now
   const app = require("./server");
   ```
3. **Npm Script Configuration:**
   In `backend/package.json`:
   ```json
   "test:phase2e-step5b": "node --require ./test_bootstrap.cjs test_phase_2e_step5b_audit_logging.cjs"
   ```

---

## 6. Section E: Multi-Layer Least-Privilege Database Permissions & Immutability Architecture

### 6.1 Empirical Failure of Application-Level Immutability

The Step 5B root-cause investigation revealed a crucial vulnerability:
- `backend/models/AuditLog.js` contained Mongoose `pre('deleteMany')` and `pre('remove')` middleware throwing errors on deletion.
- The test suite bypassed this entirely by calling:
  `mongoose.connection.collection("auditlogs").deleteMany(...)`
- **Result:** 12 records were deleted instantly because native driver methods bypass Mongoose hooks.
- **Rule:** **Application-level hooks are insufficient.** True immutability requires **Database-Level Least-Privilege Role Separation in MongoDB Atlas**.

---

### 6.2 Three Distinct Credential Roles

```mermaid
flowchart TD
    subgraph Roles["Least-Privilege Database User Architecture"]
        R1["1. app_runtime<br/>(Express Backend Service)"]
        R2["2. admin_migration<br/>(One-Time Checkpoint Script)"]
        R3["3. test_runner<br/>(Automated CI / Test Suite)"]
    end

    subgraph Scope1["Production DB: Business Collections"]
        B1["users, students, classes, attendances"]
    end

    subgraph Scope2["Production DB: Audit Infrastructure"]
        A1["auditlogs"]
        A2["auditmetadatas"]
        A3["auditepochs"]
    end

    subgraph Scope3["Isolated Test Database"]
        T1["student_attendance_test"]
    end

    R1 -->|CRUD| B1
    R1 -->|find, insert ONLY<br/>(NO remove, drop)| A1
    R1 -->|find, update ONLY<br/>(NO remove, drop)| A2
    R1 -->|find ONLY<br/>(read-only)| A3

    R2 -->|find, insert Seq 53 ONLY| A1
    R2 -->|find, update CAS ONLY| A2
    R2 -->|find, insert Epochs ONLY| A3

    R3 -->|Full CRUD Scoped 100% to Test DB| T1
```

#### Detailed Role Privilege Matrix:

| MongoDB User Role | Target Database | Collection | Allowed Actions | Denied Actions | Purpose |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **`app_runtime`** | `student_attendance` (Prod) | Business collections (`users`, `students`, `classes`, etc.) | `find`, `insert`, `update`, `remove` | `dropCollection`, `dropDatabase` | Normal application CRUD operations. |
| **`app_runtime`** | `student_attendance` (Prod) | `auditlogs` | `find`, `insert` | **`remove`**, **`dropCollection`**, **`convertToCapped`**, **`renameCollection`** | Append-only audit logging. Deletion physically blocked at engine level. |
| **`app_runtime`** | `student_attendance` (Prod) | `auditmetadatas` | `find`, `insert`, `update` | **`remove`**, **`dropCollection`** | Sequence CAS updates. Cannot be deleted. |
| **`app_runtime`** | `student_attendance` (Prod) | `auditepochs` | `find` | **`insert`**, **`update`**, **`remove`**, **`dropCollection`** | Read-only verification of active epoch. |
| **`admin_migration`** | `student_attendance` (Prod) | `auditlogs` | `find`, `insert` | **`remove`**, **`dropCollection`** | Stage 7 execution (appends Sequence 53). Cannot delete records. |
| **`admin_migration`** | `student_attendance` (Prod) | `auditepochs` | `find`, `insert` | **`remove`**, **`update`**, **`dropCollection`** | Inserts Epoch 1 and Epoch 2 definitions. |
| **`admin_migration`** | `student_attendance` (Prod) | `auditmetadatas` | `find`, `update` | **`remove`** | Updates head sequence to 53. |
| **`test_runner`** | `student_attendance_test` (Test) | All collections | Full CRUD, `createIndex`, `dropCollection` | Access to production database (`student_attendance`) | Dedicated test execution in isolated DB. |

---

### 6.3 Pre-Deployment Role Compatibility Audit

Before altering any role in MongoDB Atlas:
1. **Multi-Document Transaction Compatibility:**
   - Atlas custom roles must include `find`, `insert`, and `update` privileges on the collections accessed within a transaction. Revoking `remove` does **not** interfere with transactions that do not perform deletions.
2. **Mongoose `autoIndex` Compatibility:**
   - In production, Mongoose `autoIndex` should be disabled (`mongoose.connect(uri, { autoIndex: false })`). If `app_runtime` lacks `createIndex` privilege on startup, `autoIndex: true` triggers startup crashes.
3. **Write Concern & Majority Consensus:**
   - Role restrictions must not interfere with `w: "majority"` write concern replication.

---

## 7. Section F: Staged Implementation Order & Independent Approval Gates

The remediation is organized into **7 independent stages**. No live database writes occur until Stage 7, which requires its own explicit approval.

```mermaid
flowchart TD
    G1["Stage 1: Date Serialization Fix (v2) & Unit Tests<br/>(Pure in-memory unit tests; 0 DB writes)"] --> G2["Stage 2: Hardened Test Isolation Guard<br/>(testGuard.js + test_bootstrap.cjs + TEST_MONGO_URI)"]
    G2 --> G3["Stage 3: Epoch Architecture & Multi-Epoch Verifier<br/>(AuditEpoch Model; tested in isolated test DB only)"]
    G3 --> G4["Stage 4: Step 5B Test Suite Execution<br/>(15 Scenarios Pass with Append-Only Assertions in Test DB)"]
    G4 --> G5["Stage 5: Full Regression Testing in Test DB<br/>(Step 5A through Step 1 + Platform Suites)"]
    G5 --> G6["Stage 6: Frontend Quality Gates<br/>(Lint + Production Client Build)"]
    G6 --> G7["Stage 7: Live Checkpoint Execution & Chain Sealing<br/>(FINAL STAGE: Separate explicit approval required)"]
```

---

### Detailed Stage Breakdown & Stop Conditions:

#### Stage 1: Date Metadata Serialization Fix (`v2`) & Unit Tests
- **Actions:**
  1. Implement `v2` Date handling in `backend/utils/auditLogger.js` (`sanitizeAuditMetadata` and `canonicalJsonStringify`).
  2. Implement strict version dispatch (`v1` vs `v2`) in `backend/utils/verifyAuditChain.js`.
  3. Create `backend/test_audit_v1_golden_vectors.cjs` (verifies all 40 historical records in-memory).
  4. Create `backend/test_audit_date_serialization.cjs` (verifies TV-01 through TV-07 in-memory).
- **Files Modified:** `backend/utils/auditLogger.js`, `backend/utils/verifyAuditChain.js`.
- **Files Created:** `backend/test_audit_v1_golden_vectors.cjs`, `backend/test_audit_date_serialization.cjs`.
- **Database Impact:** **Zero** (Unit tests run completely in-memory without database connection).
- **Stop Condition:** Any hash discrepancy across the 40 golden vectors or 7 test vectors halts execution immediately.
- **Approval Gate 1:** User reviews unit test execution results before proceeding to Stage 2.

---

#### Stage 2: Hardened Test Database Identity Guard & Test URI Setup
- **Actions:**
  1. Implement `backend/utils/testGuard.js` with fail-closed URI parsing and deployment identity checks.
  2. Implement `backend/test_bootstrap.cjs` to enforce guards prior to any module loading.
  3. Configure dedicated `TEST_MONGO_URI` in `backend/.env`.
  4. Update `backend/package.json` test scripts with `--require ./test_bootstrap.cjs`.
  5. Refactor `tests/backend/phase-2e/test_phase_2e_step5b_audit_logging.cjs` to eliminate `deleteMany` on `auditlogs` and adopt append-only assertions.
- **Files Created:** `backend/utils/testGuard.js`, `backend/test_bootstrap.cjs`.
- **Files Modified:** `backend/.env`, `backend/package.json`, `tests/backend/phase-2e/test_phase_2e_step5b_audit_logging.cjs`.
- **Database Impact:** **Zero on live database**. Connects test runner strictly to `TEST_MONGO_URI`.
- **Stop Condition:** If guard fails to abort on missing `TEST_MONGO_URI` or database collision, stop immediately.
- **Approval Gate 2:** User reviews guard unit tests and isolated test connection logs before proceeding to Stage 3.

---

#### Stage 3: Epoch Checkpoint Architecture Implementation (Isolated Test DB Only)
- **Actions:**
  1. Create `backend/models/AuditEpoch.js` schema (`epochNumber`, `status`, `startSequence`, `endSequence`, `endHash`, `incidentReport`).
  2. Update `backend/models/AuditLog.js` to add `epoch: { type: Number, default: 1 }` and `isControlRecord: { type: Boolean, default: false }`.
  3. Update `backend/utils/auditLogger.js` to support CAS transaction checkpointing.
  4. Update `backend/utils/verifyAuditChain.js` to implement multi-epoch traversal and unauthenticated observed boundary reporting.
  5. Create `backend/test_audit_epoch_checkpoint.cjs` and execute in isolated test database.
- **Files Created:** `backend/models/AuditEpoch.js`, `backend/test_audit_epoch_checkpoint.cjs`.
- **Files Modified:** `backend/models/AuditLog.js`, `backend/utils/auditLogger.js`, `backend/utils/verifyAuditChain.js`.
- **Database Impact:** **Zero on live database**. All tests execute strictly against `TEST_MONGO_URI`.
- **Stop Condition:** Any failed transaction rollback or invalid verification report halts execution.
- **Approval Gate 3:** User reviews test DB checkpointing results before proceeding to Stage 4.

---

#### Stage 4: Step 5B Test Suite Execution (Isolated Test DB Only)
- **Actions:**
  1. Run `npm --prefix backend run test:phase2e-step5b` against `TEST_MONGO_URI`.
  2. Verify all 15 scenarios pass with 97+ assertions.
  3. Confirm zero records are deleted from `auditlogs`.
  4. Verify post-test audit chain integrity in test DB.
- **Database Impact:** Isolated test database only. Live database is completely untouched.
- **Stop Condition:** Any assertion failure halts execution immediately.
- **Approval Gate 4:** User reviews test results before proceeding to Stage 5.

---

#### Stage 5: Full Regression Testing in Isolated Test Database
- **Actions:** Run all platform regression suites against `TEST_MONGO_URI`:
  1. `test:phase2e-step5a` (CSV Export Engine — 16 scenarios, 117 assertions)
  2. `test:phase2e-step4` (Dashboard Engine — 12 scenarios, 98 assertions)
  3. `test:phase2e-step3` (Timetable Manager — 17 scenarios, 71 assertions)
  4. `test:phase2e-step2` (Academic UI — 9 modules; configured with direct replica set hostnames to bypass DNS SRV timeout)
  5. `test:phase2e-step1` (Student Enrollment)
  6. `test:phase2d`, `test:phase2c`, `test:phase2b`, `test:phase2a`
  7. `test:admin-users`, `test:teacher-login`, `test`
- **Database Impact:** Isolated test database only. Live database is completely untouched.
- **Stop Condition:** Any test failure or timeout halts execution immediately.
- **Approval Gate 5:** User reviews 100% regression pass confirmation before proceeding to Stage 6.

---

#### Stage 6: Frontend Quality Gates
- **Actions:**
  1. Run `npm --prefix frontend run lint` (0 errors, 0 warnings).
  2. Run `npm --prefix frontend run build` (Production client build succeeds).
- **Database Impact:** None.
- **Stop Condition:** Any lint error or build failure halts execution.
- **Approval Gate 6:** User reviews frontend build artifacts before proceeding to Stage 7.

---

#### Stage 7: Final Live Migration & Checkpoint Execution (STRICTLY FINAL STAGE)
- **Actions:**
  1. **Explicit, separate user authorization required before running.**
  2. Capture fresh pre-migration backup of live database: `npm --prefix backend run backup:db`.
  3. Execute live preflight checks (confirm 40 records, lastSequence: 52, protected orphans intact).
  4. Execute atomic transition script `backend/scripts/seal_epoch_1_checkpoint.cjs` using CAS transaction.
  5. Run read-only live verification to confirm `status: "HISTORICAL_GAP_ACKNOWLEDGED"`, Epoch 1 sealed, Epoch 2 active.
- **Database Impact:** Live database updated (documented in Section 7).
- **Approval Gate 7:** Final operator sign-off.

---

## 8. Section G: Live Migration, Atomicity, Preflight Checks & Rollback Safety

### 8.1 Affected Collections & Documents in Live DB (Stage 7 Only)

| Target Collection | Document Type | Operation | Count Delta | Details |
| :--- | :--- | :---: | :---: | :--- |
| **`auditepochs`** | `AuditEpoch` (Epoch 1) | `insertOne` | +1 | `epochNumber: 1, status: "SEALED_COMPROMISED", startSeq: 1, endSeq: 52, missingSequences: [19..30]`. |
| **`auditepochs`** | `AuditEpoch` (Epoch 2) | `insertOne` | +1 | `epochNumber: 2, status: "ACTIVE", startSeq: 53, keyVersion: "v2"`. |
| **`auditlogs`** | Control Record (Seq 53) | `insertOne` | +1 | `sequence: 53, epoch: 2, isControlRecord: true, previousHash: seq52.hash, keyVersion: "v2"`. |
| **`auditmetadatas`** | Head Singleton | `updateOne` (CAS) | 0 (Updated) | `lastSequence: 53, headHash: hash(seq53), keyVersion: "v2"`. |
| **All Other Collections** | Users, Students, Attendances, Sessions, etc. | **NONE** | 0 | **Zero edits, zero deletions. 100% untouched.** |

---

### 8.2 Strict Preflight Checks Prior to Live Execution

Before executing any write in Stage 7:
1. **Fresh Live Database Backup:** Execute `npm --prefix backend run backup:db`. Confirm backup JSON is written to `backend/backups/` and has non-zero size.
2. **Preflight Live Head Verification:**
   - Verify `AuditMetadata.lastSequence === 52`.
   - Verify `AuditMetadata.headHash === "8c2043059b0040496eeb40d5980c019d5fe109199e362be9603bfb7ec6c47bea"`.
   - Verify `auditlogs.countDocuments() === 40`.
   - If any count or hash differs, **halt immediately and abort**.
3. **Protected Records Audit:**
   - Confirm all 4 protected orphan records exist (`6af700f7...`, `6af700f9...`, `6af700fa...`, `6af700fb...`).
   - Confirm all 6 preserved Step 2 fixtures exist (`6afdd269...`, `6afdd289...`, `6afdd28d...`, `6afdd28e...`, `6afdd290...`, `6afdd295...`).
   - Confirm all 8 legacy attendances remain isolated (`isLegacy: true`).
   - If any record is missing or altered, **halt immediately and abort**.

---

### 8.3 Rollback Strategy & Non-Deletability Invariant

> [!CAUTION]
> **Immutability Invariant:** Once Sequence 53 is appended to the live `auditlogs` collection, **it cannot safely be undone by deleting it**. Deleting Sequence 53 would violate the append-only constraint, break any subsequent records created after it, and recreate the very problem this plan resolves.

#### Approved Rollback Procedures:
1. **Transaction Abort (Primary Safety Net):** Because Stage 7 executes inside a single ACID transaction, any failure before commit automatically rolls back all writes in memory and on disk. Zero residual data is left.
2. **Snapshot Restore (Disaster Recovery):** If a catastrophic issue occurs post-commit, rollback is achieved strictly by restoring the live database from the fresh pre-migration backup captured in Preflight Step 1.
3. **Emergency Epoch Reseal (Operational Rollback):** If Epoch 2 needs to be replaced, it must be sealed with a subsequent checkpoint record, preserving history rather than deleting it.

---

## 9. Section H: Formal Change Log (V2.1.0 vs V2.2.0)

| Requirement Area | Architecture Plan V2.1.0 | Architecture Plan V2.2.0 (Current) | Architectural Enhancement |
| :--- | :--- | :--- | :--- |
| **Test Database Guard** | Proposed whitelist check and basic URI parsing. | Implemented **fail-closed parsing for SRV and replica set URIs**, mandatory validation of both `MONGO_URI` and `TEST_MONGO_URI`, **complete credential sanitization** in logs/errors, and pre-import test bootstrap hook (`test_bootstrap.cjs`). | Prevents test suites from loading application modules before verifying database isolation; eliminates secret leaks. |
| **Checkpoint Concurrency & Locking** | Used `findOne` followed by sequential inserts and update. | Replaced with **real write-locking Compare-And-Swap (CAS)** on `AUDIT_CHAIN_HEAD` inside a multi-document ACID transaction. Explicitly handles `matchedCount` / `modifiedCount`, stable event IDs, and concurrent writer conflicts. | Eliminates read-lock fallacy in WiredTiger; prevents race conditions with concurrent audit writers. |
| **Historical Gap Semantics** | Acknowledged missing sequences 19–30. | Explicitly established that **`seq31.previousHash` is an unauthenticated observed boundary value**, NOT an independently authenticated hash of Sequence 30. Defined honest verifier output. | Prevents false claims of cryptographic verification across missing sequence gaps. |
| **V1 Backward Compatibility** | Described V1 vs V2 canonicalization. | Mandated **in-memory golden vector test suite (`backend/test_audit_v1_golden_vectors.cjs`)** covering all 40 historical records, with explicit stop rules on any single hash mismatch. | Proves 100% byte-for-byte fidelity with historical records before any new code is implemented. |
| **Database Permissions** | Analyzed 5 mutation vectors in general terms. | Designed **three distinct least-privilege roles (`app_runtime`, `admin_migration`, `test_runner`)** with exact MongoDB action mappings (`find`, `insert`, `update`, etc.) and a pre-deployment compatibility audit. | Removes reliance on Mongoose middleware by enforcing immutability at the MongoDB storage engine level. |
| **Execution Safety** | 7-stage plan with general gates. | Added **pre-import bootstrap hooks, explicit stop conditions for every stage**, and reaffirmed strict planning-only execution with zero code edits. | Enforces complete governance and guarantees no accidental writes occur. |

---

## 10. Final Confirmation & Verification Sign-Off

- **File Created:** [PHASE_2E_STEP_5B_AUDIT_INTEGRITY_REMEDIATION_PLAN_V2.2.md](file:///C:/Users/pc/Desktop/Student_Attendence_Management_System/docs/plans/phase-2e/PHASE_2E_STEP_5B_AUDIT_INTEGRITY_REMEDIATION_PLAN_V2.2.md).
- **Execution Confirmation:**
  - **Zero production source files** were edited, created, or deleted.
  - **Zero environment files (`.env`)** were modified.
  - **Zero MongoDB documents, collections, indexes, or database roles** were created, modified, or deleted.
  - **Zero test suites or network operations** were executed.
  - **The four protected orphan records, six preserved Step 2 test fixtures, eight legacy attendances, and all 40 existing audit records remain 100% intact.**
- **Strict Stop Active:** Awaiting explicit operator review. **Stage 1 has NOT begun.**
