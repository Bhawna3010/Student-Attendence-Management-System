# Phase 2E Step 5B — Audit Chain Gap Root-Cause Investigation Report

**Date:** November 20, 2026  
**Investigation Mode:** Strictly READ-ONLY  
**Target:** Audit Hash Chain Integrity & Teardown Deletion Path  
**Database:** MongoDB Atlas Replica Set (`atlas-ctj2w8-shard-0`, MongoDB v8.0.37)  
**Workspace:** `C:\Users\pc\Desktop\Student_Attendence_Management_System`

---

## 1. Executive Summary

A comprehensive read-only investigation was conducted to determine why sequences 19 through 30 are missing from the live `auditlogs` collection while sequences 1 through 18 and 31 through 52 exist, resulting in the `SEQUENCE_GAP_OR_OUT_OF_ORDER` verification failure.

### Key Investigation Findings:
1. **The Exact Deletion Path Identified:**
   In [tests/backend/phase-2e/test_phase_2e_step5b_audit_logging.cjs](file:///C:/Users/pc/Desktop/Student_Attendence_Management_System/tests/backend/phase-2e/test_phase_2e_step5b_audit_logging.cjs) (lines 771–773), the test suite's `finally` teardown block explicitly executed:
   ```javascript
   if (cleanup.auditLogIds.length > 0) {
     await mongoose.connection.collection("auditlogs").deleteMany({ _id: { $in: cleanup.auditLogIds } });
   }
   ```
   This was driven by the test harness assertion at line 822 requiring post-test counts to equal initial baseline counts (`assert(postAuditLogs === initAuditLogs)`).
2. **Chain Head Was Preserved, Creating the Sequence Discontinuity:**
   While the teardown deleted the 12 audit log documents created during the test run (sequences 19 through 30), it **did not roll back `AuditMetadata.lastSequence` or `headHash`**. The chain head remained at sequence 30.
3. **Subsequent Interrupted Test Advanced the Disconnected Head:**
   Immediately following Step 5B, `test_phase_2e_step2_academic_ui.cjs` ran. Because Step 5B had instrumented all academic mutations, those test operations allocated sequences **31 through 52**, linking sequence 31's `previousHash` to the deleted sequence 30. Step 2 was then interrupted before cleaning up, leaving sequences 31..52 in the database.
4. **Secondary Finding — Date Serialization in Metadata Sanitizer:**
   Sequences 36 and 37 (`SESSION_CREATE` and `SESSION_UPDATE`) exhibit a secondary hash discrepancy because [backend/utils/auditLogger.js](file:///C:/Users/pc/Desktop/Student_Attendence_Management_System/backend/utils/auditLogger.js) (`sanitizeAuditMetadata`, line 53) treats `Date` objects as generic objects (`typeof val === "object"`), converting them to `{}` during HMAC calculation, but Mongoose omits empty object properties upon saving to MongoDB.
5. **Step 2 Test Failure Nature:**
   The failure in `test_phase_2e_step2_academic_ui.cjs` is **100% network/DNS SRV resolution timeout** (`querySrv ETIMEOUT`). Zero application-level test assertions were reached.

---

## 2. Section A: Exact Deletion Path Analysis

### 2.1 File & Function Identification
- **File:** [tests/backend/phase-2e/test_phase_2e_step5b_audit_logging.cjs](file:///C:/Users/pc/Desktop/Student_Attendence_Management_System/tests/backend/phase-2e/test_phase_2e_step5b_audit_logging.cjs)
- **Tracking Array:** `cleanup.auditLogIds = []` (declared at line 94)
- **Cleanup Location:** `finally` block of `runAuditLoggingTests()` (lines 756–841)

### 2.2 Tracking Evidence Across Test Scenarios
Every scenario in `test_phase_2e_step5b_audit_logging.cjs` that created an audit log explicitly pushed its `_id` into `cleanup.auditLogIds`:
- **Line 268 (Scenario 1):** `cleanup.auditLogIds.push(deptAuditLog._id);` -> Sequence 19
- **Line 330 (Scenario 3):** `cleanup.auditLogIds.push(standaloneEvent._id);` -> Sequence 20
- **Line 352 (Scenario 4):** `concurrentResults.forEach((res) => cleanup.auditLogIds.push(res._id));` -> Sequences 21, 22, 23, 24, 25
- **Line 391 (Scenario 5):** `cleanup.auditLogIds.push(firstWrite._id);` -> Sequence 26
- **Line 438 (Scenario 6):** `cleanup.auditLogIds.push(retryRecords[0]._id);` -> Sequence 27
- **Line 625 (Scenario 13):** `cleanup.auditLogIds.push(linkAudit._id);` -> Sequence 28
- **Line 728 (Scenario 15):** `cleanup.auditLogIds.push(roleAudit._id);` -> Sequence 29
- **Line 741 (Scenario 15):** `cleanup.auditLogIds.push(approveAudit._id);` -> Sequence 30

Total tracked audit log documents: **12 records** (Sequences 19 through 30).

### 2.3 Exact Deletion Mechanism
Lines 771–773 in the `finally` block:
```javascript
// Line 771
if (cleanup.auditLogIds.length > 0) {
  // Line 772
  await mongoose.connection.collection("auditlogs").deleteMany({ _id: { $in: cleanup.auditLogIds } });
  // Line 773
}
```

### 2.4 Why Sequences 19–30 Were Deleted
In lines 157–169, the test suite recorded the initial database counts prior to execution:
```javascript
const initAuditLogs = await AuditLog.countDocuments(); // Recorded initAuditLogs = 18
```
At line 822, the test harness enforced a strict zero-net-footprint assertion:
```javascript
assert(postAuditLogs === initAuditLogs, `Expected ${initAuditLogs} audit logs, got ${postAuditLogs}`);
```
To satisfy this assertion, the teardown deleted all 12 audit logs it created so that `postAuditLogs` (18) would match `initAuditLogs` (18).

### 2.5 AuditMetadata Handling During Teardown
- Look at lines 760–785: **`AuditMetadata` was NOT rolled back or modified.**
- Lines 775–778 contain:
  ```javascript
  if (initAuditLogs === 0) {
    await mongoose.connection.collection("auditlogs").deleteMany({});
    await mongoose.connection.collection("auditmetadatas").deleteMany({});
  }
  ```
  Because `initAuditLogs` was **18** (not 0), this block did not execute.
- As a consequence, `AuditMetadata.lastSequence` remained at **30**, and `AuditMetadata.headHash` remained set to the hash of sequence 30.

### 2.6 Risk of Deleting Records from Other Tests or Production
- **Specific vs Broad Deletion:** The test cleanup used `{ _id: { $in: cleanup.auditLogIds } }`. It did not use an unconstrained `deleteMany({})` when `initAuditLogs > 0`.
- **Cross-Process Collision Risk:** While it only deleted IDs tracked in `cleanup.auditLogIds`, **deleting any record from an append-only cryptographic hash chain breaks the chain for all subsequent operations**. 
- Because any future operation (such as `test_phase_2e_step2_academic_ui.cjs`) reads `AuditMetadata` and advances the sequence from 30 to 31, deleting sequences 19..30 permanently orphaned sequence 31.

---

## 3. Section B: Complete Reconstruction of Current Audit Chain State

A read-only inspection of all 40 documents in the `auditlogs` collection and the `auditmetadatas` singleton revealed the exact state of the chain.

### 3.1 Chain Head & Count Overview
- **Total `auditlogs` in DB:** 40
- **Total `auditmetadatas` in DB:** 1
- **`AuditMetadata.lastSequence`:** 52
- **`AuditMetadata.lastEventId`:** `"0f4de586-dd56-4159-bd0f-7b75c22e7d98"`
- **`AuditMetadata.headHash`:** `"8c2043059b0040496eeb40d5980c019d5fe109199e362be9603bfb7ec6c47bea"`

### 3.2 Sequence Continuity & Gap Analysis
- **Existing Sequences:**
  `[1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18]` and `[31, 32, 33, 34, 35, 36, 37, 38, 39, 40, 41, 42, 43, 44, 45, 46, 47, 48, 49, 50, 51, 52]`
- **Duplicate Sequences:** **None** (0 duplicates found)
- **Duplicate Event IDs:** **None** (0 duplicates found)
- **Missing Sequences:** Exactly **12 missing sequences**:
  `[19, 20, 21, 22, 23, 24, 25, 26, 27, 28, 29, 30]`
- **Are sequences 19–30 the only gaps?** **YES.** Sequences 1–18 are strictly continuous. Sequences 31–52 are strictly continuous. There are zero other gaps.

---

### 3.3 Cryptographic Segment Analysis

```mermaid
flowchart LR
    subgraph Seg1["Segment 1: Baseline Records (Sequences 1–18)"]
        S1["Seq 1<br/>(Genesis Hash)"] --> S2["Seq 2"] --> Sdots1["..."] --> S18["Seq 18<br/>Hash: e13ef0..."]
    end

    subgraph Missing["Missing Segment (Deleted by Step 5B Teardown)"]
        S19["Seq 19<br/>(DELETED)"] --> Sdots2["..."] --> S30["Seq 30<br/>(DELETED)<br/>Hash: ae10c7..."]
    end

    subgraph Seg2["Segment 2: Interrupted Step 2 Records (Sequences 31–52)"]
        S31["Seq 31<br/>prevHash: ae10c7..."] --> Sdots3["..."] --> S52["Seq 52<br/>Hash: 8c2043..."]
    end

    subgraph Head["AuditMetadata Singleton"]
        MetaHead["lastSequence: 52<br/>headHash: 8c2043..."]
    end

    S18 -.->|GAP: Seq 19 Missing| S19
    S30 -.->|prevHash points to Seq 30| S31
    S52 ===|Matches Exact Hash| MetaHead
```

#### Detailed Segment Findings:

1. **Segment 1 (Sequences 1 through 18):**
   - Starts with `previousHash: "0000000000000000000000000000000000000000000000000000000000000000"` (Genesis).
   - Every single record's `previousHash` matches the prior record's `hash`.
   - Every single record's `hash` matches `computeAuditHash(record)`.
   - **Segment 1 Internal Integrity:** **100% VALID**.
   - Sequence 18 hash: `"e13ef0f21bfe731793b75c0d219c3ddb7fc1cfabcf152268f85de263461edcf6"`.

2. **The Link Between Sequence 18 and Sequence 31:**
   - Sequence 31 has `previousHash: "ae10c7f5e655127cc4562828dee3f716a3cb9d0ead30ef88fc1c71fffa11a02d"`.
   - Sequence 31 does **not** link to sequence 18 (`"e13ef0... != ae10c7..."`).
   - Sequence 31 links directly to the hash that sequence 30 produced before it was deleted.

3. **Segment 2 (Sequences 31 through 52):**
   - Sequences 31 through 35: Linkages and hashes match 100%.
   - **Sequence 36 & 37:** Linkages match 100% (`seq37.prevHash === seq36.hash`, `seq38.prevHash === seq37.hash`), but `computeAuditHash` on the stored record fails (analyzed below in Section 3.4).
   - Sequences 38 through 52: Linkages and hashes match 100%.
   - Sequence 52 final hash: `"8c2043059b0040496eeb40d5980c019d5fe109199e362be9603bfb7ec6c47bea"`.
   - Sequence 52 hash matches `AuditMetadata.headHash` **identically**.
   - Sequence 52 `eventId` matches `AuditMetadata.lastEventId` **identically**.

---

### 3.4 Secondary Integrity Finding: Date Serialization in `sanitizeAuditMetadata`

Investigation into why sequences 36 and 37 (`SESSION_CREATE` and `SESSION_UPDATE`) showed a hash mismatch revealed an edge-case bug in the metadata sanitizer:

1. **How Sequence 36 Was Created:**
   In [backend/controllers/academicController.js](file:///C:/Users/pc/Desktop/Student_Attendence_Management_System/backend/controllers/academicController.js) (lines 74–80):
   ```javascript
   metadata: {
     name: academicSession.name,
     startDate: academicSession.startDate, // Date object
     endDate: academicSession.endDate,     // Date object
     isCurrent: academicSession.isCurrent,
     status: academicSession.status,
   }
   ```
2. **The Sanitizer Behavior:**
   In [backend/utils/auditLogger.js](file:///C:/Users/pc/Desktop/Student_Attendence_Management_System/backend/utils/auditLogger.js) (lines 53–54):
   ```javascript
   } else if (val && typeof val === "object") {
     clean[key] = sanitizeAuditMetadata(val, depth + 1);
   }
   ```
   Because `typeof new Date()` is `"object"`, `sanitizeAuditMetadata` recursively traverses the Date instance. However, in JavaScript, `Object.entries(new Date())` is `[]` (empty array). Consequently, `sanitizeAuditMetadata` converted `startDate` and `endDate` into empty objects `{}`.
3. **The Hash vs Storage Discrepancy:**
   - In memory, `computeAuditHash` ran against `{ startDate: {}, endDate: {} }`, producing hash `26c1368c...`.
   - In MongoDB, Mongoose/BSON dropped the empty objects upon inserting into the `Mixed` schema field. The document stored in MongoDB had:
     `metadata: { name: "Session-Test-1795019366031", isCurrent: false, status: "Active" }`.
   - Verification test confirmed: computing `computeAuditHash` with `{ startDate: {}, endDate: {} }` matches the stored hash `26c1368c...` with **100% exact equality**.
4. **Impact:** When `verifyAuditChain()` reads the stored record from MongoDB, the absence of `startDate: {}` and `endDate: {}` causes the hash to evaluate to `57a98378...` instead of `26c1368c...`.

---

## 4. Section C: Test Isolation Design Review

The practice of deleting test fixtures (`cleanup.auditLogIds`) is fundamentally incompatible with an immutable cryptographic hash chain.

### Evaluation of Isolation Architecture Options:

| Strategy | Description | Pros | Cons | Recommendation |
| :--- | :--- | :--- | :--- | :--- |
| **Option 1: Append-Only Test Fixtures (Shared Chain)** | Test fixtures are tagged with `metadata.isTest: true`, but are **never deleted**. Post-test assertions verify monotonic sequence growth (`postAuditLogs >= initAuditLogs`) rather than count equality. | • Zero schema changes.<br/>• Preserves 100% chain continuity.<br/>• Complies with real-world audit log immutability. | • Audit log collection grows with every test run. | **Recommended for current architecture** |
| **Option 2: Dedicated Test Database** | Run test suites with `MONGO_URI` pointing to a distinct test database (e.g. `test_attendance_mgmt`). | • Complete physical separation.<br/>• Tests can drop/reset collections between runs without corrupting persistent chains. | • Requires separate database provisioning or connection string management. | **Recommended for CI/CD environments** |
| **Option 3: Namespaced Multi-Chain Channels** | Add a `channel` or `chainId` property to `AuditLog` and `AuditMetadata` (`"SYSTEM_AUDIT"` vs `"TEST_RUN_<ID>"`). | • Allows independent test chains that can be discarded without breaking the main system chain. | • Increases schema and query complexity across controllers. | Alternative if multi-tenancy is needed |
| **Option 4: In-Memory / Ephemeral DB for Automated Tests** | Use an in-memory replica set (e.g. `mongodb-memory-server`) during test runs. | • Fast execution.<br/>• Discarded completely upon process termination. | • Does not test against live MongoDB Atlas configuration. | Good for fast local unit testing |

---

## 5. Section D: Production Audit-Chain Safety Review

A comprehensive review of production safeguards against accidental deletion, tampering, and sequence disruption was performed.

### 5.1 Analysis of Production Defenses

| Safeguard | Implemented Mechanism | Effectiveness | Missing Safeguard / Recommendation |
| :--- | :--- | :--- | :--- |
| **AuditLog Deletion Prevention** | Mongoose pre-hooks on `deleteOne`, `deleteMany`, `findOneAndDelete`, `updateOne`, `updateMany`, `findOneAndUpdate` in `backend/models/AuditLog.js`; HTTP 405 on all mutations in `backend/routes/auditLogRoutes.js`. | **High (Application Level)** | Raw driver calls (`mongoose.connection.collection('auditlogs').deleteMany(...)`) bypass Mongoose hooks. MongoDB Atlas database user roles should revoke `delete` privileges on `auditlogs` in production. |
| **Sequence Reuse Prevention** | Unique MongoDB index `sequence_1` on `AuditLog.sequence`. | **Absolute (Database Level)** | None. Database strictly rejects duplicate sequence numbers (`E11000`). |
| **AuditMetadata Rollback Prevention** | `AuditMetadata.updateOne` in `recordAuditEvent` uses optimistic condition `{ lastSequence: meta.lastSequence }` and only increments by +1. | **High (Application Level)** | No database-level restriction prevents a direct raw driver update from resetting `lastSequence` to a lower number. |
| **Concurrency Serialization** | Multi-document transaction with OCC condition on `AUDIT_CHAIN_HEAD` document-level write locks; jittered exponential retry in `runInTransaction`. | **Absolute (Transactional Level)** | None. Tested and proven under 5 concurrent threads without chain forking. |
| **Test Protection Against Production DB** | None currently. Test scripts load `backend/.env` directly without checking database environment. | **Vulnerable** | Add a guard at the start of all test suites: if `process.env.NODE_ENV === "production"` or database name matches production, throw immediate fatal error. |
| **Date Sanitization in Metadata** | `sanitizeAuditMetadata` does not check `if (val instanceof Date)`. | **Defect** | Add `if (val instanceof Date) return val.toISOString();` before generic object traversal in `sanitizeAuditMetadata`. |

---

## 6. Section E: Step 2 Test Failure Analysis (DNS Issue)

### 6.1 Exact Test Execution Timeline & Trace
In `task-4477`, `npm --prefix backend run test:phase2e-step2` was invoked.
- **Log Start:** 2026-11-20T10:12:48+05:30
- **Failure Timestamp:** 2026-11-20T10:14:14+05:30 (86 seconds elapsed)
- **Failure Point:** Line 47 of `tests/backend/phase-2e/test_phase_2e_step2_academic_ui.cjs`:
  ```javascript
  if (mongoose.connection.readyState === 0) {
    await mongoose.connect(process.env.MONGO_URI);
  }
  ```
- **Error Stack:**
  ```text
  MongoDB connection error: querySrv ETIMEOUT _mongodb._tcp.studentattendance.ezsi0ye.mongodb.net
  ❌ PHASE 2E STEP 2 TEST FAILED: Error: querySrv ETIMEOUT _mongodb._tcp.studentattendance.ezsi0ye.mongodb.net
      at QueryReqWrap.onresolve [as oncomplete] (node:internal/dns/promises:295:17) {
    errno: undefined,
    code: 'ETIMEOUT',
    syscall: 'querySrv',
    hostname: '_mongodb._tcp.studentattendance.ezsi0ye.mongodb.net'
  }
  ```

### 6.2 Confirmation of Zero Application Assertions Reached
- **Server Initialization:** Line 60 (`[INIT] Academic Test Server active at ...`) was **never reached**.
- **Test Scenarios:** None of the 9 module test sections (0/9 baseline setup, 1/9 aggregation, 2/9 sessions, etc.) ever started.
- **HTTP Requests:** **0** HTTP requests were dispatched.
- **Assertions Evaluated:** **0** assertions evaluated (`totalAssertions = 0`).
- **Conclusion:** The failure is **100% an infrastructure / DNS SRV network timeout**. The test logic itself was never executed and did not encounter any application failure.

---

## 7. Status & Summary of Investigation

- **Cause of Missing Sequences 19–30:** Explicitly deleted by `cleanup.auditLogIds` in [tests/backend/phase-2e/test_phase_2e_step5b_audit_logging.cjs](file:///C:/Users/pc/Desktop/Student_Attendence_Management_System/tests/backend/phase-2e/test_phase_2e_step5b_audit_logging.cjs) (lines 771–773) to satisfy baseline count equality assertion (line 822), while `AuditMetadata` was not rolled back.
- **Cause of Sequences 31–52 Existence:** Generated by academic mutations during the subsequent execution of `test_phase_2e_step2_academic_ui.cjs`, which was interrupted before teardown.
- **Cause of Sequences 36 & 37 Hash Mismatch:** `Date` objects inside `metadata` were converted to `{}` by `sanitizeAuditMetadata` during HMAC computation, but omitted from storage in MongoDB.
- **Step 2 Status:** Pure DNS SRV network timeout; zero assertions executed.
- **Safety Status:** No database records were modified or deleted during this investigation. Protected records remain intact. Step 5C and Step 5D remain unstarted. Awaiting explicit user approval.
