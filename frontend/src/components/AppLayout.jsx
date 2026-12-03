import { useEffect, useState } from "react";
import { NavLink, Outlet, useLocation, useNavigate } from "react-router-dom";
import {
  LayoutDashboard,
  Users,
  ClipboardCheck,
  BarChart3,
  CalendarDays,
  Building2,
  UserCog,
  ShieldCheck,
  LogOut,
  Menu,
  X,
  GraduationCap,
} from "lucide-react";
import "./AppLayout.css";

const NAV = [
  { to: "/dashboard", label: "Dashboard", icon: LayoutDashboard, roles: ["admin", "teacher", "student"] },
  { to: "/attendance", label: "Attendance", icon: ClipboardCheck, roles: ["admin", "teacher"] },
  { to: "/students", label: "Students", icon: Users, roles: ["admin", "teacher"] },
  { to: "/timetable", label: "Timetable", icon: CalendarDays, roles: ["admin", "teacher"] },
  { to: "/reports", label: "Reports", icon: BarChart3, roles: ["admin", "teacher"] },
  { section: "Administration", roles: ["admin"] },
  { to: "/academic", label: "Academic Setup", icon: Building2, roles: ["admin"] },
  { to: "/users", label: "Users & Access", icon: UserCog, roles: ["admin"] },
  { to: "/audit-logs", label: "Audit Logs", icon: ShieldCheck, roles: ["admin"] },
];

const TITLES = {
  "/dashboard": "Dashboard",
  "/attendance": "Attendance",
  "/students": "Students",
  "/timetable": "Timetable",
  "/reports": "Reports",
  "/academic": "Academic Setup",
  "/users": "Users & Access",
  "/audit-logs": "Audit Logs",
};

const ROLE_LABEL = { admin: "Administrator", teacher: "Faculty", student: "Student" };

function readUser() {
  try {
    return JSON.parse(localStorage.getItem("user")) || null;
  } catch {
    return null;
  }
}

export default function AppLayout() {
  const navigate = useNavigate();
  const location = useLocation();
  const [mobileOpen, setMobileOpen] = useState(false);
  const user = readUser();
  const role = user?.role || "student";
  const name = user?.name || ROLE_LABEL[role];
  const initials = name
    .split(/\s+/)
    .filter((w) => /^[A-Za-z]/.test(w))
    .slice(-2)
    .map((w) => w[0].toUpperCase())
    .join("") || "U";

  const title = TITLES[location.pathname] || "Attendify";
  useEffect(() => {
    document.title = `${title} · Attendify`;
  }, [title]);

  const handleLogout = () => {
    localStorage.removeItem("token");
    localStorage.removeItem("user");
    navigate("/", { replace: true });
  };

  const items = NAV.filter((i) => i.roles.includes(role));

  return (
    <div className={`app-shell ${mobileOpen ? "nav-open" : ""}`}>
      <aside className="app-sidebar" aria-label="Main navigation">
        <div className="app-brand">
          <span className="app-brand-mark">
            <GraduationCap size={18} strokeWidth={2.2} />
          </span>
          <span className="app-brand-name">Attendify</span>
          <button className="app-sidebar-close" onClick={() => setMobileOpen(false)} aria-label="Close menu">
            <X size={18} />
          </button>
        </div>

        <nav className="app-nav">
          {items.map((item) =>
            item.section ? (
              <div key={item.section} className="app-nav-section">
                {item.section}
              </div>
            ) : (
              <NavLink
                key={item.to}
                to={item.to}
                onClick={() => setMobileOpen(false)}
                className={({ isActive }) => `app-nav-link ${isActive ? "active" : ""}`}
              >
                <item.icon size={18} strokeWidth={1.9} />
                <span>{item.label}</span>
              </NavLink>
            )
          )}
        </nav>

        <div className="app-sidebar-footer">
          <div className="app-user">
            <span className="ui-avatar">{initials}</span>
            <div className="app-user-text">
              <strong title={name}>{name}</strong>
              <span title={user?.email}>{user?.email || ROLE_LABEL[role]}</span>
            </div>
          </div>
          <button className="app-logout" onClick={handleLogout} title="Log out">
            <LogOut size={17} />
            <span>Log out</span>
          </button>
        </div>
      </aside>

      <div className="app-backdrop" onClick={() => setMobileOpen(false)} />

      <div className="app-main">
        <header className="app-topbar">
          <button className="app-menu-btn" onClick={() => setMobileOpen(true)} aria-label="Open menu">
            <Menu size={20} />
          </button>
          <div className="app-topbar-title">{title}</div>
          <div className="app-topbar-right">
            <span className="app-date">
              {new Date().toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short", year: "numeric" })}
            </span>
            <span className={`ui-badge ${role === "admin" ? "ui-badge-primary" : role === "teacher" ? "ui-badge-success" : "ui-badge-info"}`}>
              {ROLE_LABEL[role]}
            </span>
          </div>
        </header>

        <main className="app-content">
          <Outlet />
        </main>
      </div>
    </div>
  );
}
