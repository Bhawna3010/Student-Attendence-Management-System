import { useState, useEffect, useMemo, useCallback } from "react";
import { Link, useNavigate } from "react-router-dom";
import { getAuthHeaders, API_BASE_URL } from "../../utils/api";
import "./Academic.css";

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

  return (
    <div className="academic-page">
      {/* Top Navigation */}
      <Link to="/dashboard" className="academic-back-btn">
        ← Back to Dashboard
      </Link>

      {/* Header */}
      <div className="academic-header">
        <div>
          <h1>Institutional Academic Master Management</h1>
          <p>Configure academic sessions, departments, class sections, subjects, slots, and faculty allocations</p>
        </div>

        <button className="primary-add-btn" onClick={handleOpenAdd}>
          + Add New {activeTab === "sessions" ? "Session" : activeTab === "departments" ? "Department" : activeTab === "classes" ? "Class Section" : activeTab === "subjects" ? "Subject" : activeTab === "slots" ? "Period Slot" : "Teacher Assignment"}
        </button>
      </div>

      {/* Alert Banners */}
      {successMessage && (
        <div className="academic-banner success">
          <span>✅ {successMessage}</span>
          <button className="close-banner-btn" onClick={() => setSuccessMessage(null)}>✕</button>
        </div>
      )}

      {errorMessage && (
        <div className="academic-banner error">
          <span>⚠️ {errorMessage}</span>
          <button className="close-banner-btn" onClick={() => setErrorMessage(null)}>✕</button>
        </div>
      )}

      {/* Tabs Bar */}
      <div className="academic-tabs">
        <button
          className={`tab-btn ${activeTab === "sessions" ? "active" : ""}`}
          onClick={() => { setActiveTab("sessions"); setSearchQuery(""); }}
        >
          📅 Academic Sessions <span className="tab-count-badge">{sessions.length}</span>
        </button>
        <button
          className={`tab-btn ${activeTab === "departments" ? "active" : ""}`}
          onClick={() => { setActiveTab("departments"); setSearchQuery(""); }}
        >
          🏢 Departments <span className="tab-count-badge">{departments.length}</span>
        </button>
        <button
          className={`tab-btn ${activeTab === "classes" ? "active" : ""}`}
          onClick={() => { setActiveTab("classes"); setSearchQuery(""); }}
        >
          🏫 Class Sections <span className="tab-count-badge">{classSections.length}</span>
        </button>
        <button
          className={`tab-btn ${activeTab === "subjects" ? "active" : ""}`}
          onClick={() => { setActiveTab("subjects"); setSearchQuery(""); }}
        >
          📚 Subjects <span className="tab-count-badge">{subjects.length}</span>
        </button>
        <button
          className={`tab-btn ${activeTab === "slots" ? "active" : ""}`}
          onClick={() => { setActiveTab("slots"); setSearchQuery(""); }}
        >
          ⏰ Period Slots <span className="tab-count-badge">{periodSlots.length}</span>
        </button>
        <button
          className={`tab-btn ${activeTab === "assignments" ? "active" : ""}`}
          onClick={() => { setActiveTab("assignments"); setSearchQuery(""); }}
        >
          👨‍🏫 Teacher Allocations <span className="tab-count-badge">{assignments.length}</span>
        </button>
      </div>

      {/* Content Card */}
      <div className="academic-content-card">
        {/* Control Bar */}
        <div className="academic-control-bar">
          <div className="tab-title-group">
            <h2>
              {activeTab === "sessions" && "Academic Sessions & Calendar Terms"}
              {activeTab === "departments" && "Academic Departments & Faculties"}
              {activeTab === "classes" && "Class Sections & Cohorts"}
              {activeTab === "subjects" && "Curriculum Subjects & Course Offerings"}
              {activeTab === "slots" && "Institutional Timetable Period Slots"}
              {activeTab === "assignments" && "Faculty Class & Subject Allocations"}
            </h2>
            <p>Showing {filteredData.length} records</p>
          </div>

          <input
            type="text"
            className="search-box"
            placeholder="🔍 Search in this tab..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
          />
        </div>

        {/* Table View */}
        <div className="table-responsive">
          {loading ? (
            <p className="empty-cell">⏳ Loading master data from server...</p>
          ) : (
            <table>
              {/* TAB 1: SESSIONS */}
              {activeTab === "sessions" && (
                <>
                  <thead>
                    <tr>
                      <th>Session Name</th>
                      <th>Start Date</th>
                      <th>End Date</th>
                      <th>Current Flag</th>
                      <th>Status</th>
                      <th>Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredData.length > 0 ? (
                      filteredData.map((s) => (
                        <tr key={s._id}>
                          <td><strong>{s.name}</strong></td>
                          <td>{formatDate(s.startDate)}</td>
                          <td>{formatDate(s.endDate)}</td>
                          <td>
                            {s.isCurrent ? (
                              <span className="badge badge-current">⭐ Current</span>
                            ) : (
                              <span className="badge badge-inactive">Regular</span>
                            )}
                          </td>
                          <td>
                            <span className={`badge ${s.status === "Active" ? "badge-active" : "badge-archived"}`}>
                              {s.status}
                            </span>
                          </td>
                          <td>
                            <div className="action-cell">
                              {!s.isCurrent && (
                                <button
                                  className="action-btn activate"
                                  onClick={() => handleActivateSession(s._id, s.name)}
                                  title="Set as Current Active Session"
                                >
                                  Make Current
                                </button>
                              )}
                              <button className="action-btn edit" onClick={() => handleOpenEdit(s)}>
                                ✏️ Edit
                              </button>
                              <button
                                className="action-btn delete"
                                onClick={() => handleDelete(s._id, s.name, "sessions")}
                              >
                                Deactivate
                              </button>
                            </div>
                          </td>
                        </tr>
                      ))
                    ) : (
                      <tr><td colSpan="6" className="empty-cell">No academic sessions found.</td></tr>
                    )}
                  </tbody>
                </>
              )}

              {/* TAB 2: DEPARTMENTS */}
              {activeTab === "departments" && (
                <>
                  <thead>
                    <tr>
                      <th>Code</th>
                      <th>Department Name</th>
                      <th>Status</th>
                      <th>Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredData.length > 0 ? (
                      filteredData.map((d) => (
                        <tr key={d._id}>
                          <td><code>{d.code}</code></td>
                          <td><strong>{d.name}</strong></td>
                          <td>
                            <span className={`badge ${d.status === "Active" ? "badge-active" : "badge-archived"}`}>
                              {d.status}
                            </span>
                          </td>
                          <td>
                            <div className="action-cell">
                              <button className="action-btn edit" onClick={() => handleOpenEdit(d)}>
                                ✏️ Edit
                              </button>
                              <button
                                className="action-btn delete"
                                onClick={() => handleDelete(d._id, d.name, "departments")}
                              >
                                Deactivate
                              </button>
                            </div>
                          </td>
                        </tr>
                      ))
                    ) : (
                      <tr><td colSpan="4" className="empty-cell">No departments found.</td></tr>
                    )}
                  </tbody>
                </>
              )}

              {/* TAB 3: CLASSES */}
              {activeTab === "classes" && (
                <>
                  <thead>
                    <tr>
                      <th>Class Name</th>
                      <th>Department</th>
                      <th>Academic Session</th>
                      <th>Degree & Year</th>
                      <th>Sem / Sec</th>
                      <th>Capacity</th>
                      <th>Status</th>
                      <th>Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredData.length > 0 ? (
                      filteredData.map((c) => (
                        <tr key={c._id}>
                          <td><strong>{c.name}</strong></td>
                          <td>{c.departmentId?.code || "-"}</td>
                          <td>{c.academicSessionId?.name || "-"}</td>
                          <td>{c.degree} (Yr {c.year})</td>
                          <td>Sem {c.semester} - Sec {c.section}</td>
                          <td>{c.capacity || 60}</td>
                          <td>
                            <span className={`badge ${c.status === "Active" ? "badge-active" : "badge-archived"}`}>
                              {c.status}
                            </span>
                          </td>
                          <td>
                            <div className="action-cell">
                              <button className="action-btn edit" onClick={() => handleOpenEdit(c)}>
                                ✏️ Edit
                              </button>
                              <button
                                className="action-btn delete"
                                onClick={() => handleDelete(c._id, c.name, "classes")}
                              >
                                Deactivate
                              </button>
                            </div>
                          </td>
                        </tr>
                      ))
                    ) : (
                      <tr><td colSpan="8" className="empty-cell">No class sections found.</td></tr>
                    )}
                  </tbody>
                </>
              )}

              {/* TAB 4: SUBJECTS */}
              {activeTab === "subjects" && (
                <>
                  <thead>
                    <tr>
                      <th>Code</th>
                      <th>Subject Name</th>
                      <th>Department</th>
                      <th>Type</th>
                      <th>Credits</th>
                      <th>Lectures/Wk</th>
                      <th>Semester</th>
                      <th>Status</th>
                      <th>Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredData.length > 0 ? (
                      filteredData.map((sub) => (
                        <tr key={sub._id}>
                          <td><code>{sub.code}</code></td>
                          <td><strong>{sub.name}</strong></td>
                          <td>{sub.departmentId?.code || "-"}</td>
                          <td>
                            <span className={`badge ${sub.type === "Theory" ? "badge-theory" : "badge-practical"}`}>
                              {sub.type}
                            </span>
                          </td>
                          <td>{sub.credits}</td>
                          <td>{sub.weeklyLectures}</td>
                          <td>Sem {sub.semester}</td>
                          <td>
                            <span className={`badge ${sub.status === "Active" ? "badge-active" : "badge-archived"}`}>
                              {sub.status}
                            </span>
                          </td>
                          <td>
                            <div className="action-cell">
                              <button className="action-btn edit" onClick={() => handleOpenEdit(sub)}>
                                ✏️ Edit
                              </button>
                              <button
                                className="action-btn delete"
                                onClick={() => handleDelete(sub._id, sub.name, "subjects")}
                              >
                                Deactivate
                              </button>
                            </div>
                          </td>
                        </tr>
                      ))
                    ) : (
                      <tr><td colSpan="9" className="empty-cell">No subjects found.</td></tr>
                    )}
                  </tbody>
                </>
              )}

              {/* TAB 5: PERIOD SLOTS */}
              {activeTab === "slots" && (
                <>
                  <thead>
                    <tr>
                      <th>Period #</th>
                      <th>Slot Name</th>
                      <th>Time Window</th>
                      <th>Break?</th>
                      <th>Status</th>
                      <th>Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredData.length > 0 ? (
                      filteredData.map((slot) => (
                        <tr key={slot._id}>
                          <td><strong>Period {slot.periodNumber}</strong></td>
                          <td>{slot.name}</td>
                          <td><code>{slot.startTime} - {slot.endTime}</code></td>
                          <td>
                            {slot.isBreak ? (
                              <span className="badge badge-break">Break</span>
                            ) : (
                              <span className="badge badge-active">Lecture</span>
                            )}
                          </td>
                          <td>
                            <span className={`badge ${slot.status === "Active" ? "badge-active" : "badge-inactive"}`}>
                              {slot.status}
                            </span>
                          </td>
                          <td>
                            <div className="action-cell">
                              <button className="action-btn edit" onClick={() => handleOpenEdit(slot)}>
                                ✏️ Edit
                              </button>
                              <button
                                className="action-btn delete"
                                onClick={() => handleDelete(slot._id, slot.name, "period-slots")}
                              >
                                Deactivate
                              </button>
                            </div>
                          </td>
                        </tr>
                      ))
                    ) : (
                      <tr><td colSpan="6" className="empty-cell">No period slots found.</td></tr>
                    )}
                  </tbody>
                </>
              )}

              {/* TAB 6: TEACHER ASSIGNMENTS */}
              {activeTab === "assignments" && (
                <>
                  <thead>
                    <tr>
                      <th>Teacher</th>
                      <th>Class Section</th>
                      <th>Subject</th>
                      <th>Session</th>
                      <th>Primary</th>
                      <th>Status</th>
                      <th>Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredData.length > 0 ? (
                      filteredData.map((a) => (
                        <tr key={a._id}>
                          <td>
                            <strong>{a.teacherId?.name || "Teacher"}</strong>
                            <br />
                            <small style={{ color: "#64748b" }}>{a.teacherId?.email}</small>
                          </td>
                          <td>{a.classSectionId?.name || "-"}</td>
                          <td>
                            <strong>{a.subjectId?.code}</strong> - {a.subjectId?.name}
                          </td>
                          <td>{a.academicSessionId?.name || "-"}</td>
                          <td>
                            {a.isPrimary ? (
                              <span className="badge badge-primary">Primary</span>
                            ) : (
                              <span className="badge badge-inactive">Secondary</span>
                            )}
                          </td>
                          <td>
                            <span className={`badge ${a.status === "Active" ? "badge-active" : "badge-inactive"}`}>
                              {a.status}
                            </span>
                          </td>
                          <td>
                            <div className="action-cell">
                              <button className="action-btn edit" onClick={() => handleOpenEdit(a)}>
                                ✏️ Edit
                              </button>
                              <button
                                className="action-btn delete"
                                onClick={() => handleDelete(a._id, "Assignment", "teacher-assignments")}
                              >
                                Deactivate
                              </button>
                            </div>
                          </td>
                        </tr>
                      ))
                    ) : (
                      <tr><td colSpan="7" className="empty-cell">No teacher assignments found.</td></tr>
                    )}
                  </tbody>
                </>
              )}
            </table>
          )}
        </div>
      </div>

      {/* DYNAMIC MODAL (For Add / Edit) */}
      {showModal && (
        <div className="academic-modal-backdrop" onClick={() => setShowModal(false)}>
          <div className="academic-modal-card" onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <h3>
                {modalMode === "add" ? "Add New" : "Edit"}{" "}
                {activeTab === "sessions" && "Academic Session"}
                {activeTab === "departments" && "Department"}
                {activeTab === "classes" && "Class Section"}
                {activeTab === "subjects" && "Subject"}
                {activeTab === "slots" && "Period Slot"}
                {activeTab === "assignments" && "Teacher Assignment"}
              </h3>
              <button className="modal-close-btn" onClick={() => setShowModal(false)}>✕</button>
            </div>

            <form onSubmit={handleModalSubmit}>
              <div className="modal-body">
                {/* 1. SESSION FORM */}
                {activeTab === "sessions" && (
                  <div className="modal-form-grid">
                    <div className="modal-form-group full-width">
                      <label>Session Name <span className="required-mark">*</span></label>
                      <input
                        type="text"
                        placeholder="e.g. 2026-2027"
                        value={sessionForm.name}
                        onChange={(e) => setSessionForm({ ...sessionForm, name: e.target.value })}
                        required
                      />
                    </div>
                    <div className="modal-form-group">
                      <label>Start Date <span className="required-mark">*</span></label>
                      <input
                        type="date"
                        value={sessionForm.startDate}
                        onChange={(e) => setSessionForm({ ...sessionForm, startDate: e.target.value })}
                        required
                      />
                    </div>
                    <div className="modal-form-group">
                      <label>End Date <span className="required-mark">*</span></label>
                      <input
                        type="date"
                        value={sessionForm.endDate}
                        onChange={(e) => setSessionForm({ ...sessionForm, endDate: e.target.value })}
                        required
                      />
                    </div>
                    <div className="modal-form-group">
                      <label>Status</label>
                      <select
                        value={sessionForm.status}
                        onChange={(e) => setSessionForm({ ...sessionForm, status: e.target.value })}
                      >
                        <option value="Active">Active</option>
                        <option value="Upcoming">Upcoming</option>
                        <option value="Archived">Archived</option>
                      </select>
                    </div>
                    <div className="modal-form-group">
                      <label className="checkbox-label">
                        <input
                          type="checkbox"
                          checked={sessionForm.isCurrent}
                          onChange={(e) => setSessionForm({ ...sessionForm, isCurrent: e.target.checked })}
                        />
                        Set as Current Session
                      </label>
                    </div>
                  </div>
                )}

                {/* 2. DEPARTMENT FORM */}
                {activeTab === "departments" && (
                  <div className="modal-form-grid">
                    <div className="modal-form-group">
                      <label>Department Code <span className="required-mark">*</span></label>
                      <input
                        type="text"
                        placeholder="e.g. CSE"
                        value={deptForm.code}
                        onChange={(e) => setDeptForm({ ...deptForm, code: e.target.value.toUpperCase() })}
                        required
                      />
                    </div>
                    <div className="modal-form-group">
                      <label>Status</label>
                      <select
                        value={deptForm.status}
                        onChange={(e) => setDeptForm({ ...deptForm, status: e.target.value })}
                      >
                        <option value="Active">Active</option>
                        <option value="Archived">Archived</option>
                      </select>
                    </div>
                    <div className="modal-form-group full-width">
                      <label>Department Name <span className="required-mark">*</span></label>
                      <input
                        type="text"
                        placeholder="e.g. Computer Science & Engineering"
                        value={deptForm.name}
                        onChange={(e) => setDeptForm({ ...deptForm, name: e.target.value })}
                        required
                      />
                    </div>
                  </div>
                )}

                {/* 3. CLASS SECTION FORM */}
                {activeTab === "classes" && (
                  <div className="modal-form-grid">
                    <div className="modal-form-group">
                      <label>Academic Session <span className="required-mark">*</span></label>
                      <select
                        value={classForm.academicSessionId}
                        onChange={(e) => setClassForm({ ...classForm, academicSessionId: e.target.value })}
                        required
                      >
                        <option value="">-- Select Session --</option>
                        {sessions.map((s) => (
                          <option key={s._id} value={s._id}>{s.name}</option>
                        ))}
                      </select>
                    </div>
                    <div className="modal-form-group">
                      <label>Department <span className="required-mark">*</span></label>
                      <select
                        value={classForm.departmentId}
                        onChange={(e) => setClassForm({ ...classForm, departmentId: e.target.value })}
                        required
                      >
                        <option value="">-- Select Department --</option>
                        {departments.map((d) => (
                          <option key={d._id} value={d._id}>{d.name} ({d.code})</option>
                        ))}
                      </select>
                    </div>
                    <div className="modal-form-group">
                      <label>Degree / Program <span className="required-mark">*</span></label>
                      <input
                        type="text"
                        placeholder="e.g. B.Tech"
                        value={classForm.degree}
                        onChange={(e) => setClassForm({ ...classForm, degree: e.target.value })}
                        required
                      />
                    </div>
                    <div className="modal-form-group">
                      <label>Semester (1-12) <span className="required-mark">*</span></label>
                      <input
                        type="number"
                        min="1"
                        max="12"
                        value={classForm.semester}
                        onChange={(e) => setClassForm({ ...classForm, semester: Number(e.target.value) })}
                        required
                      />
                    </div>
                    <div className="modal-form-group">
                      <label>Section (e.g. A, B) <span className="required-mark">*</span></label>
                      <input
                        type="text"
                        value={classForm.section}
                        onChange={(e) => setClassForm({ ...classForm, section: e.target.value.toUpperCase() })}
                        required
                      />
                    </div>
                    <div className="modal-form-group">
                      <label>Capacity</label>
                      <input
                        type="number"
                        min="1"
                        value={classForm.capacity}
                        onChange={(e) => setClassForm({ ...classForm, capacity: Number(e.target.value) })}
                      />
                    </div>
                    <div className="modal-form-group full-width">
                      <label>Class Name (Optional)</label>
                      <input
                        type="text"
                        placeholder="Leave blank to auto-generate (e.g. B.Tech CSE - Sec A)"
                        value={classForm.name}
                        onChange={(e) => setClassForm({ ...classForm, name: e.target.value })}
                      />
                    </div>
                  </div>
                )}

                {/* 4. SUBJECT FORM */}
                {activeTab === "subjects" && (
                  <div className="modal-form-grid">
                    <div className="modal-form-group">
                      <label>Subject Code <span className="required-mark">*</span></label>
                      <input
                        type="text"
                        placeholder="e.g. CS101"
                        value={subjectForm.code}
                        onChange={(e) => setSubjectForm({ ...subjectForm, code: e.target.value.toUpperCase() })}
                        required
                      />
                    </div>
                    <div className="modal-form-group">
                      <label>Type <span className="required-mark">*</span></label>
                      <select
                        value={subjectForm.type}
                        onChange={(e) => setSubjectForm({ ...subjectForm, type: e.target.value })}
                      >
                        <option value="Theory">Theory</option>
                        <option value="Practical">Practical</option>
                        <option value="Lab">Lab</option>
                      </select>
                    </div>
                    <div className="modal-form-group full-width">
                      <label>Subject Name <span className="required-mark">*</span></label>
                      <input
                        type="text"
                        placeholder="e.g. Programming in C"
                        value={subjectForm.name}
                        onChange={(e) => setSubjectForm({ ...subjectForm, name: e.target.value })}
                        required
                      />
                    </div>
                    <div className="modal-form-group">
                      <label>Academic Session <span className="required-mark">*</span></label>
                      <select
                        value={subjectForm.academicSessionId}
                        onChange={(e) => setSubjectForm({ ...subjectForm, academicSessionId: e.target.value })}
                        required
                      >
                        <option value="">-- Select Session --</option>
                        {sessions.map((s) => (
                          <option key={s._id} value={s._id}>{s.name}</option>
                        ))}
                      </select>
                    </div>
                    <div className="modal-form-group">
                      <label>Department <span className="required-mark">*</span></label>
                      <select
                        value={subjectForm.departmentId}
                        onChange={(e) => setSubjectForm({ ...subjectForm, departmentId: e.target.value })}
                        required
                      >
                        <option value="">-- Select Department --</option>
                        {departments.map((d) => (
                          <option key={d._id} value={d._id}>{d.name} ({d.code})</option>
                        ))}
                      </select>
                    </div>
                    <div className="modal-form-group">
                      <label>Semester</label>
                      <input
                        type="number"
                        min="1"
                        max="12"
                        value={subjectForm.semester}
                        onChange={(e) => setSubjectForm({ ...subjectForm, semester: Number(e.target.value) })}
                      />
                    </div>
                    <div className="modal-form-group">
                      <label>Credits</label>
                      <input
                        type="number"
                        min="1"
                        max="10"
                        value={subjectForm.credits}
                        onChange={(e) => setSubjectForm({ ...subjectForm, credits: Number(e.target.value) })}
                      />
                    </div>
                  </div>
                )}

                {/* 5. PERIOD SLOT FORM */}
                {activeTab === "slots" && (
                  <div className="modal-form-grid">
                    <div className="modal-form-group">
                      <label>Period Number (1-12) <span className="required-mark">*</span></label>
                      <input
                        type="number"
                        min="1"
                        max="12"
                        value={slotForm.periodNumber}
                        onChange={(e) => setSlotForm({ ...slotForm, periodNumber: Number(e.target.value) })}
                        required
                      />
                    </div>
                    <div className="modal-form-group">
                      <label>Slot Label / Name <span className="required-mark">*</span></label>
                      <input
                        type="text"
                        placeholder="e.g. Period 1"
                        value={slotForm.name}
                        onChange={(e) => setSlotForm({ ...slotForm, name: e.target.value })}
                        required
                      />
                    </div>
                    <div className="modal-form-group">
                      <label>Start Time (HH:mm) <span className="required-mark">*</span></label>
                      <input
                        type="text"
                        placeholder="09:00"
                        value={slotForm.startTime}
                        onChange={(e) => setSlotForm({ ...slotForm, startTime: e.target.value })}
                        required
                      />
                    </div>
                    <div className="modal-form-group">
                      <label>End Time (HH:mm) <span className="required-mark">*</span></label>
                      <input
                        type="text"
                        placeholder="10:00"
                        value={slotForm.endTime}
                        onChange={(e) => setSlotForm({ ...slotForm, endTime: e.target.value })}
                        required
                      />
                    </div>
                    <div className="modal-form-group full-width">
                      <label className="checkbox-label">
                        <input
                          type="checkbox"
                          checked={slotForm.isBreak}
                          onChange={(e) => setSlotForm({ ...slotForm, isBreak: e.target.checked })}
                        />
                        Break / Recess Slot (Not a teaching lecture)
                      </label>
                    </div>
                  </div>
                )}

                {/* 6. TEACHER ASSIGNMENT FORM */}
                {activeTab === "assignments" && (
                  <div className="modal-form-grid">
                    <div className="modal-form-group">
                      <label>Academic Session <span className="required-mark">*</span></label>
                      <select
                        value={assignmentForm.academicSessionId}
                        onChange={(e) => setAssignmentForm({ ...assignmentForm, academicSessionId: e.target.value })}
                        required
                      >
                        <option value="">-- Select Session --</option>
                        {sessions.map((s) => (
                          <option key={s._id} value={s._id}>{s.name}</option>
                        ))}
                      </select>
                    </div>
                    <div className="modal-form-group">
                      <label>Class Section <span className="required-mark">*</span></label>
                      <select
                        value={assignmentForm.classSectionId}
                        onChange={(e) => setAssignmentForm({ ...assignmentForm, classSectionId: e.target.value })}
                        required
                      >
                        <option value="">-- Select Class --</option>
                        {classSections.map((c) => (
                          <option key={c._id} value={c._id}>{c.name}</option>
                        ))}
                      </select>
                    </div>
                    <div className="modal-form-group">
                      <label>Subject <span className="required-mark">*</span></label>
                      <select
                        value={assignmentForm.subjectId}
                        onChange={(e) => setAssignmentForm({ ...assignmentForm, subjectId: e.target.value })}
                        required
                      >
                        <option value="">-- Select Subject --</option>
                        {availableAssignmentSubjects.map((sub) => (
                          <option key={sub._id} value={sub._id}>{sub.code} - {sub.name}</option>
                        ))}
                      </select>
                    </div>
                    <div className="modal-form-group">
                      <label>Teacher <span className="required-mark">*</span></label>
                      <select
                        value={assignmentForm.teacherId}
                        onChange={(e) => setAssignmentForm({ ...assignmentForm, teacherId: e.target.value })}
                        required
                      >
                        <option value="">-- Select Faculty --</option>
                        {teachers.map((t) => (
                          <option key={t._id} value={t._id}>{t.name} ({t.email})</option>
                        ))}
                      </select>
                    </div>
                    <div className="modal-form-group full-width">
                      <label className="checkbox-label">
                        <input
                          type="checkbox"
                          checked={assignmentForm.isPrimary}
                          onChange={(e) => setAssignmentForm({ ...assignmentForm, isPrimary: e.target.checked })}
                        />
                        Primary Teacher Assignment
                      </label>
                    </div>
                  </div>
                )}
              </div>

              <div className="modal-footer">
                <button type="button" className="modal-cancel-btn" onClick={() => setShowModal(false)}>
                  Cancel
                </button>
                <button type="submit" className="modal-submit-btn">
                  {modalMode === "add" ? "Save Record" : "Update Changes"}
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
