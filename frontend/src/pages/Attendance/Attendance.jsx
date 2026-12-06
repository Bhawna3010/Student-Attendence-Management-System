import { useState, useEffect, useMemo } from "react";
import { useNavigate } from "react-router-dom";
import {
  CalendarDays,
  ChartColumn,
  Check,
  CircleAlert,
  CircleCheck,
  Clock,
  FileText,
  Info,
  Lock,
  Save,
  UserCheck,
  UserX,
  Users,
  X,
} from "lucide-react";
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
              // Students on approved leave default to Excused (only when not already marked)
              status: st.status || (st.onLeave ? "Excused" : "Present"),
              remarks: st.remarks || (!st.status && st.onLeave ? `Approved leave (${st.leave?.type || "Leave"})` : ""),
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

  const statusOptions = [
    { value: "Present", label: "Present", icon: Check, tone: "present" },
    { value: "Late", label: "Late", icon: Clock, tone: "late" },
    { value: "Absent", label: "Absent", icon: X, tone: "absent" },
    { value: "Excused", label: "Excused", icon: FileText, tone: "excused" },
  ];

  const summaryItems = [
    { label: "Total", value: totalCount, icon: Users, tone: "neutral" },
    { label: "Present", value: presentCount, icon: UserCheck, tone: "success" },
    { label: "Late", value: lateCount, icon: Clock, tone: "warning" },
    { label: "Absent", value: absentCount, icon: UserX, tone: "danger" },
    { label: "Excused", value: excusedCount, icon: FileText, tone: "" },
  ];

  return (
    <div className="attendance-page">
      {/* Page Header */}
      <div className="ui-page-header">
        <div>
          <h1>Attendance</h1>
          <p>Mark and review period-wise attendance for a class.</p>
        </div>
        <div className="ui-page-actions">
          <span className="ui-badge">
            <CalendarDays size={13} />
            {formatDate(date)} · Period {selectedPeriodNumber}
          </span>
        </div>
      </div>

      {/* Notifications / Alerts */}
      {notification && (
        <div
          className={`ui-alert ${notification.type === "success" ? "ui-alert-success" : ""}`}
          role="status"
        >
          {notification.type === "success" ? <CircleCheck size={16} /> : <Info size={16} />}
          <div className="ui-alert-body">{notification.message}</div>
          <button
            type="button"
            className="ui-alert-close"
            aria-label="Dismiss"
            onClick={() => setNotification(null)}
          >
            <X size={14} />
          </button>
        </div>
      )}

      {error && (
        <div className="ui-alert ui-alert-danger" role="alert">
          <CircleAlert size={16} />
          <div className="ui-alert-body">{error}</div>
          <button
            type="button"
            className="ui-alert-close"
            aria-label="Dismiss"
            onClick={() => setError(null)}
          >
            <X size={14} />
          </button>
        </div>
      )}

      {/* Filters */}
      <div className="ui-card attendance-section">
        <div className="ui-card-header">
          <div>
            <h3>Lecture</h3>
            <p>Choose the class, subject and period to load the roster.</p>
          </div>
          {isTeacher && (
            <span className="ui-badge ui-badge-primary">
              <Lock size={12} />
              Assigned classes only
            </span>
          )}
        </div>

        <div className="ui-card-body">
          <div className="attendance-filters">
            <div className="ui-field">
              <label className="ui-label" htmlFor="session-select">Session</label>
              <select
                id="session-select"
                className="ui-select"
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

            <div className="ui-field">
              <label className="ui-label" htmlFor="class-select">Class</label>
              <select
                id="class-select"
                className="ui-select"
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

            <div className="ui-field">
              <label className="ui-label" htmlFor="subject-select">Subject</label>
              <select
                id="subject-select"
                className="ui-select"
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

            <div className="ui-field">
              <label className="ui-label" htmlFor="date-input">Date</label>
              <input
                id="date-input"
                type="date"
                className="ui-input"
                value={date}
                onChange={(e) => setDate(e.target.value)}
              />
            </div>

            <div className="ui-field">
              <label className="ui-label" htmlFor="period-select">Period</label>
              <select
                id="period-select"
                className="ui-select"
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
      </div>

      {/* Summary */}
      <div className="attendance-summary attendance-section">
        {summaryItems.map((item) => {
          const Icon = item.icon;
          return (
            <div key={item.label} className="ui-stat attendance-stat">
              <div className="ui-stat-top">
                <span className="ui-stat-label">{item.label}</span>
                <span className={`ui-stat-icon ${item.tone}`}>
                  <Icon size={16} />
                </span>
              </div>
              <div className="ui-stat-value">{item.value}</div>
            </div>
          );
        })}
      </div>

      {/* Roster */}
      <div className="ui-card attendance-roster">
        <div className="ui-card-header attendance-roster-header">
          <div className="attendance-roster-title">
            <h3>Roster</h3>
            {lectureMeta && (
              <div className="attendance-roster-meta">
                {lectureMeta.markedCount > 0 ? (
                  <span className="ui-badge ui-badge-success">
                    <CircleCheck size={12} />
                    Saved · {lectureMeta.markedCount} recorded
                  </span>
                ) : (
                  <span className="ui-badge ui-badge-warning">Not saved yet</span>
                )}
                <span className="ui-badge">{lectureMeta.classSection?.name || "Class"}</span>
                <span className="ui-badge">
                  {lectureMeta.subject?.code} - {lectureMeta.subject?.name}
                </span>
              </div>
            )}
          </div>

          <div className="attendance-roster-actions">
            <button
              type="button"
              className="ui-btn ui-btn-secondary ui-btn-sm"
              title="Mark all students Present"
              onClick={() => handleBulkAction("Present")}
              disabled={students.length === 0 || saving}
            >
              All present
            </button>
            <button
              type="button"
              className="ui-btn ui-btn-secondary ui-btn-sm"
              title="Mark all students Absent"
              onClick={() => handleBulkAction("Absent")}
              disabled={students.length === 0 || saving}
            >
              All absent
            </button>
            <button
              type="button"
              className="ui-btn ui-btn-secondary ui-btn-sm"
              title="Mark all students Late"
              onClick={() => handleBulkAction("Late")}
              disabled={students.length === 0 || saving}
            >
              All late
            </button>
            <button
              type="button"
              className="ui-btn ui-btn-primary ui-btn-sm"
              onClick={handleSaveAttendance}
              disabled={saving || students.length === 0 || loadingRoster}
            >
              {saving ? <span className="ui-spinner attendance-btn-spinner" /> : <Save size={14} />}
              {saving ? "Saving..." : "Save attendance"}
            </button>
          </div>
        </div>

        {loadingRoster ? (
          <div className="ui-loading">
            <span className="ui-spinner" />
            Loading roster...
          </div>
        ) : students.length === 0 ? (
          <div className="ui-empty">
            <span className="ui-empty-icon">
              <Users size={20} />
            </span>
            <h3>No students in this class</h3>
            <p>Check student enrollment in Student Management.</p>
          </div>
        ) : (
          <div className="ui-table-wrap">
            <table className="ui-table attendance-table">
              <thead>
                <tr>
                  <th className="attendance-col-index">#</th>
                  <th>Student</th>
                  <th>Status</th>
                  <th>Remarks</th>
                  <th className="attendance-col-action" aria-label="Actions"></th>
                </tr>
              </thead>

              <tbody>
                {students.map((student, index) => (
                  <tr key={student.studentId}>
                    <td className="attendance-col-index ui-muted">{index + 1}</td>

                    <td className="attendance-col-student">
                      <div className="ui-cell-user">
                        <span className="ui-avatar">
                          {student.name ? student.name.charAt(0) : "S"}
                        </span>
                        <div className="attendance-student-text">
                          <div className="attendance-student-name">
                            <span className="ui-cell-primary">{student.name}</span>
                            {student.isMarked && (
                              <span
                                className="ui-badge ui-badge-success attendance-saved"
                                title="Existing record in database"
                              >
                                Saved
                              </span>
                            )}
                            {student.onLeave && (
                              <span
                                className="ui-badge ui-badge-primary attendance-onleave"
                                title={
                                  student.leave
                                    ? `${student.leave.type} leave: ${formatDate(student.leave.fromDate)} – ${formatDate(student.leave.toDate)}`
                                    : "Approved leave"
                                }
                              >
                                On leave
                              </span>
                            )}
                          </div>
                          <div className="ui-cell-sub">
                            <span className="ui-mono">{student.rollNo}</span>
                            {student.email && (
                              <span className="attendance-email"> · {student.email}</span>
                            )}
                          </div>
                        </div>
                      </div>
                    </td>

                    <td className="attendance-col-status">
                      <div
                        className="attendance-status"
                        role="radiogroup"
                        aria-label={`Status for ${student.name}`}
                      >
                        {statusOptions.map((opt) => {
                          const Icon = opt.icon;
                          const active = student.status === opt.value;
                          return (
                            <button
                              key={opt.value}
                              type="button"
                              role="radio"
                              aria-checked={active}
                              className={`attendance-status-btn ${opt.tone} ${active ? "active" : ""}`}
                              onClick={() => handleStatusChange(student.studentId, opt.value)}
                            >
                              <Icon size={14} />
                              {opt.label}
                            </button>
                          );
                        })}
                      </div>
                    </td>

                    <td className="attendance-col-remarks">
                      <input
                        type="text"
                        className="ui-input attendance-remarks"
                        placeholder="Add note"
                        aria-label={`Remarks for ${student.name}`}
                        value={student.remarks || ""}
                        onChange={(e) => handleRemarksChange(student.studentId, e.target.value)}
                      />
                    </td>

                    <td className="attendance-col-action">
                      <button
                        type="button"
                        className="ui-btn ui-btn-ghost ui-btn-sm"
                        title="View attendance summary"
                        onClick={() => setSummaryStudentId(student.studentId)}
                      >
                        <ChartColumn size={14} />
                        Stats
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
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
