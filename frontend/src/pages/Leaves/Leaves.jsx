import { useCallback, useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import {
  AlertCircle,
  CalendarCheck,
  CalendarPlus,
  CalendarX,
  Check,
  CheckCircle2,
  Clock,
  Eye,
  Inbox,
  Search,
  X,
} from "lucide-react";
import { API_BASE_URL, getAuthHeaders, buildQueryString } from "../../utils/api";
import "./Leaves.css";

const LEAVE_TYPES = ["Medical", "Personal", "Family", "Event", "Other"];
const MAX_REASON = 500;
const STATUS_BADGE = {
  Pending: "ui-badge-warning",
  Approved: "ui-badge-success",
  Rejected: "ui-badge-danger",
  Cancelled: "",
};

const pad = (n) => String(n).padStart(2, "0");
const ymd = (offset = 0) => {
  const d = new Date();
  d.setDate(d.getDate() + offset);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
};
const formatDate = (s) => {
  if (!s) return "-";
  const [y, m, d] = String(s).slice(0, 10).split("-");
  return d ? `${d}/${m}/${y}` : s;
};
const formatDateTime = (s) => (s ? new Date(s).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" }) : "-");
const daysBetween = (from, to) => {
  if (!from || !to) return 0;
  const a = Date.UTC(+from.slice(0, 4), +from.slice(5, 7) - 1, +from.slice(8, 10));
  const b = Date.UTC(+to.slice(0, 4), +to.slice(5, 7) - 1, +to.slice(8, 10));
  return Math.round((b - a) / 86400000) + 1;
};
const dateRange = (l) => (l.fromDate === l.toDate ? formatDate(l.fromDate) : `${formatDate(l.fromDate)} – ${formatDate(l.toDate)}`);

function StatusBadge({ status }) {
  return <span className={`ui-badge ${STATUS_BADGE[status] || ""}`}>{status}</span>;
}

function Modal({ title, subtitle, onClose, children, footer, busy, size = "" }) {
  useEffect(() => {
    const onKey = (e) => e.key === "Escape" && !busy && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose, busy]);
  return (
    <div className="ui-modal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && !busy && onClose()}>
      <div className={`ui-modal ${size}`} role="dialog" aria-modal="true" aria-label={title}>
        <div className="ui-modal-header">
          <div>
            <h2>{title}</h2>
            {subtitle && <p>{subtitle}</p>}
          </div>
          <button type="button" className="ui-btn ui-btn-ghost ui-btn-icon" onClick={onClose} aria-label="Close" disabled={busy}>
            <X size={16} />
          </button>
        </div>
        <div className="ui-modal-body">{children}</div>
        {footer && <div className="ui-modal-footer">{footer}</div>}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------
// New leave request (students & parents)
// ---------------------------------------------------------------------
function NewLeaveModal({ isParent, childrenList, onClose, onCreated }) {
  const [studentId, setStudentId] = useState(childrenList[0]?.id || "");
  const [type, setType] = useState("Medical");
  const [fromDate, setFromDate] = useState(ymd(0));
  const [toDate, setToDate] = useState(ymd(0));
  const [reason, setReason] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(null);

  const days = daysBetween(fromDate, toDate);
  const minDate = ymd(-7);

  const submit = async (e) => {
    e.preventDefault();
    setError(null);
    if (isParent && !studentId) return setError("Choose which child this leave is for.");
    if (!fromDate || !toDate) return setError("Choose the leave dates.");
    if (fromDate > toDate) return setError("The end date must be on or after the start date.");
    if (days > 30) return setError("A leave request can cover at most 30 days.");
    if (fromDate < minDate) return setError("Leave cannot start more than 7 days in the past.");
    if (!reason.trim()) return setError("Please give a reason.");
    setSaving(true);
    try {
      const res = await fetch(`${API_BASE_URL}/api/leaves`, {
        method: "POST",
        headers: getAuthHeaders(),
        body: JSON.stringify({ studentId: isParent ? studentId : undefined, type, fromDate, toDate, reason: reason.trim() }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.message || "Could not submit the leave request.");
      onCreated(data.leave);
    } catch (err) {
      setError(err.message);
      setSaving(false);
    }
  };

  return (
    <Modal
      title="New leave request"
      subtitle="Your class teachers will be notified to review it."
      onClose={onClose}
      busy={saving}
      footer={
        <>
          <button type="button" className="ui-btn ui-btn-secondary" onClick={onClose} disabled={saving}>
            Cancel
          </button>
          <button type="submit" form="leave-form" className="ui-btn ui-btn-primary" disabled={saving}>
            {saving ? <span className="ui-spinner lv-btn-spinner" /> : <CalendarPlus size={15} />}
            Submit request
          </button>
        </>
      }
    >
      <form id="leave-form" className="lv-form" onSubmit={submit}>
        {error && (
          <div className="ui-alert ui-alert-danger" role="alert">
            <AlertCircle size={16} />
            <div className="ui-alert-body">{error}</div>
          </div>
        )}
        {isParent && (
          <div className="ui-field">
            <label className="ui-label" htmlFor="lv-child">Child</label>
            <select id="lv-child" className="ui-select" value={studentId} onChange={(e) => setStudentId(e.target.value)}>
              {childrenList.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name} ({c.rollNo})
                </option>
              ))}
            </select>
          </div>
        )}
        <div className="ui-field">
          <label className="ui-label" htmlFor="lv-type">Leave type</label>
          <select id="lv-type" className="ui-select" value={type} onChange={(e) => setType(e.target.value)}>
            {LEAVE_TYPES.map((t) => (
              <option key={t} value={t}>
                {t}
              </option>
            ))}
          </select>
        </div>
        <div className="lv-form-row">
          <div className="ui-field">
            <label className="ui-label" htmlFor="lv-from">From</label>
            <input
              id="lv-from"
              type="date"
              className="ui-input"
              value={fromDate}
              min={minDate}
              onChange={(e) => {
                setFromDate(e.target.value);
                if (toDate < e.target.value) setToDate(e.target.value);
              }}
            />
          </div>
          <div className="ui-field">
            <label className="ui-label" htmlFor="lv-to">To</label>
            <input id="lv-to" type="date" className="ui-input" value={toDate} min={fromDate || minDate} onChange={(e) => setToDate(e.target.value)} />
          </div>
        </div>
        <p className="ui-help">
          {days > 0 ? `${days} day${days === 1 ? "" : "s"}` : "Invalid range"} · up to 30 days, starting no earlier than {formatDate(minDate)}
        </p>
        <div className="ui-field">
          <label className="ui-label" htmlFor="lv-reason">Reason</label>
          <textarea
            id="lv-reason"
            className="ui-textarea"
            rows={4}
            maxLength={MAX_REASON}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            placeholder="Briefly explain the reason for the leave"
          />
          <span className={`ui-help lv-count ${reason.length >= MAX_REASON ? "limit" : ""}`}>
            {reason.length}/{MAX_REASON}
          </span>
        </div>
      </form>
    </Modal>
  );
}

// ---------------------------------------------------------------------
// Leave details (full reason, audit trail)
// ---------------------------------------------------------------------
function LeaveDetails({ leave }) {
  const st = leave.studentId || {};
  return (
    <dl className="lv-details">
      <div>
        <dt>Student</dt>
        <dd>
          {st.name} <span className="ui-mono ui-muted">{st.rollNo}</span>
          <div className="ui-cell-sub">{st.classSectionId?.name || st.className}</div>
        </dd>
      </div>
      <div>
        <dt>Dates</dt>
        <dd>
          {dateRange(leave)} · {leave.days} day{leave.days === 1 ? "" : "s"}
        </dd>
      </div>
      <div>
        <dt>Type</dt>
        <dd>{leave.type}</dd>
      </div>
      <div>
        <dt>Status</dt>
        <dd>
          <StatusBadge status={leave.status} />
        </dd>
      </div>
      <div className="wide">
        <dt>Reason</dt>
        <dd className="lv-reason-full">{leave.reason}</dd>
      </div>
      <div>
        <dt>Requested by</dt>
        <dd>
          {leave.requestedBy?.name || "-"} <span className="ui-muted">({leave.requesterRole})</span>
          <div className="ui-cell-sub">{formatDateTime(leave.createdAt)}</div>
        </dd>
      </div>
      {leave.reviewedBy && (
        <div>
          <dt>Reviewed by</dt>
          <dd>
            {leave.reviewedBy.name}
            <div className="ui-cell-sub">{formatDateTime(leave.reviewedAt)}</div>
          </dd>
        </div>
      )}
      {leave.reviewComment && (
        <div className="wide">
          <dt>Reviewer comment</dt>
          <dd className="lv-reason-full">{leave.reviewComment}</dd>
        </div>
      )}
      {leave.status === "Approved" && (
        <div className="wide">
          <dt>Attendance</dt>
          <dd>
            {leave.linkedAttendanceCount} absence record{leave.linkedAttendanceCount === 1 ? "" : "s"} marked as excused
          </dd>
        </div>
      )}
    </dl>
  );
}

// ---------------------------------------------------------------------
// Page
// ---------------------------------------------------------------------
export default function Leaves() {
  const navigate = useNavigate();
  const user = useMemo(() => {
    try {
      return JSON.parse(localStorage.getItem("user") || "null");
    } catch {
      return null;
    }
  }, []);
  const role = user?.role || "student";
  const myId = String(user?.id || user?._id || user?.userId || "");
  const isReviewer = role === "admin" || role === "teacher";
  const isParent = role === "parent";

  const logout = useCallback(() => {
    localStorage.removeItem("token");
    localStorage.removeItem("user");
    navigate("/", { replace: true });
  }, [navigate]);

  const [tab, setTab] = useState(isReviewer ? "Pending" : "All");
  const [leaves, setLeaves] = useState([]);
  const [loadedKey, setLoadedKey] = useState(null);
  const [stats, setStats] = useState(null);
  const [error, setError] = useState(null);
  const [notice, setNotice] = useState(null);
  const [reloadKey, setReloadKey] = useState(0);
  const [search, setSearch] = useState("");

  const [childrenList, setChildrenList] = useState([]);
  const [showNew, setShowNew] = useState(false);
  const [details, setDetails] = useState(null);
  const [decision, setDecision] = useState(null); // { leave, decision }
  const [comment, setComment] = useState("");
  const [busy, setBusy] = useState(false);
  const [decisionError, setDecisionError] = useState(null);

  const requestKey = `${tab}:${reloadKey}`;
  const loading = loadedKey !== requestKey && !error;

  // Leave list
  useEffect(() => {
    let ignore = false;
    const qs = buildQueryString({ status: tab === "All" ? "" : tab });
    fetch(`${API_BASE_URL}/api/leaves${qs ? `?${qs}` : ""}`, { headers: getAuthHeaders() })
      .then(async (res) => {
        if (res.status === 401) return logout();
        const data = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(data.message || "Could not load leave requests.");
        if (!ignore) {
          setLeaves(data.leaves || []);
          setLoadedKey(requestKey);
        }
      })
      .catch((err) => {
        if (!ignore) {
          setError(err.message);
          setLoadedKey(requestKey);
        }
      });
    return () => {
      ignore = true;
    };
  }, [tab, reloadKey, requestKey, logout]);

  // Counts
  useEffect(() => {
    let ignore = false;
    fetch(`${API_BASE_URL}/api/leaves/stats`, { headers: getAuthHeaders() })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => !ignore && data && setStats(data))
      .catch(() => {});
    return () => {
      ignore = true;
    };
  }, [reloadKey]);

  // Parent: linked children for the request form
  useEffect(() => {
    if (!isParent) return undefined;
    let ignore = false;
    fetch(`${API_BASE_URL}/api/parent/children`, { headers: getAuthHeaders() })
      .then((res) => (res.ok ? res.json() : { children: [] }))
      .then((data) => !ignore && setChildrenList(data.children || []))
      .catch(() => {});
    return () => {
      ignore = true;
    };
  }, [isParent]);

  const reload = () => {
    setError(null);
    setReloadKey((k) => k + 1);
  };

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return leaves;
    return leaves.filter((l) =>
      [l.studentId?.name, l.studentId?.rollNo, l.studentId?.classSectionId?.name, l.type, l.reason]
        .filter(Boolean)
        .some((v) => String(v).toLowerCase().includes(q))
    );
  }, [leaves, search]);

  const handleCancel = async (leave) => {
    if (!window.confirm(`Cancel your ${leave.type.toLowerCase()} leave request for ${dateRange(leave)}?`)) return;
    setNotice(null);
    setError(null);
    try {
      const res = await fetch(`${API_BASE_URL}/api/leaves/${leave._id}/cancel`, { method: "PUT", headers: getAuthHeaders() });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.message || "Could not cancel the request.");
      setNotice({ type: "success", text: "Leave request cancelled." });
      reload();
    } catch (err) {
      setError(err.message);
    }
  };

  const openDecision = (leave, value) => {
    setDetails(null);
    setComment("");
    setDecisionError(null);
    setDecision({ leave, decision: value });
  };

  const submitDecision = async () => {
    if (!decision) return;
    setBusy(true);
    setDecisionError(null);
    try {
      const res = await fetch(`${API_BASE_URL}/api/leaves/${decision.leave._id}/decision`, {
        method: "PUT",
        headers: getAuthHeaders(),
        body: JSON.stringify({ decision: decision.decision, comment: comment.trim() }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.message || "Could not save the decision.");
      const name = decision.leave.studentId?.name || "the student";
      setNotice({
        type: "success",
        text:
          decision.decision === "Approved"
            ? `Leave approved for ${name}. ${data.linkedAttendanceCount} attendance record${data.linkedAttendanceCount === 1 ? "" : "s"} excused.`
            : `Leave rejected for ${name}.`,
      });
      setDecision(null);
      reload();
    } catch (err) {
      setDecisionError(err.message);
    } finally {
      setBusy(false);
    }
  };

  const tabs = isReviewer
    ? [
        { key: "Pending", label: "Pending", count: stats?.pending },
        { key: "Approved", label: "Approved", count: stats?.approved },
        { key: "Rejected", label: "Rejected", count: stats?.rejected },
        { key: "All", label: "All", count: stats?.total },
      ]
    : [];

  const canRequest = !isReviewer && (!isParent || childrenList.length > 0);

  return (
    <div className="lv">
      <header className="ui-page-header">
        <div>
          <h1>Leave requests</h1>
          <p>
            {isReviewer
              ? "Review leave applications from students in your classes. Approved leave excuses matching absences."
              : isParent
              ? "Apply for leave on behalf of your children and track decisions."
              : "Apply for leave and track the status of your requests."}
          </p>
        </div>
        {!isReviewer && (
          <div className="ui-page-actions">
            <button type="button" className="ui-btn ui-btn-primary" onClick={() => setShowNew(true)} disabled={!canRequest}>
              <CalendarPlus size={15} />
              New leave request
            </button>
          </div>
        )}
      </header>

      {notice && (
        <div className="ui-alert ui-alert-success" role="status">
          <CheckCircle2 size={16} />
          <div className="ui-alert-body">{notice.text}</div>
          <button type="button" className="ui-alert-close" onClick={() => setNotice(null)} aria-label="Dismiss">
            <X size={14} />
          </button>
        </div>
      )}
      {error && (
        <div className="ui-alert ui-alert-danger" role="alert">
          <AlertCircle size={16} />
          <div className="ui-alert-body">{error}</div>
          <button type="button" className="ui-alert-close" onClick={() => setError(null)} aria-label="Dismiss">
            <X size={14} />
          </button>
        </div>
      )}

      {!isReviewer && stats && (
        <section className="ui-stat-grid lv-stats">
          <div className="ui-stat">
            <div className="ui-stat-top">
              <span className="ui-stat-label">Pending</span>
              <span className="ui-stat-icon warning">
                <Clock size={17} />
              </span>
            </div>
            <div className="ui-stat-value">{stats.pending}</div>
          </div>
          <div className="ui-stat">
            <div className="ui-stat-top">
              <span className="ui-stat-label">Approved</span>
              <span className="ui-stat-icon success">
                <CalendarCheck size={17} />
              </span>
            </div>
            <div className="ui-stat-value">{stats.approved}</div>
          </div>
          <div className="ui-stat">
            <div className="ui-stat-top">
              <span className="ui-stat-label">Rejected</span>
              <span className="ui-stat-icon danger">
                <CalendarX size={17} />
              </span>
            </div>
            <div className="ui-stat-value">{stats.rejected}</div>
          </div>
        </section>
      )}

      <div className="ui-card">
        {isReviewer ? (
          <div className="lv-controls">
            <div className="ui-tabs lv-tabs" role="tablist">
              {tabs.map((t) => (
                <button
                  key={t.key}
                  type="button"
                  role="tab"
                  aria-selected={tab === t.key}
                  className={`ui-tab ${tab === t.key ? "active" : ""}`}
                  onClick={() => {
                    setError(null);
                    setTab(t.key);
                  }}
                >
                  {t.label}
                  {t.count !== undefined && (
                    <span className={`ui-badge ${t.key === "Pending" && t.count > 0 ? "ui-badge-warning" : ""}`}>{t.count}</span>
                  )}
                </button>
              ))}
            </div>
            <div className="ui-search lv-search">
              <Search size={15} />
              <input
                className="ui-input"
                placeholder="Search student, roll no. or reason"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                aria-label="Search leave requests"
              />
            </div>
          </div>
        ) : (
          <div className="ui-card-header">
            <div>
              <h2>{isParent ? "Requests for your children" : "My requests"}</h2>
              <p>Leave history, newest first</p>
            </div>
          </div>
        )}

        {loading ? (
          <div className="ui-loading">
            <span className="ui-spinner" /> Loading leave requests...
          </div>
        ) : filtered.length === 0 ? (
          <div className="ui-empty">
            <span className="ui-empty-icon">
              <Inbox size={20} />
            </span>
            <h3>{isReviewer ? `No ${tab === "All" ? "" : tab.toLowerCase() + " "}requests` : "No leave requests yet"}</h3>
            <p>
              {isReviewer
                ? search
                  ? `Nothing matches "${search}".`
                  : "Leave applications from students in your classes will appear here."
                : isParent && childrenList.length === 0
                ? "No children are linked to your account yet. Contact the school administrator."
                : "Submit a request when you need to miss classes. Approved leave excuses your absences."}
            </p>
            {canRequest && (
              <button type="button" className="ui-btn ui-btn-secondary ui-btn-sm" onClick={() => setShowNew(true)}>
                <CalendarPlus size={14} /> New leave request
              </button>
            )}
          </div>
        ) : isReviewer ? (
          <div className="ui-table-wrap">
            <table className="ui-table lv-table">
              <thead>
                <tr>
                  <th>Student</th>
                  <th>Dates</th>
                  <th className="num">Days</th>
                  <th>Type</th>
                  <th>Reason</th>
                  <th>Requested by</th>
                  {tab !== "Pending" && <th>Status</th>}
                  <th className="lv-col-actions">Actions</th>
                </tr>
              </thead>
              <tbody>
                {filtered.map((l) => (
                  <tr key={l._id}>
                    <td className="lv-student">
                      <div className="ui-cell-primary">{l.studentId?.name || "Student"}</div>
                      <div className="ui-cell-sub ui-mono">{l.studentId?.rollNo}</div>
                      {l.studentId?.classSectionId?.name && (
                        <div className="ui-cell-sub lv-class" title={l.studentId.classSectionId.name}>
                          {l.studentId.classSectionId.name}
                        </div>
                      )}
                    </td>
                    <td className="lv-nowrap">{dateRange(l)}</td>
                    <td className="num">{l.days}</td>
                    <td>
                      <span className="ui-badge">{l.type}</span>
                    </td>
                    <td className="lv-reason">
                      <button type="button" className="lv-reason-btn" onClick={() => setDetails(l)} title="View full reason">
                        {l.reason}
                      </button>
                    </td>
                    <td>
                      <div>{l.requestedBy?.name || "-"}</div>
                      <div className="ui-cell-sub lv-cap">{l.requesterRole}</div>
                    </td>
                    {tab !== "Pending" && (
                      <td>
                        <StatusBadge status={l.status} />
                        {l.reviewedBy && <div className="ui-cell-sub">by {l.reviewedBy.name}</div>}
                      </td>
                    )}
                    <td className="lv-col-actions">
                      <div className="lv-actions">
                        {l.status === "Pending" && (
                          <>
                            <button type="button" className="ui-btn ui-btn-success ui-btn-sm" onClick={() => openDecision(l, "Approved")}>
                              <Check size={14} /> Approve
                            </button>
                            <button type="button" className="ui-btn ui-btn-danger-outline ui-btn-sm" onClick={() => openDecision(l, "Rejected")}>
                              <X size={14} /> Reject
                            </button>
                          </>
                        )}
                        <button type="button" className="ui-btn ui-btn-ghost ui-btn-sm ui-btn-icon" onClick={() => setDetails(l)} aria-label="View details" title="Details">
                          <Eye size={14} />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="ui-table-wrap">
            <table className="ui-table lv-table">
              <thead>
                <tr>
                  {isParent && <th>Child</th>}
                  <th>Dates</th>
                  <th className="num">Days</th>
                  <th>Type</th>
                  <th>Status</th>
                  <th>Reviewer comment</th>
                  <th className="lv-col-actions">Actions</th>
                </tr>
              </thead>
              <tbody>
                {filtered.map((l) => (
                  <tr key={l._id}>
                    {isParent && (
                      <td>
                        <div className="ui-cell-primary">{l.studentId?.name}</div>
                        <div className="ui-cell-sub ui-mono">{l.studentId?.rollNo}</div>
                      </td>
                    )}
                    <td className="lv-nowrap">
                      {dateRange(l)}
                      <div className="ui-cell-sub">Submitted {formatDate(l.createdAt)}</div>
                    </td>
                    <td className="num">{l.days}</td>
                    <td>
                      <span className="ui-badge">{l.type}</span>
                    </td>
                    <td>
                      <StatusBadge status={l.status} />
                      {l.status === "Approved" && l.linkedAttendanceCount > 0 && (
                        <div className="ui-cell-sub">{l.linkedAttendanceCount} absences excused</div>
                      )}
                    </td>
                    <td className="lv-comment">
                      {l.reviewComment ? (
                        <>
                          <div className="lv-clamp">{l.reviewComment}</div>
                          {l.reviewedBy && <div className="ui-cell-sub">{l.reviewedBy.name}</div>}
                        </>
                      ) : (
                        <span className="ui-muted">{l.reviewedBy ? `Reviewed by ${l.reviewedBy.name}` : "—"}</span>
                      )}
                    </td>
                    <td className="lv-col-actions">
                      <div className="lv-actions">
                        {l.status === "Pending" && String(l.requestedBy?._id) === myId && (
                          <button type="button" className="ui-btn ui-btn-danger-outline ui-btn-sm" onClick={() => handleCancel(l)}>
                            Cancel
                          </button>
                        )}
                        <button type="button" className="ui-btn ui-btn-ghost ui-btn-sm ui-btn-icon" onClick={() => setDetails(l)} aria-label="View details" title="Details">
                          <Eye size={14} />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {showNew && (
        <NewLeaveModal
          isParent={isParent}
          childrenList={childrenList}
          onClose={() => setShowNew(false)}
          onCreated={(leave) => {
            setShowNew(false);
            setNotice({ type: "success", text: `Leave request submitted for ${dateRange(leave)}. You'll be notified once it is reviewed.` });
            setTab("All");
            reload();
          }}
        />
      )}

      {details && (
        <Modal
          title="Leave request"
          subtitle={`${details.type} leave · submitted ${formatDate(details.createdAt)}`}
          onClose={() => setDetails(null)}
          footer={
            isReviewer && details.status === "Pending" ? (
              <>
                <button type="button" className="ui-btn ui-btn-danger-outline" onClick={() => openDecision(details, "Rejected")}>
                  <X size={14} /> Reject
                </button>
                <button type="button" className="ui-btn ui-btn-success" onClick={() => openDecision(details, "Approved")}>
                  <Check size={14} /> Approve
                </button>
              </>
            ) : (
              <button type="button" className="ui-btn ui-btn-secondary" onClick={() => setDetails(null)}>
                Close
              </button>
            )
          }
        >
          <LeaveDetails leave={details} />
        </Modal>
      )}

      {decision && (
        <Modal
          title={decision.decision === "Approved" ? "Approve leave" : "Reject leave"}
          subtitle={`${decision.leave.studentId?.name} · ${dateRange(decision.leave)} (${decision.leave.days} day${decision.leave.days === 1 ? "" : "s"})`}
          onClose={() => setDecision(null)}
          busy={busy}
          footer={
            <>
              <button type="button" className="ui-btn ui-btn-secondary" onClick={() => setDecision(null)} disabled={busy}>
                Cancel
              </button>
              <button
                type="button"
                className={`ui-btn ${decision.decision === "Approved" ? "ui-btn-success" : "ui-btn-danger"}`}
                onClick={submitDecision}
                disabled={busy}
              >
                {busy ? <span className="ui-spinner lv-btn-spinner" /> : decision.decision === "Approved" ? <Check size={14} /> : <X size={14} />}
                {decision.decision === "Approved" ? "Approve" : "Reject"}
              </button>
            </>
          }
        >
          {decisionError && (
            <div className="ui-alert ui-alert-danger" role="alert">
              <AlertCircle size={16} />
              <div className="ui-alert-body">{decisionError}</div>
            </div>
          )}
          <div className="lv-decision-reason">
            <span className="ui-badge">{decision.leave.type}</span>
            <p>{decision.leave.reason}</p>
          </div>
          {decision.decision === "Approved" && (
            <p className="ui-help lv-decision-note">
              Existing absences of this student between {formatDate(decision.leave.fromDate)} and {formatDate(decision.leave.toDate)} will be
              marked as Excused.
            </p>
          )}
          <div className="ui-field">
            <label className="ui-label" htmlFor="lv-comment">Comment (optional)</label>
            <textarea
              id="lv-comment"
              className="ui-textarea"
              rows={3}
              maxLength={MAX_REASON}
              value={comment}
              onChange={(e) => setComment(e.target.value)}
              placeholder={decision.decision === "Approved" ? "e.g. Get well soon" : "Let the student know why"}
            />
          </div>
        </Modal>
      )}
    </div>
  );
}
