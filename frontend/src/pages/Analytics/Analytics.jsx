import { useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import {
  AlertCircle,
  AlertTriangle,
  ArrowDownRight,
  ArrowUpRight,
  BarChart3,
  BookOpen,
  CalendarDays,
  CalendarRange,
  Filter,
  Info,
  LineChart as LineChartIcon,
  Lock,
  Minus,
  RefreshCw,
  School,
  Target,
  TrendingDown,
  TrendingUp,
  Users,
  X,
} from "lucide-react";
import { API_BASE_URL, buildQueryString, getAuthHeaders } from "../../utils/api";
import {
  ClassChart,
  DailyTrendChart,
  MonthlyChart,
  StudentTrendChart,
  SubjectChart,
  WeekdayChart,
} from "./AnalyticsCharts";
import "./Analytics.css";

const THRESHOLD = 75;

const todayString = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};

const toDateInput = (value) => (value ? String(value).slice(0, 10) : "");

const percentTone = (value) => {
  const pct = Number(value) || 0;
  if (pct >= THRESHOLD) return "success";
  if (pct >= 60) return "warning";
  return "danger";
};

const RISK_META = {
  high: { label: "High", tone: "danger" },
  medium: { label: "Medium", tone: "warning" },
  low: { label: "Low", tone: "success" },
};

function PercentCell({ value }) {
  const pct = Number(value) || 0;
  const tone = percentTone(pct);
  return (
    <div className="an-pct">
      <span className={`ui-badge ui-badge-${tone}`}>{pct}%</span>
      <div className={`ui-progress ${tone}`}>
        <span style={{ width: `${Math.min(Math.max(pct, 0), 100)}%` }} />
      </div>
    </div>
  );
}

function TrendIcon({ trend }) {
  if (trend === "up") {
    return (
      <span className="an-trend an-trend-up" title="Improving over the last 14 days">
        <TrendingUp size={16} />
      </span>
    );
  }
  if (trend === "down") {
    return (
      <span className="an-trend an-trend-down" title="Declining over the last 14 days">
        <TrendingDown size={16} />
      </span>
    );
  }
  return (
    <span className="an-trend an-trend-flat" title="Stable over the last 14 days">
      <Minus size={16} />
    </span>
  );
}

function ChartCard({ title, subtitle, icon: Icon, children, empty, className = "" }) {
  return (
    <div className={`ui-card an-chart-card ${className}`}>
      <div className="ui-card-header">
        <div className="an-card-title">
          {Icon && <Icon size={16} className="ui-muted" />}
          <div>
            <h3>{title}</h3>
            {subtitle && <p>{subtitle}</p>}
          </div>
        </div>
      </div>
      <div className="ui-card-body an-chart-body">
        {empty ? (
          <div className="an-chart-empty">
            <BarChart3 size={20} />
            <span>No attendance recorded for this selection.</span>
          </div>
        ) : (
          children
        )}
      </div>
    </div>
  );
}

function StudentTrendModal({ student, query, onClose }) {
  const navigate = useNavigate();
  const [state, setState] = useState({ loading: true, error: null, data: null });

  useEffect(() => {
    let ignore = false;
    const load = async () => {
      try {
        const qs = buildQueryString(query);
        const res = await fetch(
          `${API_BASE_URL}/api/analytics/student/${student.studentId}${qs ? `?${qs}` : ""}`,
          { headers: getAuthHeaders() }
        );
        if (res.status === 401) {
          localStorage.removeItem("token");
          localStorage.removeItem("user");
          navigate("/", { replace: true });
          return;
        }
        const body = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(body.message || "Failed to load student trend.");
        if (!ignore) setState({ loading: false, error: null, data: body });
      } catch (err) {
        if (!ignore) setState({ loading: false, error: err.message, data: null });
      }
    };
    load();
    return () => {
      ignore = true;
    };
  }, [student.studentId, query, navigate]);

  useEffect(() => {
    const onKey = (e) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const data = state.data;

  return (
    <div className="ui-modal-backdrop" onClick={onClose} role="dialog" aria-modal="true">
      <div className="ui-modal ui-modal-lg" onClick={(e) => e.stopPropagation()}>
        <div className="ui-modal-header">
          <div>
            <h3>{student.name}</h3>
            <p>
              {student.rollNo} · {student.className}
            </p>
          </div>
          <button type="button" className="ui-btn ui-btn-ghost ui-btn-icon" onClick={onClose} aria-label="Close">
            <X size={18} />
          </button>
        </div>
        <div className="ui-modal-body">
          {state.loading && (
            <div className="ui-loading">
              <span className="ui-spinner" />
              Loading weekly trend...
            </div>
          )}
          {state.error && (
            <div className="ui-alert ui-alert-danger">
              <AlertCircle size={16} />
              <div className="ui-alert-body">{state.error}</div>
            </div>
          )}
          {data && (
            <div className="ui-stack">
              <div className="an-modal-stats">
                <div>
                  <span className="an-modal-label">Attendance</span>
                  <PercentCell value={data.overall.rate} />
                </div>
                <div>
                  <span className="an-modal-label">Attended</span>
                  <strong>
                    {data.overall.attended} / {data.overall.conducted}
                  </strong>
                </div>
                <div>
                  <span className="an-modal-label">Needed for 75%</span>
                  <strong>{data.overall.needed}</strong>
                </div>
              </div>
              {data.weekly.length === 0 ? (
                <div className="an-chart-empty">
                  <BarChart3 size={20} />
                  <span>No attendance recorded for this student.</span>
                </div>
              ) : (
                <div>
                  <h4 className="an-modal-heading">Weekly attendance</h4>
                  <StudentTrendChart data={data.weekly} />
                </div>
              )}
              {data.subjects.length > 0 && (
                <div className="ui-table-wrap">
                  <table className="ui-table">
                    <thead>
                      <tr>
                        <th>Subject</th>
                        <th className="num">Attended</th>
                        <th>Rate</th>
                      </tr>
                    </thead>
                    <tbody>
                      {data.subjects.map((s) => (
                        <tr key={s.subjectId || s.code}>
                          <td>
                            <div className="ui-cell-primary">{s.code}</div>
                            <div className="ui-cell-sub">{s.name}</div>
                          </td>
                          <td className="num">
                            {s.attended} / {s.conducted}
                          </td>
                          <td>
                            <PercentCell value={s.rate} />
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

export default function Analytics() {
  const navigate = useNavigate();

  const currentUser = useMemo(() => {
    try {
      return JSON.parse(localStorage.getItem("user") || "null");
    } catch {
      return null;
    }
  }, []);
  const isTeacher = currentUser?.role === "teacher";

  // Filter options
  const [sessions, setSessions] = useState([]);
  const [classSections, setClassSections] = useState([]);
  const [subjects, setSubjects] = useState([]);
  const [loadingFilters, setLoadingFilters] = useState(true);

  // Selected filters
  const [sessionId, setSessionId] = useState("");
  const [classId, setClassId] = useState("");
  const [subjectId, setSubjectId] = useState("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState(todayString());
  const [refreshKey, setRefreshKey] = useState(0);

  // Data
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [trendStudent, setTrendStudent] = useState(null);

  // 1. Load filter options (scoped server-side for teachers)
  useEffect(() => {
    let ignore = false;
    const load = async () => {
      try {
        const headers = getAuthHeaders();
        const [sessRes, classRes, subRes] = await Promise.all([
          fetch(`${API_BASE_URL}/api/academic/sessions`, { headers }),
          fetch(`${API_BASE_URL}/api/academic/classes`, { headers }),
          fetch(`${API_BASE_URL}/api/academic/subjects`, { headers }),
        ]);
        if ([sessRes, classRes, subRes].some((r) => r.status === 401)) {
          localStorage.removeItem("token");
          localStorage.removeItem("user");
          navigate("/", { replace: true });
          return;
        }
        const sessData = sessRes.ok ? await sessRes.json() : [];
        const classData = classRes.ok ? await classRes.json() : [];
        const subData = subRes.ok ? await subRes.json() : [];
        if (ignore) return;
        setSessions(Array.isArray(sessData) ? sessData : []);
        setClassSections(Array.isArray(classData) ? classData : []);
        setSubjects(Array.isArray(subData) ? subData : []);
        if (Array.isArray(sessData) && sessData.length > 0) {
          const cur = sessData.find((s) => s.isCurrent) || sessData[0];
          setSessionId(cur._id);
          setFrom(toDateInput(cur.startDate));
        }
      } catch (err) {
        console.error("Analytics filter load error:", err);
        if (!ignore) setError("Failed to load filter options from server.");
      } finally {
        if (!ignore) setLoadingFilters(false);
      }
    };
    load();
    return () => {
      ignore = true;
    };
  }, [navigate]);

  const handleSessionChange = (id) => {
    setSessionId(id);
    setClassId("");
    setSubjectId("");
    const sess = sessions.find((s) => s._id === id);
    if (sess) {
      setFrom(toDateInput(sess.startDate));
      const end = toDateInput(sess.endDate);
      const today = todayString();
      setTo(end && end < today ? end : today);
    }
  };

  // Classes for selected session
  const sessionClasses = useMemo(() => {
    if (!sessionId) return classSections;
    const filtered = classSections.filter((c) => {
      const sid = c.academicSessionId?._id || c.academicSessionId;
      return !sid || sid === sessionId;
    });
    return filtered;
  }, [classSections, sessionId]);

  // Subjects available for the selected class (department + semester match)
  const availableSubjects = useMemo(() => {
    if (!classId) return subjects;
    const cls = classSections.find((c) => c._id === classId);
    if (!cls) return subjects;
    const clsDept = cls.departmentId?._id || cls.departmentId;
    const matched = subjects.filter((s) => {
      const subDept = s.departmentId?._id || s.departmentId;
      return subDept === clsDept && (!s.semester || s.semester === cls.semester);
    });
    return matched.length > 0 ? matched : subjects;
  }, [classId, classSections, subjects]);

  const isDateInverted = Boolean(from && to && from > to);

  const query = useMemo(
    () => ({ academicSessionId: sessionId, classSectionId: classId, subjectId, from, to }),
    [sessionId, classId, subjectId, from, to]
  );

  // 2. Load analytics
  useEffect(() => {
    if (loadingFilters || isDateInverted) return;
    let ignore = false;
    const load = async () => {
      setLoading(true);
      setError(null);
      try {
        const qs = buildQueryString(query);
        const res = await fetch(`${API_BASE_URL}/api/analytics/overview${qs ? `?${qs}` : ""}`, {
          headers: getAuthHeaders(),
        });
        if (res.status === 401) {
          localStorage.removeItem("token");
          localStorage.removeItem("user");
          navigate("/", { replace: true });
          return;
        }
        const body = await res.json().catch(() => ({}));
        if (!res.ok) {
          throw new Error(
            res.status === 403
              ? body.message || "You are not authorized to view analytics for this selection."
              : body.message || "Failed to load analytics."
          );
        }
        if (!ignore) setData(body);
      } catch (err) {
        console.error("Analytics load error:", err);
        if (!ignore) {
          setError(err.message || "Failed to load analytics.");
          setData(null);
        }
      } finally {
        if (!ignore) setLoading(false);
      }
    };
    load();
    return () => {
      ignore = true;
    };
  }, [loadingFilters, isDateInverted, query, refreshKey, navigate]);

  const kpis = data?.kpis;
  const hasRecords = (kpis?.records || 0) > 0;
  const predictions = data?.predictions;
  const rateChange = kpis?.rateChange;

  const trendQuery = useMemo(
    () => ({ academicSessionId: sessionId, subjectId, from, to }),
    [sessionId, subjectId, from, to]
  );

  const renderDelta = () => {
    if (rateChange === null || rateChange === undefined) {
      return <span className="ui-stat-hint">No data in the previous period</span>;
    }
    const tone = rateChange > 0 ? "up" : rateChange < 0 ? "down" : "flat";
    const Icon = tone === "up" ? ArrowUpRight : tone === "down" ? ArrowDownRight : Minus;
    return (
      <span className={`ui-stat-hint an-delta an-delta-${tone}`}>
        <Icon size={14} />
        {rateChange > 0 ? "+" : ""}
        {rateChange} pts vs previous period
      </span>
    );
  };

  return (
    <div className="an-page">
      <div className="ui-page-header">
        <div>
          <h1>Analytics</h1>
          <p>Attendance trends, subject and class comparisons, and end-of-term projections.</p>
        </div>
        <div className="ui-page-actions">
          <button
            type="button"
            className="ui-btn ui-btn-secondary"
            onClick={() => setRefreshKey((k) => k + 1)}
            disabled={loading || loadingFilters}
          >
            <RefreshCw size={15} className={loading ? "an-spin" : undefined} />
            {loading ? "Loading..." : "Refresh"}
          </button>
        </div>
      </div>

      {/* Filters */}
      <div className="ui-card an-section">
        <div className="ui-card-header">
          <div className="ui-row">
            <Filter size={16} className="ui-muted" />
            <h3>Filters</h3>
          </div>
          {isTeacher && (
            <span className="ui-badge ui-badge-primary">
              <Lock size={12} />
              Scoped to your classes
            </span>
          )}
        </div>
        <div className="ui-card-body">
          <div className="ui-form-grid">
            <div className="ui-field">
              <label className="ui-label" htmlFor="an-session">Academic session</label>
              <select
                id="an-session"
                className="ui-select"
                value={sessionId}
                onChange={(e) => handleSessionChange(e.target.value)}
                disabled={loadingFilters || sessions.length === 0}
              >
                {sessions.length === 0 && <option value="">Current session</option>}
                {sessions.map((s) => (
                  <option key={s._id} value={s._id}>
                    {s.name} {s.isCurrent ? "(Current)" : ""}
                  </option>
                ))}
              </select>
            </div>
            <div className="ui-field">
              <label className="ui-label" htmlFor="an-class">Class</label>
              <select
                id="an-class"
                className="ui-select"
                value={classId}
                onChange={(e) => {
                  setClassId(e.target.value);
                  setSubjectId("");
                }}
                disabled={loadingFilters}
              >
                <option value="">{isTeacher ? "All my classes" : "All classes"}</option>
                {sessionClasses.map((c) => (
                  <option key={c._id} value={c._id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </div>
            <div className="ui-field">
              <label className="ui-label" htmlFor="an-subject">Subject</label>
              <select
                id="an-subject"
                className="ui-select"
                value={subjectId}
                onChange={(e) => setSubjectId(e.target.value)}
                disabled={loadingFilters}
              >
                <option value="">{isTeacher ? "All my subjects" : "All subjects"}</option>
                {availableSubjects.map((s) => (
                  <option key={s._id} value={s._id}>
                    {s.code} - {s.name}
                  </option>
                ))}
              </select>
            </div>
            <div className="ui-field">
              <label className="ui-label" htmlFor="an-from">From</label>
              <input id="an-from" type="date" className="ui-input" value={from} max={to || undefined} onChange={(e) => setFrom(e.target.value)} />
            </div>
            <div className="ui-field">
              <label className="ui-label" htmlFor="an-to">To</label>
              <input id="an-to" type="date" className="ui-input" value={to} min={from || undefined} onChange={(e) => setTo(e.target.value)} />
            </div>
          </div>
        </div>
      </div>

      {isDateInverted && (
        <div className="ui-alert ui-alert-warning an-section">
          <AlertTriangle size={16} />
          <div className="ui-alert-body">The From date must be on or before the To date.</div>
        </div>
      )}

      {error && (
        <div className="ui-alert ui-alert-danger an-section">
          <AlertCircle size={16} />
          <div className="ui-alert-body">{error}</div>
        </div>
      )}

      {(loading || loadingFilters) && !data && !error && (
        <div className="ui-card an-section">
          <div className="ui-loading">
            <span className="ui-spinner" />
            Crunching attendance analytics...
          </div>
        </div>
      )}

      {data && (
        <div className={loading ? "an-content an-content-loading" : "an-content"}>
          {/* KPIs */}
          <div className="ui-stat-grid an-kpis an-section">
            <div className="ui-stat">
              <div className="ui-stat-top">
                <span className="ui-stat-label">Overall attendance</span>
                <span className={`ui-stat-icon ${hasRecords ? percentTone(kpis.overallRate) : "neutral"}`}>
                  <Target size={16} />
                </span>
              </div>
              <div className="ui-stat-value">{hasRecords ? `${kpis.overallRate}%` : "--"}</div>
              {renderDelta()}
            </div>
            <div className="ui-stat">
              <div className="ui-stat-top">
                <span className="ui-stat-label">Lectures conducted</span>
                <span className="ui-stat-icon"><CalendarDays size={16} /></span>
              </div>
              <div className="ui-stat-value">{kpis.conductedLectures}</div>
              <span className="ui-stat-hint">{kpis.records} attendance records</span>
            </div>
            <div className="ui-stat">
              <div className="ui-stat-top">
                <span className="ui-stat-label">Defaulters</span>
                <span className={`ui-stat-icon ${kpis.defaultersCount > 0 ? "danger" : "success"}`}>
                  <AlertTriangle size={16} />
                </span>
              </div>
              <div className="ui-stat-value">{kpis.defaultersCount}</div>
              <span className="ui-stat-hint">Students below 75%</span>
            </div>
            <div className="ui-stat">
              <div className="ui-stat-top">
                <span className="ui-stat-label">Students tracked</span>
                <span className="ui-stat-icon neutral"><Users size={16} /></span>
              </div>
              <div className="ui-stat-value">{kpis.studentsTracked}</div>
              <span className="ui-stat-hint">
                Projected end of term: {predictions?.total ? `${predictions.projectedOverallRate}%` : "--"}
              </span>
            </div>
          </div>

          {!hasRecords ? (
            <div className="ui-card an-section">
              <div className="ui-empty">
                <span className="ui-empty-icon"><BarChart3 size={20} /></span>
                <h3>No attendance data</h3>
                <p>
                  No period-wise attendance was recorded for this selection between {data.filters.from} and{" "}
                  {data.filters.to}. Try widening the date range or clearing the class and subject filters.
                </p>
              </div>
            </div>
          ) : (
            <>
              <ChartCard
                className="an-section"
                title="Monthly attendance"
                subtitle="Records by status with the monthly attendance rate"
                icon={CalendarRange}
                empty={data.monthly.length === 0}
              >
                <MonthlyChart data={data.monthly} />
              </ChartCard>

              <div className="ui-grid-2 an-section">
                <ChartCard
                  title="Daily trend"
                  subtitle="Attendance rate over the last 30 days of the range"
                  icon={LineChartIcon}
                  empty={data.daily.length === 0}
                >
                  <DailyTrendChart data={data.daily} />
                </ChartCard>
                <ChartCard
                  title="Weekday pattern"
                  subtitle="Average attendance rate by day of the week"
                  icon={CalendarDays}
                  empty={data.weekday.length === 0}
                >
                  <WeekdayChart data={data.weekday} />
                </ChartCard>
              </div>

              <div className="ui-grid-2 an-section">
                <ChartCard
                  title="Subject-wise attendance"
                  subtitle="Attendance rate per subject against the 75% requirement"
                  icon={BookOpen}
                  empty={data.subjects.length === 0}
                >
                  <SubjectChart data={data.subjects} />
                </ChartCard>
                <ChartCard
                  title="Class comparison"
                  subtitle="Attendance rate per class; hover for defaulters"
                  icon={School}
                  empty={data.classes.length === 0}
                >
                  <ClassChart data={data.classes} />
                </ChartCard>
              </div>

              {/* Low attendance */}
              <div className="ui-card an-section">
                <div className="ui-card-header">
                  <div className="an-card-title">
                    <AlertTriangle size={16} className="ui-muted" />
                    <div>
                      <h3>Low-attendance students</h3>
                      <p>Below 75%, lowest first. Select a student to see their weekly trend.</p>
                    </div>
                  </div>
                  <span className={`ui-badge ui-badge-${data.lowAttendanceTotal > 0 ? "danger" : "success"}`}>
                    {data.lowAttendanceTotal} below 75%
                  </span>
                </div>
                {data.lowAttendance.length === 0 ? (
                  <div className="ui-empty">
                    <span className="ui-empty-icon"><Users size={20} /></span>
                    <h3>Everyone is above 75%</h3>
                    <p>No student is below the attendance requirement for this selection.</p>
                  </div>
                ) : (
                  <div className="ui-table-wrap">
                    <table className="ui-table">
                      <thead>
                        <tr>
                          <th>Student</th>
                          <th>Class</th>
                          <th className="num">Attended</th>
                          <th>Attendance</th>
                          <th className="num">Lectures needed</th>
                        </tr>
                      </thead>
                      <tbody>
                        {data.lowAttendance.map((s) => (
                          <tr key={s.studentId}>
                            <td>
                              <button type="button" className="an-link" onClick={() => setTrendStudent(s)}>
                                <span className="ui-cell-primary">{s.name}</span>
                              </button>
                              <div className="ui-cell-sub">{s.rollNo}</div>
                            </td>
                            <td className="an-nowrap">{s.className}</td>
                            <td className="num">
                              {s.attended} / {s.conducted}
                            </td>
                            <td>
                              <PercentCell value={s.rate} />
                            </td>
                            <td className="num">
                              <strong>{s.needed}</strong>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
                {data.lowAttendanceTotal > data.lowAttendance.length && (
                  <div className="ui-card-footer ui-muted an-footnote">
                    Showing the {data.lowAttendance.length} lowest of {data.lowAttendanceTotal} students.
                  </div>
                )}
              </div>

              {/* Predictions */}
              <div className="ui-card an-section">
                <div className="ui-card-header">
                  <div className="an-card-title">
                    <TrendingUp size={16} className="ui-muted" />
                    <div>
                      <h3>Attendance predictions</h3>
                      <p>
                        Projected end-of-term attendance
                        {predictions.sessionEnd ? ` (session ends ${predictions.sessionEnd})` : ""}
                      </p>
                    </div>
                  </div>
                  <div className="an-risk-summary">
                    <span className="ui-badge ui-badge-danger">{predictions.riskCounts.high} high</span>
                    <span className="ui-badge ui-badge-warning">{predictions.riskCounts.medium} medium</span>
                    <span className="ui-badge ui-badge-success">{predictions.riskCounts.low} low</span>
                  </div>
                </div>
                {predictions.students.length === 0 ? (
                  <div className="ui-empty">
                    <span className="ui-empty-icon"><TrendingUp size={20} /></span>
                    <h3>No projections yet</h3>
                    <p>Projections appear once attendance has been recorded for students in scope.</p>
                  </div>
                ) : (
                  <div className="ui-table-wrap">
                    <table className="ui-table">
                      <thead>
                        <tr>
                          <th>Student</th>
                          <th className="num">Current</th>
                          <th>Recent trend</th>
                          <th className="num">Remaining</th>
                          <th className="num">Projected</th>
                          <th>Risk</th>
                        </tr>
                      </thead>
                      <tbody>
                        {predictions.students.map((p) => (
                          <tr key={p.studentId}>
                            <td>
                              <button type="button" className="an-link" onClick={() => setTrendStudent(p)}>
                                <span className="ui-cell-primary">{p.name}</span>
                              </button>
                              <div className="ui-cell-sub">
                                {p.rollNo} · {p.className}
                              </div>
                            </td>
                            <td className="num">{p.currentRate}%</td>
                            <td>
                              <div className="ui-row an-nowrap">
                                <TrendIcon trend={p.trend} />
                                <span className="ui-muted an-small">
                                  {p.recentRate === null ? "No recent data" : `${p.recentRate}% last 14 days`}
                                </span>
                              </div>
                            </td>
                            <td className="num">{p.remainingLectures}</td>
                            <td className="num">
                              <strong className={`an-text-${percentTone(p.projectedRate)}`}>{p.projectedRate}%</strong>
                            </td>
                            <td>
                              <span className={`ui-badge ui-badge-${RISK_META[p.risk].tone}`}>
                                {RISK_META[p.risk].label}
                              </span>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
                <div className="ui-card-footer an-footnote">
                  <Info size={14} />
                  <span>
                    Projection assumes each student keeps their last-14-day attendance rate for the remaining
                    lectures (weekly timetable slots x {predictions.weeksRemaining} weeks left). High risk is a
                    projected rate below 65%, medium is 65-75%. Trend compares the last 14 days with the 14 days
                    before.
                    {predictions.total > predictions.students.length
                      ? ` Showing ${predictions.students.length} of ${predictions.total} students.`
                      : ""}
                  </span>
                </div>
              </div>
            </>
          )}
        </div>
      )}

      {trendStudent && (
        <StudentTrendModal student={trendStudent} query={trendQuery} onClose={() => setTrendStudent(null)} />
      )}
    </div>
  );
}
