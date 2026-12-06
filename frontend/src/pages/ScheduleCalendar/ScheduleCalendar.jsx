import { useEffect, useMemo, useState } from "react";
import { CalendarRange, CheckCircle2, DoorOpen, Repeat, X } from "lucide-react";
import CalendarView from "./CalendarView";
import SubstitutionsTab from "./SubstitutionsTab";
import RoomsTab from "./RoomsTab";
import { apiRequest, getStoredUser } from "./scheduleUtils";
import "./ScheduleCalendar.css";

export default function ScheduleCalendar() {
  const user = useMemo(() => getStoredUser(), []);
  const isAdmin = user.role === "admin";
  const isTeacher = user.role === "teacher";
  const userId = user.userId || user.id || user._id || "";

  const [tab, setTab] = useState("calendar");
  const [notice, setNotice] = useState("");
  const [periods, setPeriods] = useState([]);

  useEffect(() => {
    if (!isAdmin) return undefined;
    let ignore = false;
    apiRequest("/api/academic/period-slots")
      .then((data) => {
        if (!ignore) setPeriods((Array.isArray(data) ? data : []).sort((a, b) => a.periodNumber - b.periodNumber));
      })
      .catch(() => {});
    return () => {
      ignore = true;
    };
  }, [isAdmin]);

  useEffect(() => {
    if (!notice) return undefined;
    const t = setTimeout(() => setNotice(""), 6000);
    return () => clearTimeout(t);
  }, [notice]);

  const tabs = [
    { key: "calendar", label: "Calendar", icon: CalendarRange },
    { key: "substitutions", label: "Substitutions", icon: Repeat },
    ...(isAdmin ? [{ key: "rooms", label: "Rooms", icon: DoorOpen }] : []),
  ];

  return (
    <div className="sc-page">
      <div className="ui-page-header">
        <div>
          <h1>Schedule Calendar</h1>
          <p>
            {isAdmin
              ? "Dated weekly schedule, substitute teachers and room allocation."
              : "Your dated teaching schedule, including lectures you are covering."}
          </p>
        </div>
      </div>

      <div className="ui-tabs" role="tablist" aria-label="Schedule sections">
        {tabs.map(({ key, label, icon: Icon }) => (
          <button
            key={key}
            type="button"
            role="tab"
            aria-selected={tab === key}
            className={`ui-tab ${tab === key ? "active" : ""}`}
            onClick={() => setTab(key)}
          >
            <Icon size={15} />
            {label}
          </button>
        ))}
      </div>

      {notice && (
        <div className="ui-alert ui-alert-success" role="status">
          <CheckCircle2 size={16} />
          <div className="ui-alert-body">{notice}</div>
          <button className="ui-alert-close" onClick={() => setNotice("")} aria-label="Dismiss">
            <X size={14} />
          </button>
        </div>
      )}

      {tab === "calendar" && (
        <CalendarView isAdmin={isAdmin} isTeacher={isTeacher} userId={userId} onNotice={setNotice} />
      )}
      {tab === "substitutions" && <SubstitutionsTab isAdmin={isAdmin} userId={userId} onNotice={setNotice} />}
      {tab === "rooms" && isAdmin && <RoomsTab periods={periods} onNotice={setNotice} />}
    </div>
  );
}
