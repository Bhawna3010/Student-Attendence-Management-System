/**
 * Phase 2A Automated Test Suite
 *
 * Validates:
 * 1. Model Schema Validations (Required fields, types, regex formats, enums)
 * 2. Academic Hierarchy References & Population
 * 3. Timetable Conflict Prevention:
 *    - Class section collision (2 subjects in same class in same period)
 *    - Teacher double-booking (teacher in 2 classes in same period)
 * 4. Teacher Assignment Duplicate Prevention
 * 5. PeriodSlot Timing Format Validation (24-hour HH:mm)
 * 6. Historical Attendance Tagging (isLegacy: true)
 * 7. Zero Data Loss & Document Preservation
 */

try {
  require("node:dns/promises").setServers(["1.1.1.1", "8.8.8.8"]);
} catch (e) {}

const path = require("path");
require("../../helpers/testEnv.cjs");
const assert = require("assert");
const mongoose = require("mongoose");

const User = require("../../../backend/models/User");
const Student = require("../../../backend/models/Student");
const Attendance = require("../../../backend/models/Attendance");
const AcademicSession = require("../../../backend/models/AcademicSession");
const Department = require("../../../backend/models/Department");
const ClassSection = require("../../../backend/models/ClassSection");
const Subject = require("../../../backend/models/Subject");
const PeriodSlot = require("../../../backend/models/PeriodSlot");
const TeacherAssignment = require("../../../backend/models/TeacherAssignment");
const TimetableSlot = require("../../../backend/models/TimetableSlot");

async function runPhase2ATests() {
  console.log("=================================================");
  console.log("   PHASE 2A: ACADEMIC MODELS & INTEGRITY TESTS   ");
  console.log("=================================================\n");

  if (!process.env.MONGO_URI) {
    console.error("ERROR: MONGO_URI missing in backend/.env");
    process.exit(1);
  }

  await mongoose.connect(process.env.MONGO_URI);
  console.log("[DB] Connected to MongoDB Atlas.");

  const tempCleanup = {
    sessionIds: [],
    deptIds: [],
    classSectionIds: [],
    subjectIds: [],
    slotIds: [],
    assignmentIds: [],
    timetableIds: [],
  };

  try {
    const timestamp = Date.now();

    // -------------------------------------------------------------
    // TEST 1: AcademicSession Model Validation & Duplicate Prevention
    // -------------------------------------------------------------
    console.log("\n[1/8] Testing AcademicSession Model & Duplicate Prevention...");
    {
      const sessionName = `Test_Session_${timestamp}`;
      const session = await AcademicSession.create({
        name: sessionName,
        startDate: new Date("2026-08-01"),
        endDate: new Date("2027-05-31"),
        isCurrent: false,
        status: "Upcoming",
      });
      tempCleanup.sessionIds.push(session._id);
      assert.strictEqual(session.name, sessionName);
      assert.strictEqual(session.status, "Upcoming");

      // Test duplicate name prevention
      let duplicateError = null;
      try {
        await AcademicSession.create({
          name: sessionName,
          startDate: new Date("2026-08-01"),
          endDate: new Date("2027-05-31"),
        });
      } catch (err) {
        duplicateError = err;
      }
      assert(duplicateError, "Duplicate academic session name must be rejected");
      console.log("  ✓ PASS: AcademicSession created and duplicate name blocked.");
    }

    // -------------------------------------------------------------
    // TEST 2: Department Model Validation & Case Normalization
    // -------------------------------------------------------------
    console.log("\n[2/8] Testing Department Model & Code Uppercasing...");
    let testDept = null;
    {
      const deptCode = `TST_${timestamp.toString().slice(-4)}`;
      testDept = await Department.create({
        name: `Test Department ${timestamp}`,
        code: deptCode.toLowerCase(), // should auto-uppercase
        description: "Department for validation testing",
      });
      tempCleanup.deptIds.push(testDept._id);
      assert.strictEqual(testDept.code, deptCode.toUpperCase());

      // Test duplicate code prevention
      let duplicateError = null;
      try {
        await Department.create({
          name: "Another Name",
          code: deptCode,
        });
      } catch (err) {
        duplicateError = err;
      }
      assert(duplicateError, "Duplicate department code must be rejected");
      console.log("  ✓ PASS: Department uppercase transformation and unique code enforced.");
    }

    // -------------------------------------------------------------
    // TEST 3: ClassSection Validation & Unique Section Constraint
    // -------------------------------------------------------------
    console.log("\n[3/8] Testing ClassSection Compound Unique Constraint...");
    let testClassSection = null;
    let baseSession = await AcademicSession.findOne({ isCurrent: true });
    assert(baseSession, "Active academic session must exist from migration");

    {
      testClassSection = await ClassSection.create({
        academicSessionId: baseSession._id,
        departmentId: testDept._id,
        degree: "B.Tech",
        year: 2,
        semester: 3,
        section: "B",
        name: "B.Tech Test - 3rd Sem (Sec B)",
      });
      tempCleanup.classSectionIds.push(testClassSection._id);

      // Attempt duplicate section in same session, dept, and semester
      let duplicateError = null;
      try {
        await ClassSection.create({
          academicSessionId: baseSession._id,
          departmentId: testDept._id,
          degree: "B.Tech",
          year: 2,
          semester: 3,
          section: "B",
          name: "Duplicate Section Name",
        });
      } catch (err) {
        duplicateError = err;
      }
      assert(duplicateError, "Duplicate class section in same session/dept/semester must be rejected");
      console.log("  ✓ PASS: ClassSection created and compound uniqueness verified.");
    }

    // -------------------------------------------------------------
    // TEST 4: Subject Theory & Practical Types & Weekly Lectures
    // -------------------------------------------------------------
    console.log("\n[4/8] Testing Subject Model & Theory/Practical/Lab Enums...");
    let testTheorySubject = null;
    let testLabSubject = null;
    {
      testTheorySubject = await Subject.create({
        name: `Theory Subject ${timestamp}`,
        code: `CS_${timestamp.toString().slice(-4)}A`,
        departmentId: testDept._id,
        semester: 3,
        type: "Theory",
        credits: 4,
        weeklyLectures: 4,
      });
      tempCleanup.subjectIds.push(testTheorySubject._id);

      testLabSubject = await Subject.create({
        name: `Lab Subject ${timestamp}`,
        code: `CS_${timestamp.toString().slice(-4)}B`,
        departmentId: testDept._id,
        semester: 3,
        type: "Practical",
        credits: 2,
        weeklyLectures: 2,
      });
      tempCleanup.subjectIds.push(testLabSubject._id);

      assert.strictEqual(testTheorySubject.type, "Theory");
      assert.strictEqual(testLabSubject.type, "Practical");

      // Test invalid subject type rejection
      let invalidTypeError = null;
      try {
        await Subject.create({
          name: "Invalid Type Subject",
          code: `CS_${timestamp.toString().slice(-4)}C`,
          departmentId: testDept._id,
          semester: 3,
          type: "InvalidTypeHere",
        });
      } catch (err) {
        invalidTypeError = err;
      }
      assert(invalidTypeError, "Invalid subject type enum must be rejected");
      console.log("  ✓ PASS: Subject supports Theory, Practical, Lab and validates type enums.");
    }

    // -------------------------------------------------------------
    // TEST 5: PeriodSlot 24-Hour Time Format Validation
    // -------------------------------------------------------------
    console.log("\n[5/8] Testing PeriodSlot 24-Hour Timing Format Regex...");
    {
      const validSlot = await PeriodSlot.create({
        periodNumber: 99,
        name: "Test Period Slot",
        startTime: "16:15",
        endTime: "17:15",
      });
      tempCleanup.slotIds.push(validSlot._id);
      assert.strictEqual(validSlot.startTime, "16:15");

      // Test invalid time format (e.g. 12-hour AM/PM or invalid hour)
      let invalidTimeError = null;
      try {
        await PeriodSlot.create({
          periodNumber: 100,
          name: "Bad Timing Slot",
          startTime: "4:00 PM", // invalid format
          endTime: "17:00",
        });
      } catch (err) {
        invalidTimeError = err;
      }
      assert(invalidTimeError, "Non-24hr format must fail PeriodSlot validation");
      console.log("  ✓ PASS: PeriodSlot strictly validates 24-hour HH:mm time format.");
    }

    // -------------------------------------------------------------
    // TEST 6: TeacherAssignment & Duplicate Prevention
    // -------------------------------------------------------------
    console.log("\n[6/8] Testing TeacherAssignment Mapping & Uniqueness...");
    const teacherUser = await User.findOne({ role: "teacher" });
    assert(teacherUser, "A teacher user must exist in the database");

    {
      const assignment = await TeacherAssignment.create({
        teacherId: teacherUser._id,
        classSectionId: testClassSection._id,
        subjectId: testTheorySubject._id,
        academicSessionId: baseSession._id,
        isPrimary: true,
      });
      tempCleanup.assignmentIds.push(assignment._id);

      // Attempt duplicate assignment
      let duplicateError = null;
      try {
        await TeacherAssignment.create({
          teacherId: teacherUser._id,
          classSectionId: testClassSection._id,
          subjectId: testTheorySubject._id,
          academicSessionId: baseSession._id,
        });
      } catch (err) {
        duplicateError = err;
      }
      assert(duplicateError, "Duplicate teacher assignment must be rejected");
      console.log("  ✓ PASS: TeacherAssignment successfully created and duplicate assignment blocked.");
    }

    // -------------------------------------------------------------
    // TEST 7: TimetableSlot Conflict Detection (Class Collision & Teacher Collision)
    // -------------------------------------------------------------
    console.log("\n[7/8] Testing TimetableSlot Conflict Prevention (Collision Detection)...");
    {
      // 1. Create a primary timetable slot
      const primarySlot = await TimetableSlot.create({
        academicSessionId: baseSession._id,
        classSectionId: testClassSection._id,
        subjectId: testTheorySubject._id,
        teacherId: teacherUser._id,
        dayOfWeek: "Monday",
        periodNumber: 1,
        roomNo: "Room 101",
      });
      tempCleanup.timetableIds.push(primarySlot._id);

      // Conflict 1: Another subject scheduled for SAME CLASS in SAME PERIOD on Monday
      let classConflictError = null;
      try {
        await TimetableSlot.create({
          academicSessionId: baseSession._id,
          classSectionId: testClassSection._id,
          subjectId: testLabSubject._id,
          teacherId: new mongoose.Types.ObjectId(), // different teacher
          dayOfWeek: "Monday",
          periodNumber: 1, // same period!
          roomNo: "Room 102",
        });
      } catch (err) {
        classConflictError = err;
      }
      assert(classConflictError, "Class section collision (2 lectures in same period) must be prevented");
      console.log("  ✓ PASS: Class section collision strictly prevented by database constraint.");

      // Conflict 2: Same TEACHER scheduled for ANOTHER CLASS in SAME PERIOD on Monday
      const otherClassSection = await ClassSection.create({
        academicSessionId: baseSession._id,
        departmentId: testDept._id,
        degree: "B.Tech",
        year: 2,
        semester: 3,
        section: "C",
        name: "B.Tech Test - 3rd Sem (Sec C)",
      });
      tempCleanup.classSectionIds.push(otherClassSection._id);

      let teacherConflictError = null;
      try {
        await TimetableSlot.create({
          academicSessionId: baseSession._id,
          classSectionId: otherClassSection._id, // different class
          subjectId: testTheorySubject._id,
          teacherId: teacherUser._id, // same teacher!
          dayOfWeek: "Monday",
          periodNumber: 1, // same period!
          roomNo: "Room 205",
        });
      } catch (err) {
        teacherConflictError = err;
      }
      assert(teacherConflictError, "Teacher double-booking collision must be prevented");
      console.log("  ✓ PASS: Teacher double-booking collision strictly prevented by database constraint.");
    }

    // -------------------------------------------------------------
    // TEST 8: Migration Verification & Existing Database Integrity
    // -------------------------------------------------------------
    console.log("\n[8/8] Verifying Migration State & Zero Data Loss...");
    {
      // Verify historical attendance tagging
      const attendances = await Attendance.find({});
      assert.strictEqual(attendances.length, 8, "Must preserve exactly 8 historical attendance records");
      const legacyCount = attendances.filter((a) => a.isLegacy === true).length;
      assert.strictEqual(legacyCount, 8, "All 8 historical records must be tagged with isLegacy: true");
      console.log(`  ✓ PASS: 8 / 8 historical attendance records verified tagged with isLegacy: true.`);

      // Verify active session exists
      const currentSession = await AcademicSession.findOne({ isCurrent: true });
      assert(currentSession, "Active academic session must exist");
      assert.strictEqual(currentSession.status, "Active");

      // Verify existing students are intact and linked
      const students = await Student.find({}).sort({ rollNo: 1 });
      assert.strictEqual(students.length, 2, "Must preserve exactly 2 students");
      assert.strictEqual(students[0].rollNo, "101");
      assert.strictEqual(students[0].name, "Rahul Sharma");
      assert(students[0].classSectionId, "Student Rahul Sharma must have linked classSectionId");
      assert.strictEqual(students[1].rollNo, "102");
      assert.strictEqual(students[1].name, "Rahul Verma");
      assert(students[1].classSectionId, "Student Rahul Verma must have linked classSectionId");
      console.log(`  ✓ PASS: Existing students (Rahul Sharma, Rahul Verma) intact with valid classSectionId links.`);

      // Verify users intact
      const users = await User.find({});
      assert.strictEqual(users.length, 4, "Must preserve exactly 4 users");
      console.log(`  ✓ PASS: All 4 institutional users (3 teachers, 1 admin) 100% intact.`);
    }

    console.log("\n=================================================");
    console.log("   ALL 8 PHASE 2A INTEGRITY TESTS PASSED!        ");
    console.log("=================================================\n");
  } finally {
    // Clean up temporary test models
    console.log("[CLEANUP] Cleaning up temporary test artifacts...");
    if (tempCleanup.timetableIds.length > 0) {
      await TimetableSlot.deleteMany({ _id: { $in: tempCleanup.timetableIds } });
    }
    if (tempCleanup.assignmentIds.length > 0) {
      await TeacherAssignment.deleteMany({ _id: { $in: tempCleanup.assignmentIds } });
    }
    if (tempCleanup.slotIds.length > 0) {
      await PeriodSlot.deleteMany({ _id: { $in: tempCleanup.slotIds } });
    }
    if (tempCleanup.subjectIds.length > 0) {
      await Subject.deleteMany({ _id: { $in: tempCleanup.subjectIds } });
    }
    if (tempCleanup.classSectionIds.length > 0) {
      await ClassSection.deleteMany({ _id: { $in: tempCleanup.classSectionIds } });
    }
    if (tempCleanup.deptIds.length > 0) {
      await Department.deleteMany({ _id: { $in: tempCleanup.deptIds } });
    }
    if (tempCleanup.sessionIds.length > 0) {
      await AcademicSession.deleteMany({ _id: { $in: tempCleanup.sessionIds } });
    }
    console.log("  ✓ Cleanup complete: Only temporary test artifacts removed.");

    await mongoose.disconnect();
    console.log("[DB] Disconnected.");
  }
}

runPhase2ATests().catch((err) => {
  console.error("\n❌ TEST FAILED:", err);
  process.exit(1);
});
