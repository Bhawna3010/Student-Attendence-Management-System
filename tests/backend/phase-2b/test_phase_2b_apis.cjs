/**
 * Phase 2B Academic Hierarchy & Timetable REST APIs Integration Test Suite
 *
 * Validates:
 * 1. Admin CRUD permissions on Sessions, Departments, Classes, Subjects, Slots, Assignments, Timetable
 * 2. Teacher Read-Only permissions & Server-side Authorization Scoping (IDOR prevention)
 * 3. Unauthenticated request rejection (HTTP 401)
 * 4. Invalid ObjectId format handling (HTTP 400)
 * 5. Duplicate record prevention (HTTP 409)
 * 6. Period timing & date range validations (HTTP 400)
 * 7. Timetable Collision Detection:
 *    - Classroom collision (2 subjects in same class in same period) -> HTTP 409
 *    - Teacher double-booking (same teacher in 2 classes in same period) -> HTTP 409
 * 8. Soft-deletion behavior (status: Inactive / Archived / Cancelled)
 * 9. Existing login and database record preservation
 */

try {
  require("node:dns/promises").setServers(["1.1.1.1", "8.8.8.8"]);
} catch (e) {}

const path = require("path");
require("../../helpers/testEnv.cjs");
const http = require("http");
const assert = require("assert");
const mongoose = require("mongoose");
const jwt = require("jsonwebtoken");

const app = require("../../../backend/server.js");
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

async function runPhase2BTests() {
  console.log("=================================================");
  console.log("   PHASE 2B: ACADEMIC & TIMETABLE APIS AUDIT     ");
  console.log("=================================================\n");

  const server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, resolve));
  const port = server.address().port;
  const baseUrl = `http://127.0.0.1:${port}`;
  console.log(`[INIT] Test Server running at ${baseUrl}`);

  if (mongoose.connection.readyState === 0) {
    await mongoose.connect(process.env.MONGO_URI);
  } else if (mongoose.connection.readyState === 2) {
    await new Promise((resolve, reject) => {
      if (mongoose.connection.readyState === 1) return resolve();
      mongoose.connection.once("connected", resolve);
      mongoose.connection.once("error", reject);
    });
  }

  const cleanup = {
    sessionIds: [],
    deptIds: [],
    classSectionIds: [],
    subjectIds: [],
    periodSlotIds: [],
    assignmentIds: [],
    timetableIds: [],
  };

  try {
    const timestamp = Date.now();

    // 1. Fetch real admin and teacher users to issue authenticated tokens
    const adminDoc = await User.findOne({ role: "admin" });
    assert(adminDoc, "Admin user must exist in database");
    const adminToken = jwt.sign(
      { userId: adminDoc._id, email: adminDoc.email, role: "admin" },
      process.env.JWT_SECRET,
      { expiresIn: "1h" }
    );

    const teacherDoc = await User.findOne({
      email: new RegExp("^Bhawna@geetauniversity\\.edu\\.in$", "i"),
      role: "teacher",
    });
    assert(teacherDoc, "Teacher user must exist in database");
    const teacherToken = jwt.sign(
      { userId: teacherDoc._id, email: teacherDoc.email, role: "teacher" },
      process.env.JWT_SECRET,
      { expiresIn: "1h" }
    );

    const studentToken = jwt.sign(
      { userId: "6af000000000000000000001", email: "student_test@example.com", role: "student" },
      process.env.JWT_SECRET,
      { expiresIn: "1h" }
    );

    // -------------------------------------------------------------
    // TEST 1: Academic Sessions API (Admin CRUD vs Teacher vs Unauth)
    // -------------------------------------------------------------
    console.log("\n[1/8] Testing Academic Sessions API...");
    let testSessionId = null;
    {
      const sessionName = `Session_${timestamp}`;

      // A. Unauthenticated rejection (401)
      const unauthRes = await fetch(`${baseUrl}/api/academic/sessions`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: sessionName, startDate: "2026-08-01", endDate: "2027-05-31" }),
      });
      assert.strictEqual(unauthRes.status, 401, "Unauthenticated request must return 401");

      // B. Teacher rejection (403)
      const teacherRes = await fetch(`${baseUrl}/api/academic/sessions`, {
        method: "POST",
        headers: { Authorization: `Bearer ${teacherToken}`, "Content-Type": "application/json" },
        body: JSON.stringify({ name: sessionName, startDate: "2026-08-01", endDate: "2027-05-31" }),
      });
      assert.strictEqual(teacherRes.status, 403, "Teacher must not be allowed to create session (403)");

      // C. Date range validation: startDate >= endDate (400)
      const invalidDateRes = await fetch(`${baseUrl}/api/academic/sessions`, {
        method: "POST",
        headers: { Authorization: `Bearer ${adminToken}`, "Content-Type": "application/json" },
        body: JSON.stringify({ name: sessionName, startDate: "2027-05-31", endDate: "2026-08-01" }),
      });
      assert.strictEqual(invalidDateRes.status, 400, "Invalid date range must return 400");

      // D. Admin creates session (201)
      const createRes = await fetch(`${baseUrl}/api/academic/sessions`, {
        method: "POST",
        headers: { Authorization: `Bearer ${adminToken}`, "Content-Type": "application/json" },
        body: JSON.stringify({ name: sessionName, startDate: "2026-08-01", endDate: "2027-05-31", isCurrent: false }),
      });
      assert.strictEqual(createRes.status, 201);
      const createData = await createRes.json();
      testSessionId = createData.session._id;
      cleanup.sessionIds.push(testSessionId);

      // E. Duplicate session name (409)
      const dupRes = await fetch(`${baseUrl}/api/academic/sessions`, {
        method: "POST",
        headers: { Authorization: `Bearer ${adminToken}`, "Content-Type": "application/json" },
        body: JSON.stringify({ name: sessionName, startDate: "2026-08-01", endDate: "2027-05-31" }),
      });
      assert.strictEqual(dupRes.status, 409, "Duplicate session name must return 409 Conflict");

      // F. Teacher can list sessions (200)
      const listRes = await fetch(`${baseUrl}/api/academic/sessions`, {
        headers: { Authorization: `Bearer ${teacherToken}` },
      });
      assert.strictEqual(listRes.status, 200, "Teacher can view sessions");

      // G. Admin updates session (200)
      const updateRes = await fetch(`${baseUrl}/api/academic/sessions/${testSessionId}`, {
        method: "PUT",
        headers: { Authorization: `Bearer ${adminToken}`, "Content-Type": "application/json" },
        body: JSON.stringify({ status: "Upcoming" }),
      });
      assert.strictEqual(updateRes.status, 200);

      // H. Admin soft-deletes session (200, status: Archived)
      const delRes = await fetch(`${baseUrl}/api/academic/sessions/${testSessionId}`, {
        method: "DELETE",
        headers: { Authorization: `Bearer ${adminToken}` },
      });
      assert.strictEqual(delRes.status, 200);
      const delData = await delRes.json();
      assert.strictEqual(delData.session.status, "Archived");

      console.log("  ✓ PASS: Academic Sessions CRUD, validations, permissions, and soft-delete verified.");
    }

    // -------------------------------------------------------------
    // TEST 2: Departments API
    // -------------------------------------------------------------
    console.log("\n[2/8] Testing Departments API...");
    let testDeptId = null;
    let deptCode = `D_${timestamp.toString().slice(-4)}`;
    {
      // A. Admin creates department with lowercase code (auto-uppercases)
      const createRes = await fetch(`${baseUrl}/api/academic/departments`, {
        method: "POST",
        headers: { Authorization: `Bearer ${adminToken}`, "Content-Type": "application/json" },
        body: JSON.stringify({ name: `Dept ${timestamp}`, code: deptCode.toLowerCase(), description: "Test Dept" }),
      });
      assert.strictEqual(createRes.status, 201);
      const createData = await createRes.json();
      testDeptId = createData.department._id;
      cleanup.deptIds.push(testDeptId);
      assert.strictEqual(createData.department.code, deptCode.toUpperCase());

      // B. Duplicate department code (409)
      const dupRes = await fetch(`${baseUrl}/api/academic/departments`, {
        method: "POST",
        headers: { Authorization: `Bearer ${adminToken}`, "Content-Type": "application/json" },
        body: JSON.stringify({ name: "Another Dept", code: deptCode }),
      });
      assert.strictEqual(dupRes.status, 409);

      // C. Teacher cannot create department (403)
      const teacherRes = await fetch(`${baseUrl}/api/academic/departments`, {
        method: "POST",
        headers: { Authorization: `Bearer ${teacherToken}`, "Content-Type": "application/json" },
        body: JSON.stringify({ name: "Teacher Dept", code: "TCH" }),
      });
      assert.strictEqual(teacherRes.status, 403);

      // D. Soft delete department
      const delRes = await fetch(`${baseUrl}/api/academic/departments/${testDeptId}`, {
        method: "DELETE",
        headers: { Authorization: `Bearer ${adminToken}` },
      });
      assert.strictEqual(delRes.status, 200);
      const delData = await delRes.json();
      assert.strictEqual(delData.department.status, "Inactive");

      // Re-activate for downstream tests
      await Department.findByIdAndUpdate(testDeptId, { status: "Active" });

      console.log("  ✓ PASS: Departments CRUD, uppercase normalization, duplicate guard verified.");
    }

    // -------------------------------------------------------------
    // TEST 3: Class Sections API & Teacher Scoping (IDOR Prevention)
    // -------------------------------------------------------------
    console.log("\n[3/8] Testing Class Sections API & Teacher Scoping...");
    let testClassId = null;
    const baseSession = await AcademicSession.findOne({ isCurrent: true });
    assert(baseSession, "Active academic session must exist");

    {
      // A. Admin creates class section (201)
      const createRes = await fetch(`${baseUrl}/api/academic/classes`, {
        method: "POST",
        headers: { Authorization: `Bearer ${adminToken}`, "Content-Type": "application/json" },
        body: JSON.stringify({
          academicSessionId: baseSession._id,
          departmentId: testDeptId,
          degree: "B.Tech",
          year: 2,
          semester: 4,
          section: "A",
          name: `B.Tech IT - 4th Sem (Sec A) ${timestamp}`,
          capacity: 50,
        }),
      });
      assert.strictEqual(createRes.status, 201);
      const createData = await createRes.json();
      testClassId = createData.classSection._id;
      cleanup.classSectionIds.push(testClassId);

      // B. Duplicate section in same semester/department (409)
      const dupRes = await fetch(`${baseUrl}/api/academic/classes`, {
        method: "POST",
        headers: { Authorization: `Bearer ${adminToken}`, "Content-Type": "application/json" },
        body: JSON.stringify({
          academicSessionId: baseSession._id,
          departmentId: testDeptId,
          degree: "B.Tech",
          year: 2,
          semester: 4,
          section: "A",
        }),
      });
      assert.strictEqual(dupRes.status, 409);

      // C. TEACHER SCOPING AUDIT:
      // Teacher is NOT yet assigned to this class section -> must NOT see it in their class list
      const teacherListRes = await fetch(`${baseUrl}/api/academic/classes`, {
        headers: { Authorization: `Bearer ${teacherToken}` },
      });
      assert.strictEqual(teacherListRes.status, 200);
      const teacherClasses = await teacherListRes.json();
      const hasUnassignedClass = teacherClasses.some((c) => c._id === testClassId);
      assert.strictEqual(hasUnassignedClass, false, "Teacher must NOT see unassigned class section in list");

      // D. IDOR AUDIT: Teacher requests unassigned class details directly -> MUST RETURN 403 FORBIDDEN
      const idorRes = await fetch(`${baseUrl}/api/academic/classes/${testClassId}`, {
        headers: { Authorization: `Bearer ${teacherToken}` },
      });
      assert.strictEqual(idorRes.status, 403, "Teacher accessing unassigned class section must return 403 Forbidden");

      // E. IDOR AUDIT: Teacher requests students of unassigned class section -> MUST RETURN 403 FORBIDDEN
      const idorStudentsRes = await fetch(`${baseUrl}/api/academic/classes/${testClassId}/students`, {
        headers: { Authorization: `Bearer ${teacherToken}` },
      });
      assert.strictEqual(idorStudentsRes.status, 403, "Teacher accessing unassigned class students must return 403 Forbidden");

      console.log("  ✓ PASS: ClassSection created; teacher scoping and IDOR prevention 100% verified.");
    }

    // -------------------------------------------------------------
    // TEST 4: Subjects API (Theory, Practical & Scoping)
    // -------------------------------------------------------------
    console.log("\n[4/8] Testing Subjects API...");
    let testSubjectId = null;
    const subjectCode = `CS_${timestamp.toString().slice(-4)}`;
    {
      // A. Admin creates Theory subject
      const createRes = await fetch(`${baseUrl}/api/academic/subjects`, {
        method: "POST",
        headers: { Authorization: `Bearer ${adminToken}`, "Content-Type": "application/json" },
        body: JSON.stringify({
          name: `Discrete Mathematics ${timestamp}`,
          code: subjectCode,
          departmentId: testDeptId,
          semester: 4,
          type: "Theory",
          credits: 4,
          weeklyLectures: 3,
        }),
      });
      assert.strictEqual(createRes.status, 201);
      const createData = await createRes.json();
      testSubjectId = createData.subject._id;
      cleanup.subjectIds.push(testSubjectId);

      // B. Duplicate code in same department (409)
      const dupRes = await fetch(`${baseUrl}/api/academic/subjects`, {
        method: "POST",
        headers: { Authorization: `Bearer ${adminToken}`, "Content-Type": "application/json" },
        body: JSON.stringify({
          name: "Duplicate Code Subject",
          code: subjectCode,
          departmentId: testDeptId,
          semester: 4,
        }),
      });
      assert.strictEqual(dupRes.status, 409);

      // C. Teacher cannot view unassigned subject directly (403)
      const idorSubjectRes = await fetch(`${baseUrl}/api/academic/subjects/${testSubjectId}`, {
        headers: { Authorization: `Bearer ${teacherToken}` },
      });
      assert.strictEqual(idorSubjectRes.status, 403, "Teacher cannot access unassigned subject (403)");

      console.log("  ✓ PASS: Subject created; duplicate prevention and teacher scoping verified.");
    }

    // -------------------------------------------------------------
    // TEST 5: Period Slots API
    // -------------------------------------------------------------
    console.log("\n[5/8] Testing Period Slots API & Timing Validations...");
    let testPeriodSlotId = null;
    const testPeriodNum = 88;
    {
      // A. Invalid timing format (400)
      const badFormatRes = await fetch(`${baseUrl}/api/academic/period-slots`, {
        method: "POST",
        headers: { Authorization: `Bearer ${adminToken}`, "Content-Type": "application/json" },
        body: JSON.stringify({ periodNumber: testPeriodNum, name: "Bad Timing", startTime: "25:00", endTime: "26:00" }),
      });
      assert.strictEqual(badFormatRes.status, 400);

      // B. startTime >= endTime (400)
      const invertedRes = await fetch(`${baseUrl}/api/academic/period-slots`, {
        method: "POST",
        headers: { Authorization: `Bearer ${adminToken}`, "Content-Type": "application/json" },
        body: JSON.stringify({ periodNumber: testPeriodNum, name: "Inverted", startTime: "14:00", endTime: "13:00" }),
      });
      assert.strictEqual(invertedRes.status, 400);

      // C. Valid Period Slot creation (201)
      const createRes = await fetch(`${baseUrl}/api/academic/period-slots`, {
        method: "POST",
        headers: { Authorization: `Bearer ${adminToken}`, "Content-Type": "application/json" },
        body: JSON.stringify({ periodNumber: testPeriodNum, name: "Evening Lab Slot", startTime: "16:00", endTime: "17:00" }),
      });
      assert.strictEqual(createRes.status, 201);
      const createData = await createRes.json();
      testPeriodSlotId = createData.slot._id;
      cleanup.periodSlotIds.push(testPeriodSlotId);

      // D. Teacher can view period slots (200)
      const listRes = await fetch(`${baseUrl}/api/academic/period-slots`, {
        headers: { Authorization: `Bearer ${teacherToken}` },
      });
      assert.strictEqual(listRes.status, 200);

      console.log("  ✓ PASS: PeriodSlot timing validations, format regex, and permissions verified.");
    }

    // -------------------------------------------------------------
    // TEST 6: Teacher Assignments API & Authorization Unlock
    // -------------------------------------------------------------
    console.log("\n[6/8] Testing Teacher Assignments API & Dynamic Scoping Unlock...");
    let testAssignmentId = null;
    {
      // A. Admin assigns teacher to class & subject
      const assignRes = await fetch(`${baseUrl}/api/academic/teacher-assignments`, {
        method: "POST",
        headers: { Authorization: `Bearer ${adminToken}`, "Content-Type": "application/json" },
        body: JSON.stringify({
          teacherId: teacherDoc._id,
          classSectionId: testClassId,
          subjectId: testSubjectId,
          academicSessionId: baseSession._id,
          isPrimary: true,
        }),
      });
      assert.strictEqual(assignRes.status, 201);
      const assignData = await assignRes.json();
      testAssignmentId = assignData.assignment._id;
      cleanup.assignmentIds.push(testAssignmentId);

      // B. Duplicate assignment (409)
      const dupRes = await fetch(`${baseUrl}/api/academic/teacher-assignments`, {
        method: "POST",
        headers: { Authorization: `Bearer ${adminToken}`, "Content-Type": "application/json" },
        body: JSON.stringify({
          teacherId: teacherDoc._id,
          classSectionId: testClassId,
          subjectId: testSubjectId,
          academicSessionId: baseSession._id,
        }),
      });
      assert.strictEqual(dupRes.status, 409);

      // C. Dynamic Authorization Verification:
      // Now that the teacher IS assigned to this class, they CAN view the class details!
      const classRes = await fetch(`${baseUrl}/api/academic/classes/${testClassId}`, {
        headers: { Authorization: `Bearer ${teacherToken}` },
      });
      assert.strictEqual(classRes.status, 200, "Assigned teacher must now be allowed to view class details");

      // D. Dynamic Authorization Verification for subject:
      const subjectRes = await fetch(`${baseUrl}/api/academic/subjects/${testSubjectId}`, {
        headers: { Authorization: `Bearer ${teacherToken}` },
      });
      assert.strictEqual(subjectRes.status, 200, "Assigned teacher must now be allowed to view subject details");

      // E. Teacher fetches own assignments (200)
      const myAssignmentsRes = await fetch(`${baseUrl}/api/academic/teacher-assignments`, {
        headers: { Authorization: `Bearer ${teacherToken}` },
      });
      assert.strictEqual(myAssignmentsRes.status, 200);
      const myAssignments = await myAssignmentsRes.json();
      assert(myAssignments.length >= 1);
      assert(myAssignments.every((a) => a.teacherId?._id?.toString() === teacherDoc._id.toString()));

      console.log("  ✓ PASS: Teacher assigned; scoping unlocked dynamically for class and subject.");
    }

    // -------------------------------------------------------------
    // TEST 7: Timetable Slots & Conflict Detection (409 Conflict)
    // -------------------------------------------------------------
    console.log("\n[7/8] Testing Timetable Collision Prevention (Class & Teacher Conflicts)...");
    let testTimetableId = null;
    {
      // A. Admin schedules primary timetable slot: Monday, Period 88
      const scheduleRes = await fetch(`${baseUrl}/api/timetable`, {
        method: "POST",
        headers: { Authorization: `Bearer ${adminToken}`, "Content-Type": "application/json" },
        body: JSON.stringify({
          academicSessionId: baseSession._id,
          classSectionId: testClassId,
          subjectId: testSubjectId,
          teacherId: teacherDoc._id,
          dayOfWeek: "Monday",
          periodNumber: testPeriodNum,
          roomNo: "Room 303",
        }),
      });
      assert.strictEqual(scheduleRes.status, 201);
      const scheduleData = await scheduleRes.json();
      testTimetableId = scheduleData.slot._id;
      cleanup.timetableIds.push(testTimetableId);

      // B. CONFLICT 1: Classroom Collision
      // Attempt to schedule ANOTHER lecture for the SAME class during Monday Period 88
      const classConflictRes = await fetch(`${baseUrl}/api/timetable`, {
        method: "POST",
        headers: { Authorization: `Bearer ${adminToken}`, "Content-Type": "application/json" },
        body: JSON.stringify({
          academicSessionId: baseSession._id,
          classSectionId: testClassId, // same class!
          subjectId: testSubjectId,
          teacherId: adminDoc._id, // different teacher
          dayOfWeek: "Monday",
          periodNumber: testPeriodNum, // same period!
          roomNo: "Room 304",
        }),
      });
      assert.strictEqual(classConflictRes.status, 409, "Classroom collision must return HTTP 409 Conflict");
      const classConflictData = await classConflictRes.json();
      assert(classConflictData.message.includes("Classroom Collision"));

      // C. CONFLICT 2: Teacher Double-Booking
      // Attempt to schedule the SAME teacher for ANOTHER class during Monday Period 88
      const anotherClass = await ClassSection.create({
        academicSessionId: baseSession._id,
        departmentId: testDeptId,
        degree: "B.Tech",
        year: 2,
        semester: 4,
        section: "B",
        name: `B.Tech IT - 4th Sem (Sec B) ${timestamp}`,
      });
      cleanup.classSectionIds.push(anotherClass._id);

      const teacherConflictRes = await fetch(`${baseUrl}/api/timetable`, {
        method: "POST",
        headers: { Authorization: `Bearer ${adminToken}`, "Content-Type": "application/json" },
        body: JSON.stringify({
          academicSessionId: baseSession._id,
          classSectionId: anotherClass._id, // different class!
          subjectId: testSubjectId,
          teacherId: teacherDoc._id, // same teacher!
          dayOfWeek: "Monday",
          periodNumber: testPeriodNum, // same period!
          roomNo: "Room 305",
        }),
      });
      assert.strictEqual(teacherConflictRes.status, 409, "Teacher double-booking must return HTTP 409 Conflict");
      const teacherConflictData = await teacherConflictRes.json();
      assert(teacherConflictData.message.includes("Teacher Collision"));

      // D. Teacher views own schedule (200)
      const myScheduleRes = await fetch(`${baseUrl}/api/timetable/my-schedule`, {
        headers: { Authorization: `Bearer ${teacherToken}` },
      });
      assert.strictEqual(myScheduleRes.status, 200);
      const myScheduleData = await myScheduleRes.json();
      assert.strictEqual(myScheduleData.teacherId, teacherDoc._id.toString());
      assert(myScheduleData.scheduleByDay.Monday.length >= 1);

      // E. Class Timetable Matrix (200)
      const classMatrixRes = await fetch(`${baseUrl}/api/timetable/class/${testClassId}`, {
        headers: { Authorization: `Bearer ${teacherToken}` },
      });
      assert.strictEqual(classMatrixRes.status, 200);
      const classMatrixData = await classMatrixRes.json();
      assert.strictEqual(classMatrixData.classSection.id, testClassId.toString());

      // F. Soft cancel timetable slot
      const cancelRes = await fetch(`${baseUrl}/api/timetable/${testTimetableId}`, {
        method: "DELETE",
        headers: { Authorization: `Bearer ${adminToken}` },
      });
      assert.strictEqual(cancelRes.status, 200);
      const cancelData = await cancelRes.json();
      assert.strictEqual(cancelData.slot.status, "Cancelled");

      console.log("  ✓ PASS: Classroom collisions & teacher double-booking strictly blocked with HTTP 409.");
    }

    // -------------------------------------------------------------
    // TEST 8: Invalid ObjectId Handling Across All Endpoints
    // -------------------------------------------------------------
    console.log("\n[8/8] Testing Malformed ObjectId & Non-Existent ID Handling...");
    {
      const endpoints = [
        "/api/academic/sessions/invalid-id-here",
        "/api/academic/departments/invalid-id-here",
        "/api/academic/classes/invalid-id-here",
        "/api/academic/subjects/invalid-id-here",
        "/api/academic/period-slots/invalid-id-here",
        "/api/academic/teacher-assignments/invalid-id-here",
        "/api/timetable/invalid-id-here",
      ];

      for (const endpoint of endpoints) {
        const res = await fetch(`${baseUrl}${endpoint}`, {
          headers: { Authorization: `Bearer ${adminToken}` },
        });
        assert.strictEqual(res.status, 400, `Endpoint ${endpoint} must reject malformed ID with 400`);
      }

      // Non-existent valid ObjectId (404)
      const nonExistentId = "6af000000000000000000099";
      const notFoundRes = await fetch(`${baseUrl}/api/academic/classes/${nonExistentId}`, {
        headers: { Authorization: `Bearer ${adminToken}` },
      });
      assert.strictEqual(notFoundRes.status, 404, "Non-existent ObjectId must return 404");

      console.log("  ✓ PASS: All malformed ObjectIds rejected (400) and non-existent IDs return 404.");
    }

    console.log("\n=================================================");
    console.log("   ALL 8 PHASE 2B REST API AUDIT TESTS PASSED!   ");
    console.log("=================================================\n");
  } finally {
    console.log("[CLEANUP] Cleaning up temporary test artifacts...");
    if (cleanup.timetableIds.length > 0) {
      await TimetableSlot.deleteMany({ _id: { $in: cleanup.timetableIds } });
    }
    if (cleanup.assignmentIds.length > 0) {
      await TeacherAssignment.deleteMany({ _id: { $in: cleanup.assignmentIds } });
    }
    if (cleanup.periodSlotIds.length > 0) {
      await PeriodSlot.deleteMany({ _id: { $in: cleanup.periodSlotIds } });
    }
    if (cleanup.subjectIds.length > 0) {
      await Subject.deleteMany({ _id: { $in: cleanup.subjectIds } });
    }
    if (cleanup.classSectionIds.length > 0) {
      await ClassSection.deleteMany({ _id: { $in: cleanup.classSectionIds } });
    }
    if (cleanup.deptIds.length > 0) {
      await Department.deleteMany({ _id: { $in: cleanup.deptIds } });
    }
    if (cleanup.sessionIds.length > 0) {
      await AcademicSession.deleteMany({ _id: { $in: cleanup.sessionIds } });
    }
    console.log("  ✓ Cleanup complete.");

    server.close();
    await mongoose.disconnect();
  }
}

runPhase2BTests().catch((err) => {
  console.error("\n❌ TEST FAILED:", err);
  process.exit(1);
});
