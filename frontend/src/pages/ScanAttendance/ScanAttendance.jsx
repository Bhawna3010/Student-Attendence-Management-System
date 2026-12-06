import { useState, useEffect, useRef, useCallback } from "react";
import { useNavigate } from "react-router-dom";
import { Html5Qrcode } from "html5-qrcode";
import {
  Camera,
  CameraOff,
  CircleAlert,
  CircleCheck,
  CircleX,
  Clock,
  Info,
  Keyboard,
  RotateCcw,
  ScanLine,
  ShieldAlert,
} from "lucide-react";
import { getAuthHeaders, API_BASE_URL } from "../../utils/api";
import "./ScanAttendance.css";

const READER_ID = "scan-attendance-reader";

const formatDate = (dateStr) => {
  if (!dateStr) return "-";
  const parts = dateStr.split("-");
  return parts.length === 3 ? `${parts[2]}/${parts[1]}/${parts[0]}` : dateStr;
};

const formatTime = (iso) =>
  iso ? new Date(iso).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }) : "";

/** Maps an API response to a result state shown to the student. */
function toResult(status, data) {
  const message = data?.message || "";
  if (status === 201 || data?.code === "CHECKED_IN") return { kind: "success", message, data };
  if (status === 409 || data?.code === "ALREADY_MARKED") return { kind: "already", message, data };
  if (status === 410 || data?.code === "EXPIRED") return { kind: "expired", message, data };
  if (status === 403 || data?.code === "NOT_ENROLLED") return { kind: "notEnrolled", message, data };
  if (status === 404 || data?.code === "NO_ACTIVE_SESSION") return { kind: "noSession", message, data };
  if (status === 429) return { kind: "rateLimited", message, data };
  if (status === 400) return { kind: "invalid", message, data };
  return { kind: "error", message: message || "Something went wrong. Please try again.", data };
}

const RESULT_META = {
  success: { title: "Attendance marked", icon: CircleCheck, tone: "success" },
  already: { title: "Already marked", icon: Info, tone: "info" },
  expired: { title: "Session expired", icon: Clock, tone: "warning" },
  invalid: { title: "Invalid code", icon: CircleX, tone: "danger" },
  notEnrolled: { title: "Not enrolled in this class", icon: ShieldAlert, tone: "danger" },
  noSession: { title: "No active session", icon: Clock, tone: "warning" },
  rateLimited: { title: "Too many attempts", icon: CircleAlert, tone: "warning" },
  error: { title: "Check-in failed", icon: CircleAlert, tone: "danger" },
};

function describeCameraError(err) {
  const text = String(err?.name || "") + " " + String(err?.message || err || "");
  if (/NotAllowed|Permission|denied/i.test(text)) {
    return "Camera access was blocked. Allow camera permission for this site in your browser settings, or enter the code instead.";
  }
  if (/NotFound|no camera|Requested device not found|OverconstrainedError/i.test(text)) {
    return "No camera was found on this device. Enter the 6-digit code shown in class instead.";
  }
  if (/NotReadable|in use|Could not start/i.test(text)) {
    return "The camera is being used by another app. Close it and try again, or enter the code instead.";
  }
  if (/secure|https|getUserMedia|not supported/i.test(text)) {
    return "This browser cannot open the camera here. Camera access needs HTTPS or localhost; enter the code instead.";
  }
  return "Could not start the camera. Enter the 6-digit code shown in class instead.";
}

function ScanAttendance() {
  const navigate = useNavigate();
  const scannerRef = useRef(null);
  const runningRef = useRef(false);
  const handledRef = useRef(false);
  const mountedRef = useRef(true);

  const [scanning, setScanning] = useState(false);
  const [startingCamera, setStartingCamera] = useState(false);
  const [cameraError, setCameraError] = useState(null);
  const [submitting, setSubmitting] = useState(false);
  const [result, setResult] = useState(null);
  const [manualCode, setManualCode] = useState("");
  const [isSecure] = useState(() => (typeof window !== "undefined" ? window.isSecureContext !== false : true));

  const stopCamera = useCallback(async () => {
    const scanner = scannerRef.current;
    if (scanner && runningRef.current) {
      runningRef.current = false;
      try {
        await scanner.stop();
      } catch {
        // already stopped
      }
      try {
        scanner.clear();
      } catch {
        // nothing to clear
      }
    }
    if (mountedRef.current) setScanning(false);
  }, []);

  // Stop the camera when leaving the page
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      const scanner = scannerRef.current;
      if (scanner && runningRef.current) {
        runningRef.current = false;
        scanner
          .stop()
          .then(() => scanner.clear())
          .catch(() => {});
      }
    };
  }, []);

  const submit = useCallback(
    async (body) => {
      setSubmitting(true);
      try {
        const res = await fetch(`${API_BASE_URL}/api/qr/checkin`, {
          method: "POST",
          headers: getAuthHeaders(),
          body: JSON.stringify(body),
        });
        if (res.status === 401) {
          localStorage.removeItem("token");
          localStorage.removeItem("user");
          navigate("/", { replace: true });
          return;
        }
        const data = await res.json().catch(() => ({}));
        if (mountedRef.current) setResult(toResult(res.status, data));
        if (res.status === 201 && mountedRef.current) setManualCode("");
      } catch {
        if (mountedRef.current) {
          setResult({ kind: "error", message: "Could not reach the server. Check your connection and try again." });
        }
      } finally {
        if (mountedRef.current) setSubmitting(false);
      }
    },
    [navigate]
  );

  const handleDecoded = useCallback(
    async (decodedText) => {
      if (handledRef.current) return;
      handledRef.current = true;
      await stopCamera();
      await submit({ code: decodedText });
    },
    [stopCamera, submit]
  );

  const startCamera = async () => {
    setCameraError(null);
    setResult(null);
    setStartingCamera(true);
    handledRef.current = false;
    try {
      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
        throw new Error("getUserMedia not supported");
      }
      if (!scannerRef.current) {
        scannerRef.current = new Html5Qrcode(READER_ID, false);
      }
      await scannerRef.current.start(
        { facingMode: "environment" },
        {
          fps: 10,
          qrbox: (w, h) => {
            const edge = Math.max(160, Math.floor(Math.min(w, h) * 0.72));
            return { width: edge, height: edge };
          },
        },
        (text) => {
          handleDecoded(text);
        },
        () => {}
      );
      runningRef.current = true;
      if (mountedRef.current) setScanning(true);
      // If the page was left while the camera was starting, stop it now.
      if (!mountedRef.current) {
        runningRef.current = false;
        scannerRef.current.stop().then(() => scannerRef.current?.clear()).catch(() => {});
      }
    } catch (err) {
      runningRef.current = false;
      if (mountedRef.current) {
        setCameraError(describeCameraError(err));
        setScanning(false);
      }
    } finally {
      if (mountedRef.current) setStartingCamera(false);
    }
  };

  const handleManualSubmit = async (e) => {
    e.preventDefault();
    const digits = manualCode.replace(/\D/g, "");
    if (digits.length !== 6) {
      setResult({ kind: "invalid", message: "Enter the 6-digit code shown under the QR code." });
      return;
    }
    await stopCamera();
    await submit({ manualCode: digits });
  };

  const resetResult = () => {
    setResult(null);
    handledRef.current = false;
  };

  const meta = result ? RESULT_META[result.kind] || RESULT_META.error : null;
  const ResultIcon = meta ? meta.icon : null;
  const lecture = result?.data?.lecture;

  return (
    <div className="scan-page">
      <div className="ui-page-header">
        <div>
          <h1>Scan Attendance</h1>
          <p>Scan the QR code shown by your teacher to mark yourself present.</p>
        </div>
      </div>

      <div className="scan-layout">
        {/* Result */}
        {result && meta && (
          <div className={`ui-card scan-result scan-result-${meta.tone}`} role="status" aria-live="polite">
            <div className="ui-card-body scan-result-body">
              <span className={`scan-result-icon ${meta.tone}`}>
                <ResultIcon size={22} />
              </span>
              <div className="scan-result-text">
                <h3>{meta.title}</h3>
                <p>
                  {result.kind === "success"
                    ? "You are marked Present for this lecture."
                    : result.message}
                </p>
                {lecture && (
                  <dl className="scan-result-details">
                    <div>
                      <dt>Subject</dt>
                      <dd>
                        {lecture.subject?.code} - {lecture.subject?.name}
                      </dd>
                    </div>
                    <div>
                      <dt>Class</dt>
                      <dd>{lecture.classSection?.name}</dd>
                    </div>
                    <div>
                      <dt>Lecture</dt>
                      <dd>
                        {formatDate(lecture.date)} · Period {lecture.periodNumber}
                      </dd>
                    </div>
                    {result.kind === "success" && (
                      <div>
                        <dt>Time</dt>
                        <dd>{formatTime(result.data.checkedInAt)}</dd>
                      </div>
                    )}
                    {result.kind === "already" && result.data?.status && (
                      <div>
                        <dt>Recorded as</dt>
                        <dd>{result.data.status}</dd>
                      </div>
                    )}
                  </dl>
                )}
              </div>
            </div>
            {result.kind !== "success" && result.kind !== "already" && (
              <div className="ui-card-footer scan-result-footer">
                <button type="button" className="ui-btn ui-btn-secondary ui-btn-sm" onClick={resetResult}>
                  <RotateCcw size={14} />
                  Try again
                </button>
              </div>
            )}
          </div>
        )}

        {/* Scanner */}
        <div className="ui-card">
          <div className="ui-card-header">
            <div>
              <h3>Scan QR code</h3>
              <p>Point your camera at the code on the screen.</p>
            </div>
            {scanning && (
              <span className="ui-badge ui-badge-success">
                <span className="ui-dot" />
                Camera on
              </span>
            )}
          </div>
          <div className="ui-card-body">
            <div className={`scan-viewport ${scanning ? "is-scanning" : ""}`}>
              <div id={READER_ID} className="scan-reader" />
              {!scanning && (
                <div className="scan-placeholder">
                  {submitting ? (
                    <>
                      <span className="ui-spinner" />
                      <span>Checking code...</span>
                    </>
                  ) : startingCamera ? (
                    <>
                      <span className="ui-spinner" />
                      <span>Starting camera...</span>
                    </>
                  ) : (
                    <>
                      <span className="scan-placeholder-icon">
                        {cameraError ? <CameraOff size={26} /> : <ScanLine size={26} />}
                      </span>
                      <span>{cameraError ? "Camera unavailable" : "Camera is off"}</span>
                    </>
                  )}
                </div>
              )}
            </div>

            {cameraError && (
              <div className="ui-alert ui-alert-warning scan-alert" role="alert">
                <CameraOff size={16} />
                <div className="ui-alert-body">{cameraError}</div>
              </div>
            )}
            {!isSecure && !cameraError && (
              <div className="ui-alert ui-alert-warning scan-alert">
                <Info size={16} />
                <div className="ui-alert-body">
                  This page is not on a secure connection, so the browser may block the camera. Use the code entry below.
                </div>
              </div>
            )}

            <div className="scan-controls">
              {scanning ? (
                <button type="button" className="ui-btn ui-btn-secondary ui-btn-block" onClick={stopCamera}>
                  <CameraOff size={15} />
                  Stop camera
                </button>
              ) : (
                <button
                  type="button"
                  className="ui-btn ui-btn-primary ui-btn-block"
                  onClick={startCamera}
                  disabled={startingCamera || submitting}
                >
                  <Camera size={15} />
                  {result ? "Scan another code" : "Start camera"}
                </button>
              )}
            </div>
            <p className="ui-help scan-note">Camera access requires HTTPS or localhost.</p>
          </div>
        </div>

        {/* Manual entry */}
        <div className="ui-card">
          <div className="ui-card-header">
            <div>
              <h3>Enter code instead</h3>
              <p>No camera? Type the 6-digit code shown under the QR code.</p>
            </div>
            <Keyboard size={18} className="ui-muted" />
          </div>
          <form className="ui-card-body scan-manual" onSubmit={handleManualSubmit}>
            <div className="ui-field">
              <label className="ui-label" htmlFor="scan-manual-code">6-digit code</label>
              <input
                id="scan-manual-code"
                className="ui-input scan-code-input"
                inputMode="numeric"
                autoComplete="one-time-code"
                pattern="[0-9 ]*"
                maxLength={7}
                placeholder="000000"
                value={manualCode}
                onChange={(e) => setManualCode(e.target.value.replace(/[^\d ]/g, ""))}
              />
            </div>
            <button
              type="submit"
              className="ui-btn ui-btn-primary"
              disabled={submitting || manualCode.replace(/\D/g, "").length !== 6}
            >
              {submitting ? <span className="ui-spinner scan-btn-spinner" /> : <CircleCheck size={15} />}
              Submit code
            </button>
            <p className="ui-help">The code changes every 20 seconds, so enter the one currently on screen.</p>
          </form>
        </div>
      </div>
    </div>
  );
}

export default ScanAttendance;
