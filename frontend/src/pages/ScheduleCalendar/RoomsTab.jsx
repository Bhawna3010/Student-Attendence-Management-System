import { useEffect, useState } from "react";
import { Building2, CircleAlert, DoorOpen, Pencil, Plus, Search, Trash2, X } from "lucide-react";
import { apiRequest, ROOM_TYPES, todayYmd, weekdayName } from "./scheduleUtils";

const WEEK_DAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const EMPTY_FORM = { name: "", building: "", capacity: 60, type: "Classroom", status: "Active" };

function RoomModal({ room, onClose, onSaved }) {
  const [form, setForm] = useState(
    room
      ? { name: room.name, building: room.building || "", capacity: room.capacity || 60, type: room.type || "Classroom", status: room.status || "Active" }
      : EMPTY_FORM
  );
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const isEdit = Boolean(room?.id);

  const submit = async (e) => {
    e.preventDefault();
    if (!form.name.trim()) {
      setError("Room name is required.");
      return;
    }
    setSaving(true);
    setError("");
    try {
      const body = { ...form, capacity: Number(form.capacity) };
      const data = isEdit
        ? await apiRequest(`/api/substitutions/rooms/${room.id}`, { method: "PUT", body })
        : await apiRequest("/api/substitutions/rooms", { method: "POST", body });
      const renamed = data.slotsRenamed ? ` ${data.slotsRenamed} timetable slot(s) updated to the new name.` : "";
      onSaved(`${data.message || "Room saved."}${renamed}`);
    } catch (err) {
      setError(err.message || "Could not save room.");
      setSaving(false);
    }
  };

  return (
    <div className="ui-modal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="ui-modal" role="dialog" aria-modal="true" aria-labelledby="sc-room-title">
        <div className="ui-modal-header">
          <div>
            <h2 id="sc-room-title">{isEdit ? "Edit room" : room ? "Register room" : "Add room"}</h2>
            <p>Rooms are offered when scheduling lectures and assigning substitutes.</p>
          </div>
          <button type="button" className="ui-btn ui-btn-ghost ui-btn-icon ui-btn-sm" onClick={onClose} aria-label="Close">
            <X size={16} />
          </button>
        </div>
        <form onSubmit={submit} className="sc-modal-form">
          <div className="ui-modal-body">
            {error && (
              <div className="ui-alert ui-alert-danger" role="alert">
                <CircleAlert size={16} />
                <div className="ui-alert-body">{error}</div>
              </div>
            )}
            <div className="ui-form-grid">
              <div className="ui-field">
                <label className="ui-label" htmlFor="sc-r-name">Name</label>
                <input id="sc-r-name" className="ui-input" value={form.name} maxLength={80} required
                  onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="e.g. Room 204" />
              </div>
              <div className="ui-field">
                <label className="ui-label" htmlFor="sc-r-building">Building</label>
                <input id="sc-r-building" className="ui-input" value={form.building} maxLength={80}
                  onChange={(e) => setForm({ ...form, building: e.target.value })} placeholder="e.g. Academic Block A" />
              </div>
              <div className="ui-field">
                <label className="ui-label" htmlFor="sc-r-type">Type</label>
                <select id="sc-r-type" className="ui-select" value={form.type} onChange={(e) => setForm({ ...form, type: e.target.value })}>
                  {ROOM_TYPES.map((t) => (
                    <option key={t} value={t}>{t}</option>
                  ))}
                </select>
              </div>
              <div className="ui-field">
                <label className="ui-label" htmlFor="sc-r-cap">Capacity</label>
                <input id="sc-r-cap" type="number" min={1} max={2000} className="ui-input" value={form.capacity} required
                  onChange={(e) => setForm({ ...form, capacity: e.target.value })} />
              </div>
              <div className="ui-field">
                <label className="ui-label" htmlFor="sc-r-status">Status</label>
                <select id="sc-r-status" className="ui-select" value={form.status} onChange={(e) => setForm({ ...form, status: e.target.value })}>
                  <option value="Active">Active</option>
                  <option value="Inactive">Inactive (cannot be allocated)</option>
                </select>
              </div>
            </div>
          </div>
          <div className="ui-modal-footer">
            <button type="button" className="ui-btn ui-btn-secondary" onClick={onClose}>Cancel</button>
            <button type="submit" className="ui-btn ui-btn-primary" disabled={saving}>
              {saving ? "Saving..." : isEdit ? "Save changes" : "Add room"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

function FreeRoomFinder({ periods }) {
  const lecturePeriods = periods.filter((p) => !p.isBreak && p.status !== "Inactive");
  const [mode, setMode] = useState("day"); // day | date
  const [day, setDay] = useState(() => {
    const name = weekdayName(todayYmd());
    return WEEK_DAYS.includes(name) ? name : "Monday";
  });
  const [date, setDate] = useState(todayYmd());
  const [period, setPeriod] = useState("");
  const [result, setResult] = useState(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  const effectivePeriod = period || (lecturePeriods[0] ? String(lecturePeriods[0].periodNumber) : "");

  const search = async (e) => {
    e?.preventDefault();
    if (!effectivePeriod) return;
    setLoading(true);
    setError("");
    try {
      const query = mode === "day" ? { dayOfWeek: day, periodNumber: effectivePeriod } : { date, periodNumber: effectivePeriod };
      setResult(await apiRequest("/api/substitutions/rooms/availability", { query }));
    } catch (err) {
      setError(err.message || "Could not check availability.");
      setResult(null);
    } finally {
      setLoading(false);
    }
  };

  const free = (result?.rooms || []).filter((r) => r.status === "free" && r.roomStatus === "Active");
  const occupied = (result?.rooms || []).filter((r) => r.status === "occupied");

  return (
    <div className="ui-card">
      <div className="ui-card-header">
        <div>
          <h3>Find a free room</h3>
          <p>Check which rooms are free in a weekly period, or on a specific date (substitutions included).</p>
        </div>
      </div>
      <form className="ui-toolbar sc-finder" onSubmit={search}>
        <div className="ui-field sc-finder-mode">
          <span className="ui-label">Check by</span>
          <div className="ui-segmented" role="tablist" aria-label="Check by">
            <button type="button" role="tab" aria-selected={mode === "day"} className={mode === "day" ? "active" : ""} onClick={() => setMode("day")}>
              Weekday
            </button>
            <button type="button" role="tab" aria-selected={mode === "date"} className={mode === "date" ? "active" : ""} onClick={() => setMode("date")}>
              Date
            </button>
          </div>
        </div>
        {mode === "day" ? (
          <div className="ui-field">
            <label className="ui-label" htmlFor="sc-f-day">Day</label>
            <select id="sc-f-day" className="ui-select" value={day} onChange={(e) => setDay(e.target.value)}>
              {WEEK_DAYS.map((d) => (
                <option key={d} value={d}>{d}</option>
              ))}
            </select>
          </div>
        ) : (
          <div className="ui-field">
            <label className="ui-label" htmlFor="sc-f-date">Date</label>
            <input id="sc-f-date" type="date" className="ui-input" value={date} onChange={(e) => setDate(e.target.value)} required />
          </div>
        )}
        <div className="ui-field">
          <label className="ui-label" htmlFor="sc-f-period">Period</label>
          <select id="sc-f-period" className="ui-select" value={effectivePeriod} onChange={(e) => setPeriod(e.target.value)}>
            {lecturePeriods.map((p) => (
              <option key={p.periodNumber} value={p.periodNumber}>
                {p.name} ({p.startTime} – {p.endTime})
              </option>
            ))}
          </select>
        </div>
        <button type="submit" className="ui-btn ui-btn-primary sc-finder-btn" disabled={loading || !effectivePeriod}>
          <Search size={15} />
          {loading ? "Checking..." : "Check"}
        </button>
      </form>

      {error && (
        <div className="sc-card-alert">
          <div className="ui-alert ui-alert-danger" role="alert">
            <CircleAlert size={16} />
            <div className="ui-alert-body">{error}</div>
          </div>
        </div>
      )}

      {result && (
        <div className="sc-finder-results">
          <div>
            <h4 className="sc-section-title">
              Free <span className="ui-badge ui-badge-success">{free.length}</span>
            </h4>
            {free.length === 0 ? (
              <p className="sc-muted">No free rooms in this period.</p>
            ) : (
              <ul className="sc-room-list">
                {free.map((r) => (
                  <li key={r.name}>
                    <DoorOpen size={14} className="sc-free-icon" />
                    <span className="sc-room-name">{r.name}</span>
                    <span className="sc-muted">
                      {[r.type, r.capacity ? `${r.capacity} seats` : null, r.building].filter(Boolean).join(" · ") || "Unregistered room"}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </div>
          <div>
            <h4 className="sc-section-title">
              Occupied <span className="ui-badge ui-badge-warning">{occupied.length}</span>
            </h4>
            {occupied.length === 0 ? (
              <p className="sc-muted">Every room is free.</p>
            ) : (
              <ul className="sc-room-list">
                {occupied.map((r) => (
                  <li key={r.name}>
                    <Building2 size={14} className="sc-occupied-icon" />
                    <span className="sc-room-name">{r.name}</span>
                    <span className="sc-muted">
                      {r.occupiedBy?.class} · {r.occupiedBy?.subject} · {r.occupiedBy?.teacher}
                      {r.occupiedBy?.substituted ? " (substitute)" : ""}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

export default function RoomsTab({ periods, onNotice }) {
  const [rooms, setRooms] = useState([]);
  const [loadedReload, setLoadedReload] = useState(-1);
  const [error, setError] = useState("");
  const [reload, setReload] = useState(0);
  const [editing, setEditing] = useState(null); // null | {} (new) | room
  const loading = loadedReload === -1;

  useEffect(() => {
    let ignore = false;
    apiRequest("/api/substitutions/rooms")
      .then((data) => {
        if (ignore) return;
        setRooms(Array.isArray(data) ? data : []);
        setError("");
        setLoadedReload(reload);
      })
      .catch((err) => {
        if (ignore) return;
        setError(err.message || "Could not load rooms.");
        setLoadedReload(reload);
      });
    return () => {
      ignore = true;
    };
  }, [reload]);

  const remove = async (room) => {
    if (!window.confirm(`Delete room "${room.name}"? This cannot be undone.`)) return;
    try {
      const data = await apiRequest(`/api/substitutions/rooms/${room.id}`, { method: "DELETE" });
      onNotice?.(data.message || "Room deleted.");
      setReload((n) => n + 1);
    } catch (err) {
      setError(err.message || "Could not delete room.");
    }
  };

  return (
    <div className="sc-rooms">
      <div className="ui-card">
        <div className="ui-card-header">
          <div>
            <h3>Rooms</h3>
            <p>Registered rooms and rooms already used in the timetable.</p>
          </div>
          <button type="button" className="ui-btn ui-btn-primary" onClick={() => setEditing({})}>
            <Plus size={16} />
            Add room
          </button>
        </div>

        {error && (
          <div className="sc-card-alert">
            <div className="ui-alert ui-alert-danger" role="alert">
              <CircleAlert size={16} />
              <div className="ui-alert-body">{error}</div>
              <button className="ui-alert-close" onClick={() => setError("")} aria-label="Dismiss">
                <X size={14} />
              </button>
            </div>
          </div>
        )}

        {loading ? (
          <div className="ui-loading">
            <span className="ui-spinner" /> Loading rooms...
          </div>
        ) : rooms.length === 0 ? (
          <div className="ui-empty">
            <div className="ui-empty-icon">
              <DoorOpen size={20} />
            </div>
            <h3>No rooms yet</h3>
            <p>Add rooms so they can be allocated in the timetable.</p>
          </div>
        ) : (
          <div className="ui-table-wrap">
            <table className="ui-table sc-room-table">
              <thead>
                <tr>
                  <th>Name</th>
                  <th>Building</th>
                  <th>Type</th>
                  <th>Capacity</th>
                  <th>Status</th>
                  <th>Slots / week</th>
                  <th className="sc-col-actions" aria-label="Actions" />
                </tr>
              </thead>
              <tbody>
                {rooms.map((r) => (
                  <tr key={r.id || r.name}>
                    <td>
                      <div className="ui-cell-primary">{r.name}</div>
                      {!r.registered && <div className="ui-cell-sub">Used in timetable, not registered</div>}
                    </td>
                    <td>{r.building || <span className="sc-muted">—</span>}</td>
                    <td>{r.type || <span className="sc-muted">—</span>}</td>
                    <td>{r.capacity ?? <span className="sc-muted">—</span>}</td>
                    <td>
                      <span className={`ui-badge ${r.status === "Active" ? "ui-badge-success" : ""}`}>{r.status}</span>
                    </td>
                    <td>
                      <span className="sc-usage">
                        <span className="sc-usage-bar">
                          <span style={{ width: `${Math.min(100, Math.round(((r.weeklySlots || 0) / 36) * 100))}%` }} />
                        </span>
                        {r.weeklySlots}
                      </span>
                    </td>
                    <td className="sc-col-actions">
                      <div className="sc-row-actions">
                        {r.registered ? (
                          <>
                            <button type="button" className="ui-btn ui-btn-ghost ui-btn-icon ui-btn-sm" onClick={() => setEditing(r)} aria-label={`Edit ${r.name}`} title="Edit room">
                              <Pencil size={14} />
                            </button>
                            <button type="button" className="ui-btn ui-btn-ghost ui-btn-icon ui-btn-sm sc-btn-delete" onClick={() => remove(r)} aria-label={`Delete ${r.name}`} title="Delete room">
                              <Trash2 size={14} />
                            </button>
                          </>
                        ) : (
                          <button type="button" className="ui-btn ui-btn-secondary ui-btn-sm" onClick={() => setEditing({ name: r.name })}>
                            Register
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <FreeRoomFinder periods={periods} />

      {editing && (
        <RoomModal
          room={editing.id ? editing : editing.name ? { name: editing.name } : null}
          onClose={() => setEditing(null)}
          onSaved={(msg) => {
            setEditing(null);
            setReload((n) => n + 1);
            onNotice?.(msg);
          }}
        />
      )}
    </div>
  );
}
