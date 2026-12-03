import { useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { Eye, EyeOff, AlertCircle, LogIn } from "lucide-react";
import { API_BASE_URL } from "../../utils/api";
import AuthLayout from "../../components/AuthLayout";

function Login() {
  const navigate = useNavigate();

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  // Already signed in? Go straight to the dashboard.
  useEffect(() => {
    document.title = "Sign in · Attendify";
    if (localStorage.getItem("token")) navigate("/dashboard", { replace: true });
  }, [navigate]);

  const handleLogin = async (e) => {
    e.preventDefault();

    if (!email.trim() || !password) {
      setError("Please enter both email and password.");
      return;
    }

    setLoading(true);
    setError("");

    try {
      const response = await fetch(`${API_BASE_URL}/api/auth/login`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          email: email.trim(),
          password: password,
        }),
      });

      const data = await response.json();

      if (response.ok) {
        // Store JWT token and user info
        localStorage.setItem("token", data.token);
        localStorage.setItem("user", JSON.stringify(data.user));

        navigate("/dashboard");
      } else {
        setError(data.message || "Invalid email or password.");
      }
    } catch (err) {
      console.error("Login error:", err);
      setError("Unable to reach the server. Please make sure the backend is running.");
    } finally {
      setLoading(false);
    }
  };

  return (
    <AuthLayout title="Sign in" subtitle="Welcome back. Enter your details to continue.">
      <form className="auth-form" onSubmit={handleLogin} noValidate>
        {error && (
          <div className="ui-alert ui-alert-danger" role="alert">
            <AlertCircle size={16} />
            <div className="ui-alert-body">{error}</div>
          </div>
        )}

        <div className="ui-field">
          <label className="ui-label" htmlFor="login-email">Email</label>
          <input
            id="login-email"
            className="ui-input"
            type="email"
            autoComplete="email"
            placeholder="you@institution.edu"
            value={email}
            onChange={(e) => {
              setEmail(e.target.value);
              if (error) setError("");
            }}
            required
            autoFocus
          />
        </div>

        <div className="ui-field">
          <label className="ui-label" htmlFor="login-password">Password</label>
          <div className="auth-password">
            <input
              id="login-password"
              className="ui-input"
              type={showPassword ? "text" : "password"}
              autoComplete="current-password"
              placeholder="Enter your password"
              value={password}
              onChange={(e) => {
                setPassword(e.target.value);
                if (error) setError("");
              }}
              required
            />
            <button
              type="button"
              className="auth-password-toggle"
              onClick={() => setShowPassword((v) => !v)}
              aria-label={showPassword ? "Hide password" : "Show password"}
            >
              {showPassword ? <EyeOff size={16} /> : <Eye size={16} />}
            </button>
          </div>
        </div>

        <button type="submit" className="ui-btn ui-btn-primary ui-btn-lg ui-btn-block" disabled={loading}>
          {loading ? <span className="ui-spinner" style={{ borderTopColor: "#fff", width: 16, height: 16 }} /> : <LogIn size={16} />}
          {loading ? "Signing in..." : "Sign in"}
        </button>
      </form>

      <p className="auth-switch">
        Don&apos;t have an account?
        <Link to="/register">Create one</Link>
      </p>
    </AuthLayout>
  );
}

export default Login;
