import React, { useEffect, useMemo, useRef, useState } from "react";
import "./App.css";
import {
  cloudEnabled,
  cloudGetUser,
  cloudDeleteAccount,
  cloudDeleteAppState,
  cloudLoadAppState,
  cloudRefresh,
  cloudSaveAppState,
  cloudSignIn,
  cloudSignOut,
  cloudSignUp,
} from "./cloud";

const STORAGE_KEY = "neon_task_tracker_v2";
const XP_KEY = "neon_xp_v1";
const STREAK_KEY = "neon_streak_v1";
const LAST_DONE_DAY_KEY = "neon_last_done_day_v1";
const LEGACY_CALENDAR_ITEMS_KEY = "neon_calendar_items_v1";
const TIMER_HISTORY_KEY = "neon_timer_history_v1";
const XP_SECONDS_BANK_KEY = "neon_xp_seconds_bank_v1";
const AUTH_USERS_KEY = "neon_auth_users_v1";
const AUTH_SESSION_KEY = "neon_auth_session_v1";
const CLOUD_SESSION_KEY = "neon_cloud_session_v1";
const MIN_MONTH_OFFSET = -12;
const MAX_MONTH_OFFSET = 36;

function uid() {
  return `${Date.now()}_${Math.random().toString(16).slice(2)}`;
}

function clampStr(s, max = 120) {
  const str = (s ?? "").toString();
  return str.length > max ? str.slice(0, max - 1) + "…" : str;
}

function formatDateTimeInputValue(v) {
  if (!v) return "";
  return v; // yyyy-mm-ddThh:mm
}

function splitDateTimeValue(v) {
  const normalized = formatDateTimeInputValue(v);
  if (!normalized) return { date: "", time: "09:00" };
  const [date, timeRaw] = normalized.split("T");
  const time = timeRaw ? timeRaw.slice(0, 5) : "09:00";
  return { date: date || "", time: time || "09:00" };
}

function composeDateTimeValue(date, time) {
  if (!date) return "";
  return `${date}T${(time || "09:00").slice(0, 5)}`;
}

function formatDateTimeDisplay(v) {
  const normalized = formatDateTimeInputValue(v);
  if (!normalized) return "Select date & time";
  return normalized.replace("T", " ");
}

function datePart(v) {
  if (!v) return "";
  return String(v).split("T")[0] || "";
}

function parseLabels(raw) {
  return String(raw || "")
    .split(",")
    .map((x) => x.trim())
    .filter(Boolean)
    .map((x) => clampStr(x, 30))
    .slice(0, 8);
}

function normalizeTaskRange(startAt, endAt) {
  const start = formatDateTimeInputValue(startAt);
  const end = formatDateTimeInputValue(endAt);
  if (!start) return { startAt: "", endAt: "" };
  if (!end) return { startAt: start, endAt: "" };
  return new Date(end).getTime() >= new Date(start).getTime()
    ? { startAt: start, endAt: end }
    : { startAt: start, endAt: start };
}

function taskDateTimeStart(task) {
  return task.startAt || (task.dueDate ? `${task.dueDate}T09:00` : "");
}

function taskDateTimeEnd(task) {
  return task.endAt || "";
}

function taskDueDate(task) {
  return datePart(taskDateTimeStart(task)) || task.dueDate || "";
}

function taskDateKeys(task) {
  const startKey = taskDueDate(task);
  const endKey = datePart(taskDateTimeEnd(task)) || startKey;
  if (!startKey) return [];

  const start = new Date(`${startKey}T00:00:00`);
  const end = new Date(`${endKey}T00:00:00`);
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) return [startKey];
  const min = start.getTime() <= end.getTime() ? start : end;
  const max = start.getTime() <= end.getTime() ? end : start;

  const keys = [];
  for (let d = new Date(min); d.getTime() <= max.getTime(); d.setDate(d.getDate() + 1)) {
    keys.push(localDateKey(d));
  }
  return keys;
}

function isOverdue(task) {
  if (!task || task.done) return false;
  const end = taskDateTimeEnd(task) || taskDateTimeStart(task);
  if (!end) return false;
  const now = new Date();
  const dd = new Date(end);
  if (Number.isNaN(dd.getTime())) return false;
  return dd.getTime() < now.getTime();
}

function dayKey(d = new Date()) {
  return d.toISOString().slice(0, 10); // YYYY-MM-DD
}

function localDateKey(d) {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

function safeNumber(x, fallback = 0) {
  const n = Number(x);
  return Number.isFinite(n) ? n : fallback;
}

function formatClock(totalSeconds) {
  const s = Math.max(0, safeNumber(totalSeconds, 0));
  const mm = String(Math.floor(s / 60)).padStart(2, "0");
  const ss = String(s % 60).padStart(2, "0");
  return `${mm}:${ss}`;
}

function formatDuration(totalSeconds) {
  const s = Math.max(0, safeNumber(totalSeconds, 0));
  const hh = Math.floor(s / 3600);
  const mm = Math.floor((s % 3600) / 60);
  const ss = s % 60;
  if (hh > 0) return `${String(hh).padStart(2, "0")}:${String(mm).padStart(2, "0")}:${String(ss).padStart(2, "0")}`;
  return `${String(mm).padStart(2, "0")}:${String(ss).padStart(2, "0")}`;
}

const NeonIcon = ({ children }) => (
  <span
    style={{
      display: "inline-flex",
      alignItems: "center",
      justifyContent: "center",
      width: 24,
      height: 24,
      borderRadius: 8,
      background:
        "linear-gradient(180deg, rgba(0,255,209,0.16), rgba(255,0,245,0.10))",
      border: "1px solid rgba(0,255,209,0.22)",
      boxShadow: "0 0 18px rgba(0,255,209,0.18)",
      color: "rgba(229,255,252,0.95)",
      fontSize: 12,
      flex: "0 0 auto",
      userSelect: "none",
    }}
    aria-hidden="true"
  >
    {children}
  </span>
);

const ChronoBoltMark = ({ size = 42 }) => (
  <svg
    viewBox="0 0 46 46"
    aria-hidden="true"
    style={{
      width: size,
      height: size,
      filter:
        "drop-shadow(0 0 8px rgba(0,255,209,0.28)) drop-shadow(0 0 8px rgba(255,0,245,0.26))",
    }}
  >
    <circle
      cx="23"
      cy="23"
      r="14.8"
      stroke="rgba(0,255,209,0.78)"
      strokeWidth="2.1"
      fill="none"
    />
    <path
      d="M23 23L23 14.5"
      stroke="rgba(0,255,209,0.95)"
      strokeWidth="2.4"
      strokeLinecap="round"
      fill="none"
    />
    <path
      d="M23 23L29.2 23"
      stroke="rgba(0,255,209,0.95)"
      strokeWidth="2.4"
      strokeLinecap="round"
      fill="none"
    />
    <path
      d="M25.8 7.8C32.7 8.9 38.2 14.5 39.2 21.4"
      stroke="rgba(255,0,245,0.45)"
      strokeWidth="1.8"
      strokeLinecap="round"
      fill="none"
    />
    <path
      d="M22.4 12L29.8 12L26.7 19.2L33.4 19.2L21.8 34L25.2 23.6L18.9 23.6Z"
      fill="rgba(255,0,245,0.9)"
      stroke="rgba(255,0,245,0.95)"
      strokeWidth="0.5"
    />
    <path
      d="M9.8 24.8C10.5 31.8 15.9 37.4 22.8 38.7"
      stroke="rgba(0,255,209,0.45)"
      strokeWidth="1.8"
      strokeLinecap="round"
      fill="none"
    />
  </svg>
);

const MENU_APPS = [
  { id: "tasks", name: "Tasks", note: "Manage daily objectives" },
  { id: "calendar", name: "Calendars", note: "View the current month" },
  { id: "pomodoro", name: "Pomodoro Timers", note: "Focus sprint sessions" },
  { id: "stats", name: "Stats", note: "Performance and trends" },
  { id: "achievements", name: "Achievements", note: "Track milestones" },
  { id: "friends", name: "Friends (Coming Soon)", note: "Accountability circle" },
  { id: "discover", name: "Discover (Coming Soon)", note: "Find new productivity ideas" },
  { id: "settings", name: "Settings", note: "Tune your workspace" },
];

export default function App() {
  const [cloudSession, setCloudSession] = useState(() => {
    try {
      const raw = localStorage.getItem(CLOUD_SESSION_KEY);
      return raw ? JSON.parse(raw) : null;
    } catch {
      return null;
    }
  });
  const [cloudReady, setCloudReady] = useState(!cloudEnabled);

  const [authUsers, setAuthUsers] = useState(() => {
    try {
      const raw = localStorage.getItem(AUTH_USERS_KEY);
      if (!raw) return [];
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  });
  const [sessionUserId, setSessionUserId] = useState(() => {
    try {
      return localStorage.getItem(AUTH_SESSION_KEY) || "";
    } catch {
      return "";
    }
  });
  const [authMode, setAuthMode] = useState("signin"); // signin | signup
  const [authName, setAuthName] = useState("");
  const [authEmail, setAuthEmail] = useState("");
  const [authPassword, setAuthPassword] = useState("");
  const [authError, setAuthError] = useState("");

  const localCurrentUser = useMemo(
    () => authUsers.find((u) => u.id === sessionUserId) || null,
    [authUsers, sessionUserId]
  );
  const currentUser = cloudEnabled
    ? cloudSession?.user
      ? {
          id: cloudSession.user.id,
          email: cloudSession.user.email || "",
          name:
            cloudSession.user.user_metadata?.name ||
            cloudSession.user.email ||
            "User",
        }
      : null
    : localCurrentUser;
  const displayName = currentUser?.name?.trim?.() || "Operator";

  const [tasks, setTasks] = useState([]);
  const [xp, setXp] = useState(0);
  const [streak, setStreak] = useState(0);
  const [lastDoneDay, setLastDoneDay] = useState("");

  const [objective, setObjective] = useState("");
  const [intel, setIntel] = useState("");
  const [startAt, setStartAt] = useState("");
  const [endAt, setEndAt] = useState("");
  const [labelsInput, setLabelsInput] = useState("");
  const [filter, setFilter] = useState("all"); // all | active | done
  const [labelFilter, setLabelFilter] = useState("all");
  const [query, setQuery] = useState("");
  const [editingId, setEditingId] = useState(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const [selectedApp, setSelectedApp] = useState("tasks");
  const [settingsModalOpen, setSettingsModalOpen] = useState(false);
  const [deleteConfirmOpen, setDeleteConfirmOpen] = useState(false);
  const [deleteConfirmBusy, setDeleteConfirmBusy] = useState(false);
  const [deleteConfirmError, setDeleteConfirmError] = useState("");
  const [timerTool, setTimerTool] = useState("pomodoro"); // pomodoro | stopwatch
  const [timerTaskId, setTimerTaskId] = useState("");
  const [timerHistory, setTimerHistory] = useState([]);
  const [xpSecondsBank, setXpSecondsBank] = useState(0);
  const [focusMinutes, setFocusMinutes] = useState(25);
  const [breakMinutes, setBreakMinutes] = useState(5);
  const [longBreakMinutes, setLongBreakMinutes] = useState(15);
  const [sessionsPerLongBreak, setSessionsPerLongBreak] = useState(4);
  const [pomodoroMode, setPomodoroMode] = useState("focus"); // focus | break | longBreak
  const [pomodoroRunning, setPomodoroRunning] = useState(false);
  const [pomodoroSecondsLeft, setPomodoroSecondsLeft] = useState(25 * 60);
  const [completedFocusSessions, setCompletedFocusSessions] = useState(0);
  const [stopwatchRunning, setStopwatchRunning] = useState(false);
  const [stopwatchSeconds, setStopwatchSeconds] = useState(0);
  const [calendarMonthOffset, setCalendarMonthOffset] = useState(0);
  const [selectedDate, setSelectedDate] = useState(() => localDateKey(new Date()));
  const [calendarModal, setCalendarModal] = useState({
    isOpen: false,
    mode: "create",
    taskId: null,
    title: "",
    notes: "",
    startAt: `${localDateKey(new Date())}T09:00`,
    endAt: "",
    labelsInput: "",
  });
  const [dateTimePicker, setDateTimePicker] = useState({
    isOpen: false,
    target: "",
    date: "",
    time: "09:00",
    monthAnchor: localDateKey(new Date()).slice(0, 7), // yyyy-mm
  });
  const [editDraft, setEditDraft] = useState({
    title: "",
    notes: "",
    startAt: "",
    endAt: "",
    labelsInput: "",
  });

  const titleRef = useRef(null);

  const pomodoroDurationFor = useMemo(
    () => ({
      focus: Math.max(1, focusMinutes) * 60,
      break: Math.max(1, breakMinutes) * 60,
      longBreak: Math.max(1, longBreakMinutes) * 60,
    }),
    [focusMinutes, breakMinutes, longBreakMinutes]
  );

  function userScopedKey(base) {
    return currentUser ? `${base}_${currentUser.id}` : base;
  }

  useEffect(() => {
    if (cloudEnabled) return;
    localStorage.setItem(AUTH_USERS_KEY, JSON.stringify(authUsers));
  }, [authUsers]);

  useEffect(() => {
    if (cloudEnabled) return;
    if (sessionUserId) localStorage.setItem(AUTH_SESSION_KEY, sessionUserId);
    else localStorage.removeItem(AUTH_SESSION_KEY);
  }, [sessionUserId]);

  useEffect(() => {
    if (!cloudEnabled) return;
    let cancelled = false;
    const boot = async () => {
      if (!cloudSession) {
        if (!cancelled) setCloudReady(true);
        return;
      }
      try {
        let session = cloudSession;
        const nowSec = Math.floor(Date.now() / 1000);
        if (
          session.refresh_token &&
          session.expires_at &&
          nowSec >= safeNumber(session.expires_at, 0) - 30
        ) {
          const refreshed = await cloudRefresh(session.refresh_token);
          session = {
            access_token: refreshed.access_token,
            refresh_token: refreshed.refresh_token || session.refresh_token,
            expires_at: refreshed.expires_at,
            user: refreshed.user || session.user,
          };
        }

        const user = await cloudGetUser(session.access_token);
        const normalized = { ...session, user };
        if (!cancelled) {
          setCloudSession(normalized);
          localStorage.setItem(CLOUD_SESSION_KEY, JSON.stringify(normalized));
          setCloudReady(true);
        }
      } catch {
        if (!cancelled) {
          setCloudSession(null);
          localStorage.removeItem(CLOUD_SESSION_KEY);
          setCloudReady(true);
        }
      }
    };
    boot();
    return () => {
      cancelled = true;
    };
  }, []);

  // Cloud mode cleanup: remove legacy local user accounts/sessions.
  useEffect(() => {
    if (!cloudEnabled) return;
    localStorage.removeItem(AUTH_USERS_KEY);
    localStorage.removeItem(AUTH_SESSION_KEY);
    setAuthUsers([]);
    setSessionUserId("");
  }, []);

  // Load user-scoped data when active profile changes.
  useEffect(() => {
    if (!currentUser) {
      setTasks([]);
      setXp(0);
      setStreak(0);
      setLastDoneDay("");
      setTimerHistory([]);
      setXpSecondsBank(0);
      return;
    }

    if (cloudEnabled) {
      if (!cloudSession?.access_token) return;
      let cancelled = false;
      const loadCloud = async () => {
        try {
          const state = await cloudLoadAppState(
            cloudSession.access_token,
            currentUser.id
          );
          if (cancelled) return;
          if (!state) {
            setTasks([]);
            setXp(0);
            setStreak(0);
            setLastDoneDay("");
            setTimerHistory([]);
            setXpSecondsBank(0);
            return;
          }
          setTasks(Array.isArray(state.tasks) ? state.tasks : []);
          setXp(safeNumber(state.xp, 0));
          setStreak(safeNumber(state.streak, 0));
          setLastDoneDay(state.lastDoneDay || "");
          setTimerHistory(Array.isArray(state.timerHistory) ? state.timerHistory : []);
          setXpSecondsBank(safeNumber(state.xpSecondsBank, 0));
        } catch {
          if (!cancelled) {
            setTasks([]);
            setXp(0);
            setStreak(0);
            setLastDoneDay("");
            setTimerHistory([]);
            setXpSecondsBank(0);
          }
        }
      };
      loadCloud();
      return () => {
        cancelled = true;
      };
    }

    try {
      const rawTasks = localStorage.getItem(userScopedKey(STORAGE_KEY));
      const parsedTasks = rawTasks ? JSON.parse(rawTasks) : [];
      setTasks(Array.isArray(parsedTasks) ? parsedTasks : []);
    } catch {
      setTasks([]);
    }

    setXp(safeNumber(localStorage.getItem(userScopedKey(XP_KEY)), 0));
    setStreak(safeNumber(localStorage.getItem(userScopedKey(STREAK_KEY)), 0));
    setLastDoneDay(localStorage.getItem(userScopedKey(LAST_DONE_DAY_KEY)) || "");

    try {
      const rawHistory = localStorage.getItem(userScopedKey(TIMER_HISTORY_KEY));
      const parsedHistory = rawHistory ? JSON.parse(rawHistory) : [];
      setTimerHistory(Array.isArray(parsedHistory) ? parsedHistory : []);
    } catch {
      setTimerHistory([]);
    }
    setXpSecondsBank(
      safeNumber(localStorage.getItem(userScopedKey(XP_SECONDS_BANK_KEY)), 0)
    );
  }, [cloudSession?.access_token, currentUser]);

  // Persist user-scoped board data.
  useEffect(() => {
    if (cloudEnabled) return;
    if (!currentUser) return;
    localStorage.setItem(userScopedKey(STORAGE_KEY), JSON.stringify(tasks));
  }, [currentUser, tasks]);

  useEffect(() => {
    if (cloudEnabled) return;
    if (!currentUser) return;
    localStorage.setItem(userScopedKey(XP_KEY), String(xp));
  }, [currentUser, xp]);

  useEffect(() => {
    if (cloudEnabled) return;
    if (!currentUser) return;
    localStorage.setItem(userScopedKey(STREAK_KEY), String(streak));
  }, [currentUser, streak]);

  useEffect(() => {
    if (cloudEnabled) return;
    if (!currentUser) return;
    localStorage.setItem(userScopedKey(LAST_DONE_DAY_KEY), String(lastDoneDay));
  }, [currentUser, lastDoneDay]);

  useEffect(() => {
    if (cloudEnabled) return;
    if (!currentUser) return;
    localStorage.setItem(
      userScopedKey(TIMER_HISTORY_KEY),
      JSON.stringify(timerHistory)
    );
  }, [currentUser, timerHistory]);

  useEffect(() => {
    if (cloudEnabled) return;
    if (!currentUser) return;
    localStorage.setItem(userScopedKey(XP_SECONDS_BANK_KEY), String(xpSecondsBank));
  }, [currentUser, xpSecondsBank]);

  useEffect(() => {
    if (!cloudEnabled) return;
    if (!currentUser || !cloudSession?.access_token) return;
    const timeout = window.setTimeout(() => {
      cloudSaveAppState(cloudSession.access_token, currentUser.id, {
        tasks,
        xp,
        streak,
        lastDoneDay,
        timerHistory,
        xpSecondsBank,
      }).catch(() => {
        // Keep local UI responsive; retry on next state change.
      });
    }, 400);
    return () => window.clearTimeout(timeout);
  }, [
    cloudSession?.access_token,
    currentUser,
    lastDoneDay,
    streak,
    tasks,
    timerHistory,
    xp,
    xpSecondsBank,
  ]);

  // One-time migration: older calendar-only entries become dated tasks for active user.
  useEffect(() => {
    if (cloudEnabled) return;
    if (!currentUser) return;
    try {
      const scopedLegacyKey = userScopedKey(LEGACY_CALENDAR_ITEMS_KEY);
      const raw =
        localStorage.getItem(scopedLegacyKey) ||
        localStorage.getItem(LEGACY_CALENDAR_ITEMS_KEY);
      if (!raw) return;

      const parsed = JSON.parse(raw);
      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
        localStorage.removeItem(scopedLegacyKey);
        localStorage.removeItem(LEGACY_CALENDAR_ITEMS_KEY);
        return;
      }

      setTasks((prev) => {
        const existing = new Set(prev.map((t) => `${taskDueDate(t)}::${t.title}`));
        const migrated = [];
        for (const [dateKey, items] of Object.entries(parsed)) {
          if (!Array.isArray(items)) continue;
          for (const item of items) {
            const text = (item ?? "").toString().trim();
            if (!text) continue;
            const title = clampStr(text, 140);
            const signature = `${dateKey}::${title}`;
            if (existing.has(signature)) continue;
            existing.add(signature);
            migrated.push({
              id: uid(),
              title,
              notes: "",
              startAt: `${dateKey}T09:00`,
              endAt: "",
              dueDate: dateKey,
              labels: [],
              trackedSeconds: 0,
              done: false,
              createdAt: Date.now(),
              updatedAt: Date.now(),
            });
          }
        }
        return migrated.length > 0 ? [...migrated, ...prev] : prev;
      });

      localStorage.removeItem(scopedLegacyKey);
      localStorage.removeItem(LEGACY_CALENDAR_ITEMS_KEY);
    } catch {
      // Ignore malformed legacy data.
    }
  }, [currentUser]);

  const stats = useMemo(() => {
    const total = tasks.length;
    const done = tasks.filter((t) => t.done).length;
    const active = total - done;
    const overdue = tasks.filter((t) => isOverdue(t)).length;
    return { total, done, active, overdue };
  }, [tasks]);

  const labelOptions = useMemo(() => {
    const labels = new Set();
    for (const t of tasks) {
      if (!Array.isArray(t.labels)) continue;
      for (const label of t.labels) {
        if (label) labels.add(label);
      }
    }
    return ["all", ...Array.from(labels).sort((a, b) => a.localeCompare(b))];
  }, [tasks]);

  const timerTaskOptions = useMemo(
    () =>
      tasks
        .filter((t) => !t.done)
        .map((t) => ({ id: t.id, title: t.title })),
    [tasks]
  );

  const visibleTasks = useMemo(() => {
    const q = query.trim().toLowerCase();

    return tasks
      .filter((t) => {
        if (filter === "active") return !t.done;
        if (filter === "done") return t.done;
        return true;
      })
      .filter((t) => {
        if (!q) return true;
        const labels = Array.isArray(t.labels) ? t.labels.join(" ") : "";
        const hay = `${t.title} ${t.notes ?? ""} ${labels}`.toLowerCase();
        return hay.includes(q);
      })
      .filter((t) => {
        if (labelFilter === "all") return true;
        return Array.isArray(t.labels) && t.labels.includes(labelFilter);
      })
      .sort((a, b) => {
        // Unfinished first
        if (a.done !== b.done) return a.done ? 1 : -1;

        // Soonest start first (no date goes last)
        const ad = taskDateTimeStart(a)
          ? new Date(taskDateTimeStart(a)).getTime()
          : Number.POSITIVE_INFINITY;
        const bd = taskDateTimeStart(b)
          ? new Date(taskDateTimeStart(b)).getTime()
          : Number.POSITIVE_INFINITY;
        if (ad !== bd) return ad - bd;

        // Newest first
        return b.createdAt - a.createdAt;
      });
  }, [tasks, filter, query, labelFilter]);

  const tasksByDate = useMemo(() => {
    const map = {};
    for (const t of tasks) {
      const keys = taskDateKeys(t);
      for (const key of keys) {
        if (!map[key]) map[key] = [];
        map[key].push(t);
      }
    }
    return map;
  }, [tasks]);

  const calendarView = useMemo(() => {
    const today = new Date();
    const viewMonthStart = new Date(
      today.getFullYear(),
      today.getMonth() + calendarMonthOffset,
      1
    );
    const year = viewMonthStart.getFullYear();
    const month = viewMonthStart.getMonth();
    const monthStart = new Date(year, month, 1);
    const daysInMonth = new Date(year, month + 1, 0).getDate();
    const leadingDays = monthStart.getDay();
    const cells = [];

    for (let i = leadingDays; i >= 1; i -= 1) {
      const d = new Date(year, month, 1 - i);
      cells.push({
        key: `prev-${localDateKey(d)}`,
        dateKey: localDateKey(d),
        dayNumber: d.getDate(),
        isCurrentMonth: false,
        isToday: localDateKey(d) === localDateKey(today),
        isSelected: localDateKey(d) === selectedDate,
        hasItems: Boolean(tasksByDate[localDateKey(d)]?.length),
        monthShift: -1,
      });
    }

    for (let day = 1; day <= daysInMonth; day += 1) {
      const d = new Date(year, month, day);
      const isToday =
        today.getFullYear() === year &&
        today.getMonth() === month &&
        today.getDate() === day;

      cells.push({
        key: `curr-${localDateKey(d)}`,
        dateKey: localDateKey(d),
        dayNumber: day,
        isCurrentMonth: true,
        isToday,
        isSelected: localDateKey(d) === selectedDate,
        hasItems: Boolean(tasksByDate[localDateKey(d)]?.length),
        monthShift: 0,
      });
    }

    const trailingDays = (7 - (cells.length % 7)) % 7;
    for (let day = 1; day <= trailingDays; day += 1) {
      const d = new Date(year, month, daysInMonth + day);
      cells.push({
        key: `next-${localDateKey(d)}`,
        dateKey: localDateKey(d),
        dayNumber: d.getDate(),
        isCurrentMonth: false,
        isToday: localDateKey(d) === localDateKey(today),
        isSelected: localDateKey(d) === selectedDate,
        hasItems: Boolean(tasksByDate[localDateKey(d)]?.length),
        monthShift: 1,
      });
    }

    return {
      title: monthStart.toLocaleDateString(undefined, {
        month: "long",
        year: "numeric",
      }),
      canGoPrev: calendarMonthOffset > MIN_MONTH_OFFSET,
      canGoNext: calendarMonthOffset < MAX_MONTH_OFFSET,
      weekdays: ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"],
      cells,
    };
  }, [calendarMonthOffset, selectedDate, tasksByDate]);

  const selectedDateItems = (tasksByDate[selectedDate] || []).sort((a, b) => {
    const ad = taskDateTimeStart(a)
      ? new Date(taskDateTimeStart(a)).getTime()
      : Number.POSITIVE_INFINITY;
    const bd = taskDateTimeStart(b)
      ? new Date(taskDateTimeStart(b)).getTime()
      : Number.POSITIVE_INFINITY;
    return ad - bd;
  });

  const pomodoroTotalSeconds = pomodoroDurationFor[pomodoroMode];
  const pomodoroProgress =
    pomodoroTotalSeconds > 0
      ? 1 - pomodoroSecondsLeft / pomodoroTotalSeconds
      : 0;
  const pomodoroLabel =
    pomodoroMode === "focus"
      ? "Focus"
      : pomodoroMode === "longBreak"
        ? "Long Break"
        : "Break";

  const statsView = useMemo(() => {
    const totalTracked = tasks.reduce(
      (sum, t) => sum + safeNumber(t.trackedSeconds, 0),
      0
    );
    const completed = tasks.filter((t) => t.done).length;
    const completionRate =
      tasks.length > 0 ? Math.round((completed / tasks.length) * 100) : 0;
    const labelTotals = {};
    for (const t of tasks) {
      const labels = Array.isArray(t.labels) ? t.labels : [];
      for (const label of labels) {
        labelTotals[label] = (labelTotals[label] || 0) + 1;
      }
    }
    const topLabels = Object.entries(labelTotals)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 6);
    return {
      totalTracked,
      completionRate,
      completed,
      active: tasks.length - completed,
      totalSessions: timerHistory.length,
      topLabels,
    };
  }, [tasks, timerHistory.length]);

  const dateTimePickerView = useMemo(() => {
    const anchor = dateTimePicker.monthAnchor || localDateKey(new Date()).slice(0, 7);
    const [yRaw, mRaw] = anchor.split("-");
    const year = Number(yRaw) || new Date().getFullYear();
    const month = (Number(mRaw) || new Date().getMonth() + 1) - 1;
    const monthStart = new Date(year, month, 1);
    const daysInMonth = new Date(year, month + 1, 0).getDate();
    const leadingDays = monthStart.getDay();
    const cells = [];

    for (let i = leadingDays; i >= 1; i -= 1) {
      const d = new Date(year, month, 1 - i);
      cells.push({ key: `p-${localDateKey(d)}`, dateKey: localDateKey(d), inMonth: false });
    }
    for (let day = 1; day <= daysInMonth; day += 1) {
      const d = new Date(year, month, day);
      cells.push({ key: `c-${localDateKey(d)}`, dateKey: localDateKey(d), inMonth: true });
    }
    const trailingDays = (7 - (cells.length % 7)) % 7;
    for (let day = 1; day <= trailingDays; day += 1) {
      const d = new Date(year, month, daysInMonth + day);
      cells.push({ key: `n-${localDateKey(d)}`, dateKey: localDateKey(d), inMonth: false });
    }

    return {
      title: monthStart.toLocaleDateString(undefined, { month: "long", year: "numeric" }),
      weekdays: ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"],
      cells,
    };
  }, [dateTimePicker.monthAnchor]);

  function deployObjective(e) {
    e?.preventDefault?.();

    const t = objective.trim();
    if (!t) return;
    const normalizedRange = normalizeTaskRange(startAt, endAt);
    const nextDueDate = datePart(normalizedRange.startAt);

    const newTask = {
      id: uid(),
      title: clampStr(t, 120),
      notes: intel.trim() ? clampStr(intel.trim(), 500) : "",
      startAt: normalizedRange.startAt,
      endAt: normalizedRange.endAt,
      dueDate: nextDueDate,
      labels: parseLabels(labelsInput),
      trackedSeconds: 0,
      done: false,
      createdAt: Date.now(),
      updatedAt: Date.now(),
    };

    setTasks((prev) => [newTask, ...prev]);
    setObjective("");
    setIntel("");
    setStartAt("");
    setEndAt("");
    setLabelsInput("");
    titleRef.current?.focus();
  }

  function toggleDone(id) {
    // Award XP + streak only when marking done (not undo)
    setTasks((prev) => {
      let awarded = false;

      const next = prev.map((t) => {
        if (t.id !== id) return t;

        const becomingDone = !t.done;

        if (becomingDone) {
          awarded = true;

          const today = dayKey();
          if (lastDoneDay !== today) {
            if (!lastDoneDay) {
              setStreak(1);
            } else {
              const last = new Date(lastDoneDay + "T00:00:00");
              const now = new Date(today + "T00:00:00");
              const diffDays = Math.round((now - last) / 86400000);

              setStreak(diffDays === 1 ? (s) => s + 1 : 1);
            }
            setLastDoneDay(today);
          }
        }

        return { ...t, done: becomingDone, updatedAt: Date.now() };
      });

      if (awarded) setXp((x) => x + 10);

      return next;
    });
  }

  function removeObjective(id) {
    setTasks((prev) => prev.filter((t) => t.id !== id));
  }

  function clearCompleted() {
    setTasks((prev) => prev.filter((t) => !t.done));
  }

  function wipeBoard() {
    if (!currentUser) return;
    if (!cloudEnabled) localStorage.removeItem(userScopedKey(STORAGE_KEY));
    setTasks([]);
  }

  function resetXpAndStreak() {
    if (!currentUser) return;
    if (!cloudEnabled) {
      localStorage.removeItem(userScopedKey(XP_KEY));
      localStorage.removeItem(userScopedKey(STREAK_KEY));
      localStorage.removeItem(userScopedKey(LAST_DONE_DAY_KEY));
    }
    setXp(0);
    setStreak(0);
    setLastDoneDay("");
  }

  async function signOut() {
    if (cloudEnabled) {
      try {
        if (cloudSession?.access_token) {
          await cloudSignOut(cloudSession.access_token);
        }
      } catch {
        // best-effort signout
      }
      setCloudSession(null);
      localStorage.removeItem(CLOUD_SESSION_KEY);
    } else {
      setSessionUserId("");
    }
    setSettingsModalOpen(false);
    setMenuOpen(false);
  }

  function requestDeleteAccount() {
    setDeleteConfirmError("");
    setDeleteConfirmOpen(true);
  }

  async function deleteAccountConfirmed() {
    if (!currentUser) return;
    setDeleteConfirmBusy(true);
    setDeleteConfirmError("");

    if (cloudEnabled) {
      try {
        let accessToken = cloudSession?.access_token || "";
        let refreshToken = cloudSession?.refresh_token || "";
        const expiresAt = safeNumber(cloudSession?.expires_at, 0);
        const nowSec = Math.floor(Date.now() / 1000);

        if (refreshToken && expiresAt && nowSec >= expiresAt - 30) {
          const refreshed = await cloudRefresh(refreshToken);
          const refreshedSession = {
            access_token: refreshed.access_token,
            refresh_token: refreshed.refresh_token || refreshToken,
            expires_at: refreshed.expires_at,
            user: refreshed.user || cloudSession?.user,
          };
          setCloudSession(refreshedSession);
          localStorage.setItem(CLOUD_SESSION_KEY, JSON.stringify(refreshedSession));
          accessToken = refreshedSession.access_token;
        }

        if (accessToken) {
          try {
            await cloudDeleteAccount(accessToken);
          } catch (err) {
            const msg = (err?.message || "").toLowerCase();
            if (msg.includes("invalid jwt") && refreshToken) {
              const refreshed = await cloudRefresh(refreshToken);
              const refreshedSession = {
                access_token: refreshed.access_token,
                refresh_token: refreshed.refresh_token || refreshToken,
                expires_at: refreshed.expires_at,
                user: refreshed.user || cloudSession?.user,
              };
              setCloudSession(refreshedSession);
              localStorage.setItem(CLOUD_SESSION_KEY, JSON.stringify(refreshedSession));
              accessToken = refreshedSession.access_token;
              await cloudDeleteAccount(accessToken);
            } else {
              throw err;
            }
          }
          // If the auth user is deleted, app-state row is removed by FK cascade.
          // Keep explicit cleanup as best-effort fallback for non-cascading setups.
          await cloudDeleteAppState(accessToken, currentUser.id).catch(
            () => {}
          );
        } else {
          throw new Error("Missing session token.");
        }
      } catch (err) {
        setDeleteConfirmError(err?.message || "Could not delete account.");
        setDeleteConfirmBusy(false);
        return;
      }
      setCloudSession(null);
      localStorage.removeItem(CLOUD_SESSION_KEY);
      setDeleteConfirmOpen(false);
      setSettingsModalOpen(false);
      setMenuOpen(false);
      setDeleteConfirmBusy(false);
      return;
    }

    const userId = currentUser.id;
    localStorage.removeItem(`${STORAGE_KEY}_${userId}`);
    localStorage.removeItem(`${XP_KEY}_${userId}`);
    localStorage.removeItem(`${STREAK_KEY}_${userId}`);
    localStorage.removeItem(`${LAST_DONE_DAY_KEY}_${userId}`);
    localStorage.removeItem(`${TIMER_HISTORY_KEY}_${userId}`);
    localStorage.removeItem(`${XP_SECONDS_BANK_KEY}_${userId}`);
    localStorage.removeItem(`${LEGACY_CALENDAR_ITEMS_KEY}_${userId}`);

    setAuthUsers((prev) => prev.filter((u) => u.id !== userId));
    setSessionUserId("");
    setAuthError("Local account deleted.");
    setDeleteConfirmOpen(false);
    setSettingsModalOpen(false);
    setMenuOpen(false);
    setDeleteConfirmBusy(false);
  }

  async function submitAuth(e) {
    e?.preventDefault?.();
    const email = authEmail.trim().toLowerCase();
    const password = authPassword;
    const name = authName.trim();
    setAuthError("");

    if (!email || !password) {
      setAuthError("Email and password are required.");
      return;
    }

    if (cloudEnabled) {
      try {
        if (authMode === "signup") {
          if (!name) {
            setAuthError("Name is required.");
            return;
          }
          if (password.length < 6) {
            setAuthError("Password must be at least 6 characters.");
            return;
          }
          const signUpRes = await cloudSignUp(name, email, password);
          if (!signUpRes?.access_token) {
            setAuthError("Check your email to confirm, then sign in.");
            return;
          }
          const user = await cloudGetUser(signUpRes.access_token);
          const session = {
            access_token: signUpRes.access_token,
            refresh_token: signUpRes.refresh_token,
            expires_at: signUpRes.expires_at,
            user,
          };
          setCloudSession(session);
          localStorage.setItem(CLOUD_SESSION_KEY, JSON.stringify(session));
        } else {
          const signInRes = await cloudSignIn(email, password);
          const user = await cloudGetUser(signInRes.access_token);
          const session = {
            access_token: signInRes.access_token,
            refresh_token: signInRes.refresh_token,
            expires_at: signInRes.expires_at,
            user,
          };
          setCloudSession(session);
          localStorage.setItem(CLOUD_SESSION_KEY, JSON.stringify(session));
        }
        setAuthEmail("");
        setAuthPassword("");
        setAuthName("");
        setAuthError("");
      } catch (err) {
        setAuthError(err?.message || "Authentication failed.");
      }
      return;
    }

    if (authMode === "signup") {
      if (!name) {
        setAuthError("Name is required.");
        return;
      }
      if (password.length < 6) {
        setAuthError("Password must be at least 6 characters.");
        return;
      }
      const exists = authUsers.some((u) => u.email === email);
      if (exists) {
        setAuthError("An account with that email already exists.");
        return;
      }
      const newUser = {
        id: uid(),
        name: clampStr(name, 60),
        email,
        password,
        createdAt: Date.now(),
      };
      setAuthUsers((prev) => [...prev, newUser]);
      setSessionUserId(newUser.id);
      setAuthEmail("");
      setAuthPassword("");
      setAuthName("");
      return;
    }

    const existing = authUsers.find((u) => u.email === email);
    if (!existing || existing.password !== password) {
      setAuthError("Invalid email or password.");
      return;
    }
    setSessionUserId(existing.id);
    setAuthEmail("");
    setAuthPassword("");
    setAuthName("");
  }

  function applyTrackedTime(seconds, sourceType, modeLabel = "") {
    const safeSeconds = Math.max(0, Math.floor(safeNumber(seconds, 0)));
    if (safeSeconds <= 0) return;

    const task = tasks.find((t) => t.id === timerTaskId);
    const taskTitle = task?.title || "";

    if (task) {
      setTasks((prev) =>
        prev.map((t) =>
          t.id === task.id
            ? {
                ...t,
                trackedSeconds: safeNumber(t.trackedSeconds, 0) + safeSeconds,
                updatedAt: Date.now(),
              }
            : t
        )
      );
    }

    setTimerHistory((prev) => [
      {
        id: uid(),
        at: new Date().toISOString(),
        sourceType,
        mode: modeLabel,
        seconds: safeSeconds,
        taskId: task?.id || "",
        taskTitle,
      },
      ...prev,
    ].slice(0, 120));

    setXpSecondsBank((prev) => {
      const total = prev + safeSeconds;
      const chunks = Math.floor(total / 900); // 15 min chunks
      if (chunks > 0) setXp((x) => x + chunks * 10);
      return total % 900;
    });
  }

  function setPomodoroModeAndReset(mode) {
    const elapsed = Math.max(
      0,
      pomodoroDurationFor[pomodoroMode] - pomodoroSecondsLeft
    );
    if (elapsed > 0) applyTrackedTime(elapsed, "pomodoro", pomodoroMode);
    setPomodoroMode(mode);
    setPomodoroRunning(false);
    setPomodoroSecondsLeft(pomodoroDurationFor[mode]);
  }

  function resetPomodoroClock() {
    const elapsed = Math.max(
      0,
      pomodoroDurationFor[pomodoroMode] - pomodoroSecondsLeft
    );
    if (elapsed > 0) applyTrackedTime(elapsed, "pomodoro", pomodoroMode);
    setPomodoroRunning(false);
    setPomodoroSecondsLeft(pomodoroDurationFor[pomodoroMode]);
  }

  function skipPomodoroPhase() {
    const elapsed = Math.max(
      0,
      pomodoroDurationFor[pomodoroMode] - pomodoroSecondsLeft
    );
    if (elapsed > 0) applyTrackedTime(elapsed, "pomodoro", pomodoroMode);
    if (pomodoroMode === "focus") {
      const nextCompleted = completedFocusSessions + 1;
      setCompletedFocusSessions(nextCompleted);
      const nextMode =
        nextCompleted % Math.max(1, sessionsPerLongBreak) === 0
          ? "longBreak"
          : "break";
      setPomodoroMode(nextMode);
      setPomodoroSecondsLeft(pomodoroDurationFor[nextMode]);
      setPomodoroRunning(false);
      return;
    }
    setPomodoroMode("focus");
    setPomodoroSecondsLeft(pomodoroDurationFor.focus);
    setPomodoroRunning(false);
  }

  function startEdit(task) {
    setEditingId(task.id);
    setEditDraft({
      title: task.title,
      notes: task.notes || "",
      startAt: taskDateTimeStart(task),
      endAt: taskDateTimeEnd(task),
      labelsInput: Array.isArray(task.labels) ? task.labels.join(", ") : "",
    });
  }

  function cancelEdit() {
    setEditingId(null);
    setEditDraft({ title: "", notes: "", startAt: "", endAt: "", labelsInput: "" });
  }

  function saveEdit(id) {
    const t = editDraft.title.trim();
    if (!t) return;
    const normalizedRange = normalizeTaskRange(editDraft.startAt, editDraft.endAt);

    setTasks((prev) =>
      prev.map((x) =>
        x.id === id
          ? {
              ...x,
              title: clampStr(t, 120),
              notes: clampStr((editDraft.notes || "").trim(), 500),
              startAt: normalizedRange.startAt,
              endAt: normalizedRange.endAt,
              dueDate: datePart(normalizedRange.startAt),
              labels: parseLabels(editDraft.labelsInput),
              updatedAt: Date.now(),
            }
          : x
      )
    );

    cancelEdit();
  }

  function onKeyDownEdit(e, id) {
    if (e.key === "Escape") cancelEdit();
    if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) saveEdit(id);
  }

  function shiftCalendarMonth(delta) {
    setCalendarMonthOffset((prev) => {
      const next = prev + delta;
      if (next < MIN_MONTH_OFFSET || next > MAX_MONTH_OFFSET) return prev;
      return next;
    });
  }

  function selectCalendarDay(cell) {
    setSelectedDate(cell.dateKey);
    if (cell.monthShift !== 0) {
      shiftCalendarMonth(cell.monthShift);
    }
  }

  function openCalendarCreate(targetDateKey = selectedDate) {
    setCalendarModal({
      isOpen: true,
      mode: "create",
      taskId: null,
      title: "",
      notes: "",
      startAt: `${targetDateKey}T09:00`,
      endAt: "",
      labelsInput: "",
    });
  }

  function openCalendarEdit(task) {
    if (!task) return;

    setCalendarModal({
      isOpen: true,
      mode: "edit",
      taskId: task.id,
      title: task.title || "",
      notes: task.notes || "",
      startAt: taskDateTimeStart(task) || `${selectedDate}T09:00`,
      endAt: taskDateTimeEnd(task),
      labelsInput: Array.isArray(task.labels) ? task.labels.join(", ") : "",
    });
  }

  function closeCalendarModal() {
    setCalendarModal((prev) => ({ ...prev, isOpen: false }));
  }

  function saveCalendarModalTask(e) {
    e?.preventDefault?.();
    const title = (calendarModal.title || "").trim();
    const notes = (calendarModal.notes || "").trim();
    const normalizedRange = normalizeTaskRange(calendarModal.startAt, calendarModal.endAt);
    const due = datePart(normalizedRange.startAt) || selectedDate;
    if (!title || !normalizedRange.startAt) return;

    if (calendarModal.mode === "edit" && calendarModal.taskId) {
      setTasks((prev) =>
        prev.map((x) =>
          x.id === calendarModal.taskId
            ? {
                ...x,
                title: clampStr(title, 140),
                notes: clampStr(notes, 500),
                startAt: normalizedRange.startAt,
                endAt: normalizedRange.endAt,
                dueDate: due,
                labels: parseLabels(calendarModal.labelsInput),
                updatedAt: Date.now(),
              }
            : x
        )
      );
    } else {
      const newTask = {
        id: uid(),
        title: clampStr(title, 140),
        notes: clampStr(notes, 500),
        startAt: normalizedRange.startAt,
        endAt: normalizedRange.endAt,
        dueDate: due,
        labels: parseLabels(calendarModal.labelsInput),
        trackedSeconds: 0,
        done: false,
        createdAt: Date.now(),
        updatedAt: Date.now(),
      };
      setTasks((prev) => [newTask, ...prev]);
    }

    setSelectedDate(due);
    closeCalendarModal();
  }

  function openDateTimePicker(target, currentValue) {
    const parsed = splitDateTimeValue(currentValue);
    setDateTimePicker({
      isOpen: true,
      target,
      date: parsed.date || localDateKey(new Date()),
      time: parsed.time || "09:00",
      monthAnchor: (parsed.date || localDateKey(new Date())).slice(0, 7),
    });
  }

  function closeDateTimePicker() {
    setDateTimePicker((prev) => ({ ...prev, isOpen: false }));
  }

  function shiftDateTimePickerMonth(delta) {
    setDateTimePicker((prev) => {
      const [yRaw, mRaw] = (prev.monthAnchor || localDateKey(new Date()).slice(0, 7)).split("-");
      const year = Number(yRaw) || new Date().getFullYear();
      const month = (Number(mRaw) || new Date().getMonth() + 1) - 1;
      const next = new Date(year, month + delta, 1);
      return {
        ...prev,
        monthAnchor: `${next.getFullYear()}-${String(next.getMonth() + 1).padStart(2, "0")}`,
      };
    });
  }

  function applyDateTimePicker() {
    const nextValue = composeDateTimeValue(dateTimePicker.date, dateTimePicker.time);
    switch (dateTimePicker.target) {
      case "taskStart":
        setStartAt(nextValue);
        break;
      case "taskEnd":
        setEndAt(nextValue);
        break;
      case "editStart":
        setEditDraft((prev) => ({ ...prev, startAt: nextValue }));
        break;
      case "editEnd":
        setEditDraft((prev) => ({ ...prev, endAt: nextValue }));
        break;
      case "modalStart":
        setCalendarModal((prev) => ({ ...prev, startAt: nextValue }));
        break;
      case "modalEnd":
        setCalendarModal((prev) => ({ ...prev, endAt: nextValue }));
        break;
      default:
        break;
    }
    closeDateTimePicker();
  }

  function clearDateTimePickerValue() {
    switch (dateTimePicker.target) {
      case "taskStart":
        setStartAt("");
        break;
      case "taskEnd":
        setEndAt("");
        break;
      case "editStart":
        setEditDraft((prev) => ({ ...prev, startAt: "" }));
        break;
      case "editEnd":
        setEditDraft((prev) => ({ ...prev, endAt: "" }));
        break;
      case "modalStart":
        setCalendarModal((prev) => ({ ...prev, startAt: "" }));
        break;
      case "modalEnd":
        setCalendarModal((prev) => ({ ...prev, endAt: "" }));
        break;
      default:
        break;
    }
    closeDateTimePicker();
  }

  function deleteCalendarItem(taskId) {
    setTasks((prev) => prev.filter((t) => t.id !== taskId));
  }

  function handleSelectApp(appId) {
    if (appId === "settings") {
      setSettingsModalOpen(true);
      setMenuOpen(false);
      return;
    }
    setSelectedApp(appId);
    setMenuOpen(false);
  }

  useEffect(() => {
    if (!menuOpen) return undefined;

    function onKeyDown(e) {
      if (e.key === "Escape") setMenuOpen(false);
    }

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [menuOpen]);

  useEffect(() => {
    if (!calendarModal.isOpen) return undefined;

    function onKeyDown(e) {
      if (e.key === "Escape") closeCalendarModal();
    }

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [calendarModal.isOpen]);

  useEffect(() => {
    if (!dateTimePicker.isOpen) return undefined;

    function onKeyDown(e) {
      if (e.key === "Escape") closeDateTimePicker();
    }

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [dateTimePicker.isOpen]);

  useEffect(() => {
    if (!settingsModalOpen) return undefined;

    function onKeyDown(e) {
      if (e.key === "Escape") setSettingsModalOpen(false);
    }

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [settingsModalOpen]);

  useEffect(() => {
    if (!pomodoroRunning) return undefined;
    const timer = window.setInterval(() => {
      setPomodoroSecondsLeft((prev) => Math.max(0, prev - 1));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [pomodoroRunning]);

  useEffect(() => {
    if (!pomodoroRunning || pomodoroSecondsLeft > 0) return;

    setPomodoroRunning(false);
    applyTrackedTime(pomodoroDurationFor[pomodoroMode], "pomodoro", pomodoroMode);
    if (pomodoroMode === "focus") {
      const nextCompleted = completedFocusSessions + 1;
      setCompletedFocusSessions(nextCompleted);
      const nextMode =
        nextCompleted % Math.max(1, sessionsPerLongBreak) === 0
          ? "longBreak"
          : "break";
      setPomodoroMode(nextMode);
      setPomodoroSecondsLeft(pomodoroDurationFor[nextMode]);
    } else {
      setPomodoroMode("focus");
      setPomodoroSecondsLeft(pomodoroDurationFor.focus);
    }
  }, [
    completedFocusSessions,
    pomodoroDurationFor,
    pomodoroMode,
    pomodoroRunning,
    pomodoroSecondsLeft,
    sessionsPerLongBreak,
    timerTaskId,
  ]);

  useEffect(() => {
    if (!stopwatchRunning) return undefined;
    const timer = window.setInterval(() => {
      setStopwatchSeconds((prev) => prev + 1);
    }, 1000);
    return () => window.clearInterval(timer);
  }, [stopwatchRunning]);

  useEffect(() => {
    if (timerTool === "pomodoro") {
      setStopwatchRunning(false);
    } else {
      setPomodoroRunning(false);
    }
  }, [timerTool]);

  useEffect(() => {
    if (!timerTaskId) return;
    const exists = tasks.some((t) => t.id === timerTaskId);
    if (!exists) setTimerTaskId("");
  }, [tasks, timerTaskId]);

  useEffect(() => {
    if (pomodoroRunning) return;
    setPomodoroSecondsLeft(pomodoroDurationFor[pomodoroMode]);
  }, [pomodoroDurationFor, pomodoroMode, pomodoroRunning]);

  if (cloudEnabled && !cloudReady) {
    return (
      <div style={styles.page}>
        <div style={styles.bgGlowA} />
        <div style={styles.bgGlowB} />
        <div style={styles.authShell}>
          <div style={styles.authCard}>
            <h1 style={styles.authTitle}>Neon Mission Board</h1>
            <p style={styles.authSub}>Connecting to cloud profile...</p>
          </div>
        </div>
      </div>
    );
  }

  if (!currentUser) {
    return (
      <div style={styles.page}>
        <div style={styles.bgGlowA} />
        <div style={styles.bgGlowB} />
        <div style={styles.authShell}>
          <div style={styles.authCard}>
            <h1 style={styles.authTitle}>Neon Mission Board</h1>
            <p style={styles.authSub}>
              Sign in or create an account to load your personal workspace.
            </p>
            <div style={styles.authToggleRow}>
              <button
                type="button"
                onClick={() => setAuthMode("signin")}
                style={{
                  ...styles.authToggleBtn,
                  ...(authMode === "signin" ? styles.authToggleBtnOn : null),
                }}
              >
                Sign In
              </button>
              <button
                type="button"
                onClick={() => setAuthMode("signup")}
                style={{
                  ...styles.authToggleBtn,
                  ...(authMode === "signup" ? styles.authToggleBtnOn : null),
                }}
              >
                Create Account
              </button>
            </div>
            <form onSubmit={submitAuth} style={styles.authForm}>
              {authMode === "signup" ? (
                <input
                  value={authName}
                  onChange={(e) => setAuthName(e.target.value)}
                  placeholder="Name"
                  style={styles.input}
                />
              ) : null}
              <input
                value={authEmail}
                onChange={(e) => setAuthEmail(e.target.value)}
                placeholder="Email"
                type="email"
                style={styles.input}
              />
              <input
                value={authPassword}
                onChange={(e) => setAuthPassword(e.target.value)}
                placeholder="Password"
                type="password"
                style={styles.input}
              />
              {authError ? <div style={styles.authError}>{authError}</div> : null}
              <button type="submit" style={styles.primaryBtn}>
                <NeonIcon>{authMode === "signup" ? "+" : "↪"}</NeonIcon>
                <span>{authMode === "signup" ? "Create Account" : "Sign In"}</span>
              </button>
            </form>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div style={styles.page}>
      <div style={styles.bgGlowA} />
      <div style={styles.bgGlowB} />
      {menuOpen ? <button style={styles.menuBackdrop} onClick={() => setMenuOpen(false)} aria-label="Close menu" type="button" /> : null}

      <aside
        id="left-app-menu"
        style={{ ...styles.sideMenu, ...(menuOpen ? styles.sideMenuOpen : null) }}
        aria-label="Applications"
      >
        <div style={styles.sideMenuHeader}>
          <div style={styles.sideMenuTitle}>Applications</div>
          <div style={styles.sideMenuSub}>Quick launch</div>
        </div>

        <div style={styles.sideMenuList}>
          {MENU_APPS.map((app) => (
            <button
              key={app.id}
              style={{
                ...styles.sideMenuItem,
                ...(selectedApp === app.id ? styles.sideMenuItemActive : null),
              }}
              type="button"
              onClick={() => handleSelectApp(app.id)}
            >
              <div style={styles.sideMenuItemTitle}>{app.name}</div>
              <div style={styles.sideMenuItemNote}>{app.note}</div>
            </button>
          ))}
        </div>
      </aside>

      <div style={styles.shell}>
        <header style={styles.header}>
          <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
            <button
              onClick={() => setMenuOpen((v) => !v)}
              style={styles.logoBtn}
              aria-label={menuOpen ? "Close app menu" : "Open app menu"}
              aria-expanded={menuOpen}
              aria-controls="left-app-menu"
              type="button"
            >
              <div style={styles.logo}>
                <ChronoBoltMark size={42} />
              </div>
            </button>
            <div>
              <h1 style={styles.h1}>{`${displayName}'s Mission Board`}</h1>
              <p style={styles.sub}>
                The simple but elegant.
              </p>
            </div>
          </div>

          <div style={styles.statsRow}>
            <StatPill label="Objectives" value={stats.total} />
            <StatPill label="Active" value={stats.active} />
            <StatPill label="Completed" value={stats.done} />
            <StatPill label="Overdue" value={stats.overdue} warn />
            <StatPill label="XP" value={xp} />
            <StatPill label="Streak" value={`${streak}d`} />
          </div>
        </header>

        {selectedApp === "tasks" ? (
          <>
        <section style={styles.panel}>
          <form onSubmit={deployObjective} style={styles.form}>
            <div style={styles.formTopRow}>
              <div style={{ flex: 1, minWidth: 260 }}>
                <label style={styles.label}>Objective</label>
                <input
                  ref={titleRef}
                  value={objective}
                  onChange={(e) => setObjective(e.target.value)}
                  placeholder="e.g., Finish A&P flashcards. 30-min run. Submit paperwork."
                  style={styles.input}
                />
              </div>

              <div style={{ width: 190, minWidth: 170 }}>
                <label style={styles.label}>Start</label>
                <button
                  type="button"
                  onClick={() => openDateTimePicker("taskStart", startAt)}
                  style={styles.inputBtn}
                >
                  {formatDateTimeDisplay(startAt)}
                </button>
              </div>

              <div style={{ width: 190, minWidth: 170 }}>
                <label style={styles.label}>End</label>
                <button
                  type="button"
                  onClick={() => openDateTimePicker("taskEnd", endAt)}
                  style={styles.inputBtn}
                >
                  {formatDateTimeDisplay(endAt)}
                </button>
              </div>

              <button type="submit" style={styles.primaryBtn}>
                <NeonIcon>+</NeonIcon>
                <span>Deploy</span>
              </button>
            </div>

            <div style={styles.formBottomRow}>
              <div style={{ flex: 1, minWidth: 260 }}>
                <label style={styles.label}>Intel (optional)</label>
                <input
                  value={intel}
                  onChange={(e) => setIntel(e.target.value)}
                  placeholder="details that future-you will respect"
                  style={styles.input}
                />
              </div>

              <div style={styles.searchWrap}>
                <label style={styles.label}>Labels (comma separated)</label>
                <input
                  value={labelsInput}
                  onChange={(e) => setLabelsInput(e.target.value)}
                  placeholder="health, school, work"
                  style={styles.input}
                />
              </div>

              <div style={styles.searchWrap}>
                <label style={styles.label}>Search</label>
                <input
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="filter objectives..."
                  style={styles.input}
                />
              </div>
            </div>
          </form>
        </section>

        <section style={styles.panel}>
          <div style={styles.controls}>
            <div style={styles.filterRow}>
              <div style={styles.filterGroup} role="tablist" aria-label="Filter">
                <FilterBtn active={filter === "all"} onClick={() => setFilter("all")}>
                  All
                </FilterBtn>
                <FilterBtn
                  active={filter === "active"}
                  onClick={() => setFilter("active")}
                >
                  Active
                </FilterBtn>
                <FilterBtn
                  active={filter === "done"}
                  onClick={() => setFilter("done")}
                >
                  Completed
                </FilterBtn>
              </div>

              <select
                value={labelFilter}
                onChange={(e) => setLabelFilter(e.target.value)}
                style={styles.filterSelect}
                aria-label="Filter by label"
              >
                {labelOptions.map((label) => (
                  <option key={`label-${label}`} value={label}>
                    {label === "all" ? "All labels" : label}
                  </option>
                ))}
              </select>
            </div>

            <div style={{ display: "flex", gap: 10, alignItems: "center" }}>
              <button
                onClick={clearCompleted}
                style={styles.ghostBtn}
                disabled={stats.done === 0}
                title="Remove all completed objectives"
                type="button"
              >
                <NeonIcon>✓</NeonIcon>
                <span>Clear completed</span>
              </button>
            </div>
          </div>

          <div style={styles.list}>
            {visibleTasks.length === 0 ? (
              <div style={styles.empty}>
                <div style={styles.emptyCard}>
                  <div style={{ display: "flex", justifyContent: "center" }}>
                    <ChronoBoltMark size={36} />
                  </div>
                  <div style={{ marginTop: 10, fontWeight: 900, letterSpacing: 0.2 }}>
                    Mission board is clear.
                  </div>
                  <div style={{ marginTop: 6, opacity: 0.82, lineHeight: 1.4 }}>
                    Deploy your first objective. Keep it small. Execute it anyway.
                  </div>
                  <div
                    style={{
                      marginTop: 14,
                      display: "flex",
                      justifyContent: "center",
                    }}
                  >
                    <button
                      style={styles.primaryBtn}
                      onClick={() => titleRef.current?.focus()}
                      type="button"
                    >
                      <NeonIcon>+</NeonIcon>
                      <span>Deploy Objective</span>
                    </button>
                  </div>
                </div>
              </div>
            ) : (
              visibleTasks.map((t) => {
                const overdue = isOverdue(t);
                const isEditing = editingId === t.id;

                return (
                  <div
                    key={t.id}
                    style={{
                      ...styles.item,
                      ...(t.done ? styles.itemDone : null),
                      ...(overdue ? styles.itemOverdue : null),
                    }}
                  >
                    <button
                      onClick={() => toggleDone(t.id)}
                      style={{
                        ...styles.check,
                        ...(t.done ? styles.checkOn : null),
                      }}
                      aria-label={t.done ? "Mark as active" : "Mark as completed"}
                      title={t.done ? "Mark as active" : "Mark as completed"}
                      type="button"
                    >
                      {t.done ? "✓" : ""}
                    </button>

                    <div style={{ flex: 1, minWidth: 0 }}>
                      {!isEditing ? (
                        <>
                          <div style={styles.itemTop}>
                            <div style={styles.itemTitle}>
                              {t.title}
                              {overdue && (
                                <span style={styles.badgeOverdue}>OVERDUE</span>
                              )}
                              {taskDateTimeStart(t) && (
                                <span style={styles.badgeDue}>
                                  {taskDateTimeEnd(t)
                                    ? `${taskDateTimeStart(t).replace("T", " ")} - ${taskDateTimeEnd(t).replace("T", " ")}`
                                    : taskDateTimeStart(t).replace("T", " ")}
                                </span>
                              )}
                            </div>
                          </div>

                          {t.notes ? (
                            <div style={styles.itemNotes}>{t.notes}</div>
                          ) : null}
                          {Array.isArray(t.labels) && t.labels.length > 0 ? (
                            <div style={styles.labelRow}>
                              {t.labels.map((label) => (
                                <span key={`${t.id}-${label}`} style={styles.labelPill}>
                                  {label}
                                </span>
                              ))}
                            </div>
                          ) : null}
                          {safeNumber(t.trackedSeconds, 0) > 0 ? (
                            <div style={styles.trackedTimeText}>
                              Tracked: {formatDuration(t.trackedSeconds)}
                            </div>
                          ) : null}
                        </>
                      ) : (
                        <div onKeyDown={(e) => onKeyDownEdit(e, t.id)}>
                          <div style={styles.editRow}>
                            <input
                              value={editDraft.title}
                              onChange={(e) =>
                                setEditDraft((d) => ({ ...d, title: e.target.value }))
                              }
                              style={styles.input}
                            />
                            <button
                              type="button"
                              onClick={() => openDateTimePicker("editStart", editDraft.startAt)}
                              style={styles.inputBtn}
                            >
                              {formatDateTimeDisplay(editDraft.startAt)}
                            </button>
                            <button
                              type="button"
                              onClick={() => openDateTimePicker("editEnd", editDraft.endAt)}
                              style={styles.inputBtn}
                            >
                              {formatDateTimeDisplay(editDraft.endAt)}
                            </button>
                          </div>
                          <div style={{ marginTop: 10 }}>
                            <input
                              value={editDraft.notes}
                              onChange={(e) =>
                                setEditDraft((d) => ({ ...d, notes: e.target.value }))
                              }
                              placeholder="intel..."
                              style={styles.input}
                            />
                          </div>
                          <div style={{ marginTop: 10 }}>
                            <input
                              value={editDraft.labelsInput}
                              onChange={(e) =>
                                setEditDraft((d) => ({ ...d, labelsInput: e.target.value }))
                              }
                              placeholder="labels: health, school, work"
                              style={styles.input}
                            />
                          </div>
                          <div style={styles.editActions}>
                            <button
                              onClick={() => saveEdit(t.id)}
                              style={styles.primaryBtn}
                              title="Save (Ctrl/Cmd+Enter)"
                              type="button"
                            >
                              <NeonIcon>↩</NeonIcon>
                              <span>Save</span>
                            </button>
                            <button onClick={cancelEdit} style={styles.ghostBtn} type="button">
                              <NeonIcon>×</NeonIcon>
                              <span>Cancel</span>
                            </button>
                            <div style={styles.keyHint}>
                              Tip: Ctrl/Cmd+Enter saves. Esc cancels.
                            </div>
                          </div>
                        </div>
                      )}
                    </div>

                    {!isEditing ? (
                      <div style={styles.itemActions}>
                        <button onClick={() => startEdit(t)} style={styles.ghostBtn} type="button">
                          <NeonIcon>✎</NeonIcon>
                          <span>Edit</span>
                        </button>
                        <button
                          onClick={() => removeObjective(t.id)}
                          style={styles.ghostBtn}
                          title="Delete objective"
                          type="button"
                        >
                          <NeonIcon>🗑</NeonIcon>
                          <span>Delete</span>
                        </button>
                      </div>
                    ) : null}
                  </div>
                );
              })
            )}
          </div>
        </section>
          </>
        ) : selectedApp === "pomodoro" ? (
          <section style={styles.panel}>
            <div style={styles.pomodoroTop}>
              <h2 style={styles.pomodoroTitle}>Pomodoro Timer</h2>
              <div style={styles.pomodoroSub}>
                Focus sessions completed: {completedFocusSessions}
              </div>
            </div>

            <div style={styles.timerToolRow}>
              <button
                type="button"
                style={{
                  ...styles.timerToolBtn,
                  ...(timerTool === "pomodoro" ? styles.timerToolBtnOn : null),
                }}
                onClick={() => setTimerTool("pomodoro")}
              >
                Pomodoro
              </button>
              <button
                type="button"
                style={{
                  ...styles.timerToolBtn,
                  ...(timerTool === "stopwatch" ? styles.timerToolBtnOn : null),
                }}
                onClick={() => setTimerTool("stopwatch")}
              >
                Stopwatch
              </button>
            </div>

            <div style={styles.timerAssignRow}>
              <label style={styles.label}>Apply tracked time to task</label>
              <select
                value={timerTaskId}
                onChange={(e) => setTimerTaskId(e.target.value)}
                style={styles.filterSelect}
              >
                <option value="">No task selected</option>
                {timerTaskOptions.map((task) => (
                  <option key={`timer-task-${task.id}`} value={task.id}>
                    {task.title}
                  </option>
                ))}
              </select>
            </div>

            {timerTool === "pomodoro" ? (
              <>
            <div style={styles.pomodoroModeRow}>
              <button
                type="button"
                style={{
                  ...styles.pomodoroModeBtn,
                  ...(pomodoroMode === "focus" ? styles.pomodoroModeBtnOn : null),
                }}
                onClick={() => setPomodoroModeAndReset("focus")}
              >
                Focus
              </button>
              <button
                type="button"
                style={{
                  ...styles.pomodoroModeBtn,
                  ...(pomodoroMode === "break" ? styles.pomodoroModeBtnOn : null),
                }}
                onClick={() => setPomodoroModeAndReset("break")}
              >
                Break
              </button>
              <button
                type="button"
                style={{
                  ...styles.pomodoroModeBtn,
                  ...(pomodoroMode === "longBreak" ? styles.pomodoroModeBtnOn : null),
                }}
                onClick={() => setPomodoroModeAndReset("longBreak")}
              >
                Long Break
              </button>
            </div>

            <div style={styles.pomodoroClockWrap}>
              <div
                style={{
                  ...styles.pomodoroRing,
                  background: `conic-gradient(rgba(0,255,209,0.92) ${Math.max(
                    0,
                    Math.min(1, pomodoroProgress)
                  ) * 360}deg, rgba(255,255,255,0.08) 0deg)`,
                }}
              >
                <div style={styles.pomodoroRingInner}>
                  <div style={styles.pomodoroModeLabel}>{pomodoroLabel}</div>
                  <div style={styles.pomodoroTime}>{formatClock(pomodoroSecondsLeft)}</div>
                </div>
              </div>
            </div>

            <div style={styles.pomodoroActions}>
              <button
                type="button"
                style={styles.primaryBtn}
                onClick={() => setPomodoroRunning((v) => !v)}
              >
                <NeonIcon>{pomodoroRunning ? "Ⅱ" : "▶"}</NeonIcon>
                <span>{pomodoroRunning ? "Pause" : "Start"}</span>
              </button>
              <button type="button" style={styles.ghostBtn} onClick={resetPomodoroClock}>
                <NeonIcon>↺</NeonIcon>
                <span>Reset</span>
              </button>
              <button type="button" style={styles.ghostBtn} onClick={skipPomodoroPhase}>
                <NeonIcon>≫</NeonIcon>
                <span>Skip</span>
              </button>
            </div>

            <div style={styles.pomodoroSettings}>
              <div style={styles.pomodoroSettingItem}>
                <label style={styles.label}>Focus (min)</label>
                <input
                  type="number"
                  min="1"
                  max="180"
                  value={focusMinutes}
                  onChange={(e) =>
                    setFocusMinutes(Math.max(1, safeNumber(e.target.value, 25)))
                  }
                  style={styles.input}
                />
              </div>
              <div style={styles.pomodoroSettingItem}>
                <label style={styles.label}>Break (min)</label>
                <input
                  type="number"
                  min="1"
                  max="60"
                  value={breakMinutes}
                  onChange={(e) =>
                    setBreakMinutes(Math.max(1, safeNumber(e.target.value, 5)))
                  }
                  style={styles.input}
                />
              </div>
              <div style={styles.pomodoroSettingItem}>
                <label style={styles.label}>Long Break (min)</label>
                <input
                  type="number"
                  min="1"
                  max="90"
                  value={longBreakMinutes}
                  onChange={(e) =>
                    setLongBreakMinutes(Math.max(1, safeNumber(e.target.value, 15)))
                  }
                  style={styles.input}
                />
              </div>
              <div style={styles.pomodoroSettingItem}>
                <label style={styles.label}>Sessions / Long Break</label>
                <input
                  type="number"
                  min="1"
                  max="12"
                  value={sessionsPerLongBreak}
                  onChange={(e) =>
                    setSessionsPerLongBreak(
                      Math.max(1, safeNumber(e.target.value, 4))
                    )
                  }
                  style={styles.input}
                />
              </div>
            </div>
              </>
            ) : (
              <>
                <div style={styles.pomodoroClockWrap}>
                  <div style={styles.stopwatchRing}>
                    <div style={styles.pomodoroRingInner}>
                      <div style={styles.pomodoroModeLabel}>Stopwatch</div>
                      <div style={styles.pomodoroTime}>{formatClock(stopwatchSeconds)}</div>
                    </div>
                  </div>
                </div>

                <div style={styles.pomodoroActions}>
                  <button
                    type="button"
                    style={styles.primaryBtn}
                    onClick={() => setStopwatchRunning((v) => !v)}
                  >
                    <NeonIcon>{stopwatchRunning ? "Ⅱ" : "▶"}</NeonIcon>
                    <span>{stopwatchRunning ? "Pause" : "Start"}</span>
                  </button>
                  <button
                    type="button"
                    style={styles.ghostBtn}
                    onClick={() => {
                      applyTrackedTime(stopwatchSeconds, "stopwatch", "stopwatch");
                      setStopwatchRunning(false);
                      setStopwatchSeconds(0);
                    }}
                  >
                    <NeonIcon>↺</NeonIcon>
                    <span>Reset</span>
                  </button>
                </div>
              </>
            )}

            <div style={styles.timerHistoryWrap}>
              <div style={styles.timerHistoryTitle}>History</div>
              {timerHistory.length === 0 ? (
                <div style={styles.timerHistoryEmpty}>No sessions yet.</div>
              ) : (
                <div style={styles.timerHistoryList}>
                  {timerHistory.slice(0, 12).map((entry) => (
                    <div key={entry.id} style={styles.timerHistoryItem}>
                      <div style={styles.timerHistoryLine}>
                        <span style={styles.timerHistoryTag}>
                          {entry.sourceType === "stopwatch" ? "Stopwatch" : `Pomodoro • ${entry.mode}`}
                        </span>
                        <span>{formatDuration(entry.seconds)}</span>
                      </div>
                      <div style={styles.timerHistoryMeta}>
                        {entry.taskTitle ? `Task: ${entry.taskTitle}` : "No task linked"} •{" "}
                        {new Date(entry.at).toLocaleString()}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </section>
        ) : selectedApp === "stats" ? (
          <section style={styles.panel}>
            <div style={styles.statsPageHeader}>
              <h2 style={styles.statsPageTitle}>Stats</h2>
              <div style={styles.statsPageSub}>Performance at a glance</div>
            </div>

            <div style={styles.statsGrid}>
              <div style={styles.statsCard}>
                <div style={styles.statsCardLabel}>Tracked Time</div>
                <div style={styles.statsCardValue}>
                  {formatDuration(statsView.totalTracked)}
                </div>
              </div>
              <div style={styles.statsCard}>
                <div style={styles.statsCardLabel}>Completion Rate</div>
                <div style={styles.statsCardValue}>{statsView.completionRate}%</div>
              </div>
              <div style={styles.statsCard}>
                <div style={styles.statsCardLabel}>Completed Tasks</div>
                <div style={styles.statsCardValue}>{statsView.completed}</div>
              </div>
              <div style={styles.statsCard}>
                <div style={styles.statsCardLabel}>Active Tasks</div>
                <div style={styles.statsCardValue}>{statsView.active}</div>
              </div>
              <div style={styles.statsCard}>
                <div style={styles.statsCardLabel}>Timer Sessions</div>
                <div style={styles.statsCardValue}>{statsView.totalSessions}</div>
              </div>
            </div>

            <div style={styles.statsLabelsWrap}>
              <div style={styles.statsLabelsTitle}>Top Labels</div>
              {statsView.topLabels.length > 0 ? (
                <div style={styles.labelRow}>
                  {statsView.topLabels.map(([label, count]) => (
                    <span key={`stat-${label}`} style={styles.labelPill}>
                      {label} ({count})
                    </span>
                  ))}
                </div>
              ) : (
                <div style={styles.statsPageSub}>No labels yet.</div>
              )}
            </div>
          </section>
        ) : selectedApp === "calendar" ? (
          <section style={styles.panel}>
            <div style={styles.calendarHeader}>
              <button
                onClick={() => shiftCalendarMonth(-1)}
                style={styles.calendarArrowBtn}
                disabled={!calendarView.canGoPrev}
                type="button"
                aria-label="Previous month"
              >
                ‹
              </button>

              <div>
                <h2 style={styles.calendarTitle}>{calendarView.title}</h2>
                <div style={styles.calendarSub}>Current month overview</div>
              </div>

              <div style={styles.calendarHeaderActions}>
                <button
                  onClick={() => openCalendarCreate(selectedDate)}
                  style={styles.primaryBtn}
                  type="button"
                >
                  <NeonIcon>+</NeonIcon>
                  <span>Add</span>
                </button>
                <button
                  onClick={() => shiftCalendarMonth(1)}
                  style={styles.calendarArrowBtn}
                  disabled={!calendarView.canGoNext}
                  type="button"
                  aria-label="Next month"
                >
                  ›
                </button>
              </div>
            </div>

            <div style={styles.calendarWeekdays}>
              {calendarView.weekdays.map((weekday) => (
                <div key={weekday} style={styles.calendarWeekdayCell}>
                  {weekday}
                </div>
              ))}
            </div>

            <div style={styles.calendarGrid}>
              {calendarView.cells.map((cell) => (
                <button
                  key={cell.key}
                  onClick={() => selectCalendarDay(cell)}
                  onDoubleClick={() => {
                    selectCalendarDay(cell);
                    openCalendarCreate(cell.dateKey);
                  }}
                  type="button"
                  style={{
                    ...styles.calendarDayCell,
                    ...(cell.isCurrentMonth ? null : styles.calendarDayCellMuted),
                    ...(cell.isToday ? styles.calendarDayCellToday : null),
                    ...(cell.isSelected ? styles.calendarDayCellSelected : null),
                  }}
                >
                  <span>{cell.dayNumber}</span>
                  {cell.hasItems ? <span style={styles.calendarDayDot} /> : null}
                </button>
              ))}
            </div>

            {selectedDateItems.length > 0 ? (
              <div style={styles.calendarDetailPanel}>
                <div style={styles.calendarItemList}>
                  {selectedDateItems.map((task) => (
                    <div key={task.id} style={styles.calendarItemRow}>
                      <div style={styles.calendarItem}>
                        <div>
                          <div>{task.title}</div>
                          {taskDateTimeStart(task) ? (
                            <div style={styles.calendarItemMeta}>
                              {taskDateTimeEnd(task)
                                ? `${taskDateTimeStart(task).replace("T", " ")} - ${taskDateTimeEnd(task).replace("T", " ")}`
                                : taskDateTimeStart(task).replace("T", " ")}
                            </div>
                          ) : null}
                          {task.notes ? <div style={styles.calendarItemNotes}>{task.notes}</div> : null}
                          {Array.isArray(task.labels) && task.labels.length > 0 ? (
                            <div style={styles.labelRow}>
                              {task.labels.map((label) => (
                                <span key={`${task.id}-cal-${label}`} style={styles.labelPill}>
                                  {label}
                                </span>
                              ))}
                            </div>
                          ) : null}
                        </div>
                        {task.done ? <span style={styles.calendarDoneTag}>Done</span> : null}
                      </div>
                      <div style={styles.calendarItemActions}>
                        <button
                          onClick={() => openCalendarEdit(task)}
                          style={styles.calendarActionBtn}
                          type="button"
                        >
                          Edit
                        </button>
                        <button
                          onClick={() => deleteCalendarItem(task.id)}
                          style={styles.calendarDeleteBtn}
                          type="button"
                        >
                          Delete
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            ) : null}
          </section>
        ) : (
          <section style={styles.panel}>
            <div style={styles.comingSoonWrap}>
              <div style={styles.comingSoonTitle}>
                {MENU_APPS.find((app) => app.id === selectedApp)?.name ?? "Section"}
              </div>
              <div style={styles.comingSoonText}>
                This screen is coming next. Use the menu and click Tasks to return to task creation.
              </div>
            </div>
          </section>
        )}
{/* FOOTER */}
        <footer style={styles.footer}>
          <span style={{ opacity: 0.75 }}>
            SIMPLY A TEST.
          </span>
        </footer>

        {calendarModal.isOpen ? (
          <div style={styles.calendarModalBackdrop} onClick={closeCalendarModal}>
            <div style={styles.calendarModalCard} onClick={(e) => e.stopPropagation()}>
              <div style={styles.calendarModalTitle}>
                {calendarModal.mode === "edit" ? "Edit Scheduled Task" : "Add Scheduled Task"}
              </div>
              <form onSubmit={saveCalendarModalTask} style={styles.calendarModalForm}>
                <div>
                  <label style={styles.label}>Objective</label>
                  <input
                    value={calendarModal.title}
                    onChange={(e) =>
                      setCalendarModal((prev) => ({ ...prev, title: e.target.value }))
                    }
                    placeholder="What needs to get done?"
                    style={styles.input}
                  />
                </div>

                <div>
                  <label style={styles.label}>Intel (optional)</label>
                  <input
                    value={calendarModal.notes}
                    onChange={(e) =>
                      setCalendarModal((prev) => ({ ...prev, notes: e.target.value }))
                    }
                    placeholder="details that future-you will respect"
                    style={styles.input}
                  />
                </div>

                <div>
                  <label style={styles.label}>Start</label>
                  <button
                    type="button"
                    onClick={() => openDateTimePicker("modalStart", calendarModal.startAt)}
                    style={styles.inputBtn}
                  >
                    {formatDateTimeDisplay(calendarModal.startAt)}
                  </button>
                </div>

                <div>
                  <label style={styles.label}>End</label>
                  <button
                    type="button"
                    onClick={() => openDateTimePicker("modalEnd", calendarModal.endAt)}
                    style={styles.inputBtn}
                  >
                    {formatDateTimeDisplay(calendarModal.endAt)}
                  </button>
                </div>

                <div>
                  <label style={styles.label}>Labels (comma separated)</label>
                  <input
                    value={calendarModal.labelsInput}
                    onChange={(e) =>
                      setCalendarModal((prev) => ({ ...prev, labelsInput: e.target.value }))
                    }
                    placeholder="health, school, work"
                    style={styles.input}
                  />
                </div>

                <div style={styles.calendarModalActions}>
                  <button type="submit" style={styles.primaryBtn}>
                    <NeonIcon>↩</NeonIcon>
                    <span>{calendarModal.mode === "edit" ? "Save" : "Add Task"}</span>
                  </button>
                  <button type="button" onClick={closeCalendarModal} style={styles.ghostBtn}>
                    <NeonIcon>×</NeonIcon>
                    <span>Cancel</span>
                  </button>
                </div>
              </form>
            </div>
          </div>
        ) : null}

        {dateTimePicker.isOpen ? (
          <div style={styles.dateTimeBackdrop} onClick={closeDateTimePicker}>
            <div style={styles.dateTimeCard} onClick={(e) => e.stopPropagation()}>
              <div style={styles.dateTimeHeader}>
                <button type="button" onClick={() => shiftDateTimePickerMonth(-1)} style={styles.dateTimeArrow}>
                  ‹
                </button>
                <div style={styles.dateTimeTitle}>{dateTimePickerView.title}</div>
                <button type="button" onClick={() => shiftDateTimePickerMonth(1)} style={styles.dateTimeArrow}>
                  ›
                </button>
              </div>

              <div style={styles.dateTimeWeekdays}>
                {dateTimePickerView.weekdays.map((d) => (
                  <div key={d} style={styles.dateTimeWeekday}>
                    {d}
                  </div>
                ))}
              </div>

              <div style={styles.dateTimeGrid}>
                {dateTimePickerView.cells.map((cell) => (
                  <button
                    key={cell.key}
                    type="button"
                    onClick={() => setDateTimePicker((prev) => ({ ...prev, date: cell.dateKey }))}
                    style={{
                      ...styles.dateTimeDayBtn,
                      ...(cell.inMonth ? null : styles.dateTimeDayBtnMuted),
                      ...(dateTimePicker.date === cell.dateKey ? styles.dateTimeDayBtnActive : null),
                    }}
                  >
                    {Number(cell.dateKey.slice(-2))}
                  </button>
                ))}
              </div>

              <div style={styles.dateTimeRow}>
                <label style={styles.label}>Hour</label>
                <select
                  value={(dateTimePicker.time || "09:00").split(":")[0]}
                  onChange={(e) =>
                    setDateTimePicker((prev) => ({
                      ...prev,
                      time: `${e.target.value}:${(prev.time || "09:00").split(":")[1] || "00"}`,
                    }))
                  }
                  style={styles.select}
                >
                  {Array.from({ length: 24 }).map((_, i) => {
                    const v = String(i).padStart(2, "0");
                    return (
                      <option key={`h-${v}`} value={v}>
                        {v}
                      </option>
                    );
                  })}
                </select>

                <label style={styles.label}>Minute</label>
                <select
                  value={(dateTimePicker.time || "09:00").split(":")[1] || "00"}
                  onChange={(e) =>
                    setDateTimePicker((prev) => ({
                      ...prev,
                      time: `${(prev.time || "09:00").split(":")[0] || "09"}:${e.target.value}`,
                    }))
                  }
                  style={styles.select}
                >
                  {["00", "05", "10", "15", "20", "25", "30", "35", "40", "45", "50", "55"].map((v) => (
                    <option key={`m-${v}`} value={v}>
                      {v}
                    </option>
                  ))}
                </select>
              </div>

              <div style={styles.dateTimeActions}>
                <button type="button" onClick={applyDateTimePicker} style={styles.primaryBtn}>
                  <NeonIcon>✓</NeonIcon>
                  <span>Apply</span>
                </button>
                <button type="button" onClick={clearDateTimePickerValue} style={styles.ghostBtn}>
                  <NeonIcon>␡</NeonIcon>
                  <span>Clear</span>
                </button>
                <button type="button" onClick={closeDateTimePicker} style={styles.ghostBtn}>
                  <NeonIcon>×</NeonIcon>
                  <span>Cancel</span>
                </button>
              </div>
            </div>
          </div>
        ) : null}

        {settingsModalOpen ? (
          <div style={styles.settingsBackdrop} onClick={() => setSettingsModalOpen(false)}>
            <div style={styles.settingsCard} onClick={(e) => e.stopPropagation()}>
              <div style={styles.settingsTitle}>Settings</div>
              <div style={styles.settingsSub}>
                Signed in as {currentUser?.name || "User"} ({currentUser?.email || ""})
              </div>

              <div style={styles.settingsActions}>
                <button
                  onClick={wipeBoard}
                  style={styles.dangerBtn}
                  disabled={stats.total === 0}
                  title="Reset objectives (XP and streak remain)"
                  type="button"
                >
                  <NeonIcon>!</NeonIcon>
                  <span>Wipe board</span>
                </button>

                <button
                  onClick={resetXpAndStreak}
                  style={styles.dangerBtn}
                  disabled={xp === 0 && streak === 0}
                  title="Reset XP and streak"
                  type="button"
                >
                  <NeonIcon>↺</NeonIcon>
                  <span>Reset XP</span>
                </button>

                <button
                  onClick={requestDeleteAccount}
                  style={styles.dangerBtn}
                  title="Delete this account and all its data"
                  type="button"
                >
                  <NeonIcon>🗑</NeonIcon>
                  <span>Delete Account</span>
                </button>
              </div>

              <div style={styles.settingsActions}>
                <button type="button" onClick={signOut} style={styles.ghostBtn}>
                  <NeonIcon>⇦</NeonIcon>
                  <span>Sign out</span>
                </button>
                <button type="button" onClick={() => setSettingsModalOpen(false)} style={styles.ghostBtn}>
                  <NeonIcon>×</NeonIcon>
                  <span>Close</span>
                </button>
              </div>
            </div>
          </div>
        ) : null}

        {deleteConfirmOpen ? (
          <div style={styles.settingsBackdrop} onClick={() => setDeleteConfirmOpen(false)}>
            <div style={styles.settingsCard} onClick={(e) => e.stopPropagation()}>
              <div style={styles.settingsTitle}>Delete Account</div>
              <div style={styles.settingsSub}>
                This will permanently delete this user profile and its data only.
              </div>
              {deleteConfirmError ? (
                <div style={styles.authError}>{deleteConfirmError}</div>
              ) : null}
              <div style={styles.settingsActions}>
                <button
                  type="button"
                  onClick={deleteAccountConfirmed}
                  style={styles.dangerBtn}
                  disabled={deleteConfirmBusy}
                >
                  <NeonIcon>🗑</NeonIcon>
                  <span>{deleteConfirmBusy ? "Deleting..." : "Yes, Delete"}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setDeleteConfirmOpen(false)}
                  style={styles.ghostBtn}
                  disabled={deleteConfirmBusy}
                >
                  <NeonIcon>×</NeonIcon>
                  <span>Cancel</span>
                </button>
              </div>
            </div>
          </div>
        ) : null}
      </div>
    </div>
  );
}

function StatPill({ label, value, warn }) {
  return (
    <div style={{ ...styles.stat, ...(warn ? styles.statWarn : null) }}>
      <div style={styles.statLabel}>{label}</div>
      <div style={styles.statValue}>{value}</div>
    </div>
  );
}

function FilterBtn({ active, onClick, children }) {
  return (
    <button
      onClick={onClick}
      style={{ ...styles.filterBtn, ...(active ? styles.filterBtnOn : null) }}
      role="tab"
      aria-selected={active}
      type="button"
    >
      {children}
    </button>
  );
}

const styles = {
page: {
  minHeight: "100vh",
  width: "100%",
  background: "#05060a",
  color: "rgba(240,255,252,0.92)",
  position: "relative",
  overflow: "hidden",
},
  authShell: {
    minHeight: "100vh",
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    padding: 16,
    position: "relative",
    zIndex: 1,
  },
  authCard: {
    width: "min(460px, 100%)",
    borderRadius: 20,
    border: "1px solid rgba(0,255,209,0.20)",
    background: "rgba(8,10,15,0.95)",
    boxShadow: "0 0 36px rgba(0,0,0,0.45)",
    padding: 18,
  },
  authTitle: {
    margin: 0,
    fontSize: 30,
    letterSpacing: 0.2,
  },
  authSub: {
    marginTop: 8,
    opacity: 0.82,
    fontSize: 13,
    lineHeight: 1.4,
  },
  authToggleRow: {
    marginTop: 14,
    display: "inline-flex",
    gap: 6,
    padding: 4,
    borderRadius: 12,
    border: "1px solid rgba(255,255,255,0.10)",
    background: "rgba(0,0,0,0.20)",
  },
  authToggleBtn: {
    borderRadius: 10,
    border: "1px solid transparent",
    background: "transparent",
    color: "rgba(240,255,252,0.85)",
    padding: "8px 10px",
    fontWeight: 700,
    cursor: "pointer",
  },
  authToggleBtnOn: {
    border: "1px solid rgba(0,255,209,0.24)",
    background:
      "linear-gradient(140deg, rgba(0,255,209,0.14), rgba(255,0,245,0.08))",
  },
  authForm: {
    marginTop: 14,
    display: "flex",
    flexDirection: "column",
    gap: 10,
  },
  authError: {
    fontSize: 13,
    color: "rgba(255,180,180,0.95)",
  },
  menuBackdrop: {
    position: "fixed",
    inset: 0,
    border: 0,
    background: "rgba(0,0,0,0.42)",
    zIndex: 4,
    cursor: "pointer",
  },
  sideMenu: {
    position: "fixed",
    top: 0,
    left: 0,
    width: "min(320px, 84vw)",
    height: "100vh",
    padding: "76px 16px 20px",
    background: "rgba(8,10,15,0.96)",
    borderRight: "1px solid rgba(0,255,209,0.20)",
    boxShadow: "24px 0 44px rgba(0,0,0,0.46)",
    transform: "translateX(-100%)",
    transition: "transform 180ms ease-out",
    zIndex: 5,
  },
  sideMenuOpen: {
    transform: "translateX(0)",
  },
  sideMenuHeader: {
    marginBottom: 14,
    paddingBottom: 12,
    borderBottom: "1px solid rgba(255,255,255,0.10)",
  },
  sideMenuTitle: {
    fontWeight: 900,
    letterSpacing: 0.2,
  },
  sideMenuSub: {
    marginTop: 6,
    fontSize: 12,
    opacity: 0.75,
  },
  sideMenuList: {
    display: "flex",
    flexDirection: "column",
    gap: 10,
  },
  sideMenuItem: {
    textAlign: "left",
    borderRadius: 14,
    border: "1px solid rgba(255,255,255,0.11)",
    background:
      "linear-gradient(140deg, rgba(0,255,209,0.10), rgba(255,0,245,0.07))",
    color: "rgba(240,255,252,0.95)",
    padding: "12px 12px",
    cursor: "pointer",
  },
  sideMenuItemActive: {
    border: "1px solid rgba(0,255,209,0.30)",
    boxShadow: "0 0 18px rgba(0,255,209,0.12)",
  },
  sideMenuItemTitle: {
    fontWeight: 800,
  },
  sideMenuItemNote: {
    fontSize: 12,
    marginTop: 4,
    opacity: 0.8,
  },
  bgGlowA: {
    position: "absolute",
    inset: "-30% -20% auto -20%",
    height: "70%",
    background:
      "radial-gradient(circle at 30% 40%, rgba(0,255,209,0.22), transparent 60%)",
    filter: "blur(10px)",
    pointerEvents: "none",
  },
  bgGlowB: {
    position: "absolute",
    inset: "auto -30% -35% -30%",
    height: "70%",
    background:
      "radial-gradient(circle at 70% 60%, rgba(255,0,245,0.18), transparent 60%)",
    filter: "blur(10px)",
    pointerEvents: "none",
  },

  // widened for dashboard feel
shell: {
  width: "100%",
  minHeight: "100vh",
  margin: 0,
  padding: "32px 32px 48px",
  position: "relative",
  zIndex: 1,
},

  header: {
    display: "flex",
    justifyContent: "space-between",
    alignItems: "flex-end",
    gap: 18,
    marginBottom: 18,
    flexWrap: "wrap",
  },
  logoBtn: {
    border: 0,
    padding: 0,
    background: "transparent",
    cursor: "pointer",
    borderRadius: 18,
  },
  logo: {
    width: 46,
    height: 46,
    borderRadius: 18,
    background:
      "linear-gradient(135deg, rgba(0,255,209,0.22), rgba(255,0,245,0.14))",
    border: "1px solid rgba(0,255,209,0.22)",
    boxShadow:
      "0 0 30px rgba(0,255,209,0.14), 0 0 40px rgba(255,0,245,0.10)",
    position: "relative",
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
  },
  h1: { margin: 0, fontSize: 26, letterSpacing: 0.2 },
  sub: { margin: "6px 0 0", opacity: 0.8, maxWidth: 520 },

  statsRow: { display: "flex", gap: 10, flexWrap: "wrap" },
  stat: {
    padding: "10px 12px",
    borderRadius: 16,
    background: "rgba(255,255,255,0.04)",
    border: "1px solid rgba(255,255,255,0.08)",
    boxShadow: "0 0 24px rgba(0,0,0,0.35)",
    minWidth: 92,
  },
  statWarn: {
    border: "1px solid rgba(255,60,60,0.22)",
    boxShadow: "0 0 26px rgba(255,60,60,0.08)",
  },
  statLabel: { fontSize: 12, opacity: 0.75 },
  statValue: { fontSize: 18, fontWeight: 900, marginTop: 2 },

  panel: {
    background: "rgba(255,255,255,0.035)",
    border: "1px solid rgba(255,255,255,0.09)",
    borderRadius: 20,
    padding: 16,
    boxShadow: "0 0 28px rgba(0,0,0,0.35)",
    backdropFilter: "blur(10px)",
    marginBottom: 14,
  },

  form: { display: "flex", flexDirection: "column", gap: 14 },
  formTopRow: { display: "flex", gap: 12, alignItems: "end", flexWrap: "wrap" },
  formBottomRow: { display: "flex", gap: 12, alignItems: "end", flexWrap: "wrap" },

  label: { display: "block", fontSize: 12, opacity: 0.75, marginBottom: 6 },

  input: {
    width: "100%",
    background: "rgba(0,0,0,0.35)",
    color: "rgba(240,255,252,0.92)",
    border: "1px solid rgba(0,255,209,0.16)",
    outline: "none",
    borderRadius: 14,
    padding: "11px 12px",
    boxShadow: "0 0 0 1px rgba(255,0,245,0.05) inset",
    fontSize: 14,
  },
  inputBtn: {
    width: "100%",
    textAlign: "left",
    background: "rgba(0,0,0,0.35)",
    color: "rgba(240,255,252,0.92)",
    border: "1px solid rgba(0,255,209,0.16)",
    outline: "none",
    borderRadius: 14,
    padding: "11px 12px",
    boxShadow: "0 0 0 1px rgba(255,0,245,0.05) inset",
    fontSize: 14,
    cursor: "pointer",
  },
  select: {
    background: "rgba(0,0,0,0.35)",
    color: "rgba(240,255,252,0.92)",
    border: "1px solid rgba(0,255,209,0.16)",
    borderRadius: 12,
    padding: "8px 10px",
    fontSize: 14,
  },

  searchWrap: { width: "min(380px, 100%)" },

  controls: {
    display: "flex",
    justifyContent: "space-between",
    gap: 12,
    flexWrap: "wrap",
    alignItems: "center",
    marginBottom: 14,
  },
  filterRow: {
    display: "flex",
    gap: 10,
    alignItems: "center",
    flexWrap: "wrap",
  },

  filterGroup: {
    display: "inline-flex",
    background: "rgba(0,0,0,0.25)",
    border: "1px solid rgba(255,255,255,0.08)",
    borderRadius: 14,
    padding: 4,
    gap: 6,
  },
  filterSelect: {
    background: "rgba(0,0,0,0.25)",
    color: "rgba(240,255,252,0.90)",
    border: "1px solid rgba(255,255,255,0.12)",
    borderRadius: 12,
    padding: "8px 10px",
    fontSize: 13,
    minWidth: 140,
  },

  filterBtn: {
    border: "1px solid transparent",
    background: "transparent",
    color: "rgba(240,255,252,0.82)",
    padding: "8px 12px",
    borderRadius: 12,
    cursor: "pointer",
    fontWeight: 800,
    letterSpacing: 0.2,
  },

  filterBtnOn: {
    background:
      "linear-gradient(135deg, rgba(0,255,209,0.18), rgba(255,0,245,0.10))",
    border: "1px solid rgba(0,255,209,0.22)",
    boxShadow: "0 0 18px rgba(0,255,209,0.10)",
    color: "rgba(240,255,252,0.95)",
  },

  primaryBtn: {
    display: "inline-flex",
    alignItems: "center",
    gap: 10,
    padding: "11px 14px",
    borderRadius: 14,
    border: "1px solid rgba(0,255,209,0.28)",
    cursor: "pointer",
    background:
      "linear-gradient(135deg, rgba(0,255,209,0.18), rgba(255,0,245,0.12))",
    color: "rgba(240,255,252,0.95)",
    fontWeight: 900,
    boxShadow:
      "0 0 22px rgba(0,255,209,0.12), 0 0 26px rgba(255,0,245,0.08)",
    userSelect: "none",
  },

  ghostBtn: {
    display: "inline-flex",
    alignItems: "center",
    gap: 10,
    padding: "11px 12px",
    borderRadius: 14,
    border: "1px solid rgba(255,255,255,0.10)",
    cursor: "pointer",
    background: "rgba(0,0,0,0.22)",
    color: "rgba(240,255,252,0.88)",
    boxShadow: "0 0 18px rgba(0,0,0,0.22)",
    userSelect: "none",
  },

  dangerBtn: {
    display: "inline-flex",
    alignItems: "center",
    gap: 10,
    padding: "11px 12px",
    borderRadius: 14,
    border: "1px solid rgba(255,60,60,0.22)",
    cursor: "pointer",
    background: "rgba(255,60,60,0.08)",
    color: "rgba(255,220,220,0.95)",
    boxShadow: "0 0 18px rgba(255,60,60,0.08)",
    userSelect: "none",
  },

  list: { display: "flex", flexDirection: "column", gap: 10 },

  empty: { padding: 22 },
  emptyCard: {
    maxWidth: 560,
    margin: "0 auto",
    textAlign: "center",
    padding: "22px 18px",
    borderRadius: 18,
    background: "rgba(0,0,0,0.18)",
    border: "1px solid rgba(255,255,255,0.08)",
  },

  item: {
    display: "flex",
    gap: 12,
    alignItems: "flex-start",
    padding: 14,
    borderRadius: 18,
    border: "1px solid rgba(255,255,255,0.10)",
    background: "rgba(0,0,0,0.22)",
  },

  itemDone: {
    opacity: 0.7,
    border: "1px solid rgba(0,255,209,0.14)",
  },

  itemOverdue: {
    border: "1px solid rgba(255,60,60,0.20)",
    boxShadow: "0 0 22px rgba(255,60,60,0.06)",
  },

  check: {
    width: 28,
    height: 28,
    borderRadius: 10,
    border: "1px solid rgba(0,255,209,0.22)",
    background: "rgba(0,0,0,0.25)",
    color: "rgba(240,255,252,0.95)",
    cursor: "pointer",
    boxShadow: "0 0 18px rgba(0,255,209,0.10)",
    fontWeight: 900,
    lineHeight: "26px",
    textAlign: "center",
    flex: "0 0 auto",
    userSelect: "none",
  },

  checkOn: {
    background:
      "linear-gradient(135deg, rgba(0,255,209,0.20), rgba(255,0,245,0.12))",
  },

  itemTop: { display: "flex", justifyContent: "space-between", gap: 10 },

  itemTitle: {
    fontWeight: 900,
    letterSpacing: 0.1,
    display: "flex",
    gap: 10,
    alignItems: "center",
    flexWrap: "wrap",
  },

  itemNotes: {
    marginTop: 6,
    opacity: 0.82,
    lineHeight: 1.35,
    overflow: "hidden",
    textOverflow: "ellipsis",
  },
  labelRow: {
    display: "flex",
    gap: 6,
    flexWrap: "wrap",
    marginTop: 8,
  },
  labelPill: {
    fontSize: 11,
    borderRadius: 999,
    border: "1px solid rgba(255,0,245,0.24)",
    background: "rgba(255,0,245,0.10)",
    padding: "2px 8px",
    color: "rgba(248,228,255,0.95)",
  },
  trackedTimeText: {
    marginTop: 6,
    fontSize: 12,
    opacity: 0.8,
  },

  itemActions: {
    display: "flex",
    gap: 10,
    alignItems: "center",
    flexWrap: "wrap",
  },

  badgeDue: {
    fontSize: 12,
    padding: "3px 8px",
    borderRadius: 999,
    border: "1px solid rgba(0,255,209,0.18)",
    background: "rgba(0,255,209,0.06)",
    opacity: 0.9,
  },

  badgeOverdue: {
    fontSize: 12,
    padding: "3px 8px",
    borderRadius: 999,
    border: "1px solid rgba(255,60,60,0.20)",
    background: "rgba(255,60,60,0.08)",
    color: "rgba(255,210,210,0.95)",
  },

  editRow: { display: "flex", gap: 10, flexWrap: "wrap" },

  editActions: {
    display: "flex",
    gap: 10,
    alignItems: "center",
    flexWrap: "wrap",
    marginTop: 10,
  },

  keyHint: { fontSize: 12, opacity: 0.72, marginLeft: 6 },

  pomodoroTop: {
    marginBottom: 12,
  },
  timerToolRow: {
    display: "flex",
    gap: 8,
    marginBottom: 12,
    flexWrap: "wrap",
  },
  timerAssignRow: {
    marginBottom: 10,
    width: "min(420px, 100%)",
  },
  timerToolBtn: {
    borderRadius: 12,
    border: "1px solid rgba(255,255,255,0.12)",
    background: "rgba(0,0,0,0.24)",
    color: "rgba(240,255,252,0.9)",
    padding: "8px 12px",
    cursor: "pointer",
    fontWeight: 700,
  },
  timerToolBtnOn: {
    border: "1px solid rgba(255,0,245,0.34)",
    background:
      "linear-gradient(140deg, rgba(255,0,245,0.16), rgba(0,255,209,0.10))",
    boxShadow: "0 0 18px rgba(255,0,245,0.10)",
  },
  pomodoroTitle: {
    margin: 0,
    fontSize: 28,
    letterSpacing: 0.2,
  },
  pomodoroSub: {
    marginTop: 6,
    opacity: 0.8,
    fontSize: 13,
  },
  pomodoroModeRow: {
    display: "flex",
    gap: 8,
    flexWrap: "wrap",
    marginBottom: 16,
  },
  pomodoroModeBtn: {
    borderRadius: 12,
    border: "1px solid rgba(255,255,255,0.12)",
    background: "rgba(0,0,0,0.24)",
    color: "rgba(240,255,252,0.9)",
    padding: "8px 12px",
    cursor: "pointer",
    fontWeight: 700,
  },
  pomodoroModeBtnOn: {
    border: "1px solid rgba(0,255,209,0.30)",
    background:
      "linear-gradient(140deg, rgba(0,255,209,0.18), rgba(255,0,245,0.10))",
    boxShadow: "0 0 18px rgba(0,255,209,0.10)",
  },
  pomodoroClockWrap: {
    display: "flex",
    justifyContent: "center",
  },
  pomodoroRing: {
    width: 260,
    height: 260,
    borderRadius: 999,
    padding: 8,
    boxShadow: "0 0 28px rgba(0,255,209,0.10)",
  },
  stopwatchRing: {
    width: 260,
    height: 260,
    borderRadius: 999,
    padding: 8,
    background:
      "linear-gradient(140deg, rgba(255,0,245,0.26), rgba(0,255,209,0.20))",
    boxShadow: "0 0 28px rgba(255,0,245,0.10)",
  },
  pomodoroRingInner: {
    width: "100%",
    height: "100%",
    borderRadius: 999,
    background: "rgba(7,8,12,0.98)",
    border: "1px solid rgba(255,255,255,0.12)",
    display: "flex",
    flexDirection: "column",
    alignItems: "center",
    justifyContent: "center",
    textAlign: "center",
  },
  pomodoroModeLabel: {
    fontSize: 13,
    opacity: 0.8,
  },
  pomodoroTime: {
    marginTop: 6,
    fontSize: 50,
    fontWeight: 900,
    letterSpacing: 1,
    lineHeight: 1,
  },
  pomodoroActions: {
    marginTop: 16,
    display: "flex",
    gap: 10,
    justifyContent: "center",
    flexWrap: "wrap",
  },
  pomodoroSettings: {
    marginTop: 18,
    display: "grid",
    gridTemplateColumns: "repeat(auto-fit, minmax(180px, 1fr))",
    gap: 10,
  },
  pomodoroSettingItem: {
    minWidth: 0,
  },
  timerHistoryWrap: {
    marginTop: 18,
    borderRadius: 14,
    border: "1px solid rgba(255,255,255,0.10)",
    background: "rgba(0,0,0,0.22)",
    padding: 12,
  },
  timerHistoryTitle: {
    fontWeight: 800,
    marginBottom: 8,
  },
  timerHistoryEmpty: {
    fontSize: 13,
    opacity: 0.78,
  },
  timerHistoryList: {
    display: "flex",
    flexDirection: "column",
    gap: 8,
  },
  timerHistoryItem: {
    borderRadius: 10,
    border: "1px solid rgba(255,255,255,0.10)",
    background: "rgba(0,0,0,0.20)",
    padding: "8px 10px",
  },
  timerHistoryLine: {
    display: "flex",
    justifyContent: "space-between",
    gap: 10,
    alignItems: "center",
    fontWeight: 700,
  },
  timerHistoryTag: {
    fontSize: 12,
    borderRadius: 999,
    border: "1px solid rgba(0,255,209,0.22)",
    background: "rgba(0,255,209,0.10)",
    padding: "2px 7px",
  },
  timerHistoryMeta: {
    marginTop: 4,
    fontSize: 12,
    opacity: 0.78,
  },
  statsPageHeader: {
    marginBottom: 14,
  },
  statsPageTitle: {
    margin: 0,
    fontSize: 30,
    letterSpacing: 0.2,
  },
  statsPageSub: {
    marginTop: 6,
    fontSize: 13,
    opacity: 0.78,
  },
  statsGrid: {
    display: "grid",
    gridTemplateColumns: "repeat(auto-fit, minmax(180px, 1fr))",
    gap: 10,
  },
  statsCard: {
    borderRadius: 14,
    border: "1px solid rgba(255,255,255,0.10)",
    background: "rgba(0,0,0,0.22)",
    padding: 12,
  },
  statsCardLabel: {
    fontSize: 12,
    opacity: 0.75,
  },
  statsCardValue: {
    marginTop: 6,
    fontSize: 24,
    fontWeight: 900,
    lineHeight: 1.1,
  },
  statsLabelsWrap: {
    marginTop: 14,
    borderRadius: 14,
    border: "1px solid rgba(255,255,255,0.10)",
    background: "rgba(0,0,0,0.22)",
    padding: 12,
  },
  statsLabelsTitle: {
    fontWeight: 800,
    marginBottom: 8,
  },

  calendarHeader: {
    display: "flex",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 12,
    marginBottom: 14,
  },
  calendarHeaderActions: {
    display: "flex",
    alignItems: "center",
    gap: 10,
  },
  calendarArrowBtn: {
    width: 38,
    height: 38,
    borderRadius: 12,
    border: "1px solid rgba(255,255,255,0.14)",
    background: "rgba(0,0,0,0.24)",
    color: "rgba(240,255,252,0.9)",
    fontSize: 24,
    lineHeight: 1,
    cursor: "pointer",
  },
  calendarTitle: {
    margin: 0,
    fontSize: 30,
    lineHeight: 1.1,
    letterSpacing: 0.2,
  },
  calendarSub: {
    marginTop: 6,
    fontSize: 13,
    opacity: 0.78,
  },
  calendarWeekdays: {
    display: "grid",
    gridTemplateColumns: "repeat(7, minmax(0, 1fr))",
    gap: 8,
    marginBottom: 8,
  },
  calendarWeekdayCell: {
    textAlign: "center",
    padding: "8px 0",
    fontSize: 12,
    fontWeight: 800,
    opacity: 0.72,
  },
  calendarGrid: {
    display: "grid",
    gridTemplateColumns: "repeat(7, minmax(0, 1fr))",
    gap: 8,
  },
  calendarDayCell: {
    display: "flex",
    flexDirection: "column",
    justifyContent: "space-between",
    alignItems: "flex-start",
    minHeight: 96,
    borderRadius: 14,
    border: "1px solid rgba(255,255,255,0.10)",
    background: "rgba(0,0,0,0.22)",
    padding: "10px 10px",
    fontWeight: 800,
    fontSize: 16,
    boxShadow: "0 0 16px rgba(0,0,0,0.20)",
    color: "rgba(240,255,252,0.92)",
    cursor: "pointer",
  },
  calendarDayCellMuted: {
    opacity: 0.36,
  },
  calendarDayCellToday: {
    border: "1px solid rgba(0,255,209,0.40)",
    boxShadow: "0 0 24px rgba(0,255,209,0.15)",
    background:
      "linear-gradient(140deg, rgba(0,255,209,0.15), rgba(255,0,245,0.08))",
  },
  calendarDayCellSelected: {
    border: "1px solid rgba(255,0,245,0.50)",
    boxShadow:
      "0 0 20px rgba(255,0,245,0.18), 0 0 10px rgba(0,255,209,0.12) inset",
  },
  calendarDayDot: {
    width: 8,
    height: 8,
    borderRadius: 999,
    background: "rgba(0,255,209,0.95)",
    boxShadow: "0 0 12px rgba(0,255,209,0.45)",
  },
  calendarDetailPanel: {
    marginTop: 14,
    borderRadius: 14,
    border: "1px solid rgba(255,255,255,0.10)",
    background: "rgba(0,0,0,0.22)",
    padding: 12,
  },
  calendarItemList: {
    display: "flex",
    flexDirection: "column",
    gap: 8,
  },
  calendarItemRow: {
    display: "flex",
    alignItems: "center",
    gap: 8,
    flexWrap: "wrap",
  },
  calendarItem: {
    flex: 1,
    minWidth: 220,
    display: "flex",
    justifyContent: "space-between",
    alignItems: "center",
    gap: 10,
    borderRadius: 10,
    border: "1px solid rgba(0,255,209,0.18)",
    background: "rgba(0,255,209,0.08)",
    padding: "8px 10px",
    fontSize: 13,
    lineHeight: 1.35,
  },
  calendarItemNotes: {
    marginTop: 4,
    fontSize: 12,
    opacity: 0.8,
    lineHeight: 1.3,
  },
  calendarItemMeta: {
    marginTop: 4,
    fontSize: 12,
    opacity: 0.82,
  },
  calendarDoneTag: {
    fontSize: 11,
    fontWeight: 800,
    borderRadius: 999,
    border: "1px solid rgba(0,255,209,0.30)",
    background: "rgba(0,255,209,0.14)",
    padding: "2px 7px",
    flex: "0 0 auto",
  },
  calendarItemActions: {
    display: "flex",
    gap: 8,
  },
  calendarActionBtn: {
    borderRadius: 10,
    border: "1px solid rgba(255,255,255,0.14)",
    background: "rgba(0,0,0,0.25)",
    color: "rgba(240,255,252,0.90)",
    padding: "6px 10px",
    cursor: "pointer",
    fontSize: 12,
    fontWeight: 700,
  },
  calendarDeleteBtn: {
    borderRadius: 10,
    border: "1px solid rgba(255,60,60,0.24)",
    background: "rgba(255,60,60,0.08)",
    color: "rgba(255,220,220,0.95)",
    padding: "6px 10px",
    cursor: "pointer",
    fontSize: 12,
    fontWeight: 700,
  },
  calendarModalBackdrop: {
    position: "fixed",
    inset: 0,
    background: "rgba(0,0,0,0.58)",
    zIndex: 8,
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    padding: 16,
  },
  calendarModalCard: {
    width: "min(560px, 100%)",
    borderRadius: 18,
    border: "1px solid rgba(0,255,209,0.22)",
    background: "rgba(8,10,15,0.98)",
    boxShadow: "0 0 40px rgba(0,0,0,0.45)",
    padding: 16,
  },
  calendarModalTitle: {
    fontSize: 20,
    fontWeight: 900,
    marginBottom: 10,
  },
  calendarModalForm: {
    display: "flex",
    flexDirection: "column",
    gap: 12,
  },
  calendarModalActions: {
    display: "flex",
    gap: 10,
    flexWrap: "wrap",
    marginTop: 4,
  },
  dateTimeBackdrop: {
    position: "fixed",
    inset: 0,
    background: "rgba(0,0,0,0.62)",
    zIndex: 10,
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    padding: 14,
  },
  dateTimeCard: {
    width: "min(460px, 100%)",
    borderRadius: 18,
    border: "1px solid rgba(0,255,209,0.24)",
    background: "rgba(8,10,15,0.98)",
    boxShadow: "0 0 40px rgba(0,0,0,0.45)",
    padding: 14,
  },
  dateTimeHeader: {
    display: "flex",
    alignItems: "center",
    justifyContent: "space-between",
    marginBottom: 10,
  },
  dateTimeTitle: {
    fontWeight: 900,
    letterSpacing: 0.2,
  },
  dateTimeArrow: {
    width: 34,
    height: 34,
    borderRadius: 10,
    border: "1px solid rgba(255,255,255,0.14)",
    background: "rgba(0,0,0,0.24)",
    color: "rgba(240,255,252,0.9)",
    fontSize: 22,
    lineHeight: 1,
    cursor: "pointer",
  },
  dateTimeWeekdays: {
    display: "grid",
    gridTemplateColumns: "repeat(7, minmax(0, 1fr))",
    gap: 6,
  },
  dateTimeWeekday: {
    textAlign: "center",
    fontSize: 11,
    opacity: 0.72,
    padding: "4px 0",
    fontWeight: 800,
  },
  dateTimeGrid: {
    display: "grid",
    gridTemplateColumns: "repeat(7, minmax(0, 1fr))",
    gap: 6,
    marginTop: 4,
  },
  dateTimeDayBtn: {
    borderRadius: 10,
    border: "1px solid rgba(255,255,255,0.12)",
    background: "rgba(0,0,0,0.20)",
    color: "rgba(240,255,252,0.9)",
    height: 34,
    cursor: "pointer",
    fontWeight: 700,
  },
  dateTimeDayBtnMuted: {
    opacity: 0.4,
  },
  dateTimeDayBtnActive: {
    border: "1px solid rgba(0,255,209,0.34)",
    boxShadow: "0 0 18px rgba(0,255,209,0.14)",
    background:
      "linear-gradient(140deg, rgba(0,255,209,0.16), rgba(255,0,245,0.08))",
  },
  dateTimeRow: {
    marginTop: 12,
    display: "grid",
    gridTemplateColumns: "auto 1fr auto 1fr",
    gap: 8,
    alignItems: "center",
  },
  dateTimeActions: {
    marginTop: 14,
    display: "flex",
    gap: 8,
    flexWrap: "wrap",
  },
  settingsBackdrop: {
    position: "fixed",
    inset: 0,
    background: "rgba(0,0,0,0.62)",
    zIndex: 11,
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    padding: 14,
  },
  settingsCard: {
    width: "min(440px, 100%)",
    borderRadius: 18,
    border: "1px solid rgba(255,255,255,0.14)",
    background: "rgba(8,10,15,0.98)",
    boxShadow: "0 0 40px rgba(0,0,0,0.45)",
    padding: 16,
  },
  settingsTitle: {
    fontSize: 22,
    fontWeight: 900,
    marginBottom: 6,
  },
  settingsSub: {
    fontSize: 13,
    opacity: 0.8,
  },
  settingsActions: {
    marginTop: 14,
    display: "flex",
    gap: 10,
    flexWrap: "wrap",
  },

  comingSoonWrap: {
    padding: "20px 8px",
  },
  comingSoonTitle: {
    fontWeight: 900,
    fontSize: 20,
    letterSpacing: 0.2,
  },
  comingSoonText: {
    marginTop: 8,
    opacity: 0.82,
    lineHeight: 1.4,
  },

  footer: {
    marginTop: 10,
    textAlign: "center",
    fontSize: 12,
    opacity: 0.7,
  },
};
