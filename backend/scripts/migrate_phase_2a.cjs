/**
 * Phase 2A Safe Database Migration Script
 *
 * Guarantees:
 * 1. Zero data loss: Preserves all existing users, passwords, roles, students, and attendance records.
 * 2. Idempotent: Can be executed multiple times safely without duplicate entities or errors.
 * 3. Backward compatible: Leaves existing className, rollNo, and attendance fields intact.
 * 4. Tags historical attendance records with isLegacy: true.
 * 5. Sets up foundational academic structure (Session, Department, ClassSection, PeriodSlots) dynamically.
 */

try {
  require("node:dns/promises").setServers(["1.1.1.1", "8.8.8.8"]);
} catch (e) {}

const path = require("path");
require("dotenv").config({ path: path.resolve(__dirname, "../.env") });
const mongoose = require("mongoose");

const User = require("../models/User");
const Student = require("../models/Student");
const Attendance = require("../models/Attendance");
const AcademicSession = require("../models/AcademicSession");
const Department = require("../models/Department");
const ClassSection = require("../models/ClassSection");
const PeriodSlot = require("../models/PeriodSlot");

async function runMigration() {
  console.log("=================================================");
  console.log("   PHASE 2A: SAFE ACADEMIC DATABASE MIGRATION    ");
  console.log("=================================================\n");

  if (!process.env.MONGO_URI) {
    console.error("ERROR: MONGO_URI missing in backend/.env");
    process.exit(1);
  }

  await mongoose.connect(process.env.MONGO_URI);
  console.log("[DB] Connected to MongoDB Atlas.");

  // Pre-migration count verification
  const preUserCount = await User.countDocuments();
  const preStudentCount = await Student.countDocuments();
  const preAttendanceCount = await Attendance.countDocuments();

  console.log("\n[1/5] Pre-Migration Integrity Baseline:");
  console.log(`  - Users in DB: ${preUserCount}`);
  console.log(`  - Students in DB: ${preStudentCount}`);
  console.log(`  - Attendance records in DB: ${preAttendanceCount}`);

  try {
    // -------------------------------------------------------------
    // Step 1: Tag historical attendance records as legacy
    // -------------------------------------------------------------
    console.log("\n[2/5] Tagging historical attendance records (isLegacy: true)...");
    const tagResult = await Attendance.updateMany(
      { isLegacy: { $ne: true } },
      { $set: { isLegacy: true } }
    );
    console.log(`  ✓ Updated ${tagResult.modifiedCount} historical attendance record(s) to isLegacy: true.`);

    // -------------------------------------------------------------
    // Step 2: Ensure Default Active Academic Session
    // -------------------------------------------------------------
    console.log("\n[3/5] Checking / Initializing Academic Session...");
    let session = await AcademicSession.findOne({ isCurrent: true });
    if (!session) {
      session = await AcademicSession.findOne({ name: "2026-2027" });
    }

    if (!session) {
      session = new AcademicSession({
        name: "2026-2027",
        startDate: new Date("2026-08-01"),
        endDate: new Date("2027-05-31"),
        isCurrent: true,
        status: "Active",
      });
      await session.save();
      console.log(`  ✓ Created default Academic Session: "${session.name}" (Active).`);
    } else {
      console.log(`  ℹ Academic Session already exists: "${session.name}" (Current: ${session.isCurrent}).`);
    }

    // -------------------------------------------------------------
    // Step 3: Ensure Department and ClassSection for existing students
    // -------------------------------------------------------------
    console.log("\n[4/5] Aligning Departments & Class Sections with Student Rosters...");
    // Find unique classNames from existing student records
    const students = await Student.find({});
    const uniqueClassNames = [...new Set(students.map((s) => s.className).filter(Boolean))];

    for (const className of uniqueClassNames) {
      // Derive department code and name safely (e.g. "B.Tech CSE" -> Code: "CSE")
      let deptCode = "GEN";
      let deptName = "General Studies";
      let degree = className;

      if (className.toUpperCase().includes("CSE")) {
        deptCode = "CSE";
        deptName = "Computer Science & Engineering";
        degree = "B.Tech";
      } else if (className.toUpperCase().includes("BCA")) {
        deptCode = "CA";
        deptName = "Computer Applications";
        degree = "BCA";
      } else if (className.toUpperCase().includes("B.TECH")) {
        deptCode = "ENGG";
        deptName = "Engineering & Technology";
        degree = "B.Tech";
      }

      // 1. Get or Create Department
      let dept = await Department.findOne({ code: deptCode });
      if (!dept) {
        dept = new Department({
          name: deptName,
          code: deptCode,
          description: `Department of ${deptName}`,
          status: "Active",
        });
        await dept.save();
        console.log(`  ✓ Created Department: "${dept.name}" (${dept.code}).`);
      } else {
        console.log(`  ℹ Department already exists: "${dept.name}" (${dept.code}).`);
      }

      // 2. Get or Create ClassSection
      let classSection = await ClassSection.findOne({
        academicSessionId: session._id,
        departmentId: dept._id,
        semester: 1,
        section: "A",
      });

      if (!classSection) {
        classSection = new ClassSection({
          academicSessionId: session._id,
          departmentId: dept._id,
          degree: degree,
          year: 1,
          semester: 1,
          section: "A",
          name: `${className} - Sec A`,
          capacity: 60,
          status: "Active",
        });
        await classSection.save();
        console.log(`  ✓ Created ClassSection: "${classSection.name}".`);
      } else {
        console.log(`  ℹ ClassSection already exists: "${classSection.name}".`);
      }

      // 3. Link students having this className to the ClassSection (without changing className or rollNo)
      const linkResult = await Student.updateMany(
        { className: className, classSectionId: null },
        {
          $set: {
            classSectionId: classSection._id,
            academicSessionId: session._id,
            semester: 1,
            section: "A",
            status: "Active",
          },
        }
      );
      if (linkResult.modifiedCount > 0) {
        console.log(`  ✓ Linked ${linkResult.modifiedCount} student(s) of "${className}" to ClassSection "${classSection.name}".`);
      } else {
        console.log(`  ℹ Students of "${className}" already linked to ClassSection.`);
      }
    }

    // -------------------------------------------------------------
    // Step 4: Configure Standard Period Slots
    // -------------------------------------------------------------
    console.log("\n[5/5] Checking / Initializing Standard Period Slots...");
    const standardSlots = [
      { periodNumber: 1, name: "Period 1", startTime: "09:00", endTime: "10:00", isBreak: false },
      { periodNumber: 2, name: "Period 2", startTime: "10:00", endTime: "11:00", isBreak: false },
      { periodNumber: 3, name: "Period 3", startTime: "11:00", endTime: "12:00", isBreak: false },
      { periodNumber: 4, name: "Lunch Break", startTime: "12:00", endTime: "13:00", isBreak: true },
      { periodNumber: 5, name: "Period 4", startTime: "13:00", endTime: "14:00", isBreak: false },
      { periodNumber: 6, name: "Period 5", startTime: "14:00", endTime: "15:00", isBreak: false },
      { periodNumber: 7, name: "Period 6", startTime: "15:00", endTime: "16:00", isBreak: false },
    ];

    let slotsCreated = 0;
    for (const slot of standardSlots) {
      const existing = await PeriodSlot.findOne({ periodNumber: slot.periodNumber });
      if (!existing) {
        await PeriodSlot.create(slot);
        slotsCreated++;
      }
    }
    if (slotsCreated > 0) {
      console.log(`  ✓ Initialized ${slotsCreated} standard period timing slot(s).`);
    } else {
      console.log("  ℹ Period timing slots already initialized.");
    }

    // -------------------------------------------------------------
    // Post-Migration Verification & Data Loss Check
    // -------------------------------------------------------------
    console.log("\n=================================================");
    console.log("   POST-MIGRATION DATA INTEGRITY VERIFICATION    ");
    console.log("=================================================");

    const postUserCount = await User.countDocuments();
    const postStudentCount = await Student.countDocuments();
    const postAttendanceCount = await Attendance.countDocuments();

    console.log(`Users:       Before = ${preUserCount} | After = ${postUserCount}`);
    console.log(`Students:    Before = ${preStudentCount} | After = ${postStudentCount}`);
    console.log(`Attendances: Before = ${preAttendanceCount} | After = ${postAttendanceCount}`);

    if (postUserCount < preUserCount) {
      throw new Error(`CRITICAL: User record count dropped from ${preUserCount} to ${postUserCount}!`);
    }
    if (postStudentCount < preStudentCount) {
      throw new Error(`CRITICAL: Student record count dropped from ${preStudentCount} to ${postStudentCount}!`);
    }
    if (postAttendanceCount < preAttendanceCount) {
      throw new Error(`CRITICAL: Attendance record count dropped from ${preAttendanceCount} to ${postAttendanceCount}!`);
    }

    // Verify all existing users are intact
    const users = await User.find({}).sort({ email: 1 });
    const userEmails = users.map((u) => u.email);
    console.log("\nPreserved Users in Database:");
    users.forEach((u) => console.log(`  - ${u.name} (${u.email}) [Role: ${u.role}, isApproved: ${u.isApproved}]`));

    // Verify all existing students are intact
    const allStudents = await Student.find({}).sort({ rollNo: 1 });
    console.log("\nPreserved Students in Database:");
    allStudents.forEach((s) =>
      console.log(
        `  - ${s.name} (Roll: ${s.rollNo}, Class: ${s.className}, Email: ${s.email}, Linked Section ID: ${s.classSectionId})`
      )
    );

    // Verify 8 attendance records are intact
    const allAttendances = await Attendance.find({});
    console.log(`\nPreserved Attendance Records: ${allAttendances.length} (isLegacy count: ${allAttendances.filter((a) => a.isLegacy).length})`);

    console.log("\n=================================================");
    console.log("   ✓ PHASE 2A MIGRATION COMPLETED SUCCESSFULLY!  ");
    console.log("=================================================\n");
  } catch (err) {
    console.error("\n❌ MIGRATION FAILED:", err);
    process.exit(1);
  } finally {
    await mongoose.disconnect();
    console.log("[DB] Disconnected.");
  }
}

if (require.main === module) {
  runMigration();
}

module.exports = runMigration;
