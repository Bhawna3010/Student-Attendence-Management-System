/**
 * Feature: Leave Management
 *
 * Scenarios:
 *  1. Student submits a leave for themselves; validation errors are rejected.
 *  2. Overlapping Pending/Approved leave is rejected (409).
 *  3. Teacher not assigned to the student's class gets 403 on decision.
 *  4. Assigned teacher approves -> non-legacy Absent records in range become
 *     Excused with remarks, linkedAttendanceCount is correct, others untouched.
 *  5. Period roster shows onLeave / leave for covered students only.
 *  6. Cancel works only for the requester and only while Pending.
 *  7. Parent can submit only for a linked child; role-scoped listing & stats.
 *  8. Notifications are created for reviewers (submit) and student/parent (decision).
 *
 * Self-contained: creates its own fixtures with a unique suffix and removes
 * only what it created (never AuditLog / AuditMetadata).
 */
require("../../helpers/testEnv.cjs");

const http = require("http");
const mongoose = require("mongoose");
const jwt = require("jsonwebtoken");

const app = require("../../../backend/server");
const User = require("../../../backend/models/User");
const Student = require("../../../backend/models/Student");
const AcademicSession = require("../../../backend/models/AcademicSession");
const Department = require("../../../backend/models/Department");
const ClassSection = require("../../../backend/models/ClassSection");
const Subject = require("../../../backend/models/Subject");
const TeacherAssignment = require("../../../backend/models/TeacherAssignment");
const Attendance = require("../../../backend/models/Attendance");
const LeaveRequest = require("../../../backend/models/LeaveRequest");
const Notification = require("../../../backend/models/Notification");

let server;
let baseUrl;
let assertions = 0;

function assert(cond, msg) {
  if (!cond) throw new Error(`Assertion Failed: ${msg}`);
  assertions++;
}

function ymd(offsetDays = 0) {
  const d = new Date();
  d.setDate(d.getDate() + offsetDays);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

function tokenFor(user) {
  return jwt.sign(
    { userId: user._id.toString(), email: user.email, role: user.role },
    process.env.JWT_SECRET,
    { expiresIn: "1h" }
  );
}

async function api(method, path, token, body) {
  const res = await fetch(`${baseUrl}${path}`, {
    method,
    headers: {
      "Content-Type": "application/json",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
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

const created = {
  users: [],
  students: [],
  attendance: [],
  assignments: [],
  subjects: [],
  classes: [],
  sessions: [],
  departments: [],
};

async function run() {
  console.log("==================================================================");
  console.log("FEATURE TEST: LEAVE MANAGEMENT");
  console.log("==================================================================\n");

  if (mongoose.connection.readyState === 0) await mongoose.connect(process.env.MONGO_URI);
  await LeaveRequest.createCollection().catch(() => {});
  await Notification.createCollection().catch(() => {});
  await Notification.syncIndexes().catch(() => {});

  server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, resolve));
  baseUrl = `http://127.0.0.1:${server.address().port}`;

  const sfx = `${Date.now()}${Math.floor(Math.random() * 1000)}`;

  try {
    // ------------------------------------------------------------------
    // Fixtures
    // ------------------------------------------------------------------
    console.log("[0] Creating fixtures...");
    const dept = await Department.create({ name: `Leave Test Dept ${sfx}`, code: `LV${sfx}` });
    created.departments.push(dept._id);
    const session = await AcademicSession.create({
      name: `LV-${sfx}`, startDate: new Date("2026-01-01"), endDate: new Date("2027-12-31"), isCurrent: false, status: "Active",
    });
    created.sessions.push(session._id);
    const cls = await ClassSection.create({
      academicSessionId: session._id, departmentId: dept._id, degree: "B.Tech", year: 2, semester: 3, section: "Z", name: `Leave Test Class ${sfx}`,
    });
    created.classes.push(cls._id);
    const subject = await Subject.create({ name: `Leave Test Subject ${sfx}`, code: `LVS${sfx}`, departmentId: dept._id, semester: 3 });
    created.subjects.push(subject._id);

    const hash = "$2a$10$abcdefghijklmnopqrstuuJ3h2K3o4p5q6r7s8t9u0v1w2x3y4z5A"; // never used for login here
    const teacherA = await User.create({ name: `Teacher A ${sfx}`, email: `lv-ta-${sfx}@test.local`, password: hash, role: "teacher" });
    const teacherB = await User.create({ name: `Teacher B ${sfx}`, email: `lv-tb-${sfx}@test.local`, password: hash, role: "teacher" });
    const stUser1 = await User.create({ name: `Leave Student 1 ${sfx}`, email: `lv-s1-${sfx}@test.local`, password: hash, role: "student" });
    const stUser2 = await User.create({ name: `Leave Student 2 ${sfx}`, email: `lv-s2-${sfx}@test.local`, password: hash, role: "student" });
    created.users.push(teacherA._id, teacherB._id, stUser1._id, stUser2._id);

    const ta = await TeacherAssignment.create({
      teacherId: teacherA._id, classSectionId: cls._id, subjectId: subject._id, academicSessionId: session._id, status: "Active",
    });
    created.assignments.push(ta._id);

    const s1 = await Student.create({
      name: `Leave Student 1 ${sfx}`, rollNo: `LV1-${sfx}`, className: cls.name, email: stUser1.email,
      userId: stUser1._id, classSectionId: cls._id, academicSessionId: session._id, semester: 3, section: "Z",
    });
    const s2 = await Student.create({
      name: `Leave Student 2 ${sfx}`, rollNo: `LV2-${sfx}`, className: cls.name, email: stUser2.email,
      userId: stUser2._id, classSectionId: cls._id, academicSessionId: session._id, semester: 3, section: "Z",
    });
    created.students.push(s1._id, s2._id);

    const parent = await User.create({
      name: `Leave Parent ${sfx}`, email: `lv-p-${sfx}@test.local`, password: hash, role: "parent", linkedStudentIds: [s1._id],
    });
    created.users.push(parent._id);

    // Attendance for s1 around the leave window [today-3, today-1]
    const base = { academicSessionId: session._id, classSectionId: cls._id, subjectId: subject._id, markedBy: teacherA._id };
    const att = await Attendance.create([
      { ...base, studentId: s1._id, date: ymd(-3), periodNumber: 1, status: "Absent" }, // -> Excused
      { ...base, studentId: s1._id, date: ymd(-2), periodNumber: 1, status: "Absent" }, // -> Excused
      { ...base, studentId: s1._id, date: ymd(-2), periodNumber: 2, status: "Present" }, // untouched
      { ...base, studentId: s1._id, date: ymd(-5), periodNumber: 1, status: "Absent" }, // outside range
      { ...base, studentId: s2._id, date: ymd(-2), periodNumber: 1, status: "Absent" }, // other student
      { studentId: s1._id, date: ymd(-1), status: "Absent", isLegacy: true }, // legacy: untouched
    ]);
    att.forEach((a) => created.attendance.push(a._id));
    const [absent1, absent2, present1, outside1, other1, legacy1] = att;

    const tA = tokenFor(teacherA);
    const tB = tokenFor(teacherB);
    const tS1 = tokenFor(stUser1);
    const tS2 = tokenFor(stUser2);
    const tP = tokenFor(parent);

    // ------------------------------------------------------------------
    console.log("[1] Student submits a leave + validation...");
    let r = await api("POST", "/api/leaves", tS1, { fromDate: ymd(-3), toDate: ymd(-1), type: "Medical", reason: "High fever" });
    assert(r.status === 201, `submit expected 201, got ${r.status} ${JSON.stringify(r.data)}`);
    const leave1 = r.data.leave;
    assert(leave1.status === "Pending", "new leave is Pending");
    assert(leave1.requesterRole === "student", "requesterRole student");
    assert(String(leave1.studentId._id) === String(s1._id), "leave is for own student record");
    assert(leave1.days === 3, `days should be 3, got ${leave1.days}`);

    const bad = [
      [{ fromDate: ymd(2), toDate: ymd(1), type: "Medical", reason: "x" }, "from > to"],
      [{ fromDate: ymd(1), toDate: ymd(31), type: "Medical", reason: "x" }, "> 30 days"],
      [{ fromDate: ymd(-10), toDate: ymd(-9), type: "Medical", reason: "x" }, "too far in past"],
      [{ fromDate: ymd(20), toDate: ymd(20), type: "Holiday", reason: "x" }, "bad type"],
      [{ fromDate: ymd(20), toDate: ymd(20), type: "Other", reason: "   " }, "empty reason"],
      [{ fromDate: ymd(20), toDate: ymd(20), type: "Other", reason: "a".repeat(501) }, "reason too long"],
      [{ fromDate: "2026-02-31", toDate: "2026-03-01", type: "Other", reason: "x" }, "impossible date"],
    ];
    for (const [body, label] of bad) {
      r = await api("POST", "/api/leaves", tS1, body);
      assert(r.status === 400, `${label}: expected 400, got ${r.status}`);
    }
    r = await api("POST", "/api/leaves", tA, { fromDate: ymd(20), toDate: ymd(20), type: "Other", reason: "x" });
    assert(r.status === 403, `teacher cannot submit leave, got ${r.status}`);

    // ------------------------------------------------------------------
    console.log("[2] Overlap is rejected...");
    r = await api("POST", "/api/leaves", tS1, { fromDate: ymd(-1), toDate: ymd(1), type: "Personal", reason: "Overlap" });
    assert(r.status === 409, `overlap expected 409, got ${r.status}`);

    // ------------------------------------------------------------------
    console.log("[3] Unassigned teacher cannot decide...");
    r = await api("PUT", `/api/leaves/${leave1._id}/decision`, tB, { decision: "Approved" });
    assert(r.status === 403, `unassigned teacher expected 403, got ${r.status}`);
    r = await api("PUT", `/api/leaves/${leave1._id}/decision`, tS1, { decision: "Approved" });
    assert(r.status === 403, `student decision expected 403, got ${r.status}`);
    r = await api("PUT", `/api/leaves/${leave1._id}/decision`, tA, { decision: "Maybe" });
    assert(r.status === 400, `invalid decision expected 400, got ${r.status}`);
    r = await api("PUT", `/api/leaves/not-an-id/decision`, tA, { decision: "Approved" });
    assert(r.status === 400, `invalid id expected 400, got ${r.status}`);

    // Unassigned teacher sees none of these leaves
    r = await api("GET", `/api/leaves?studentId=${s1._id}`, tB);
    assert(r.status === 200 && r.data.leaves.length === 0, "unassigned teacher list is empty");

    // ------------------------------------------------------------------
    console.log("[4] Assigned teacher approves -> attendance linked...");
    r = await api("PUT", `/api/leaves/${leave1._id}/decision`, tA, { decision: "Approved", comment: "Get well soon" });
    assert(r.status === 200, `approve expected 200, got ${r.status} ${JSON.stringify(r.data)}`);
    assert(r.data.linkedAttendanceCount === 2, `linkedAttendanceCount should be 2, got ${r.data.linkedAttendanceCount}`);
    assert(r.data.leave.status === "Approved", "leave status Approved");
    assert(r.data.leave.reviewComment === "Get well soon", "review comment stored");
    assert(r.data.leave.reviewedBy && r.data.leave.reviewedBy.name === teacherA.name, "reviewer populated");

    const stored = await LeaveRequest.findById(leave1._id);
    assert(stored.linkedAttendanceCount === 2, "linkedAttendanceCount persisted");
    for (const a of [absent1, absent2]) {
      const fresh = await Attendance.findById(a._id);
      assert(fresh.status === "Excused", `absence ${a.date} should be Excused, got ${fresh.status}`);
      assert(fresh.remarks === "Approved leave (Medical)", `remarks set, got "${fresh.remarks}"`);
    }
    assert((await Attendance.findById(present1._id)).status === "Present", "Present record untouched");
    assert((await Attendance.findById(outside1._id)).status === "Absent", "Absent outside range untouched");
    assert((await Attendance.findById(other1._id)).status === "Absent", "other student's absence untouched");
    assert((await Attendance.findById(legacy1._id)).status === "Absent", "legacy record untouched");

    r = await api("PUT", `/api/leaves/${leave1._id}/decision`, tA, { decision: "Rejected" });
    assert(r.status === 409, `second decision expected 409, got ${r.status}`);
    r = await api("PUT", `/api/leaves/${leave1._id}/cancel`, tS1);
    assert(r.status === 409, `cancel approved expected 409, got ${r.status}`);

    // ------------------------------------------------------------------
    console.log("[5] Roster shows onLeave...");
    r = await api(
      "GET",
      `/api/attendance/period?classSectionId=${cls._id}&subjectId=${subject._id}&date=${ymd(-2)}&periodNumber=1`,
      tA
    );
    assert(r.status === 200, `roster expected 200, got ${r.status}`);
    const e1 = r.data.roster.find((x) => String(x.studentId) === String(s1._id));
    const e2 = r.data.roster.find((x) => String(x.studentId) === String(s2._id));
    assert(e1 && e1.onLeave === true, "s1 is on leave in roster");
    assert(e1.leave && e1.leave.type === "Medical" && e1.leave.fromDate === ymd(-3) && e1.leave.toDate === ymd(-1), "leave details in roster");
    assert(e1.status === "Excused" && e1.isMarked === true, "existing roster fields unchanged");
    assert(e2 && e2.onLeave === false && e2.leave === undefined, "s2 not on leave");
    r = await api(
      "GET",
      `/api/attendance/period?classSectionId=${cls._id}&subjectId=${subject._id}&date=${ymd(-5)}&periodNumber=1`,
      tA
    );
    assert(r.data.roster.every((x) => x.onLeave === false), "no one on leave outside the range");

    // ------------------------------------------------------------------
    console.log("[6] Cancel only by requester while Pending...");
    r = await api("POST", "/api/leaves", tS1, { fromDate: ymd(5), toDate: ymd(6), type: "Personal", reason: "Family function" });
    assert(r.status === 201, `second submit expected 201, got ${r.status}`);
    const leave2 = r.data.leave;
    r = await api("PUT", `/api/leaves/${leave2._id}/cancel`, tP);
    assert(r.status === 403, `parent cancel of student's request expected 403, got ${r.status}`);
    r = await api("PUT", `/api/leaves/${leave2._id}/cancel`, tS2);
    assert(r.status === 403, `other student cancel expected 403, got ${r.status}`);
    r = await api("PUT", `/api/leaves/${leave2._id}/cancel`, tS1);
    assert(r.status === 200 && r.data.leave.status === "Cancelled", `cancel expected 200/Cancelled, got ${r.status}`);
    r = await api("PUT", `/api/leaves/${leave2._id}/cancel`, tS1);
    assert(r.status === 409, `cancel twice expected 409, got ${r.status}`);
    // A cancelled leave no longer blocks the same dates
    r = await api("POST", "/api/leaves", tS1, { fromDate: ymd(5), toDate: ymd(5), type: "Personal", reason: "Rebooked" });
    assert(r.status === 201, `submit after cancel expected 201, got ${r.status}`);
    const leave3 = r.data.leave;

    // ------------------------------------------------------------------
    console.log("[7] Parent submits for linked child only; scoped lists...");
    r = await api("POST", "/api/leaves", tP, { studentId: s2._id, fromDate: ymd(10), toDate: ymd(10), type: "Family", reason: "x" });
    assert(r.status === 403, `parent for unlinked child expected 403, got ${r.status}`);
    r = await api("POST", "/api/leaves", tP, { fromDate: ymd(10), toDate: ymd(10), type: "Family", reason: "x" });
    assert(r.status === 400, `parent without studentId expected 400, got ${r.status}`);
    r = await api("POST", "/api/leaves", tP, { studentId: s1._id, fromDate: ymd(10), toDate: ymd(11), type: "Family", reason: "Grandparent visit" });
    assert(r.status === 201, `parent submit expected 201, got ${r.status} ${JSON.stringify(r.data)}`);
    const leave4 = r.data.leave;
    assert(leave4.requesterRole === "parent" && String(leave4.requestedBy._id) === String(parent._id), "requested by parent");

    r = await api("GET", "/api/leaves", tS1);
    assert(r.status === 200, "student list ok");
    assert(r.data.leaves.length === 4 && r.data.leaves.every((l) => String(l.studentId._id) === String(s1._id)), `student sees own 4 leaves, got ${r.data.leaves.length}`);
    r = await api("GET", "/api/leaves", tS2);
    assert(r.data.leaves.length === 0, "other student sees none");
    r = await api("GET", "/api/leaves", tP);
    assert(r.data.leaves.length === 4, `parent sees linked child's 4 leaves, got ${r.data.leaves.length}`);
    r = await api("GET", `/api/leaves?studentId=${s1._id}&status=Pending`, tA);
    assert(r.data.leaves.length === 2, `teacher sees 2 pending, got ${r.data.leaves.length}`);
    assert(r.data.leaves[0].studentId.classSectionId.name === cls.name, "class populated");
    r = await api("GET", `/api/leaves?studentId=${s1._id}&from=${ymd(9)}&to=${ymd(12)}`, tA);
    assert(r.data.leaves.length === 1 && r.data.leaves[0]._id === leave4._id, "date range filter");
    r = await api("GET", "/api/leaves/stats", tA);
    assert(r.status === 200 && r.data.pending >= 2 && r.data.canReview === true, "teacher stats pending");
    r = await api("GET", "/api/leaves/stats", tB);
    assert(r.status === 200 && r.data.pending === 0, "unassigned teacher stats 0");

    console.log("[7b] Reject keeps attendance unchanged...");
    r = await api("PUT", `/api/leaves/${leave4._id}/decision`, tA, { decision: "Rejected", comment: "Exams that week" });
    assert(r.status === 200 && r.data.leave.status === "Rejected" && r.data.linkedAttendanceCount === 0, "rejected");
    r = await api("PUT", `/api/leaves/${leave3._id}/cancel`, tS1);
    assert(r.status === 200, "cleanup cancel of leave3");

    // ------------------------------------------------------------------
    console.log("[8] Notifications...");
    const submitted = await Notification.countDocuments({ userId: teacherA._id, type: "LEAVE_SUBMITTED" });
    assert(submitted >= 3, `assigned teacher got LEAVE_SUBMITTED notifications (${submitted})`);
    const notB = await Notification.countDocuments({ userId: teacherB._id });
    assert(notB === 0, "unassigned teacher got no notifications");
    const decStudent = await Notification.findOne({ userId: stUser1._id, type: "LEAVE_DECISION", dedupeKey: `leave:${leave1._id}:decision` });
    const decParent = await Notification.findOne({ userId: parent._id, type: "LEAVE_DECISION", dedupeKey: `leave:${leave1._id}:decision` });
    assert(decStudent && decParent, "decision notified to student and parent");
    assert(decStudent.link === "/leaves", "decision link /leaves");

    console.log("\n==================================================================");
    console.log(`ALL LEAVE MANAGEMENT SCENARIOS PASSED (${assertions} assertions)`);
    console.log("==================================================================\n");
  } finally {
    console.log("Cleaning up leave test fixtures...");
    try {
      await LeaveRequest.deleteMany({ studentId: { $in: created.students } });
      await Notification.deleteMany({ userId: { $in: created.users } });
      await Attendance.deleteMany({ $or: [{ _id: { $in: created.attendance } }, { studentId: { $in: created.students } }] });
      await Student.deleteMany({ _id: { $in: created.students } });
      await TeacherAssignment.deleteMany({ _id: { $in: created.assignments } });
      await User.deleteMany({ _id: { $in: created.users } });
      await Subject.deleteMany({ _id: { $in: created.subjects } });
      await ClassSection.deleteMany({ _id: { $in: created.classes } });
      await AcademicSession.deleteMany({ _id: { $in: created.sessions } });
      await Department.deleteMany({ _id: { $in: created.departments } });
    } catch (e) {
      console.error("Cleanup error:", e);
    }
    if (server) server.close();
    if (mongoose.connection.readyState !== 0) await mongoose.disconnect();
  }
}

run()
  .then(() => process.exit(0))
  .catch((err) => {
    console.error("\nLEAVE MANAGEMENT TEST FAILED:", err);
    process.exit(1);
  });
