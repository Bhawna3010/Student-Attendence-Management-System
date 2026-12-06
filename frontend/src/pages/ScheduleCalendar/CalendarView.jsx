import { useEffect, useMemo, useState } from "react";
import {
  CalendarDays,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  CircleAlert,
  Coffee,
  MapPin,
  School,
  User,
} from "lucide-react";
import OccurrenceModal from "./OccurrenceModal";
import {
  addDays,
  apiRequest,
  formatRange,
  formatShortDate,
  mondayOf,
  subjectTone,
  todayYmd,
} from "./scheduleUtils";

function useIsNarrow(maxWidth = 760) {
  const query = `(max-width: ${maxWidth - 0.02}px)`;
  const [narrow, setNarrow] = useState(() => typeof window !== "undefined" && window.matchMedia(query).matches);
  useEffect(() => {
    const mq = window.matchMedia(query);
    const onChange = (e) => setNarrow(e.matches);
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  }, [query]);
  return narrow;
}

function OccurrenceBlock({ o, showClass, showTeacher, onOpen, compact = false }) {
  const subbed = Boolean(o.substitution);
  return (
    <button
      type="button"
      className={`sc-occ ${subjectTone(o.subject?.id)} ${subbed ? "is-subbed" : ""} ${compact ? "is-compact" : ""}`}
      onClick={() => onOpen(o)}
      aria-label={`${o.subject?.name}, ${o.class?.name}, ${o.teacher?.name}${subbed ? ", substitute" : ""}`}
    >
      {o.attendanceMarked && (
        <span className="sc-occ-check" title="Attendance marked">
          <CheckCircle2 size={14} />
        </span>
      )}
      <span className="sc-occ-subject">
        {o.subject?.name}
        {o.subject?.code && <span className="sc-occ-code"> {o.subject.code}</span>}
      </span>
      {subbed && (
        <span className="sc-occ-sub">
          <span className="ui-badge ui-badge-warning sc-occ-badge">Substitute</span>
          <span className="sc-ellipsis">for {o.originalTeacher?.name}</span>
        </span>
      )}
      <span className="sc-occ-meta">
        {showClass && (
          <span>
            <School size={12} />
            <span className="sc-ellipsis">{o.class?.name}</span>
          </span>
        )}
        {(showTeacher || subbed) && (
          <span>
            <User size={12} />
            <span className="sc-ellipsis">{o.teacher?.name}</span>
          </span>
        )}
        <span>
          <MapPin size={12} />
          <span className="sc-ellipsis">{o.roomNo}</span>
        </span>
      </span>
    </button>
  );
}

export default function CalendarView({ isAdmin, isTeacher, userId, onNotice }) {
  const today = todayYmd();
  const narrow = useIsNarrow();

  const [weekStart, setWeekStart] = useState(() => mondayOf(today));
  const [mode, setMode] = useState(isAdmin ? "class" : "mine"); // mine | class | teacher
  const [classId, setClassId] = useState("");
  const [teacherId, setTeacherId] = useState("");
  const [classes, setClasses] = useState([]);
  const [teachers, setTeachers] = useState([]);
  const [data, setData] = useState(null);
  const [loadedKey, setLoadedKey] = useState("");
  const [error, setError] = useState("");
  const [reload, setReload] = useState(0);
  const [selected, setSelected] = useState(null);
  const [mobileDay, setMobileDay] = useState(() => {
    const idx = Math.max(0, Math.min(5, (new Date(`${today}T00:00:00Z`).getUTCDay() + 6) % 7));
    return idx;
  });

  const weekEnd = addDays(weekStart, 5);

  // Filter options
  useEffect(() => {
    let ignore = false;
    const load = async () => {
      try {
        if (isAdmin) {
          const [cls, users] = await Promise.all([
            apiRequest("/api/academic/classes"),
            apiRequest("/api/admin/users").catch(() => []),
          ]);
          if (ignore) return;
          const active = (Array.isArray(cls) ? cls : []).filter((c) => c.status !== "Archived");
          setClasses(active.map((c) => ({ id: c._id, name: c.name })));
          const list = Array.isArray(users) ? users : users?.users || [];
          setTeachers(list.filter((u) => u.role === "teacher" && u.isApproved !== false).map((u) => ({ id: u._id, name: u.name })));
          if (active[0]) setClassId((prev) => prev || active[0]._id);
        } else {
          const slots = await apiRequest("/api/timetable");
          if (ignore) return;
          const seen = new Map();
          (Array.isArray(slots) ? slots : []).forEach((s) => {
            if (s.classSectionId?._id && !seen.has(s.classSectionId._id)) seen.set(s.classSectionId._id, s.classSectionId.name);
          });
          const list = [...seen].map(([id, name]) => ({ id, name })).sort((a, b) => a.name.localeCompare(b.name));
          setClasses(list);
          if (list[0]) setClassId((prev) => prev || list[0].id);
        }
      } catch {
        // Filters are optional; the calendar still loads the default view
      }
    };
    load();
    return () => {
      ignore = true;
    };
  }, [isAdmin]);

  // Calendar data
  const query = useMemo(() => {
    const q = { from: weekStart, to: addDays(weekStart, 5) };
    if (mode === "class" && classId) q.classSectionId = classId;
    if (mode === "teacher" && teacherId) q.teacherId = teacherId;
    return q;
  }, [weekStart, mode, classId, teacherId]);
  const requestKey = `${JSON.stringify(query)}#${reload}`;
  const loading = loadedKey !== requestKey;

  useEffect(() => {
    let ignore = false;
    apiRequest("/api/substitutions/calendar", { query })
      .then((res) => {
        if (ignore) return;
        setData(res);
        setError("");
        setLoadedKey(requestKey);
      })
      .catch((err) => {
        if (ignore) return;
        setError(err.message || "Could not load the schedule.");
        setLoadedKey(requestKey);
      });
    return () => {
      ignore = true;
    };
  }, [query, requestKey]);

  const occByCell = useMemo(() => {
    const map = new Map();
    (data?.occurrences || []).forEach((o) => {
      const key = `${o.date}|${o.periodNumber}`;
      if (!map.has(key)) map.set(key, []);
      map.get(key).push(o);
    });
    return map;
  }, [data]);

  const dates = data?.dates?.length ? data.dates : Array.from({ length: 6 }, (_, i) => addDays(weekStart, i));
  const periods = data?.periods || [];
  const occurrences = data?.occurrences || [];
  const subCount = occurrences.filter((o) => o.substitution).length;
  const markedCount = occurrences.filter((o) => o.attendanceMarked).length;

  const showClass = mode !== "class";
  const showTeacher = mode !== "mine" && !(mode === "teacher" && teacherId);

  const openOccurrence = (o) => setSelected(o);

  const handleChanged = (message) => {
    setSelected(null);
    setReload((n) => n + 1);
    onNotice?.(message);
  };

  const subtitle =
    mode === "mine"
      ? "Your lectures, including ones you are covering"
      : mode === "class"
      ? classes.find((c) => String(c.id) === String(classId))?.name || "Select a class"
      : teacherId
      ? `Lectures of ${teachers.find((t) => String(t.id) === String(teacherId))?.name || "teacher"}`
      : "All teachers";

  const mobileDate = dates[Math.min(mobileDay, dates.length - 1)];

  return (
    <>
      <div className="ui-card sc-controls">
        <div className="ui-toolbar sc-toolbar">
          <div className="sc-week-nav">
            <button
              type="button"
              className="ui-btn ui-btn-secondary ui-btn-icon"
              onClick={() => setWeekStart((w) => addDays(w, -7))}
              aria-label="Previous week"
            >
              <ChevronLeft size={16} />
            </button>
            <button
              type="button"
              className="ui-btn ui-btn-secondary"
              onClick={() => {
                setWeekStart(mondayOf(today));
                setMobileDay(Math.max(0, Math.min(5, (new Date(`${today}T00:00:00Z`).getUTCDay() + 6) % 7)));
              }}
            >
              Today
            </button>
            <button
              type="button"
              className="ui-btn ui-btn-secondary ui-btn-icon"
              onClick={() => setWeekStart((w) => addDays(w, 7))}
              aria-label="Next week"
            >
              <ChevronRight size={16} />
            </button>
            <span className="sc-week-label">{formatRange(weekStart, weekEnd)}</span>
          </div>

          <div className="sc-filters">
            <div className="ui-segmented" role="tablist" aria-label="Calendar filter">
              {isTeacher && (
                <button type="button" role="tab" aria-selected={mode === "mine"} className={mode === "mine" ? "active" : ""} onClick={() => setMode("mine")}>
                  My week
                </button>
              )}
              <button type="button" role="tab" aria-selected={mode === "class"} className={mode === "class" ? "active" : ""} onClick={() => setMode("class")}>
                By class
              </button>
              {isAdmin && (
                <button type="button" role="tab" aria-selected={mode === "teacher"} className={mode === "teacher" ? "active" : ""} onClick={() => setMode("teacher")}>
                  By teacher
                </button>
              )}
            </div>

            {mode === "class" && (
              <select className="ui-select sc-filter-select" aria-label="Class" value={classId} onChange={(e) => setClassId(e.target.value)}>
                {classes.length === 0 && <option value="">No classes</option>}
                {classes.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            )}
            {mode === "teacher" && (
              <select className="ui-select sc-filter-select" aria-label="Teacher" value={teacherId} onChange={(e) => setTeacherId(e.target.value)}>
                <option value="">All teachers</option>
                {teachers.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name}
                  </option>
                ))}
              </select>
            )}
          </div>
        </div>
      </div>

      {error && (
        <div className="ui-alert ui-alert-danger" role="alert">
          <CircleAlert size={16} />
          <div className="ui-alert-body">{error}</div>
        </div>
      )}

      <div className="ui-card sc-grid-card">
        <div className="ui-card-header">
          <div>
            <h3>Week of {formatRange(weekStart, weekEnd)}</h3>
            <p>{subtitle}</p>
          </div>
          <div className="sc-header-badges">
            <span className="ui-badge">{occurrences.length} lectures</span>
            {subCount > 0 && <span className="ui-badge ui-badge-warning">{subCount} substituted</span>}
            {markedCount > 0 && <span className="ui-badge ui-badge-success">{markedCount} marked</span>}
          </div>
        </div>

        {loading && !data ? (
          <div className="ui-loading">
            <span className="ui-spinner" /> Loading schedule...
          </div>
        ) : periods.length === 0 ? (
          <div className="ui-empty">
            <div className="ui-empty-icon">
              <CalendarDays size={20} />
            </div>
            <h3>No periods configured</h3>
            <p>Set up period slots in Academic setup to see the schedule.</p>
          </div>
        ) : narrow ? (
          /* ---------- Mobile: day list ---------- */
          <div className={`sc-day-view ${loading ? "is-loading" : ""}`}>
            <div className="sc-day-chips" role="tablist" aria-label="Day">
              {dates.map((d, i) => (
                <button
                  key={d}
                  type="button"
                  role="tab"
                  aria-selected={i === mobileDay}
                  className={`sc-day-chip ${i === mobileDay ? "active" : ""} ${d === today ? "is-today" : ""}`}
                  onClick={() => setMobileDay(i)}
                >
                  <span>{["Mon", "Tue", "Wed", "Thu", "Fri", "Sat"][i] || ""}</span>
                  <strong>{formatShortDate(d).split(" ")[0]}</strong>
                </button>
              ))}
            </div>
            <ul className="sc-day-list">
              {periods.map((p) => {
                if (p.isBreak) {
                  return (
                    <li key={p._id || p.periodNumber} className="sc-day-break">
                      <Coffee size={13} /> {p.name} <span className="sc-time">{p.startTime} – {p.endTime}</span>
                    </li>
                  );
                }
                const items = occByCell.get(`${mobileDate}|${p.periodNumber}`) || [];
                return (
                  <li key={p._id || p.periodNumber} className="sc-day-row">
                    <div className="sc-day-time">
                      <span className="sc-period-name">{p.name}</span>
                      <span className="sc-time">{p.startTime} – {p.endTime}</span>
                    </div>
                    <div className="sc-day-items">
                      {items.length === 0 ? (
                        <span className="sc-free">Free</span>
                      ) : (
                        items.map((o) => (
                          <OccurrenceBlock key={`${o.slotId}-${o.date}`} o={o} showClass={showClass} showTeacher={showTeacher} onOpen={openOccurrence} compact />
                        ))
                      )}
                    </div>
                  </li>
                );
              })}
            </ul>
          </div>
        ) : (
          /* ---------- Desktop: week grid ---------- */
          <div className={`sc-grid-scroll ${loading ? "is-loading" : ""}`}>
            <table className="sc-grid">
              <thead>
                <tr>
                  <th className="sc-period-col">Period</th>
                  {dates.map((d) => (
                    <th key={d} className={d === today ? "is-today" : ""}>
                      <span className="sc-th-day">{["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"][new Date(`${d}T00:00:00Z`).getUTCDay()]}</span>
                      <span className="sc-th-date">{formatShortDate(d)}</span>
                      {d === today && <span className="sc-today-pill">Today</span>}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {periods.map((p) =>
                  p.isBreak ? (
                    <tr key={p._id || p.periodNumber} className="sc-break-row">
                      <td className="sc-period-cell">
                        <span className="sc-period-name">{p.name}</span>
                        <span className="sc-time">{p.startTime} – {p.endTime}</span>
                      </td>
                      <td colSpan={dates.length} className="sc-break-cell">
                        <span className="sc-break-label">
                          <Coffee size={14} /> {p.name}
                        </span>
                      </td>
                    </tr>
                  ) : (
                    <tr key={p._id || p.periodNumber}>
                      <td className="sc-period-cell">
                        <span className="sc-period-name">{p.name}</span>
                        <span className="sc-time">{p.startTime} – {p.endTime}</span>
                      </td>
                      {dates.map((d) => {
                        const items = occByCell.get(`${d}|${p.periodNumber}`) || [];
                        return (
                          <td key={d} className={`sc-cell ${d === today ? "is-today" : ""}`}>
                            <div className="sc-cell-stack">
                              {items.map((o) => (
                                <OccurrenceBlock key={`${o.slotId}-${o.date}`} o={o} showClass={showClass} showTeacher={showTeacher} onOpen={openOccurrence} />
                              ))}
                            </div>
                          </td>
                        );
                      })}
                    </tr>
                  )
                )}
              </tbody>
            </table>
          </div>
        )}

        <div className="sc-legend">
          <span><span className="sc-legend-swatch is-subbed" /> Substitute lecture</span>
          <span><CheckCircle2 size={13} className="sc-legend-check" /> Attendance marked</span>
          <span><span className="sc-legend-swatch is-today" /> Today</span>
          {isAdmin && <span className="sc-legend-hint">Click a lecture to assign or cancel a substitute.</span>}
        </div>
      </div>

      {selected && (
        <OccurrenceModal
          occurrence={selected}
          isAdmin={isAdmin}
          userId={userId}
          onClose={() => setSelected(null)}
          onChanged={handleChanged}
        />
      )}
    </>
  );
}
