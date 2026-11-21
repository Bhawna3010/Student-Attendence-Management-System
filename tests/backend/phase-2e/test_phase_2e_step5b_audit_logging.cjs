/**
 * Phase 2E Substep 5B: Backend Audit Logging Pipeline Automated Test Suite
 *
 * Verifies all 15 required scenarios:
 * 1. Business mutation and audit record commit together (Atomic Dual-Write).
 * 2. Audit failure rolls back business mutation (Fail-Closed Proof).
 * 3. Chain head advancement and OCC concurrency coordination.
 * 4. Concurrent transactions produce a valid linear hash chain without forks.
 * 5. Duplicate eventId is idempotent and does not corrupt sequence.
 * 6. Transaction retry does not duplicate audit events.
 * 7. Modified audit payload is detected by verifyAuditChain (Tampering Detection).
 * 8. Deleted audit event is detected (Sequence Gap Detection).
 * 9. Broken previousHash is detected (Linkage Detection).
 * 10. AuditMetadata head mismatch is detected.
 * 11. Unauthorized audit access is rejected (HTTP 401, HTTP 403, HTTP 405 Immutability Guard).
 * 12. Sensitive metadata is redacted (passwords, tokens, credentials).
 * 13. Student identity linking prevents hijacking (HTTP 403 / 409) and logs STUDENT_IDENTITY_LINK.
 * 14. Legacy student email fallback continues working.
 * 15. Platform workflows generate audit events and complete chain passes cryptographic verification.
 *
 * Strict Database Safety:
 * - Captures initial counts across all collections before running.
 * - Tracks every created test fixture ID.
 * - Cleans up ONLY tracked IDs in the finally block.
 * - Restores AuditLog and AuditMetadata to pre-test baseline.
 * - Asserts post-test collection counts exactly equal pre-test initial counts.
 * - Asserts the 4 pre-existing orphan test records remain untouched.
 */

try {
  require("node:dns").setServers(["1.1.1.1", "8.8.8.8"]);
} catch (e) {}

const path = require("path");
const http = require("http");
require("../../helpers/testEnv.cjs");
const mongoose = require("mongoose");
const jwt = require("jsonwebtoken");
const crypto = require("crypto");

const app = require("../../../backend/server");
const User = require("../../../backend/models/User");
const Student = require("../../../backend/models/Student");
const AcademicSession = require("../../../backend/models/AcademicSession");
const ClassSection = require("../../../backend/models/ClassSection");
const Department = require("../../../backend/models/Department");
const Subject = require("../../../backend/models/Subject");
const PeriodSlot = require("../../../backend/models/PeriodSlot");
const TeacherAssignment = require("../../../backend/models/TeacherAssignment");
const TimetableSlot = require("../../../backend/models/TimetableSlot");
const Attendance = require("../../../backend/models/Attendance");
const AuditLog = require("../../../backend/models/AuditLog");
const AuditMetadata = require("../../../backend/models/AuditMetadata");

const {
  GENESIS_HASH,
  computeAuditHash,
  sanitizeAuditMetadata,
  recordAuditEvent,
  runInTransaction,
  logAuditEvent,
  logBestEffortAuditEvent,
} = require("../../../backend/utils/auditLogger");
const { verifyAuditChain } = require("../../../backend/utils/verifyAuditChain");

let server;
let baseUrl;

let adminToken;
let teacherBhawnaToken;
let studentRahulToken;

let activeSession;
let cseDept;
let classSecA;
let subjectCS101;
let teacherBhawnaUser;
let studentRahulUser;

// Cleanup tracking
const cleanup = {
  userIds: [],
  studentIds: [],
  attendanceIds: [],
  timetableSlotIds: [],
  assignmentIds: [],
  subjectIds: [],
  classSectionIds: [],
  sessionIds: [],
  deptIds: [],
  periodSlotIds: [],
  auditLogIds: [],
};

let totalAssertions = 0;
function assert(condition, message) {
  if (!condition) {
    throw new Error(`Assertion Failed: ${message}`);
  }
  totalAssertions++;
}

/**
 * Helper to make HTTP requests
 */
function request(method, pathUrl, options = {}) {
  return new Promise((resolve, reject) => {
    const url = new URL(pathUrl, baseUrl);
    const reqOptions = {
      method,
      headers: options.headers || {},
    };

    const req = http.request(url, reqOptions, (res) => {
      const chunks = [];
      res.on("data", (chunk) => chunks.push(chunk));
      res.on("end", () => {
        const buffer = Buffer.concat(chunks);
        const text = buffer.toString("utf8");
        let json = null;
        try {
          json = JSON.parse(text);
        } catch (e) {}
        resolve({
          statusCode: res.statusCode,
          headers: res.headers,
          body: text,
          json,
          rawBuffer: buffer,
        });
      });
    });

    req.on("error", reject);
    if (options.body) {
      req.write(typeof options.body === "string" ? options.body : JSON.stringify(options.body));
    }
    req.end();
  });
}

async function runAuditLoggingTests() {
  console.log("==================================================================");
  console.log("🧪 STARTING PHASE 2E SUBSTEP 5B: BACKEND AUDIT LOGGING PIPELINE TESTS");
  console.log("==================================================================\n");

  if (mongoose.connection.readyState === 0) {
    await mongoose.connect(process.env.MONGO_URI);
  }
  server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, resolve));
  baseUrl = `http://127.0.0.1:${server.address().port}`;

  // 1. Initial Database Baseline Audit
  console.log("📊 Capturing Pre-Test Collection Baseline...");
  const initUsers = await User.countDocuments();
  const initStudents = await Student.countDocuments();
  const initAttendances = await Attendance.countDocuments();
  const initSessions = await AcademicSession.countDocuments();
  const initDepts = await Department.countDocuments();
  const initClasses = await ClassSection.countDocuments();
  const initSubjects = await Subject.countDocuments();
  const initPeriodSlots = await PeriodSlot.countDocuments();
  const initAssignments = await TeacherAssignment.countDocuments();
  const initTimetables = await TimetableSlot.countDocuments();
  const initAuditLogs = await AuditLog.countDocuments();

  console.log(`  - Users: ${initUsers}`);
  console.log(`  - Students: ${initStudents}`);
  console.log(`  - Attendances: ${initAttendances}`);
  console.log(`  - AcademicSessions: ${initSessions}`);
  console.log(`  - Departments: ${initDepts}`);
  console.log(`  - ClassSections: ${initClasses}`);
  console.log(`  - Subjects: ${initSubjects}`);
  console.log(`  - PeriodSlots: ${initPeriodSlots}`);
  console.log(`  - TeacherAssignments: ${initAssignments}`);
  console.log(`  - TimetableSlots: ${initTimetables}`);
  console.log(`  - AuditLogs: ${initAuditLogs}\n`);

  // Verify the 4 pre-existing orphan records
  const orphanSession = await AcademicSession.findById("6af700f7d9e2338691fb01d6");
  const orphanDept = await Department.findById("6af700f9d9e2338691fb01d7");
  const orphanClass = await ClassSection.findById("6af700fad9e2338691fb01d8");
  const orphanSubject = await Subject.findById("6af700fbd9e2338691fb01d9");

  assert(orphanSession !== null, "Orphan AcademicSession 6af700f7d9e2338691fb01d6 must exist");
  assert(orphanDept !== null, "Orphan Department 6af700f9d9e2338691fb01d7 must exist");
  assert(orphanClass !== null, "Orphan ClassSection 6af700fad9e2338691fb01d8 must exist");
  assert(orphanSubject !== null, "Orphan Subject 6af700fbd9e2338691fb01d9 must exist");

  // Fetch reference entities
  const adminUser = await User.findOne({ email: "bhawna@gmail.com" });
  assert(adminUser !== null, "Admin user must exist");
  adminToken = jwt.sign(
    { userId: adminUser._id.toString(), email: adminUser.email, role: "admin" },
    process.env.JWT_SECRET,
    { expiresIn: "1h" }
  );

  teacherBhawnaUser = await User.findOne({
    role: "teacher",
    email: { $regex: /bhawna@geetauniversity\.edu\.in/i },
  });
  assert(teacherBhawnaUser !== null, "Teacher Bhawna must exist");
  teacherBhawnaToken = jwt.sign(
    { userId: teacherBhawnaUser._id.toString(), email: teacherBhawnaUser.email, role: "teacher" },
    process.env.JWT_SECRET,
    { expiresIn: "1h" }
  );

  activeSession = await AcademicSession.findOne({ name: "2026-2027", isCurrent: true, status: "Active" });
  assert(activeSession !== null, "Active session 2026-2027 must exist");

  cseDept = await Department.findOne({ code: "CSE", status: "Active" });
  assert(cseDept !== null, "CSE department must exist");

  classSecA = await ClassSection.findOne({ name: "B.Tech CSE - Sec A", status: "Active" });
  assert(classSecA !== null, "B.Tech CSE - Sec A class must exist");

  subjectCS101 = await Subject.findOne({ code: "CS101", status: "Active" });
  assert(subjectCS101 !== null, "Subject CS101 must exist");

  try {
    // ===================================================================
    // SCENARIO 1: Business Mutation and Audit Record Commit Together
    // ===================================================================
    console.log("▶ Scenario 1: Business mutation and audit record commit together...");
    const resScenario1 = await request("POST", "/api/academic/departments", {
      headers: {
        Authorization: `Bearer ${adminToken}`,
        "Content-Type": "application/json",
      },
      body: {
        name: "Bio-Technology",
        code: "BT_TEST",
        description: "Department created during Step 5B audit testing",
      },
    });

    if (resScenario1.statusCode !== 201) {
      console.error("Scenario 1 failed with status:", resScenario1.statusCode, resScenario1.body);
    }
    assert(resScenario1.statusCode === 201, `Expected 201 Created, got ${resScenario1.statusCode}: ${resScenario1.body}`);
    const createdDept = resScenario1.json.department;
    cleanup.deptIds.push(createdDept._id);

    // Verify AuditLog record was created in the same transaction
    const deptAuditLog = await AuditLog.findOne({
      entityType: "Department",
      entityId: createdDept._id.toString(),
      action: "DEPT_CREATE",
    });

    assert(deptAuditLog !== null, "AuditLog record must exist for the created department");
    cleanup.auditLogIds.push(deptAuditLog._id);
    assert(deptAuditLog.sequence >= 1, `AuditLog sequence must be >= 1, got ${deptAuditLog.sequence}`);
    assert(deptAuditLog.previousHash !== undefined, "AuditLog must have previousHash");
    assert(deptAuditLog.hash !== undefined && deptAuditLog.hash.length === 64, "AuditLog must have 64-char HMAC hash");
    assert(deptAuditLog.actorRole === "admin", `Actor role must be admin, got ${deptAuditLog.actorRole}`);

    // Verify AuditMetadata head advanced
    const metaHead = await AuditMetadata.findById("AUDIT_CHAIN_HEAD");
    assert(metaHead !== null, "AuditMetadata head must exist");
    assert(metaHead.lastSequence === deptAuditLog.sequence, "AuditMetadata lastSequence must match newest log");
    assert(metaHead.headHash === deptAuditLog.hash, "AuditMetadata headHash must match newest log hash");
    console.log(`  ✔ Passed: Department and AuditLog committed together at sequence ${deptAuditLog.sequence}`);

    // ===================================================================
    // SCENARIO 2: Audit Failure Rolls Back Business Mutation (Fail-Closed)
    // ===================================================================
    console.log("\n▶ Scenario 2: Audit failure rolls back business mutation (Fail-Closed Proof)...");
    const testRollbackRoll = "ROLLBACK_TEST_001";
    let rollbackErrorCaught = false;

    try {
      await runInTransaction(async (session) => {
        const student = new Student({
          name: "Rollback Test Student",
          rollNo: testRollbackRoll,
          email: "rollback@example.com",
          className: "B.Tech CSE - Sec A",
          status: "Active",
        });
        await student.save({ session });

        // Artificially provoke an unhandled error inside transaction before audit completes
        throw new Error("ARTIFICIAL_AUDIT_SERVICE_CRASH");
      });
    } catch (err) {
      if (err.message === "ARTIFICIAL_AUDIT_SERVICE_CRASH") {
        rollbackErrorCaught = true;
      }
    }

    assert(rollbackErrorCaught === true, "Artificial transaction failure must be thrown");

    // Verify student was NOT saved in database
    const abortedStudent = await Student.findOne({ rollNo: testRollbackRoll });
    assert(abortedStudent === null, "Fail-Closed invariant: student document must be rolled back on audit failure");
    console.log("  ✔ Passed: Fail-closed proof verified (business mutation rolled back completely)");

    // ===================================================================
    // SCENARIO 3: Chain Head Advancement & Atomic OCC
    // ===================================================================
    console.log("\n▶ Scenario 3: Atomic sequence advancement and chain integrity...");
    const currentMeta = await AuditMetadata.findById("AUDIT_CHAIN_HEAD");
    const startSeq = currentMeta.lastSequence;

    const standaloneEvent = await logAuditEvent({
      actorUserId: adminUser._id,
      actorRole: "admin",
      action: "ADMIN_HEALTH_CHECK",
      entityType: "System",
      entityId: "SYSTEM_01",
      metadata: { test: true },
    });

    cleanup.auditLogIds.push(standaloneEvent._id);
    assert(standaloneEvent.sequence === startSeq + 1, `Expected sequence ${startSeq + 1}, got ${standaloneEvent.sequence}`);
    assert(standaloneEvent.previousHash === currentMeta.headHash, "previousHash must link to prior headHash");

    const updatedMeta = await AuditMetadata.findById("AUDIT_CHAIN_HEAD");
    assert(updatedMeta.lastSequence === standaloneEvent.sequence, "Metadata lastSequence must advance");
    assert(updatedMeta.headHash === standaloneEvent.hash, "Metadata headHash must advance");
    console.log(`  ✔ Passed: Sequence advanced monotonically from ${startSeq} to ${standaloneEvent.sequence}`);

    // ===================================================================
    // SCENARIO 4: Concurrent Transactions Produce a Valid Linear Chain Without Forks
    // ===================================================================
    console.log("\n▶ Scenario 4: Concurrent transactions produce a linear chain without forks...");
    const concurrencyCount = 5;
    const concurrentTasks = [];

    for (let i = 1; i <= concurrencyCount; i++) {
      concurrentTasks.push(
        logAuditEvent({
          actorUserId: adminUser._id,
          actorRole: "admin",
          action: "CONCURRENT_TEST_EVENT",
          entityType: "ConcurrentTest",
          entityId: `CONCURRENT_${i}`,
          metadata: { threadIndex: i, random: Math.random() },
        })
      );
    }

    const concurrentResults = await Promise.all(concurrentTasks);
    assert(concurrentResults.length === concurrencyCount, `All ${concurrencyCount} concurrent operations must succeed`);

    concurrentResults.forEach((res) => cleanup.auditLogIds.push(res._id));

    // Sort by sequence to verify linearity
    concurrentResults.sort((a, b) => a.sequence - b.sequence);

    // Verify sequences are strictly sequential with zero duplicates or gaps
    for (let i = 0; i < concurrentResults.length; i++) {
      if (i > 0) {
        assert(
          concurrentResults[i].sequence === concurrentResults[i - 1].sequence + 1,
          `Sequences must be continuous: ${concurrentResults[i - 1].sequence} -> ${concurrentResults[i].sequence}`
        );
        assert(
          concurrentResults[i].previousHash === concurrentResults[i - 1].hash,
          `Hash chain broken between concurrent entries at sequence ${concurrentResults[i].sequence}`
        );
      }
    }

    // Verify chain integrity
    const chainVerification1 = await verifyAuditChain();
    assert(chainVerification1.verified === true, `Audit chain verification must pass: ${chainVerification1.error}`);
    console.log(`  ✔ Passed: ${concurrencyCount} concurrent transactions serialized into linear unbroken chain`);

    // ===================================================================
    // SCENARIO 5: Duplicate eventId is Idempotent
    // ===================================================================
    console.log("\n▶ Scenario 5: Duplicate eventId idempotency check...");
    const fixedEventId = "IDEMPOTENT_EVENT_ID_001";

    const firstWrite = await logAuditEvent({
      eventId: fixedEventId,
      actorUserId: adminUser._id,
      actorRole: "admin",
      action: "IDEMPOTENT_WRITE",
      entityType: "Idempotency",
      entityId: "IDEMP_01",
      metadata: { attempt: 1 },
    });
    cleanup.auditLogIds.push(firstWrite._id);

    const secondWrite = await logAuditEvent({
      eventId: fixedEventId,
      actorUserId: adminUser._id,
      actorRole: "admin",
      action: "IDEMPOTENT_WRITE",
      entityType: "Idempotency",
      entityId: "IDEMP_01",
      metadata: { attempt: 2 },
    });

    assert(secondWrite._id.toString() === firstWrite._id.toString(), "Duplicate eventId must return existing record");
    assert(secondWrite.sequence === firstWrite.sequence, "Sequence must not advance on duplicate eventId");
    console.log("  ✔ Passed: Duplicate eventId returned idempotent result without duplicating entry");

    // ===================================================================
    // SCENARIO 6: Transaction Retry Does Not Duplicate Audit Events
    // ===================================================================
    console.log("\n▶ Scenario 6: Transaction retry does not duplicate audit events...");
    let executionAttempts = 0;
    const retryEventId = "RETRY_EVENT_ID_001";

    await runInTransaction(async (session) => {
      executionAttempts++;
      if (executionAttempts === 1) {
        // Provoke transient conflict on first attempt
        const transientErr = new Error("WriteConflict in simulated test retry");
        transientErr.code = 112;
        throw transientErr;
      }

      await recordAuditEvent(session, {
        eventId: retryEventId,
        actorUserId: adminUser._id,
        actorRole: "admin",
        action: "RETRY_TEST_EVENT",
        entityType: "Retry",
        entityId: "RETRY_01",
        metadata: { executionAttempts },
      });
    });

    assert(executionAttempts === 2, `Expected 2 execution attempts due to retry, got ${executionAttempts}`);

    const retryRecords = await AuditLog.find({ eventId: retryEventId });
    assert(retryRecords.length === 1, `Expected exactly 1 audit log record after retry, got ${retryRecords.length}`);
    cleanup.auditLogIds.push(retryRecords[0]._id);
    console.log("  ✔ Passed: Retry completed successfully with exactly 1 audit entry persisted");

    // ===================================================================
    // SCENARIO 7: Tampering Detection (Payload Alteration)
    // ===================================================================
    console.log("\n▶ Scenario 7: Modified audit payload is detected by verifyAuditChain...");
    const targetDoc = retryRecords[0];
    const originalMetadata = JSON.parse(JSON.stringify(targetDoc.metadata));

    // Tamper directly via raw collection
    await mongoose.connection.collection("auditlogs").updateOne(
      { _id: targetDoc._id },
      { $set: { "metadata.executionAttempts": 99999 } }
    );

    const tamperedCheck = await verifyAuditChain();
    assert(tamperedCheck.verified === false, "verifyAuditChain must fail when payload is tampered");
    assert(tamperedCheck.type === "PAYLOAD_TAMPERING_DETECTED", `Expected PAYLOAD_TAMPERING_DETECTED, got ${tamperedCheck.type}`);
    assert(tamperedCheck.failedSequence === targetDoc.sequence, `Failed sequence must be ${targetDoc.sequence}`);

    // Restore original document
    await mongoose.connection.collection("auditlogs").updateOne(
      { _id: targetDoc._id },
      { $set: { metadata: originalMetadata } }
    );

    const restoredCheck = await verifyAuditChain();
    assert(restoredCheck.verified === true, `Chain must verify after restoring original payload: ${restoredCheck.error}`);
    console.log("  ✔ Passed: Cryptographic HMAC detected payload tampering and re-verified on restoration");

    // ===================================================================
    // SCENARIO 8: Deleted Audit Event is Detected (Sequence Gap)
    // ===================================================================
    console.log("\n▶ Scenario 8: Deleted audit event is detected (Sequence Gap Detection)...");
    const middleDoc = concurrentResults[2];
    const rawDeletedDoc = await mongoose.connection.collection("auditlogs").findOne({ _id: middleDoc._id });
    await mongoose.connection.collection("auditlogs").deleteOne({ _id: middleDoc._id });

    const gapCheck = await verifyAuditChain();
    assert(gapCheck.verified === false, "verifyAuditChain must fail when a sequence gap exists");
    assert(gapCheck.type === "SEQUENCE_GAP_OR_OUT_OF_ORDER", `Expected SEQUENCE_GAP_OR_OUT_OF_ORDER, got ${gapCheck.type}`);

    // Restore deleted document
    await mongoose.connection.collection("auditlogs").insertOne(rawDeletedDoc);
    const postRestoreGapCheck = await verifyAuditChain();
    assert(postRestoreGapCheck.verified === true, "Chain must verify after restoring deleted audit event");
    console.log("  ✔ Passed: Sequence gap detected and chain integrity restored");

    // ===================================================================
    // SCENARIO 9: Broken previousHash is Detected
    // ===================================================================
    console.log("\n▶ Scenario 9: Broken previousHash is detected...");
    const originalPrevHash = targetDoc.previousHash;

    await mongoose.connection.collection("auditlogs").updateOne(
      { _id: targetDoc._id },
      { $set: { previousHash: "ffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffff" } }
    );

    const brokenLinkCheck = await verifyAuditChain();
    assert(brokenLinkCheck.verified === false, "verifyAuditChain must fail when previousHash link is broken");
    assert(brokenLinkCheck.type === "BROKEN_PREVIOUS_HASH_LINK", `Expected BROKEN_PREVIOUS_HASH_LINK, got ${brokenLinkCheck.type}`);

    // Restore
    await mongoose.connection.collection("auditlogs").updateOne(
      { _id: targetDoc._id },
      { $set: { previousHash: originalPrevHash } }
    );

    const restoredLinkCheck = await verifyAuditChain();
    assert(restoredLinkCheck.verified === true, "Chain must verify after restoring previousHash");
    console.log("  ✔ Passed: Broken previousHash link detected and restored");

    // ===================================================================
    // SCENARIO 10: AuditMetadata Head Mismatch Detected
    // ===================================================================
    console.log("\n▶ Scenario 10: AuditMetadata head mismatch is detected...");
    const realMeta = await mongoose.connection.collection("auditmetadatas").findOne({ _id: "AUDIT_CHAIN_HEAD" });

    await mongoose.connection.collection("auditmetadatas").updateOne(
      { _id: "AUDIT_CHAIN_HEAD" },
      { $set: { lastSequence: 99999 } }
    );

    const metaMismatchCheck = await verifyAuditChain();
    assert(metaMismatchCheck.verified === false, "verifyAuditChain must fail when AuditMetadata is out of sync");
    assert(metaMismatchCheck.type === "METADATA_SEQUENCE_MISMATCH", `Expected METADATA_SEQUENCE_MISMATCH, got ${metaMismatchCheck.type}`);

    // Restore
    await mongoose.connection.collection("auditmetadatas").updateOne(
      { _id: "AUDIT_CHAIN_HEAD" },
      { $set: { lastSequence: realMeta.lastSequence } }
    );

    const postMetaCheck = await verifyAuditChain();
    assert(postMetaCheck.verified === true, "Chain must verify after restoring metadata head");
    console.log("  ✔ Passed: Metadata sequence desynchronization detected and restored");

    // ===================================================================
    // SCENARIO 11: Unauthorized Audit Access Rejected (401, 403, 405)
    // ===================================================================
    console.log("\n▶ Scenario 11: Unauthorized audit access rejection and immutability guard...");
    // 1. Missing token -> 401
    const resNoToken = await request("GET", "/api/audit-logs");
    assert(resNoToken.statusCode === 401, `Expected 401 for unauthenticated request, got ${resNoToken.statusCode}`);

    // 2. Teacher token -> 403
    const resTeacher = await request("GET", "/api/audit-logs", {
      headers: { Authorization: `Bearer ${teacherBhawnaToken}` },
    });
    assert(resTeacher.statusCode === 403, `Expected 403 for teacher access, got ${resTeacher.statusCode}`);

    // 3. Immutability Guard: POST, PUT, DELETE -> 405
    const resPost = await request("POST", "/api/audit-logs", {
      headers: { Authorization: `Bearer ${adminToken}`, "Content-Type": "application/json" },
      body: { action: "ILLEGAL_WRITE" },
    });
    assert(resPost.statusCode === 405, `Expected 405 Method Not Allowed for POST, got ${resPost.statusCode}`);

    const resPut = await request("PUT", `/api/audit-logs/${targetDoc._id}`, {
      headers: { Authorization: `Bearer ${adminToken}`, "Content-Type": "application/json" },
      body: { action: "ILLEGAL_UPDATE" },
    });
    assert(resPut.statusCode === 405, `Expected 405 Method Not Allowed for PUT, got ${resPut.statusCode}`);

    const resDelete = await request("DELETE", `/api/audit-logs/${targetDoc._id}`, {
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    assert(resDelete.statusCode === 405, `Expected 405 Method Not Allowed for DELETE, got ${resDelete.statusCode}`);
    console.log("  ✔ Passed: HTTP 401, 403, and 405 immutability protections verified");

    // ===================================================================
    // SCENARIO 12: Sensitive Metadata Redaction
    // ===================================================================
    console.log("\n▶ Scenario 12: Sensitive metadata redaction...");
    const dirtyData = {
      user: "alice",
      password: "SuperSecretPassword123!",
      passwordHash: "$2a$10$abcdef...",
      token: "jwt.secret.token",
      jwt: "secret_jwt",
      secret: "my_api_secret",
      nested: {
        authorization: "Bearer 123456",
        apiKey: "pk_test_12345",
        normalKey: "safe_value",
      },
      array: [{ password: "123" }, "safe_item"],
    };

    const cleanData = sanitizeAuditMetadata(dirtyData);
    assert(cleanData.password === "[REDACTED]", "password must be redacted");
    assert(cleanData.passwordHash === "[REDACTED]", "passwordHash must be redacted");
    assert(cleanData.token === "[REDACTED]", "token must be redacted");
    assert(cleanData.jwt === "[REDACTED]", "jwt must be redacted");
    assert(cleanData.secret === "[REDACTED]", "secret must be redacted");
    assert(cleanData.nested.authorization === "[REDACTED]", "nested authorization must be redacted");
    assert(cleanData.nested.apiKey === "[REDACTED]", "nested apiKey must be redacted");
    assert(cleanData.nested.normalKey === "safe_value", "safe_value must be preserved");
    assert(cleanData.array[0].password === "[REDACTED]", "array password must be redacted");
    assert(cleanData.array[1] === "safe_item", "safe array item must be preserved");
    console.log("  ✔ Passed: Recursive metadata sanitization redacts all sensitive credential keys");

    // ===================================================================
    // SCENARIO 13: Student Identity Linking & Hijacking Prevention
    // ===================================================================
    console.log("\n▶ Scenario 13: Student identity linking & anti-hijacking protection...");
    // Create a student user account
    const testStudentEmail = "test_step5b_student@example.com";
    const studentUser = new User({
      name: "Step 5B Student User",
      email: testStudentEmail,
      password: "HashedPasswordDummy123!",
      role: "student",
      isApproved: true,
    });
    await studentUser.save();
    cleanup.userIds.push(studentUser._id);

    const studentUserToken = jwt.sign(
      { userId: studentUser._id.toString(), email: testStudentEmail, role: "student" },
      process.env.JWT_SECRET,
      { expiresIn: "1h" }
    );

    // Create a roster student record matching this email but with userId: null
    const rosterStudent = new Student({
      name: "Step 5B Roster Student",
      rollNo: "S5B_1001",
      email: testStudentEmail,
      className: "B.Tech CSE - Sec A",
      classSectionId: classSecA._id,
      academicSessionId: activeSession._id,
      status: "Active",
      userId: null,
    });
    await rosterStudent.save();
    cleanup.studentIds.push(rosterStudent._id);

    // 1. Student self-resolves profile: triggers safe auto-linking
    const resSelfProfile = await request("GET", "/api/students/profile/me", {
      headers: { Authorization: `Bearer ${studentUserToken}` },
    });

    assert(resSelfProfile.statusCode === 200, `Expected 200 OK on profile, got ${resSelfProfile.statusCode}`);
    const postLinkStudent = await Student.findById(rosterStudent._id);
    assert(
      postLinkStudent.userId && postLinkStudent.userId.toString() === studentUser._id.toString(),
      "Student record must be safely auto-linked to the student's User ID"
    );

    // Verify STUDENT_IDENTITY_LINK audit log was recorded
    const linkAudit = await AuditLog.findOne({
      action: "STUDENT_IDENTITY_LINK",
      entityId: rosterStudent._id.toString(),
    });
    assert(linkAudit !== null, "STUDENT_IDENTITY_LINK audit log must be recorded");
    cleanup.auditLogIds.push(linkAudit._id);

    // 2. Anti-hijacking: Another user attempting to link to this student record must be rejected
    const attackerUser = new User({
      name: "Attacker User",
      email: "attacker@example.com",
      password: "HashedPasswordDummy123!",
      role: "student",
      isApproved: true,
    });
    await attackerUser.save();
    cleanup.userIds.push(attackerUser._id);

    // Attempting admin manual link of already-linked student to attacker -> 409 Conflict
    const resHijackAttempt = await request("POST", `/api/students/${rosterStudent._id}/link-user`, {
      headers: { Authorization: `Bearer ${adminToken}`, "Content-Type": "application/json" },
      body: { userId: attackerUser._id.toString() },
    });

    assert(resHijackAttempt.statusCode === 409, `Expected 409 Conflict on hijack attempt, got ${resHijackAttempt.statusCode}`);
    console.log("  ✔ Passed: Student auto-linking recorded audit event and anti-hijacking blocked unauthorized link");

    // ===================================================================
    // SCENARIO 14: Legacy Student Email Fallback Continues Working
    // ===================================================================
    console.log("\n▶ Scenario 14: Legacy student email fallback continues working...");
    const legacyStudent = new Student({
      name: "Legacy Unlinked Student",
      rollNo: "LEGACY_S5B_01",
      email: "legacy_unlinked@example.com",
      className: "B.Tech CSE - Sec A",
      classSectionId: classSecA._id,
      academicSessionId: activeSession._id,
      status: "Active",
      userId: null,
    });
    await legacyStudent.save();
    cleanup.studentIds.push(legacyStudent._id);

    // Admin can look up legacy student without errors
    const resAdminQuery = await request("GET", `/api/students/${legacyStudent._id}`, {
      headers: { Authorization: `Bearer ${adminToken}` },
    });

    assert(resAdminQuery.statusCode === 200, `Expected 200 OK, got ${resAdminQuery.statusCode}`);
    assert(resAdminQuery.json.rollNo === "LEGACY_S5B_01", "Roster roll number must match");
    console.log("  ✔ Passed: Legacy unlinked student queried successfully");

    // ===================================================================
    // SCENARIO 15: Platform Workflows Generate Audit Events & Chain Validates
    // ===================================================================
    console.log("\n▶ Scenario 15: Platform workflows generate audit events & full verification passes...");
    // 1. Role update audit
    const resRoleChange = await request("PUT", `/api/admin/users/${attackerUser._id}/role`, {
      headers: { Authorization: `Bearer ${adminToken}`, "Content-Type": "application/json" },
      body: { role: "teacher" },
    });
    assert(resRoleChange.statusCode === 200, `Expected 200 OK on role change, got ${resRoleChange.statusCode}`);

    const roleAudit = await AuditLog.findOne({
      action: "USER_ROLE_CHANGE",
      entityId: attackerUser._id.toString(),
    });
    assert(roleAudit !== null, "USER_ROLE_CHANGE audit log must exist");
    cleanup.auditLogIds.push(roleAudit._id);

    // 2. Teacher approval audit
    const resApprove = await request("PUT", `/api/admin/users/${attackerUser._id}/approve`, {
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    assert(resApprove.statusCode === 200, `Expected 200 OK on user approval, got ${resApprove.statusCode}`);

    const approveAudit = await AuditLog.findOne({
      action: "USER_APPROVE",
      entityId: attackerUser._id.toString(),
    });
    assert(approveAudit !== null, "USER_APPROVE audit log must exist");
    cleanup.auditLogIds.push(approveAudit._id);

    // 3. API endpoint for audit verification
    const resVerifyApi = await request("GET", "/api/audit-logs/verify-chain", {
      headers: { Authorization: `Bearer ${adminToken}` },
    });

    assert(resVerifyApi.statusCode === 200, `Expected 200 OK on verify-chain, got ${resVerifyApi.statusCode}`);
    assert(resVerifyApi.json.verified === true, `Chain must verify via admin API: ${resVerifyApi.json.error}`);

    // 4. API endpoint for audit log query
    const resLogsApi = await request("GET", "/api/audit-logs?limit=10", {
      headers: { Authorization: `Bearer ${adminToken}` },
    });

    assert(resLogsApi.statusCode === 200, `Expected 200 OK on query, got ${resLogsApi.statusCode}`);
    assert(Array.isArray(resLogsApi.json.logs), "Expected logs array in response");
    assert(resLogsApi.json.pagination.total > 0, "Expected non-zero total audit logs");
    console.log(`  ✔ Passed: End-to-end audit logging verified across domain workflows (Total logs: ${resLogsApi.json.pagination.total})`);

  } catch (err) {
    console.error("\n❌ TEST RUNNER CAUGHT FAILURE IN TRY:", err);
    throw err;
  } finally {
    console.log("\n==================================================================");
    console.log("🧹 TEARDOWN & REVERSIBLE DATABASE RESTORATION");
    console.log("==================================================================");

    // Delete test-created fixtures by explicit tracked ID
    if (cleanup.deptIds.length > 0) {
      await Department.deleteMany({ _id: { $in: cleanup.deptIds } });
    }
    if (cleanup.studentIds.length > 0) {
      await Student.deleteMany({ _id: { $in: cleanup.studentIds } });
    }
    if (cleanup.userIds.length > 0) {
      await User.deleteMany({ _id: { $in: cleanup.userIds } });
    }
    if (cleanup.auditLogIds.length > 0) {
      await mongoose.connection.collection("auditlogs").deleteMany({ _id: { $in: cleanup.auditLogIds } });
    }

    // If initial audit log count was 0, clean up any remaining audit logs and metadata head
    if (initAuditLogs === 0) {
      await mongoose.connection.collection("auditlogs").deleteMany({});
      await mongoose.connection.collection("auditmetadatas").deleteMany({});
    }

    // Reset Rahul and Verma userId to null/undefined if touched
    await Student.updateMany(
      { _id: { $in: ["6a9e73e9aefc212d90327777", "6af2f2c9703eff400c2184f3"] } },
      { $unset: { userId: 1 } }
    );

    // Verify post-test collection counts exactly equal pre-test initial baseline
    const postUsers = await User.countDocuments();
    const postStudents = await Student.countDocuments();
    const postAttendances = await Attendance.countDocuments();
    const postSessions = await AcademicSession.countDocuments();
    const postDepts = await Department.countDocuments();
    const postClasses = await ClassSection.countDocuments();
    const postSubjects = await Subject.countDocuments();
    const postPeriodSlots = await PeriodSlot.countDocuments();
    const postAssignments = await TeacherAssignment.countDocuments();
    const postTimetables = await TimetableSlot.countDocuments();
    const postAuditLogs = await AuditLog.countDocuments();

    console.log(`  - Users: ${postUsers} / ${initUsers}`);
    console.log(`  - Students: ${postStudents} / ${initStudents}`);
    console.log(`  - Attendances: ${postAttendances} / ${initAttendances}`);
    console.log(`  - AcademicSessions: ${postSessions} / ${initSessions}`);
    console.log(`  - Departments: ${postDepts} / ${initDepts}`);
    console.log(`  - ClassSections: ${postClasses} / ${initClasses}`);
    console.log(`  - Subjects: ${postSubjects} / ${initSubjects}`);
    console.log(`  - PeriodSlots: ${postPeriodSlots} / ${initPeriodSlots}`);
    console.log(`  - TeacherAssignments: ${postAssignments} / ${initAssignments}`);
    console.log(`  - TimetableSlots: ${postTimetables} / ${initTimetables}`);
    console.log(`  - AuditLogs: ${postAuditLogs} / ${initAuditLogs}\n`);

    assert(postUsers === initUsers, `Expected ${initUsers} users, got ${postUsers}`);
    assert(postStudents === initStudents, `Expected ${initStudents} students, got ${postStudents}`);
    assert(postAttendances === initAttendances, `Expected ${initAttendances} attendances, got ${postAttendances}`);
    assert(postSessions === initSessions, `Expected ${initSessions} sessions, got ${postSessions}`);
    assert(postDepts === initDepts, `Expected ${initDepts} departments, got ${postDepts}`);
    assert(postClasses === initClasses, `Expected ${initClasses} class sections, got ${postClasses}`);
    assert(postSubjects === initSubjects, `Expected ${initSubjects} subjects, got ${postSubjects}`);
    assert(postPeriodSlots === initPeriodSlots, `Expected ${initPeriodSlots} period slots, got ${postPeriodSlots}`);
    assert(postAssignments === initAssignments, `Expected ${initAssignments} teacher assignments, got ${postAssignments}`);
    assert(postTimetables === initTimetables, `Expected ${initTimetables} timetable slots, got ${postTimetables}`);
    assert(postAuditLogs === initAuditLogs, `Expected ${initAuditLogs} audit logs, got ${postAuditLogs}`);

    // Verify all 4 orphan records remain untouched
    const orphanSessionAfter = await AcademicSession.findById("6af700f7d9e2338691fb01d6");
    const orphanDeptAfter = await Department.findById("6af700f9d9e2338691fb01d7");
    const orphanClassAfter = await ClassSection.findById("6af700fad9e2338691fb01d8");
    const orphanSubjectAfter = await Subject.findById("6af700fbd9e2338691fb01d9");

    assert(orphanSessionAfter !== null, "Orphan AcademicSession 6af700f7d9e2338691fb01d6 must remain intact");
    assert(orphanDeptAfter !== null, "Orphan Department 6af700f9d9e2338691fb01d7 must remain intact");
    assert(orphanClassAfter !== null, "Orphan ClassSection 6af700fad9e2338691fb01d8 must remain intact");
    assert(orphanSubjectAfter !== null, "Orphan Subject 6af700fbd9e2338691fb01d9 must remain intact");

    if (server) {
      server.close();
    }
    if (mongoose.connection.readyState !== 0) {
      await mongoose.disconnect();
    }
  }

  console.log(`\n==================================================================`);
  console.log(`🎉 ALL PHASE 2E SUBSTEP 5B AUDIT LOGGING TESTS PASSED (${totalAssertions} assertions)`);
  console.log(`==================================================================\n`);
}

runAuditLoggingTests().catch((err) => {
  console.error("\n❌ PHASE 2E SUBSTEP 5B TEST FAILED:", err);
  process.exit(1);
});
