/**
 * Demo data: QR code attendance
 * Creates one Closed QR session for Dr. Neha Gupta's most recent DSA lecture
 * (class A) so the "Recent sessions" list has some history. Attendance records
 * for that lecture already exist in the seed, so Present students are recorded
 * as QR check-ins without touching attendance.
 */
const crypto = require("crypto");
const path = require("path");

const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const ymd = (d) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

module.exports = async (ctx) => {
  const QrSession = require(path.join(__dirname, "..", "..", "models", "QrSession"));
  const Attendance = require(path.join(__dirname, "..", "..", "models", "Attendance"));
  await QrSession.createCollection().catch(() => {});
  await QrSession.syncIndexes();

  const neha = ctx.teachers[0];
  const { classA } = ctx.classes;
  const { dsa } = ctx.subjects;

  // Find the most recent past day (starting yesterday) on which Neha teaches DSA to class A.
  let lecture = null;
  const day = new Date();
  for (let i = 1; i <= 14 && !lecture; i++) {
    day.setDate(day.getDate() - 1);
    const slot = ctx.timetable.find(
      (t) =>
        t.dayOfWeek === DAYS[day.getDay()] &&
        String(t.classSectionId) === String(classA._id) &&
        String(t.subjectId) === String(dsa._id) &&
        String(t.teacherId) === String(neha._id)
    );
    if (slot) lecture = { date: ymd(day), periodNumber: slot.periodNumber, at: new Date(day) };
  }
  if (!lecture) return "QR: no recent DSA lecture found, skipped";

  const present = await Attendance.find({
    classSectionId: classA._id,
    subjectId: dsa._id,
    date: lecture.date,
    periodNumber: lecture.periodNumber,
    status: "Present",
  })
    .select("studentId")
    .lean();

  const startedAt = new Date(lecture.at);
  startedAt.setHours(9, 2, 0, 0);
  const checkIns = present.map((a, i) => {
    const student = ctx.students.find((s) => String(s._id) === String(a.studentId));
    return {
      studentId: a.studentId,
      userId: student ? student.userId : null,
      method: i % 5 === 4 ? "manual" : "qr",
      at: new Date(startedAt.getTime() + (20 + i * 17) * 1000),
    };
  });

  const doc = await QrSession.create({
    teacherId: neha._id,
    academicSessionId: ctx.session._id,
    classSectionId: classA._id,
    subjectId: dsa._id,
    date: lecture.date,
    periodNumber: lecture.periodNumber,
    secret: crypto.randomBytes(32).toString("hex"),
    rotateSeconds: 20,
    expiresAt: new Date(startedAt.getTime() + 10 * 60 * 1000),
    status: "Closed",
    closedAt: new Date(startedAt.getTime() + 6 * 60 * 1000),
    closedBy: neha._id,
    checkInCount: checkIns.length,
    checkIns,
  });
  // Backdate timestamps so the history sorts naturally.
  await QrSession.collection.updateOne({ _id: doc._id }, { $set: { createdAt: startedAt, updatedAt: startedAt } });

  return `QR: 1 closed session (${dsa.code}, ${lecture.date} P${lecture.periodNumber}, ${checkIns.length} check-ins)`;
};
