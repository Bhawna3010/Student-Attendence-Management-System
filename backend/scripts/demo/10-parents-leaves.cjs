/**
 * Demo data: parent accounts + leave requests
 * File: backend/scripts/demo/10-parents-leaves.cjs
 *
 * Called by scripts/seed_demo.cjs with the shared ctx object.
 *   parent1@demo.com  Sunita Sharma  -> students[0], students[1]
 *   parent2@demo.com  Rajesh Verma   -> students[3] (defaulter)
 * plus leave requests across Pending / Approved / Rejected / Cancelled.
 */
const bcrypt = require("bcryptjs");
const User = require("../../models/User");
const Attendance = require("../../models/Attendance");
const LeaveRequest = require("../../models/LeaveRequest");
const Notification = require("../../models/Notification");
const { notifyUsers } = require("../../utils/notify");

function ymdLocal(d) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

function shift(days) {
  const d = new Date();
  d.setDate(d.getDate() + days);
  return d;
}

function addDays(dateStr, n) {
  const t = Date.UTC(Number(dateStr.slice(0, 4)), Number(dateStr.slice(5, 7)) - 1, Number(dateStr.slice(8, 10)));
  return new Date(t + n * 86400000).toISOString().slice(0, 10);
}

/** Next Monday strictly after today (local). */
function nextMonday() {
  const d = shift(1);
  while (d.getDay() !== 1) d.setDate(d.getDate() + 1);
  return d;
}

/** First date in [from, to] on which the student has an Absent record. */
async function firstAbsentDate(studentId, from, to) {
  const rec = await Attendance.findOne({
    studentId,
    isLegacy: { $ne: true },
    status: "Absent",
    date: { $gte: from, $lte: to },
  }).sort({ date: 1 });
  return rec ? rec.date : null;
}

/** Approve a leave and excuse the matching Absent records, like the real endpoint does. */
async function approve(leave, reviewer, comment) {
  const upd = await Attendance.updateMany(
    { studentId: leave.studentId, isLegacy: { $ne: true }, status: "Absent", date: { $gte: leave.fromDate, $lte: leave.toDate } },
    { $set: { status: "Excused", remarks: `Approved leave (${leave.type})` } }
  );
  leave.status = "Approved";
  leave.reviewedBy = reviewer._id;
  leave.reviewedAt = new Date();
  leave.reviewComment = comment;
  leave.linkedAttendanceCount = upd.modifiedCount || 0;
  await leave.save();
  return leave.linkedAttendanceCount;
}

module.exports = async (ctx) => {
  const { admin, teachers, students, passwords } = ctx;
  const neha = teachers[0];
  const [s1, s2, , s4] = students;

  await LeaveRequest.createCollection().catch(() => {});
  await LeaveRequest.syncIndexes();
  await Notification.createCollection().catch(() => {});
  await Notification.syncIndexes().catch(() => {});

  // ---------- Parent accounts ----------
  const parentHash = await bcrypt.hash(passwords.parent || "Parent@123", 10);
  const parent1 = await User.create({
    name: "Sunita Sharma", email: "parent1@demo.com", password: parentHash, role: "parent",
    phone: "+91 98100 11111", linkedStudentIds: [s1._id, s2._id],
  });
  const parent2 = await User.create({
    name: "Rajesh Verma", email: "parent2@demo.com", password: parentHash, role: "parent",
    phone: "+91 98100 22222", linkedStudentIds: [s4._id],
  });

  const today = ymdLocal(new Date());
  const pastFrom = ymdLocal(shift(-30));
  const pastTo = ymdLocal(shift(-9));
  let excused = 0;
  const leaves = [];

  // 1. Pending: student1 next week (self-submitted)
  const mon = ymdLocal(nextMonday());
  leaves.push(await LeaveRequest.create({
    studentId: s1._id, requestedBy: s1.userId, requesterRole: "student",
    fromDate: mon, toDate: addDays(mon, 1), type: "Personal",
    reason: "Attending my cousin's wedding out of town.",
  }));

  // 2. Approved (past): student2, submitted by parent1, excuses absences
  const s2Absent = (await firstAbsentDate(s2._id, pastFrom, pastTo)) || ymdLocal(shift(-14));
  const l2 = await LeaveRequest.create({
    studentId: s2._id, requestedBy: parent1._id, requesterRole: "parent",
    fromDate: s2Absent, toDate: addDays(s2Absent, 1), type: "Medical",
    reason: "Viral fever, doctor advised two days of rest. Certificate available on request.",
  });
  excused += await approve(l2, neha, "Get well soon. Please submit the medical certificate to the office.");
  leaves.push(l2);

  // 3. Rejected (past): student1 event leave
  leaves.push(await LeaveRequest.create({
    studentId: s1._id, requestedBy: s1.userId, requesterRole: "student",
    fromDate: ymdLocal(shift(-6)), toDate: ymdLocal(shift(-5)), type: "Event",
    reason: "Inter-college gaming tournament.",
    status: "Rejected", reviewedBy: neha._id, reviewedAt: shift(-6),
    reviewComment: "Not an institution-sponsored event. Lectures during internals week cannot be missed.",
  }));

  // 4. Approved (past): student4 (defaulter), reviewed by admin
  const s4Absent = (await firstAbsentDate(s4._id, pastFrom, pastTo)) || ymdLocal(shift(-20));
  const l4 = await LeaveRequest.create({
    studentId: s4._id, requestedBy: s4.userId, requesterRole: "student",
    fromDate: s4Absent, toDate: addDays(s4Absent, 2), type: "Family",
    reason: "Family emergency at home town.",
  });
  excused += await approve(l4, admin, "Approved on compassionate grounds.");
  leaves.push(l4);

  // 5. Pending: submitted by parent2 for student4, starting in 3 days
  const p2From = ymdLocal(shift(3));
  leaves.push(await LeaveRequest.create({
    studentId: s4._id, requestedBy: parent2._id, requesterRole: "parent",
    fromDate: p2From, toDate: addDays(p2From, 1), type: "Medical",
    reason: "Scheduled dental surgery and recovery.",
  }));

  // 6. Cancelled: student2 withdrew a request
  leaves.push(await LeaveRequest.create({
    studentId: s2._id, requestedBy: s2.userId, requesterRole: "student",
    fromDate: ymdLocal(shift(10)), toDate: ymdLocal(shift(10)), type: "Other",
    reason: "Passport appointment (rescheduled).", status: "Cancelled",
  }));

  // ---------- A few in-app alerts so the parent bell is not empty ----------
  const recentAbsences = await Attendance.find({
    studentId: { $in: [s1._id, s2._id, s4._id] },
    isLegacy: { $ne: true },
    status: "Absent",
    date: { $gte: ymdLocal(shift(-5)), $lte: today },
  })
    .populate("subjectId", "name")
    .populate("studentId", "name")
    .sort({ date: -1 })
    .limit(6);
  let alerts = 0;
  for (const r of recentAbsences) {
    const sid = String(r.studentId._id);
    const parentIds = [parent1, parent2].filter((p) => p.linkedStudentIds.map(String).includes(sid)).map((p) => p._id);
    alerts += await notifyUsers(parentIds, {
      type: "ABSENCE_ALERT",
      title: `Absent: ${r.studentId.name}`,
      message: `${r.subjectId?.name || "Lecture"} · Period ${r.periodNumber} on ${r.date}`,
      link: "/dashboard",
      severity: "warning",
      dedupeKey: `absence:${sid}:${r.date}:${r.subjectId?._id}:${r.periodNumber}`,
    });
  }

  return `2 parents (parent1@demo.com, parent2@demo.com / ${passwords.parent || "Parent@123"}), ${leaves.length} leave requests, ${excused} absences excused, ${alerts} absence alerts`;
};
