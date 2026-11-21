import { Navigate, Outlet } from "react-router-dom";

function ProtectedRoute({ allowedRoles, children }) {
  const token = localStorage.getItem("token");
  let user = null;

  try {
    user = JSON.parse(localStorage.getItem("user"));
  } catch {
    user = null;
  }

  // Redirect to login if unauthenticated
  if (!token) {
    return <Navigate to="/" replace />;
  }

  // Enforce role authorization if allowedRoles are specified
  if (allowedRoles && allowedRoles.length > 0) {
    const userRole = user?.role || "student";
    if (!allowedRoles.includes(userRole)) {
      // Bounce unauthorized user back to dashboard
      return <Navigate to="/dashboard" replace />;
    }
  }

  return children ? children : <Outlet />;
}

export default ProtectedRoute;
