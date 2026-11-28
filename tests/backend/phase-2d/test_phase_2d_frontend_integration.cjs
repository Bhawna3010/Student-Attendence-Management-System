/**
 * Automated Test Suite for Phase 2D: Frontend Period-Wise Attendance Integration
 *
 * Verifies all 10 Task 5 integration requirements:
 *  1. Admin attendance workflow (sessions, classes, subjects, slots)
 *  2. Teacher attendance workflow & assignment restrictions
 *  3. Period-wise roster fetching
 *  4. Saving new attendance
 *  5. Editing existing attendance
 *  6. All four attendance statuses (Present, Absent, Late, Excused)
 *  7. Bulk actions logic
 *  8. Empty roster and invalid selections
 *  9. Reports API integration
 * 10. Student summary integration
 */

try {
  require("node:dns/promises").setServers(["1.1.1.1", "8.8.8.8"]);
} catch (e) {}

require("../../helpers/testEnv.cjs");

const path = require("path");
const http = require("http");
const mongoose = require("mongoose");
const jwt = require("jsonwebtoken");

const app = require("../../../backend/server");
const User = require("../../../backend/models/User");
const Student = require("../../../backend/models/Student");
const Attendance = require("../../../backend/models/Attendance");
const AcademicSession = require("../../../backend/models/AcademicSession");
const ClassSection = require("../../../backend/models/ClassSection");
const Subject = require("../../../backend/models/Subject");
const PeriodSlot = require("../../../backend/models/PeriodSlot");

let server;
let baseUrl;
let adminToken;
let teacherBhawnaToken;
let teacherAmitToken;

let session;
let classSec;
let subjectCS101;
let subjectCS102;
let student1;
let student2;

function assert(condition, message) {
  if (!condition) {
    throw new Error(`Assertion Failed: ${message}`);
  }
}

async function runTests() {
  console.log("==================================================================");
  console.log("🧪 STARTING PHASE 2D: FRONTEND INTEGRATION AUTOMATED TEST SUITE");
  console.log("==================================================================\n");

  await mongoose.connect(process.env.MONGO_URI);
  server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, resolve));
  baseUrl = `http://127.0.0.1:${server.address().port}`;

  // 1. Fetch core entities
  session =
    (await AcademicSession.findOne({ isCurrent: true })) ||
    (await AcademicSession.findOne({ status: "Active" }));
  assert(session, "Academic session must exist");

  classSec = await ClassSection.findOne({ name: "B.Tech CSE - Sec A" });
  assert(classSec, "Class Section B.Tech CSE - Sec A must exist");

  subjectCS101 = await Subject.findOne({ code: "CS101" });
  subjectCS102 = await Subject.findOne({ code: "CS102" });
  assert(subjectCS101 && subjectCS102, "Subjects CS101 and CS102 must exist");

  const adminUser = await User.findOne({ role: "admin" });
  const teacherBhawna = await User.findOne({
    email: new RegExp("^Bhawna@geetauniversity\\.edu\\.in$", "i"),
  });
  const teacherAmit = await User.findOne({ email: "amit@example.com" });
  assert(adminUser && teacherBhawna && teacherAmit, "Users must exist");

  student1 = await Student.findOne({ rollNo: "101" });
  student2 = await Student.findOne({ rollNo: "102" });
  assert(student1 && student2, "Students 101 and 102 must exist");

  // 2. Tokens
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

  let passedTests = 0;

  // -------------------------------------------------------------
  // TEST 1: Admin Attendance Workflow (Sessions, Classes, Subjects, Slots)
  // -------------------------------------------------------------
  console.log("▶ [1/10] Testing Admin Attendance Workflow...");
  {
    const [sessRes, classRes, subRes, slotRes] = await Promise.all([
      fetch(`${baseUrl}/api/academic/sessions`, {
        headers: { Authorization: `Bearer ${adminToken}` },
      }),
      fetch(`${baseUrl}/api/academic/classes`, {
        headers: { Authorization: `Bearer ${adminToken}` },
      }),
      fetch(`${baseUrl}/api/academic/subjects`, {
        headers: { Authorization: `Bearer ${adminToken}` },
      }),
      fetch(`${baseUrl}/api/academic/period-slots`, {
        headers: { Authorization: `Bearer ${adminToken}` },
      }),
    ]);

    assert(sessRes.status === 200, "Admin can fetch sessions");
    assert(classRes.status === 200, "Admin can fetch classes");
    assert(subRes.status === 200, "Admin can fetch subjects");
    assert(slotRes.status === 200, "Admin can fetch period slots");

    const subjectsList = await subRes.json();
    assert(
      subjectsList.some((s) => s.code === "CS101") &&
        subjectsList.some((s) => s.code === "CS102"),
      "Admin sees both CS101 and CS102 subjects"
    );

    console.log("  ✓ Admin retrieves institution-wide academic structure (sessions, classes, all subjects, slots).");
    passedTests++;
  }

  // -------------------------------------------------------------
  // TEST 2: Teacher Attendance Workflow & Assignment Restrictions
  // -------------------------------------------------------------
  console.log("\n▶ [2/10] Testing Teacher Workflow & Scoping Restrictions...");
  {
    // Teacher Bhawna (Assigned to CS101)
    const bhawnaSubRes = await fetch(`${baseUrl}/api/academic/subjects`, {
      headers: { Authorization: `Bearer ${teacherBhawnaToken}` },
    });
    assert(bhawnaSubRes.status === 200, "Bhawna can fetch subjects");
    const bhawnaSubs = await bhawnaSubRes.json();
    assert(
      bhawnaSubs.some((s) => s.code === "CS101"),
      "Bhawna has access to assigned subject CS101"
    );
    assert(
      !bhawnaSubs.some((s) => s.code === "CS102"),
      "Bhawna is strictly restricted from unassigned subject CS102"
    );

    // Teacher Amit (No assignments)
    const amitClassRes = await fetch(`${baseUrl}/api/academic/classes`, {
      headers: { Authorization: `Bearer ${teacherAmitToken}` },
    });
    assert(amitClassRes.status === 200, "Amit can call classes");
    const amitClasses = await amitClassRes.json();
    assert(amitClasses.length === 0, "Unassigned teacher receives empty class list");

    console.log("  ✓ Server-side scoping verified: Bhawna restricted to assigned CS101; Amit sees 0 classes.");
    passedTests++;
  }

  // -------------------------------------------------------------
  // TEST 3: Period-Wise Roster Fetching
  // -------------------------------------------------------------
  console.log("\n▶ [3/10] Testing Period-Wise Roster Fetching...");
  {
    const testDate = "2026-11-23"; // Monday
    const res = await fetch(
      `${baseUrl}/api/attendance/period?academicSessionId=${session._id}&classSectionId=${classSec._id}&subjectId=${subjectCS101._id}&date=${testDate}&periodNumber=1`,
      {
        headers: { Authorization: `Bearer ${teacherBhawnaToken}` },
      }
    );

    assert(res.status === 200, `Expected 200 for roster fetch, got ${res.status}`);
    const data = await res.json();
    assert(data.lecture, "Lecture metadata returned");
    assert(Array.isArray(data.roster), "Roster array returned");
    assert(data.roster.length === 2, `Expected 2 students in roster, got ${data.roster.length}`);
    assert(
      data.roster.some((s) => s.rollNo === "101") &&
        data.roster.some((s) => s.rollNo === "102"),
      "Roster contains students 101 and 102"
    );

    console.log(`  ✓ Roster fetched: ${data.roster.length} students loaded with lecture metadata.`);
    passedTests++;
  }

  // -------------------------------------------------------------
  // TEST 4: Saving New Attendance
  // -------------------------------------------------------------
  console.log("\n▶ [4/10] Testing Saving New Attendance...");
  const testDate = "2026-11-23";
  // Clean any existing test records for testDate Period 1
  await Attendance.deleteMany({
    date: testDate,
    periodNumber: 1,
    subjectId: subjectCS101._id,
  });

  {
    const res = await fetch(`${baseUrl}/api/attendance/period/save-bulk`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${teacherBhawnaToken}`,
      },
      body: JSON.stringify({
        academicSessionId: session._id,
        classSectionId: classSec._id,
        subjectId: subjectCS101._id,
        periodNumber: 1,
        date: testDate,
        records: [
          { studentId: student1._id, status: "Present", remarks: "On time" },
          { studentId: student2._id, status: "Absent", remarks: "Sick leave" },
        ],
      }),
    });

    assert(res.status === 200, `Expected 200, got ${res.status}`);
    const data = await res.json();
    assert(data.savedCount === 2, `Expected savedCount 2, got ${data.savedCount}`);
    assert(data.updatedCount === 0, `Expected updatedCount 0, got ${data.updatedCount}`);
    assert(data.failedCount === 0, "Expected 0 failedCount");

    console.log("  ✓ Saved 2 new period attendance records via bulk save API.");
    passedTests++;
  }

  // -------------------------------------------------------------
  // TEST 5: Editing Existing Attendance
  // -------------------------------------------------------------
  console.log("\n▶ [5/10] Testing Editing Existing Attendance...");
  {
    // Update student2 from Absent to Present
    const res = await fetch(`${baseUrl}/api/attendance/period/save-bulk`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${teacherBhawnaToken}`,
      },
      body: JSON.stringify({
        academicSessionId: session._id,
        classSectionId: classSec._id,
        subjectId: subjectCS101._id,
        periodNumber: 1,
        date: testDate,
        records: [
          { studentId: student1._id, status: "Present", remarks: "On time" },
          { studentId: student2._id, status: "Present", remarks: "Reported late" },
        ],
      }),
    });

    assert(res.status === 200, `Expected 200, got ${res.status}`);
    const data = await res.json();
    assert(data.savedCount === 0, `Expected savedCount 0, got ${data.savedCount}`);
    assert(data.updatedCount === 2, `Expected updatedCount 2, got ${data.updatedCount}`);

    const updated = await Attendance.findOne({
      studentId: student2._id,
      date: testDate,
      periodNumber: 1,
      subjectId: subjectCS101._id,
    });
    assert(updated.status === "Present", "Status updated to Present in DB");
    assert(updated.remarks === "Reported late", "Remarks updated in DB");

    console.log("  ✓ Edited existing attendance records (updatedCount: 2). DB reflects new status and remarks.");
    passedTests++;
  }

  // -------------------------------------------------------------
  // TEST 6: All Four Attendance Statuses (Present, Absent, Late, Excused)
  // -------------------------------------------------------------
  console.log("\n▶ [6/10] Testing All Four Attendance Statuses...");
  {
    // Save Period 2 with Present and Late
    const resP2 = await fetch(`${baseUrl}/api/attendance/period/save-bulk`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${adminToken}`,
      },
      body: JSON.stringify({
        academicSessionId: session._id,
        classSectionId: classSec._id,
        subjectId: subjectCS101._id,
        periodNumber: 2,
        date: testDate,
        records: [
          { studentId: student1._id, status: "Late", remarks: "Traffic delay" },
          { studentId: student2._id, status: "Excused", remarks: "Official sports duty" },
        ],
      }),
    });

    assert(resP2.status === 200, `Expected 200 for Period 2, got ${resP2.status}`);

    const recLate = await Attendance.findOne({
      studentId: student1._id,
      date: testDate,
      periodNumber: 2,
      subjectId: subjectCS101._id,
    });
    const recExcused = await Attendance.findOne({
      studentId: student2._id,
      date: testDate,
      periodNumber: 2,
      subjectId: subjectCS101._id,
    });

    assert(recLate && recLate.status === "Late", "Late status verified");
    assert(recExcused && recExcused.status === "Excused", "Excused status verified");

    console.log("  ✓ All 4 statuses ('Present', 'Absent', 'Late', 'Excused') accepted and stored faithfully.");
    passedTests++;
  }

  // -------------------------------------------------------------
  // TEST 7: Bulk Actions Logic
  // -------------------------------------------------------------
  console.log("\n▶ [7/10] Testing Bulk Actions Logic (Mark All Present/Absent)...");
  {
    // Simulate frontend "Mark All Absent" action submitted
    const res = await fetch(`${baseUrl}/api/attendance/period/save-bulk`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${adminToken}`,
      },
      body: JSON.stringify({
        academicSessionId: session._id,
        classSectionId: classSec._id,
        subjectId: subjectCS101._id,
        periodNumber: 3,
        date: testDate,
        records: [
          { studentId: student1._id, status: "Absent", remarks: "" },
          { studentId: student2._id, status: "Absent", remarks: "" },
        ],
      }),
    });

    assert(res.status === 200, `Expected 200, got ${res.status}`);
    const data = await res.json();
    assert(data.savedCount === 2, `Expected 2 savedCount, got ${data.savedCount}`);

    const countAbsent = await Attendance.countDocuments({
      date: testDate,
      periodNumber: 3,
      status: "Absent",
    });
    assert(countAbsent === 2, `Expected 2 Absent records, got ${countAbsent}`);

    console.log("  ✓ Bulk action logic verified: All students marked and saved in one atomic operation.");
    passedTests++;
  }

  // -------------------------------------------------------------
  // TEST 8: Empty Roster and Invalid Selections
  // -------------------------------------------------------------
  console.log("\n▶ [8/10] Testing Empty Roster & Invalid Selections Validation...");
  {
    // Empty records array
    const emptyRes = await fetch(`${baseUrl}/api/attendance/period/save-bulk`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${adminToken}`,
      },
      body: JSON.stringify({
        academicSessionId: session._id,
        classSectionId: classSec._id,
        subjectId: subjectCS101._id,
        periodNumber: 1,
        date: testDate,
        records: [],
      }),
    });
    assert(emptyRes.status === 400, "Empty records rejected with 400 Bad Request");

    // Missing subjectId
    const missingSubRes = await fetch(`${baseUrl}/api/attendance/period/save-bulk`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${adminToken}`,
      },
      body: JSON.stringify({
        academicSessionId: session._id,
        classSectionId: classSec._id,
        periodNumber: 1,
        date: testDate,
        records: [{ studentId: student1._id, status: "Present" }],
      }),
    });
    assert(missingSubRes.status === 400, "Missing subjectId rejected with 400 Bad Request");

    // Teacher Bhawna marking unassigned subject CS102
    const unassignedRes = await fetch(`${baseUrl}/api/attendance/period/save-bulk`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${teacherBhawnaToken}`,
      },
      body: JSON.stringify({
        academicSessionId: session._id,
        classSectionId: classSec._id,
        subjectId: subjectCS102._id,
        periodNumber: 1,
        date: testDate,
        records: [{ studentId: student1._id, status: "Present" }],
      }),
    });
    assert(unassignedRes.status === 403, "Unassigned subject marking rejected with 403 Forbidden");

    console.log("  ✓ Validation errors, missing parameters, and unauthorized teacher attempts cleanly rejected.");
    passedTests++;
  }

  // -------------------------------------------------------------
  // TEST 9: Reports API Integration
  // -------------------------------------------------------------
  console.log("\n▶ [9/10] Testing Reports API Integration...");
  {
    const res = await fetch(
      `${baseUrl}/api/attendance/reports/period-wise?classSectionId=${classSec._id}&startDate=2026-11-01&endDate=2026-11-30`,
      {
        headers: { Authorization: `Bearer ${adminToken}` },
      }
    );

    assert(res.status === 200, `Expected 200 for reports, got ${res.status}`);
    const reportData = await res.json();

    assert(reportData.overallStats, "overallStats present");
    assert(reportData.overallStats.totalLectures > 0, "totalLectures recorded");
    assert(Array.isArray(reportData.studentStats), "studentStats array present");
    assert(Array.isArray(reportData.subjectStats), "subjectStats array present");
    assert(Array.isArray(reportData.defaulters), "defaulters array present");

    // Test onlyDefaulters filter
    const defaultersRes = await fetch(
      `${baseUrl}/api/attendance/reports/period-wise?classSectionId=${classSec._id}&onlyDefaulters=true`,
      {
        headers: { Authorization: `Bearer ${adminToken}` },
      }
    );
    assert(defaultersRes.status === 200, "onlyDefaulters filter works");
    const defaultersData = await defaultersRes.json();
    assert(
      defaultersData.studentStats.every((s) => s.isDefaulter === true),
      "All returned student records in defaulter view are marked as defaulters (< 75%)"
    );

    console.log(`  ✓ Reports API returned full analytics: ${reportData.studentStats.length} students, ${reportData.defaulterCount} defaulter(s).`);
    passedTests++;
  }

  // -------------------------------------------------------------
  // TEST 10: Student Summary Integration (GET /api/attendance/student/:id/summary)
  // -------------------------------------------------------------
  console.log("\n▶ [10/10] Testing Student Summary Integration...");
  {
    const res = await fetch(
      `${baseUrl}/api/attendance/student/${student1._id}/summary`,
      {
        headers: { Authorization: `Bearer ${adminToken}` },
      }
    );

    assert(res.status === 200, `Expected 200, got ${res.status}`);
    const summary = await res.json();

    assert(summary.student && summary.student.rollNo === "101", "Student profile returned");
    assert(summary.overall && typeof summary.overall.percentage === "number", "Overall stats returned");
    assert(typeof summary.overall.isEligible === "boolean", "isEligible boolean present");
    assert(typeof summary.overall.requiredLecturesTo75 === "number", "requiredLecturesTo75 present");
    assert(Array.isArray(summary.subjectWise), "Subject-wise array present");
    assert(summary.legacy && typeof summary.legacy.totalDays === "number", "Separate legacy attendance block present");

    console.log(`  ✓ Student summary verified: Overall ${summary.overall.percentage}%, legacy days: ${summary.legacy.totalDays}.`);
    passedTests++;
  }

  // Cleanup test attendance records created in this test run
  console.log("\n🧹 Cleaning up temporary test attendance records...");
  await Attendance.deleteMany({
    date: testDate,
    subjectId: subjectCS101._id,
  });

  const finalUsers = await User.countDocuments();
  const finalStudents = await Student.countDocuments();
  const finalLegacy = await Attendance.countDocuments({ isLegacy: true });

  assert(finalUsers === 4, `Expected 4 users, found ${finalUsers}`);
  assert(finalStudents === 2, `Expected 2 students, found ${finalStudents}`);
  assert(finalLegacy === 8, `Expected 8 legacy records, found ${finalLegacy}`);

  console.log("✓ Live database state confirmed preserved: 4 users, 2 students, 8 legacy attendances intact.");

  server.close();
  await mongoose.disconnect();

  console.log("\n==================================================================");
  console.log(`🎉 ALL ${passedTests} / 10 PHASE 2D INTEGRATION SCENARIOS PASSED!`);
  console.log("==================================================================\n");
}

runTests().catch(async (err) => {
  console.error("\n❌ PHASE 2D TEST FAILED:", err);
  if (server) server.close();
  await mongoose.disconnect();
  process.exit(1);
});
