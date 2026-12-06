/**
 * Smart Timetable: substitutions, room allocation & schedule calendar.
 * File: tests/backend/features/test_substitutions.cjs
 *
 * Self-contained: creates its own class sections, subject, teachers, period
 * slots (11-14), timetable slots and rooms with a unique suffix, and removes
 * only what it created (AuditLog / AuditMetadata are never touched).
 *
 * Run: cd backend && node -r ../tests/helpers/testEnv.cjs ../tests/backend/features/test_substitutions.cjs
 */
require("../../helpers/testEnv.cjs");

const http = require("http");
const mongoose = require("mongoose");
const jwt = require("jsonwebtoken");

const app = require("../../../backend/server");
const User = require("../../../backend/models/User");
const AcademicSession = require("../../../backend/models/AcademicSession");
const Department = require("../../../backend/models/Department");
const ClassSection = require("../../../backend/models/ClassSection");
const Subject = require("../../../backend/models/Subject");
const PeriodSlot = require("../../../backend/models/PeriodSlot");
const TeacherAssignment = require("../../../backend/models/TeacherAssignment");
const TimetableSlot = require("../../../backend/models/TimetableSlot");
const Substitution = require("../../../backend/models/Substitution");
const Room = require("../../../backend/models/Room");
const Notification = require("../../../backend/models/Notification");
const { findActiveSubstitution } = require("../../../backend/utils/substitution");

const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

let server;
let baseUrl;
let passed = 0;
const created = {
  users: [], classes: [], subjects: [], periods: [], slots: [], assignments: [], rooms: [],
};

function assert(cond, msg) {
  if (!cond) throw new Error(`Assertion failed: ${msg}`);
  passed++;
  console.log(`  ok ${passed} - ${msg}`);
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
  try { data = await res.json(); } catch { data = null; }
  return { status: res.status, data };
}

function ymd(d) { return new Date(d).toISOString().slice(0, 10); }
function addDays(s, n) { const d = new Date(`${s}T00:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); }

async function main() {
  if (mongoose.connection.readyState === 0) await mongoose.connect(process.env.MONGO_URI);
  await Room.createCollection().catch(() => {});
  await Room.syncIndexes();
  await Substitution.createCollection().catch(() => {});
  await Substitution.syncIndexes();

  server = http.createServer(app);
  await new Promise((r) => server.listen(0, r));
  baseUrl = `http://127.0.0.1:${server.address().port}`;

  const ts = Date.now();
  const sfx = String(ts).slice(-7);

  const session = (await AcademicSession.findOne({ isCurrent: true })) || (await AcademicSession.findOne({ status: "Active" }));
  if (!session) throw new Error("A current academic session is required in the test DB.");
  const dept = await Department.findOne();
  if (!dept) throw new Error("At least one department is required in the test DB.");

  // A Monday inside the session, on/after today
  let monday = ymd(new Date() > session.startDate ? new Date() : session.startDate);
  while (DAYS[new Date(`${monday}T00:00:00Z`).getUTCDay()] !== "Monday") monday = addDays(monday, 1);
  if (monday > ymd(session.endDate)) throw new Error("No Monday left inside the current session.");
  const tuesday = addDays(monday, 1);

  // ---------- Fixtures ----------
  let admin = await User.findOne({ role: "admin" });
  if (!admin) {
    admin = await User.create({ name: `SubTest Admin ${sfx}`, email: `subtest.admin.${ts}@example.test`, password: "x", role: "admin" });
    created.users.push(admin._id);
  }
  const mk = (n) => ({ name: `SubTest ${n} ${sfx}`, email: `subtest.${n.toLowerCase()}.${ts}@example.test`, password: "x", role: "teacher", isApproved: true });
  const [tA, tB, tC, tD] = await User.create([mk("Original"), mk("Free"), mk("Busy"), mk("Spare")]);
  created.users.push(tA._id, tB._id, tC._id, tD._id);

  const mkClass = (sec) => ({
    academicSessionId: session._id, departmentId: dept._id, degree: "B.Tech", year: 6, semester: 12,
    section: `${sec}${sfx}`, name: `SUBTEST Class ${sec} ${sfx}`, capacity: 50,
  });
  const [c1, c2] = await ClassSection.create([mkClass("P"), mkClass("Q")]);
  created.classes.push(c1._id, c2._id);

  const subject = await Subject.create({
    name: `SubTest Subject ${sfx}`, code: `ST${sfx}`, departmentId: dept._id, semester: 12, type: "Theory",
  });
  created.subjects.push(subject._id);

  for (const [n, start, end] of [[11, "17:00", "17:30"], [12, "17:30", "18:00"], [13, "18:00", "18:30"], [14, "18:30", "19:00"]]) {
    if (!(await PeriodSlot.exists({ periodNumber: n }))) {
      const p = await PeriodSlot.create({ periodNumber: n, name: `SubTest Period ${n}`, startTime: start, endTime: end });
      created.periods.push(p._id);
    }
  }

  const RA = `SubTest Room A ${sfx}`;
  const RB = `SubTest Room B ${sfx}`;
  const RF = `SubTest Room Free ${sfx}`;
  const RI = `SubTest Room Inactive ${sfx}`;
  const RZ = `SubTest Room Unused ${sfx}`;

  const [slot1, slot2] = await TimetableSlot.create([
    { academicSessionId: session._id, classSectionId: c1._id, subjectId: subject._id, teacherId: tA._id, dayOfWeek: "Monday", periodNumber: 11, roomNo: RA },
    { academicSessionId: session._id, classSectionId: c2._id, subjectId: subject._id, teacherId: tC._id, dayOfWeek: "Monday", periodNumber: 11, roomNo: RB },
  ]);
  created.slots.push(slot1._id, slot2._id);

  const assignments = await TeacherAssignment.create([
    { teacherId: tA._id, classSectionId: c1._id, subjectId: subject._id, academicSessionId: session._id },
    { teacherId: tB._id, classSectionId: c2._id, subjectId: subject._id, academicSessionId: session._id, isPrimary: false },
  ]);
  created.assignments.push(...assignments.map((a) => a._id));

  const adminTok = tokenFor(admin);
  const tokB = tokenFor(tB);
  const tokA = tokenFor(tA);

  console.log(`\nSubstitution suite (date ${monday}, periods 11-14, suffix ${sfx})\n`);

  // ---------- Rooms CRUD ----------
  let r = await api("POST", "/api/substitutions/rooms", adminTok, { name: RA, building: "Test Block", capacity: 50, type: "Classroom" });
  assert(r.status === 201, "admin can create a room");
  created.rooms.push(r.data.room._id);
  r = await api("POST", "/api/substitutions/rooms", adminTok, { name: RA.toUpperCase() });
  assert(r.status === 409, "room names are unique case-insensitively");
  for (const [name, status] of [[RF, "Active"], [RI, "Inactive"], [RZ, "Active"]]) {
    r = await api("POST", "/api/substitutions/rooms", adminTok, { name, capacity: 60, type: "Classroom", status });
    created.rooms.push(r.data.room._id);
  }
  r = await api("POST", "/api/substitutions/rooms", tokB, { name: `x ${sfx}` });
  assert(r.status === 403, "teacher cannot create rooms");
  r = await api("GET", "/api/substitutions/rooms", tokB);
  assert(r.status === 200 && r.data.some((x) => x.name === RA && x.weeklySlots === 1), "teachers can list rooms with weekly usage");

  r = await api("DELETE", `/api/substitutions/rooms/${created.rooms[0]}`, adminTok);
  assert(r.status === 409 && r.data.count === 1, "deleting a room used by an Active slot is blocked (409 with count)");
  r = await api("DELETE", `/api/substitutions/rooms/${created.rooms[3]}`, adminTok);
  assert(r.status === 200, "deleting an unused room works");
  created.rooms.pop();

  // ---------- Timetable room allocation ----------
  r = await api("POST", "/api/timetable", adminTok, {
    academicSessionId: session._id, classSectionId: c1._id, subjectId: subject._id, teacherId: tA._id,
    dayOfWeek: "Monday", periodNumber: 12, roomNo: RI,
  });
  assert(r.status === 400 && r.data.conflictType === "ROOM_INACTIVE", "timetable rejects an Inactive room");
  r = await api("GET", `/api/timetable/rooms/suggest?dayOfWeek=Monday&periodNumber=11&classSectionId=${c1._id}`, adminTok);
  assert(r.status === 200 && r.data.rooms.some((x) => x.name === RF) && !r.data.rooms.some((x) => x.name === RA || x.name === RI),
    "room suggestions list free Active rooms only");

  // ---------- Substitution validation ----------
  r = await api("POST", "/api/substitutions", tokB, { timetableSlotId: slot1._id, date: monday, substituteTeacherId: tB._id });
  assert(r.status === 403, "non-admin cannot create a substitution");
  r = await api("POST", "/api/substitutions", adminTok, { timetableSlotId: slot1._id, date: tuesday, substituteTeacherId: tB._id });
  assert(r.status === 400 && r.data.conflictType === "DATE_MISMATCH", "wrong weekday is rejected (400)");
  r = await api("POST", "/api/substitutions", adminTok, { timetableSlotId: slot1._id, date: monday, substituteTeacherId: tA._id });
  assert(r.status === 400, "substitute must differ from the original teacher");
  r = await api("POST", "/api/substitutions", adminTok, { timetableSlotId: slot1._id, date: monday, substituteTeacherId: tC._id });
  assert(r.status === 409 && r.data.conflictType === "TEACHER_COLLISION" && /Teacher Collision/.test(r.data.message),
    "substitute with own lecture at that period is rejected (409)");

  // ---------- Available teachers ----------
  r = await api("GET", `/api/substitutions/available-teachers?timetableSlotId=${slot1._id}&date=${monday}`, adminTok);
  assert(r.status === 200, "available-teachers responds");
  const avail = r.data.teachers;
  const ids = avail.map((t) => String(t.id));
  assert(ids.includes(String(tB._id)) && ids.includes(String(tD._id)), "free teachers are listed");
  assert(!ids.includes(String(tC._id)) && !ids.includes(String(tA._id)), "busy and original teachers are excluded");
  const entryB = avail.find((t) => String(t.id) === String(tB._id));
  const entryD = avail.find((t) => String(t.id) === String(tD._id));
  assert(entryB.teachesSubject === true && entryD.teachesSubject === false, "teachesSubject flag reflects assignments");
  assert(ids.indexOf(String(tB._id)) < ids.indexOf(String(tD._id)), "subject teachers are sorted first");

  // ---------- Create ----------
  r = await api("POST", "/api/substitutions", adminTok, {
    timetableSlotId: slot1._id, date: monday, substituteTeacherId: tB._id, reason: "Test leave",
  });
  assert(r.status === 201 && r.data.substitution.substituteTeacher.name === tB.name, "admin creates a substitution");
  const sub1Id = r.data.substitution.id;
  const notes = await Notification.countDocuments({ userId: { $in: [tA._id, tB._id] }, type: "SUBSTITUTION" });
  assert(notes >= 2, "substitute and original teacher are notified");

  r = await api("POST", "/api/substitutions", adminTok, { timetableSlotId: slot1._id, date: monday, substituteTeacherId: tD._id });
  assert(r.status === 409 && r.data.conflictType === "SUBSTITUTION_EXISTS", "a lecture occurrence cannot be substituted twice");
  r = await api("POST", "/api/substitutions", adminTok, { timetableSlotId: slot2._id, date: monday, substituteTeacherId: tB._id });
  assert(r.status === 409 && r.data.conflictType === "SUBSTITUTE_COLLISION", "double-booked substitute on the same date/period is rejected (409)");

  // Room override collision then success
  r = await api("POST", "/api/substitutions", adminTok, { timetableSlotId: slot2._id, date: monday, substituteTeacherId: tD._id, roomNo: RA });
  assert(r.status === 409 && r.data.conflictType === "ROOM_COLLISION", "room override into an occupied room is rejected");
  r = await api("POST", "/api/substitutions", adminTok, { timetableSlotId: slot2._id, date: monday, substituteTeacherId: tD._id, roomNo: RF });
  assert(r.status === 201 && r.data.substitution.roomNo === RF, "room override into a free room works");
  const sub2Id = r.data.substitution.id;

  // tC's own slot is now substituted away, so tC is free at that dated period
  r = await api("GET", `/api/substitutions/available-teachers?timetableSlotId=${slot1._id}&date=${monday}`, adminTok);
  assert(r.data.teachers.some((t) => String(t.id) === String(tC._id)), "a teacher whose own lecture is covered becomes available");

  // ---------- Room availability ----------
  r = await api("GET", `/api/substitutions/rooms/availability?date=${monday}&periodNumber=11`, tokB);
  const byName = new Map(r.data.rooms.map((x) => [x.name, x]));
  assert(r.status === 200 && byName.get(RA).status === "occupied" && byName.get(RA).occupiedBy.teacher === tB.name,
    "dated availability: substituted slot still occupies its room (with effective teacher)");
  assert(byName.get(RF).status === "occupied" && byName.get(RB).status === "free", "dated availability follows room overrides");
  r = await api("GET", "/api/substitutions/rooms/availability?dayOfWeek=Monday&periodNumber=11", adminTok);
  const weekly = new Map(r.data.rooms.map((x) => [x.name, x]));
  assert(weekly.get(RA).status === "occupied" && weekly.get(RB).status === "occupied" && weekly.get(RF).status === "free",
    "weekly availability shows occupied/free rooms");

  // ---------- Calendar ----------
  r = await api("GET", `/api/substitutions/calendar?from=${monday}&to=${addDays(monday, 5)}&classSectionId=${c1._id}`, adminTok);
  const occ = r.data.occurrences.find((o) => String(o.slotId) === String(slot1._id) && o.date === monday);
  assert(r.status === 200 && occ && occ.teacher.name === tB.name && occ.originalTeacher.name === tA.name && occ.substitution,
    "calendar shows the substitute as effective teacher");
  assert(Array.isArray(r.data.periods) && r.data.dates.length === 6, "calendar returns periods and dates");
  r = await api("GET", `/api/substitutions/calendar?from=${monday}&to=${monday}`, tokB);
  assert(r.status === 200 && r.data.occurrences.some((o) => String(o.slotId) === String(slot1._id)), "substitute sees the covering lecture in their calendar");
  r = await api("GET", `/api/substitutions/calendar?from=${monday}&to=${monday}`, tokA);
  const mine = r.data.occurrences.find((o) => String(o.slotId) === String(slot1._id));
  assert(mine && mine.substitution && mine.teacher.name === tB.name, "original teacher sees their slot marked as covered");
  r = await api("GET", `/api/substitutions/calendar?from=${monday}&to=${addDays(monday, 60)}`, adminTok);
  assert(r.status === 400, "calendar range is capped");
  r = await api("GET", `/api/substitutions?from=${monday}&to=${monday}`, tokA);
  assert(r.status === 200 && r.data.length === 1 && r.data[0].id === sub1Id, "teacher list is scoped to their substitutions");

  // ---------- findActiveSubstitution ----------
  const found = await findActiveSubstitution({ teacherId: tB._id, classSectionId: c1._id, subjectId: subject._id, date: monday, periodNumber: 11 });
  assert(found && String(found._id) === sub1Id, "findActiveSubstitution returns the active substitution");
  const none = await findActiveSubstitution({ teacherId: tB._id, classSectionId: c1._id, subjectId: subject._id, date: monday, periodNumber: 12 });
  assert(none === null, "findActiveSubstitution returns null for other periods");

  // ---------- Cancel ----------
  r = await api("PUT", `/api/substitutions/${sub1Id}/cancel`, tokB);
  assert(r.status === 403, "non-admin cannot cancel");
  r = await api("PUT", `/api/substitutions/${sub1Id}/cancel`, adminTok);
  assert(r.status === 200 && r.data.substitution.status === "Cancelled", "admin cancels a substitution");
  r = await api("PUT", `/api/substitutions/${sub1Id}/cancel`, adminTok);
  assert(r.status === 400, "cancelling twice is rejected");
  r = await api("GET", `/api/substitutions/calendar?from=${monday}&to=${monday}&classSectionId=${c1._id}`, adminTok);
  const after = r.data.occurrences.find((o) => String(o.slotId) === String(slot1._id));
  assert(after && !after.substitution && after.teacher.name === tA.name, "calendar reverts to the original teacher after cancel");
  assert((await findActiveSubstitution({ teacherId: tB._id, classSectionId: c1._id, subjectId: subject._id, date: monday, periodNumber: 11 })) === null,
    "findActiveSubstitution ignores cancelled substitutions");
  await api("PUT", `/api/substitutions/${sub2Id}/cancel`, adminTok);

  console.log(`\nAll ${passed} substitution assertions passed.`);
}

async function cleanup() {
  try {
    const slotIds = created.slots;
    await Substitution.deleteMany({ timetableSlotId: { $in: slotIds } });
    await TimetableSlot.deleteMany({ _id: { $in: slotIds } });
    await TeacherAssignment.deleteMany({ _id: { $in: created.assignments } });
    await Room.deleteMany({ _id: { $in: created.rooms } });
    await Notification.deleteMany({ userId: { $in: created.users } });
    await ClassSection.deleteMany({ _id: { $in: created.classes } });
    await Subject.deleteMany({ _id: { $in: created.subjects } });
    await PeriodSlot.deleteMany({ _id: { $in: created.periods } });
    await User.deleteMany({ _id: { $in: created.users } });
  } catch (err) {
    console.error("Cleanup error:", err);
  }
}

main()
  .then(async () => {
    await cleanup();
    server?.close();
    await mongoose.disconnect();
    process.exit(0);
  })
  .catch(async (err) => {
    console.error("\nSUBSTITUTION TEST FAILED:", err);
    await cleanup();
    server?.close();
    await mongoose.disconnect().catch(() => {});
    process.exit(1);
  });
