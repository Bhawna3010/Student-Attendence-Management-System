/**
 * Application Server Entry Point
 * File: backend/server.js
 *
 * Manages database connection and HTTP listener lifecycle.
 * Side-effect free on require: database connection and listener startup only
 * execute when this script is run directly via CLI (require.main === module).
 */

// Safely configure DNS fallback for ISPs requiring external resolvers (e.g. SRV record lookups)
try {
  require("node:dns/promises").setServers([
    "1.1.1.1",
    "8.8.8.8",
  ]);
} catch (dnsErr) {
  // Ignored in environments where custom DNS servers are restricted
}

require("dotenv").config();
const mongoose = require("mongoose");
const app = require("./app");
const notificationScheduler = require("./utils/notificationScheduler");
const { ensureAdminFromEnv } = require("./utils/ensureAdmin");

const PORT = process.env.PORT || 5000;

/**
 * Connect to MongoDB and start HTTP server
 * @returns {Promise<http.Server>}
 */
async function startServer() {
  // Environment validation warnings
  if (!process.env.JWT_SECRET) {
    console.warn("WARNING: JWT_SECRET environment variable is missing.");
  }
  if (!process.env.AUDIT_HMAC_SECRET) {
    console.warn("WARNING: AUDIT_HMAC_SECRET environment variable is missing.");
  }

  if (!process.env.MONGO_URI) {
    console.error("CRITICAL: MONGO_URI missing from environment. Server startup aborted.");
    process.exit(1);
  }

  // Optional: load the demo dataset into an EMPTY database (e.g. a fresh hosted DB).
  // Never wipes existing data: the seeder skips itself when any student exists.
  if (String(process.env.SEED_DEMO_IF_EMPTY).toLowerCase() === "true") {
    const { spawnSync } = require("child_process");
    console.log("SEED_DEMO_IF_EMPTY=true: loading demo data if the database is empty...");
    const res = spawnSync(process.execPath, [require("path").join(__dirname, "scripts", "seed_demo.cjs"), "--force", "--if-empty"], {
      stdio: "inherit",
      env: process.env,
    });
    if (res.status !== 0) console.error("Demo seeding failed; starting the server anyway.");
  }

  try {
    await mongoose.connect(process.env.MONGO_URI);
    console.log("MongoDB connected successfully");

    try {
      await ensureAdminFromEnv();
    } catch (adminErr) {
      console.error("ensureAdmin failed:", adminErr.message);
    }

    const server = app.listen(PORT, () => {
      console.log(`Server is running on port ${PORT}`);
      // Smart notifications: periodic reminders, alerts and summaries (skipped when NODE_ENV=test)
      notificationScheduler.startScheduler();
    });
    server.on("close", () => notificationScheduler.stopScheduler());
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

// Preserve 100% backward compatibility for test suites requiring server.js
app.startServer = startServer;
module.exports = app;
