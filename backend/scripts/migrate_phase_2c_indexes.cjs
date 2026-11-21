/**
 * Phase 2C Safe Index Migration Script
 * Migrates attendances collection from unconstrained { studentId, date } index
 * to partial filter unique indexes for period-wise and legacy attendance.
 */
try {
  require("node:dns/promises").setServers(["1.1.1.1", "8.8.8.8"]);
} catch (e) {}

const path = require("path");
require(path.resolve(__dirname, "../node_modules/dotenv")).config({
  path: path.resolve(__dirname, "../.env"),
});
const mongoose = require(path.resolve(__dirname, "../node_modules/mongoose"));

async function migrateIndexes() {
  if (!process.env.MONGO_URI) {
    console.error("ERROR: MONGO_URI missing in .env");
    process.exit(1);
  }

  console.log("Connecting to MongoDB Atlas...");
  await mongoose.connect(process.env.MONGO_URI);
  const db = mongoose.connection.db;
  const attendanceCol = db.collection("attendances");

  // Step 1: Pre-migration verification
  const totalCount = await attendanceCol.countDocuments();
  const legacyCount = await attendanceCol.countDocuments({ isLegacy: true });
  console.log(`Pre-migration attendance records: ${totalCount} (Legacy: ${legacyCount})`);

  if (totalCount < 8) {
    throw new Error(`Data safety check failed: Expected at least 8 records, found ${totalCount}`);
  }

  // Ensure all existing legacy records are tagged with isLegacy: true
  const untaggedLegacy = await attendanceCol.updateMany(
    { isLegacy: { $ne: true }, subjectId: null, periodNumber: null },
    { $set: { isLegacy: true } }
  );
  if (untaggedLegacy.modifiedCount > 0) {
    console.log(`Tagged ${untaggedLegacy.modifiedCount} legacy records with isLegacy: true.`);
  }

  const existingIndexes = await attendanceCol.indexes();
  console.log("Existing index names:", existingIndexes.map((idx) => idx.name));

  // Step 2: Build new partial unique index for Period-Wise Attendance
  console.log("Creating partial unique index: period_wise_attendance_unique...");
  await attendanceCol.createIndex(
    { studentId: 1, date: 1, subjectId: 1, periodNumber: 1 },
    {
      unique: true,
      name: "period_wise_attendance_unique",
      partialFilterExpression: {
        subjectId: { $type: "objectId" },
        periodNumber: { $type: "number" },
      },
    }
  );

  // Step 3: Build new partial unique index for Legacy Attendance
  console.log("Creating partial unique index: legacy_attendance_unique...");
  await attendanceCol.createIndex(
    { studentId: 1, date: 1 },
    {
      unique: true,
      name: "legacy_attendance_unique",
      partialFilterExpression: { isLegacy: true },
    }
  );

  // Step 4: Build query performance index
  console.log("Creating query index: class_subject_date_period_idx...");
  await attendanceCol.createIndex(
    { classSectionId: 1, subjectId: 1, date: 1, periodNumber: 1 },
    { name: "class_subject_date_period_idx" }
  );

  // Step 5: Verify new indexes are present before dropping obsolete unconstrained index
  const updatedIndexes = await attendanceCol.indexes();
  const indexNames = updatedIndexes.map((idx) => idx.name);
  console.log("Updated index names:", indexNames);

  if (
    !indexNames.includes("period_wise_attendance_unique") ||
    !indexNames.includes("legacy_attendance_unique")
  ) {
    throw new Error("Aborting: New partial indexes were not successfully verified in collection.");
  }

  // Step 6: Safely drop obsolete unconstrained index if present
  if (indexNames.includes("studentId_1_date_1")) {
    console.log("Safely dropping obsolete unconstrained index: studentId_1_date_1...");
    await attendanceCol.dropIndex("studentId_1_date_1");
    console.log("Obsolete index studentId_1_date_1 dropped successfully.");
  } else {
    console.log("No obsolete studentId_1_date_1 index found (already migrated).");
  }

  // Step 7: Post-migration integrity verification
  const finalIndexes = await attendanceCol.indexes();
  console.log("\nFinal indexes on 'attendances':");
  finalIndexes.forEach((idx) => {
    console.log(` - ${idx.name}: ${JSON.stringify(idx.key)} (unique: ${Boolean(idx.unique)})`);
  });

  const postCount = await attendanceCol.countDocuments();
  const postLegacy = await attendanceCol.countDocuments({ isLegacy: true });
  console.log(`\nPost-migration counts: Total = ${postCount}, Legacy = ${postLegacy}`);

  if (postCount !== totalCount) {
    throw new Error(`Data safety check failed: Record count changed from ${totalCount} to ${postCount}`);
  }

  console.log("\n✅ Migration completed successfully with ZERO DATA LOSS.");
  await mongoose.disconnect();
}

if (require.main === module) {
  migrateIndexes().catch((err) => {
    console.error("Migration failed:", err);
    process.exit(1);
  });
}

module.exports = migrateIndexes;
