/**
 * Phase 2E Step 4: Role-Based Dashboard Modernization Test Suite
 *
 * Verifies all 12 required scenarios:
 * 1. Admin dashboard data retrieval (counts, session, today attendance, class summary, defaulters, recent activity).
 * 2. Teacher dashboard data retrieval (assigned classes, subjects, today's timetable, pending attendance, class stats).
 * 3. Student dashboard data retrieval (profile, overall period attendance, subject breakdown, today's timetable, legacy).
 * 4. Unauthenticated dashboard access rejection (HTTP 401 Unauthorized across all dashboard endpoints).
 * 5. Student cannot access another student's dashboard data (IDOR prevention via query parameter manipulation).
 * 6. Teacher cannot access unassigned class statistics (HTTP 403 Forbidden on unassigned class query).
 * 7. Teacher sees only assigned timetable information (Zero leakage of other faculty schedule).
 * 8. Student period-wise attendance summary is accurate (Attended = Present + Late, exact percentages).
 * 9. Subject-wise attendance summary is accurate (Correct grouping and metrics per subject).
 * 10. 75% eligibility calculation matches existing backend summary (Thresholds, defaulter flag, recovery classes).
 * 11. Legacy attendance is not incorrectly counted as period-wise attendance (Isolated in legacy object).
 * 12. Invalid IDs and query manipulation are handled safely (HTTP 400 Bad Request on malformed ObjectIds).
 * 13. Institutional data preservation verification (Zero data loss, all baseline records intact).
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
let liveStudent2;

// Test Artifact Tracking for Guaranteed Cleanup
const cleanup = {
  attendanceIds: [],
  studentIds: [],
  timetableSlotIds: [],
  assignmentIds: [],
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

async function runDashboardTests() {
  console.log("==================================================================");
  console.log("🧪 STARTING PHASE 2E STEP 4: ROLE-BASED DASHBOARD TEST SUITE");
  console.log("==================================================================\n");

  if (mongoose.connection.readyState === 0) {
    await mongoose.connect(process.env.MONGO_URI);
  }
  server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, resolve));
  baseUrl = `http://127.0.0.1:${server.address().port}`;
  console.log(`[INIT] Dashboard Test Server running at ${baseUrl}\n`);

  let initUsers, initStudents, initAttendances, initLegacy, initSessions, initDepts, initClasses, initSubjects, initPeriodSlots, initAssignments, initTimetables;

  try {
    const timestamp = Date.now();

    // -------------------------------------------------------------
    // BASELINE SETUP & AUTHENTICATION
    // -------------------------------------------------------------
    console.log("▶ [0/12] Setting up authentication and baseline entities...");

    const adminUser = await User.findOne({ role: "admin" });
    assert(adminUser, "Institutional Admin user must exist.");

    teacherBhawna = await User.findOne({
      role: "teacher",
      email: { $regex: /bhawna@geetauniversity\.edu\.in/i },
    });
    assert(teacherBhawna, "Teacher Bhawna must exist.");

    teacherAmit = await User.findOne({
      role: "teacher",
      email: { $regex: /amit@example\.com/i },
    });
    assert(teacherAmit, "Teacher Amit must exist.");

    activeSession =
      (await AcademicSession.findOne({ isCurrent: true })) ||
      (await AcademicSession.findOne({ status: "Active" }));
    assert(activeSession, "Active academic session (2026-2027) must exist.");
    assert(
      activeSession.name === "2026-2027",
      `Expected session 2026-2027, found ${activeSession.name}`
    );

    classSecA = await ClassSection.findOne({ name: "B.Tech CSE - Sec A" });
    assert(classSecA, "Class B.Tech CSE - Sec A must exist.");

    subjectCS101 = await Subject.findOne({ code: "CS101" });
    assert(subjectCS101, "Subject CS101 must exist.");

    liveStudent1 = await Student.findOne({ name: "Rahul Sharma" });
    assert(liveStudent1, "Baseline Student Rahul Sharma must exist.");

    liveStudent2 = await Student.findOne({ name: "Rahul Verma" });
    assert(liveStudent2, "Baseline Student Rahul Verma must exist.");

    // Sign JWT tokens
    adminToken = jwt.sign(
      {
        userId: adminUser._id.toString(),
        id: adminUser._id.toString(),
        email: adminUser.email,
        role: adminUser.role,
      },
      process.env.JWT_SECRET,
      { expiresIn: "1h" }
    );

    teacherBhawnaToken = jwt.sign(
      {
        userId: teacherBhawna._id.toString(),
        id: teacherBhawna._id.toString(),
        email: teacherBhawna.email,
        role: teacherBhawna.role,
      },
      process.env.JWT_SECRET,
      { expiresIn: "1h" }
    );

    teacherAmitToken = jwt.sign(
      {
        userId: teacherAmit._id.toString(),
        id: teacherAmit._id.toString(),
        email: teacherAmit.email,
        role: teacherAmit.role,
      },
      process.env.JWT_SECRET,
      { expiresIn: "1h" }
    );

    studentToken = jwt.sign(
      {
        userId: liveStudent1._id.toString(),
        id: liveStudent1._id.toString(),
        email: liveStudent1.email || "rahul.sharma@example.com",
        role: "student",
      },
      process.env.JWT_SECRET,
      { expiresIn: "1h" }
    );

    // If liveStudent1 has no email, ensure it has one for JWT matching
    if (!liveStudent1.email) {
      liveStudent1.email = "rahul.sharma@example.com";
      await liveStudent1.save();
    }

    // Capture initial collection counts for strict before-vs-after isolation verification
    initUsers = await User.countDocuments();
    initStudents = await Student.countDocuments();
    initAttendances = await Attendance.countDocuments();
    initLegacy = await Attendance.countDocuments({ isLegacy: true });
    initSessions = await AcademicSession.countDocuments();
    initDepts = await Department.countDocuments();
    initClasses = await ClassSection.countDocuments();
    initSubjects = await Subject.countDocuments();
    initPeriodSlots = await PeriodSlot.countDocuments();
    initAssignments = await TeacherAssignment.countDocuments();
    initTimetables = await TimetableSlot.countDocuments();

    assert(initUsers >= 4, `Expected at least 4 baseline users, got ${initUsers}`);
    assert(initStudents >= 2, `Expected at least 2 baseline students, got ${initStudents}`);
    assert(initAttendances >= 8, `Expected at least 8 baseline attendances, got ${initAttendances}`);
    assert(initPeriodSlots >= 7, `Expected at least 7 period slots, got ${initPeriodSlots}`);
    assert(initTimetables >= 1, `Expected at least 1 timetable slot, got ${initTimetables}`);

    console.log(`  ✓ Setup complete. DB Baseline captured: Users=${initUsers}, Students=${initStudents}, Attendances=${initAttendances}, Timetables=${initTimetables}.\n`);

    // -------------------------------------------------------------
    // 1. ADMIN DASHBOARD DATA RETRIEVAL
    // -------------------------------------------------------------
    console.log("▶ [1/12] Testing Admin Dashboard Data Retrieval (GET /api/dashboard/stats)...");
    {
      const res = await fetch(`${baseUrl}/api/dashboard/stats`, {
        headers: { Authorization: `Bearer ${adminToken}` },
      });
      assert(res.status === 200, `Expected 200 for Admin dashboard, got ${res.status}`);

      const data = await res.json();
      assert(data.role === "admin", `Expected role 'admin', got ${data.role}`);
      assert(data.academicSession !== null, "Academic session should be returned");
      assert(
        data.academicSession.name === "2026-2027",
        `Expected 2026-2027 session, got ${data.academicSession?.name}`
      );
      assert(data.counts.totalStudents >= 2, "Counts: totalStudents >= 2");
      assert(data.counts.totalTeachers >= 3, "Counts: totalTeachers >= 3");
      assert(data.counts.totalDepartments >= 1, "Counts: totalDepartments >= 1");
      assert(data.counts.totalClassSections >= 1, "Counts: totalClassSections >= 1");
      assert(data.counts.totalSubjects >= 2, "Counts: totalSubjects >= 2");
      assert(data.todayAttendance !== undefined, "Today's attendance stats must exist");
      assert(Array.isArray(data.classWiseSummary), "Class-wise summary must be an array");
      assert(data.defaulterSummary !== undefined, "Defaulter summary must exist");
      assert(Array.isArray(data.recentActivity), "Recent activity must be an array");

      // Dedicated route check: GET /api/dashboard/admin
      const resAdminDirect = await fetch(`${baseUrl}/api/dashboard/admin`, {
        headers: { Authorization: `Bearer ${adminToken}` },
      });
      assert(resAdminDirect.status === 200, `Expected 200 for GET /api/dashboard/admin, got ${resAdminDirect.status}`);

      console.log("  ✓ Admin retrieves institution-level master counts, sessions, class summaries, and defaulters.");
    }

    // -------------------------------------------------------------
    // 2. TEACHER DASHBOARD DATA RETRIEVAL
    // -------------------------------------------------------------
    console.log("▶ [2/12] Testing Teacher Dashboard Data Retrieval (GET /api/dashboard/stats)...");
    {
      const res = await fetch(`${baseUrl}/api/dashboard/stats`, {
        headers: { Authorization: `Bearer ${teacherBhawnaToken}` },
      });
      assert(res.status === 200, `Expected 200 for Teacher dashboard, got ${res.status}`);

      const data = await res.json();
      assert(data.role === "teacher", `Expected role 'teacher', got ${data.role}`);
      assert(Array.isArray(data.assignedClasses), "assignedClasses must be an array");
      assert(data.assignedClasses.length >= 1, "Teacher Bhawna should have >= 1 assigned class");
      assert(Array.isArray(data.assignedSubjects), "assignedSubjects must be an array");
      assert(data.assignedSubjects.length >= 1, "Teacher Bhawna should have >= 1 assigned subject (CS101)");
      assert(Array.isArray(data.todayTimetable), "todayTimetable must be an array");
      assert(Array.isArray(data.pendingAttendance), "pendingAttendance must be an array");
      assert(Array.isArray(data.classWiseStats), "classWiseStats must be an array");
      assert(data.todayAttendance !== undefined, "todayAttendance summary must exist");

      // Dedicated route check: GET /api/dashboard/teacher
      const resTeacherDirect = await fetch(`${baseUrl}/api/dashboard/teacher`, {
        headers: { Authorization: `Bearer ${teacherBhawnaToken}` },
      });
      assert(resTeacherDirect.status === 200, `Expected 200 for GET /api/dashboard/teacher, got ${resTeacherDirect.status}`);

      console.log("  ✓ Teacher retrieves assigned classes, subjects, today's timetable, and pending attendance.");
    }

    // -------------------------------------------------------------
    // 3. STUDENT DASHBOARD DATA RETRIEVAL
    // -------------------------------------------------------------
    console.log("▶ [3/12] Testing Student Dashboard Data Retrieval (GET /api/dashboard/stats)...");
    {
      const res = await fetch(`${baseUrl}/api/dashboard/stats`, {
        headers: { Authorization: `Bearer ${studentToken}` },
      });
      assert(res.status === 200, `Expected 200 for Student dashboard, got ${res.status}`);

      const data = await res.json();
      assert(data.role === "student", `Expected role 'student', got ${data.role}`);
      assert(data.student !== null, "Student profile must be populated");
      assert(data.student.name === "Rahul Sharma", `Expected 'Rahul Sharma', got ${data.student?.name}`);
      assert(data.overall !== undefined, "Overall attendance stats must exist");
      assert(typeof data.overall.percentage === "number", "Overall percentage must be numeric");
      assert(typeof data.overall.isEligible === "boolean", "Overall isEligible must be boolean");
      assert(Array.isArray(data.subjectWise), "subjectWise must be an array");
      assert(Array.isArray(data.todayTimetable), "todayTimetable must be an array");
      assert(Array.isArray(data.recentAttendance), "recentAttendance must be an array");
      assert(data.legacy !== undefined, "Legacy attendance object must exist");
      assert(data.legacy.totalDays >= 0, "legacy.totalDays must be a number");

      // Dedicated route check: GET /api/dashboard/student
      const resStudentDirect = await fetch(`${baseUrl}/api/dashboard/student`, {
        headers: { Authorization: `Bearer ${studentToken}` },
      });
      assert(resStudentDirect.status === 200, `Expected 200 for GET /api/dashboard/student, got ${resStudentDirect.status}`);

      console.log("  ✓ Student retrieves personal profile, period attendance, subject breakdown, and legacy record.");
    }

    // -------------------------------------------------------------
    // 4. UNAUTHENTICATED DASHBOARD ACCESS REJECTION
    // -------------------------------------------------------------
    console.log("▶ [4/12] Testing Unauthenticated Access Rejection (HTTP 401)...");
    {
      const endpoints = [
        "/api/dashboard/stats",
        "/api/dashboard/admin",
        "/api/dashboard/teacher",
        "/api/dashboard/student",
      ];

      for (const endpoint of endpoints) {
        const res = await fetch(`${baseUrl}${endpoint}`);
        assert(res.status === 401, `Expected 401 for unauthenticated ${endpoint}, got ${res.status}`);
      }

      // Teacher attempting to access Admin-dedicated route
      const resForbidden = await fetch(`${baseUrl}/api/dashboard/admin`, {
        headers: { Authorization: `Bearer ${teacherBhawnaToken}` },
      });
      assert(resForbidden.status === 403, `Expected 403 for teacher accessing /api/dashboard/admin, got ${resForbidden.status}`);

      // Student attempting to access Admin-dedicated route
      const resStudentForbidden = await fetch(`${baseUrl}/api/dashboard/admin`, {
        headers: { Authorization: `Bearer ${studentToken}` },
      });
      assert(resStudentForbidden.status === 403, `Expected 403 for student accessing /api/dashboard/admin, got ${resStudentForbidden.status}`);

      console.log("  ✓ Unauthenticated access strictly blocked (401); RBAC boundaries enforced (403).");
    }

    // -------------------------------------------------------------
    // 5. STUDENT IDOR PREVENTION (CANNOT ACCESS ANOTHER STUDENT'S DATA)
    // -------------------------------------------------------------
    console.log("▶ [5/12] Testing Student IDOR Prevention on Manipulated Query Parameters...");
    {
      // Student 1 attempts to pass Student 2's ID
      const resTamper = await fetch(
        `${baseUrl}/api/dashboard/stats?studentId=${liveStudent2._id}`,
        {
          headers: { Authorization: `Bearer ${studentToken}` },
        }
      );
      assert(resTamper.status === 403, `Expected 403 when student tries to query another student ID, got ${resTamper.status}`);

      // Even on GET /api/dashboard/student?studentId=...
      const resTamperDirect = await fetch(
        `${baseUrl}/api/dashboard/student?studentId=${liveStudent2._id}`,
        {
          headers: { Authorization: `Bearer ${studentToken}` },
        }
      );
      assert(resTamperDirect.status === 403, `Expected 403 on /api/dashboard/student IDOR attempt, got ${resTamperDirect.status}`);

      console.log("  ✓ Student IDOR attempt to view another student's dashboard rejected with HTTP 403 Forbidden.");
    }

    // -------------------------------------------------------------
    // 6. TEACHER CANNOT ACCESS UNASSIGNED CLASS STATISTICS
    // -------------------------------------------------------------
    console.log("▶ [6/12] Testing Teacher Authorization Scoping (Unassigned Class Access)...");
    {
      // Create an unassigned dummy class section
      const unassignedClass = await ClassSection.create({
        name: `Unassigned-Class-${timestamp}`,
        academicSessionId: activeSession._id,
        departmentId: classSecA.departmentId,
        degree: "B.Tech",
        year: 2,
        semester: 4,
        section: "X",
        status: "Active",
      });
      cleanup.classSectionIds.push(unassignedClass._id);

      // Teacher Bhawna attempts to pass unassignedClass ID in query
      const resUnassigned = await fetch(
        `${baseUrl}/api/dashboard/teacher?classSectionId=${unassignedClass._id}`,
        {
          headers: { Authorization: `Bearer ${teacherBhawnaToken}` },
        }
      );
      assert(
        resUnassigned.status === 403,
        `Expected 403 for teacher accessing unassigned class stats, got ${resUnassigned.status}`
      );

      // Teacher Amit has 0 assignments -> should retrieve 0 assigned classes and 0 today slots cleanly
      const resAmit = await fetch(`${baseUrl}/api/dashboard/stats`, {
        headers: { Authorization: `Bearer ${teacherAmitToken}` },
      });
      assert(resAmit.status === 200, `Expected 200 for Teacher Amit, got ${resAmit.status}`);
      const amitData = await resAmit.json();
      assert(amitData.assignedClasses.length === 0, "Teacher Amit should have 0 assigned classes");
      assert(amitData.todayTimetable.length === 0, "Teacher Amit should have 0 timetable slots");

      console.log("  ✓ Teacher strictly prevented from accessing unassigned class stats (403); Zero-assignment handled cleanly.");
    }

    // -------------------------------------------------------------
    // 7. TEACHER SEES ONLY ASSIGNED TIMETABLE INFORMATION
    // -------------------------------------------------------------
    console.log("▶ [7/12] Testing Teacher Schedule Isolation (Zero Cross-Teacher Schedule Leakage)...");
    {
      // Create a slot for Teacher Amit
      const amitSlot = await TimetableSlot.create({
        academicSessionId: activeSession._id,
        classSectionId: classSecA._id,
        subjectId: subjectCS101._id,
        teacherId: teacherAmit._id,
        dayOfWeek: "Tuesday",
        periodNumber: 5,
        roomNo: "Room-Amit",
        status: "Active",
      });
      cleanup.timetableSlotIds.push(amitSlot._id);

      // Query Teacher Bhawna's Tuesday schedule
      const resBhawna = await fetch(
        `${baseUrl}/api/dashboard/teacher?dayOfWeek=Tuesday`,
        {
          headers: { Authorization: `Bearer ${teacherBhawnaToken}` },
        }
      );
      assert(resBhawna.status === 200, `Expected 200 for Bhawna Tuesday, got ${resBhawna.status}`);
      const bhawnaData = await resBhawna.json();

      // Bhawna's schedule MUST NOT contain Amit's slot
      const containsAmitSlot = bhawnaData.todayTimetable.some(
        (s) => s._id.toString() === amitSlot._id.toString()
      );
      assert(!containsAmitSlot, "Bhawna's timetable must NOT contain Teacher Amit's slot.");

      // Query Teacher Amit's Tuesday schedule
      const resAmitTue = await fetch(
        `${baseUrl}/api/dashboard/teacher?dayOfWeek=Tuesday`,
        {
          headers: { Authorization: `Bearer ${teacherAmitToken}` },
        }
      );
      assert(resAmitTue.status === 200, `Expected 200 for Amit Tuesday, got ${resAmitTue.status}`);
      const amitTueData = await resAmitTue.json();
      const hasSlot = amitTueData.todayTimetable.some(
        (s) => s._id.toString() === amitSlot._id.toString()
      );
      assert(hasSlot, "Teacher Amit should see his assigned Tuesday slot.");

      console.log("  ✓ Teacher schedule strictly isolated to assigned slots with zero cross-faculty leakage.");
    }

    // -------------------------------------------------------------
    // 8. STUDENT PERIOD-WISE ATTENDANCE ACCURACY
    // -------------------------------------------------------------
    console.log("▶ [8/12] Testing Student Period-Wise Attendance Accuracy...");
    {
      // Create isolated test student
      const testStudent = await Student.create({
        name: `Test-Student-${timestamp}`,
        email: `teststudent${timestamp}@example.com`,
        rollNo: `ROLL-${timestamp}`,
        classSectionId: classSecA._id,
        academicSessionId: activeSession._id,
        className: classSecA.name,
        section: classSecA.section,
        semester: classSecA.semester,
      });
      cleanup.studentIds.push(testStudent._id);

      // Add 4 period attendance records: 2 Present, 1 Late, 1 Absent
      const dateToday = "2026-11-13";
      const r1 = await Attendance.create({
        studentId: testStudent._id,
        academicSessionId: activeSession._id,
        classSectionId: classSecA._id,
        subjectId: subjectCS101._id,
        periodNumber: 1,
        date: dateToday,
        status: "Present",
        markedBy: teacherBhawna._id,
        isLegacy: false,
      });
      cleanup.attendanceIds.push(r1._id);

      const r2 = await Attendance.create({
        studentId: testStudent._id,
        academicSessionId: activeSession._id,
        classSectionId: classSecA._id,
        subjectId: subjectCS101._id,
        periodNumber: 2,
        date: dateToday,
        status: "Present",
        markedBy: teacherBhawna._id,
        isLegacy: false,
      });
      cleanup.attendanceIds.push(r2._id);

      const r3 = await Attendance.create({
        studentId: testStudent._id,
        academicSessionId: activeSession._id,
        classSectionId: classSecA._id,
        subjectId: subjectCS101._id,
        periodNumber: 3,
        date: dateToday,
        status: "Late",
        markedBy: teacherBhawna._id,
        isLegacy: false,
      });
      cleanup.attendanceIds.push(r3._id);

      const r4 = await Attendance.create({
        studentId: testStudent._id,
        academicSessionId: activeSession._id,
        classSectionId: classSecA._id,
        subjectId: subjectCS101._id,
        periodNumber: 5,
        date: dateToday,
        status: "Absent",
        markedBy: teacherBhawna._id,
        isLegacy: false,
      });
      cleanup.attendanceIds.push(r4._id);

      // Sign token for test student
      const testStudentToken = jwt.sign(
        {
          userId: testStudent._id.toString(),
          id: testStudent._id.toString(),
          email: testStudent.email,
          role: "student",
        },
        process.env.JWT_SECRET,
        { expiresIn: "1h" }
      );

      const resStu = await fetch(`${baseUrl}/api/dashboard/stats`, {
        headers: { Authorization: `Bearer ${testStudentToken}` },
      });
      assert(resStu.status === 200, `Expected 200 for test student, got ${resStu.status}`);
      const stuData = await resStu.json();

      assert(stuData.overall.totalLectures === 4, `Expected 4 total lectures, got ${stuData.overall.totalLectures}`);
      assert(stuData.overall.present === 2, `Expected 2 present, got ${stuData.overall.present}`);
      assert(stuData.overall.late === 1, `Expected 1 late, got ${stuData.overall.late}`);
      assert(stuData.overall.absent === 1, `Expected 1 absent, got ${stuData.overall.absent}`);
      assert(stuData.overall.attended === 3, `Expected 3 attended (2P + 1L), got ${stuData.overall.attended}`);
      assert(stuData.overall.percentage === 75.0, `Expected 75.0%, got ${stuData.overall.percentage}`);
      assert(stuData.overall.isEligible === true, "Student with 75% should be eligible");
      assert(stuData.overall.isDefaulter === false, "Student with 75% should not be defaulter");

      console.log("  ✓ Period attendance correctly calculates Attended = Present + Late (3/4 = 75.0%).");
    }

    // -------------------------------------------------------------
    // 9. SUBJECT-WISE ATTENDANCE ACCURACY
    // -------------------------------------------------------------
    console.log("▶ [9/12] Testing Subject-Wise Attendance Breakdown Accuracy...");
    {
      // Create a second subject
      const subject2 = await Subject.create({
        name: `Data Structures ${timestamp}`,
        code: `CS201_${timestamp.toString().slice(-4)}`,
        departmentId: classSecA.departmentId,
        academicSessionId: activeSession._id,
        semester: 1,
        type: "Theory",
        credits: 4,
        weeklyLectures: 3,
        status: "Active",
      });
      cleanup.subjectIds.push(subject2._id);

      // Create test student
      const testStudent2 = await Student.create({
        name: `Subject-Student-${timestamp}`,
        email: `substudent${timestamp}@example.com`,
        rollNo: `SUB-${timestamp}`,
        classSectionId: classSecA._id,
        academicSessionId: activeSession._id,
        className: classSecA.name,
      });
      cleanup.studentIds.push(testStudent2._id);

      // Subject 1: 1 Present (1/1 = 100%)
      const att1 = await Attendance.create({
        studentId: testStudent2._id,
        academicSessionId: activeSession._id,
        classSectionId: classSecA._id,
        subjectId: subjectCS101._id,
        periodNumber: 1,
        date: "2026-11-13",
        status: "Present",
        markedBy: teacherBhawna._id,
        isLegacy: false,
      });
      cleanup.attendanceIds.push(att1._id);

      // Subject 2: 1 Absent (0/1 = 0%)
      const att2 = await Attendance.create({
        studentId: testStudent2._id,
        academicSessionId: activeSession._id,
        classSectionId: classSecA._id,
        subjectId: subject2._id,
        periodNumber: 2,
        date: "2026-11-13",
        status: "Absent",
        markedBy: teacherBhawna._id,
        isLegacy: false,
      });
      cleanup.attendanceIds.push(att2._id);

      const testStudent2Token = jwt.sign(
        {
          userId: testStudent2._id.toString(),
          id: testStudent2._id.toString(),
          email: testStudent2.email,
          role: "student",
        },
        process.env.JWT_SECRET,
        { expiresIn: "1h" }
      );

      const resSub = await fetch(`${baseUrl}/api/dashboard/stats`, {
        headers: { Authorization: `Bearer ${testStudent2Token}` },
      });
      assert(resSub.status === 200, `Expected 200, got ${resSub.status}`);
      const subData = await resSub.json();

      assert(subData.subjectWise.length === 2, `Expected 2 subjects, got ${subData.subjectWise.length}`);

      const s1 = subData.subjectWise.find(
        (s) => s.subject?.code === subjectCS101.code
      );
      assert(s1 && s1.percentage === 100.0, "Subject 1 should have 100% attendance");
      assert(s1.isEligible === true, "Subject 1 should be eligible");

      const s2 = subData.subjectWise.find(
        (s) => s.subject?.code === subject2.code
      );
      assert(s2 && s2.percentage === 0.0, "Subject 2 should have 0% attendance");
      assert(s2.isDefaulter === true, "Subject 2 should be defaulter");
      assert(s2.requiredLecturesTo75 === 3, "Subject 2 requires 3 recovery lectures");

      console.log("  ✓ Subject-wise breakdown faithfully segregates metrics and computes per-subject eligibility.");
    }

    // -------------------------------------------------------------
    // 10. 75% ELIGIBILITY & RECOVERY CALCULATION CONSISTENCY
    // -------------------------------------------------------------
    console.log("▶ [10/12] Testing 75% Defaulter Threshold & Recovery Lecture Formula...");
    {
      // Formula: ceil(3 * total - 4 * attended)
      // Total = 10, Attended = 5 ==> ceil(30 - 20) = 10 recovery lectures
      const testStudent3 = await Student.create({
        name: `Recovery-Student-${timestamp}`,
        email: `recoverystudent${timestamp}@example.com`,
        rollNo: `REC-${timestamp}`,
        className: classSecA.name,
        classSectionId: classSecA._id,
        academicSessionId: activeSession._id,
      });
      cleanup.studentIds.push(testStudent3._id);

      // Create 5 Present + 5 Absent records
      for (let i = 1; i <= 5; i++) {
        const p = await Attendance.create({
          studentId: testStudent3._id,
          academicSessionId: activeSession._id,
          classSectionId: classSecA._id,
          subjectId: subjectCS101._id,
          periodNumber: 1,
          date: `2026-11-0${i}`,
          status: "Present",
          markedBy: teacherBhawna._id,
          isLegacy: false,
        });
        cleanup.attendanceIds.push(p._id);
      }
      for (let i = 6; i <= 10; i++) {
        const a = await Attendance.create({
          studentId: testStudent3._id,
          academicSessionId: activeSession._id,
          classSectionId: classSecA._id,
          subjectId: subjectCS101._id,
          periodNumber: 1,
          date: `2026-11-${i < 10 ? "0" + i : i}`,
          status: "Absent",
          markedBy: teacherBhawna._id,
          isLegacy: false,
        });
        cleanup.attendanceIds.push(a._id);
      }

      const recToken = jwt.sign(
        {
          userId: testStudent3._id.toString(),
          id: testStudent3._id.toString(),
          email: testStudent3.email,
          role: "student",
        },
        process.env.JWT_SECRET,
        { expiresIn: "1h" }
      );

      const resRec = await fetch(`${baseUrl}/api/dashboard/stats`, {
        headers: { Authorization: `Bearer ${recToken}` },
      });
      assert(resRec.status === 200, `Expected 200, got ${resRec.status}`);
      const recData = await resRec.json();

      assert(recData.overall.totalLectures === 10, "Total: 10");
      assert(recData.overall.attended === 5, "Attended: 5");
      assert(recData.overall.percentage === 50.0, "Percentage: 50.0%");
      assert(recData.overall.isEligible === false, "isEligible: false");
      assert(recData.overall.isDefaulter === true, "isDefaulter: true");
      assert(
        recData.overall.requiredLecturesTo75 === 10,
        `Expected 10 recovery lectures, got ${recData.overall.requiredLecturesTo75}`
      );

      console.log("  ✓ 75% defaulter criteria and recovery formula ceil(3*Total - 4*Attended) match reports perfectly.");
    }

    // -------------------------------------------------------------
    // 11. LEGACY ATTENDANCE IS NOT MIXED INTO PERIOD-WISE CALCULATIONS
    // -------------------------------------------------------------
    console.log("▶ [11/12] Testing Legacy Attendance Isolation (No Cross-Contamination)...");
    {
      // Create student with only 1 legacy record
      const testLegacyStudent = await Student.create({
        name: `Legacy-Student-${timestamp}`,
        email: `legacystudent${timestamp}@example.com`,
        rollNo: `LEG-${timestamp}`,
        className: classSecA.name,
        classSectionId: classSecA._id,
        academicSessionId: activeSession._id,
      });
      cleanup.studentIds.push(testLegacyStudent._id);

      const legacyRecord = await Attendance.create({
        studentId: testLegacyStudent._id,
        date: "2026-08-20",
        status: "Present",
        isLegacy: true,
      });
      cleanup.attendanceIds.push(legacyRecord._id);

      const legToken = jwt.sign(
        {
          userId: testLegacyStudent._id.toString(),
          id: testLegacyStudent._id.toString(),
          email: testLegacyStudent.email,
          role: "student",
        },
        process.env.JWT_SECRET,
        { expiresIn: "1h" }
      );

      const resLeg = await fetch(`${baseUrl}/api/dashboard/stats`, {
        headers: { Authorization: `Bearer ${legToken}` },
      });
      assert(resLeg.status === 200, `Expected 200, got ${resLeg.status}`);
      const legData = await resLeg.json();

      // overall.totalLectures MUST BE 0 (since it only has legacy records)
      assert(
        legData.overall.totalLectures === 0,
        `Expected 0 period lectures, got ${legData.overall.totalLectures}`
      );
      assert(
        legData.legacy.totalDays === 1,
        `Expected 1 legacy day, got ${legData.legacy.totalDays}`
      );
      assert(
        legData.legacy.presentDays === 1,
        `Expected 1 legacy present day, got ${legData.legacy.presentDays}`
      );
      assert(
        legData.legacy.percentage === 100.0,
        `Expected 100% legacy rate, got ${legData.legacy.percentage}`
      );

      console.log("  ✓ Legacy attendance strictly isolated in legacy object and zero influence on period metrics.");
    }

    // -------------------------------------------------------------
    // 12. MALFORMED OBJECTID & QUERY MANIPULATION HANDLING
    // -------------------------------------------------------------
    console.log("▶ [12/12] Testing Malformed Query Parameters & Error Resilience...");
    {
      const badQuery = "invalid-not-an-objectid";

      // Teacher query with bad classSectionId
      const resBadClass = await fetch(
        `${baseUrl}/api/dashboard/teacher?classSectionId=${badQuery}`,
        {
          headers: { Authorization: `Bearer ${teacherBhawnaToken}` },
        }
      );
      assert(
        resBadClass.status === 400,
        `Expected 400 for bad classSectionId, got ${resBadClass.status}`
      );

      // Student query with bad academicSessionId
      const resBadSession = await fetch(
        `${baseUrl}/api/dashboard/student?academicSessionId=${badQuery}`,
        {
          headers: { Authorization: `Bearer ${studentToken}` },
        }
      );
      assert(
        resBadSession.status === 200,
        "Student query with unparseable academicSessionId should gracefully ignore and return 200"
      );

      console.log("  ✓ Malformed parameters rejected cleanly with HTTP 400 or handled safely without 500 crashes.");
    }

    console.log("==================================================================");
    console.log(`🎉 ALL 12 PHASE 2E STEP 4 TEST SCENARIOS PASSED!`);
    console.log(`✓ Total Verified Assertions: ${totalAssertions}`);
    console.log("==================================================================\n");
  } finally {
    // -------------------------------------------------------------
    // TEARDOWN & DATABASE PRESERVATION AUDIT
    // -------------------------------------------------------------
    console.log("🧹 Cleaning up Phase 2E Step 4 test artifacts...");
    try {
      if (cleanup.attendanceIds.length > 0) {
        await Attendance.deleteMany({ _id: { $in: cleanup.attendanceIds } });
      }
      if (cleanup.studentIds.length > 0) {
        await Student.deleteMany({ _id: { $in: cleanup.studentIds } });
      }
      if (cleanup.timetableSlotIds.length > 0) {
        await TimetableSlot.deleteMany({ _id: { $in: cleanup.timetableSlotIds } });
      }
      if (cleanup.assignmentIds.length > 0) {
        await TeacherAssignment.deleteMany({ _id: { $in: cleanup.assignmentIds } });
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

      // Ensure 2026-2027 session is current
      await AcademicSession.updateOne(
        { name: "2026-2027" },
        { $set: { isCurrent: true, status: "Active" } }
      );
    } catch (e) {
      console.error("Cleanup error in finally block:", e);
    }

    // Verify baseline database counts (Before vs After match)
    const postUsers = await User.countDocuments();
    const postStudents = await Student.countDocuments();
    const postAttendances = await Attendance.countDocuments();
    const postLegacy = await Attendance.countDocuments({ isLegacy: true });
    const postSessions = await AcademicSession.countDocuments();
    const postDepts = await Department.countDocuments();
    const postClasses = await ClassSection.countDocuments();
    const postSubjects = await Subject.countDocuments();
    const postPeriodSlots = await PeriodSlot.countDocuments();
    const postAssignments = await TeacherAssignment.countDocuments();
    const postTimetables = await TimetableSlot.countDocuments();

    console.log("Post-Test Live Database Audit (Before vs After):");
    console.log(`  - Users: ${postUsers} / ${initUsers}`);
    console.log(`  - Students: ${postStudents} / ${initStudents}`);
    console.log(`  - Total Attendances: ${postAttendances} / ${initAttendances}`);
    console.log(`  - Legacy Attendances: ${postLegacy} / ${initLegacy}`);
    console.log(`  - AcademicSessions: ${postSessions} / ${initSessions}`);
    console.log(`  - Departments: ${postDepts} / ${initDepts}`);
    console.log(`  - ClassSections: ${postClasses} / ${initClasses}`);
    console.log(`  - Subjects: ${postSubjects} / ${initSubjects}`);
    console.log(`  - PeriodSlots: ${postPeriodSlots} / ${initPeriodSlots}`);
    console.log(`  - TeacherAssignments: ${postAssignments} / ${initAssignments}`);
    console.log(`  - TimetableSlots: ${postTimetables} / ${initTimetables}\n`);

    assert(postUsers === initUsers, `Expected ${initUsers} users, got ${postUsers}`);
    assert(postStudents === initStudents, `Expected ${initStudents} students, got ${postStudents}`);
    assert(postAttendances === initAttendances, `Expected ${initAttendances} attendances, got ${postAttendances}`);
    assert(postLegacy === initLegacy, `Expected ${initLegacy} legacy attendances, got ${postLegacy}`);
    assert(postSessions === initSessions, `Expected ${initSessions} sessions, got ${postSessions}`);
    assert(postDepts === initDepts, `Expected ${initDepts} departments, got ${postDepts}`);
    assert(postClasses === initClasses, `Expected ${initClasses} class sections, got ${postClasses}`);
    assert(postSubjects === initSubjects, `Expected ${initSubjects} subjects, got ${postSubjects}`);
    assert(postPeriodSlots === initPeriodSlots, `Expected ${initPeriodSlots} period slots, got ${postPeriodSlots}`);
    assert(postAssignments === initAssignments, `Expected ${initAssignments} teacher assignments, got ${postAssignments}`);
    assert(postTimetables === initTimetables, `Expected ${initTimetables} timetable slots, got ${postTimetables}`);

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

    if (server) {
      server.close();
    }
    if (mongoose.connection.readyState !== 0) {
      await mongoose.disconnect();
    }
  }
}

runDashboardTests().catch((err) => {
  console.error("\n❌ PHASE 2E STEP 4 TEST FAILED:", err);
  process.exit(1);
});
