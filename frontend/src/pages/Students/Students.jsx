import { useState, useEffect, useMemo } from "react";
import { useNavigate } from "react-router-dom";
import {
  AlertCircle,
  BarChart3,
  Download,
  Loader2,
  Pencil,
  Plus,
  Search,
  Trash2,
  Users,
  X,
} from "lucide-react";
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

  const closeForm = () => {
    setShowForm(false);
    setEditId(null);
    setFormError(null);
  };

  const statusBadgeClass = (status) => {
    const s = (status || "Active").toLowerCase();
    if (s === "active") return "ui-badge ui-badge-success";
    if (s === "suspended") return "ui-badge ui-badge-danger";
    return "ui-badge";
  };

  const isFiltered = Boolean(search) || selectedClassFilter !== "all";

  return (
    <div className="students-page">
      {/* Header */}
      <div className="ui-page-header">
        <div>
          <h1>Students</h1>
          <p>
            {isAdmin
              ? "Manage the student directory, class enrollment and status."
              : "Students enrolled in your assigned classes."}
          </p>
        </div>

        {isAdmin && (
          <div className="ui-page-actions">
            <button
              type="button"
              className="ui-btn ui-btn-secondary"
              onClick={handleExportDirectory}
              disabled={exporting}
              title="Export the student directory as CSV (contains personal data)"
            >
              {exporting ? (
                <Loader2 size={16} className="students-spin" />
              ) : (
                <Download size={16} />
              )}
              {exporting ? "Exporting..." : "Export CSV"}
            </button>
            <button
              type="button"
              className="ui-btn ui-btn-primary"
              onClick={() => {
                if (showForm) {
                  closeForm();
                } else {
                  handleOpenAdd();
                }
              }}
            >
              <Plus size={16} />
              Add student
            </button>
          </div>
        )}
      </div>

      {/* Export Error Banner */}
      {exportError && (
        <div className="ui-alert ui-alert-danger" role="alert">
          <AlertCircle size={16} />
          <div className="ui-alert-body">{exportError}</div>
          <button
            type="button"
            className="ui-alert-close"
            onClick={() => setExportError(null)}
            title="Dismiss"
            aria-label="Dismiss error"
          >
            <X size={14} />
          </button>
        </div>
      )}

      {/* Students Directory Card */}
      <div className="ui-card">
        <div className="ui-toolbar students-toolbar">
          <div className="ui-search">
            <Search size={16} />
            <input
              type="text"
              className="ui-input"
              placeholder="Search by name, roll no. or email"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              aria-label="Search students"
            />
          </div>

          <select
            className="ui-select students-class-filter"
            value={selectedClassFilter}
            onChange={(e) => setSelectedClassFilter(e.target.value)}
            title="Filter by class section"
            aria-label="Filter by class section"
          >
            <option value="all">All classes</option>
            {classSections.map((cls) => (
              <option key={cls._id} value={cls._id}>
                {cls.name}
              </option>
            ))}
            {isAdmin && <option value="legacy">Unassigned (legacy)</option>}
          </select>

          <span className="students-count">
            {filteredStudents.length} of {students.length} students
          </span>
        </div>

        {loading ? (
          <div className="ui-loading">
            <span className="ui-spinner" />
            Loading students...
          </div>
        ) : filteredStudents.length > 0 ? (
          <div className="ui-table-wrap">
            <table className="ui-table students-table">
              <thead>
                <tr>
                  <th>Student</th>
                  <th>Roll no.</th>
                  <th>Class</th>
                  <th>Session</th>
                  <th>Email</th>
                  <th>Status</th>
                  <th className="students-actions-col">
                    <span className="students-sr-only">Actions</span>
                  </th>
                </tr>
              </thead>

              <tbody>
                {filteredStudents.map((student) => {
                  const hasClass = Boolean(student.classSectionId);
                  const classNameDisplay =
                    student.classSectionId?.name ||
                    student.className ||
                    "Unassigned";
                  const sessionNameDisplay =
                    student.academicSessionId?.name || "Legacy";

                  return (
                    <tr key={student._id}>
                      <td>
                        <div className="ui-cell-user">
                          <span className="ui-avatar">
                            {student.name ? student.name.charAt(0).toUpperCase() : "S"}
                          </span>
                          <span className="ui-cell-primary students-nowrap">
                            {student.name}
                          </span>
                        </div>
                      </td>

                      <td className="students-nowrap">
                        <span className="ui-mono">{student.rollNo}</span>
                      </td>

                      <td className="students-nowrap">
                        {hasClass ? (
                          classNameDisplay
                        ) : (
                          <span
                            className="ui-badge ui-badge-warning"
                            title="Legacy record without a class section"
                          >
                            {classNameDisplay} (legacy)
                          </span>
                        )}
                      </td>

                      <td className="students-nowrap">
                        {student.academicSessionId ? (
                          sessionNameDisplay
                        ) : (
                          <span className="ui-muted">N/A</span>
                        )}
                      </td>

                      <td className="students-email">{student.email}</td>

                      <td>
                        <span className={statusBadgeClass(student.status)}>
                          {student.status || "Active"}
                        </span>
                      </td>

                      <td className="students-actions-col">
                        <div className="students-actions">
                          <button
                            type="button"
                            className="ui-btn ui-btn-ghost ui-btn-icon"
                            title="View attendance summary"
                            aria-label={`View attendance summary for ${student.name}`}
                            onClick={() => setSummaryStudentId(student._id)}
                          >
                            <BarChart3 size={16} />
                          </button>

                          {isAdmin && (
                            <>
                              <button
                                type="button"
                                className="ui-btn ui-btn-ghost ui-btn-icon"
                                title="Edit student"
                                aria-label={`Edit ${student.name}`}
                                onClick={() => handleOpenEdit(student)}
                              >
                                <Pencil size={16} />
                              </button>

                              <button
                                type="button"
                                className="ui-btn ui-btn-ghost ui-btn-icon students-delete-btn"
                                title="Delete student"
                                aria-label={`Delete ${student.name}`}
                                onClick={() => handleDelete(student._id)}
                              >
                                <Trash2 size={16} />
                              </button>
                            </>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="ui-empty">
            <span className="ui-empty-icon">
              <Users size={20} />
            </span>
            <h3>{isFiltered ? "No matching students" : "No students yet"}</h3>
            <p>
              {isFiltered
                ? "No students match your search or filter."
                : isTeacher
                ? "No students found in your assigned classes."
                : "No students enrolled yet."}
            </p>
          </div>
        )}
      </div>

      {/* Add / Edit Student Modal */}
      {showForm && isAdmin && (
        <div className="ui-modal-backdrop" role="dialog" aria-modal="true">
          <div className="ui-modal">
            <div className="ui-modal-header">
              <div>
                <h2>{editId !== null ? "Edit student" : "Add student"}</h2>
                <p>
                  {editId !== null
                    ? "Update details and class enrollment."
                    : "Create a student record and enroll them in a class."}
                </p>
              </div>
              <button
                type="button"
                className="ui-btn ui-btn-ghost ui-btn-icon"
                onClick={closeForm}
                title="Close"
                aria-label="Close"
              >
                <X size={16} />
              </button>
            </div>

            <form onSubmit={handleSubmit} className="students-form">
              <div className="ui-modal-body">
                {formError && (
                  <div className="ui-alert ui-alert-danger" role="alert">
                    <AlertCircle size={16} />
                    <div className="ui-alert-body">{formError}</div>
                  </div>
                )}

                <div className="ui-form-grid students-form-grid">
                  <div className="ui-field">
                    <label className="ui-label" htmlFor="student-name">
                      Full name <span className="students-req">*</span>
                    </label>
                    <input
                      id="student-name"
                      className="ui-input"
                      type="text"
                      name="name"
                      placeholder="e.g. Rahul Sharma"
                      value={formData.name}
                      onChange={handleChange}
                      required
                    />
                  </div>

                  <div className="ui-field">
                    <label className="ui-label" htmlFor="student-roll">
                      Roll number <span className="students-req">*</span>
                    </label>
                    <input
                      id="student-roll"
                      className="ui-input"
                      type="text"
                      name="rollNo"
                      placeholder="e.g. CSE-001"
                      value={formData.rollNo}
                      onChange={handleChange}
                      required
                    />
                  </div>

                  <div className="ui-field students-field-full">
                    <label className="ui-label" htmlFor="student-email">
                      Email <span className="students-req">*</span>
                    </label>
                    <input
                      id="student-email"
                      className="ui-input"
                      type="email"
                      name="email"
                      placeholder="e.g. rahul@example.com"
                      value={formData.email}
                      onChange={handleChange}
                      required
                    />
                  </div>

                  <div className="ui-field">
                    <label className="ui-label" htmlFor="student-session">
                      Academic session <span className="students-req">*</span>
                    </label>
                    <select
                      id="student-session"
                      className="ui-select"
                      name="academicSessionId"
                      value={formData.academicSessionId}
                      onChange={handleChange}
                      required={editId === null}
                    >
                      <option value="">Select session</option>
                      {sessions.map((sess) => (
                        <option key={sess._id} value={sess._id}>
                          {sess.name} {sess.isCurrent ? "(Current)" : ""}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="ui-field">
                    <label className="ui-label" htmlFor="student-class">
                      Class section <span className="students-req">*</span>
                    </label>
                    <select
                      id="student-class"
                      className="ui-select"
                      name="classSectionId"
                      value={formData.classSectionId}
                      onChange={handleChange}
                      required={editId === null}
                    >
                      {editId !== null && !formData.classSectionId && (
                        <option value="">Keep unassigned (legacy)</option>
                      )}
                      <option value="">Select class section</option>
                      {availableFormClasses.map((cls) => (
                        <option key={cls._id} value={cls._id}>
                          {cls.name} (Sem {cls.semester || 1}, Sec {cls.section || "A"})
                        </option>
                      ))}
                    </select>
                    {editId !== null && !formData.classSectionId && (
                      <span className="ui-help">
                        Legacy record. Select a class to assign it.
                      </span>
                    )}
                  </div>

                  <div className="ui-field">
                    <label className="ui-label" htmlFor="student-status">
                      Status
                    </label>
                    <select
                      id="student-status"
                      className="ui-select"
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
              </div>

              <div className="ui-modal-footer">
                <button
                  type="button"
                  className="ui-btn ui-btn-secondary"
                  onClick={closeForm}
                >
                  Cancel
                </button>
                <button type="submit" className="ui-btn ui-btn-primary">
                  {editId !== null ? "Save changes" : "Add student"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Attendance Summary Modal */}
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
