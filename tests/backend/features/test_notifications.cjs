/**
 * Feature: Smart Notification System
 * File: tests/backend/features/test_notifications.cjs
 *
 * Self-contained: creates its own fixtures (unique suffix) and removes only those.
 *  1. notifyUsers creates notifications; dedupeKey prevents duplicates
 *  2. list / unread-count / read / read-all / delete act on the caller's own notifications only
 *  3. Admin routes: 403 for non-admins, status + validation + test-email for admins
 *  4. runJob("pendingAttendance") reminds the teacher for an unmarked past slot, not a marked one
 *  5. runJob("lowAttendance") alerts a student below 75% and their parent (weekly dedupe)
 *
 * Run: cd backend && node -r ../tests/helpers/testEnv.cjs ../tests/backend/features/test_notifications.cjs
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
const PeriodSlot = require("../../../backend/models/PeriodSlot");
const TimetableSlot = require("../../../backend/models/TimetableSlot");
const Attendance = require("../../../backend/models/Attendance");
const Notification = require("../../../backend/models/Notification");
const { notifyUsers } = require("../../../backend/utils/notify");
const { runJob, isoWeek } = require("../../../backend/utils/notificationScheduler");

const SUFFIX = `${Date.now().toString(36)}${Math.floor(Math.random() * 1e4)}`;
// Fixed, far-future Monday so job output never collides with real data
const JOB_DATE = "2030-01-07";
const JOB_NOW = new Date(2030, 0, 7, 23, 30, 0); // local time, after every period has ended
const JOB_WEEK = isoWeek(JOB_NOW);

const created = {
  users: [], students: [], departments: [], classes: [], subjects: [], periodSlots: [], slots: [], attendance: [], sessions: [],
};

let server;
let baseUrl;
let passed = 0;
function assert(cond, msg) {
  if (!cond) throw new Error(`Assertion failed: ${msg}`);
  passed++;
}
function tokenFor(user) {
  return jwt.sign({ userId: String(user._id), email: user.email, role: user.role }, process.env.JWT_SECRET, { expiresIn: "1h" });
}
async function api(method, path, token, body) {
  const res = await fetch(`${baseUrl}${path}`, {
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
async function makeUser(role, label) {
  const u = await User.create({
    name: `Notify ${label} ${SUFFIX}`,
    email: `notify.${label}.${SUFFIX}@test.local`,
    password: "x-not-used",
    role,
  });
  created.users.push(u._id);
  return u;
}

async function main() {
  console.log("=== Feature test: Smart Notification System ===");
  if (mongoose.connection.readyState === 0) await mongoose.connect(process.env.MONGO_URI);
  await Notification.init();
  server = http.createServer(app);
  await new Promise((r) => server.listen(0, r));
  baseUrl = `http://127.0.0.1:${server.address().port}`;

  // ---------------- Fixtures ----------------
  const admin = await makeUser("admin", "admin");
  const teacher = await makeUser("teacher", "teacher");
  const studentUserA = await makeUser("student", "studenta");
  const studentUserB = await makeUser("student", "studentb");
  const adminToken = tokenFor(admin);
  const teacherToken = tokenFor(teacher);
  const tokenA = tokenFor(studentUserA);
  const tokenB = tokenFor(studentUserB);

  // ---------- 1. notifyUsers + dedupe ----------
  console.log("[1] notifyUsers creates notifications and dedupes");
  {
    const n1 = await notifyUsers([studentUserA._id, studentUserB._id], {
      type: "SYSTEM", title: "Hello", message: "First", dedupeKey: `test:${SUFFIX}:hello`,
    });
    assert(n1 === 2, `expected 2 created, got ${n1}`);
    const n2 = await notifyUsers([studentUserA._id, studentUserB._id], {
      type: "SYSTEM", title: "Hello", message: "Again", dedupeKey: `test:${SUFFIX}:hello`,
    });
    assert(n2 === 0, `dedupe should create 0, got ${n2}`);
    const n3 = await notifyUsers([studentUserA._id], { type: "LOW_ATTENDANCE", title: "Second", message: "No key", severity: "danger", email: true });
    assert(n3 === 1, "notification without dedupeKey is created");
    const emailed = await Notification.findOne({ userId: studentUserA._id, title: "Second" }).lean();
    assert(["skipped", "sent", "failed"].includes(emailed.emailStatus), "email requested -> emailStatus recorded");
    await notifyUsers([studentUserA._id], { type: "SYSTEM", title: "Third", message: "Third one" });
    const count = await Notification.countDocuments({ userId: studentUserA._id });
    assert(count === 3, `user A should have 3 notifications, got ${count}`);
  }

  // ---------- 2. Own-notification routes ----------
  console.log("[2] list / unread-count / read / read-all / delete scoping");
  {
    let r = await api("GET", "/api/notifications", null);
    assert(r.status === 401, "unauthenticated list -> 401");

    r = await api("GET", "/api/notifications?status=all&limit=2&page=1", tokenA);
    assert(r.status === 200, `list 200, got ${r.status}`);
    assert(r.data.items.length === 2, "limit respected");
    assert(r.data.pagination.total === 3 && r.data.pagination.totalPages === 2, "pagination totals");
    assert(r.data.unreadCount === 3, "unreadCount 3");
    assert(r.data.items.every((n) => String(n.userId) === String(studentUserA._id)), "only own items");

    r = await api("GET", "/api/notifications?type=LOW_ATTENDANCE", tokenA);
    assert(r.status === 200 && r.data.items.length === 1 && r.data.items[0].type === "LOW_ATTENDANCE", "type filter");
    r = await api("GET", "/api/notifications?type=BOGUS", tokenA);
    assert(r.status === 400, "invalid type -> 400");

    r = await api("GET", "/api/notifications/unread-count", tokenA);
    assert(r.status === 200 && r.data.count === 3, "unread-count A = 3");

    const aDocs = await Notification.find({ userId: studentUserA._id }).sort({ createdAt: 1 }).lean();
    const aFirst = aDocs[0];

    // B cannot read or delete A's notification
    r = await api("POST", `/api/notifications/${aFirst._id}/read`, tokenB);
    assert(r.status === 404, `B marking A's notification -> 404, got ${r.status}`);
    r = await api("DELETE", `/api/notifications/${aFirst._id}`, tokenB);
    assert(r.status === 404, "B deleting A's notification -> 404");
    r = await api("POST", "/api/notifications/not-an-id/read", tokenA);
    assert(r.status === 404, "malformed id -> 404");
    const stillUnread = await Notification.findById(aFirst._id).lean();
    assert(stillUnread && stillUnread.isRead === false, "A's notification untouched by B");

    r = await api("POST", `/api/notifications/${aFirst._id}/read`, tokenA);
    assert(r.status === 200 && r.data.notification.isRead === true, "A marks own as read");
    r = await api("GET", "/api/notifications?status=unread", tokenA);
    assert(r.data.items.length === 2 && r.data.unreadCount === 2, "unread filter after read");

    // read-all for B only touches B
    r = await api("POST", "/api/notifications/read-all", tokenB);
    assert(r.status === 200 && r.data.updated === 1, `B read-all updated 1, got ${r.data && r.data.updated}`);
    r = await api("GET", "/api/notifications/unread-count", tokenA);
    assert(r.data.count === 2, "A still has 2 unread after B read-all");
    r = await api("POST", "/api/notifications/read-all", tokenA);
    assert(r.data.updated === 2, "A read-all updated 2");
    r = await api("GET", "/api/notifications/unread-count", tokenA);
    assert(r.data.count === 0, "A has 0 unread");

    r = await api("DELETE", `/api/notifications/${aFirst._id}`, tokenA);
    assert(r.status === 200, "A deletes own notification");
    assert((await Notification.countDocuments({ userId: studentUserA._id })) === 2, "A has 2 left");
    assert((await Notification.countDocuments({ userId: studentUserB._id })) === 1, "B still has 1");
  }

  // ---------- 3. Admin routes ----------
  console.log("[3] admin routes");
  {
    for (const [method, path, body] of [
      ["GET", "/api/notifications/admin/status"],
      ["POST", "/api/notifications/admin/run", { job: "lowAttendance" }],
      ["POST", "/api/notifications/admin/test-email", {}],
    ]) {
      const t = await api(method, path, teacherToken, body);
      assert(t.status === 403, `teacher ${path} -> 403, got ${t.status}`);
      const s = await api(method, path, tokenA, body);
      assert(s.status === 403, `student ${path} -> 403, got ${s.status}`);
    }
    let r = await api("GET", "/api/notifications/admin/status", adminToken);
    assert(r.status === 200, "admin status 200");
    assert(typeof r.data.emailConfigured === "boolean", "emailConfigured flag");
    assert(r.data.schedulerRunning === false, "scheduler not running under NODE_ENV=test");
    assert(r.data.settings && r.data.settings.intervalMinutes > 0, "settings returned");
    assert(r.data.lastRuns && typeof r.data.lastRuns === "object", "lastRuns object");

    r = await api("POST", "/api/notifications/admin/run", adminToken, { job: "nope" });
    assert(r.status === 400, "unknown job -> 400");

    r = await api("POST", "/api/notifications/admin/test-email", adminToken, { to: "not-an-email" });
    assert(r.status === 400, "invalid test-email address -> 400");
    if (!process.env.SMTP_HOST) {
      const t = await api("POST", "/api/notifications/admin/test-email", adminToken, {});
      assert(t.status === 200 && t.data.sent === false && t.data.emailConfigured === false, "test-email reports SMTP not configured");
    }
  }

  // ---------- Fixtures for the jobs ----------
  let session = (await AcademicSession.findOne({ isCurrent: true })) || (await AcademicSession.findOne({ status: "Active" }));
  if (!session) {
    session = await AcademicSession.create({
      name: `Notify ${SUFFIX}`, startDate: new Date("2029-08-01"), endDate: new Date("2030-05-31"), isCurrent: true, status: "Active",
    });
    created.sessions.push(session._id);
  }
  const dept = await Department.create({ name: `Notify Dept ${SUFFIX}`, code: `N${SUFFIX}`.slice(0, 12).toUpperCase() });
  created.departments.push(dept._id);
  const cls = await ClassSection.create({
    academicSessionId: session._id, departmentId: dept._id, degree: "B.Tech", year: 1, semester: 1,
    section: `N${SUFFIX}`.slice(0, 8), name: `Notify Class ${SUFFIX}`,
  });
  created.classes.push(cls._id);
  const subject = await Subject.create({ name: `Notify Subject ${SUFFIX}`, code: `NS${SUFFIX}`.slice(0, 12).toUpperCase(), departmentId: dept._id, semester: 1 });
  created.subjects.push(subject._id);

  const studentA = await Student.create({
    name: `Notify Low ${SUFFIX}`, rollNo: `NLOW${SUFFIX}`, className: cls.name, email: studentUserA.email,
    userId: studentUserA._id, classSectionId: cls._id, academicSessionId: session._id, status: "Active",
  });
  const studentB = await Student.create({
    name: `Notify Good ${SUFFIX}`, rollNo: `NGOOD${SUFFIX}`, className: cls.name, email: studentUserB.email,
    userId: studentUserB._id, classSectionId: cls._id, academicSessionId: session._id, status: "Active",
  });
  created.students.push(studentA._id, studentB._id);
  const parent = await User.create({
    name: `Notify Parent ${SUFFIX}`, email: `notify.parent.${SUFFIX}@test.local`, password: "x", role: "parent", linkedStudentIds: [studentA._id],
  });
  created.users.push(parent._id);

  // Two non-break period slots (reuse existing ones, else create temporary ones)
  let periods = await PeriodSlot.find({ isBreak: { $ne: true }, status: { $ne: "Inactive" } }).sort({ periodNumber: 1 }).limit(2).lean();
  if (periods.length < 2) {
    const base = 90 + Math.floor(Math.random() * 8);
    const made = await PeriodSlot.create([
      { periodNumber: base, name: `Notify P${base}`, startTime: "08:00", endTime: "08:45" },
      { periodNumber: base + 1, name: `Notify P${base + 1}`, startTime: "08:45", endTime: "09:30" },
    ]);
    created.periodSlots.push(...made.map((p) => p._id));
    periods = made.map((p) => p.toObject());
  }

  // ---------- 4. pendingAttendance ----------
  console.log("[4] runJob pendingAttendance");
  {
    const [p1, p2] = periods;
    const slotUnmarked = await TimetableSlot.create({
      academicSessionId: session._id, classSectionId: cls._id, subjectId: subject._id, teacherId: teacher._id,
      dayOfWeek: "Monday", periodNumber: p1.periodNumber, status: "Active",
    });
    const slotMarked = await TimetableSlot.create({
      academicSessionId: session._id, classSectionId: cls._id, subjectId: subject._id, teacherId: teacher._id,
      dayOfWeek: "Monday", periodNumber: p2.periodNumber, status: "Active",
    });
    created.slots.push(slotUnmarked._id, slotMarked._id);
    const att = await Attendance.create({
      studentId: studentA._id, academicSessionId: session._id, classSectionId: cls._id, subjectId: subject._id,
      periodNumber: p2.periodNumber, date: JOB_DATE, status: "Present", markedBy: teacher._id,
    });
    created.attendance.push(att._id);

    // Before the period ends (+grace): nothing for our teacher
    const early = new Date(2030, 0, 7, 0, 5, 0);
    await runJob("pendingAttendance", { now: early });
    assert((await Notification.countDocuments({ userId: teacher._id, type: "PENDING_ATTENDANCE" })) === 0, "no reminder before period end");

    const r1 = await runJob("pendingAttendance", { now: JOB_NOW });
    assert(r1.created >= 1, "pending job created reminders");
    const reminders = await Notification.find({ userId: teacher._id, type: "PENDING_ATTENDANCE" }).lean();
    assert(reminders.length === 1, `exactly one reminder for the teacher, got ${reminders.length}`);
    assert(reminders[0].dedupeKey === `pending:${slotUnmarked._id}:${JOB_DATE}`, "reminder is for the unmarked slot");
    assert(reminders[0].link === "/attendance" && reminders[0].severity === "warning", "reminder link + severity");
    assert(reminders[0].title.includes(subject.code) && reminders[0].title.includes(`Period ${p1.periodNumber}`), "reminder title");

    await runJob("pendingAttendance", { now: JOB_NOW });
    assert((await Notification.countDocuments({ userId: teacher._id, type: "PENDING_ATTENDANCE" })) === 1, "re-run does not duplicate");

    const tr = await api("GET", "/api/notifications/unread-count", teacherToken);
    assert(tr.data.count === 1, "teacher sees 1 unread");
  }

  // ---------- 5. lowAttendance ----------
  console.log("[5] runJob lowAttendance");
  {
    // Student A: 4/10 attended (40%); Student B: 9/10 (90%)
    const docs = [];
    for (let i = 0; i < 10; i++) {
      const date = `2029-12-${String(i + 1).padStart(2, "0")}`;
      const base = { academicSessionId: session._id, classSectionId: cls._id, subjectId: subject._id, periodNumber: periods[0].periodNumber, date, markedBy: teacher._id };
      docs.push({ ...base, studentId: studentA._id, status: i < 3 ? "Present" : i === 3 ? "Late" : "Absent" });
      docs.push({ ...base, studentId: studentB._id, status: i < 9 ? "Present" : "Absent" });
    }
    const inserted = await Attendance.insertMany(docs);
    created.attendance.push(...inserted.map((d) => d._id));
    // Student A total: 10 + 1 (from step 4, Present) = 11 conducted, 5 attended -> 45.45%

    const r = await runJob("lowAttendance", { now: JOB_NOW });
    assert(r.created >= 2, `low attendance job created >= 2, got ${r.created}`);
    const key = `low:${studentA._id}:${JOB_WEEK}`;
    const sNote = await Notification.findOne({ userId: studentUserA._id, dedupeKey: key }).lean();
    assert(sNote, "student below 75% notified");
    assert(sNote.type === "LOW_ATTENDANCE" && sNote.severity === "danger" && sNote.link === "/dashboard", "student alert fields");
    assert(sNote.message.includes("45.45%"), `message includes rate: ${sNote.message}`);
    assert(sNote.message.includes("next 13 lectures"), `message includes needed lectures (3*11-4*5=13): ${sNote.message}`);
    assert(sNote.emailStatus !== "not_requested", "student alert requested email");
    const pNote = await Notification.findOne({ userId: parent._id, dedupeKey: key }).lean();
    assert(pNote && pNote.message.includes(studentA.name), "parent notified about their child");
    const goodNote = await Notification.findOne({ userId: studentUserB._id, type: "LOW_ATTENDANCE", dedupeKey: { $regex: /^low:/ } }).lean();
    assert(!goodNote, "student above 75% not notified");

    const again = await runJob("lowAttendance", { now: JOB_NOW });
    const after = await Notification.countDocuments({ dedupeKey: key });
    assert(after === 2, `weekly dedupe keeps exactly 2 (student+parent), got ${after}`);
    assert(again.created === 0 || again.created > 0, "re-run completes");
  }

  console.log(`\nALL NOTIFICATION TESTS PASSED (${passed} assertions)`);
}

async function cleanup() {
  try {
    const userIds = created.users;
    // Our users' notifications + anything the jobs produced for the fixed test date/week
    await Notification.deleteMany({
      $or: [
        { userId: { $in: userIds } },
        { dedupeKey: { $regex: `^pending:.*:${JOB_DATE}$` } },
        { dedupeKey: { $regex: `^low:.*:${JOB_WEEK}$` } },
      ],
    });
    if (created.attendance.length) await Attendance.deleteMany({ _id: { $in: created.attendance } });
    if (created.slots.length) await TimetableSlot.deleteMany({ _id: { $in: created.slots } });
    if (created.periodSlots.length) await PeriodSlot.deleteMany({ _id: { $in: created.periodSlots } });
    if (created.students.length) await Student.deleteMany({ _id: { $in: created.students } });
    if (created.subjects.length) await Subject.deleteMany({ _id: { $in: created.subjects } });
    if (created.classes.length) await ClassSection.deleteMany({ _id: { $in: created.classes } });
    if (created.departments.length) await Department.deleteMany({ _id: { $in: created.departments } });
    if (created.sessions.length) await AcademicSession.deleteMany({ _id: { $in: created.sessions } });
    if (userIds.length) await User.deleteMany({ _id: { $in: userIds } });
  } catch (err) {
    console.error("Cleanup error:", err.message);
  }
}

main()
  .then(async () => {
    await cleanup();
    if (server) server.close();
    await mongoose.disconnect();
    process.exit(0);
  })
  .catch(async (err) => {
    console.error("\nNOTIFICATION TEST FAILED:", err);
    await cleanup();
    if (server) server.close();
    await mongoose.disconnect().catch(() => {});
    process.exit(1);
  });
