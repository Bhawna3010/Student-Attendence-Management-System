/**
 * Automated Test Suite for Phase 2C: Period-Wise Attendance Engine
 *
 * Verifies all 15 scenarios:
 *  1. Multiple periods on the same day.
 *  2. Multiple subjects on the same day.
 *  3. Duplicate attendance prevention.
 *  4. Bulk attendance saving.
 *  5. Updating existing period attendance.
 *  6. Invalid student IDs.
 *  7. Unauthorized teacher access.
 *  8. Unassigned subject access.
 *  9. Invalid timetable slot.
 * 10. Student portal data isolation.
 * 11. Attendance percentage calculation.
 * 12. 75% defaulter calculation.
 * 13. Legacy attendance preservation.
 * 14. Existing attendance API compatibility.
 * 15. Concurrent duplicate requests.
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
const Attendance = require("../../../backend/models/Attendance");
const AcademicSession = require("../../../backend/models/AcademicSession");
const Department = require("../../../backend/models/Department");
const ClassSection = require("../../../backend/models/ClassSection");
const Subject = require("../../../backend/models/Subject");
const PeriodSlot = require("../../../backend/models/PeriodSlot");
const TeacherAssignment = require("../../../backend/models/TeacherAssignment");
const TimetableSlot = require("../../../backend/models/TimetableSlot");

let server;
let baseUrl;
let adminToken;
let assignedTeacherToken;
let unassignedTeacherToken;
let student1Token;
let student2Token;

let activeSession;
let cseDept;
let classSecA;
let student1;
let student2;
let teacherBhawna;
let teacherAmit;

let testSubjectA;
let testSubjectB;
let testAssignment;
let testTimetableSlot;

const createdAttendanceIds = [];

function assert(condition, message) {
  if (!condition) {
    throw new Error(`Assertion Failed: ${message}`);
  }
}

async function runTests() {
  console.log("===============================================================");
  console.log("🧪 STARTING PHASE 2C: PERIOD-WISE ATTENDANCE AUTOMATED TESTS");
  console.log("===============================================================\n");

  await mongoose.connect(process.env.MONGO_URI);
  server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, resolve));
  baseUrl = `http://127.0.0.1:${server.address().port}`;

  // 1. Fetch core entities
  activeSession = await AcademicSession.findOne({ isCurrent: true });
  if (!activeSession) {
    activeSession = await AcademicSession.findOne({ status: "Active" });
  }
  assert(activeSession, "Active academic session must exist");

  cseDept = await Department.findOne({ code: "CSE" });
  assert(cseDept, "CSE Department must exist");

  classSecA = await ClassSection.findOne({ name: "B.Tech CSE - Sec A" });
  assert(classSecA, "Class Section B.Tech CSE - Sec A must exist");

  teacherBhawna = await User.findOne({
    email: new RegExp("^Bhawna@geetauniversity\\.edu\\.in$", "i"),
  });
  assert(teacherBhawna, "Teacher Bhawna must exist");

  teacherAmit = await User.findOne({ email: "amit@example.com" });
  assert(teacherAmit, "Teacher Amit must exist");

  const adminUser = await User.findOne({ role: "admin" });
  assert(adminUser, "Admin user must exist");

  student1 = await Student.findOne({ rollNo: "101" });
  student2 = await Student.findOne({ rollNo: "102" });
  assert(student1 && student2, "Students 101 and 102 must exist");

  // 2. Generate Tokens
  adminToken = jwt.sign(
    { userId: adminUser._id.toString(), email: adminUser.email, role: "admin" },
    process.env.JWT_SECRET,
    { expiresIn: "1h" }
  );

  assignedTeacherToken = jwt.sign(
    {
      userId: teacherBhawna._id.toString(),
      email: teacherBhawna.email,
      role: "teacher",
    },
    process.env.JWT_SECRET,
    { expiresIn: "1h" }
  );

  unassignedTeacherToken = jwt.sign(
    {
      userId: teacherAmit._id.toString(),
      email: teacherAmit.email,
      role: "teacher",
    },
    process.env.JWT_SECRET,
    { expiresIn: "1h" }
  );

  student1Token = jwt.sign(
    { userId: student1._id.toString(), email: student1.email, role: "student" },
    process.env.JWT_SECRET,
    { expiresIn: "1h" }
  );

  student2Token = jwt.sign(
    { userId: student2._id.toString(), email: student2.email, role: "student" },
    process.env.JWT_SECRET,
    { expiresIn: "1h" }
  );

  // 3. Setup Test Subjects and Assignments
  await Subject.deleteMany({ code: { $in: ["TEST-CS301", "TEST-CS302"] } });
  testSubjectA = await Subject.create({
    academicSessionId: activeSession._id,
    departmentId: cseDept._id,
    name: "Test Database Systems",
    code: "TEST-CS301",
    type: "Theory",
    semester: 1,
    status: "Active",
  });

  testSubjectB = await Subject.create({
    academicSessionId: activeSession._id,
    departmentId: cseDept._id,
    name: "Test Operating Systems",
    code: "TEST-CS302",
    type: "Theory",
    semester: 1,
    status: "Active",
  });

  await TeacherAssignment.deleteMany({
    teacherId: teacherBhawna._id,
    subjectId: testSubjectA._id,
  });

  testAssignment = await TeacherAssignment.create({
    academicSessionId: activeSession._id,
    classSectionId: classSecA._id,
    subjectId: testSubjectA._id,
    teacherId: teacherBhawna._id,
    isPrimary: true,
    status: "Active",
  });

  await TimetableSlot.deleteMany({
    classSectionId: classSecA._id,
    subjectId: { $in: [testSubjectA._id, testSubjectB._id] },
  });

  // Thursday Period 1 scheduled for Subject A with teacher Bhawna
  testTimetableSlot = await TimetableSlot.create({
    academicSessionId: activeSession._id,
    classSectionId: classSecA._id,
    subjectId: testSubjectA._id,
    teacherId: teacherBhawna._id,
    dayOfWeek: "Thursday",
    periodNumber: 1,
    roomNo: "Room-204",
    status: "Active",
  });

  const testDate = "2026-11-19"; // 2026-11-19 is a Thursday

  // Clean any test attendance records for test date
  await Attendance.deleteMany({
    subjectId: { $in: [testSubjectA._id, testSubjectB._id] },
  });

  console.log("✓ Fixtures successfully initialized.");
  console.log(`  - Class: ${classSecA.name}`);
  console.log(`  - Subject A: ${testSubjectA.code} (Assigned to Bhawna)`);
  console.log(`  - Subject B: ${testSubjectB.code} (Unassigned)`);
  console.log(`  - Timetable: Monday Period 1 -> ${testSubjectA.code}\n`);

  let passedTests = 0;

  // -------------------------------------------------------------
  // TEST 1: Multiple periods on the same day
  // -------------------------------------------------------------
  console.log("▶ [1/15] Testing multiple periods on the same day...");
  {
    // Save Period 1
    const res1 = await fetch(`${baseUrl}/api/attendance/period/save-bulk`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${adminToken}`,
      },
      body: JSON.stringify({
        academicSessionId: activeSession._id,
        classSectionId: classSecA._id,
        subjectId: testSubjectA._id,
        periodNumber: 1,
        date: testDate,
        records: [{ studentId: student1._id, status: "Present" }],
      }),
    });
    assert(res1.status === 200, `Expected 200 for Period 1, got ${res1.status}`);

    // Save Period 2 on same date
    const res2 = await fetch(`${baseUrl}/api/attendance/period/save-bulk`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${adminToken}`,
      },
      body: JSON.stringify({
        academicSessionId: activeSession._id,
        classSectionId: classSecA._id,
        subjectId: testSubjectA._id,
        periodNumber: 2,
        date: testDate,
        records: [{ studentId: student1._id, status: "Present" }],
      }),
    });
    assert(res2.status === 200, `Expected 200 for Period 2, got ${res2.status}`);

    const count = await Attendance.countDocuments({
      studentId: student1._id,
      date: testDate,
      subjectId: testSubjectA._id,
    });
    assert(count === 2, `Expected 2 period attendance records, found ${count}`);
    console.log("  ✓ Successfully saved Period 1 and Period 2 on the same date for the same student.");
    passedTests++;
  }

  // -------------------------------------------------------------
  // TEST 2: Multiple subjects on the same day
  // -------------------------------------------------------------
  console.log("\n▶ [2/15] Testing multiple subjects on the same day...");
  {
    // Save Period 3 for Subject B on same date
    const res = await fetch(`${baseUrl}/api/attendance/period/save-bulk`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${adminToken}`,
      },
      body: JSON.stringify({
        academicSessionId: activeSession._id,
        classSectionId: classSecA._id,
        subjectId: testSubjectB._id,
        periodNumber: 3,
        date: testDate,
        records: [{ studentId: student1._id, status: "Present" }],
      }),
    });
    assert(res.status === 200, `Expected 200, got ${res.status}`);

    const subACount = await Attendance.countDocuments({
      studentId: student1._id,
      date: testDate,
      subjectId: testSubjectA._id,
    });
    const subBCount = await Attendance.countDocuments({
      studentId: student1._id,
      date: testDate,
      subjectId: testSubjectB._id,
    });
    assert(subACount === 2 && subBCount === 1, "Both Subject A and Subject B coexist on same date");
    console.log("  ✓ Successfully saved attendance for multiple subjects on the same date.");
    passedTests++;
  }

  // -------------------------------------------------------------
  // TEST 3: Duplicate attendance prevention
  // -------------------------------------------------------------
  console.log("\n▶ [3/15] Testing duplicate attendance prevention...");
  {
    // Direct duplicate insertion attempt must fail at database index level
    let duplicateError = null;
    try {
      await Attendance.create({
        studentId: student1._id,
        academicSessionId: activeSession._id,
        classSectionId: classSecA._id,
        subjectId: testSubjectA._id,
        periodNumber: 1,
        date: testDate,
        status: "Present",
      });
    } catch (err) {
      duplicateError = err;
    }
    assert(
      duplicateError && duplicateError.code === 11000,
      `Expected E11000 duplicate key error, got ${duplicateError?.message}`
    );
    console.log("  ✓ Database index period_wise_attendance_unique strictly rejects duplicate lecture marks.");
    passedTests++;
  }

  // -------------------------------------------------------------
  // TEST 4: Bulk attendance saving
  // -------------------------------------------------------------
  console.log("\n▶ [4/15] Testing bulk attendance saving...");
  {
    const period5Date = "2026-11-17"; // Tuesday
    const res = await fetch(`${baseUrl}/api/attendance/period/save-bulk`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${adminToken}`,
      },
      body: JSON.stringify({
        academicSessionId: activeSession._id,
        classSectionId: classSecA._id,
        subjectId: testSubjectA._id,
        periodNumber: 5,
        date: period5Date,
        records: [
          { studentId: student1._id, status: "Present", remarks: "On time" },
          { studentId: student2._id, status: "Absent", remarks: "Unexcused" },
        ],
      }),
    });
    assert(res.status === 200, `Expected 200, got ${res.status}`);
    const data = await res.json();
    assert(data.totalStudents === 2, "Expected 2 total students");
    assert(data.savedCount === 2, `Expected 2 savedCount, got ${data.savedCount}`);
    assert(data.updatedCount === 0, `Expected 0 updatedCount, got ${data.updatedCount}`);
    assert(data.failedCount === 0, "Expected 0 failedCount");
    console.log("  ✓ Bulk attendance saved for entire class roster with detailed response counts.");
    passedTests++;
  }

  // -------------------------------------------------------------
  // TEST 5: Updating existing period attendance
  // -------------------------------------------------------------
  console.log("\n▶ [5/15] Testing updating existing period attendance...");
  {
    const period5Date = "2026-11-17";
    // Re-submit with student2 changed from Absent to Present
    const res = await fetch(`${baseUrl}/api/attendance/period/save-bulk`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${adminToken}`,
      },
      body: JSON.stringify({
        academicSessionId: activeSession._id,
        classSectionId: classSecA._id,
        subjectId: testSubjectA._id,
        periodNumber: 5,
        date: period5Date,
        records: [
          { studentId: student1._id, status: "Present", remarks: "On time" },
          { studentId: student2._id, status: "Present", remarks: "Rectified" },
        ],
      }),
    });
    assert(res.status === 200, `Expected 200, got ${res.status}`);
    const data = await res.json();
    assert(data.updatedCount === 2, `Expected 2 updatedCount, got ${data.updatedCount}`);
    assert(data.savedCount === 0, `Expected 0 savedCount, got ${data.savedCount}`);

    const updatedRec = await Attendance.findOne({
      studentId: student2._id,
      date: period5Date,
      periodNumber: 5,
      subjectId: testSubjectA._id,
    });
    assert(updatedRec.status === "Present", "Status must be updated to Present");
    assert(updatedRec.remarks === "Rectified", "Remarks must be updated");
    console.log("  ✓ Successfully updated existing period attendance via idempotent upsert.");
    passedTests++;
  }

  // -------------------------------------------------------------
  // TEST 6: Invalid student IDs
  // -------------------------------------------------------------
  console.log("\n▶ [6/15] Testing invalid student IDs...");
  {
    const nonExistentStudentId = new mongoose.Types.ObjectId();
    const res = await fetch(`${baseUrl}/api/attendance/period/save-bulk`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${adminToken}`,
      },
      body: JSON.stringify({
        academicSessionId: activeSession._id,
        classSectionId: classSecA._id,
        subjectId: testSubjectA._id,
        periodNumber: 6,
        date: "2026-11-18",
        records: [
          { studentId: "invalid-object-id-string", status: "Present" },
          { studentId: nonExistentStudentId, status: "Present" },
        ],
      }),
    });
    assert(res.status === 400, `Expected 400 when all records are invalid, got ${res.status}`);
    const data = await res.json();
    assert(data.failedCount === 2, `Expected 2 failedCount, got ${data.failedCount}`);
    assert(data.failedRecords.length === 2, "Expected 2 detailed failed records");
    console.log("  ✓ Invalid ObjectId and non-enrolled students safely rejected with explicit reporting.");
    passedTests++;
  }

  // -------------------------------------------------------------
  // TEST 7: Unauthorized teacher access
  // -------------------------------------------------------------
  console.log("\n▶ [7/15] Testing unauthorized teacher access...");
  {
    // Teacher Amit has no assignment to classSecA or testSubjectA
    const res = await fetch(`${baseUrl}/api/attendance/period/save-bulk`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${unassignedTeacherToken}`,
      },
      body: JSON.stringify({
        academicSessionId: activeSession._id,
        classSectionId: classSecA._id,
        subjectId: testSubjectA._id,
        periodNumber: 1,
        date: testDate,
        records: [{ studentId: student1._id, status: "Present" }],
      }),
    });
    assert(res.status === 403, `Expected 403 Forbidden for unassigned teacher, got ${res.status}`);

    const rosterRes = await fetch(
      `${baseUrl}/api/attendance/period?classSectionId=${classSecA._id}&subjectId=${testSubjectA._id}&date=${testDate}&periodNumber=1`,
      {
        headers: { Authorization: `Bearer ${unassignedTeacherToken}` },
      }
    );
    assert(rosterRes.status === 403, `Expected 403 for roster access, got ${rosterRes.status}`);
    console.log("  ✓ Unassigned teacher strictly prevented from marking attendance or viewing roster (HTTP 403).");
    passedTests++;
  }

  // -------------------------------------------------------------
  // TEST 8: Unassigned subject access
  // -------------------------------------------------------------
  console.log("\n▶ [8/15] Testing unassigned subject access...");
  {
    // Teacher Bhawna is assigned to testSubjectA, NOT testSubjectB
    const res = await fetch(`${baseUrl}/api/attendance/period/save-bulk`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${assignedTeacherToken}`,
      },
      body: JSON.stringify({
        academicSessionId: activeSession._id,
        classSectionId: classSecA._id,
        subjectId: testSubjectB._id, // NOT assigned to Bhawna
        periodNumber: 2,
        date: testDate,
        records: [{ studentId: student1._id, status: "Present" }],
      }),
    });
    assert(res.status === 403, `Expected 403 Forbidden for unassigned subject, got ${res.status}`);
    console.log("  ✓ Teacher blocked from marking attendance for an unassigned subject (HTTP 403).");
    passedTests++;
  }

  // -------------------------------------------------------------
  // TEST 9: Invalid timetable slot
  // -------------------------------------------------------------
  console.log("\n▶ [9/15] Testing invalid timetable slot...");
  {
    // Thursday Period 1 is scheduled for testSubjectA. Attempting to mark testSubjectB in Thursday Period 1
    const res = await fetch(`${baseUrl}/api/attendance/period/save-bulk`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${adminToken}`,
      },
      body: JSON.stringify({
        academicSessionId: activeSession._id,
        classSectionId: classSecA._id,
        subjectId: testSubjectB._id,
        periodNumber: 1, // Conflicts with testSubjectA scheduled slot
        date: testDate, // Thursday
        records: [{ studentId: student1._id, status: "Present" }],
      }),
    });
    assert(res.status === 409, `Expected 409 Conflict for timetable slot collision, got ${res.status}`);
    const data = await res.json();
    assert(data.message.includes("Timetable collision"), `Unexpected message: ${data.message}`);
    console.log("  ✓ Timetable collision detected and rejected (HTTP 409).");
    passedTests++;
  }

  // -------------------------------------------------------------
  // TEST 10: Student portal data isolation
  // -------------------------------------------------------------
  console.log("\n▶ [10/15] Testing student portal data isolation...");
  {
    // Student 1 requests own period attendance
    const res1 = await fetch(`${baseUrl}/api/attendance/my-period-attendance`, {
      headers: { Authorization: `Bearer ${student1Token}` },
    });
    assert(res1.status === 200, `Expected 200, got ${res1.status}`);
    const data1 = await res1.json();
    assert(data1.student.rollNo === "101", "Must return Student 1 profile");
    data1.records.forEach((r) => {
      assert(
        r.studentId.toString() === student1._id.toString(),
        "Record must strictly belong to Student 1"
      );
    });

    // Student 1 attempts to access Student 2's summary -> 403 Forbidden
    const res2 = await fetch(
      `${baseUrl}/api/attendance/student/${student2._id}/summary`,
      {
        headers: { Authorization: `Bearer ${student1Token}` },
      }
    );
    assert(res2.status === 403, `Expected 403 Forbidden when Student 1 views Student 2, got ${res2.status}`);
    console.log("  ✓ Student portal data isolation strictly verified. Cross-student access returns HTTP 403.");
    passedTests++;
  }

  // -------------------------------------------------------------
  // TEST 11: Attendance percentage calculation
  // -------------------------------------------------------------
  console.log("\n▶ [11/15] Testing attendance percentage calculation...");
  {
    // Clean up test records and insert known set for student1:
    // 4 lectures: 3 Present, 1 Absent => Attended: 3, Total: 4 => 75.0%
    await Attendance.deleteMany({
      studentId: student1._id,
      isLegacy: { $ne: true },
    });

    const dates = ["2026-11-01", "2026-11-02", "2026-11-03", "2026-11-04"];
    const statuses = ["Present", "Present", "Present", "Absent"];

    for (let i = 0; i < 4; i++) {
      await Attendance.create({
        studentId: student1._id,
        academicSessionId: activeSession._id,
        classSectionId: classSecA._id,
        subjectId: testSubjectA._id,
        periodNumber: 1,
        date: dates[i],
        status: statuses[i],
        isLegacy: false,
      });
    }

    const res = await fetch(
      `${baseUrl}/api/attendance/student/${student1._id}/summary`,
      {
        headers: { Authorization: `Bearer ${adminToken}` },
      }
    );
    assert(res.status === 200, `Expected 200, got ${res.status}`);
    const data = await res.json();
    assert(data.overall.totalLectures === 4, `Expected 4 total, got ${data.overall.totalLectures}`);
    assert(data.overall.present === 3, `Expected 3 present, got ${data.overall.present}`);
    assert(data.overall.absent === 1, `Expected 1 absent, got ${data.overall.absent}`);
    assert(data.overall.percentage === 75.0, `Expected 75.0%, got ${data.overall.percentage}`);
    assert(data.overall.isEligible === true, "Expected isEligible to be true at 75%");
    assert(data.overall.isDefaulter === false, "Expected isDefaulter to be false at 75%");
    assert(data.overall.requiredLecturesTo75 === 0, "Expected 0 required lectures when at 75%");
    console.log("  ✓ Attendance percentage and eligibility accurately calculated (3/4 = 75.0%).");
    passedTests++;
  }

  // -------------------------------------------------------------
  // TEST 12: 75% defaulter calculation
  // -------------------------------------------------------------
  console.log("\n▶ [12/15] Testing 75% defaulter calculation...");
  {
    // Setup student2 with 4 lectures: 1 Present, 3 Absent => 25.0% (Defaulter)
    // Formula: ceil(3 * Total - 4 * Attended) = ceil(3 * 4 - 4 * 1) = 8 lectures!
    await Attendance.deleteMany({
      studentId: student2._id,
      isLegacy: { $ne: true },
    });

    const dates = ["2026-11-01", "2026-11-02", "2026-11-03", "2026-11-04"];
    const statuses = ["Present", "Absent", "Absent", "Absent"];

    for (let i = 0; i < 4; i++) {
      await Attendance.create({
        studentId: student2._id,
        academicSessionId: activeSession._id,
        classSectionId: classSecA._id,
        subjectId: testSubjectA._id,
        periodNumber: 1,
        date: dates[i],
        status: statuses[i],
        isLegacy: false,
      });
    }

    const res = await fetch(
      `${baseUrl}/api/attendance/student/${student2._id}/summary`,
      {
        headers: { Authorization: `Bearer ${adminToken}` },
      }
    );
    assert(res.status === 200, `Expected 200, got ${res.status}`);
    const data = await res.json();
    assert(data.overall.totalLectures === 4, `Expected 4, got ${data.overall.totalLectures}`);
    assert(data.overall.percentage === 25.0, `Expected 25.0%, got ${data.overall.percentage}`);
    assert(data.overall.isDefaulter === true, "Expected isDefaulter: true");
    assert(data.overall.isEligible === false, "Expected isEligible: false");
    assert(
      data.overall.requiredLecturesTo75 === 8,
      `Expected 8 required lectures (3*4 - 4*1 = 8), got ${data.overall.requiredLecturesTo75}`
    );

    // Verify student2 appears in period-wise defaulter report
    const reportRes = await fetch(
      `${baseUrl}/api/attendance/reports/period-wise?classSectionId=${classSecA._id}&onlyDefaulters=true`,
      {
        headers: { Authorization: `Bearer ${adminToken}` },
      }
    );
    assert(reportRes.status === 200, `Expected 200, got ${reportRes.status}`);
    const reportData = await reportRes.json();
    const isStudent2InDefaulters = reportData.defaulters.some(
      (d) => d.student.id.toString() === student2._id.toString()
    );
    assert(isStudent2InDefaulters, "Student 2 must appear in defaulter list");
    console.log("  ✓ 75% Defaulter status and recovery requirement accurately computed (requires 8 lectures).");
    passedTests++;
  }

  // -------------------------------------------------------------
  // TEST 13: Legacy attendance preservation
  // -------------------------------------------------------------
  console.log("\n▶ [13/15] Testing legacy attendance preservation...");
  {
    const legacyCount = await Attendance.countDocuments({ isLegacy: true });
    assert(
      legacyCount === 8,
      `Expected exactly 8 legacy attendance records, found ${legacyCount}`
    );

    // Verify summary returns separate legacy block
    const res = await fetch(
      `${baseUrl}/api/attendance/student/${student1._id}/summary`,
      {
        headers: { Authorization: `Bearer ${adminToken}` },
      }
    );
    assert(res.status === 200, `Expected 200, got ${res.status}`);
    const data = await res.json();
    assert(data.legacy && typeof data.legacy.totalDays === "number", "Legacy summary must exist");
    assert(
      data.legacy.totalDays > 0,
      `Expected legacy records for student1, got ${data.legacy.totalDays}`
    );
    console.log(`  ✓ All 8 legacy records intact. Legacy days (${data.legacy.totalDays}) tracked separately.`);
    passedTests++;
  }

  // -------------------------------------------------------------
  // TEST 14: Existing attendance API compatibility
  // -------------------------------------------------------------
  console.log("\n▶ [14/15] Testing existing attendance API compatibility...");
  {
    // GET /api/attendance/my-attendance
    const myRes = await fetch(`${baseUrl}/api/attendance/my-attendance`, {
      headers: { Authorization: `Bearer ${student1Token}` },
    });
    assert(myRes.status === 200, `Expected 200, got ${myRes.status}`);
    const myData = await myRes.json();
    assert(myData.student && myData.student.rollNo === "101", "Legacy student profile returned");

    // GET /api/attendance/date/:date
    const dateRes = await fetch(`${baseUrl}/api/attendance/date/2026-08-26`, {
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    assert(dateRes.status === 200, `Expected 200, got ${dateRes.status}`);
    const dateData = await dateRes.json();
    assert(Array.isArray(dateData) && dateData.length > 0, "Legacy date attendance returned");
    console.log("  ✓ Legacy endpoints /my-attendance and /date/:date remain 100% backward compatible.");
    passedTests++;
  }

  // -------------------------------------------------------------
  // TEST 15: Concurrent duplicate requests
  // -------------------------------------------------------------
  console.log("\n▶ [15/15] Testing concurrent duplicate requests...");
  {
    const concurrentDate = "2026-11-20";
    const payload = JSON.stringify({
      academicSessionId: activeSession._id,
      classSectionId: classSecA._id,
      subjectId: testSubjectA._id,
      periodNumber: 1,
      date: concurrentDate,
      records: [{ studentId: student1._id, status: "Present" }],
    });

    // Fire 2 simultaneous bulk attendance requests
    const [p1, p2] = await Promise.all([
      fetch(`${baseUrl}/api/attendance/period/save-bulk`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${adminToken}`,
        },
        body: payload,
      }),
      fetch(`${baseUrl}/api/attendance/period/save-bulk`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${adminToken}`,
        },
        body: payload,
      }),
    ]);

    assert(p1.status === 200 && p2.status === 200, "Both concurrent requests must resolve cleanly");

    const count = await Attendance.countDocuments({
      studentId: student1._id,
      date: concurrentDate,
      subjectId: testSubjectA._id,
      periodNumber: 1,
    });
    assert(count === 1, `Expected exactly 1 document after concurrent requests, got ${count}`);
    console.log("  ✓ Concurrent requests resolved idempotently with exactly 1 document in DB.");
    passedTests++;
  }

  // Cleanup test artifacts
  console.log("\n🧹 Cleaning up test artifacts...");
  await Attendance.deleteMany({
    subjectId: { $in: [testSubjectA._id, testSubjectB._id] },
  });
  await TimetableSlot.deleteMany({ _id: testTimetableSlot._id });
  await TeacherAssignment.deleteMany({ _id: testAssignment._id });
  await Subject.deleteMany({ _id: { $in: [testSubjectA._id, testSubjectB._id] } });

  // Post-test live data verification
  const finalUsers = await User.countDocuments();
  const finalStudents = await Student.countDocuments();
  const finalAttendances = await Attendance.countDocuments();
  const finalLegacy = await Attendance.countDocuments({ isLegacy: true });

  assert(finalUsers === 4, `Expected 4 users, found ${finalUsers}`);
  assert(finalStudents === 2, `Expected 2 students, found ${finalStudents}`);
  assert(finalLegacy === 8, `Expected 8 legacy records, found ${finalLegacy}`);
  assert(finalAttendances === 8, `Expected 8 total attendance records, found ${finalAttendances}`);

  console.log("✓ Post-test database state verified: 4 users, 2 students, 8 legacy attendances preserved.");

  server.close();
  await mongoose.disconnect();

  console.log("\n===============================================================");
  console.log(`🎉 ALL ${passedTests} / 15 PHASE 2C TEST SCENARIOS PASSED SUCCESSFULLY!`);
  console.log("===============================================================\n");
}

runTests().catch(async (err) => {
  console.error("\n❌ PHASE 2C TEST FAILED:", err);
  if (server) server.close();
  await mongoose.disconnect();
  process.exit(1);
});
