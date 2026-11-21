/**
 * Phase 2E Step 3: Interactive Weekly Timetable Manager Integration Test Suite
 *
 * Verifies all 17 required scenarios:
 * 1. Admin can retrieve timetable (GET /api/timetable).
 * 2. Admin can create a valid timetable slot (POST /api/timetable).
 * 3. Admin can update a timetable slot (PUT /api/timetable/:id).
 * 4. Admin can delete a test timetable slot (DELETE /api/timetable/:id).
 * 5. Unauthenticated access is rejected (HTTP 401 Unauthorized).
 * 6. Teacher cannot create timetable entries (HTTP 403 Forbidden).
 * 7. Teacher cannot update timetable entries (HTTP 403 Forbidden).
 * 8. Teacher cannot delete timetable entries (HTTP 403 Forbidden).
 * 9. Student cannot modify timetable entries (HTTP 403 Forbidden).
 * 10. Duplicate class-period conflict is rejected (HTTP 409 Conflict).
 * 11. Teacher-period conflict is rejected (HTTP 409 Conflict).
 * 12. Room-period conflict is rejected (HTTP 409 Conflict).
 * 13. Invalid teacher assignment is rejected (HTTP 400 Bad Request).
 * 14. Invalid ObjectId is rejected (HTTP 400 Bad Request).
 * 15. Inactive session/class and break periods rejected (HTTP 400 Bad Request).
 * 16. Teacher timetable results are properly scoped (Teacher sees own lectures, IDOR blocked).
 * 17. Existing timetable records remain intact post-test.
 */

try {
  require("node:dns/promises").setServers(["1.1.1.1", "8.8.8.8"]);
} catch (e) {}

const path = require("path");
const http = require("http");
require("../../helpers/testEnv.cjs");
const mongoose = require("mongoose");
const jwt = require("jsonwebtoken");

const app = require("../../../backend/server");
const User = require("../../../backend/models/User");
const Student = require("../../../backend/models/Student");
const AcademicSession = require("../../../backend/models/AcademicSession");
const ClassSection = require("../../../backend/models/ClassSection");
const Department = require("../../../backend/models/Department");
const Subject = require("../../../backend/models/Subject");
const PeriodSlot = require("../../../backend/models/PeriodSlot");
const TeacherAssignment = require("../../../backend/models/TeacherAssignment");
const TimetableSlot = require("../../../backend/models/TimetableSlot");
const Attendance = require("../../../backend/models/Attendance");

let server;
let baseUrl;

let adminToken;
let teacherBhawnaToken;
let teacherAmitToken;
let studentToken;

let activeSession;
let cseDept;
let classSecA;
let subjectCS101;
let teacherBhawna;
let teacherAmit;
let liveStudent1;

// Test Artifact Tracking for Guaranteed Cleanup
const cleanup = {
  timetableSlotIds: [],
  assignmentIds: [],
  periodSlotIds: [],
  subjectIds: [],
  classSectionIds: [],
  sessionIds: [],
};

let totalAssertions = 0;
function assert(condition, message) {
  if (!condition) {
    throw new Error(`Assertion Failed: ${message}`);
  }
  totalAssertions++;
}

async function runTimetableTests() {
  console.log("==================================================================");
  console.log("🧪 STARTING PHASE 2E STEP 3: TIMETABLE MANAGER 17-SCENARIO SUITE");
  console.log("==================================================================\n");

  if (mongoose.connection.readyState === 0) {
    await mongoose.connect(process.env.MONGO_URI);
  }
  server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, resolve));
  baseUrl = `http://127.0.0.1:${server.address().port}`;
  console.log(`[INIT] Test Server running at ${baseUrl}\n`);

  let initUsers, initStudents, initAttendances, initLegacy, initSessions, initDepts, initClasses, initSubjects, initSlots, initAssignments, initTimetable;

  try {
    const timestamp = Date.now();

    // -------------------------------------------------------------
    // BASELINE VERIFICATION & TOKEN SETUP
    // -------------------------------------------------------------
    activeSession =
      (await AcademicSession.findOne({ isCurrent: true })) ||
      (await AcademicSession.findOne({ status: "Active" }));
    assert(activeSession, "Active academic session must exist");

    cseDept = await Department.findOne({ code: "CSE" });
    assert(cseDept, "CSE Department must exist");

    classSecA = await ClassSection.findOne({ name: "B.Tech CSE - Sec A" });
    assert(classSecA, "Class Section B.Tech CSE - Sec A must exist");

    subjectCS101 = await Subject.findOne({ code: "CS101" });
    assert(subjectCS101, "Subject CS101 must exist");

    teacherBhawna = await User.findOne({
      email: new RegExp("^Bhawna@geetauniversity\\.edu\\.in$", "i"),
    });
    assert(teacherBhawna, "Teacher Bhawna must exist");

    teacherAmit = await User.findOne({ email: "amit@example.com" });
    assert(teacherAmit, "Teacher Amit must exist");

    const adminUser = await User.findOne({ role: "admin" });
    assert(adminUser, "Admin user must exist");

    liveStudent1 = await Student.findOne({ rollNo: "101" });
    assert(liveStudent1, "Live student 101 must exist");

    // Existing Institutional Timetable Slot
    const origSlot = await TimetableSlot.findOne({
      academicSessionId: activeSession._id,
      dayOfWeek: "Monday",
      periodNumber: 1,
      status: "Active",
    });
    assert(origSlot, "Original institutional timetable slot (Monday Period 1) must exist");

    // Generate JWT Tokens
    adminToken = jwt.sign(
      { userId: adminUser._id.toString(), email: adminUser.email, role: "admin" },
      process.env.JWT_SECRET,
      { expiresIn: "1h" }
    );

    teacherBhawnaToken = jwt.sign(
      {
        userId: teacherBhawna._id.toString(),
        email: teacherBhawna.email,
        role: "teacher",
      },
      process.env.JWT_SECRET,
      { expiresIn: "1h" }
    );

    teacherAmitToken = jwt.sign(
      {
        userId: teacherAmit._id.toString(),
        email: teacherAmit.email,
        role: "teacher",
      },
      process.env.JWT_SECRET,
      { expiresIn: "1h" }
    );

    studentToken = jwt.sign(
      {
        userId: liveStudent1._id.toString(),
        email: liveStudent1.email,
        role: "student",
      },
      process.env.JWT_SECRET,
      { expiresIn: "1h" }
    );

    // Initial Baseline Counts
    initUsers = await User.countDocuments();
    initStudents = await Student.countDocuments();
    initAttendances = await Attendance.countDocuments();
    initLegacy = await Attendance.countDocuments({ isLegacy: true });
    initSessions = await AcademicSession.countDocuments();
    initDepts = await Department.countDocuments();
    initClasses = await ClassSection.countDocuments();
    initSubjects = await Subject.countDocuments();
    initSlots = await PeriodSlot.countDocuments();
    initAssignments = await TeacherAssignment.countDocuments();
    initTimetable = await TimetableSlot.countDocuments();

    assert(initUsers >= 4, `Expected at least 4 baseline users, got ${initUsers}`);
    assert(initStudents >= 2, `Expected at least 2 baseline students, got ${initStudents}`);
    assert(initAttendances >= 8, `Expected at least 8 baseline attendances, got ${initAttendances}`);
    assert(initTimetable >= 1, `Expected at least 1 baseline timetable slot, got ${initTimetable}`);

    console.log(`  ✓ Baseline recorded: Users=${initUsers}, Students=${initStudents}, Attendances=${initAttendances}, Timetables=${initTimetable}.\n`);

    // -------------------------------------------------------------
    // FIXTURE SETUP FOR STEP 3 TESTING
    // -------------------------------------------------------------
    // Secondary class section in active session
    const testClassB = await ClassSection.create({
      academicSessionId: activeSession._id,
      departmentId: cseDept._id,
      degree: "B.Tech",
      year: 1,
      semester: 1,
      section: "B",
      name: `TEST B.Tech CSE - Sec B ${timestamp}`,
      status: "Active",
    });
    cleanup.classSectionIds.push(testClassB._id);

    // Secondary subject
    const testSubjectDataStruct = await Subject.create({
      academicSessionId: activeSession._id,
      departmentId: cseDept._id,
      name: `Data Structures Test ${timestamp}`,
      code: `CS${String(timestamp).slice(-4)}`,
      type: "Theory",
      credits: 4,
      weeklyLectures: 4,
      semester: 1,
      status: "Active",
    });
    cleanup.subjectIds.push(testSubjectDataStruct._id);

    // Period Slots: Active Period 91 and Break Period 92
    const testPeriodSlot91 = await PeriodSlot.create({
      periodNumber: 91,
      name: "Period 91 (Test Slot)",
      startTime: "16:00",
      endTime: "16:50",
      isBreak: false,
      status: "Active",
    });
    cleanup.periodSlotIds.push(testPeriodSlot91._id);

    const testBreakSlot92 = await PeriodSlot.create({
      periodNumber: 92,
      name: "Tea Break 92 (Test Break)",
      startTime: "16:50",
      endTime: "17:10",
      isBreak: true,
      status: "Active",
    });
    cleanup.periodSlotIds.push(testBreakSlot92._id);

    // Inactive Class & Archived Session for negative testing
    const testArchivedSession = await AcademicSession.create({
      name: `TEST-ARCHIVED-SESSION-${timestamp}`,
      startDate: new Date("2020-01-01"),
      endDate: new Date("2020-12-31"),
      status: "Archived",
    });
    cleanup.sessionIds.push(testArchivedSession._id);

    const testInactiveClass = await ClassSection.create({
      academicSessionId: activeSession._id,
      departmentId: cseDept._id,
      degree: "B.Tech",
      year: 2,
      semester: 3,
      section: "W",
      name: `TEST B.Tech CSE - Inactive ${timestamp}`,
      status: "Archived",
    });
    cleanup.classSectionIds.push(testInactiveClass._id);

    // Active Teacher Assignment for Bhawna in Class A with CS101
    // (Bhawna is already assigned in seed, but we also assign Amit to testClassB with testSubjectDataStruct)
    const assignmentAmit = await TeacherAssignment.create({
      teacherId: teacherAmit._id,
      classSectionId: testClassB._id,
      subjectId: testSubjectDataStruct._id,
      academicSessionId: activeSession._id,
      isPrimary: true,
      status: "Active",
    });
    cleanup.assignmentIds.push(assignmentAmit._id);

    // Also assign Bhawna to testClassB with CS101 for multi-class assignment tests
    const assignmentBhawnaClassB = await TeacherAssignment.create({
      teacherId: teacherBhawna._id,
      classSectionId: testClassB._id,
      subjectId: subjectCS101._id,
      academicSessionId: activeSession._id,
      isPrimary: true,
      status: "Active",
    });
    cleanup.assignmentIds.push(assignmentBhawnaClassB._id);

    let testSlotId1;
    let testSlotId2;

    // -------------------------------------------------------------
    // SCENARIO 1: Admin Can Retrieve Timetable
    // -------------------------------------------------------------
    console.log("▶ [1/17] Testing Admin Can Retrieve Timetable (GET /api/timetable)...");
    {
      const res = await fetch(`${baseUrl}/api/timetable`, {
        headers: { Authorization: `Bearer ${adminToken}` },
      });
      assert(res.status === 200, `Expected 200 for Admin GET /api/timetable, got ${res.status}`);
      const list = await res.json();
      assert(Array.isArray(list), "Timetable response must be a JSON array");
      assert(list.length >= 1, "Must contain at least the original institutional timetable slot");
      assert(list[0].classSectionId && list[0].subjectId, "Returned slot must have populated references");

      // Test query filtering by academicSessionId
      const resFiltered = await fetch(
        `${baseUrl}/api/timetable?academicSessionId=${activeSession._id}&dayOfWeek=Monday`,
        { headers: { Authorization: `Bearer ${adminToken}` } }
      );
      assert(resFiltered.status === 200, "Admin can filter timetable by session & day");
      const filtered = await resFiltered.json();
      assert(filtered.every((s) => s.dayOfWeek === "Monday"), "All returned slots must match Monday");

      console.log("  ✓ Admin successfully retrieved populated timetable and applied query filters.");
    }

    // -------------------------------------------------------------
    // SCENARIO 2: Admin Can Create a Valid Timetable Slot
    // -------------------------------------------------------------
    console.log("▶ [2/17] Testing Admin Can Create a Valid Timetable Slot (POST /api/timetable)...");
    {
      const res = await fetch(`${baseUrl}/api/timetable`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${adminToken}`,
        },
        body: JSON.stringify({
          academicSessionId: activeSession._id,
          classSectionId: classSecA._id,
          subjectId: subjectCS101._id,
          teacherId: teacherBhawna._id,
          dayOfWeek: "Tuesday",
          periodNumber: 91,
          roomNo: "Room-Audit-101",
        }),
      });

      assert(res.status === 201, `Expected 201 on valid slot creation, got ${res.status}`);
      const data = await res.json();
      assert(data.slot && data.slot._id, "Created slot must have an _id");
      assert(data.slot.dayOfWeek === "Tuesday", "dayOfWeek must match Tuesday");
      assert(data.slot.periodNumber === 91, "periodNumber must match 91");
      assert(data.slot.roomNo === "Room-Audit-101", "roomNo must match Room-Audit-101");

      testSlotId1 = data.slot._id;
      cleanup.timetableSlotIds.push(testSlotId1);
      console.log("  ✓ Admin successfully scheduled lecture slot on Tuesday Period 91 (HTTP 201).");
    }

    // -------------------------------------------------------------
    // SCENARIO 3: Admin Can Update a Timetable Slot
    // -------------------------------------------------------------
    console.log("▶ [3/17] Testing Admin Can Update a Timetable Slot (PUT /api/timetable/:id)...");
    {
      const res = await fetch(`${baseUrl}/api/timetable/${testSlotId1}`, {
        method: "PUT",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${adminToken}`,
        },
        body: JSON.stringify({
          roomNo: "Room-Audit-102",
        }),
      });

      assert(res.status === 200, `Expected 200 on slot update, got ${res.status}`);
      const data = await res.json();
      assert(data.slot.roomNo === "Room-Audit-102", "Room number should be updated to Room-Audit-102");

      const inDb = await TimetableSlot.findById(testSlotId1);
      assert(inDb.roomNo === "Room-Audit-102", "DB reflects updated room number");

      console.log("  ✓ Admin successfully updated timetable slot room allocation (HTTP 200).");
    }

    // -------------------------------------------------------------
    // SCENARIO 4: Admin Can Delete a Test Timetable Slot
    // -------------------------------------------------------------
    console.log("▶ [4/17] Testing Admin Can Delete / Cancel a Timetable Slot (DELETE /api/timetable/:id)...");
    {
      // Create a slot specifically for deletion testing
      const resTemp = await fetch(`${baseUrl}/api/timetable`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${adminToken}`,
        },
        body: JSON.stringify({
          academicSessionId: activeSession._id,
          classSectionId: testClassB._id,
          subjectId: testSubjectDataStruct._id,
          teacherId: teacherAmit._id,
          dayOfWeek: "Friday",
          periodNumber: 91,
          roomNo: "Room-Audit-Delete",
        }),
      });
      assert(resTemp.status === 201);
      const tempData = await resTemp.json();
      const deleteCandidateId = tempData.slot._id;
      cleanup.timetableSlotIds.push(deleteCandidateId);

      // Admin deletes slot
      const resDelete = await fetch(`${baseUrl}/api/timetable/${deleteCandidateId}`, {
        method: "DELETE",
        headers: { Authorization: `Bearer ${adminToken}` },
      });
      assert(resDelete.status === 200, `Expected 200 on slot deletion, got ${resDelete.status}`);
      const delData = await resDelete.json();
      assert(delData.slot.status === "Cancelled", "Slot status must be set to 'Cancelled'");

      console.log("  ✓ Admin successfully soft-cancelled timetable slot (HTTP 200).");
    }

    // -------------------------------------------------------------
    // SCENARIO 5: Unauthenticated Access is Rejected (HTTP 401)
    // -------------------------------------------------------------
    console.log("▶ [5/17] Testing Unauthenticated Access Rejection across Timetable Routes...");
    {
      const endpoints = [
        { method: "GET", path: "/api/timetable" },
        { method: "POST", path: "/api/timetable", body: {} },
        { method: "PUT", path: `/api/timetable/${testSlotId1}`, body: {} },
        { method: "DELETE", path: `/api/timetable/${testSlotId1}` },
        { method: "GET", path: "/api/timetable/my-schedule" },
      ];

      for (const ep of endpoints) {
        const res = await fetch(`${baseUrl}${ep.path}`, {
          method: ep.method,
          headers: { "Content-Type": "application/json" },
          body: ep.body ? JSON.stringify(ep.body) : undefined,
        });
        assert(res.status === 401, `Unauthenticated ${ep.method} ${ep.path} must return 401 (got ${res.status})`);
      }
      console.log("  ✓ All timetable endpoints strictly require valid JWT authorization (HTTP 401).");
    }

    // -------------------------------------------------------------
    // SCENARIO 6: Teacher Cannot Create Timetable Entries (HTTP 403)
    // -------------------------------------------------------------
    console.log("▶ [6/17] Testing Teacher Cannot Create Timetable Entries (HTTP 403)...");
    {
      const res = await fetch(`${baseUrl}/api/timetable`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${teacherBhawnaToken}`,
        },
        body: JSON.stringify({
          academicSessionId: activeSession._id,
          classSectionId: classSecA._id,
          subjectId: subjectCS101._id,
          teacherId: teacherBhawna._id,
          dayOfWeek: "Wednesday",
          periodNumber: 91,
        }),
      });
      assert(res.status === 403, `Teacher must be denied POST /api/timetable with 403 (got ${res.status})`);
      console.log("  ✓ Teacher locked out from scheduling lectures (HTTP 403 Forbidden).");
    }

    // -------------------------------------------------------------
    // SCENARIO 7: Teacher Cannot Update Timetable Entries (HTTP 403)
    // -------------------------------------------------------------
    console.log("▶ [7/17] Testing Teacher Cannot Update Timetable Entries (HTTP 403)...");
    {
      const res = await fetch(`${baseUrl}/api/timetable/${testSlotId1}`, {
        method: "PUT",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${teacherBhawnaToken}`,
        },
        body: JSON.stringify({ roomNo: "Hacked Room" }),
      });
      assert(res.status === 403, `Teacher must be denied PUT /api/timetable/:id with 403 (got ${res.status})`);
      console.log("  ✓ Teacher locked out from modifying timetable entries (HTTP 403 Forbidden).");
    }

    // -------------------------------------------------------------
    // SCENARIO 8: Teacher Cannot Delete Timetable Entries (HTTP 403)
    // -------------------------------------------------------------
    console.log("▶ [8/17] Testing Teacher Cannot Delete Timetable Entries (HTTP 403)...");
    {
      const res = await fetch(`${baseUrl}/api/timetable/${testSlotId1}`, {
        method: "DELETE",
        headers: { Authorization: `Bearer ${teacherBhawnaToken}` },
      });
      assert(res.status === 403, `Teacher must be denied DELETE /api/timetable/:id with 403 (got ${res.status})`);
      console.log("  ✓ Teacher locked out from cancelling timetable entries (HTTP 403 Forbidden).");
    }

    // -------------------------------------------------------------
    // SCENARIO 9: Student Cannot Modify Timetable Entries (HTTP 403)
    // -------------------------------------------------------------
    console.log("▶ [9/17] Testing Student Cannot Modify Timetable Entries (HTTP 403)...");
    {
      const resPost = await fetch(`${baseUrl}/api/timetable`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${studentToken}`,
        },
        body: JSON.stringify({ dayOfWeek: "Monday", periodNumber: 91 }),
      });
      assert(resPost.status === 403, `Student must be denied POST /api/timetable (got ${resPost.status})`);

      const resPut = await fetch(`${baseUrl}/api/timetable/${testSlotId1}`, {
        method: "PUT",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${studentToken}`,
        },
        body: JSON.stringify({ roomNo: "Student Room" }),
      });
      assert(resPut.status === 403, `Student must be denied PUT /api/timetable/:id (got ${resPut.status})`);

      const resDel = await fetch(`${baseUrl}/api/timetable/${testSlotId1}`, {
        method: "DELETE",
        headers: { Authorization: `Bearer ${studentToken}` },
      });
      assert(resDel.status === 403, `Student must be denied DELETE /api/timetable/:id (got ${resDel.status})`);

      console.log("  ✓ Student strictly locked out from all timetable modifications (HTTP 403 Forbidden).");
    }

    // -------------------------------------------------------------
    // SCENARIO 10: Duplicate Class-Period Conflict is Rejected (HTTP 409)
    // -------------------------------------------------------------
    console.log("▶ [10/17] Testing Duplicate Class-Period Conflict Prevention (HTTP 409)...");
    {
      // testSlotId1 is scheduled for classSecA on Tuesday Period 91.
      // Attempting to schedule ANOTHER lecture for classSecA on Tuesday Period 91 must return 409!
      const resConflict = await fetch(`${baseUrl}/api/timetable`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${adminToken}`,
        },
        body: JSON.stringify({
          academicSessionId: activeSession._id,
          classSectionId: classSecA._id, // same class!
          subjectId: subjectCS101._id,
          teacherId: teacherBhawna._id,
          dayOfWeek: "Tuesday", // same day!
          periodNumber: 91, // same period!
          roomNo: "Room-Different-999",
        }),
      });

      assert(resConflict.status === 409, `Expected 409 Conflict for duplicate class-period, got ${resConflict.status}`);
      const err = await resConflict.json();
      assert(err.conflictType === "CLASS_COLLISION", "Conflict type must be CLASS_COLLISION");

      console.log("  ✓ Classroom collision strictly blocked with HTTP 409 Conflict (CLASS_COLLISION).");
    }

    // -------------------------------------------------------------
    // SCENARIO 11: Teacher-Period Conflict is Rejected (HTTP 409)
    // -------------------------------------------------------------
    console.log("▶ [11/17] Testing Teacher-Period Conflict Prevention (HTTP 409)...");
    {
      // teacherBhawna is already teaching classSecA on Tuesday Period 91.
      // Attempt to schedule Bhawna for testClassB on Tuesday Period 91 -> 409!
      const resTeacherConflict = await fetch(`${baseUrl}/api/timetable`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${adminToken}`,
        },
        body: JSON.stringify({
          academicSessionId: activeSession._id,
          classSectionId: testClassB._id, // different class!
          subjectId: subjectCS101._id,
          teacherId: teacherBhawna._id, // same teacher!
          dayOfWeek: "Tuesday", // same day!
          periodNumber: 91, // same period!
          roomNo: "Room-Audit-Different",
        }),
      });

      assert(resTeacherConflict.status === 409, `Expected 409 for teacher double-booking, got ${resTeacherConflict.status}`);
      const err = await resTeacherConflict.json();
      assert(err.conflictType === "TEACHER_COLLISION", "Conflict type must be TEACHER_COLLISION");

      console.log("  ✓ Teacher double-booking strictly blocked with HTTP 409 Conflict (TEACHER_COLLISION).");
    }

    // -------------------------------------------------------------
    // SCENARIO 12: Room-Period Conflict is Rejected (HTTP 409)
    // -------------------------------------------------------------
    console.log("▶ [12/17] Testing Room-Period Conflict Prevention (HTTP 409)...");
    {
      // testSlotId1 occupies "Room-Audit-102" on Tuesday Period 91.
      // Attempt to schedule testClassB with teacherAmit in "Room-Audit-102" on Tuesday Period 91 -> 409!
      const resRoomConflict = await fetch(`${baseUrl}/api/timetable`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${adminToken}`,
        },
        body: JSON.stringify({
          academicSessionId: activeSession._id,
          classSectionId: testClassB._id, // different class
          subjectId: testSubjectDataStruct._id,
          teacherId: teacherAmit._id, // different teacher
          dayOfWeek: "Tuesday", // same day
          periodNumber: 91, // same period
          roomNo: "Room-Audit-102", // SAME ROOM!
        }),
      });

      assert(resRoomConflict.status === 409, `Expected 409 for room collision, got ${resRoomConflict.status}`);
      const err = await resRoomConflict.json();
      assert(err.conflictType === "ROOM_COLLISION", "Conflict type must be ROOM_COLLISION");

      console.log("  ✓ Room double-booking strictly blocked with HTTP 409 Conflict (ROOM_COLLISION).");
    }

    // -------------------------------------------------------------
    // SCENARIO 13: Invalid Teacher Assignment is Rejected (HTTP 400)
    // -------------------------------------------------------------
    console.log("▶ [13/17] Testing Invalid Teacher Assignment Rejection (HTTP 400)...");
    {
      // teacherAmit is NOT assigned to classSecA with CS101.
      // Attempting to schedule Amit for classSecA CS101 on Wednesday Period 91 -> 400!
      const resBadAssign = await fetch(`${baseUrl}/api/timetable`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${adminToken}`,
        },
        body: JSON.stringify({
          academicSessionId: activeSession._id,
          classSectionId: classSecA._id,
          subjectId: subjectCS101._id,
          teacherId: teacherAmit._id, // Not assigned to this class/subject!
          dayOfWeek: "Wednesday",
          periodNumber: 91,
          roomNo: "Room-Audit-Free",
        }),
      });

      assert(resBadAssign.status === 400, `Expected 400 for unassigned teacher, got ${resBadAssign.status}`);
      const err = await resBadAssign.json();
      assert(err.message && err.message.includes("Invalid Teacher Assignment"), "Error message must state invalid teacher assignment");

      console.log("  ✓ Scheduling teacher without active class assignment rejected with HTTP 400 Bad Request.");
    }

    // -------------------------------------------------------------
    // SCENARIO 14: Invalid ObjectId Format Handling (HTTP 400)
    // -------------------------------------------------------------
    console.log("▶ [14/17] Testing Invalid ObjectId Format Handling (HTTP 400)...");
    {
      const badId = "not-a-valid-id";

      // 14A: Bad ObjectId in POST body
      const resBadPost = await fetch(`${baseUrl}/api/timetable`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${adminToken}`,
        },
        body: JSON.stringify({
          academicSessionId: badId,
          classSectionId: classSecA._id,
          subjectId: subjectCS101._id,
          teacherId: teacherBhawna._id,
          dayOfWeek: "Wednesday",
          periodNumber: 91,
        }),
      });
      assert(resBadPost.status === 400, `Expected 400 for bad academicSessionId in body, got ${resBadPost.status}`);

      // 14B: Bad slot ID in GET /api/timetable/:id
      const resBadGet = await fetch(`${baseUrl}/api/timetable/${badId}`, {
        headers: { Authorization: `Bearer ${adminToken}` },
      });
      assert(resBadGet.status === 400, `Expected 400 for bad slot ID in GET, got ${resBadGet.status}`);

      // 14C: Bad slot ID in PUT /api/timetable/:id
      const resBadPut = await fetch(`${baseUrl}/api/timetable/${badId}`, {
        method: "PUT",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${adminToken}`,
        },
        body: JSON.stringify({ roomNo: "New Room" }),
      });
      assert(resBadPut.status === 400, `Expected 400 for bad slot ID in PUT, got ${resBadPut.status}`);

      // 14D: Bad slot ID in DELETE /api/timetable/:id
      const resBadDel = await fetch(`${baseUrl}/api/timetable/${badId}`, {
        method: "DELETE",
        headers: { Authorization: `Bearer ${adminToken}` },
      });
      assert(resBadDel.status === 400, `Expected 400 for bad slot ID in DELETE, got ${resBadDel.status}`);

      // 14E: Bad query param in GET /api/timetable?classSectionId=...
      const resBadQuery = await fetch(`${baseUrl}/api/timetable?classSectionId=${badId}`, {
        headers: { Authorization: `Bearer ${adminToken}` },
      });
      assert(resBadQuery.status === 400, `Expected 400 for bad classSectionId query param, got ${resBadQuery.status}`);

      console.log("  ✓ Malformed ObjectIds rejected with HTTP 400 Bad Request across all routes and query parameters.");
    }

    // -------------------------------------------------------------
    // SCENARIO 15: Inactive Session / Class / Break Periods Rejected (HTTP 400)
    // -------------------------------------------------------------
    console.log("▶ [15/17] Testing Inactive Session, Inactive Class & Break Period Validation (HTTP 400)...");
    {
      // 15A: Archived Academic Session -> 400
      const resArchSess = await fetch(`${baseUrl}/api/timetable`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${adminToken}`,
        },
        body: JSON.stringify({
          academicSessionId: testArchivedSession._id,
          classSectionId: classSecA._id,
          subjectId: subjectCS101._id,
          teacherId: teacherBhawna._id,
          dayOfWeek: "Wednesday",
          periodNumber: 91,
        }),
      });
      assert(resArchSess.status === 400, `Expected 400 for archived session, got ${resArchSess.status}`);

      // 15B: Archived Class Section -> 400
      const resInactClass = await fetch(`${baseUrl}/api/timetable`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${adminToken}`,
        },
        body: JSON.stringify({
          academicSessionId: activeSession._id,
          classSectionId: testInactiveClass._id,
          subjectId: subjectCS101._id,
          teacherId: teacherBhawna._id,
          dayOfWeek: "Wednesday",
          periodNumber: 91,
        }),
      });
      assert(resInactClass.status === 400, `Expected 400 for inactive class, got ${resInactClass.status}`);

      // 15C: Break Period Slot (isBreak === true) -> 400
      const resBreak = await fetch(`${baseUrl}/api/timetable`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${adminToken}`,
        },
        body: JSON.stringify({
          academicSessionId: activeSession._id,
          classSectionId: testClassB._id,
          subjectId: testSubjectDataStruct._id,
          teacherId: teacherAmit._id,
          dayOfWeek: "Wednesday",
          periodNumber: 92, // Break period!
        }),
      });
      assert(resBreak.status === 400, `Expected 400 for break period, got ${resBreak.status}`);
      const breakErr = await resBreak.json();
      assert(breakErr.message && breakErr.message.includes("break period"), "Error must mention break period");

      console.log("  ✓ Inactive sessions, inactive classes, and break periods strictly rejected (HTTP 400).");
    }

    // -------------------------------------------------------------
    // SCENARIO 16: Teacher Timetable Results are Properly Scoped
    // -------------------------------------------------------------
    console.log("▶ [16/17] Testing Teacher Timetable Scoping & Schedule APIs...");
    {
      // Create a valid slot for Amit on Wednesday Period 91
      const resAmitSlot = await fetch(`${baseUrl}/api/timetable`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${adminToken}`,
        },
        body: JSON.stringify({
          academicSessionId: activeSession._id,
          classSectionId: testClassB._id,
          subjectId: testSubjectDataStruct._id,
          teacherId: teacherAmit._id,
          dayOfWeek: "Wednesday",
          periodNumber: 91,
          roomNo: "Room-Amit-91",
        }),
      });
      assert(resAmitSlot.status === 201);
      const amitSlotData = await resAmitSlot.json();
      testSlotId2 = amitSlotData.slot._id;
      cleanup.timetableSlotIds.push(testSlotId2);

      // 16A: Teacher Amit calls GET /api/timetable -> must see ONLY his own lectures
      const resAmitList = await fetch(`${baseUrl}/api/timetable`, {
        headers: { Authorization: `Bearer ${teacherAmitToken}` },
      });
      assert(resAmitList.status === 200);
      const amitSlots = await resAmitList.json();
      assert(amitSlots.every((s) => s.teacherId?._id?.toString() === teacherAmit._id.toString()), "Teacher must only receive own slots");
      assert(amitSlots.some((s) => s._id.toString() === testSlotId2.toString()), "Amit must see his scheduled slot");

      // 16B: Teacher Amit calls GET /api/timetable/my-schedule
      const resMySchedule = await fetch(`${baseUrl}/api/timetable/my-schedule`, {
        headers: { Authorization: `Bearer ${teacherAmitToken}` },
      });
      assert(resMySchedule.status === 200, "Teacher can view personal schedule matrix");
      const mySched = await resMySchedule.json();
      assert(mySched.teacherId === teacherAmit._id.toString(), "Schedule reflects teacher ID");
      assert(mySched.scheduleByDay && Array.isArray(mySched.scheduleByDay.Wednesday), "Wednesday schedule returned");
      assert(mySched.scheduleByDay.Wednesday.some((s) => s._id.toString() === testSlotId2.toString()), "Wednesday contains slot 2");

      // 16C: Teacher Amit attempts to view Bhawna's slot detail -> HTTP 403 Forbidden
      const resIdor = await fetch(`${baseUrl}/api/timetable/${origSlot._id}`, {
        headers: { Authorization: `Bearer ${teacherAmitToken}` },
      });
      assert(resIdor.status === 403, `Teacher must be denied viewing other teacher's slot detail with 403 (got ${resIdor.status})`);

      console.log("  ✓ Teacher timetable strictly scoped to own lectures; cross-teacher IDOR rejected with HTTP 403.");
    }

    // -------------------------------------------------------------
    // SCENARIO 17: Existing Timetable Records Remain Intact Post-Test
    // -------------------------------------------------------------
    console.log("▶ [17/17] Testing Existing Institutional Timetable Preservation...");
    {
      const currentOrigSlot = await TimetableSlot.findById(origSlot._id);
      assert(currentOrigSlot, "Original institutional timetable slot must exist");
      assert(currentOrigSlot.status === "Active", "Original slot must remain Active");
      assert(currentOrigSlot.dayOfWeek === "Monday", "Original slot dayOfWeek must remain Monday");
      assert(currentOrigSlot.periodNumber === 1, "Original slot periodNumber must remain 1");

      console.log("  ✓ Original institutional timetable record completely intact and unaltered.");
    }

    console.log("\n==================================================================");
    console.log(`🎉 ALL 17 PHASE 2E STEP 3 TEST SCENARIOS (${totalAssertions} ASSERTIONS) PASSED!`);
    console.log("==================================================================\n");
  } finally {
    // -------------------------------------------------------------
    // GUARANTEED TEARDOWN & REPOSITORY CLEANUP
    // -------------------------------------------------------------
    console.log("🧹 Cleaning up Phase 2E Step 3 test fixtures...");
    try {
      if (cleanup.timetableSlotIds.length > 0) {
        await TimetableSlot.deleteMany({ _id: { $in: cleanup.timetableSlotIds } });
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
      if (cleanup.sessionIds.length > 0) {
        await AcademicSession.deleteMany({ _id: { $in: cleanup.sessionIds } });
      }

      // Ensure 2026-2027 is active
      await AcademicSession.updateOne({ name: "2026-2027" }, { $set: { isCurrent: true, status: "Active" } });
    } catch (cleanErr) {
      console.error("Cleanup error in finally block:", cleanErr);
    }

    // Post-test Database Counts Verification (Before vs After)
    const postUsers = await User.countDocuments();
    const postStudents = await Student.countDocuments();
    const postAttendances = await Attendance.countDocuments();
    const postLegacy = await Attendance.countDocuments({ isLegacy: true });
    const postSessions = await AcademicSession.countDocuments();
    const postDepts = await Department.countDocuments();
    const postClasses = await ClassSection.countDocuments();
    const postSubjects = await Subject.countDocuments();
    const postSlots = await PeriodSlot.countDocuments();
    const postAssignments = await TeacherAssignment.countDocuments();
    const postTimetables = await TimetableSlot.countDocuments();

    assert(postUsers === initUsers, `Expected ${initUsers} users, found ${postUsers}`);
    assert(postStudents === initStudents, `Expected ${initStudents} students, found ${postStudents}`);
    assert(postAttendances === initAttendances, `Expected ${initAttendances} attendances, found ${postAttendances}`);
    assert(postLegacy === initLegacy, `Expected ${initLegacy} legacy attendances, found ${postLegacy}`);
    assert(postSessions === initSessions, `Expected ${initSessions} sessions, found ${postSessions}`);
    assert(postDepts === initDepts, `Expected ${initDepts} departments, found ${postDepts}`);
    assert(postClasses === initClasses, `Expected ${initClasses} class sections, found ${postClasses}`);
    assert(postSubjects === initSubjects, `Expected ${initSubjects} subjects, found ${postSubjects}`);
    assert(postSlots === initSlots, `Expected ${initSlots} period slots, found ${postSlots}`);
    assert(postAssignments === initAssignments, `Expected ${initAssignments} teacher assignments, found ${postAssignments}`);
    assert(postTimetables === initTimetable, `Expected ${initTimetable} timetable slots, found ${postTimetables}`);

    // Verify institutional baseline records remain intact
    const baseSession = await AcademicSession.findOne({ name: "2026-2027", isCurrent: true, status: "Active" });
    assert(baseSession !== null, "Baseline 2026-2027 session must remain active and intact");

    const baseDept = await Department.findOne({ code: "CSE", status: "Active" });
    assert(baseDept !== null, "Baseline CSE department must remain intact");

    const baseClass = await ClassSection.findOne({ name: "B.Tech CSE - Sec A", status: "Active" });
    assert(baseClass !== null, "Baseline B.Tech CSE - Sec A class must remain intact");

    const baseSub1 = await Subject.findOne({ code: "CS101", status: "Active" });
    assert(baseSub1 !== null, "Baseline CS101 subject must remain intact");

    const baseSub2 = await Subject.findOne({ code: "CS102", status: "Active" });
    assert(baseSub2 !== null, "Baseline CS102 subject must remain intact");

    const origTimetableSlot = await TimetableSlot.findOne({
      academicSessionId: baseSession._id,
      dayOfWeek: "Monday",
      periodNumber: 1,
      status: "Active",
    });
    assert(origTimetableSlot !== null, "Original Monday Period 1 timetable slot must remain intact");

    console.log("✓ Live database state confirmed preserved (Before vs After match):");
    console.log(`  - Users: ${postUsers} / ${initUsers}`);
    console.log(`  - Students: ${postStudents} / ${initStudents}`);
    console.log(`  - Attendances: ${postAttendances} / ${initAttendances}`);
    console.log(`  - AcademicSessions: ${postSessions} / ${initSessions}`);
    console.log(`  - Departments: ${postDepts} / ${initDepts}`);
    console.log(`  - ClassSections: ${postClasses} / ${initClasses}`);
    console.log(`  - Subjects: ${postSubjects} / ${initSubjects}`);
    console.log(`  - PeriodSlots: ${postSlots} / ${initSlots}`);
    console.log(`  - TeacherAssignments: ${postAssignments} / ${initAssignments}`);
    console.log(`  - TimetableSlots: ${postTimetables} / ${initTimetable}\n`);

    if (server) server.close();
    if (mongoose.connection.readyState !== 0) await mongoose.disconnect();
  }
}

runTimetableTests().catch(async (err) => {
  console.error("\n❌ PHASE 2E STEP 3 TEST FAILED:", err);
  if (server) server.close();
  if (mongoose.connection.readyState !== 0) await mongoose.disconnect();
  process.exit(1);
});
