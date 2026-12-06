import { useState, useEffect, useMemo, useCallback } from "react";
import { useNavigate } from "react-router-dom";
import { QRCodeSVG } from "qrcode.react";
import {
  CircleAlert,
  CircleCheck,
  Clock,
  History,
  Info,
  KeyRound,
  Lock,
  Maximize2,
  Play,
  QrCode,
  RefreshCw,
  Square,
  Timer,
  Users,
  X,
} from "lucide-react";
import { getAuthHeaders, API_BASE_URL, buildQueryString } from "../../utils/api";
import "./QrAttendance.css";

const DURATIONS = [5, 10, 15, 30];

const getTodayDateString = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};

const formatDate = (dateStr) => {
  if (!dateStr) return "-";
  const parts = dateStr.split("-");
  return parts.length === 3 ? `${parts[2]}/${parts[1]}/${parts[0]}` : dateStr;
};

const formatTime = (iso) => {
  if (!iso) return "";
  return new Date(iso).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" });
};

const formatClock = (ms) => {
  const total = Math.max(0, Math.ceil(ms / 1000));
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${m}:${String(s).padStart(2, "0")}`;
};

const idOf = (v) => (v && typeof v === "object" ? v._id : v);

const statusBadgeClass = (status) => {
  if (status === "Active") return "ui-badge ui-badge-success";
  if (status === "Expired") return "ui-badge ui-badge-warning";
  return "ui-badge";
};

const attendanceBadgeClass = (status) => {
  if (status === "Present") return "ui-badge ui-badge-success";
  if (status === "Late") return "ui-badge ui-badge-warning";
  if (status === "Absent") return "ui-badge ui-badge-danger";
  return "ui-badge ui-badge-info";
};

function QrAttendance() {
  const navigate = useNavigate();

  const currentUser = useMemo(() => {
    try {
      return JSON.parse(localStorage.getItem("user") || "null");
    } catch {
      return null;
    }
  }, []);
  const isTeacher = currentUser?.role === "teacher";

  // Master data
  const [sessions, setSessions] = useState([]);
  const [classSections, setClassSections] = useState([]);
  const [subjects, setSubjects] = useState([]);
  const [periodSlots, setPeriodSlots] = useState([]);
  const [assignments, setAssignments] = useState([]);
  const [loadingAcademic, setLoadingAcademic] = useState(true);

  // Selections
  const [selectedSessionId, setSelectedSessionId] = useState("");
  const [selectedClassId, setSelectedClassId] = useState("");
  const [selectedSubjectId, setSelectedSubjectId] = useState("");
  const [selectedPeriodNumber, setSelectedPeriodNumber] = useState(1);
  const [date, setDate] = useState(getTodayDateString());
  const [duration, setDuration] = useState(10);
  const [starting, setStarting] = useState(false);

  // Live session
  const [activeId, setActiveId] = useState(null);
  const [token, setToken] = useState(null);
  const [details, setDetails] = useState(null);
  const [now, setNow] = useState(() => Date.now());
  const [presentation, setPresentation] = useState(false);

  // Close modal
  const [closeOpen, setCloseOpen] = useState(false);
  const [markAbsent, setMarkAbsent] = useState(true);
  const [closing, setClosing] = useState(false);

  // Recent sessions
  const [recent, setRecent] = useState([]);
  const [loadingRecent, setLoadingRecent] = useState(true);
  const [recentIndex, setRecentIndex] = useState(0);

  const [notice, setNotice] = useState(null);
  const [error, setError] = useState(null);

  const handleUnauthorized = useCallback(() => {
    localStorage.removeItem("token");
    localStorage.removeItem("user");
    navigate("/", { replace: true });
  }, [navigate]);

  // 1. Master data
  useEffect(() => {
    let ignore = false;
    const load = async () => {
      try {
        const headers = getAuthHeaders();
        const requests = [
          fetch(`${API_BASE_URL}/api/academic/sessions`, { headers }),
          fetch(`${API_BASE_URL}/api/academic/classes`, { headers }),
          fetch(`${API_BASE_URL}/api/academic/subjects`, { headers }),
          fetch(`${API_BASE_URL}/api/academic/period-slots`, { headers }),
        ];
        if (isTeacher) requests.push(fetch(`${API_BASE_URL}/api/academic/teacher-assignments`, { headers }));
        const responses = await Promise.all(requests);
        if (responses.some((r) => r.status === 401)) {
          handleUnauthorized();
          return;
        }
        const [sessData, classData, subData, slotData, assignData] = await Promise.all(
          responses.map((r) => (r.ok ? r.json() : []))
        );
        if (ignore) return;

        const sessList = Array.isArray(sessData) ? sessData : [];
        const classList = Array.isArray(classData) ? classData : [];
        const activeSlots = Array.isArray(slotData) ? slotData.filter((s) => s.status === "Active" && !s.isBreak) : [];
        setSessions(sessList);
        setClassSections(classList);
        setSubjects(Array.isArray(subData) ? subData : []);
        setPeriodSlots(activeSlots);
        setAssignments(Array.isArray(assignData) ? assignData.filter((a) => a.status !== "Inactive") : []);

        if (sessList.length > 0) setSelectedSessionId((sessList.find((s) => s.isCurrent) || sessList[0])._id);
        if (classList.length > 0) setSelectedClassId(classList[0]._id);
        if (activeSlots.length > 0) {
          // Default to the period running right now, if any
          const d = new Date();
          const hhmm = `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
          const current = activeSlots.find((s) => s.startTime <= hhmm && hhmm < s.endTime);
          setSelectedPeriodNumber((current || activeSlots[0]).periodNumber);
        }
        setLoadingAcademic(false);
      } catch (err) {
        if (!ignore) {
          console.error("Error loading academic data:", err);
          setError("Failed to load classes and subjects. Please ensure the backend is running.");
          setLoadingAcademic(false);
        }
      }
    };
    load();
    return () => {
      ignore = true;
    };
  }, [isTeacher, handleUnauthorized]);

  // Subjects for the selected class (teachers: assigned subjects only)
  const availableSubjects = useMemo(() => {
    if (!selectedClassId) return [];
    if (isTeacher) {
      const ids = new Set(
        assignments
          .filter(
            (a) =>
              idOf(a.classSectionId) === selectedClassId &&
              (!selectedSessionId || idOf(a.academicSessionId) === selectedSessionId)
          )
          .map((a) => idOf(a.subjectId))
      );
      return subjects.filter((s) => ids.has(s._id));
    }
    const cls = classSections.find((c) => c._id === selectedClassId);
    if (!cls) return subjects;
    const clsDept = idOf(cls.departmentId);
    const matched = subjects.filter(
      (s) => idOf(s.departmentId) === clsDept && (!s.semester || s.semester === cls.semester)
    );
    return matched.length > 0 ? matched : subjects;
  }, [selectedClassId, selectedSessionId, classSections, subjects, assignments, isTeacher]);

  const effectiveSubjectId = useMemo(() => {
    if (availableSubjects.some((s) => s._id === selectedSubjectId)) return selectedSubjectId;
    return availableSubjects[0]?._id || "";
  }, [availableSubjects, selectedSubjectId]);

  // 2. Recent sessions
  useEffect(() => {
    let ignore = false;
    const load = async () => {
      try {
        const res = await fetch(`${API_BASE_URL}/api/qr/sessions?${buildQueryString({ limit: 12 })}`, {
          headers: getAuthHeaders(),
        });
        if (res.status === 401) {
          handleUnauthorized();
          return;
        }
        const data = await res.json().catch(() => ({}));
        if (!ignore) {
          setRecent(res.ok ? data.sessions || [] : []);
          setLoadingRecent(false);
        }
      } catch {
        if (!ignore) setLoadingRecent(false);
      }
    };
    load();
    return () => {
      ignore = true;
    };
  }, [recentIndex, handleUnauthorized]);

  // 3. Token polling (scheduled by the rotation window, at most every 3 s)
  useEffect(() => {
    if (!activeId) return undefined;
    let cancelled = false;
    let timer = null;
    const loadToken = async () => {
      try {
        const res = await fetch(`${API_BASE_URL}/api/qr/sessions/${activeId}/token`, { headers: getAuthHeaders() });
        if (res.status === 401) {
          handleUnauthorized();
          return;
        }
        const data = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(data.message || "Could not load the QR code.");
        if (cancelled) return;
        setToken({ ...data, receivedAt: Date.now() });
        if (data.status !== "Active") return;
        const next = Math.min(3000, Math.max(400, data.secondsRemaining * 1000 + 150));
        timer = setTimeout(loadToken, next);
      } catch (err) {
        if (cancelled) return;
        setError(err.message);
        timer = setTimeout(loadToken, 3000);
      }
    };
    loadToken();
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [activeId, handleUnauthorized]);

  // 4. Roster polling every 3 s while the session is active
  useEffect(() => {
    if (!activeId) return undefined;
    let cancelled = false;
    let timer = null;
    const loadDetails = async () => {
      try {
        const res = await fetch(`${API_BASE_URL}/api/qr/sessions/${activeId}`, { headers: getAuthHeaders() });
        if (res.status === 401) {
          handleUnauthorized();
          return;
        }
        const data = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(data.message || "Could not load the session roster.");
        if (cancelled) return;
        setDetails(data);
        if (data.session?.status === "Active") timer = setTimeout(loadDetails, 3000);
      } catch (err) {
        if (cancelled) return;
        setError(err.message);
        timer = setTimeout(loadDetails, 5000);
      }
    };
    loadDetails();
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [activeId, handleUnauthorized]);

  // When the token endpoint reports the session ended, refresh the roster once more
  const tokenStatus = token?.status;
  useEffect(() => {
    if (!activeId || !tokenStatus || tokenStatus === "Active") return undefined;
    let cancelled = false;
    fetch(`${API_BASE_URL}/api/qr/sessions/${activeId}`, { headers: getAuthHeaders() })
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (!cancelled && data) setDetails(data);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [activeId, tokenStatus]);

  // 5. Local ticker for countdowns
  useEffect(() => {
    if (!activeId) return undefined;
    const t = setInterval(() => setNow(Date.now()), 250);
    return () => clearInterval(t);
  }, [activeId]);

  // Presentation mode: Escape closes
  useEffect(() => {
    if (!presentation) return undefined;
    const onKey = (e) => {
      if (e.key === "Escape") setPresentation(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [presentation]);

  const handleStart = async () => {
    if (!selectedSessionId || !selectedClassId || !effectiveSubjectId || !date || !selectedPeriodNumber) {
      setError("Select a session, class, subject, date and period first.");
      return;
    }
    setStarting(true);
    setError(null);
    setNotice(null);
    try {
      const res = await fetch(`${API_BASE_URL}/api/qr/sessions`, {
        method: "POST",
        headers: getAuthHeaders(),
        body: JSON.stringify({
          academicSessionId: selectedSessionId,
          classSectionId: selectedClassId,
          subjectId: effectiveSubjectId,
          date,
          periodNumber: Number(selectedPeriodNumber),
          durationMinutes: Number(duration),
        }),
      });
      if (res.status === 401) {
        handleUnauthorized();
        return;
      }
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.message || "Could not start the QR session.");
      if (data.resumed) setNotice({ type: "info", message: "A QR session for this lecture was already running, so it has been resumed." });
      openSession(data.session._id);
      setRecentIndex((i) => i + 1);
    } catch (err) {
      setError(err.message);
    } finally {
      setStarting(false);
    }
  };

  const openSession = (id) => {
    setToken(null);
    setDetails(null);
    setActiveId(id);
    setError(null);
  };

  const leaveSession = () => {
    setActiveId(null);
    setToken(null);
    setDetails(null);
    setPresentation(false);
    setRecentIndex((i) => i + 1);
  };

  const handleClose = async () => {
    if (!activeId) return;
    setClosing(true);
    setError(null);
    try {
      const res = await fetch(`${API_BASE_URL}/api/qr/sessions/${activeId}/close`, {
        method: "POST",
        headers: getAuthHeaders(),
        body: JSON.stringify({ markAbsent }),
      });
      if (res.status === 401) {
        handleUnauthorized();
        return;
      }
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.message || "Could not close the session.");
      setCloseOpen(false);
      setNotice({
        type: "success",
        message: `${data.message} ${data.session?.checkInCount ?? 0} student(s) checked in by QR.`,
      });
      leaveSession();
    } catch (err) {
      setError(err.message);
    } finally {
      setClosing(false);
    }
  };

  // ---------- Derived live values ----------
  const liveSession = details?.session || null;
  const sessionStatus = token?.status || liveSession?.status || "Active";
  const isLive = sessionStatus === "Active";
  const rotateMs = (token?.rotateSeconds || 20) * 1000;
  const windowRemainingMs = token?.payload
    ? Math.max(0, token.receivedAt + token.secondsRemaining * 1000 - now)
    : 0;
  const windowFraction = Math.min(1, windowRemainingMs / rotateMs);
  const clockOffset = token?.serverTime ? Date.parse(token.serverTime) - token.receivedAt : 0;
  const expiresAtMs = token?.expiresAt ? Date.parse(token.expiresAt) : liveSession ? Date.parse(liveSession.expiresAt) : 0;
  const sessionRemainingMs = expiresAtMs ? Math.max(0, expiresAtMs - (now + clockOffset)) : 0;
  const roster = details?.roster || [];
  const enrolled = details?.stats?.enrolled ?? roster.length;
  const checkedIn = details?.stats?.checkedIn ?? roster.filter((r) => r.checkedIn).length;
  const checkedPct = enrolled > 0 ? Math.round((checkedIn / enrolled) * 100) : 0;
  const lectureLabel = liveSession
    ? `${liveSession.subject?.code || ""} ${liveSession.subject?.name ? `- ${liveSession.subject.name}` : ""}`.trim()
    : "";
  const manualCode = token?.manualCode || "";
  const manualCodeDisplay = manualCode ? `${manualCode.slice(0, 3)} ${manualCode.slice(3)}` : "--- ---";

  const sessionLabel = (s) => `${formatDate(s.date)} · Period ${s.periodNumber}`;

  // ---------- Render pieces ----------
  const renderSetup = () => (
    <div className="ui-card qr-section">
      <div className="ui-card-header">
        <div>
          <h3>Start a QR session</h3>
          <p>Pick the lecture. Students scan the code on screen to mark themselves present.</p>
        </div>
        {isTeacher && (
          <span className="ui-badge ui-badge-primary">
            <Lock size={12} />
            Assigned classes only
          </span>
        )}
      </div>
      <div className="ui-card-body">
        {loadingAcademic ? (
          <div className="ui-loading">
            <span className="ui-spinner" />
            Loading classes...
          </div>
        ) : (
          <>
            <div className="ui-form-grid qr-setup-grid">
              <div className="ui-field">
                <label className="ui-label" htmlFor="qr-session">Session</label>
                <select
                  id="qr-session"
                  className="ui-select"
                  value={selectedSessionId}
                  onChange={(e) => setSelectedSessionId(e.target.value)}
                  disabled={sessions.length === 0}
                >
                  {sessions.map((s) => (
                    <option key={s._id} value={s._id}>
                      {s.name} {s.isCurrent ? "(Current)" : ""}
                    </option>
                  ))}
                </select>
              </div>
              <div className="ui-field">
                <label className="ui-label" htmlFor="qr-class">Class</label>
                <select
                  id="qr-class"
                  className="ui-select"
                  value={selectedClassId}
                  onChange={(e) => setSelectedClassId(e.target.value)}
                  disabled={classSections.length === 0}
                >
                  {classSections.length === 0 ? (
                    <option value="">No classes available</option>
                  ) : (
                    classSections.map((c) => (
                      <option key={c._id} value={c._id}>
                        {c.name}
                      </option>
                    ))
                  )}
                </select>
              </div>
              <div className="ui-field">
                <label className="ui-label" htmlFor="qr-subject">Subject</label>
                <select
                  id="qr-subject"
                  className="ui-select"
                  value={effectiveSubjectId}
                  onChange={(e) => setSelectedSubjectId(e.target.value)}
                  disabled={availableSubjects.length === 0}
                >
                  {availableSubjects.length === 0 ? (
                    <option value="">No subjects assigned</option>
                  ) : (
                    availableSubjects.map((s) => (
                      <option key={s._id} value={s._id}>
                        {s.code} - {s.name}
                      </option>
                    ))
                  )}
                </select>
              </div>
              <div className="ui-field">
                <label className="ui-label" htmlFor="qr-date">Date</label>
                <input
                  id="qr-date"
                  type="date"
                  className="ui-input"
                  value={date}
                  onChange={(e) => setDate(e.target.value)}
                />
              </div>
              <div className="ui-field">
                <label className="ui-label" htmlFor="qr-period">Period</label>
                <select
                  id="qr-period"
                  className="ui-select"
                  value={selectedPeriodNumber}
                  onChange={(e) => setSelectedPeriodNumber(Number(e.target.value))}
                  disabled={periodSlots.length === 0}
                >
                  {periodSlots.map((slot) => (
                    <option key={slot._id} value={slot.periodNumber}>
                      Period {slot.periodNumber} ({slot.startTime} - {slot.endTime})
                    </option>
                  ))}
                </select>
              </div>
              <div className="ui-field">
                <label className="ui-label" htmlFor="qr-duration">QR valid for</label>
                <select
                  id="qr-duration"
                  className="ui-select"
                  value={duration}
                  onChange={(e) => setDuration(Number(e.target.value))}
                >
                  {DURATIONS.map((d) => (
                    <option key={d} value={d}>
                      {d} minutes
                    </option>
                  ))}
                </select>
              </div>
            </div>
            <div className="qr-setup-footer">
              <p className="ui-help">
                The code changes every 20 seconds, so photos or forwarded screenshots stop working almost immediately.
              </p>
              <button
                type="button"
                className="ui-btn ui-btn-primary"
                onClick={handleStart}
                disabled={starting || !effectiveSubjectId || !selectedClassId}
              >
                {starting ? <span className="ui-spinner qr-btn-spinner" /> : <Play size={15} />}
                {starting ? "Starting..." : "Start QR session"}
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );

  const renderLive = () => (
    <div className="qr-live qr-section">
      <div className="ui-card qr-display-card">
        <div className="ui-card-header">
          <div className="qr-live-title">
            <h3>{lectureLabel || "Live QR session"}</h3>
            <p>
              {liveSession ? `${liveSession.classSection?.name || ""} · ${sessionLabel(liveSession)}` : "Loading lecture..."}
            </p>
          </div>
          <span className={statusBadgeClass(sessionStatus)}>
            {isLive && <span className="ui-dot qr-live-dot" />}
            {isLive ? "Live" : sessionStatus}
          </span>
        </div>
        <div className="ui-card-body">
          {isLive ? (
            <div className="qr-display">
              <div className="qr-code-frame">
                {token?.payload ? (
                  <QRCodeSVG value={token.payload} size={280} level="M" marginSize={2} className="qr-code-svg" />
                ) : (
                  <div className="qr-code-placeholder">
                    <span className="ui-spinner" />
                  </div>
                )}
              </div>
              <div className="qr-window" aria-label="Time until the code changes">
                <div className="ui-progress qr-window-bar">
                  <span style={{ width: `${windowFraction * 100}%` }} />
                </div>
                <span className="ui-muted qr-window-text">
                  <RefreshCw size={12} />
                  New code in {Math.ceil(windowRemainingMs / 1000)}s
                </span>
              </div>
              <div className="qr-manual">
                <span className="qr-manual-label">
                  <KeyRound size={13} />
                  Code for manual entry
                </span>
                <span className="qr-manual-code ui-mono">{manualCodeDisplay}</span>
              </div>
              <div className="qr-meta-row">
                <div className="qr-meta">
                  <Timer size={15} />
                  <div>
                    <span className="qr-meta-label">Session ends in</span>
                    <span className="qr-meta-value ui-mono">{formatClock(sessionRemainingMs)}</span>
                  </div>
                </div>
                <div className="qr-meta">
                  <Users size={15} />
                  <div>
                    <span className="qr-meta-label">Checked in</span>
                    <span className="qr-meta-value">
                      {checkedIn} of {enrolled}
                    </span>
                  </div>
                </div>
              </div>
            </div>
          ) : (
            <div className="ui-empty">
              <span className="ui-empty-icon">
                <Clock size={20} />
              </span>
              <h3>{sessionStatus === "Expired" ? "This QR session has expired" : "This QR session is closed"}</h3>
              <p>
                {checkedIn} of {enrolled} students checked in. Close the session to mark the remaining students
                absent, or go back to start a new one.
              </p>
            </div>
          )}
          <div className="qr-progress-block">
            <div className="qr-progress-top">
              <span>
                <strong>{checkedIn}</strong> of {enrolled} checked in
              </span>
              <span className="ui-muted">{checkedPct}%</span>
            </div>
            <div className="ui-progress success">
              <span style={{ width: `${checkedPct}%` }} />
            </div>
          </div>
        </div>
        <div className="ui-card-footer qr-actions">
          <button type="button" className="ui-btn ui-btn-ghost" onClick={leaveSession}>
            <X size={15} />
            {isLive ? "Hide" : "Done"}
          </button>
          {isLive && (
            <button type="button" className="ui-btn ui-btn-secondary" onClick={() => setPresentation(true)} disabled={!token?.payload}>
              <Maximize2 size={15} />
              Presentation mode
            </button>
          )}
          {sessionStatus !== "Closed" && (
            <button type="button" className="ui-btn ui-btn-danger" onClick={() => setCloseOpen(true)}>
              <Square size={14} />
              Close session
            </button>
          )}
        </div>
      </div>

      <div className="ui-card qr-roster-card">
        <div className="ui-card-header">
          <div>
            <h3>Roster</h3>
            <p>{isLive ? "Updates every few seconds." : "Final check-in list."}</p>
          </div>
          <span className="ui-badge ui-badge-success">
            <CircleCheck size={12} />
            {checkedIn} in
          </span>
        </div>
        {!details ? (
          <div className="ui-loading">
            <span className="ui-spinner" />
            Loading roster...
          </div>
        ) : roster.length === 0 ? (
          <div className="ui-empty">
            <span className="ui-empty-icon">
              <Users size={20} />
            </span>
            <h3>No students enrolled</h3>
            <p>Enroll students in this class section to use QR attendance.</p>
          </div>
        ) : (
          <ul className="qr-roster">
            {roster.map((st) => (
              <li key={st.studentId} className={`qr-roster-row ${st.checkedIn ? "is-in" : ""}`}>
                <span className={`ui-avatar ui-avatar-sm ${st.checkedIn ? "qr-avatar-in" : ""}`}>
                  {st.name ? st.name.charAt(0) : "S"}
                </span>
                <div className="qr-roster-text">
                  <span className="ui-cell-primary">{st.name}</span>
                  <span className="ui-cell-sub ui-mono">{st.rollNo}</span>
                </div>
                {st.checkedIn ? (
                  <span className="ui-badge ui-badge-success qr-roster-badge" title={st.method === "manual" ? "Entered code" : "Scanned QR"}>
                    <CircleCheck size={12} />
                    {formatTime(st.checkedInAt)}
                  </span>
                ) : st.attendanceStatus ? (
                  <span className={`${attendanceBadgeClass(st.attendanceStatus)} qr-roster-badge`}>{st.attendanceStatus}</span>
                ) : (
                  <span className="ui-badge qr-roster-badge">
                    <Clock size={12} />
                    Waiting
                  </span>
                )}
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );

  const renderRecent = () => (
    <div className="ui-card qr-section">
      <div className="ui-card-header">
        <div>
          <h3>Recent sessions</h3>
          <p>{isTeacher ? "QR sessions you started." : "Latest QR sessions across all classes."}</p>
        </div>
        <button
          type="button"
          className="ui-btn ui-btn-ghost ui-btn-sm"
          onClick={() => setRecentIndex((i) => i + 1)}
          title="Refresh"
        >
          <RefreshCw size={14} />
          Refresh
        </button>
      </div>
      {loadingRecent ? (
        <div className="ui-loading">
          <span className="ui-spinner" />
          Loading sessions...
        </div>
      ) : recent.length === 0 ? (
        <div className="ui-empty">
          <span className="ui-empty-icon">
            <History size={20} />
          </span>
          <h3>No QR sessions yet</h3>
          <p>Sessions you start will appear here.</p>
        </div>
      ) : (
        <ul className="qr-recent">
          {recent.map((s) => (
            <li key={s._id} className="qr-recent-row">
              <div className="qr-recent-main">
                <div className="qr-recent-title">
                  <span className={statusBadgeClass(s.status)}>{s.status}</span>
                  <span className="ui-cell-primary">
                    {s.subject?.code} {s.subject?.name ? `- ${s.subject.name}` : ""}
                  </span>
                </div>
                <span className="ui-cell-sub">
                  {s.classSection?.name} · {sessionLabel(s)}
                  {!isTeacher && s.teacherName ? ` · ${s.teacherName}` : ""}
                </span>
              </div>
              <div className="qr-recent-side">
                <span className="qr-recent-count">
                  <Users size={13} />
                  {s.checkInCount}
                  {s.markedAbsentCount ? <span className="ui-muted"> · {s.markedAbsentCount} absent</span> : null}
                </span>
                {s.status === "Active" && s._id !== activeId && (
                  <button type="button" className="ui-btn ui-btn-secondary ui-btn-sm" onClick={() => openSession(s._id)}>
                    <Play size={13} />
                    Resume
                  </button>
                )}
                {s._id === activeId && <span className="ui-badge ui-badge-primary">Showing</span>}
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );

  return (
    <div className="qr-page">
      <div className="ui-page-header">
        <div>
          <h1>QR Attendance</h1>
          <p>Show a rotating QR code in class and let students mark themselves present.</p>
        </div>
        <div className="ui-page-actions">
          <span className="ui-badge">
            <QrCode size={13} />
            {activeId && liveSession ? sessionLabel(liveSession) : `${formatDate(date)} · Period ${selectedPeriodNumber}`}
          </span>
        </div>
      </div>

      {notice && (
        <div className={`ui-alert ${notice.type === "success" ? "ui-alert-success" : ""}`} role="status">
          {notice.type === "success" ? <CircleCheck size={16} /> : <Info size={16} />}
          <div className="ui-alert-body">{notice.message}</div>
          <button type="button" className="ui-alert-close" aria-label="Dismiss" onClick={() => setNotice(null)}>
            <X size={14} />
          </button>
        </div>
      )}
      {error && (
        <div className="ui-alert ui-alert-danger" role="alert">
          <CircleAlert size={16} />
          <div className="ui-alert-body">{error}</div>
          <button type="button" className="ui-alert-close" aria-label="Dismiss" onClick={() => setError(null)}>
            <X size={14} />
          </button>
        </div>
      )}

      {activeId ? renderLive() : renderSetup()}
      {renderRecent()}

      {/* Presentation overlay */}
      {presentation && activeId && (
        <div className="qr-present" role="dialog" aria-modal="true" aria-label="QR presentation mode">
          <button
            type="button"
            className="ui-btn ui-btn-secondary qr-present-exit"
            onClick={() => setPresentation(false)}
          >
            <X size={15} />
            Exit
          </button>
          <div className="qr-present-head">
            <h2>{lectureLabel}</h2>
            <p>
              {liveSession?.classSection?.name} · {liveSession ? sessionLabel(liveSession) : ""}
            </p>
          </div>
          <div className="qr-present-body">
            <div className="qr-present-code">
              {isLive && token?.payload ? (
                <QRCodeSVG value={token.payload} size={560} level="M" marginSize={2} className="qr-code-svg" />
              ) : (
                <div className="qr-present-ended">Session {sessionStatus.toLowerCase()}</div>
              )}
              <div className="ui-progress qr-window-bar">
                <span style={{ width: `${windowFraction * 100}%` }} />
              </div>
            </div>
            <div className="qr-present-side">
              <div>
                <span className="qr-present-label">Or enter code</span>
                <span className="qr-present-manual ui-mono">{isLive ? manualCodeDisplay : "--- ---"}</span>
              </div>
              <div>
                <span className="qr-present-label">Checked in</span>
                <span className="qr-present-count">
                  {checkedIn}
                  <small> / {enrolled}</small>
                </span>
              </div>
              <div>
                <span className="qr-present-label">Ends in</span>
                <span className="qr-present-timer ui-mono">{formatClock(sessionRemainingMs)}</span>
              </div>
            </div>
          </div>
          <p className="qr-present-hint">Open Attendify, go to Scan Attendance and point your camera at the code.</p>
        </div>
      )}

      {/* Close modal */}
      {closeOpen && (
        <div className="ui-modal-backdrop" onClick={() => !closing && setCloseOpen(false)}>
          <div className="ui-modal" role="dialog" aria-modal="true" aria-labelledby="qr-close-title" onClick={(e) => e.stopPropagation()}>
            <div className="ui-modal-header">
              <div>
                <h3 id="qr-close-title">Close QR session</h3>
                <p>
                  {checkedIn} of {enrolled} students have checked in. Students can no longer scan after closing.
                </p>
              </div>
              <button type="button" className="ui-btn ui-btn-ghost ui-btn-icon" aria-label="Cancel" onClick={() => setCloseOpen(false)} disabled={closing}>
                <X size={16} />
              </button>
            </div>
            <div className="ui-modal-body">
              <label className="qr-checkbox-row">
                <input
                  type="checkbox"
                  checked={markAbsent}
                  onChange={(e) => setMarkAbsent(e.target.checked)}
                />
                <span>
                  <strong>Mark remaining students absent</strong>
                  <span className="ui-help">
                    Students with no attendance record for this lecture are recorded as Absent. Existing records are
                    never changed.
                  </span>
                </span>
              </label>
            </div>
            <div className="ui-modal-footer">
              <button type="button" className="ui-btn ui-btn-secondary" onClick={() => setCloseOpen(false)} disabled={closing}>
                Cancel
              </button>
              <button type="button" className="ui-btn ui-btn-danger" onClick={handleClose} disabled={closing}>
                {closing ? <span className="ui-spinner qr-btn-spinner" /> : <Square size={14} />}
                {closing ? "Closing..." : "Close session"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export default QrAttendance;
