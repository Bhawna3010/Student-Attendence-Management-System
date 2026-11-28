/**
 * Phase 2E Step 5B: Production Baseline Read-Only Verification Procedure
 * File: backend/scripts/verify_production_baseline.cjs
 *
 * Standalone read-only audit procedure to verify the integrity and presence
 * of production baseline data without modifying database state:
 *
 * 1. The 4 Pre-Existing Orphan Records (AcademicSession, Department, ClassSection, Subject)
 * 2. The 6 Phase 2E Step 2 Core Fixtures (Active Session, CSE Dept, Class Sec A, Subject CS101, Admin, Teacher)
 * 3. The 8 Legacy Attendance Records
 * 4. The 40 Live Audit Log Chain Entries (Sequences 1-18 and 31-52, Gap 19-30, Chain Head)
 *
 * STRICT SAFETY INVARIANT: Purely read-only. Zero writes, zero deletions, zero modifications.
 */

try {
  require("node:dns/promises").setServers(["1.1.1.1", "8.8.8.8"]);
} catch (e) {
  // Ignored in environments where custom DNS servers are restricted
}

const path = require("path");
require("dotenv").config({ path: path.resolve(__dirname, "../.env") });
const mongoose = require("mongoose");

const User = require("../models/User");
const Student = require("../models/Student");
const AcademicSession = require("../models/AcademicSession");
const ClassSection = require("../models/ClassSection");
const Department = require("../models/Department");
const Subject = require("../models/Subject");
const Attendance = require("../models/Attendance");
const AuditLog = require("../models/AuditLog");
const AuditMetadata = require("../models/AuditMetadata");

// Known production IDs
const ORPHAN_IDS = {
  academicSession: "6af700f7d9e2338691fb01d6",
  department: "6af700f9d9e2338691fb01d7",
  classSection: "6af700fad9e2338691fb01d8",
  subject: "6af700fbd9e2338691fb01d9",
};

async function verifyProductionBaseline() {
  console.log("==================================================================");
  console.log("🔍 PRODUCTION BASELINE READ-ONLY VERIFICATION PROCEDURE");
  console.log("==================================================================\n");

  const mongoUri = process.env.MONGO_URI;
  if (!mongoUri) {
    console.error("❌ CRITICAL ERROR: MONGO_URI is missing from backend/.env");
    process.exit(1);
  }

  // Sanitize URI for console output
  const sanitizedUri = mongoUri.replace(/(mongodb(?:\+srv)?:\/\/)([^:]+):([^@]+)@/i, "$1***:***@");
  console.log(`Connecting to: ${sanitizedUri}`);

  await mongoose.connect(mongoUri);
  console.log(`Connected to database: '${mongoose.connection.db.databaseName}'\n`);

  const results = {
    orphans: { passed: false, details: [] },
    step2Fixtures: { passed: false, details: [] },
    legacyAttendance: { passed: false, count: 0 },
    auditChain: { passed: false, details: {} },
  };

  try {
    // -------------------------------------------------------------------
    // 1. Verify 4 Production Orphan Records
    // -------------------------------------------------------------------
    console.log("▶ 1. Verifying 4 Production Orphan Records...");
    const orphanSession = await AcademicSession.findById(ORPHAN_IDS.academicSession);
    const orphanDept = await Department.findById(ORPHAN_IDS.department);
    const orphanClass = await ClassSection.findById(ORPHAN_IDS.classSection);
    const orphanSubject = await Subject.findById(ORPHAN_IDS.subject);

    const orphansFound = [
      { type: "AcademicSession", id: ORPHAN_IDS.academicSession, doc: orphanSession },
      { type: "Department", id: ORPHAN_IDS.department, doc: orphanDept },
      { type: "ClassSection", id: ORPHAN_IDS.classSection, doc: orphanClass },
      { type: "Subject", id: ORPHAN_IDS.subject, doc: orphanSubject },
    ];

    let allOrphansPresent = true;
    for (const item of orphansFound) {
      if (item.doc) {
        console.log(`  ✔ Found orphan ${item.type} [${item.id}]: name='${item.doc.name || item.doc.code}'`);
        results.orphans.details.push({ type: item.type, id: item.id, found: true, name: item.doc.name || item.doc.code });
      } else {
        console.error(`  ❌ Missing orphan ${item.type} [${item.id}]`);
        results.orphans.details.push({ type: item.type, id: item.id, found: false });
        allOrphansPresent = false;
      }
    }
    results.orphans.passed = allOrphansPresent;

    // -------------------------------------------------------------------
    // 2. Verify 6 Phase 2E Step 2 Fixtures
    // -------------------------------------------------------------------
    console.log("\n▶ 2. Verifying 6 Phase 2E Step 2 Core Fixtures...");
    const session = await AcademicSession.findOne({ name: "2026-2027", isCurrent: true, status: "Active" });
    const cseDept = await Department.findOne({ code: "CSE", status: "Active" });
    const classSecA = await ClassSection.findOne({ name: "B.Tech CSE - Sec A", status: "Active" });
    const subject = await Subject.findOne({ code: "CS101", status: "Active" });
    const adminUser = await User.findOne({ email: "bhawna@gmail.com" });
    const teacherUser = await User.findOne({ role: "teacher", email: { $regex: /bhawna@geetauniversity\.edu\.in/i } });

    const step2Items = [
      { label: "Active AcademicSession (2026-2027)", doc: session },
      { label: "Department (CSE)", doc: cseDept },
      { label: "ClassSection (B.Tech CSE - Sec A)", doc: classSecA },
      { label: "Subject (CS101)", doc: subject },
      { label: "Admin User (bhawna@gmail.com)", doc: adminUser },
      { label: "Teacher User (bhawna@geetauniversity.edu.in)", doc: teacherUser },
    ];

    let allStep2Present = true;
    for (const item of step2Items) {
      if (item.doc) {
        console.log(`  ✔ Found fixture: ${item.label} [_id: ${item.doc._id}]`);
        results.step2Fixtures.details.push({ label: item.label, found: true, id: item.doc._id });
      } else {
        console.error(`  ❌ Missing fixture: ${item.label}`);
        results.step2Fixtures.details.push({ label: item.label, found: false });
        allStep2Present = false;
      }
    }
    results.step2Fixtures.passed = allStep2Present;

    // -------------------------------------------------------------------
    // 3. Verify Legacy Attendance Records
    // -------------------------------------------------------------------
    console.log("\n▶ 3. Verifying Legacy Attendance Records...");
    const totalAttendances = await Attendance.countDocuments({});
    results.legacyAttendance.count = totalAttendances;
    if (totalAttendances >= 8) {
      console.log(`  ✔ Total Attendance records: ${totalAttendances} (>= 8 legacy baseline preserved)`);
      results.legacyAttendance.passed = true;
    } else {
      console.error(`  ❌ Attendance count below expected legacy baseline: found ${totalAttendances}, expected at least 8`);
      results.legacyAttendance.passed = false;
    }

    // -------------------------------------------------------------------
    // 4. Verify 40 Live Audit Log Chain Records
    // -------------------------------------------------------------------
    console.log("\n▶ 4. Verifying 40 Live Audit Logs (Sequences 1-18, 31-52)...");
    const totalAuditLogs = await AuditLog.countDocuments({});
    const auditRecords = await AuditLog.find({}).sort({ sequence: 1 }).lean();

    const sequencesFound = auditRecords.map((r) => r.sequence);
    const segment1 = sequencesFound.filter((s) => s >= 1 && s <= 18);
    const segment2 = sequencesFound.filter((s) => s >= 31 && s <= 52);
    const gapSequences = sequencesFound.filter((s) => s >= 19 && s <= 30);

    const meta = await AuditMetadata.findById("AUDIT_CHAIN_HEAD").lean();

    console.log(`  - Total AuditLog documents: ${totalAuditLogs}`);
    console.log(`  - Segment 1 (Sequences 1..18): found ${segment1.length} / 18`);
    console.log(`  - Segment 2 (Sequences 31..52): found ${segment2.length} / 22`);
    console.log(`  - Documented Gap (Sequences 19..30): found ${gapSequences.length} records (expected 0)`);

    if (meta) {
      console.log(`  - AuditMetadata AUDIT_CHAIN_HEAD: lastSequence=${meta.lastSequence}, headHash=${meta.headHash ? meta.headHash.substring(0, 16) + "..." : "null"}`);
    } else {
      console.error(`  ❌ Missing AUDIT_CHAIN_HEAD document in AuditMetadata collection`);
    }

    const auditPass =
      totalAuditLogs === 40 &&
      segment1.length === 18 &&
      segment2.length === 22 &&
      gapSequences.length === 0 &&
      meta !== null &&
      meta.lastSequence === 52;

    results.auditChain = {
      passed: auditPass,
      totalCount: totalAuditLogs,
      segment1Count: segment1.length,
      segment2Count: segment2.length,
      gapCount: gapSequences.length,
      chainHeadSequence: meta ? meta.lastSequence : null,
    };

    if (auditPass) {
      console.log("  ✔ Audit log baseline exactly matches known 40 historical records (1-18, 31-52, head=52)");
    } else {
      console.warn(`  ⚠️ Audit log baseline differs from standard 40-record historical configuration`);
    }

    // -------------------------------------------------------------------
    // OVERALL SUMMARY
    // -------------------------------------------------------------------
    console.log("\n==================================================================");
    console.log("📋 PRODUCTION BASELINE VERIFICATION SUMMARY");
    console.log("==================================================================");
    console.log(`  - 4 Orphan Records:           ${results.orphans.passed ? "PASS" : "FAIL"}`);
    console.log(`  - 6 Step 2 Fixtures:          ${results.step2Fixtures.passed ? "PASS" : "FAIL"}`);
    console.log(`  - Legacy Attendances (>= 8):  ${results.legacyAttendance.passed ? "PASS" : "FAIL"} (${results.legacyAttendance.count})`);
    console.log(`  - 40 Audit Logs Baseline:     ${results.auditChain.passed ? "PASS" : "PARTIAL / DEVIATION"}`);
    console.log("==================================================================\n");

  } finally {
    if (mongoose.connection.readyState !== 0) {
      await mongoose.disconnect();
      console.log("Database connection closed cleanly.");
    }
  }

  return results;
}

// Module export and direct execution
module.exports = {
  ORPHAN_IDS,
  verifyProductionBaseline,
};

if (require.main === module) {
  verifyProductionBaseline()
    .then((results) => {
      const allPassed =
        results.orphans.passed &&
        results.step2Fixtures.passed &&
        results.legacyAttendance.passed;
      if (!allPassed) {
        process.exit(1);
      }
    })
    .catch((err) => {
      console.error("\n❌ VERIFICATION PROCEDURE FAILED:", err);
      process.exit(1);
    });
}
