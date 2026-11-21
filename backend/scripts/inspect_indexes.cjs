/**
 * Inspect Attendance Indexes
 */
try {
  require("node:dns/promises").setServers(["1.1.1.1", "8.8.8.8"]);
} catch (e) {}

const path = require("path");
require(path.resolve(__dirname, "../node_modules/dotenv")).config({
  path: path.resolve(__dirname, "../.env"),
});
const mongoose = require(path.resolve(__dirname, "../node_modules/mongoose"));

async function inspectIndexes() {
  if (!process.env.MONGO_URI) {
    console.error("MONGO_URI not found");
    process.exit(1);
  }
  await mongoose.connect(process.env.MONGO_URI);
  const db = mongoose.connection.db;

  const indexes = await db.collection("attendances").indexes();
  console.log("Current indexes on 'attendances':");
  console.log(JSON.stringify(indexes, null, 2));

  const count = await db.collection("attendances").countDocuments();
  console.log(`Total attendance records: ${count}`);

  const legacyCount = await db.collection("attendances").countDocuments({ isLegacy: true });
  console.log(`Legacy attendance records: ${legacyCount}`);

  await mongoose.disconnect();
}

inspectIndexes().catch((err) => {
  console.error("Error:", err);
  process.exit(1);
});
