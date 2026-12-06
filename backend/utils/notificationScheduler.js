/**
 * Smart Notification Scheduler
 * File: backend/utils/notificationScheduler.js
 *
 *   const { startScheduler, stopScheduler, runJob, jobs } = require("./utils/notificationScheduler");
 *   await runJob("pendingAttendance", { now: new Date() });
 *
 * Jobs (all idempotent through notification dedupe keys, so re-running never duplicates):
 *   - pendingAttendance : reminds teachers about lectures whose period ended (+grace) but are unmarked
 *   - lowAttendance     : weekly alert to students below 75% (and their parents)
 *   - dailySummary      : one end-of-day summary for admins (after NOTIFY_SUMMARY_HOUR)
 *
 * Settings (backend/.env):
 *   NOTIFY_SCHEDULER_ENABLED=true   NOTIFY_INTERVAL_MINUTES=10
 *   NOTIFY_PENDING_GRACE_MINUTES=15 NOTIFY_SUMMARY_HOUR=18
 *   NOTIFY_LOW_MIN_LECTURES=5
 * The scheduler never starts when NODE_ENV === "test".
 */
const Attendance = require("../models/Attendance");
require("../models/Subject"); // registered for populate()
require("../models/ClassSection");
const AcademicSession = require("../models/AcademicSession");
const TimetableSlot = require("../models/TimetableSlot");
const PeriodSlot = require("../models/PeriodSlot");
const Student = require("../models/Student");
const User = require("../models/User");
const { notifyUsers, notifyRole } = require("./notify");

const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const THRESHOLD = 75;

let timer = null;
let firstTimer = null;
let ticking = false;
const lastRuns = {}; // job name -> ISO timestamp of last completed run
const lastResults = {}; // job name -> { created, at, ... }

function intEnv(name, fallback, min, max) {
  const n = Number.parseInt(process.env[name], 10);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, n));
}

function getSettings() {
  return {
    enabled: String(process.env.NOTIFY_SCHEDULER_ENABLED || "true").toLowerCase() !== "false",
    intervalMinutes: intEnv("NOTIFY_INTERVAL_MINUTES", 10, 1, 1440),
    pendingGraceMinutes: intEnv("NOTIFY_PENDING_GRACE_MINUTES", 15, 0, 240),
    summaryHour: intEnv("NOTIFY_SUMMARY_HOUR", 18, 0, 23),
    lowAttendanceThreshold: THRESHOLD,
    lowAttendanceMinLectures: intEnv("NOTIFY_LOW_MIN_LECTURES", 5, 1, 1000),
  };
}

// ---------- date helpers (server local time) ----------
function pad(n) {
  return String(n).padStart(2, "0");
}
function localYmd(d) {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}
function toMinutes(hhmm) {
  const [h, m] = String(hhmm || "").split(":").map(Number);
  return Number.isFinite(h) && Number.isFinite(m) ? h * 60 + m : null;
}
/** ISO-8601 week label, e.g. "2026-W49" */
function isoWeek(d) {
  const t = new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()));
  const day = t.getUTCDay() || 7;
  t.setUTCDate(t.getUTCDate() + 4 - day);
  const yearStart = new Date(Date.UTC(t.getUTCFullYear(), 0, 1));
  const week = Math.ceil(((t - yearStart) / 86400000 + 1) / 7);
  return `${t.getUTCFullYear()}-W${pad(week)}`;
}
function prettyDate(d) {
  return d.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
}
function classLabel(cls) {
  if (!cls) return "Class";
  return cls.name || [cls.degree, cls.semester ? `Sem ${cls.semester}` : "", cls.section].filter(Boolean).join(" ");
}

async function getCurrentSession() {
  return (
    (await AcademicSession.findOne({ isCurrent: true }).lean()) ||
    (await AcademicSession.findOne({ status: "Active" }).lean())
  );
}

/** Optional Substitution model (created by another feature). */
function getSubstitutionModel() {
  try {
    return require("../models/Substitution");
  } catch {
    return null;
  }
}

function sameDay(value, dateStr) {
  if (!value) return false;
  if (typeof value === "string") return value.slice(0, 10) === dateStr;
  if (value instanceof Date) return value.toISOString().slice(0, 10) === dateStr || localYmd(value) === dateStr;
  return false;
}

/**
 * Overall period-wise attendance per student (non-legacy records only).
 * attended = Present + Late; rate = attended / conducted * 100.
 */
async function computeStudentRates(studentIds = null) {
  const match = { isLegacy: { $ne: true } };
  if (studentIds) match.studentId = { $in: studentIds };
  const rows = await Attendance.aggregate([
    { $match: match },
    {
      $group: {
        _id: "$studentId",
        total: { $sum: 1 },
        attended: { $sum: { $cond: [{ $in: ["$status", ["Present", "Late"]] }, 1, 0] } },
      },
    },
  ]);
  return rows.map((r) => {
    const percentage = r.total > 0 ? Number(((r.attended / r.total) * 100).toFixed(2)) : 0;
    return {
      studentId: r._id,
      total: r.total,
      attended: r.attended,
      percentage,
      needed: Math.max(0, Math.ceil(3 * r.total - 4 * r.attended)),
    };
  });
}

// =====================================================================
// JOB: pending attendance reminders for teachers
// =====================================================================
async function pendingAttendance({ now = new Date() } = {}) {
  const settings = getSettings();
  const date = localYmd(now);
  const dayOfWeek = DAYS[now.getDay()];
  const session = await getCurrentSession();
  if (!session || dayOfWeek === "Sunday") return { created: 0, checked: 0, pending: 0 };

  const [slots, periods, classesWithStudents] = await Promise.all([
    TimetableSlot.find({ academicSessionId: session._id, dayOfWeek, status: "Active" })
      .populate("subjectId", "name code")
      .populate("classSectionId", "name degree semester section")
      .lean(),
    PeriodSlot.find({ status: { $ne: "Inactive" } }).lean(),
    Student.distinct("classSectionId", { status: "Active" }),
  ]);
  const periodByNumber = new Map(periods.map((p) => [p.periodNumber, p]));
  const activeClassIds = new Set(classesWithStudents.filter(Boolean).map(String));
  const nowMinutes = now.getHours() * 60 + now.getMinutes();

  const due = slots.filter((slot) => {
    const period = periodByNumber.get(slot.periodNumber);
    if (!period || period.isBreak) return false;
    if (!slot.classSectionId || !activeClassIds.has(String(slot.classSectionId._id))) return false;
    const end = toMinutes(period.endTime);
    return end !== null && end + settings.pendingGraceMinutes <= nowMinutes;
  });
  if (due.length === 0) return { created: 0, checked: 0, pending: 0 };

  // Which (class, subject, period) lectures already have any attendance today?
  const marked = await Attendance.aggregate([
    { $match: { date, isLegacy: { $ne: true }, periodNumber: { $type: "number" } } },
    { $group: { _id: { c: "$classSectionId", s: "$subjectId", p: "$periodNumber" } } },
  ]);
  const markedKeys = new Set(marked.map((m) => `${m._id.c}:${m._id.s}:${m._id.p}`));
  const unmarked = due.filter(
    (slot) => !markedKeys.has(`${slot.classSectionId._id}:${slot.subjectId?._id || slot.subjectId}:${slot.periodNumber}`)
  );

  // Active substitutions (optional model) route the reminder to the substitute teacher.
  const substituteBySlot = new Map();
  const Substitution = getSubstitutionModel();
  if (Substitution && unmarked.length > 0) {
    try {
      const subs = await Substitution.collection
        .find({ timetableSlotId: { $in: unmarked.map((s) => s._id) }, status: "Active" })
        .toArray();
      for (const sub of subs) {
        if (sameDay(sub.date, date) && sub.substituteTeacherId) {
          substituteBySlot.set(String(sub.timetableSlotId), sub.substituteTeacherId);
        }
      }
    } catch (err) {
      console.error("[notify-scheduler] Substitution lookup failed:", err.message);
    }
  }

  let created = 0;
  for (const slot of unmarked) {
    const period = periodByNumber.get(slot.periodNumber);
    const code = slot.subjectId?.code || "Lecture";
    const subjectName = slot.subjectId?.name ? `${slot.subjectId.name} (${code})` : code;
    const cls = classLabel(slot.classSectionId);
    const substitute = substituteBySlot.get(String(slot._id));
    const teacherId = substitute || slot.teacherId;
    created += await notifyUsers([teacherId], {
      type: "PENDING_ATTENDANCE",
      title: `Attendance pending: ${code} · ${cls} · Period ${slot.periodNumber}`,
      message:
        `Attendance for ${subjectName}, ${cls}, Period ${slot.periodNumber}` +
        (period ? ` (${period.startTime}–${period.endTime})` : "") +
        ` on ${prettyDate(now)} has not been marked yet.` +
        (substitute ? " You are the substitute teacher for this lecture." : ""),
      link: "/attendance",
      severity: "warning",
      dedupeKey: `pending:${slot._id}:${date}`,
    });
  }
  return { created, checked: due.length, pending: unmarked.length };
}

// =====================================================================
// JOB: low attendance alerts for students (and their parents)
// =====================================================================
async function lowAttendance({ now = new Date() } = {}) {
  const settings = getSettings();
  const week = isoWeek(now);
  const rates = await computeStudentRates();
  const low = rates.filter((r) => r.total >= settings.lowAttendanceMinLectures && r.percentage < THRESHOLD);
  if (low.length === 0) return { created: 0, students: 0 };

  const students = await Student.find({ _id: { $in: low.map((r) => r.studentId) }, status: "Active" })
    .select("name rollNo userId")
    .lean();
  const studentById = new Map(students.map((s) => [String(s._id), s]));
  const parents = await User.find({ role: "parent", linkedStudentIds: { $in: students.map((s) => s._id) } })
    .select("_id linkedStudentIds")
    .lean();

  let created = 0;
  let notifiedStudents = 0;
  for (const r of low) {
    const stu = studentById.get(String(r.studentId));
    if (!stu) continue;
    notifiedStudents++;
    const pct = `${r.percentage}%`;
    const counts = `${r.attended} of ${r.total} lectures`;
    const recovery =
      r.needed > 0
        ? `Attend the next ${r.needed} lecture${r.needed === 1 ? "" : "s"} in a row to get back to ${THRESHOLD}%.`
        : `Keep attending to get back to ${THRESHOLD}%.`;
    const parentRecovery =
      r.needed > 0
        ? `${stu.name.split(" ")[0]} needs to attend the next ${r.needed} lecture${r.needed === 1 ? "" : "s"} in a row to reach ${THRESHOLD}%.`
        : `Regular attendance is needed to reach ${THRESHOLD}%.`;
    const dedupeKey = `low:${stu._id}:${week}`;

    if (stu.userId) {
      created += await notifyUsers([stu.userId], {
        type: "LOW_ATTENDANCE",
        title: `Low attendance: ${pct}`,
        message: `Your overall attendance is ${pct} (${counts}), below the required ${THRESHOLD}%. ${recovery}`,
        link: "/dashboard",
        severity: "danger",
        email: true,
        dedupeKey,
      });
    }
    const parentIds = parents
      .filter((p) => (p.linkedStudentIds || []).some((id) => String(id) === String(stu._id)))
      .map((p) => p._id);
    if (parentIds.length > 0) {
      created += await notifyUsers(parentIds, {
        type: "LOW_ATTENDANCE",
        title: `Low attendance: ${stu.name} (${pct})`,
        message: `${stu.name} (${stu.rollNo}) has an overall attendance of ${pct} (${counts}), below the required ${THRESHOLD}%. ${parentRecovery}`,
        link: "/dashboard",
        severity: "danger",
        email: true,
        dedupeKey,
      });
    }
  }
  return { created, students: notifiedStudents };
}

// =====================================================================
// JOB: daily summary for admins
// =====================================================================
async function dailySummary({ now = new Date(), force = false } = {}) {
  const settings = getSettings();
  if (!force && now.getHours() < settings.summaryHour) return { created: 0, skipped: "before summary hour" };
  const date = localYmd(now);
  const dayOfWeek = DAYS[now.getDay()];
  const session = await getCurrentSession();

  const [statusRows, markedLectures, breakPeriods] = await Promise.all([
    Attendance.aggregate([
      { $match: { date, isLegacy: { $ne: true } } },
      { $group: { _id: "$status", n: { $sum: 1 } } },
    ]),
    Attendance.aggregate([
      { $match: { date, isLegacy: { $ne: true }, periodNumber: { $type: "number" } } },
      { $group: { _id: { c: "$classSectionId", s: "$subjectId", p: "$periodNumber" } } },
      { $count: "n" },
    ]),
    PeriodSlot.find({ isBreak: true }).distinct("periodNumber"),
  ]);
  const byStatus = Object.fromEntries(statusRows.map((r) => [r._id, r.n]));
  const total = statusRows.reduce((a, r) => a + r.n, 0);
  const attended = (byStatus.Present || 0) + (byStatus.Late || 0);
  const absent = byStatus.Absent || 0;
  const rate = total > 0 ? Number(((attended / total) * 100).toFixed(1)) : 0;
  const lecturesMarked = markedLectures[0]?.n || 0;
  const scheduled =
    session && dayOfWeek !== "Sunday"
      ? await TimetableSlot.countDocuments({
          academicSessionId: session._id,
          dayOfWeek,
          status: "Active",
          periodNumber: { $nin: breakPeriods },
        })
      : 0;
  const rates = await computeStudentRates();
  const activeIds = new Set(
    (await Student.find({ status: "Active" }).select("_id").lean()).map((s) => String(s._id))
  );
  const defaulters = rates.filter((r) => r.total > 0 && r.percentage < THRESHOLD && activeIds.has(String(r.studentId))).length;

  // No lectures scheduled and nothing marked (weekend/holiday): skip the automatic summary
  if (!force && total === 0 && scheduled === 0) return { created: 0, skipped: "no lectures today" };

  const message =
    total > 0
      ? `${prettyDate(now)}: ${rate}% attendance across ${total} records. ${lecturesMarked} of ${scheduled} scheduled lectures marked, ${absent} absences. ${defaulters} student${defaulters === 1 ? "" : "s"} currently below ${THRESHOLD}%.`
      : `${prettyDate(now)}: no attendance was marked (${scheduled} lectures scheduled). ${defaulters} student${defaulters === 1 ? "" : "s"} currently below ${THRESHOLD}%.`;

  const severity = total === 0 || (scheduled > 0 && lecturesMarked < scheduled) ? "warning" : "info";
  const created = await notifyRole("admin", {
    type: "DAILY_SUMMARY",
    title: `Daily attendance summary · ${date}`,
    message,
    link: "/analytics",
    severity,
    email: true,
    dedupeKey: `summary:${date}`,
  });
  return { created, date, rate, records: total, lecturesMarked, scheduled, absent, defaulters };
}

const jobs = { pendingAttendance, lowAttendance, dailySummary };

/**
 * Run one job now.
 * @param {"pendingAttendance"|"lowAttendance"|"dailySummary"} name
 * @param {{now?:Date, force?:boolean}} [options] force: run dailySummary even before the summary hour
 * @returns {Promise<{job:string, created:number}>}
 */
async function runJob(name, options = {}) {
  const job = jobs[name];
  if (!job) throw new Error(`Unknown notification job '${name}'`);
  const now = options.now instanceof Date ? options.now : new Date();
  const result = await job({ ...options, now });
  const at = new Date().toISOString();
  if (!result.skipped) lastRuns[name] = at;
  lastResults[name] = { ...result, at };
  if (result.created > 0 || options.verbose) {
    console.log(`[notify-scheduler] ${name}: ${result.created} notification(s) created`);
  }
  return { job: name, ...result };
}

// Low-attendance alerts are weekly, so the periodic tick only evaluates them once per local day.
let lastLowAttendanceDay = null;

async function tick() {
  if (ticking) return;
  ticking = true;
  const now = new Date();
  try {
    await runJob("pendingAttendance", { now });
    const today = localYmd(now);
    if (lastLowAttendanceDay !== today) {
      await runJob("lowAttendance", { now });
      lastLowAttendanceDay = today;
    }
    await runJob("dailySummary", { now });
  } catch (err) {
    console.error("[notify-scheduler] tick failed:", err.message);
  } finally {
    ticking = false;
  }
}

function startScheduler() {
  if (process.env.NODE_ENV === "test") return false;
  const settings = getSettings();
  if (!settings.enabled) {
    console.log("[notify-scheduler] disabled (NOTIFY_SCHEDULER_ENABLED=false)");
    return false;
  }
  if (timer) return true;
  timer = setInterval(tick, settings.intervalMinutes * 60 * 1000);
  firstTimer = setTimeout(tick, 5000); // first pass shortly after boot
  console.log(`[notify-scheduler] started (every ${settings.intervalMinutes} min, summary after ${settings.summaryHour}:00)`);
  return true;
}

function stopScheduler() {
  if (timer) clearInterval(timer);
  if (firstTimer) clearTimeout(firstTimer);
  timer = null;
  firstTimer = null;
}

function getStatus() {
  return {
    schedulerRunning: Boolean(timer),
    lastRuns: { ...lastRuns },
    lastResults: { ...lastResults },
    settings: getSettings(),
  };
}

module.exports = {
  startScheduler,
  stopScheduler,
  runJob,
  jobs,
  getStatus,
  getSettings,
  computeStudentRates,
  isoWeek,
  localYmd,
};
