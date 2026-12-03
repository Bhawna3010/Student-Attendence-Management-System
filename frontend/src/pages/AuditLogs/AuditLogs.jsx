import { useState, useEffect, useMemo, useCallback } from "react";
import { Link, useNavigate } from "react-router-dom";
import {
  ShieldCheck,
  ShieldAlert,
  ShieldQuestion,
  RefreshCw,
  Search,
  Eye,
  Copy,
  Check,
  X,
  Lock,
  ChevronLeft,
  ChevronRight,
  ChevronsLeft,
  ChevronsRight,
  AlertCircle,
  FileSearch,
} from "lucide-react";
import { API_BASE_URL, getAuthHeaders, buildQueryString } from "../../utils/api";
import "./AuditLogs.css";

// Helper: Format ISO timestamp into human-readable date & time
const formatTimestamp = (isoStr) => {
  if (!isoStr) return "-";
  try {
    const d = new Date(isoStr);
    return d.toLocaleString("en-GB", {
      year: "numeric",
      month: "short",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      hour12: false,
    });
  } catch {
    return isoStr;
  }
};

// Helper: Truncate hash string for table display
const truncateHash = (hash, len = 12) => {
  if (!hash) return "-";
  if (hash.length <= len * 2) return hash;
  return `${hash.slice(0, len)}...${hash.slice(-len)}`;
};

// Action badge variant: neutral by default, failures danger, exports info
const getActionClass = (action = "") => {
  const act = action.toUpperCase();
  if (
    act.includes("FAIL") ||
    act.includes("DENIED") ||
    act.includes("ERROR") ||
    act.includes("REJECT")
  ) {
    return "ui-badge-danger";
  }
  if (act.startsWith("EXPORT_")) return "ui-badge-info";
  return "";
};

const ROLE_BADGE = {
  admin: "ui-badge-primary",
  teacher: "ui-badge-success",
  student: "ui-badge-info",
};

export default function AuditLogs() {
  const navigate = useNavigate();

  // Current logged in user
  const currentUser = useMemo(() => {
    try {
      return JSON.parse(localStorage.getItem("user") || "null");
    } catch {
      return null;
    }
  }, []);

  const isAdmin = currentUser?.role === "admin";

  // Audit Logs State
  const [logs, setLogs] = useState([]);
  const [loadingLogs, setLoadingLogs] = useState(true);
  const [logsError, setLogsError] = useState(null);

  // Pagination State
  const [page, setPage] = useState(1);
  const [limit, setLimit] = useState(25);
  const [pagination, setPagination] = useState({
    total: 0,
    page: 1,
    limit: 25,
    totalPages: 1,
  });

  // Filter States
  const [filterAction, setFilterAction] = useState("");
  const [filterEntityType, setFilterEntityType] = useState("");
  const [filterActorRole, setFilterActorRole] = useState("");
  const [filterStartDate, setFilterStartDate] = useState("");
  const [filterEndDate, setFilterEndDate] = useState("");
  const [refreshKey, setRefreshKey] = useState(0);

  // Chain Verification State
  const [chainStatus, setChainStatus] = useState(null);
  const [verifyingChain, setVerifyingChain] = useState(false);
  const [chainError, setChainError] = useState(null);

  // Drawer / Inspection State
  const [selectedLog, setSelectedLog] = useState(null);
  const [drawerMode, setDrawerMode] = useState("structured"); // "structured" | "raw"
  const [copySuccess, setCopySuccess] = useState(false);

  // 1. Fetch Cryptographic Chain Verification on mount and refresh
  useEffect(() => {
    let ignore = false;

    const runVerification = async () => {
      setVerifyingChain(true);
      setChainError(null);
      try {
        const res = await fetch(`${API_BASE_URL}/api/audit-logs/verify-chain`, {
          headers: getAuthHeaders(),
        });

        if (res.status === 401) {
          localStorage.removeItem("token");
          localStorage.removeItem("user");
          navigate("/", { replace: true });
          return;
        }

        if (!res.ok) {
          const errData = await res.json().catch(() => ({}));
          throw new Error(errData.error || errData.message || `HTTP ${res.status}`);
        }

        const data = await res.json();
        if (!ignore) {
          setChainStatus(data);
        }
      } catch (err) {
        if (!ignore) {
          console.error("Chain verification error:", err);
          setChainError(err.message || "Failed to verify chain integrity");
          setChainStatus({ verified: false, error: err.message });
        }
      } finally {
        if (!ignore) {
          setVerifyingChain(false);
        }
      }
    };

    runVerification();

    return () => {
      ignore = true;
    };
  }, [refreshKey, navigate]);

  const triggerRefresh = useCallback(() => {
    setRefreshKey((k) => k + 1);
  }, []);

  // 2. Fetch Paginated Audit Logs
  useEffect(() => {
    let ignore = false;

    const loadAuditLogs = async () => {
      setLoadingLogs(true);
      setLogsError(null);

      try {
        const queryParams = {
          page,
          limit,
        };
        if (filterAction) queryParams.action = filterAction;
        if (filterEntityType) queryParams.entityType = filterEntityType;
        if (filterActorRole) queryParams.actorRole = filterActorRole;
        if (filterStartDate) queryParams.startDate = filterStartDate;
        if (filterEndDate) queryParams.endDate = filterEndDate;

        const queryString = buildQueryString(queryParams);
        const url = `${API_BASE_URL}/api/audit-logs?${queryString}`;

        const res = await fetch(url, { headers: getAuthHeaders() });

        if (res.status === 401) {
          localStorage.removeItem("token");
          localStorage.removeItem("user");
          navigate("/", { replace: true });
          return;
        }

        if (res.status === 403) {
          if (!ignore) {
            setLogsError("Forbidden: Institutional Administrator privilege required.");
            setLoadingLogs(false);
          }
          return;
        }

        if (!res.ok) {
          const errData = await res.json().catch(() => ({}));
          throw new Error(errData.message || "Failed to fetch audit log records");
        }

        const data = await res.json();
        if (!ignore) {
          setLogs(data.logs || []);
          if (data.pagination) {
            setPagination(data.pagination);
          }
          setLoadingLogs(false);
        }
      } catch (err) {
        if (!ignore) {
          console.error("Fetch audit logs error:", err);
          setLogsError(err.message || "Error loading audit records");
          setLoadingLogs(false);
        }
      }
    };

    loadAuditLogs();

    return () => {
      ignore = true;
    };
  }, [page, limit, filterAction, filterEntityType, filterActorRole, filterStartDate, filterEndDate, refreshKey, navigate]);

  // Handle Filter Reset
  const handleResetFilters = () => {
    setFilterAction("");
    setFilterEntityType("");
    setFilterActorRole("");
    setFilterStartDate("");
    setFilterEndDate("");
    setPage(1);
    setRefreshKey((k) => k + 1);
  };

  // Safe Clipboard Copy Handler with Fallback
  const handleCopyJson = async (data) => {
    const jsonStr = JSON.stringify(data, null, 2);
    let copied = false;

    try {
      if (navigator.clipboard && typeof navigator.clipboard.writeText === "function") {
        await navigator.clipboard.writeText(jsonStr);
        copied = true;
      }
    } catch {
      // Fallback below
    }

    if (!copied) {
      try {
        const textArea = document.createElement("textarea");
        textArea.value = jsonStr;
        textArea.style.position = "fixed";
        textArea.style.left = "-999999px";
        textArea.style.top = "-999999px";
        document.body.appendChild(textArea);
        textArea.focus();
        textArea.select();
        copied = document.execCommand("copy");
        textArea.remove();
      } catch (err) {
        console.error("Clipboard copy fallback error:", err);
      }
    }

    if (copied) {
      setCopySuccess(true);
      setTimeout(() => setCopySuccess(false), 2000);
    }
  };

  if (!isAdmin) {
    return (
      <div className="audit-page">
        <div className="ui-card">
          <div className="ui-empty">
            <span className="ui-empty-icon">
              <Lock size={20} />
            </span>
            <h3>Access restricted</h3>
            <p>Audit logs are available to administrators only.</p>
            <Link to="/dashboard" className="ui-btn ui-btn-secondary ui-btn-sm audit-denied-link">
              Go to dashboard
            </Link>
          </div>
        </div>
      </div>
    );
  }

  // Derive chain verification UI state
  // CRITICAL RULE: Green verified state MUST ONLY be shown when chainStatus?.verified === true, not verifying, and not errored.
  const isChainValid = chainStatus?.verified === true && !verifyingChain && !chainError;
  const isChainBroken = chainStatus && chainStatus.verified === false && !verifyingChain && !chainError;

  const hasMetadata =
    selectedLog &&
    selectedLog.metadata &&
    typeof selectedLog.metadata === "object" &&
    Object.keys(selectedLog.metadata).length > 0;

  return (
    <div className="audit-page">
      <header className="ui-page-header">
        <div>
          <h1>Audit Logs</h1>
          <p>Read-only, tamper-evident record of system activity</p>
        </div>
        <div className="ui-page-actions">
          <button
            type="button"
            className="ui-btn ui-btn-secondary"
            onClick={triggerRefresh}
            disabled={loadingLogs || verifyingChain}
            title="Reload records and re-verify the chain"
          >
            <RefreshCw size={15} />
            Refresh
          </button>
        </div>
      </header>

      {/* Chain verification status */}
      <div
        className={`ui-card audit-chain ${
          isChainValid ? "is-valid" : isChainBroken || chainError ? "is-invalid" : ""
        }`}
      >
        {verifyingChain ? (
          <>
            <span className="audit-chain-icon neutral">
              <span className="ui-spinner" />
            </span>
            <div className="audit-chain-text">
              <strong>Verifying chain integrity...</strong>
              <span>Checking sequence continuity and hash links across all records.</span>
            </div>
          </>
        ) : chainError ? (
          <>
            <span className="audit-chain-icon danger">
              <ShieldAlert size={18} />
            </span>
            <div className="audit-chain-text">
              <strong>Verification could not complete</strong>
              <span>{chainError}</span>
            </div>
            <button
              type="button"
              className="ui-btn ui-btn-secondary ui-btn-sm"
              onClick={triggerRefresh}
            >
              <RefreshCw size={14} />
              Retry
            </button>
          </>
        ) : isChainValid ? (
          <>
            <span className="audit-chain-icon success">
              <ShieldCheck size={18} />
            </span>
            <div className="audit-chain-text">
              <strong>Chain verified</strong>
              <span>All hash links are intact.</span>
            </div>
            <dl className="audit-chain-meta">
              <div>
                <dt>Records verified</dt>
                <dd>{chainStatus.totalRecords ?? "All"}</dd>
              </div>
              <div>
                <dt>Latest sequence</dt>
                <dd className="ui-mono">#{chainStatus.latestSequence ?? chainStatus.headSequence ?? "-"}</dd>
              </div>
            </dl>
            <button
              type="button"
              className="ui-btn ui-btn-secondary ui-btn-sm"
              onClick={triggerRefresh}
            >
              <RefreshCw size={14} />
              Re-verify
            </button>
          </>
        ) : isChainBroken ? (
          <>
            <span className="audit-chain-icon danger">
              <ShieldAlert size={18} />
            </span>
            <div className="audit-chain-text">
              <strong>Integrity issue detected</strong>
              <span>
                {chainStatus.error || "A sequence gap or hash mismatch was found."}
                {chainStatus.brokenAtSequence &&
                  ` Broken at sequence #${chainStatus.brokenAtSequence}.`}
              </span>
            </div>
            <span className="ui-badge ui-badge-danger">Compromised</span>
            <button
              type="button"
              className="ui-btn ui-btn-secondary ui-btn-sm"
              onClick={triggerRefresh}
            >
              <RefreshCw size={14} />
              Re-verify
            </button>
          </>
        ) : (
          <>
            <span className="audit-chain-icon neutral">
              <ShieldQuestion size={18} />
            </span>
            <div className="audit-chain-text">
              <strong>Chain not yet verified</strong>
              <span>Run a verification to confirm hash continuity.</span>
            </div>
            <button
              type="button"
              className="ui-btn ui-btn-secondary ui-btn-sm"
              onClick={triggerRefresh}
            >
              Verify now
            </button>
          </>
        )}
      </div>

      {logsError && (
        <div className="ui-alert ui-alert-danger" role="alert">
          <AlertCircle size={16} />
          <div className="ui-alert-body">{logsError}</div>
        </div>
      )}

      {/* Ledger */}
      <div className="ui-card">
        <div className="ui-card-header">
          <div>
            <h2>Event ledger</h2>
            <p>{pagination.total} recorded events</p>
          </div>
          <span className="audit-readonly">
            <Lock size={13} />
            Read-only
          </span>
        </div>

        <div className="ui-toolbar audit-toolbar">
          <div className="ui-field audit-field-action">
            <label className="ui-label" htmlFor="filter-audit-action">
              Action
            </label>
            <div className="ui-search">
              <Search size={15} />
              <input
                id="filter-audit-action"
                type="text"
                className="ui-input"
                placeholder="e.g. LOGIN, EXPORT_*"
                value={filterAction}
                onChange={(e) => {
                  setFilterAction(e.target.value);
                  setPage(1);
                }}
              />
            </div>
          </div>

          <div className="ui-field">
            <label className="ui-label" htmlFor="filter-audit-entity">
              Entity type
            </label>
            <select
              id="filter-audit-entity"
              className="ui-select"
              value={filterEntityType}
              onChange={(e) => {
                setFilterEntityType(e.target.value);
                setPage(1);
              }}
            >
              <option value="">All entities</option>
              <option value="Attendance">Attendance</option>
              <option value="User">User</option>
              <option value="Student">Student</option>
              <option value="ClassSection">ClassSection</option>
              <option value="AcademicSession">AcademicSession</option>
              <option value="Subject">Subject</option>
              <option value="TimetableSlot">TimetableSlot</option>
              <option value="AuditMetadata">AuditMetadata</option>
            </select>
          </div>

          <div className="ui-field">
            <label className="ui-label" htmlFor="filter-audit-role">
              Actor role
            </label>
            <select
              id="filter-audit-role"
              className="ui-select"
              value={filterActorRole}
              onChange={(e) => {
                setFilterActorRole(e.target.value);
                setPage(1);
              }}
            >
              <option value="">All roles</option>
              <option value="admin">Admin</option>
              <option value="teacher">Teacher</option>
              <option value="student">Student</option>
              <option value="system">System</option>
              <option value="anonymous">Anonymous</option>
            </select>
          </div>

          <div className="ui-field audit-field-date">
            <label className="ui-label" htmlFor="filter-audit-start-date">
              From
            </label>
            <input
              id="filter-audit-start-date"
              type="date"
              className="ui-input"
              value={filterStartDate}
              onChange={(e) => {
                setFilterStartDate(e.target.value);
                setPage(1);
              }}
            />
          </div>

          <div className="ui-field audit-field-date">
            <label className="ui-label" htmlFor="filter-audit-end-date">
              To
            </label>
            <input
              id="filter-audit-end-date"
              type="date"
              className="ui-input"
              value={filterEndDate}
              onChange={(e) => {
                setFilterEndDate(e.target.value);
                setPage(1);
              }}
            />
          </div>

          <button
            type="button"
            className="ui-btn ui-btn-ghost audit-clear-btn"
            onClick={handleResetFilters}
          >
            Clear filters
          </button>
        </div>

        {loadingLogs ? (
          <div className="ui-loading">
            <span className="ui-spinner" />
            Loading audit records...
          </div>
        ) : logs.length === 0 ? (
          <div className="ui-empty">
            <span className="ui-empty-icon">
              <FileSearch size={20} />
            </span>
            <h3>No audit records found</h3>
            <p>No events match the current filters.</p>
            <button
              type="button"
              className="ui-btn ui-btn-secondary ui-btn-sm"
              onClick={handleResetFilters}
            >
              Reset filters
            </button>
          </div>
        ) : (
          <div className="ui-table-wrap">
            <table className="ui-table audit-table">
              <thead>
                <tr>
                  <th>Seq</th>
                  <th>Time</th>
                  <th>Action</th>
                  <th>Actor</th>
                  <th>Entity</th>
                  <th>Hash</th>
                  <th className="audit-col-view">
                    <span className="audit-sr-only">Details</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {logs.map((log) => {
                  const actor = log.actorUserId;
                  const actorName = actor?.name || log.actorRole || "System";
                  const actorEmail = actor?.email || "";

                  return (
                    <tr
                      key={log._id || log.sequence}
                      className={selectedLog?._id === log._id ? "is-selected" : ""}
                    >
                      <td className="ui-mono audit-seq">#{log.sequence}</td>
                      <td className="ui-muted audit-time">{formatTimestamp(log.timestamp)}</td>
                      <td>
                        <span className={`ui-badge audit-action ${getActionClass(log.action)}`}>
                          {log.action}
                        </span>
                      </td>
                      <td>
                        <div className="audit-actor">
                          <span className="ui-cell-primary">{actorName}</span>
                          {log.actorRole && (
                            <span
                              className={`ui-badge audit-role ${ROLE_BADGE[log.actorRole] || ""}`}
                            >
                              {log.actorRole}
                            </span>
                          )}
                        </div>
                        {actorEmail && <div className="ui-cell-sub">{actorEmail}</div>}
                      </td>
                      <td>
                        <div className="ui-cell-primary audit-entity-type">
                          {log.entityType || "-"}
                        </div>
                        {log.entityId && (
                          <div className="ui-cell-sub ui-mono" title={String(log.entityId)}>
                            ...{String(log.entityId).slice(-6)}
                          </div>
                        )}
                      </td>
                      <td>
                        <code className="ui-mono ui-muted audit-hash" title={(log.hash || log.currentHash)}>
                          {truncateHash((log.hash || log.currentHash), 8)}
                        </code>
                      </td>
                      <td className="audit-col-view">
                        <button
                          type="button"
                          className="ui-btn ui-btn-ghost ui-btn-icon"
                          onClick={() => {
                            setSelectedLog(log);
                            setDrawerMode("structured");
                          }}
                          title="View details"
                          aria-label={`View details for sequence ${log.sequence}`}
                        >
                          <Eye size={16} />
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}

        {!loadingLogs && logs.length > 0 && (
          <div className="ui-pagination">
            <div className="audit-page-info">
              <span>
                Page {pagination.page} of {pagination.totalPages} · {pagination.total} records
              </span>
              <label className="audit-limit">
                <span>Rows</span>
                <select
                  id="audit-limit-select"
                  className="ui-select"
                  value={limit}
                  onChange={(e) => {
                    setLimit(Number(e.target.value));
                    setPage(1);
                  }}
                >
                  <option value="25">25</option>
                  <option value="50">50</option>
                  <option value="100">100</option>
                </select>
              </label>
            </div>

            <div className="ui-pagination-controls">
              <button
                type="button"
                className="ui-btn ui-btn-secondary ui-btn-icon"
                onClick={() => setPage(1)}
                disabled={page <= 1}
                aria-label="First page"
                title="First page"
              >
                <ChevronsLeft size={16} />
              </button>
              <button
                type="button"
                className="ui-btn ui-btn-secondary ui-btn-icon"
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                disabled={page <= 1}
                aria-label="Previous page"
                title="Previous page"
              >
                <ChevronLeft size={16} />
              </button>
              <span className="audit-page-current">{page}</span>
              <button
                type="button"
                className="ui-btn ui-btn-secondary ui-btn-icon"
                onClick={() => setPage((p) => Math.min(pagination.totalPages, p + 1))}
                disabled={page >= pagination.totalPages}
                aria-label="Next page"
                title="Next page"
              >
                <ChevronRight size={16} />
              </button>
              <button
                type="button"
                className="ui-btn ui-btn-secondary ui-btn-icon"
                onClick={() => setPage(pagination.totalPages)}
                disabled={page >= pagination.totalPages}
                aria-label="Last page"
                title="Last page"
              >
                <ChevronsRight size={16} />
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Metadata inspector */}
      {selectedLog && (
        <div className="ui-modal-backdrop" onClick={() => setSelectedLog(null)}>
          <div
            className="ui-modal ui-modal-lg"
            onClick={(e) => e.stopPropagation()}
            role="dialog"
            aria-modal="true"
            aria-label="Audit log details"
          >
            <div className="ui-modal-header">
              <div className="audit-modal-title">
                <h2>{selectedLog.action}</h2>
                <p>
                  <span className="ui-mono">#{selectedLog.sequence}</span> ·{" "}
                  {formatTimestamp(selectedLog.timestamp)}
                </p>
              </div>
              <button
                type="button"
                className="ui-btn ui-btn-ghost ui-btn-icon"
                onClick={() => setSelectedLog(null)}
                aria-label="Close"
              >
                <X size={18} />
              </button>
            </div>

            <div className="ui-modal-body">
              <dl className="audit-kv">
                <div>
                  <dt>Actor</dt>
                  <dd>
                    {selectedLog.actorUserId?.name || selectedLog.actorRole || "System"}
                    {selectedLog.actorRole && (
                      <span className="ui-muted"> ({selectedLog.actorRole})</span>
                    )}
                  </dd>
                </div>
                <div>
                  <dt>Entity</dt>
                  <dd>
                    {selectedLog.entityType || "-"}
                    {selectedLog.entityId && (
                      <span className="ui-mono ui-muted"> {String(selectedLog.entityId)}</span>
                    )}
                  </dd>
                </div>
                <div>
                  <dt>Record ID</dt>
                  <dd className="ui-mono">{selectedLog._id}</dd>
                </div>
                <div>
                  <dt>Previous hash (#{selectedLog.sequence - 1})</dt>
                  <dd className="ui-mono audit-hash-full">
                    {selectedLog.previousHash || "None (genesis record)"}
                  </dd>
                </div>
                <div>
                  <dt>Current hash</dt>
                  <dd className="ui-mono audit-hash-full">{(selectedLog.hash || selectedLog.currentHash)}</dd>
                </div>
              </dl>

              <div className="audit-meta-head">
                <h3>Metadata</h3>
                <div className="audit-meta-actions">
                  <div className="ui-segmented" role="tablist">
                    <button
                      type="button"
                      role="tab"
                      aria-selected={drawerMode === "structured"}
                      className={drawerMode === "structured" ? "active" : ""}
                      onClick={() => setDrawerMode("structured")}
                    >
                      Structured
                    </button>
                    <button
                      type="button"
                      role="tab"
                      aria-selected={drawerMode === "raw"}
                      className={drawerMode === "raw" ? "active" : ""}
                      onClick={() => setDrawerMode("raw")}
                    >
                      Raw JSON
                    </button>
                  </div>
                  <button
                    type="button"
                    className="ui-btn ui-btn-secondary ui-btn-sm"
                    onClick={() => handleCopyJson(selectedLog.metadata || {})}
                    title="Copy JSON to clipboard"
                  >
                    {copySuccess ? <Check size={14} /> : <Copy size={14} />}
                    {copySuccess ? "Copied" : "Copy JSON"}
                  </button>
                </div>
              </div>

              {drawerMode === "structured" &&
                (!hasMetadata ? (
                  <div className="audit-meta-empty">No metadata recorded for this event.</div>
                ) : (
                  <div className="ui-table-wrap audit-meta-table-wrap">
                    <table className="ui-table audit-meta-table">
                      <thead>
                        <tr>
                          <th>Key</th>
                          <th>Value</th>
                        </tr>
                      </thead>
                      <tbody>
                        {Object.entries(selectedLog.metadata).map(([key, val]) => {
                          let displayVal = "";
                          if (val === null || val === undefined) {
                            displayVal = "null";
                          } else if (typeof val === "object") {
                            displayVal = JSON.stringify(val);
                          } else {
                            displayVal = String(val);
                          }

                          const isRedacted = displayVal === "[REDACTED]";

                          return (
                            <tr key={key}>
                              <td className="ui-mono audit-meta-key">{key}</td>
                              <td className="ui-mono audit-meta-val">
                                {isRedacted ? (
                                  <span className="ui-badge">Redacted</span>
                                ) : (
                                  displayVal
                                )}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                ))}

              {drawerMode === "raw" && (
                <pre className="ui-mono audit-json">
                  {JSON.stringify(selectedLog.metadata || {}, null, 2)}
                </pre>
              )}
            </div>

            <div className="ui-modal-footer audit-modal-footer">
              <span className="audit-readonly">
                <Lock size={13} />
                Audit records are append-only and cannot be edited or deleted.
              </span>
              <button
                type="button"
                className="ui-btn ui-btn-secondary"
                onClick={() => setSelectedLog(null)}
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
