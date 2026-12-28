"use client";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import type { FormEvent, ReactNode } from "react";
import { motion, MotionConfig } from "framer-motion";
import {
  Activity, ArrowUpRight, Bell, CalendarDays, Check, CheckCircle2, Circle, Clock3,
  Download, FileText, LayoutDashboard, ListTodo, Menu, Pencil, Plus, Search, Settings,
  Sparkles, Target, Trash2, Upload, X, Zap,
} from "lucide-react";

type Task = { id: number; title: string; category: string; time: string; completed: boolean; date: string };
type Goal = { id: number; title: string; description: string; category: string; deadline: string; progress: number };
type Note = { id: number; title: string; content: string; updatedAt: string };
type Habit = { id: number; name: string; category: string; completedDates: string[] };
type Prefs = {
  userName: string; nameConfirmed: boolean; userEmail: string; notificationsEnabled: boolean; theme: string;
  accentColor: string; weekStartsOn: string; workingHours: string;
};
type Page = "Overview" | "My Tasks" | "Calendar" | "Notes" | "Habits" | "Goals" | "Settings";

/* ---------- dates ---------- */

function getDateKey(date: Date) {
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${date.getFullYear()}-${month}-${day}`;
}

const fromKey = (key: string) => new Date(`${key}T12:00:00`);

const formatKey = (key: string, options: Intl.DateTimeFormatOptions) =>
  fromKey(key).toLocaleDateString("en-US", options);

const shortDate: Intl.DateTimeFormatOptions = { month: "short", day: "numeric", year: "numeric" };

function addDays(key: string, amount: number) {
  const date = fromKey(key);
  date.setDate(date.getDate() + amount);
  return getDateKey(date);
}

/* "09:00 AM" <-> "09:00" */
function to24(time: string) {
  const match = /^(\d{1,2}):(\d{2})\s*(AM|PM)$/i.exec(time);
  if (!match) return "";
  const hour = (Number(match[1]) % 12) + (match[3].toUpperCase() === "PM" ? 12 : 0);
  return `${String(hour).padStart(2, "0")}:${match[2]}`;
}

function to12(time: string) {
  if (!time) return "Anytime";
  const [hour, minute] = time.split(":").map(Number);
  return `${String(hour % 12 || 12).padStart(2, "0")}:${String(minute).padStart(2, "0")} ${hour < 12 ? "AM" : "PM"}`;
}

const byDateTime = (a: Task, b: Task) =>
  a.date.localeCompare(b.date) || (to24(a.time) || "99").localeCompare(to24(b.time) || "99");

function getStreak(dates: string[], today: string) {
  let day = dates.includes(today) ? today : addDays(today, -1);
  let streak = 0;
  while (dates.includes(day)) {
    streak += 1;
    day = addDays(day, -1);
  }
  return streak;
}

/* ---------- browser storage (safe on the server and if storage is blocked) ---------- */

const listeners = new Set<() => void>();
const unsaved = new Map<string, string>();
const parsed = new Map<string, { raw: string; value: unknown }>();

function readRaw(key: string) {
  try {
    return unsaved.get(key) ?? localStorage.getItem(key);
  } catch {
    return unsaved.get(key) ?? null;
  }
}

function writeRaw(key: string, raw: string) {
  try {
    localStorage.setItem(key, raw);
    unsaved.delete(key);
  } catch {
    unsaved.set(key, raw); // keep working in memory
  }
  listeners.forEach((notify) => notify());
}

function subscribeStorage(notify: () => void) {
  listeners.add(notify);
  window.addEventListener("storage", notify);
  return () => {
    listeners.delete(notify);
    window.removeEventListener("storage", notify);
  };
}

function useStored<T>(key: string, fallback: T, clean: (data: unknown) => T) {
  function read(): T {
    const raw = readRaw(key);
    if (raw === null) return fallback;
    const hit = parsed.get(key);
    if (hit && hit.raw === raw) return hit.value as T;
    let value = fallback;
    try {
      value = clean(JSON.parse(raw));
    } catch {
      console.warn(`Ignoring unreadable data in ${key}`);
    }
    parsed.set(key, { raw, value });
    return value;
  }

  const value = useSyncExternalStore(subscribeStorage, read, () => fallback);
  const setValue = (update: T | ((previous: T) => T)) => {
    const next = typeof update === "function" ? (update as (previous: T) => T)(read()) : update;
    writeRaw(key, JSON.stringify(next));
  };
  return [value, setValue] as const;
}

function subscribeClock(notify: () => void) {
  const timer = setInterval(notify, 30_000);
  return () => clearInterval(timer);
}

/* Returns today's date and updates by itself after midnight. */
function useToday() {
  return useSyncExternalStore(subscribeClock, () => getDateKey(new Date()), () => "2000-01-01");
}

const subscribeNothing = () => () => {};

/* False during server rendering, true once saved data can be read. */
function useIsClient() {
  return useSyncExternalStore(subscribeNothing, () => true, () => false);
}

/* ---------- data cleaning ---------- */

type Raw = Record<string, unknown>;
const text = (value: unknown, fallback = "") => (typeof value === "string" ? value : fallback);
const records = (data: unknown): Raw[] => {
  if (!Array.isArray(data)) throw new Error("Expected a list");
  return data.filter((item): item is Raw => !!item && typeof item === "object");
};
const num = (value: unknown, index: number) => (typeof value === "number" ? value : index + 1);

const cleanTasks = (data: unknown): Task[] =>
  records(data).map((item, i) => ({
    id: num(item.id, i), title: text(item.title, "Untitled"), category: text(item.category, "Personal"),
    time: text(item.time, "Anytime"), completed: item.completed === true, date: text(item.date),
  }));
const cleanGoals = (data: unknown): Goal[] =>
  records(data).map((item, i) => ({
    id: num(item.id, i), title: text(item.title, "Untitled"), description: text(item.description),
    category: text(item.category, "Personal"), deadline: text(item.deadline),
    progress: Math.min(100, Math.max(0, Number(item.progress) || 0)),
  }));
const cleanNotes = (data: unknown): Note[] =>
  records(data).map((item, i) => ({
    id: num(item.id, i), title: text(item.title, "Untitled"), content: text(item.content),
    updatedAt: text(item.updatedAt, new Date().toISOString()),
  }));
const cleanHabits = (data: unknown): Habit[] =>
  records(data).map((item, i) => ({
    id: num(item.id, i), name: text(item.name, "Untitled"), category: text(item.category, "Personal"),
    completedDates: Array.isArray(item.completedDates)
      ? item.completedDates.filter((date): date is string => typeof date === "string")
      : [],
  }));

const defaultPrefs: Prefs = {
  userName: "", nameConfirmed: false, userEmail: "", notificationsEnabled: true, theme: "Midnight",
  accentColor: "Blue", weekStartsOn: "Monday", workingHours: "09:00 - 17:00",
};
const cleanPrefs = (data: unknown): Prefs => {
  const item = (data && typeof data === "object" ? data : {}) as Raw;
  return {
    // Names saved by older versions were never typed in by the visitor, so ask again.
    userName: item.nameConfirmed === true ? text(item.userName) : "",
    nameConfirmed: item.nameConfirmed === true,
    userEmail: text(item.userEmail),
    notificationsEnabled: item.notificationsEnabled !== false,
    theme: text(item.theme, defaultPrefs.theme),
    accentColor: text(item.accentColor, defaultPrefs.accentColor),
    weekStartsOn: text(item.weekStartsOn, defaultPrefs.weekStartsOn),
    workingHours: text(item.workingHours, defaultPrefs.workingHours),
  };
};

/* An empty date means "today" until the sample tasks are first saved. */
const initialTasks: Task[] = [
  { id: 1, title: "Review project progress", category: "Work", time: "09:00 AM", completed: true, date: "" },
  { id: 2, title: "Complete UI design", category: "Design", time: "10:30 AM", completed: false, date: "" },
  { id: 3, title: "Read 20 pages", category: "Personal", time: "01:00 PM", completed: false, date: "" },
  { id: 4, title: "Plan tomorrow's tasks", category: "Planning", time: "05:00 PM", completed: false, date: "" },
];
const noGoals: Goal[] = [];
const noNotes: Note[] = [];
const noHabits: Habit[] = [];

const navigation: { name: Page; icon: typeof Target }[] = [
  { name: "Overview", icon: LayoutDashboard },
  { name: "My Tasks", icon: ListTodo },
  { name: "Calendar", icon: CalendarDays },
  { name: "Notes", icon: FileText },
  { name: "Habits", icon: Activity },
  { name: "Goals", icon: Target },
];

const taskCategories = ["Personal", "Work", "Design", "Planning"];
const goalCategories = ["Personal", "Learning", "Career", "Health", "Finance"];
const habitCategories = ["Personal", "Health", "Learning", "Productivity"];
const settingsTabs = ["Profile", "Appearance", "Notifications", "Productivity", "Data & Privacy", "About FLOW"];

const fadeIn = { initial: { opacity: 0, y: 15 }, animate: { opacity: 1, y: 0 } };

/* ---------- small shared pieces ---------- */

function Modal({ title, subtitle, className = "", submitLabel, canSubmit, onSubmit, onClose, children }: {
  title: string; subtitle: string; className?: string; submitLabel: string; canSubmit: boolean;
  onSubmit: () => void; onClose: () => void; children: ReactNode;
}) {
  function submit(event: FormEvent) {
    event.preventDefault();
    if (canSubmit) onSubmit();
  }
  return (
    <div className="modal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <motion.div
        className={`task-modal ${className}`}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        initial={{ opacity: 0, scale: 0.95, y: 10 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
      >
        <form onSubmit={submit}>
          <div className="modal-heading">
            <div>
              <h2>{title}</h2>
              <p>{subtitle}</p>
            </div>
            <button type="button" className="icon-button" onClick={onClose} aria-label="Close">
              <X size={19} />
            </button>
          </div>
          {children}
          <div className="modal-actions">
            <button type="button" className="cancel-button" onClick={onClose}>Cancel</button>
            <button type="submit" className="primary-button" disabled={!canSubmit}>
              <Check size={16} /> {submitLabel}
            </button>
          </div>
        </form>
      </motion.div>
    </div>
  );
}

function TaskRow({ task, showDate, onToggle, onEdit, onDelete, extra }: {
  task: Task; showDate?: boolean; extra?: string;
  onToggle: () => void; onEdit: () => void; onDelete: () => void;
}) {
  return (
    <div className={`task-row ${task.completed ? "task-done" : ""}`}>
      <button className="task-check" onClick={onToggle} aria-label={`Toggle ${task.title}`} aria-pressed={task.completed}>
        {task.completed ? <Check size={15} /> : <Circle size={19} />}
      </button>
      <div className="task-details">
        <strong>{task.title}</strong>
        <span>
          {showDate && (<><CalendarDays size={12} />{formatKey(task.date, shortDate)} · </>)}
          <Clock3 size={12} /> {task.time}{extra}
        </span>
      </div>
      <span className={`category-tag ${task.category.toLowerCase()}`}>{task.category}</span>
      <button className="task-more" onClick={onEdit} aria-label={`Edit ${task.title}`}><Pencil size={14} /></button>
      <button className="task-more task-delete" onClick={onDelete} aria-label={`Delete ${task.title}`}><X size={16} /></button>
    </div>
  );
}

/* ---------- page ---------- */

export default function Home() {
  const today = useToday();
  const [storedTasks, setStoredTasks] = useStored("flow-tasks", initialTasks, cleanTasks);
  const [goals, setGoals] = useStored("flow-goals", noGoals, cleanGoals);
  const [notes, setNotes] = useStored("flow-notes", noNotes, cleanNotes);
  const [habits, setHabits] = useStored("flow-habits", noHabits, cleanHabits);
  const [prefs, setPrefs] = useStored("flow-settings", defaultPrefs, cleanPrefs);

  const tasks = storedTasks.map((task) => (task.date ? task : { ...task, date: today })).sort(byDateTime);
  const setTasks = (update: (previous: Task[]) => Task[]) =>
    setStoredTasks((previous) =>
      update(previous.map((task) => (task.date ? task : { ...task, date: getDateKey(new Date()) })))
    );

  // Give the sample tasks a real date on the first visit.
  useEffect(() => {
    if (readRaw("flow-tasks") === null) {
      const now = getDateKey(new Date());
      writeRaw("flow-tasks", JSON.stringify(initialTasks.map((task) => ({ ...task, date: now }))));
    }
  }, []);

  const isClient = useIsClient();
  const needsName = isClient && !prefs.nameConfirmed;
  const [nameInput, setNameInput] = useState("");

  function saveName(event: FormEvent) {
    event.preventDefault();
    const userName = nameInput.trim();
    if (!userName) return;
    setPrefs((prev) => ({ ...prev, userName, nameConfirmed: true }));
    setNameInput("");
  }

  const [activeNav, setActiveNav] = useState<Page>("Overview");
  const [settingsTab, setSettingsTab] = useState("Profile");
  const [mobileMenu, setMobileMenu] = useState(false);
  const [showNotifications, setShowNotifications] = useState(false);
  const [search, setSearch] = useState("");
  const [searchOpen, setSearchOpen] = useState(false);
  const [taskFilter, setTaskFilter] = useState("All");
  const [pickedDate, setPickedDate] = useState<string | null>(null);
  const [pickedMonth, setPickedMonth] = useState<Date | null>(null);
  const [dataMessage, setDataMessage] = useState("");
  const searchRef = useRef<HTMLInputElement>(null);

  // Each form is null while its dialog is closed; id null means "new".
  const [taskForm, setTaskForm] = useState<{ id: number | null; title: string; date: string; time: string; category: string } | null>(null);
  const [goalForm, setGoalForm] = useState<{ title: string; description: string; category: string; deadline: string } | null>(null);
  const [noteForm, setNoteForm] = useState<{ id: number | null; title: string; content: string } | null>(null);
  const [habitForm, setHabitForm] = useState<{ name: string; category: string } | null>(null);

  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        searchRef.current?.focus();
        setSearchOpen(true);
      }
      if (event.key === "Escape") {
        setTaskForm(null); setGoalForm(null); setNoteForm(null); setHabitForm(null);
        setShowNotifications(false); setSearchOpen(false); setMobileMenu(false);
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const selectedDate = pickedDate ?? today;
  const calendarMonth = pickedMonth ?? new Date(fromKey(today).getFullYear(), fromKey(today).getMonth(), 1);
  const query = search.trim().toLowerCase();
  const matches = (...values: string[]) => values.join(" ").toLowerCase().includes(query);

  const name = prefs.userName.trim() || "there";
  const initial = prefs.userName.trim().charAt(0).toUpperCase() || "?";

  const completed = tasks.filter((task) => task.completed).length;
  const pending = tasks.length - completed;
  const todayTasks = tasks.filter((task) => task.date === today);
  const todayDone = todayTasks.filter((task) => task.completed).length;
  const progress = todayTasks.length ? Math.round((todayDone / todayTasks.length) * 100) : 0;
  const overdue = tasks.filter((task) => !task.completed && task.date < today);
  const selectedDayTasks = tasks.filter((task) => task.date === selectedDate);
  const habitsDone = habits.filter((habit) => habit.completedDates.includes(today)).length;

  const [workStart = "09:00", workEnd = "17:00"] = prefs.workingHours.match(/\d{2}:\d{2}/g) ?? [];
  const outsideHours = (task: Task) => {
    const time = to24(task.time);
    return time && (time < workStart || time > workEnd) ? " · outside working hours" : "";
  };

  const reminders: { id: string; text: string; page: Page }[] = [
    ...overdue.map((t) => ({ id: `o${t.id}`, text: `Overdue: ${t.title}`, page: "My Tasks" as Page })),
    ...todayTasks.filter((t) => !t.completed).map((t) => ({ id: `t${t.id}`, text: `Today: ${t.title} (${t.time})`, page: "My Tasks" as Page })),
    ...goals.filter((g) => g.progress < 100 && g.deadline && g.deadline <= addDays(today, 7))
      .map((g) => ({ id: `g${g.id}`, text: `Goal ${g.deadline < today ? "past deadline" : "due soon"}: ${g.title}`, page: "Goals" as Page })),
    ...habits.filter((h) => !h.completedDates.includes(today))
      .map((h) => ({ id: `h${h.id}`, text: `Habit not done yet: ${h.name}`, page: "Habits" as Page })),
  ];

  const results: { id: string; title: string; page: Page }[] = query
    ? [
        ...tasks.filter((t) => matches(t.title, t.category)).map((t) => ({ id: `t${t.id}`, title: t.title, page: "My Tasks" as Page })),
        ...notes.filter((n) => matches(n.title, n.content)).map((n) => ({ id: `n${n.id}`, title: n.title, page: "Notes" as Page })),
        ...goals.filter((g) => matches(g.title, g.description)).map((g) => ({ id: `g${g.id}`, title: g.title, page: "Goals" as Page })),
        ...habits.filter((h) => matches(h.name, h.category)).map((h) => ({ id: `h${h.id}`, title: h.name, page: "Habits" as Page })),
      ].slice(0, 8)
    : [];

  function goTo(page: Page, keepSearch = false) {
    setActiveNav(page);
    if (!keepSearch) setSearch("");
    setMobileMenu(false);
    setShowNotifications(false);
    setSearchOpen(false);
  }

  /* tasks */
  const newTask = (date = today) => setTaskForm({ id: null, title: "", date, time: "", category: "Personal" });
  const editTask = (task: Task) =>
    setTaskForm({ id: task.id, title: task.title, date: task.date, time: to24(task.time), category: task.category });
  const toggleTask = (id: number) =>
    setTasks((prev) => prev.map((task) => (task.id === id ? { ...task, completed: !task.completed } : task)));
  const deleteTask = (id: number) => setTasks((prev) => prev.filter((task) => task.id !== id));
  const taskActions = (task: Task) => ({
    task, onToggle: () => toggleTask(task.id), onEdit: () => editTask(task), onDelete: () => deleteTask(task.id),
  });

  function saveTask() {
    if (!taskForm) return;
    const values = {
      title: taskForm.title.trim(), date: taskForm.date, time: to12(taskForm.time), category: taskForm.category,
    };
    setTasks((prev) =>
      taskForm.id === null
        ? [...prev, { id: Date.now(), completed: false, ...values }]
        : prev.map((task) => (task.id === taskForm.id ? { ...task, ...values } : task))
    );
    setSearch("");
    setTaskForm(null);
  }

  /* goals, notes, habits */
  const newGoal = () => setGoalForm({ title: "", description: "", category: "Personal", deadline: "" });
  const newNote = () => setNoteForm({ id: null, title: "", content: "" });
  const newHabit = () => setHabitForm({ name: "", category: "Personal" });

  function saveGoal() {
    if (!goalForm) return;
    setGoals((prev) => [...prev, {
      ...goalForm, id: Date.now(), title: goalForm.title.trim(), description: goalForm.description.trim(), progress: 0,
    }]);
    setSearch("");
    setGoalForm(null);
  }

  function saveNote() {
    if (!noteForm) return;
    const values = { title: noteForm.title.trim(), content: noteForm.content, updatedAt: new Date().toISOString() };
    setNotes((prev) =>
      noteForm.id === null
        ? [{ id: Date.now(), ...values }, ...prev]
        : prev.map((note) => (note.id === noteForm.id ? { ...note, ...values } : note))
    );
    setSearch("");
    setNoteForm(null);
  }

  function saveHabit() {
    if (!habitForm) return;
    setHabits((prev) => [...prev, { id: Date.now(), name: habitForm.name.trim(), category: habitForm.category, completedDates: [] }]);
    setSearch("");
    setHabitForm(null);
  }

  const toggleHabit = (id: number) =>
    setHabits((prev) => prev.map((habit) => habit.id !== id ? habit : {
      ...habit,
      completedDates: habit.completedDates.includes(today)
        ? habit.completedDates.filter((date) => date !== today)
        : [...habit.completedDates, today],
    }));

  const confirmDelete = (label: string) => window.confirm(`Delete "${label}"? This can't be undone.`);

  /* settings */
  const setPref = <K extends keyof Prefs>(key: K, value: Prefs[K]) =>
    setPrefs((prev) => ({ ...prev, [key]: value }));

  function exportData() {
    const blob = new Blob([JSON.stringify({ tasks, goals, notes, habits, settings: prefs }, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `flow-backup-${today}.json`;
    link.click();
    URL.revokeObjectURL(url);
    setDataMessage("Backup downloaded.");
  }

  async function importData(file: File) {
    try {
      const data = JSON.parse(await file.text());
      // Validate everything before writing anything.
      const next = {
        tasks: cleanTasks(data.tasks), goals: cleanGoals(data.goals),
        notes: cleanNotes(data.notes), habits: cleanHabits(data.habits), settings: cleanPrefs(data.settings),
      };
      if (!window.confirm("Replace everything on this device with the backup?")) return;
      setStoredTasks(next.tasks); setGoals(next.goals); setNotes(next.notes);
      setHabits(next.habits); setPrefs(next.settings);
      setDataMessage("Backup restored.");
    } catch {
      setDataMessage("That file isn't a valid FLOW backup.");
    }
  }

  function clearData() {
    if (!window.confirm("Delete all tasks, goals, notes, habits and settings? This can't be undone.")) return;
    setStoredTasks([]); setGoals([]); setNotes([]); setHabits([]); setPrefs(defaultPrefs);
    setDataMessage("All data cleared.");
  }

  /* lists filtered by search */
  const searchedTasks = tasks.filter((task) => matches(task.title, task.category));
  const filteredTasks = searchedTasks.filter((task) =>
    taskFilter === "Pending" ? !task.completed : taskFilter === "Completed" ? task.completed : true
  );
  const shownTodayTasks = todayTasks.filter((task) => matches(task.title, task.category));
  const shownGoals = goals.filter((goal) => matches(goal.title, goal.description));
  const shownNotes = notes.filter((note) => matches(note.title, note.content));
  const shownHabits = habits.filter((habit) => matches(habit.name, habit.category));

  const weekStart = prefs.weekStartsOn === "Sunday" ? 0 : 1;
  const weekdays = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
  const orderedWeekdays = [...weekdays.slice(weekStart), ...weekdays.slice(0, weekStart)];
  const moveMonth = (step: number) =>
    setPickedMonth(new Date(calendarMonth.getFullYear(), calendarMonth.getMonth() + step, 1));

  return (
    <MotionConfig reducedMotion="user">
      <main className={`app-shell accent-${prefs.accentColor.toLowerCase()} ${prefs.theme === "Light" ? "light-theme" : ""}`}>
        {mobileMenu && <div className="mobile-overlay" onClick={() => setMobileMenu(false)} />}

        {/* SIDEBAR */}
        <aside inert={needsName} className={`sidebar ${mobileMenu ? "sidebar-open" : ""}`}>
          <div className="brand">
            <div className="brand-icon"><Zap size={21} fill="currentColor" /></div>
            <span>FLOW<span className="brand-dot">.</span></span>
            <button className="mobile-close" onClick={() => setMobileMenu(false)} aria-label="Close menu">
              <X size={19} />
            </button>
          </div>

          <button type="button" className="workspace" onClick={() => goTo("Overview")}>
            <div className="workspace-avatar">{initial}</div>
            <div className="workspace-info">
              <strong>Personal Space</strong>
              <span>Free workspace</span>
            </div>
          </button>

          <div className="nav-label">WORKSPACE</div>
          <nav className="navigation">
            {navigation.map(({ name: label, icon: Icon }) => (
              <button key={label} onClick={() => goTo(label)} className={`nav-item ${activeNav === label ? "active" : ""}`}>
                <Icon size={18} />
                <span>{label}</span>
                {label === "My Tasks" && <span className="nav-count">{pending}</span>}
              </button>
            ))}
          </nav>

          <div className="sidebar-bottom">
            <div className="upgrade-card">
              <div className="upgrade-icon"><Sparkles size={18} /></div>
              <strong>Make room for more.</strong>
              <p>Your productivity journey starts here.</p>
              <button onClick={() => goTo("Goals")}>Explore goals <ArrowUpRight size={14} /></button>
            </div>

            <button className={`nav-item settings-link ${activeNav === "Settings" ? "active" : ""}`} onClick={() => goTo("Settings")}>
              <Settings size={18} />
              <span>Settings</span>
            </button>

            <button className="profile" onClick={() => { setSettingsTab("Profile"); goTo("Settings"); }}>
              <div className="profile-avatar">{initial}</div>
              <div className="profile-info">
                <strong>{name}</strong>
                <span>{prefs.userEmail || "Personal account"}</span>
              </div>
            </button>
          </div>
        </aside>

        {/* MAIN AREA */}
        <section className="main-area" inert={needsName}>
          <header className="topbar">
            <div className="topbar-left">
              <button className="mobile-menu-button" onClick={() => setMobileMenu(true)} aria-label="Open menu">
                <Menu size={21} />
              </button>
              <div className="breadcrumb"><button type="button" className="breadcrumb-home" onClick={() => goTo("Overview")}>Workspace</button> <span>/</span> <strong>{activeNav}</strong></div>
            </div>

            <div className="topbar-actions">
              <div className="search-wrap" onBlur={(e) => !e.currentTarget.contains(e.relatedTarget) && setSearchOpen(false)}>
                <label className="search-box">
                  <Search size={16} />
                  <input
                    ref={searchRef}
                    aria-label="Search"
                    placeholder="Search anything..."
                    value={search}
                    onFocus={() => setSearchOpen(true)}
                    onChange={(e) => { setSearch(e.target.value); setSearchOpen(true); }}
                  />
                  <kbd>Ctrl/⌘ K</kbd>
                </label>
                {searchOpen && query && (
                  <div className="dropdown search-results">
                    {results.length === 0 && <span className="dropdown-empty">No results</span>}
                    {results.map((result) => (
                      <button key={result.id} onClick={() => { setSearch(result.title); setTaskFilter("All"); goTo(result.page, true); }}>
                        <strong>{result.title}</strong><span>{result.page}</span>
                      </button>
                    ))}
                  </div>
                )}
              </div>

              <div className="notification-wrap">
                <button className="icon-button notification-button" aria-label="Notifications" aria-expanded={showNotifications} onClick={() => setShowNotifications((open) => !open)}>
                  <Bell size={18} />
                  {prefs.notificationsEnabled && reminders.length > 0 && <span className="notification-dot" />}
                </button>
                {showNotifications && (
                  <div className="dropdown">
                    {!prefs.notificationsEnabled ? (
                      <span className="dropdown-empty">Notifications are turned off in Settings.</span>
                    ) : reminders.length === 0 ? (
                      <span className="dropdown-empty">You&apos;re all caught up.</span>
                    ) : (
                      reminders.map((item) => (
                        <button key={item.id} onClick={() => goTo(item.page)}><strong>{item.text}</strong></button>
                      ))
                    )}
                  </div>
                )}
              </div>

              <button className="top-avatar" aria-label="Profile settings" onClick={() => { setSettingsTab("Profile"); goTo("Settings"); }}>
                {initial}
              </button>
            </div>
          </header>

          <div className="dashboard-content">
            {activeNav === "Overview" && (
              <>
                <motion.div className="welcome-row" {...fadeIn}>
                  <div>
                    <div className="date-label">{formatKey(today, { weekday: "long", month: "long", day: "numeric" }).toUpperCase()}</div>
                    <h1>Good to see you, {name}<span>.</span></h1>
                    <p>Make today count. One step at a time.</p>
                  </div>
                  <button className="primary-button" onClick={() => newTask()}><Plus size={17} /> New task</button>
                </motion.div>

                <div className="stats-grid">
                  <motion.div className="stat-card" {...fadeIn}>
                    <div className="stat-top"><span>Completed today</span><div className="stat-icon blue"><CheckCircle2 size={18} /></div></div>
                    <div className="stat-value">{todayDone}<span>/{todayTasks.length}</span></div>
                    <div className="stat-foot"><span className="positive"><ArrowUpRight size={14} /> {progress}%</span> completion rate</div>
                    <div className="mini-progress"><div style={{ width: `${progress}%` }} /></div>
                  </motion.div>

                  <motion.div className="stat-card" {...fadeIn}>
                    <div className="stat-top"><span>Remaining tasks</span><div className="stat-icon purple"><Clock3 size={18} /></div></div>
                    <div className="stat-value">{pending}</div>
                    <div className="stat-foot">{overdue.length ? `${overdue.length} overdue` : "Keep moving forward"}</div>
                    <div className="stat-decoration">↗</div>
                  </motion.div>

                  <motion.div className="stat-card" {...fadeIn}>
                    <div className="stat-top"><span>Habits today</span><div className="stat-icon green"><Activity size={18} /></div></div>
                    <div className="stat-value">{habitsDone}<span>/{habits.length}</span></div>
                    <div className="stat-foot"><span className="positive">Your daily consistency</span></div>
                    <div className="mini-progress green-progress"><div style={{ width: `${habits.length ? (habitsDone / habits.length) * 100 : 0}%` }} /></div>
                  </motion.div>
                </div>

                <div className="content-grid">
                  <div className="panel tasks-panel">
                    <div className="panel-header">
                      <div><h2>Today&apos;s tasks</h2><p>Keep your momentum going.</p></div>
                      <button className="text-button" onClick={() => goTo("My Tasks")}>View all <ArrowUpRight size={15} /></button>
                    </div>
                    <div className="task-list">
                      {shownTodayTasks.length === 0 ? (
                        <div className="empty-state">
                          <CheckCircle2 size={30} />
                          <strong>No tasks found</strong>
                          <span>Add a task or try another search.</span>
                        </div>
                      ) : (
                        shownTodayTasks.map((task) => <TaskRow key={task.id} {...taskActions(task)} />)
                      )}
                    </div>
                    <button className="add-task-button" onClick={() => newTask()}><Plus size={16} /> Add another task</button>
                  </div>

                  <div className="right-column">
                    <div className="panel progress-panel">
                      <div className="panel-header">
                        <div><h2>Daily progress</h2><p>{progress === 100 ? "All done for today!" : "You're building momentum."}</p></div>
                      </div>
                      <div className="progress-circle-wrap">
                        <svg className="progress-circle" viewBox="0 0 120 120">
                          <circle cx="60" cy="60" r="49" className="circle-bg" />
                          {progress > 0 && <circle cx="60" cy="60" r="49" className="circle-value" style={{ strokeDasharray: `${progress * 3.079} 308` }} />}
                        </svg>
                        <div className="circle-text"><strong>{progress}%</strong><span>Completed</span></div>
                      </div>
                      <div className="progress-caption"><CheckCircle2 size={15} />{todayDone} of {todayTasks.length} tasks completed</div>
                    </div>

                    <div className="focus-card">
                      <div className="focus-glow" />
                      <div className="focus-icon"><Sparkles size={19} /></div>
                      <span className="focus-label">A LITTLE REMINDER</span>
                      <h3>Progress over perfection.</h3>
                      <p>Small steps every day lead to big changes.</p>
                      <div className="focus-footer">KEEP FLOWING <ArrowUpRight size={14} /></div>
                    </div>
                  </div>
                </div>
              </>
            )}

            {activeNav === "My Tasks" && (
              <motion.div className="mytasks-page" {...fadeIn}>
                <div className="mytasks-header">
                  <div>
                    <div className="date-label">YOUR WORKSPACE</div>
                    <h2>My Tasks<span>.</span></h2>
                    <p>Everything you need to get done, in one place.</p>
                  </div>
                  <button className="primary-button" onClick={() => newTask()}><Plus size={17} /> New task</button>
                </div>

                <div className="mytasks-stats">
                  <div className="mytasks-stat"><span>Total tasks</span><strong>{tasks.length}</strong></div>
                  <div className="mytasks-stat"><span>Pending</span><strong>{pending}</strong></div>
                  <div className="mytasks-stat"><span>Completed</span><strong>{completed}</strong></div>
                </div>

                <div className="panel mytasks-panel">
                  <div className="mytasks-toolbar">
                    <div className="mytasks-filters">
                      {([["All", tasks.length], ["Pending", pending], ["Completed", completed]] as const).map(([filter, count]) => (
                        <button key={filter} className={`mytasks-filter ${taskFilter === filter ? "active" : ""}`} onClick={() => setTaskFilter(filter)}>
                          {filter}<span>{count}</span>
                        </button>
                      ))}
                    </div>
                    <label className="mytasks-search">
                      <Search size={16} />
                      <input placeholder="Search tasks..." value={search} onChange={(e) => setSearch(e.target.value)} />
                    </label>
                  </div>

                  <div className="mytasks-list">
                    {filteredTasks.length === 0 ? (
                      <div className="empty-state">
                        <CheckCircle2 size={30} />
                        <strong>No tasks found</strong>
                        <span>Try another filter or create a new task.</span>
                      </div>
                    ) : (
                      filteredTasks.map((task) => <TaskRow key={task.id} showDate {...taskActions(task)} />)
                    )}
                  </div>
                </div>
              </motion.div>
            )}

            {activeNav === "Calendar" && (
              <motion.div className="calendar-layout" {...fadeIn}>
                <section className="panel calendar-panel compact-calendar">
                  <div className="calendar-heading">
                    <div>
                      <div className="date-label">PLAN YOUR DAYS</div>
                      <h2>Calendar</h2>
                      <p>Your schedule, at a glance.</p>
                    </div>
                    <div className="calendar-navigation">
                      <button type="button" aria-label="Previous month" onClick={() => moveMonth(-1)}>‹</button>
                      <strong>{calendarMonth.toLocaleDateString("en-US", { month: "long", year: "numeric" })}</strong>
                      <button type="button" aria-label="Next month" onClick={() => moveMonth(1)}>›</button>
                    </div>
                  </div>
                  <button className="text-button" onClick={() => { setPickedDate(null); setPickedMonth(null); }}>Jump to today</button>

                  <div className="calendar-weekdays">
                    {orderedWeekdays.map((day) => <span key={day}>{day}</span>)}
                  </div>

                  <div className="calendar-grid compact-calendar-grid">
                    {Array.from({ length: 42 }, (_, index) => {
                      const offset = (calendarMonth.getDay() - weekStart + 7) % 7;
                      const date = new Date(calendarMonth.getFullYear(), calendarMonth.getMonth(), index - offset + 1);
                      const key = getDateKey(date);
                      const dayTasks = tasks.filter((task) => task.date === key);
                      const otherMonth = date.getMonth() !== calendarMonth.getMonth();
                      return (
                        <button
                          type="button"
                          key={key}
                          aria-label={`${formatKey(key, { month: "long", day: "numeric", year: "numeric" })}${dayTasks.length ? `, ${dayTasks.length} tasks` : ""}`}
                          aria-pressed={selectedDate === key}
                          className={`calendar-day compact-calendar-day ${otherMonth ? "other-month" : ""} ${selectedDate === key ? "selected-day" : ""} ${key === today ? "today-day" : ""}`}
                          onClick={() => {
                            setPickedDate(key);
                            if (otherMonth) setPickedMonth(new Date(date.getFullYear(), date.getMonth(), 1));
                          }}
                        >
                          <span>{date.getDate()}</span>
                          {dayTasks.length > 0 && (
                            <div className="calendar-dots">
                              {dayTasks.slice(0, 3).map((task) => <span key={task.id} className={task.completed ? "done-dot" : ""} />)}
                            </div>
                          )}
                        </button>
                      );
                    })}
                  </div>

                  <div className="calendar-legend">
                    <span><i className="legend-dot legend-blue" /> Has tasks</span>
                    <span><i className="legend-dot legend-green" /> Completed</span>
                    <span><i className="legend-ring" /> Today</span>
                  </div>
                </section>

                <aside className="panel calendar-agenda">
                  <div className="agenda-topline">
                    <span>YOUR AGENDA</span>
                    <span className="agenda-date-chip">{selectedDayTasks.length} {selectedDayTasks.length === 1 ? "TASK" : "TASKS"}</span>
                  </div>
                  <div className="agenda-date">
                    <strong>{formatKey(selectedDate, { day: "2-digit" })}</strong>
                    <div>
                      <h3>{formatKey(selectedDate, { weekday: "long" })}</h3>
                      <p>{formatKey(selectedDate, { month: "long", year: "numeric" })}</p>
                    </div>
                  </div>
                  <p className="working-hours">Working hours: {workStart} – {workEnd}</p>
                  <button className="primary-button agenda-add-button" onClick={() => newTask(selectedDate)}><Plus size={16} /> Add task</button>
                  <div className="agenda-task-list">
                    {selectedDayTasks.length === 0 ? (
                      <div className="agenda-empty">
                        <CalendarDays size={27} />
                        <strong>Nothing planned</strong>
                        <span>This day is free. Add a task when you&apos;re ready.</span>
                      </div>
                    ) : (
                      selectedDayTasks.map((task) => <TaskRow key={task.id} extra={outsideHours(task)} {...taskActions(task)} />)
                    )}
                  </div>
                  <div className="agenda-footer">
                    <span>{selectedDayTasks.filter((task) => task.completed).length} completed</span>
                    <span>{selectedDayTasks.filter((task) => !task.completed).length} remaining</span>
                  </div>
                </aside>
              </motion.div>
            )}

            {activeNav === "Goals" && (
              <motion.div className="goals-page" {...fadeIn}>
                <div className="goals-header">
                  <div>
                    <div className="date-label">YOUR BIGGER PICTURE</div>
                    <h2>Goals<span>.</span></h2>
                    <p>Turn your ambitions into achievable milestones.</p>
                  </div>
                  <button className="primary-button" onClick={newGoal}><Plus size={17} /> New goal</button>
                </div>

                <div className="goals-stats">
                  <div className="goal-stat"><span>Total goals</span><strong>{goals.length}</strong></div>
                  <div className="goal-stat"><span>In progress</span><strong>{goals.filter((g) => g.progress < 100).length}</strong></div>
                  <div className="goal-stat"><span>Completed</span><strong>{goals.filter((g) => g.progress === 100).length}</strong></div>
                </div>

                <div className="goals-grid">
                  {shownGoals.length === 0 ? (
                    <div className="panel goals-empty">
                      <Target size={38} />
                      <h3>{goals.length ? "No matching goals" : "No goals yet"}</h3>
                      <p>Start with one goal. Your next achievement begins here.</p>
                      <button className="primary-button" onClick={newGoal}><Plus size={16} /> Create a goal</button>
                    </div>
                  ) : (
                    shownGoals.map((goal) => (
                      <div className="panel goal-card" key={goal.id}>
                        <div className="goal-card-top">
                          <span className="goal-category">{goal.category}</span>
                          <button className="goal-delete" aria-label={`Delete ${goal.title}`} onClick={() => confirmDelete(goal.title) && setGoals((prev) => prev.filter((g) => g.id !== goal.id))}>
                            <X size={17} />
                          </button>
                        </div>
                        <h3>{goal.title}</h3>
                        <p className="goal-description">{goal.description || "Keep moving towards your goal."}</p>
                        {goal.deadline && (
                          <div className="goal-deadline"><CalendarDays size={14} /> Deadline: {formatKey(goal.deadline, shortDate)}</div>
                        )}
                        <div className="goal-progress-heading"><span>Progress</span><strong>{goal.progress}%</strong></div>
                        <div className="goal-progress-track"><div style={{ width: `${goal.progress}%` }} /></div>
                        <input
                          className="goal-slider"
                          type="range"
                          min="0"
                          max="100"
                          step="5"
                          value={goal.progress}
                          aria-label={`Progress for ${goal.title}`}
                          onChange={(e) => {
                            const value = Number(e.target.value);
                            setGoals((prev) => prev.map((g) => (g.id === goal.id ? { ...g, progress: value } : g)));
                          }}
                        />
                        <div className="goal-card-footer">
                          <span>{goal.progress === 100 ? "Goal completed" : goal.deadline && goal.deadline < today ? "Past deadline" : "Keep making progress"}</span>
                          {goal.progress === 100 && <CheckCircle2 size={17} />}
                        </div>
                      </div>
                    ))
                  )}
                </div>
              </motion.div>
            )}

            {activeNav === "Habits" && (
              <motion.div className="habits-page" {...fadeIn}>
                <div className="habits-header">
                  <div><h1>Daily Habits</h1><p>Small actions. Big changes.</p></div>
                  <button className="primary-button" onClick={newHabit}><Plus size={17} /> New habit</button>
                </div>

                <div className="habits-summary panel">
                  <div><Target size={22} /><span>Today&apos;s progress</span></div>
                  <strong>{habitsDone} / {habits.length} completed</strong>
                </div>

                <div className="habits-list">
                  {shownHabits.length === 0 ? (
                    <div className="panel habits-empty">
                      <Target size={38} />
                      <h3>{habits.length ? "No matching habits" : "No habits yet"}</h3>
                      <p>Create a habit and start building consistency.</p>
                      <button className="primary-button" onClick={newHabit}><Plus size={16} /> Create a habit</button>
                    </div>
                  ) : (
                    shownHabits.map((habit) => {
                      const done = habit.completedDates.includes(today);
                      return (
                        <div className="panel habit-card" key={habit.id}>
                          <button className="habit-check" onClick={() => toggleHabit(habit.id)} aria-label={`Toggle ${habit.name}`} aria-pressed={done}>
                            {done ? <CheckCircle2 size={24} /> : <Circle size={24} />}
                          </button>
                          <div className="habit-info">
                            <h3 className={done ? "habit-completed" : ""}>{habit.name}</h3>
                            <span>{habit.category} · {habit.completedDates.length} days done</span>
                          </div>
                          <div className="habit-streak">
                            <strong>{getStreak(habit.completedDates, today)}</strong>
                            <span>Day streak</span>
                          </div>
                          <button className="icon-button" title="Delete habit" aria-label={`Delete ${habit.name}`} onClick={() => confirmDelete(habit.name) && setHabits((prev) => prev.filter((h) => h.id !== habit.id))}>
                            <X size={17} />
                          </button>
                        </div>
                      );
                    })
                  )}
                </div>
              </motion.div>
            )}

            {activeNav === "Notes" && (
              <motion.div className="notes-page" {...fadeIn}>
                <div className="notes-header">
                  <div>
                    <div className="date-label">YOUR PERSONAL SPACE</div>
                    <h2>My Notes<span>.</span></h2>
                    <p>Capture thoughts, ideas and everything in between.</p>
                  </div>
                  <button className="primary-button" onClick={newNote}><Plus size={17} /> New note</button>
                </div>

                <div className="notes-summary"><div><FileText size={19} /><span>{notes.length} {notes.length === 1 ? "note" : "notes"} saved</span></div></div>

                <div className="notes-grid">
                  {shownNotes.length === 0 ? (
                    <div className="panel notes-empty">
                      <FileText size={38} />
                      <h3>{notes.length ? "No matching notes" : "Your space is empty"}</h3>
                      <p>Start writing down your ideas.</p>
                      <button className="primary-button" onClick={newNote}><Plus size={16} /> Create a note</button>
                    </div>
                  ) : (
                    shownNotes.map((note) => {
                      const open = () => setNoteForm({ id: note.id, title: note.title, content: note.content });
                      return (
                        <div className="panel note-card" key={note.id}>
                          <div className="note-card-top">
                            <span>{new Date(note.updatedAt).toLocaleDateString("en-US", shortDate)}</span>
                            <div>
                              <button className="goal-delete" onClick={open} aria-label={`Edit ${note.title}`}><Pencil size={16} /></button>
                              <button className="goal-delete" aria-label={`Delete ${note.title}`} onClick={() => confirmDelete(note.title) && setNotes((prev) => prev.filter((n) => n.id !== note.id))}>
                                <X size={16} />
                              </button>
                            </div>
                          </div>
                          <h3>{note.title}</h3>
                          <p className="note-content">{note.content || "No additional content."}</p>
                          <button className="note-edit-button" onClick={open}>Open note <ArrowUpRight size={14} /></button>
                        </div>
                      );
                    })
                  )}
                </div>
              </motion.div>
            )}

            {activeNav === "Settings" && (
              <motion.div className="settings-page" {...fadeIn}>
                <div className="settings-header"><h1>Settings</h1><p>Customize your FLOW experience.</p></div>
                <div className="settings-layout">
                  <div className="panel settings-sidebar">
                    {settingsTabs.map((tab) => (
                      <button key={tab} className={`settings-nav-item ${settingsTab === tab ? "active" : ""}`} onClick={() => { setSettingsTab(tab); setDataMessage(""); }}>
                        {tab}
                      </button>
                    ))}
                  </div>

                  <div className="panel settings-content">
                    <h2>{settingsTab}</h2>

                    {settingsTab === "Profile" && (
                      <>
                        <label htmlFor="user-name">Your name</label>
                        <input id="user-name" className="modal-input" value={prefs.userName} maxLength={40} onChange={(e) => setPref("userName", e.target.value)} />
                        <label htmlFor="user-email">Email address</label>
                        <input id="user-email" type="email" className="modal-input" placeholder="Enter your email" value={prefs.userEmail} onChange={(e) => setPref("userEmail", e.target.value)} />
                        <p>Changes save automatically.</p>
                      </>
                    )}

                    {settingsTab === "Appearance" && (
                      <>
                        <label htmlFor="theme">Theme</label>
                        <select id="theme" className="modal-input" value={prefs.theme} onChange={(e) => setPref("theme", e.target.value)}>
                          <option>Midnight</option>
                          <option>Light</option>
                        </select>
                        <label htmlFor="accent">Accent color</label>
                        <select id="accent" className="modal-input" value={prefs.accentColor} onChange={(e) => setPref("accentColor", e.target.value)}>
                          <option>Blue</option>
                          <option>Purple</option>
                          <option>Green</option>
                        </select>
                      </>
                    )}

                    {settingsTab === "Notifications" && (
                      <>
                        <label className="settings-toggle">
                          <input type="checkbox" checked={prefs.notificationsEnabled} onChange={(e) => setPref("notificationsEnabled", e.target.checked)} />
                          Enable notifications
                        </label>
                        <p>Reminders appear under the bell icon inside FLOW.</p>
                      </>
                    )}

                    {settingsTab === "Productivity" && (
                      <>
                        <label htmlFor="week-start">Week starts on</label>
                        <select id="week-start" className="modal-input" value={prefs.weekStartsOn} onChange={(e) => setPref("weekStartsOn", e.target.value)}>
                          <option>Monday</option>
                          <option>Sunday</option>
                        </select>
                        <label htmlFor="work-start">Work starts</label>
                        <input id="work-start" type="time" className="modal-input" value={workStart} onChange={(e) => e.target.value && setPref("workingHours", `${e.target.value} - ${workEnd}`)} />
                        <label htmlFor="work-end">Work ends</label>
                        <input id="work-end" type="time" className="modal-input" value={workEnd} onChange={(e) => e.target.value && setPref("workingHours", `${workStart} - ${e.target.value}`)} />
                      </>
                    )}

                    {settingsTab === "Data & Privacy" && (
                      <>
                        <p>Your data is stored only in this browser. Nothing is sent to a server.</p>
                        <div className="data-actions">
                          <button className="primary-button" onClick={exportData}><Download size={15} /> Export backup</button>
                          <label className="cancel-button file-button">
                            <Upload size={15} /> Import backup
                            <input
                              type="file"
                              accept="application/json,.json"
                              className="visually-hidden"
                              onChange={(e) => {
                                const file = e.target.files?.[0];
                                if (file) void importData(file);
                                e.target.value = "";
                              }}
                            />
                          </label>
                          <button className="cancel-button danger-button" onClick={clearData}><Trash2 size={15} /> Clear all data</button>
                        </div>
                        <p role="status">{dataMessage}</p>
                      </>
                    )}

                    {settingsTab === "About FLOW" && (
                      <>
                        <h3>FLOW</h3>
                        <p>Your personal productivity workspace.</p>
                        <p>Version 1.0.0</p>
                        <p>Made with care.</p>
                      </>
                    )}
                  </div>
                </div>
              </motion.div>
            )}

            <footer className="footer">
              <span>© {today.slice(0, 4)} FLOW. Made for better days.</span>
              <span><span className="online-dot" /> Saved on this device</span>
            </footer>
          </div>
        </section>

        {/* BOTTOM TABS (phones only) */}
        <nav className="tabbar" aria-label="Pages" inert={needsName}>
          {navigation.map(({ name: label, icon: Icon }) => (
            <button key={label} className={activeNav === label ? "active" : ""} aria-current={activeNav === label ? "page" : undefined}
              onClick={() => { goTo(label); window.scrollTo(0, 0); }}>
              <Icon size={20} />
              <span>{label.replace("My ", "")}</span>
            </button>
          ))}
        </nav>

        {needsName && (
          <div className="modal-backdrop">
            <motion.div className="task-modal" role="dialog" aria-modal="true" aria-labelledby="welcome-title" {...fadeIn}>
              <form onSubmit={saveName}>
                <div className="modal-heading">
                  <div>
                    <h2 id="welcome-title">Welcome to FLOW</h2>
                    <p>What should we call you?</p>
                  </div>
                </div>
                <label htmlFor="welcome-name">Your name</label>
                <input id="welcome-name" className="modal-input" placeholder="Enter your name" autoComplete="given-name" maxLength={40} autoFocus value={nameInput} onChange={(e) => setNameInput(e.target.value)} />
                <div className="modal-actions">
                  <button type="submit" className="primary-button" disabled={!nameInput.trim()}>
                    Get started <ArrowUpRight size={15} />
                  </button>
                </div>
              </form>
            </motion.div>
          </div>
        )}

        {taskForm && (
          <Modal
            title={taskForm.id === null ? "Create a task" : "Edit task"}
            subtitle="Make it happen, one step at a time."
            submitLabel={taskForm.id === null ? "Create task" : "Save changes"}
            canSubmit={!!taskForm.title.trim() && !!taskForm.date}
            onSubmit={saveTask}
            onClose={() => setTaskForm(null)}
          >
            <label htmlFor="task-title">Task name</label>
            <input id="task-title" className="modal-input" placeholder="What do you need to do?" autoFocus value={taskForm.title} onChange={(e) => setTaskForm({ ...taskForm, title: e.target.value })} />
            <label htmlFor="task-date">Date</label>
            <input id="task-date" type="date" className="modal-input" value={taskForm.date} onChange={(e) => setTaskForm({ ...taskForm, date: e.target.value })} />
            <label htmlFor="task-time">Time (optional)</label>
            <input id="task-time" type="time" className="modal-input" value={taskForm.time} onChange={(e) => setTaskForm({ ...taskForm, time: e.target.value })} />
            <label htmlFor="task-category">Category</label>
            <select id="task-category" className="modal-input" value={taskForm.category} onChange={(e) => setTaskForm({ ...taskForm, category: e.target.value })}>
              {taskCategories.map((item) => <option key={item}>{item}</option>)}
            </select>
          </Modal>
        )}

        {goalForm && (
          <Modal title="Create a goal" subtitle="Big things start with small steps." className="goal-modal" submitLabel="Create goal"
            canSubmit={!!goalForm.title.trim() && !!goalForm.deadline} onSubmit={saveGoal} onClose={() => setGoalForm(null)}>
            <label htmlFor="goal-title">Goal name</label>
            <input id="goal-title" className="modal-input" placeholder="e.g. Learn Flutter" autoFocus value={goalForm.title} onChange={(e) => setGoalForm({ ...goalForm, title: e.target.value })} />
            <label htmlFor="goal-description">Description</label>
            <textarea id="goal-description" className="modal-input goal-textarea" placeholder="What do you want to achieve?" rows={3} value={goalForm.description} onChange={(e) => setGoalForm({ ...goalForm, description: e.target.value })} />
            <label htmlFor="goal-category">Category</label>
            <select id="goal-category" className="modal-input" value={goalForm.category} onChange={(e) => setGoalForm({ ...goalForm, category: e.target.value })}>
              {goalCategories.map((item) => <option key={item}>{item}</option>)}
            </select>
            <label htmlFor="goal-deadline">Target date (required)</label>
            <input id="goal-deadline" type="date" className="modal-input" value={goalForm.deadline} onChange={(e) => setGoalForm({ ...goalForm, deadline: e.target.value })} />
          </Modal>
        )}

        {noteForm && (
          <Modal title={noteForm.id === null ? "Create a note" : "Edit note"} subtitle="Get that thought out of your head." className="note-modal"
            submitLabel={noteForm.id === null ? "Save note" : "Save changes"} canSubmit={!!noteForm.title.trim()} onSubmit={saveNote} onClose={() => setNoteForm(null)}>
            <label htmlFor="note-title">Title</label>
            <input id="note-title" className="modal-input" placeholder="Give your note a title" autoFocus value={noteForm.title} onChange={(e) => setNoteForm({ ...noteForm, title: e.target.value })} />
            <label htmlFor="note-content">Your note</label>
            <textarea id="note-content" className="modal-input note-textarea" placeholder="Start writing..." rows={8} value={noteForm.content} onChange={(e) => setNoteForm({ ...noteForm, content: e.target.value })} />
          </Modal>
        )}

        {habitForm && (
          <Modal title="Create a habit" subtitle="Build a routine, one day at a time." submitLabel="Create habit"
            canSubmit={!!habitForm.name.trim()} onSubmit={saveHabit} onClose={() => setHabitForm(null)}>
            <label htmlFor="habit-name">Habit name</label>
            <input id="habit-name" className="modal-input" placeholder="e.g. Read 10 pages" autoFocus value={habitForm.name} onChange={(e) => setHabitForm({ ...habitForm, name: e.target.value })} />
            <label htmlFor="habit-category">Category</label>
            <select id="habit-category" className="modal-input" value={habitForm.category} onChange={(e) => setHabitForm({ ...habitForm, category: e.target.value })}>
              {habitCategories.map((item) => <option key={item}>{item}</option>)}
            </select>
          </Modal>
        )}
      </main>
    </MotionConfig>
  );
}
