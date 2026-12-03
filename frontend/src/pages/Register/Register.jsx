import { useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { Eye, EyeOff, AlertCircle, CheckCircle2, GraduationCap, Presentation } from "lucide-react";
import { API_BASE_URL } from "../../utils/api";
import AuthLayout from "../../components/AuthLayout";

const ROLES = [
  { value: "student", label: "Student", hint: "View my attendance", icon: GraduationCap },
  { value: "teacher", label: "Teacher", hint: "Needs admin approval", icon: Presentation },
];

function Register() {
  const navigate = useNavigate();

  const [formData, setFormData] = useState({
    name: "",
    email: "",
    password: "",
    role: "student",
  });

  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");

  useEffect(() => {
    document.title = "Create account · Attendify";
  }, []);

  const updateField = (name, value) => {
    setFormData((prev) => ({ ...prev, [name]: value }));
    if (error) setError("");
    if (success) setSuccess("");
  };

  const handleChange = (e) => updateField(e.target.name, e.target.value);

  const handleSubmit = async (e) => {
    e.preventDefault();

    if (!formData.name.trim() || !formData.email.trim() || !formData.password) {
      setError("Please fill in all fields.");
      return;
    }
    if (formData.password.length < 6) {
      setError("Password must be at least 6 characters.");
      return;
    }

    setLoading(true);
    setError("");
    setSuccess("");

    try {
      const response = await fetch(`${API_BASE_URL}/api/auth/register`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          name: formData.name.trim(),
          email: formData.email.trim(),
          password: formData.password,
          role: formData.role,
        }),
      });

      const data = await response.json();

      if (response.ok) {
        setSuccess(data.message || "Account created. Redirecting to sign in...");
        setFormData({ name: "", email: "", password: "", role: "student" });
        setTimeout(() => {
          navigate("/");
        }, 1800);
      } else {
        setError(data.message || "Failed to register. Please try again.");
      }
    } catch (err) {
      console.error("Register request failed:", err);
      setError("Unable to reach the server. Please make sure the backend is running.");
    } finally {
      setLoading(false);
    }
  };

  return (
    <AuthLayout title="Create your account" subtitle="Get started with Attendify in under a minute.">
      <form className="auth-form" onSubmit={handleSubmit} noValidate>
        {error && (
          <div className="ui-alert ui-alert-danger" role="alert">
            <AlertCircle size={16} />
            <div className="ui-alert-body">{error}</div>
          </div>
        )}
        {success && (
          <div className="ui-alert ui-alert-success" role="status">
            <CheckCircle2 size={16} />
            <div className="ui-alert-body">{success}</div>
          </div>
        )}

        <div className="ui-field">
          <span className="ui-label">I am a</span>
          <div className="auth-role-options" role="radiogroup">
            {ROLES.map((r) => (
              <button
                key={r.value}
                type="button"
                role="radio"
                aria-checked={formData.role === r.value}
                className={`auth-role-option ${formData.role === r.value ? "active" : ""}`}
                onClick={() => updateField("role", r.value)}
              >
                <r.icon size={18} />
                <div>
                  <strong>{r.label}</strong>
                  <span>{r.hint}</span>
                </div>
              </button>
            ))}
          </div>
        </div>

        <div className="ui-field">
          <label className="ui-label" htmlFor="reg-name">Full name</label>
          <input
            id="reg-name"
            className="ui-input"
            type="text"
            name="name"
            autoComplete="name"
            placeholder="e.g. Priya Sharma"
            value={formData.name}
            onChange={handleChange}
            required
          />
        </div>

        <div className="ui-field">
          <label className="ui-label" htmlFor="reg-email">Email</label>
          <input
            id="reg-email"
            className="ui-input"
            type="email"
            name="email"
            autoComplete="email"
            placeholder="you@institution.edu"
            value={formData.email}
            onChange={handleChange}
            required
          />
        </div>

        <div className="ui-field">
          <label className="ui-label" htmlFor="reg-password">Password</label>
          <div className="auth-password">
            <input
              id="reg-password"
              className="ui-input"
              type={showPassword ? "text" : "password"}
              name="password"
              autoComplete="new-password"
              placeholder="At least 6 characters"
              value={formData.password}
              onChange={handleChange}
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
          {loading && <span className="ui-spinner" style={{ borderTopColor: "#fff", width: 16, height: 16 }} />}
          {loading ? "Creating account..." : "Create account"}
        </button>
      </form>

      <p className="auth-switch">
        Already have an account?
        <Link to="/">Sign in</Link>
      </p>
    </AuthLayout>
  );
}

export default Register;
