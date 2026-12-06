/**
 * Feature Test: Advanced Analytics & Reports
 * File: tests/backend/features/test_analytics.cjs
 *
 * Self-contained: creates its own department, class, subjects, users,
 * students, teacher assignment, timetable slots and attendance (under the
 * existing current AcademicSession), asserts the analytics math and the
 * access rules, then removes only what it created. AuditLog/AuditMetadata
 * are never touched.
 *
 * Run: cd backend && node -r ../tests/helpers/testEnv.cjs ../tests/backend/features/test_analytics.cjs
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
const TimetableSlot = require("../../../backend/models/TimetableSlot");
const Attendance = require("../../../backend/models/Attendance");

const SUFFIX = crypto.randomBytes(3).toString("hex").toUpperCase();
const FROM = "2026-10-01";
const TO = "2026-11-30";

const created = {
  sessionId: null,
  departmentId: null,
  classIds: [],
  subjectIds: [],
  userIds: [],
  studentIds: [],
  assignmentIds: [],
  slotIds: [],
};

let server;
let baseUrl;
let passed = 0;
let failed = 0;

function check(condition, message) {
  if (condition) {
    passed++;
    console.log(`  PASS  ${message}`);
  } else {
    failed++;
    console.log(`  FAIL  ${message}`);
  }
}

const near = (a, b, eps = 0.011) => typeof a === "number" && Math.abs(a - b) <= eps;
const round2 = (x) => Number(x.toFixed(2));

function tokenFor(user) {
  return jwt.sign(
    { userId: user._id.toString(), id: user._id.toString(), email: user.email, role: user.role },
    process.env.JWT_SECRET,
    { expiresIn: "1h" }
  );
}

async function get(path, token) {
  const headers = token ? { Authorization: `Bearer ${token}` } : {};
  const res = await fetch(`${baseUrl}${path}`, { headers });
  let data = null;
  try {
    data = await res.json();
  } catch {
    data = null;
  }
  return { status: res.status, data };
}

async function createUser(label, role) {
  const user = await User.create({
    name: `Analytics ${label} ${SUFFIX}`,
    email: `an.${role}.${label.toLowerCase()}.${SUFFIX.toLowerCase()}@test.local`,
    password: "not-a-real-hash",
    role,
  });
  created.userIds.push(user._id);
  return user;
}

async function run() {
  console.log("==================================================================");
  console.log("ADVANCED ANALYTICS FEATURE TEST SUITE");
  console.log("==================================================================");

  if (mongoose.connection.readyState === 0) {
    await mongoose.connect(process.env.MONGO_URI);
  }
  server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, resolve));
  baseUrl = `http://127.0.0.1:${server.address().port}`;

  // ---------------- Fixtures ----------------
  let session = await AcademicSession.findOne({ isCurrent: true });
  if (!session) {
    session = await AcademicSession.create({
      name: `Analytics-Test-${SUFFIX}`,
      startDate: new Date("2026-08-01"),
      endDate: new Date("2027-05-31"),
      isCurrent: false,
      status: "Active",
    });
    created.sessionId = session._id;
  }
  const sessionQs = `academicSessionId=${session._id}`;

  const dept = await Department.create({ name: `Analytics Dept ${SUFFIX}`, code: `AN${SUFFIX}` });
  created.departmentId = dept._id;
  const cls = await ClassSection.create({
    academicSessionId: session._id,
    departmentId: dept._id,
    degree: "B.Tech",
    year: 1,
    semester: 1,
    section: "A",
    name: `Analytics Class ${SUFFIX}`,
  });
  created.classIds.push(cls._id);

  const s1 = await Subject.create({ name: `Analytics One ${SUFFIX}`, code: `AN1${SUFFIX}`, departmentId: dept._id, semester: 1 });
  const s2 = await Subject.create({ name: `Analytics Two ${SUFFIX}`, code: `AN2${SUFFIX}`, departmentId: dept._id, semester: 1 });
  created.subjectIds.push(s1._id, s2._id);

  const admin = await createUser("Admin", "admin");
  const teacher = await createUser("Teacher", "teacher");
  const otherTeacher = await createUser("Other", "teacher");
  const studentUser = await createUser("StudentUser", "student");

  const assignment = await TeacherAssignment.create({
    teacherId: teacher._id,
    classSectionId: cls._id,
    subjectId: s1._id,
    academicSessionId: session._id,
    status: "Active",
  });
  created.assignmentIds.push(assignment._id);

  const slots = await TimetableSlot.insertMany([
    { academicSessionId: session._id, classSectionId: cls._id, subjectId: s1._id, teacherId: teacher._id, dayOfWeek: "Monday", periodNumber: 1 },
    { academicSessionId: session._id, classSectionId: cls._id, subjectId: s2._id, teacherId: teacher._id, dayOfWeek: "Tuesday", periodNumber: 2 },
  ]);
  created.slotIds.push(...slots.map((s) => s._id));

  const mkStudent = async (label, n) => {
    const st = await Student.create({
      name: `${label} ${SUFFIX}`,
      rollNo: `AN${SUFFIX}${n}`,
      className: cls.name,
      email: `an.student${n}.${SUFFIX.toLowerCase()}@test.local`,
      classSectionId: cls._id,
      academicSessionId: session._id,
      semester: 1,
      section: "A",
    });
    created.studentIds.push(st._id);
    return st;
  };
  const stA = await mkStudent("Alpha", 1);
  const stB = await mkStudent("Bravo", 2);
  const stC = await mkStudent("Charlie", 3);

  // Lectures: [date, subject, period]
  const lectures = [
    ["2026-09-28", s1, 1], // previous period (outside range)
    ["2026-10-05", s1, 1],
    ["2026-10-06", s2, 2],
    ["2026-10-12", s1, 1],
    ["2026-11-16", s1, 1],
    ["2026-11-23", s1, 1],
    ["2026-11-24", s2, 2],
  ];
  const marks = {
    // statuses in the same order as `lectures`
    A: ["Present", "Present", "Present", "Present", "Present", "Present", "Present"],
    B: ["Present", "Present", "Excused", "Absent", "Late", "Absent", "Present"],
    C: ["Present", "Present", "Present", "Present", "Present", "Absent", "Absent"],
  };
  const docs = [];
  for (const [key, st] of [["A", stA], ["B", stB], ["C", stC]]) {
    lectures.forEach(([date, sub, period], i) => {
      docs.push({
        studentId: st._id,
        academicSessionId: session._id,
        classSectionId: cls._id,
        subjectId: sub._id,
        periodNumber: period,
        date,
        status: marks[key][i],
        markedBy: teacher._id,
      });
    });
  }
  // Legacy record inside the range must be ignored
  docs.push({ studentId: stA._id, date: "2026-10-07", status: "Absent", isLegacy: true });
  await Attendance.insertMany(docs);

  const adminToken = tokenFor(admin);
  const teacherToken = tokenFor(teacher);
  const otherToken = tokenFor(otherTeacher);
  const studentToken = tokenFor(studentUser);

  const classQs = `${sessionQs}&classSectionId=${cls._id}&from=${FROM}&to=${TO}`;

  // ---------------- 1. Access control ----------------
  console.log("\n[1] Access control");
  check((await get(`/api/analytics/overview`)).status === 401, "no token -> 401");
  check((await get(`/api/analytics/overview?${classQs}`, studentToken)).status === 403, "student role -> 403");
  check((await get(`/api/analytics/overview?classSectionId=not-an-id`, adminToken)).status === 400, "invalid classSectionId -> 400");
  check((await get(`/api/analytics/overview?from=2026-11-30&to=2026-10-01`, adminToken)).status === 400, "from > to -> 400");
  check((await get(`/api/analytics/overview?from=2026-13-40`, adminToken)).status === 400, "invalid date -> 400");

  // ---------------- 2. Admin overview math ----------------
  console.log("\n[2] Admin overview (class filter)");
  const ov = await get(`/api/analytics/overview?${classQs}`, adminToken);
  check(ov.status === 200, `admin overview -> 200 (got ${ov.status})`);
  const d = ov.data || {};
  const k = d.kpis || {};
  check(d.filters && d.filters.from === FROM && d.filters.to === TO, "filters echo the requested range");
  check(k.conductedLectures === 6, `conducted lectures = 6 (got ${k.conductedLectures})`);
  check(k.records === 18, `records = 18, legacy excluded (got ${k.records})`);
  check(near(k.overallRate, 72.22), `overall rate = 72.22 (got ${k.overallRate})`);
  check(near(k.presentRate, 66.67), `present rate = 66.67 (got ${k.presentRate})`);
  check(k.lateCount === 1 && k.absentCount === 4 && k.excusedCount === 1, "late=1 absent=4 excused=1");
  check(k.studentsTracked === 3, `students tracked = 3 (got ${k.studentsTracked})`);
  check(k.defaultersCount === 2, `defaulters = 2 (got ${k.defaultersCount})`);
  check(k.previousRate === 100, `previous-period rate = 100 (got ${k.previousRate})`);
  check(near(k.rateChange, -27.78), `rate change = -27.78 (got ${k.rateChange})`);

  console.log("\n[3] Monthly / weekday / daily buckets");
  const monthly = d.monthly || [];
  const oct = monthly.find((m) => m.month === "2026-10");
  const nov = monthly.find((m) => m.month === "2026-11");
  check(monthly.length === 2, `two monthly buckets (got ${monthly.length})`);
  check(oct && oct.label === "Oct 2026" && oct.total === 9 && oct.present === 7 && oct.absent === 1 && oct.excused === 1 && oct.late === 0, "October bucket counts");
  check(oct && near(oct.rate, 77.78), `October rate = 77.78 (got ${oct && oct.rate})`);
  check(nov && nov.total === 9 && nov.present === 5 && nov.late === 1 && nov.absent === 3 && nov.excused === 0, "November bucket counts");
  check(nov && near(nov.rate, 66.67), `November rate = 66.67 (got ${nov && nov.rate})`);
  const mon = (d.weekday || []).find((w) => w.day === "Mon");
  const tue = (d.weekday || []).find((w) => w.day === "Tue");
  check(mon && mon.total === 12 && near(mon.rate, 75), "Monday: 12 records, 75%");
  check(tue && tue.total === 6 && near(tue.rate, 66.67), "Tuesday: 6 records, 66.67%");
  check((d.daily || []).every((x) => x.date >= "2026-11-01" && x.date <= TO), "daily series limited to last 30 days of range");
  check((d.daily || []).length === 3, `daily series has 3 days with records (got ${(d.daily || []).length})`);

  console.log("\n[4] Subjects / classes / low attendance");
  const sub1 = (d.subjects || []).find((s) => String(s.subjectId) === String(s1._id));
  const sub2 = (d.subjects || []).find((s) => String(s.subjectId) === String(s2._id));
  check(sub1 && sub1.conducted === 4 && near(sub1.rate, 75) && sub1.defaulters === 1, "subject 1: 4 lectures, 75%, 1 defaulter");
  check(sub2 && sub2.conducted === 2 && near(sub2.rate, 66.67) && sub2.defaulters === 2, "subject 2: 2 lectures, 66.67%, 2 defaulters");
  const clsRow = (d.classes || []).find((c) => String(c.classSectionId) === String(cls._id));
  check(clsRow && clsRow.students === 3 && clsRow.defaulters === 2 && clsRow.conducted === 6 && near(clsRow.rate, 72.22), "class comparison row");
  const low = d.lowAttendance || [];
  check(low.length === 2, `2 low-attendance students (got ${low.length})`);
  check(low[0] && String(low[0].studentId) === String(stB._id) && near(low[0].rate, 50) && low[0].needed === 6 && low[0].attended === 3 && low[0].conducted === 6, "Bravo first: 3/6, 50%, needs 6");
  check(low[1] && String(low[1].studentId) === String(stC._id) && near(low[1].rate, 66.67) && low[1].needed === 2, "Charlie second: 66.67%, needs 2");
  check(!low.some((s) => String(s.studentId) === String(stA._id)), "Alpha (100%) not listed");

  console.log("\n[5] Predictions");
  const pred = d.predictions || {};
  const ps = pred.students || [];
  const wr = pred.weeksRemaining;
  const R = Math.round(2 * wr); // two weekly slots for the class
  const byId = (id) => ps.find((p) => String(p.studentId) === String(id));
  const pA = byId(stA._id);
  const pB = byId(stB._id);
  const pC = byId(stC._id);
  check(typeof wr === "number" && wr >= 0, `weeksRemaining is a number (${wr})`);
  check(pA && pA.trend === "flat" && pA.recentRate === 100, "Alpha trend flat, recent 100%");
  check(pB && pB.trend === "down" && pB.recentRate === 50 && pB.previousRate === 100, "Bravo trend down (100 -> 50)");
  check(pC && pC.trend === "down" && pC.recentRate === 0, "Charlie trend down (100 -> 0)");
  check(pB && pB.remainingLectures === R, `remaining lectures = 2 slots x weeks (${R})`);
  const expB = round2(((3 + 0.5 * R) / (6 + R)) * 100);
  const expC = round2(((4 + 0 * R) / (6 + R)) * 100);
  check(pB && near(pB.projectedRate, expB), `Bravo projected = ${expB} (got ${pB && pB.projectedRate})`);
  check(pC && near(pC.projectedRate, expC), `Charlie projected = ${expC} (got ${pC && pC.projectedRate})`);
  const riskOf = (r) => (r < 65 ? "high" : r < 75 ? "medium" : "low");
  check(pA && pA.risk === "low" && pB && pB.risk === riskOf(expB) && pC && pC.risk === riskOf(expC), "risk levels follow thresholds");
  const order = { high: 0, medium: 1, low: 2 };
  check(
    ps.every((p, i) => i === 0 || order[ps[i - 1].risk] < order[p.risk] || (ps[i - 1].risk === p.risk && ps[i - 1].projectedRate <= p.projectedRate)),
    "predictions sorted by risk then projected rate"
  );
  const expOverall = round2(((6 + R + 3 + 0.5 * R + 4) / (3 * (6 + R))) * 100);
  check(near(pred.projectedOverallRate, expOverall, 0.02), `overall projected = ${expOverall} (got ${pred.projectedOverallRate})`);

  // ---------------- 6. Teacher scoping ----------------
  console.log("\n[6] Teacher scoping");
  const tv = await get(`/api/analytics/overview?${classQs}`, teacherToken);
  check(tv.status === 200, `assigned teacher -> 200 (got ${tv.status})`);
  const tk = (tv.data && tv.data.kpis) || {};
  check(tk.records === 12 && tk.conductedLectures === 4 && near(tk.overallRate, 75), "teacher sees only assigned subject (12 records, 4 lectures, 75%)");
  check((tv.data.subjects || []).length === 1 && String(tv.data.subjects[0].subjectId) === String(s1._id), "teacher subject list limited to assigned subject");
  const tvS2 = await get(`/api/analytics/overview?${classQs}&subjectId=${s2._id}`, teacherToken);
  check(tvS2.status === 403, `teacher on unassigned subject -> 403 (got ${tvS2.status})`);
  const ov2 = await get(`/api/analytics/overview?${classQs}`, otherToken);
  check(ov2.status === 403, `unassigned teacher with class filter -> 403 (got ${ov2.status})`);
  const ov3 = await get(`/api/analytics/overview?${sessionQs}&from=${FROM}&to=${TO}`, otherToken);
  const mine = new Set(created.studentIds.map(String));
  check(
    ov3.status === 200 &&
      !(ov3.data.classes || []).some((c) => String(c.classSectionId) === String(cls._id)) &&
      !(ov3.data.lowAttendance || []).some((s) => mine.has(String(s.studentId))) &&
      !(ov3.data.predictions.students || []).some((s) => mine.has(String(s.studentId))),
    "unassigned teacher sees none of the test class"
  );

  // ---------------- 7. Student trend endpoint ----------------
  console.log("\n[7] Student weekly trend");
  const trendQs = `${sessionQs}&from=${FROM}&to=${TO}`;
  const st = await get(`/api/analytics/student/${stB._id}?${trendQs}`, adminToken);
  check(st.status === 200, `admin student trend -> 200 (got ${st.status})`);
  check(st.data && st.data.overall.conducted === 6 && st.data.overall.attended === 3 && st.data.overall.needed === 6, "trend overall 3/6, needs 6");
  check(st.data && st.data.weekly.length === 4 && st.data.weekly[0].weekStart === "2026-10-05", "4 Monday-start weekly buckets");
  check(st.data && near(st.data.weekly[0].rate, 50) && near(st.data.weekly[3].cumulativeRate, 50), "weekly + cumulative rates");
  const stT = await get(`/api/analytics/student/${stB._id}?${trendQs}`, teacherToken);
  check(stT.status === 200 && stT.data.overall.conducted === 4 && stT.data.overall.attended === 2, "teacher trend limited to assigned subject (2/4)");
  check((await get(`/api/analytics/student/${stB._id}?${trendQs}`, otherToken)).status === 403, "unassigned teacher trend -> 403");
  check((await get(`/api/analytics/student/${stB._id}`, studentToken)).status === 403, "student role trend -> 403");
  check((await get(`/api/analytics/student/bad-id`, adminToken)).status === 400, "invalid studentId -> 400");
}

async function cleanup() {
  try {
    await Attendance.deleteMany({ studentId: { $in: created.studentIds } });
    await Student.deleteMany({ _id: { $in: created.studentIds } });
    await TimetableSlot.deleteMany({ _id: { $in: created.slotIds } });
    await TeacherAssignment.deleteMany({ _id: { $in: created.assignmentIds } });
    await Subject.deleteMany({ _id: { $in: created.subjectIds } });
    await ClassSection.deleteMany({ _id: { $in: created.classIds } });
    if (created.departmentId) await Department.deleteOne({ _id: created.departmentId });
    await User.deleteMany({ _id: { $in: created.userIds } });
    if (created.sessionId) await AcademicSession.deleteOne({ _id: created.sessionId });
  } catch (err) {
    console.error("Cleanup error:", err.message);
  }
}

(async () => {
  let crashed = false;
  try {
    await run();
  } catch (err) {
    crashed = true;
    console.error("\nTest suite crashed:", err);
  } finally {
    await cleanup();
    if (server) await new Promise((resolve) => server.close(resolve));
    await mongoose.disconnect();
  }
  console.log("\n------------------------------------------------------------------");
  console.log(`Analytics tests: ${passed} passed, ${failed} failed${crashed ? " (crashed)" : ""}`);
  process.exit(failed === 0 && !crashed ? 0 : 1);
})();
