// Notification bell for the AppLayout top bar: unread badge + dropdown of the latest items.
import { useCallback, useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { Bell, CheckCheck, ChevronRight } from "lucide-react";
import {
  NOTIFICATIONS_CHANGED,
  emitNotificationsChanged,
  notificationsApi,
  relativeTime,
  typeMeta,
} from "../pages/Notifications/notificationUtils";
import "./NotificationBell.css";

const POLL_MS = 30000;

export default function NotificationBell() {
  const navigate = useNavigate();
  const [count, setCount] = useState(0);
  const [open, setOpen] = useState(false);
  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const rootRef = useRef(null);
  const buttonRef = useRef(null);

  const refreshCount = useCallback(async () => {
    if (!localStorage.getItem("token")) return;
    try {
      const data = await notificationsApi("/unread-count");
      setCount(Number(data?.count) || 0);
    } catch {
      // Silent: the bell must never break the layout
    }
  }, []);

  const loadItems = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const data = await notificationsApi("?status=all&limit=8&page=1");
      setItems(Array.isArray(data?.items) ? data.items : []);
      setCount(Number(data?.unreadCount) || 0);
    } catch (err) {
      setError(err.message || "Could not load notifications.");
    } finally {
      setLoading(false);
    }
  }, []);

  // Poll unread count every 30s, on window focus, and when another view changes notifications
  useEffect(() => {
    const initial = setTimeout(refreshCount, 0);
    const timer = setInterval(refreshCount, POLL_MS);
    const onChanged = () => {
      refreshCount();
    };
    window.addEventListener("focus", refreshCount);
    window.addEventListener(NOTIFICATIONS_CHANGED, onChanged);
    return () => {
      clearTimeout(initial);
      clearInterval(timer);
      window.removeEventListener("focus", refreshCount);
      window.removeEventListener(NOTIFICATIONS_CHANGED, onChanged);
    };
  }, [refreshCount]);

  // Close on outside click / Escape
  useEffect(() => {
    if (!open) return undefined;
    const onPointer = (e) => {
      if (rootRef.current && !rootRef.current.contains(e.target)) setOpen(false);
    };
    const onKey = (e) => {
      if (e.key === "Escape") {
        setOpen(false);
        buttonRef.current?.focus();
      }
    };
    document.addEventListener("mousedown", onPointer);
    document.addEventListener("touchstart", onPointer);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onPointer);
      document.removeEventListener("touchstart", onPointer);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  const toggle = () => {
    const next = !open;
    setOpen(next);
    if (next) loadItems();
  };

  const markAllRead = async () => {
    try {
      await notificationsApi("/read-all", { method: "POST" });
      setItems((prev) => prev.map((n) => ({ ...n, isRead: true })));
      setCount(0);
      emitNotificationsChanged();
    } catch (err) {
      setError(err.message || "Could not mark notifications as read.");
    }
  };

  const openItem = async (n) => {
    setOpen(false);
    if (!n.isRead) {
      setItems((prev) => prev.map((x) => (x._id === n._id ? { ...x, isRead: true } : x)));
      setCount((c) => Math.max(0, c - 1));
      try {
        await notificationsApi(`/${n._id}/read`, { method: "POST" });
        emitNotificationsChanged();
      } catch {
        refreshCount();
      }
    }
    navigate(n.link && n.link.startsWith("/") ? n.link : "/notifications");
  };

  const badge = count > 9 ? "9+" : String(count);

  return (
    <div className="nb-root" ref={rootRef}>
      <button
        ref={buttonRef}
        type="button"
        className={`nb-button${open ? " is-open" : ""}`}
        onClick={toggle}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-label={count > 0 ? `Notifications, ${count} unread` : "Notifications"}
        title="Notifications"
      >
        <Bell size={19} />
        {count > 0 && <span className="nb-count">{badge}</span>}
      </button>

      {open && (
        <div className="nb-panel" role="dialog" aria-label="Notifications">
          <div className="nb-header">
            <h3>Notifications</h3>
            <button type="button" className="nb-link" onClick={markAllRead} disabled={count === 0}>
              <CheckCheck size={15} />
              Mark all read
            </button>
          </div>

          <div className="nb-list">
            {loading && items.length === 0 ? (
              <div className="ui-loading">
                <span className="ui-spinner" />
                Loading
              </div>
            ) : error ? (
              <div className="nb-empty">{error}</div>
            ) : items.length === 0 ? (
              <div className="nb-empty">
                <span className="ui-empty-icon">
                  <Bell size={20} />
                </span>
                <strong>You are all caught up</strong>
                <span>New alerts and reminders will appear here.</span>
              </div>
            ) : (
              items.map((n) => {
                const { icon: Icon } = typeMeta(n.type);
                return (
                  <button
                    type="button"
                    key={n._id}
                    className={`nb-item${n.isRead ? "" : " is-unread"}`}
                    onClick={() => openItem(n)}
                  >
                    <span className={`nb-icon sev-${n.severity || "info"}`}>
                      <Icon size={16} />
                    </span>
                    <span className="nb-item-body">
                      <span className="nb-item-title">{n.title}</span>
                      <span className="nb-item-message">{n.message}</span>
                      <span className="nb-item-time">{relativeTime(n.createdAt)}</span>
                    </span>
                    {!n.isRead && <span className="nb-unread-dot" aria-label="Unread" />}
                  </button>
                );
              })
            )}
          </div>

          <button
            type="button"
            className="nb-footer"
            onClick={() => {
              setOpen(false);
              navigate("/notifications");
            }}
          >
            View all
            <ChevronRight size={15} />
          </button>
        </div>
      )}
    </div>
  );
}
