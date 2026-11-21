import { useState, useEffect, useMemo, useCallback } from "react";
import { Link, useNavigate } from "react-router-dom";
import { getAuthHeaders, API_BASE_URL } from "../../utils/api";
import "./Users.css";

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

  const adminName = currentUser?.name || "Campus Administrator";
  const avatarLetter = adminName.charAt(0).toUpperCase();

  return (
    <div className="dashboard users-page-layout">
      {/* Admin Sidebar */}
      <aside className="sidebar">
        <h2 className="logo">📚 Attendify</h2>

        <nav>
          <Link to="/dashboard">🏠 Dashboard</Link>
          <Link to="/students">👨‍🎓 Students</Link>
          <Link to="/attendance">📋 Attendance</Link>
          <Link to="/reports">📊 Reports</Link>
          <Link to="/users" className="active">👥 Manage Users</Link>
        </nav>

        <button className="logout-btn" onClick={handleLogout}>
          🚪 Logout
        </button>
      </aside>

      {/* Main Content Area */}
      <main className="main-content">
        {/* Topbar */}
        <header className="topbar">
          <div>
            <h1>👥 User Management</h1>
            <p>Institution Directory & Faculty Account Authorization</p>
          </div>

          <div className="topbar-right">
            <Link to="/dashboard" className="users-back-dashboard-btn">
              ← Dashboard
            </Link>
            <div className="profile">
              <div className="profile-avatar">{avatarLetter}</div>
              <div>
                <div style={{ display: "flex", alignItems: "center", gap: "6px" }}>
                  <strong>{adminName}</strong>
                  <span className="role-badge role-admin">Admin</span>
                </div>
                <small style={{ color: "#64748b" }}>{currentUser?.email}</small>
              </div>
            </div>
          </div>
        </header>

        {/* Success Alert Banner */}
        {successMessage && (
          <div className="users-alert users-alert-success">
            <span>✓ {successMessage}</span>
            <button
              className="users-alert-close"
              onClick={() => setSuccessMessage(null)}
              aria-label="Close"
            >
              ✕
            </button>
          </div>
        )}

        {/* Error Alert Banner */}
        {error && (
          <div className="users-alert users-alert-danger">
            <span>⚠️ {error}</span>
            <button
              className="users-alert-close"
              onClick={() => setError(null)}
              aria-label="Close"
            >
              ✕
            </button>
          </div>
        )}

        {/* Pending Teacher Attention Banner */}
        {pendingCount > 0 && (
          <div className="users-pending-banner">
            <div className="users-pending-banner-content">
              <span className="users-pending-icon">⏳</span>
              <div>
                <strong>Action Required:</strong> {pendingCount} teacher{" "}
                {pendingCount === 1 ? "account is" : "accounts are"} awaiting administrator
                approval before gaining faculty access.
              </div>
            </div>
            {filterRole !== "pending" && (
              <button
                className="users-pending-filter-btn"
                onClick={() => setFilterRole("pending")}
              >
                Review Pending ({pendingCount})
              </button>
            )}
          </div>
        )}

        {/* User Stats Grid */}
        <section className="users-stats-grid">
          <div className="users-stat-card">
            <div className="users-stat-icon users-stat-icon-total">👥</div>
            <div>
              <span className="users-stat-label">Total Users</span>
              <h3 className="users-stat-value">{totalUsers}</h3>
            </div>
          </div>

          <div className="users-stat-card">
            <div className="users-stat-icon users-stat-icon-admin">🛡️</div>
            <div>
              <span className="users-stat-label">Administrators</span>
              <h3 className="users-stat-value">{adminCount}</h3>
            </div>
          </div>

          <div className="users-stat-card">
            <div className="users-stat-icon users-stat-icon-teacher">👨‍🏫</div>
            <div>
              <span className="users-stat-label">Faculty (Teachers)</span>
              <h3 className="users-stat-value">{teacherCount}</h3>
            </div>
          </div>

          <div
            className={`users-stat-card ${
              pendingCount > 0 ? "users-stat-card-attention" : ""
            }`}
          >
            <div className="users-stat-icon users-stat-icon-pending">⏳</div>
            <div>
              <span className="users-stat-label">Pending Approval</span>
              <h3 className="users-stat-value">{pendingCount}</h3>
            </div>
          </div>
        </section>

        {/* Controls Toolbar: Search & Role Filters */}
        <div className="users-toolbar">
          <div className="users-search-box">
            <span className="users-search-icon">🔍</span>
            <input
              type="text"
              placeholder="Search by name or email..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="users-search-input"
            />
            {searchQuery && (
              <button
                className="users-search-clear"
                onClick={() => setSearchQuery("")}
                aria-label="Clear search"
              >
                ✕
              </button>
            )}
          </div>

          <div className="users-filter-tabs">
            <button
              className={`users-tab-btn ${filterRole === "all" ? "active" : ""}`}
              onClick={() => setFilterRole("all")}
            >
              All ({totalUsers})
            </button>
            <button
              className={`users-tab-btn ${filterRole === "pending" ? "active" : ""}`}
              onClick={() => setFilterRole("pending")}
            >
              Pending ({pendingCount})
            </button>
            <button
              className={`users-tab-btn ${filterRole === "teacher" ? "active" : ""}`}
              onClick={() => setFilterRole("teacher")}
            >
              Teachers ({teacherCount})
            </button>
            <button
              className={`users-tab-btn ${filterRole === "student" ? "active" : ""}`}
              onClick={() => setFilterRole("student")}
            >
              Students ({studentCount})
            </button>
            <button
              className={`users-tab-btn ${filterRole === "admin" ? "active" : ""}`}
              onClick={() => setFilterRole("admin")}
            >
              Admins ({adminCount})
            </button>
          </div>
        </div>

        {/* Users Roster Table */}
        <div className="users-table-card">
          <div className="users-card-header">
            <h3>Institutional User Directory</h3>
            <span className="users-count-tag">
              Showing {filteredUsers.length} of {totalUsers} Users
            </span>
          </div>

          {loading ? (
            <div className="users-loading-state">
              <div className="users-spinner"></div>
              <p>Loading users directory...</p>
            </div>
          ) : filteredUsers.length === 0 ? (
            <div className="users-empty-state">
              <span className="users-empty-icon">🔍</span>
              <h4>No users found</h4>
              <p>
                {searchQuery
                  ? `No user matched your search "${searchQuery}".`
                  : "No users exist in the selected category."}
              </p>
              {(searchQuery || filterRole !== "all") && (
                <button
                  className="users-reset-btn"
                  onClick={() => {
                    setSearchQuery("");
                    setFilterRole("all");
                  }}
                >
                  Reset Filters
                </button>
              )}
            </div>
          ) : (
            <div className="users-table-wrapper">
              <table className="users-table">
                <thead>
                  <tr>
                    <th>User</th>
                    <th>Email Address</th>
                    <th>Assigned Role</th>
                    <th>Approval Status</th>
                    <th style={{ textAlign: "right" }}>Actions</th>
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
                      <tr
                        key={userId}
                        className={isPendingTeacher ? "users-row-pending" : ""}
                      >
                        <td>
                          <div className="users-user-cell">
                            <div className="users-avatar">{firstLetter}</div>
                            <div>
                              <div className="users-name">{u.name}</div>
                              {u._id === currentUser?.userId && (
                                <span className="users-you-tag">You</span>
                              )}
                            </div>
                          </div>
                        </td>

                        <td className="users-email-cell">{u.email}</td>

                        <td>
                          <span
                            className={`role-badge ${
                              u.role === "admin"
                                ? "role-admin"
                                : u.role === "teacher"
                                ? "role-teacher"
                                : "role-student"
                            }`}
                          >
                            {u.role}
                          </span>
                        </td>

                        <td>
                          {isPendingTeacher ? (
                            <span className="users-status-badge status-pending">
                              <span className="status-dot dot-pending"></span>
                              Pending Approval
                            </span>
                          ) : (
                            <span className="users-status-badge status-approved">
                              <span className="status-dot dot-approved"></span>
                              Approved
                            </span>
                          )}
                        </td>

                        <td style={{ textAlign: "right" }}>
                          {isPendingTeacher ? (
                            <button
                              className="users-approve-btn"
                              disabled={isCurrentlyApproving}
                              onClick={() => handleApproveTeacher(userId, u.name)}
                            >
                              {isCurrentlyApproving ? (
                                <>
                                  <span className="btn-spinner"></span>
                                  Approving...
                                </>
                              ) : (
                                "✓ Approve Teacher"
                              )}
                            </button>
                          ) : (
                            <span className="users-approved-text">
                              ✓ Active
                            </span>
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
      </main>
    </div>
  );
}

export default Users;
