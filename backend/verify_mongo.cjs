require("dotenv").config({ path: "./.env" });
require("node:dns/promises").setServers(["1.1.1.1", "8.8.8.8"]);
const mongoose = require("mongoose");

async function verifyMongoConnection() {
  console.log("Verifying MongoDB Atlas connection directly...");
  const startTime = Date.now();
  try {
    await mongoose.connect(process.env.MONGO_URI, { serverSelectionTimeoutMS: 5000 });
    const pingResult = await mongoose.connection.db.admin().ping();
    const duration = Date.now() - startTime;
    console.log(`✓ MongoDB Atlas ping successful in ${duration}ms! Ping result:`, pingResult);
    
    // Check collections
    const collections = await mongoose.connection.db.listCollections().toArray();
    console.log("✓ Existing collections in database:", collections.map(c => c.name));
    
    const userCount = await mongoose.connection.db.collection("users").countDocuments();
    const studentCount = await mongoose.connection.db.collection("students").countDocuments();
    const attendanceCount = await mongoose.connection.db.collection("attendances").countDocuments();
    console.log(`✓ Document counts: users=${userCount}, students=${studentCount}, attendances=${attendanceCount}`);
    
    await mongoose.disconnect();
    console.log("✓ MongoDB connection closed cleanly.");
    process.exit(0);
  } catch (err) {
    console.error("❌ MongoDB Atlas connection verification failed:", err.message);
    process.exit(1);
  }
}

verifyMongoConnection();

