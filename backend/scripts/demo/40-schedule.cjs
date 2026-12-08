/**
 * Demo data: rooms + substitute teacher assignments (Smart Timetable).
 * Called by backend/scripts/seed_demo.cjs with the shared ctx object.
 */
const Room = require("../../models/Room");
const Substitution = require("../../models/Substitution");
const TeacherAssignment = require("../../models/TeacherAssignment");
const { _helpers } = require("../../controllers/substitutionController");
const { notifyUsers } = require("../../utils/notify");

const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

function localYmd(d) {
  const pad = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

function addDays(ymd, n) {
  const d = new Date(`${ymd}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

module.exports = async (ctx) => {
  const { admin, teachers, session, timetable } = ctx;
  await Room.createCollection().catch(() => {});
  await Room.syncIndexes();
  await Substitution.createCollection().catch(() => {});
  await Substitution.syncIndexes();

  // ---------- Rooms ----------
  const rooms = await Room.create([
    { name: "Room 201", building: "Academic Block A", capacity: 60, type: "Classroom" },
    { name: "Room 202", building: "Academic Block A", capacity: 60, type: "Classroom" },
    { name: "Room 203", building: "Academic Block A", capacity: 48, type: "Classroom" },
    { name: "Room 105", building: "Electronics Block", capacity: 64, type: "Classroom" },
    { name: "Room 106", building: "Electronics Block", capacity: 64, type: "Classroom" },
    { name: "Room 204", building: "Academic Block A", capacity: 48, type: "Classroom" },
    { name: "Computer Lab 1", building: "Academic Block A", capacity: 40, type: "Lab" },
    { name: "Computer Lab 2", building: "Academic Block A", capacity: 40, type: "Lab" },
    { name: "Seminar Hall", building: "Admin Block", capacity: 150, type: "Seminar Hall" },
  ]);

  // ---------- Substitutions ----------
  const [neha, arjun, kavita] = teachers;
  const teacherById = new Map(teachers.map((t) => [String(t._id), t]));

  // Week containing today (on Sunday: the coming week)
  const todayYmd = localYmd(new Date());
  const dow = new Date(`${todayYmd}T00:00:00Z`).getUTCDay();
  const monday = addDays(todayYmd, dow === 0 ? 1 : 1 - dow);

  const plans = [
    // [date, original teacher, reason, status, roomOverride]
    [addDays(monday, 1), neha, "Attending faculty development programme", "Active", ""],
    [addDays(monday, 3), arjun, "Medical leave", "Active", ""],
    [addDays(monday, 9), kavita, "Conference travel (IEEE ICCS)", "Active", "Seminar Hall"],
    [addDays(monday, 4), neha, "Personal leave (withdrawn)", "Cancelled", ""],
  ];

  const created = [];
  for (const [date, original, reason, status, roomOverride] of plans) {
    const dayOfWeek = DAYS[new Date(`${date}T00:00:00Z`).getUTCDay()];
    const slots = timetable
      .filter((s) => String(s.teacherId) === String(original._id) && s.dayOfWeek === dayOfWeek && s.status !== "Cancelled")
      .sort((a, b) => a.periodNumber - b.periodNumber);
    for (const slot of slots) {
      if (await Substitution.exists({ timetableSlotId: slot._id, date, status: "Active" })) continue;
      const busy = await _helpers.getBusyTeachers({
        sessionId: session._id, dayOfWeek, periodNumber: slot.periodNumber, date,
      });
      const teachesSubject = new Set(
        (await TeacherAssignment.distinct("teacherId", { subjectId: slot.subjectId, status: "Active" })).map(String)
      );
      const candidates = teachers
        .filter((t) => String(t._id) !== String(original._id) && !busy.has(String(t._id)))
        .sort((a, b) => Number(teachesSubject.has(String(b._id))) - Number(teachesSubject.has(String(a._id))));
      if (candidates.length === 0) continue;
      const substitute = candidates[0];

      const sub = await Substitution.create({
        academicSessionId: session._id,
        timetableSlotId: slot._id,
        classSectionId: slot.classSectionId,
        subjectId: slot.subjectId,
        dayOfWeek,
        periodNumber: slot.periodNumber,
        date,
        originalTeacherId: original._id,
        substituteTeacherId: substitute._id,
        roomNo: roomOverride,
        reason,
        status,
        createdBy: admin._id,
        ...(status === "Cancelled" ? { cancelledBy: admin._id, cancelledAt: new Date() } : {}),
      });
      created.push(sub);

      if (status === "Active") {
        await notifyUsers([substitute._id], {
          type: "SUBSTITUTION",
          title: "Substitute lecture assigned",
          message: `You will cover Period ${slot.periodNumber} on ${date} for ${teacherById.get(String(original._id))?.name}.`,
          link: "/calendar",
          severity: "info",
          dedupeKey: `substitution:${sub._id}:create:sub`,
        });
      }
      break;
    }
  }

  const active = created.filter((s) => s.status === "Active").length;
  return `${rooms.length} rooms, ${created.length} substitutions (${active} active, ${created.length - active} cancelled)`;
};
