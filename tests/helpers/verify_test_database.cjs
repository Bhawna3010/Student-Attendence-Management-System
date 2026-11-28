/**
 * Read-Only Test Database Fixture Verification Script
 * File: tests/helpers/verify_test_database.cjs
 *
 * Verifies that all 6 foundational fixtures exist in 'student_attendance_test'.
 * Strictly READ-ONLY: zero writes, updates, deletes, migrations, or test scenarios.
 */

// 1. Root DNS Configuration before Mongoose loading
const dns = require("node:dns");
dns.setServers(["1.1.1.1", "8.8.8.8"]);

const path = require("node:path");

// 2. Load dependencies from existing backend installation
const testGuard = require(path.resolve(__dirname, "./testGuard.cjs"));
const mongoose = require(path.resolve(__dirname, "../../backend/node_modules/mongoose"));

// 3. Load verified models
const User = require(path.resolve(__dirname, "../../backend/models/User.js"));
const AcademicSession = require(path.resolve(__dirname, "../../backend/models/AcademicSession.js"));
const Department = require(path.resolve(__dirname, "../../backend/models/Department.js"));
const ClassSection = require(path.resolve(__dirname, "../../backend/models/ClassSection.js"));
const Subject = require(path.resolve(__dirname, "../../backend/models/Subject.js"));

async function verifyTestDatabase() {
  console.log("=================================================");
  console.log("🔍 READ-ONLY TEST FIXTURE VERIFICATION");
  console.log("=================================================\n");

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
  console.log("URI Validation: PASSED (Isolated test database verified)\n");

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
    console.log("Connection Safety Check: PASSED\n");

    console.log("--- FIXTURE VERIFICATION (Read-Only) ---");

    const u1 = await User.findOne({ email: "bhawna@gmail.com" }).select("_id email role isApproved").lean();
    console.log("1. User (bhawna@gmail.com): " + (u1 ? "FOUND (role: " + u1.role + ", isApproved: " + u1.isApproved + ")" : "MISSING"));

    const u2 = await User.findOne({ role: "teacher", email: /bhawna@geetauniversity\.edu\.in/i }).select("_id email role isApproved").lean();
    console.log("2. Teacher (bhawna@geetauniversity.edu.in): " + (u2 ? "FOUND (role: " + u2.role + ", isApproved: " + u2.isApproved + ")" : "MISSING"));

    const s1 = await AcademicSession.findOne({ name: "2026-2027", isCurrent: true, status: "Active" }).select("_id name isCurrent status").lean();
    console.log("3. AcademicSession (2026-2027 Active): " + (s1 ? "FOUND (isCurrent: " + s1.isCurrent + ", status: " + s1.status + ")" : "MISSING"));

    const d1 = await Department.findOne({ code: "CSE", status: "Active" }).select("_id code name status").lean();
    console.log("4. Department (CSE Active): " + (d1 ? "FOUND (code: " + d1.code + ", status: " + d1.status + ")" : "MISSING"));

    const c1 = await ClassSection.findOne({ name: "B.Tech CSE - Sec A", status: "Active" }).select("_id name status").lean();
    console.log("5. ClassSection (B.Tech CSE - Sec A Active): " + (c1 ? "FOUND (name: " + c1.name + ", status: " + c1.status + ")" : "MISSING"));

    const sub1 = await Subject.findOne({ code: "CS101", status: "Active" }).select("_id code name status").lean();
    console.log("6. Subject (CS101 Active): " + (sub1 ? "FOUND (code: " + sub1.code + ", status: " + sub1.status + ")" : "MISSING"));

    const foundCount = [u1, u2, s1, d1, c1, sub1].filter(Boolean).length;

    console.log("\n--- PREFLIGHT SUMMARY ---");
    if (foundCount === 6) {
      console.log("RESULT: ALL 6 FIXTURES FOUND (Read-only preflight passed)");
      console.log("Fixture Count: 6/6 verified");
    } else {
      console.log("RESULT: FIXTURES MISSING (Read-only preflight incomplete)");
      console.log("Fixture Count: " + foundCount + "/6 verified");
      process.exitCode = 1;
    }
  } catch (err) {
    console.error("Verification failed with error.");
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
  verifyTestDatabase();
}

module.exports = { verifyTestDatabase };
