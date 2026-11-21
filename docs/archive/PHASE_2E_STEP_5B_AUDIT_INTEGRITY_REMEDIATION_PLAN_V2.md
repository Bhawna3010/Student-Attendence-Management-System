# Phase 2E Step 5B — Audit Integrity Remediation Architecture Plan (Version 2.0.0)

**Date:** November 20, 2026  
**Document Version:** 2.0.0 (Comprehensive Architecture & Remediation Specification)  
**Execution Mode:** STRICTLY PLANNING ONLY (No Code Edits, No Database Writes)  
**Target:** Cryptographic Audit Chain Integrity, Multi-Epoch Checkpointing, Backward-Compatible Serialization, and Fail-Closed Test Isolation  
**Database:** MongoDB Atlas Replica Set (`atlas-ctj2w8-shard-0`, MongoDB v8.0.37)  
**Workspace:** `C:\Users\pc\Desktop\Student_Attendence_Management_System`

---

## 1. Safety Restrictions & Planning Scope

In strict adherence to the planning directive:
1. **Zero source code modifications** are made in this step.
2. **Zero MongoDB writes, updates, resets, or repairs** are executed.
3. **Zero checkpoint documents or records** are created.
4. **No chain reset, re-hashing, or deletion** is performed.
5. **No database index changes** are applied.
6. **The four protected orphan records and six preserved Step 2 test fixtures** remain 100% untouched.
7. **Zero credentials or HMAC secrets** are revealed or printed.
8. **Neither Step 5C nor Step 5D** has been initiated.

---

## 2. Section A: Audit Epoch & Checkpoint Architecture

### 2.1 Critical Evaluation of RFC 6962 Applicability

In preliminary discussions, RFC 6962 (Certificate Transparency) was referenced as an analogy for checkpoints. A rigorous architectural review reveals:

- **RFC 6962 Architecture:** Defines an append-only verifiable log based on **Binary Merkle Trees**. It requires Tree Head Signatures (Signed Tree Head / STH), Merkle Audit Paths ($O(\log N)$ inclusion proofs), and Consistency Proofs proving that a tree of size $M$ is an exact prefix of a tree of size $N$.
- **Current System Architecture:** The Student Attendance Management System implements a **Linear Cryptographic Hash Chain** ($H_i = \text{HMAC-SHA256}(K, P_i \parallel H_{i-1})$), where each entry commits to the exact state of its immediate predecessor.
- **Conclusion:** **RFC 6962 is not applicable to this linear hash chain.** Claiming RFC 6962 compliance would be technically inaccurate without implementing full binary Merkle tree structures, leaf hashing prefixes (`0x00`), interior node hashing prefixes (`0x01`), and $O(\log N)$ Merkle proof endpoints.
- **Accurate Cryptographic Standard:** The correct architectural model is an **Epoch-Based Linear Hash Chain with Cryptographic Checkpoint Anchors** (the standard architecture utilized in append-only system accounting logs, ledger checkpointing, and signed epoch transitions).

---

### 2.2 Checkpoint Representation Strategy

Three structural options were evaluated for anchoring sequence 52 and launching the new epoch:

```mermaid
flowchart TD
    subgraph Options["Checkpoint Structural Options"]
        Opt1["Option 1: Normal Event in auditlogs<br/>(action: AUDIT_CHECKPOINT)"]
        Opt2["Option 2: Dedicated Control Record in auditlogs<br/>(recordType: CONTROL_CHECKPOINT at Seq 53)"]
        Opt3["Option 3: Separate AuditEpoch Collection + Control Record at Seq 53<br/>(Hybrid Architecture - RECOMMENDED)"]
    end

    Opt1 --> Eval1["Drawback: Blurs user events and system epoch transitions."]
    Opt2 --> Eval2["Drawback: Querying epoch state requires scanning log collection."]
    Opt3 --> Eval3["Benefit: Clean separation of concerns. AuditLog remains strictly sequential;<br/>AuditEpoch stores immutable epoch metadata and incident documentation."]
```

#### Evaluation:
- **Option 1 (Normal Event):** Sequence 53 inserted as a standard log entry with `action: "AUDIT_CHECKPOINT"`. Blurs business events and cryptographic metadata.
- **Option 2 (Control Record in `auditlogs`):** Uses a distinct `recordType: "CONTROL"` at sequence 53. Preserves linear sequence continuity, but querying historical epoch status requires searching through the log stream.
- **Option 3 (Hybrid Architecture — RECOMMENDED):**
  1. A dedicated collection `auditepochs` models every epoch as an immutable first-class document.
  2. Sequence 53 in `auditlogs` is inserted as an immutable control record (`action: "AUDIT_EPOCH_TRANSITION"`) that anchors sequence 52's hash into sequence 53's `previousHash`.
  3. All subsequent records belong to `epoch: 2`.

---

### 2.3 Comprehensive Epoch Checkpoint Specification

#### 2.3.1 New Model: `backend/models/AuditEpoch.js`
A new dedicated collection `auditepochs` stores the permanent registry of epochs:

```javascript
const mongoose = require("mongoose");

const auditEpochSchema = new mongoose.Schema(
  {
    epochNumber: {
      type: Number,
      required: true,
      unique: true,
      index: true,
    },
    status: {
      type: String,
      required: true,
      enum: ["ACTIVE", "SEALED_VALID", "SEALED_COMPROMISED"],
    },
    startSequence: {
      type: Number,
      required: true,
    },
    endSequence: {
      type: Number,
      default: null, // null while epoch is ACTIVE
    },
    startHash: {
      type: String,
      required: true,
    },
    endHash: {
      type: String,
      default: null,
    },
    lastEventId: {
      type: String,
      default: null,
    },
    incidentReport: {
      type: {
        incidentType: { type: String, enum: ["NONE", "SEQUENCE_GAP", "HASH_MISMATCH", "KEY_ROTATION"] },
        detectedAt: { type: Date },
        missingSequences: [{ type: Number }],
        description: { type: String },
        rootCause: { type: String },
      },
      default: null,
    },
    checkpointEventId: {
      type: String,
      default: null, // References the AuditLog eventId that anchored this epoch transition
    },
    signature: {
      type: String,
      required: true,
    },
    keyVersion: {
      type: String,
      required: true,
      default: "v1",
    },
    sealedAt: {
      type: Date,
      default: null,
    },
  },
  {
    timestamps: true,
    versionKey: false,
  }
);

module.exports = mongoose.model("AuditEpoch", auditEpochSchema);
```

---

#### 2.3.2 Concrete Specification of Epoch 1 (Historical) & Epoch 2 (New)

Upon future authorized execution:

1. **Epoch 1 Record (Stored in `auditepochs`):**
   ```json
   {
     "epochNumber": 1,
     "status": "SEALED_COMPROMISED",
     "startSequence": 1,
     "endSequence": 52,
     "startHash": "0000000000000000000000000000000000000000000000000000000000000000",
     "endHash": "8c2043059b0040496eeb40d5980c019d5fe109199e362be9603bfb7ec6c47bea",
     "lastEventId": "0f4de586-dd56-4159-bd0f-7b75c22e7d98",
     "incidentReport": {
       "incidentType": "SEQUENCE_GAP",
       "detectedAt": "2026-11-20T04:44:53.432Z",
       "missingSequences": [19, 20, 21, 22, 23, 24, 25, 26, 27, 28, 29, 30],
       "description": "12 audit records permanently unrecoverable due to test harness deletion on shared development database.",
       "rootCause": "test_phase_2e_step5b_audit_logging.cjs teardown deleted tracked IDs to satisfy pre-test count assertion without rolling back AuditMetadata."
     },
     "checkpointEventId": "CHECKPOINT_EPOCH_1_SEAL_001",
     "keyVersion": "v1",
     "signature": "<HMAC-SHA256 signature of Epoch 1 summary>",
     "sealedAt": "2026-11-20T..."
   }
   ```

2. **Sequence 53 Control Record (Appended to `auditlogs`):**
   - `sequence`: `53`
   - `epoch`: `2`
   - `eventId`: `"CHECKPOINT_EPOCH_1_SEAL_001"`
   - `actorRole`: `"system"`
   - `action`: `"AUDIT_EPOCH_TRANSITION"`
   - `entityType`: `"AuditEpoch"`
   - `entityId`: `"1"`
   - `previousHash`: `"8c2043059b0040496eeb40d5980c019d5fe109199e362be9603bfb7ec6c47bea"` (Anchors Sequence 52)
   - `metadata`:
     ```json
     {
       "transition": "EPOCH_1_TO_EPOCH_2",
       "epoch1Status": "COMPROMISED",
       "sealedEndSequence": 52,
       "sealedEndHash": "8c2043059b0040496eeb40d5980c019d5fe109199e362be9603bfb7ec6c47bea",
       "missingSequencesCount": 12,
       "epoch2StartSequence": 54,
       "reason": "Seal compromised development calibration epoch and establish verified production chain."
     }
     ```
   - `hash`: `HMAC-SHA256(secret, payload_53)`
   - `keyVersion`: `"v2"`

3. **Epoch 2 Record (Stored in `auditepochs`):**
   ```json
   {
     "epochNumber": 2,
     "status": "ACTIVE",
     "startSequence": 53,
     "endSequence": null,
     "startHash": "<Hash of Sequence 53>",
     "endHash": null,
     "keyVersion": "v2",
     "incidentReport": null
   }
   ```

---

### 2.4 Integrity Reporting Contract (Never Mask Compromised State)

The verification endpoint (`GET /api/audit-logs/verify-chain`) and controller will be bound by a strict reporting contract:

1. **Overall System Status:** If *any* historical epoch is `SEALED_COMPROMISED`, the response property `overallVerified` must evaluate to `false` (or `status: "HISTORICAL_GAP_ACKNOWLEDGED"`). It must **never** report the overall historical chain as fully intact.
2. **Segmented Verification Output:**
   ```json
   {
     "overallVerified": false,
     "status": "HISTORICAL_GAP_ACKNOWLEDGED",
     "activeEpoch": 2,
     "epochs": [
       {
         "epochNumber": 1,
         "status": "SEALED_COMPROMISED",
         "verified": false,
         "startSequence": 1,
         "endSequence": 52,
         "missingSequences": [19, 20, 21, 22, 23, 24, 25, 26, 27, 28, 29, 30],
         "segment1_1to18_verified": true,
         "segment2_31to52_verified": true,
         "acknowledgedAt": "2026-11-20T..."
       },
       {
         "epochNumber": 2,
         "status": "ACTIVE",
         "verified": true,
         "startSequence": 53,
         "currentSequence": 53,
         "continuityIntact": true,
         "unbrokenHashChain": true
       }
     ],
     "verifiedAt": "2026-11-20T..."
   }
   ```
3. **Future Extensibility:** Supports arbitrary $N$ future epochs (e.g. annual archiving, key rotation) with identical structure and zero ambiguity.

---

## 3. Section B: Backward-Compatible Metadata Serialization Design

### 3.1 Explicit Canonicalization Versions (`v1` vs `v2`)

To eliminate ambiguity, metadata serialization and HMAC computation will strictly distinguish between **`v1`** (historical) and **`v2`** (modern/remediated):

```mermaid
flowchart TD
    In["Audit Log Payload Entry"] --> KV{"Check keyVersion"}
    KV -- "keyVersion === 'v1'" --> V1["Canonicalizer v1 (Legacy)<br/>• Preserves historical behavior<br/>• Treats empty Date objects as legacy format<br/>• Verifies historical records 1..52"]
    KV -- "keyVersion === 'v2'" --> V2["Canonicalizer v2 (Remediated)<br/>• Explicit Date -> ISO 8601 UTC string<br/>• Sanitizer stores EXACT string hashed<br/>• Zero empty object stripping<br/>• Active from Epoch 2 onwards"]
```

---

### 3.2 Canonicalization Specification: Version 2 (`v2`)

#### A. Rule Specifications
1. **Valid `Date` Instance:**
   `val instanceof Date && !isNaN(val.getTime())`
   - Converted immediately to strict UTC ISO 8601 string: `val.toISOString()` (e.g. `"2026-11-20T10:00:00.000Z"`).
   - This conversion occurs in `sanitizeAuditMetadata` **before** hashing.
   - The exact string returned by the sanitizer is persisted in MongoDB and hashed in HMAC calculation.
2. **Invalid `Date` Instance:**
   `val instanceof Date && isNaN(val.getTime())`
   - Explicitly converted to `null`. Never produces `"NaN"`, never throws, and never serializes to `{}`.
3. **Local Timezone Normalization:**
   Any input string or date created with timezone offsets (e.g. `2027-08-01T05:30:00+05:30`) is parsed into a Date object and exported via `.toISOString()`, guaranteeing deterministic zero-offset UTC representation `"2027-08-01T00:00:00.000Z"`.
4. **Nested Dates & Arrays:**
   Recursively traversed in objects and arrays; converted at all nesting levels up to depth 6.
5. **Null and Undefined:**
   `null` is preserved as `null`. `undefined` properties in objects are omitted from canonicalization and storage.
6. **Unsupported Types:**
   - Functions and Symbols: omitted from object entries.
   - BigInt: converted to string (`val.toString()`) or rejected with validation error.

---

### 3.3 Concrete Test Vectors & Expected Outputs

| Vector ID | Raw Input Value | Sanitized Metadata (`v2`) | Canonical JSON String Fragment (`v2`) | Expected Result & Invariant |
| :---: | :--- | :--- | :--- | :--- |
| **TV-01** | `{ date: new Date("2026-11-20T10:00:00.000Z") }` | `{ date: "2026-11-20T10:00:00.000Z" }` | `{"date":"2026-11-20T10:00:00.000Z"}` | String persisted in MongoDB exactly matches string hashed. |
| **TV-02** | `{ date: new Date("2026-11-20T15:30:00+05:30") }` | `{ date: "2026-11-20T10:00:00.000Z" }` | `{"date":"2026-11-20T10:00:00.000Z"}` | Non-UTC timezone offset normalized deterministically to UTC `Z`. |
| **TV-03** | `{ date: new Date("invalid-date") }` | `{ date: null }` | `{"date":null}` | Invalid date converts cleanly to `null`. |
| **TV-04** | `{ nested: { timeline: [new Date("2027-01-01T00:00:00.000Z")] } }` | `{ nested: { timeline: ["2027-01-01T00:00:00.000Z"] } }` | `{"nested":{"timeline":["2027-01-01T00:00:00.000Z"]}}` | Array and nested object dates properly converted. |
| **TV-05** | `{ password: "secret", validUntil: new Date("2028-01-01T00:00:00.000Z") }` | `{ password: "[REDACTED]", validUntil: "2028-01-01T00:00:00.000Z" }` | `{"password":"[REDACTED]","validUntil":"2028-01-01T00:00:00.000Z"}` | Redaction takes precedence over Date parsing. |
| **TV-06** | `{ nullField: null, undefField: undefined }` | `{ nullField: null }` | `{"nullField":null}` | `null` preserved; `undefined` dropped. |

---

### 3.4 Strict Version Dispatch (Zero Silent Fallback)

In [backend/utils/verifyAuditChain.js](file:///C:/Users/pc/Desktop/Student_Attendence_Management_System/backend/utils/verifyAuditChain.js):
```javascript
// Strict Version Dispatch
if (record.keyVersion === "v2") {
  // Use strictly Canonicalizer v2. NO silent fallback to v1!
  recalculatedHash = computeAuditHashV2(record);
} else if (record.keyVersion === "v1") {
  // Use strictly Canonicalizer v1.
  recalculatedHash = computeAuditHashV1(record);
} else {
  throw new Error(`Unsupported audit keyVersion '${record.keyVersion}' at sequence ${record.sequence}`);
}
```
If a `v2` record fails verification under `v2` canonicalization, it **fails immediately with `PAYLOAD_TAMPERING_DETECTED`**. It is strictly forbidden to fall back to `v1` to prevent downgrade attacks.

---

## 4. Section C: Strong Test Database Isolation Architecture

### 4.1 Fail-Closed Safety Guard (`backend/utils/testGuard.js`)

A simple `.includes("test")` substring check is insecure (e.g. `prod_attendance_testing` would bypass it). The new guard implements **exact matching against an explicit whitelist of approved test database names**:

```javascript
/**
 * Fail-Closed Test Isolation Guard
 * Strictly enforces that test runners execute against an approved, isolated test database.
 */
const APPROVED_TEST_DB_NAMES = new Set([
  "student_attendance_test",
  "attendance_test",
  "studentattendance_test",
]);

function enforceTestEnvironment(mongooseInstance) {
  // 1. NODE_ENV must strictly not be production
  if (process.env.NODE_ENV === "production") {
    throw new Error("CRITICAL SAFETY BLOCK: Test execution rejected because NODE_ENV is set to 'production'!");
  }

  // 2. TEST_MONGO_URI must be explicitly set and non-empty
  const testUri = process.env.TEST_MONGO_URI;
  if (!testUri || typeof testUri !== "string" || testUri.trim().length === 0) {
    throw new Error("CRITICAL SAFETY BLOCK: TEST_MONGO_URI environment variable is missing or empty. Tests cannot run.");
  }

  // 3. Resolve database name from TEST_MONGO_URI
  const testDbMatch = testUri.match(/\/([a-zA-Z0-9_-]+)(\?|$)/);
  const resolvedTestDbName = testDbMatch ? testDbMatch[1] : "";

  if (!resolvedTestDbName) {
    throw new Error("CRITICAL SAFETY BLOCK: Could not resolve database name from TEST_MONGO_URI.");
  }

  // 4. Exact match against approved test database whitelist
  if (!APPROVED_TEST_DB_NAMES.has(resolvedTestDbName)) {
    throw new Error(
      `CRITICAL SAFETY BLOCK: Resolved test database '${resolvedTestDbName}' is NOT in the approved test database whitelist: [${Array.from(APPROVED_TEST_DB_NAMES).join(", ")}]. Execution aborted.`
    );
  }

  // 5. Test URI and Production/Default URI must not resolve to the same database
  const defaultUri = process.env.MONGO_URI || "";
  const defaultDbMatch = defaultUri.match(/\/([a-zA-Z0-9_-]+)(\?|$)/);
  const resolvedDefaultDbName = defaultDbMatch ? defaultDbMatch[1] : "";

  if (resolvedDefaultDbName && resolvedTestDbName === resolvedDefaultDbName) {
    throw new Error(
      `CRITICAL SAFETY BLOCK: TEST_MONGO_URI resolves to the same database ('${resolvedTestDbName}') as the default MONGO_URI! Physical database separation is required.`
    );
  }

  // 6. Verify active Mongoose connection if already connected
  if (mongooseInstance && mongooseInstance.connection && mongooseInstance.connection.readyState === 1) {
    const activeDbName = mongooseInstance.connection.db.databaseName;
    if (activeDbName !== resolvedTestDbName) {
      throw new Error(
        `CRITICAL SAFETY BLOCK: Active Mongoose connection is connected to '${activeDbName}', but expected test database '${resolvedTestDbName}'. Aborting.`
      );
    }
  }

  return { verifiedTestDb: resolvedTestDbName };
}

module.exports = {
  enforceTestEnvironment,
  APPROVED_TEST_DB_NAMES,
};
```

---

### 4.2 Universal Test Runner Integration
Every test file in `backend/` (`test_phase_2e_step5b_audit_logging.cjs`, `test_phase_2e_step5a_csv_export.cjs`, `test_phase_2e_step4_dashboard.cjs`, etc.) must invoke `enforceTestEnvironment(mongoose)` as **Step 0 before opening connections or executing queries**:

```javascript
// At the entry point of test suite:
const { enforceTestEnvironment } = require("./utils/testGuard");
enforceTestEnvironment(mongoose);

// Tests connect strictly to TEST_MONGO_URI:
await mongoose.connect(process.env.TEST_MONGO_URI);
```

---

### 4.3 Append-Only Test Assertion Guarantee
1. **Zero Audit Log Deletions:** In all test teardown blocks, the destructive call `mongoose.connection.collection("auditlogs").deleteMany(...)` is **permanently eliminated**.
2. **Monotonic Assertion:** Teardown asserts:
   ```javascript
   assert(postAuditLogs >= initAuditLogs, "AuditLog count must increase monotonically during test run");
   ```
3. **Post-Test Verification:** Teardown runs:
   ```javascript
   const chainVerification = await verifyAuditChain();
   assert(chainVerification.verified === true, `Audit chain must remain valid post-test: ${chainVerification.error}`);
   ```

---

## 5. Section D: Audit Append-Only Guarantees & Production Defenses

### 5.1 Defense-in-Depth Protection Matrix

| Threat | Application-Level Defense | Database / Infrastructure Defense | Residual Risk & Mitigation |
| :--- | :--- | :--- | :--- |
| **AuditLog Record Deletion** | Mongoose pre-hooks on 6 mutation methods (`deleteOne`, `deleteMany`, `findOneAndDelete`, `updateOne`, `updateMany`, `findOneAndUpdate`) throw fatal errors. HTTP 405 on route mutations. | Configure MongoDB Atlas custom database role: grant `find`, `insert` on `auditlogs`. Explicitly deny `remove`, `dropCollection`, `dropDatabase`. | Application code cannot delete records. Atlas role blocks raw driver or compromised script deletions. |
| **AuditMetadata Rollback** | Schema pre-save hook on `AuditMetadata` rejecting any save where `this.lastSequence < existing.lastSequence`. | Optimistic concurrency check `{ lastSequence: expectedSeq }` in transactional update. | Write conflicts trigger retry with backoff; sequence cannot decrease. |
| **Sequence Number Collision** | Monotonic increment (`lastSequence + 1`) inside ACID transaction with write-intent lock on `AUDIT_CHAIN_HEAD`. | Unique MongoDB index `sequence_1` on `AuditLog.sequence`. | Database rejects any duplicate sequence with `E11000`. |
| **Unauthorized Checkpoint Creation** | Protected admin route `POST /api/audit-logs/checkpoint` requiring valid JWT token and `role === "admin"`. | Multi-document transaction with OCC lock on `AUDIT_CHAIN_HEAD` prevents race conditions. | Only verified campus administrators can trigger epoch transitions. |
| **Concurrent Epoch Transitions** | Unique index on `AuditEpoch.epochNumber`. Transaction checks `currentEpoch === transition.fromEpoch` under write lock. | MongoDB document write lock serializes transitions; concurrent attempts fail with `WriteConflict` and abort. | Impossible for two epoch transitions to execute simultaneously. |
| **Test Cleanup on Production** | `enforceTestEnvironment()` fails closed if `NODE_ENV === "production"` or DB not in whitelist. | MongoDB Atlas user for production backend has different credentials from test database user. | Tests physically cannot connect to production database even if invoked accidentally. |
| **Unverified Logs Represented as Verified** | `verifyAuditChain` verifies every record from sequence 1. If any gap exists, `overallVerified` is strictly `false`. | Audit console UI displays amber warning banner and detailed incident breakdown whenever `status !== "ACTIVE"`. | Zero false-positive verification output. |

---

## 6. Section E: Revised Implementation Order & Independent Approval Gates

The remediation is split into **7 independent, dependency-ordered stages**. Each stage has its own acceptance criteria, tests, and rollback procedures. No stage will begin without explicit user authorization of the preceding stage.

```mermaid
flowchart TD
    S1["Stage 1: Date Metadata Serialization Fix<br/>(Backward-Compatible v2 Canonicalizer)"] --> S2["Stage 2: Strong Test Isolation & Safety Guard<br/>(testGuard.js + TEST_MONGO_URI Configuration)"]
    S2 --> S3["Stage 3: Epoch Checkpoint Architecture Implementation<br/>(AuditEpoch Model + verifyAuditChain Multi-Epoch Support)"]
    S3 --> S4["Stage 4: Epoch 1 Sealing & Checkpoint Execution (Live DB)<br/>(Append Seq 53 Control Record + Create AuditEpoch 1 & 2)"]
    S4 --> S5["Stage 5: Step 5B Test Suite Execution<br/>(15 Scenarios Pass with Append-Only Assertions in Test DB)"]
    S5 --> S6["Stage 6: Full Regression Verification<br/>(Step 5A through Step 1 + Platform Suites)"]
    S6 --> S7["Stage 7: Frontend Quality Gates & Final Baseline Sign-Off<br/>(Lint, Build, Protected Orphans & Legacy Records Audit)"]
```

---

### Detailed Stage Breakdown:

#### Stage 1: Date Metadata Serialization Fix (Backward-Compatible `v2`)
- **Files Modified:**
  - `backend/utils/auditLogger.js`: Implement `v2` Date handling in `sanitizeAuditMetadata` and `canonicalJsonStringify`. Define `AUDIT_KEY_VERSION="v2"`.
  - `backend/utils/verifyAuditChain.js`: Add strict version dispatch (`v1` vs `v2`).
- **Files Created:**
  - `backend/test_audit_date_serialization.cjs`: Dedicated unit test suite verifying all 6 test vectors.
- **Database Impact:** **Zero** (Pure in-memory unit tests; no database writes).
- **Acceptance Criteria:** All 6 test vectors pass; round-trip persistence invariant verified; existing `v1` calculation preserved.
- **Rollback:** Revert `auditLogger.js` and delete unit test file.

---

#### Stage 2: Strong Test Isolation & Safety Guard
- **Files Created:**
  - `backend/utils/testGuard.js`: Implements `enforceTestEnvironment` with approved test database whitelist.
- **Files Modified:**
  - `backend/.env`: Add `TEST_MONGO_URI=mongodb://.../studentattendance_test?...`
  - `backend/package.json`: Inject `NODE_ENV=test` into test scripts.
  - Update `test_phase_2e_step5b_audit_logging.cjs` to invoke `testGuard` and adopt append-only assertions.
- **Database Impact:** None on default database. Connects tests strictly to `TEST_MONGO_URI`.
- **Acceptance Criteria:** Guard halts when pointed to production or non-whitelisted database; test suite passes without deleting audit logs.
- **Rollback:** Revert `testGuard.js` and `.env` additions.

---

#### Stage 3: Epoch Checkpoint Architecture Implementation
- **Files Created:**
  - `backend/models/AuditEpoch.js`: Schema for immutable epoch tracking.
  - `backend/test_audit_epoch_checkpoint.cjs`: Unit and integration test for epoch transitions.
- **Files Modified:**
  - `backend/models/AuditLog.js`: Add `epoch: { type: Number, default: 1 }` field.
  - `backend/utils/auditLogger.js`: Add `createEpochCheckpoint` function with OCC lock.
  - `backend/utils/verifyAuditChain.js`: Update verification engine to traverse epochs and evaluate `SEALED_COMPROMISED` status.
- **Database Impact:** None (tested in isolated test database).
- **Acceptance Criteria:** Epoch transition successfully locks chain, creates checkpoint, seals previous epoch, and verifier reports segmented status accurately.
- **Rollback:** Delete `AuditEpoch.js` and revert `auditLogger.js`.

---

#### Stage 4: Epoch 1 Sealing & Checkpoint Execution (Live DB)
- **Files Modified / Run:**
  - Execute one-time administrative script: `backend/scripts/seal_epoch_1_checkpoint.cjs`.
- **Database Impact:**
  - Creates 1 document in `auditepochs` for Epoch 1 (`SEALED_COMPROMISED`, recording sequences 19..30 missing).
  - Creates 1 document in `auditepochs` for Epoch 2 (`ACTIVE`).
  - Appends sequence 53 control record to `auditlogs` (`AUDIT_EPOCH_TRANSITION`, anchoring sequence 52's hash).
  - Updates `AuditMetadata` singleton to sequence 53, pointing to sequence 53's hash under `keyVersion: "v2"`.
  - **Zero modification or deletion of sequences 1..18 or 31..52!**
- **Acceptance Criteria:** `verifyAuditChain()` executes successfully, reporting:
  `overallVerified: false`, `status: "HISTORICAL_GAP_ACKNOWLEDGED"`, `activeEpoch: 2`, `epoch2.continuityIntact: true`.
- **Rollback:** Remove sequence 53 from `auditlogs`, delete `auditepochs` documents, restore `AuditMetadata` head to sequence 52.

---

#### Stage 5: Step 5B Test Suite Execution
- **Command:** `npm --prefix backend run test:phase2e-step5b` (running against `TEST_MONGO_URI`).
- **Database Impact:** Isolated test database only.
- **Acceptance Criteria:** All 15 scenarios pass with 97+ assertions; 0 deletions from `auditlogs`; post-test chain verifies with 100% integrity.
- **Stop Condition:** Any assertion failure halts execution immediately.

---

#### Stage 6: Full Regression Verification
- **Commands:** Run all regression suites in dependency order:
  1. `test:phase2e-step5a` (CSV Export Engine — 16 scenarios, 117 assertions)
  2. `test:phase2e-step4` (Dashboard Engine — 12 scenarios, 98 assertions)
  3. `test:phase2e-step3` (Timetable Manager — 17 scenarios, 71 assertions)
  4. `test:phase2e-step2` (Academic UI — 9 modules; run with direct replica set hostnames to bypass DNS SRV timeout)
  5. `test:phase2e-step1` (Student Enrollment)
  6. `test:phase2d`, `test:phase2c`, `test:phase2b`, `test:phase2a`
  7. `test:admin-users`, `test:teacher-login`, `test`
- **Acceptance Criteria:** All suites pass with exit code 0. Zero regressions.

---

#### Stage 7: Frontend Quality Gates & Final Database Sign-Off
- **Commands:**
  1. `npm --prefix frontend run lint` (0 errors, 0 warnings).
  2. `npm --prefix frontend run build` (Production client build succeeds).
- **Final Database Audit:**
  - Verify 4 protected orphan records (`6af700f7...`, `6af700f9...`, `6af700fa...`, `6af700fb...`) remain identical.
  - Verify 8 legacy attendance records remain `{ isLegacy: true }`.
  - Verify `student_user_id_unique_partial` index active.
- **Deliverable:** Final Step 5B Verification Sign-off Report.

---

## 7. Status & Strict Stop Confirmation

- **Document Finalized:** [PHASE_2E_STEP_5B_AUDIT_INTEGRITY_REMEDIATION_PLAN_V2.md](file:///C:/Users/pc/Desktop/Student_Attendence_Management_System/docs/archive/PHASE_2E_STEP_5B_AUDIT_INTEGRITY_REMEDIATION_PLAN_V2.md).
- **Compliance:** Strictly planning only. Zero source code edits, zero MongoDB writes, zero index changes, zero secrets revealed.
- **Awaiting Approval:** No implementation will begin until Stage 1 is explicitly reviewed and approved by the user.
