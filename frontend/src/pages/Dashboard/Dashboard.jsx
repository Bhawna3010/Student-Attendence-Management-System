import { Link, useNavigate } from "react-router-dom";
import { useState, useEffect, useCallback } from "react";
import {
  AlertCircle,
  AlertTriangle,
  Archive,
  BookOpen,
  Building2,
  CalendarDays,
  CalendarX,
  Check,
  CheckCircle2,
  ChevronRight,
  ClipboardCheck,
  Clock,
  GraduationCap,
  Landmark,
  Layers,
  MapPin,
  RefreshCw,
  ShieldCheck,
  TrendingUp,
  UserCog,
  Users,
  XCircle,
  QrCode,
  FileText,
  LineChart,
  CalendarRange,
  ScanLine,
} from "lucide-react";
import { getAuthHeaders, API_BASE_URL } from "../../utils/api";
import "./Dashboard.css";

// Helper to format today's date as YYYY-MM-DD
const getTodayDateString = () => {
  const d = new Date();
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
};

// Safe date formatter for YYYY-MM-DD
const formatDate = (dateStr) => {
  if (!dateStr) return "-";
  const parts = String(dateStr).split("T")[0].split("-");
  if (parts.length === 3) {
    const [year, month, day] = parts;
    return `${day}/${month}/${year}`;
  }
  return dateStr;
};

// Visual tone for an attendance percentage (75% threshold)
const rateTone = (pct) => (Number(pct) >= 75 ? "success" : "danger");

// Badge variant for an attendance record status
const statusBadge = (status) =>
  status === "Present"
    ? "ui-badge-success"
    : status === "Absent"
    ? "ui-badge-danger"
    : status === "Late"
    ? "ui-badge-warning"
    : "ui-badge-info";

// Percentage cell: value + thin progress bar
function RateBar({ value }) {
  const pct = Number(value) || 0;
  return (
    <div className="dash-rate">
      <span className={`dash-rate-value ${rateTone(pct)}`}>{value ?? 0}%</span>
      <div className={`ui-progress ${rateTone(pct)}`}>
        <span style={{ width: `${Math.max(0, Math.min(100, pct))}%` }} />
      </div>
    </div>
  );
}

function StatCard({ label, value, hint, icon: Icon, tone = "", valueClass = "" }) {
  return (
    <div className="ui-stat">
      <div className="ui-stat-top">
        <span className="ui-stat-label">{label}</span>
        <span className={`ui-stat-icon ${tone}`}>
          <Icon size={17} />
        </span>
      </div>
      <div className={`ui-stat-value dash-num ${valueClass}`}>{value}</div>
      {hint && <div className="ui-stat-hint">{hint}</div>}
    </div>
  );
}

function QuickActions({ title, items }) {
  return (
    <div className="ui-card">
      <div className="ui-card-header">
        <h2>{title}</h2>
      </div>
      <nav className="dash-actions">
        {items.map(({ to, label, icon: Icon }) => (
          <Link key={to + label} to={to} className="dash-action">
            <span className="dash-action-icon">
              <Icon size={16} />
            </span>
            <span className="dash-action-label">{label}</span>
            <ChevronRight size={16} className="dash-action-arrow" />
          </Link>
        ))}
      </nav>
    </div>
  );
}

function EmptyState({ icon: Icon, title, text }) {
  return (
    <div className="ui-empty">
      <span className="ui-empty-icon">
        <Icon size={20} />
      </span>
      {title && <h3>{title}</h3>}
      {text && <p>{text}</p>}
    </div>
  );
}

function Dashboard() {
  const navigate = useNavigate();

  // Retrieve logged-in user from localStorage
  const [user] = useState(() => {
    try {
      const stored = localStorage.getItem("user");
      return stored ? JSON.parse(stored) : null;
    } catch (e) {
      console.error("Failed to parse user from localStorage", e);
      return null;
    }
  });

  const userRole = user?.role || "student";
  const isStudent = userRole === "student";
  const isTeacher = userRole === "teacher";
  const isAdmin = userRole === "admin";

  const userName =
    user?.name || (isStudent ? "Student" : isTeacher ? "Faculty" : "Administrator");
  const avatarLetter = userName.charAt(0).toUpperCase();

  // Unified Dashboard State
  const [dashboardData, setDashboardData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  const handleLogout = useCallback(() => {
    localStorage.removeItem("token");
    localStorage.removeItem("user");
    navigate("/", { replace: true });
  }, [navigate]);

  // Fetch Dashboard Data from Unified Endpoint
  const fetchDashboardData = useCallback(async () => {
    setLoading(true);
    setError(null);

    try {
      const res = await fetch(`${API_BASE_URL}/api/dashboard/stats`, {
        headers: getAuthHeaders(),
      });

      if (res.status === 401) {
        handleLogout();
        return;
      }

      if (!res.ok) {
        const errorData = await res.json().catch(() => ({}));
        throw new Error(errorData.message || "Unable to fetch dashboard statistics.");
      }

      const data = await res.json();
      setDashboardData(data);
    } catch (err) {
      console.error("Dashboard fetch error:", err);
      setError(err.message || "Failed to connect to backend server.");
    } finally {
      setLoading(false);
    }
  }, [handleLogout]);

  useEffect(() => {
    let ignore = false;

    const loadData = async () => {
      try {
        const res = await fetch(`${API_BASE_URL}/api/dashboard/stats`, {
          headers: getAuthHeaders(),
        });

        if (res.status === 401) {
          handleLogout();
          return;
        }

        if (!res.ok) {
          const errorData = await res.json().catch(() => ({}));
          throw new Error(errorData.message || "Unable to fetch dashboard statistics.");
        }

        const data = await res.json();
        if (!ignore) {
          setDashboardData(data);
          setLoading(false);
        }
      } catch (err) {
        if (!ignore) {
          console.error("Dashboard fetch error:", err);
          setError(err.message || "Failed to connect to backend server.");
          setLoading(false);
        }
      }
    };

    loadData();

    return () => {
      ignore = true;
    };
  }, [handleLogout]);

  const todayStr = getTodayDateString();

  const subtitle = isAdmin
    ? "Institution-wide attendance overview"
    : isTeacher
    ? "Your classes and today's lectures"
    : "Your attendance and schedule";

  return (
    <div className="dash">
      {/* Page header */}
      <header className="ui-page-header">
        <div>
          <h1>Welcome back, {userName}</h1>
          <p>
            {subtitle} &middot; {formatDate(todayStr)}
          </p>
        </div>
        <div className="ui-page-actions">
          {isAdmin && dashboardData?.academicSession?.name && (
            <span className="ui-badge">
              <CalendarDays size={13} />
              Session {dashboardData.academicSession.name}
              {dashboardData.academicSession.isCurrent && " (current)"}
            </span>
          )}
          <button
            type="button"
            className="ui-btn ui-btn-secondary"
            onClick={fetchDashboardData}
            disabled={loading}
            title="Refresh dashboard"
          >
            <RefreshCw size={16} className={loading ? "dash-spin" : ""} />
            Refresh
          </button>
        </div>
      </header>

      {/* Error */}
      {error && (
        <div className="ui-alert ui-alert-danger dash-alert">
          <AlertCircle size={18} />
          <div className="ui-alert-body">{error}</div>
          <button
            type="button"
            className="ui-btn ui-btn-danger-outline ui-btn-sm"
            onClick={fetchDashboardData}
          >
            Retry
          </button>
        </div>
      )}

      {/* Loading */}
      {loading && (
        <div className="ui-card">
          <div className="ui-loading">
            <span className="ui-spinner" />
            Loading dashboard...
          </div>
        </div>
      )}

      {/* ========================================================= */}
      {/* VIEW 1: ADMINISTRATOR                                      */}
      {/* ========================================================= */}
      {isAdmin && !loading && dashboardData && (
        <>
          {/* Today's attendance */}
          <section className="ui-stat-grid dash-grid-4">
            <StatCard
              label="Attendance today"
              value={`${dashboardData.todayAttendance?.percentage ?? 0}%`}
              valueClass={rateTone(dashboardData.todayAttendance?.percentage ?? 0)}
              hint={`${dashboardData.todayAttendance?.totalMarked ?? 0} records marked`}
              icon={TrendingUp}
            />
            <StatCard
              label="Present"
              value={dashboardData.todayAttendance?.present ?? 0}
              hint="Marked present today"
              icon={CheckCircle2}
              tone="success"
            />
            <StatCard
              label="Late"
              value={dashboardData.todayAttendance?.late ?? 0}
              hint="Counted as attended"
              icon={Clock}
              tone="warning"
            />
            <StatCard
              label="Absent / excused"
              value={
                (dashboardData.todayAttendance?.absent ?? 0) +
                (dashboardData.todayAttendance?.excused ?? 0)
              }
              hint={`${dashboardData.todayAttendance?.absent ?? 0} absent · ${
                dashboardData.todayAttendance?.excused ?? 0
              } excused`}
              icon={XCircle}
              tone="danger"
            />
          </section>

          {/* Institution counts */}
          <section className="ui-stat-grid dash-grid-5">
            <StatCard
              label="Students"
              value={dashboardData.counts?.totalStudents ?? 0}
              icon={GraduationCap}
              tone="neutral"
            />
            <StatCard
              label="Faculty"
              value={dashboardData.counts?.totalTeachers ?? 0}
              icon={Users}
              tone="neutral"
            />
            <StatCard
              label="Departments"
              value={dashboardData.counts?.totalDepartments ?? 0}
              icon={Building2}
              tone="neutral"
            />
            <StatCard
              label="Class sections"
              value={dashboardData.counts?.totalClassSections ?? 0}
              icon={Layers}
              tone="neutral"
            />
            <StatCard
              label="Subjects"
              value={dashboardData.counts?.totalSubjects ?? 0}
              icon={BookOpen}
              tone="neutral"
            />
          </section>

          <section className="ui-grid-main-side">
            {/* Class-wise summary */}
            <div className="ui-card">
              <div className="ui-card-header">
                <div>
                  <h2>Class-wise attendance</h2>
                  <p>Today's marking by class section</p>
                </div>
                <span className="ui-badge">
                  {dashboardData.classWiseSummary?.length ?? 0} classes
                </span>
              </div>

              {dashboardData.classWiseSummary && dashboardData.classWiseSummary.length > 0 ? (
                <div className="ui-table-wrap">
                  <table className="ui-table">
                    <thead>
                      <tr>
                        <th>Class</th>
                        <th className="num">Students</th>
                        <th className="num">Marked</th>
                        <th className="num">Present</th>
                        <th className="num">Absent</th>
                        <th className="dash-col-rate">Rate</th>
                      </tr>
                    </thead>
                    <tbody>
                      {dashboardData.classWiseSummary.map((cls) => (
                        <tr key={cls.classSectionId}>
                          <td>
                            <div className="ui-cell-primary">{cls.name}</div>
                            <div className="ui-cell-sub">
                              {cls.degree} · Sem {cls.semester} · Sec {cls.section}
                            </div>
                          </td>
                          <td className="num">{cls.totalStudents}</td>
                          <td className="num">{cls.todayTotalMarked}</td>
                          <td className="num">
                            {cls.todayPresent}
                            {cls.todayLate > 0 && (
                              <span className="dash-late"> +{cls.todayLate} late</span>
                            )}
                          </td>
                          <td className="num">{cls.todayAbsent}</td>
                          <td>
                            <RateBar value={cls.todayAttendanceRate} />
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <EmptyState
                  icon={Layers}
                  title="No active classes"
                  text="Class sections will appear here once they are created."
                />
              )}
            </div>

            <div className="ui-stack">
              {/* Defaulter watchlist */}
              <div className="ui-card">
                <div className="ui-card-header">
                  <div>
                    <h2>Defaulter watchlist</h2>
                    <p>Below 75% attendance</p>
                  </div>
                  <span
                    className={`ui-badge ${
                      (dashboardData.defaulterSummary?.totalDefaulters ?? 0) > 0
                        ? "ui-badge-danger"
                        : "ui-badge-success"
                    }`}
                  >
                    {dashboardData.defaulterSummary?.totalDefaulters ?? 0} at risk
                  </span>
                </div>

                {dashboardData.defaulterSummary?.defaulters &&
                dashboardData.defaulterSummary.defaulters.length > 0 ? (
                  <ul className="dash-watchlist">
                    {dashboardData.defaulterSummary.defaulters.map((def) => (
                      <li key={def.studentId}>
                        <div className="dash-watch-top">
                          <div className="dash-watch-name">
                            <div className="ui-cell-primary">{def.name}</div>
                            <div className="ui-cell-sub">{def.rollNo || def.className}</div>
                          </div>
                          <span className={`ui-badge ui-badge-${rateTone(def.percentage)}`}>
                            {def.percentage}%
                          </span>
                        </div>
                        <div className={`ui-progress ${rateTone(def.percentage)}`}>
                          <span
                            style={{
                              width: `${Math.max(0, Math.min(100, Number(def.percentage) || 0))}%`,
                            }}
                          />
                        </div>
                        <div className="dash-watch-hint">
                          Needs {def.requiredLecturesTo75} more lectures to reach 75%
                        </div>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <EmptyState
                    icon={ShieldCheck}
                    title="No defaulters"
                    text="Every student is at or above 75%."
                  />
                )}

                <div className="ui-card-footer dash-footer-link">
                  <Link to="/reports">
                    View all reports <ChevronRight size={14} />
                  </Link>
                </div>
              </div>

              <QuickActions
                title="Quick actions"
                items={[
                  { to: "/attendance", label: "Mark attendance", icon: ClipboardCheck },
                  { to: "/qr-attendance", label: "Start QR attendance", icon: QrCode },
                  { to: "/leaves", label: "Review leave requests", icon: FileText },
                  { to: "/analytics", label: "Analytics & trends", icon: LineChart },
                  { to: "/calendar", label: "Schedule & substitutes", icon: CalendarRange },
                  { to: "/academic", label: "Academic masters", icon: Landmark },
                  { to: "/users", label: "Users and approvals", icon: UserCog },
                  { to: "/audit-logs", label: "Audit logs", icon: ShieldCheck },
                ]}
              />
            </div>
          </section>

          {/* Recent activity */}
          <div className="ui-card">
            <div className="ui-card-header">
              <div>
                <h2>Recent attendance</h2>
                <p>Latest period records across all classes</p>
              </div>
              <Link to="/reports" className="ui-btn ui-btn-ghost ui-btn-sm">
                Reports <ChevronRight size={14} />
              </Link>
            </div>

            {dashboardData.recentActivity && dashboardData.recentActivity.length > 0 ? (
              <div className="ui-table-wrap">
                <table className="ui-table">
                  <thead>
                    <tr>
                      <th>Student</th>
                      <th>Class</th>
                      <th>Subject</th>
                      <th>Status</th>
                      <th className="num">Date</th>
                    </tr>
                  </thead>
                  <tbody>
                    {dashboardData.recentActivity.map((rec) => (
                      <tr key={rec._id}>
                        <td>
                          <div className="ui-cell-primary">{rec.studentId?.name || "Unknown"}</div>
                          <div className="ui-cell-sub">{rec.studentId?.rollNo || "-"}</div>
                        </td>
                        <td>{rec.classSectionId?.name || "Cohort"}</td>
                        <td>
                          {rec.subjectId?.name || "General"}
                          {rec.subjectId?.code && (
                            <span className="ui-cell-sub dash-inline"> {rec.subjectId.code}</span>
                          )}
                        </td>
                        <td>
                          <span className={`ui-badge ${statusBadge(rec.status)}`}>
                            {rec.status}
                          </span>
                        </td>
                        <td className="num">{formatDate(rec.date)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <EmptyState
                icon={ClipboardCheck}
                title="No records yet"
                text="Period attendance will show up here once it is marked."
              />
            )}
          </div>
        </>
      )}

      {/* ========================================================= */}
      {/* VIEW 2: TEACHER                                            */}
      {/* ========================================================= */}
      {isTeacher && !loading && dashboardData && (
        <>
          <section className="ui-stat-grid dash-grid-4">
            <StatCard
              label="Assigned classes"
              value={dashboardData.assignedClasses?.length ?? 0}
              hint="Teaching allocations"
              icon={Layers}
            />
            <StatCard
              label="Assigned subjects"
              value={dashboardData.assignedSubjects?.length ?? 0}
              hint="Subjects you teach"
              icon={BookOpen}
            />
            <StatCard
              label="Lectures today"
              value={dashboardData.todayTimetable?.length ?? 0}
              hint={`${dashboardData.pendingAttendance?.length ?? 0} pending attendance`}
              icon={CalendarDays}
              tone={(dashboardData.pendingAttendance?.length ?? 0) > 0 ? "warning" : ""}
            />
            <StatCard
              label="Marked today"
              value={dashboardData.todayAttendance?.totalMarked ?? 0}
              hint={`${dashboardData.todayAttendance?.present ?? 0} present · ${
                dashboardData.todayAttendance?.absent ?? 0
              } absent`}
              icon={CheckCircle2}
              tone="success"
            />
          </section>

          <section className="ui-grid-main-side">
            {/* Today's schedule */}
            <div className="ui-card">
              <div className="ui-card-header">
                <div>
                  <h2>Today's schedule</h2>
                  <p>
                    {dashboardData.dayOfWeek} · {formatDate(dashboardData.todayDate)}
                  </p>
                </div>
                <Link to="/timetable" className="ui-btn ui-btn-ghost ui-btn-sm">
                  Full timetable <ChevronRight size={14} />
                </Link>
              </div>

              {dashboardData.todayTimetable && dashboardData.todayTimetable.length > 0 ? (
                <ul className="dash-schedule">
                  {dashboardData.todayTimetable.map((slot) => (
                    <li key={slot._id} className="dash-slot">
                      <div className="dash-slot-period">
                        <span>Period</span>
                        <strong>{slot.periodNumber}</strong>
                      </div>
                      <div className="dash-slot-info">
                        <div className="ui-cell-primary">
                          {slot.subject?.name}
                          {slot.subject?.code && (
                            <span className="ui-cell-sub dash-inline"> {slot.subject.code}</span>
                          )}
                          {slot.isSubstitute && (
                            <span className="ui-badge ui-badge-warning dash-inline" style={{ marginLeft: 8 }}>
                              Substitute
                            </span>
                          )}
                        </div>
                        <div className="dash-slot-meta">
                          <span>
                            {slot.classSection?.name} · Sec {slot.classSection?.section}
                          </span>
                          {slot.isSubstitute && slot.originalTeacher && (
                            <span>Covering for {slot.originalTeacher}</span>
                          )}
                          <span className="dash-slot-room">
                            <MapPin size={12} />
                            {slot.roomNo || "Main Hall"}
                          </span>
                        </div>
                      </div>
                      <div className="dash-slot-action">
                        {slot.isAttendanceMarked ? (
                          <span className="ui-badge ui-badge-success">
                            <Check size={12} />
                            Recorded
                          </span>
                        ) : (
                          <Link
                            to="/attendance"
                            state={{
                              classSectionId: slot.classSection?._id,
                              subjectId: slot.subject?._id,
                              periodNumber: slot.periodNumber,
                              date: dashboardData.todayDate,
                            }}
                            className="ui-btn ui-btn-primary ui-btn-sm"
                          >
                            <ClipboardCheck size={14} />
                            Take attendance
                          </Link>
                        )}
                      </div>
                    </li>
                  ))}
                </ul>
              ) : (
                <EmptyState
                  icon={CalendarX}
                  title="No lectures today"
                  text={`You have no scheduled lectures on ${dashboardData.dayOfWeek}.`}
                />
              )}
            </div>

            <QuickActions
              title="Quick actions"
              items={[
                { to: "/attendance", label: "Mark attendance", icon: ClipboardCheck },
                { to: "/qr-attendance", label: "Start QR attendance", icon: QrCode },
                { to: "/leaves", label: "Leave requests", icon: FileText },
                { to: "/calendar", label: "My schedule calendar", icon: CalendarRange },
                { to: "/analytics", label: "Class analytics", icon: LineChart },
              ]}
            />
          </section>

          {/* Assigned classes */}
          <div className="ui-card">
            <div className="ui-card-header">
              <div>
                <h2>My classes</h2>
                <p>Average attendance across conducted lectures</p>
              </div>
              <span className="ui-badge">{dashboardData.assignedClasses?.length ?? 0} classes</span>
            </div>

            {dashboardData.classWiseStats && dashboardData.classWiseStats.length > 0 ? (
              <div className="ui-table-wrap">
                <table className="ui-table">
                  <thead>
                    <tr>
                      <th>Class</th>
                      <th>Department</th>
                      <th className="num">Students</th>
                      <th className="num">Lectures</th>
                      <th className="dash-col-rate">Avg. attendance</th>
                      <th className="num">Action</th>
                    </tr>
                  </thead>
                  <tbody>
                    {dashboardData.classWiseStats.map((cls) => (
                      <tr key={cls.classSectionId}>
                        <td>
                          <div className="ui-cell-primary">{cls.name}</div>
                          <div className="ui-cell-sub">
                            Sem {cls.semester} · Sec {cls.section}
                          </div>
                        </td>
                        <td>{cls.department?.code || "-"}</td>
                        <td className="num">{cls.enrolledStudents}</td>
                        <td className="num">{cls.totalLecturesConducted}</td>
                        <td>
                          <RateBar value={cls.averageAttendanceRate} />
                        </td>
                        <td className="num">
                          <Link to="/attendance" className="ui-btn ui-btn-secondary ui-btn-sm">
                            Mark
                          </Link>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <EmptyState
                icon={Layers}
                title="No classes assigned"
                text="Classes assigned to your profile will appear here."
              />
            )}
          </div>
        </>
      )}

      {/* ========================================================= */}
      {/* VIEW 3: STUDENT                                            */}
      {/* ========================================================= */}
      {isStudent && !loading && dashboardData && (
        <>
          {/* Shortage notice */}
          {dashboardData.overall?.isDefaulter && dashboardData.overall?.totalLectures > 0 && (
            <div className="ui-alert ui-alert-warning dash-alert">
              <AlertTriangle size={18} />
              <div className="ui-alert-body">
                <strong>Attendance shortage.</strong> Your attendance is{" "}
                <strong>{dashboardData.overall?.percentage}%</strong>, below the required 75%.
                Attend the next{" "}
                <strong>{dashboardData.overall?.requiredLecturesTo75} lectures</strong> without
                absence to regain exam eligibility.
              </div>
            </div>
          )}

          {/* Student shortcuts */}
          <div className="dash-student-actions">
            <Link to="/scan" className="ui-card dash-student-action">
              <span className="ui-stat-icon"><ScanLine size={18} /></span>
              <span>
                <strong>Scan QR attendance</strong>
                <small>Check in to your current lecture</small>
              </span>
              <ChevronRight size={16} className="dash-student-action-chevron" />
            </Link>
            <Link to="/leaves" className="ui-card dash-student-action">
              <span className="ui-stat-icon warning"><FileText size={18} /></span>
              <span>
                <strong>Apply for leave</strong>
                <small>Request leave and track approvals</small>
              </span>
              <ChevronRight size={16} className="dash-student-action-chevron" />
            </Link>
          </div>

          {/* Hero: overall attendance + profile */}
          <section className="ui-card dash-hero">
            <div className="dash-hero-metric">
              <div className="dash-hero-label">
                Overall attendance
                <span
                  className={`ui-badge ${
                    dashboardData.overall?.isEligible ? "ui-badge-success" : "ui-badge-danger"
                  }`}
                >
                  {dashboardData.overall?.isEligible ? (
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
              <div
                className={`dash-hero-value dash-num ${
                  dashboardData.overall?.isEligible ? "success" : "danger"
                }`}
              >
                {dashboardData.overall?.percentage ?? 0}%
              </div>
              <div className="dash-hero-bar">
                <div
                  className={`ui-progress ${
                    dashboardData.overall?.isEligible ? "success" : "danger"
                  }`}
                >
                  <span
                    style={{
                      width: `${Math.max(
                        0,
                        Math.min(100, Number(dashboardData.overall?.percentage) || 0)
                      )}%`,
                    }}
                  />
                </div>
                <span className="dash-hero-marker" aria-hidden="true" />
              </div>
              <div className="dash-hero-hint">
                <span className="dash-num">
                  {dashboardData.overall?.attended ?? 0} of{" "}
                  {dashboardData.overall?.totalLectures ?? 0}
                </span>{" "}
                lectures attended · 75% required
                {!dashboardData.overall?.isEligible &&
                  dashboardData.overall?.totalLectures > 0 && (
                    <>
                      {" "}
                      · attend{" "}
                      <strong>{dashboardData.overall?.requiredLecturesTo75}</strong> more to
                      recover
                    </>
                  )}
              </div>
            </div>

            <div className="dash-hero-profile">
              <div className="dash-hero-who">
                <span className="ui-avatar">{avatarLetter}</span>
                <div>
                  <div className="ui-cell-primary">{dashboardData.student?.name || "Student"}</div>
                  <div className="ui-cell-sub">{user?.email}</div>
                </div>
              </div>
              <dl className="dash-meta">
                <div>
                  <dt>Roll no.</dt>
                  <dd>{dashboardData.student?.rollNo || "N/A"}</dd>
                </div>
                <div>
                  <dt>Class</dt>
                  <dd>
                    {dashboardData.student?.classSection?.name ||
                      dashboardData.student?.className ||
                      "General Cohort"}
                  </dd>
                </div>
                <div>
                  <dt>Semester</dt>
                  <dd>{dashboardData.student?.semester || 1}</dd>
                </div>
                <div>
                  <dt>Session</dt>
                  <dd>{dashboardData.academicSession?.name || "Current"}</dd>
                </div>
              </dl>
            </div>
          </section>

          <section className="ui-stat-grid dash-grid-4">
            <StatCard
              label="Lectures held"
              value={dashboardData.overall?.totalLectures ?? 0}
              hint={`${dashboardData.overall?.attended ?? 0} attended`}
              icon={CalendarDays}
            />
            <StatCard
              label="Present"
              value={dashboardData.overall?.present ?? 0}
              hint="On time"
              icon={CheckCircle2}
              tone="success"
            />
            <StatCard
              label="Late"
              value={dashboardData.overall?.late ?? 0}
              hint="Counted as attended"
              icon={Clock}
              tone="warning"
            />
            <StatCard
              label="Absent / excused"
              value={(dashboardData.overall?.absent ?? 0) + (dashboardData.overall?.excused ?? 0)}
              hint={`${dashboardData.overall?.absent ?? 0} absent · ${
                dashboardData.overall?.excused ?? 0
              } excused`}
              icon={XCircle}
              tone="danger"
            />
          </section>

          {/* Subject-wise breakdown */}
          <div className="ui-card">
            <div className="ui-card-header">
              <div>
                <h2>Subject-wise attendance</h2>
                <p>Eligibility is assessed per subject at 75%</p>
              </div>
              <span className="ui-badge">{dashboardData.subjectWise?.length ?? 0} subjects</span>
            </div>

            {dashboardData.subjectWise && dashboardData.subjectWise.length > 0 ? (
              <div className="ui-table-wrap">
                <table className="ui-table">
                  <thead>
                    <tr>
                      <th>Subject</th>
                      <th>Type</th>
                      <th className="num">Lectures</th>
                      <th className="num">Attended</th>
                      <th className="num">Absent</th>
                      <th className="dash-col-rate">Rate</th>
                      <th>Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {dashboardData.subjectWise.map((sub, idx) => (
                      <tr key={sub.subject?.id || idx}>
                        <td>
                          <div className="ui-cell-primary">
                            {sub.subject?.name || "General Module"}
                          </div>
                          <div className="ui-cell-sub">{sub.subject?.code}</div>
                        </td>
                        <td>
                          <span className="ui-badge">{sub.subject?.type || "Theory"}</span>
                        </td>
                        <td className="num">{sub.totalLectures}</td>
                        <td className="num">
                          {sub.attended}
                          {sub.late > 0 && <span className="dash-late"> ({sub.late} late)</span>}
                        </td>
                        <td className="num">{sub.absent}</td>
                        <td>
                          <RateBar value={sub.percentage} />
                        </td>
                        <td>
                          {sub.isEligible ? (
                            <span className="ui-badge ui-badge-success">Eligible</span>
                          ) : (
                            <span className="ui-badge ui-badge-danger">
                              Short · +{sub.requiredLecturesTo75}
                            </span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <EmptyState
                icon={BookOpen}
                title="No attendance yet"
                text="No period attendance has been recorded for your subjects."
              />
            )}
          </div>

          <section className="ui-grid-main-side">
            {/* Recent history */}
            <div className="ui-card">
              <div className="ui-card-header">
                <div>
                  <h2>Recent attendance</h2>
                  <p>Your latest period records</p>
                </div>
              </div>

              {dashboardData.recentAttendance && dashboardData.recentAttendance.length > 0 ? (
                <div className="ui-table-wrap">
                  <table className="ui-table">
                    <thead>
                      <tr>
                        <th>Date</th>
                        <th className="num">Period</th>
                        <th>Subject</th>
                        <th>Status</th>
                      </tr>
                    </thead>
                    <tbody>
                      {dashboardData.recentAttendance.map((rec) => (
                        <tr key={rec._id}>
                          <td className="dash-num">{formatDate(rec.date)}</td>
                          <td className="num">{rec.periodNumber}</td>
                          <td>{rec.subjectId?.name || "Subject"}</td>
                          <td>
                            <span className={`ui-badge ${statusBadge(rec.status)}`}>
                              {rec.status}
                            </span>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <EmptyState icon={ClipboardCheck} text="No recent period records." />
              )}
            </div>

            <div className="ui-stack">
              {/* Today's schedule */}
              <div className="ui-card">
                <div className="ui-card-header">
                  <div>
                    <h2>Today's lectures</h2>
                    <p>
                      {dashboardData.dayOfWeek} · {formatDate(dashboardData.todayDate)}
                    </p>
                  </div>
                  <Link to="/timetable" className="ui-btn ui-btn-ghost ui-btn-sm">
                    Week <ChevronRight size={14} />
                  </Link>
                </div>

                {dashboardData.todayTimetable && dashboardData.todayTimetable.length > 0 ? (
                  <ul className="dash-schedule">
                    {dashboardData.todayTimetable.map((slot) => (
                      <li key={slot._id} className="dash-slot">
                        <div className="dash-slot-period">
                          <span>Period</span>
                          <strong>{slot.periodNumber}</strong>
                        </div>
                        <div className="dash-slot-info">
                          <div className="ui-cell-primary">{slot.subject?.name}</div>
                          <div className="dash-slot-meta">
                            <span>{slot.teacherId?.name || "Assigned Teacher"}</span>
                            <span className="dash-slot-room">
                              <MapPin size={12} />
                              {slot.roomNo || "Room-204"}
                            </span>
                          </div>
                        </div>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <EmptyState
                    icon={CalendarX}
                    text={`No lectures scheduled for your class on ${dashboardData.dayOfWeek}.`}
                  />
                )}
              </div>

              {/* Legacy archive */}
              <div className="ui-card">
                <div className="ui-card-header">
                  <div>
                    <h2>Daily attendance archive</h2>
                    <p>Records from the previous system</p>
                  </div>
                  <span className="ui-stat-icon neutral">
                    <Archive size={16} />
                  </span>
                </div>
                <dl className="dash-mini-grid">
                  <div>
                    <dt>Total days</dt>
                    <dd>{dashboardData.legacy?.totalDays ?? 0}</dd>
                  </div>
                  <div>
                    <dt>Present</dt>
                    <dd className="success">{dashboardData.legacy?.presentDays ?? 0}</dd>
                  </div>
                  <div>
                    <dt>Absent</dt>
                    <dd className="danger">{dashboardData.legacy?.absentDays ?? 0}</dd>
                  </div>
                  <div>
                    <dt>Rate</dt>
                    <dd>{dashboardData.legacy?.percentage ?? 0}%</dd>
                  </div>
                </dl>
              </div>
            </div>
          </section>
        </>
      )}
    </div>
  );
}

export default Dashboard;
