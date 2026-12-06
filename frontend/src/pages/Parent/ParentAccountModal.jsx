import { useEffect, useMemo, useState } from "react";
import { AlertCircle, Search, Trash2, UserPlus, X } from "lucide-react";
import { API_BASE_URL, getAuthHeaders } from "../../utils/api";
import "./ParentAccountModal.css";

/**
 * Admin modal to create a parent account or edit an existing parent's
 * details and linked students.
 *
 * Props:
 *   parent   - existing parent ({ _id, name, email, phone, linkedStudentIds }) or null to create
 *   onClose  - close without changes
 *   onSaved  - (parent, { created, deleted }) after a successful save/delete
 */
export default function ParentAccountModal({ parent, onClose, onSaved }) {
  const isEdit = Boolean(parent);
  const [name, setName] = useState(parent?.name || "");
  const [email, setEmail] = useState(parent?.email || "");
  const [password, setPassword] = useState("");
  const [phone, setPhone] = useState(parent?.phone || "");
  const [selected, setSelected] = useState(() => (parent?.linkedStudentIds || []).map(String));
  const [students, setStudents] = useState([]);
  const [loadingStudents, setLoadingStudents] = useState(true);
  const [search, setSearch] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(null);

  useEffect(() => {
    let ignore = false;
    fetch(`${API_BASE_URL}/api/students`, { headers: getAuthHeaders() })
      .then((res) => (res.ok ? res.json() : []))
      .then((data) => {
        if (!ignore) {
          setStudents(Array.isArray(data) ? data : []);
          setLoadingStudents(false);
        }
      })
      .catch(() => {
        if (!ignore) {
          setError("Could not load students.");
          setLoadingStudents(false);
        }
      });
    return () => {
      ignore = true;
    };
  }, []);

  useEffect(() => {
    const onKey = (e) => e.key === "Escape" && !saving && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose, saving]);

  const studentById = useMemo(() => new Map(students.map((s) => [String(s._id), s])), [students]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = q
      ? students.filter(
          (s) =>
            (s.name || "").toLowerCase().includes(q) ||
            (s.rollNo || "").toLowerCase().includes(q) ||
            (s.className || "").toLowerCase().includes(q)
        )
      : students;
    return list.slice(0, 100);
  }, [students, search]);

  const toggle = (id) => {
    setSelected((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError(null);
    if (!name.trim()) return setError("Name is required.");
    if (!isEdit) {
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) return setError("Enter a valid email address.");
      if (password.length < 6) return setError("Password must be at least 6 characters.");
    }
    setSaving(true);
    try {
      const url = isEdit
        ? `${API_BASE_URL}/api/parent/accounts/${parent._id}`
        : `${API_BASE_URL}/api/parent/accounts`;
      const body = isEdit
        ? { name: name.trim(), phone: phone.trim(), studentIds: selected }
        : { name: name.trim(), email: email.trim(), password, phone: phone.trim(), studentIds: selected };
      const res = await fetch(url, {
        method: isEdit ? "PUT" : "POST",
        headers: getAuthHeaders(),
        body: JSON.stringify(body),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.message || "Could not save parent account.");
      onSaved(data.parent, { created: !isEdit });
    } catch (err) {
      setError(err.message);
      setSaving(false);
    }
  };

  const handleDelete = async () => {
    if (!isEdit) return;
    if (!window.confirm(`Delete the parent account for ${parent.name}? This cannot be undone.`)) return;
    setSaving(true);
    setError(null);
    try {
      const res = await fetch(`${API_BASE_URL}/api/parent/accounts/${parent._id}`, {
        method: "DELETE",
        headers: getAuthHeaders(),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.message || "Could not delete parent account.");
      onSaved(parent, { deleted: true });
    } catch (err) {
      setError(err.message);
      setSaving(false);
    }
  };

  return (
    <div className="ui-modal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && !saving && onClose()}>
      <form className="ui-modal pam-modal" onSubmit={handleSubmit} role="dialog" aria-modal="true" aria-labelledby="pam-title">
        <div className="ui-modal-header">
          <div>
            <h2 id="pam-title">{isEdit ? "Edit parent account" : "Add parent"}</h2>
            <p>{isEdit ? parent.email : "Parents sign in with this email to follow their children's attendance."}</p>
          </div>
          <button type="button" className="ui-btn ui-btn-ghost ui-btn-icon" onClick={onClose} aria-label="Close" disabled={saving}>
            <X size={16} />
          </button>
        </div>

        <div className="ui-modal-body">
          {error && (
            <div className="ui-alert ui-alert-danger" role="alert">
              <AlertCircle size={16} />
              <div className="ui-alert-body">{error}</div>
            </div>
          )}

          <div className="pam-grid">
            <div className="ui-field">
              <label className="ui-label" htmlFor="pam-name">Full name</label>
              <input id="pam-name" className="ui-input" value={name} onChange={(e) => setName(e.target.value)} autoFocus />
            </div>
            <div className="ui-field">
              <label className="ui-label" htmlFor="pam-phone">Phone</label>
              <input id="pam-phone" className="ui-input" value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="Optional" />
            </div>
            {!isEdit && (
              <>
                <div className="ui-field">
                  <label className="ui-label" htmlFor="pam-email">Email</label>
                  <input id="pam-email" type="email" className="ui-input" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="off" />
                </div>
                <div className="ui-field">
                  <label className="ui-label" htmlFor="pam-password">Password</label>
                  <input
                    id="pam-password"
                    type="password"
                    className="ui-input"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    autoComplete="new-password"
                  />
                  <span className="ui-help">At least 6 characters. Share it with the parent securely.</span>
                </div>
              </>
            )}
          </div>

          <div className="ui-field pam-students">
            <span className="ui-label">Linked students ({selected.length})</span>
            {selected.length > 0 && (
              <div className="pam-chips">
                {selected.map((id) => {
                  const s = studentById.get(id);
                  return (
                    <span key={id} className="ui-badge ui-badge-primary pam-chip">
                      {s ? `${s.name} · ${s.rollNo}` : "Student"}
                      <button type="button" onClick={() => toggle(id)} aria-label={`Remove ${s?.name || "student"}`}>
                        <X size={12} />
                      </button>
                    </span>
                  );
                })}
              </div>
            )}
            <div className="ui-search">
              <Search size={15} />
              <input
                className="ui-input"
                placeholder="Search by name, roll no. or class"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                aria-label="Search students"
              />
            </div>
            <div className="pam-list" role="listbox" aria-multiselectable="true">
              {loadingStudents ? (
                <div className="ui-loading pam-list-state">
                  <span className="ui-spinner" /> Loading students...
                </div>
              ) : filtered.length === 0 ? (
                <div className="pam-list-state ui-muted">No students match.</div>
              ) : (
                filtered.map((s) => {
                  const id = String(s._id);
                  return (
                    <label key={id} className={`pam-option ${selected.includes(id) ? "selected" : ""}`}>
                      <input type="checkbox" checked={selected.includes(id)} onChange={() => toggle(id)} />
                      <span className="pam-option-text">
                        <span className="ui-cell-primary">{s.name}</span>
                        <span className="ui-cell-sub">
                          <span className="ui-mono">{s.rollNo}</span> · {s.classSectionId?.name || s.className}
                        </span>
                      </span>
                    </label>
                  );
                })
              )}
            </div>
          </div>
        </div>

        <div className="ui-modal-footer pam-footer">
          {isEdit && (
            <button type="button" className="ui-btn ui-btn-danger-outline pam-delete" onClick={handleDelete} disabled={saving}>
              <Trash2 size={14} /> Delete
            </button>
          )}
          <button type="button" className="ui-btn ui-btn-secondary" onClick={onClose} disabled={saving}>
            Cancel
          </button>
          <button type="submit" className="ui-btn ui-btn-primary" disabled={saving}>
            {saving ? <span className="ui-spinner pam-spinner" /> : <UserPlus size={14} />}
            {isEdit ? "Save changes" : "Create parent"}
          </button>
        </div>
      </form>
    </div>
  );
}
