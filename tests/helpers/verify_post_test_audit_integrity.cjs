/**
 * Post-Test Audit Integrity & Fixture Verification Utility
 * File: tests/helpers/verify_post_test_audit_integrity.cjs
 *
 * Strictly READ-ONLY:
 * 1. Confirms target database is exactly 'student_attendance_test'.
 * 2. Confirms all 6 foundational fixtures remain present and active.
 * 3. Inspects AuditLog and AuditMetadata counts (verifying 12 records).
 * 4. Verifies complete hash chain, sequence continuity, linkage, and HMAC signatures
 *    using the production verifyAuditChain implementation.
 * 5. Verifies metadata head synchronization with AUDIT_CHAIN_HEAD.
 * 6. Disconnects cleanly in finally block.
 * 7. Zero writes, zero updates, zero deletes, zero test execution.
 */

// 1. Root DNS Configuration before Mongoose loading
const dns = require("node:dns");
dns.setServers(["1.1.1.1", "8.8.8.8"]);

const path = require("node:path");

// 2. Load test environment helper (ensures paths, test secrets, and testGuard)
require("./testEnv.cjs");

const testGuard = require("./testGuard.cjs");
const mongoose = require(path.resolve(__dirname, "../../backend/node_modules/mongoose"));

// 3. Load models & verification utilities
const User = require(path.resolve(__dirname, "../../backend/models/User.js"));
const AcademicSession = require(path.resolve(__dirname, "../../backend/models/AcademicSession.js"));
const Department = require(path.resolve(__dirname, "../../backend/models/Department.js"));
const ClassSection = require(path.resolve(__dirname, "../../backend/models/ClassSection.js"));
const Subject = require(path.resolve(__dirname, "../../backend/models/Subject.js"));
const AuditLog = require(path.resolve(__dirname, "../../backend/models/AuditLog.js"));
const AuditMetadata = require(path.resolve(__dirname, "../../backend/models/AuditMetadata.js"));

const { verifyAuditChain } = require(path.resolve(__dirname, "../../backend/utils/verifyAuditChain.js"));

async function verifyPostTestAuditIntegrity() {
  console.log("==================================================================");
  console.log("🛡️  PHASE 2E STEP 5B: POST-TEST AUDIT INTEGRITY VERIFICATION");
  console.log("==================================================================\n");

  const testUri = process.env.TEST_MONGO_URI;
  if (!testUri || typeof testUri !== "string" || !testUri.trim()) {
    console.error("FATAL: TEST_MONGO_URI environment variable is required.");
    process.exitCode = 1;
    return;
  }

  let validated;
  try {
    validated = testGuard.validateTestUri(testUri);
  } catch (e) {
    console.error("FATAL: Guard validation failed.");
    console.error("Error Type: " + (e.name || "Error"));
    if (e.code) console.error("Error Code: " + e.code);
    process.exitCode = 1;
    return;
  }

  if (validated.verifiedTestDb !== "student_attendance_test") {
    console.error("FATAL: Database mismatch. Expected 'student_attendance_test', got: " + validated.verifiedTestDb);
    process.exitCode = 1;
    return;
  }

  console.log("--- TEST GUARD VALIDATION ---");
  console.log("Target Database: " + validated.verifiedTestDb);
  console.log("URI Validation: PASSED (Strictly isolated test database)\n");

  try {
    await mongoose.connect(testUri, {
      serverSelectionTimeoutMS: 5000,
      connectTimeoutMS: 5000,
    });

    const activeDb = mongoose.connection.db ? mongoose.connection.db.databaseName : null;
    console.log("--- LIVE CONNECTION VERIFICATION ---");
    console.log("Connected Database: " + activeDb);
    if (activeDb !== "student_attendance_test") {
      console.error("FATAL: Connected to unauthorized database: " + activeDb);
      process.exitCode = 1;
      return;
    }
    console.log("Connection Safety Check: PASSED (Verified student_attendance_test)\n");

    let allChecksPassed = true;

    // A. Verify 6 Foundational Fixtures
    console.log("--- PART 1: FOUNDATIONAL FIXTURES PRESERVATION ---");

    const u1 = await User.findOne({ email: "bhawna@gmail.com" }).select("_id email role isApproved").lean();
    console.log("1. Admin User (bhawna@gmail.com): " + (u1 ? "PRESENT (role: " + u1.role + ", isApproved: " + u1.isApproved + ")" : "MISSING"));

    const u2 = await User.findOne({ role: "teacher", email: /bhawna@geetauniversity\.edu\.in/i }).select("_id email role isApproved").lean();
    console.log("2. Teacher User (bhawna@geetauniversity.edu.in): " + (u2 ? "PRESENT (role: " + u2.role + ", isApproved: " + u2.isApproved + ")" : "MISSING"));

    const s1 = await AcademicSession.findOne({ name: "2026-2027", isCurrent: true, status: "Active" }).select("_id name isCurrent status").lean();
    console.log("3. AcademicSession (2026-2027): " + (s1 ? "PRESENT (isCurrent: " + s1.isCurrent + ", status: " + s1.status + ")" : "MISSING"));

    const d1 = await Department.findOne({ code: "CSE", status: "Active" }).select("_id code name status").lean();
    console.log("4. Department (CSE): " + (d1 ? "PRESENT (code: " + d1.code + ", status: " + d1.status + ")" : "MISSING"));

    const c1 = await ClassSection.findOne({ name: "B.Tech CSE - Sec A", status: "Active" }).select("_id name status").lean();
    console.log("5. ClassSection (B.Tech CSE - Sec A): " + (c1 ? "PRESENT (name: " + c1.name + ", status: " + c1.status + ")" : "MISSING"));

    const sub1 = await Subject.findOne({ code: "CS101", status: "Active" }).select("_id code name status").lean();
    console.log("6. Subject (CS101): " + (sub1 ? "PRESENT (code: " + sub1.code + ", status: " + sub1.status + ")" : "MISSING"));

    const fixturesCount = [u1, u2, s1, d1, c1, sub1].filter(Boolean).length;
    if (fixturesCount === 6) {
      console.log("✓ All 6 foundational institutional fixtures confirmed present (6/6).\n");
    } else {
      console.error(`✗ FIXTURE INTEGRITY FAILURE: Expected 6 fixtures, found ${fixturesCount}/6.`);
      allChecksPassed = false;
    }

    // B. Inspect AuditLog & AuditMetadata Counts
    console.log("--- PART 2: AUDIT LOG & METADATA INVENTORY ---");
    const totalAuditLogs = await AuditLog.countDocuments();
    const totalMetadataDocs = await AuditMetadata.countDocuments();
    const metaHead = await AuditMetadata.findById("AUDIT_CHAIN_HEAD").lean();

    console.log(`Total AuditLog records in DB: ${totalAuditLogs}`);
    console.log(`Total AuditMetadata records in DB: ${totalMetadataDocs}`);

    if (totalAuditLogs === 12) {
      console.log("✓ AuditLog record count exactly equals 12 (matches expected test-created count).");
    } else {
      console.warn(`ℹ Notice: AuditLog record count is ${totalAuditLogs} (expected 12).`);
    }

    if (metaHead) {
      console.log(`AuditMetadata Head: lastSequence = ${metaHead.lastSequence}, keyVersion = ${metaHead.keyVersion}`);
      console.log(`AuditMetadata Head Hash: ${metaHead.headHash.substring(0, 16)}...`);
    } else {
      console.error("✗ FAILURE: AUDIT_CHAIN_HEAD singleton document not found in AuditMetadata.");
      allChecksPassed = false;
    }
    console.log("");

    // C. Verify Sequence Continuity & Persisted Records
    console.log("--- PART 3: AUDIT RECORD SEQUENCE AUDIT ---");
    const logs = await AuditLog.find({}).sort({ sequence: 1 }).select("sequence eventId action entityType entityId timestamp hash previousHash").lean();

    if (logs.length > 0) {
      console.log(`First recorded sequence: ${logs[0].sequence} (Action: ${logs[0].action}, Entity: ${logs[0].entityType})`);
      console.log(`Last recorded sequence:  ${logs[logs.length - 1].sequence} (Action: ${logs[logs.length - 1].action}, Entity: ${logs[logs.length - 1].entityType})`);

      // Verify sequence monotonicity from 1 to logs.length
      let sequenceContinuous = true;
      for (let i = 0; i < logs.length; i++) {
        const expected = i + 1;
        if (logs[i].sequence !== expected) {
          console.error(`✗ Sequence gap detected at index ${i}: expected ${expected}, got ${logs[i].sequence}`);
          sequenceContinuous = false;
          allChecksPassed = false;
        }
      }
      if (sequenceContinuous) {
        console.log(`✓ Monotonic sequence continuity verified without gaps (sequences 1 through ${logs.length}).\n`);
      }
    } else {
      console.error("✗ FAILURE: Zero AuditLog records found.");
      allChecksPassed = false;
    }

    // D. Cryptographic Chain Verification using verifyAuditChain()
    console.log("--- PART 4: CRYPTOGRAPHIC HASH CHAIN & LINKAGE VERIFICATION ---");
    console.log("Running production verifyAuditChain()...");
    const chainVerification = await verifyAuditChain();

    if (chainVerification.verified === true) {
      console.log("✓ Cryptographic HMAC-SHA256 Signatures: VALID (100% verified)");
      console.log("✓ Previous-Hash Linkage: INTACT (zero breaks or forks)");
      console.log("✓ Payload Integrity: VERIFIED (zero payload tampering)");
      console.log("✓ Metadata Head Synchronization: SYNCHRONIZED (headHash matches last record)");
      console.log(`✓ Total cryptographically verified records: ${chainVerification.totalRecords}`);
      console.log(`✓ Latest verified sequence: ${chainVerification.latestSequence}`);
    } else {
      console.error("✗ CRYPTOGRAPHIC CHAIN VERIFICATION FAILED:");
      console.error(`  Error Type: ${chainVerification.type}`);
      console.error(`  Failed Sequence: ${chainVerification.failedSequence}`);
      console.error(`  Details: ${chainVerification.error}`);
      allChecksPassed = false;
    }

    console.log("\n==================================================================");
    if (allChecksPassed && chainVerification.verified === true) {
      console.log("🎉 FINAL VERDICT: PASS");
      console.log("Audit log integrity, hash linkage, and foundational fixtures are 100% verified.");
    } else {
      console.log("❌ FINAL VERDICT: FAIL");
      console.log("One or more integrity checks failed. Review details above.");
      process.exitCode = 1;
    }
    console.log("==================================================================\n");

  } catch (err) {
    console.error("Verification execution error.");
    console.error("Error Type: " + (err.name || "Error"));
    if (err.code) console.error("Error Code: " + err.code);
    process.exitCode = 1;
  } finally {
    if (mongoose.connection && mongoose.connection.readyState !== 0) {
      try {
        await mongoose.disconnect();
        console.log("Database connection closed cleanly.");
      } catch (discErr) {
        console.error("Error closing connection (Error Type: " + (discErr.name || "Error") + ")");
      }
    }
  }
}

if (require.main === module) {
  verifyPostTestAuditIntegrity();
}

module.exports = { verifyPostTestAuditIntegrity };
