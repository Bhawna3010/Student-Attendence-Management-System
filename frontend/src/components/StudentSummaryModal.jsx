import { useState, useEffect } from "react";
import { AlertCircle, History, X } from "lucide-react";
import { getAuthHeaders, API_BASE_URL } from "../utils/api";
import "./StudentSummaryModal.css";

function StudentSummaryModal({ studentId, onClose }) {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  useEffect(() => {
    let ignore = false;

    const fetchSummary = async () => {
      if (!studentId) return;
      setLoading(true);
      setError(null);

      try {
        const response = await fetch(
          `${API_BASE_URL}/api/attendance/student/${studentId}/summary`,
          { headers: getAuthHeaders() }
        );

        if (!response.ok) {
          const errData = await response.json().catch(() => ({}));
          throw new Error(errData.message || "Failed to load student summary.");
        }

        const result = await response.json();
        if (!ignore) {
          setData(result);
        }
      } catch (err) {
        if (!ignore) {
          setError(err.message || "An error occurred fetching summary.");
        }
      } finally {
        if (!ignore) {
          setLoading(false);
        }
      }
    };

    fetchSummary();

    return () => {
      ignore = true;
    };
  }, [studentId]);


  const student = data?.student;
  const overall = data?.overall;
  const isEligible = Boolean(overall?.isEligible);
  const overallPct = overall?.percentage || 0;
  const attended =
    overall?.attended ?? (overall?.present || 0) + (overall?.late || 0);

  const studentMeta = student
    ? [
        student.rollNo ? `Roll ${student.rollNo}` : null,
        student.className || "B.Tech CSE",
        student.section ? `Sec ${student.section}` : null,
        student.semester ? `Sem ${student.semester}` : null,
      ].filter(Boolean)
    : [];

  return (
    <div className="ui-modal-backdrop" onClick={onClose} role="dialog" aria-modal="true">
      <div
        className="ui-modal ui-modal-lg ssm-modal"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="ui-modal-header">
          <div className="ssm-title">
            {student ? (
              <span className="ui-avatar ssm-avatar">
                {student.name ? student.name.charAt(0).toUpperCase() : "S"}
              </span>
            ) : null}
            <div className="ssm-title-text">
              <h2>{student?.name || "Attendance summary"}</h2>
              <p>
                {studentMeta.length > 0
                  ? studentMeta.join(" · ")
                  : "Period-wise attendance and 75% eligibility"}
              </p>
              {student?.email && <p className="ssm-email">{student.email}</p>}
            </div>
          </div>
          <button
            type="button"
            className="ui-btn ui-btn-ghost ui-btn-icon"
            onClick={onClose}
            aria-label="Close"
            title="Close"
          >
            <X size={16} />
          </button>
        </div>

        <div className="ui-modal-body">
          {loading && (
            <div className="ui-loading">
              <span className="ui-spinner" />
              Loading attendance summary...
            </div>
          )}

          {error && (
            <div className="ui-alert ui-alert-danger" role="alert">
              <AlertCircle size={16} />
              <div className="ui-alert-body">
                <strong>Unable to load summary.</strong> {error}
              </div>
            </div>
          )}

          {!loading && !error && data && (
            <div className="ssm-content">
              {/* Overview stats */}
              <div className="ssm-stats">
                <div className="ui-stat">
                  <div className="ui-stat-top">
                    <span className="ui-stat-label">Overall attendance</span>
                    <span
                      className={`ui-badge ${
                        isEligible ? "ui-badge-success" : "ui-badge-danger"
                      }`}
                    >
                      {isEligible ? "Eligible" : "Defaulter"}
                    </span>
                  </div>
                  <span className="ui-stat-value">{overallPct}%</span>
                  <div className={`ui-progress ${isEligible ? "success" : "danger"}`}>
                    <span style={{ width: `${Math.min(100, Math.max(0, overallPct))}%` }} />
                  </div>
                </div>

                <div className="ui-stat">
                  <span className="ui-stat-label">Attended</span>
                  <span className="ui-stat-value">
                    {attended}
                    <span className="ssm-stat-of"> / {overall?.totalLectures || 0}</span>
                  </span>
                  <span className="ui-stat-hint">
                    {overall?.present || 0} present · {overall?.late || 0} late
                  </span>
                </div>

                <div className="ui-stat">
                  <span className="ui-stat-label">Absent</span>
                  <span className="ui-stat-value">{overall?.absent || 0}</span>
                  <span className="ui-stat-hint">{overall?.excused || 0} excused</span>
                </div>

                <div className="ui-stat">
                  <span className="ui-stat-label">
                    {isEligible ? "Can miss" : "Needed for 75%"}
                  </span>
                  <span className="ui-stat-value">
                    {isEligible
                      ? overall?.marginLectures || 0
                      : overall?.requiredLecturesTo75 || 0}
                  </span>
                  <span className="ui-stat-hint">
                    {isEligible
                      ? overall?.marginLectures > 0
                        ? "Lectures before dropping below 75%"
                        : "Maintain attendance to stay eligible"
                      : "Consecutive lectures to attend"}
                  </span>
                </div>
              </div>

              {/* Subject-wise breakdown */}
              <div className="ui-card">
                <div className="ui-card-header">
                  <h3>By subject</h3>
                </div>
                {data.subjectWise && data.subjectWise.length > 0 ? (
                  <div className="ui-table-wrap">
                    <table className="ui-table ssm-table">
                      <thead>
                        <tr>
                          <th>Subject</th>
                          <th>Type</th>
                          <th className="num">Conducted</th>
                          <th className="num">Attended</th>
                          <th className="num">Absent</th>
                          <th>Attendance</th>
                          <th>Status</th>
                        </tr>
                      </thead>
                      <tbody>
                        {data.subjectWise.map((sub, idx) => (
                          <tr key={sub.subject?.id || idx}>
                            <td>
                              <div className="ui-cell-primary">
                                {sub.subject?.name || "Subject"}
                              </div>
                              <div className="ui-cell-sub ui-mono">
                                {sub.subject?.code || "N/A"}
                              </div>
                            </td>
                            <td className="ssm-nowrap">{sub.subject?.type || "Theory"}</td>
                            <td className="num">{sub.totalLectures}</td>
                            <td className="num ssm-nowrap">
                              {sub.attended}
                              {sub.late > 0 && (
                                <span className="ssm-late"> ({sub.late} late)</span>
                              )}
                            </td>
                            <td className="num">{sub.absent}</td>
                            <td>
                              <div className="ssm-pct">
                                <div
                                  className={`ui-progress ${
                                    sub.isEligible ? "success" : "danger"
                                  }`}
                                >
                                  <span
                                    style={{
                                      width: `${Math.min(100, Math.max(0, sub.percentage || 0))}%`,
                                    }}
                                  />
                                </div>
                                <span className="ssm-pct-value">{sub.percentage}%</span>
                              </div>
                            </td>
                            <td>
                              {sub.isEligible ? (
                                <span className="ui-badge ui-badge-success">Eligible</span>
                              ) : (
                                <span
                                  className="ui-badge ui-badge-danger"
                                  title={`Need ${sub.requiredLecturesTo75} lecture(s)`}
                                >
                                  Defaulter (+{sub.requiredLecturesTo75})
                                </span>
                              )}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                ) : (
                  <div className="ui-empty ssm-empty">
                    <p>No period-wise attendance recorded for this student yet.</p>
                  </div>
                )}
              </div>

              {/* Legacy daily attendance (kept separate) */}
              {data.legacy && data.legacy.totalDays > 0 && (
                <div className="ui-card">
                  <div className="ui-card-header">
                    <div className="ssm-legacy-title">
                      <History size={16} />
                      <div>
                        <h3>Daily attendance (legacy)</h3>
                        <p>
                          Recorded before period-wise tracking. Not included in the
                          figures above.
                        </p>
                      </div>
                    </div>
                  </div>
                  <div className="ssm-legacy-grid">
                    <div className="ssm-legacy-item">
                      <span>Total days</span>
                      <strong>{data.legacy.totalDays}</strong>
                    </div>
                    <div className="ssm-legacy-item">
                      <span>Present</span>
                      <strong>{data.legacy.presentDays}</strong>
                    </div>
                    <div className="ssm-legacy-item">
                      <span>Absent</span>
                      <strong>{data.legacy.absentDays}</strong>
                    </div>
                    <div className="ssm-legacy-item">
                      <span>Rate</span>
                      <strong>{data.legacy.percentage}%</strong>
                    </div>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>

        <div className="ui-modal-footer">
          <button type="button" className="ui-btn ui-btn-secondary" onClick={onClose}>
            Close
          </button>
        </div>
      </div>
    </div>
  );
}

export default StudentSummaryModal;
