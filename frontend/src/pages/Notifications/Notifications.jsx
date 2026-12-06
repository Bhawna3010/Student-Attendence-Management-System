// Notifications page: the signed-in user's notifications, plus delivery & automation controls for admins.
import { useCallback, useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import {
  AlertCircle,
  Bell,
  Check,
  CheckCheck,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  ClipboardCheck,
  Mail,
  MailWarning,
  RefreshCw,
  Send,
  Settings2,
  Trash2,
  TrendingDown,
  BarChart3,
  X,
} from "lucide-react";
import {
  TYPE_META,
  NOTIFICATIONS_CHANGED,
  emitNotificationsChanged,
  fullTime,
  notificationsApi,
  relativeTime,
  typeMeta,
} from "./notificationUtils";
import "./Notifications.css";

const PAGE_SIZE = 15;

const EMAIL_BADGE = {
  sent: { cls: "ui-badge-success", label: "Emailed" },
  skipped: { cls: "", label: "Email skipped" },
  failed: { cls: "ui-badge-danger", label: "Email failed" },
};

const JOB_BUTTONS = [
  { job: "lowAttendance", label: "Run low-attendance alerts", icon: TrendingDown },
  { job: "pendingAttendance", label: "Send pending reminders", icon: ClipboardCheck },
  { job: "dailySummary", label: "Send daily summary", icon: BarChart3 },
];
const JOB_LABELS = {
  lowAttendance: "Low-attendance alerts",
  pendingAttendance: "Pending attendance reminders",
  dailySummary: "Daily summary",
};

function readUser() {
  try {
    return JSON.parse(localStorage.getItem("user")) || null;
  } catch {
    return null;
  }
}

function AdminAutomationCard() {
  const [status, setStatus] = useState(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState("");
  const [result, setResult] = useState(null); // { kind: success|warning|danger, text }

  const loadStatus = useCallback(async () => {
    try {
      const data = await notificationsApi("/admin/status");
      setStatus(data);
      setError("");
    } catch (err) {
      setError(err.message || "Could not load delivery status.");
    }
  }, []);

  useEffect(() => {
    const t = setTimeout(loadStatus, 0);
    return () => clearTimeout(t);
  }, [loadStatus]);

  const runJob = async (job) => {
    setBusy(job);
    setResult(null);
    try {
      const data = await notificationsApi("/admin/run", { method: "POST", body: { job } });
      const n = Number(data?.created) || 0;
      let text = `${JOB_LABELS[job]}: ${n} new notification${n === 1 ? "" : "s"} created.`;
      if (n === 0) text += " Nothing new to send (already notified, or nothing matched).";
      setResult({ kind: n > 0 ? "success" : "info", text });
      emitNotificationsChanged();
      loadStatus();
    } catch (err) {
      setResult({ kind: "danger", text: err.message || "Job failed." });
    } finally {
      setBusy("");
    }
  };

  const sendTest = async () => {
    setBusy("test-email");
    setResult(null);
    try {
      const data = await notificationsApi("/admin/test-email", { method: "POST", body: {} });
      setResult({
        kind: data?.sent ? "success" : "warning",
        text: data?.message || (data?.sent ? "Test email sent." : "Test email was not sent."),
      });
    } catch (err) {
      setResult({ kind: "danger", text: err.message || "Could not send test email." });
    } finally {
      setBusy("");
    }
  };

  const lastRuns = status?.lastRuns || {};
  const settings = status?.settings || {};

  return (
    <section className="ui-card nt-admin">
      <div className="ui-card-header">
        <div>
          <h3>Delivery &amp; automation</h3>
          <p>Email delivery, the reminder scheduler and manual runs.</p>
        </div>
        <button type="button" className="ui-btn ui-btn-ghost ui-btn-sm" onClick={loadStatus} title="Refresh status">
          <RefreshCw size={15} />
          <span className="nt-hide-sm">Refresh</span>
        </button>
      </div>
      <div className="ui-card-body">
        {error && (
          <div className="ui-alert ui-alert-danger">
            <AlertCircle size={16} />
            <div className="ui-alert-body">{error}</div>
          </div>
        )}

        <div className="nt-status-grid">
          <div className="nt-status">
            <span className={`nt-status-icon ${status?.emailConfigured ? "ok" : "warn"}`}>
              {status?.emailConfigured ? <Mail size={17} /> : <MailWarning size={17} />}
            </span>
            <div>
              <div className="nt-status-label">Email</div>
              {status ? (
                status.emailConfigured ? (
                  <div className="nt-status-value">SMTP configured. Alerts and summaries are also emailed.</div>
                ) : (
                  <div className="nt-status-value">
                    SMTP not configured — add <code>SMTP_HOST</code>, <code>SMTP_PORT</code>, <code>SMTP_USER</code>,{" "}
                    <code>SMTP_PASS</code>, <code>SMTP_FROM</code> to <code>backend/.env</code>
                  </div>
                )
              ) : (
                <div className="nt-status-value ui-muted">Checking…</div>
              )}
            </div>
          </div>

          <div className="nt-status">
            <span className={`nt-status-icon ${status?.schedulerRunning ? "ok" : "warn"}`}>
              <Settings2 size={17} />
            </span>
            <div>
              <div className="nt-status-label">Scheduler</div>
              {status ? (
                <div className="nt-status-value">
                  {status.schedulerRunning
                    ? `Running every ${settings.intervalMinutes} min. Reminders ${settings.pendingGraceMinutes} min after a period ends; daily summary after ${String(settings.summaryHour).padStart(2, "0")}:00.`
                    : "Not running. Set NOTIFY_SCHEDULER_ENABLED=true and restart the server, or run jobs manually below."}
                </div>
              ) : (
                <div className="nt-status-value ui-muted">Checking…</div>
              )}
            </div>
          </div>
        </div>

        <div className="nt-runs">
          {Object.keys(JOB_LABELS).map((job) => (
            <div key={job} className="nt-run">
              <span className="nt-run-label">{JOB_LABELS[job]}</span>
              <span className="nt-run-time" title={lastRuns[job] ? fullTime(lastRuns[job]) : ""}>
                {lastRuns[job] ? `Last run ${relativeTime(lastRuns[job])}` : "Not run since server start"}
              </span>
            </div>
          ))}
        </div>

        {result && (
          <div className={`ui-alert ${result.kind === "info" ? "" : `ui-alert-${result.kind}`} nt-result`}>
            {result.kind === "success" ? <CheckCircle2 size={16} /> : <AlertCircle size={16} />}
            <div className="ui-alert-body">{result.text}</div>
            <button type="button" className="ui-alert-close" onClick={() => setResult(null)} aria-label="Dismiss">
              <X size={15} />
            </button>
          </div>
        )}

        <div className="nt-actions">
          {JOB_BUTTONS.map(({ job, label, icon: Icon }) => (
            <button
              key={job}
              type="button"
              className="ui-btn ui-btn-secondary"
              onClick={() => runJob(job)}
              disabled={Boolean(busy)}
            >
              {busy === job ? <span className="ui-spinner nt-btn-spinner" /> : <Icon size={16} />}
              {label}
            </button>
          ))}
          <button type="button" className="ui-btn ui-btn-secondary" onClick={sendTest} disabled={Boolean(busy)}>
            {busy === "test-email" ? <span className="ui-spinner nt-btn-spinner" /> : <Send size={16} />}
            Send test email
          </button>
        </div>
      </div>
    </section>
  );
}

export default function Notifications() {
  const navigate = useNavigate();
  const [user] = useState(readUser);
  const isAdmin = user?.role === "admin";

  const [tab, setTab] = useState("all");
  const [type, setType] = useState("");
  const [page, setPage] = useState(1);
  const [items, setItems] = useState([]);
  const [pagination, setPagination] = useState({ page: 1, totalPages: 1, total: 0 });
  const [unreadCount, setUnreadCount] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    let ignore = false;
    const load = async () => {
      setLoading(true);
      try {
        const qs = new URLSearchParams({ status: tab, page: String(page), limit: String(PAGE_SIZE) });
        if (type) qs.set("type", type);
        const data = await notificationsApi(`?${qs.toString()}`);
        if (ignore) return;
        setItems(Array.isArray(data?.items) ? data.items : []);
        setPagination(data?.pagination || { page: 1, totalPages: 1, total: 0 });
        setUnreadCount(Number(data?.unreadCount) || 0);
        setError("");
      } catch (err) {
        if (ignore) return;
        if (err.status === 401) {
          navigate("/login", { replace: true });
          return;
        }
        setError(err.message || "Could not load notifications.");
      } finally {
        if (!ignore) setLoading(false);
      }
    };
    load();
    return () => {
      ignore = true;
    };
  }, [tab, type, page, reloadKey, navigate]);

  // Stay in sync with the top-bar bell
  useEffect(() => {
    const onChanged = () => setReloadKey((k) => k + 1);
    window.addEventListener(NOTIFICATIONS_CHANGED, onChanged);
    return () => window.removeEventListener(NOTIFICATIONS_CHANGED, onChanged);
  }, []);

  // If the current page became empty (e.g. after deleting), step back one page
  useEffect(() => {
    if (!loading && items.length === 0 && page > 1) {
      const t = setTimeout(() => setPage((p) => Math.max(1, p - 1)), 0);
      return () => clearTimeout(t);
    }
    return undefined;
  }, [loading, items.length, page]);

  const notifyChanged = () => {
    // Bell refreshes its count; this page reloads through the same event
    emitNotificationsChanged();
  };

  const markRead = async (n) => {
    try {
      await notificationsApi(`/${n._id}/read`, { method: "POST" });
      notifyChanged();
    } catch (err) {
      setError(err.message || "Could not update notification.");
    }
  };

  const remove = async (n) => {
    try {
      await notificationsApi(`/${n._id}`, { method: "DELETE" });
      notifyChanged();
    } catch (err) {
      setError(err.message || "Could not delete notification.");
    }
  };

  const markAll = async () => {
    try {
      await notificationsApi("/read-all", { method: "POST" });
      notifyChanged();
    } catch (err) {
      setError(err.message || "Could not mark notifications as read.");
    }
  };

  const openItem = async (n) => {
    if (!n.isRead) await markRead(n);
    if (n.link && n.link.startsWith("/") && n.link !== "/notifications") navigate(n.link);
  };

  const changeTab = (next) => {
    setTab(next);
    setPage(1);
  };

  const firstIndex = pagination.total === 0 ? 0 : (pagination.page - 1) * PAGE_SIZE + 1;
  const lastIndex = Math.min(pagination.total, pagination.page * PAGE_SIZE);

  return (
    <div className="nt-page">
      <div className="ui-page-header">
        <div>
          <h1>Notifications</h1>
          <p>Alerts, reminders and updates for your account.</p>
        </div>
        <div className="ui-page-actions">
          <button type="button" className="ui-btn ui-btn-secondary" onClick={markAll} disabled={unreadCount === 0}>
            <CheckCheck size={16} />
            Mark all read
          </button>
        </div>
      </div>

      <div className="ui-stack">
        {isAdmin && <AdminAutomationCard />}

        <div>
          <div className="ui-tabs nt-tabs" role="tablist">
            <button
              type="button"
              role="tab"
              aria-selected={tab === "all"}
              className={`ui-tab${tab === "all" ? " active" : ""}`}
              onClick={() => changeTab("all")}
            >
              All
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={tab === "unread"}
              className={`ui-tab${tab === "unread" ? " active" : ""}`}
              onClick={() => changeTab("unread")}
            >
              Unread
              <span className={`ui-badge ${unreadCount > 0 ? "ui-badge-primary" : ""}`}>{unreadCount}</span>
            </button>
          </div>

          <section className="ui-card">
            <div className="ui-card-header nt-list-header">
              <div>
                <h3>{tab === "unread" ? "Unread notifications" : "All notifications"}</h3>
                <p>{pagination.total} {pagination.total === 1 ? "notification" : "notifications"}</p>
              </div>
              <label className="nt-filter">
                <span className="nt-sr-only">Filter by type</span>
                <select
                  className="ui-select"
                  value={type}
                  onChange={(e) => {
                    setType(e.target.value);
                    setPage(1);
                  }}
                  aria-label="Filter by type"
                >
                  <option value="">All types</option>
                  {Object.entries(TYPE_META).map(([key, meta]) => (
                    <option key={key} value={key}>
                      {meta.label}
                    </option>
                  ))}
                </select>
              </label>
            </div>

            {error && (
              <div className="nt-error">
                <div className="ui-alert ui-alert-danger">
                  <AlertCircle size={16} />
                  <div className="ui-alert-body">{error}</div>
                  <button type="button" className="ui-alert-close" onClick={() => setError("")} aria-label="Dismiss">
                    <X size={15} />
                  </button>
                </div>
              </div>
            )}

            {loading && items.length === 0 ? (
              <div className="ui-loading">
                <span className="ui-spinner" />
                Loading notifications
              </div>
            ) : items.length === 0 ? (
              <div className="ui-empty">
                <span className="ui-empty-icon">
                  <Bell size={20} />
                </span>
                <h3>{tab === "unread" ? "No unread notifications" : "No notifications yet"}</h3>
                <p>
                  {type
                    ? "Nothing matches this filter. Try another type."
                    : "Low-attendance alerts, reminders and leave updates will show up here."}
                </p>
              </div>
            ) : (
              <ul className="nt-list">
                {items.map((n) => {
                  const meta = typeMeta(n.type);
                  const Icon = meta.icon;
                  const email = EMAIL_BADGE[n.emailStatus];
                  return (
                    <li key={n._id} className={`nt-row${n.isRead ? "" : " is-unread"}`}>
                      <span className={`nt-icon sev-${n.severity || "info"}`}>
                        <Icon size={17} />
                      </span>
                      <button type="button" className="nt-content" onClick={() => openItem(n)}>
                        <span className="nt-title-line">
                          {!n.isRead && <span className="nt-unread-dot" aria-label="Unread" />}
                          <span className="nt-title">{n.title}</span>
                        </span>
                        <span className="nt-message">{n.message}</span>
                        <span className="nt-meta">
                          <span title={fullTime(n.createdAt)}>{relativeTime(n.createdAt)}</span>
                          <span className="nt-meta-sep" aria-hidden="true" />
                          <span>{meta.label}</span>
                          {email && <span className={`ui-badge ${email.cls}`}>{email.label}</span>}
                        </span>
                      </button>
                      <span className="nt-row-actions">
                        {!n.isRead && (
                          <button
                            type="button"
                            className="ui-btn ui-btn-ghost ui-btn-sm ui-btn-icon"
                            onClick={() => markRead(n)}
                            title="Mark as read"
                            aria-label="Mark as read"
                          >
                            <Check size={16} />
                          </button>
                        )}
                        <button
                          type="button"
                          className="ui-btn ui-btn-ghost ui-btn-sm ui-btn-icon nt-delete"
                          onClick={() => remove(n)}
                          title="Delete"
                          aria-label="Delete notification"
                        >
                          <Trash2 size={16} />
                        </button>
                      </span>
                    </li>
                  );
                })}
              </ul>
            )}

            {pagination.total > 0 && (
              <div className="ui-pagination">
                <span>
                  Showing {firstIndex}–{lastIndex} of {pagination.total}
                </span>
                <div className="ui-pagination-controls">
                  <button
                    type="button"
                    className="ui-btn ui-btn-secondary ui-btn-sm"
                    onClick={() => setPage((p) => Math.max(1, p - 1))}
                    disabled={pagination.page <= 1 || loading}
                  >
                    <ChevronLeft size={15} />
                    Prev
                  </button>
                  <span className="nt-page-indicator">
                    Page {pagination.page} of {pagination.totalPages}
                  </span>
                  <button
                    type="button"
                    className="ui-btn ui-btn-secondary ui-btn-sm"
                    onClick={() => setPage((p) => Math.min(pagination.totalPages, p + 1))}
                    disabled={pagination.page >= pagination.totalPages || loading}
                  >
                    Next
                    <ChevronRight size={15} />
                  </button>
                </div>
              </div>
            )}
          </section>
        </div>
      </div>
    </div>
  );
}

