import { GraduationCap, CalendarCheck, BarChart3, ShieldCheck } from "lucide-react";
import "./AuthLayout.css";

const FEATURES = [
  { icon: CalendarCheck, title: "Period-wise attendance", text: "Mark every lecture in seconds, by class, subject and period." },
  { icon: BarChart3, title: "75% eligibility tracking", text: "Live percentages, defaulter lists and recovery targets." },
  { icon: ShieldCheck, title: "Secure and auditable", text: "Role-based access with a tamper-evident audit log." },
];

export default function AuthLayout({ title, subtitle, children }) {
  return (
    <div className="auth-page">
      <section className="auth-aside" aria-hidden="true">
        <div className="auth-brand">
          <span className="auth-brand-mark">
            <GraduationCap size={20} strokeWidth={2.2} />
          </span>
          Attendify
        </div>

        <div className="auth-aside-body">
          <h2>Attendance management for modern institutions</h2>
          <ul className="auth-features">
            {FEATURES.map((f) => (
              <li key={f.title}>
                <span className="auth-feature-icon">
                  <f.icon size={18} />
                </span>
                <div>
                  <strong>{f.title}</strong>
                  <p>{f.text}</p>
                </div>
              </li>
            ))}
          </ul>
        </div>

        <p className="auth-aside-foot">© {new Date().getFullYear()} Attendify</p>
      </section>

      <section className="auth-main">
        <div className="auth-card">
          <div className="auth-mobile-brand">
            <span className="auth-brand-mark">
              <GraduationCap size={18} strokeWidth={2.2} />
            </span>
            Attendify
          </div>
          <h1>{title}</h1>
          {subtitle && <p className="auth-subtitle">{subtitle}</p>}
          {children}
        </div>
      </section>
    </div>
  );
}
