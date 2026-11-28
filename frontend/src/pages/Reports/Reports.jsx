import { useState, useEffect, useMemo } from "react";
import { Link, useNavigate } from "react-router-dom";
import { getAuthHeaders, API_BASE_URL, downloadFile, buildQueryString } from "../../utils/api";
import StudentSummaryModal from "../../components/StudentSummaryModal";
import "./Reports.css";

// Helper: Today's date as YYYY-MM-DD
const getTodayDateString = () => {
  const d = new Date();
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
};

// Helper: First day of current month as YYYY-MM-DD
const getFirstDayOfMonth = () => {
  const d = new Date();
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, "0");
  return `${year}-${month}-01`;
};

function Reports() {
  const navigate = useNavigate();

  // Current logged in user
  const currentUser = useMemo(() => {
    try {
      return JSON.parse(localStorage.getItem("user") || "null");
    } catch {
      return null;
    }
  }, []);

  const isTeacher = currentUser?.role === "teacher";

  // Filter Master Options
  const [sessions, setSessions] = useState([]);
  const [classSections, setClassSections] = useState([]);
  const [subjects, setSubjects] = useState([]);

  // Selected Filters
  const [selectedSessionId, setSelectedSessionId] = useState("");
  const [selectedClassId, setSelectedClassId] = useState("");
  const [selectedSubjectId, setSelectedSubjectId] = useState("");
  const [startDate, setStartDate] = useState(getFirstDayOfMonth());
  const [endDate, setEndDate] = useState(getTodayDateString());
  const [onlyDefaulters, setOnlyDefaulters] = useState(false);
  const [refreshKey, setRefreshKey] = useState(0);

  // Report Data
  const [report, setReport] = useState(null);
  const [loadingAcademic, setLoadingAcademic] = useState(true);
  const [loadingReport, setLoadingReport] = useState(false);
  const [error, setError] = useState(null);

  // Student Summary Modal
  const [summaryStudentId, setSummaryStudentId] = useState(null);

  // 1. Initial Load of Master Filter Options
  useEffect(() => {
    let ignore = false;

    const loadFilters = async () => {
      try {
        const headers = getAuthHeaders();

        const [sessRes, classRes, subRes] = await Promise.all([
          fetch(`${API_BASE_URL}/api/academic/sessions`, { headers }),
          fetch(`${API_BASE_URL}/api/academic/classes`, { headers }),
          fetch(`${API_BASE_URL}/api/academic/subjects`, { headers }),
        ]);

        if (sessRes.status === 401 || classRes.status === 401 || subRes.status === 401) {
          localStorage.removeItem("token");
          localStorage.removeItem("user");
          navigate("/", { replace: true });
          return;
        }

        const sessData = sessRes.ok ? await sessRes.json() : [];
        const classData = classRes.ok ? await classRes.json() : [];
        const subData = subRes.ok ? await subRes.json() : [];

        if (!ignore) {
          setSessions(sessData);
          setClassSections(classData);
          setSubjects(subData);

          if (sessData.length > 0) {
            const cur = sessData.find((s) => s.isCurrent) || sessData[0];
            setSelectedSessionId(cur._id);
          }

          if (classData.length > 0) {
            setSelectedClassId(classData[0]._id);
          }
          setLoadingAcademic(false);
        }
      } catch (err) {
        if (!ignore) {
          console.error("Error loading report filters:", err);
          setError("Failed to load filter options from server.");
          setLoadingAcademic(false);
        }
      }
    };

    loadFilters();

    return () => {
      ignore = true;
    };
  }, [navigate]);

  // Available subjects for selected class
  const availableSubjects = useMemo(() => {
    if (!selectedClassId) return subjects;
    const selectedClass = classSections.find((c) => c._id === selectedClassId);
    if (!selectedClass) return subjects;

    const matched = subjects.filter((s) => {
      const deptMatch =
        s.departmentId === selectedClass.departmentId?._id ||
        s.departmentId?._id === selectedClass.departmentId?._id ||
        s.departmentId === selectedClass.departmentId;
      const semMatch = !s.semester || s.semester === selectedClass.semester;
      return deptMatch && semMatch;
    });

    return matched.length > 0 ? matched : subjects;
  }, [selectedClassId, classSections, subjects]);

  // 2. Fetch Period-Wise Report
  useEffect(() => {
    let ignore = false;
    if (loadingAcademic) return;

    const loadReport = async () => {
      try {
        const params = new URLSearchParams();

        if (selectedSessionId) params.append("academicSessionId", selectedSessionId);
        if (selectedClassId) params.append("classSectionId", selectedClassId);
        if (selectedSubjectId) params.append("subjectId", selectedSubjectId);
        if (startDate) params.append("startDate", startDate);
        if (endDate) params.append("endDate", endDate);
        if (onlyDefaulters) params.append("onlyDefaulters", "true");

        const response = await fetch(
          `${API_BASE_URL}/api/attendance/reports/period-wise?${params.toString()}`,
          { headers: getAuthHeaders() }
        );

        if (response.status === 401) {
          localStorage.removeItem("token");
          localStorage.removeItem("user");
          navigate("/", { replace: true });
          return;
        }

        if (response.status === 403) {
          if (!ignore) {
            setError("Forbidden: You are not authorized to view reports for the selected class or subject.");
            setReport(null);
            setLoadingReport(false);
          }
          return;
        }

        if (!response.ok) {
          throw new Error("Failed to generate period-wise report.");
        }

        const data = await response.json();
        if (!ignore) {
          setReport(data);
          setLoadingReport(false);
        }
      } catch (err) {
        if (!ignore) {
          console.error("Report fetch error:", err);
          setError(err.message || "Failed to load report from server.");
          setReport(null);
          setLoadingReport(false);
        }
      }
    };

    loadReport();

    return () => {
      ignore = true;
    };
  }, [
    loadingAcademic,
    selectedSessionId,
    selectedClassId,
    selectedSubjectId,
    startDate,
    endDate,
    onlyDefaulters,
    refreshKey,
    navigate,
  ]);

  const handleRefresh = () => {
    setLoadingReport(true);
    setRefreshKey((k) => k + 1);
  };

  // CSV Export & Date Guard States
  const [exporting, setExporting] = useState(null);
  const [exportError, setExportError] = useState(null);

  // 180-Day Guard: Calculate span in inclusive calendar days
  const dateSpanDays = useMemo(() => {
    if (!startDate || !endDate) return 0;
    const start = new Date(startDate);
    const end = new Date(endDate);
    if (isNaN(start.getTime()) || isNaN(end.getTime())) return 0;
    const diffTime = end.getTime() - start.getTime();
    return Math.floor(diffTime / (1000 * 60 * 60 * 24)) + 1;
  }, [startDate, endDate]);

  const isRangeExceeded = dateSpanDays > 180;
  const isDateInverted = Boolean(startDate && endDate && startDate > endDate);
  const isExportDisabled = isRangeExceeded || isDateInverted;

  const handleExport = async (type) => {
    if (isExportDisabled || exporting !== null) return;
    setExporting(type);
    setExportError(null);

    try {
      const params = {};
      if (selectedSessionId) params.academicSessionId = selectedSessionId;
      if (selectedClassId) params.classSectionId = selectedClassId;
      if (selectedSubjectId) params.subjectId = selectedSubjectId;
      if (startDate) params.startDate = startDate;
      if (endDate) params.endDate = endDate;

      const queryString = buildQueryString(params);
      const queryPart = queryString ? `?${queryString}` : "";

      const todayStr = new Date().toISOString().slice(0, 10);
      const classObj = classSections.find((c) => c._id === selectedClassId);
      const classSlug = classObj?.name
        ? classObj.name.replace(/[^a-zA-Z0-9_-]/g, "_")
        : "all";

      let endpoint = "";
      let fallbackFilename = "";

      if (type === "ledger") {
        endpoint = `${API_BASE_URL}/api/export/attendance/period-wise${queryPart}`;
        fallbackFilename = `attendance_ledger_${classSlug}_${startDate || "start"}_to_${endDate || todayStr}.csv`;
      } else if (type === "summary") {
        endpoint = `${API_BASE_URL}/api/export/attendance/summary${queryPart}`;
        fallbackFilename = `attendance_summary_${classSlug}_${startDate || "start"}_to_${endDate || todayStr}.csv`;
      } else if (type === "defaulters") {
        endpoint = `${API_BASE_URL}/api/export/attendance/defaulters${queryPart}`;
        fallbackFilename = `attendance_defaulters_${classSlug}_${startDate || "start"}_to_${endDate || todayStr}.csv`;
      }

      await downloadFile(endpoint, fallbackFilename);
    } catch (err) {
      console.error(`Export ${type} error:`, err);
      setExportError(err.message || "Failed to download export. Please try again.");
    } finally {
      setExporting(null);
    }
  };

  const overall = report?.overallStats;
  const defaulterCount = report?.defaulterCount || 0;
  const studentStats = report?.studentStats || [];
  const subjectStats = report?.subjectStats || [];

  return (
    <div className="reports-page">
      {/* Top Header */}
      <div className="reports-header">
        <div>
          <Link to="/dashboard" className="reports-back-btn">
            ← Back to Dashboard
          </Link>
          <h1>Period-Wise Attendance Reports</h1>
          <p>
            Institutional analytics, subject breakdowns, and 75% eligibility compliance
          </p>
        </div>

        <div className="report-badge-box">
          <span className="report-badge-icon">📈</span>
          <div>
            <span className="badge-subtitle">Compliance Standard</span>
            <strong>75% Mandatory Attendance</strong>
          </div>
        </div>
      </div>

      {/* Filter Controls Panel */}
      <div className="reports-filter-card">
        <div className="filter-card-header">
          <h3>Report Filters & Parameters</h3>
          {isTeacher && (
            <span className="teacher-scope-tag">
              🔒 Scoped to assigned classes & subjects
            </span>
          )}
        </div>

        <div className="filters-grid">
          {/* Academic Session */}
          <div className="filter-item">
            <label htmlFor="filter-session">Academic Session</label>
            <select
              id="filter-session"
              value={selectedSessionId}
              onChange={(e) => setSelectedSessionId(e.target.value)}
              disabled={loadingAcademic || sessions.length === 0}
            >
              <option value="">All Sessions</option>
              {sessions.map((sess) => (
                <option key={sess._id} value={sess._id}>
                  {sess.name} {sess.isCurrent ? "(Current)" : ""}
                </option>
              ))}
            </select>
          </div>

          {/* Class Section */}
          <div className="filter-item">
            <label htmlFor="filter-class">Class Section</label>
            <select
              id="filter-class"
              value={selectedClassId}
              onChange={(e) => setSelectedClassId(e.target.value)}
              disabled={loadingAcademic || classSections.length === 0}
            >
              <option value="">All Classes</option>
              {classSections.map((cls) => (
                <option key={cls._id} value={cls._id}>
                  {cls.name}
                </option>
              ))}
            </select>
          </div>

          {/* Subject */}
          <div className="filter-item">
            <label htmlFor="filter-subject">Subject</label>
            <select
              id="filter-subject"
              value={selectedSubjectId}
              onChange={(e) => setSelectedSubjectId(e.target.value)}
              disabled={loadingAcademic}
            >
              <option value="">All Subjects</option>
              {availableSubjects.map((sub) => (
                <option key={sub._id} value={sub._id}>
                  {sub.code} - {sub.name}
                </option>
              ))}
            </select>
          </div>

          {/* Start Date */}
          <div className="filter-item">
            <label htmlFor="filter-start-date">From Date</label>
            <input
              id="filter-start-date"
              type="date"
              value={startDate}
              onChange={(e) => setStartDate(e.target.value)}
            />
          </div>

          {/* End Date */}
          <div className="filter-item">
            <label htmlFor="filter-end-date">To Date</label>
            <input
              id="filter-end-date"
              type="date"
              value={endDate}
              onChange={(e) => setEndDate(e.target.value)}
            />
          </div>
        </div>

        {/* Filter Footer with Defaulter Toggle and Refresh */}
        <div className="filter-card-footer">
          <label className="defaulter-toggle-label">
            <input
              type="checkbox"
              checked={onlyDefaulters}
              onChange={(e) => setOnlyDefaulters(e.target.checked)}
            />
            <span className="toggle-text">Show Only Defaulters (&lt; 75%)</span>
            {defaulterCount > 0 && (
              <span className="defaulter-count-pill">{defaulterCount}</span>
            )}
          </label>

          <button
            type="button"
            className="apply-filters-btn"
            onClick={handleRefresh}
            disabled={loadingReport}
          >
            {loadingReport ? "Generating Report..." : "🔄 Refresh Report"}
          </button>
        </div>
      </div>

      {/* 180-Day Guard Banner */}
      {isRangeExceeded && (
        <div className="range-exceeded-banner">
          <span className="banner-icon">⚠️</span>
          <div className="banner-text">
            <strong>Export Date Range Exceeded ({dateSpanDays} Days)</strong>
            <p>
              The selected date range spans {dateSpanDays} days. The maximum allowable CSV export range is 180 days.
              Please narrow your date filters to enable data export. (On-screen report metrics remain unaffected.)
            </p>
          </div>
        </div>
      )}

      {/* Inverted Date Guard Banner */}
      {isDateInverted && (
        <div className="range-exceeded-banner">
          <span className="banner-icon">⚠️</span>
          <div className="banner-text">
            <strong>Invalid Date Range</strong>
            <p>From Date cannot be later than To Date. Please select a valid date range to enable exports.</p>
          </div>
        </div>
      )}

      {/* Export Toolbar */}
      <div className="report-export-toolbar">
        <div className="export-toolbar-info">
          <span className="export-toolbar-title">📥 Institutional Data Export</span>
          <span className="export-toolbar-caption">
            Export attendance records formatted for administrative and compliance reporting
          </span>
        </div>
        <div className="export-buttons-group">
          <button
            type="button"
            className="export-btn export-btn-secondary"
            onClick={() => handleExport("ledger")}
            disabled={isExportDisabled || exporting !== null}
            title={
              isRangeExceeded
                ? "Date range exceeds 180 days limit"
                : isDateInverted
                ? "Invalid date range"
                : "Export raw period-wise attendance ledger"
            }
          >
            {exporting === "ledger" ? "⏳ Exporting..." : "📥 Export Detailed Ledger"}
          </button>
          <button
            type="button"
            className="export-btn export-btn-secondary"
            onClick={() => handleExport("summary")}
            disabled={isExportDisabled || exporting !== null}
            title={
              isRangeExceeded
                ? "Date range exceeds 180 days limit"
                : isDateInverted
                ? "Invalid date range"
                : "Export class attendance summary"
            }
          >
            {exporting === "summary" ? "⏳ Exporting..." : "📊 Export Summary CSV"}
          </button>
          <button
            type="button"
            className="export-btn export-btn-warning"
            onClick={() => handleExport("defaulters")}
            disabled={isExportDisabled || exporting !== null}
            title={
              isRangeExceeded
                ? "Date range exceeds 180 days limit"
                : isDateInverted
                ? "Invalid date range"
                : "Export defaulter list (<75%)"
            }
          >
            {exporting === "defaulters" ? "⏳ Exporting..." : "⚠️ Export Defaulters (<75%)"}
          </button>
        </div>
      </div>

      {/* Export Error Alert */}
      {exportError && (
        <div className="export-error-banner">
          <span>⚠️</span>
          <p>{exportError}</p>
          <button
            type="button"
            className="close-banner-btn"
            onClick={() => setExportError(null)}
            title="Dismiss error"
          >
            ✕
          </button>
        </div>
      )}

      {/* Error Message */}
      {error && (
        <div className="report-error-card">
          <span>⚠️</span>
          <p>{error}</p>
        </div>
      )}

      {/* Main Report Content */}
      {loadingReport ? (
        <div className="report-loading-container">
          <div className="spinner"></div>
          <p>Compiling institutional period-wise attendance data...</p>
        </div>
      ) : report ? (
        <>
          {/* Defaulter Alert Banner (If Any Defaulters Found) */}
          {defaulterCount > 0 && (
            <div className="defaulter-alert-banner">
              <span className="alert-icon">⚠️</span>
              <div className="alert-content">
                <strong>{defaulterCount} Student(s) Below 75% Attendance Threshold</strong>
                <p>
                  These students do not meet mandatory eligibility requirements and require additional consecutive lectures to recover.
                </p>
              </div>
            </div>
          )}

          {/* Aggregate Key Metrics */}
          <div className="report-metrics-grid">
            <div className="metric-card total">
              <span className="metric-icon">📑</span>
              <div>
                <span className="metric-title">Total Records</span>
                <h2>{overall?.totalLectures || 0}</h2>
                <small className="metric-caption">Period Attendances</small>
              </div>
            </div>

            <div className="metric-card rate">
              <span className="metric-icon">📈</span>
              <div>
                <span className="metric-title">Overall Rate</span>
                <h2
                  className={
                    (overall?.percentage || 0) >= 75
                      ? "text-success"
                      : "text-danger"
                  }
                >
                  {overall?.percentage || 0}%
                </h2>
                <small className="metric-caption">
                  {(overall?.percentage || 0) >= 75
                    ? "Compliant with 75% standard"
                    : "Below institutional benchmark"}
                </small>
              </div>
            </div>

            <div className="metric-card present">
              <span className="metric-icon">✅</span>
              <div>
                <span className="metric-title">Present</span>
                <h2>{overall?.present || 0}</h2>
                <small className="metric-caption">On Time Marks</small>
              </div>
            </div>

            <div className="metric-card late">
              <span className="metric-icon">⏱</span>
              <div>
                <span className="metric-title">Late</span>
                <h2>{overall?.late || 0}</h2>
                <small className="metric-caption">Attended Late</small>
              </div>
            </div>

            <div className="metric-card absent">
              <span className="metric-icon">❌</span>
              <div>
                <span className="metric-title">Absent</span>
                <h2>{overall?.absent || 0}</h2>
                <small className="metric-caption">Unexcused Misses</small>
              </div>
            </div>

            <div className="metric-card excused">
              <span className="metric-icon">📝</span>
              <div>
                <span className="metric-title">Excused</span>
                <h2>{overall?.excused || 0}</h2>
                <small className="metric-caption">Authorized Leave</small>
              </div>
            </div>
          </div>

          {/* Subject-Wise Analytics Section */}
          <div className="report-section-card">
            <div className="section-card-header">
              <div>
                <h3>📚 Subject-Wise Attendance Breakdown</h3>
                <p>Attendance distributions aggregated across scheduled courses</p>
              </div>
            </div>

            <div className="table-container">
              {subjectStats.length > 0 ? (
                <table>
                  <thead>
                    <tr>
                      <th>Subject Code</th>
                      <th>Subject Name</th>
                      <th>Type</th>
                      <th>Conducted</th>
                      <th>Present</th>
                      <th>Late</th>
                      <th>Absent</th>
                      <th>Excused</th>
                      <th>Attendance %</th>
                      <th>75% Compliance</th>
                    </tr>
                  </thead>
                  <tbody>
                    {subjectStats.map((sub, idx) => (
                      <tr key={sub.subject?.id || idx}>
                        <td>
                          <span className="code-pill">
                            {sub.subject?.code || "N/A"}
                          </span>
                        </td>
                        <td>
                          <strong>{sub.subject?.name || "Unassigned"}</strong>
                        </td>
                        <td>{sub.subject?.type || "Theory"}</td>
                        <td>{sub.totalLectures}</td>
                        <td className="text-success">{sub.present}</td>
                        <td className="text-warning">{sub.late}</td>
                        <td className="text-danger">{sub.absent}</td>
                        <td className="text-muted">{sub.excused}</td>
                        <td>
                          <strong
                            className={
                              sub.isEligible ? "text-success" : "text-danger"
                            }
                          >
                            {sub.percentage}%
                          </strong>
                        </td>
                        <td>
                          {sub.isEligible ? (
                            <span className="status-badge eligible">
                              Eligible
                            </span>
                          ) : (
                            <span className="status-badge defaulter">
                              Defaulter
                            </span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              ) : (
                <div className="empty-section-state">
                  <p>No subject attendance data available for selected filters.</p>
                </div>
              )}
            </div>
          </div>

          {/* Student-Wise Compliance Section */}
          <div className="report-section-card">
            <div className="section-card-header">
              <div>
                <h3>
                  👨‍🎓 Student Attendance Roster & Eligibility
                  {onlyDefaulters && (
                    <span className="filter-pill">Defaulters Only</span>
                  )}
                </h3>
                <p>
                  Showing {studentStats.length} enrolled student(s) in selected class
                </p>
              </div>
            </div>

            <div className="table-container">
              {studentStats.length > 0 ? (
                <table>
                  <thead>
                    <tr>
                      <th style={{ width: "40px" }}>#</th>
                      <th>Student</th>
                      <th>Roll No</th>
                      <th>Class</th>
                      <th>Email</th>
                      <th>Total</th>
                      <th>Present</th>
                      <th>Late</th>
                      <th>Absent</th>
                      <th>Percentage</th>
                      <th>75% Status</th>
                      <th>Recovery Plan</th>
                      <th style={{ width: "90px" }}>Action</th>
                    </tr>
                  </thead>
                  <tbody>
                    {studentStats.map((st, index) => (
                      <tr key={st.student?.id || index}>
                        <td>{index + 1}</td>
                        <td>
                          <div className="student-cell">
                            <div className="avatar-chip">
                              {st.student?.name ? st.student.name.charAt(0) : "S"}
                            </div>
                            <strong>{st.student?.name}</strong>
                          </div>
                        </td>
                        <td>
                          <span className="roll-pill">{st.student?.rollNo}</span>
                        </td>
                        <td>{st.student?.className || "B.Tech CSE"}</td>
                        <td className="email-cell">{st.student?.email}</td>
                        <td>{st.totalLectures}</td>
                        <td className="text-success">{st.present}</td>
                        <td className="text-warning">{st.late}</td>
                        <td className="text-danger">{st.absent}</td>
                        <td>
                          <strong
                            className={
                              st.isEligible ? "text-success" : "text-danger"
                            }
                          >
                            {st.percentage}%
                          </strong>
                        </td>
                        <td>
                          {st.isEligible ? (
                            <span className="status-badge eligible">
                              ✓ Eligible
                            </span>
                          ) : (
                            <span className="status-badge defaulter">
                              ⚠️ Defaulter
                            </span>
                          )}
                        </td>
                        <td>
                          {st.isEligible ? (
                            <span className="safe-margin-text">
                              {st.marginLectures > 0
                                ? `Can miss ${st.marginLectures} safe`
                                : "On threshold"}
                            </span>
                          ) : (
                            <span className="recovery-required-text">
                              Need +{st.requiredLecturesTo75} lecture(s)
                            </span>
                          )}
                        </td>
                        <td>
                          <button
                            type="button"
                            className="view-summary-btn"
                            title="View student period analytics"
                            onClick={() => setSummaryStudentId(st.student?.id)}
                          >
                            📊 View
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              ) : (
                <div className="empty-section-state">
                  <p>
                    {onlyDefaulters
                      ? "Great news! No attendance defaulters found in this selection."
                      : "No students or attendance records found matching filters."}
                  </p>
                </div>
              )}
            </div>
          </div>
        </>
      ) : (
        <div className="empty-report-card">
          <span className="empty-report-icon">📊</span>
          <h3>No Attendance Records Found</h3>
          <p>
            Please select an academic session, class, and date range to view attendance analytics.
          </p>
        </div>
      )}

      {/* Student Attendance Summary Modal */}
      {summaryStudentId && (
        <StudentSummaryModal
          studentId={summaryStudentId}
          onClose={() => setSummaryStudentId(null)}
        />
      )}
    </div>
  );
}

export default Reports;
