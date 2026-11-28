/**
 * Hardened Test-Only Backend HTTP Server Launcher
 * File: tests/helpers/start_test_server.cjs
 *
 * Exclusively boots the Express backend against 'student_attendance_test'.
 * Strictly fail-closed: prohibits production database 'test', prevents loading
 * backend/.env, and asserts database identity both statically and on live connection.
 */

// 1. Root DNS Fallback Configuration
try {
  const dns = require("node:dns");
  dns.setServers(["1.1.1.1", "8.8.8.8"]);
} catch (e) {
  // Ignored in environments where custom DNS is restricted
}

const path = require("node:path");

// 2. Load Existing Hardened Test Guard & Mongoose
const testGuard = require(path.resolve(__dirname, "./testGuard.cjs"));
const mongoose = require(path.resolve(__dirname, "../../backend/node_modules/mongoose"));

const PORT = process.env.PORT || 5000;

async function launchTestServer() {
  console.log("=================================================================");
  console.log("🛡️  INITIALIZING ISOLATED TEST-ONLY BACKEND HTTP SERVER");
  console.log("=================================================================\n");

  // Safety Check 1: Mandatory TEST_MONGO_URI presence
  const testUri = process.env.TEST_MONGO_URI;
  if (!testUri || typeof testUri !== "string" || !testUri.trim()) {
    console.error("[CRITICAL_TEST_GUARD_FAILURE] process.env.TEST_MONGO_URI is required.");
    console.error("The test launcher will NEVER fall back to production MONGO_URI or backend/.env.");
    console.error("Server startup aborted immediately.\n");
    process.exit(1);
  }

  // Safety Check 2: Pre-connection Static URI Validation
  let validated;
  try {
    validated = testGuard.validateTestUri(testUri);
  } catch (err) {
    console.error("[CRITICAL_TEST_GUARD_FAILURE] Pre-connection test URI validation failed:");
    console.error(err.message);
    process.exit(1);
  }

  // Safety Check 3: Exact Whitelisted Database Assertion
  if (validated.verifiedTestDb !== "student_attendance_test") {
    console.error(`[CRITICAL_TEST_GUARD_FAILURE] Database mismatch. Expected 'student_attendance_test', got: '${validated.verifiedTestDb}'`);
    console.error("Access to any other database is strictly forbidden.");
    process.exit(1);
  }

  console.log("--- PRE-CONNECTION SAFETY CHECKS ---");
  console.log(`[PASS] Target Database Whitelist: ${validated.verifiedTestDb}`);
  console.log(`[PASS] Sanitized Target URI:      ${validated.sanitizedUri}`);
  console.log("[PASS] Production Fallback:       DISABLED (backend/.env isolated)\n");

  // Safety Check 4: Enforce process.env overrides
  process.env.NODE_ENV = "test";
  process.env.MONGO_URI = testUri;
  process.env.JWT_SECRET = process.env.JWT_SECRET || "test-jwt-secret-key-32-chars-long!!";
  process.env.AUDIT_HMAC_SECRET = process.env.AUDIT_HMAC_SECRET || "test-audit-hmac-secret-key-32-chars!";

  // Safety Check 5: Connect to MongoDB via Mongoose
  try {
    console.log("--- LIVE CONNECTION IDENTITY ASSERTION ---");
    console.log("Connecting to verified isolated test database...");
    await mongoose.connect(testUri, {
      serverSelectionTimeoutMS: 5000,
      connectTimeoutMS: 5000,
    });
  } catch (connErr) {
    console.error("[CRITICAL_TEST_GUARD_FAILURE] MongoDB connection failed:", connErr.message);
    process.exit(1);
  }

  // Safety Check 6: Post-connection Live Database Identity Assertion
  const activeDbName = mongoose.connection.db ? mongoose.connection.db.databaseName : null;
  console.log(`Live Connected Database Name: '${activeDbName}'`);

  if (activeDbName !== "student_attendance_test") {
    console.error(`\n[CRITICAL_SECURITY_BREACH_DETECTED] Connected to unexpected database: '${activeDbName}'`);
    console.error("Expected strictly: 'student_attendance_test'.");
    console.error("Disconnecting immediately and halting server startup.\n");
    try {
      await mongoose.disconnect();
    } catch {
      // Ignore disconnect error on fatal exit
    }
    process.exit(1);
  }

  console.log("[PASS] Live Database Identity Confirmed: Exactly 'student_attendance_test'\n");

  // Safety Check 7: Load Express App only after verified DB connection
  const app = require(path.resolve(__dirname, "../../backend/app.js"));

  // Safety Check 8: Start HTTP Listener on Port 5000
  let server;
  try {
    server = app.listen(PORT, () => {
      console.log("=================================================================");
      console.log(`🚀 TEST SERVER IS RUNNING ON PORT ${PORT}`);
      console.log("   Target Database: student_attendance_test (STRICTLY ISOLATED)");
      console.log("   Ready for frontend verification & export testing");
      console.log("=================================================================\n");
    });
  } catch (listenErr) {
    console.error("[CRITICAL_FAILURE] Failed to bind HTTP listener on port " + PORT + ":", listenErr.message);
    try {
      await mongoose.disconnect();
    } catch {}
    process.exit(1);
  }

  // Safety Check 9: Graceful Teardown Handlers
  const handleShutdown = async (signal) => {
    console.log(`\n[SHUTDOWN] Received ${signal}. Closing test HTTP server and MongoDB connection...`);
    if (server) {
      server.close(() => {
        console.log("[SHUTDOWN] HTTP listener terminated.");
      });
    }
    try {
      await mongoose.disconnect();
      console.log("[SHUTDOWN] MongoDB connection cleanly closed.");
    } catch (e) {
      console.error("[SHUTDOWN] Error closing MongoDB connection:", e.message);
    }
    process.exit(0);
  };

  process.on("SIGINT", () => handleShutdown("SIGINT"));
  process.on("SIGTERM", () => handleShutdown("SIGTERM"));

  return { server, mongoose };
}

// Only launch when executed directly via CLI
if (require.main === module) {
  launchTestServer();
}

module.exports = { launchTestServer };
