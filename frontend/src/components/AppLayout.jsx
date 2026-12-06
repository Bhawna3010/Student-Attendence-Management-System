import { Suspense, useEffect, useState } from "react";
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
  QrCode,
  ScanLine,
  LineChart,
  CalendarRange,
  FileText,
  Bell,
} from "lucide-react";
import NotificationBell from "./NotificationBell";
import "./AppLayout.css";

const ALL = ["admin", "teacher", "student", "parent"];
const STAFF = ["admin", "teacher"];

// Grouped navigation; a section header only shows if the role can see one of its links
const NAV_GROUPS = [
  {
    items: [
      { to: "/dashboard", label: "Dashboard", icon: LayoutDashboard, roles: ALL },
      { to: "/scan", label: "Scan Attendance", icon: ScanLine, roles: ["student"] },
      { to: "/leaves", label: "Leave Requests", icon: FileText, roles: ["student", "parent"] },
      { to: "/notifications", label: "Notifications", icon: Bell, roles: ["student", "parent"] },
    ],
  },
  {
    section: "Attendance",
    items: [
      { to: "/attendance", label: "Mark Attendance", icon: ClipboardCheck, roles: STAFF },
      { to: "/qr-attendance", label: "QR Attendance", icon: QrCode, roles: STAFF },
      { to: "/leaves", label: "Leave Requests", icon: FileText, roles: STAFF },
    ],
  },
  {
    section: "Academics",
    items: [
      { to: "/students", label: "Students", icon: Users, roles: STAFF },
      { to: "/timetable", label: "Timetable", icon: CalendarDays, roles: STAFF },
      { to: "/calendar", label: "Schedule Calendar", icon: CalendarRange, roles: STAFF },
    ],
  },
  {
    section: "Insights",
    items: [
      { to: "/reports", label: "Reports", icon: BarChart3, roles: STAFF },
      { to: "/analytics", label: "Analytics", icon: LineChart, roles: STAFF },
      { to: "/notifications", label: "Notifications", icon: Bell, roles: STAFF },
    ],
  },
  {
    section: "Administration",
    items: [
      { to: "/academic", label: "Academic Setup", icon: Building2, roles: ["admin"] },
      { to: "/users", label: "Users & Access", icon: UserCog, roles: ["admin"] },
      { to: "/audit-logs", label: "Audit Logs", icon: ShieldCheck, roles: ["admin"] },
    ],
  },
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
  "/qr-attendance": "QR Attendance",
  "/scan": "Scan Attendance",
  "/analytics": "Analytics",
  "/notifications": "Notifications",
  "/leaves": "Leave Requests",
  "/calendar": "Schedule Calendar",
};

const ROLE_LABEL = { admin: "Administrator", teacher: "Faculty", student: "Student", parent: "Parent" };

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

  const groups = NAV_GROUPS.map((g) => ({ ...g, items: g.items.filter((i) => i.roles.includes(role)) })).filter(
    (g) => g.items.length > 0
  );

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
          {groups.map((group, gi) => (
            <div key={group.section || `group-${gi}`} className="app-nav-group">
              {group.section && <div className="app-nav-section">{group.section}</div>}
              {group.items.map((item) => (
                <NavLink
                  key={item.to}
                  to={item.to}
                  onClick={() => setMobileOpen(false)}
                  className={({ isActive }) => `app-nav-link ${isActive ? "active" : ""}`}
                >
                  <item.icon size={18} strokeWidth={1.9} />
                  <span>{item.label}</span>
                </NavLink>
              ))}
            </div>
          ))}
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
            <NotificationBell />
            <span className="app-date">
              {new Date().toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short", year: "numeric" })}
            </span>
            <span className={`ui-badge ${role === "admin" ? "ui-badge-primary" : role === "teacher" ? "ui-badge-success" : role === "parent" ? "ui-badge-warning" : "ui-badge-info"}`}>
              {ROLE_LABEL[role]}
            </span>
          </div>
        </header>

        <main className="app-content">
          <Suspense
            fallback={
              <div className="ui-loading">
                <span className="ui-spinner" /> Loading...
              </div>
            }
          >
            <Outlet />
          </Suspense>
        </main>
      </div>
    </div>
  );
}
