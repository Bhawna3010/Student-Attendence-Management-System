/**
 * Migration Script: Assign default role to existing users without a role field.
 * Safe and repeatable. Does NOT delete or reset any records.
 */
try {
  require("node:dns/promises").setServers(["1.1.1.1", "8.8.8.8"]);
} catch (e) {}

const path = require("path");
require("dotenv").config({ path: path.resolve(__dirname, "../.env") });
const mongoose = require("mongoose");
const User = require("../models/User");

async function migrateUserRoles() {
  if (!process.env.MONGO_URI) {
    console.error("ERROR: MONGO_URI is missing in backend/.env");
    process.exit(1);
  }

  console.log("Starting safe user role migration...");
  await mongoose.connect(process.env.MONGO_URI);

  try {
    // Find all users who do not have a valid role assigned
    const unmigratedUsers = await User.find({
      $or: [
        { role: { $exists: false } },
        { role: null },
        { role: { $nin: ["admin", "teacher", "student"] } },
      ],
    });

    console.log(`Found ${unmigratedUsers.length} user(s) requiring role migration.`);

    if (unmigratedUsers.length === 0) {
      console.log("✓ All existing users already have valid roles assigned. No action needed.");
      return;
    }

    let updatedCount = 0;
    for (const user of unmigratedUsers) {
      // Documented migration decision: Legacy users who previously managed students
      // are assigned the 'teacher' role so their attendance workflow continues uninterrupted.
      user.role = "teacher";
      await user.save();
      console.log(`  ✓ Updated user: ${user.name} (${user.email}) -> role: 'teacher'`);
      updatedCount++;
    }

    console.log(`\nMigration completed successfully! Updated ${updatedCount} user(s).`);
  } catch (error) {
    console.error("Migration error:", error);
    process.exit(1);
  } finally {
    await mongoose.disconnect();
    console.log("Database connection closed.");
  }
}

migrateUserRoles();

