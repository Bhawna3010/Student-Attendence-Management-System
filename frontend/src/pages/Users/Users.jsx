import { useState, useEffect, useMemo, useCallback } from "react";
import { useNavigate } from "react-router-dom";
import {
  Users as UsersIcon,
  ShieldCheck,
  GraduationCap,
  Clock,
  Search,
  X,
  Check,
  CheckCircle2,
  AlertCircle,
} from "lucide-react";
import { getAuthHeaders, API_BASE_URL } from "../../utils/api";
import "./Users.css";

const ROLE_BADGE = {
  admin: "ui-badge-primary",
  teacher: "ui-badge-success",
  student: "ui-badge-info",
};

function Users() {
  const navigate = useNavigate();

  // Retrieve authenticated admin user
  const [currentUser] = useState(() => {
    try {
      const stored = localStorage.getItem("user");
      return stored ? JSON.parse(stored) : null;
    } catch {
      return null;
    }
  });

  const [users, setUsers] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [successMessage, setSuccessMessage] = useState(null);
  const [approvingId, setApprovingId] = useState(null);

  // Search & Filter State
  const [searchQuery, setSearchQuery] = useState("");
  const [filterRole, setFilterRole] = useState("all");

  const handleLogout = useCallback(() => {
    localStorage.removeItem("token");
    localStorage.removeItem("user");
    navigate("/", { replace: true });
  }, [navigate]);

  // Authorization Security Check: Admin role only
  useEffect(() => {
    const token = localStorage.getItem("token");
    if (!token) {
      handleLogout();
      return;
    }
    if (currentUser?.role !== "admin") {
      navigate("/dashboard", { replace: true });
    }
  }, [currentUser, handleLogout, navigate]);

  // Fetch Users List
  useEffect(() => {
    let ignore = false;

    const loadUsers = async () => {
      try {
        const res = await fetch(`${API_BASE_URL}/api/admin/users`, {
          headers: getAuthHeaders(),
        });

        if (res.status === 401) {
          handleLogout();
          return;
        }

        if (res.status === 403) {
          navigate("/dashboard", { replace: true });
          return;
        }

        if (!res.ok) {
          throw new Error("Failed to fetch users from server.");
        }

        const data = await res.json();
        if (!ignore) {
          setUsers(Array.isArray(data) ? data : []);
          setLoading(false);
        }
      } catch (err) {
        if (!ignore) {
          console.error("Fetch users error:", err);
          setError(err.message || "Unable to connect to backend server.");
          setLoading(false);
        }
      }
    };

    loadUsers();

    return () => {
      ignore = true;
    };
  }, [handleLogout, navigate]);

  // Handle Approve Teacher Account
  const handleApproveTeacher = async (userId, userName) => {
    setApprovingId(userId);
    setError(null);
    setSuccessMessage(null);

    try {
      const res = await fetch(`${API_BASE_URL}/api/admin/users/${userId}/approve`, {
        method: "PUT",
        headers: getAuthHeaders(),
      });

      if (res.status === 401) {
        handleLogout();
        return;
      }

      if (res.status === 403) {
        setError("You are not authorized to approve users.");
        return;
      }

      const data = await res.json();

      if (!res.ok) {
        throw new Error(data.message || "Failed to approve user.");
      }

      // Update state locally so change reflects immediately
      setUsers((prevUsers) =>
        prevUsers.map((u) => {
          const currentId = u._id || u.id;
          if (currentId === userId) {
            return { ...u, isApproved: true };
          }
          return u;
        })
      );

      setSuccessMessage(`Teacher "${userName}" has been approved successfully.`);
    } catch (err) {
      console.error("Approve user error:", err);
      setError(err.message || "Failed to approve teacher account.");
    } finally {
      setApprovingId(null);
    }
  };

  // Stats Calculations
  const totalUsers = users.length;
  const adminCount = users.filter((u) => u.role === "admin").length;
  const teacherCount = users.filter((u) => u.role === "teacher").length;
  const studentCount = users.filter((u) => u.role === "student").length;
  const pendingCount = users.filter(
    (u) => u.role === "teacher" && u.isApproved === false
  ).length;

  // Filtered Users List
  const filteredUsers = useMemo(() => {
    return users.filter((u) => {
      const name = u.name ? u.name.toLowerCase() : "";
      const email = u.email ? u.email.toLowerCase() : "";
      const query = searchQuery.trim().toLowerCase();

      const matchesSearch = !query || name.includes(query) || email.includes(query);

      let matchesFilter = true;
      if (filterRole === "pending") {
        matchesFilter = u.role === "teacher" && u.isApproved === false;
      } else if (filterRole === "teacher") {
        matchesFilter = u.role === "teacher";
      } else if (filterRole === "student") {
        matchesFilter = u.role === "student";
      } else if (filterRole === "admin") {
        matchesFilter = u.role === "admin";
      }

      return matchesSearch && matchesFilter;
    });
  }, [users, searchQuery, filterRole]);

  const tabs = [
    { key: "all", label: "All", count: totalUsers },
    { key: "pending", label: "Pending", count: pendingCount },
    { key: "teacher", label: "Teachers", count: teacherCount },
    { key: "student", label: "Students", count: studentCount },
    { key: "admin", label: "Admins", count: adminCount },
  ];

  return (
    <div className="users-page">
      <header className="ui-page-header">
        <div>
          <h1>Users &amp; Access</h1>
          <p>Manage accounts, roles and teacher approvals.</p>
        </div>
      </header>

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
            <X size={14} />
          </button>
        </div>
      )}

      {error && (
        <div className="ui-alert ui-alert-danger" role="alert">
          <AlertCircle size={16} />
          <div className="ui-alert-body">{error}</div>
          <button
            type="button"
            className="ui-alert-close"
            onClick={() => setError(null)}
            aria-label="Dismiss"
          >
            <X size={14} />
          </button>
        </div>
      )}

      {pendingCount > 0 && (
        <div className="ui-alert ui-alert-warning users-pending-alert">
          <Clock size={16} />
          <div className="ui-alert-body">
            <strong>
              {pendingCount} teacher {pendingCount === 1 ? "account" : "accounts"} awaiting
              approval.
            </strong>{" "}
            Approved teachers get access to classes and attendance.
          </div>
          {filterRole !== "pending" && (
            <button
              type="button"
              className="ui-btn ui-btn-secondary ui-btn-sm"
              onClick={() => setFilterRole("pending")}
            >
              Review
            </button>
          )}
        </div>
      )}

      <section className="ui-stat-grid users-stats">
        <div className="ui-stat">
          <div className="ui-stat-top">
            <span className="ui-stat-label">Total users</span>
            <span className="ui-stat-icon">
              <UsersIcon size={17} />
            </span>
          </div>
          <div className="ui-stat-value">{totalUsers}</div>
        </div>

        <div className="ui-stat">
          <div className="ui-stat-top">
            <span className="ui-stat-label">Administrators</span>
            <span className="ui-stat-icon neutral">
              <ShieldCheck size={17} />
            </span>
          </div>
          <div className="ui-stat-value">{adminCount}</div>
        </div>

        <div className="ui-stat">
          <div className="ui-stat-top">
            <span className="ui-stat-label">Teachers</span>
            <span className="ui-stat-icon success">
              <GraduationCap size={17} />
            </span>
          </div>
          <div className="ui-stat-value">{teacherCount}</div>
        </div>

        <div className="ui-stat">
          <div className="ui-stat-top">
            <span className="ui-stat-label">Pending approval</span>
            <span className={`ui-stat-icon ${pendingCount > 0 ? "warning" : "neutral"}`}>
              <Clock size={17} />
            </span>
          </div>
          <div className="ui-stat-value">{pendingCount}</div>
        </div>
      </section>

      <div className="ui-card">
        <div className="ui-card-header">
          <div>
            <h2>User directory</h2>
            <p>
              Showing {filteredUsers.length} of {totalUsers} users
            </p>
          </div>
        </div>

        <div className="users-controls">
          <div className="ui-tabs users-tabs" role="tablist">
            {tabs.map((t) => (
              <button
                key={t.key}
                type="button"
                role="tab"
                aria-selected={filterRole === t.key}
                className={`ui-tab ${filterRole === t.key ? "active" : ""}`}
                onClick={() => setFilterRole(t.key)}
              >
                {t.label}
                <span
                  className={`ui-badge ${
                    t.key === "pending" && t.count > 0 ? "ui-badge-warning" : ""
                  }`}
                >
                  {t.count}
                </span>
              </button>
            ))}
          </div>

          <div className="ui-search users-search">
            <Search size={15} />
            <input
              type="text"
              placeholder="Search name or email"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="ui-input"
              aria-label="Search users"
            />
            {searchQuery && (
              <button
                type="button"
                className="users-search-clear"
                onClick={() => setSearchQuery("")}
                aria-label="Clear search"
              >
                <X size={14} />
              </button>
            )}
          </div>
        </div>

        {loading ? (
          <div className="ui-loading">
            <span className="ui-spinner" />
            Loading users...
          </div>
        ) : filteredUsers.length === 0 ? (
          <div className="ui-empty">
            <span className="ui-empty-icon">
              <Search size={20} />
            </span>
            <h3>No users found</h3>
            <p>
              {searchQuery
                ? `No users match "${searchQuery}".`
                : "There are no users in this category."}
            </p>
            {(searchQuery || filterRole !== "all") && (
              <button
                type="button"
                className="ui-btn ui-btn-secondary ui-btn-sm"
                onClick={() => {
                  setSearchQuery("");
                  setFilterRole("all");
                }}
              >
                Reset filters
              </button>
            )}
          </div>
        ) : (
          <div className="ui-table-wrap">
            <table className="ui-table users-table">
              <thead>
                <tr>
                  <th>Name</th>
                  <th>Email</th>
                  <th>Role</th>
                  <th>Status</th>
                  <th className="users-col-actions">Actions</th>
                </tr>
              </thead>
              <tbody>
                {filteredUsers.map((u) => {
                  const userId = u._id || u.id;
                  const isPendingTeacher =
                    u.role === "teacher" && u.isApproved === false;
                  const isCurrentlyApproving = approvingId === userId;
                  const firstLetter = (u.name || "U").charAt(0).toUpperCase();

                  return (
                    <tr key={userId}>
                      <td>
                        <div className="ui-cell-user">
                          <span className="ui-avatar">{firstLetter}</span>
                          <div className="users-name-wrap">
                            <span className="ui-cell-primary">{u.name}</span>
                            {u._id === currentUser?.userId && (
                              <span className="ui-badge users-you">You</span>
                            )}
                          </div>
                        </div>
                      </td>

                      <td className="ui-muted">{u.email}</td>

                      <td>
                        <span
                          className={`ui-badge users-role ${
                            ROLE_BADGE[u.role] || "ui-badge-info"
                          }`}
                        >
                          {u.role}
                        </span>
                      </td>

                      <td>
                        {isPendingTeacher ? (
                          <span className="ui-badge ui-badge-warning">
                            <span className="ui-dot" />
                            Pending
                          </span>
                        ) : (
                          <span className="ui-badge ui-badge-success">
                            <span className="ui-dot" />
                            Approved
                          </span>
                        )}
                      </td>

                      <td className="users-col-actions">
                        {isPendingTeacher ? (
                          <button
                            type="button"
                            className="ui-btn ui-btn-success ui-btn-sm"
                            disabled={isCurrentlyApproving}
                            onClick={() => handleApproveTeacher(userId, u.name)}
                          >
                            {isCurrentlyApproving ? (
                              <>
                                <span className="ui-spinner users-btn-spinner" />
                                Approving...
                              </>
                            ) : (
                              <>
                                <Check size={14} />
                                Approve
                              </>
                            )}
                          </button>
                        ) : (
                          <span className="ui-muted users-no-action">—</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}

export default Users;
