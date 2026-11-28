import { BrowserRouter, Routes, Route } from "react-router-dom";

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

function App() {
  return (
    <BrowserRouter>
      <Routes>
        {/* Public Routes */}
        <Route path="/" element={<Login />} />
        <Route path="/register" element={<Register />} />

        {/* Authenticated Routes (All Roles: admin, teacher, student) */}
        <Route element={<ProtectedRoute />}>
          <Route path="/dashboard" element={<Dashboard />} />
        </Route>

        {/* Faculty & Administrative Routes (Restricted to admin and teacher) */}
        <Route element={<ProtectedRoute allowedRoles={["admin", "teacher"]} />}>
          <Route path="/students" element={<Students />} />
          <Route path="/attendance" element={<Attendance />} />
          <Route path="/reports" element={<Reports />} />
          <Route path="/timetable" element={<Timetable />} />
        </Route>

        {/* Administrator Only Routes (Restricted strictly to admin) */}
        <Route element={<ProtectedRoute allowedRoles={["admin"]} />}>
          <Route path="/users" element={<Users />} />
          <Route path="/academic" element={<Academic />} />
          <Route path="/audit-logs" element={<AuditLogs />} />
        </Route>
      </Routes>
    </BrowserRouter>
  );
}

export default App;
