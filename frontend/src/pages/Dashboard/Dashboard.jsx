import { Link, useNavigate } from "react-router-dom";
import { useState, useEffect, useCallback } from "react";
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

  return (
    <div className="dashboard">
      {/* Role-Aware Sidebar */}
      <aside className="sidebar">
        <h2 className="logo">📚 Attendify</h2>

        <nav>
          <Link to="/dashboard" className="active">
            🏠 Dashboard
          </Link>

          {!isStudent && (
            <>
              <Link to="/students">👨‍🎓 Students</Link>
              <Link to="/attendance">📋 Attendance</Link>
              <Link to="/reports">📊 Reports</Link>
              <Link to="/timetable">📅 Timetable</Link>
            </>
          )}

          {isAdmin && (
            <>
              <Link to="/academic">🏛️ Academic Masters</Link>
              <Link to="/users">👥 Manage Users</Link>
              <Link to="/audit-logs">🛡️ Audit Logs</Link>
            </>
          )}

          {isStudent && (
            <>
              <Link to="/timetable">📅 My Timetable</Link>
            </>
          )}
        </nav>

        <button className="logout-btn" onClick={handleLogout}>
          🚪 Logout
        </button>
      </aside>

      {/* Main Content */}
      <main className="main-content">
        {/* Topbar */}
        <header className="topbar">
          <div>
            <h1>
              {isAdmin
                ? "Institution Administrator Console"
                : isTeacher
                ? "Faculty Attendance Dashboard"
                : "Student Academic Portal"}
            </h1>
            <p>
              Welcome back, <strong>{userName}</strong> 👋 &bull; Today:{" "}
              {formatDate(todayStr)}
            </p>
          </div>

          <div className="topbar-right">
            <button
              className="topbar-refresh-btn"
              onClick={fetchDashboardData}
              title="Refresh dashboard metrics"
            >
              🔄 Refresh
            </button>

            <div className="profile">
              <div className="profile-avatar">{avatarLetter}</div>
              <div>
                <div style={{ display: "flex", alignItems: "center", gap: "6px" }}>
                  <strong>{userName}</strong>
                  <span
                    className={`role-badge ${
                      isAdmin ? "role-admin" : isTeacher ? "role-teacher" : "role-student"
                    }`}
                  >
                    {isAdmin ? "Admin" : isTeacher ? "Faculty" : "Student"}
                  </span>
                </div>
                <span>{user?.email}</span>
              </div>
            </div>

            <button
              className="topbar-logout-btn"
              onClick={handleLogout}
              title="Logout from account"
            >
              🚪 Logout
            </button>
          </div>
        </header>

        {/* Loading and Error Feedback */}
        {error && (
          <div className="dashboard-alert error">
            <span>⚠️ {error}</span>
            <button className="dashboard-retry-btn" onClick={fetchDashboardData}>
              Retry
            </button>
          </div>
        )}

        {loading && (
          <div className="dashboard-alert loading">
            <span>⏳ Fetching real-time institutional metrics from MongoDB Atlas...</span>
          </div>
        )}

        {/* ========================================================= */}
        {/* VIEW 1: ADMINISTRATOR INSTITUTIONAL DASHBOARD             */}
        {/* ========================================================= */}
        {isAdmin && !loading && dashboardData && (
          <>
            {/* Academic Masters Overview (6 KPI Cards) */}
            <section className="stats stats-6">
              <div className="stat-card">
                <div className="stat-icon">👨‍🎓</div>
                <div>
                  <p>Students</p>
                  <h2>{dashboardData.counts?.totalStudents ?? 0}</h2>
                  <div className="today-subtext">Enrolled in roster</div>
                </div>
              </div>

              <div className="stat-card">
                <div className="stat-icon">👨‍🏫</div>
                <div>
                  <p>Faculty</p>
                  <h2>{dashboardData.counts?.totalTeachers ?? 0}</h2>
                  <div className="today-subtext">Approved teachers</div>
                </div>
              </div>

              <div className="stat-card">
                <div className="stat-icon">🏛️</div>
                <div>
                  <p>Session</p>
                  <h2 style={{ fontSize: "18px" }}>
                    {dashboardData.academicSession?.name || "Active"}
                  </h2>
                  <div className="today-subtext">
                    {dashboardData.academicSession?.isCurrent ? "★ Current Term" : "Standard"}
                  </div>
                </div>
              </div>

              <div className="stat-card">
                <div className="stat-icon">🏢</div>
                <div>
                  <p>Departments</p>
                  <h2>{dashboardData.counts?.totalDepartments ?? 0}</h2>
                  <div className="today-subtext">Active departments</div>
                </div>
              </div>

              <div className="stat-card">
                <div className="stat-icon">🏫</div>
                <div>
                  <p>Class Sections</p>
                  <h2>{dashboardData.counts?.totalClassSections ?? 0}</h2>
                  <div className="today-subtext">Active cohorts</div>
                </div>
              </div>

              <div className="stat-card">
                <div className="stat-icon">📖</div>
                <div>
                  <p>Subjects</p>
                  <h2>{dashboardData.counts?.totalSubjects ?? 0}</h2>
                  <div className="today-subtext">Curriculum modules</div>
                </div>
              </div>
            </section>

            {/* Today's Attendance Performance (4 Cards) */}
            <section className="stats">
              <div className="stat-card">
                <div className="stat-icon">📈</div>
                <div>
                  <p>Today's Attendance Rate</p>
                  <h2
                    style={{
                      color:
                        dashboardData.todayAttendance?.percentage >= 75
                          ? "#16a34a"
                          : "#dc2626",
                    }}
                  >
                    {dashboardData.todayAttendance?.percentage ?? 0}%
                  </h2>
                  <div className="today-subtext">
                    {dashboardData.todayAttendance?.totalMarked ?? 0} total records today
                  </div>
                </div>
              </div>

              <div className="stat-card">
                <div className="stat-icon">✅</div>
                <div>
                  <p>Present</p>
                  <h2>{dashboardData.todayAttendance?.present ?? 0}</h2>
                  <div className="today-subtext">On-time attendees</div>
                </div>
              </div>

              <div className="stat-card">
                <div className="stat-icon">⚠️</div>
                <div>
                  <p>Late</p>
                  <h2>{dashboardData.todayAttendance?.late ?? 0}</h2>
                  <div className="today-subtext">Counted towards attendance</div>
                </div>
              </div>

              <div className="stat-card">
                <div className="stat-icon">❌</div>
                <div>
                  <p>Absent / Excused</p>
                  <h2>
                    {(dashboardData.todayAttendance?.absent ?? 0) +
                      (dashboardData.todayAttendance?.excused ?? 0)}
                  </h2>
                  <div className="today-subtext">
                    {dashboardData.todayAttendance?.absent ?? 0} Absent &bull;{" "}
                    {dashboardData.todayAttendance?.excused ?? 0} Excused
                  </div>
                </div>
              </div>
            </section>

            {/* Main Content Grid: Class Summary & Defaulter Watchlist */}
            <section className="dashboard-grid">
              {/* Class-Wise Attendance Summary */}
              <div className="dashboard-card">
                <div className="section-heading">
                  <h2>Class Cohort Attendance Summary</h2>
                  <span>{dashboardData.classWiseSummary?.length ?? 0} Classes</span>
                </div>

                <div className="dashboard-table-container">
                  <table>
                    <thead>
                      <tr>
                        <th>Class Section</th>
                        <th>Students</th>
                        <th>Marked Today</th>
                        <th>Present / Late</th>
                        <th>Absent</th>
                        <th>Today Rate</th>
                      </tr>
                    </thead>
                    <tbody>
                      {dashboardData.classWiseSummary &&
                      dashboardData.classWiseSummary.length > 0 ? (
                        dashboardData.classWiseSummary.map((cls) => (
                          <tr key={cls.classSectionId}>
                            <td>
                              <strong>{cls.name}</strong>
                              <div style={{ fontSize: "11px", color: "#64748b" }}>
                                {cls.degree} &bull; Sem {cls.semester} &bull; Sec {cls.section}
                              </div>
                            </td>
                            <td>{cls.totalStudents}</td>
                            <td>{cls.todayTotalMarked}</td>
                            <td>
                              <span className="present">{cls.todayPresent}</span>{" "}
                              {cls.todayLate > 0 && (
                                <span className="late">+{cls.todayLate} L</span>
                              )}
                            </td>
                            <td>
                              <span className="absent">{cls.todayAbsent}</span>
                            </td>
                            <td>
                              <div className="progress-container">
                                <div className="progress-track">
                                  <div
                                    className="progress-fill"
                                    style={{
                                      width: `${Math.min(100, cls.todayAttendanceRate)}%`,
                                      backgroundColor:
                                        cls.todayAttendanceRate >= 75 ? "#16a34a" : "#dc2626",
                                    }}
                                  />
                                </div>
                                <span style={{ fontWeight: 600, minWidth: "42px" }}>
                                  {cls.todayAttendanceRate}%
                                </span>
                              </div>
                            </td>
                          </tr>
                        ))
                      ) : (
                        <tr>
                          <td colSpan="6" style={{ textAlign: "center", padding: "20px" }}>
                            No active classes found.
                          </td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>
              </div>

              {/* Quick Actions & Defaulter Summary */}
              <div>
                {/* Defaulter Summary Card */}
                <div className="dashboard-card">
                  <div className="section-heading">
                    <h2>Defaulter Watchlist (&lt;75%)</h2>
                    <Link to="/reports">View All</Link>
                  </div>

                  <div style={{ marginBottom: "12px", fontSize: "13px", color: "#64748b" }}>
                    Total At-Risk Students:{" "}
                    <strong style={{ color: "#dc2626" }}>
                      {dashboardData.defaulterSummary?.totalDefaulters ?? 0}
                    </strong>
                  </div>

                  {dashboardData.defaulterSummary?.defaulters &&
                  dashboardData.defaulterSummary.defaulters.length > 0 ? (
                    <div className="dashboard-table-container">
                      <table>
                        <thead>
                          <tr>
                            <th>Student</th>
                            <th>Rate</th>
                            <th>Recovery</th>
                          </tr>
                        </thead>
                        <tbody>
                          {dashboardData.defaulterSummary.defaulters.map((def) => (
                            <tr key={def.studentId}>
                              <td>
                                <strong>{def.name}</strong>
                                <div style={{ fontSize: "11px", color: "#64748b" }}>
                                  {def.rollNo || def.className}
                                </div>
                              </td>
                              <td style={{ color: "#dc2626", fontWeight: 700 }}>
                                {def.percentage}%
                              </td>
                              <td>
                                <span className="badge-pill warning">
                                  +{def.requiredLecturesTo75} needed
                                </span>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  ) : (
                    <div className="empty-state" style={{ padding: "16px" }}>
                      <p>✅ Zero defaulters detected across all cohorts.</p>
                    </div>
                  )}
                </div>

                {/* Quick Navigation Card */}
                <div className="dashboard-card quick-card">
                  <h2>Administrative Shortcuts</h2>
                  <Link to="/attendance">
                    <button>📋 Mark Period Attendance</button>
                  </Link>
                  <Link to="/students">
                    <button>👨‍🎓 Student Enrollment & Directory</button>
                  </Link>
                  <Link to="/timetable">
                    <button>📅 Timetable Manager</button>
                  </Link>
                  <Link to="/academic">
                    <button>🏛️ Academic Master Console</button>
                  </Link>
                  <Link to="/reports">
                    <button>📊 Comprehensive Reports</button>
                  </Link>
                  <Link to="/users">
                    <button>👥 Manage Users & Faculty Approvals</button>
                  </Link>
                  <Link to="/audit-logs">
                    <button>🛡️ Security & Audit Logs</button>
                  </Link>
                </div>
              </div>
            </section>

            {/* Recent Attendance Stream */}
            <div className="dashboard-card">
              <div className="section-heading">
                <h2>Recent Attendance Stream</h2>
                <Link to="/reports">Explore Reports</Link>
              </div>

              <div className="dashboard-table-container">
                <table>
                  <thead>
                    <tr>
                      <th>Student</th>
                      <th>Class</th>
                      <th>Subject</th>
                      <th>Status</th>
                      <th>Date</th>
                    </tr>
                  </thead>
                  <tbody>
                    {dashboardData.recentActivity && dashboardData.recentActivity.length > 0 ? (
                      dashboardData.recentActivity.map((rec) => (
                        <tr key={rec._id}>
                          <td>
                            <strong>{rec.studentId?.name || "Unknown"}</strong>
                            <div style={{ fontSize: "11px", color: "#64748b" }}>
                              {rec.studentId?.rollNo || "-"}
                            </div>
                          </td>
                          <td>{rec.classSectionId?.name || "Cohort"}</td>
                          <td>
                            {rec.subjectId?.name || "General"}
                            {rec.subjectId?.code && (
                              <span style={{ fontSize: "11px", color: "#64748b" }}>
                                {" "}
                                [{rec.subjectId.code}]
                              </span>
                            )}
                          </td>
                          <td>
                            <span
                              className={
                                rec.status === "Present"
                                  ? "present"
                                  : rec.status === "Absent"
                                  ? "absent"
                                  : rec.status === "Late"
                                  ? "late"
                                  : "excused"
                              }
                            >
                              {rec.status}
                            </span>
                          </td>
                          <td>{formatDate(rec.date)}</td>
                        </tr>
                      ))
                    ) : (
                      <tr>
                        <td colSpan="5" style={{ textAlign: "center", padding: "20px" }}>
                          No period attendance records recorded yet.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </>
        )}

        {/* ========================================================= */}
        {/* VIEW 2: FACULTY / TEACHER DASHBOARD                       */}
        {/* ========================================================= */}
        {isTeacher && !loading && dashboardData && (
          <>
            {/* Faculty Key Metrics */}
            <section className="stats">
              <div className="stat-card">
                <div className="stat-icon">🏫</div>
                <div>
                  <p>Assigned Classes</p>
                  <h2>{dashboardData.assignedClasses?.length ?? 0}</h2>
                  <div className="today-subtext">Teaching allocations</div>
                </div>
              </div>

              <div className="stat-card">
                <div className="stat-icon">📖</div>
                <div>
                  <p>Assigned Subjects</p>
                  <h2>{dashboardData.assignedSubjects?.length ?? 0}</h2>
                  <div className="today-subtext">Curriculum modules</div>
                </div>
              </div>

              <div className="stat-card">
                <div className="stat-icon">📅</div>
                <div>
                  <p>Today's Lectures</p>
                  <h2>{dashboardData.todayTimetable?.length ?? 0}</h2>
                  <div className="today-subtext">
                    {dashboardData.pendingAttendance?.length ?? 0} Pending Attendance
                  </div>
                </div>
              </div>

              <div className="stat-card">
                <div className="stat-icon">✅</div>
                <div>
                  <p>Today's Marked</p>
                  <h2>{dashboardData.todayAttendance?.totalMarked ?? 0}</h2>
                  <div className="today-subtext">
                    {dashboardData.todayAttendance?.present ?? 0} Present &bull;{" "}
                    {dashboardData.todayAttendance?.absent ?? 0} Absent
                  </div>
                </div>
              </div>
            </section>

            {/* Today's Lecture Schedule & Pending Attendance */}
            <div className="dashboard-card">
              <div className="section-heading">
                <h2>
                  Today's Schedule &bull; {dashboardData.dayOfWeek} (
                  {formatDate(dashboardData.todayDate)})
                </h2>
                <Link to="/timetable">Full Weekly Timetable &rarr;</Link>
              </div>

              {dashboardData.todayTimetable && dashboardData.todayTimetable.length > 0 ? (
                <div className="timetable-timeline">
                  {dashboardData.todayTimetable.map((slot) => (
                    <div className="timetable-card" key={slot._id}>
                      <div className="slot-header">
                        <span className="slot-period">Period {slot.periodNumber}</span>
                        <span className="slot-room">{slot.roomNo || "Main Hall"}</span>
                      </div>
                      <div className="slot-subject">
                        {slot.subject?.name} [{slot.subject?.code}]
                      </div>
                      <div className="slot-class">
                        {slot.classSection?.name} (Sec {slot.classSection?.section})
                      </div>
                      <div className="slot-action">
                        {slot.isAttendanceMarked ? (
                          <button className="slot-btn completed">✅ Attendance Recorded</button>
                        ) : (
                          <Link
                            to="/attendance"
                            state={{
                              classSectionId: slot.classSection?._id,
                              subjectId: slot.subject?._id,
                              periodNumber: slot.periodNumber,
                              date: dashboardData.todayDate,
                            }}
                          >
                            <button className="slot-btn pending">
                              📋 Take Attendance Now
                            </button>
                          </Link>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              ) : (
                <div className="empty-state">
                  <div className="empty-state-icon">☕</div>
                  <p>No scheduled lectures for you on {dashboardData.dayOfWeek}.</p>
                </div>
              )}
            </div>

            {/* Assigned Classes Overview & Quick Actions */}
            <section className="dashboard-grid">
              <div className="dashboard-card">
                <div className="section-heading">
                  <h2>My Assigned Classes</h2>
                  <span>{dashboardData.assignedClasses?.length ?? 0} Cohorts</span>
                </div>

                <div className="dashboard-table-container">
                  <table>
                    <thead>
                      <tr>
                        <th>Class Section</th>
                        <th>Department</th>
                        <th>Students</th>
                        <th>Lectures Conducted</th>
                        <th>Avg Attendance</th>
                        <th>Action</th>
                      </tr>
                    </thead>
                    <tbody>
                      {dashboardData.classWiseStats && dashboardData.classWiseStats.length > 0 ? (
                        dashboardData.classWiseStats.map((cls) => (
                          <tr key={cls.classSectionId}>
                            <td>
                              <strong>{cls.name}</strong>
                              <div style={{ fontSize: "11px", color: "#64748b" }}>
                                Sem {cls.semester} &bull; Sec {cls.section}
                              </div>
                            </td>
                            <td>{cls.department?.code || "-"}</td>
                            <td>{cls.enrolledStudents}</td>
                            <td>{cls.totalLecturesConducted}</td>
                            <td>
                              <span
                                style={{
                                  fontWeight: 700,
                                  color:
                                    cls.averageAttendanceRate >= 75 ? "#16a34a" : "#dc2626",
                                }}
                              >
                                {cls.averageAttendanceRate}%
                              </span>
                            </td>
                            <td>
                              <Link to="/attendance">
                                <button className="badge-pill info" style={{ cursor: "pointer" }}>
                                  Mark
                                </button>
                              </Link>
                            </td>
                          </tr>
                        ))
                      ) : (
                        <tr>
                          <td colSpan="6" style={{ textAlign: "center", padding: "20px" }}>
                            No classes assigned to your faculty profile yet.
                          </td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>
              </div>

              {/* Faculty Quick Shortcuts */}
              <div className="dashboard-card quick-card">
                <h2>Faculty Actions</h2>
                <Link to="/attendance">
                  <button>📋 Mark Period Attendance</button>
                </Link>
                <Link to="/students">
                  <button>👨‍🎓 View Assigned Students</button>
                </Link>
                <Link to="/timetable">
                  <button>📅 View Weekly Timetable</button>
                </Link>
                <Link to="/reports">
                  <button>📊 View Attendance Reports</button>
                </Link>
              </div>
            </section>
          </>
        )}

        {/* ========================================================= */}
        {/* VIEW 3: STUDENT ACADEMIC PORTAL                           */}
        {/* ========================================================= */}
        {isStudent && !loading && dashboardData && (
          <>
            {/* Student Profile Hero Banner */}
            <section className="student-hero-banner">
              <div className="student-hero-info">
                <h2>{dashboardData.student?.name || "Student"}</h2>
                <div className="student-hero-badges">
                  <span className="hero-pill">
                    Roll No: {dashboardData.student?.rollNo || "N/A"}
                  </span>
                  <span className="hero-pill">
                    {dashboardData.student?.classSection?.name ||
                      dashboardData.student?.className ||
                      "General Cohort"}
                  </span>
                  <span className="hero-pill">
                    Semester {dashboardData.student?.semester || 1}
                  </span>
                  <span className="hero-pill">
                    Session: {dashboardData.academicSession?.name || "Current"}
                  </span>
                </div>
              </div>

              <div className="student-eligibility-badge">
                <span style={{ fontSize: "12px", color: "#cbd5e1" }}>
                  Examination Eligibility
                </span>
                <div
                  className={`eligibility-status ${
                    dashboardData.overall?.isEligible ? "eligible" : "warning"
                  }`}
                >
                  {dashboardData.overall?.isEligible
                    ? "✅ Eligible for Exams (>=75%)"
                    : "⚠️ Attendance Shortage Warning"}
                </div>
              </div>
            </section>

            {/* Attendance Shortage Alert if Defaulter */}
            {dashboardData.overall?.isDefaulter && dashboardData.overall?.totalLectures > 0 && (
              <div className="attendance-warning-banner">
                <span className="warning-icon">⚠️</span>
                <div>
                  <strong>Mandatory Attendance Shortage Notice:</strong>
                  <p>
                    Your current attendance rate is{" "}
                    <strong>{dashboardData.overall?.percentage}%</strong>. Academic guidelines
                    mandate a minimum of 75% attendance. You must attend the next{" "}
                    <strong>{dashboardData.overall?.requiredLecturesTo75} consecutive lectures</strong>{" "}
                    without absence to restore exam eligibility.
                  </p>
                </div>
              </div>
            )}

            {/* Performance Metric Cards (4 Cards) */}
            <section className="stats">
              <div className="stat-card">
                <div className="stat-icon">📈</div>
                <div>
                  <p>Overall Attendance</p>
                  <h2
                    style={{
                      color: dashboardData.overall?.isEligible ? "#16a34a" : "#dc2626",
                    }}
                  >
                    {dashboardData.overall?.percentage ?? 0}%
                  </h2>
                  <div className="today-subtext">
                    {dashboardData.overall?.attended ?? 0} /{" "}
                    {dashboardData.overall?.totalLectures ?? 0} Lectures Attended
                  </div>
                </div>
              </div>

              <div className="stat-card">
                <div className="stat-icon">✅</div>
                <div>
                  <p>Present</p>
                  <h2>{dashboardData.overall?.present ?? 0}</h2>
                  <div className="today-subtext">On-time attendances</div>
                </div>
              </div>

              <div className="stat-card">
                <div className="stat-icon">⚠️</div>
                <div>
                  <p>Late</p>
                  <h2>{dashboardData.overall?.late ?? 0}</h2>
                  <div className="today-subtext">Counted toward eligibility</div>
                </div>
              </div>

              <div className="stat-card">
                <div className="stat-icon">❌</div>
                <div>
                  <p>Absent / Excused</p>
                  <h2>
                    {(dashboardData.overall?.absent ?? 0) + (dashboardData.overall?.excused ?? 0)}
                  </h2>
                  <div className="today-subtext">
                    {dashboardData.overall?.absent ?? 0} Absent &bull;{" "}
                    {dashboardData.overall?.excused ?? 0} Excused
                  </div>
                </div>
              </div>
            </section>

            {/* Subject-Wise Attendance Breakdown */}
            <div className="dashboard-card">
              <div className="section-heading">
                <h2>Subject-Wise Attendance Breakdown</h2>
                <span>{dashboardData.subjectWise?.length ?? 0} Subjects</span>
              </div>

              <div className="dashboard-table-container">
                <table>
                  <thead>
                    <tr>
                      <th>Subject</th>
                      <th>Type</th>
                      <th>Total Lectures</th>
                      <th>Attended</th>
                      <th>Absent</th>
                      <th>Attendance Rate</th>
                      <th>Exam Eligibility</th>
                    </tr>
                  </thead>
                  <tbody>
                    {dashboardData.subjectWise && dashboardData.subjectWise.length > 0 ? (
                      dashboardData.subjectWise.map((sub, idx) => (
                        <tr key={sub.subject?.id || idx}>
                          <td>
                            <strong>{sub.subject?.name || "General Module"}</strong>
                            <div style={{ fontSize: "11px", color: "#64748b" }}>
                              {sub.subject?.code}
                            </div>
                          </td>
                          <td>
                            <span className="badge-pill info">
                              {sub.subject?.type || "Theory"}
                            </span>
                          </td>
                          <td>{sub.totalLectures}</td>
                          <td>
                            {sub.attended}{" "}
                            <span style={{ fontSize: "11px", color: "#64748b" }}>
                              ({sub.present}P {sub.late > 0 && `+ ${sub.late}L`})
                            </span>
                          </td>
                          <td>
                            <span className="absent">{sub.absent}</span>
                          </td>
                          <td>
                            <div className="progress-container">
                              <div className="progress-track">
                                <div
                                  className="progress-fill"
                                  style={{
                                    width: `${Math.min(100, sub.percentage)}%`,
                                    backgroundColor:
                                      sub.percentage >= 75 ? "#16a34a" : "#dc2626",
                                  }}
                                />
                              </div>
                              <span style={{ fontWeight: 600, minWidth: "40px" }}>
                                {sub.percentage}%
                              </span>
                            </div>
                          </td>
                          <td>
                            {sub.isEligible ? (
                              <span className="badge-pill success">Eligible</span>
                            ) : (
                              <span className="badge-pill danger">
                                Shortage (+{sub.requiredLecturesTo75} needed)
                              </span>
                            )}
                          </td>
                        </tr>
                      ))
                    ) : (
                      <tr>
                        <td colSpan="7" style={{ textAlign: "center", padding: "20px" }}>
                          No period attendance records recorded for your enrolled subjects yet.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </div>

            {/* Today's Timetable for Student */}
            <div className="dashboard-card">
              <div className="section-heading">
                <h2>
                  Today's Lecture Schedule &bull; {dashboardData.dayOfWeek} (
                  {formatDate(dashboardData.todayDate)})
                </h2>
                <Link to="/timetable">View Weekly Timetable &rarr;</Link>
              </div>

              {dashboardData.todayTimetable && dashboardData.todayTimetable.length > 0 ? (
                <div className="timetable-timeline">
                  {dashboardData.todayTimetable.map((slot) => (
                    <div className="timetable-card" key={slot._id}>
                      <div className="slot-header">
                        <span className="slot-period">Period {slot.periodNumber}</span>
                        <span className="slot-room">{slot.roomNo || "Room-204"}</span>
                      </div>
                      <div className="slot-subject">{slot.subject?.name}</div>
                      <div className="slot-class">
                        Faculty: {slot.teacherId?.name || "Assigned Teacher"}
                      </div>
                    </div>
                  ))}
                </div>
              ) : (
                <div className="empty-state">
                  <div className="empty-state-icon">☕</div>
                  <p>No scheduled lectures for your cohort on {dashboardData.dayOfWeek}.</p>
                </div>
              )}
            </div>

            {/* Recent Period Attendance Records & Legacy Records Card */}
            <section className="dashboard-grid">
              {/* Recent Period Attendance */}
              <div className="dashboard-card">
                <div className="section-heading">
                  <h2>Recent Attendance History</h2>
                  <span>Period-wise</span>
                </div>

                <div className="dashboard-table-container">
                  <table>
                    <thead>
                      <tr>
                        <th>Date</th>
                        <th>Period</th>
                        <th>Subject</th>
                        <th>Status</th>
                      </tr>
                    </thead>
                    <tbody>
                      {dashboardData.recentAttendance &&
                      dashboardData.recentAttendance.length > 0 ? (
                        dashboardData.recentAttendance.map((rec) => (
                          <tr key={rec._id}>
                            <td>{formatDate(rec.date)}</td>
                            <td>Period {rec.periodNumber}</td>
                            <td>{rec.subjectId?.name || "Subject"}</td>
                            <td>
                              <span
                                className={
                                  rec.status === "Present"
                                    ? "present"
                                    : rec.status === "Absent"
                                    ? "absent"
                                    : rec.status === "Late"
                                    ? "late"
                                    : "excused"
                                }
                              >
                                {rec.status}
                              </span>
                            </td>
                          </tr>
                        ))
                      ) : (
                        <tr>
                          <td colSpan="4" style={{ textAlign: "center", padding: "16px" }}>
                            No recent period records found.
                          </td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>
              </div>

              {/* Legacy Historical Attendance Card (Kept strictly separate) */}
              <div className="dashboard-card">
                <div className="section-heading">
                  <h2>Historical Daily Attendance</h2>
                  <span className="badge-pill info">Legacy Archive</span>
                </div>

                <p style={{ fontSize: "13px", color: "#64748b", margin: "0 0 16px 0" }}>
                  Archived daily attendance records from the previous system. Preserved
                  separately and not mixed with period-wise calculations.
                </p>

                <div className="stats" style={{ gridTemplateColumns: "repeat(2, 1fr)", gap: "10px" }}>
                  <div className="stat-card" style={{ padding: "12px" }}>
                    <div>
                      <p>Total Days</p>
                      <h3>{dashboardData.legacy?.totalDays ?? 0}</h3>
                    </div>
                  </div>

                  <div className="stat-card" style={{ padding: "12px" }}>
                    <div>
                      <p>Days Present</p>
                      <h3 style={{ color: "#16a34a" }}>
                        {dashboardData.legacy?.presentDays ?? 0}
                      </h3>
                    </div>
                  </div>

                  <div className="stat-card" style={{ padding: "12px" }}>
                    <div>
                      <p>Days Absent</p>
                      <h3 style={{ color: "#dc2626" }}>
                        {dashboardData.legacy?.absentDays ?? 0}
                      </h3>
                    </div>
                  </div>

                  <div className="stat-card" style={{ padding: "12px" }}>
                    <div>
                      <p>Archive Rate</p>
                      <h3>{dashboardData.legacy?.percentage ?? 0}%</h3>
                    </div>
                  </div>
                </div>
              </div>
            </section>
          </>
        )}
      </main>
    </div>
  );
}

export default Dashboard;
