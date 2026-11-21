import { useState, useEffect, useMemo } from "react";
import { Link, useNavigate } from "react-router-dom";
import { getAuthHeaders, API_BASE_URL } from "../../utils/api";
import StudentSummaryModal from "../../components/StudentSummaryModal";
import "./Attendance.css";

// Helper: Today's date as YYYY-MM-DD
const getTodayDateString = () => {
  const d = new Date();
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
};

// Helper: Format YYYY-MM-DD into DD/MM/YYYY
const formatDate = (dateStr) => {
  if (!dateStr) return "-";
  const parts = dateStr.split("-");
  if (parts.length === 3) {
    const [year, month, day] = parts;
    return `${day}/${month}/${year}`;
  }
  return dateStr;
};

function Attendance() {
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

  // Academic Dropdown Data
  const [sessions, setSessions] = useState([]);
  const [classSections, setClassSections] = useState([]);
  const [subjects, setSubjects] = useState([]);
  const [periodSlots, setPeriodSlots] = useState([]);

  // Selections
  const [selectedSessionId, setSelectedSessionId] = useState("");
  const [selectedClassId, setSelectedClassId] = useState("");
  const [selectedSubjectId, setSelectedSubjectId] = useState("");
  const [selectedPeriodNumber, setSelectedPeriodNumber] = useState(1);
  const [date, setDate] = useState(getTodayDateString());

  // Roster & Lecture State
  const [lectureMeta, setLectureMeta] = useState(null);
  const [students, setStudents] = useState([]);
  const [loadingAcademic, setLoadingAcademic] = useState(true);
  const [loadingRoster, setLoadingRoster] = useState(false);
  const [saving, setSaving] = useState(false);
  const [refetchIndex, setRefetchIndex] = useState(0);

  // Notifications & Feedback
  const [notification, setNotification] = useState(null);
  const [error, setError] = useState(null);

  // Student Summary Modal
  const [summaryStudentId, setSummaryStudentId] = useState(null);

  // 1. Initial Load: Academic Sessions, Class Sections, Period Slots, Subjects
  useEffect(() => {
    let ignore = false;

    const loadMasterData = async () => {
      try {
        const headers = getAuthHeaders();

        // Fetch master entities concurrently
        const [sessRes, classRes, subRes, slotRes] = await Promise.all([
          fetch(`${API_BASE_URL}/api/academic/sessions`, { headers }),
          fetch(`${API_BASE_URL}/api/academic/classes`, { headers }),
          fetch(`${API_BASE_URL}/api/academic/subjects`, { headers }),
          fetch(`${API_BASE_URL}/api/academic/period-slots`, { headers }),
        ]);

        if (
          sessRes.status === 401 ||
          classRes.status === 401 ||
          subRes.status === 401 ||
          slotRes.status === 401
        ) {
          localStorage.removeItem("token");
          localStorage.removeItem("user");
          navigate("/", { replace: true });
          return;
        }

        const [sessData, classData, subData, slotData] = await Promise.all([
          sessRes.ok ? sessRes.json() : [],
          classRes.ok ? classRes.json() : [],
          subRes.ok ? subRes.json() : [],
          slotRes.ok ? slotRes.json() : [],
        ]);

        if (!ignore) {
          setSessions(sessData);
          setClassSections(classData);
          setSubjects(subData);

          const activeSlots = Array.isArray(slotData)
            ? slotData.filter((s) => s.status === "Active")
            : [];
          setPeriodSlots(activeSlots);

          if (sessData.length > 0) {
            const currentSess = sessData.find((s) => s.isCurrent) || sessData[0];
            setSelectedSessionId(currentSess._id);
          }

          if (classData.length > 0) {
            setSelectedClassId(classData[0]._id);
          }

          if (subData.length > 0) {
            setSelectedSubjectId(subData[0]._id);
          }

          if (activeSlots.length > 0) {
            const firstSlot = activeSlots.find((s) => !s.isBreak) || activeSlots[0];
            setSelectedPeriodNumber(firstSlot.periodNumber);
          }
          setLoadingAcademic(false);
        }
      } catch (err) {
        if (!ignore) {
          console.error("Error loading master academic data:", err);
          setError("Failed to load institutional academic structure. Please ensure backend is running.");
          setLoadingAcademic(false);
        }
      }
    };

    loadMasterData();

    return () => {
      ignore = true;
    };
  }, [navigate]);

  // Derive subjects available for selected class section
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

  // Derive the active subject ID
  const effectiveSubjectId = useMemo(() => {
    if (!selectedSubjectId && availableSubjects.length > 0) {
      return availableSubjects[0]._id;
    }
    const exists = availableSubjects.some((s) => s._id === selectedSubjectId);
    return exists ? selectedSubjectId : availableSubjects[0]?._id || "";
  }, [availableSubjects, selectedSubjectId]);

  // 2. Fetch Period Roster when selections are valid
  useEffect(() => {
    let ignore = false;

    if (!selectedClassId || !effectiveSubjectId || !selectedPeriodNumber || !date) {
      return;
    }

    const loadRoster = async () => {
      try {
        const params = new URLSearchParams({
          classSectionId: selectedClassId,
          subjectId: effectiveSubjectId,
          periodNumber: String(selectedPeriodNumber),
          date: date,
        });

        if (selectedSessionId) {
          params.append("academicSessionId", selectedSessionId);
        }

        const res = await fetch(`${API_BASE_URL}/api/attendance/period?${params.toString()}`, {
          headers: getAuthHeaders(),
        });

        if (res.status === 401) {
          localStorage.removeItem("token");
          localStorage.removeItem("user");
          navigate("/", { replace: true });
          return;
        }

        if (res.status === 403) {
          if (!ignore) {
            setError("Forbidden: You are not authorized or assigned to mark attendance for this class and subject.");
            setStudents([]);
            setLectureMeta(null);
            setLoadingRoster(false);
          }
          return;
        }

        if (!res.ok) {
          const errJson = await res.json().catch(() => ({}));
          throw new Error(errJson.message || "Failed to fetch period roster.");
        }

        const data = await res.json();
        if (!ignore) {
          setLectureMeta(data.lecture);
          setStudents(
            (data.roster || []).map((st) => ({
              ...st,
              status: st.status || "Present",
              remarks: st.remarks || "",
            }))
          );
          setLoadingRoster(false);
        }
      } catch (err) {
        if (!ignore) {
          console.error("Error fetching period roster:", err);
          setError(err.message || "Error loading student roster for this period.");
          setStudents([]);
          setLectureMeta(null);
          setLoadingRoster(false);
        }
      }
    };

    loadRoster();

    return () => {
      ignore = true;
    };
  }, [
    selectedClassId,
    effectiveSubjectId,
    selectedPeriodNumber,
    date,
    selectedSessionId,
    refetchIndex,
    navigate,
  ]);

  // Mark single student status
  const handleStatusChange = (studentId, newStatus) => {
    setStudents((prev) =>
      prev.map((s) => (s.studentId === studentId ? { ...s, status: newStatus } : s))
    );
  };

  // Update remarks
  const handleRemarksChange = (studentId, remarks) => {
    setStudents((prev) =>
      prev.map((s) => (s.studentId === studentId ? { ...s, remarks } : s))
    );
  };

  // Bulk actions: Mark All Present, Mark All Absent, Mark All Late
  const handleBulkAction = (bulkStatus) => {
    setStudents((prev) => prev.map((s) => ({ ...s, status: bulkStatus })));
  };

  // Save Bulk Attendance
  const handleSaveAttendance = async () => {
    if (students.length === 0) {
      alert("No students in this class section to mark attendance for.");
      return;
    }

    if (!selectedSessionId || !selectedClassId || !effectiveSubjectId) {
      alert("Please ensure Academic Session, Class Section, and Subject are selected.");
      return;
    }

    setSaving(true);
    setNotification(null);
    setError(null);

    try {
      const payload = {
        academicSessionId: selectedSessionId,
        classSectionId: selectedClassId,
        subjectId: effectiveSubjectId,
        periodNumber: Number(selectedPeriodNumber),
        date: date,
        records: students.map((s) => ({
          studentId: s.studentId,
          status: s.status,
          remarks: s.remarks,
        })),
      };

      const response = await fetch(`${API_BASE_URL}/api/attendance/period/save-bulk`, {
        method: "POST",
        headers: getAuthHeaders(),
        body: JSON.stringify(payload),
      });

      if (response.status === 401) {
        localStorage.removeItem("token");
        localStorage.removeItem("user");
        navigate("/", { replace: true });
        return;
      }

      const resData = await response.json();

      if (!response.ok) {
        if (response.status === 409) {
          throw new Error(resData.message || "Timetable collision detected for this slot.");
        }
        if (response.status === 403) {
          throw new Error(resData.message || "You are not authorized to mark attendance for this class/subject.");
        }
        throw new Error(resData.message || "Failed to save period attendance.");
      }

      setNotification({
        type: "success",
        message: `Attendance processed successfully: ${resData.savedCount} record(s) created, ${resData.updatedCount} record(s) updated.`,
      });

      // Trigger roster refetch
      setRefetchIndex((prev) => prev + 1);
    } catch (err) {
      console.error("Error saving attendance:", err);
      setError(err.message || "Error saving attendance. Please check network connection.");
    } finally {
      setSaving(false);
    }
  };

  // Stats calculation
  const totalCount = students.length;
  const presentCount = students.filter((s) => s.status === "Present").length;
  const lateCount = students.filter((s) => s.status === "Late").length;
  const absentCount = students.filter((s) => s.status === "Absent").length;
  const excusedCount = students.filter((s) => s.status === "Excused").length;

  return (
    <div className="attendance-page">
      {/* Top Header */}
      <div className="attendance-header">
        <div>
          <Link to="/dashboard" className="attendance-back-btn">
            ← Back to Dashboard
          </Link>
          <h1>Period-Wise Attendance</h1>
          <p>Record, review, and edit lecture attendance for your academic timetable</p>
        </div>

        {/* Selected Lecture Tag */}
        <div className="lecture-status-card">
          <span className="lecture-icon">📅</span>
          <div>
            <span className="lecture-label">Target Lecture</span>
            <strong>
              {formatDate(date)} · Period {selectedPeriodNumber}
            </strong>
          </div>
        </div>
      </div>

      {/* Notifications / Alerts */}
      {notification && (
        <div className={`notification-banner ${notification.type}`}>
          <span>{notification.type === "success" ? "✅" : "ℹ️"}</span>
          <p>{notification.message}</p>
          <button onClick={() => setNotification(null)}>✕</button>
        </div>
      )}

      {error && (
        <div className="notification-banner error">
          <span>⚠️</span>
          <p>{error}</p>
          <button onClick={() => setError(null)}>✕</button>
        </div>
      )}

      {/* Filter / Selector Controls Panel */}
      <div className="attendance-controls-card">
        <div className="controls-header">
          <h3>Academic Schedule Controls</h3>
          {isTeacher && (
            <span className="teacher-scope-indicator">
              🔒 Scoped to assigned subjects & classes
            </span>
          )}
        </div>

        <div className="controls-grid">
          {/* 1. Academic Session */}
          <div className="control-item">
            <label htmlFor="session-select">Academic Session</label>
            <select
              id="session-select"
              value={selectedSessionId}
              onChange={(e) => setSelectedSessionId(e.target.value)}
              disabled={loadingAcademic || sessions.length === 0}
            >
              {sessions.map((sess) => (
                <option key={sess._id} value={sess._id}>
                  {sess.name} {sess.isCurrent ? "(Current)" : ""}
                </option>
              ))}
            </select>
          </div>

          {/* 2. Class Section */}
          <div className="control-item">
            <label htmlFor="class-select">Class Section</label>
            <select
              id="class-select"
              value={selectedClassId}
              onChange={(e) => setSelectedClassId(e.target.value)}
              disabled={loadingAcademic || classSections.length === 0}
            >
              {classSections.length === 0 ? (
                <option value="">No classes available</option>
              ) : (
                classSections.map((cls) => (
                  <option key={cls._id} value={cls._id}>
                    {cls.name}
                  </option>
                ))
              )}
            </select>
          </div>

          {/* 3. Subject */}
          <div className="control-item">
            <label htmlFor="subject-select">Subject</label>
            <select
              id="subject-select"
              value={effectiveSubjectId}
              onChange={(e) => setSelectedSubjectId(e.target.value)}
              disabled={loadingAcademic || availableSubjects.length === 0}
            >
              {availableSubjects.length === 0 ? (
                <option value="">No subjects assigned</option>
              ) : (
                availableSubjects.map((sub) => (
                  <option key={sub._id} value={sub._id}>
                    {sub.code} - {sub.name} ({sub.type || "Theory"})
                  </option>
                ))
              )}
            </select>
          </div>

          {/* 4. Date */}
          <div className="control-item">
            <label htmlFor="date-input">Lecture Date</label>
            <input
              id="date-input"
              type="date"
              value={date}
              onChange={(e) => setDate(e.target.value)}
            />
          </div>

          {/* 5. Period Slot */}
          <div className="control-item">
            <label htmlFor="period-select">Period Slot</label>
            <select
              id="period-select"
              value={selectedPeriodNumber}
              onChange={(e) => setSelectedPeriodNumber(Number(e.target.value))}
              disabled={loadingAcademic || periodSlots.length === 0}
            >
              {periodSlots.map((slot) => (
                <option key={slot._id} value={slot.periodNumber}>
                  Period {slot.periodNumber} ({slot.startTime} - {slot.endTime})
                  {slot.isBreak ? " [Break]" : ""}
                </option>
              ))}
            </select>
          </div>
        </div>
      </div>

      {/* Quick Statistics Row */}
      <div className="attendance-stats-row">
        <div className="stat-card total">
          <span className="stat-icon">👨‍🎓</span>
          <div>
            <span className="stat-label">Total Enrolled</span>
            <h2>{totalCount}</h2>
          </div>
        </div>

        <div className="stat-card present">
          <span className="stat-icon">✅</span>
          <div>
            <span className="stat-label">Present</span>
            <h2>{presentCount}</h2>
          </div>
        </div>

        <div className="stat-card late">
          <span className="stat-icon">⏱</span>
          <div>
            <span className="stat-label">Late</span>
            <h2>{lateCount}</h2>
          </div>
        </div>

        <div className="stat-card absent">
          <span className="stat-icon">❌</span>
          <div>
            <span className="stat-label">Absent</span>
            <h2>{absentCount}</h2>
          </div>
        </div>

        <div className="stat-card excused">
          <span className="stat-icon">📝</span>
          <div>
            <span className="stat-label">Excused</span>
            <h2>{excusedCount}</h2>
          </div>
        </div>
      </div>

      {/* Attendance Roster Table Card */}
      <div className="attendance-card">
        <div className="attendance-card-header">
          <div className="roster-meta-info">
            <h2>Lecture Student Roster</h2>
            <div className="lecture-tags">
              {lectureMeta && (
                <>
                  <span className="meta-tag">
                    {lectureMeta.markedCount > 0
                      ? `✅ Marked (${lectureMeta.markedCount} recorded)`
                      : "📝 New Lecture (Not saved yet)"}
                  </span>
                  <span className="meta-tag">
                    {lectureMeta.classSection?.name || "Class"}
                  </span>
                  <span className="meta-tag">
                    {lectureMeta.subject?.code} - {lectureMeta.subject?.name}
                  </span>
                </>
              )}
            </div>
          </div>

          {/* Action Buttons: Bulk actions & Save */}
          <div className="roster-actions-group">
            <div className="bulk-buttons">
              <button
                type="button"
                className="bulk-btn present"
                title="Mark all students Present"
                onClick={() => handleBulkAction("Present")}
                disabled={students.length === 0 || saving}
              >
                All Present
              </button>
              <button
                type="button"
                className="bulk-btn absent"
                title="Mark all students Absent"
                onClick={() => handleBulkAction("Absent")}
                disabled={students.length === 0 || saving}
              >
                All Absent
              </button>
              <button
                type="button"
                className="bulk-btn late"
                title="Mark all students Late"
                onClick={() => handleBulkAction("Late")}
                disabled={students.length === 0 || saving}
              >
                All Late
              </button>
            </div>

            <button
              type="button"
              className="save-attendance-btn"
              onClick={handleSaveAttendance}
              disabled={saving || students.length === 0 || loadingRoster}
            >
              {saving ? "Processing Bulk Save..." : "💾 Save Attendance"}
            </button>
          </div>
        </div>

        {/* Table Content */}
        <div className="attendance-table-container">
          {loadingRoster ? (
            <div className="table-loading-spinner">
              <div className="spinner"></div>
              <p>Fetching period roster from server...</p>
            </div>
          ) : (
            <table>
              <thead>
                <tr>
                  <th style={{ width: "40px" }}>#</th>
                  <th>Student Name</th>
                  <th>Roll No</th>
                  <th>Email Address</th>
                  <th style={{ minWidth: "320px" }}>Attendance Status</th>
                  <th>Remarks / Notes</th>
                  <th style={{ width: "90px" }}>Analytics</th>
                </tr>
              </thead>

              <tbody>
                {students.length > 0 ? (
                  students.map((student, index) => (
                    <tr key={student.studentId}>
                      <td>{index + 1}</td>

                      <td>
                        <div className="attendance-student">
                          <div className="attendance-avatar">
                            {student.name ? student.name.charAt(0) : "S"}
                          </div>
                          <div>
                            <strong>{student.name}</strong>
                            {student.isMarked && (
                              <span className="saved-indicator" title="Existing record in database">
                                Saved
                              </span>
                            )}
                          </div>
                        </div>
                      </td>

                      <td>
                        <span className="roll-pill">{student.rollNo}</span>
                      </td>

                      <td>
                        <span className="student-email-cell">{student.email}</span>
                      </td>

                      <td>
                        {/* 4 Status Segmented Buttons */}
                        <div className="status-button-group">
                          <button
                            type="button"
                            className={`status-btn btn-present ${
                              student.status === "Present" ? "active" : ""
                            }`}
                            onClick={() => handleStatusChange(student.studentId, "Present")}
                          >
                            ✓ Present
                          </button>

                          <button
                            type="button"
                            className={`status-btn btn-late ${
                              student.status === "Late" ? "active" : ""
                            }`}
                            onClick={() => handleStatusChange(student.studentId, "Late")}
                          >
                            ⏱ Late
                          </button>

                          <button
                            type="button"
                            className={`status-btn btn-absent ${
                              student.status === "Absent" ? "active" : ""
                            }`}
                            onClick={() => handleStatusChange(student.studentId, "Absent")}
                          >
                            ✕ Absent
                          </button>

                          <button
                            type="button"
                            className={`status-btn btn-excused ${
                              student.status === "Excused" ? "active" : ""
                            }`}
                            onClick={() => handleStatusChange(student.studentId, "Excused")}
                          >
                            📝 Excused
                          </button>
                        </div>
                      </td>

                      <td>
                        <input
                          type="text"
                          className="remarks-input"
                          placeholder="Add note..."
                          value={student.remarks || ""}
                          onChange={(e) =>
                            handleRemarksChange(student.studentId, e.target.value)
                          }
                        />
                      </td>

                      <td>
                        <button
                          type="button"
                          className="roster-summary-btn"
                          title="View 75% attendance details"
                          onClick={() => setSummaryStudentId(student.studentId)}
                        >
                          📊 Stats
                        </button>
                      </td>
                    </tr>
                  ))
                ) : (
                  <tr>
                    <td colSpan="7" className="empty-roster-msg">
                      <div className="empty-state-box">
                        <span className="empty-icon">📂</span>
                        <p>No students enrolled in this class section.</p>
                        <small>Verify student enrollment in Student Management.</small>
                      </div>
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          )}
        </div>
      </div>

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

export default Attendance;
