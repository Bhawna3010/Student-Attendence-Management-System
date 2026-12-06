import { useState, useEffect, useMemo, useCallback, useRef } from "react";
import { Link, useNavigate } from "react-router-dom";
import {
  BookOpen,
  CalendarClock,
  CalendarDays,
  CheckCircle2,
  CircleAlert,
  Clock,
  Coffee,
  LayoutGrid,
  List,
  MapPin,
  Pencil,
  Plus,
  RefreshCw,
  School,
  Settings,
  Trash2,
  User,
  Users,
  X,
} from "lucide-react";
import { API_BASE_URL } from "../../utils/api";
import "./Timetable.css";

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

  // Room allocation: free-room suggestions for the slot being added/edited
  const [roomSuggestions, setRoomSuggestions] = useState([]);
  const [roomSuggestKey, setRoomSuggestKey] = useState("");
  const [roomOtherMode, setRoomOtherMode] = useState(false);
  const roomTouchedRef = useRef(false);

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

  // Fetch free-room suggestions whenever the modal's day/period/class/subject changes
  const roomSuggestQuery = useMemo(() => {
    if (!formData.dayOfWeek || !formData.periodNumber) return "";
    const params = new URLSearchParams({
      dayOfWeek: formData.dayOfWeek,
      periodNumber: String(formData.periodNumber),
    });
    if (formData.classSectionId) params.set("classSectionId", formData.classSectionId);
    if (formData.subjectId) params.set("subjectId", formData.subjectId);
    if (formData.academicSessionId) params.set("academicSessionId", formData.academicSessionId);
    if (modalMode === "edit" && editingSlotId) params.set("excludeSlotId", editingSlotId);
    return params.toString();
  }, [
    editingSlotId,
    formData.academicSessionId,
    formData.classSectionId,
    formData.dayOfWeek,
    formData.periodNumber,
    formData.subjectId,
    modalMode,
  ]);

  useEffect(() => {
    if (!showModal || !isAdmin || !roomSuggestQuery) return undefined;
    let ignore = false;
    fetch(`${API_BASE_URL}/api/timetable/rooms/suggest?${roomSuggestQuery}`, { headers: getAuthHeaders() })
      .then((res) => (res.ok ? res.json() : { rooms: [] }))
      .then((data) => {
        if (ignore) return;
        const rooms = Array.isArray(data?.rooms) ? data.rooms : [];
        setRoomSuggestions(rooms);
        setRoomSuggestKey(roomSuggestQuery);
        if (modalMode === "add" && !roomTouchedRef.current && rooms.length > 0) {
          setFormData((f) => ({ ...f, roomNo: rooms[0].name }));
        }
      })
      .catch(() => {
        if (ignore) return;
        setRoomSuggestions([]);
        setRoomSuggestKey(roomSuggestQuery);
      });
    return () => {
      ignore = true;
    };
  }, [showModal, isAdmin, modalMode, roomSuggestQuery]);

  const roomSuggestLoading = Boolean(roomSuggestQuery) && roomSuggestKey !== roomSuggestQuery;

  const listedRoom = roomSuggestions.find(
    (r) => r.name.toLowerCase() === String(formData.roomNo || "").trim().toLowerCase()
  );
  const showRoomOther =
    roomOtherMode || (!listedRoom && !roomSuggestLoading && Boolean(String(formData.roomNo || "").trim()));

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
    setRoomOtherMode(false);
    setRoomSuggestions([]);
    setRoomSuggestKey("");
    roomTouchedRef.current = false;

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
    setRoomOtherMode(false);
    setRoomSuggestions([]);
    setRoomSuggestKey("");
    roomTouchedRef.current = true;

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

  // Presentation helpers (display only)
  const subjectTone = (slot) => {
    const key = String(slot.subjectId?._id || slot.subjectId?.code || slot.subjectId || "");
    let hash = 0;
    for (let i = 0; i < key.length; i += 1) {
      hash = (hash * 31 + key.charCodeAt(i)) % 997;
    }
    return `tt-tone-${hash % 5}`;
  };

  const activeClassName =
    filteredAvailableClasses.find((c) => c._id === effectiveClass)?.name || "";

  const activeTeacherName =
    selectedTeacher !== "all"
      ? teachers.find((t) => t._id === selectedTeacher)?.name || ""
      : "";

  const gridSubtitle =
    viewMode === "class"
      ? activeClassName
        ? `Class ${activeClassName}`
        : "No class selected"
      : isTeacher
      ? "Your lectures this week"
      : activeTeacherName
      ? `Lectures taught by ${activeTeacherName}`
      : "All faculty";

  return (
    <div className="tt-page">
      {/* Page header */}
      <div className="ui-page-header">
        <div>
          <h1>Timetable</h1>
          <p>
            {isAdmin
              ? "Plan weekly lectures and resolve scheduling conflicts."
              : "Your weekly teaching schedule and class timetables."}
          </p>
        </div>

        <div className="ui-page-actions">
          <button
            className="ui-btn ui-btn-secondary"
            onClick={() => setRefreshCounter((c) => c + 1)}
            title="Reload timetable"
          >
            <RefreshCw size={15} />
            Refresh
          </button>
          {isAdmin && (
            <button
              className="ui-btn ui-btn-primary"
              onClick={() => handleOpenAdd(selectedDay, 1)}
            >
              <Plus size={16} />
              Add slot
            </button>
          )}
        </div>
      </div>

      {/* Alerts */}
      {successMessage && (
        <div className="ui-alert ui-alert-success" role="status">
          <CheckCircle2 size={16} />
          <div className="ui-alert-body">{successMessage}</div>
          <button
            className="ui-alert-close"
            onClick={() => setSuccessMessage("")}
            aria-label="Dismiss"
          >
            <X size={14} />
          </button>
        </div>
      )}

      {errorMessage && (
        <div className="ui-alert ui-alert-danger" role="alert">
          <CircleAlert size={16} />
          <div className="ui-alert-body">{errorMessage}</div>
          <button
            className="ui-alert-close"
            onClick={() => setErrorMessage("")}
            aria-label="Dismiss"
          >
            <X size={14} />
          </button>
        </div>
      )}

      {/* Summary */}
      <div className="ui-stat-grid tt-stats">
        <div className="ui-stat">
          <div className="ui-stat-top">
            <span className="ui-stat-label">Weekly lectures</span>
            <span className="ui-stat-icon">
              <BookOpen size={16} />
            </span>
          </div>
          <span className="ui-stat-value">{stats.totalWeekly}</span>
        </div>

        <div className="ui-stat">
          <div className="ui-stat-top">
            <span className="ui-stat-label">Periods per day</span>
            <span className="ui-stat-icon neutral">
              <Clock size={16} />
            </span>
          </div>
          <span className="ui-stat-value">{stats.activeSlots}</span>
        </div>

        <div className="ui-stat">
          <div className="ui-stat-top">
            <span className="ui-stat-label">Faculty scheduled</span>
            <span className="ui-stat-icon neutral">
              <Users size={16} />
            </span>
          </div>
          <span className="ui-stat-value">{stats.uniqueTeachers}</span>
        </div>

        <div className="ui-stat">
          <div className="ui-stat-top">
            <span className="ui-stat-label">Classes with slots</span>
            <span className="ui-stat-icon neutral">
              <School size={16} />
            </span>
          </div>
          <span className="ui-stat-value">{stats.uniqueClasses}</span>
        </div>
      </div>

      {/* View switcher + filters */}
      <div className="ui-card tt-controls">
        <div className="tt-controls-top">
          <div className="ui-segmented tt-views" role="tablist" aria-label="Timetable view">
            <button
              role="tab"
              aria-selected={viewMode === "class"}
              className={viewMode === "class" ? "active" : ""}
              onClick={() => setViewMode("class")}
            >
              <LayoutGrid size={14} />
              By class
            </button>
            <button
              role="tab"
              aria-selected={viewMode === "teacher"}
              className={viewMode === "teacher" ? "active" : ""}
              onClick={() => setViewMode("teacher")}
            >
              <User size={14} />
              {isTeacher ? "My schedule" : "By teacher"}
            </button>
            <button
              role="tab"
              aria-selected={viewMode === "day"}
              className={viewMode === "day" ? "active" : ""}
              onClick={() => setViewMode("day")}
            >
              <List size={14} />
              By day
            </button>
          </div>
        </div>

        <div className="ui-toolbar tt-filters">
          {/* Academic Session */}
          <div className="ui-field">
            <label className="ui-label" htmlFor="tt-f-session">Session</label>
            <select
              id="tt-f-session"
              className="ui-select"
              value={selectedSession}
              onChange={(e) => setSelectedSession(e.target.value)}
            >
              {sessions.map((s) => (
                <option key={s._id} value={s._id}>
                  {s.name} {s.isCurrent ? "(Current)" : ""}
                </option>
              ))}
            </select>
          </div>

          {/* Department Filter (Admin view) */}
          {isAdmin && (
            <div className="ui-field">
              <label className="ui-label" htmlFor="tt-f-dept">Department</label>
              <select
                id="tt-f-dept"
                className="ui-select"
                value={selectedDept}
                onChange={(e) => setSelectedDept(e.target.value)}
              >
                <option value="all">All departments</option>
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
            <div className="ui-field">
              <label className="ui-label" htmlFor="tt-f-class">Class</label>
              <select
                id="tt-f-class"
                className="ui-select"
                value={effectiveClass}
                onChange={(e) => setSelectedClass(e.target.value)}
              >
                {filteredAvailableClasses.length === 0 ? (
                  <option value="">No classes available</option>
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
            <div className="ui-field">
              <label className="ui-label" htmlFor="tt-f-sem">Semester</label>
              <select
                id="tt-f-sem"
                className="ui-select"
                value={selectedSemester}
                onChange={(e) => setSelectedSemester(e.target.value)}
              >
                <option value="all">All semesters</option>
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
            <div className="ui-field">
              <label className="ui-label" htmlFor="tt-f-teacher">Teacher</label>
              <select
                id="tt-f-teacher"
                className="ui-select"
                value={selectedTeacher}
                onChange={(e) => setSelectedTeacher(e.target.value)}
              >
                <option value="all">All faculty</option>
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
            <div className="ui-field">
              <label className="ui-label" htmlFor="tt-f-day">Day</label>
              <select
                id="tt-f-day"
                className="ui-select"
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

      {/* Main content */}
      {loading ? (
        <div className="ui-card">
          <div className="ui-loading">
            <span className="ui-spinner" />
            Loading timetable...
          </div>
        </div>
      ) : periodSlots.length === 0 ? (
        <div className="ui-card">
          <div className="ui-empty">
            <div className="ui-empty-icon">
              <CalendarClock size={20} />
            </div>
            <h3>No periods configured</h3>
            <p>
              Set up period slots in Academic setup before scheduling lectures.
            </p>
            {isAdmin && (
              <Link to="/academic" className="ui-btn ui-btn-primary tt-empty-action">
                <Settings size={15} />
                Open Academic setup
              </Link>
            )}
          </div>
        </div>
      ) : viewMode === "day" ? (
        /* ==================== DAY-WISE VIEW ==================== */
        <div className="ui-card">
          <div className="ui-card-header">
            <div>
              <h3>{selectedDay}</h3>
              <p>{activeClassName ? `Class ${activeClassName}` : "All classes"}</p>
            </div>
            <span className="ui-badge">
              {displayedSlots.length} {displayedSlots.length === 1 ? "lecture" : "lectures"}
            </span>
          </div>

          {displayedSlots.length === 0 ? (
            <div className="ui-empty">
              <div className="ui-empty-icon">
                <CalendarDays size={20} />
              </div>
              <h3>No lectures on {selectedDay}</h3>
              <p>There are no active timetable slots for this day.</p>
              {isAdmin && (
                <button
                  className="ui-btn ui-btn-primary tt-empty-action"
                  onClick={() => handleOpenAdd(selectedDay, 1)}
                >
                  <Plus size={16} />
                  Add slot
                </button>
              )}
            </div>
          ) : (
            <div className="ui-table-wrap">
              <table className="ui-table tt-day-table">
                <thead>
                  <tr>
                    <th>Period</th>
                    <th>Subject</th>
                    <th>Teacher</th>
                    <th>Class</th>
                    <th>Room</th>
                    <th>Type</th>
                    {isAdmin && <th className="tt-col-actions" aria-label="Actions" />}
                  </tr>
                </thead>
                <tbody>
                  {displayedSlots.map((slot) => {
                    const pSlot = periodSlots.find(
                      (p) => Number(p.periodNumber) === Number(slot.periodNumber)
                    );
                    return (
                      <tr key={slot._id}>
                        <td>
                          <div className="ui-cell-primary">
                            {pSlot ? pSlot.name : `Period ${slot.periodNumber}`}
                          </div>
                          <div className="ui-cell-sub tt-time">
                            {pSlot ? `${pSlot.startTime} – ${pSlot.endTime}` : "—"}
                          </div>
                        </td>
                        <td>
                          <div className="ui-cell-primary">{slot.subjectId?.name}</div>
                          <div className="ui-cell-sub ui-mono">{slot.subjectId?.code}</div>
                        </td>
                        <td>{slot.teacherId?.name}</td>
                        <td>{slot.classSectionId?.name}</td>
                        <td>{slot.roomNo || "Main Hall"}</td>
                        <td>
                          <span className="ui-badge">{slot.subjectId?.type || "Theory"}</span>
                        </td>
                        {isAdmin && (
                          <td className="tt-col-actions">
                            <div className="tt-row-actions">
                              <button
                                className="ui-btn ui-btn-ghost ui-btn-icon ui-btn-sm"
                                onClick={() => handleOpenEdit(slot)}
                                title="Edit slot"
                                aria-label="Edit slot"
                              >
                                <Pencil size={14} />
                              </button>
                              <button
                                className="ui-btn ui-btn-ghost ui-btn-icon ui-btn-sm tt-btn-delete"
                                onClick={() => handleDeleteSlot(slot)}
                                title="Cancel slot"
                                aria-label="Cancel slot"
                              >
                                <Trash2 size={14} />
                              </button>
                            </div>
                          </td>
                        )}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      ) : (
        /* ==================== WEEKLY GRID VIEW ==================== */
        <div className="ui-card tt-grid-card">
          <div className="ui-card-header">
            <div>
              <h3>Weekly schedule</h3>
              <p>{gridSubtitle}</p>
            </div>
            <span className="ui-badge">
              {displayedSlots.length} {displayedSlots.length === 1 ? "lecture" : "lectures"}
            </span>
          </div>

          <div className="tt-grid-scroll">
            <table className="tt-grid">
              <thead>
                <tr>
                  <th className="tt-period-col">Period</th>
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
                      <tr key={slot._id} className="tt-break-row">
                        <td className="tt-period-cell">
                          <span className="tt-period-name">{slot.name}</span>
                          <span className="tt-time">
                            {slot.startTime} – {slot.endTime}
                          </span>
                        </td>
                        <td colSpan={6} className="tt-break-cell">
                          <span className="tt-break-label">
                            <Coffee size={14} />
                            {slot.name}
                            <span className="tt-time">
                              {slot.startTime} – {slot.endTime}
                            </span>
                          </span>
                        </td>
                      </tr>
                    );
                  }

                  return (
                    <tr key={slot._id}>
                      {/* Period timing row header */}
                      <td className="tt-period-cell">
                        <span className="tt-period-name">{slot.name}</span>
                        <span className="tt-time">
                          {slot.startTime} – {slot.endTime}
                        </span>
                      </td>

                      {/* Monday to Saturday columns */}
                      {DAYS_OF_WEEK.map((day) => {
                        const currentSlot = getSlotForCell(day, slot.periodNumber);

                        return (
                          <td key={`${day}-${slot.periodNumber}`} className="tt-cell">
                            {currentSlot ? (
                              <div className={`tt-slot ${subjectTone(currentSlot)}`}>
                                <div className="tt-slot-subject">
                                  {currentSlot.subjectId?.name || "Subject"}
                                </div>
                                {currentSlot.subjectId?.code && (
                                  <div className="tt-slot-code">
                                    {currentSlot.subjectId?.code}
                                  </div>
                                )}

                                <div className="tt-slot-meta">
                                  <span>
                                    <User size={12} />
                                    <span className="tt-ellipsis">
                                      {currentSlot.teacherId?.name}
                                    </span>
                                  </span>
                                  {viewMode === "teacher" && (
                                    <span>
                                      <School size={12} />
                                      <span className="tt-ellipsis">
                                        {currentSlot.classSectionId?.name}
                                      </span>
                                    </span>
                                  )}
                                  <span>
                                    <MapPin size={12} />
                                    <span className="tt-ellipsis">
                                      {currentSlot.roomNo || "Main Hall"}
                                    </span>
                                    <span className="tt-slot-type">
                                      {currentSlot.subjectId?.type || "Theory"}
                                    </span>
                                  </span>
                                </div>

                                {isAdmin && (
                                  <div className="tt-slot-actions">
                                    <button
                                      className="tt-icon-btn"
                                      onClick={() => handleOpenEdit(currentSlot)}
                                      title="Edit slot"
                                      aria-label="Edit slot"
                                    >
                                      <Pencil size={12} />
                                    </button>
                                    <button
                                      className="tt-icon-btn tt-icon-btn-danger"
                                      onClick={() => handleDeleteSlot(currentSlot)}
                                      title="Cancel slot"
                                      aria-label="Cancel slot"
                                    >
                                      <Trash2 size={12} />
                                    </button>
                                  </div>
                                )}
                              </div>
                            ) : isAdmin ? (
                              <button
                                className="tt-add-btn"
                                onClick={() => handleOpenAdd(day, slot.periodNumber)}
                                aria-label={`Add slot on ${day}, ${slot.name}`}
                              >
                                <Plus size={13} />
                                Add
                              </button>
                            ) : null}
                          </td>
                        );
                      })}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Add / Edit Timetable Slot Modal (Admin Only) */}
      {showModal && isAdmin && (
        <div className="ui-modal-backdrop">
          <div className="ui-modal" role="dialog" aria-modal="true" aria-labelledby="tt-modal-title">
            <div className="ui-modal-header">
              <div>
                <h2 id="tt-modal-title">
                  {modalMode === "add" ? "Add timetable slot" : "Edit timetable slot"}
                </h2>
                <p>Conflicts with classes, teachers and rooms are checked on save.</p>
              </div>
              <button
                type="button"
                className="ui-btn ui-btn-ghost ui-btn-icon ui-btn-sm"
                onClick={() => setShowModal(false)}
                aria-label="Close"
              >
                <X size={16} />
              </button>
            </div>

            <form onSubmit={handleModalSubmit} className="tt-modal-form">
              <div className="ui-modal-body">
                {modalError && (
                  <div className="ui-alert ui-alert-danger" role="alert">
                    <CircleAlert size={16} />
                    <div className="ui-alert-body">{modalError}</div>
                  </div>
                )}

                <div className="ui-form-grid">
                  {/* Academic Session */}
                  <div className="ui-field">
                    <label className="ui-label" htmlFor="tt-m-session">Session</label>
                    <select
                      id="tt-m-session"
                      className="ui-select"
                      value={formData.academicSessionId}
                      onChange={(e) =>
                        setFormData({
                          ...formData,
                          academicSessionId: e.target.value,
                        })
                      }
                      required
                    >
                      <option value="">Select session</option>
                      {sessions.map((s) => (
                        <option key={s._id} value={s._id}>
                          {s.name} {s.isCurrent ? "(Current)" : ""}
                        </option>
                      ))}
                    </select>
                  </div>

                  {/* Class Section */}
                  <div className="ui-field">
                    <label className="ui-label" htmlFor="tt-m-class">Class</label>
                    <select
                      id="tt-m-class"
                      className="ui-select"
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
                      <option value="">Select class</option>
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
                  <div className="ui-field">
                    <label className="ui-label" htmlFor="tt-m-subject">Subject</label>
                    <select
                      id="tt-m-subject"
                      className="ui-select"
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
                      <option value="">Select subject</option>
                      {modalAvailableSubjects.map((sub) => (
                        <option key={sub._id} value={sub._id}>
                          {sub.name} ({sub.code}) — {sub.type}
                        </option>
                      ))}
                    </select>
                  </div>

                  {/* Teacher */}
                  <div className="ui-field">
                    <label className="ui-label" htmlFor="tt-m-teacher">Teacher</label>
                    <select
                      id="tt-m-teacher"
                      className="ui-select"
                      value={formData.teacherId}
                      onChange={(e) =>
                        setFormData({
                          ...formData,
                          teacherId: e.target.value,
                        })
                      }
                      required
                    >
                      <option value="">Select teacher</option>
                      {modalAvailableTeachers.map((t) => (
                        <option key={t._id} value={t._id}>
                          {t.name} ({t.email})
                        </option>
                      ))}
                    </select>
                  </div>

                  {/* Day of Week */}
                  <div className="ui-field">
                    <label className="ui-label" htmlFor="tt-m-day">Day</label>
                    <select
                      id="tt-m-day"
                      className="ui-select"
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
                  <div className="ui-field">
                    <label className="ui-label" htmlFor="tt-m-period">Period</label>
                    <select
                      id="tt-m-period"
                      className="ui-select"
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
                  <div className="ui-field tt-span-full">
                    <label className="ui-label" htmlFor="tt-m-room">Room</label>
                    <select
                      id="tt-m-room"
                      className="ui-select"
                      value={showRoomOther ? "__other__" : listedRoom?.name || ""}
                      onChange={(e) => {
                        roomTouchedRef.current = true;
                        if (e.target.value === "__other__") {
                          setRoomOtherMode(true);
                          return;
                        }
                        setRoomOtherMode(false);
                        setFormData({ ...formData, roomNo: e.target.value });
                      }}
                    >
                      {!showRoomOther && !listedRoom && (
                        <option value="">
                          {roomSuggestLoading ? "Checking free rooms..." : "Select room"}
                        </option>
                      )}
                      {roomSuggestions.map((r) => (
                        <option key={r.name} value={r.name}>
                          {`${r.name} (free)${r.capacity ? ` · ${r.capacity} seats` : ""}${r.type ? ` · ${r.type}` : ""}${r.recommended ? " · recommended" : ""}`}
                        </option>
                      ))}
                      <option value="__other__">Other…</option>
                    </select>
                    {showRoomOther && (
                      <input
                        id="tt-m-room-other"
                        type="text"
                        className="ui-input tt-room-other"
                        value={formData.roomNo}
                        onChange={(e) =>
                          setFormData({ ...formData, roomNo: e.target.value })
                        }
                        placeholder="e.g. Room 204, AI Lab"
                        aria-label="Room name"
                      />
                    )}
                    {!roomSuggestLoading && roomSuggestions.length === 0 && (
                      <span className="ui-help">
                        No free registered rooms for this period. Enter a room name instead.
                      </span>
                    )}
                  </div>
                </div>
              </div>

              <div className="ui-modal-footer">
                <button
                  type="button"
                  className="ui-btn ui-btn-secondary"
                  onClick={() => setShowModal(false)}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="ui-btn ui-btn-primary"
                  disabled={modalSubmitting}
                >
                  {modalSubmitting
                    ? "Saving..."
                    : modalMode === "add"
                    ? "Add slot"
                    : "Save changes"}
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
