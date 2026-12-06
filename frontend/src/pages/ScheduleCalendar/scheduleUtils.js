import { API_BASE_URL, getAuthHeaders, buildQueryString } from "../../utils/api";

export const DAY_NAMES = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
export const ROOM_TYPES = ["Classroom", "Lab", "Seminar Hall", "Auditorium"];
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** Authenticated JSON request; throws Error(message) on non-2xx. */
export async function apiRequest(path, { method = "GET", body, query } = {}) {
  const qs = query ? buildQueryString(query) : "";
  const res = await fetch(`${API_BASE_URL}${path}${qs ? `?${qs}` : ""}`, {
    method,
    headers: getAuthHeaders(),
    body: body !== undefined ? JSON.stringify(body) : undefined,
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
    err.data = data;
    throw err;
  }
  return data;
}

export function getStoredUser() {
  try {
    return JSON.parse(localStorage.getItem("user") || "{}") || {};
  } catch {
    return {};
  }
}

// ---------- Dates (all YYYY-MM-DD, computed in UTC to avoid DST drift) ----------
const pad = (n) => String(n).padStart(2, "0");

export function todayYmd() {
  const d = new Date();
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

export function addDays(ymd, n) {
  const d = new Date(`${ymd}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

export function weekdayIndex(ymd) {
  return new Date(`${ymd}T00:00:00Z`).getUTCDay();
}

export function weekdayName(ymd) {
  return DAY_NAMES[weekdayIndex(ymd)];
}

/** Monday of the week containing `ymd` (a Sunday maps to the coming Monday). */
export function mondayOf(ymd) {
  const dow = weekdayIndex(ymd);
  return addDays(ymd, dow === 0 ? 1 : 1 - dow);
}

function parts(ymd) {
  const [y, m, d] = ymd.split("-").map(Number);
  return { y, m, d };
}

/** "1 – 6 Dec 2026", "30 Nov – 5 Dec 2026", "29 Dec 2026 – 3 Jan 2027" */
export function formatRange(from, to) {
  const a = parts(from);
  const b = parts(to);
  if (a.y !== b.y) return `${a.d} ${MONTHS[a.m - 1]} ${a.y} – ${b.d} ${MONTHS[b.m - 1]} ${b.y}`;
  if (a.m !== b.m) return `${a.d} ${MONTHS[a.m - 1]} – ${b.d} ${MONTHS[b.m - 1]} ${b.y}`;
  return `${a.d} – ${b.d} ${MONTHS[b.m - 1]} ${b.y}`;
}

/** "Mon, 7 Dec 2026" */
export function formatLongDate(ymd) {
  if (!ymd) return "";
  const { y, m, d } = parts(ymd);
  return `${DAY_NAMES[weekdayIndex(ymd)].slice(0, 3)}, ${d} ${MONTHS[m - 1]} ${y}`;
}

/** "7 Dec" */
export function formatShortDate(ymd) {
  const { m, d } = parts(ymd);
  return `${d} ${MONTHS[m - 1]}`;
}

export function subjectTone(subjectId) {
  const key = String(subjectId || "");
  let hash = 0;
  for (let i = 0; i < key.length; i += 1) hash = (hash * 31 + key.charCodeAt(i)) % 997;
  return `sc-tone-${hash % 5}`;
}
