/**
 * Feature Test Suite: QR Code Attendance
 * File: tests/backend/features/test_qr_attendance.cjs
 *
 * Self-contained: creates its own fixtures (unique suffix) and removes only them.
 * Scenarios:
 *  1. Teacher starts a QR session (and re-start returns the same active session)
 *  2. Token endpoint returns payload, 6-digit manual code and window info; secret never leaks
 *  3. Valid QR check-in creates a Present attendance record
 *  4. Duplicate check-in -> 409 ALREADY_MARKED
 *  5. Wrong token / malformed code -> 400 INVALID_CODE
 *  6. Manual code without session id resolves the active session for the student's class
 *  7. Student of another class -> 403 NOT_ENROLLED
 *  8. Teacher not assigned -> 403 on start; non-owner teacher -> 403 on token
 *  9. Non-student cannot check in -> 403
 * 10. Session details roster shows checked-in vs waiting
 * 11. Close with markAbsent creates Absent records only for students without a record
 * 12. Expired session (expiresAt in the past) -> 410 EXPIRED and status becomes Expired
 * 13. Rate limit -> 429
 */

require("../../helpers/testEnv.cjs");

const http = require("http");
const crypto = require("crypto");
const mongoose = require("mongoose");
const jwt = require("jsonwebtoken");

const app = require("../../../backend/app");
const User = require("../../../backend/models/User");
const Student = require("../../../backend/models/Student");
const AcademicSession = require("../../../backend/models/AcademicSession");
const Department = require("../../../backend/models/Department");
const ClassSection = require("../../../backend/models/ClassSection");
const Subject = require("../../../backend/models/Subject");
const TeacherAssignment = require("../../../backend/models/TeacherAssignment");
const Attendance = require("../../../backend/models/Attendance");
const QrSession = require("../../../backend/models/QrSession");
const qrController = require("../../../backend/controllers/qrController");

const SUFFIX = `${Date.now().toString(36)}${crypto.randomBytes(2).toString("hex")}`.toUpperCase();
const TEST_DATE = "2031-03-11";

let server;
let baseUrl;
let passed = 0;

const created = {
  userIds: [],
  studentIds: [],
  sessionId: null,
  departmentId: null,
  classIds: [],
  subjectIds: [],
  assignmentIds: [],
};

function assert(condition, message) {
  if (!condition) throw new Error(`Assertion failed: ${message}`);
  passed++;
}

function tokenFor(user) {
  return jwt.sign(
    { userId: user._id.toString(), id: user._id.toString(), email: user.email, role: user.role },
    process.env.JWT_SECRET,
    { expiresIn: "1h" }
  );
}

async function api(method, path, token, body) {
  const res = await fetch(baseUrl + path, {
    method,
    headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  let data = null;
  try {
    data = await res.json();
  } catch {
    data = null;
  }
  return { status: res.status, data };
}

async function createUser(name, role) {
  const user = await User.create({
    name,
    email: `qr.${role}.${name.replace(/\s+/g, "").toLowerCase()}.${SUFFIX.toLowerCase()}@test.local`,
    password: "not-a-real-hash",
    role,
  });
  created.userIds.push(user._id);
  return user;
}

async function createStudent(name, classSection, n) {
  const user = await createUser(name, "student");
  const student = await Student.create({
    name,
    rollNo: `QR${SUFFIX}${n}`,
    className: classSection.name,
    email: user.email,
    userId: user._id,
    classSectionId: classSection._id,
    academicSessionId: classSection.academicSessionId,
    semester: classSection.semester,
    section: classSection.section,
    status: "Active",
  });
  created.studentIds.push(student._id);
  return { user, student };
}

async function run() {
  console.log("==================================================================");
  console.log("QR CODE ATTENDANCE FEATURE TEST SUITE");
  console.log("==================================================================");

  if (mongoose.connection.readyState === 0) {
    await mongoose.connect(process.env.MONGO_URI);
  }
  await QrSession.syncIndexes();
  server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, resolve));
  baseUrl = `http://127.0.0.1:${server.address().port}`;

  // ---------------- Fixtures ----------------
  const acad = await AcademicSession.create({
    name: `QR-Test-${SUFFIX}`,
    startDate: new Date("2031-01-01"),
    endDate: new Date("2031-12-31"),
    isCurrent: false,
    status: "Upcoming",
  });
  created.sessionId = acad._id;
  const dept = await Department.create({ name: `QR Test Dept ${SUFFIX}`, code: `QR${SUFFIX}` });
  created.departmentId = dept._id;
  const classX = await ClassSection.create({
    academicSessionId: acad._id, departmentId: dept._id, degree: "B.Tech", year: 1, semester: 1, section: "A", name: `QR Test ${SUFFIX} - A`,
  });
  const classY = await ClassSection.create({
    academicSessionId: acad._id, departmentId: dept._id, degree: "B.Tech", year: 1, semester: 1, section: "B", name: `QR Test ${SUFFIX} - B`,
  });
  created.classIds.push(classX._id, classY._id);
  const subject = await Subject.create({ name: `QR Test Subject ${SUFFIX}`, code: `QRS${SUFFIX}`, departmentId: dept._id, semester: 1 });
  created.subjectIds.push(subject._id);

  const teacher = await createUser("QR Teacher", "teacher");
  const otherTeacher = await createUser("QR Other Teacher", "teacher");
  const admin = await createUser("QR Admin", "admin");
  const nonUserTeacherAssignment = await TeacherAssignment.create({
    teacherId: teacher._id, classSectionId: classX._id, subjectId: subject._id, academicSessionId: acad._id, status: "Active",
  });
  created.assignmentIds.push(nonUserTeacherAssignment._id);

  const s1 = await createStudent("QR Student One", classX, 1);
  const s2 = await createStudent("QR Student Two", classX, 2);
  const s3 = await createStudent("QR Student Three", classX, 3);
  const outsider = await createStudent("QR Outsider", classY, 4);

  const tTeacher = tokenFor(teacher);
  const tOther = tokenFor(otherTeacher);
  const tAdmin = tokenFor(admin);
  const tS1 = tokenFor(s1.user);
  const tS2 = tokenFor(s2.user);
  const tOutsider = tokenFor(outsider.user);

  const lecture = {
    academicSessionId: acad._id.toString(),
    classSectionId: classX._id.toString(),
    subjectId: subject._id.toString(),
    date: TEST_DATE,
    periodNumber: 3,
    durationMinutes: 10,
  };

  // 1. Start session
  console.log("[1] Start QR session");
  let r = await api("POST", "/api/qr/sessions", tTeacher, lecture);
  assert(r.status === 201, `start session should be 201, got ${r.status} ${JSON.stringify(r.data)}`);
  const sessionId = r.data.session._id;
  assert(r.data.session.status === "Active", "new session is Active");
  assert(r.data.session.secret === undefined, "secret is not exposed on create");
  r = await api("POST", "/api/qr/sessions", tTeacher, lecture);
  assert(r.status === 200 && r.data.resumed === true && r.data.session._id === sessionId, "restart returns existing active session");
  r = await api("POST", "/api/qr/sessions", tTeacher, { ...lecture, durationMinutes: 90 });
  assert(r.status === 400, "duration over 60 minutes rejected");

  // 8a. Unassigned teacher cannot start
  console.log("[8] Unassigned teacher / non-owner checks");
  r = await api("POST", "/api/qr/sessions", tOther, lecture);
  assert(r.status === 403, `unassigned teacher start should be 403, got ${r.status}`);
  r = await api("GET", `/api/qr/sessions/${sessionId}/token`, tOther);
  assert(r.status === 403, `non-owner token should be 403, got ${r.status}`);
  r = await api("GET", `/api/qr/sessions`, tOther);
  assert(r.status === 200 && r.data.sessions.every((s) => s._id !== sessionId), "other teacher does not see the session in list");

  // 2. Token endpoint
  console.log("[2] Token endpoint");
  r = await api("GET", `/api/qr/sessions/${sessionId}/token`, tTeacher);
  assert(r.status === 200, "token endpoint 200");
  const tok = r.data;
  assert(typeof tok.payload === "string" && tok.payload.startsWith(`ATTENDIFY:${sessionId}:`), "payload format");
  assert(/^\d{6}$/.test(tok.manualCode), "manual code is 6 digits");
  assert(tok.rotateSeconds === 20 && tok.secondsRemaining > 0 && tok.secondsRemaining <= 20, "window info present");
  assert(tok.status === "Active" && tok.secret === undefined, "status active, no secret");
  r = await api("GET", `/api/qr/sessions/${sessionId}/token`, tAdmin);
  assert(r.status === 200, "admin can read token");
  r = await api("GET", `/api/qr/sessions?status=Active`, tTeacher);
  assert(r.status === 200 && r.data.sessions.some((s) => s._id === sessionId), "owner lists active session");

  // 9. Non-student cannot check in
  r = await api("POST", "/api/qr/checkin", tTeacher, { code: tok.payload });
  assert(r.status === 403, "teacher cannot use check-in");

  // 5. Invalid codes
  console.log("[5] Invalid codes");
  r = await api("POST", "/api/qr/checkin", tS1, { code: `ATTENDIFY:${sessionId}:0000000000000000` });
  assert(r.status === 400 && r.data.code === "INVALID_CODE", `wrong token -> 400, got ${r.status}`);
  r = await api("POST", "/api/qr/checkin", tS1, { code: "hello world" });
  assert(r.status === 400 && r.data.code === "INVALID_CODE", "malformed code -> 400");
  r = await api("POST", "/api/qr/checkin", tS1, { sessionId, manualCode: tok.manualCode === "000000" ? "000001" : "000000" });
  assert(r.status === 400, "wrong manual code -> 400");

  // 7. Student of another class
  console.log("[7] Student of another class");
  r = await api("POST", "/api/qr/checkin", tOutsider, { code: tok.payload });
  assert(r.status === 403 && r.data.code === "NOT_ENROLLED", `outsider -> 403, got ${r.status}`);

  // 3. Valid QR check-in (refresh token in case the window rolled)
  console.log("[3] Valid check-in");
  const fresh = (await api("GET", `/api/qr/sessions/${sessionId}/token`, tTeacher)).data;
  r = await api("POST", "/api/qr/checkin", tS1, { code: fresh.payload });
  assert(r.status === 201 && r.data.status === "Present", `valid check-in -> 201, got ${r.status} ${JSON.stringify(r.data)}`);
  assert(r.data.lecture.subject.code === subject.code && r.data.lecture.periodNumber === 3, "lecture details in response");
  const att = await Attendance.findOne({ studentId: s1.student._id, date: TEST_DATE, subjectId: subject._id, periodNumber: 3 });
  assert(att && att.status === "Present" && att.remarks === "QR check-in", "Present record created");
  assert(String(att.markedBy) === String(teacher._id), "markedBy is the session teacher");
  assert(String(att.classSectionId) === String(classX._id) && String(att.academicSessionId) === String(acad._id), "lecture fields stored");

  // 4. Duplicate
  console.log("[4] Duplicate check-in");
  r = await api("POST", "/api/qr/checkin", tS1, { code: fresh.payload });
  assert(r.status === 409 && r.data.code === "ALREADY_MARKED" && r.data.status === "Present", `duplicate -> 409, got ${r.status}`);

  // 6. Manual code without session id
  console.log("[6] Manual code resolution");
  const fresh2 = (await api("GET", `/api/qr/sessions/${sessionId}/token`, tTeacher)).data;
  r = await api("POST", "/api/qr/checkin", tS2, { code: fresh2.manualCode });
  assert(r.status === 201 && r.data.method === "manual", `manual code only -> 201, got ${r.status} ${JSON.stringify(r.data)}`);

  // Pre-existing record for student 3 (e.g. marked Excused by hand) must not be overwritten
  const s3Att = await Attendance.create({
    studentId: s3.student._id, academicSessionId: acad._id, classSectionId: classX._id, subjectId: subject._id,
    periodNumber: 3, date: TEST_DATE, status: "Excused", markedBy: teacher._id, remarks: "Medical",
  });

  // 10. Details
  console.log("[10] Session details roster");
  r = await api("GET", `/api/qr/sessions/${sessionId}`, tTeacher);
  assert(r.status === 200 && r.data.roster.length === 3, "roster lists 3 enrolled students");
  assert(r.data.stats.checkedIn === 2, "2 checked in");
  const s3Row = r.data.roster.find((x) => x.studentId === s3.student._id.toString());
  assert(s3Row && s3Row.checkedIn === false && s3Row.attendanceStatus === "Excused", "s3 waiting with existing status");
  assert(r.data.session.checkInCount === 2, "checkInCount incremented");

  // 11. Close with markAbsent
  console.log("[11] Close with markAbsent");
  r = await api("POST", `/api/qr/sessions/${sessionId}/close`, tOther, { markAbsent: true });
  assert(r.status === 403, "non-owner cannot close");
  // Add an extra enrolled student with no record to be marked absent
  const s4 = await createStudent("QR Student Four", classX, 5);
  r = await api("POST", `/api/qr/sessions/${sessionId}/close`, tTeacher, { markAbsent: true });
  assert(r.status === 200 && r.data.markedAbsentCount === 1, `close marks 1 absent, got ${r.status} ${JSON.stringify(r.data)}`);
  assert(r.data.session.status === "Closed", "session closed");
  const s4Att = await Attendance.findOne({ studentId: s4.student._id, date: TEST_DATE, subjectId: subject._id, periodNumber: 3 });
  assert(s4Att && s4Att.status === "Absent", "s4 marked Absent");
  const s3After = await Attendance.findById(s3Att._id);
  assert(s3After.status === "Excused", "existing Excused not overwritten");
  const s1After = await Attendance.findOne({ studentId: s1.student._id, date: TEST_DATE, subjectId: subject._id, periodNumber: 3 });
  assert(s1After.status === "Present", "checked-in stays Present");
  r = await api("POST", "/api/qr/checkin", tS1, { code: fresh.payload });
  assert(r.status === 410, "closed session -> 410");

  // 12. Expired session
  console.log("[12] Expired session");
  r = await api("POST", "/api/qr/sessions", tAdmin, { ...lecture, periodNumber: 5, durationMinutes: 5 });
  assert(r.status === 201, "admin can start a session for any class");
  const expId = r.data.session._id;
  const expTok = (await api("GET", `/api/qr/sessions/${expId}/token`, tAdmin)).data;
  await QrSession.updateOne({ _id: expId }, { $set: { expiresAt: new Date(Date.now() - 1000) } });
  r = await api("POST", "/api/qr/checkin", tS2, { code: expTok.payload });
  assert(r.status === 410 && r.data.code === "EXPIRED", `expired -> 410, got ${r.status}`);
  const expDoc = await QrSession.findById(expId);
  assert(expDoc.status === "Expired", "session auto-marked Expired");
  r = await api("GET", `/api/qr/sessions/${expId}/token`, tAdmin);
  assert(r.status === 200 && r.data.status === "Expired" && r.data.payload === null, "token endpoint reports Expired");

  // 13. Rate limit
  console.log("[13] Rate limit");
  qrController._resetRateLimit();
  let limited = false;
  for (let i = 0; i < 12; i++) {
    r = await api("POST", "/api/qr/checkin", tOutsider, { code: "bogus" });
    if (r.status === 429) {
      limited = true;
      break;
    }
  }
  assert(limited, "rate limit returns 429");
  qrController._resetRateLimit();

  console.log(`\nAll QR attendance tests passed (${passed} assertions).`);
}

async function cleanup() {
  try {
    await QrSession.deleteMany({ classSectionId: { $in: created.classIds } });
    await Attendance.deleteMany({ studentId: { $in: created.studentIds } });
    await Student.deleteMany({ _id: { $in: created.studentIds } });
    await TeacherAssignment.deleteMany({ _id: { $in: created.assignmentIds } });
    await Subject.deleteMany({ _id: { $in: created.subjectIds } });
    await ClassSection.deleteMany({ _id: { $in: created.classIds } });
    if (created.departmentId) await Department.deleteOne({ _id: created.departmentId });
    if (created.sessionId) await AcademicSession.deleteOne({ _id: created.sessionId });
    await User.deleteMany({ _id: { $in: created.userIds } });
  } catch (err) {
    console.error("Cleanup error:", err.message);
  }
}

(async () => {
  let exitCode = 0;
  try {
    await run();
  } catch (err) {
    console.error(`\nFAILED: ${err.message}`);
    exitCode = 1;
  } finally {
    await cleanup();
    if (server) await new Promise((resolve) => server.close(resolve));
    await mongoose.disconnect().catch(() => {});
    process.exit(exitCode);
  }
})();
