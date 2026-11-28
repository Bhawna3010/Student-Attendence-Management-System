# Phase 2E Step 5B — Consolidated Audit Integrity Remediation Plan (Version 2.3.1)

**Document Version:** 2.3.1 (Fully Resolved Production Remediation Specification)  
**Date:** 2026-11-21  
**Status:** PLANNING ONLY — AWAITING INDEPENDENT REVIEW & EXPLICIT USER AUTHORIZATION  
**Target:** Cryptographic Audit Chain Integrity, Multi-Epoch Checkpointing, Pre-Import Database Isolation, Decoupled Server Lifecycle, Dedicated Atlas Test Credentials, and Zero-Data-Loss Test Harness  
**Database Cluster:** MongoDB Atlas 3-Node Replica Set (`atlas-ctj2w8-shard-0`, MongoDB v8.0.37)  
**Workspace:** `C:\Users\pc\Desktop\Student_Attendence_Management_System`  

---

## 1. Executive Summary & Document Metadata

### 1.1 Document Purpose
This remediation plan governs the end-to-end resolution of the Phase 2E Step 5B audit logging pipeline and the restoration of a verifiable append-only cryptographic audit chain.

Version 2.3.1 incorporates all five technical findings (**IR-01 through IR-05**) identified in [PHASE_2E_STEP_5B_V2_3_INDEPENDENT_REVIEW.md](file:///c:/Users/pc/Desktop/Student_Attendence_Management_System/docs/audits/phase-2e/PHASE_2E_STEP_5B_V2_3_INDEPENDENT_REVIEW.md), synthesizing architectural integrity, safe server lifecycle decoupling, strict database isolation, dedicated MongoDB Atlas test credentials, and safe interrupted-test recovery into a single definitive specification.

### 1.2 Absolute Invariants & Non-Negotiable Constraints
1. **Zero Source Code or Database Modifications in This Turn:** This document is strictly planning-only.
2. **Permanent Gap Classification:** Sequences 19–30 were destroyed during historical test teardowns and are permanently unrecoverable. They will never be reconstructed, fabricated, or faked.
3. **Preservation of Existing State:**
   - All 40 existing live audit records (sequences 1–18 and 31–52) remain 100% intact.
   - `AuditMetadata.lastSequence` remains anchored at `52`.
   - The 4 protected orphan records (`6af700f7...`, `6af700f9...`, `6af700fa...`, `6af700fb...`) remain 100% untouched.
   - The 6 preserved Step 2 academic fixtures (`6afdd269...`, `6afdd289...`, etc.) remain 100% untouched.
   - The 8 legacy attendance records (`isLegacy: true`) remain 100% untouched.
4. **No Premature Checkpoint Execution:** Sequence 53 will **not** be created during test remediation or testing. It is strictly reserved for Stage 7 (Final Live Migration) and requires separate, explicit operator authorization.
5. **No Secret Disclosure:** Passwords, tokens, HMAC secrets, and connection strings containing credentials must never appear in logs, error messages, terminal output, or markdown files.

---

## 2. Finding-to-Resolution Matrix (IR-01 through IR-05)

| Finding ID | Severity | Problem Statement | Technical Resolution in V2.3.1 | Plan Section |
|:---:|:---:|---|---|:---:|
| **IR-01** | **High** | V2.3 proposed `module.exports = { app, startServer }` in `backend/server.js`. 15 test files do `const app = require("./server"); request(app)`. Exporting an object breaks Supertest across the test suite. | `backend/server.js` preserves 100% backward compatibility by exporting `app` directly (`app.startServer = startServer; module.exports = app;`). Server startup and connection only execute `if (require.main === module)`. `backend/app.js` is also exported as a pure application instance. | Section 4.1, 4.2 |
| **IR-02** | **Medium** | `backend/.env` currently contains an unnormalized `MONGO_URI` lacking an explicit database path (`/?appName=StudentAttendance`). `testGuard.js` would immediately throw an error. | Stage 0 mandates safe, non-destructive discovery to establish the active database name without secrets. `backend/.env` is never edited in planning. Production URI and test URI parsing rules are decoupled. `TEST_MONGO_URI` strictly requires an explicit `/student_attendance_test` path. | Section 3.1, 3.2, 3.3 |
| **IR-03** | **Medium** | Tests targeting `student_attendance_test` on the same Atlas cluster using shared admin credentials risk accidental cross-database access and cluster resource contention. | Requires a dedicated MongoDB Atlas `test_runner` user whose role is strictly restricted to `student_attendance_test`. Zero privileges on `student_attendance`. Documented as a separate operational prerequisite. | Section 3.4 |
| **IR-04** | **Low** | If a test run is killed via `SIGINT` (Ctrl+C) before `finally` runs, documents with fixed unique keys (e.g. `TEST-CS301`) remain, causing `E11000` duplicate key errors on subsequent runs. | Added idempotent pre-test setup cleanup in `before()` hooks for static fixture keys. Teardown strictly deletes exact tracked IDs. Permanent ban on blanket `deleteMany({})`. Audit logs are never deleted in test cleanup. | Section 5.1, 5.2, 5.3 |
| **IR-05** | **Low** | `backend/package.json` was omitted from Stage 2 modified file tracking while script enforcement was specified. | Formally added `backend/package.json` to Stage 2 file modification scope. Defined dual-layer guard enforcement (universal `testEnv.cjs` import + script level `--require` options). | Section 3.3, Section 7 (Stage 2) |

---

## 3. Production Database Isolation & Dedicated Test Credentials Architecture

### 3.1 Decoupled Production vs Test URI Validation
To prevent ambiguity and eliminate accidental fallback, validation of the production baseline URI and the test target URI are treated as separate, distinct validation domains:

```mermaid
flowchart TD
    subgraph EnvLoading["1. Environment Ingestion"]
        E1["Read backend/.env (Read-Only)"] --> E2["Is TEST_MONGO_URI present & non-empty?"]
        E2 -- "NO" --> FailMissing["CRITICAL FATAL: TEST_MONGO_URI missing.<br/>Zero fallback permitted. process.exit(1)"]
        E2 -- "YES" --> E3["Immediately overwrite process.env.MONGO_URI = TEST_MONGO_URI<br/>Set process.env.NODE_ENV = 'test'"]
    end

    subgraph ProdValidation["2. Production Identity Baseline Validation"]
        P1["Parse baseline MONGO_URI from .env"]
        P2["Extract hostnames & cluster seeds"]
        P3["Sanitize credentials (mask user/pass)"]
    end

    subgraph TestValidation["3. Test URI Hardened Validation"]
        T1["Parse TEST_MONGO_URI"]
        T2["Assert path has explicit database name"]
        T3["Assert dbName in APPROVED_TEST_DB_NAMES whitelist"]
        T4["Assert test dbName != prod dbName (Collision Check)"]
        T5["Assert test user != prod user (Credential Separation)"]
        T6["Assert direct replica-set seed syntax (No srv://)"]
    end

    E3 --> ProdValidation
    E3 --> TestValidation
    ProdValidation --> GuardOK["Guard Passed: Safe to Connect to Test DB"]
    TestValidation --> GuardOK
```

### 3.2 Safe Stage 0 Production Database Identity Discovery
Prior to configuring test variables:
1. **Zero Guessing:** The engineering team must never guess whether active collections reside in `student_attendance` or `test`.
2. **Safe Inspection Routine:** Stage 0 provides a read-only, non-secret discovery script (`scripts/discover_db_identity.cjs`) that:
   - Connects to the URI configured in `backend/.env`.
   - Reads `mongoose.connection.db.databaseName`.
   - Lists existing collection names and document counts.
   - Outputs strictly sanitized metadata (zero passwords, zero auth tokens).
   - Disconnects immediately.
3. **Normalization Runbook:** If the active database is established to be `student_attendance`, `backend/.env` will be normalized in Stage 0 by explicitly appending the database name to the URI path before `?appName`.

### 3.3 Fail-Closed Test Guard (`backend/utils/testGuard.js`)
The test guard enforces deterministic safety before any test execution:

```javascript
/**
 * Hardened Test Database Identity & Deployment Protection Guard
 * File: backend/utils/testGuard.js
 */
const { URL } = require("url");

const APPROVED_TEST_DB_NAMES = new Set([
  "student_attendance_test",
  "attendance_test",
  "studentattendance_test"
]);

function sanitizeMongoUri(rawUri) {
  if (!rawUri || typeof rawUri !== "string") return "[EMPTY_OR_INVALID_URI]";
  try {
    return rawUri.replace(/(mongodb(?:\+srv)?:\/\/)([^:]+):([^@]+)@/i, "$1***:***@");
  } catch (e) {
    return "[MALFORMED_URI_REDACTED]";
  }
}

function parseAndValidateTestUri(testRawUri, prodRawUri) {
  if (!testRawUri || typeof testRawUri !== "string" || testRawUri.trim().length === 0) {
    throw new Error("CRITICAL_GUARD_FAILURE: TEST_MONGO_URI is missing or empty. Fallback to MONGO_URI is forbidden.");
  }

  // 1. Enforce direct replica-set seed syntax (prohibit mongodb+srv:// to bypass UDP DNS SRV timeouts)
  if (testRawUri.startsWith("mongodb+srv://")) {
    throw new Error(
      "CRITICAL_GUARD_FAILURE: TEST_MONGO_URI must use standard direct replica-set syntax ('mongodb://host1,host2...'), " +
      "not 'mongodb+srv://', to permanently prevent DNS SRV resolution timeouts."
    );
  }

  if (!testRawUri.startsWith("mongodb://")) {
    throw new Error("CRITICAL_GUARD_FAILURE: TEST_MONGO_URI must start with 'mongodb://'.");
  }

  // 2. Extract database name from URI path
  const sanitized = sanitizeMongoUri(testRawUri);
  let dbName = "";
  let username = "";
  try {
    const withoutProtocol = testRawUri.replace(/^mongodb:\/\//, "");
    const atIndex = withoutProtocol.indexOf("@");
    if (atIndex !== -1) {
      const authPart = withoutProtocol.substring(0, atIndex);
      username = authPart.split(":")[0];
    }
    const hostPartAndPath = atIndex !== -1 ? withoutProtocol.substring(atIndex + 1) : withoutProtocol;
    const slashIndex = hostPartAndPath.indexOf("/");
    if (slashIndex === -1) {
      throw new Error("No database name path specified in URI.");
    }
    const pathAndQuery = hostPartAndPath.substring(slashIndex + 1);
    dbName = pathAndQuery.split("?")[0].trim();
  } catch (err) {
    throw new Error(`CRITICAL_GUARD_FAILURE: Failed to parse TEST_MONGO_URI (${sanitized}): ${err.message}`);
  }

  // 3. Explicit database name requirement
  if (!dbName || dbName.length === 0) {
    throw new Error(`CRITICAL_GUARD_FAILURE: TEST_MONGO_URI (${sanitized}) contains no explicit database name.`);
  }

  // 4. Whitelist enforcement
  if (!APPROVED_TEST_DB_NAMES.has(dbName)) {
    throw new Error(
      `CRITICAL_GUARD_FAILURE: Target test database '${dbName}' is NOT in the approved whitelist: [${Array.from(APPROVED_TEST_DB_NAMES).join(", ")}].`
    );
  }

  // 5. Collision Check against Production URI
  if (prodRawUri) {
    const prodSanitized = sanitizeMongoUri(prodRawUri);
    let prodDbName = "";
    let prodUsername = "";
    try {
      const prodWithoutProto = prodRawUri.replace(/^mongodb(?:\+srv)?:\/\//, "");
      const atIdx = prodWithoutProto.indexOf("@");
      if (atIdx !== -1) {
        prodUsername = prodWithoutProto.substring(0, atIdx).split(":")[0];
      }
      const hostPath = atIdx !== -1 ? prodWithoutProto.substring(atIdx + 1) : prodWithoutProto;
      const sIdx = hostPath.indexOf("/");
      if (sIdx !== -1) {
        prodDbName = hostPath.substring(sIdx + 1).split("?")[0].trim();
      }
    } catch (e) {}

    if (prodDbName && dbName.toLowerCase() === prodDbName.toLowerCase()) {
      throw new Error(
        `CRITICAL_GUARD_FAILURE: TEST_MONGO_URI targets the production database name '${dbName}'. Test execution aborted.`
      );
    }

    // 6. Credential Separation Check (Warning/Enforcement on shared cluster)
    if (username && prodUsername && username === prodUsername) {
      console.warn("SECURITY WARNING: TEST_MONGO_URI is using the production database username. Dedicated test_runner role is required.");
    }
  }

  return { verifiedTestDb: dbName, sanitizedUri: sanitized, username };
}

function enforceTestEnvironment(mongooseInstance) {
  if (process.env.NODE_ENV === "production") {
    throw new Error("CRITICAL_GUARD_FAILURE: Test execution halted because NODE_ENV is set to 'production'!");
  }

  const testUri = process.env.TEST_MONGO_URI;
  const prodUri = process.env.PROD_MONGO_URI_BASELINE; // Populated by testEnv.cjs before rewrite
  const parsed = parseAndValidateTestUri(testUri, prodUri);

  // If Mongoose is already connected, verify active database matches parsed test database
  if (mongooseInstance && mongooseInstance.connection && mongooseInstance.connection.readyState === 1) {
    const activeDbName = mongooseInstance.connection.db.databaseName;
    if (activeDbName !== parsed.verifiedTestDb) {
      throw new Error(
        `CRITICAL_GUARD_FAILURE: Mongoose active connection is '${activeDbName}', expected '${parsed.verifiedTestDb}'. Aborting.`
      );
    }
  }

  return parsed;
}

module.exports = {
  enforceTestEnvironment,
  parseAndValidateTestUri,
  sanitizeMongoUri,
  APPROVED_TEST_DB_NAMES
};
```

### 3.4 Dedicated MongoDB Atlas `test_runner` Role (Operational Prerequisite)
Running tests against the production Atlas cluster with admin credentials violates least privilege. Therefore, prior to Stage 2 implementation:
1. **Dedicated User Creation:** A custom MongoDB Atlas database user `test_runner` must be provisioned.
2. **Strict Scope:**
   - **Allowed Database:** `student_attendance_test` (Full `readWrite` and `dbAdmin` privileges).
   - **Denied Database:** `student_attendance` (Zero privileges; user cannot read, write, list, or drop anything in the production database).
3. **Execution Stop Rule:** If the database administrator cannot provision a separate `test_runner` user on Atlas, test execution must halt and report **BLOCKED** until safe isolation or a local test replica set is provisioned.

### 3.5 Direct Replica Set Seed Format (Bypassing DNS SRV Timeouts)
The verified Atlas shard nodes are:
- `atlas-ctj2w8-shard-00-00.ezsi0ye.mongodb.net:27017`
- `atlas-ctj2w8-shard-00-01.ezsi0ye.mongodb.net:27017`
- `atlas-ctj2w8-shard-00-02.ezsi0ye.mongodb.net:27017`
- Replica Set Name: `atlas-ctj2w8-shard-0`

**Approved TEST_MONGO_URI Format:**
```text
mongodb://<DB_USERNAME>:<DB_PASSWORD>@atlas-ctj2w8-shard-00-00.ezsi0ye.mongodb.net:27017,atlas-ctj2w8-shard-00-01.ezsi0ye.mongodb.net:27017,atlas-ctj2w8-shard-00-02.ezsi0ye.mongodb.net:27017/student_attendance_test?ssl=true&replicaSet=atlas-ctj2w8-shard-0&authSource=admin
```

---

## 4. Decoupled Application Lifecycle & 100% Backward-Compatible Export

### 4.1 Resolving Finding IR-01: Express App Export Backward Compatibility
Currently, 15 out of 16 test files import the Express application via:
```javascript
const app = require("../../../backend/server");
const request = require("supertest");
// Later: const res = await request(app).get("/api/...");
```
To prevent breaking existing test suites while completely eradicating module-import connection side-effects:

```mermaid
flowchart LR
    subgraph AppFactory["backend/app.js (Pure Application Factory)"]
        F1["Express App Initialization"]
        F2["Middleware (CORS, JSON, Logger)"]
        F3["Route Mounts (/api/auth, /api/attendance...)"]
        F4["Global Error Handler"]
        F5["module.exports = app<br/>(ZERO database connections / ZERO listeners)"]
    end

    subgraph ServerEntry["backend/server.js (Runtime Server & Backward-Compatible Export)"]
        S1["const app = require('./app');"]
        S2["async function startServer() {<br/>  await mongoose.connect(process.env.MONGO_URI);<br/>  app.listen(PORT);<br/>}"]
        S3["if (require.main === module) { startServer(); }"]
        S4["app.startServer = startServer;<br/>module.exports = app;<br/>(100% Backward Compatible Callable!)"]
    end

    subgraph TestImports["Test Suites (tests/**)"]
        T1["const app = require('../../../backend/server');<br/>OR require('../../../backend/app');"]
        T2["request(app) -> PASSES (app is Express callable)"]
        T3["Mongoose connection state = 0 (Disconnected)"]
    end

    AppFactory --> ServerEntry
    ServerEntry --> TestImports
```

### 4.2 Exact Implementation Specifications

#### `backend/app.js` (Created in Stage 1)
- Houses all Express app instantiation, middleware, routes, and error handling.
- Contains **zero** calls to `mongoose.connect()`.
- Contains **zero** calls to `app.listen()`.
- Exports: `module.exports = app;`.

#### `backend/server.js` (Refactored in Stage 1)
```javascript
/**
 * Application Server Entry Point
 * File: backend/server.js
 */
const app = require("./app");
const mongoose = require("mongoose");

const PORT = process.env.PORT || 5000;

async function startServer() {
  if (!process.env.MONGO_URI) {
    console.error("CRITICAL: MONGO_URI missing from environment. Server startup aborted.");
    process.exit(1);
  }

  try {
    await mongoose.connect(process.env.MONGO_URI);
    console.log("MongoDB connected successfully");

    const server = app.listen(PORT, () => {
      console.log(`Server is running on port ${PORT}`);
    });
    return server;
  } catch (error) {
    console.error("MongoDB connection error:", error.message);
    process.exit(1);
  }
}

// Only connect and listen when executed directly from CLI (e.g. node server.js or npm start)
if (require.main === module) {
  startServer();
}

// Preserve 100% backward compatibility for tests requiring server.js
app.startServer = startServer;
module.exports = app;
```

---

## 5. Safe Test Teardown, Idempotent Recovery & Blanket Deletion Eradication

### 5.1 Permanent Ban on Blanket Deletions
The deletion of historical sequences 19–30 was caused by blanket teardowns (`deleteMany({})`).  
**Absolute Enforcement:**
- Blanket `deleteMany({})` queries (or `deleteMany` with empty/unconstrained query filters) are **permanently prohibited across all test files**.
- Static AST and regex checks in CI will reject any test file containing `deleteMany({})`.

### 5.2 Exact-ID Tracking Teardown Pattern
Every test suite that creates database entities must track their explicit `_id` values and delete *only* those IDs during teardown:

```javascript
// Exact-ID Tracking Pattern
const cleanup = {
  userIds: [],
  studentIds: [],
  attendanceIds: [],
  timetableSlotIds: []
};

// In test execution:
const newStudent = await Student.create({ ... });
cleanup.studentIds.push(newStudent._id);

// In teardown:
async function safeTeardown() {
  if (cleanup.studentIds.length > 0) {
    await Student.deleteMany({ _id: { $in: cleanup.studentIds } });
  }
  if (cleanup.userIds.length > 0) {
    await User.deleteMany({ _id: { $in: cleanup.userIds } });
  }
  // AuditLog and AuditMetadata collections are NEVER deleted in teardown!
}
```

### 5.3 Safe Interrupted-Test Recovery & Idempotent Pre-Test Setup
To resolve **Finding IR-04**, when tests are interrupted by `SIGINT` (Ctrl+C) or task cancellations, test fixtures with unique keys may remain in `student_attendance_test`.  
**Mandated Pre-Test Setup Pattern:**
In test files with known static fixture keys (e.g. `TEST-CS301` in `test_phase_2c_attendance.cjs`), the `before()` setup hook must execute an idempotent pre-cleanup targeting *only* those specific static keys before creating fixtures:

```javascript
// Idempotent Pre-Test Cleanup in before() setup
before(async () => {
  // Clear any residual static fixtures left by an interrupted previous test run
  await Subject.deleteMany({ code: { $in: ["TEST-CS301", "TEST-CS302"] } });
  await AcademicSession.deleteMany({ sessionName: "TEST_RECOVERY_SESSION" });
  
  // Proceed with fresh test fixture creation
});
```
This guarantees test idempotency across repeated runs without risking blanket data loss.

### 5.4 Absolute Fixture Protection Protocol
Under no circumstances may any test query match:
1. Protected orphan records: `6af700f7...`, `6af700f9...`, `6af700fa...`, `6af700fb...`.
2. Preserved Step 2 fixtures: `6afdd269...`, `6afdd289...`, etc.
3. Legacy attendance records: `isLegacy: true`.
4. Live production audit records: Sequences 1–18 and 31–52.

---

## 6. Cryptographic Chain Protection, Gap Semantics & CAS Concurrency

### 6.1 Honest Boundary Classification: Sequence 31 PreviousHash
In Sequence 31's stored document:
- `sequence: 31`
- `previousHash: "ae10c7f5e655127cc4562828dee3f716a3cb9d0ead30ef88fc1c71fffa11a02d"`

Because Sequence 30 was destroyed, this hash cannot be independently authenticated.
- **Classification:** `boundaryClassification: "UNAUTHENTICATED_OBSERVED_BOUNDARY"`.
- **Integrity Status:** `status: "HISTORICAL_GAP_ACKNOWLEDGED"`.
- The verifier will **never** claim Epoch 1 is cryptographically intact. Stored records for Sequence 31 and Sequence 52 remain 100% unaltered.

### 6.2 Atomic Compare-And-Swap (CAS) on `AUDIT_CHAIN_HEAD`
In Stage 7, Sequence 53 transition executes inside a multi-document ACID transaction using a real conditional write lock on `AUDIT_CHAIN_HEAD`:

```javascript
const casResult = await mongoose.connection.collection("auditmetadatas").updateOne(
  {
    _id: "AUDIT_CHAIN_HEAD",
    lastSequence: 52,
    headHash: "8c2043059b0040496eeb40d5980c019d5fe109199e362be9603bfb7ec6c47bea"
  },
  {
    $set: {
      lastSequence: 53,
      transitionInProgress: true,
      updatedAt: new Date()
    }
  },
  { session }
);

if (casResult.matchedCount !== 1) {
  throw new Error("CAS_PRECONDITION_FAILED: Head advanced concurrently or preflight mismatch. Aborting.");
}
```

### 6.3 Stable Event IDs Across Retries
Transient network retry loops inside transactions must not generate new UUIDs per attempt. `stableEventId = crypto.randomUUID()` is generated once outside the retry wrapper, ensuring idempotency and preventing duplicate sequence allocations.

### 6.4 Versioned Canonicalization: V1 Golden Vectors & V2 Date-Aware Engine
1. **Canonicalizer V1:** Reproduces exact byte-for-byte evaluation for historical sequences 1–52. In-memory golden vector suite (`test_audit_v1_golden_vectors.cjs`) verifies all 40 historical records against vectors GV-01 through GV-06.
2. **Canonicalizer V2:**
   - Valid Dates: Converted via `val.toISOString()` (strictly UTC `Z`).
   - Invalid Dates: Converted to `null`.
   - Keys sorted lexicographically in Unicode code point order; sensitive keys redacted before serialization.
   - Verified via test vectors TV-01 through TV-07.

---

## 7. Staged Implementation Order & Explicit Approval Gates

The remediation is strictly categorized into three distinct execution domains:
1. **Static Verification (Stages 0–1):** Code structure and decoupled exports verified in-memory without database access.
2. **Isolated Test Verification (Stages 2–6):** Executed strictly against `student_attendance_test` on MongoDB Atlas using dedicated `test_runner` credentials. Zero access to production DB.
3. **Live Production Migration (Stage 7):** Final atomic transition appending Sequence 53 to live database. Requires separate explicit user authorization.

```mermaid
flowchart TD
    subgraph DomainStatic["Static Verification Domain (0 DB Connections)"]
        S0["Stage 0: Discovery, Pre-Implementation Review & Credential Setup<br/>(ESTABLISH ACTIVE DB NAME; VERIFY test_runner USER)"]
        S1["Stage 1: Application / Server Lifecycle Decoupling<br/>(Create app.js; refactor server.js; 0 connection on import)"]
        S0 --> S1
    end

    subgraph DomainTest["Isolated Test Database Domain (student_attendance_test ONLY)"]
        S2["Stage 2: Fail-Closed Test Bootstrap, Guard & Package Scripts<br/>(testGuard.js + testEnv.cjs override + package.json)"]
        S3["Stage 3: Test Teardown Isolation & Idempotent Pre-Test Setup<br/>(Eradicate deleteMany({}); add pre-test setup; protect audit logs)"]
        S4["Stage 4: Isolated Audit Test Redesign & Golden Vectors<br/>(V1 golden vectors; V2 date tests; test_phase_2e_step5b_audit_logging)"]
        S5["Stage 5: Static & Isolated Verification in Test Database<br/>(Run Step 5B suite against TEST_MONGO_URI; assert append-only)"]
        S6["Stage 6: Platform Regression Suite & Independent Review<br/>(Phase 1 to Phase 2E regressions; frontend lint & build)"]
        S1 --> S2
        S2 --> S3
        S3 --> S4
        S4 --> S5
        S5 --> S6
    end

    subgraph DomainProd["Live Production Migration Domain (EXPLICIT USER AUTHORIZATION REQUIRED)"]
        S7["Stage 7: Live Checkpoint Execution & Chain Sealing<br/>(Preflight backup; CAS transaction; append Sequence 53)"]
        S6 ===|EXPLICIT USER AUTHORIZATION GATE| S7
    end
```

---

### Detailed Stage Breakdown & Operational Controls

#### Stage 0 — Discovery, Pre-Implementation Review & Credential Setup
- **Scope:**
  1. Execute safe, read-only identity discovery to confirm active database name on Atlas (`student_attendance` vs `test`) without exposing credentials.
  2. Normalize `backend/.env` with explicit database name path.
  3. Verify that dedicated MongoDB Atlas user `test_runner` is provisioned with access scoped strictly to `student_attendance_test`.
- **Preconditions:** Clean git working tree; user authorization to begin Stage 0.
- **Files Expected to Change:** None in code. `backend/.env` normalized (if database path was missing).
- **Verification Commands:**
  ```powershell
  node backend/scripts/discover_db_identity.cjs
  git status
  ```
- **Failure & Rollback Behavior:** If Atlas `test_runner` user cannot be verified, stop immediately and report **BLOCKED**.
- **Approval Criteria:** User reviews sanitized identity discovery output and confirms `test_runner` credentials.

---

#### Stage 1 — Application / Server Lifecycle Decoupling
- **Scope:**
  1. Extract Express application configuration into `backend/app.js` (zero database connections, zero listeners).
  2. Update `backend/server.js` to manage connection/startup only when `require.main === module`, while exporting `app` directly (`app.startServer = startServer; module.exports = app;`).
  3. Verify that requiring either `backend/app.js` or `backend/server.js` from a test process triggers zero database connection attempts.
- **Preconditions:** Stage 0 complete and verified.
- **Files Expected to Change:**
  - `backend/app.js` (Created)
  - `backend/server.js` (Refactored)
- **Verification Commands:**
  ```powershell
  node --check backend/app.js
  node --check backend/server.js
  node -e "const app = require('./backend/app'); const serverApp = require('./backend/server'); console.log('App callable:', typeof app === 'function', 'ServerApp callable:', typeof serverApp === 'function', 'Mongoose readyState:', require('mongoose').connection.readyState);"
  ```
  *Expected Output:* `App callable: true ServerApp callable: true Mongoose readyState: 0`
- **Failure & Rollback Behavior:** If `readyState !== 0` or exports are not callable, revert `server.js` and delete `app.js`.
- **Approval Criteria:** Zero connection side-effects on import; Supertest callable interface verified.

---

#### Stage 2 — Fail-Closed Test Bootstrap, Guard & Package Script Enforcement
- **Scope:**
  1. Implement `backend/utils/testGuard.js` with decoupled URI validation, whitelist checking, and credential masking.
  2. Refactor `tests/helpers/testEnv.cjs` to:
     - Require valid `TEST_MONGO_URI` using direct replica-set seed syntax.
     - Unconditionally override `process.env.MONGO_URI = process.env.TEST_MONGO_URI`.
     - Set `process.env.NODE_ENV = "test"`.
     - Invoke `testGuard.enforceTestEnvironment()` before returning.
  3. Update `backend/package.json` test scripts to ensure deterministic bootstrap execution.
- **Preconditions:** Stage 1 complete.
- **Files Expected to Change:**
  - `backend/utils/testGuard.js` (Created)
  - `tests/helpers/testEnv.cjs` (Refactored)
  - `backend/package.json` (Modified)
- **Verification Commands:**
  ```powershell
  node --check backend/utils/testGuard.js
  node --check tests/helpers/testEnv.cjs
  # Test fail-closed behavior when TEST_MONGO_URI is missing:
  node -e "delete process.env.TEST_MONGO_URI; require('./tests/helpers/testEnv.cjs');"
  ```
  *Expected Output:* Process exits with code 1 and logs `CRITICAL_GUARD_FAILURE: TEST_MONGO_URI is missing`.
- **Failure & Rollback Behavior:** If guard allows fallback to `MONGO_URI`, halt and revert.
- **Approval Criteria:** Guard enforces zero-fallback; blocks production access deterministically.

---

#### Stage 3 — Test Teardown Isolation & Idempotent Pre-Test Setup
- **Scope:**
  1. Inspect all 16 test files in `tests/`.
  2. Replace every blanket `deleteMany({})` with exact-ID tracking queries (`{ _id: { $in: testTrackedIds } }`).
  3. In `tests/backend/phase-2e/test_phase_2e_step5b_audit_logging.cjs`, delete lines 774–776 (blanket deletion of audit logs and metadata).
  4. In test files using static fixture keys (e.g. `test_phase_2c_attendance.cjs`), add idempotent pre-test cleanups in `before()` hooks.
- **Preconditions:** Stage 2 complete.
- **Files Expected to Change (All 16 Test Files):**
  - `tests/backend/auth/test_admin_user_management.cjs`
  - `tests/backend/auth/test_backend_auth.cjs`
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
  Select-String -Path "tests\**\*.cjs" -Pattern "deleteMany\(\s*\{\s*\}\s*\)"
  ```
  *Expected Output:* Zero matches across all test files.
- **Failure & Rollback Behavior:** If any unconstrained deletion remains, revert edits and re-inspect.
- **Approval Criteria:** Static check proves zero blanket deletions exist in `tests/`.

---

#### Stage 4 — Isolated Audit Test Redesign & Golden Vector In-Memory Suites
- **Scope:**
  1. Implement `Canonicalizer v2` and Date serialization fix in `backend/utils/auditLogger.js`.
  2. Implement strict version dispatch (`v1` vs `v2`) in `backend/utils/verifyAuditChain.js`.
  3. Create in-memory unit test suite `tests/backend/phase-2e/test_audit_v1_golden_vectors.cjs` verifying all 40 historical records without database connection.
  4. Create in-memory unit test suite `tests/backend/phase-2e/test_audit_date_serialization.cjs` verifying TV-01 through TV-07.
  5. Refactor `tests/backend/phase-2e/test_phase_2e_step5b_audit_logging.cjs` to execute Scenario 10 and all mutations strictly against `student_attendance_test` with append-only assertions.
- **Preconditions:** Stage 3 complete.
- **Files Expected to Change:**
  - `backend/utils/auditLogger.js` (Modified)
  - `backend/utils/verifyAuditChain.js` (Modified)
  - `tests/backend/phase-2e/test_audit_v1_golden_vectors.cjs` (Created)
  - `tests/backend/phase-2e/test_audit_date_serialization.cjs` (Created)
  - `tests/backend/phase-2e/test_phase_2e_step5b_audit_logging.cjs` (Refactored)
- **Verification Commands:**
  ```powershell
  node tests/backend/phase-2e/test_audit_v1_golden_vectors.cjs
  node tests/backend/phase-2e/test_audit_date_serialization.cjs
  ```
  *Expected Output:* 100% pass on golden vectors (40 records matched). 100% pass on Date serialization vectors.
- **Failure & Rollback Behavior:** Any single hash discrepancy halts execution immediately.
- **Approval Criteria:** 100% pass on in-memory golden vectors and Date serialization suites.

---

#### Stage 5 — Static & Isolated Verification in Test Database
- **Scope:**
  1. Run AST checks across all backend, utility, and test files.
  2. Execute `test:phase2e-step5b` against `TEST_MONGO_URI` (isolated test database).
  3. Verify all 15 audit logging scenarios pass (97+ assertions).
  4. Confirm zero records were deleted from `auditlogs` in `student_attendance_test`.
  5. Confirm live production database was never accessed and remains untouched.
- **Preconditions:** Stage 4 complete.
- **Files Expected to Change:** None (Verification stage).
- **Verification Commands:**
  ```powershell
  npm --prefix backend run test:phase2e-step5b
  ```
- **Failure & Rollback Behavior:** Any test assertion failure halts execution immediately.
- **Approval Criteria:** 100% pass on Step 5B audit logging tests in isolated test DB.

---

#### Stage 6 — Platform Regression Suite & Independent Safety Review
- **Scope:**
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
  3. Complete formal independent safety review of test run logs.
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
- **Approval Criteria:** 100% pass across all regression suites and frontend production build.

---

#### Stage 7 — Final Live Migration & Checkpoint Execution (STRICTLY FINAL STAGE)
> [!CAUTION]
> **SEPARATE EXPLICIT USER AUTHORIZATION REQUIRED:**  
> Stage 7 will NOT execute automatically upon completion of Stage 6. It requires a dedicated, explicit operator command and authorization.

- **Scope:**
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
- **Preconditions:** Stages 0 through 6 fully complete, verified, and explicitly approved; fresh backup confirmed on disk; explicit user sign-off.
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
- **Failure & Rollback Behavior:** If CAS fails inside transaction, transaction automatically aborts (0 writes committed). If disaster recovery required post-commit, restore from preflight backup.
- **Approval Criteria:** Final operator sign-off and verification proof.

---

## 8. Rollback & Disaster Recovery Runbooks

### 8.1 Transactional Abort Safety
All multi-document operations in Stage 7 execute within `session.withTransaction({ writeConcern: { w: "majority", j: true } })`. If any assertion, duplicate key, or CAS mismatch occurs:
- The transaction automatically aborts.
- MongoDB WiredTiger rolls back all writes in memory and on disk.
- Zero residual documents are inserted into `auditepochs` or `auditlogs`.

### 8.2 Preflight Backup & Physical Restore Procedure
Before executing Stage 7:
1. Preflight script writes timestamped dump to `backend/backups/pre_epoch_transition_<timestamp>.json`.
2. In the catastrophic event of unrecoverable state divergence:
   ```powershell
   node backend/scripts/restore_db.cjs --snapshot backend/backups/pre_epoch_transition_<timestamp>.json
   ```
3. Verification script re-confirms `lastSequence: 52`, 40 audit records, and all protected fixtures intact.

---

## 9. Mandatory Safeguards & Strict Compliance Invariants

- **Document Authored:** [PHASE_2E_STEP_5B_AUDIT_INTEGRITY_REMEDIATION_PLAN_V2.3.1.md](file:///c:/Users/pc/Desktop/Student_Attendence_Management_System/docs/plans/phase-2e/PHASE_2E_STEP_5B_AUDIT_INTEGRITY_REMEDIATION_PLAN_V2.3.1.md).
- **Execution Confirmation:**
  - **Zero production source code files** modified.
  - **Zero test files** modified.
  - **Zero `.env` or environment variables** modified.
  - **Zero database operations, queries, or connections** executed.
  - **The 4 protected orphan records, 6 preserved Step 2 fixtures, 8 legacy attendances, and 40 live audit records remain 100% intact.**
  - **Stage 1 implementation has NOT begun.**
- **Workflow Compliance:** Complies with [PROJECT_WORKFLOW.md](file:///c:/Users/pc/Desktop/Student_Attendence_Management_System/docs/PROJECT_WORKFLOW.md). Only this single revised plan document was authored.

> [!IMPORTANT]
> **Strict Operational Stop Active:**  
> Plan V2.3.1 is authored and awaiting independent technical review and explicit user authorization. Stage 0 and Stage 1 have **not** been started.
