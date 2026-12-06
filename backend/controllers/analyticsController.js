/**
 * Advanced Analytics & Reports Controller
 * File: backend/controllers/analyticsController.js
 *
 * Read-only analytics over period-wise attendance, computed with MongoDB
 * aggregation pipelines. Attendance rules mirror the rest of the app
 * (see periodAttendanceController.calculateAttendanceStats):
 *   - conducted  = non-legacy period records
 *   - attended   = Present + Late (Excused counts as conducted, not attended)
 *   - percentage = attended / conducted x 100 (rounded to 2 dp)
 *   - defaulter  = percentage < 75
 *   - lectures needed to reach 75% = max(0, ceil(3T - 4A))
 *
 * Scoping: admin sees everything; a teacher sees only (class, subject)
 * pairs covered by one of their Active TeacherAssignments.
 */
const mongoose = require("mongoose");
const Attendance = require("../models/Attendance");
const Student = require("../models/Student");
const ClassSection = require("../models/ClassSection");
const Subject = require("../models/Subject");
const AcademicSession = require("../models/AcademicSession");
const TeacherAssignment = require("../models/TeacherAssignment");
const TimetableSlot = require("../models/TimetableSlot");
const { isValidObjectId } = require("../utils/validators");

const THRESHOLD = 75;
const DAY_MS = 24 * 60 * 60 * 1000;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const MONTH_NAMES = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const WEEKDAY_NAMES = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const WEEKDAY_ORDER = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const LOW_ATTENDANCE_CAP = 100;
const PREDICTIONS_CAP = 200;
const RECENT_WINDOW_DAYS = 14;
const TREND_DELTA = 5; // percentage points needed to call a trend up/down

// ---------------------------------------------------------------------
// Small helpers
// ---------------------------------------------------------------------
function todayString() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

function toDateString(value) {
  if (!value) return null;
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return null;
  return d.toISOString().slice(0, 10);
}

function isValidDateString(s) {
  if (typeof s !== "string" || !DATE_RE.test(s)) return false;
  const d = new Date(`${s}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
}

function addDays(dateStr, n) {
  const d = new Date(`${dateStr}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

function daysBetween(a, b) {
  return Math.round((new Date(`${b}T00:00:00Z`) - new Date(`${a}T00:00:00Z`)) / DAY_MS);
}

function pct(attended, total) {
  return total > 0 ? Number(((attended / total) * 100).toFixed(2)) : 0;
}

function neededFor75(attended, total) {
  return Math.max(0, Math.ceil(3 * total - 4 * attended));
}

function monthLabel(month) {
  const [y, m] = month.split("-");
  return `${MONTH_NAMES[Number(m) - 1]} ${y}`;
}

function weekdayOf(dateStr) {
  return WEEKDAY_NAMES[new Date(`${dateStr}T00:00:00Z`).getUTCDay()];
}

function oid(id) {
  return new mongoose.Types.ObjectId(String(id));
}

// $sum expressions shared by several $group stages
const attendedExpr = { $sum: { $cond: [{ $in: ["$status", ["Present", "Late"]] }, 1, 0] } };
const statusSum = (status) => ({ $sum: { $cond: [{ $eq: ["$status", status] }, 1, 0] } });

// ---------------------------------------------------------------------
// Scope resolution (shared by all endpoints)
// ---------------------------------------------------------------------
async function resolveSession(academicSessionId) {
  if (academicSessionId) {
    return AcademicSession.findById(academicSessionId).lean();
  }
  return (
    (await AcademicSession.findOne({ isCurrent: true }).lean()) ||
    (await AcademicSession.findOne({ status: "Active" }).sort({ startDate: -1 }).lean())
  );
}

/**
 * Returns the teacher's Active (classSectionId, subjectId) pairs, optionally
 * restricted to one academic session.
 */
async function getTeacherPairs(teacherId, sessionId) {
  const query = { teacherId, status: "Active" };
  if (sessionId) query.academicSessionId = sessionId;
  const assignments = await TeacherAssignment.find(query).select("classSectionId subjectId").lean();
  const seen = new Set();
  const pairs = [];
  for (const a of assignments) {
    if (!a.classSectionId || !a.subjectId) continue;
    const key = `${a.classSectionId}_${a.subjectId}`;
    if (seen.has(key)) continue;
    seen.add(key);
    pairs.push({ classSectionId: a.classSectionId, subjectId: a.subjectId });
  }
  return pairs;
}

/**
 * Builds the base $match conditions (without the date range) for the
 * requested filters + role scope. Returns { error } on validation/scope failure.
 */
async function buildScope(req, session) {
  const { classSectionId, subjectId } = req.query;
  const and = [{ isLegacy: { $ne: true } }];

  if (session) {
    // Records carry academicSessionId; fall back to the class's session for older rows.
    const sessionClassIds = await ClassSection.find({ academicSessionId: session._id }).distinct("_id");
    and.push({
      $or: [
        { academicSessionId: session._id },
        { academicSessionId: null, classSectionId: { $in: sessionClassIds } },
      ],
    });
  }
  if (classSectionId) and.push({ classSectionId: oid(classSectionId) });
  if (subjectId) and.push({ subjectId: oid(subjectId) });

  let pairs = null;
  if (req.user.role === "teacher") {
    pairs = await getTeacherPairs(req.user.userId, session ? session._id : null);
    if (classSectionId && !pairs.some((p) => String(p.classSectionId) === String(classSectionId))) {
      return { error: { status: 403, message: "Forbidden. You are not assigned to this class section." } };
    }
    if (subjectId && !pairs.some((p) => String(p.subjectId) === String(subjectId))) {
      return { error: { status: 403, message: "Forbidden. You are not assigned to this subject." } };
    }
    if (pairs.length === 0) {
      and.push({ _id: null }); // matches nothing
    } else {
      and.push({ $or: pairs.map((p) => ({ classSectionId: p.classSectionId, subjectId: p.subjectId })) });
    }
  }

  return { and, pairs };
}

function validateIdsQuery(query) {
  for (const key of ["academicSessionId", "classSectionId", "subjectId"]) {
    if (query[key] && !isValidObjectId(query[key])) {
      return `Invalid ${key} format.`;
    }
  }
  for (const key of ["from", "to"]) {
    if (query[key] && !isValidDateString(query[key])) {
      return `Invalid ${key} date. Expected YYYY-MM-DD.`;
    }
  }
  return null;
}

// ---------------------------------------------------------------------
// GET /api/analytics/overview
// ---------------------------------------------------------------------
exports.getOverview = async (req, res) => {
  try {
    const validationError = validateIdsQuery(req.query);
    if (validationError) return res.status(400).json({ message: validationError });

    const session = await resolveSession(req.query.academicSessionId);
    if (req.query.academicSessionId && !session) {
      return res.status(404).json({ message: "Academic session not found." });
    }

    const today = todayString();
    const sessionStart = session ? toDateString(session.startDate) : null;
    const sessionEnd = session ? toDateString(session.endDate) : null;
    const to = req.query.to || today;
    const from = req.query.from || sessionStart || addDays(to, -90);
    if (from > to) {
      return res.status(400).json({ message: "The from date must be on or before the to date." });
    }

    const scope = await buildScope(req, session);
    if (scope.error) return res.status(scope.error.status).json({ message: scope.error.message });

    const match = { $and: [...scope.and, { date: { $gte: from, $lte: to } }] };

    // Windows used for trend detection: last 14 days ending at the reference
    // date (the earlier of `to` and today) vs. the 14 days before that.
    const refDate = to < today ? to : today;
    const recentFrom = addDays(refDate, -(RECENT_WINDOW_DAYS - 1));
    const prevFrom = addDays(recentFrom, -RECENT_WINDOW_DAYS);
    const prevTo = addDays(recentFrom, -1);
    const inWindow = (a, b) => ({ $and: [{ $gte: ["$date", a] }, { $lte: ["$date", b] }] });

    // Previous equal-length period for the KPI delta
    const spanDays = daysBetween(from, to) + 1;
    const prevPeriodTo = addDays(from, -1);
    const prevPeriodFrom = addDays(from, -spanDays);

    const [facetResult] = await Attendance.aggregate([
      { $match: match },
      {
        $facet: {
          daily: [
            {
              $group: {
                _id: "$date",
                total: { $sum: 1 },
                attended: attendedExpr,
                present: statusSum("Present"),
                late: statusSum("Late"),
                absent: statusSum("Absent"),
                excused: statusSum("Excused"),
              },
            },
            { $sort: { _id: 1 } },
          ],
          lectures: [
            {
              $group: {
                _id: { c: "$classSectionId", s: "$subjectId", d: "$date", p: "$periodNumber" },
              },
            },
            { $group: { _id: { c: "$_id.c", s: "$_id.s" }, conducted: { $sum: 1 } } },
          ],
          subjectStudents: [
            {
              $group: {
                _id: { s: "$subjectId", st: "$studentId" },
                total: { $sum: 1 },
                attended: attendedExpr,
              },
            },
            {
              $group: {
                _id: "$_id.s",
                total: { $sum: "$total" },
                attended: { $sum: "$attended" },
                students: { $sum: 1 },
                defaulters: {
                  $sum: {
                    $cond: [
                      { $lt: [{ $round: [{ $multiply: [{ $divide: ["$attended", "$total"] }, 100] }, 2] }, THRESHOLD] },
                      1,
                      0,
                    ],
                  },
                },
              },
            },
          ],
          students: [
            {
              $group: {
                _id: "$studentId",
                classSectionId: { $last: "$classSectionId" },
                total: { $sum: 1 },
                attended: attendedExpr,
                recentTotal: { $sum: { $cond: [inWindow(recentFrom, refDate), 1, 0] } },
                recentAttended: {
                  $sum: {
                    $cond: [
                      { $and: [inWindow(recentFrom, refDate), { $in: ["$status", ["Present", "Late"]] }] },
                      1,
                      0,
                    ],
                  },
                },
                prevTotal: { $sum: { $cond: [inWindow(prevFrom, prevTo), 1, 0] } },
                prevAttended: {
                  $sum: {
                    $cond: [
                      { $and: [inWindow(prevFrom, prevTo), { $in: ["$status", ["Present", "Late"]] }] },
                      1,
                      0,
                    ],
                  },
                },
              },
            },
          ],
        },
      },
    ]);

    const prevAgg = await Attendance.aggregate([
      { $match: { $and: [...scope.and, { date: { $gte: prevPeriodFrom, $lte: prevPeriodTo } }] } },
      { $group: { _id: null, total: { $sum: 1 }, attended: attendedExpr } },
    ]);

    const daily = facetResult.daily;
    const lectures = facetResult.lectures;
    const studentRows = facetResult.students;

    // ---------------- KPIs ----------------
    const totals = { total: 0, attended: 0, present: 0, late: 0, absent: 0, excused: 0 };
    for (const d of daily) {
      for (const k of Object.keys(totals)) totals[k] += d[k];
    }
    const conductedLectures = lectures.reduce((sum, l) => sum + l.conducted, 0);
    const overallRate = pct(totals.attended, totals.total);

    // ---------------- Monthly / daily / weekday ----------------
    const monthMap = new Map();
    const weekdayMap = new Map();
    for (const d of daily) {
      const month = d._id.slice(0, 7);
      if (!monthMap.has(month)) {
        monthMap.set(month, { month, label: monthLabel(month), present: 0, late: 0, absent: 0, excused: 0, total: 0, attended: 0 });
      }
      const m = monthMap.get(month);
      m.present += d.present;
      m.late += d.late;
      m.absent += d.absent;
      m.excused += d.excused;
      m.total += d.total;
      m.attended += d.attended;

      const wd = weekdayOf(d._id);
      if (!weekdayMap.has(wd)) weekdayMap.set(wd, { day: wd, total: 0, attended: 0 });
      weekdayMap.get(wd).total += d.total;
      weekdayMap.get(wd).attended += d.attended;
    }

    const monthly = [...monthMap.values()]
      .sort((a, b) => a.month.localeCompare(b.month))
      .map(({ attended, ...m }) => ({ ...m, rate: pct(attended, m.total) }));

    const dailyFrom = addDays(to, -29);
    const dailySeries = daily
      .filter((d) => d._id >= dailyFrom)
      .map((d) => ({ date: d._id, rate: pct(d.attended, d.total), total: d.total }));

    const weekday = WEEKDAY_ORDER.filter((w) => weekdayMap.has(w)).map((w) => {
      const e = weekdayMap.get(w);
      return { day: w, rate: pct(e.attended, e.total), total: e.total };
    });

    // ---------------- Lookups ----------------
    const studentIds = studentRows.map((s) => s._id);
    const subjectIds = facetResult.subjectStudents.map((s) => s._id).filter(Boolean);
    const classIds = [
      ...new Set(
        [...lectures.map((l) => l._id.c), ...studentRows.map((s) => s.classSectionId)]
          .filter(Boolean)
          .map(String)
      ),
    ];

    const [studentDocs, subjectDocs, classDocs] = await Promise.all([
      Student.find({ _id: { $in: studentIds } }).select("name rollNo className classSectionId").lean(),
      Subject.find({ _id: { $in: subjectIds } }).select("name code").lean(),
      ClassSection.find({ _id: { $in: classIds } }).select("name section").lean(),
    ]);
    const studentById = new Map(studentDocs.map((s) => [String(s._id), s]));
    const subjectById = new Map(subjectDocs.map((s) => [String(s._id), s]));
    const classById = new Map(classDocs.map((c) => [String(c._id), c]));

    // ---------------- Subjects ----------------
    const conductedBySubject = new Map();
    const conductedByClass = new Map();
    for (const l of lectures) {
      const s = String(l._id.s);
      const c = String(l._id.c);
      conductedBySubject.set(s, (conductedBySubject.get(s) || 0) + l.conducted);
      conductedByClass.set(c, (conductedByClass.get(c) || 0) + l.conducted);
    }

    const subjects = facetResult.subjectStudents
      .map((row) => {
        const sub = subjectById.get(String(row._id));
        return {
          subjectId: row._id,
          code: sub ? sub.code : "N/A",
          name: sub ? sub.name : "Unassigned",
          conducted: conductedBySubject.get(String(row._id)) || 0,
          records: row.total,
          attended: row.attended,
          students: row.students,
          rate: pct(row.attended, row.total),
          defaulters: row.defaulters,
        };
      })
      .sort((a, b) => a.code.localeCompare(b.code));

    // ---------------- Students, classes, defaulters ----------------
    const classAgg = new Map();
    const studentStats = studentRows.map((row) => {
      const doc = studentById.get(String(row._id));
      const classId = String((doc && doc.classSectionId) || row.classSectionId || "");
      const cls = classById.get(classId);
      const rate = pct(row.attended, row.total);
      const isDefaulter = rate < THRESHOLD;

      if (!classAgg.has(classId)) classAgg.set(classId, { students: 0, defaulters: 0, total: 0, attended: 0 });
      const ca = classAgg.get(classId);
      ca.students += 1;
      ca.total += row.total;
      ca.attended += row.attended;
      if (isDefaulter) ca.defaulters += 1;

      return {
        studentId: row._id,
        name: doc ? doc.name : "Unknown student",
        rollNo: doc ? doc.rollNo : "",
        classSectionId: classId || null,
        className: cls ? cls.name : (doc && doc.className) || "",
        attended: row.attended,
        conducted: row.total,
        rate,
        isDefaulter,
        needed: isDefaulter ? neededFor75(row.attended, row.total) : 0,
        recentTotal: row.recentTotal,
        recentAttended: row.recentAttended,
        prevTotal: row.prevTotal,
        prevAttended: row.prevAttended,
      };
    });

    const defaulters = studentStats.filter((s) => s.isDefaulter);
    const lowAttendance = defaulters
      .slice()
      .sort((a, b) => a.rate - b.rate || a.name.localeCompare(b.name))
      .slice(0, LOW_ATTENDANCE_CAP)
      .map(({ studentId, name, rollNo, className, classSectionId, attended, conducted, rate, needed }) => ({
        studentId, name, rollNo, className, classSectionId, attended, conducted, rate, needed,
      }));

    const classes = [...classAgg.entries()]
      .filter(([id]) => id)
      .map(([id, agg]) => {
        const cls = classById.get(id);
        return {
          classSectionId: id,
          name: cls ? cls.name : "Unknown class",
          students: agg.students,
          rate: pct(agg.attended, agg.total),
          defaulters: agg.defaulters,
          conducted: conductedByClass.get(id) || 0,
          records: agg.total,
        };
      })
      .sort((a, b) => a.name.localeCompare(b.name));

    // ---------------- Predictions ----------------
    const predictions = await buildPredictions({
      studentStats,
      session,
      sessionEnd,
      today,
      subjectId: req.query.subjectId,
      pairs: scope.pairs,
    });

    // ---------------- Previous period ----------------
    const prev = prevAgg[0];
    const previousRate = prev && prev.total > 0 ? pct(prev.attended, prev.total) : null;

    res.status(200).json({
      filters: {
        academicSessionId: session ? session._id : null,
        sessionName: session ? session.name : null,
        sessionStart,
        sessionEnd,
        classSectionId: req.query.classSectionId || null,
        subjectId: req.query.subjectId || null,
        from,
        to,
        previousPeriod: { from: prevPeriodFrom, to: prevPeriodTo },
        threshold: THRESHOLD,
      },
      kpis: {
        conductedLectures,
        records: totals.total,
        attended: totals.attended,
        overallRate,
        presentRate: pct(totals.present, totals.total),
        presentCount: totals.present,
        lateCount: totals.late,
        absentCount: totals.absent,
        excusedCount: totals.excused,
        studentsTracked: studentStats.length,
        defaultersCount: defaulters.length,
        previousRate,
        rateChange: previousRate === null ? null : Number((overallRate - previousRate).toFixed(2)),
      },
      monthly,
      daily: dailySeries,
      weekday,
      subjects,
      classes,
      lowAttendance,
      lowAttendanceTotal: defaulters.length,
      predictions,
    });
  } catch (error) {
    console.error("Analytics overview error:", error);
    res.status(500).json({ message: "Error generating analytics overview.", error: error.message });
  }
};

/**
 * Projects each student's end-of-term attendance.
 *   remaining   = weekly timetable slots for the student's class (within scope)
 *                 x weeks left until the session end date
 *   projected   = (attended + recentRate x remaining) / (conducted + remaining)
 *   recentRate  = attendance over the last 14 days (falls back to current rate)
 *   trend       = recent 14 days vs previous 14 days (+/- 5 points)
 */
async function buildPredictions({ studentStats, session, sessionEnd, today, subjectId, pairs }) {
  const weeksRemaining =
    sessionEnd && sessionEnd > today ? Number((daysBetween(today, sessionEnd) / 7).toFixed(2)) : 0;

  // Weekly slot counts per class (respecting subject filter and teacher scope)
  const weeklyByClass = new Map();
  const classIds = [...new Set(studentStats.map((s) => s.classSectionId).filter(Boolean))];
  if (classIds.length > 0 && weeksRemaining > 0) {
    const slotMatch = { classSectionId: { $in: classIds.map(oid) }, status: "Active" };
    if (session) slotMatch.academicSessionId = session._id;
    if (subjectId) slotMatch.subjectId = oid(subjectId);
    if (pairs) {
      slotMatch.$or = pairs.length
        ? pairs.map((p) => ({ classSectionId: p.classSectionId, subjectId: p.subjectId }))
        : [{ _id: null }];
    }
    const slotCounts = await TimetableSlot.aggregate([
      { $match: slotMatch },
      { $group: { _id: "$classSectionId", slots: { $sum: 1 } } },
    ]);
    for (const row of slotCounts) weeklyByClass.set(String(row._id), row.slots);
  }

  let projAttended = 0;
  let projConducted = 0;
  const riskOrder = { high: 0, medium: 1, low: 2 };
  const counts = { high: 0, medium: 0, low: 0 };

  const students = studentStats.map((s) => {
    const weeklySlots = weeklyByClass.get(String(s.classSectionId)) || 0;
    const remainingLectures = Math.round(weeklySlots * weeksRemaining);
    const recentRate = s.recentTotal > 0 ? pct(s.recentAttended, s.recentTotal) : null;
    const previousRate = s.prevTotal > 0 ? pct(s.prevAttended, s.prevTotal) : null;

    let trend = "flat";
    if (recentRate !== null && previousRate !== null) {
      if (recentRate - previousRate >= TREND_DELTA) trend = "up";
      else if (previousRate - recentRate >= TREND_DELTA) trend = "down";
    }

    const fraction = recentRate !== null ? s.recentAttended / s.recentTotal : s.conducted > 0 ? s.attended / s.conducted : 0;
    const expectedAttended = s.attended + fraction * remainingLectures;
    const expectedConducted = s.conducted + remainingLectures;
    const projectedRate = expectedConducted > 0 ? Number(((expectedAttended / expectedConducted) * 100).toFixed(2)) : 0;
    const risk = projectedRate < 65 ? "high" : projectedRate < THRESHOLD ? "medium" : "low";

    projAttended += expectedAttended;
    projConducted += expectedConducted;
    counts[risk] += 1;

    return {
      studentId: s.studentId,
      name: s.name,
      rollNo: s.rollNo,
      className: s.className,
      attended: s.attended,
      conducted: s.conducted,
      currentRate: s.rate,
      recentRate,
      previousRate,
      trend,
      remainingLectures,
      projectedRate,
      risk,
    };
  });

  students.sort(
    (a, b) => riskOrder[a.risk] - riskOrder[b.risk] || a.projectedRate - b.projectedRate || a.name.localeCompare(b.name)
  );

  return {
    method:
      "Projected rate = (attended + recent 14-day rate x remaining lectures) / (conducted + remaining lectures). " +
      "Remaining lectures = weekly timetable slots x weeks left in the session.",
    sessionEnd,
    weeksRemaining,
    recentWindow: { days: RECENT_WINDOW_DAYS },
    projectedOverallRate: projConducted > 0 ? Number(((projAttended / projConducted) * 100).toFixed(2)) : 0,
    riskCounts: counts,
    total: students.length,
    students: students.slice(0, PREDICTIONS_CAP),
  };
}

// ---------------------------------------------------------------------
// GET /api/analytics/student/:studentId  — weekly trend for one student
// ---------------------------------------------------------------------
exports.getStudentTrend = async (req, res) => {
  try {
    const { studentId } = req.params;
    if (!isValidObjectId(studentId)) return res.status(400).json({ message: "Invalid studentId format." });
    const validationError = validateIdsQuery(req.query);
    if (validationError) return res.status(400).json({ message: validationError });

    const student = await Student.findById(studentId).select("name rollNo className classSectionId academicSessionId").lean();
    if (!student) return res.status(404).json({ message: "Student not found." });

    const session = await resolveSession(req.query.academicSessionId);
    const and = [{ studentId: student._id }, { isLegacy: { $ne: true } }];
    if (session) {
      and.push({
        $or: [{ academicSessionId: session._id }, { academicSessionId: null }],
      });
    }
    if (req.query.subjectId) and.push({ subjectId: oid(req.query.subjectId) });
    if (req.query.from) and.push({ date: { $gte: req.query.from } });
    if (req.query.to) and.push({ date: { $lte: req.query.to } });

    if (req.user.role === "teacher") {
      const pairs = await getTeacherPairs(req.user.userId, session ? session._id : null);
      const classPairs = pairs.filter((p) => String(p.classSectionId) === String(student.classSectionId));
      if (classPairs.length === 0) {
        return res.status(403).json({ message: "Forbidden. You are not assigned to this student's class." });
      }
      and.push({ $or: classPairs.map((p) => ({ classSectionId: p.classSectionId, subjectId: p.subjectId })) });
    }

    const [result] = await Attendance.aggregate([
      { $match: { $and: and } },
      {
        $facet: {
          daily: [
            { $group: { _id: "$date", total: { $sum: 1 }, attended: attendedExpr } },
            { $sort: { _id: 1 } },
          ],
          subjects: [{ $group: { _id: "$subjectId", total: { $sum: 1 }, attended: attendedExpr } }],
        },
      },
    ]);

    // Bucket days into Monday-start weeks
    const weekMap = new Map();
    for (const d of result.daily) {
      const dow = new Date(`${d._id}T00:00:00Z`).getUTCDay();
      const weekStart = addDays(d._id, -((dow + 6) % 7));
      if (!weekMap.has(weekStart)) weekMap.set(weekStart, { total: 0, attended: 0 });
      weekMap.get(weekStart).total += d.total;
      weekMap.get(weekStart).attended += d.attended;
    }
    let cumTotal = 0;
    let cumAttended = 0;
    const weekly = [...weekMap.entries()]
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([weekStart, w]) => {
        cumTotal += w.total;
        cumAttended += w.attended;
        const [, m, d] = weekStart.split("-");
        return {
          weekStart,
          label: `${Number(d)} ${MONTH_NAMES[Number(m) - 1]}`,
          total: w.total,
          attended: w.attended,
          rate: pct(w.attended, w.total),
          cumulativeRate: pct(cumAttended, cumTotal),
        };
      });

    const subjectDocs = await Subject.find({ _id: { $in: result.subjects.map((s) => s._id).filter(Boolean) } })
      .select("name code")
      .lean();
    const subById = new Map(subjectDocs.map((s) => [String(s._id), s]));

    res.status(200).json({
      student: { id: student._id, name: student.name, rollNo: student.rollNo, className: student.className },
      overall: {
        conducted: cumTotal,
        attended: cumAttended,
        rate: pct(cumAttended, cumTotal),
        needed: pct(cumAttended, cumTotal) < THRESHOLD ? neededFor75(cumAttended, cumTotal) : 0,
      },
      weekly,
      subjects: result.subjects
        .map((s) => ({
          subjectId: s._id,
          code: subById.get(String(s._id))?.code || "N/A",
          name: subById.get(String(s._id))?.name || "Unassigned",
          conducted: s.total,
          attended: s.attended,
          rate: pct(s.attended, s.total),
        }))
        .sort((a, b) => a.code.localeCompare(b.code)),
    });
  } catch (error) {
    console.error("Analytics student trend error:", error);
    res.status(500).json({ message: "Error generating student trend.", error: error.message });
  }
};

// Exposed for unit testing
exports._helpers = { pct, neededFor75, addDays, monthLabel };
