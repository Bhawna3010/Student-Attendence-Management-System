/**
 * Isolated Test Database Seeding Utility
 *
 * Prepares the six foundational institutional fixtures required by:
 * tests/backend/phase-2e/test_phase_2e_step5b_audit_logging.cjs
 *
 * Strict Safety Controls:
 * 1. Targets strictly 'student_attendance_test' database.
 * 2. Pre-connection validation via tests/helpers/testGuard.cjs.
 * 3. Post-connection database identity verification.
 * 4. Zero access or fallback to production database 'test'.
 * 5. All-or-Nothing Preflight: Inspects all six fixtures and verifies all
 *    compound unique keys and parent references before any writes begin.
 * 6. ClassSection verification: inspects both name and compound unique key
 *    (academicSessionId + departmentId + semester + section), ensuring both refer
 *    to the same document and link to the exact intended parent fixtures.
 * 7. Subject verification: inspects by compound unique key (code + departmentId)
 *    and prevents reuse of any subject belonging to another department.
 * 8. Date Convention: AcademicSession matches existing project migration convention
 *    (new Date("2026-08-01") and new Date("2027-05-31")).
 * 9. Idempotent: reports ALREADY_EXISTS and leaves matching existing records untouched.
 * 10. Tracked rollback: deletes only documents created during this specific invocation
 *     via findByIdAndDelete().
 * 11. Never prints URIs, credentials, passwords, hashes, or raw error messages.
 */

// 1. Root DNS Configuration before Mongoose loading
const dns = require("node:dns");
dns.setServers(["1.1.1.1", "8.8.8.8"]);

const path = require("node:path");
const crypto = require("node:crypto");

// 2. Load dependencies from existing backend installation
const testGuard = require(path.resolve(__dirname, "./testGuard.cjs"));
const mongoose = require(path.resolve(__dirname, "../../backend/node_modules/mongoose"));
const bcrypt = require(path.resolve(__dirname, "../../backend/node_modules/bcryptjs"));

// 3. Load verified models
const User = require(path.resolve(__dirname, "../../backend/models/User.js"));
const AcademicSession = require(path.resolve(__dirname, "../../backend/models/AcademicSession.js"));
const Department = require(path.resolve(__dirname, "../../backend/models/Department.js"));
const ClassSection = require(path.resolve(__dirname, "../../backend/models/ClassSection.js"));
const Subject = require(path.resolve(__dirname, "../../backend/models/Subject.js"));

async function seedTestDatabase() {
  console.log("=================================================");
  console.log("🌱 ISOLATED TEST DATABASE SEEDING UTILITY");
  console.log("=================================================\n");

  // A. Guard Validation (Pre-Connection)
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

  // Track created documents for isolated rollback
  const createdRecords = [];

  try {
    // B. Connection Attempt
    await mongoose.connect(testUri, {
      serverSelectionTimeoutMS: 5000,
      connectTimeoutMS: 5000,
    });

    // C. Post-Connection Database Verification
    const activeDb = mongoose.connection.db ? mongoose.connection.db.databaseName : null;
    console.log("--- LIVE CONNECTION VERIFICATION ---");
    console.log("Connected Database: " + activeDb);
    if (activeDb !== "student_attendance_test") {
      console.error("FATAL: Connected to unauthorized database: " + activeDb);
      process.exitCode = 1;
      return;
    }
    console.log("Connection Safety Check: PASSED (Verified student_attendance_test)\n");

    // D. Pre-Write Conflict and Idempotency Inspection (ALL-OR-NOTHING)
    console.log("--- ALL-OR-NOTHING PRE-WRITE INSPECTION ---");

    // -------------------------------------------------------------
    // Fixture 1: AcademicSession (2026-2027)
    // -------------------------------------------------------------
    const existingSession = await AcademicSession.findOne({ name: "2026-2027" });
    const currentSessions = await AcademicSession.find({ isCurrent: true });

    if (currentSessions.length > 1) {
      console.error("CONFLICT: Multiple AcademicSessions (" + currentSessions.length + ") are currently marked as active (isCurrent: true).");
      process.exitCode = 1;
      return;
    }

    if (currentSessions.length === 1) {
      if (currentSessions[0].name !== "2026-2027") {
        console.error("CONFLICT: Another AcademicSession is currently set as active ('" + currentSessions[0].name + "').");
        process.exitCode = 1;
        return;
      }
      if (existingSession && String(currentSessions[0]._id) !== String(existingSession._id)) {
        console.error("CONFLICT: AcademicSession by name '2026-2027' and current AcademicSession reference different documents.");
        process.exitCode = 1;
        return;
      }
    }

    if (existingSession) {
      if (!existingSession.isCurrent || existingSession.status !== "Active") {
        console.error("CONFLICT: AcademicSession '2026-2027' exists with invalid state (isCurrent or status mismatch).");
        process.exitCode = 1;
        return;
      }
      console.log("1. AcademicSession (2026-2027): ALREADY_EXISTS (Valid)");
    } else {
      console.log("1. AcademicSession (2026-2027): TO_BE_CREATED");
    }

    // -------------------------------------------------------------
    // Fixture 2: Department (CSE)
    // -------------------------------------------------------------
    const existingDept = await Department.findOne({ code: "CSE" });
    const deptByName = await Department.findOne({ name: "Computer Science and Engineering" });

    if (existingDept && deptByName && String(existingDept._id) !== String(deptByName._id)) {
      console.error("CONFLICT: Department code 'CSE' and name 'Computer Science and Engineering' reference different documents.");
      process.exitCode = 1;
      return;
    }

    if (deptByName && !existingDept) {
      console.error("CONFLICT: Department 'Computer Science and Engineering' exists under a different code ('" + deptByName.code + "').");
      process.exitCode = 1;
      return;
    }

    if (existingDept) {
      if (existingDept.status !== "Active" || existingDept.name !== "Computer Science and Engineering") {
        console.error("CONFLICT: Department 'CSE' exists with invalid name or status.");
        process.exitCode = 1;
        return;
      }
      console.log("2. Department (CSE): ALREADY_EXISTS (Valid)");
    } else {
      console.log("2. Department (CSE): TO_BE_CREATED");
    }

    // -------------------------------------------------------------
    // Fixture 3: ClassSection (B.Tech CSE - Sec A)
    // -------------------------------------------------------------
    const classByName = await ClassSection.findOne({ name: "B.Tech CSE - Sec A" });

    let classByCompound = null;
    if (existingSession && existingDept) {
      classByCompound = await ClassSection.findOne({
        academicSessionId: existingSession._id,
        departmentId: existingDept._id,
        semester: 1,
        section: "A",
      });
    }

    if (classByName && classByCompound && String(classByName._id) !== String(classByCompound._id)) {
      console.error("CONFLICT: ClassSection lookup by name and by compound key reference different documents.");
      process.exitCode = 1;
      return;
    }

    if (classByCompound && !classByName) {
      console.error("CONFLICT: ClassSection matching compound key exists with a different name ('" + classByCompound.name + "').");
      process.exitCode = 1;
      return;
    }

    let existingClassSection = null;
    if (classByName) {
      if (!existingSession) {
        console.error("CONFLICT: ClassSection 'B.Tech CSE - Sec A' exists but parent AcademicSession '2026-2027' is not in database.");
        process.exitCode = 1;
        return;
      }
      if (!existingDept) {
        console.error("CONFLICT: ClassSection 'B.Tech CSE - Sec A' exists but parent Department 'CSE' is not in database.");
        process.exitCode = 1;
        return;
      }
      if (String(classByName.academicSessionId) !== String(existingSession._id)) {
        console.error("CONFLICT: ClassSection 'B.Tech CSE - Sec A' academicSessionId does not match AcademicSession '2026-2027'.");
        process.exitCode = 1;
        return;
      }
      if (String(classByName.departmentId) !== String(existingDept._id)) {
        console.error("CONFLICT: ClassSection 'B.Tech CSE - Sec A' departmentId does not match Department 'CSE'.");
        process.exitCode = 1;
        return;
      }
      if (
        classByName.degree !== "B.Tech" ||
        classByName.year !== 1 ||
        classByName.semester !== 1 ||
        classByName.section !== "A" ||
        classByName.status !== "Active"
      ) {
        console.error("CONFLICT: ClassSection 'B.Tech CSE - Sec A' has mismatched configuration fields or status.");
        process.exitCode = 1;
        return;
      }
      existingClassSection = classByName;
      console.log("3. ClassSection (B.Tech CSE - Sec A): ALREADY_EXISTS (Valid)");
    } else {
      console.log("3. ClassSection (B.Tech CSE - Sec A): TO_BE_CREATED");
    }

    // -------------------------------------------------------------
    // Fixture 4: Subject (CS101)
    // -------------------------------------------------------------
    const subjectsWithCode = await Subject.find({ code: "CS101" });
    const subjectByName = await Subject.findOne({ name: "Programming in C" });

    let subjectByCompound = null;
    if (existingDept) {
      subjectByCompound = await Subject.findOne({
        code: "CS101",
        departmentId: existingDept._id,
      });
    }

    if (subjectsWithCode.length > 0) {
      if (!existingDept) {
        console.error("CONFLICT: Subject 'CS101' exists but target Department 'CSE' is not in database.");
        process.exitCode = 1;
        return;
      }
      const alienDeptSubject = subjectsWithCode.find(
        (s) => String(s.departmentId) !== String(existingDept._id)
      );
      if (alienDeptSubject) {
        console.error("CONFLICT: Subject 'CS101' exists belonging to a different department.");
        process.exitCode = 1;
        return;
      }
      if (subjectsWithCode.length > 1) {
        console.error("CONFLICT: Multiple subjects with code 'CS101' found in Department 'CSE'.");
        process.exitCode = 1;
        return;
      }
    }

    if (subjectByName) {
      if (subjectByName.code !== "CS101") {
        console.error("CONFLICT: Subject 'Programming in C' exists with a different code ('" + subjectByName.code + "').");
        process.exitCode = 1;
        return;
      }
      if (!existingDept || String(subjectByName.departmentId) !== String(existingDept._id)) {
        console.error("CONFLICT: Subject 'Programming in C' belongs to a different department.");
        process.exitCode = 1;
        return;
      }
    }

    if (subjectByCompound && subjectsWithCode.length > 0 && String(subjectByCompound._id) !== String(subjectsWithCode[0]._id)) {
      console.error("CONFLICT: Subject lookup by compound key and by code reference different documents.");
      process.exitCode = 1;
      return;
    }

    let existingSubject = null;
    if (subjectByCompound || subjectsWithCode.length > 0) {
      const targetSubDoc = subjectByCompound || subjectsWithCode[0];
      if (
        targetSubDoc.name !== "Programming in C" ||
        targetSubDoc.semester !== 1 ||
        targetSubDoc.status !== "Active" ||
        targetSubDoc.type !== "Theory"
      ) {
        console.error("CONFLICT: Subject 'CS101' has mismatched configuration fields or status.");
        process.exitCode = 1;
        return;
      }
      existingSubject = targetSubDoc;
      console.log("4. Subject (CS101): ALREADY_EXISTS (Valid)");
    } else {
      console.log("4. Subject (CS101): TO_BE_CREATED");
    }

    // -------------------------------------------------------------
    // Fixture 5: Admin User (bhawna@gmail.com / Bhawna Admin)
    // -------------------------------------------------------------
    const userByEmailAdmin = await User.findOne({ email: "bhawna@gmail.com" });
    const userByNameAdmin = await User.findOne({ name: "Bhawna Admin" });

    if (userByEmailAdmin && userByNameAdmin && String(userByEmailAdmin._id) !== String(userByNameAdmin._id)) {
      console.error("CONFLICT: Admin email 'bhawna@gmail.com' and name 'Bhawna Admin' reference different User documents.");
      process.exitCode = 1;
      return;
    }

    if (userByNameAdmin && !userByEmailAdmin) {
      console.error("CONFLICT: User 'Bhawna Admin' exists under a different email ('" + userByNameAdmin.email + "').");
      process.exitCode = 1;
      return;
    }

    if (userByEmailAdmin && !userByNameAdmin) {
      console.error("CONFLICT: User 'bhawna@gmail.com' exists with a different name ('" + userByEmailAdmin.name + "').");
      process.exitCode = 1;
      return;
    }

    let existingAdmin = null;
    if (userByEmailAdmin && userByNameAdmin) {
      if (userByEmailAdmin.role !== "admin" || !userByEmailAdmin.isApproved) {
        console.error("CONFLICT: User 'bhawna@gmail.com' exists with invalid role or approval status.");
        process.exitCode = 1;
        return;
      }
      existingAdmin = userByEmailAdmin;
      console.log("5. Admin User (bhawna@gmail.com): ALREADY_EXISTS (Valid)");
    } else {
      console.log("5. Admin User (bhawna@gmail.com): TO_BE_CREATED");
    }

    // -------------------------------------------------------------
    // Fixture 6: Teacher User (bhawna@geetauniversity.edu.in / Bhawna Teacher)
    // -------------------------------------------------------------
    const userByEmailTeacher = await User.findOne({ email: "bhawna@geetauniversity.edu.in" });
    const userByNameTeacher = await User.findOne({ name: "Bhawna Teacher" });

    if (userByEmailTeacher && userByNameTeacher && String(userByEmailTeacher._id) !== String(userByNameTeacher._id)) {
      console.error("CONFLICT: Teacher email 'bhawna@geetauniversity.edu.in' and name 'Bhawna Teacher' reference different User documents.");
      process.exitCode = 1;
      return;
    }

    if (userByNameTeacher && !userByEmailTeacher) {
      console.error("CONFLICT: User 'Bhawna Teacher' exists under a different email ('" + userByNameTeacher.email + "').");
      process.exitCode = 1;
      return;
    }

    if (userByEmailTeacher && !userByNameTeacher) {
      console.error("CONFLICT: User 'bhawna@geetauniversity.edu.in' exists with a different name ('" + userByEmailTeacher.name + "').");
      process.exitCode = 1;
      return;
    }

    let existingTeacher = null;
    if (userByEmailTeacher && userByNameTeacher) {
      if (userByEmailTeacher.role !== "teacher" || !userByEmailTeacher.isApproved) {
        console.error("CONFLICT: User 'bhawna@geetauniversity.edu.in' exists with invalid role or approval status.");
        process.exitCode = 1;
        return;
      }
      existingTeacher = userByEmailTeacher;
      console.log("6. Teacher User (bhawna@geetauniversity.edu.in): ALREADY_EXISTS (Valid)");
    } else {
      console.log("6. Teacher User (bhawna@geetauniversity.edu.in): TO_BE_CREATED");
    }

    console.log("\nAll-or-Nothing pre-write safety checks PASSED. Proceeding to write phase...\n");

    // E. Sequential Creation Phase
    console.log("--- FIXTURE CREATION PHASE ---");

    // Step 1: AcademicSession
    let targetSession = existingSession;
    if (!targetSession) {
      const newSession = new AcademicSession({
        name: "2026-2027",
        startDate: new Date("2026-08-01"),
        endDate: new Date("2027-05-31"),
        isCurrent: true,
        status: "Active",
      });
      await newSession.save();
      targetSession = newSession;
      createdRecords.push({
        model: AcademicSession,
        id: newSession._id,
        label: "AcademicSession (2026-2027)",
      });
      console.log("  ✓ Created AcademicSession: 2026-2027");
    } else {
      console.log("  ℹ Preserved existing AcademicSession: 2026-2027");
    }

    // Step 2: Department
    let targetDept = existingDept;
    if (!targetDept) {
      const newDept = new Department({
        name: "Computer Science and Engineering",
        code: "CSE",
        description: "Department of Computer Science and Engineering",
        status: "Active",
      });
      await newDept.save();
      targetDept = newDept;
      createdRecords.push({
        model: Department,
        id: newDept._id,
        label: "Department (CSE)",
      });
      console.log("  ✓ Created Department: CSE");
    } else {
      console.log("  ℹ Preserved existing Department: CSE");
    }

    // Step 3: ClassSection
    let targetClassSection = existingClassSection;
    if (!targetClassSection) {
      const newClassSec = new ClassSection({
        academicSessionId: targetSession._id,
        departmentId: targetDept._id,
        degree: "B.Tech",
        year: 1,
        semester: 1,
        section: "A",
        name: "B.Tech CSE - Sec A",
        capacity: 60,
        status: "Active",
      });
      await newClassSec.save();
      targetClassSection = newClassSec;
      createdRecords.push({
        model: ClassSection,
        id: newClassSec._id,
        label: "ClassSection (B.Tech CSE - Sec A)",
      });
      console.log("  ✓ Created ClassSection: B.Tech CSE - Sec A");
    } else {
      console.log("  ℹ Preserved existing ClassSection: B.Tech CSE - Sec A");
    }

    // Step 4: Subject
    let targetSubject = existingSubject;
    if (!targetSubject) {
      const newSubject = new Subject({
        name: "Programming in C",
        code: "CS101",
        departmentId: targetDept._id,
        semester: 1,
        type: "Theory",
        credits: 4,
        weeklyLectures: 4,
        status: "Active",
      });
      await newSubject.save();
      targetSubject = newSubject;
      createdRecords.push({
        model: Subject,
        id: newSubject._id,
        label: "Subject (CS101)",
      });
      console.log("  ✓ Created Subject: CS101");
    } else {
      console.log("  ℹ Preserved existing Subject: CS101");
    }

    // Step 5: Admin User
    let targetAdmin = existingAdmin;
    if (!targetAdmin) {
      const randomAdminPassword = crypto.randomBytes(16).toString("hex") + "!Aa1";
      const hashedAdminPassword = await bcrypt.hash(randomAdminPassword, 10);
      const newAdmin = new User({
        name: "Bhawna Admin",
        email: "bhawna@gmail.com",
        password: hashedAdminPassword,
        role: "admin",
        isApproved: true,
      });
      await newAdmin.save();
      targetAdmin = newAdmin;
      createdRecords.push({
        model: User,
        id: newAdmin._id,
        label: "Admin User (bhawna@gmail.com)",
      });
      console.log("  ✓ Created Admin User: bhawna@gmail.com");
    } else {
      console.log("  ℹ Preserved existing Admin User: bhawna@gmail.com");
    }

    // Step 6: Teacher User
    let targetTeacher = existingTeacher;
    if (!targetTeacher) {
      const randomTeacherPassword = crypto.randomBytes(16).toString("hex") + "!Aa1";
      const hashedTeacherPassword = await bcrypt.hash(randomTeacherPassword, 10);
      const newTeacher = new User({
        name: "Bhawna Teacher",
        email: "bhawna@geetauniversity.edu.in",
        password: hashedTeacherPassword,
        role: "teacher",
        isApproved: true,
      });
      await newTeacher.save();
      targetTeacher = newTeacher;
      createdRecords.push({
        model: User,
        id: newTeacher._id,
        label: "Teacher User (bhawna@geetauniversity.edu.in)",
      });
      console.log("  ✓ Created Teacher User: bhawna@geetauniversity.edu.in");
    } else {
      console.log("  ℹ Preserved existing Teacher User: bhawna@geetauniversity.edu.in");
    }

    console.log("\n=================================================");
    console.log(`🎉 SEEDING COMPLETE: ${createdRecords.length} document(s) created, ${6 - createdRecords.length} document(s) pre-existed.`);
    console.log("All 6 foundational test fixtures are active in student_attendance_test.");
    console.log("=================================================\n");
  } catch (err) {
    console.error("\n❌ SEEDING FAILED: An error occurred during database operations.");
    console.error("Error Type: " + (err.name || "Error"));
    if (err.code) console.error("Error Code: " + err.code);

    // Rollback ONLY records created during this execution
    if (createdRecords.length > 0) {
      console.log(`\nInitiating safe rollback of ${createdRecords.length} newly created document(s)...`);
      for (const record of createdRecords.reverse()) {
        try {
          await record.model.findByIdAndDelete(record.id);
          console.log(`  ✓ Rolled back: ${record.label}`);
        } catch (rbErr) {
          console.error(`  ✗ Rollback failed for ${record.label} (Error Type: ${rbErr.name || "Error"})`);
        }
      }
    } else {
      console.log("No new documents were written; no rollback required.");
    }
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
  seedTestDatabase();
}

module.exports = { seedTestDatabase };
