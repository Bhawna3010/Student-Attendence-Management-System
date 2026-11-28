import { useState, useEffect, useMemo } from "react";
import { Link, useNavigate } from "react-router-dom";
import { getAuthHeaders, API_BASE_URL, downloadFile, buildQueryString } from "../../utils/api";
import StudentSummaryModal from "../../components/StudentSummaryModal";
import "./Students.css";

function Students() {
  const navigate = useNavigate();

  // Logged-in user role
  const currentUser = useMemo(() => {
    try {
      return JSON.parse(localStorage.getItem("user") || "null");
    } catch {
      return null;
    }
  }, []);

  const isAdmin = currentUser?.role === "admin";
  const isTeacher = currentUser?.role === "teacher";

  // Data states
  const [students, setStudents] = useState([]);
  const [sessions, setSessions] = useState([]);
  const [classSections, setClassSections] = useState([]);
  const [loading, setLoading] = useState(true);

  // Filter states
  const [search, setSearch] = useState("");
  const [selectedClassFilter, setSelectedClassFilter] = useState("all");

  // CSV Export states (Admin only)
  const [exporting, setExporting] = useState(false);
  const [exportError, setExportError] = useState(null);

  // Form states
  const [showForm, setShowForm] = useState(false);
  const [editId, setEditId] = useState(null);
  const [formError, setFormError] = useState(null);
  const [formData, setFormData] = useState({
    name: "",
    rollNo: "",
    email: "",
    academicSessionId: "",
    classSectionId: "",
    status: "Active",
  });

  // Summary modal trigger
  const [summaryStudentId, setSummaryStudentId] = useState(null);

  // 1. Initial Load: Academic Sessions, Class Sections, and Students
  useEffect(() => {
    let ignore = false;

    const loadData = async () => {
      try {
        const headers = getAuthHeaders();

        const [sessRes, classRes, studRes] = await Promise.all([
          fetch(`${API_BASE_URL}/api/academic/sessions`, { headers }),
          fetch(`${API_BASE_URL}/api/academic/classes`, { headers }),
          fetch(`${API_BASE_URL}/api/students`, { headers }),
        ]);

        if (sessRes.status === 401 || classRes.status === 401 || studRes.status === 401) {
          localStorage.removeItem("token");
          localStorage.removeItem("user");
          navigate("/", { replace: true });
          return;
        }

        const sessData = sessRes.ok ? await sessRes.json() : [];
        const classData = classRes.ok ? await classRes.json() : [];
        const studData = studRes.ok ? await studRes.json() : [];

        if (!ignore) {
          const activeSessions = Array.isArray(sessData)
            ? sessData.filter((s) => s.status !== "Archived")
            : [];
          const activeClasses = Array.isArray(classData)
            ? classData.filter((c) => c.status !== "Archived")
            : [];

          setSessions(activeSessions);
          setClassSections(activeClasses);
          setStudents(Array.isArray(studData) ? studData : []);

          // Pre-select current session for new student form
          if (activeSessions.length > 0) {
            const current = activeSessions.find((s) => s.isCurrent) || activeSessions[0];
            setFormData((prev) => ({
              ...prev,
              academicSessionId: prev.academicSessionId || current._id,
            }));
          }

          setLoading(false);
        }
      } catch (err) {
        if (!ignore) {
          console.error("Error loading student management data:", err);
          setLoading(false);
        }
      }
    };

    loadData();

    return () => {
      ignore = true;
    };
  }, [navigate]);

  // Derive class sections belonging to the selected academic session in form
  const availableFormClasses = useMemo(() => {
    if (!formData.academicSessionId) return classSections;
    return classSections.filter(
      (c) =>
        c.academicSessionId === formData.academicSessionId ||
        c.academicSessionId?._id === formData.academicSessionId
    );
  }, [classSections, formData.academicSessionId]);

  // Handle Form Change
  const handleChange = (e) => {
    const { name, value } = e.target;
    setFormData((prev) => {
      const updated = { ...prev, [name]: value };
      // When academic session changes, reset classSectionId if it doesn't match new session
      if (name === "academicSessionId") {
        const matchingClass = classSections.find(
          (c) =>
            (c.academicSessionId === value || c.academicSessionId?._id === value) &&
            c._id === prev.classSectionId
        );
        if (!matchingClass) {
          updated.classSectionId = "";
        }
      }
      return updated;
    });
    setFormError(null);
  };

  // Open Form to Add Student
  const handleOpenAdd = () => {
    const currentSession = sessions.find((s) => s.isCurrent) || sessions[0];
    const defaultSessionId = currentSession?._id || "";
    const sessionClasses = classSections.filter(
      (c) =>
        c.academicSessionId === defaultSessionId ||
        c.academicSessionId?._id === defaultSessionId
    );

    setEditId(null);
    setFormError(null);
    setFormData({
      name: "",
      rollNo: "",
      email: "",
      academicSessionId: defaultSessionId,
      classSectionId: sessionClasses[0]?._id || "",
      status: "Active",
    });
    setShowForm(true);
  };

  // Open Form to Edit Student
  const handleOpenEdit = (student) => {
    setEditId(student._id);
    setFormError(null);

    const studentSessionId =
      student.academicSessionId?._id || student.academicSessionId || "";
    const studentClassId =
      student.classSectionId?._id || student.classSectionId || "";

    setFormData({
      name: student.name || "",
      rollNo: student.rollNo || "",
      email: student.email || "",
      academicSessionId: studentSessionId,
      classSectionId: studentClassId,
      status: student.status || "Active",
    });

    setShowForm(true);
  };

  // Submit Student Form (Add or Edit)
  const handleSubmit = async (e) => {
    e.preventDefault();
    setFormError(null);

    // Basic Validation
    if (!formData.name.trim() || !formData.rollNo.trim() || !formData.email.trim()) {
      setFormError("Student Name, Roll Number, and Email are required fields.");
      return;
    }

    // For new students, academic references are strictly required
    if (editId === null && (!formData.academicSessionId || !formData.classSectionId)) {
      setFormError("Please select both an Academic Session and a Class Section.");
      return;
    }

    try {
      const headers = getAuthHeaders();

      // EDIT EXISTING STUDENT
      if (editId !== null) {
        const payload = {
          name: formData.name.trim(),
          rollNo: formData.rollNo.trim(),
          email: formData.email.trim(),
          status: formData.status,
        };

        if (formData.academicSessionId && formData.classSectionId) {
          payload.academicSessionId = formData.academicSessionId;
          payload.classSectionId = formData.classSectionId;
        }

        const res = await fetch(`${API_BASE_URL}/api/students/${editId}`, {
          method: "PUT",
          headers,
          body: JSON.stringify(payload),
        });

        if (res.status === 401) {
          localStorage.removeItem("token");
          localStorage.removeItem("user");
          navigate("/", { replace: true });
          return;
        }

        const data = await res.json();
        if (!res.ok) {
          setFormError(data.message || "Failed to update student.");
          return;
        }

        setStudents((prev) =>
          prev.map((s) => (s._id === editId ? data.student : s))
        );
        setShowForm(false);
        setEditId(null);
      }
      // ADD NEW STUDENT
      else {
        const payload = {
          name: formData.name.trim(),
          rollNo: formData.rollNo.trim(),
          email: formData.email.trim(),
          academicSessionId: formData.academicSessionId,
          classSectionId: formData.classSectionId,
          status: formData.status,
        };

        const res = await fetch(`${API_BASE_URL}/api/students/add`, {
          method: "POST",
          headers,
          body: JSON.stringify(payload),
        });

        if (res.status === 401) {
          localStorage.removeItem("token");
          localStorage.removeItem("user");
          navigate("/", { replace: true });
          return;
        }

        const data = await res.json();
        if (!res.ok) {
          setFormError(data.message || "Failed to add student.");
          return;
        }

        setStudents((prev) => [...prev, data.student]);
        setShowForm(false);
      }
    } catch (err) {
      console.error("Student form submission error:", err);
      setFormError("Network error. Please verify backend connection.");
    }
  };

  // Delete Student (Admin Only)
  const handleDelete = async (id) => {
    if (!isAdmin) return;

    if (!window.confirm("Are you sure you want to delete this student record?")) {
      return;
    }

    try {
      const res = await fetch(`${API_BASE_URL}/api/students/${id}`, {
        method: "DELETE",
        headers: getAuthHeaders(),
      });

      if (res.status === 401) {
        localStorage.removeItem("token");
        localStorage.removeItem("user");
        navigate("/", { replace: true });
        return;
      }

      const data = await res.json();
      if (!res.ok) {
        alert(data.message || "Failed to delete student.");
        return;
      }

      setStudents((prev) => prev.filter((s) => s._id !== id));
    } catch (err) {
      console.error("Delete student error:", err);
      alert("Failed to connect to backend server.");
    }
  };

  // Filtered Students List
  const filteredStudents = useMemo(() => {
    return students.filter((student) => {
      // 1. Text Search Filter (Name, Roll No, Email)
      const q = search.trim().toLowerCase();
      const matchSearch =
        !q ||
        student.name?.toLowerCase().includes(q) ||
        student.rollNo?.toLowerCase().includes(q) ||
        student.email?.toLowerCase().includes(q);

      // 2. Class Section Dropdown Filter
      let matchClass = true;
      if (selectedClassFilter === "legacy") {
        matchClass = !student.classSectionId;
      } else if (selectedClassFilter !== "all") {
        const studentClassId =
          student.classSectionId?._id || student.classSectionId;
        matchClass = studentClassId === selectedClassFilter;
      }

      return matchSearch && matchClass;
    });
  }, [students, search, selectedClassFilter]);

  // Handle Student Directory CSV Export (Admin Only)
  const handleExportDirectory = async () => {
    if (!isAdmin || exporting) return;
    setExporting(true);
    setExportError(null);

    try {
      const params = {};
      if (
        selectedClassFilter &&
        selectedClassFilter !== "all" &&
        selectedClassFilter !== "legacy"
      ) {
        params.classSectionId = selectedClassFilter;
      }
      const currentSession = sessions.find((s) => s.isCurrent) || sessions[0];
      if (currentSession?._id) {
        params.academicSessionId = currentSession._id;
      }

      const queryString = buildQueryString(params);
      const queryPart = queryString ? `?${queryString}` : "";

      const todayStr = new Date().toISOString().slice(0, 10);
      const selectedClass = classSections.find(
        (c) => c._id === selectedClassFilter
      );
      const classSlug = selectedClass?.name
        ? selectedClass.name.replace(/[^a-zA-Z0-9_-]/g, "_")
        : "all_classes";

      const endpoint = `${API_BASE_URL}/api/export/students/directory${queryPart}`;
      const fallbackFilename = `student_directory_${classSlug}_${todayStr}.csv`;

      await downloadFile(endpoint, fallbackFilename);
    } catch (err) {
      console.error("Student directory export error:", err);
      setExportError(
        err.message || "Failed to export student directory. Please try again."
      );
    } finally {
      setExporting(false);
    }
  };

  return (
    <div className="students-page">
      {/* Header */}
      <div className="students-header">
        <div>
          <Link to="/dashboard" className="students-back-btn">
            ← Back to Dashboard
          </Link>
          <h1>Student Directory & Academic Enrollment</h1>
          <p>
            {isAdmin
              ? "Institutional student roster, class-section assignment, and enrollment management"
              : "Students enrolled in your assigned academic classes"}
          </p>
        </div>

        {isAdmin && (
          <div className="students-header-actions">
            <button
              type="button"
              className="export-directory-btn"
              onClick={handleExportDirectory}
              disabled={exporting}
              title="Export complete student roster with enrollment details (Admin Only — Contains PII)"
            >
              {exporting ? "⏳ Exporting..." : "📥 Export Directory CSV"}
            </button>
            <button
              type="button"
              className="add-student-btn"
              onClick={() => {
                if (showForm) {
                  setShowForm(false);
                  setEditId(null);
                  setFormError(null);
                } else {
                  handleOpenAdd();
                }
              }}
            >
              {showForm ? "✕ Close Form" : "+ Enroll New Student"}
            </button>
          </div>
        )}
      </div>

      {/* Export Error Banner */}
      {exportError && (
        <div className="students-export-error-banner">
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

      {/* Add / Edit Student Form */}
      {showForm && isAdmin && (
        <div className="student-form-card">
          <h2>{editId !== null ? "Edit Student Enrollment" : "Enroll New Student"}</h2>

          {formError && (
            <div className="form-error-banner">
              <span>⚠️</span>
              <div>{formError}</div>
            </div>
          )}

          <form onSubmit={handleSubmit}>
            <div className="form-grid">
              {/* Student Name */}
              <div className="form-group">
                <label>
                  Student Full Name <span className="required-mark">*</span>
                </label>
                <input
                  type="text"
                  name="name"
                  placeholder="e.g. Rahul Sharma"
                  value={formData.name}
                  onChange={handleChange}
                  required
                />
              </div>

              {/* Roll Number */}
              <div className="form-group">
                <label>
                  Roll Number <span className="required-mark">*</span>
                </label>
                <input
                  type="text"
                  name="rollNo"
                  placeholder="e.g. 101 or CSE-001"
                  value={formData.rollNo}
                  onChange={handleChange}
                  required
                />
              </div>

              {/* Email */}
              <div className="form-group">
                <label>
                  Institutional / Student Email <span className="required-mark">*</span>
                </label>
                <input
                  type="email"
                  name="email"
                  placeholder="e.g. rahul@example.com"
                  value={formData.email}
                  onChange={handleChange}
                  required
                />
              </div>

              {/* Academic Session */}
              <div className="form-group">
                <label>
                  Academic Session <span className="required-mark">*</span>
                </label>
                <select
                  name="academicSessionId"
                  value={formData.academicSessionId}
                  onChange={handleChange}
                  required={editId === null}
                >
                  <option value="">-- Select Academic Session --</option>
                  {sessions.map((sess) => (
                    <option key={sess._id} value={sess._id}>
                      {sess.name} {sess.isCurrent ? "(Current)" : ""}
                    </option>
                  ))}
                </select>
                <span className="field-hint">Active academic year for enrollment</span>
              </div>

              {/* Class Section */}
              <div className="form-group">
                <label>
                  Class Section <span className="required-mark">*</span>
                </label>
                <select
                  name="classSectionId"
                  value={formData.classSectionId}
                  onChange={handleChange}
                  required={editId === null}
                >
                  {editId !== null && !formData.classSectionId && (
                    <option value="">-- Keep Unassigned (Legacy Record) --</option>
                  )}
                  <option value="">-- Select Class Section --</option>
                  {availableFormClasses.map((cls) => (
                    <option key={cls._id} value={cls._id}>
                      {cls.name} (Sem {cls.semester || 1}, Sec {cls.section || "A"})
                    </option>
                  ))}
                </select>
                <span className="field-hint">
                  {editId !== null && !formData.classSectionId
                    ? "Currently a legacy student. Select a class to assign."
                    : "Enrolls student into this class roster"}
                </span>
              </div>

              {/* Status */}
              <div className="form-group">
                <label>Enrollment Status</label>
                <select
                  name="status"
                  value={formData.status}
                  onChange={handleChange}
                >
                  <option value="Active">Active</option>
                  <option value="Suspended">Suspended</option>
                  <option value="Graduated">Graduated</option>
                </select>
              </div>
            </div>

            <div className="form-buttons">
              <button
                type="button"
                className="cancel-btn"
                onClick={() => {
                  setShowForm(false);
                  setEditId(null);
                  setFormError(null);
                }}
              >
                Cancel
              </button>

              <button type="submit" className="save-btn">
                {editId !== null ? "Save Changes" : "Enroll Student"}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Students Directory Card */}
      <div className="student-list-card">
        <div className="list-header">
          <div>
            <h2>Enrolled Students</h2>
            <span>
              Showing {filteredStudents.length} of {students.length} students
            </span>
          </div>

          <div className="list-controls">
            {/* Class Section Filter */}
            <select
              className="class-filter-select"
              value={selectedClassFilter}
              onChange={(e) => setSelectedClassFilter(e.target.value)}
              title="Filter students by class section"
            >
              <option value="all">All Class Sections</option>
              {classSections.map((cls) => (
                <option key={cls._id} value={cls._id}>
                  {cls.name}
                </option>
              ))}
              {isAdmin && <option value="legacy">⚠️ Legacy / Unassigned</option>}
            </select>

            {/* Search Input */}
            <input
              type="text"
              placeholder="🔍 Search name, roll, email..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="search-input"
            />
          </div>
        </div>

        {/* Table */}
        <div className="table-container">
          <table>
            <thead>
              <tr>
                <th>Student</th>
                <th>Roll No.</th>
                <th>Class & Section</th>
                <th>Academic Session</th>
                <th>Email</th>
                <th>Status</th>
                <th>Action</th>
              </tr>
            </thead>

            <tbody>
              {loading ? (
                <tr>
                  <td colSpan="7" className="no-students">
                    ⏳ Loading student roster...
                  </td>
                </tr>
              ) : filteredStudents.length > 0 ? (
                filteredStudents.map((student) => {
                  const hasClass = Boolean(student.classSectionId);
                  const classNameDisplay =
                    student.classSectionId?.name ||
                    student.className ||
                    "Unassigned";
                  const sessionNameDisplay =
                    student.academicSessionId?.name || "Legacy";

                  return (
                    <tr key={student._id}>
                      {/* Name & Avatar */}
                      <td>
                        <div className="student-info">
                          <div className="student-avatar">
                            {student.name ? student.name.charAt(0).toUpperCase() : "S"}
                          </div>
                          <strong>{student.name}</strong>
                        </div>
                      </td>

                      {/* Roll Number */}
                      <td>
                        <code>{student.rollNo}</code>
                      </td>

                      {/* Class Section */}
                      <td>
                        {hasClass ? (
                          <span className="class-badge">
                            🏫 {classNameDisplay}
                          </span>
                        ) : (
                          <span className="legacy-badge" title="Legacy record without academic class reference">
                            ⚠️ {classNameDisplay} (Legacy)
                          </span>
                        )}
                      </td>

                      {/* Academic Session */}
                      <td>
                        {student.academicSessionId ? (
                          <span>{sessionNameDisplay}</span>
                        ) : (
                          <span className="legacy-badge">N/A</span>
                        )}
                      </td>

                      {/* Email */}
                      <td>{student.email}</td>

                      {/* Status */}
                      <td>
                        <span
                          className={`status-badge status-${(
                            student.status || "active"
                          ).toLowerCase()}`}
                        >
                          {student.status || "Active"}
                        </span>
                      </td>

                      {/* Actions */}
                      <td>
                        <div className="action-buttons">
                          <button
                            type="button"
                            className="summary-btn"
                            title="View Period-Wise Attendance Analytics & 75% Check"
                            onClick={() => setSummaryStudentId(student._id)}
                          >
                            📊 Summary
                          </button>

                          {isAdmin && (
                            <>
                              <button
                                type="button"
                                className="edit-btn"
                                title="Edit Student Enrollment"
                                onClick={() => handleOpenEdit(student)}
                              >
                                ✏️
                              </button>

                              <button
                                type="button"
                                className="delete-btn"
                                title="Delete Student"
                                onClick={() => handleDelete(student._id)}
                              >
                                🗑️
                              </button>
                            </>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })
              ) : (
                <tr>
                  <td colSpan="7" className="no-students">
                    {search || selectedClassFilter !== "all"
                      ? "No students match your search or filter."
                      : isTeacher
                      ? "No students found in your assigned classes."
                      : "No students enrolled yet."}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Period-Wise Attendance Summary Modal */}
      {summaryStudentId && (
        <StudentSummaryModal
          studentId={summaryStudentId}
          onClose={() => setSummaryStudentId(null)}
        />
      )}
    </div>
  );
}

export default Students;
