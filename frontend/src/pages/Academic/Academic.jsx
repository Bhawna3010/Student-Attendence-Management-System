import { useState, useEffect, useMemo, useCallback } from "react";
import { useNavigate } from "react-router-dom";
import {
  AlertCircle,
  BookOpen,
  Building2,
  CalendarRange,
  CheckCircle2,
  Clock,
  Pencil,
  Plus,
  Power,
  School,
  Search,
  Star,
  UserCheck,
  X,
} from "lucide-react";
import { getAuthHeaders, API_BASE_URL } from "../../utils/api";
import "./Academic.css";

const TAB_META = [
  {
    key: "sessions",
    label: "Sessions",
    singular: "Session",
    icon: CalendarRange,
    description: "Academic year or term with a start and end date.",
  },
  {
    key: "departments",
    label: "Departments",
    singular: "Department",
    icon: Building2,
    description: "Department or faculty that owns classes and subjects.",
  },
  {
    key: "classes",
    label: "Class Sections",
    singular: "Class Section",
    icon: School,
    description: "A cohort of students in a department, semester and section.",
  },
  {
    key: "subjects",
    label: "Subjects",
    singular: "Subject",
    icon: BookOpen,
    description: "A course offered by a department in a semester.",
  },
  {
    key: "slots",
    label: "Period Slots",
    singular: "Period Slot",
    icon: Clock,
    description: "A fixed time slot in the daily timetable.",
  },
  {
    key: "assignments",
    label: "Teacher Assignments",
    singular: "Teacher Assignment",
    icon: UserCheck,
    description: "Assign a teacher to a subject for a class section.",
  },
];

function StatusBadge({ status }) {
  if (status === "Active") return <span className="ui-badge ui-badge-success">{status}</span>;
  if (status === "Upcoming") return <span className="ui-badge ui-badge-info">{status}</span>;
  return <span className="ui-badge">{status || "-"}</span>;
}

// Helper: Format YYYY-MM-DD or ISO string into DD/MM/YYYY
const formatDate = (dateStr) => {
  if (!dateStr) return "-";
  const d = new Date(dateStr);
  if (isNaN(d.getTime())) return dateStr;
  const day = String(d.getDate()).padStart(2, "0");
  const month = String(d.getMonth() + 1).padStart(2, "0");
  const year = d.getFullYear();
  return `${day}/${month}/${year}`;
};

// Helper: Convert Date to YYYY-MM-DD for date inputs
const toInputDate = (dateVal) => {
  if (!dateVal) return "";
  const d = new Date(dateVal);
  if (isNaN(d.getTime())) return "";
  return d.toISOString().split("T")[0];
};

function Academic() {
  const navigate = useNavigate();

  // Current User & Role Authorization
  const currentUser = useMemo(() => {
    try {
      return JSON.parse(localStorage.getItem("user") || "null");
    } catch {
      return null;
    }
  }, []);

  const isAdmin = currentUser?.role === "admin";

  const handleLogout = useCallback(() => {
    localStorage.removeItem("token");
    localStorage.removeItem("user");
    navigate("/", { replace: true });
  }, [navigate]);

  // Security Lockout: Redirect non-admins
  useEffect(() => {
    const token = localStorage.getItem("token");
    if (!token) {
      handleLogout();
      return;
    }
    if (!isAdmin) {
      navigate("/dashboard", { replace: true });
    }
  }, [isAdmin, handleLogout, navigate]);

  // Active Tab
  const [activeTab, setActiveTab] = useState("sessions");
  const [searchQuery, setSearchQuery] = useState("");

  // Master Entities State
  const [sessions, setSessions] = useState([]);
  const [departments, setDepartments] = useState([]);
  const [classSections, setClassSections] = useState([]);
  const [subjects, setSubjects] = useState([]);
  const [periodSlots, setPeriodSlots] = useState([]);
  const [assignments, setAssignments] = useState([]);
  const [teachers, setTeachers] = useState([]);

  // UI State
  const [loading, setLoading] = useState(true);
  const [refreshCounter, setRefreshCounter] = useState(0);
  const [successMessage, setSuccessMessage] = useState(null);
  const [errorMessage, setErrorMessage] = useState(null);

  // Modal State
  const [showModal, setShowModal] = useState(false);
  const [modalMode, setModalMode] = useState("add"); // "add" | "edit"
  const [editingId, setEditingId] = useState(null);

  // Form Data States for Each Tab
  const [sessionForm, setSessionForm] = useState({
    name: "",
    startDate: "",
    endDate: "",
    isCurrent: false,
    status: "Active",
  });

  const [deptForm, setDeptForm] = useState({
    name: "",
    code: "",
    status: "Active",
  });

  const [classForm, setClassForm] = useState({
    academicSessionId: "",
    departmentId: "",
    degree: "B.Tech",
    year: 1,
    semester: 1,
    section: "A",
    name: "",
    capacity: 60,
    status: "Active",
  });

  const [subjectForm, setSubjectForm] = useState({
    academicSessionId: "",
    departmentId: "",
    name: "",
    code: "",
    type: "Theory",
    credits: 4,
    weeklyLectures: 4,
    semester: 1,
    status: "Active",
  });

  const [slotForm, setSlotForm] = useState({
    periodNumber: 1,
    name: "Period 1",
    startTime: "09:00",
    endTime: "10:00",
    isBreak: false,
    status: "Active",
  });

  const [assignmentForm, setAssignmentForm] = useState({
    academicSessionId: "",
    classSectionId: "",
    subjectId: "",
    teacherId: "",
    isPrimary: true,
    status: "Active",
  });

  // Fetch Master Data
  useEffect(() => {
    let ignore = false;

    const loadData = async () => {
      try {
        const headers = getAuthHeaders();

        const [
          sessRes,
          deptRes,
          classRes,
          subRes,
          slotRes,
          assignRes,
          usersRes,
        ] = await Promise.all([
          fetch(`${API_BASE_URL}/api/academic/sessions`, { headers }),
          fetch(`${API_BASE_URL}/api/academic/departments`, { headers }),
          fetch(`${API_BASE_URL}/api/academic/classes`, { headers }),
          fetch(`${API_BASE_URL}/api/academic/subjects`, { headers }),
          fetch(`${API_BASE_URL}/api/academic/period-slots`, { headers }),
          fetch(`${API_BASE_URL}/api/academic/teacher-assignments`, { headers }),
          fetch(`${API_BASE_URL}/api/admin/users`, { headers }),
        ]);

        if (
          sessRes.status === 401 ||
          deptRes.status === 401 ||
          classRes.status === 401 ||
          subRes.status === 401 ||
          slotRes.status === 401 ||
          assignRes.status === 401 ||
          usersRes.status === 401
        ) {
          handleLogout();
          return;
        }

        const [
          sessData,
          deptData,
          classData,
          subData,
          slotData,
          assignData,
          usersData,
        ] = await Promise.all([
          sessRes.ok ? sessRes.json() : [],
          deptRes.ok ? deptRes.json() : [],
          classRes.ok ? classRes.json() : [],
          subRes.ok ? subRes.json() : [],
          slotRes.ok ? slotRes.json() : [],
          assignRes.ok ? assignRes.json() : [],
          usersRes.ok ? usersRes.json() : [],
        ]);

        if (!ignore) {
          setSessions(Array.isArray(sessData) ? sessData : []);
          setDepartments(Array.isArray(deptData) ? deptData : []);
          setClassSections(Array.isArray(classData) ? classData : []);
          setSubjects(Array.isArray(subData) ? subData : []);
          setPeriodSlots(Array.isArray(slotData) ? slotData : []);
          setAssignments(Array.isArray(assignData) ? assignData : []);

          const teacherList = Array.isArray(usersData)
            ? usersData.filter((u) => u.role === "teacher" && u.isApproved !== false)
            : [];
          setTeachers(teacherList);
          setLoading(false);
        }
      } catch (err) {
        if (!ignore) {
          console.error("Error loading academic masters:", err);
          setErrorMessage("Failed to load academic master data from server.");
          setLoading(false);
        }
      }
    };

    loadData();

    return () => {
      ignore = true;
    };
  }, [handleLogout, refreshCounter]);

  // Available subjects for assignment form
  const availableAssignmentSubjects = useMemo(() => {
    if (!assignmentForm.classSectionId) return subjects;
    const selectedClass = classSections.find(
      (c) => c._id === assignmentForm.classSectionId
    );
    if (!selectedClass) return subjects;

    return subjects.filter((s) => {
      const deptMatch =
        s.departmentId === selectedClass.departmentId?._id ||
        s.departmentId?._id === selectedClass.departmentId?._id ||
        s.departmentId === selectedClass.departmentId;
      const semMatch = !s.semester || s.semester === selectedClass.semester;
      return deptMatch && semMatch;
    });
  }, [classSections, subjects, assignmentForm.classSectionId]);

  // Open Modal Handler
  const handleOpenAdd = () => {
    setModalMode("add");
    setEditingId(null);
    setErrorMessage(null);

    const activeSession = sessions.find((s) => s.isCurrent) || sessions[0];
    const defaultSessionId = activeSession?._id || "";
    const defaultDeptId = departments[0]?._id || "";

    if (activeTab === "sessions") {
      setSessionForm({
        name: "",
        startDate: "",
        endDate: "",
        isCurrent: false,
        status: "Active",
      });
    } else if (activeTab === "departments") {
      setDeptForm({ name: "", code: "", status: "Active" });
    } else if (activeTab === "classes") {
      setClassForm({
        academicSessionId: defaultSessionId,
        departmentId: defaultDeptId,
        degree: "B.Tech",
        year: 1,
        semester: 1,
        section: "A",
        name: "",
        capacity: 60,
        status: "Active",
      });
    } else if (activeTab === "subjects") {
      setSubjectForm({
        academicSessionId: defaultSessionId,
        departmentId: defaultDeptId,
        name: "",
        code: "",
        type: "Theory",
        credits: 4,
        weeklyLectures: 4,
        semester: 1,
        status: "Active",
      });
    } else if (activeTab === "slots") {
      const nextNum = periodSlots.length + 1;
      setSlotForm({
        periodNumber: nextNum,
        name: `Period ${nextNum}`,
        startTime: "09:00",
        endTime: "10:00",
        isBreak: false,
        status: "Active",
      });
    } else if (activeTab === "assignments") {
      const firstClass = classSections[0]?._id || "";
      setAssignmentForm({
        academicSessionId: defaultSessionId,
        classSectionId: firstClass,
        subjectId: subjects[0]?._id || "",
        teacherId: teachers[0]?._id || "",
        isPrimary: true,
        status: "Active",
      });
    }

    setShowModal(true);
  };

  // Open Edit Modal
  const handleOpenEdit = (item) => {
    setModalMode("edit");
    setEditingId(item._id);
    setErrorMessage(null);

    if (activeTab === "sessions") {
      setSessionForm({
        name: item.name || "",
        startDate: toInputDate(item.startDate),
        endDate: toInputDate(item.endDate),
        isCurrent: Boolean(item.isCurrent),
        status: item.status || "Active",
      });
    } else if (activeTab === "departments") {
      setDeptForm({
        name: item.name || "",
        code: item.code || "",
        status: item.status || "Active",
      });
    } else if (activeTab === "classes") {
      setClassForm({
        academicSessionId: item.academicSessionId?._id || item.academicSessionId || "",
        departmentId: item.departmentId?._id || item.departmentId || "",
        degree: item.degree || "B.Tech",
        year: item.year || 1,
        semester: item.semester || 1,
        section: item.section || "A",
        name: item.name || "",
        capacity: item.capacity || 60,
        status: item.status || "Active",
      });
    } else if (activeTab === "subjects") {
      setSubjectForm({
        academicSessionId: item.academicSessionId?._id || item.academicSessionId || "",
        departmentId: item.departmentId?._id || item.departmentId || "",
        name: item.name || "",
        code: item.code || "",
        type: item.type || "Theory",
        credits: item.credits || 4,
        weeklyLectures: item.weeklyLectures || 4,
        semester: item.semester || 1,
        status: item.status || "Active",
      });
    } else if (activeTab === "slots") {
      setSlotForm({
        periodNumber: item.periodNumber || 1,
        name: item.name || "",
        startTime: item.startTime || "09:00",
        endTime: item.endTime || "10:00",
        isBreak: Boolean(item.isBreak),
        status: item.status || "Active",
      });
    } else if (activeTab === "assignments") {
      setAssignmentForm({
        academicSessionId: item.academicSessionId?._id || item.academicSessionId || "",
        classSectionId: item.classSectionId?._id || item.classSectionId || "",
        subjectId: item.subjectId?._id || item.subjectId || "",
        teacherId: item.teacherId?._id || item.teacherId || "",
        isPrimary: Boolean(item.isPrimary),
        status: item.status || "Active",
      });
    }

    setShowModal(true);
  };

  // Submit Modal Handler
  const handleModalSubmit = async (e) => {
    e.preventDefault();
    setErrorMessage(null);

    try {
      const headers = getAuthHeaders();
      let url = "";
      let method = modalMode === "add" ? "POST" : "PUT";
      let payload = {};

      if (activeTab === "sessions") {
        url =
          modalMode === "add"
            ? `${API_BASE_URL}/api/academic/sessions`
            : `${API_BASE_URL}/api/academic/sessions/${editingId}`;
        payload = sessionForm;
      } else if (activeTab === "departments") {
        url =
          modalMode === "add"
            ? `${API_BASE_URL}/api/academic/departments`
            : `${API_BASE_URL}/api/academic/departments/${editingId}`;
        payload = { ...deptForm, code: deptForm.code.trim().toUpperCase() };
      } else if (activeTab === "classes") {
        url =
          modalMode === "add"
            ? `${API_BASE_URL}/api/academic/classes`
            : `${API_BASE_URL}/api/academic/classes/${editingId}`;
        payload = classForm;
      } else if (activeTab === "subjects") {
        url =
          modalMode === "add"
            ? `${API_BASE_URL}/api/academic/subjects`
            : `${API_BASE_URL}/api/academic/subjects/${editingId}`;
        payload = { ...subjectForm, code: subjectForm.code.trim().toUpperCase() };
      } else if (activeTab === "slots") {
        url =
          modalMode === "add"
            ? `${API_BASE_URL}/api/academic/period-slots`
            : `${API_BASE_URL}/api/academic/period-slots/${editingId}`;
        payload = slotForm;
      } else if (activeTab === "assignments") {
        url =
          modalMode === "add"
            ? `${API_BASE_URL}/api/academic/teacher-assignments`
            : `${API_BASE_URL}/api/academic/teacher-assignments/${editingId}`;
        payload = assignmentForm;
      }

      const res = await fetch(url, {
        method,
        headers,
        body: JSON.stringify(payload),
      });

      if (res.status === 401) {
        handleLogout();
        return;
      }

      const data = await res.json();
      if (!res.ok) {
        setErrorMessage(data.message || "Failed to save record.");
        return;
      }

      setSuccessMessage(data.message || "Saved successfully!");
      setShowModal(false);
      setRefreshCounter((c) => c + 1);
    } catch (err) {
      console.error("Submit error:", err);
      setErrorMessage("Network error while saving academic master record.");
    }
  };

  // Activate Session Action
  const handleActivateSession = async (id, name) => {
    if (!window.confirm(`Set academic session "${name}" as the Current active session?`)) {
      return;
    }
    try {
      const res = await fetch(`${API_BASE_URL}/api/academic/sessions/${id}/activate`, {
        method: "PUT",
        headers: getAuthHeaders(),
      });
      const data = await res.json();
      if (!res.ok) {
        setErrorMessage(data.message || "Failed to activate session.");
        return;
      }
      setSuccessMessage(`Academic session "${name}" is now current.`);
      setRefreshCounter((c) => c + 1);
    } catch (err) {
      console.error(err);
      setErrorMessage("Error activating session.");
    }
  };

  // Soft Delete / Deactivate Action
  const handleDelete = async (id, name, endpoint) => {
    if (!window.confirm(`Are you sure you want to deactivate or remove "${name}"?`)) {
      return;
    }
    try {
      const res = await fetch(`${API_BASE_URL}/api/academic/${endpoint}/${id}`, {
        method: "DELETE",
        headers: getAuthHeaders(),
      });
      const data = await res.json();
      if (!res.ok) {
        setErrorMessage(data.message || "Failed to deactivate item.");
        return;
      }
      setSuccessMessage(data.message || "Record successfully updated.");
      setRefreshCounter((c) => c + 1);
    } catch (err) {
      console.error(err);
      setErrorMessage("Error communicating with server.");
    }
  };

  // Filtered rows for current tab
  const filteredData = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (activeTab === "sessions") {
      return sessions.filter((s) => !q || s.name?.toLowerCase().includes(q));
    }
    if (activeTab === "departments") {
      return departments.filter(
        (d) => !q || d.name?.toLowerCase().includes(q) || d.code?.toLowerCase().includes(q)
      );
    }
    if (activeTab === "classes") {
      return classSections.filter(
        (c) =>
          !q ||
          c.name?.toLowerCase().includes(q) ||
          c.degree?.toLowerCase().includes(q)
      );
    }
    if (activeTab === "subjects") {
      return subjects.filter(
        (s) =>
          !q ||
          s.name?.toLowerCase().includes(q) ||
          s.code?.toLowerCase().includes(q)
      );
    }
    if (activeTab === "slots") {
      return periodSlots.filter(
        (p) =>
          !q ||
          p.name?.toLowerCase().includes(q) ||
          String(p.periodNumber).includes(q)
      );
    }
    if (activeTab === "assignments") {
      return assignments.filter(
        (a) =>
          !q ||
          a.teacherId?.name?.toLowerCase().includes(q) ||
          a.classSectionId?.name?.toLowerCase().includes(q) ||
          a.subjectId?.name?.toLowerCase().includes(q)
      );
    }
    return [];
  }, [
    activeTab,
    searchQuery,
    sessions,
    departments,
    classSections,
    subjects,
    periodSlots,
    assignments,
  ]);

  const activeMeta = TAB_META.find((t) => t.key === activeTab) || TAB_META[0];
  const tabCounts = {
    sessions: sessions.length,
    departments: departments.length,
    classes: classSections.length,
    subjects: subjects.length,
    slots: periodSlots.length,
    assignments: assignments.length,
  };
  const ActiveIcon = activeMeta.icon;

  const renderActions = (onEdit, onDelete, extra = null) => (
    <div className="academic-row-actions">
      {extra}
      <button type="button" className="ui-btn ui-btn-ghost ui-btn-sm" onClick={onEdit}>
        <Pencil size={14} />
        Edit
      </button>
      <button type="button" className="ui-btn ui-btn-danger-outline ui-btn-sm" onClick={onDelete}>
        <Power size={14} />
        Deactivate
      </button>
    </div>
  );

  const renderTable = () => {
    if (activeTab === "sessions") {
      return (
        <table className="ui-table">
          <thead>
            <tr>
              <th>Session</th>
              <th>Start date</th>
              <th>End date</th>
              <th>Current</th>
              <th>Status</th>
              <th className="academic-actions-col">Actions</th>
            </tr>
          </thead>
          <tbody>
            {filteredData.map((s) => (
              <tr key={s._id}>
                <td className="ui-cell-primary">{s.name}</td>
                <td>{formatDate(s.startDate)}</td>
                <td>{formatDate(s.endDate)}</td>
                <td>
                  {s.isCurrent ? (
                    <span className="ui-badge ui-badge-primary">
                      <Star size={12} />
                      Current
                    </span>
                  ) : (
                    <span className="ui-muted">-</span>
                  )}
                </td>
                <td><StatusBadge status={s.status} /></td>
                <td className="academic-actions-col">
                  {renderActions(
                    () => handleOpenEdit(s),
                    () => handleDelete(s._id, s.name, "sessions"),
                    !s.isCurrent && (
                      <button
                        type="button"
                        className="ui-btn ui-btn-secondary ui-btn-sm"
                        onClick={() => handleActivateSession(s._id, s.name)}
                        title="Set as the current academic session"
                      >
                        <Star size={14} />
                        Make current
                      </button>
                    )
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      );
    }

    if (activeTab === "departments") {
      return (
        <table className="ui-table">
          <thead>
            <tr>
              <th>Code</th>
              <th>Department</th>
              <th>Status</th>
              <th className="academic-actions-col">Actions</th>
            </tr>
          </thead>
          <tbody>
            {filteredData.map((d) => (
              <tr key={d._id}>
                <td><span className="ui-mono">{d.code}</span></td>
                <td className="ui-cell-primary">{d.name}</td>
                <td><StatusBadge status={d.status} /></td>
                <td className="academic-actions-col">
                  {renderActions(
                    () => handleOpenEdit(d),
                    () => handleDelete(d._id, d.name, "departments")
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      );
    }

    if (activeTab === "classes") {
      return (
        <table className="ui-table">
          <thead>
            <tr>
              <th>Class</th>
              <th>Department</th>
              <th>Session</th>
              <th>Degree</th>
              <th>Semester / Section</th>
              <th className="num">Capacity</th>
              <th>Status</th>
              <th className="academic-actions-col">Actions</th>
            </tr>
          </thead>
          <tbody>
            {filteredData.map((c) => (
              <tr key={c._id}>
                <td className="ui-cell-primary">{c.name}</td>
                <td>
                  {c.departmentId?.code ? (
                    <span className="ui-mono">{c.departmentId.code}</span>
                  ) : (
                    "-"
                  )}
                </td>
                <td>{c.academicSessionId?.name || "-"}</td>
                <td>
                  {c.degree}
                  <div className="ui-cell-sub">Year {c.year}</div>
                </td>
                <td>Sem {c.semester} · Sec {c.section}</td>
                <td className="num">{c.capacity || 60}</td>
                <td><StatusBadge status={c.status} /></td>
                <td className="academic-actions-col">
                  {renderActions(
                    () => handleOpenEdit(c),
                    () => handleDelete(c._id, c.name, "classes")
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      );
    }

    if (activeTab === "subjects") {
      return (
        <table className="ui-table">
          <thead>
            <tr>
              <th>Code</th>
              <th>Subject</th>
              <th>Department</th>
              <th>Type</th>
              <th className="num">Credits</th>
              <th className="num">Lectures / wk</th>
              <th>Semester</th>
              <th>Status</th>
              <th className="academic-actions-col">Actions</th>
            </tr>
          </thead>
          <tbody>
            {filteredData.map((sub) => (
              <tr key={sub._id}>
                <td><span className="ui-mono">{sub.code}</span></td>
                <td className="ui-cell-primary">{sub.name}</td>
                <td>
                  {sub.departmentId?.code ? (
                    <span className="ui-mono">{sub.departmentId.code}</span>
                  ) : (
                    "-"
                  )}
                </td>
                <td>
                  <span className={`ui-badge ${sub.type === "Theory" ? "" : "ui-badge-info"}`}>
                    {sub.type}
                  </span>
                </td>
                <td className="num">{sub.credits}</td>
                <td className="num">{sub.weeklyLectures}</td>
                <td>Sem {sub.semester}</td>
                <td><StatusBadge status={sub.status} /></td>
                <td className="academic-actions-col">
                  {renderActions(
                    () => handleOpenEdit(sub),
                    () => handleDelete(sub._id, sub.name, "subjects")
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      );
    }

    if (activeTab === "slots") {
      return (
        <table className="ui-table">
          <thead>
            <tr>
              <th>Period</th>
              <th>Name</th>
              <th>Time</th>
              <th>Type</th>
              <th>Status</th>
              <th className="academic-actions-col">Actions</th>
            </tr>
          </thead>
          <tbody>
            {filteredData.map((slot) => (
              <tr key={slot._id}>
                <td className="ui-cell-primary">Period {slot.periodNumber}</td>
                <td>{slot.name}</td>
                <td>
                  <span className="ui-mono">
                    {slot.startTime} – {slot.endTime}
                  </span>
                </td>
                <td>
                  {slot.isBreak ? (
                    <span className="ui-badge ui-badge-warning">Break</span>
                  ) : (
                    <span className="ui-badge">Lecture</span>
                  )}
                </td>
                <td><StatusBadge status={slot.status} /></td>
                <td className="academic-actions-col">
                  {renderActions(
                    () => handleOpenEdit(slot),
                    () => handleDelete(slot._id, slot.name, "period-slots")
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      );
    }

    return (
      <table className="ui-table">
        <thead>
          <tr>
            <th>Teacher</th>
            <th>Class section</th>
            <th>Subject</th>
            <th>Session</th>
            <th>Role</th>
            <th>Status</th>
            <th className="academic-actions-col">Actions</th>
          </tr>
        </thead>
        <tbody>
          {filteredData.map((a) => (
            <tr key={a._id}>
              <td>
                <div className="ui-cell-primary">{a.teacherId?.name || "Teacher"}</div>
                {a.teacherId?.email && <div className="ui-cell-sub">{a.teacherId.email}</div>}
              </td>
              <td>{a.classSectionId?.name || "-"}</td>
              <td>
                <div className="ui-cell-primary">{a.subjectId?.name || "-"}</div>
                {a.subjectId?.code && (
                  <div className="ui-cell-sub ui-mono">{a.subjectId.code}</div>
                )}
              </td>
              <td>{a.academicSessionId?.name || "-"}</td>
              <td>
                {a.isPrimary ? (
                  <span className="ui-badge ui-badge-primary">Primary</span>
                ) : (
                  <span className="ui-badge">Secondary</span>
                )}
              </td>
              <td><StatusBadge status={a.status} /></td>
              <td className="academic-actions-col">
                {renderActions(
                  () => handleOpenEdit(a),
                  () => handleDelete(a._id, "Assignment", "teacher-assignments")
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    );
  };

  const requiredMark = <span className="academic-required">*</span>;

  return (
    <div className="academic-page">
      {/* Header */}
      <div className="ui-page-header">
        <div>
          <h1>Academic Setup</h1>
          <p>Manage sessions, departments, classes, subjects, period slots and teacher assignments.</p>
        </div>
        <div className="ui-page-actions">
          <button type="button" className="ui-btn ui-btn-primary" onClick={handleOpenAdd}>
            <Plus size={16} />
            Add {activeMeta.singular}
          </button>
        </div>
      </div>

      {/* Alerts */}
      {successMessage && (
        <div className="ui-alert ui-alert-success" role="status">
          <CheckCircle2 size={16} />
          <div className="ui-alert-body">{successMessage}</div>
          <button
            type="button"
            className="ui-alert-close"
            onClick={() => setSuccessMessage(null)}
            aria-label="Dismiss"
          >
            <X size={16} />
          </button>
        </div>
      )}

      {errorMessage && !showModal && (
        <div className="ui-alert ui-alert-danger" role="alert">
          <AlertCircle size={16} />
          <div className="ui-alert-body">{errorMessage}</div>
          <button
            type="button"
            className="ui-alert-close"
            onClick={() => setErrorMessage(null)}
            aria-label="Dismiss"
          >
            <X size={16} />
          </button>
        </div>
      )}

      {/* Tabs */}
      <div className="ui-tabs" role="tablist">
        {TAB_META.map((tab) => {
          const Icon = tab.icon;
          const isActive = activeTab === tab.key;
          return (
            <button
              key={tab.key}
              type="button"
              role="tab"
              aria-selected={isActive}
              className={`ui-tab ${isActive ? "active" : ""}`}
              onClick={() => { setActiveTab(tab.key); setSearchQuery(""); }}
            >
              <Icon size={16} />
              {tab.label}
              <span className={`ui-badge ${isActive ? "ui-badge-primary" : ""}`}>
                {tabCounts[tab.key]}
              </span>
            </button>
          );
        })}
      </div>

      {/* Content */}
      <div className="ui-card">
        <div className="ui-card-header academic-card-header">
          <div>
            <h2>{activeMeta.label}</h2>
            <p>
              Showing {filteredData.length} {filteredData.length === 1 ? "record" : "records"}
            </p>
          </div>
          <div className="ui-search academic-search">
            <Search size={16} />
            <input
              type="text"
              className="ui-input"
              placeholder={`Search ${activeMeta.label.toLowerCase()}`}
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              aria-label="Search records"
            />
          </div>
        </div>

        {loading ? (
          <div className="ui-loading">
            <span className="ui-spinner" />
            Loading academic data
          </div>
        ) : filteredData.length === 0 ? (
          <div className="ui-empty">
            <div className="ui-empty-icon">
              <ActiveIcon size={20} />
            </div>
            <h3>
              {searchQuery.trim() ? "No matching records" : `No ${activeMeta.label.toLowerCase()} yet`}
            </h3>
            <p>
              {searchQuery.trim()
                ? "Try a different search term."
                : `Add your first ${activeMeta.singular.toLowerCase()} to get started.`}
            </p>
          </div>
        ) : (
          <div className="ui-table-wrap">{renderTable()}</div>
        )}
      </div>

      {/* Add / Edit modal */}
      {showModal && (
        <div className="ui-modal-backdrop" onClick={() => setShowModal(false)}>
          <div
            className="ui-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="academic-modal-title"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="ui-modal-header">
              <div>
                <h3 id="academic-modal-title">
                  {modalMode === "add" ? "Add" : "Edit"} {activeMeta.singular.toLowerCase()}
                </h3>
                <p>{activeMeta.description}</p>
              </div>
              <button
                type="button"
                className="ui-btn ui-btn-ghost ui-btn-icon"
                onClick={() => setShowModal(false)}
                aria-label="Close"
              >
                <X size={18} />
              </button>
            </div>

            <form onSubmit={handleModalSubmit} className="academic-modal-form">
              <div className="ui-modal-body">
                {errorMessage && (
                  <div className="ui-alert ui-alert-danger" role="alert">
                    <AlertCircle size={16} />
                    <div className="ui-alert-body">{errorMessage}</div>
                  </div>
                )}

                {/* Session form */}
                {activeTab === "sessions" && (
                  <div className="ui-form-grid">
                    <div className="ui-field academic-span-full">
                      <label className="ui-label" htmlFor="ac-session-name">Session name {requiredMark}</label>
                      <input
                        id="ac-session-name"
                        className="ui-input"
                        type="text"
                        placeholder="e.g. 2026-2027"
                        value={sessionForm.name}
                        onChange={(e) => setSessionForm({ ...sessionForm, name: e.target.value })}
                        required
                      />
                    </div>
                    <div className="ui-field">
                      <label className="ui-label" htmlFor="ac-session-start">Start date {requiredMark}</label>
                      <input
                        id="ac-session-start"
                        className="ui-input"
                        type="date"
                        value={sessionForm.startDate}
                        onChange={(e) => setSessionForm({ ...sessionForm, startDate: e.target.value })}
                        required
                      />
                    </div>
                    <div className="ui-field">
                      <label className="ui-label" htmlFor="ac-session-end">End date {requiredMark}</label>
                      <input
                        id="ac-session-end"
                        className="ui-input"
                        type="date"
                        value={sessionForm.endDate}
                        onChange={(e) => setSessionForm({ ...sessionForm, endDate: e.target.value })}
                        required
                      />
                    </div>
                    <div className="ui-field">
                      <label className="ui-label" htmlFor="ac-session-status">Status</label>
                      <select
                        id="ac-session-status"
                        className="ui-select"
                        value={sessionForm.status}
                        onChange={(e) => setSessionForm({ ...sessionForm, status: e.target.value })}
                      >
                        <option value="Active">Active</option>
                        <option value="Upcoming">Upcoming</option>
                        <option value="Archived">Archived</option>
                      </select>
                    </div>
                    <div className="ui-field academic-span-full">
                      <label className="ui-checkbox">
                        <input
                          type="checkbox"
                          checked={sessionForm.isCurrent}
                          onChange={(e) => setSessionForm({ ...sessionForm, isCurrent: e.target.checked })}
                        />
                        Set as current session
                      </label>
                      <span className="ui-help">The current session is used as the default across the app.</span>
                    </div>
                  </div>
                )}

                {/* Department form */}
                {activeTab === "departments" && (
                  <div className="ui-form-grid">
                    <div className="ui-field">
                      <label className="ui-label" htmlFor="ac-dept-code">Code {requiredMark}</label>
                      <input
                        id="ac-dept-code"
                        className="ui-input"
                        type="text"
                        placeholder="e.g. CSE"
                        value={deptForm.code}
                        onChange={(e) => setDeptForm({ ...deptForm, code: e.target.value.toUpperCase() })}
                        required
                      />
                      <span className="ui-help">Short unique code, stored in uppercase.</span>
                    </div>
                    <div className="ui-field">
                      <label className="ui-label" htmlFor="ac-dept-status">Status</label>
                      <select
                        id="ac-dept-status"
                        className="ui-select"
                        value={deptForm.status}
                        onChange={(e) => setDeptForm({ ...deptForm, status: e.target.value })}
                      >
                        <option value="Active">Active</option>
                        <option value="Archived">Archived</option>
                      </select>
                    </div>
                    <div className="ui-field academic-span-full">
                      <label className="ui-label" htmlFor="ac-dept-name">Department name {requiredMark}</label>
                      <input
                        id="ac-dept-name"
                        className="ui-input"
                        type="text"
                        placeholder="e.g. Computer Science & Engineering"
                        value={deptForm.name}
                        onChange={(e) => setDeptForm({ ...deptForm, name: e.target.value })}
                        required
                      />
                    </div>
                  </div>
                )}

                {/* Class section form */}
                {activeTab === "classes" && (
                  <div className="ui-form-grid">
                    <div className="ui-field">
                      <label className="ui-label" htmlFor="ac-class-session">Academic session {requiredMark}</label>
                      <select
                        id="ac-class-session"
                        className="ui-select"
                        value={classForm.academicSessionId}
                        onChange={(e) => setClassForm({ ...classForm, academicSessionId: e.target.value })}
                        required
                      >
                        <option value="">Select session</option>
                        {sessions.map((s) => (
                          <option key={s._id} value={s._id}>{s.name}</option>
                        ))}
                      </select>
                    </div>
                    <div className="ui-field">
                      <label className="ui-label" htmlFor="ac-class-dept">Department {requiredMark}</label>
                      <select
                        id="ac-class-dept"
                        className="ui-select"
                        value={classForm.departmentId}
                        onChange={(e) => setClassForm({ ...classForm, departmentId: e.target.value })}
                        required
                      >
                        <option value="">Select department</option>
                        {departments.map((d) => (
                          <option key={d._id} value={d._id}>{d.name} ({d.code})</option>
                        ))}
                      </select>
                    </div>
                    <div className="ui-field">
                      <label className="ui-label" htmlFor="ac-class-degree">Degree / program {requiredMark}</label>
                      <input
                        id="ac-class-degree"
                        className="ui-input"
                        type="text"
                        placeholder="e.g. B.Tech"
                        value={classForm.degree}
                        onChange={(e) => setClassForm({ ...classForm, degree: e.target.value })}
                        required
                      />
                    </div>
                    <div className="ui-field">
                      <label className="ui-label" htmlFor="ac-class-sem">Semester {requiredMark}</label>
                      <input
                        id="ac-class-sem"
                        className="ui-input"
                        type="number"
                        min="1"
                        max="12"
                        value={classForm.semester}
                        onChange={(e) => setClassForm({ ...classForm, semester: Number(e.target.value) })}
                        required
                      />
                      <span className="ui-help">1 to 12.</span>
                    </div>
                    <div className="ui-field">
                      <label className="ui-label" htmlFor="ac-class-section">Section {requiredMark}</label>
                      <input
                        id="ac-class-section"
                        className="ui-input"
                        type="text"
                        placeholder="e.g. A"
                        value={classForm.section}
                        onChange={(e) => setClassForm({ ...classForm, section: e.target.value.toUpperCase() })}
                        required
                      />
                    </div>
                    <div className="ui-field">
                      <label className="ui-label" htmlFor="ac-class-capacity">Capacity</label>
                      <input
                        id="ac-class-capacity"
                        className="ui-input"
                        type="number"
                        min="1"
                        value={classForm.capacity}
                        onChange={(e) => setClassForm({ ...classForm, capacity: Number(e.target.value) })}
                      />
                    </div>
                    <div className="ui-field academic-span-full">
                      <label className="ui-label" htmlFor="ac-class-name">Class name</label>
                      <input
                        id="ac-class-name"
                        className="ui-input"
                        type="text"
                        placeholder="e.g. B.Tech CSE - Sec A"
                        value={classForm.name}
                        onChange={(e) => setClassForm({ ...classForm, name: e.target.value })}
                      />
                      <span className="ui-help">Optional. Leave blank to generate it automatically.</span>
                    </div>
                  </div>
                )}

                {/* Subject form */}
                {activeTab === "subjects" && (
                  <div className="ui-form-grid">
                    <div className="ui-field">
                      <label className="ui-label" htmlFor="ac-sub-code">Subject code {requiredMark}</label>
                      <input
                        id="ac-sub-code"
                        className="ui-input"
                        type="text"
                        placeholder="e.g. CS101"
                        value={subjectForm.code}
                        onChange={(e) => setSubjectForm({ ...subjectForm, code: e.target.value.toUpperCase() })}
                        required
                      />
                    </div>
                    <div className="ui-field">
                      <label className="ui-label" htmlFor="ac-sub-type">Type {requiredMark}</label>
                      <select
                        id="ac-sub-type"
                        className="ui-select"
                        value={subjectForm.type}
                        onChange={(e) => setSubjectForm({ ...subjectForm, type: e.target.value })}
                      >
                        <option value="Theory">Theory</option>
                        <option value="Practical">Practical</option>
                        <option value="Lab">Lab</option>
                      </select>
                    </div>
                    <div className="ui-field academic-span-full">
                      <label className="ui-label" htmlFor="ac-sub-name">Subject name {requiredMark}</label>
                      <input
                        id="ac-sub-name"
                        className="ui-input"
                        type="text"
                        placeholder="e.g. Programming in C"
                        value={subjectForm.name}
                        onChange={(e) => setSubjectForm({ ...subjectForm, name: e.target.value })}
                        required
                      />
                    </div>
                    <div className="ui-field">
                      <label className="ui-label" htmlFor="ac-sub-session">Academic session {requiredMark}</label>
                      <select
                        id="ac-sub-session"
                        className="ui-select"
                        value={subjectForm.academicSessionId}
                        onChange={(e) => setSubjectForm({ ...subjectForm, academicSessionId: e.target.value })}
                        required
                      >
                        <option value="">Select session</option>
                        {sessions.map((s) => (
                          <option key={s._id} value={s._id}>{s.name}</option>
                        ))}
                      </select>
                    </div>
                    <div className="ui-field">
                      <label className="ui-label" htmlFor="ac-sub-dept">Department {requiredMark}</label>
                      <select
                        id="ac-sub-dept"
                        className="ui-select"
                        value={subjectForm.departmentId}
                        onChange={(e) => setSubjectForm({ ...subjectForm, departmentId: e.target.value })}
                        required
                      >
                        <option value="">Select department</option>
                        {departments.map((d) => (
                          <option key={d._id} value={d._id}>{d.name} ({d.code})</option>
                        ))}
                      </select>
                    </div>
                    <div className="ui-field">
                      <label className="ui-label" htmlFor="ac-sub-sem">Semester</label>
                      <input
                        id="ac-sub-sem"
                        className="ui-input"
                        type="number"
                        min="1"
                        max="12"
                        value={subjectForm.semester}
                        onChange={(e) => setSubjectForm({ ...subjectForm, semester: Number(e.target.value) })}
                      />
                    </div>
                    <div className="ui-field">
                      <label className="ui-label" htmlFor="ac-sub-credits">Credits</label>
                      <input
                        id="ac-sub-credits"
                        className="ui-input"
                        type="number"
                        min="1"
                        max="10"
                        value={subjectForm.credits}
                        onChange={(e) => setSubjectForm({ ...subjectForm, credits: Number(e.target.value) })}
                      />
                    </div>
                  </div>
                )}

                {/* Period slot form */}
                {activeTab === "slots" && (
                  <div className="ui-form-grid">
                    <div className="ui-field">
                      <label className="ui-label" htmlFor="ac-slot-num">Period number {requiredMark}</label>
                      <input
                        id="ac-slot-num"
                        className="ui-input"
                        type="number"
                        min="1"
                        max="12"
                        value={slotForm.periodNumber}
                        onChange={(e) => setSlotForm({ ...slotForm, periodNumber: Number(e.target.value) })}
                        required
                      />
                      <span className="ui-help">1 to 12.</span>
                    </div>
                    <div className="ui-field">
                      <label className="ui-label" htmlFor="ac-slot-name">Name {requiredMark}</label>
                      <input
                        id="ac-slot-name"
                        className="ui-input"
                        type="text"
                        placeholder="e.g. Period 1"
                        value={slotForm.name}
                        onChange={(e) => setSlotForm({ ...slotForm, name: e.target.value })}
                        required
                      />
                    </div>
                    <div className="ui-field">
                      <label className="ui-label" htmlFor="ac-slot-start">Start time {requiredMark}</label>
                      <input
                        id="ac-slot-start"
                        className="ui-input"
                        type="text"
                        placeholder="09:00"
                        value={slotForm.startTime}
                        onChange={(e) => setSlotForm({ ...slotForm, startTime: e.target.value })}
                        required
                      />
                      <span className="ui-help">24-hour format, HH:mm.</span>
                    </div>
                    <div className="ui-field">
                      <label className="ui-label" htmlFor="ac-slot-end">End time {requiredMark}</label>
                      <input
                        id="ac-slot-end"
                        className="ui-input"
                        type="text"
                        placeholder="10:00"
                        value={slotForm.endTime}
                        onChange={(e) => setSlotForm({ ...slotForm, endTime: e.target.value })}
                        required
                      />
                      <span className="ui-help">24-hour format, HH:mm.</span>
                    </div>
                    <div className="ui-field academic-span-full">
                      <label className="ui-checkbox">
                        <input
                          type="checkbox"
                          checked={slotForm.isBreak}
                          onChange={(e) => setSlotForm({ ...slotForm, isBreak: e.target.checked })}
                        />
                        Break slot
                      </label>
                      <span className="ui-help">Break slots are not used for lectures.</span>
                    </div>
                  </div>
                )}

                {/* Teacher assignment form */}
                {activeTab === "assignments" && (
                  <div className="ui-form-grid">
                    <div className="ui-field">
                      <label className="ui-label" htmlFor="ac-asg-session">Academic session {requiredMark}</label>
                      <select
                        id="ac-asg-session"
                        className="ui-select"
                        value={assignmentForm.academicSessionId}
                        onChange={(e) => setAssignmentForm({ ...assignmentForm, academicSessionId: e.target.value })}
                        required
                      >
                        <option value="">Select session</option>
                        {sessions.map((s) => (
                          <option key={s._id} value={s._id}>{s.name}</option>
                        ))}
                      </select>
                    </div>
                    <div className="ui-field">
                      <label className="ui-label" htmlFor="ac-asg-class">Class section {requiredMark}</label>
                      <select
                        id="ac-asg-class"
                        className="ui-select"
                        value={assignmentForm.classSectionId}
                        onChange={(e) => setAssignmentForm({ ...assignmentForm, classSectionId: e.target.value })}
                        required
                      >
                        <option value="">Select class</option>
                        {classSections.map((c) => (
                          <option key={c._id} value={c._id}>{c.name}</option>
                        ))}
                      </select>
                    </div>
                    <div className="ui-field">
                      <label className="ui-label" htmlFor="ac-asg-subject">Subject {requiredMark}</label>
                      <select
                        id="ac-asg-subject"
                        className="ui-select"
                        value={assignmentForm.subjectId}
                        onChange={(e) => setAssignmentForm({ ...assignmentForm, subjectId: e.target.value })}
                        required
                      >
                        <option value="">Select subject</option>
                        {availableAssignmentSubjects.map((sub) => (
                          <option key={sub._id} value={sub._id}>{sub.code} - {sub.name}</option>
                        ))}
                      </select>
                      <span className="ui-help">Filtered by the selected class's department and semester.</span>
                    </div>
                    <div className="ui-field">
                      <label className="ui-label" htmlFor="ac-asg-teacher">Teacher {requiredMark}</label>
                      <select
                        id="ac-asg-teacher"
                        className="ui-select"
                        value={assignmentForm.teacherId}
                        onChange={(e) => setAssignmentForm({ ...assignmentForm, teacherId: e.target.value })}
                        required
                      >
                        <option value="">Select teacher</option>
                        {teachers.map((t) => (
                          <option key={t._id} value={t._id}>{t.name} ({t.email})</option>
                        ))}
                      </select>
                    </div>
                    <div className="ui-field academic-span-full">
                      <label className="ui-checkbox">
                        <input
                          type="checkbox"
                          checked={assignmentForm.isPrimary}
                          onChange={(e) => setAssignmentForm({ ...assignmentForm, isPrimary: e.target.checked })}
                        />
                        Primary teacher
                      </label>
                    </div>
                  </div>
                )}
              </div>

              <div className="ui-modal-footer">
                <button type="button" className="ui-btn ui-btn-secondary" onClick={() => setShowModal(false)}>
                  Cancel
                </button>
                <button type="submit" className="ui-btn ui-btn-primary">
                  {modalMode === "add" ? `Create ${activeMeta.singular.toLowerCase()}` : "Save changes"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}

export default Academic;
