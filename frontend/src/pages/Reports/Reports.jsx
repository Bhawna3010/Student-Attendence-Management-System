import { useState, useEffect, useMemo } from "react";
import { useNavigate } from "react-router-dom";
import {
  AlertCircle,
  AlertTriangle,
  BarChart3,
  CheckCircle2,
  ClipboardList,
  Clock,
  Download,
  FileText,
  Filter,
  Lock,
  RefreshCw,
  TrendingUp,
  Users,
  X,
  XCircle,
} from "lucide-react";
import { getAuthHeaders, API_BASE_URL, downloadFile, buildQueryString } from "../../utils/api";
import StudentSummaryModal from "../../components/StudentSummaryModal";
import "./Reports.css";

// Attendance % tone: >=75 green, 60-75 amber, <60 red
const getPercentTone = (value) => {
  const pct = Number(value) || 0;
  if (pct >= 75) return "success";
  if (pct >= 60) return "warning";
  return "danger";
};

function PercentCell({ value }) {
  const pct = Number(value) || 0;
  const tone = getPercentTone(pct);
  return (
    <div className="reports-pct">
      <span className={`ui-badge ui-badge-${tone}`}>{value ?? 0}%</span>
      <div className={`ui-progress ${tone}`}>
        <span style={{ width: `${Math.min(Math.max(pct, 0), 100)}%` }} />
      </div>
    </div>
  );
}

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

      const now = new Date();
      const todayStr = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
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

  const exportTitle = (defaultTitle) =>
    isRangeExceeded
      ? "Date range exceeds 180 days limit"
      : isDateInverted
      ? "Invalid date range"
      : defaultTitle;

  const overallPct = overall?.percentage || 0;

  return (
    <div className="reports-page">
      {/* Page header */}
      <div className="ui-page-header">
        <div>
          <h1>Reports</h1>
          <p>Period-wise attendance, subject breakdowns and 75% eligibility.</p>
        </div>

        <div className="ui-page-actions reports-export-actions">
          <button
            type="button"
            className="ui-btn ui-btn-secondary"
            onClick={() => handleExport("ledger")}
            disabled={isExportDisabled || exporting !== null}
            title={exportTitle("Export raw period-wise attendance ledger")}
          >
            {exporting === "ledger" ? <span className="ui-spinner reports-btn-spinner" /> : <Download size={15} />}
            {exporting === "ledger" ? "Exporting..." : "Period-wise CSV"}
          </button>
          <button
            type="button"
            className="ui-btn ui-btn-secondary"
            onClick={() => handleExport("summary")}
            disabled={isExportDisabled || exporting !== null}
            title={exportTitle("Export class attendance summary")}
          >
            {exporting === "summary" ? <span className="ui-spinner reports-btn-spinner" /> : <Download size={15} />}
            {exporting === "summary" ? "Exporting..." : "Summary CSV"}
          </button>
          <button
            type="button"
            className="ui-btn ui-btn-secondary"
            onClick={() => handleExport("defaulters")}
            disabled={isExportDisabled || exporting !== null}
            title={exportTitle("Export defaulter list (<75%)")}
          >
            {exporting === "defaulters" ? <span className="ui-spinner reports-btn-spinner" /> : <Download size={15} />}
            {exporting === "defaulters" ? "Exporting..." : "Defaulters CSV"}
          </button>
        </div>
      </div>

      {/* Filters */}
      <div className="ui-card reports-section">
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
              <label className="ui-label" htmlFor="filter-session">Academic session</label>
              <select
                id="filter-session"
                className="ui-select"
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

            <div className="ui-field">
              <label className="ui-label" htmlFor="filter-class">Class</label>
              <select
                id="filter-class"
                className="ui-select"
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

            <div className="ui-field">
              <label className="ui-label" htmlFor="filter-subject">Subject</label>
              <select
                id="filter-subject"
                className="ui-select"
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

            <div className="ui-field">
              <label className="ui-label" htmlFor="filter-start-date">From</label>
              <input
                id="filter-start-date"
                type="date"
                className="ui-input"
                value={startDate}
                onChange={(e) => setStartDate(e.target.value)}
              />
            </div>

            <div className="ui-field">
              <label className="ui-label" htmlFor="filter-end-date">To</label>
              <input
                id="filter-end-date"
                type="date"
                className="ui-input"
                value={endDate}
                onChange={(e) => setEndDate(e.target.value)}
              />
            </div>
          </div>
        </div>

        <div className="ui-card-footer reports-filter-footer">
          <label className="ui-checkbox">
            <input
              type="checkbox"
              checked={onlyDefaulters}
              onChange={(e) => setOnlyDefaulters(e.target.checked)}
            />
            <span>Defaulters only (below 75%)</span>
            {defaulterCount > 0 && (
              <span className="ui-badge ui-badge-danger">{defaulterCount}</span>
            )}
          </label>

          <button
            type="button"
            className="ui-btn ui-btn-secondary"
            onClick={handleRefresh}
            disabled={loadingReport}
          >
            <RefreshCw size={15} className={loadingReport ? "reports-spin" : undefined} />
            {loadingReport ? "Refreshing..." : "Refresh"}
          </button>
        </div>
      </div>

      {/* 180-day guard */}
      {isRangeExceeded && (
        <div className="ui-alert ui-alert-warning">
          <AlertTriangle size={16} />
          <div className="ui-alert-body">
            <strong>Date range too long for export ({dateSpanDays} days)</strong>
            <div>
              CSV exports are limited to 180 days. Narrow the date range to enable exports.
              The on-screen report is not affected.
            </div>
          </div>
        </div>
      )}

      {/* Inverted date guard */}
      {isDateInverted && (
        <div className="ui-alert ui-alert-warning">
          <AlertTriangle size={16} />
          <div className="ui-alert-body">
            <strong>Invalid date range</strong>
            <div>The From date must be on or before the To date.</div>
          </div>
        </div>
      )}

      {/* Export error */}
      {exportError && (
        <div className="ui-alert ui-alert-danger">
          <AlertCircle size={16} />
          <div className="ui-alert-body">{exportError}</div>
          <button
            type="button"
            className="ui-alert-close"
            onClick={() => setExportError(null)}
            title="Dismiss error"
            aria-label="Dismiss error"
          >
            <X size={16} />
          </button>
        </div>
      )}

      {/* Load error */}
      {error && (
        <div className="ui-alert ui-alert-danger">
          <AlertCircle size={16} />
          <div className="ui-alert-body">{error}</div>
        </div>
      )}

      {/* Main report content */}
      {loadingReport ? (
        <div className="ui-card">
          <div className="ui-loading">
            <span className="ui-spinner" />
            Generating report...
          </div>
        </div>
      ) : report ? (
        <>
          {defaulterCount > 0 && (
            <div className="ui-alert ui-alert-danger">
              <AlertTriangle size={16} />
              <div className="ui-alert-body">
                <strong>{defaulterCount} student(s) below 75% attendance</strong>
                <div>These students are not currently eligible and need additional lectures to recover.</div>
              </div>
            </div>
          )}

          {/* Summary stats */}
          <div className="ui-stat-grid reports-stats reports-section">
            <div className="ui-stat">
              <div className="ui-stat-top">
                <span className="ui-stat-label">Total records</span>
                <span className="ui-stat-icon neutral"><ClipboardList size={16} /></span>
              </div>
              <div className="ui-stat-value">{overall?.totalLectures || 0}</div>
              <div className="ui-stat-hint">Period attendances</div>
            </div>

            <div className="ui-stat">
              <div className="ui-stat-top">
                <span className="ui-stat-label">Overall rate</span>
                <span className={`ui-stat-icon ${overallPct >= 75 ? "success" : "danger"}`}>
                  <TrendingUp size={16} />
                </span>
              </div>
              <div className={`ui-stat-value ${overallPct >= 75 ? "reports-text-success" : "reports-text-danger"}`}>
                {overallPct}%
              </div>
              <div className="ui-stat-hint">
                {overallPct >= 75 ? "Meets 75% requirement" : "Below 75% requirement"}
              </div>
            </div>

            <div className="ui-stat">
              <div className="ui-stat-top">
                <span className="ui-stat-label">Present</span>
                <span className="ui-stat-icon success"><CheckCircle2 size={16} /></span>
              </div>
              <div className="ui-stat-value">{overall?.present || 0}</div>
              <div className="ui-stat-hint">On time</div>
            </div>

            <div className="ui-stat">
              <div className="ui-stat-top">
                <span className="ui-stat-label">Late</span>
                <span className="ui-stat-icon warning"><Clock size={16} /></span>
              </div>
              <div className="ui-stat-value">{overall?.late || 0}</div>
              <div className="ui-stat-hint">Attended late</div>
            </div>

            <div className="ui-stat">
              <div className="ui-stat-top">
                <span className="ui-stat-label">Absent</span>
                <span className="ui-stat-icon danger"><XCircle size={16} /></span>
              </div>
              <div className="ui-stat-value">{overall?.absent || 0}</div>
              <div className="ui-stat-hint">Unexcused</div>
            </div>

            <div className="ui-stat">
              <div className="ui-stat-top">
                <span className="ui-stat-label">Excused</span>
                <span className="ui-stat-icon neutral"><FileText size={16} /></span>
              </div>
              <div className="ui-stat-value">{overall?.excused || 0}</div>
              <div className="ui-stat-hint">Authorized leave</div>
            </div>
          </div>

          {/* Subject breakdown */}
          <div className="ui-card reports-section">
            <div className="ui-card-header">
              <div>
                <h3>By subject</h3>
                <p>Attendance aggregated per subject</p>
              </div>
            </div>

            {subjectStats.length > 0 ? (
              <div className="ui-table-wrap">
                <table className="ui-table">
                  <thead>
                    <tr>
                      <th>Subject</th>
                      <th>Type</th>
                      <th className="num">Conducted</th>
                      <th className="num">Present</th>
                      <th className="num">Late</th>
                      <th className="num">Absent</th>
                      <th className="num">Excused</th>
                      <th>Attendance</th>
                      <th>Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {subjectStats.map((sub, idx) => (
                      <tr key={sub.subject?.id || idx}>
                        <td>
                          <div className="ui-cell-primary">{sub.subject?.name || "Unassigned"}</div>
                          <div className="ui-cell-sub ui-mono">{sub.subject?.code || "N/A"}</div>
                        </td>
                        <td>{sub.subject?.type || "Theory"}</td>
                        <td className="num">{sub.totalLectures}</td>
                        <td className="num">{sub.present}</td>
                        <td className="num">{sub.late}</td>
                        <td className="num">{sub.absent}</td>
                        <td className="num">{sub.excused}</td>
                        <td>
                          <PercentCell value={sub.percentage} />
                        </td>
                        <td>
                          {sub.isEligible ? (
                            <span className="ui-badge ui-badge-success">Eligible</span>
                          ) : (
                            <span className="ui-badge ui-badge-danger">Defaulter</span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <div className="ui-empty">
                <p>No subject attendance data for the selected filters.</p>
              </div>
            )}
          </div>

          {/* Student roster */}
          <div className="ui-card reports-section">
            <div className="ui-card-header">
              <div>
                <h3>Students</h3>
                <p>{studentStats.length} student(s) in selection</p>
              </div>
              {onlyDefaulters && (
                <span className="ui-badge ui-badge-danger">Defaulters only</span>
              )}
            </div>

            {studentStats.length > 0 ? (
              <div className="ui-table-wrap">
                <table className="ui-table">
                  <thead>
                    <tr>
                      <th className="num reports-col-index">#</th>
                      <th>Student</th>
                      <th>Class</th>
                      <th className="num">Present / Total</th>
                      <th className="num">Late</th>
                      <th className="num">Absent</th>
                      <th>Attendance</th>
                      <th>Status</th>
                      <th>Recovery</th>
                      <th aria-label="Actions"></th>
                    </tr>
                  </thead>
                  <tbody>
                    {studentStats.map((st, index) => (
                      <tr key={st.student?.id || index}>
                        <td className="num ui-muted">{index + 1}</td>
                        <td>
                          <div className="ui-cell-user">
                            <span className="ui-avatar ui-avatar-sm">
                              {st.student?.name ? st.student.name.charAt(0) : "S"}
                            </span>
                            <div className="reports-student-text">
                              <div className="ui-cell-primary">{st.student?.name}</div>
                              <div className="ui-cell-sub">
                                <span className="ui-mono">{st.student?.rollNo}</span>
                                {st.student?.email && <> &middot; {st.student.email}</>}
                              </div>
                            </div>
                          </div>
                        </td>
                        <td>{st.student?.className || "B.Tech CSE"}</td>
                        <td className="num">
                          {st.present} / {st.totalLectures}
                        </td>
                        <td className="num">{st.late}</td>
                        <td className="num">{st.absent}</td>
                        <td>
                          <PercentCell value={st.percentage} />
                        </td>
                        <td>
                          {st.isEligible ? (
                            <span className="ui-badge ui-badge-success">Eligible</span>
                          ) : (
                            <span className="ui-badge ui-badge-danger">Defaulter</span>
                          )}
                        </td>
                        <td>
                          {st.isEligible ? (
                            <span className="ui-muted reports-nowrap">
                              {st.marginLectures > 0
                                ? `Can miss ${st.marginLectures}`
                                : "On threshold"}
                            </span>
                          ) : (
                            <span className="reports-text-danger reports-nowrap">
                              Needs +{st.requiredLecturesTo75} lecture(s)
                            </span>
                          )}
                        </td>
                        <td className="num">
                          <button
                            type="button"
                            className="ui-btn ui-btn-ghost ui-btn-sm"
                            title="View student period analytics"
                            onClick={() => setSummaryStudentId(st.student?.id)}
                          >
                            <BarChart3 size={14} />
                            Summary
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <div className="ui-empty">
                <div className="ui-empty-icon">
                  <Users size={20} />
                </div>
                <p>
                  {onlyDefaulters
                    ? "No defaulters found in this selection."
                    : "No students or attendance records match these filters."}
                </p>
              </div>
            )}
          </div>
        </>
      ) : (
        <div className="ui-card">
          <div className="ui-empty">
            <div className="ui-empty-icon">
              <BarChart3 size={20} />
            </div>
            <h3>No report data</h3>
            <p>Select a session, class and date range to view attendance.</p>
          </div>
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
