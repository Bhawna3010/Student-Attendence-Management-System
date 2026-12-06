import { useCallback, useEffect, useMemo, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import {
  AlertTriangle,
  BookOpen,
  CalendarDays,
  CalendarPlus,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  FileDown,
  FileText,
  RefreshCw,
  UserX,
  UsersRound,
  XCircle,
} from "lucide-react";
import { API_BASE_URL, getAuthHeaders, downloadFile } from "../../utils/api";
import "./Parent.css";

// ---------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------
const pad = (n) => String(n).padStart(2, "0");
const currentMonth = () => {
  const d = new Date();
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}`;
};
const todayStr = () => {
  const d = new Date();
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
};
const shiftMonth = (month, delta) => {
  const [y, m] = month.split("-").map(Number);
  const d = new Date(y, m - 1 + delta, 1);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}`;
};
const monthLabel = (month) => {
  const [y, m] = month.split("-").map(Number);
  return new Date(y, m - 1, 1).toLocaleDateString(undefined, { month: "long", year: "numeric" });
};
const formatDate = (s) => {
  if (!s) return "-";
  const [y, m, d] = String(s).slice(0, 10).split("-");
  return d ? `${d}/${m}/${y}` : s;
};
const shortDay = (s) => {
  const [y, m, d] = s.split("-").map(Number);
  return new Date(y, m - 1, d).toLocaleDateString(undefined, { weekday: "short", day: "numeric", month: "short" });
};
const rateTone = (pct) => (Number(pct) >= 75 ? "success" : "danger");
const clampPct = (v) => Math.max(0, Math.min(100, Number(v) || 0));

const LEAVE_BADGE = {
  Pending: "ui-badge-warning",
  Approved: "ui-badge-success",
  Rejected: "ui-badge-danger",
  Cancelled: "",
};

const OUTCOME_LABEL = {
  present: "All present",
  mixed: "Partly absent",
  absent: "Absent",
  leave: "Leave / excused",
  none: "No classes",
};

const WEEKDAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

async function fetchJson(url, onUnauthorized) {
  const res = await fetch(url, { headers: getAuthHeaders() });
  if (res.status === 401) {
    onUnauthorized();
    throw new Error("Session expired.");
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.message || `Request failed (${res.status})`);
  return data;
}

function StatCard({ label, value, hint, icon: Icon, tone = "" }) {
  return (
    <div className="ui-stat">
      <div className="ui-stat-top">
        <span className="ui-stat-label">{label}</span>
        <span className={`ui-stat-icon ${tone}`}>
          <Icon size={17} />
        </span>
      </div>
      <div className="ui-stat-value pd-num">{value}</div>
      {hint && <div className="ui-stat-hint">{hint}</div>}
    </div>
  );
}

function RateBar({ value }) {
  const pct = clampPct(value);
  return (
    <div className="pd-rate">
      <span className={`pd-rate-value ${rateTone(pct)}`}>{value ?? 0}%</span>
      <div className={`ui-progress ${rateTone(pct)}`}>
        <span style={{ width: `${pct}%` }} />
      </div>
    </div>
  );
}

function Empty({ icon: Icon, title, text, children }) {
  return (
    <div className="ui-empty">
      <span className="ui-empty-icon">
        <Icon size={20} />
      </span>
      {title && <h3>{title}</h3>}
      {text && <p>{text}</p>}
      {children}
    </div>
  );
}

// ---------------------------------------------------------------------
// Month heatmap
// ---------------------------------------------------------------------
function AttendanceCalendar({ month, setMonth, calendar, loading, error }) {
  const today = todayStr();
  const cells = useMemo(() => {
    if (!calendar?.days) return [];
    const [y, m] = calendar.month.split("-").map(Number);
    const offset = (new Date(y, m - 1, 1).getDay() + 6) % 7; // Monday-first
    return [...Array(offset).fill(null), ...calendar.days];
  }, [calendar]);

  return (
    <div className="ui-card">
      <div className="ui-card-header">
        <div>
          <h2>Attendance calendar</h2>
          <p>Each day is colored by that day's lectures</p>
        </div>
        <div className="pd-month-nav">
          <button
            type="button"
            className="ui-btn ui-btn-secondary ui-btn-icon"
            onClick={() => setMonth(shiftMonth(month, -1))}
            aria-label="Previous month"
          >
            <ChevronLeft size={16} />
          </button>
          <span className="pd-month-label">{monthLabel(month)}</span>
          <button
            type="button"
            className="ui-btn ui-btn-secondary ui-btn-icon"
            onClick={() => setMonth(shiftMonth(month, 1))}
            disabled={month >= currentMonth()}
            aria-label="Next month"
          >
            <ChevronRight size={16} />
          </button>
        </div>
      </div>
      <div className="ui-card-body">
        {error ? (
          <div className="ui-alert ui-alert-danger">
            <AlertTriangle size={16} />
            <div className="ui-alert-body">{error}</div>
          </div>
        ) : loading && !calendar ? (
          <div className="ui-loading">
            <span className="ui-spinner" /> Loading calendar...
          </div>
        ) : (
          <>
            <div className={`pd-cal ${loading ? "is-loading" : ""}`} role="grid" aria-label={`Attendance for ${monthLabel(month)}`}>
              {WEEKDAYS.map((d) => (
                <div key={d} className="pd-cal-head" role="columnheader">
                  {d}
                </div>
              ))}
              {cells.map((day, i) =>
                day ? (
                  <div
                    key={day.date}
                    role="gridcell"
                    className={`pd-cal-day ${day.date > today ? "future" : day.outcome} ${day.date === today ? "today" : ""}`}
                    title={
                      day.total
                        ? `${formatDate(day.date)}: ${day.present + day.late}/${day.total} attended` +
                          (day.absent ? `, ${day.absent} absent` : "") +
                          (day.excused ? `, ${day.excused} excused` : "") +
                          (day.onLeave ? " (approved leave)" : "")
                        : `${formatDate(day.date)}: ${day.onLeave ? "approved leave" : "no classes recorded"}`
                    }
                  >
                    <span className="pd-cal-num">{Number(day.date.slice(8))}</span>
                    {day.total > 0 && (
                      <span className="pd-cal-meta">
                        {day.present + day.late}/{day.total}
                      </span>
                    )}
                  </div>
                ) : (
                  <div key={`pad-${i}`} className="pd-cal-day pad" aria-hidden="true" />
                )
              )}
            </div>
            <div className="pd-legend">
              {["present", "mixed", "absent", "leave", "none"].map((k) => (
                <span key={k} className="pd-legend-item">
                  <span className={`pd-legend-swatch ${k}`} />
                  {OUTCOME_LABEL[k]}
                </span>
              ))}
            </div>
            {calendar?.summary && calendar.summary.conducted > 0 && (
              <p className="pd-cal-summary">
                {monthLabel(month)}: <strong>{calendar.summary.rate}%</strong> ({calendar.summary.attended} of{" "}
                {calendar.summary.conducted} lectures attended)
              </p>
            )}
          </>
        )}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------
// Page
// ---------------------------------------------------------------------
export default function ParentDashboard() {
  const navigate = useNavigate();
  const user = useMemo(() => {
    try {
      return JSON.parse(localStorage.getItem("user") || "null");
    } catch {
      return null;
    }
  }, []);

  const logout = useCallback(() => {
    localStorage.removeItem("token");
    localStorage.removeItem("user");
    navigate("/", { replace: true });
  }, [navigate]);

  const [children, setChildren] = useState([]);
  const [loadingChildren, setLoadingChildren] = useState(true);
  const [pageError, setPageError] = useState(null);
  const [selectedId, setSelectedId] = useState(null);
  const [reloadKey, setReloadKey] = useState(0);

  const [summary, setSummary] = useState(null);
  const [summaryError, setSummaryError] = useState(null);

  const [calMonth, setCalMonth] = useState(currentMonth);
  const [calendar, setCalendar] = useState(null);
  const [calError, setCalError] = useState(null);

  const [reportMonth, setReportMonth] = useState(currentMonth);
  const [downloading, setDownloading] = useState(false);
  const [reportMsg, setReportMsg] = useState(null);

  // Linked children
  useEffect(() => {
    let ignore = false;
    fetchJson(`${API_BASE_URL}/api/parent/children`, logout)
      .then((data) => {
        if (ignore) return;
        const list = data.children || [];
        setChildren(list);
        setSelectedId((prev) => (prev && list.some((c) => c.id === prev) ? prev : list[0]?.id || null));
        setPageError(null);
        setLoadingChildren(false);
      })
      .catch((err) => {
        if (ignore) return;
        setPageError(err.message);
        setLoadingChildren(false);
      });
    return () => {
      ignore = true;
    };
  }, [logout, reloadKey]);

  // Detail for selected child
  useEffect(() => {
    if (!selectedId) return undefined;
    let ignore = false;
    fetchJson(`${API_BASE_URL}/api/parent/children/${selectedId}/summary`, logout)
      .then((data) => {
        if (ignore) return;
        setSummary(data);
        setSummaryError(null);
      })
      .catch((err) => {
        if (ignore) return;
        setSummaryError(err.message);
      });
    return () => {
      ignore = true;
    };
  }, [selectedId, logout, reloadKey]);

  // Calendar for selected child + month
  useEffect(() => {
    if (!selectedId) return undefined;
    let ignore = false;
    fetchJson(`${API_BASE_URL}/api/parent/children/${selectedId}/calendar?month=${calMonth}`, logout)
      .then((data) => {
        if (ignore) return;
        setCalendar(data);
        setCalError(null);
      })
      .catch((err) => {
        if (ignore) return;
        setCalError(err.message);
      });
    return () => {
      ignore = true;
    };
  }, [selectedId, calMonth, logout, reloadKey]);

  const calLoading =
    !calError && (!calendar || calendar.month !== calMonth || String(calendar.student?.id) !== String(selectedId));

  const changeCalMonth = (m) => {
    setCalError(null);
    setCalMonth(m);
  };

  const selectChild = (id) => {
    if (id === selectedId) return;
    setSelectedId(id);
    setSummary(null);
    setCalendar(null);
    setCalError(null);
    setReportMsg(null);
  };

  const handleDownload = async () => {
    if (!selectedId || !/^\d{4}-\d{2}$/.test(reportMonth)) {
      setReportMsg({ type: "danger", text: "Choose a valid month." });
      return;
    }
    setDownloading(true);
    setReportMsg(null);
    try {
      const child = children.find((c) => c.id === selectedId);
      await downloadFile(
        `${API_BASE_URL}/api/parent/children/${selectedId}/monthly-report?month=${reportMonth}`,
        `attendance_${child?.rollNo || "student"}_${reportMonth}.csv`
      );
      setReportMsg({ type: "success", text: `Report for ${monthLabel(reportMonth)} downloaded.` });
    } catch (err) {
      setReportMsg({ type: "danger", text: err.message || "Download failed." });
    } finally {
      setDownloading(false);
    }
  };

  const firstName = (user?.name || "").split(" ")[0] || "Parent";
  const child = children.find((c) => c.id === selectedId) || null;
  const overall = summary && summary.student?.id === selectedId ? summary.overall : null;
  const detail = overall ? summary : null;
  const eligible = overall ? overall.totalLectures === 0 || overall.isEligible : true;

  // ------------------------------- render -------------------------------
  if (loadingChildren) {
    return (
      <div className="pd">
        <div className="ui-loading">
          <span className="ui-spinner" /> Loading your dashboard...
        </div>
      </div>
    );
  }

  return (
    <div className="pd">
      <header className="ui-page-header">
        <div>
          <h1>Welcome, {firstName}</h1>
          <p>Follow your {children.length === 1 ? "child's" : "children's"} attendance, absences and leave.</p>
        </div>
        <div className="ui-page-actions">
          <button
            type="button"
            className="ui-btn ui-btn-ghost"
            onClick={() => setReloadKey((k) => k + 1)}
            aria-label="Refresh"
            title="Refresh"
          >
            <RefreshCw size={15} />
          </button>
          {children.length > 0 && (
            <Link to="/leaves" className="ui-btn ui-btn-primary">
              <CalendarPlus size={15} />
              Apply for leave
            </Link>
          )}
        </div>
      </header>

      {pageError && (
        <div className="ui-alert ui-alert-danger" role="alert">
          <AlertTriangle size={16} />
          <div className="ui-alert-body">{pageError}</div>
        </div>
      )}

      {!pageError && children.length === 0 && (
        <div className="ui-card">
          <Empty
            icon={UsersRound}
            title="No children linked yet"
            text="Your account is not linked to any student. Please contact the school administrator to link your child's record."
          />
        </div>
      )}

      {children.length > 0 && (
        <>
          {/* Child switcher */}
          {children.length > 1 && (
            <div className="pd-switcher">
              {children.length <= 3 ? (
                <div className="ui-segmented" role="tablist" aria-label="Select child">
                  {children.map((c) => (
                    <button
                      key={c.id}
                      type="button"
                      role="tab"
                      aria-selected={c.id === selectedId}
                      className={c.id === selectedId ? "active" : ""}
                      onClick={() => selectChild(c.id)}
                    >
                      <span className={`pd-dot ${c.summary.eligible ? "success" : "danger"}`} />
                      {c.name}
                    </button>
                  ))}
                </div>
              ) : (
                <div className="ui-field pd-switcher-select">
                  <label className="ui-label" htmlFor="pd-child">Child</label>
                  <select id="pd-child" className="ui-select" value={selectedId || ""} onChange={(e) => selectChild(e.target.value)}>
                    {children.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name} ({c.rollNo})
                      </option>
                    ))}
                  </select>
                </div>
              )}
            </div>
          )}

          {summaryError && (
            <div className="ui-alert ui-alert-danger" role="alert">
              <AlertTriangle size={16} />
              <div className="ui-alert-body">{summaryError}</div>
            </div>
          )}

          {detail?.todayAbsences?.length > 0 && (
            <div className="ui-alert ui-alert-danger" role="status">
              <UserX size={16} />
              <div className="ui-alert-body">
                <strong>{child?.name} was marked absent today</strong> in {detail.todayAbsences.length} lecture
                {detail.todayAbsences.length === 1 ? "" : "s"}:{" "}
                {detail.todayAbsences.map((a) => `${a.subject?.name || "Lecture"} (P${a.periodNumber})`).join(", ")}.
              </div>
            </div>
          )}

          {overall && !eligible && (
            <div className="ui-alert ui-alert-warning">
              <AlertTriangle size={16} />
              <div className="ui-alert-body">
                <strong>Attendance shortage.</strong> {child?.name}'s attendance is <strong>{overall.percentage}%</strong>, below
                the required 75%. They need to attend the next <strong>{overall.requiredLecturesTo75} lectures</strong> without
                absence to regain exam eligibility.
              </div>
            </div>
          )}

          {!overall && !summaryError ? (
            <div className="ui-card">
              <div className="ui-loading">
                <span className="ui-spinner" /> Loading {child?.name || "attendance"}...
              </div>
            </div>
          ) : overall ? (
            <>
              {/* Hero */}
              <section className="ui-card pd-hero">
                <div className="pd-hero-metric">
                  <div className="pd-hero-label">
                    Overall attendance
                    <span className={`ui-badge ${eligible ? "ui-badge-success" : "ui-badge-danger"}`}>
                      {eligible ? (
                        <>
                          <CheckCircle2 size={12} /> Eligible for exams
                        </>
                      ) : (
                        <>
                          <AlertTriangle size={12} /> Not eligible
                        </>
                      )}
                    </span>
                  </div>
                  <div className={`pd-hero-value pd-num ${overall.totalLectures ? rateTone(overall.percentage) : ""}`}>
                    {overall.percentage}%
                  </div>
                  <div className="pd-hero-bar">
                    <div className={`ui-progress ${rateTone(overall.percentage)}`}>
                      <span style={{ width: `${clampPct(overall.percentage)}%` }} />
                    </div>
                    <span className="pd-hero-marker" aria-hidden="true" />
                    <span className="pd-hero-marker-label" aria-hidden="true">75%</span>
                  </div>
                  <div className="pd-hero-hint">
                    <span className="pd-num">
                      {overall.attended} of {overall.totalLectures}
                    </span>{" "}
                    lectures attended · 75% required
                    {!eligible && (
                      <>
                        {" "}
                        · needs <strong>{overall.requiredLecturesTo75}</strong> more
                      </>
                    )}
                    {eligible && overall.totalLectures > 0 && overall.marginLectures > 0 && (
                      <>
                        {" "}
                        · can miss up to <strong>{overall.marginLectures}</strong>
                      </>
                    )}
                  </div>
                </div>
                <div className="pd-hero-profile">
                  <div className="pd-hero-who">
                    <span className="ui-avatar">{(detail.student.name || "S").charAt(0)}</span>
                    <div>
                      <div className="ui-cell-primary">{detail.student.name}</div>
                      <div className="ui-cell-sub ui-mono">{detail.student.rollNo}</div>
                    </div>
                  </div>
                  <dl className="pd-meta">
                    <div>
                      <dt>Class</dt>
                      <dd>{detail.student.className || "-"}</dd>
                    </div>
                    <div>
                      <dt>Semester</dt>
                      <dd>{detail.student.semester || "-"}</dd>
                    </div>
                    <div>
                      <dt>Section</dt>
                      <dd>{detail.student.section || "-"}</dd>
                    </div>
                    <div>
                      <dt>Session</dt>
                      <dd>{detail.student.academicSession?.name || "-"}</dd>
                    </div>
                  </dl>
                </div>
              </section>

              <section className="ui-stat-grid pd-stats">
                <StatCard label="Lectures held" value={overall.totalLectures} hint={`${overall.attended} attended`} icon={CalendarDays} />
                <StatCard label="Present" value={overall.present} hint="On time" icon={CheckCircle2} tone="success" />
                <StatCard label="Late" value={overall.late} hint="Counted as attended" icon={Clock} tone="warning" />
                <StatCard
                  label="Absent / excused"
                  value={overall.absent + overall.excused}
                  hint={`${overall.absent} absent · ${overall.excused} excused`}
                  icon={XCircle}
                  tone="danger"
                />
              </section>

              <section className="ui-grid-main-side pd-section">
                <div className="ui-stack">
                  <AttendanceCalendar month={calMonth} setMonth={changeCalMonth} calendar={calendar} loading={calLoading} error={calError} />

                  {/* Subject-wise */}
                  <div className="ui-card">
                    <div className="ui-card-header">
                      <div>
                        <h2>Subject-wise attendance</h2>
                        <p>Eligibility is assessed per subject at 75%</p>
                      </div>
                      <span className="ui-badge">{detail.subjectWise.length} subjects</span>
                    </div>
                    {detail.subjectWise.length > 0 ? (
                      <div className="ui-table-wrap">
                        <table className="ui-table">
                          <thead>
                            <tr>
                              <th>Subject</th>
                              <th className="num">Lectures</th>
                              <th className="num">Attended</th>
                              <th className="num">Absent</th>
                              <th className="pd-col-rate">Rate</th>
                              <th>Status</th>
                            </tr>
                          </thead>
                          <tbody>
                            {detail.subjectWise.map((s, idx) => (
                              <tr key={s.subject?.id || idx}>
                                <td>
                                  <div className="ui-cell-primary">{s.subject?.name || "General"}</div>
                                  <div className="ui-cell-sub">{s.subject?.code}</div>
                                </td>
                                <td className="num">{s.totalLectures}</td>
                                <td className="num">
                                  {s.attended}
                                  {s.late > 0 && <span className="pd-late"> ({s.late} late)</span>}
                                </td>
                                <td className="num">{s.absent}</td>
                                <td>
                                  <RateBar value={s.percentage} />
                                </td>
                                <td>
                                  {s.isEligible ? (
                                    <span className="ui-badge ui-badge-success">Eligible</span>
                                  ) : (
                                    <span className="ui-badge ui-badge-danger">Short · +{s.requiredLecturesTo75}</span>
                                  )}
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    ) : (
                      <Empty icon={BookOpen} title="No attendance yet" text="No lectures have been recorded for this student yet." />
                    )}
                  </div>
                </div>

                <div className="ui-stack">
                  {/* Monthly report */}
                  <div className="ui-card">
                    <div className="ui-card-header">
                      <div>
                        <h2>Monthly report</h2>
                        <p>Every lecture with status and remarks (CSV)</p>
                      </div>
                      <span className="ui-stat-icon neutral">
                        <FileText size={16} />
                      </span>
                    </div>
                    <div className="ui-card-body pd-report">
                      <div className="ui-field">
                        <label className="ui-label" htmlFor="pd-report-month">Month</label>
                        <input
                          id="pd-report-month"
                          type="month"
                          className="ui-input"
                          value={reportMonth}
                          max={currentMonth()}
                          onChange={(e) => setReportMonth(e.target.value)}
                        />
                      </div>
                      <button type="button" className="ui-btn ui-btn-secondary ui-btn-block" onClick={handleDownload} disabled={downloading}>
                        {downloading ? <span className="ui-spinner pd-btn-spinner" /> : <FileDown size={15} />}
                        {downloading ? "Preparing..." : "Download monthly report"}
                      </button>
                      {reportMsg && (
                        <p className={`pd-report-msg ${reportMsg.type}`} role="status">
                          {reportMsg.text}
                        </p>
                      )}
                    </div>
                  </div>

                  {/* Recent absences */}
                  <div className="ui-card">
                    <div className="ui-card-header">
                      <div>
                        <h2>Recent absences</h2>
                        <p>Last 14 days</p>
                      </div>
                      {detail.recentAbsences.length > 0 && (
                        <span className="ui-badge ui-badge-danger">{detail.recentAbsences.length}</span>
                      )}
                    </div>
                    {detail.recentAbsences.length > 0 ? (
                      <ul className="pd-list">
                        {detail.recentAbsences.slice(0, 8).map((a) => (
                          <li key={a._id}>
                            <span className="pd-list-icon danger">
                              <UserX size={14} />
                            </span>
                            <div className="pd-list-body">
                              <div className="ui-cell-primary">{a.subject?.name || "Lecture"}</div>
                              <div className="ui-cell-sub">
                                {shortDay(a.date)} · Period {a.periodNumber}
                              </div>
                            </div>
                          </li>
                        ))}
                      </ul>
                    ) : (
                      <Empty icon={CheckCircle2} text="No absences in the last two weeks." />
                    )}
                  </div>

                  {/* Leave requests */}
                  <div className="ui-card">
                    <div className="ui-card-header">
                      <div>
                        <h2>Leave requests</h2>
                        <p>Latest for {child?.name?.split(" ")[0] || "your child"}</p>
                      </div>
                      <Link to="/leaves" className="ui-btn ui-btn-ghost ui-btn-sm">
                        All <ChevronRight size={14} />
                      </Link>
                    </div>
                    {detail.leaves?.length > 0 ? (
                      <ul className="pd-list">
                        {detail.leaves.map((l) => (
                          <li key={l._id}>
                            <span className="pd-list-icon">
                              <CalendarDays size={14} />
                            </span>
                            <div className="pd-list-body">
                              <div className="ui-cell-primary">
                                {l.type} · {formatDate(l.fromDate)}
                                {l.toDate !== l.fromDate ? ` – ${formatDate(l.toDate)}` : ""}
                              </div>
                              {l.reviewComment && <div className="ui-cell-sub pd-ellipsis">{l.reviewComment}</div>}
                            </div>
                            <span className={`ui-badge ${LEAVE_BADGE[l.status] || ""}`}>{l.status}</span>
                          </li>
                        ))}
                      </ul>
                    ) : (
                      <Empty icon={CalendarPlus} text="No leave requests yet.">
                        <Link to="/leaves" className="ui-btn ui-btn-secondary ui-btn-sm">
                          Apply for leave
                        </Link>
                      </Empty>
                    )}
                  </div>
                </div>
              </section>
            </>
          ) : null}
        </>
      )}
    </div>
  );
}
