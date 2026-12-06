/**
 * Feature: Parent Portal
 *
 * Scenarios:
 *  1. Admin creates a parent account (validation, duplicate email, unknown student).
 *  2. Non-admins (teacher, student, parent) cannot manage parent accounts.
 *  3. The new parent can log in through POST /api/auth/login.
 *  4. Parent sees only linked children; any other child -> 403 on every endpoint.
 *  5. Summary / calendar numbers follow the attendance rules.
 *  6. Monthly CSV has the correct header rows, totals and data rows (formula-safe).
 *  7. Relinking via PUT changes access; DELETE only removes parent accounts.
 *  8. Saving an Absent via POST /api/attendance/period/save-bulk creates an
 *     ABSENCE_ALERT notification for the linked parent (and none for others).
 *
 * Self-contained: creates its own fixtures with a unique suffix and removes
 * only what it created (never AuditLog / AuditMetadata).
 */
require("../../helpers/testEnv.cjs");

const http = require("http");
const mongoose = require("mongoose");
const jwt = require("jsonwebtoken");
const bcrypt = require("bcryptjs");

const app = require("../../../backend/server");
const User = require("../../../backend/models/User");
const Student = require("../../../backend/models/Student");
const AcademicSession = require("../../../backend/models/AcademicSession");
const Department = require("../../../backend/models/Department");
const ClassSection = require("../../../backend/models/ClassSection");
const Subject = require("../../../backend/models/Subject");
const PeriodSlot = require("../../../backend/models/PeriodSlot");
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
  const text = await res.text();
  let data = null;
  try {
    data = JSON.parse(text);
  } catch {
    data = null;
  }
  return { status: res.status, data, text, headers: res.headers };
}

/** Minimal RFC 4180 line parser (handles quoted cells). */
function parseCsv(text) {
  const rows = [];
  let row = [];
  let cell = "";
  let quoted = false;
  const src = text.replace(/^﻿/, "");
  for (let i = 0; i < src.length; i++) {
    const c = src[i];
    if (quoted) {
      if (c === '"' && src[i + 1] === '"') {
        cell += '"';
        i++;
      } else if (c === '"') quoted = false;
      else cell += c;
    } else if (c === '"') quoted = true;
    else if (c === ",") {
      row.push(cell);
      cell = "";
    } else if (c === "\r" && src[i + 1] === "\n") {
      row.push(cell);
      rows.push(row);
      row = [];
      cell = "";
      i++;
    } else cell += c;
  }
  if (cell || row.length) {
    row.push(cell);
    rows.push(row);
  }
  return rows;
}

const created = {
  users: [],
  students: [],
  assignments: [],
  subjects: [],
  classes: [],
  sessions: [],
  departments: [],
  periodSlots: [],
};

async function run() {
  console.log("==================================================================");
  console.log("FEATURE TEST: PARENT PORTAL");
  console.log("==================================================================\n");

  if (mongoose.connection.readyState === 0) await mongoose.connect(process.env.MONGO_URI);
  await LeaveRequest.createCollection().catch(() => {});
  await Notification.createCollection().catch(() => {});
  await Notification.syncIndexes().catch(() => {});

  server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, resolve));
  baseUrl = `http://127.0.0.1:${server.address().port}`;

  const sfx = `${Date.now()}${Math.floor(Math.random() * 1000)}`;
  const parentEmail = `pp-parent-${sfx}@test.local`;
  const parentPassword = "Parent@123";

  try {
    // ------------------------------------------------------------------
    // Fixtures
    // ------------------------------------------------------------------
    console.log("[0] Creating fixtures...");
    const dept = await Department.create({ name: `Parent Test Dept ${sfx}`, code: `PP${sfx}` });
    created.departments.push(dept._id);
    const session = await AcademicSession.create({
      name: `PP-${sfx}`, startDate: new Date("2026-01-01"), endDate: new Date("2027-12-31"), isCurrent: false, status: "Active",
    });
    created.sessions.push(session._id);
    const cls = await ClassSection.create({
      academicSessionId: session._id, departmentId: dept._id, degree: "B.Tech", year: 2, semester: 3, section: "Y", name: `Parent Test Class ${sfx}`,
    });
    created.classes.push(cls._id);
    const subject = await Subject.create({ name: `Parent Test Subject ${sfx}`, code: `PPS${sfx}`, departmentId: dept._id, semester: 3 });
    created.subjects.push(subject._id);

    // save-bulk requires an Active institutional period slot
    let slot = await PeriodSlot.findOne({ status: "Active", isBreak: { $ne: true } }).sort({ periodNumber: 1 });
    if (!slot) {
      slot = await PeriodSlot.create({ periodNumber: 900 + Math.floor(Math.random() * 99), name: `PP ${sfx}`, startTime: "08:00", endTime: "08:45" });
      created.periodSlots.push(slot._id);
    }
    const period = slot.periodNumber;

    const hash = await bcrypt.hash("Unused@123", 4);
    const admin = await User.create({ name: `PP Admin ${sfx}`, email: `pp-admin-${sfx}@test.local`, password: hash, role: "admin" });
    const teacher = await User.create({ name: `PP Teacher ${sfx}`, email: `pp-teacher-${sfx}@test.local`, password: hash, role: "teacher" });
    const stUserA = await User.create({ name: `PP Child A ${sfx}`, email: `pp-a-${sfx}@test.local`, password: hash, role: "student" });
    const stUserB = await User.create({ name: `PP Child B ${sfx}`, email: `pp-b-${sfx}@test.local`, password: hash, role: "student" });
    created.users.push(admin._id, teacher._id, stUserA._id, stUserB._id);

    const ta = await TeacherAssignment.create({
      teacherId: teacher._id, classSectionId: cls._id, subjectId: subject._id, academicSessionId: session._id, status: "Active",
    });
    created.assignments.push(ta._id);

    const childA = await Student.create({
      name: `PP Child A ${sfx}`, rollNo: `PPA-${sfx}`, className: cls.name, email: stUserA.email,
      userId: stUserA._id, classSectionId: cls._id, academicSessionId: session._id, semester: 3, section: "Y",
    });
    const childB = await Student.create({
      name: `PP Child B ${sfx}`, rollNo: `PPB-${sfx}`, className: cls.name, email: stUserB.email,
      userId: stUserB._id, classSectionId: cls._id, academicSessionId: session._id, semester: 3, section: "Y",
    });
    created.students.push(childA._id, childB._id);

    // November 2026 for child A: P, A, L, E (+ legacy and an October record that must be excluded)
    const base = { studentId: childA._id, academicSessionId: session._id, classSectionId: cls._id, subjectId: subject._id, markedBy: teacher._id };
    await Attendance.create([
      { ...base, date: "2026-11-02", periodNumber: 1, status: "Present" },
      { ...base, date: "2026-11-03", periodNumber: 1, status: "Absent", remarks: "=HYPERLINK(\"x\"), sick" },
      { ...base, date: "2026-11-04", periodNumber: 2, status: "Late", remarks: "Arrived late" },
      { ...base, date: "2026-11-05", periodNumber: 3, status: "Excused" },
      { ...base, date: "2026-10-30", periodNumber: 1, status: "Present" },
      { studentId: childA._id, date: "2026-11-06", status: "Absent", isLegacy: true },
    ]);
    // Approved leave covering 2026-11-20 (a day with no classes) for calendar
    await LeaveRequest.create({
      studentId: childA._id, requestedBy: stUserA._id, requesterRole: "student", fromDate: "2026-11-20", toDate: "2026-11-20",
      type: "Medical", reason: "Checkup", status: "Approved",
    });

    const tAdmin = tokenFor(admin);
    const tTeacher = tokenFor(teacher);
    const tStudent = tokenFor(stUserA);

    // ------------------------------------------------------------------
    console.log("[1] Admin creates parent account...");
    let r = await api("POST", "/api/parent/accounts", tAdmin, { name: "", email: parentEmail, password: parentPassword, studentIds: [] });
    assert(r.status === 400, `missing name expected 400, got ${r.status}`);
    r = await api("POST", "/api/parent/accounts", tAdmin, { name: "P", email: parentEmail, password: "123", studentIds: [] });
    assert(r.status === 400, `short password expected 400, got ${r.status}`);
    r = await api("POST", "/api/parent/accounts", tAdmin, {
      name: "P", email: parentEmail, password: parentPassword, studentIds: [new mongoose.Types.ObjectId().toString()],
    });
    assert(r.status === 400, `unknown student expected 400, got ${r.status}`);
    r = await api("POST", "/api/parent/accounts", tAdmin, {
      name: `PP Parent ${sfx}`, email: parentEmail.toUpperCase(), password: parentPassword, phone: "+91 90000 00000", studentIds: [String(childA._id)],
    });
    assert(r.status === 201, `create parent expected 201, got ${r.status} ${r.text}`);
    const parentId = r.data.parent._id;
    created.users.push(parentId);
    assert(r.data.parent.email === parentEmail, "email lowercased");
    assert(r.data.parent.children.length === 1 && r.data.parent.children[0].rollNo === childA.rollNo, "linked child returned");
    const dbParent = await User.findById(parentId);
    assert(dbParent.role === "parent" && dbParent.password !== parentPassword, "stored as parent with hashed password");

    r = await api("POST", "/api/parent/accounts", tAdmin, { name: "Dup", email: parentEmail, password: parentPassword, studentIds: [] });
    assert(r.status === 409, `duplicate email expected 409, got ${r.status}`);

    // ------------------------------------------------------------------
    console.log("[2] Non-admins cannot manage parents...");
    for (const [tok, label] of [[tTeacher, "teacher"], [tStudent, "student"]]) {
      r = await api("POST", "/api/parent/accounts", tok, { name: "X", email: `x-${sfx}@test.local`, password: "secret1", studentIds: [] });
      assert(r.status === 403, `${label} create expected 403, got ${r.status}`);
      r = await api("GET", "/api/parent/accounts", tok);
      assert(r.status === 403, `${label} list expected 403, got ${r.status}`);
    }
    assert(!(await User.exists({ email: `x-${sfx}@test.local` })), "no account created by non-admin");

    // ------------------------------------------------------------------
    console.log("[3] Parent logs in...");
    r = await api("POST", "/api/auth/login", null, { email: parentEmail, password: parentPassword });
    assert(r.status === 200 && r.data.token, `parent login expected 200, got ${r.status}`);
    assert(r.data.user.role === "parent", "login role parent");
    const tParent = r.data.token;

    r = await api("POST", "/api/parent/accounts", tParent, { name: "X", email: `x-${sfx}@test.local`, password: "secret1", studentIds: [] });
    assert(r.status === 403, `parent create expected 403, got ${r.status}`);
    r = await api("GET", "/api/parent/children", tTeacher);
    assert(r.status === 403, `teacher on parent self-service expected 403, got ${r.status}`);

    // ------------------------------------------------------------------
    console.log("[4] Parent sees only linked child...");
    r = await api("GET", "/api/parent/children", tParent);
    assert(r.status === 200, `children expected 200, got ${r.status}`);
    assert(r.data.children.length === 1 && String(r.data.children[0].id) === String(childA._id), "only child A listed");
    const sumA = r.data.children[0].summary;
    // Non-legacy: P, A, L, E (Nov) + P (Oct) => conducted 5, attended 3, 60%
    assert(sumA.conducted === 5 && sumA.attended === 3, `summary counts, got ${JSON.stringify(sumA)}`);
    assert(sumA.rate === 60 && sumA.eligible === false && sumA.needed === 3, `summary rate/eligibility, got ${JSON.stringify(sumA)}`);
    assert(r.data.children[0].classSection.name === cls.name && r.data.children[0].academicSession.name === session.name, "class + session");

    for (const p of ["summary", "calendar?month=2026-11", "monthly-report?month=2026-11"]) {
      r = await api("GET", `/api/parent/children/${childB._id}/${p}`, tParent);
      assert(r.status === 403, `other child ${p} expected 403, got ${r.status}`);
    }
    r = await api("GET", `/api/parent/children/not-an-id/summary`, tParent);
    assert(r.status === 400, `invalid id expected 400, got ${r.status}`);

    // ------------------------------------------------------------------
    console.log("[5] Summary + calendar...");
    r = await api("GET", `/api/parent/children/${childA._id}/summary`, tParent);
    assert(r.status === 200, `summary expected 200, got ${r.status}`);
    assert(r.data.overall.totalLectures === 5 && r.data.overall.percentage === 60, "overall stats");
    assert(r.data.subjectWise.length === 1 && r.data.subjectWise[0].subject.code === subject.code, "subject-wise");
    assert(r.data.recentRecords.length === 5 && r.data.recentRecords[0].date === "2026-11-05", "recent records sorted desc, legacy excluded");
    assert(Array.isArray(r.data.recentAbsences) && Array.isArray(r.data.todayAbsences), "absence lists present");
    assert(r.data.leaves.length === 1, "leaves listed");

    r = await api("GET", `/api/parent/children/${childA._id}/calendar?month=2026-11`, tParent);
    assert(r.status === 200 && r.data.days.length === 30, `calendar 30 days, got ${r.status}`);
    const day = (d) => r.data.days.find((x) => x.date === d);
    assert(day("2026-11-02").outcome === "present", "11-02 present");
    assert(day("2026-11-03").outcome === "absent" && day("2026-11-03").absent === 1, "11-03 absent");
    assert(day("2026-11-04").outcome === "present" && day("2026-11-04").late === 1, "11-04 late counts as attended");
    assert(day("2026-11-05").outcome === "leave", "11-05 excused-only shows as leave");
    assert(day("2026-11-06").outcome === "none", "legacy record excluded from calendar");
    assert(day("2026-11-20").onLeave === true && day("2026-11-20").outcome === "leave", "approved leave day");
    assert(r.data.leaveDays.includes("2026-11-20"), "leaveDays list");
    r = await api("GET", `/api/parent/children/${childA._id}/calendar?month=2026-13`, tParent);
    assert(r.status === 400, `bad month expected 400, got ${r.status}`);

    // ------------------------------------------------------------------
    console.log("[6] Monthly CSV report...");
    r = await api("GET", `/api/parent/children/${childA._id}/monthly-report?month=2026-11`, tParent);
    assert(r.status === 200, `report expected 200, got ${r.status}`);
    assert(/text\/csv/.test(r.headers.get("content-type")), "csv content type");
    assert(/attachment; filename=".*\.csv"/.test(r.headers.get("content-disposition")), "attachment disposition");
    const rows = parseCsv(r.text);
    const kv = Object.fromEntries(rows.filter((x) => x.length === 2).map(([k, v]) => [k, v]));
    assert(kv["Student"] === childA.name && kv["Roll No"] === childA.rollNo && kv["Class"] === cls.name, "identity header rows");
    assert(kv["Month"] === "2026-11", "month header row");
    assert(kv["Lectures Conducted"] === "4" && kv["Attended (Present + Late)"] === "2", `totals rows ${JSON.stringify(kv)}`);
    assert(kv["Absent"] === "1" && kv["Excused"] === "1" && kv["Late"] === "1" && kv["Present"] === "1", "status totals");
    assert(kv["Attendance Rate (%)"] === "50", `rate row, got ${kv["Attendance Rate (%)"]}`);
    const headerIdx = rows.findIndex((x) => x[0] === "Date" && x[1] === "Day");
    assert(headerIdx > 0, "data header row present");
    assert(rows[headerIdx].join("|") === "Date|Day|Period|Subject Code|Subject|Status|Remarks", "data header columns");
    const data = rows.slice(headerIdx + 1).filter((x) => x.length > 1);
    assert(data.length === 4, `4 data rows expected, got ${data.length}`);
    assert(data[0][0] === "2026-11-02" && data[0][1] === "Monday" && data[0][3] === subject.code && data[0][5] === "Present", "first row content");
    assert(data[1][5] === "Absent" && data[1][6].startsWith("'="), `formula injection escaped, got ${data[1][6]}`);
    assert(data[2][6] === "Arrived late", "remarks column");

    // ------------------------------------------------------------------
    console.log("[7] Admin list / relink / delete...");
    r = await api("GET", "/api/parent/accounts", tAdmin);
    assert(r.status === 200, "admin list ok");
    const listed = r.data.parents.find((p) => p._id === parentId);
    assert(listed && listed.children[0].name === childA.name && listed.phone === "+91 90000 00000", "list includes linked child names");

    r = await api("PUT", `/api/parent/accounts/${parentId}`, tAdmin, { studentIds: [String(childA._id), String(childB._id)] });
    assert(r.status === 200 && r.data.parent.children.length === 2, "relinked to two children");
    r = await api("GET", `/api/parent/children/${childB._id}/summary`, tParent);
    assert(r.status === 200, `child B accessible after relink, got ${r.status}`);
    r = await api("PUT", `/api/parent/accounts/${parentId}`, tAdmin, { name: "Renamed Parent", studentIds: [String(childA._id)] });
    assert(r.status === 200 && r.data.parent.name === "Renamed Parent" && r.data.parent.children.length === 1, "relinked back to A");
    r = await api("GET", `/api/parent/children/${childB._id}/summary`, tParent);
    assert(r.status === 403, `child B forbidden again, got ${r.status}`);
    r = await api("PUT", `/api/parent/accounts/${teacher._id}`, tAdmin, { name: "Hack" });
    assert(r.status === 404, `updating a non-parent expected 404, got ${r.status}`);
    r = await api("DELETE", `/api/parent/accounts/${teacher._id}`, tAdmin);
    assert(r.status === 400 && (await User.exists({ _id: teacher._id })), "cannot delete a non-parent account");

    // ------------------------------------------------------------------
    console.log("[8] Absence alert after save-bulk...");
    const alertDate = "2026-11-10";
    r = await api("POST", "/api/attendance/period/save-bulk", tTeacher, {
      academicSessionId: String(session._id),
      classSectionId: String(cls._id),
      subjectId: String(subject._id),
      periodNumber: period,
      date: alertDate,
      records: [
        { studentId: String(childA._id), status: "Absent" },
        { studentId: String(childB._id), status: "Absent" },
      ],
    });
    assert(r.status === 200 && r.data.savedCount === 2, `save-bulk expected 200/2, got ${r.status} ${r.text}`);
    const key = `absence:${childA._id}:${alertDate}:${subject._id}:${period}`;
    let alert = null;
    for (let i = 0; i < 40 && !alert; i++) {
      alert = await Notification.findOne({ userId: parentId, dedupeKey: key });
      if (!alert) await new Promise((res) => setTimeout(res, 100));
    }
    assert(alert, "ABSENCE_ALERT created for linked parent");
    assert(alert.type === "ABSENCE_ALERT" && alert.severity === "warning" && alert.link === "/dashboard", "alert fields");
    assert(alert.title === `Absent: ${childA.name}`, `alert title, got ${alert.title}`);
    assert(alert.message === `${subject.name} · Period ${period} on ${alertDate}`, `alert message, got ${alert.message}`);
    const forB = await Notification.countDocuments({ userId: parentId, dedupeKey: new RegExp(`^absence:${childB._id}:`) });
    assert(forB === 0, "no alert for an unlinked child");

    // Re-saving the same lecture does not duplicate the alert
    await api("POST", "/api/attendance/period/save-bulk", tTeacher, {
      academicSessionId: String(session._id), classSectionId: String(cls._id), subjectId: String(subject._id),
      periodNumber: period, date: alertDate, records: [{ studentId: String(childA._id), status: "Absent" }],
    });
    await new Promise((res) => setTimeout(res, 500));
    assert((await Notification.countDocuments({ userId: parentId, dedupeKey: key })) === 1, "alert deduplicated");

    // Present does not alert
    await api("POST", "/api/attendance/period/save-bulk", tTeacher, {
      academicSessionId: String(session._id), classSectionId: String(cls._id), subjectId: String(subject._id),
      periodNumber: period, date: "2026-11-11", records: [{ studentId: String(childA._id), status: "Present" }],
    });
    await new Promise((res) => setTimeout(res, 500));
    assert(
      (await Notification.countDocuments({ userId: parentId, dedupeKey: `absence:${childA._id}:2026-11-11:${subject._id}:${period}` })) === 0,
      "no alert for Present"
    );

    r = await api("DELETE", `/api/parent/accounts/${parentId}`, tAdmin);
    assert(r.status === 200 && !(await User.exists({ _id: parentId })), "parent deleted");

    console.log("\n==================================================================");
    console.log(`ALL PARENT PORTAL SCENARIOS PASSED (${assertions} assertions)`);
    console.log("==================================================================\n");
  } finally {
    console.log("Cleaning up parent portal fixtures...");
    try {
      const extraParents = await User.find({ email: { $in: [parentEmail, `x-${sfx}@test.local`] } }).select("_id");
      const userIds = [...created.users, ...extraParents.map((u) => u._id)];
      await Notification.deleteMany({ userId: { $in: userIds } });
      await LeaveRequest.deleteMany({ studentId: { $in: created.students } });
      await Attendance.deleteMany({ studentId: { $in: created.students } });
      await Student.deleteMany({ _id: { $in: created.students } });
      await TeacherAssignment.deleteMany({ _id: { $in: created.assignments } });
      await User.deleteMany({ _id: { $in: userIds } });
      await Subject.deleteMany({ _id: { $in: created.subjects } });
      await ClassSection.deleteMany({ _id: { $in: created.classes } });
      await AcademicSession.deleteMany({ _id: { $in: created.sessions } });
      await Department.deleteMany({ _id: { $in: created.departments } });
      if (created.periodSlots.length) await PeriodSlot.deleteMany({ _id: { $in: created.periodSlots } });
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
    console.error("\nPARENT PORTAL TEST FAILED:", err);
    process.exit(1);
  });
