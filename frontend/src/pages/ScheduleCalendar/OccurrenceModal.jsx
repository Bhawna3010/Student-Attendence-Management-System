import { useEffect, useState } from "react";
import {
  BookOpen,
  CalendarDays,
  CheckCircle2,
  CircleAlert,
  Clock,
  MapPin,
  School,
  User,
  UserCheck,
  X,
} from "lucide-react";
import { apiRequest, formatLongDate, todayYmd } from "./scheduleUtils";

/**
 * Details of one dated lecture. Admins can assign a substitute (conflict-free
 * teachers only, optional free-room override) or cancel an existing one.
 */
export default function OccurrenceModal({ occurrence, isAdmin, onClose, onChanged }) {
  const o = occurrence;
  const hasSub = Boolean(o.substitution);
  const canAssign = isAdmin && !hasSub;

  const [loading, setLoading] = useState(canAssign);
  const [teachers, setTeachers] = useState([]);
  const [unavailable, setUnavailable] = useState([]);
  const [freeRooms, setFreeRooms] = useState([]);
  const [selectedTeacher, setSelectedTeacher] = useState("");
  const [reason, setReason] = useState("");
  const [roomNo, setRoomNo] = useState("");
  const [showBusy, setShowBusy] = useState(false);
  const [error, setError] = useState("");
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (!canAssign) return undefined;
    let ignore = false;
    Promise.all([
      apiRequest("/api/substitutions/available-teachers", { query: { timetableSlotId: o.slotId, date: o.date } }),
      apiRequest("/api/substitutions/rooms/availability", { query: { date: o.date, periodNumber: o.periodNumber } }),
    ])
      .then(([avail, rooms]) => {
        if (ignore) return;
        setTeachers(avail.teachers || []);
        setUnavailable(avail.unavailable || []);
        setFreeRooms((rooms.rooms || []).filter((r) => r.status === "free" && r.roomStatus === "Active"));
        if (avail.teachers?.length) setSelectedTeacher(String(avail.teachers[0].id));
      })
      .catch((err) => {
        if (!ignore) setError(err.message || "Could not load available teachers.");
      })
      .finally(() => {
        if (!ignore) setLoading(false);
      });
    return () => {
      ignore = true;
    };
  }, [canAssign, o.slotId, o.date, o.periodNumber]);

  useEffect(() => {
    const onKey = (e) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const handleAssign = async (e) => {
    e.preventDefault();
    if (!selectedTeacher) {
      setError("Choose a substitute teacher.");
      return;
    }
    setSubmitting(true);
    setError("");
    try {
      const data = await apiRequest("/api/substitutions", {
        method: "POST",
        body: { timetableSlotId: o.slotId, date: o.date, substituteTeacherId: selectedTeacher, reason, roomNo: roomNo || undefined },
      });
      onChanged(data.message || "Substitute assigned.");
    } catch (err) {
      setError(err.message || "Could not assign substitute.");
      setSubmitting(false);
    }
  };

  const handleCancel = async () => {
    if (!window.confirm(`Cancel the substitution for ${o.subject?.name} on ${formatLongDate(o.date)}? ${o.originalTeacher?.name} will take the lecture again.`)) return;
    setSubmitting(true);
    setError("");
    try {
      const data = await apiRequest(`/api/substitutions/${o.substitution.id}/cancel`, { method: "PUT" });
      onChanged(data.message || "Substitution cancelled.");
    } catch (err) {
      setError(err.message || "Could not cancel substitution.");
      setSubmitting(false);
    }
  };

  const isPast = o.date < todayYmd();

  return (
    <div className="ui-modal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="ui-modal ui-modal-lg" role="dialog" aria-modal="true" aria-labelledby="sc-occ-title">
        <div className="ui-modal-header">
          <div>
            <h2 id="sc-occ-title">{o.subject?.name || "Lecture"}</h2>
            <p>
              {formatLongDate(o.date)} · Period {o.periodNumber}
              {o.startTime ? ` (${o.startTime} – ${o.endTime})` : ""}
            </p>
          </div>
          <button type="button" className="ui-btn ui-btn-ghost ui-btn-icon ui-btn-sm" onClick={onClose} aria-label="Close">
            <X size={16} />
          </button>
        </div>

        <form onSubmit={handleAssign} className="sc-modal-form">
          <div className="ui-modal-body">
            {error && (
              <div className="ui-alert ui-alert-danger" role="alert">
                <CircleAlert size={16} />
                <div className="ui-alert-body">{error}</div>
              </div>
            )}

            <dl className="sc-details">
              <div>
                <dt><BookOpen size={14} /> Subject</dt>
                <dd>
                  {o.subject?.name} <span className="ui-mono sc-muted">{o.subject?.code}</span>
                </dd>
              </div>
              <div>
                <dt><School size={14} /> Class</dt>
                <dd>{o.class?.name}</dd>
              </div>
              <div>
                <dt><User size={14} /> Teacher</dt>
                <dd>
                  {o.teacher?.name}
                  {hasSub && <span className="sc-muted"> (for {o.originalTeacher?.name})</span>}
                </dd>
              </div>
              <div>
                <dt><MapPin size={14} /> Room</dt>
                <dd>
                  {o.roomNo}
                  {o.substitution?.roomNo && <span className="sc-muted"> (moved from {o.originalRoomNo})</span>}
                </dd>
              </div>
              <div>
                <dt><CalendarDays size={14} /> Status</dt>
                <dd className="sc-badges">
                  {hasSub ? <span className="ui-badge ui-badge-warning">Substitute</span> : <span className="ui-badge">Regular</span>}
                  {o.attendanceMarked ? (
                    <span className="ui-badge ui-badge-success"><CheckCircle2 size={12} /> Attendance marked</span>
                  ) : (
                    <span className="ui-badge">Attendance not marked</span>
                  )}
                </dd>
              </div>
              {hasSub && o.substitution.reason && (
                <div>
                  <dt><Clock size={14} /> Reason</dt>
                  <dd>{o.substitution.reason}</dd>
                </div>
              )}
            </dl>

            {canAssign && (
              <div className="sc-assign">
                <h3 className="sc-section-title">Assign substitute</h3>
                {isPast && (
                  <div className="ui-alert ui-alert-warning">
                    <CircleAlert size={16} />
                    <div className="ui-alert-body">This lecture is in the past. Assigning a substitute records it retroactively.</div>
                  </div>
                )}
                {loading ? (
                  <div className="ui-loading"><span className="ui-spinner" /> Checking who is free...</div>
                ) : (
                  <>
                    {teachers.length === 0 ? (
                      <div className="ui-alert ui-alert-warning">
                        <CircleAlert size={16} />
                        <div className="ui-alert-body">No teacher is free during this period.</div>
                      </div>
                    ) : (
                      <div className="sc-teacher-list" role="radiogroup" aria-label="Available teachers">
                        {teachers.map((t) => {
                          const id = String(t.id);
                          return (
                            <label key={id} className={`sc-teacher-option ${selectedTeacher === id ? "selected" : ""}`}>
                              <input
                                type="radio"
                                name="sc-substitute"
                                value={id}
                                checked={selectedTeacher === id}
                                onChange={() => setSelectedTeacher(id)}
                              />
                              <span className="sc-teacher-main">
                                <span className="sc-teacher-name">{t.name}</span>
                                <span className="sc-teacher-email">{t.email}</span>
                              </span>
                              <span className="sc-teacher-tags">
                                {t.teachesSubject && <span className="ui-badge ui-badge-success">Teaches this subject</span>}
                                <span className="ui-badge">{t.weeklyLoad} lectures/week</span>
                              </span>
                            </label>
                          );
                        })}
                      </div>
                    )}

                    {unavailable.length > 0 && (
                      <div className="sc-busy">
                        <button type="button" className="sc-link-btn" onClick={() => setShowBusy((v) => !v)}>
                          {showBusy ? "Hide" : "Show"} {unavailable.length} busy {unavailable.length === 1 ? "teacher" : "teachers"}
                        </button>
                        {showBusy && (
                          <ul>
                            {unavailable.map((t) => (
                              <li key={String(t.id)}>
                                <strong>{t.name}</strong> {t.reason}
                              </li>
                            ))}
                          </ul>
                        )}
                      </div>
                    )}

                    <div className="ui-form-grid sc-assign-grid">
                      <div className="ui-field">
                        <label className="ui-label" htmlFor="sc-room">Room</label>
                        <select id="sc-room" className="ui-select" value={roomNo} onChange={(e) => setRoomNo(e.target.value)}>
                          <option value="">Keep {o.roomNo}</option>
                          {freeRooms
                            .filter((r) => r.name.toLowerCase() !== String(o.roomNo).toLowerCase())
                            .map((r) => (
                              <option key={r.name} value={r.name}>
                                {r.name} (free{r.capacity ? `, ${r.capacity} seats` : ""})
                              </option>
                            ))}
                        </select>
                      </div>
                      <div className="ui-field">
                        <label className="ui-label" htmlFor="sc-reason">Reason</label>
                        <input
                          id="sc-reason"
                          className="ui-input"
                          value={reason}
                          maxLength={300}
                          onChange={(e) => setReason(e.target.value)}
                          placeholder="e.g. Medical leave"
                        />
                      </div>
                    </div>
                  </>
                )}
              </div>
            )}
          </div>

          <div className="ui-modal-footer">
            <button type="button" className="ui-btn ui-btn-secondary" onClick={onClose}>
              Close
            </button>
            {isAdmin && hasSub && (
              <button type="button" className="ui-btn ui-btn-danger" onClick={handleCancel} disabled={submitting}>
                {submitting ? "Cancelling..." : "Cancel substitution"}
              </button>
            )}
            {canAssign && (
              <button type="submit" className="ui-btn ui-btn-primary" disabled={submitting || loading || teachers.length === 0}>
                <UserCheck size={15} />
                {submitting ? "Assigning..." : "Assign substitute"}
              </button>
            )}
          </div>
        </form>
      </div>
    </div>
  );
}
