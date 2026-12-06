import { lazy } from "react";
import { BrowserRouter, Routes, Route, Navigate } from "react-router-dom";

import Login from "./pages/Login/Login";
import Register from "./pages/Register/Register";
import ProtectedRoute from "./components/ProtectedRoute";
import AppLayout from "./components/AppLayout";

// Pages are loaded on demand so each screen only downloads its own code
const Dashboard = lazy(() => import("./pages/Dashboard/Dashboard"));
const Students = lazy(() => import("./pages/Students/Students"));
const Attendance = lazy(() => import("./pages/Attendance/Attendance"));
const Reports = lazy(() => import("./pages/Reports/Reports"));
const Users = lazy(() => import("./pages/Users/Users"));
const Academic = lazy(() => import("./pages/Academic/Academic"));
const Timetable = lazy(() => import("./pages/Timetable/Timetable"));
const AuditLogs = lazy(() => import("./pages/AuditLogs/AuditLogs"));
const QrAttendance = lazy(() => import("./pages/QrAttendance/QrAttendance"));
const ScanAttendance = lazy(() => import("./pages/ScanAttendance/ScanAttendance"));
const Analytics = lazy(() => import("./pages/Analytics/Analytics"));
const Notifications = lazy(() => import("./pages/Notifications/Notifications"));
const Leaves = lazy(() => import("./pages/Leaves/Leaves"));
const ParentDashboard = lazy(() => import("./pages/Parent/ParentDashboard"));
const ScheduleCalendar = lazy(() => import("./pages/ScheduleCalendar/ScheduleCalendar"));

// Parents get their own dashboard; everyone else uses the role-aware Dashboard
function DashboardRouter() {
  let role = "student";
  try {
    role = JSON.parse(localStorage.getItem("user"))?.role || "student";
  } catch {
    role = "student";
  }
  return role === "parent" ? <ParentDashboard /> : <Dashboard />;
}

function App() {
  return (
    <BrowserRouter>
      <Routes>
        {/* Public Routes */}
        <Route path="/" element={<Login />} />
        <Route path="/register" element={<Register />} />

        {/* Authenticated area: every page shares the sidebar + top bar shell */}
        <Route element={<ProtectedRoute />}>
          <Route element={<AppLayout />}>
            <Route path="/dashboard" element={<DashboardRouter />} />
            <Route path="/notifications" element={<Notifications />} />

            {/* Leave requests: students & parents apply/view, staff review */}
            <Route element={<ProtectedRoute allowedRoles={["admin", "teacher", "student", "parent"]} />}>
              <Route path="/leaves" element={<Leaves />} />
            </Route>

            {/* Student only */}
            <Route element={<ProtectedRoute allowedRoles={["student"]} />}>
              <Route path="/scan" element={<ScanAttendance />} />
            </Route>

            {/* Faculty & Administrative Routes */}
            <Route element={<ProtectedRoute allowedRoles={["admin", "teacher"]} />}>
              <Route path="/students" element={<Students />} />
              <Route path="/attendance" element={<Attendance />} />
              <Route path="/qr-attendance" element={<QrAttendance />} />
              <Route path="/reports" element={<Reports />} />
              <Route path="/analytics" element={<Analytics />} />
              <Route path="/timetable" element={<Timetable />} />
              <Route path="/calendar" element={<ScheduleCalendar />} />
            </Route>

            {/* Administrator Only Routes */}
            <Route element={<ProtectedRoute allowedRoles={["admin"]} />}>
              <Route path="/users" element={<Users />} />
              <Route path="/academic" element={<Academic />} />
              <Route path="/audit-logs" element={<AuditLogs />} />
            </Route>
          </Route>
        </Route>

        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </BrowserRouter>
  );
}

export default App;
