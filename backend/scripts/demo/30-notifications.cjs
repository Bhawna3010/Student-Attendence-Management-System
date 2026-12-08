/**
 * Demo data: Smart notifications
 * File: backend/scripts/demo/30-notifications.cjs
 *
 * Called by scripts/seed_demo.cjs with the shared ctx object.
 * - Runs the real scheduler jobs (low-attendance alerts, today's pending reminders,
 *   yesterday's admin summary) so the notifications match the seeded attendance.
 * - Adds a handful of hand-written, back-dated notifications per role (some read).
 */
const Notification = require("../../models/Notification");
const User = require("../../models/User");
const { runJob } = require("../../utils/notificationScheduler");

const MIN = 60 * 1000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;

module.exports = async (ctx) => {
  const { admin, teachers, students, subjects, classes } = ctx;
  await Notification.init();
  const now = Date.now();
  const [neha, arjun, kavita] = teachers;
  const byEmail = new Map(students.map((s) => [s.email, s]));
  const s1 = byEmail.get("student1@demo.com");
  const s2 = byEmail.get("student2@demo.com");
  const s4 = byEmail.get("student4@demo.com");

  const docs = [];
  const add = (userId, ago, n) => {
    if (!userId) return;
    const at = new Date(now - ago);
    docs.push({
      userId,
      type: n.type,
      title: n.title,
      message: n.message,
      link: n.link || "",
      severity: n.severity || "info",
      isRead: Boolean(n.isRead),
      emailStatus: n.emailStatus || "not_requested",
      dedupeKey: n.dedupeKey || null,
      createdAt: at,
      updatedAt: at,
    });
  };

  // ---------- Admin ----------
  add(admin._id, 3 * HOUR, {
    type: "SYSTEM",
    title: "Teacher account awaiting approval",
    message: "Rohit Kapoor (rohit@demo.com) registered as a teacher and is waiting for your approval.",
    link: "/users",
    severity: "warning",
  });
  add(admin._id, 26 * HOUR, {
    type: "LEAVE_SUBMITTED",
    title: "New leave request: Ishita Verma",
    message: "Ishita Verma (CSE23004) requested medical leave for 2 days.",
    link: "/leaves",
    isRead: true,
  });
  add(admin._id, 6 * DAY, {
    type: "SYSTEM",
    title: "Email notifications are off",
    message: "SMTP is not configured, so notifications are shown in the app only. Add SMTP settings to backend/.env to enable email.",
    link: "/notifications",
    isRead: true,
  });

  // ---------- Teachers ----------
  add(neha?._id, 50 * MIN, {
    type: "SUBSTITUTION",
    title: "Substitution assigned: CS203 · Sec B · Period 2",
    message: `You are covering ${subjects.os.name} for ${classes.classB.name} tomorrow, Period 2 (Room 202), in place of Dr. Kavita Rao.`,
    link: "/timetable",
    severity: "info",
  });
  add(neha?._id, 20 * HOUR, {
    type: "LEAVE_SUBMITTED",
    title: "Leave request from Ishita Verma",
    message: "Ishita Verma (CSE23004) applied for medical leave. Review it from Leave Requests.",
    link: "/leaves",
    isRead: true,
  });
  add(neha?._id, 2 * DAY + 3 * HOUR, {
    type: "PENDING_ATTENDANCE",
    title: `Attendance pending: ${subjects.dsa.code} · ${classes.classA.name} · Period 1`,
    message: `Attendance for ${subjects.dsa.name} (${subjects.dsa.code}), ${classes.classA.name}, Period 1 was not marked on time.`,
    link: "/attendance",
    severity: "warning",
    isRead: true,
  });
  add(arjun?._id, 4 * HOUR, {
    type: "QR_ATTENDANCE",
    title: "QR session closed",
    message: `Your QR attendance session for ${subjects.dbms.code} recorded 36 of 40 students.`,
    link: "/qr-attendance",
    severity: "success",
    isRead: true,
  });
  add(kavita?._id, 5 * HOUR, {
    type: "SUBSTITUTION",
    title: "Substitute arranged for your lecture",
    message: `Dr. Neha Gupta will cover ${subjects.os.code} for ${classes.classB.name} tomorrow, Period 2.`,
    link: "/timetable",
    severity: "success",
  });

  // ---------- Students ----------
  for (const s of students) {
    add(s.userId, 9 * DAY, {
      type: "SYSTEM",
      title: "Welcome to Attendify",
      message: "You will be notified here about low attendance, leave decisions and other important updates.",
      link: "/dashboard",
      isRead: true,
    });
  }
  add(s1?.userId, 2 * HOUR, {
    type: "QR_ATTENDANCE",
    title: "Attendance recorded",
    message: `You were marked Present for ${subjects.dsa.code}, Period 1, via QR check-in.`,
    link: "/dashboard",
    severity: "success",
  });
  add(s2?.userId, 30 * HOUR, {
    type: "LEAVE_DECISION",
    title: "Leave approved",
    message: "Your leave request for the family function was approved by Dr. Neha Gupta.",
    link: "/leaves",
    severity: "success",
    emailStatus: "skipped",
  });
  add(s4?.userId, 3 * DAY, {
    type: "LEAVE_DECISION",
    title: "Leave request rejected",
    message: "Your leave request was rejected: supporting document missing. You can submit a new request.",
    link: "/leaves",
    severity: "danger",
    isRead: true,
    emailStatus: "skipped",
  });

  // ---------- Parents (if a parents demo file created any) ----------
  const parents = await User.find({ role: "parent" }).select("_id").lean();
  for (const p of parents) {
    add(p._id, 9 * DAY, {
      type: "SYSTEM",
      title: "Parent access enabled",
      message: "You will receive alerts here when your child is absent or their attendance drops below 75%.",
      link: "/dashboard",
      isRead: true,
    });
  }

  if (docs.length) await Notification.collection.insertMany(docs, { ordered: false });

  // ---------- Real notifications from the scheduler jobs ----------
  const low = await runJob("lowAttendance", { now: new Date() });
  const pending = await runJob("pendingAttendance", { now: new Date() });
  const yesterday = new Date(now - DAY);
  while ([0, 6].includes(yesterday.getDay())) yesterday.setTime(yesterday.getTime() - DAY); // last weekday
  yesterday.setHours(19, 0, 0, 0);
  const summary = await runJob("dailySummary", { now: yesterday, force: true });

  // Keep the generated summary looking like it arrived yesterday evening, already read
  await Notification.updateMany(
    { type: "DAILY_SUMMARY", userId: admin._id },
    { $set: { isRead: true, createdAt: yesterday, updatedAt: yesterday } },
    { timestamps: false }
  );

  return `${docs.length} sample + ${low.created} low-attendance, ${pending.created} pending-attendance, ${summary.created} summary notifications`;
};
