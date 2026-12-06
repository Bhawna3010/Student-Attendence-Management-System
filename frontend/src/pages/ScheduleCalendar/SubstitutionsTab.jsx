import { useEffect, useState } from "react";
import { ArrowRight, CircleAlert, Repeat, XCircle } from "lucide-react";
import { addDays, apiRequest, formatLongDate, todayYmd } from "./scheduleUtils";

const FILTERS = [
  { key: "upcoming", label: "Upcoming" },
  { key: "past", label: "Past" },
  { key: "all", label: "All" },
];

export default function SubstitutionsTab({ isAdmin, userId, onNotice }) {
  const [filter, setFilter] = useState("upcoming");
  const [rows, setRows] = useState([]);
  const [loadedKey, setLoadedKey] = useState("");
  const [error, setError] = useState("");
  const [reload, setReload] = useState(0);
  const [busyId, setBusyId] = useState("");
  const today = todayYmd();
  const requestKey = `${filter}#${reload}`;
  const loading = loadedKey !== requestKey;

  useEffect(() => {
    let ignore = false;
    const query = filter === "upcoming" ? { from: today } : filter === "past" ? { to: addDays(today, -1) } : {};
    apiRequest("/api/substitutions", { query })
      .then((data) => {
        if (ignore) return;
        const list = Array.isArray(data) ? data : [];
        if (filter === "past") list.reverse();
        setRows(list);
        setError("");
        setLoadedKey(requestKey);
      })
      .catch((err) => {
        if (ignore) return;
        setError(err.message || "Could not load substitutions.");
        setLoadedKey(requestKey);
      });
    return () => {
      ignore = true;
    };
  }, [filter, requestKey, today]);

  const cancel = async (row) => {
    if (!window.confirm(`Cancel the substitution for ${row.subject?.name} (${row.class?.name}) on ${formatLongDate(row.date)}?`)) return;
    setBusyId(row.id);
    try {
      const data = await apiRequest(`/api/substitutions/${row.id}/cancel`, { method: "PUT" });
      onNotice?.(data.message || "Substitution cancelled.");
      setReload((n) => n + 1);
    } catch (err) {
      setError(err.message || "Could not cancel substitution.");
    } finally {
      setBusyId("");
    }
  };

  return (
    <div className="ui-card">
      <div className="ui-card-header">
        <div>
          <h3>Substitutions</h3>
          <p>{isAdmin ? "Every substitute assignment across classes." : "Lectures you are covering, and yours that are covered."}</p>
        </div>
        <div className="ui-segmented" role="tablist" aria-label="Substitution period">
          {FILTERS.map((f) => (
            <button
              key={f.key}
              type="button"
              role="tab"
              aria-selected={filter === f.key}
              className={filter === f.key ? "active" : ""}
              onClick={() => setFilter(f.key)}
            >
              {f.label}
            </button>
          ))}
        </div>
      </div>

      {error && (
        <div className="sc-card-alert">
          <div className="ui-alert ui-alert-danger" role="alert">
            <CircleAlert size={16} />
            <div className="ui-alert-body">{error}</div>
          </div>
        </div>
      )}

      {loading ? (
        <div className="ui-loading">
          <span className="ui-spinner" /> Loading substitutions...
        </div>
      ) : rows.length === 0 ? (
        <div className="ui-empty">
          <div className="ui-empty-icon">
            <Repeat size={20} />
          </div>
          <h3>No substitutions</h3>
          <p>
            {filter === "upcoming"
              ? "Nothing scheduled ahead."
              : filter === "past"
              ? "No past substitutions recorded."
              : "No substitutions recorded yet."}
            {isAdmin ? " Open a lecture in the Calendar tab to assign a substitute." : ""}
          </p>
        </div>
      ) : (
        <div className="ui-table-wrap">
          <table className="ui-table sc-sub-table">
            <thead>
              <tr>
                <th>Date</th>
                <th>Period</th>
                <th>Class</th>
                <th>Subject</th>
                <th>Original → Substitute</th>
                <th>Room</th>
                <th>Reason</th>
                <th>Status</th>
                {isAdmin && <th className="sc-col-actions" aria-label="Actions" />}
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => {
                const mineAsSub = String(row.substituteTeacher?.id) === String(userId);
                return (
                  <tr key={row.id} className={row.status === "Cancelled" ? "sc-row-muted" : ""}>
                    <td>
                      <div className="ui-cell-primary">{formatLongDate(row.date)}</div>
                      {row.date === today && <div className="ui-cell-sub">Today</div>}
                    </td>
                    <td>
                      <div className="ui-cell-primary">{row.periodName}</div>
                      <div className="ui-cell-sub sc-time">{row.startTime ? `${row.startTime} – ${row.endTime}` : ""}</div>
                    </td>
                    <td>{row.class?.name}</td>
                    <td>
                      <div className="ui-cell-primary">{row.subject?.name}</div>
                      <div className="ui-cell-sub ui-mono">{row.subject?.code}</div>
                    </td>
                    <td>
                      <span className="sc-swap">
                        <span>{row.originalTeacher?.name}</span>
                        <ArrowRight size={13} />
                        <strong>{row.substituteTeacher?.name}</strong>
                        {!isAdmin && mineAsSub && <span className="ui-badge ui-badge-primary">You</span>}
                      </span>
                    </td>
                    <td>
                      {row.roomNo}
                      {row.roomOverride && <div className="ui-cell-sub">moved from {row.originalRoomNo}</div>}
                    </td>
                    <td className="sc-reason">{row.reason || <span className="sc-muted">—</span>}</td>
                    <td>
                      <span className={`ui-badge ${row.status === "Active" ? "ui-badge-success" : ""}`}>{row.status}</span>
                    </td>
                    {isAdmin && (
                      <td className="sc-col-actions">
                        {row.status === "Active" && row.date >= today && (
                          <button
                            type="button"
                            className="ui-btn ui-btn-ghost ui-btn-sm sc-btn-cancel"
                            onClick={() => cancel(row)}
                            disabled={busyId === row.id}
                          >
                            <XCircle size={14} />
                            Cancel
                          </button>
                        )}
                      </td>
                    )}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
