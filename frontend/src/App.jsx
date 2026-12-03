import { BrowserRouter, Routes, Route, Navigate } from "react-router-dom";

import Login from "./pages/Login/Login";
import Register from "./pages/Register/Register";
import Dashboard from "./pages/Dashboard/Dashboard";
import Students from "./pages/Students/Students";
import Attendance from "./pages/Attendance/Attendance";
import Reports from "./pages/Reports/Reports";
import Users from "./pages/Users/Users";
import Academic from "./pages/Academic/Academic";
import Timetable from "./pages/Timetable/Timetable";
import AuditLogs from "./pages/AuditLogs/AuditLogs";
import ProtectedRoute from "./components/ProtectedRoute";
import AppLayout from "./components/AppLayout";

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
            <Route path="/dashboard" element={<Dashboard />} />

            {/* Faculty & Administrative Routes */}
            <Route element={<ProtectedRoute allowedRoles={["admin", "teacher"]} />}>
              <Route path="/students" element={<Students />} />
              <Route path="/attendance" element={<Attendance />} />
              <Route path="/reports" element={<Reports />} />
              <Route path="/timetable" element={<Timetable />} />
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
