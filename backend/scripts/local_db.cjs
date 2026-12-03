/**
 * Local MongoDB Replica Set (Development / Demo / Tests)
 * File: backend/scripts/local_db.cjs
 *
 * Starts a single-node MongoDB replica set on this machine using
 * mongodb-memory-server, so the app (which needs multi-document
 * transactions) runs without MongoDB Atlas or a manual MongoDB install.
 *
 * Data is stored on disk in backend/.local-db so it survives restarts.
 * Pass --fresh to wipe it and start empty.
 *
 * Usage:  npm run db           (keep running in its own terminal)
 *         npm run db -- --fresh
 *
 * Connection strings:
 *   MONGO_URI=mongodb://127.0.0.1:27017/student_attendance?replicaSet=rs0
 *   TEST_MONGO_URI=mongodb://127.0.0.1:27017/student_attendance_test?replicaSet=rs0
 */
const path = require("path");
const fs = require("fs");
const { MongoMemoryReplSet } = require("mongodb-memory-server");

const PORT = Number(process.env.LOCAL_DB_PORT || 27017);
const dbPath = path.resolve(__dirname, "../.local-db");

async function main() {
  if (process.argv.includes("--fresh") && fs.existsSync(dbPath)) {
    fs.rmSync(dbPath, { recursive: true, force: true });
    console.log("Wiped local database directory.");
  }
  fs.mkdirSync(dbPath, { recursive: true });

  console.log("Starting local MongoDB replica set (first run downloads MongoDB, ~1-2 min)...");
  const replSet = await MongoMemoryReplSet.create({
    replSet: { count: 1, name: "rs0", storageEngine: "wiredTiger" },
    instanceOpts: [{ port: PORT, ip: "127.0.0.1", dbPath }],
  });
  await replSet.waitUntilRunning();

  console.log("============================================================");
  console.log(`Local MongoDB replica set running on 127.0.0.1:${PORT} (rs0)`);
  console.log(`Data directory: ${dbPath}`);
  console.log("Keep this window open. Press Ctrl+C to stop.");
  console.log("============================================================");

  const shutdown = async () => {
    console.log("\nStopping local MongoDB...");
    await replSet.stop({ doCleanup: false });
    process.exit(0);
  };
  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);
}

main().catch((err) => {
  console.error("Failed to start local MongoDB:", err.message);
  process.exit(1);
});
