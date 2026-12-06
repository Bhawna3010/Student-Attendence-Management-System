// Shared helpers for the notification bell and the Notifications page.
import {
  AlertTriangle,
  BarChart3,
  Bell,
  ClipboardCheck,
  FileCheck,
  FileText,
  QrCode,
  Repeat,
  TrendingDown,
  UserX,
} from "lucide-react";
import { API_BASE_URL, getAuthHeaders } from "../../utils/api";

export const TYPE_META = {
  LOW_ATTENDANCE: { label: "Low attendance", icon: TrendingDown },
  ABSENCE_ALERT: { label: "Absence alert", icon: UserX },
  PENDING_ATTENDANCE: { label: "Pending attendance", icon: ClipboardCheck },
  DAILY_SUMMARY: { label: "Daily summary", icon: BarChart3 },
  LEAVE_SUBMITTED: { label: "Leave request", icon: FileText },
  LEAVE_DECISION: { label: "Leave decision", icon: FileCheck },
  SUBSTITUTION: { label: "Substitution", icon: Repeat },
  QR_ATTENDANCE: { label: "QR attendance", icon: QrCode },
  SYSTEM: { label: "System", icon: Bell },
};

export function typeMeta(type) {
  return TYPE_META[type] || { label: "Notification", icon: AlertTriangle };
}

/** Fired whenever notifications change so the bell and the page stay in sync. */
export const NOTIFICATIONS_CHANGED = "attendify:notifications-changed";
export function emitNotificationsChanged() {
  window.dispatchEvent(new Event(NOTIFICATIONS_CHANGED));
}

export function relativeTime(value) {
  const t = new Date(value).getTime();
  if (!Number.isFinite(t)) return "";
  const diff = Math.max(0, Date.now() - t);
  const min = Math.floor(diff / 60000);
  if (min < 1) return "just now";
  if (min < 60) return `${min}m ago`;
  const hours = Math.floor(min / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.floor(hours / 24);
  if (days < 7) return `${days}d ago`;
  return new Date(t).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
}

export function fullTime(value) {
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? "" : d.toLocaleString("en-GB", { dateStyle: "medium", timeStyle: "short" });
}

/** fetch wrapper for /api/notifications; throws Error(message) on failure, sets err.status. */
export async function notificationsApi(path = "", { method = "GET", body } = {}) {
  const res = await fetch(`${API_BASE_URL}/api/notifications${path}`, {
    method,
    headers: getAuthHeaders(),
    body: body ? JSON.stringify(body) : undefined,
  });
  let data = null;
  try {
    data = await res.json();
  } catch {
    data = null;
  }
  if (!res.ok) {
    const err = new Error(data?.message || `Request failed (${res.status})`);
    err.status = res.status;
    throw err;
  }
  return data;
}
