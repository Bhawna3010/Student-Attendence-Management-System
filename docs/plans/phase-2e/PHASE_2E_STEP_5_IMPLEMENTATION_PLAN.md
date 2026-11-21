# Phase 2E Step 5 Implementation Plan: CSV Export & Production Audit Logging

**Document Version:** 1.2.0 (Final Architecture Clarification Revision)  
**Date:** November 17, 2026  
**Scope:** Phase 2E Step 5 — Secure CSV Export & Production-Grade Audit Logging System  
**Target Environment:** Node.js v24.18.0 | Express 5.2.1 | React 19 / Vite 8.2.2 | MongoDB Atlas  
**Status:** **READ-ONLY PLANNING PROPOSAL — PENDING PROJECT-OWNER APPROVAL**

---

## Change Summary (Version 1.2.0 Final Clarifications)

Following the final architectural review, the implementation plan incorporates the following strict clarifications and enhancements:
1. **Student Identity Security Protocol**:
   - Defined strict student self-export resolution: JWT `userId` authentication $\rightarrow$ Database `User` verification (`role === 'student'`) $\rightarrow$ Primary lookup by `Student.userId`.
   - Legacy fallback requires exact normalized email match AND `count === 1`. Ambiguous matches (`count > 1`) return `HTTP 409 Conflict`.
   - Never overwrites an existing `Student.userId` belonging to another user (`HTTP 403`).
   - Concurrency protection protocol defined via atomic conditional update (`findOneAndUpdate({ _id, userId: null })`).
   - **Crucial Rule:** Automatic linking is **DEFERRED**. Substep 5A uses strict read-only identity resolution without altering `Student` documents.
2. **Audit Hash Chain Concurrency & Serialization**:
   - Resolved the concurrent chain-forking race condition by introducing an atomic metadata singleton (`AuditMetadata` document `{ _id: "CHAIN_HEAD" }`).
   - In Tier 1 transactions, serializes writes via atomic sequence reservation and document-level locks with Mongoose retry loops.
   - Defined `verifyAuditChain` algorithm that identifies missing (sequence gaps), duplicated (unique sequence constraint), and reordered/tampered entries (prevHash/hash mismatch).
   - Clean rollback on transaction abort; outbox replay deduplication via unique `eventId: 1`.
3. **Outbox Reliability & Multi-Instance Limitations**:
   - Documented single-instance vs. multi-instance boundary: Local file outbox is valid only for single-process deployments; multi-container/clustered environments require a database-backed outbox or message queue.
   - Enforced POSIX `0600` permissions on `audit_outbox.jsonl`, outside public directories, and excluded from git.
   - Outlined atomic append with `fs.fdatasyncSync` (durable OS disk flush), UUIDv4 deduplication, exponential backoff, and disk-full/permission fallback to in-memory bounded ring buffer.
   - Documented when a database-backed outbox is preferable.
4. **Strict Substep Separation**:
   - **Substep 5A**: CSV serialization, export APIs, `TeacherAssignment` exclusive authorization, read-only student resolution, and tests. **Zero schema modifications to `Student.js`**.
   - **Substep 5B**: Audit model, metadata collection, hash-chain concurrency, logging pipeline, outbox, and isolated `Student.userId` schema extension.
   - **Substep 5C**: Frontend export buttons and admin audit console.
   - **Substep 5D**: Full 14-suite regression matrix and final database safety audit.
5. **Architectural Limitations & Unresolved Decisions**:
   - Transparently documented all remaining boundaries (replica set transaction dependency, file outbox single-instance limit, MongoDB Atlas user privilege requirements).

---

## 1. Current Architecture Findings & Gap Analysis

A comprehensive inspection of the existing codebase was conducted to anchor Step 5 directly onto the live system without code duplication, schema incompatibilities, or security oversights.

### 1.1 Backend Architecture & Middleware
- **Authentication & RBAC (`backend/middleware/auth.js`, `backend/middleware/authorize.js`)**:
  - `authMiddleware` validates JWT bearer tokens, checks token expiration, and attaches decoded claims (`userId`, `email`, `role`) to `req.user`.
  - `authorize(...allowedRoles)` performs database-backed verification of the user's current role and ensures teacher accounts have `isApproved !== false`. Non-permitted roles receive `HTTP 403 Forbidden`.
- **Attendance & Calculation Engine (`backend/controllers/periodAttendanceController.js`)**:
  - Exports `calculateAttendanceStats(records)` and `getDayOfWeek(dateString)`.
  - Formula: `Attended = Present + Late`. `percentage = ((Present + Late) / Total Conducted Lectures) * 100`.
  - 75% Defaulter Threshold: `isEligible = percentage >= 75.0%`.
  - Recovery formula: `ceil(3 * Total - 4 * Attended)`.
  - Historical daily records (`isLegacy: true`) are strictly isolated in a separate `legacy` object and never blended into period attendance analytics.
- **Teacher Authorization Hierarchy (Gap Identified & Corrected)**:
  - *Current State:* `periodAttendanceController.js` lines 793-797 combined `TeacherAssignment` and `TimetableSlot` to construct allowed classes and subjects.
  - *Correction for Step 5:* `TeacherAssignment` is the **sole, authoritative authorization contract**. `TimetableSlot` represents scheduling only and must not authorize data export.
- **Student Identity Resolution (Gap Identified & Addressed)**:
  - *Current State:* In `models/Student.js`, student documents contain `name`, `rollNo`, `className`, `email`, `academicSessionId`, and `classSectionId`, but have **no `userId` field**.
  - *Vulnerability:* Relying solely on regex email matching exposes the system to email desynchronization, alias mismatching, and non-unique email collisions (since `email` in `Student` is unindexed and not unique).
  - *Correction for Step 5:* Introduce strict read-only resolution with exact match and ambiguity checks in 5A, while formalizing the optional `userId` schema extension in 5B.
- **Existing Frontend Architecture**:
  - `frontend/src/pages/Reports/Reports.jsx` provides an interactive filter bar (session, class, subject, date range, defaulters toggle) and renders period analytics, class summaries, and individual student modals. **Currently, no CSV export button or export API integration exists.**
  - `frontend/src/pages/Students/Students.jsx` manages directory views and student editing.
  - `frontend/src/pages/Dashboard/Dashboard.jsx` delivers modern role-specific dashboards.
  - **Currently, no Audit Log UI or backend audit logging pipeline exists in the project.**

---

## 2. CSV Serialization, Streaming & Security Architecture

### 2.1 Native RFC 4180 Serializer (`backend/utils/csvHelper.js`)
Rather than pulling in heavy third-party dependencies, a lightweight, battle-tested CSV serialization utility will be authored adhering strictly to RFC 4180.

#### Detailed Serialization Specifications:
1. **RFC 4180 Quoting and Escaping**:
   - Field Delimiter: ASCII comma (`,`).
   - Line Terminators: Carriage Return Line Feed (`\r\n`) per RFC 4180 Section 2.1.
   - Quote Doubling: Double quotes inside a field are escaped by doubling them (`"` $\rightarrow$ `""`).
   - Mandatory Quoting: Any field containing commas, double quotes, `\r`, or `\n` is wrapped in double quotes.
2. **Unicode & UTF-8 BOM (`\uFEFF`)**:
   - The stream begins with the UTF-8 Byte Order Mark (`0xEF, 0xBB, 0xBF` / `\uFEFF`).
   - Guarantees Microsoft Excel, Apple Numbers, and LibreOffice render non-ASCII Unicode characters (e.g. accented names, Hindi, special characters) without garbled encoding artifacts.
3. **CSV Formula Injection Mitigation (CWE-1236) with Negative Number Preservation**:
   - *The Danger:* When a cell starts with `=`, `+`, `-`, `@`, `\t`, or `\r`, spreadsheet engines treat the cell as an executable formula or Dynamic Data Exchange (DDE) command.
   - *The Naive Pitfall:* Prepending every value starting with `-` corrupts negative numbers (e.g. `-10` becomes `'-10`, breaking spreadsheet mathematical calculations).
   - *Intelligent Sanitization Rule:*
     ```javascript
     function sanitizeCsvCell(value) {
       if (value === null || value === undefined) return "";
       
       // 1. Preserve native numbers and pure numeric strings (e.g. -5, -12.50)
       if (typeof value === "number") return String(value);
       const str = String(value).trim();
       if (/^-?\d+(\.\d+)?$/.test(str)) return str;

       // 2. Identify formula trigger characters: =, +, -, @, tab, CR
       const formulaTriggers = ["=", "+", "-", "@", "\t", "\r"];
       if (formulaTriggers.includes(str.charAt(0))) {
         return "'" + str; // Prefix with single quote to force text literal
       }
       return str;
     }
     ```
4. **Null and Missing Value Normalization**:
   - `null` and `undefined` are converted to empty strings (`""`), rendering as consecutive delimiters (`,,`). The literal words `"null"` or `"undefined"` are never emitted.
5. **Date & Time Normalization**:
   - Calendar Dates: Standardized to ISO `YYYY-MM-DD`.
   - Timestamps: Standardized to ISO `YYYY-MM-DD HH:mm:ss` UTC.

### 2.2 Memory-Efficient HTTP Streaming Strategy
- **The Problem:** Buffering 20,000+ attendance records in memory before serialization causes Node.js heap spikes and risks Out-of-Memory (OOM) crashes.
- **The Solution:** Use Mongoose cursor streaming directly piped into the HTTP response:
  ```javascript
  res.setHeader("Content-Type", "text/csv; charset=utf-8");
  res.setHeader("Content-Disposition", `attachment; filename="${filename}"`);
  res.setHeader("Cache-Control", "no-cache, no-store, must-revalidate");

  // 1. Write UTF-8 BOM and Header Row
  res.write("\uFEFF" + headerColumns.map(escapeCsvField).join(",") + "\r\n");

  // 2. Stream documents via cursor
  const cursor = Attendance.find(query).cursor();
  for await (const doc of cursor) {
    const row = transformToCsvRow(doc);
    res.write(row.map(escapeCsvField).join(",") + "\r\n");
  }
  res.end();
  ```
- **Denial-of-Service (DoS) Guard Limit**:
  - Queries exceeding 180 days or returning more than 10,000 records without pagination will require explicit administrative confirmation or narrow filtering to prevent server thread starvation.

### 2.3 Export Modules & Permission Scope

| Export Type | Endpoint | Allowed Roles | Content & Columns | Authorization & Scoping Source |
| :--- | :--- | :---: | :--- | :--- |
| **Period Attendance Ledger** | `GET /api/export/attendance/period-wise` | `admin`, `teacher` | Date, Day, Period, Class Section, Subject Code, Subject Name, Roll No, Student Name, Attendance Status, Marked By, Remarks. | **Teacher**: Scoped strictly to active `TeacherAssignment`. `TimetableSlot` does NOT grant export access. Cross-assignment queries return 403. |
| **Class Attendance Summary** | `GET /api/export/attendance/summary` | `admin`, `teacher` | Roll No, Student Name, Class Section, Total Lectures, Present, Late, Absent, Excused, Attended Lectures, Attendance %, Eligibility Status, Recovery Required. | **Teacher**: Scoped strictly to assigned classes. **Privacy**: Personal contact information (email/phone) omitted. |
| **Defaulter Watchlist (< 75%)** | `GET /api/export/attendance/defaulters` | `admin`, `teacher` | Roll No, Student Name, Class Section, Attended Lectures, Total Conducted Lectures, Attendance %, Shortage %, Recovery Lectures Required to reach 75%. | **Threshold**: Strictly filters students where `percentage < 75.0%`. Teacher scoped. |
| **Student Directory** | `GET /api/export/students/directory` | `admin` strictly | Student Name, Roll No, Degree, Year, Semester, Section, Class Name, Department, Academic Session, Email, Status, Enrolled Date. | **Admin Only**: Locked to faculty and students with HTTP 403 to prevent mass exfiltration of student PII. |
| **Personal Attendance Ledger** | `GET /api/export/my-attendance` | `student` | Date, Day, Period, Subject Code, Subject Name, Status, Remarks. | **Student Only**: Resolved via strict student identity protocol. Cross-student IDOR blocked with 403. |

---

## 3. Production Audit Logging Architecture

### 3.1 Reliability & Resilience: Tiered Persistence Strategy

```mermaid
flowchart TD
    Req["Incoming State-Modifying Request"] --> Classify{"Event Classification"}
    
    Classify -->|"Tier 1: Critical Security / Governance"| T1["MongoDB ACID Transaction<br>(session.withTransaction)"]
    T1 --> T1Write["Mutate Entity + Write AuditLog"]
    T1Write -->|Success| T1Commit["Commit Transaction (200 OK)"]
    T1Write -->|Audit or Mutation Fails| T1Abort["Abort Transaction (HTTP 500 Rollback)"]
    
    Classify -->|"Tier 2: Core Business Mutation"| T2["Primary MongoDB Write"]
    T2 -->|Success| T2Audit["Write AuditLog to MongoDB"]
    T2Audit -->|Success| T2Done["Complete Business Action"]
    T2Audit -->|Fails / Times Out| T2Outbox["Append to Local Outbox Buffer<br>(audit_outbox.jsonl) + Warn Log"]
    T2Outbox --> T2Done
    
    Classify -->|"Tier 3: Informational / Export"| T3["Non-Blocking Async Write"]
    T3 -->|Success| T3Done["Stream CSV to Client"]
    T3 -->|Fails| T3Warn["Log Warning to Server Console"]
    T3Warn --> T3Done
```

#### Reliability Policies:
1. **Tier 1 (Critical Security & Governance Operations)**:
   - *Events:* `AUTH_USER_APPROVED`, `USER_ROLE_CHANGE`, `STUDENT_DELETE`, `ACADEMIC_MASTER_DELETE`, `TIMETABLE_SLOT_DELETE`.
   - *Strategy:* **MongoDB Multi-Document ACID Transactions**.
   - *Rule:* The entity mutation and the `AuditLog` creation are wrapped in the same `mongoose.startSession()` transaction. If the audit log fails to commit, the transaction aborts and the business operation fails with `HTTP 500`. No privileged action can occur without an audit record.
2. **Tier 2 (Core Business Mutations)**:
   - *Events:* `ATTENDANCE_BULK_SAVE`, `ATTENDANCE_CORRECTION`, `STUDENT_CREATE`, `STUDENT_UPDATE`, `CLASS_CREATE`, `TIMETABLE_SLOT_CREATE`.
   - *Strategy:* **Immediate Write with Local Persistent Outbox Fallback**.
   - *Rule:* The business write executes. If the MongoDB audit write fails or times out, the event is appended synchronously to a local write-ahead log buffer (`backend/logs/audit_outbox.jsonl`) and an alert is emitted (`AUDIT_PERSISTENCE_FAILED_BUFFERED`). The classroom attendance action is **not blocked**, ensuring teachers are not halted mid-class. A background recovery task flushes the outbox back to MongoDB once connectivity recovers.
3. **Tier 3 (Informational & Read Operations)**:
   - *Events:* `EXPORT_ATTENDANCE_CSV`, `EXPORT_DEFAULTERS_CSV`, `EXPORT_DIRECTORY_CSV`.
   - *Strategy:* **Best-Effort Asynchronous Logging**.
   - *Rule:* If logging fails, an error is recorded in stderr, but the user's file download stream is not aborted.

---

### 3.2 Audit Hash Chain Concurrency, Serialization & Verification

#### 1. The Concurrency Challenge (Chain Forking)
In an append-only hash chain where each block contains `prevHash = hash(N-1)`, concurrent requests executing in parallel might read the same `prevHash` simultaneously and calculate conflicting `hash` values for block $N$. This causes a **chain fork** and breaks the linear integrity of the chain.

#### 2. Atomic Monotonic Sequence Allocation & Concurrency Coordination
To coordinate concurrent writes without chain forking:
- Introduce a dedicated singleton document collection `auditmetadata` with a persistent tracking document:
  ```javascript
  {
    _id: "AUDIT_CHAIN_HEAD",
    lastSequence: 1042,
    headHash: "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855",
    updatedAt: ISODate(...)
  }
  ```
- **Tier 1 Transactional Serialization**:
  Inside `session.withTransaction(...)`, the session updates the head pointer document:
  ```javascript
  const headDoc = await AuditMetadata.findOneAndUpdate(
    { _id: "AUDIT_CHAIN_HEAD" },
    { $inc: { lastSequence: 1 } },
    { session, returnDocument: "after", upsert: true }
  );

  const sequenceNumber = headDoc.lastSequence;
  const prevHash = headDoc.headHash || GENESIS_HASH;
  const currentHash = computeHmacSha256(prevHash, sequenceNumber, eventPayload);

  await AuditLog.create([{ ...eventPayload, sequenceNumber, prevHash, hash: currentHash }], { session });
  await AuditMetadata.updateOne({ _id: "AUDIT_CHAIN_HEAD" }, { $set: { headHash: currentHash } }, { session });
  ```
  MongoDB's document-level write lock serializes concurrent transactions on this document! If two transactions arrive simultaneously, one waits or retries automatically upon write conflict (handled by Mongoose/MongoDB driver transaction retry loop with exponential backoff).

- **Tier 2 In-Process Mutex Serialization**:
  For Tier 2 outbox buffering and non-transactional writes, an in-memory asynchronous mutex (`async-mutex`) inside the Node.js process serializes hash generation to ensure sequence numbers and hash links never fork.

#### 3. Hash-Chain Verification Protocol (`verifyAuditChain`)
An administrative verification utility iterates through `AuditLog.find().sort({ sequenceNumber: 1 })` and validates 4 strict invariants for every record $i$:
1. **Sequence Continuity**: `record[i].sequenceNumber === record[i-1].sequenceNumber + 1`. (Detects **missing entries / deleted rows**).
2. **Chain Linkage**: `record[i].prevHash === record[i-1].hash`. (Detects **inserted or reordered rows**).
3. **Payload Integrity**: `record[i].hash === computeHmacSha256(record[i].prevHash, record[i].sequenceNumber, record[i])`. (Detects **modified/tampered fields**).
4. **Sequence Uniqueness**: Compound unique index `{ sequenceNumber: 1 }` in MongoDB prevents **duplicated sequence numbers**.

#### 4. Interrupted Writes & Outbox Recovery
- In MongoDB transactions, an interrupted write automatically rolls back cleanly; no sequence gap or orphan hash is left behind.
- In outbox replay, each outbox entry carries an idempotent `eventId` (UUIDv4) and is checked against `AuditLog.findOne({ eventId })` before sequence assignment, preventing double-insertion.

---

### 3.3 Outbox Reliability & Multi-Instance Limitations

#### 1. Single-Instance vs. Multi-Instance Boundary
- **Single-Instance Suitability:** The local file-based outbox (`backend/logs/audit_outbox.jsonl`) is strictly valid for single-process Node.js architectures.
- **Multi-Instance Limitation:** In clustered, containerized (Kubernetes, AWS ECS), or PM2 multi-instance deployments, multiple worker processes concurrently accessing a shared local disk file will cause file lock contention, interleaved corrupted JSON lines, and duplicate replay loops.
- **Durable Database Outbox Alternative:** In multi-instance or serverless deployments, a database-backed outbox (e.g. a dedicated MongoDB collection `auditoutbox` with separate connection/write concern, Redis queue, or Kafka/RabbitMQ) is vastly superior and mandatory over local filesystem files.

#### 2. File Permissions & Storage Security
- Path: `backend/logs/audit_outbox.jsonl`.
- Permissions: Created with POSIX `0600` permissions (`-rw-------`), readable and writable only by the Node.js runtime process owner.
- Storage: Placed outside public web roots and explicitly excluded from version control (`.gitignore`).

#### 3. Atomic Append & Durable Disk Flush
- Appending uses `fs.openSync` with flag `'a'`, writes newline-delimited JSON (`\n`), and immediately invokes `fs.fdatasyncSync(fd)` to guarantee a physical OS disk flush before reporting success, ensuring the write survives OS cache loss.

#### 4. Duplicate Event Detection During Replay
- Every outbox record includes a UUIDv4 `eventId` and `clientTimestamp`.
- When replaying into MongoDB, the worker executes `AuditLog.create(...)` with a unique index on `eventId: 1`. If an event was already partially inserted, MongoDB throws error `11000 (DuplicateKey)`, which the replay worker catches and safely discards as an idempotent replay.

#### 5. Retry, Backoff & Error Handling
- **Retry Backoff:** Exponential backoff with random jitter (2s, 4s, 8s, up to max 60s) when database connection is down.
- **Disk-Full (`ENOSPC`) & Permission (`EACCES`) Errors:**
  - Emits emergency alert to `stderr`.
  - Falls back to a bounded in-memory ring buffer (maximum 500 records) to prevent unbounded heap memory leaks.
  - For Tier 1 critical operations, fails the operation (`HTTP 500`).
- **Monitoring:** `/api/health` reports `outboxQueueLength`. Alert triggers if queue length > 0 for > 5 minutes.

---

### 3.4 Database-Level Immutability & Protection

#### 1. Database-Level Least Privilege (Operational Recommendation)
In production MongoDB Atlas, configure a dedicated application user (`app_writer`) with scoped roles:
- Standard collections (`students`, `attendances`, etc.): `readWrite` (`find`, `insert`, `update`, `delete`).
- `auditlogs` collection: **`insert` and `find` ONLY**. Explicitly deny `update` and `delete` permissions.
- This technical control prevents even compromised application code from modifying or truncating historical audit documents.

#### 2. Retention & Cold Storage
- **Hot Tier (MongoDB Atlas)**: Active 180-day operational retention. Indexed for real-time querying by administrators.
- **Cold Tier (WORM Archival)**: A scheduled monthly maintenance job exports records older than 180 days to an append-only, Write-Once-Read-Many (WORM) storage bucket (e.g. AWS S3 Glacier with Vault Lock or GCS Bucket Lock with compliance mode).
- **Pruning**: Archived documents are pruned from Atlas only after cryptographic verification of the cold-storage archive.

#### 3. Credential & PII Sanitization
The audit helper executes an automatic recursive redaction filter on `details`:
- Strips: `password`, `token`, `secret`, `authorization`, `creditCard`, `ssn`, `jwt`.
- For `AUTH_LOGIN_FAILURE` with non-existent accounts, emails are masked (e.g. `j***@domain.com`) to prevent audit logs from becoming a vector for credential stuffing reconnaissance.

---

## 4. Student Identity Resolution & Strict Security Protocol

### 4.1 Strict Student Self-Export Identity Resolution Protocol
To resolve student identity securely without risking cross-account data leakage:

```mermaid
flowchart TD
    Req["Student Self-Export Request<br>(GET /api/export/my-attendance)"] --> Auth["1. Authenticate JWT Bearer Token<br>(Extract req.user.userId)"]
    Auth --> UserLookup["2. Fetch User Record from DB<br>(User.findById)"]
    UserLookup --> UserExists{"User Found?"}
    UserExists -->|No| E401["HTTP 401 Unauthorized"]
    UserExists -->|Yes| CheckRole{"Role === 'student'?"}
    CheckRole -->|No| E403["HTTP 403 Forbidden<br>Non-student account"]
    
    CheckRole -->|Yes| PrimaryLookup["3. Primary Identity Resolution<br>(Student.findOne({ userId: user._id }))"]
    PrimaryLookup --> HasUserId{"Student Found via userId?"}
    HasUserId -->|Yes| VerifiedStudent["Identity 100% Verified<br>Proceed to Export"]
    
    HasUserId -->|No| LegacyLookup["4. Legacy Email Fallback<br>(Exact normalized email match)"]
    LegacyLookup --> CandidateCount{"Matching Candidate Count?"}
    CandidateCount -->|"count === 0"| E404["HTTP 404 Not Found<br>No roster record matches user"]
    CandidateCount -->|"count > 1"| E409["HTTP 409 Conflict<br>Ambiguous roster records<br>Admin resolution required"]
    CandidateCount -->|"count === 1"| SecurityCheck{"Candidate has different userId?"}
    SecurityCheck -->|"Yes (candidate.userId != user._id)"| E403Hijack["HTTP 403 Forbidden<br>Security violation: Already linked to other account"]
    SecurityCheck -->|"No (candidate.userId === null)"| VerifiedLegacyStudent["Identity Verified via Legacy Email<br>Proceed to Export (Read-Only)"]
```

#### Detailed Protocol Specifications:
1. **JWT Authentication & User Lookup**:
   - Extract `req.user.userId`. Fetch `const user = await User.findById(req.user.userId)`.
   - If user not found $\rightarrow$ `HTTP 401 Unauthorized`.
   - If `user.role !== "student"` $\rightarrow$ `HTTP 403 Forbidden` (`"Forbidden. Only registered student accounts may export personal attendance"`).
2. **Primary Resolution (`Student.userId`)**:
   - Query: `Student.findOne({ userId: user._id, status: { $ne: "Deleted" } })`.
   - If found $\rightarrow$ Identity verified.
3. **Legacy Email Fallback (Exact & Unambiguous)**:
   - Only executed if primary lookup returns `null`.
   - Normalize email: `const normalizedEmail = user.email.trim().toLowerCase();`
   - Query all candidates: `const candidates = await Student.find({ email: new RegExp(`^${escapeRegex(normalizedEmail)}$`, "i") });`
   - **Ambiguity Guard**:
     - If `candidates.length === 0` $\rightarrow$ `HTTP 404 Not Found` (`"No student roster profile found for this user account"`).
     - If `candidates.length > 1` $\rightarrow$ `HTTP 409 Conflict` (`"Ambiguous student identity: multiple student roster records found with email '${normalizedEmail}'. Automated export rejected. Institutional Administrator resolution required."`).
4. **Anti-Hijacking Security Check**:
   - For `candidates[0]`: If `candidate.userId && candidate.userId.toString() !== user._id.toString()` $\rightarrow$ `HTTP 403 Forbidden` (`"Security violation. This student record is already linked to another distinct user account"`).
   - **Rule**: NEVER overwrite an existing `Student.userId` belonging to another account.
5. **Deferral of Automatic Linking**:
   - **Crucial Rule:** In Substep 5A, identity resolution is **strictly read-only**. It verifies identity and streams attendance, but does **NOT** alter the `Student` document. Automatic linking logic is deferred to Substep 5B.

---

## 5. Role-Based Permission Matrix (RBAC)

| Resource / Capability | Endpoint | Administrator | Teacher | Student | Unauthenticated |
| :--- | :--- | :---: | :---: | :---: | :---: |
| **Export Period Attendance CSV** | `GET /api/export/attendance/period-wise` | ✅ Full Access | 🔒 `TeacherAssignment` Only | ❌ 403 Forbidden | ❌ 401 Unauthorized |
| **Export Class Summary CSV** | `GET /api/export/attendance/summary` | ✅ Full Access | 🔒 `TeacherAssignment` Only | ❌ 403 Forbidden | ❌ 401 Unauthorized |
| **Export Defaulter Watchlist CSV**| `GET /api/export/attendance/defaulters` | ✅ Full Access | 🔒 `TeacherAssignment` Only | ❌ 403 Forbidden | ❌ 401 Unauthorized |
| **Export Student Directory CSV** | `GET /api/export/students/directory` | ✅ Full Access | ❌ 403 Forbidden | ❌ 403 Forbidden | ❌ 401 Unauthorized |
| **Export Personal Attendance CSV**| `GET /api/export/my-attendance` | ✅ Self | ❌ 403 Forbidden | 🔒 Verified Self Only | ❌ 401 Unauthorized |
| **View Audit Logs List** | `GET /api/audit-logs` | ✅ Full Access | ❌ 403 Forbidden | ❌ 403 Forbidden | ❌ 401 Unauthorized |
| **View Audit Log Detail** | `GET /api/audit-logs/:id` | ✅ Full Access | ❌ 403 Forbidden | ❌ 403 Forbidden | ❌ 401 Unauthorized |
| **Verify Audit Hash Chain** | `GET /api/audit-logs/verify-chain` | ✅ Full Access | ❌ 403 Forbidden | ❌ 403 Forbidden | ❌ 401 Unauthorized |
| **Modify or Delete Audit Logs** | `PUT/DELETE /api/audit-logs/*` | 🚫 BLOCKED (405) | 🚫 BLOCKED (405)| 🚫 BLOCKED (405)| 🚫 BLOCKED (401) |

---

## 6. Exact Files to Create or Modify by Substep

### Substep 5A: Backend CSV Export Engine Only (Zero Schema Drift)
- **New Files**:
  1. `backend/utils/csvHelper.js` (RFC 4180 streaming helper, formula injection protection with negative number preservation, UTF-8 BOM).
  2. `backend/controllers/exportController.js` (Cursor streaming, `TeacherAssignment` exclusive authorization, read-only student resolution).
  3. `backend/routes/exportRoutes.js` (Router mounting `/api/export/*`).
- **Modified Files**:
  1. `backend/server.js` (Mount `/api/export` under `authMiddleware`).
- **Test File**:
  1. `backend/test_phase_2e_step5_export_audit.cjs` (Export test scenarios 1 through 12).
- **Explicit Restriction**: **NO modifications to `models/Student.js` or any database schema in Substep 5A.**

### Substep 5B: Backend Audit Logging Pipeline & Reliability
- **New Files**:
  1. `backend/models/AuditLog.js` (Audit log schema with hash chaining).
  2. `backend/models/AuditMetadata.js` (Singleton collection for atomic sequence and chain head tracking).
  3. `backend/utils/auditLogger.js` (Tiered audit dispatcher, transactional wrapper, outbox buffer).
  4. `backend/utils/verifyAuditChain.js` (Verification script for hash-chain continuity).
  5. `backend/controllers/auditLogController.js` (Admin query controller with filters, pagination, chain verification).
  6. `backend/routes/auditLogRoutes.js` (Router mounting `/api/audit-logs/*`).
- **Modified Files**:
  1. `backend/server.js` (Mount `/api/audit-logs` under `authMiddleware`).
  2. `backend/models/Student.js` (Add optional, indexed `userId` reference field with backward-compatible fallback).
  3. `backend/routes/authRoutes.js` (Emit audit log on login success/failure).
  4. `backend/controllers/periodAttendanceController.js` (Emit audit log on `saveBulkPeriodAttendance`).
  5. `backend/routes/studentRoutes.js` (Emit audit log on student mutations).
  6. `backend/controllers/academicController.js` (Emit audit log on academic master mutations).
  7. `backend/controllers/timetableController.js` (Emit audit log on timetable slot mutations).
- **Test File**:
  1. `backend/test_phase_2e_step5_export_audit.cjs` (Audit test scenarios 13 through 18).

### Substep 5C: Frontend Export & Admin Audit Console
- **New Files**:
  1. `frontend/src/pages/AuditLogs/AuditLogs.jsx` (Admin audit console UI).
  2. `frontend/src/pages/AuditLogs/AuditLogs.css` (Audit console styling).
- **Modified Files**:
  1. `frontend/src/pages/Reports/Reports.jsx` (Add "Export Attendance CSV" and "Export Defaulters CSV" buttons).
  2. `frontend/src/pages/Students/Students.jsx` (Add "Export Directory CSV" button for Admin).
  3. `frontend/src/App.jsx` (Register protected route `/audit-logs` for `admin`).
  4. `frontend/src/pages/Dashboard/Dashboard.jsx` (Add navigation card/link to Audit Logs for Admin).

### Substep 5D: Automated Regression Suite & Final Safety Audit
- **Files**:
  1. `backend/package.json` (Configure `"test:phase2e-step5"` script).
  2. Execution of complete 18-scenario Step 5 test suite.
  3. Individual execution of all 14 platform regression suites.
  4. Read-only live database audit verifying all 10 collections and the 4 orphan records.
  5. Authoring of `PHASE_2E_STEP_5_FINAL_AUDIT.md`.

---

## 7. Database Schema & Index Proposal

### 7.1 New Collection: `auditlogs`

```javascript
const mongoose = require("mongoose");

const auditLogSchema = new mongoose.Schema(
  {
    sequenceNumber: {
      type: Number,
      required: true,
      unique: true,
      index: true,
    },
    eventId: {
      type: String,
      required: true,
      unique: true,
      index: true,
    },
    actorId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      default: null,
      index: true,
    },
    actorEmail: {
      type: String,
      required: true,
      trim: true,
      lowercase: true,
      index: true,
    },
    actorRole: {
      type: String,
      required: true,
      enum: ["admin", "teacher", "student", "anonymous", "system"],
      index: true,
    },
    action: {
      type: String,
      required: true,
      trim: true,
      index: true,
    },
    targetResource: {
      type: String,
      required: true,
      trim: true,
      index: true,
    },
    targetId: {
      type: mongoose.Schema.Types.Mixed,
      default: null,
      index: true,
    },
    details: {
      type: mongoose.Schema.Types.Mixed,
      default: {},
    },
    ipAddress: {
      type: String,
      default: "unknown",
      trim: true,
    },
    userAgent: {
      type: String,
      default: "unknown",
      trim: true,
    },
    status: {
      type: String,
      enum: ["SUCCESS", "FAILURE", "DENIED"],
      default: "SUCCESS",
      index: true,
    },
    // Cryptographic Tamper-Detection
    prevHash: {
      type: String,
      required: true,
      default: "GENESIS_BLOCK_HASH",
    },
    hash: {
      type: String,
      required: true,
      index: true,
    },
  },
  {
    timestamps: { createdAt: true, updatedAt: false }, // Append-only
  }
);

// High-Performance Query Indexes
auditLogSchema.index({ createdAt: -1 });
auditLogSchema.index({ action: 1, createdAt: -1 });
auditLogSchema.index({ targetResource: 1, targetId: 1, createdAt: -1 });
auditLogSchema.index({ actorEmail: 1, createdAt: -1 });

const AuditLog = mongoose.model("AuditLog", auditLogSchema);
module.exports = AuditLog;
```

### 7.2 New Collection: `auditmetadata` (Singleton Chain Head Tracker)

```javascript
const mongoose = require("mongoose");

const auditMetadataSchema = new mongoose.Schema(
  {
    _id: { type: String, required: true, default: "AUDIT_CHAIN_HEAD" },
    lastSequence: { type: Number, default: 0 },
    headHash: { type: String, default: "GENESIS_BLOCK_HASH" },
  },
  { timestamps: true }
);

const AuditMetadata = mongoose.model("AuditMetadata", auditMetadataSchema);
module.exports = AuditMetadata;
```

---

## 8. Comprehensive Automated Test Plan (18 Scenarios)

The test suite `backend/test_phase_2e_step5_export_audit.cjs` will execute **18 automated scenarios** with before-versus-after isolation:

1. **Admin Full CSV Export Capability**:
   - Admin exports period-wise attendance, class summary, defaulters, and student directory. Verifies HTTP 200, valid `text/csv` headers, and UTF-8 BOM.
2. **Teacher Scoped CSV Export (`TeacherAssignment` Enforced)**:
   - Teacher Bhawna exports attendance for assigned CS101 in Sec A. Verifies rows match assigned roster.
3. **Teacher Authorization Realignment (`TimetableSlot` Rejection)**:
   - Sets up a timetable slot where Teacher Amit is scheduled but has NO active `TeacherAssignment`. Verifies export query returns `HTTP 403 Forbidden`.
4. **Teacher IDOR Lockout on Unassigned Class Export**:
   - Teacher Bhawna attempts to export an unassigned class Section. Verifies immediate `HTTP 403 Forbidden`.
5. **Student Export Isolation via `userId` & Fallback**:
   - Student Rahul Sharma exports `/api/export/my-attendance`. Verifies response contains only his personal attendance and zero records of peers.
6. **Student Ambiguity & Anti-Hijacking Protection**:
   - Simulates duplicate email candidate roster records; asserts resolution rejects ambiguous matches with `HTTP 409 Conflict`.
   - Simulates candidate linked to another `userId`; asserts resolution rejects with `HTTP 403 Forbidden`.
7. **Student Lockout from Administrative Exports**:
   - Student attempts to access `/api/export/attendance/summary` or `/api/export/students/directory`. Verifies `HTTP 403 Forbidden`.
8. **Unauthenticated Access Lockout**:
   - Requests without JWT to `/api/export/*` and `/api/audit-logs/*` return `HTTP 401 Unauthorized`.
9. **CSV Formula Injection Sanitization (CWE-1236)**:
   - Creates a temporary student record with name `=SUM(1,2)` and remarks `@alert()`.
   - Exports CSV and asserts cell values are escaped as `'=SUM(1,2)` and `'@alert()`.
10. **Negative Number Preservation in CSV**:
    - Exports numeric values like `-5` or `-12.50`. Asserts values remain clean numbers without prepended quotes (`-5` rather than `'-5'`).
11. **RFC 4180 Escaping & Unicode Verification**:
    - Tests fields with commas, double quotes (`John "Johnny" Doe`), newlines, and Unicode characters. Asserts valid RFC 4180 quote-doubling and CRLF line terminators.
12. **Streaming Cursor Execution for High Volume & Empty Handling**:
    - Generates 100 period records and verifies streaming cursor emits data progressively. Verifies empty filter returns HTTP 200 with headers and 0 data rows.
13. **Tier 1 Transactional Audit Logging**:
    - Verifies that when a critical operation (student deletion) is executed, failure of the audit write rolls back the transaction.
14. **Tier 2 Outbox Fallback Simulation**:
    - Simulates an unavailable MongoDB connection during attendance save; asserts event is safely appended to `audit_outbox.jsonl` with `0600` permissions and business transaction succeeds.
15. **Audit Event Generation on Core Actions**:
    - Asserts `AUTH_LOGIN_SUCCESS`, `ATTENDANCE_BULK_SAVE`, `STUDENT_CREATE`, and `EXPORT_ATTENDANCE_CSV` events are created with correct metadata.
16. **Audit Log Credential Redaction**:
    - Inspects audit logs from login and user creation; asserts password and token fields are completely absent from `details`.
17. **Admin-Only Audit Log Access & Immutability**:
    - Admin queries `GET /api/audit-logs` (HTTP 200). Teacher and Student receive `HTTP 403 Forbidden`. Attempts to `PUT` or `DELETE` return `HTTP 405 Method Not Allowed`.
18. **Cryptographic Hash Chain Concurrency & Tamper Detection**:
    - Simulates concurrent audit writes; asserts atomic sequence coordination prevents forks.
    - Validates `verifyAuditChain()` reports 100% valid links. Modifies a historical record and asserts verification detects the broken link.

---

## 9. Implementation Sequence Divided into Strict Substeps

```mermaid
flowchart TD
    subgraph Step5A["Substep 5A: Backend CSV Export Engine (Read-Only Identity)"]
        A1["Author backend/utils/csvHelper.js (RFC 4180, BOM, CWE-1236, Negatives)"] --> A2["Implement backend/controllers/exportController.js (Cursor Streaming)"]
        A2 --> A3["Mount backend/routes/exportRoutes.js in server.js"]
        A3 --> A4["Verify CSV Export Unit & TeacherAssignment Scoping Tests"]
    end

    subgraph Step5B["Substep 5B: Backend Audit Logging Pipeline & Models"]
        B1["Create backend/models/AuditLog.js & AuditMetadata.js with Hash Chaining"] --> B2["Add optional userId to backend/models/Student.js"]
        B2 --> B3["Author backend/utils/auditLogger.js (Tiered Transactions & Outbox)"]
        B3 --> B4["Hook Audit Logger into Auth, Academic, Timetable & Attendance"]
        B4 --> B5["Implement backend/controllers/auditLogController.js & verifyAuditChain.js"]
    end

    subgraph Step5C["Substep 5C: Frontend Export & Audit Console Integration"]
        C1["Add CSV Export Buttons to Reports.jsx & Students.jsx"] --> C2["Build frontend/src/pages/AuditLogs/AuditLogs.jsx (Filters, Badges, Chain Status)"]
        C2 --> C3["Register /audit-logs in App.jsx & Sidebar"]
        C3 --> C4["Frontend Lint & Production Build Verification"]
    end

    subgraph Step5D["Substep 5D: Automated Regression Suite & Final Safety Audit"]
        D1["Author & Execute test_phase_2e_step5_export_audit.cjs (18 Scenarios)"] --> D2["Run Full 14-Suite Regression Matrix"]
        D2 --> D3["Perform Live Database Read-Only Preservation Audit"]
        D3 --> D4["Compile Final Step 5 Audit Report"]
    end

    Step5A --> Step5B
    Step5B --> Step5C
    Step5C --> Step5D
```

---

## 10. Architectural Limitations & Unresolved Decisions

1. **MongoDB Replica Set Transaction Dependency**:
   - Multi-document transactions require MongoDB to run as a replica set. Live MongoDB Atlas clusters are replica sets by default, but local standalone test environments without replica sets will bypass transactions and fall back to sequential dual-writes.
2. **Local File Outbox Single-Instance Boundary**:
   - The file-based outbox buffer (`audit_outbox.jsonl`) is strictly bounded to a single Node.js process. In horizontally scaled or serverless architectures, a database-backed outbox (e.g. dedicated MongoDB collection `auditoutbox`, Redis queue, or Kafka) is mandatory to prevent file lock contention and duplicate replays.
3. **Database-Level Least Privilege Enforcement**:
   - Creating a restricted MongoDB Atlas database user with `insert`+`find` permissions on `auditlogs` requires administrative access to the MongoDB Atlas Cloud Console. This cannot be performed via application code and remains an operational hardening recommendation for production deployment.
4. **Student Automatic Linking Timeline**:
   - To maintain zero schema drift in Substep 5A, student self-export relies strictly on read-only identity resolution. Automatic foreign key linking is isolated to Substep 5B.

---

## 11. Safety & Compliance Confirmation

| Safety Item | Verification Status |
| :--- | :---: |
| **Was this planning activity strictly READ-ONLY?** | **YES (100% Read-Only)** |
| **Did any source files or packages change during planning?** | **NO (0 source files modified)** |
| **Did any MongoDB Atlas collections or records change?** | **NO (0 records created/modified)** |
| **Are the 4 previously identified orphan records preserved?** | **YES (All 4 IDs verified intact)** |
| **Has Phase 2E Step 5 implementation started?** | **NO (Implementation has NOT started)** |

> [!IMPORTANT]
> **Next Action:** Implementation is completely paused. We await your review and explicit approval of `PHASE_2E_STEP_5_IMPLEMENTATION_PLAN.md` before coding any Step 5 features.
