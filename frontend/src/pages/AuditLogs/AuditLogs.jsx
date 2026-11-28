import { useState, useEffect, useMemo, useCallback } from "react";
import { Link, useNavigate } from "react-router-dom";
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

// Action badge color styling helper
const getActionClass = (action = "") => {
  const act = action.toUpperCase();
  if (act.startsWith("EXPORT_")) return "action-export";
  if (act.includes("CREATE") || act.includes("REGISTER")) return "action-create";
  if (act.includes("UPDATE") || act.includes("EDIT")) return "action-update";
  if (act.includes("DELETE") || act.includes("ARCHIVE")) return "action-delete";
  if (act.includes("LOGIN") || act.includes("AUTH")) return "action-auth";
  if (act.includes("RECORD") || act.includes("MARK")) return "action-record";
  return "action-default";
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
      <div className="audit-logs-page">
        <div className="audit-access-denied">
          <span className="denied-icon">🔒</span>
          <h2>Access Restricted</h2>
          <p>
            The Institutional Audit Console and cryptographic security ledger are restricted strictly to system administrators.
          </p>
          <Link to="/dashboard" className="audit-back-btn">
            ← Return to Dashboard
          </Link>
        </div>
      </div>
    );
  }

  // Derive chain verification UI state
  // CRITICAL RULE: Green verified state MUST ONLY be shown when chainStatus?.verified === true, not verifying, and not errored.
  const isChainValid = chainStatus?.verified === true && !verifyingChain && !chainError;
  const isChainBroken = chainStatus && chainStatus.verified === false && !verifyingChain && !chainError;

  return (
    <div className="audit-logs-page">
      {/* Top Header */}
      <div className="audit-header">
        <div>
          <Link to="/dashboard" className="audit-back-btn">
            ← Back to Dashboard
          </Link>
          <h1>Institutional Audit Logs & Security Console</h1>
          <p>
            Tamper-evident append-only cryptographic security ledger with SHA-256 HMAC hash chaining
          </p>
        </div>

        <div className="audit-header-actions">
          <button
            type="button"
            className="audit-refresh-btn"
            onClick={triggerRefresh}
            disabled={loadingLogs || verifyingChain}
            title="Refresh logs and verify audit chain"
          >
            🔄 Refresh Ledger
          </button>
        </div>
      </div>

      {/* Real-Time Chain Verification Banner */}
      <div className="audit-verification-section">
        {verifyingChain ? (
          <div className="verification-banner verifying">
            <span className="verification-icon">⏳</span>
            <div className="verification-text">
              <strong>Verifying Cryptographic Chain Integrity...</strong>
              <p>Traversing audit records and validating sequential SHA-256 HMAC hash linkages</p>
            </div>
          </div>
        ) : chainError ? (
          <div className="verification-banner error">
            <span className="verification-icon">❌</span>
            <div className="verification-text">
              <strong>Chain Integrity Verification Inconclusive</strong>
              <p>Unable to verify cryptographic chain: {chainError}</p>
            </div>
            <button type="button" className="retry-verify-btn" onClick={triggerRefresh}>
              Retry Verification
            </button>
          </div>
        ) : isChainValid ? (
          <div className="verification-banner valid">
            <span className="verification-icon">🛡️</span>
            <div className="verification-text">
              <strong>Cryptographic Hash Chain Verified & Intact</strong>
              <p>
                Unbroken SHA-256 HMAC chain verified across {chainStatus.totalRecords ?? "all"} records up to sequence #{chainStatus.headSequence ?? "current"}. Head hash synchronized with AuditMetadata.
              </p>
            </div>
            <span className="verification-pill success">Verified Active</span>
          </div>
        ) : isChainBroken ? (
          <div className="verification-banner invalid">
            <span className="verification-icon">⚠️</span>
            <div className="verification-text">
              <strong>Audit Chain Integrity Anomaly Detected</strong>
              <p>
                {chainStatus.error || "A sequence continuity or hash linkage anomaly was identified."}
                {chainStatus.brokenAtSequence && ` (Broken at Sequence #${chainStatus.brokenAtSequence})`}
              </p>
            </div>
            <span className="verification-pill warning">Anomaly Reported</span>
          </div>
        ) : (
          <div className="verification-banner unknown">
            <span className="verification-icon">ℹ️</span>
            <div className="verification-text">
              <strong>Chain Verification Ready</strong>
              <p>Execute cryptographic verification to confirm hash continuity.</p>
            </div>
            <button type="button" className="retry-verify-btn" onClick={triggerRefresh}>
              Verify Now
            </button>
          </div>
        )}
      </div>

      {/* Filter Controls Card */}
      <div className="audit-filter-card">
        <div className="filter-card-header">
          <h3>Filter Audit Events</h3>
          <span className="records-count-badge">
            {pagination.total} Total Recorded Events
          </span>
        </div>

        <div className="audit-filters-grid">
          {/* Action Filter */}
          <div className="audit-filter-item">
            <label htmlFor="filter-audit-action">Event Action</label>
            <input
              id="filter-audit-action"
              type="text"
              placeholder="e.g. EXPORT_*, LOGIN, RECORD_ATTENDANCE"
              value={filterAction}
              onChange={(e) => {
                setFilterAction(e.target.value);
                setPage(1);
              }}
            />
          </div>

          {/* Entity Type Filter */}
          <div className="audit-filter-item">
            <label htmlFor="filter-audit-entity">Entity Type</label>
            <select
              id="filter-audit-entity"
              value={filterEntityType}
              onChange={(e) => {
                setFilterEntityType(e.target.value);
                setPage(1);
              }}
            >
              <option value="">All Entity Types</option>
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

          {/* Actor Role Filter */}
          <div className="audit-filter-item">
            <label htmlFor="filter-audit-role">Actor Role</label>
            <select
              id="filter-audit-role"
              value={filterActorRole}
              onChange={(e) => {
                setFilterActorRole(e.target.value);
                setPage(1);
              }}
            >
              <option value="">All Roles</option>
              <option value="admin">Administrator</option>
              <option value="teacher">Faculty / Teacher</option>
              <option value="student">Student</option>
              <option value="system">System / Worker</option>
              <option value="anonymous">Anonymous</option>
            </select>
          </div>

          {/* From Date */}
          <div className="audit-filter-item">
            <label htmlFor="filter-audit-start-date">From Date</label>
            <input
              id="filter-audit-start-date"
              type="date"
              value={filterStartDate}
              onChange={(e) => {
                setFilterStartDate(e.target.value);
                setPage(1);
              }}
            />
          </div>

          {/* To Date */}
          <div className="audit-filter-item">
            <label htmlFor="filter-audit-end-date">To Date</label>
            <input
              id="filter-audit-end-date"
              type="date"
              value={filterEndDate}
              onChange={(e) => {
                setFilterEndDate(e.target.value);
                setPage(1);
              }}
            />
          </div>
        </div>

        <div className="audit-filter-footer">
          <button
            type="button"
            className="audit-reset-btn"
            onClick={handleResetFilters}
          >
            Clear Filters
          </button>
          <div className="pagination-limit-selector">
            <label htmlFor="audit-limit-select">Show per page:</label>
            <select
              id="audit-limit-select"
              value={limit}
              onChange={(e) => {
                setLimit(Number(e.target.value));
                setPage(1);
              }}
            >
              <option value="25">25 records</option>
              <option value="50">50 records</option>
              <option value="100">100 records</option>
            </select>
          </div>
        </div>
      </div>

      {/* Error Alert */}
      {logsError && (
        <div className="audit-error-card">
          <span>⚠️</span>
          <p>{logsError}</p>
        </div>
      )}

      {/* Audit Logs Table */}
      <div className="audit-table-card">
        <div className="table-container">
          {loadingLogs ? (
            <div className="audit-loading">
              <div className="spinner"></div>
              <p>Loading immutable security records from MongoDB Atlas...</p>
            </div>
          ) : logs.length === 0 ? (
            <div className="audit-empty-state">
              <span className="empty-icon">📂</span>
              <h3>No Audit Records Found</h3>
              <p>No audit log events match the currently selected filter criteria.</p>
              <button
                type="button"
                className="audit-reset-btn"
                onClick={handleResetFilters}
              >
                Reset Filter Criteria
              </button>
            </div>
          ) : (
            <table className="audit-table">
              <thead>
                <tr>
                  <th>Seq #</th>
                  <th>Timestamp</th>
                  <th>Actor</th>
                  <th>Action</th>
                  <th>Target Entity</th>
                  <th>Current Hash (SHA-256)</th>
                  <th>Inspection</th>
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
                      className={selectedLog?._id === log._id ? "selected-row" : ""}
                    >
                      <td className="cell-sequence">
                        <strong>#{log.sequence}</strong>
                      </td>
                      <td className="cell-timestamp">
                        {formatTimestamp(log.timestamp)}
                      </td>
                      <td className="cell-actor">
                        <div className="actor-info">
                          <strong>{actorName}</strong>
                          <span className={`actor-role-pill role-${log.actorRole}`}>
                            {log.actorRole}
                          </span>
                        </div>
                        {actorEmail && <span className="actor-email">{actorEmail}</span>}
                      </td>
                      <td className="cell-action">
                        <span className={`action-badge ${getActionClass(log.action)}`}>
                          {log.action}
                        </span>
                      </td>
                      <td className="cell-entity">
                        <div className="entity-info">
                          <span className="entity-type">{log.entityType || "-"}</span>
                          {log.entityId && (
                            <span className="entity-id" title={log.entityId}>
                              ID: {String(log.entityId).slice(-6)}
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="cell-hash">
                        <code title={log.currentHash}>
                          {truncateHash(log.currentHash, 8)}
                        </code>
                      </td>
                      <td className="cell-inspect">
                        <button
                          type="button"
                          className="inspect-btn"
                          onClick={() => {
                            setSelectedLog(log);
                            setDrawerMode("structured");
                          }}
                          title="Inspect complete metadata and cryptographic hash linkages"
                        >
                          🔍 Inspect
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </div>

        {/* Pagination Controls */}
        {!loadingLogs && logs.length > 0 && (
          <div className="audit-pagination">
            <span className="pagination-info">
              Showing Page <strong>{pagination.page}</strong> of{" "}
              <strong>{pagination.totalPages}</strong> ({pagination.total} records)
            </span>

            <div className="pagination-buttons">
              <button
                type="button"
                className="page-btn"
                onClick={() => setPage(1)}
                disabled={page <= 1}
              >
                ⏮ First
              </button>
              <button
                type="button"
                className="page-btn"
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                disabled={page <= 1}
              >
                ◀ Previous
              </button>
              <span className="current-page-pill">{page}</span>
              <button
                type="button"
                className="page-btn"
                onClick={() => setPage((p) => Math.min(pagination.totalPages, p + 1))}
                disabled={page >= pagination.totalPages}
              >
                Next ▶
              </button>
              <button
                type="button"
                className="page-btn"
                onClick={() => setPage(pagination.totalPages)}
                disabled={page >= pagination.totalPages}
              >
                Last ⏭
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Dual-Mode Metadata Inspection Drawer */}
      {selectedLog && (
        <div className="audit-drawer-overlay" onClick={() => setSelectedLog(null)}>
          <div
            className="audit-drawer"
            onClick={(e) => e.stopPropagation()}
            role="dialog"
            aria-label="Audit Log Details"
          >
            {/* Drawer Header */}
            <div className="drawer-header">
              <div>
                <span className="drawer-subtitle">
                  Sequence #{selectedLog.sequence} &bull; Security Inspection
                </span>
                <h2>{selectedLog.action}</h2>
              </div>
              <button
                type="button"
                className="drawer-close-btn"
                onClick={() => setSelectedLog(null)}
                aria-label="Close drawer"
              >
                ✕
              </button>
            </div>

            {/* Drawer Content */}
            <div className="drawer-body">
              {/* Event Metadata Summary Cards */}
              <div className="drawer-summary-grid">
                <div className="summary-item">
                  <span className="summary-label">Timestamp</span>
                  <span className="summary-value">
                    {formatTimestamp(selectedLog.timestamp)}
                  </span>
                </div>
                <div className="summary-item">
                  <span className="summary-label">Actor</span>
                  <span className="summary-value">
                    {selectedLog.actorUserId?.name || selectedLog.actorRole || "System"} (
                    {selectedLog.actorRole})
                  </span>
                </div>
                <div className="summary-item">
                  <span className="summary-label">Target Entity</span>
                  <span className="summary-value">
                    {selectedLog.entityType || "-"}{" "}
                    {selectedLog.entityId ? `(#${selectedLog.entityId})` : ""}
                  </span>
                </div>
                <div className="summary-item">
                  <span className="summary-label">Record ID</span>
                  <span className="summary-value monospace">{selectedLog._id}</span>
                </div>
              </div>

              {/* Cryptographic Linkage Block */}
              <div className="drawer-crypto-block">
                <h3>🔐 Cryptographic Hash Linkage</h3>
                <div className="crypto-item">
                  <span className="crypto-label">Previous Hash (Sequence #{selectedLog.sequence - 1}):</span>
                  <code className="crypto-hash">{selectedLog.previousHash || "(Genesis Block - None)"}</code>
                </div>
                <div className="crypto-item">
                  <span className="crypto-label">Current Hash (SHA-256 HMAC):</span>
                  <code className="crypto-hash highlight">{selectedLog.currentHash}</code>
                </div>
              </div>

              {/* Metadata Inspection Panel with Dual-Mode Toggle */}
              <div className="drawer-metadata-panel">
                <div className="metadata-panel-header">
                  <h3>Event Payload Metadata</h3>
                  <div className="metadata-header-actions">
                    <div className="mode-toggle-group">
                      <button
                        type="button"
                        className={`mode-btn ${drawerMode === "structured" ? "active" : ""}`}
                        onClick={() => setDrawerMode("structured")}
                      >
                        Structured Table
                      </button>
                      <button
                        type="button"
                        className={`mode-btn ${drawerMode === "raw" ? "active" : ""}`}
                        onClick={() => setDrawerMode("raw")}
                      >
                        Raw JSON
                      </button>
                    </div>

                    <button
                      type="button"
                      className="copy-json-btn"
                      onClick={() => handleCopyJson(selectedLog.metadata || {})}
                      title="Copy JSON to clipboard"
                    >
                      {copySuccess ? "✓ Copied JSON!" : "📋 Copy JSON"}
                    </button>
                  </div>
                </div>

                {/* Structured View */}
                {drawerMode === "structured" && (
                  <div className="metadata-structured-container">
                    {!selectedLog.metadata ||
                    typeof selectedLog.metadata !== "object" ||
                    Object.keys(selectedLog.metadata).length === 0 ? (
                      <div className="empty-metadata-pill">
                        No additional metadata recorded
                      </div>
                    ) : (
                      <table className="metadata-table">
                        <thead>
                          <tr>
                            <th>Field Key</th>
                            <th>Field Value</th>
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
                                <td className="meta-key">{key}</td>
                                <td className={`meta-val ${isRedacted ? "meta-redacted" : ""}`}>
                                  {displayVal}
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    )}
                  </div>
                )}

                {/* Raw JSON View */}
                {drawerMode === "raw" && (
                  <div className="metadata-raw-container">
                    <pre className="json-code-block">
                      {JSON.stringify(selectedLog.metadata || {}, null, 2)}
                    </pre>
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
