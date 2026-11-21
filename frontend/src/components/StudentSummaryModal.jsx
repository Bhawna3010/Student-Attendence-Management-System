import { useState, useEffect } from "react";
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

  return (
    <div className="modal-backdrop" onClick={onClose} role="dialog" aria-modal="true">
      <div
        className="modal-container student-summary-modal"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="modal-header">
          <div className="modal-title-group">
            <span className="modal-badge-icon">📊</span>
            <div>
              <h2>Student Attendance Analytics</h2>
              <p>Period-wise academic performance and 75% eligibility check</p>
            </div>
          </div>
          <button className="modal-close-btn" onClick={onClose} aria-label="Close modal">
            ✕
          </button>
        </div>

        <div className="modal-body">
          {loading && (
            <div className="modal-loading-state">
              <div className="spinner"></div>
              <p>Loading attendance summary...</p>
            </div>
          )}

          {error && (
            <div className="modal-error-banner">
              <span>⚠️</span>
              <div>
                <strong>Unable to load summary</strong>
                <p>{error}</p>
              </div>
            </div>
          )}

          {!loading && !error && data && (
            <div className="summary-content">
              {/* Student Profile Card */}
              <div className="student-profile-strip">
                <div className="student-avatar-lg">
                  {data.student?.name ? data.student.name.charAt(0) : "S"}
                </div>
                <div className="student-details">
                  <h3>{data.student?.name}</h3>
                  <div className="student-tags">
                    <span className="tag">Roll No: {data.student?.rollNo}</span>
                    <span className="tag">Class: {data.student?.className || "B.Tech CSE"}</span>
                    {data.student?.section && (
                      <span className="tag">Sec {data.student.section}</span>
                    )}
                    {data.student?.semester && (
                      <span className="tag">Sem {data.student.semester}</span>
                    )}
                  </div>
                  <span className="student-email">{data.student?.email}</span>
                </div>

                {/* 75% Eligibility Badge */}
                <div
                  className={`eligibility-badge-card ${
                    data.overall?.isEligible ? "eligible" : "defaulter"
                  }`}
                >
                  <span className="badge-icon">
                    {data.overall?.isEligible ? "✅" : "⚠️"}
                  </span>
                  <div>
                    <h4>
                      {data.overall?.isEligible ? "75%+ Eligible" : "Attendance Defaulter"}
                    </h4>
                    <span className="rate-text">{data.overall?.percentage || 0}% Overall</span>
                    <p className="recovery-note">
                      {data.overall?.isEligible
                        ? data.overall.marginLectures > 0
                          ? `Can safely miss up to ${data.overall.marginLectures} lecture(s)`
                          : "Maintain attendance to remain eligible"
                        : `Must attend next ${data.overall?.requiredLecturesTo75 || 0} lecture(s) consecutively`}
                    </p>
                  </div>
                </div>
              </div>

              {/* Statistics Grid */}
              <div className="summary-metrics-grid">
                <div className="metric-box total">
                  <span className="metric-label">Total Conducted</span>
                  <span className="metric-val">{data.overall?.totalLectures || 0}</span>
                  <span className="metric-sub">Period Lectures</span>
                </div>
                <div className="metric-box present">
                  <span className="metric-label">Present</span>
                  <span className="metric-val">{data.overall?.present || 0}</span>
                  <span className="metric-sub">Attended Full</span>
                </div>
                <div className="metric-box late">
                  <span className="metric-label">Late</span>
                  <span className="metric-val">{data.overall?.late || 0}</span>
                  <span className="metric-sub">Attended Late</span>
                </div>
                <div className="metric-box absent">
                  <span className="metric-label">Absent</span>
                  <span className="metric-val">{data.overall?.absent || 0}</span>
                  <span className="metric-sub">Unattended</span>
                </div>
                <div className="metric-box excused">
                  <span className="metric-label">Excused</span>
                  <span className="metric-val">{data.overall?.excused || 0}</span>
                  <span className="metric-sub">Authorized</span>
                </div>
              </div>

              {/* Subject-Wise Breakdown */}
              <div className="summary-section">
                <h4>📚 Subject-Wise Attendance Breakdown</h4>
                {data.subjectWise && data.subjectWise.length > 0 ? (
                  <div className="table-wrapper">
                    <table className="summary-table">
                      <thead>
                        <tr>
                          <th>Subject</th>
                          <th>Type</th>
                          <th>Conducted</th>
                          <th>Attended</th>
                          <th>Absent</th>
                          <th>Percentage</th>
                          <th>75% Status</th>
                        </tr>
                      </thead>
                      <tbody>
                        {data.subjectWise.map((sub, idx) => (
                          <tr key={sub.subject?.id || idx}>
                            <td>
                              <strong>{sub.subject?.name || "Subject"}</strong>
                              <span className="sub-code-pill">
                                {sub.subject?.code || "N/A"}
                              </span>
                            </td>
                            <td>{sub.subject?.type || "Theory"}</td>
                            <td>{sub.totalLectures}</td>
                            <td>
                              <span className="count-green">{sub.attended}</span>
                              {sub.late > 0 && (
                                <small className="count-amber"> ({sub.late} late)</small>
                              )}
                            </td>
                            <td>
                              <span className="count-red">{sub.absent}</span>
                            </td>
                            <td>
                              <strong
                                className={
                                  sub.isEligible ? "text-success" : "text-danger"
                                }
                              >
                                {sub.percentage}%
                              </strong>
                            </td>
                            <td>
                              {sub.isEligible ? (
                                <span className="status-pill pill-eligible">Eligible</span>
                              ) : (
                                <span className="status-pill pill-defaulter" title={`Need ${sub.requiredLecturesTo75} lecture(s)`}>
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
                  <p className="empty-sub-text">
                    No period-wise attendance records logged for this student yet.
                  </p>
                )}
              </div>

              {/* Legacy Attendance (Visibly Separated) */}
              {data.legacy && data.legacy.totalDays > 0 && (
                <div className="legacy-section">
                  <div className="legacy-banner">
                    <span className="legacy-icon">📜</span>
                    <div>
                      <h5>Historical Daily Attendance (Pre-Period System)</h5>
                      <p>
                        Recorded under daily attendance tracking prior to Phase 2 academic integration. Kept separate from period calculations.
                      </p>
                    </div>
                  </div>
                  <div className="legacy-stats-row">
                    <div className="legacy-chip">
                      <span>Total Days</span>
                      <strong>{data.legacy.totalDays}</strong>
                    </div>
                    <div className="legacy-chip">
                      <span>Present Days</span>
                      <strong className="text-success">{data.legacy.presentDays}</strong>
                    </div>
                    <div className="legacy-chip">
                      <span>Absent Days</span>
                      <strong className="text-danger">{data.legacy.absentDays}</strong>
                    </div>
                    <div className="legacy-chip">
                      <span>Legacy Rate</span>
                      <strong>{data.legacy.percentage}%</strong>
                    </div>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>

        <div className="modal-footer">
          <button className="btn-secondary" onClick={onClose}>
            Close
          </button>
        </div>
      </div>
    </div>
  );
}

export default StudentSummaryModal;
