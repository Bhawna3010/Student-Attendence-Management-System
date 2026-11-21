/**
 * Phase 2E Substep 5A: Backend CSV Export Engine Test Suite
 *
 * Verifies all 16 required scenarios:
 * 1. Admin Full CSV Export Capability (All 4 Admin-accessible endpoints with UTF-8 BOM and headers).
 * 2. Teacher Scoped CSV Export (TeacherAssignment strictly enforced, scoped to assigned class/subject).
 * 3. Teacher Authorization Realignment (TimetableSlot alone is REJECTED with HTTP 403 Forbidden).
 * 4. Teacher IDOR Lockout on Unassigned Class Export (HTTP 403 Forbidden).
 * 5. Teacher Lockout from Admin-Only Directory (HTTP 403 Forbidden).
 * 6. Teacher Lockout from Student Personal Attendance (HTTP 403 Forbidden).
 * 7. Student Personal Attendance Export Isolation (Strict self-isolation, zero peer records).
 * 8. Student Ambiguity Protection (Duplicate email candidate records rejected with HTTP 409 Conflict).
 * 9. Student Anti-Hijacking Protection (Cross-account student profile linking rejected with HTTP 403 Forbidden).
 * 10. Student Lockout from Administrative & Teacher Exports (HTTP 403 Forbidden across all 4).
 * 11. Unauthenticated Access Lockout (HTTP 401 Unauthorized for missing or invalid JWT tokens).
 * 12. CSV Formula Injection Sanitization CWE-1236 (=, +, -, @, \t, \r, spaces, Unicode neutralized with prepended ').
 * 13. Negative Number Preservation in CSV (-5, -12.50 preserved as clean numeric cells; disguised formulas escaped).
 * 14. RFC 4180 Escaping & Unicode Verification (Quote doubling, commas, CRLF terminators, UTF-8 BOM).
 * 15. Streaming Cursor Execution for High Volume & Empty Filter Handling (Progressive stream & 0-row handling).
 * 16. Targeted Security Remediation Verification (Information disclosure suppression, streaming socket destruction, disguised formula invariants).
 *
 * Strict Database Safety:
 * - Captures initial counts across all 11 collections before running.
 * - Tracks every created test fixture ID.
 * - Cleans up ONLY tracked IDs in the finally block.
 * - Asserts post-test collection counts exactly equal pre-test initial counts.
 * - Asserts the 4 pre-existing orphan test records remain untouched.
 */

try {
  require("node:dns").setServers(["1.1.1.1", "8.8.8.8"]);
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

const {
  sanitizeCsvCell,
  escapeCsvField,
  serializeCsvRow,
  streamCsvResponse,
} = require("../../../backend/utils/csvHelper");
const exportController = require("../../../backend/controllers/exportController");

let server;
let baseUrl;

let adminToken;
let teacherBhawnaToken;
let teacherAmitToken;
let studentRahulToken;

let activeSession;
let cseDept;
let classSecA;
let subjectCS101;
let teacherBhawna;
let teacherAmit;
let liveStudentRahul;
let liveStudentVerma;

// Test Artifact Tracking for 100% Isolated Cleanup
const cleanup = {
  userIds: [],
  studentIds: [],
  attendanceIds: [],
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

/**
 * Helper to make HTTP requests
 */
function request(method, pathUrl, options = {}) {
  return new Promise((resolve, reject) => {
    const url = new URL(pathUrl, baseUrl);
    const reqOptions = {
      method,
      headers: options.headers || {},
    };

    const req = http.request(url, reqOptions, (res) => {
      const chunks = [];
      res.on("data", (chunk) => chunks.push(chunk));
      res.on("end", () => {
        const buffer = Buffer.concat(chunks);
        const text = buffer.toString("utf8");
        let json = null;
        try {
          json = JSON.parse(text);
        } catch (e) {
          // Response is text (e.g. CSV)
        }
        resolve({
          statusCode: res.statusCode,
          headers: res.headers,
          body: text,
          json,
          rawBuffer: buffer,
        });
      });
    });

    req.on("error", reject);
    if (options.body) {
      req.write(typeof options.body === "string" ? options.body : JSON.stringify(options.body));
    }
    req.end();
  });
}

async function runCsvExportTests() {
  console.log("==================================================================");
  console.log("🧪 STARTING PHASE 2E SUBSTEP 5A: BACKEND CSV EXPORT ENGINE TESTS");
  console.log("==================================================================\n");

  if (mongoose.connection.readyState === 0) {
    await mongoose.connect(process.env.MONGO_URI);
  }
  server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, resolve));
  baseUrl = `http://127.0.0.1:${server.address().port}`;
  console.log(`[INIT] CSV Export Test Server running at ${baseUrl}\n`);

  let initUsers, initStudents, initAttendances, initLegacy, initSessions, initDepts, initClasses, initSubjects, initPeriodSlots, initAssignments, initTimetables;

  try {
    const timestamp = Date.now();

    // -------------------------------------------------------------
    // BASELINE SETUP & AUDIT
    // -------------------------------------------------------------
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

    console.log("Pre-Test Live Database Initial Counts:");
    console.log(`  - Users: ${initUsers}`);
    console.log(`  - Students: ${initStudents}`);
    console.log(`  - Total Attendances: ${initAttendances} (Legacy: ${initLegacy})`);
    console.log(`  - AcademicSessions: ${initSessions}`);
    console.log(`  - Departments: ${initDepts}`);
    console.log(`  - ClassSections: ${initClasses}`);
    console.log(`  - Subjects: ${initSubjects}`);
    console.log(`  - PeriodSlots: ${initPeriodSlots}`);
    console.log(`  - TeacherAssignments: ${initAssignments}`);
    console.log(`  - TimetableSlots: ${initTimetables}\n`);

    // Verify 4 orphan records exist and are intact before testing starts
    const orphanSession = await AcademicSession.findById("6af700f7d9e2338691fb01d6");
    const orphanDept = await Department.findById("6af700f9d9e2338691fb01d7");
    const orphanClass = await ClassSection.findById("6af700fad9e2338691fb01d8");
    const orphanSubject = await Subject.findById("6af700fbd9e2338691fb01d9");

    assert(orphanSession !== null, "Pre-existing orphan AcademicSession 6af700f7d9e2338691fb01d6 must exist");
    assert(orphanDept !== null, "Pre-existing orphan Department 6af700f9d9e2338691fb01d7 must exist");
    assert(orphanClass !== null, "Pre-existing orphan ClassSection 6af700fad9e2338691fb01d8 must exist");
    assert(orphanSubject !== null, "Pre-existing orphan Subject 6af700fbd9e2338691fb01d9 must exist");

    // Fetch baseline institutional entities
    activeSession = await AcademicSession.findOne({ name: "2026-2027", isCurrent: true });
    assert(activeSession !== null, "Active session 2026-2027 must exist");

    cseDept = await Department.findOne({ code: "CSE" });
    assert(cseDept !== null, "CSE Department must exist");

    classSecA = await ClassSection.findOne({ name: "B.Tech CSE - Sec A" });
    assert(classSecA !== null, "Class Section A must exist");

    subjectCS101 = await Subject.findOne({ code: "CS101" });
    assert(subjectCS101 !== null, "Subject CS101 must exist");

    const adminUser = await User.findOne({ email: "bhawna@gmail.com" });
    assert(adminUser !== null, "Admin user must exist");
    adminToken = jwt.sign(
      { userId: adminUser._id, role: "admin", email: adminUser.email },
      process.env.JWT_SECRET,
      { expiresIn: "1h" }
    );

    teacherBhawna = await User.findOne({
      role: "teacher",
      email: { $regex: /bhawna@geetauniversity\.edu\.in/i },
    });
    assert(teacherBhawna !== null, "Teacher Bhawna user must exist");
    teacherBhawnaToken = jwt.sign(
      { userId: teacherBhawna._id, role: "teacher", email: teacherBhawna.email },
      process.env.JWT_SECRET,
      { expiresIn: "1h" }
    );

    teacherAmit = await User.findOne({
      role: "teacher",
      email: { $regex: /amit@example\.com/i },
    });
    assert(teacherAmit !== null, "Teacher Amit user must exist");
    teacherAmitToken = jwt.sign(
      { userId: teacherAmit._id, role: "teacher", email: teacherAmit.email },
      process.env.JWT_SECRET,
      { expiresIn: "1h" }
    );

    liveStudentRahul = await Student.findOne({ rollNo: "101" });
    assert(liveStudentRahul !== null, "Student Rahul Sharma (rollNo 101) must exist");

    liveStudentVerma = await Student.findOne({ rollNo: "102" });
    assert(liveStudentVerma !== null, "Student Rahul Verma (rollNo 102) must exist");

    // Create user token for Student Rahul Sharma
    const studentEmail = (liveStudentRahul.email || "rahul@gmail.com").toLowerCase();
    let studentUser = await User.findOne({ email: studentEmail });
    if (!studentUser) {
      studentUser = await User.create({
        name: liveStudentRahul.name,
        email: studentEmail,
        password: "hashedpassword123",
        role: "student",
        isApproved: true,
      });
      cleanup.userIds.push(studentUser._id);
    }
    studentRahulToken = jwt.sign(
      { userId: studentUser._id, role: "student", email: studentUser.email },
      process.env.JWT_SECRET,
      { expiresIn: "1h" }
    );

    console.log("Baseline authentication tokens ready.\n");

    // =================================================================
    // SCENARIO 1: Admin Full CSV Export Capability (All 4 Endpoints)
    // =================================================================
    console.log("▶ SCENARIO 1: Admin Full CSV Export Capability");

    // 1A. Period-wise attendance export
    const resAdminPeriod = await request("GET", "/api/export/attendance/period-wise", {
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    assert(resAdminPeriod.statusCode === 200, `Admin period export failed: ${resAdminPeriod.statusCode}`);
    assert(resAdminPeriod.headers["content-type"].includes("text/csv"), "Period export Content-Type must be text/csv");
    assert(resAdminPeriod.headers["content-disposition"].includes("attachment; filename="), "Must have attachment header");
    assert(resAdminPeriod.body.startsWith("\uFEFFDate,Day,Period,Class Section"), "Period export must start with UTF-8 BOM and headers");
    console.log("  ✔ Admin period-wise attendance export verified (HTTP 200, UTF-8 BOM, headers)");

    // 1B. Class summary export
    const resAdminSummary = await request("GET", "/api/export/attendance/summary", {
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    assert(resAdminSummary.statusCode === 200, `Admin summary export failed: ${resAdminSummary.statusCode}`);
    assert(resAdminSummary.headers["content-type"].includes("text/csv"), "Summary export Content-Type must be text/csv");
    assert(resAdminSummary.body.startsWith("\uFEFFRoll No,Student Name,Email,Class Section,Total Lectures"), "Summary export headers match");
    console.log("  ✔ Admin attendance summary export verified (HTTP 200, headers)");

    // 1C. Defaulters export
    const resAdminDefaulters = await request("GET", "/api/export/attendance/defaulters", {
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    assert(resAdminDefaulters.statusCode === 200, `Admin defaulters export failed: ${resAdminDefaulters.statusCode}`);
    assert(resAdminDefaulters.headers["content-type"].includes("text/csv"), "Defaulters export Content-Type must be text/csv");
    assert(resAdminDefaulters.body.startsWith("\uFEFFRoll No,Student Name,Email,Class Section,Total Lectures,Attended Lectures,Attendance %,Shortfall %"), "Defaulters headers match");
    console.log("  ✔ Admin defaulters export verified (HTTP 200, headers)");

    // 1D. Student Directory export
    const resAdminDirectory = await request("GET", "/api/export/students/directory", {
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    assert(resAdminDirectory.statusCode === 200, `Admin directory export failed: ${resAdminDirectory.statusCode}`);
    assert(resAdminDirectory.headers["content-type"].includes("text/csv"), "Directory export Content-Type must be text/csv");
    assert(resAdminDirectory.body.startsWith("\uFEFFRoll No,Full Name,Email,Phone,Department,Semester,Section,Academic Session,Status"), "Directory headers match");
    assert(resAdminDirectory.body.includes("Rahul Sharma"), "Directory includes Rahul Sharma");
    console.log("  ✔ Admin student directory export verified (HTTP 200, headers, roster contents)\n");

    // =================================================================
    // SCENARIO 2: Teacher Scoped CSV Export (TeacherAssignment Enforced)
    // =================================================================
    console.log("▶ SCENARIO 2: Teacher Scoped CSV Export (TeacherAssignment Enforced)");

    // Teacher Bhawna is actively assigned to classSecA and subjectCS101
    const resTeacherPeriod = await request(
      "GET",
      `/api/export/attendance/period-wise?classSectionId=${classSecA._id}&subjectId=${subjectCS101._id}`,
      { headers: { Authorization: `Bearer ${teacherBhawnaToken}` } }
    );
    assert(resTeacherPeriod.statusCode === 200, `Teacher period export failed: ${resTeacherPeriod.statusCode}`);
    assert(resTeacherPeriod.headers["content-type"].includes("text/csv"), "Content-Type must be text/csv");
    assert(resTeacherPeriod.body.startsWith("\uFEFFDate,Day,Period"), "Starts with BOM and headers");

    const resTeacherSummary = await request(
      "GET",
      `/api/export/attendance/summary?classSectionId=${classSecA._id}`,
      { headers: { Authorization: `Bearer ${teacherBhawnaToken}` } }
    );
    assert(resTeacherSummary.statusCode === 200, `Teacher summary export failed: ${resTeacherSummary.statusCode}`);
    assert(resTeacherSummary.body.includes("Rahul Sharma"), "Teacher summary includes assigned class students");
    console.log("  ✔ Teacher successfully exported assigned class/subject period and summary CSV\n");

    // =================================================================
    // SCENARIO 3: Teacher Authorization Realignment (TimetableSlot Rejection)
    // =================================================================
    console.log("▶ SCENARIO 3: Teacher Authorization Realignment (TimetableSlot Rejection)");

    // Teacher Amit has NO active TeacherAssignment for classSecA + subjectCS101.
    // Create a temporary TimetableSlot for Teacher Amit on Tuesday Period 3.
    const tempSlot = await TimetableSlot.create({
      academicSessionId: activeSession._id,
      classSectionId: classSecA._id,
      subjectId: subjectCS101._id,
      teacherId: teacherAmit._id,
      dayOfWeek: "Tuesday",
      periodNumber: 3,
      roomNumber: `TEST-R-${timestamp}`,
      status: "Active",
    });
    cleanup.timetableSlotIds.push(tempSlot._id);

    // Verify Teacher Amit cannot export using only TimetableSlot access
    const resAmitExport = await request(
      "GET",
      `/api/export/attendance/period-wise?classSectionId=${classSecA._id}&subjectId=${subjectCS101._id}`,
      { headers: { Authorization: `Bearer ${teacherAmitToken}` } }
    );
    assert(
      resAmitExport.statusCode === 403,
      `Expected HTTP 403 Forbidden for Timetable-only teacher, got ${resAmitExport.statusCode}`
    );
    console.log("  ✔ TimetableSlot alone does NOT grant export access. HTTP 403 correctly returned.\n");

    // =================================================================
    // SCENARIO 4: Teacher IDOR Lockout on Unassigned Class Export
    // =================================================================
    console.log("▶ SCENARIO 4: Teacher IDOR Lockout on Unassigned Class Export");

    // Create an unassigned test class section
    const unassignedClass = await ClassSection.create({
      academicSessionId: activeSession._id,
      departmentId: cseDept._id,
      degree: "B.Tech",
      year: 3,
      semester: 5,
      section: `Z${timestamp.toString().slice(-3)}`,
      name: `B.Tech CSE - Sec Z ${timestamp}`,
      capacity: 60,
      status: "Active",
    });
    cleanup.classSectionIds.push(unassignedClass._id);

    // Teacher Bhawna tries to export the unassigned class
    const resTeacherIDOR = await request(
      "GET",
      `/api/export/attendance/period-wise?classSectionId=${unassignedClass._id}`,
      { headers: { Authorization: `Bearer ${teacherBhawnaToken}` } }
    );
    assert(
      resTeacherIDOR.statusCode === 403,
      `Expected HTTP 403 Forbidden on unassigned class export, got ${resTeacherIDOR.statusCode}`
    );
    console.log("  ✔ Teacher IDOR attempt on unassigned class blocked with HTTP 403 Forbidden.\n");

    // =================================================================
    // SCENARIO 5: Teacher Lockout from Admin-Only Directory
    // =================================================================
    console.log("▶ SCENARIO 5: Teacher Lockout from Admin-Only Directory");

    const resTeacherDir = await request("GET", "/api/export/students/directory", {
      headers: { Authorization: `Bearer ${teacherBhawnaToken}` },
    });
    assert(
      resTeacherDir.statusCode === 403,
      `Expected HTTP 403 Forbidden for teacher on directory export, got ${resTeacherDir.statusCode}`
    );
    console.log("  ✔ Teacher blocked from /api/export/students/directory with HTTP 403 Forbidden.\n");

    // =================================================================
    // SCENARIO 6: Teacher Lockout from Student Personal Attendance
    // =================================================================
    console.log("▶ SCENARIO 6: Teacher Lockout from Student Personal Attendance");

    const resTeacherPersonal = await request("GET", "/api/export/my-attendance", {
      headers: { Authorization: `Bearer ${teacherBhawnaToken}` },
    });
    assert(
      resTeacherPersonal.statusCode === 403,
      `Expected HTTP 403 Forbidden for teacher on personal attendance export, got ${resTeacherPersonal.statusCode}`
    );
    console.log("  ✔ Teacher blocked from /api/export/my-attendance with HTTP 403 Forbidden.\n");

    // =================================================================
    // SCENARIO 7: Student Personal Attendance Export Isolation
    // =================================================================
    console.log("▶ SCENARIO 7: Student Personal Attendance Export Isolation");

    // Create a temporary period attendance record for Rahul Sharma
    const tempDate = "2026-11-10";
    const tempAttRahul = await Attendance.create({
      studentId: liveStudentRahul._id,
      academicSessionId: activeSession._id,
      classSectionId: classSecA._id,
      subjectId: subjectCS101._id,
      periodNumber: 1,
      date: tempDate,
      status: "Present",
      remarks: "On-time arrival",
      markedBy: teacherBhawna._id,
    });
    cleanup.attendanceIds.push(tempAttRahul._id);

    // Create a temporary period attendance record for Rahul Verma (peer)
    const tempAttVerma = await Attendance.create({
      studentId: liveStudentVerma._id,
      academicSessionId: activeSession._id,
      classSectionId: classSecA._id,
      subjectId: subjectCS101._id,
      periodNumber: 1,
      date: tempDate,
      status: "Absent",
      remarks: "Unexcused absence",
      markedBy: teacherBhawna._id,
    });
    cleanup.attendanceIds.push(tempAttVerma._id);

    // Student Rahul requests personal export
    const resStudentExport = await request("GET", "/api/export/my-attendance", {
      headers: { Authorization: `Bearer ${studentRahulToken}` },
    });
    assert(
      resStudentExport.statusCode === 200,
      `Student personal export failed: ${resStudentExport.statusCode}`
    );
    assert(resStudentExport.headers["content-type"].includes("text/csv"), "Content-Type must be text/csv");
    assert(resStudentExport.body.startsWith("\uFEFFDate,Day,Period,Subject Code,Subject Name,Status,Remarks"), "Headers match personal format");
    assert(resStudentExport.body.includes("On-time arrival"), "Contains Rahul's own attendance record");
    assert(!resStudentExport.body.includes("Unexcused absence"), "ZERO leakage of peer's attendance record");
    console.log("  ✔ Student personal export succeeded with 100% self-isolation and zero peer leakage.\n");

    // =================================================================
    // SCENARIO 8: Student Ambiguity Protection (Duplicate Email Roster Records)
    // =================================================================
    console.log("▶ SCENARIO 8: Student Ambiguity Protection (Duplicate Email Roster Records)");

    const ambEmail = `ambiguous_${timestamp}@example.com`;
    const ambUser = await User.create({
      name: "Ambiguous Student User",
      email: ambEmail,
      password: "hashedpassword123",
      role: "student",
      isApproved: true,
    });
    cleanup.userIds.push(ambUser._id);

    // Create TWO student roster records with the exact same email
    const dupStudent1 = await Student.create({
      name: "Duplicate Roster 1",
      rollNo: `AMB1_${timestamp}`,
      className: "B.Tech CSE - Sec A",
      email: ambEmail,
      classSectionId: classSecA._id,
      academicSessionId: activeSession._id,
      status: "Active",
    });
    cleanup.studentIds.push(dupStudent1._id);

    const dupStudent2 = await Student.create({
      name: "Duplicate Roster 2",
      rollNo: `AMB2_${timestamp}`,
      className: "B.Tech CSE - Sec A",
      email: ambEmail,
      classSectionId: classSecA._id,
      academicSessionId: activeSession._id,
      status: "Active",
    });
    cleanup.studentIds.push(dupStudent2._id);

    const ambToken = jwt.sign(
      { userId: ambUser._id, role: "student", email: ambUser.email },
      process.env.JWT_SECRET,
      { expiresIn: "1h" }
    );

    const resAmbExport = await request("GET", "/api/export/my-attendance", {
      headers: { Authorization: `Bearer ${ambToken}` },
    });
    assert(
      resAmbExport.statusCode === 409,
      `Expected HTTP 409 Conflict for ambiguous email match, got ${resAmbExport.statusCode}`
    );
    assert(
      resAmbExport.json?.message?.includes("Ambiguous student identity"),
      "Message must explain ambiguous roster records"
    );
    console.log("  ✔ Ambiguous duplicate student roster records rejected with HTTP 409 Conflict.\n");

    // =================================================================
    // SCENARIO 9: Student Anti-Hijacking Protection (Cross-Account Lockout)
    // =================================================================
    console.log("▶ SCENARIO 9: Student Anti-Hijacking Protection (Cross-Account Lockout)");

    const sharedEmail = `hijack_target_${timestamp}@example.com`;
    const victimUser = await User.create({
      name: "Victim User",
      email: `victim_${timestamp}@example.com`,
      password: "hashedpassword123",
      role: "student",
      isApproved: true,
    });
    cleanup.userIds.push(victimUser._id);

    // Attacker has user account with sharedEmail
    const attackerUser = await User.create({
      name: "Attacker User",
      email: sharedEmail,
      password: "hashedpassword123",
      role: "student",
      isApproved: true,
    });
    cleanup.userIds.push(attackerUser._id);

    // Student roster record with sharedEmail, but bound to victim's user ID
    // Note: In 5A, Student schema does not yet define userId (deferred to 5B).
    // We insert directly to test anti-hijacking protection against pre-bound documents.
    const boundStudentResult = await mongoose.connection.collection("students").insertOne({
      name: "Bound Student",
      rollNo: `BND_${timestamp}`,
      className: "B.Tech CSE - Sec A",
      email: sharedEmail,
      classSectionId: classSecA._id,
      academicSessionId: activeSession._id,
      userId: victimUser._id, // linked to victim, NOT attacker
      status: "Active",
    });
    cleanup.studentIds.push(boundStudentResult.insertedId);

    const attackerToken = jwt.sign(
      { userId: attackerUser._id, role: "student", email: attackerUser.email },
      process.env.JWT_SECRET,
      { expiresIn: "1h" }
    );

    const resHijack = await request("GET", "/api/export/my-attendance", {
      headers: { Authorization: `Bearer ${attackerToken}` },
    });
    assert(
      resHijack.statusCode === 403,
      `Expected HTTP 403 Forbidden for cross-account hijacking attempt, got ${resHijack.statusCode}`
    );
    assert(
      resHijack.json?.message?.includes("Security violation"),
      "Message must state security violation"
    );
    console.log("  ✔ Cross-account student record hijacking attempt blocked with HTTP 403 Forbidden.\n");

    // =================================================================
    // SCENARIO 10: Student Lockout from Administrative & Teacher Exports
    // =================================================================
    console.log("▶ SCENARIO 10: Student Lockout from Administrative & Teacher Exports");

    const studentEndPoints = [
      "/api/export/attendance/period-wise",
      "/api/export/attendance/summary",
      "/api/export/attendance/defaulters",
      "/api/export/students/directory",
    ];

    for (const ep of studentEndPoints) {
      const res = await request("GET", ep, {
        headers: { Authorization: `Bearer ${studentRahulToken}` },
      });
      assert(
        res.statusCode === 403,
        `Expected HTTP 403 Forbidden for student on ${ep}, got ${res.statusCode}`
      );
    }
    console.log("  ✔ Student blocked from all administrative & teacher export endpoints (HTTP 403 Forbidden).\n");

    // =================================================================
    // SCENARIO 11: Unauthenticated Access Lockout
    // =================================================================
    console.log("▶ SCENARIO 11: Unauthenticated Access Lockout");

    const unauthResNoToken = await request("GET", "/api/export/attendance/period-wise");
    assert(
      unauthResNoToken.statusCode === 401,
      `Expected HTTP 401 Unauthorized for request with no token, got ${unauthResNoToken.statusCode}`
    );

    const unauthResBadToken = await request("GET", "/api/export/my-attendance", {
      headers: { Authorization: "Bearer malformed.invalid.token" },
    });
    assert(
      unauthResBadToken.statusCode === 401,
      `Expected HTTP 401 Unauthorized for malformed token, got ${unauthResBadToken.statusCode}`
    );
    console.log("  ✔ Unauthenticated and invalid token requests rejected with HTTP 401 Unauthorized.\n");

    // =================================================================
    // SCENARIO 12: CSV Formula Injection Sanitization (CWE-1236)
    // =================================================================
    console.log("▶ SCENARIO 12: CSV Formula Injection Sanitization (CWE-1236)");

    // Test helper unit logic directly
    assert(sanitizeCsvCell("=SUM(1,2)") === "'=SUM(1,2)", "Formula =SUM must be prepended with '");
    assert(sanitizeCsvCell("@alert('xss')") === "'@alert('xss')", "Formula @alert must be prepended with '");
    assert(sanitizeCsvCell("+cmd.exe") === "'+cmd.exe", "Formula +cmd must be prepended with '");
    assert(sanitizeCsvCell("\tmalicious_tab") === "'\tmalicious_tab", "Tab trigger must be prepended with '");
    assert(sanitizeCsvCell("\rmalicious_cr") === "'\rmalicious_cr", "CR trigger must be prepended with '");

    // Whitespace and Unicode prefixed formula tests (CWE-1236 leading bypass prevention)
    assert(sanitizeCsvCell(" =1+1") === "' =1+1", "Leading space before = must be escaped preserving content");
    assert(sanitizeCsvCell("   @alert()") === "'   @alert()", "Leading spaces before @ must be escaped preserving content");
    assert(sanitizeCsvCell(" -SUM(1,2)") === "' -SUM(1,2)", "Leading space before -SUM must be escaped preserving content");
    assert(sanitizeCsvCell("\u00A0=1+1") === "'\u00A0=1+1", "NBSP before = must be escaped preserving content");
    assert(sanitizeCsvCell("\u200B=1+1") === "'\u200B=1+1", "Zero-width space before = must be escaped preserving content");
    assert(sanitizeCsvCell("\n+cmd") === "'\n+cmd", "Leading LF before + must be escaped preserving content");
    assert(sanitizeCsvCell("\t=SUM(1,2)") === "'\t=SUM(1,2)", "Leading Tab before = must be escaped preserving content");
    assert(sanitizeCsvCell(" |cmd") === "' |cmd", "Leading space before pipe must be escaped preserving content");
    assert(sanitizeCsvCell(" %calc") === "' %calc", "Leading space before percent must be escaped preserving content");

    // Test in live CSV export endpoint
    const tempInjectionAtt = await Attendance.create({
      studentId: liveStudentRahul._id,
      academicSessionId: activeSession._id,
      classSectionId: classSecA._id,
      subjectId: subjectCS101._id,
      periodNumber: 2,
      date: "2026-11-11",
      status: "Present",
      remarks: "=CMD|' /C calc'!A0",
      markedBy: teacherBhawna._id,
    });
    cleanup.attendanceIds.push(tempInjectionAtt._id);

    const insertRes1 = await mongoose.connection.collection("attendances").insertOne({
      studentId: liveStudentRahul._id,
      academicSessionId: activeSession._id,
      classSectionId: classSecA._id,
      subjectId: subjectCS101._id,
      periodNumber: 3,
      date: "2026-11-11",
      status: "Present",
      remarks: " =1+1",
      markedBy: teacherBhawna._id,
      isLegacy: false,
      createdAt: new Date(),
      updatedAt: new Date(),
    });
    cleanup.attendanceIds.push(insertRes1.insertedId);

    const insertRes2 = await mongoose.connection.collection("attendances").insertOne({
      studentId: liveStudentRahul._id,
      academicSessionId: activeSession._id,
      classSectionId: classSecA._id,
      subjectId: subjectCS101._id,
      periodNumber: 4,
      date: "2026-11-11",
      status: "Present",
      remarks: "\u00A0=CMD",
      markedBy: teacherBhawna._id,
      isLegacy: false,
      createdAt: new Date(),
      updatedAt: new Date(),
    });
    cleanup.attendanceIds.push(insertRes2.insertedId);

    const resInjectionExport = await request(
      "GET",
      `/api/export/attendance/period-wise?classSectionId=${classSecA._id}&subjectId=${subjectCS101._id}&startDate=2026-11-11&endDate=2026-11-11`,
      { headers: { Authorization: `Bearer ${adminToken}` } }
    );
    assert(resInjectionExport.statusCode === 200, "Period export for injection test succeeded");
    assert(
      resInjectionExport.body.includes("'=CMD|"),
      "Formula injection string must be neutralized with leading single quote"
    );
    assert(
      resInjectionExport.body.includes("' =1+1"),
      "Space-prefixed formula injection string must be neutralized with leading single quote"
    );
    assert(
      resInjectionExport.body.includes("'\u00A0=CMD"),
      "NBSP-prefixed formula injection string must be neutralized with leading single quote"
    );
    console.log("  ✔ Formula injection triggers (=, +, -, @, \\t, \\r, spaces, Unicode) neutralized with prepended quote.\n");

    // =================================================================
    // SCENARIO 13: Negative Number Preservation in CSV
    // =================================================================
    console.log("▶ SCENARIO 13: Negative Number Preservation in CSV");

    // Negative numbers and clean numeric strings must NOT be escaped
    assert(sanitizeCsvCell(-5) === "-5", "Numeric -5 must remain clean -5");
    assert(sanitizeCsvCell("-5") === "-5", "String '-5' must remain clean -5");
    assert(sanitizeCsvCell(-12.5) === "-12.5", "Numeric -12.5 must remain clean -12.5");
    assert(sanitizeCsvCell("-12.50") === "-12.50", "String '-12.50' must remain clean -12.50");
    assert(sanitizeCsvCell(0) === "0", "0 must remain 0");
    assert(sanitizeCsvCell(100) === "100", "100 must remain 100");

    // But formula starting with minus and containing letters/operators MUST be escaped
    assert(sanitizeCsvCell("-SUM(1,2)") === "'-SUM(1,2)", "Formula -SUM must be escaped");
    assert(sanitizeCsvCell("-cmd|' /C calc'!A0") === "'-cmd|' /C calc'!A0", "Minus command injection must be escaped");
    assert(sanitizeCsvCell("-1+1") === "'-1+1", "Disguised expression -1+1 must be escaped");
    assert(sanitizeCsvCell("-2*3") === "'-2*3", "Disguised expression -2*3 must be escaped");
    assert(sanitizeCsvCell("-12.34.56") === "'-12.34.56", "Invalid numeric string -12.34.56 must be escaped");
    assert(sanitizeCsvCell("- 5") === "'- 5", "Negative with internal space '- 5' must be escaped");

    console.log("  ✔ Pure negative numbers (-5, -12.50) preserved without escaping; minus formulas escaped.\n");

    // =================================================================
    // SCENARIO 14: RFC 4180 Escaping & Unicode Verification
    // =================================================================
    console.log("▶ SCENARIO 14: RFC 4180 Escaping & Unicode Verification");

    // Quote doubling
    const quoteTest = escapeCsvField('John "Johnny" Doe');
    assert(quoteTest === '"John ""Johnny"" Doe"', `Expected double-quote escaping, got ${quoteTest}`);

    // Comma wrapping
    const commaTest = escapeCsvField("Computer Science, Engineering");
    assert(commaTest === '"Computer Science, Engineering"', `Expected comma wrapping, got ${commaTest}`);

    // Newline wrapping
    const newlineTest = escapeCsvField("Line 1\nLine 2");
    assert(newlineTest === '"Line 1\nLine 2"', `Expected newline wrapping, got ${newlineTest}`);

    // CRLF row serialization
    const rowTest = serializeCsvRow(["A", "B", "C"]);
    assert(rowTest === "A,B,C\r\n", `Expected row terminated with CRLF, got ${JSON.stringify(rowTest)}`);

    // Create student with Unicode characters (Hindi and accented name)
    const unicodeStudent = await Student.create({
      name: 'आकाश "Renée" Sharma',
      rollNo: `UNI_${timestamp}`,
      className: "B.Tech CSE - Sec A",
      email: `unicode_${timestamp}@example.com`,
      classSectionId: classSecA._id,
      academicSessionId: activeSession._id,
      status: "Active",
    });
    cleanup.studentIds.push(unicodeStudent._id);

    const resUniDir = await request("GET", "/api/export/students/directory", {
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    assert(resUniDir.statusCode === 200, "Directory export for unicode student succeeded");
    assert(resUniDir.rawBuffer[0] === 0xef && resUniDir.rawBuffer[1] === 0xbb && resUniDir.rawBuffer[2] === 0xbf, "Response raw bytes must start with UTF-8 BOM (0xEF, 0xBB, 0xBF)");
    assert(resUniDir.body.includes('आकाश ""Renée"" Sharma'), "Unicode string and doubled quotes correctly encoded");
    console.log("  ✔ RFC 4180 quote-doubling, comma-wrapping, CRLF line endings, and UTF-8 BOM verified.\n");

    // =================================================================
    // SCENARIO 15: Streaming Cursor Execution for High Volume & Empty Filter Handling
    // =================================================================
    console.log("▶ SCENARIO 15: Streaming Cursor Execution for High Volume & Empty Filter Handling");

    // 15A. Empty filter handling (returns headers, 0 data rows)
    const resEmpty = await request(
      "GET",
      `/api/export/attendance/period-wise?startDate=1990-01-01&endDate=1990-01-02`,
      { headers: { Authorization: `Bearer ${adminToken}` } }
    );
    assert(resEmpty.statusCode === 200, `Empty filter export failed: ${resEmpty.statusCode}`);
    const emptyLines = resEmpty.body.trim().split("\r\n");
    assert(emptyLines.length === 1, `Empty filter should have exactly 1 line (headers), got ${emptyLines.length}`);
    console.log("  ✔ Empty query returned HTTP 200 with headers and 0 data rows.");

    // 15B. High-volume streaming execution (create 50 attendance records)
    const bulkAttendances = [];
    for (let i = 1; i <= 50; i++) {
      bulkAttendances.push({
        studentId: liveStudentRahul._id,
        academicSessionId: activeSession._id,
        classSectionId: classSecA._id,
        subjectId: subjectCS101._id,
        periodNumber: (i % 6) + 1,
        date: `2026-10-${String((i % 25) + 1).padStart(2, "0")}`,
        status: i % 4 === 0 ? "Absent" : "Present",
        remarks: `Bulk streaming lecture #${i}`,
        markedBy: teacherBhawna._id,
      });
    }
    const createdBulk = await Attendance.insertMany(bulkAttendances);
    createdBulk.forEach((doc) => cleanup.attendanceIds.push(doc._id));

    const resStream = await request(
      "GET",
      `/api/export/attendance/period-wise?classSectionId=${classSecA._id}&startDate=2026-10-01&endDate=2026-10-31`,
      { headers: { Authorization: `Bearer ${adminToken}` } }
    );
    assert(resStream.statusCode === 200, "High-volume stream returned HTTP 200");
    const streamLines = resStream.body.trim().split("\r\n");
    assert(streamLines.length >= 51, `Expected at least 51 lines (header + 50 items), got ${streamLines.length}`);
    assert(resStream.body.includes("Bulk streaming lecture #50"), "Stream included all 50 records progressively");
    console.log(`  ✔ High-volume cursor streaming verified (${streamLines.length} lines emitted progressively).\n`);

    // =================================================================
    // SCENARIO 16: Targeted Security Remediation Verification
    // =================================================================
    console.log("▶ SCENARIO 16: Targeted Security Remediation Verification");

    // 16A: Information Disclosure Prevention (NODE_ENV !== "development")
    console.log("  [16A] Testing Information Disclosure Prevention in Production Mode...");
    const originalNodeEnv = process.env.NODE_ENV;
    try {
      process.env.NODE_ENV = "production";

      let resStatus = 0;
      let resJsonData = null;
      const mockResProd = {
        headersSent: false,
        status(code) {
          resStatus = code;
          return this;
        },
        json(data) {
          resJsonData = data;
          return this;
        },
      };

      const originalFind = Attendance.find;
      Attendance.find = () => {
        throw new Error("Internal DB connection failure: mongodb://secret-cluster/admin");
      };

      try {
        await exportController.exportPeriodAttendance(
          { user: { role: "admin", userId: "650000000000000000000001" }, query: {} },
          mockResProd
        );
      } finally {
        Attendance.find = originalFind;
      }

      assert(resStatus === 500, `Expected HTTP 500, got ${resStatus}`);
      assert(resJsonData !== null, "Expected JSON response on 500 error");
      assert(
        resJsonData.message === "Error generating period-wise attendance export.",
        `Expected generic message, got: ${resJsonData.message}`
      );
      assert(
        resJsonData.error === undefined,
        `Expected internal error detail to be suppressed in production mode, got: ${resJsonData.error}`
      );
      console.log("  ✔ Internal error details strictly suppressed when NODE_ENV is production.");

      // Test development mode allows error details
      process.env.NODE_ENV = "development";
      let devStatus = 0;
      let devJsonData = null;
      const mockResDev = {
        headersSent: false,
        status(code) {
          devStatus = code;
          return this;
        },
        json(data) {
          devJsonData = data;
          return this;
        },
      };

      Attendance.find = () => {
        throw new Error("Debug stack trace error");
      };

      try {
        await exportController.exportPeriodAttendance(
          { user: { role: "admin", userId: "650000000000000000000001" }, query: {} },
          mockResDev
        );
      } finally {
        Attendance.find = originalFind;
      }

      assert(devStatus === 500, `Expected HTTP 500, got ${devStatus}`);
      assert(devJsonData.error === "Debug stack trace error", "Expected error details in development mode");
      console.log("  ✔ Error details included only when NODE_ENV is development.");
    } finally {
      process.env.NODE_ENV = originalNodeEnv;
    }

    // 16B: Post-Header Streaming Failure & Guaranteed Socket Destruction + Cursor Cleanup
    console.log("  [16B] Testing Post-Header Streaming Error Handling & Socket Destruction...");
    let cursorClosed = false;
    let socketDestroyed = false;
    let destroyedWithError = null;

    const mockCursor = {
      async *[Symbol.asyncIterator]() {
        yield { test: "row1" };
        throw new Error("Fatal network drop mid-stream");
      },
      async close() {
        cursorClosed = true;
      },
    };

    const writtenChunks = [];
    const mockResStream = {
      headersSent: true,
      writableEnded: false,
      setHeader() {},
      write(chunk) {
        writtenChunks.push(chunk);
        return true;
      },
      end() {
        this.writableEnded = true;
      },
      destroy(err) {
        socketDestroyed = true;
        destroyedWithError = err;
        this.writableEnded = true;
      },
      on() {},
      removeListener() {},
    };

    let streamCaughtError = null;
    try {
      await streamCsvResponse(mockResStream, {
        filename: "test_error.csv",
        headers: ["Col1"],
        cursor: mockCursor,
        transformRow: (doc) => [doc.test],
      });
    } catch (err) {
      streamCaughtError = err;
    }

    assert(streamCaughtError !== null, "Stream error must be propagated");
    assert(streamCaughtError.message === "Fatal network drop mid-stream", "Caught correct stream error");
    assert(cursorClosed === true, "Cursor must be closed on streaming error");
    assert(socketDestroyed === true, "Socket must be destroyed on post-header streaming error");
    assert(
      destroyedWithError && destroyedWithError.message === "Fatal network drop mid-stream",
      "Socket destroy must receive the stream error"
    );
    console.log("  ✔ Post-header stream error safely calls cursor.close() and res.destroy(error) without socket hang.");

    // 16C: Disguised Formula Sanitization Invariants
    console.log("  [16C] Testing Disguised Formula Sanitization Invariants...");
    const testCases = [
      { input: " =1+1", expected: "' =1+1" },
      { input: "  -2*3", expected: "'  -2*3" },
      { input: "\t+cmd", expected: "'\t+cmd" },
      { input: "\u00A0=calc", expected: "'\u00A0=calc" },
      { input: "\u200B@alert", expected: "'\u200B@alert" },
      { input: " |malicious", expected: "' |malicious" },
      { input: " %netcat", expected: "' %netcat" },
      { input: -42, expected: "-42" },
      { input: "-42", expected: "-42" },
      { input: -3.14159, expected: "-3.14159" },
      { input: "-3.14159", expected: "-3.14159" },
      { input: 0, expected: "0" },
      { input: 999, expected: "999" },
    ];

    for (const tc of testCases) {
      const output = sanitizeCsvCell(tc.input);
      assert(output === tc.expected, `Sanitize failed for '${tc.input}': expected '${tc.expected}', got '${output}'`);
    }
    console.log("  ✔ All 13 disguised formula and numeric preservation invariant tests passed.\n");

    console.log("==================================================================");
    console.log(`🎉 ALL 16 CSV EXPORT SCENARIOS PASSED WITH ${totalAssertions} ASSERTIONS!`);
    console.log("==================================================================\n");
  } finally {
    console.log("Cleaning up test fixtures (strict tracked ID cleanup)...");
    try {
      if (cleanup.attendanceIds.length > 0) {
        await Attendance.deleteMany({ _id: { $in: cleanup.attendanceIds } });
      }
      if (cleanup.timetableSlotIds.length > 0) {
        await TimetableSlot.deleteMany({ _id: { $in: cleanup.timetableSlotIds } });
      }
      if (cleanup.assignmentIds.length > 0) {
        await TeacherAssignment.deleteMany({ _id: { $in: cleanup.assignmentIds } });
      }
      if (cleanup.studentIds.length > 0) {
        await Student.deleteMany({ _id: { $in: cleanup.studentIds } });
      }
      if (cleanup.userIds.length > 0) {
        await User.deleteMany({ _id: { $in: cleanup.userIds } });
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

    // Verify all 4 orphan records remain untouched
    const orphanSessionAfter = await AcademicSession.findById("6af700f7d9e2338691fb01d6");
    const orphanDeptAfter = await Department.findById("6af700f9d9e2338691fb01d7");
    const orphanClassAfter = await ClassSection.findById("6af700fad9e2338691fb01d8");
    const orphanSubjectAfter = await Subject.findById("6af700fbd9e2338691fb01d9");

    assert(orphanSessionAfter !== null, "Orphan AcademicSession 6af700f7d9e2338691fb01d6 must remain intact");
    assert(orphanDeptAfter !== null, "Orphan Department 6af700f9d9e2338691fb01d7 must remain intact");
    assert(orphanClassAfter !== null, "Orphan ClassSection 6af700fad9e2338691fb01d8 must remain intact");
    assert(orphanSubjectAfter !== null, "Orphan Subject 6af700fbd9e2338691fb01d9 must remain intact");

    if (server) {
      server.close();
    }
    if (mongoose.connection.readyState !== 0) {
      await mongoose.disconnect();
    }
  }
}

runCsvExportTests().catch((err) => {
  console.error("\n❌ PHASE 2E SUBSTEP 5A TEST FAILED:", err);
  process.exit(1);
});
