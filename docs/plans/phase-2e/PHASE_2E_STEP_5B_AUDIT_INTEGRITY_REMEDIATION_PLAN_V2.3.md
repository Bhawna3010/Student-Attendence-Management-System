# Phase 2E Step 5B — Consolidated Audit Integrity Remediation Plan (Version 2.3.0)

**Document Version:** 2.3.0 (Consolidated Hardened Production Remediation Plan)  
**Date:** 2026-11-21  
**Status:** PLANNING ONLY — AWAITING INDEPENDENT REVIEW & USER APPROVAL  
**Target:** Append-Only Cryptographic Audit Pipeline, Multi-Epoch Checkpointing, Pre-Import Database Isolation, Decoupled Application Lifecycle, and Zero-Data-Loss Test Harness  
**Database Cluster:** MongoDB Atlas 3-Node Replica Set (`atlas-ctj2w8-shard-0`, MongoDB v8.0.37)  
**Workspace:** `C:\Users\pc\Desktop\Student_Attendence_Management_System`  

---

## 1. Executive Summary & Core Remediation Invariants

### 1.1 Context & Preceding Audit Findings
Following the root-cause investigation of the historical audit sequence gap (sequences 19–30 deleted during automated test teardown), architecture plans V1, V2, V2.1, and V2.2 established the foundation for epoch checkpointing and cryptographic integrity. 

However, two formal technical reviews identified critical safety defects in the execution environment:
1. **[PHASE_2E_STEP_5B_V2_2_INDEPENDENT_REVIEW.md](file:///c:/Users/pc/Desktop/Student_Attendence_Management_System/docs/audits/phase-2e/PHASE_2E_STEP_5B_V2_2_INDEPENDENT_REVIEW.md):** Identified **Finding F-01** (High Severity: pre-import production connection leak in `backend/server.js` and test bootstrap) and **Finding F-02** (Medium Severity: DNS SRV resolution timeouts during regressions).
2. **[TEST_FOLDER_INDEPENDENT_SAFETY_AUDIT.md](file:///c:/Users/pc/Desktop/Student_Attendence_Management_System/docs/audits/phase-2e/TEST_FOLDER_INDEPENDENT_SAFETY_AUDIT.md):** Evaluated all 16 test files and determined an overall verdict of **NOT APPROVED FOR RUNTIME EXECUTION**. Tests unconditionally load production `MONGO_URI` via `tests/helpers/testEnv.cjs`, `server.js` connects immediately upon `require()`, zero tests reference `TEST_MONGO_URI`, and test teardowns execute destructive blanket wipes (`deleteMany({})` on `auditlogs` and `auditmetadatas`).

Version 2.3.0 consolidates all previous architectural specifications while directly resolving these critical execution vulnerabilities before any code or database changes occur.

### 1.2 Absolute Invariants & Operational Restrictions
Throughout this plan and any subsequent implementation:
1. **Zero Production Writes Until Final Stage:** Live database checkpointing is strictly isolated to the final migration stage (Stage 7), requiring preflight backups and explicit operator authorization.
2. **Permanent Unrecoverability of Sequences 19–30:** Sequences 19–30 were permanently destroyed during test teardown. They are never reconstructed, fabricated, or claimed as verified.
3. **Preservation of Existing State:**
   - All 40 existing live audit records (`sequences 1–18` and `31–52`) remain completely untouched.
   - `AuditMetadata.lastSequence` remains anchored at `52`.
   - The 4 protected orphan records (`6af700f7...`, `6af700f9...`, `6af700fa...`, `6af700fb...`) remain 100% untouched.
   - The 6 preserved Step 2 academic fixtures (`6afdd269...`, `6afdd289...`, etc.) remain 100% untouched.
   - The 8 legacy attendance records (`isLegacy: true`) remain 100% untouched.
4. **Credential & Secret Redaction:** Connection strings, passwords, JWT secrets, and HMAC secrets must never appear in logs, error outputs, or documentation.

---

## 2. Production Database Isolation Architecture

### 2.1 The Fail-Closed Test Isolation Principle
Under no circumstances may an automated test, integration script, or exploratory harness establish a connection to the production MongoDB Atlas database (`student_attendance`).

```mermaid
flowchart TD
    Start["Test Process Invocation (npm test / node tests/...)"] --> Bootstrap["tests/helpers/testEnv.cjs (Pre-Import Bootstrap)"]
    Bootstrap --> CheckTestUri{"Is TEST_MONGO_URI defined & valid?"}
    CheckTestUri -- "NO / Missing / Empty" --> FailClosed1["FATAL ERROR: TEST_MONGO_URI missing.<br/>Zero fallback permitted. process.exit(1)"]
    CheckTestUri -- "YES" --> ParseTestUri["Parse & Sanitize TEST_MONGO_URI & MONGO_URI"]
    ParseTestUri --> CheckDbName{"Is test dbName in APPROVED_TEST_DB_NAMES?"}
    CheckDbName -- "NO" --> FailClosed2["FATAL ERROR: Target DB not whitelisted.<br/>process.exit(1)"]
    CheckDbName -- "YES" --> CheckCollision{"Does test dbName == prod dbName?"}
    CheckCollision -- "YES (Collision)" --> FailClosed3["FATAL ERROR: Test targets production DB!<br/>process.exit(1)"]
    CheckCollision -- "NO (Distinct)" --> Redirect["Redirect process.env.MONGO_URI = TEST_MONGO_URI<br/>Set process.env.NODE_ENV = 'test'"]
    Redirect --> ConnectIsolated["Safe Connection to Isolated Test Database Only"]
```

### 2.2 Environment Loading & Pre-Import Execution Order
To prevent race conditions where Mongoose or server modules evaluate connection strings before the test harness can intervene:

1. **Pre-Import Interception:** `tests/helpers/testEnv.cjs` serves as the mandatory pre-import hook. It must execute *before* any application controller, model, route, or server file is required.
2. **Explicit Test Environment Configuration:**
   - In test processes, `testEnv.cjs` must load test configuration without polluting `process.env.MONGO_URI` with production values.
   - If `backend/.env` is read, `testEnv.cjs` must immediately and unconditionally overwrite:
     ```javascript
     process.env.MONGO_URI = process.env.TEST_MONGO_URI;
     process.env.NODE_ENV = "test";
     ```
   - If `TEST_MONGO_URI` is not present, `process.env.MONGO_URI` is deleted, and the process terminates with exit code 1.
3. **Validation Sequence:**
   - Step 1: Assert `process.env.NODE_ENV !== "production"`.
   - Step 2: Validate `TEST_MONGO_URI` presence and structure.
   - Step 3: Parse target database name from `TEST_MONGO_URI`.
   - Step 4: Verify target database name is in `APPROVED_TEST_DB_NAMES` (`["student_attendance_test", "attendance_test", "studentattendance_test"]`).
   - Step 5: Verify target database name does NOT equal production database name (`student_attendance`).
   - Step 6: Verify connection host and replica set parameters.

### 2.3 Direct Replica Set Seed Format (Bypassing DNS SRV Timeouts)
To resolve **Finding F-02** permanently:
- The local development environment intermittently drops UDP port 53 packets during DNS SRV resolution (`querySrv ETIMEOUT _mongodb._tcp...`).
- Therefore, `TEST_MONGO_URI` must be configured using direct replica-set seed hostnames rather than `mongodb+srv://`.
- **Approved Test URI Format:**
  ```text
  mongodb://<DB_USERNAME>:<DB_PASSWORD>@atlas-ctj2w8-shard-00-00.ezsi0ye.mongodb.net:27017,atlas-ctj2w8-shard-00-01.ezsi0ye.mongodb.net:27017,atlas-ctj2w8-shard-00-02.ezsi0ye.mongodb.net:27017/student_attendance_test?ssl=true&replicaSet=atlas-ctj2w8-shard-0&authSource=admin
  ```
- This guarantees:
  1. Zero UDP DNS SRV lookup queries; direct TCP connection to shard nodes.
  2. Full support for WiredTiger multi-document ACID transactions.
  3. Stable, deterministic execution across all CI and local test runs.

---

## 3. Safe Server Lifecycle & Decoupled Application Architecture

### 3.1 Resolving the Root Cause of Finding F-01
In `backend/server.js` (lines 88–99), `mongoose.connect()` is executed at the top level of the module. Any test that imports `server.js` (e.g., `const app = require("../../../backend/server")` for Supertest integration) causes Node to evaluate that top-level code and initiate an immediate database connection.

### 3.2 Decoupled Application Pattern: `app.js` vs `server.js`
To eliminate side-effects on module import, the application architecture must strictly separate Express app configuration from connection and listener lifecycles:

```mermaid
flowchart LR
    subgraph Config["backend/app.js (Pure Application Factory)"]
        A1["Express App Creation"]
        A2["CORS & JSON Middleware"]
        A3["Mount API Routes"]
        A4["Error Handling Middleware"]
        A5["module.exports = app (ZERO Connections / ZERO Listeners)"]
    end

    subgraph Runtime["backend/server.js (Production Entry Point)"]
        S1["require('./app')"]
        S2["mongoose.connect(process.env.MONGO_URI)"]
        S3["app.listen(PORT)"]
    end

    subgraph Tests["tests/** (Automated Test Suites)"]
        T1["require('tests/helpers/testEnv.cjs')"]
        T2["require('backend/app') -> Clean Supertest target"]
        T3["Explicit mongoose.connect(TEST_MONGO_URI) in before() hook"]
    end

    Config --> Runtime
    Config --> Tests
```

#### A. `backend/app.js` (Exported Application)
- Contains Express initialization, middleware configuration, and route attachments.
- **Strictly forbids:**
  - Zero calls to `mongoose.connect()`.
  - Zero calls to `app.listen()`.
- Safe to import anywhere without network or database side-effects.

#### B. `backend/server.js` (Server Startup Script)
- Imports `app` from `./app`.
- Guards startup execution:
  ```javascript
  const app = require("./app");
  const mongoose = require("mongoose");

  const PORT = process.env.PORT || 5000;

  async function startServer() {
    if (!process.env.MONGO_URI) {
      console.error("CRITICAL: MONGO_URI missing from environment.");
      process.exit(1);
    }
    await mongoose.connect(process.env.MONGO_URI);
    console.log("MongoDB connected successfully");
    app.listen(PORT, () => {
      console.log(`Server running on port ${PORT}`);
    });
  }

  if (require.main === module) {
    startServer().catch((err) => {
      console.error("Failed to start server:", err);
      process.exit(1);
    });
  }

  module.exports = { app, startServer };
  ```

---

## 4. Safe Test Cleanup & Blanket Deletion Eradication

### 4.1 Eradication of Blanket `deleteMany({})`
The destruction of sequences 19–30 occurred because `test_phase_2e_step5b_audit_logging.cjs` executed:
```javascript
// DANGEROUS LEGACY TEARDOWN (PERMANENTLY FORBIDDEN)
if (initAuditLogs === 0) {
  await mongoose.connection.collection("auditlogs").deleteMany({});
  await mongoose.connection.collection("auditmetadatas").deleteMany({});
}
```
**Strict Invariant:** Blanket deletion queries (`deleteMany({})` or `deleteMany` with empty/trivial predicates) are **permanently prohibited across all test files**.

### 4.2 Exact-ID Tracking Cleanup Pattern
All test cleanups must track the exact `_id` values of records created during that specific test run and delete *only* those explicit IDs:

```javascript
// SAFE EXACT-ID CLEANUP PATTERN
const testTrackedIds = {
  userIds: [],
  studentIds: [],
  attendanceIds: [],
  timetableSlotIds: [],
  auditLogIds: []
};

// When creating documents:
const res = await User.create({ ... });
testTrackedIds.userIds.push(res._id);

// In after() / finally teardown:
async function safeTeardown() {
  if (testTrackedIds.userIds.length > 0) {
    await User.deleteMany({ _id: { $in: testTrackedIds.userIds } });
  }
  if (testTrackedIds.studentIds.length > 0) {
    await Student.deleteMany({ _id: { $in: testTrackedIds.studentIds } });
  }
  // AuditLog and AuditMetadata are NEVER deleted in teardown!
}
```

### 4.3 Protection of Pre-Existing & Orphan Fixtures
Test cleanup queries must never match:
1. Protected orphan records (`6af700f7...`, `6af700f9...`, `6af700fa...`, `6af700fb...`).
2. Preserved Step 2 fixtures (`6afdd269...`, `6afdd289...`, etc.).
3. Legacy attendance records (`isLegacy: true`).
4. Any document whose `_id` was not explicitly generated by the running test suite.

---

## 5. Audit Chain Protection, Gap Semantics & Read-Only Integrity Verification

### 5.1 Exact Epoch Boundaries & Structural Ownership

```text
EPOCH 1 (Historical Development):
  Sequence Range: 1 .. 52 (40 existing documents)
  Contained Gap: Sequences 19 .. 30 (12 unrecoverable deleted test records)
  Status: Permanently SEALED_COMPROMISED
  Genesis Hash: 0000000000000000000000000000000000000000000000000000000000000000
  Terminal Hash: 8c2043059b0040496eeb40d5980c019d5fe109199e362be9603bfb7ec6c47bea (Seq 52)
  Last Event ID: 0f4de586-dd56-4159-bd0f-7b75c22e7d98
  Key Version: "v1"

TRANSITION BOUNDARY (Stage 7 Checkpoint Execution Only):
  Sequence: 53
  Ownership: Owned by Epoch 2 as its Initial Control Anchor Record
  Properties: { epoch: 2, isControlRecord: true, action: "AUDIT_EPOCH_TRANSITION", keyVersion: "v2" }
  Previous Hash: 8c2043059b0040496eeb40d5980c019d5fe109199e362be9603bfb7ec6c47bea (Seq 52 Hash)

EPOCH 2 (Active Production Chain):
  Status: ACTIVE
  Start Sequence: 53 (Boundary Anchor Control Record)
  First Normal Business Event: Sequence 54 (isControlRecord: false, previousHash: hash(seq53))
  Key Version: "v2"
  Continuity Requirement: 100% unbroken linear sequence (53, 54, 55, ...)
```

### 5.2 Cryptographic Boundary Classification: Sequence 31 PreviousHash
- In Sequence 31: `previousHash: "ae10c7f5e655127cc4562828dee3f716a3cb9d0ead30ef88fc1c71fffa11a02d"`.
- Because Sequence 30 was destroyed, this hash **cannot be independently recomputed or cryptographically authenticated**.
- Therefore, the verification engine classifies Sequence 31 as an **Unauthenticated Observed Boundary**.
- The verification report must never report Epoch 1 as fully intact. It must state:
  `boundaryClassification: "UNAUTHENTICATED_OBSERVED_BOUNDARY"`, `status: "HISTORICAL_GAP_ACKNOWLEDGED"`.
- Stored records for Sequence 31 and Sequence 52 must be preserved exactly as they exist in MongoDB Atlas.

### 5.3 Read-Only Multi-Epoch Verification Engine
`verifyAuditChain(mongooseInstance)` provides non-mutating integrity assessment:
1. Traverses all records in `auditlogs` sorted by `sequence: 1`.
2. Validates Epoch 1:
   - Verifies Sequences 1–18 under `computeAuditHashV1`.
   - Records gap at sequences 19–30.
   - Evaluates internal consistency of Sequence 31 using its observed `previousHash`.
   - Verifies Sequences 32–52 under `computeAuditHashV1`.
   - Asserts terminal hash equals Sequence 52 hash.
3. Validates Epoch 2:
   - Asserts Sequence 53 anchors strictly to Sequence 52 hash.
   - Verifies all records $\ge 53$ under `computeAuditHashV2`.
   - Asserts strict linear sequence continuity and matching hashes up to `AuditMetadata.lastSequence`.
4. Outputs structured audit verdict (`overallVerified: false` due to Epoch 1 seal, `epoch2Verified: true`).

---

## 6. Resolution of Previous Review Findings

### 6.1 Finding F-01: Pre-Import Connection Leak in `server.js`
- **Root Cause:** Top-level `mongoose.connect()` in `backend/server.js` evaluated on `require()`.
- **Remediation:** 
  1. Decouple `backend/app.js` (Express app only, no database connection) from `backend/server.js` (server startup only).
  2. In `tests/helpers/testEnv.cjs`, lock `process.env.MONGO_URI = process.env.TEST_MONGO_URI` before any test suite can require application components.
  3. All test suites import `backend/app.js` instead of `backend/server.js` for API integration testing.

### 6.2 Finding F-02: DNS SRV Resolution Timeouts
- **Root Cause:** Intermittent UDP port 53 dropouts during `_mongodb._tcp` SRV queries.
- **Remediation:** Mandate standard direct replica-set seed syntax for `TEST_MONGO_URI` (`mongodb://host1:27017,host2:27017,host3:27017/...`). Eliminates all SRV DNS lookups while fully supporting transactions.

### 6.3 Finding F-03: Destructive Teardowns in Tests
- **Root Cause:** Blanket `deleteMany({})` in `test_phase_2e_step5b_audit_logging.cjs`.
- **Remediation:** Remove blanket deletions entirely. Refactor all 16 test files to use exact-ID tracking cleanup. Prohibit deletion of audit records in test teardowns.

### 6.4 Finding F-04: Live Chain Mutation by Tests
- **Root Cause:** `test_phase_2e_step5b_audit_logging.cjs` modified `AUDIT_CHAIN_HEAD` directly on the connected database.
- **Remediation:** Redesign audit logging tests to execute **only against a dedicated, isolated test database** (`student_attendance_test`). The live production database is never connected during test runs.

---

## 7. Core V2.2 Architecture Safeguards Preserved

Version 2.3.0 preserves all hardened architectural components established in V2.2:

1. **Compare-And-Swap (CAS) Checkpoint Concurrency:**
   - Real write-locking update on `AUDIT_CHAIN_HEAD` inside a multi-document ACID transaction:
     ```javascript
     const casResult = await auditMetadataCollection.updateOne(
       { _id: "AUDIT_CHAIN_HEAD", lastSequence: 52, headHash: EXPECTED_SEQ52_HASH },
       { $set: { lastSequence: 53, transitionInProgress: true, updatedAt: new Date() } },
       { session }
     );
     if (casResult.matchedCount !== 1) throw new Error("CAS_PRECONDITION_FAILED");
     ```
2. **Stable Event IDs (UUIDv4):**
   - Generated deterministically before transaction execution to prevent sequence duplication or orphan IDs during driver-level transaction retries.
3. **V1 Historical Canonicalization & Golden Vectors:**
   - Canonicalizer V1 reproduces byte-for-byte evaluation for historical sequences 1–52.
   - In-memory golden vector test suite (`test_audit_v1_golden_vectors.cjs`) verifies all 40 historical records against stored hashes (GV-01 through GV-06).
4. **V2 Date-Aware Canonicalization:**
   - Valid `Date` instances converted to UTC ISO 8601 strings (`.toISOString()`, ending in `Z`).
   - Invalid `Date` instances converted to `null`.
   - Key sorting in Unicode code point order; sensitive keys redacted before serialization.
   - Comprehensive test vector suite covering TV-01 through TV-07.
5. **Least-Privilege Database Roles in MongoDB Atlas:**
   - `app_runtime`: CRUD on business collections; `find` and `insert` on `auditlogs` (`remove` and `dropCollection` denied at database engine level).
   - `admin_migration`: Scoped to append Sequence 53 and initialize `auditepochs` during Stage 7.
   - `test_runner`: Full CRUD scoped strictly to `student_attendance_test`. Zero access to production DB.

---

## 8. Staged Implementation Order & Independent Approval Gates

The remediation is structured into **8 sequential stages (Stages 0–7)**. Each stage specifies its preconditions, files changed, verification commands, failure/rollback behavior, and approval criteria.

```mermaid
flowchart TD
    S0["Stage 0: Static Preparation & Test Inventory<br/>(No DB, No Code Edits, Review Only)"] --> S1["Stage 1: Application/Server Lifecycle Isolation<br/>(app.js decoupled from server.js; 0 connection on require)"]
    S1 --> S2["Stage 2: Fail-Closed Test Bootstrap & Guard<br/>(testGuard.js + testEnv.cjs override + direct replica-set TEST_MONGO_URI)"]
    S2 --> S3["Stage 3: Test Cleanup Isolation<br/>(Exact-ID tracking; remove all blanket deleteMany)"]
    S3 --> S4["Stage 4: Isolated Audit Test Redesign<br/>(Audit tests run in disposable test DB; no live DB touch)"]
    S4 --> S5["Stage 5: Static & Isolated Verification<br/>(AST checks, golden vectors, isolated test suites)"]
    S5 --> S6["Stage 6: Platform Regression & Independent Review<br/>(All 16 suites pass in test DB; frontend lint/build; audit sign-off)"]
    S6 --> S7["Stage 7: Live Migration & Checkpoint Execution<br/>(FINAL STAGE: Preflight backup + CAS transaction appending Seq 53)"]
```

---

### Stage 0 — Static Preparation & Pre-Implementation Review

- **Implementation Scope:** Complete review of all test files, connection imports, and teardown logic. Create test fixture snapshots for in-memory testing.
- **Preconditions:** Clean git working tree; V2.3.0 plan approved by user.
- **Files Expected to Change:** None (Planning and review only).
- **Verification Commands:**
  ```powershell
  git status
  ```
- **Failure & Rollback Behavior:** If working tree is dirty or approvals missing, halt immediately.
- **Approval Criteria:** User confirms readiness to proceed to Stage 1.

---

### Stage 1 — Application / Server Lifecycle Isolation

- **Implementation Scope:**
  1. Extract Express application configuration from `backend/server.js` into `backend/app.js`.
  2. `backend/app.js` exports pure `app` instance with zero database connections and zero listeners.
  3. `backend/server.js` imports `app`, manages `mongoose.connect()`, and handles `app.listen()` when `require.main === module`.
  4. Verify that importing `backend/app.js` or `backend/server.js` from a test process triggers zero database connection attempts.
- **Preconditions:** Stage 0 complete.
- **Files Expected to Change:**
  - `backend/app.js` (Created)
  - `backend/server.js` (Modified to import `app.js` and wrap connection/startup)
- **Verification Commands:**
  ```powershell
  node --check backend/app.js
  node --check backend/server.js
  node -e "const app = require('./backend/app'); console.log('App loaded without connecting. Mongoose state:', require('mongoose').connection.readyState);"
  ```
  *Expected Output:* `Mongoose state: 0` (Disconnected).
- **Failure & Rollback Behavior:** If `mongoose.connection.readyState !== 0`, revert `server.js` and delete `app.js`.
- **Approval Criteria:** AST passes; module import produces zero connection side-effects.

---

### Stage 2 — Fail-Closed Test Bootstrap & Deployment Guard

- **Implementation Scope:**
  1. Implement `backend/utils/testGuard.js` with fail-closed URI parsing, whitelist enforcement (`APPROVED_TEST_DB_NAMES`), deployment collision checks, and credential masking.
  2. Refactor `tests/helpers/testEnv.cjs` to:
     - Require valid `TEST_MONGO_URI` using direct replica-set seed syntax.
     - Unconditionally override `process.env.MONGO_URI = process.env.TEST_MONGO_URI`.
     - Set `process.env.NODE_ENV = "test"`.
     - Invoke `testGuard.enforceTestEnvironment()` before returning.
  3. Verify that test runs targeting production or omitting `TEST_MONGO_URI` terminate immediately with exit code 1.
- **Preconditions:** Stage 1 complete.
- **Files Expected to Change:**
  - `backend/utils/testGuard.js` (Created)
  - `tests/helpers/testEnv.cjs` (Modified to enforce guard and redirect URI)
- **Verification Commands:**
  ```powershell
  node --check backend/utils/testGuard.js
  node --check tests/helpers/testEnv.cjs
  # Test fail-closed behavior when TEST_MONGO_URI is missing:
  node -e "delete process.env.TEST_MONGO_URI; require('./tests/helpers/testEnv.cjs');"
  ```
  *Expected Output:* Process exits with code 1 and logs `CRITICAL_GUARD_FAILURE: TEST_MONGO_URI is missing`.
- **Failure & Rollback Behavior:** If guard allows fallback to `MONGO_URI`, halt and revert.
- **Approval Criteria:** Guard enforces zero-fallback and blocks production access deterministically.

---

### Stage 3 — Test Cleanup Isolation & Blanket Deletion Removal

- **Implementation Scope:**
  1. Inspect all 16 test files in `tests/`.
  2. Replace every blanket `deleteMany({})` with exact-ID tracking queries (`{ _id: { $in: testTrackedIds } }`).
  3. In `tests/backend/phase-2e/test_phase_2e_step5b_audit_logging.cjs`, remove lines 774–776 (`deleteMany({})` on `auditlogs` and `auditmetadatas`).
  4. Ensure all teardown routines safely handle empty arrays and interrupted test state.
- **Preconditions:** Stage 2 complete.
- **Files Expected to Change:**
  - `tests/backend/auth/test_admin_user_management.cjs`
  - `tests/backend/auth/test_rbac_phase1.cjs`
  - `tests/backend/auth/test_rbac_security.cjs`
  - `tests/backend/auth/test_teacher_login_fix.cjs`
  - `tests/backend/phase-2a/test_phase_2a.cjs`
  - `tests/backend/phase-2b/test_phase_2b_apis.cjs`
  - `tests/backend/phase-2c/test_phase_2c_attendance.cjs`
  - `tests/backend/phase-2d/test_phase_2d_frontend_integration.cjs`
  - `tests/backend/phase-2e/test_phase_2e_step2_academic_ui.cjs`
  - `tests/backend/phase-2e/test_phase_2e_step3_timetable.cjs`
  - `tests/backend/phase-2e/test_phase_2e_step4_dashboard.cjs`
  - `tests/backend/phase-2e/test_phase_2e_step5a_csv_export.cjs`
  - `tests/backend/phase-2e/test_phase_2e_step5b_audit_logging.cjs`
  - `tests/backend/phase-2e/test_phase_2e_student_enrollment.cjs`
  - `tests/integration/test_e2e_flow.cjs`
- **Verification Commands:**
  ```powershell
  # Static grep across tests/ to confirm ZERO blanket deleteMany({}) remain:
  Select-String -Path "tests\**\*.cjs" -Pattern "deleteMany\(\s*\{\s*\}\s*\)"
  ```
  *Expected Output:* Zero matches.
- **Failure & Rollback Behavior:** If any blanket deletion remains, revert edits and re-inspect.
- **Approval Criteria:** Static check proves zero blanket deletions exist in `tests/`.

---

### Stage 4 — Isolated Audit Test Redesign & Golden Vector Suite

- **Implementation Scope:**
  1. Implement `Canonicalizer v2` and Date serialization fix in `backend/utils/auditLogger.js`.
  2. Implement strict version dispatch (`v1` vs `v2`) in `backend/utils/verifyAuditChain.js`.
  3. Create in-memory unit test suite `tests/backend/phase-2e/test_audit_v1_golden_vectors.cjs` verifying all 40 historical records without database connection.
  4. Create in-memory unit test suite `tests/backend/phase-2e/test_audit_date_serialization.cjs` verifying TV-01 through TV-07.
  5. Refactor `tests/backend/phase-2e/test_phase_2e_step5b_audit_logging.cjs` to run exclusively in disposable test database with append-only assertions.
- **Preconditions:** Stage 3 complete.
- **Files Expected to Change:**
  - `backend/utils/auditLogger.js` (Updated with V2 canonicalization & CAS support)
  - `backend/utils/verifyAuditChain.js` (Updated with version dispatch & multi-epoch traversal)
  - `tests/backend/phase-2e/test_audit_v1_golden_vectors.cjs` (Created)
  - `tests/backend/phase-2e/test_audit_date_serialization.cjs` (Created)
  - `tests/backend/phase-2e/test_phase_2e_step5b_audit_logging.cjs` (Refactored)
- **Verification Commands:**
  ```powershell
  node tests/backend/phase-2e/test_audit_v1_golden_vectors.cjs
  node tests/backend/phase-2e/test_audit_date_serialization.cjs
  ```
  *Expected Output:* All 40 golden vectors pass (100% hash match). All 7 serialization vectors pass.
- **Failure & Rollback Behavior:** Any single hash mismatch halts execution immediately.
- **Approval Criteria:** 100% pass on golden vectors and date serialization suites.

---

### Stage 5 — Static & Isolated Verification

- **Implementation Scope:**
  1. Execute static AST checks across all backend, utility, and test files.
  2. Run `test:phase2e-step5b` against `TEST_MONGO_URI` (isolated test database).
  3. Verify all 15 audit logging scenarios pass (97+ assertions).
  4. Verify zero records were deleted from `auditlogs` in test DB.
  5. Verify live production database was never accessed and remains untouched.
- **Preconditions:** Stage 4 complete.
- **Files Expected to Change:** None (Verification stage).
- **Verification Commands:**
  ```powershell
  npm --prefix backend run test:phase2e-step5b
  ```
- **Failure & Rollback Behavior:** If any test fails or guard aborts, fix root cause in test DB.
- **Approval Criteria:** 100% pass on Step 5B audit logging tests in isolated test DB.

---

### Stage 6 — Platform Regression & Independent Review

- **Implementation Scope:**
  1. Execute full regression suite against `TEST_MONGO_URI`:
     - `test:phase2e-step5a` (CSV Export Engine — 16 scenarios, 117 assertions)
     - `test:phase2e-step4` (Dashboard Engine — 12 scenarios, 98 assertions)
     - `test:phase2e-step3` (Timetable Manager — 17 scenarios, 71 assertions)
     - `test:phase2e-step2` (Academic Master UI — 9 modules)
     - `test:phase2e-step1` (Student Enrollment)
     - `test:phase2d`, `test:phase2c`, `test:phase2b`, `test:phase2a`
     - `test:admin-users`, `test:teacher-login`, `test`
  2. Execute frontend quality gates:
     - `npm --prefix frontend run lint` (0 errors, 0 warnings)
     - `npm --prefix frontend run build` (Clean production client bundle)
  3. Conduct independent safety audit of test run logs.
- **Preconditions:** Stage 5 complete.
- **Files Expected to Change:** None (Verification stage).
- **Verification Commands:**
  ```powershell
  npm --prefix backend run test:phase2e-step5a
  npm --prefix backend run test:phase2e-step4
  npm --prefix backend run test:phase2e-step3
  npm --prefix backend run test:phase2e-step2
  npm --prefix backend run test:phase2e-step1
  npm --prefix backend run test:phase2d
  npm --prefix backend run test:phase2c
  npm --prefix backend run test:phase2b
  npm --prefix backend run test:phase2a
  npm --prefix backend run test:admin-users
  npm --prefix backend run test:teacher-login
  npm --prefix backend run test
  npm --prefix frontend run lint
  npm --prefix frontend run build
  ```
- **Failure & Rollback Behavior:** Any regression failure halts progression to Stage 7.
- **Approval Criteria:** 100% pass across all backend regression suites and frontend build.

---

### Stage 7 — Final Live Migration & Checkpoint Execution (STRICTLY FINAL STAGE)

- **Implementation Scope:**
  1. Capture fresh live database backup: `npm --prefix backend run backup:db`.
  2. Run live preflight verification:
     - Confirm `AuditMetadata.lastSequence === 52`.
     - Confirm `AuditMetadata.headHash === "8c2043059b0040496eeb40d5980c019d5fe109199e362be9603bfb7ec6c47bea"`.
     - Confirm `auditlogs.countDocuments() === 40`.
     - Confirm 4 protected orphans, 6 preserved fixtures, and 8 legacy records intact.
  3. Execute `backend/scripts/seal_epoch_1_checkpoint.cjs` using CAS transaction:
     - Seals Epoch 1 as `SEALED_COMPROMISED`.
     - Inserts Epoch 2 definition into `auditepochs`.
     - Inserts Sequence 53 control record into `auditlogs` (`epoch: 2, isControlRecord: true, previousHash: seq52.hash`).
     - Updates `AUDIT_CHAIN_HEAD` to `lastSequence: 53`, `headHash: hash(seq53)`, `keyVersion: "v2"`.
  4. Run live read-only verification:
     - Confirm `verifyAuditChain()` reports `status: "HISTORICAL_GAP_ACKNOWLEDGED"`, Epoch 1 sealed, Epoch 2 active.
- **Preconditions:** Stages 0 through 6 fully complete, verified, and explicitly approved by user.
- **Files Expected to Change:**
  - `backend/scripts/seal_epoch_1_checkpoint.cjs` (Created & executed)
- **Database Impact on Live DB:**
  - `auditepochs`: +2 documents (Epoch 1 and Epoch 2 definitions).
  - `auditlogs`: +1 document (Sequence 53 control record).
  - `auditmetadatas`: Updated `AUDIT_CHAIN_HEAD` (`lastSequence: 53`).
  - Business collections: **Zero edits, zero deletions. 100% untouched.**
- **Verification Commands:**
  ```powershell
  npm --prefix backend run backup:db
  node backend/scripts/verify_live_audit_chain.cjs
  ```
- **Failure & Rollback Behavior:**
  - If CAS fails inside transaction, transaction automatically aborts (0 writes committed).
  - If disaster recovery required post-commit, restore from preflight backup.
- **Approval Criteria:** Final operator sign-off and verification proof.

---

## 9. Rollback & Disaster Recovery Runbooks

### 9.1 Transactional Abort (Primary Defense)
All multi-document operations in Stage 7 execute within `session.withTransaction({ writeConcern: { w: "majority", j: true } })`. If any assertion, duplicate key, or CAS mismatch occurs:
- The transaction automatically aborts.
- MongoDB WiredTiger rolls back all writes in memory and on disk.
- Zero residual documents are inserted into `auditepochs` or `auditlogs`.

### 9.2 Preflight Backup & Physical Restore Procedure
Before executing Stage 7:
1. Preflight script writes timestamped dump to `backend/backups/pre_epoch_transition_<timestamp>.json`.
2. In the catastrophic event of unrecoverable state divergence:
   ```powershell
   node backend/scripts/restore_db.cjs --snapshot backend/backups/pre_epoch_transition_<timestamp>.json
   ```
3. Verification script re-confirms `lastSequence: 52`, 40 audit records, and all protected fixtures intact.

---

## 10. Final Verification & Sign-off Invariants

- **Document Authored:** [PHASE_2E_STEP_5B_AUDIT_INTEGRITY_REMEDIATION_PLAN_V2.3.md](file:///c:/Users/pc/Desktop/Student_Attendence_Management_System/docs/plans/phase-2e/PHASE_2E_STEP_5B_AUDIT_INTEGRITY_REMEDIATION_PLAN_V2.3.md).
- **Execution Confirmation:**
  - **Zero production source code files** modified.
  - **Zero test files** modified.
  - **Zero `.env` or environment variables** modified.
  - **Zero database operations, queries, or connections** executed.
  - **The 4 protected orphan records, 6 preserved Step 2 fixtures, 8 legacy attendances, and 40 live audit records remain 100% intact.**
  - **Stage 1 implementation has NOT begun.**
- **Workflow Compliance:** Complies with [PROJECT_WORKFLOW.md](file:///c:/Users/pc/Desktop/Student_Attendence_Management_System/docs/PROJECT_WORKFLOW.md). Only this single plan document was authored.

> [!IMPORTANT]
> **Strict Operational Stop Active:**  
> Planning is complete. Execution is halted. Awaiting independent review and explicit user authorization before initiating Stage 0 or Stage 1.
