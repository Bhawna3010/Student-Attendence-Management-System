import { useState, useEffect, useMemo, useCallback } from "react";
import { Link, useNavigate } from "react-router-dom";
import "./Timetable.css";

const API_BASE_URL = "http://localhost:5000";

const DAYS_OF_WEEK = [
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
];

const getAuthHeaders = () => {
  const token = localStorage.getItem("token");
  return {
    "Content-Type": "application/json",
    Authorization: token ? `Bearer ${token}` : "",
  };
};

function Timetable() {
  const navigate = useNavigate();

  // Current logged in user
  const user = useMemo(() => {
    try {
      return JSON.parse(localStorage.getItem("user") || "{}");
    } catch {
      return {};
    }
  }, []);

  const isAdmin = user.role === "admin";
  const isTeacher = user.role === "teacher";

  // Data State
  const [sessions, setSessions] = useState([]);
  const [departments, setDepartments] = useState([]);
  const [classSections, setClassSections] = useState([]);
  const [subjects, setSubjects] = useState([]);
  const [periodSlots, setPeriodSlots] = useState([]);
  const [teacherAssignments, setTeacherAssignments] = useState([]);
  const [teachers, setTeachers] = useState([]);
  const [timetableSlots, setTimetableSlots] = useState([]);

  // UI Control State
  const [loading, setLoading] = useState(true);
  const [successMessage, setSuccessMessage] = useState("");
  const [errorMessage, setErrorMessage] = useState("");
  const [refreshCounter, setRefreshCounter] = useState(0);

  // View Mode: 'class' (Class-wise) | 'teacher' (Teacher-wise) | 'day' (Day-wise)
  const [viewMode, setViewMode] = useState(isTeacher ? "teacher" : "class");

  // Filters State
  const [selectedSession, setSelectedSession] = useState("");
  const [selectedDept, setSelectedDept] = useState("all");
  const [selectedClass, setSelectedClass] = useState("");
  const [selectedSemester, setSelectedSemester] = useState("all");
  const [selectedTeacher, setSelectedTeacher] = useState(
    isTeacher ? user.userId || user.id || "" : "all"
  );
  const [selectedDay, setSelectedDay] = useState("Monday");

  // Modal State for Add / Edit
  const [showModal, setShowModal] = useState(false);
  const [modalMode, setModalMode] = useState("add"); // 'add' | 'edit'
  const [editingSlotId, setEditingSlotId] = useState(null);
  const [modalError, setModalError] = useState("");
  const [modalSubmitting, setModalSubmitting] = useState(false);

  const [formData, setFormData] = useState({
    academicSessionId: "",
    classSectionId: "",
    subjectId: "",
    teacherId: "",
    dayOfWeek: "Monday",
    periodNumber: 1,
    roomNo: "Room 101",
  });

  const handleLogout = useCallback(() => {
    localStorage.removeItem("token");
    localStorage.removeItem("user");
    navigate("/", { replace: true });
  }, [navigate]);

  // Load Master Data & Timetable Slots
  useEffect(() => {
    let ignore = false;

    const loadData = async () => {
      try {
        const headers = getAuthHeaders();

        // 1. Fetch academic references
        const fetchPromises = [
          fetch(`${API_BASE_URL}/api/academic/sessions`, { headers }),
          fetch(`${API_BASE_URL}/api/academic/departments`, { headers }),
          fetch(`${API_BASE_URL}/api/academic/classes`, { headers }),
          fetch(`${API_BASE_URL}/api/academic/subjects`, { headers }),
          fetch(`${API_BASE_URL}/api/academic/period-slots`, { headers }),
          fetch(`${API_BASE_URL}/api/academic/teacher-assignments`, { headers }),
          fetch(`${API_BASE_URL}/api/timetable`, { headers }),
        ];

        if (isAdmin) {
          fetchPromises.push(
            fetch(`${API_BASE_URL}/api/admin/users`, { headers })
          );
        }

        const responses = await Promise.all(fetchPromises);

        // Check for 401 Unauthorized
        if (responses.some((r) => r.status === 401)) {
          handleLogout();
          return;
        }

        const [
          sessRes,
          deptRes,
          classRes,
          subRes,
          slotRes,
          assignRes,
          ttRes,
          usersRes,
        ] = responses;

        const [
          sessData,
          deptData,
          classData,
          subData,
          slotData,
          assignData,
          ttData,
          usersData,
        ] = await Promise.all([
          sessRes.ok ? sessRes.json() : [],
          deptRes.ok ? deptRes.json() : [],
          classRes.ok ? classRes.json() : [],
          subRes.ok ? subRes.json() : [],
          slotRes.ok ? slotRes.json() : [],
          assignRes.ok ? assignRes.json() : [],
          ttRes.ok ? ttRes.json() : [],
          usersRes && usersRes.ok ? usersRes.json() : [],
        ]);

        if (!ignore) {
          const sessionsList = Array.isArray(sessData) ? sessData : [];
          setSessions(sessionsList);
          setDepartments(Array.isArray(deptData) ? deptData : []);

          const classesList = Array.isArray(classData) ? classData : [];
          setClassSections(classesList);
          setSubjects(Array.isArray(subData) ? subData : []);

          // Sort period slots numerically
          const sortedSlots = (Array.isArray(slotData) ? slotData : []).sort(
            (a, b) => a.periodNumber - b.periodNumber
          );
          setPeriodSlots(sortedSlots);

          const assignmentsList = Array.isArray(assignData) ? assignData : [];
          setTeacherAssignments(assignmentsList);
          setTimetableSlots(Array.isArray(ttData) ? ttData : []);

          // Resolve Teacher List
          let teacherList = [];
          if (Array.isArray(usersData) && usersData.length > 0) {
            teacherList = usersData.filter(
              (u) => u.role === "teacher" && u.isApproved !== false
            );
          } else {
            // Derive unique teachers from assignments
            const seen = new Set();
            assignmentsList.forEach((a) => {
              if (a.teacherId && !seen.has(a.teacherId._id || a.teacherId)) {
                const tObj =
                  typeof a.teacherId === "object"
                    ? a.teacherId
                    : { _id: a.teacherId, name: "Assigned Faculty" };
                seen.add(tObj._id);
                teacherList.push(tObj);
              }
            });
          }
          setTeachers(teacherList);

          // Default Selected Session to Current
          const currentSess =
            sessionsList.find((s) => s.isCurrent) || sessionsList[0];
          if (currentSess && !selectedSession) {
            setSelectedSession(currentSess._id);
          }

          // Default Selected Class to First Available
          if (classesList.length > 0 && !selectedClass) {
            setSelectedClass(classesList[0]._id);
          }

          setLoading(false);
        }
      } catch (err) {
        if (!ignore) {
          console.error("Timetable loading error:", err);
          setErrorMessage("Failed to load timetable and academic data.");
          setLoading(false);
        }
      }
    };

    loadData();

    return () => {
      ignore = true;
    };
  }, [handleLogout, isAdmin, refreshCounter, selectedClass, selectedSession]);

  // Available classes filtered by selected session & department
  const filteredAvailableClasses = useMemo(() => {
    return classSections.filter((cls) => {
      if (selectedSession && cls.academicSessionId) {
        const sessId = cls.academicSessionId._id || cls.academicSessionId;
        if (sessId !== selectedSession) return false;
      }
      if (selectedDept !== "all" && cls.departmentId) {
        const deptId = cls.departmentId._id || cls.departmentId;
        if (deptId !== selectedDept) return false;
      }
      if (selectedSemester !== "all" && Number(cls.semester) !== Number(selectedSemester)) {
        return false;
      }
      return cls.status !== "Archived";
    });
  }, [classSections, selectedDept, selectedSemester, selectedSession]);

  // Derive effective selected class
  const effectiveClass = useMemo(() => {
    if (selectedClass && filteredAvailableClasses.some((c) => c._id === selectedClass)) {
      return selectedClass;
    }
    return filteredAvailableClasses[0]?._id || "";
  }, [filteredAvailableClasses, selectedClass]);

  // Active / Filtered Timetable Slots for Display
  const displayedSlots = useMemo(() => {
    return timetableSlots.filter((slot) => {
      if (slot.status !== "Active") return false;

      // Session filter
      if (selectedSession) {
        const sessId = slot.academicSessionId?._id || slot.academicSessionId;
        if (sessId && sessId !== selectedSession) return false;
      }

      // View Mode specific filtering
      if (viewMode === "class") {
        if (!effectiveClass) return false;
        const clsId = slot.classSectionId?._id || slot.classSectionId;
        return clsId === effectiveClass;
      }

      if (viewMode === "teacher") {
        const tId = slot.teacherId?._id || slot.teacherId;
        if (isTeacher) {
          // Teachers see exclusively their own lectures
          const myId = user.userId || user.id;
          return tId === myId;
        }
        if (selectedTeacher !== "all") {
          return tId === selectedTeacher;
        }
        return true;
      }

      if (viewMode === "day") {
        if (slot.dayOfWeek !== selectedDay) return false;
        if (effectiveClass && effectiveClass !== "all") {
          const clsId = slot.classSectionId?._id || slot.classSectionId;
          if (clsId !== effectiveClass) return false;
        }
        return true;
      }

      return true;
    });
  }, [effectiveClass, isTeacher, selectedDay, selectedSession, selectedTeacher, timetableSlots, user.id, user.userId, viewMode]);

  // Dynamic subjects selectable in Modal based on selected class
  const modalAvailableSubjects = useMemo(() => {
    if (!formData.classSectionId) return [];

    // Filter subjects linked to the selected class's department or assignments
    const selectedClsObj = classSections.find(
      (c) => c._id === formData.classSectionId
    );
    const clsDeptId =
      selectedClsObj?.departmentId?._id || selectedClsObj?.departmentId;

    // From teacher assignments for this class
    const assignedSubjectIds = new Set(
      teacherAssignments
        .filter((a) => {
          const aClsId = a.classSectionId?._id || a.classSectionId;
          return aClsId === formData.classSectionId && a.status === "Active";
        })
        .map((a) => a.subjectId?._id || a.subjectId)
    );

    return subjects.filter((sub) => {
      const subDeptId = sub.departmentId?._id || sub.departmentId;
      const matchesDept = !clsDeptId || subDeptId === clsDeptId;
      const isAssigned = assignedSubjectIds.has(sub._id);
      return (matchesDept || isAssigned) && sub.status !== "Inactive";
    });
  }, [classSections, formData.classSectionId, subjects, teacherAssignments]);

  // Dynamic teachers selectable in Modal based on Class & Subject
  const modalAvailableTeachers = useMemo(() => {
    if (!formData.classSectionId || !formData.subjectId) return teachers;

    // Find teachers with an active TeacherAssignment for this class & subject
    const validTeacherIds = new Set(
      teacherAssignments
        .filter((a) => {
          const aClsId = a.classSectionId?._id || a.classSectionId;
          const aSubId = a.subjectId?._id || a.subjectId;
          return (
            aClsId === formData.classSectionId &&
            aSubId === formData.subjectId &&
            a.status === "Active"
          );
        })
        .map((a) => a.teacherId?._id || a.teacherId)
    );

    const matched = teachers.filter((t) => validTeacherIds.has(t._id));
    return matched.length > 0 ? matched : teachers;
  }, [formData.classSectionId, formData.subjectId, teacherAssignments, teachers]);

  // Open Modal for Adding Slot
  const handleOpenAdd = (day, periodNum) => {
    if (!isAdmin) return;
    setModalError("");
    setModalMode("add");
    setEditingSlotId(null);

    const initialClassId = effectiveClass || (filteredAvailableClasses[0]?._id ?? "");
    const initialSessionId = selectedSession || (sessions[0]?._id ?? "");

    setFormData({
      academicSessionId: initialSessionId,
      classSectionId: initialClassId,
      subjectId: "",
      teacherId: "",
      dayOfWeek: day || "Monday",
      periodNumber: periodNum || 1,
      roomNo: "Room 101",
    });

    setShowModal(true);
  };

  // Open Modal for Editing Slot
  const handleOpenEdit = (slot) => {
    if (!isAdmin) return;
    setModalError("");
    setModalMode("edit");
    setEditingSlotId(slot._id);

    setFormData({
      academicSessionId: slot.academicSessionId?._id || slot.academicSessionId || "",
      classSectionId: slot.classSectionId?._id || slot.classSectionId || "",
      subjectId: slot.subjectId?._id || slot.subjectId || "",
      teacherId: slot.teacherId?._id || slot.teacherId || "",
      dayOfWeek: slot.dayOfWeek,
      periodNumber: slot.periodNumber,
      roomNo: slot.roomNo || "Main Hall",
    });

    setShowModal(true);
  };

  // Handle Delete / Cancel Slot
  const handleDeleteSlot = async (slot) => {
    if (!isAdmin) return;
    const subName = slot.subjectId?.name || "lecture";
    const day = slot.dayOfWeek;
    const period = slot.periodNumber;

    if (!window.confirm(`Are you sure you want to cancel the ${subName} lecture on ${day} Period ${period}?`)) {
      return;
    }

    try {
      const res = await fetch(`${API_BASE_URL}/api/timetable/${slot._id}`, {
        method: "DELETE",
        headers: getAuthHeaders(),
      });

      const data = await res.json();
      if (!res.ok) {
        setErrorMessage(data.message || "Failed to cancel timetable slot.");
        return;
      }

      setSuccessMessage(data.message || "Timetable slot successfully cancelled.");
      setRefreshCounter((c) => c + 1);
    } catch (err) {
      console.error(err);
      setErrorMessage("Network error while communicating with timetable service.");
    }
  };

  // Handle Modal Submission (Create or Update)
  const handleModalSubmit = async (e) => {
    e.preventDefault();
    setModalError("");

    // Validate Required Fields
    if (
      !formData.academicSessionId ||
      !formData.classSectionId ||
      !formData.subjectId ||
      !formData.teacherId ||
      !formData.dayOfWeek ||
      formData.periodNumber === undefined
    ) {
      setModalError("Please complete all required fields.");
      return;
    }

    setModalSubmitting(true);

    try {
      const url =
        modalMode === "add"
          ? `${API_BASE_URL}/api/timetable`
          : `${API_BASE_URL}/api/timetable/${editingSlotId}`;
      const method = modalMode === "add" ? "POST" : "PUT";

      const res = await fetch(url, {
        method,
        headers: getAuthHeaders(),
        body: JSON.stringify(formData),
      });

      if (res.status === 401) {
        handleLogout();
        return;
      }

      const data = await res.json();

      if (!res.ok) {
        // Display precise backend conflict message (Class, Teacher, Room, or Assignment)
        setModalError(data.message || "Failed to schedule timetable slot.");
        setModalSubmitting(false);
        return;
      }

      setSuccessMessage(data.message || "Timetable slot successfully saved!");
      setShowModal(false);
      setRefreshCounter((c) => c + 1);
    } catch (err) {
      console.error(err);
      setModalError("Network error while communicating with server.");
    } finally {
      setModalSubmitting(false);
    }
  };

  // Find slot for a specific Day and Period
  const getSlotForCell = (day, periodNum) => {
    return displayedSlots.find(
      (s) => s.dayOfWeek === day && Number(s.periodNumber) === Number(periodNum)
    );
  };

  // Calculate Summary Metrics
  const stats = useMemo(() => {
    const totalWeekly = displayedSlots.length;
    const activeSlots = periodSlots.filter((p) => !p.isBreak).length;
    const uniqueTeachers = new Set(
      displayedSlots.map((s) => s.teacherId?._id || s.teacherId)
    ).size;
    const uniqueClasses = new Set(
      timetableSlots.map((s) => s.classSectionId?._id || s.classSectionId)
    ).size;

    return { totalWeekly, activeSlots, uniqueTeachers, uniqueClasses };
  }, [displayedSlots, periodSlots, timetableSlots]);

  return (
    <div className="timetable-page">
      {/* Top Header */}
      <div className="timetable-header">
        <div>
          <Link to="/dashboard" className="timetable-back-btn">
            ← Back to Dashboard
          </Link>
          <div className="timetable-title-group">
            <h1>📅 Weekly Timetable Manager</h1>
            <p>
              {isAdmin
                ? "Configure, resolve conflicts, and manage institutional master schedules."
                : "View your authorized weekly teaching schedule and class timetable."}
            </p>
          </div>
        </div>

        <div className="timetable-header-actions">
          <button
            className="btn-secondary"
            onClick={() => setRefreshCounter((c) => c + 1)}
            title="Reload Timetable"
          >
            🔄 Refresh
          </button>
          {isAdmin && (
            <button
              className="btn-primary"
              onClick={() => handleOpenAdd(selectedDay, 1)}
            >
              ➕ Schedule Lecture Slot
            </button>
          )}
        </div>
      </div>

      {/* Alert Banners */}
      {successMessage && (
        <div className="alert-banner success">
          <span>✅ {successMessage}</span>
          <button
            className="alert-close-btn"
            onClick={() => setSuccessMessage("")}
          >
            ×
          </button>
        </div>
      )}

      {errorMessage && (
        <div className="alert-banner error">
          <span>⚠️ {errorMessage}</span>
          <button
            className="alert-close-btn"
            onClick={() => setErrorMessage("")}
          >
            ×
          </button>
        </div>
      )}

      {/* Summary KPI Cards */}
      <div className="timetable-stats-grid">
        <div className="timetable-stat-card">
          <div className="stat-icon">📖</div>
          <div className="stat-content">
            <span className="stat-label">Weekly Lectures</span>
            <span className="stat-value">{stats.totalWeekly}</span>
          </div>
        </div>

        <div className="timetable-stat-card">
          <div className="stat-icon">⏰</div>
          <div className="stat-content">
            <span className="stat-label">Daily Periods</span>
            <span className="stat-value">{stats.activeSlots}</span>
          </div>
        </div>

        <div className="timetable-stat-card">
          <div className="stat-icon">👨‍🏫</div>
          <div className="stat-content">
            <span className="stat-label">Scheduled Faculty</span>
            <span className="stat-value">{stats.uniqueTeachers}</span>
          </div>
        </div>

        <div className="timetable-stat-card">
          <div className="stat-icon">🏫</div>
          <div className="stat-content">
            <span className="stat-label">Active Classes</span>
            <span className="stat-value">{stats.uniqueClasses}</span>
          </div>
        </div>
      </div>

      {/* Filter and View Controls Card */}
      <div className="timetable-controls-card">
        {/* View Mode Tabs */}
        <div className="view-mode-tabs">
          <button
            className={`view-tab-btn ${viewMode === "class" ? "active" : ""}`}
            onClick={() => setViewMode("class")}
          >
            🏫 Class-wise Grid
          </button>
          <button
            className={`view-tab-btn ${viewMode === "teacher" ? "active" : ""}`}
            onClick={() => setViewMode("teacher")}
          >
            👨‍🏫 {isTeacher ? "My Teaching Schedule" : "Faculty-wise Grid"}
          </button>
          <button
            className={`view-tab-btn ${viewMode === "day" ? "active" : ""}`}
            onClick={() => setViewMode("day")}
          >
            📆 Day-wise Overview
          </button>
        </div>

        {/* Dynamic Filters Grid */}
        <div className="filters-grid">
          {/* Academic Session */}
          <div className="filter-group">
            <label>Academic Session</label>
            <select
              value={selectedSession}
              onChange={(e) => setSelectedSession(e.target.value)}
            >
              {sessions.map((s) => (
                <option key={s._id} value={s._id}>
                  {s.name} {s.isCurrent ? "★ (Current)" : ""}
                </option>
              ))}
            </select>
          </div>

          {/* Department Filter (Admin view) */}
          {isAdmin && (
            <div className="filter-group">
              <label>Department</label>
              <select
                value={selectedDept}
                onChange={(e) => setSelectedDept(e.target.value)}
              >
                <option value="all">All Departments</option>
                {departments.map((d) => (
                  <option key={d._id} value={d._id}>
                    {d.code} - {d.name}
                  </option>
                ))}
              </select>
            </div>
          )}

          {/* Class Section Filter (Class View or Day View) */}
          {(viewMode === "class" || viewMode === "day") && (
            <div className="filter-group">
              <label>Class Section</label>
              <select
                value={effectiveClass}
                onChange={(e) => setSelectedClass(e.target.value)}
              >
                {filteredAvailableClasses.length === 0 ? (
                  <option value="">No Classes Available</option>
                ) : (
                  filteredAvailableClasses.map((cls) => (
                    <option key={cls._id} value={cls._id}>
                      {cls.name} (Sem {cls.semester})
                    </option>
                  ))
                )}
              </select>
            </div>
          )}

          {/* Semester Filter */}
          {viewMode === "class" && (
            <div className="filter-group">
              <label>Semester</label>
              <select
                value={selectedSemester}
                onChange={(e) => setSelectedSemester(e.target.value)}
              >
                <option value="all">All Semesters</option>
                {[1, 2, 3, 4, 5, 6, 7, 8].map((sem) => (
                  <option key={sem} value={sem}>
                    Semester {sem}
                  </option>
                ))}
              </select>
            </div>
          )}

          {/* Teacher Filter (Admin viewing Teacher Mode) */}
          {viewMode === "teacher" && isAdmin && (
            <div className="filter-group">
              <label>Faculty Member</label>
              <select
                value={selectedTeacher}
                onChange={(e) => setSelectedTeacher(e.target.value)}
              >
                <option value="all">All Faculty</option>
                {teachers.map((t) => (
                  <option key={t._id} value={t._id}>
                    {t.name} ({t.email})
                  </option>
                ))}
              </select>
            </div>
          )}

          {/* Day Filter (Day View) */}
          {viewMode === "day" && (
            <div className="filter-group">
              <label>Day of Week</label>
              <select
                value={selectedDay}
                onChange={(e) => setSelectedDay(e.target.value)}
              >
                {DAYS_OF_WEEK.map((d) => (
                  <option key={d} value={d}>
                    {d}
                  </option>
                ))}
              </select>
            </div>
          )}
        </div>
      </div>

      {/* Main Content Area: Weekly Matrix or Day-wise View */}
      {loading ? (
        <div className="empty-state-card">
          <div className="empty-state-icon">⏳</div>
          <h3>Loading Timetable Matrix...</h3>
          <p>Synchronizing schedule with institutional database.</p>
        </div>
      ) : periodSlots.length === 0 ? (
        <div className="empty-state-card">
          <div className="empty-state-icon">⏰</div>
          <h3>No Period Slots Configured</h3>
          <p>
            Please set up institutional period slots in the Academic Masters
            console before scheduling timetable slots.
          </p>
          {isAdmin && (
            <Link to="/academic" className="btn-primary">
              🏛️ Go to Academic Console
            </Link>
          )}
        </div>
      ) : viewMode === "day" ? (
        /* ==================== DAY-WISE VIEW ==================== */
        <div className="day-view-container">
          {displayedSlots.length === 0 ? (
            <div className="empty-state-card">
              <div className="empty-state-icon">📅</div>
              <h3>No Lectures Scheduled for {selectedDay}</h3>
              <p>There are no active timetable slots scheduled for this day.</p>
              {isAdmin && (
                <button
                  className="btn-primary"
                  onClick={() => handleOpenAdd(selectedDay, 1)}
                >
                  ➕ Schedule First Lecture
                </button>
              )}
            </div>
          ) : (
            displayedSlots.map((slot) => {
              const pSlot = periodSlots.find(
                (p) => Number(p.periodNumber) === Number(slot.periodNumber)
              );
              return (
                <div key={slot._id} className="day-slot-row">
                  <div className="day-slot-time">
                    <span className="period-title">
                      {pSlot ? pSlot.name : `Period ${slot.periodNumber}`}
                    </span>
                    <span className="period-timing">
                      {pSlot ? `${pSlot.startTime} – ${pSlot.endTime}` : "—"}
                    </span>
                  </div>

                  <div className="day-slot-main">
                    <span className="slot-subject">
                      {slot.subjectId?.name} ({slot.subjectId?.code})
                    </span>
                    <span className="slot-teacher">
                      👨‍🏫 {slot.teacherId?.name}
                    </span>
                    <span className="slot-class">
                      🏫 {slot.classSectionId?.name}
                    </span>
                  </div>

                  <div className="slot-badges-row">
                    <span className="badge-room">
                      📍 {slot.roomNo || "Main Hall"}
                    </span>
                    <span className="badge-type">
                      {slot.subjectId?.type || "Theory"}
                    </span>
                  </div>

                  {isAdmin && (
                    <div className="slot-actions">
                      <button
                        className="slot-action-btn edit"
                        onClick={() => handleOpenEdit(slot)}
                        title="Edit slot"
                      >
                        ✏️
                      </button>
                      <button
                        className="slot-action-btn delete"
                        onClick={() => handleDeleteSlot(slot)}
                        title="Cancel slot"
                      >
                        🗑️
                      </button>
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>
      ) : (
        /* ==================== WEEKLY GRID VIEW ==================== */
        <div className="timetable-grid-container">
          <table className="timetable-table">
            <thead>
              <tr>
                <th className="period-col-header">Period / Time</th>
                {DAYS_OF_WEEK.map((day) => (
                  <th key={day}>{day}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {periodSlots.map((slot) => {
                const isBreak = slot.isBreak === true;

                if (isBreak) {
                  return (
                    <tr key={slot._id} className="break-row">
                      <td className="period-cell">
                        <span className="period-title">{slot.name}</span>
                        <span className="period-timing">
                          {slot.startTime} – {slot.endTime}
                        </span>
                      </td>
                      <td colSpan={6} className="break-full-cell">
                        <span className="break-badge">
                          ☕ {slot.name} ({slot.startTime} – {slot.endTime})
                        </span>
                      </td>
                    </tr>
                  );
                }

                return (
                  <tr key={slot._id}>
                    {/* Period Timing Row Header */}
                    <td className="period-cell">
                      <span className="period-title">{slot.name}</span>
                      <span className="period-timing">
                        {slot.startTime} – {slot.endTime}
                      </span>
                    </td>

                    {/* Monday to Saturday Columns */}
                    {DAYS_OF_WEEK.map((day) => {
                      const currentSlot = getSlotForCell(day, slot.periodNumber);

                      return (
                        <td key={`${day}-${slot.periodNumber}`}>
                          {currentSlot ? (
                            <div className="slot-card">
                              <div>
                                <div className="slot-subject">
                                  {currentSlot.subjectId?.name || "Subject"}
                                </div>
                                <div className="slot-subject-code">
                                  {currentSlot.subjectId?.code}
                                </div>
                              </div>

                              <div className="slot-meta">
                                <div className="slot-teacher">
                                  <span>👤</span>
                                  <span>{currentSlot.teacherId?.name}</span>
                                </div>
                                {viewMode === "teacher" && (
                                  <div className="slot-class">
                                    🏫 {currentSlot.classSectionId?.name}
                                  </div>
                                )}
                              </div>

                              <div className="slot-badges-row">
                                <span className="badge-room">
                                  📍 {currentSlot.roomNo || "Main Hall"}
                                </span>
                                <span className="badge-type">
                                  {currentSlot.subjectId?.type || "Theory"}
                                </span>
                              </div>

                              {isAdmin && (
                                <div className="slot-actions">
                                  <button
                                    className="slot-action-btn edit"
                                    onClick={() => handleOpenEdit(currentSlot)}
                                    title="Edit slot"
                                  >
                                    ✏️
                                  </button>
                                  <button
                                    className="slot-action-btn delete"
                                    onClick={() => handleDeleteSlot(currentSlot)}
                                    title="Cancel slot"
                                  >
                                    🗑️
                                  </button>
                                </div>
                              )}
                            </div>
                          ) : (
                            <div className="empty-slot-container">
                              {isAdmin ? (
                                <button
                                  className="btn-add-slot"
                                  onClick={() =>
                                    handleOpenAdd(day, slot.periodNumber)
                                  }
                                >
                                  + Add
                                </button>
                              ) : (
                                <span className="empty-placeholder">—</span>
                              )}
                            </div>
                          )}
                        </td>
                      );
                    })}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {/* Add / Edit Timetable Slot Modal (Admin Only) */}
      {showModal && isAdmin && (
        <div className="modal-overlay">
          <div className="modal-dialog">
            <div className="modal-header">
              <h2>
                {modalMode === "add"
                  ? "➕ Schedule New Timetable Slot"
                  : "✏️ Modify Timetable Slot"}
              </h2>
              <button
                className="modal-close-btn"
                onClick={() => setShowModal(false)}
              >
                ✕
              </button>
            </div>

            <form onSubmit={handleModalSubmit}>
              <div className="modal-body">
                {modalError && (
                  <div className="alert-banner error">
                    <span>⚠️ {modalError}</span>
                  </div>
                )}

                <div className="modal-form-grid">
                  {/* Academic Session */}
                  <div className="filter-group">
                    <label>Academic Session *</label>
                    <select
                      value={formData.academicSessionId}
                      onChange={(e) =>
                        setFormData({
                          ...formData,
                          academicSessionId: e.target.value,
                        })
                      }
                      required
                    >
                      <option value="">Select Session</option>
                      {sessions.map((s) => (
                        <option key={s._id} value={s._id}>
                          {s.name} {s.isCurrent ? "★" : ""}
                        </option>
                      ))}
                    </select>
                  </div>

                  {/* Class Section */}
                  <div className="filter-group">
                    <label>Class Section *</label>
                    <select
                      value={formData.classSectionId}
                      onChange={(e) =>
                        setFormData({
                          ...formData,
                          classSectionId: e.target.value,
                          subjectId: "",
                          teacherId: "",
                        })
                      }
                      required
                    >
                      <option value="">Select Class</option>
                      {classSections
                        .filter((c) => c.status !== "Archived")
                        .map((c) => (
                          <option key={c._id} value={c._id}>
                            {c.name} (Sem {c.semester})
                          </option>
                        ))}
                    </select>
                  </div>

                  {/* Subject */}
                  <div className="filter-group">
                    <label>Subject *</label>
                    <select
                      value={formData.subjectId}
                      onChange={(e) =>
                        setFormData({
                          ...formData,
                          subjectId: e.target.value,
                          teacherId: "",
                        })
                      }
                      required
                    >
                      <option value="">Select Subject</option>
                      {modalAvailableSubjects.map((sub) => (
                        <option key={sub._id} value={sub._id}>
                          {sub.name} ({sub.code}) — {sub.type}
                        </option>
                      ))}
                    </select>
                  </div>

                  {/* Teacher */}
                  <div className="filter-group">
                    <label>Assigned Faculty *</label>
                    <select
                      value={formData.teacherId}
                      onChange={(e) =>
                        setFormData({
                          ...formData,
                          teacherId: e.target.value,
                        })
                      }
                      required
                    >
                      <option value="">Select Faculty</option>
                      {modalAvailableTeachers.map((t) => (
                        <option key={t._id} value={t._id}>
                          {t.name} ({t.email})
                        </option>
                      ))}
                    </select>
                  </div>

                  {/* Day of Week */}
                  <div className="filter-group">
                    <label>Day of Week *</label>
                    <select
                      value={formData.dayOfWeek}
                      onChange={(e) =>
                        setFormData({
                          ...formData,
                          dayOfWeek: e.target.value,
                        })
                      }
                      required
                    >
                      {DAYS_OF_WEEK.map((d) => (
                        <option key={d} value={d}>
                          {d}
                        </option>
                      ))}
                    </select>
                  </div>

                  {/* Period Slot */}
                  <div className="filter-group">
                    <label>Period Slot *</label>
                    <select
                      value={formData.periodNumber}
                      onChange={(e) =>
                        setFormData({
                          ...formData,
                          periodNumber: Number(e.target.value),
                        })
                      }
                      required
                    >
                      {periodSlots
                        .filter((p) => !p.isBreak && p.status !== "Inactive")
                        .map((p) => (
                          <option key={p._id} value={p.periodNumber}>
                            {p.name} ({p.startTime} – {p.endTime})
                          </option>
                        ))}
                    </select>
                  </div>

                  {/* Room Number */}
                  <div className="filter-group" style={{ gridColumn: "span 2" }}>
                    <label>Room Number / Lab Identifier</label>
                    <input
                      type="text"
                      value={formData.roomNo}
                      onChange={(e) =>
                        setFormData({ ...formData, roomNo: e.target.value })
                      }
                      placeholder="e.g. Room-204, AI Lab, Seminar Hall"
                    />
                  </div>
                </div>
              </div>

              <div className="modal-footer">
                <button
                  type="button"
                  className="btn-secondary"
                  onClick={() => setShowModal(false)}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="btn-primary"
                  disabled={modalSubmitting}
                >
                  {modalSubmitting
                    ? "Validating & Scheduling..."
                    : modalMode === "add"
                    ? "✅ Confirm Schedule Slot"
                    : "💾 Update Schedule Slot"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}

export default Timetable;
