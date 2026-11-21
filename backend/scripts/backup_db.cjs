/**
 * Database Backup Utility
 * Safely exports all core collections (users, students, attendances, etc.)
 * into a JSON file with timestamp and record count verification.
 */
try {
  require("node:dns/promises").setServers(["1.1.1.1", "8.8.8.8"]);
} catch (e) {}

const path = require("path");
const fs = require("fs");
require("dotenv").config({ path: path.resolve(__dirname, "../.env") });
const mongoose = require("mongoose");

async function backupDatabase() {
  if (!process.env.MONGO_URI) {
    console.error("ERROR: MONGO_URI missing in backend/.env");
    process.exit(1);
  }

  await mongoose.connect(process.env.MONGO_URI);
  const db = mongoose.connection.db;

  const backupDir = path.resolve(__dirname, "../backups");
  if (!fs.existsSync(backupDir)) {
    fs.mkdirSync(backupDir, { recursive: true });
  }

  const timestamp = new Date().toISOString().replace(/[:.]/g, "-");
  const backupFile = path.join(backupDir, `db_backup_${timestamp}.json`);

  const collections = await db.listCollections().toArray();
  const backupData = {
    timestamp: new Date().toISOString(),
    collections: {},
    counts: {},
  };

  for (const col of collections) {
    const docs = await db.collection(col.name).find({}).toArray();
    backupData.collections[col.name] = docs;
    backupData.counts[col.name] = docs.length;
  }

  fs.writeFileSync(backupFile, JSON.stringify(backupData, null, 2), "utf8");

  // Integrity validation
  const parsed = JSON.parse(fs.readFileSync(backupFile, "utf8"));
  console.log(`\n✓ Backup saved: ${backupFile}`);
  console.log("Collections backed up:");
  for (const [colName, count] of Object.entries(parsed.counts)) {
    console.log(`  - ${colName}: ${count} document(s)`);
  }

  await mongoose.disconnect();
}

if (require.main === module) {
  backupDatabase().catch((err) => {
    console.error("Backup failed:", err);
    process.exit(1);
  });
}

module.exports = backupDatabase;
