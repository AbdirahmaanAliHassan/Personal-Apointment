"use client";

import {
  Activity,
  ArrowDownToLine,
  ArrowLeft,
  ArrowRight,
  Bell,
  CalendarDays,
  Camera,
  Check,
  CheckCircle2,
  ChevronDown,
  Clock3,
  Download,
  FileUp,
  LayoutDashboard,
  MapPin,
  Menu,
  Moon,
  MoreHorizontal,
  Plus,
  Phone,
  Search,
  Settings,
  StickyNote,
  Sun,
  Trash2,
  Upload,
  UserRound,
  X,
} from "lucide-react";
import {
  type ChangeEvent,
  type FormEvent,
  useCallback,
  useEffect,
  useMemo,
  useState,
} from "react";

type AppointmentStatus = "scheduled" | "completed" | "cancelled";
type ReminderOption = { value: number; label: string };
type Appointment = {
  id: string;
  title: string;
  person: string;
  phoneNumber: string;
  description: string;
  date: string;
  time: string;
  location: string;
  notes: string;
  status: AppointmentStatus;
  reminders: number[];
};
type Preferences = { notificationsEnabled: boolean; defaultReminder: number };
type Profile = {
  fullName: string;
  email: string;
  phoneNumber: string;
  description: string;
};
type QuickNote = {
  id: string;
  date: string;
  name: string;
  phoneNumber: string;
  senderName: string;
  amountSent: string;
  description: string;
  createdAt: string;
  updatedAt: string;
};
type QuickNoteForm = Omit<QuickNote, "id" | "createdAt" | "updatedAt">;
type Page = "Dashboard" | "Appointments" | "Calendar" | "Quick Notes" | "My Profile" | "Settings";
type CalendarView = "Month" | "Week" | "Day";

const STORAGE_KEY = "daylight-appointments-v1";
const PREFERENCES_KEY = "daylight-preferences-v1";
const DELIVERED_KEY = "daylight-delivered-reminders-v1";
const QUICK_NOTES_KEY = "daylight-quick-notes-v1";
const PROFILE_KEY = "daylight-profile-v1";
const REMINDERS: ReminderOption[] = [
  { value: 1440, label: "1 day before" },
  { value: 180, label: "3 hours before" },
  { value: 60, label: "1 hour before" },
  { value: 30, label: "30 minutes before" },
  { value: 15, label: "15 minutes before" },
  { value: 0, label: "At appointment time" },
];
const EMPTY_FORM = {
  title: "",
  person: "",
  phoneNumber: "",
  description: "",
  date: "",
  time: "",
  location: "",
  notes: "",
  status: "scheduled" as AppointmentStatus,
  reminders: [] as number[],
};
const EMPTY_QUICK_NOTE: QuickNoteForm = {
  date: "",
  name: "",
  phoneNumber: "",
  senderName: "",
  amountSent: "",
  description: "",
};
const EMPTY_PROFILE: Profile = {
  fullName: "",
  email: "",
  phoneNumber: "",
  description: "",
};

function openProfileDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open("daylight-profile", 1);
    request.onupgradeneeded = () => {
      const database = request.result;
      if (!database.objectStoreNames.contains("images")) {
        database.createObjectStore("images");
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

async function getProfileImage(): Promise<Blob | null> {
  const database = await openProfileDatabase();
  return new Promise((resolve, reject) => {
    const transaction = database.transaction("images", "readonly");
    const request = transaction.objectStore("images").get("profile-picture");
    request.onsuccess = () => resolve((request.result as Blob | undefined) ?? null);
    request.onerror = () => reject(request.error);
  });
}

async function saveProfileImage(blob: Blob | null): Promise<void> {
  const database = await openProfileDatabase();
  return new Promise((resolve, reject) => {
    const transaction = database.transaction("images", "readwrite");
    const store = transaction.objectStore("images");
    if (blob) store.put(blob, "profile-picture");
    else store.delete("profile-picture");
    transaction.oncomplete = () => resolve();
    transaction.onerror = () => reject(transaction.error);
  });
}

async function compressProfileImage(file: File): Promise<Blob> {
  if (!["image/jpeg", "image/png", "image/webp"].includes(file.type)) {
    throw new Error("Choose a JPG, PNG, or WebP image.");
  }
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, 512 / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(bitmap.width * scale));
  canvas.height = Math.max(1, Math.round(bitmap.height * scale));
  const context = canvas.getContext("2d");
  if (!context) throw new Error("The image could not be processed.");
  context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => blob ? resolve(blob) : reject(new Error("The image could not be compressed.")),
      "image/jpeg",
      0.82,
    );
  });
}

function localDateString(date: Date) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function dateTimeOf(appointment: Appointment) {
  return new Date(`${appointment.date}T${appointment.time}:00`);
}

function addDays(date: Date, amount: number) {
  const result = new Date(date);
  result.setDate(result.getDate() + amount);
  return result;
}

function formatDate(date: Date, options: Intl.DateTimeFormatOptions = {}) {
  return new Intl.DateTimeFormat("en-US", options).format(date);
}

function createId() {
  return globalThis.crypto?.randomUUID?.() ??
    `appt-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
}

function isAppointment(value: unknown): value is Appointment {
  if (!value || typeof value !== "object") return false;
  const item = value as Partial<Appointment>;
  const hasDateTime =
    typeof item.date === "string" &&
    /^\d{4}-\d{2}-\d{2}$/.test(item.date) &&
    typeof item.time === "string" &&
    /^\d{2}:\d{2}$/.test(item.time);
  const dateTime = hasDateTime ? new Date(`${item.date}T${item.time}:00`) : null;
  return (
    typeof item.id === "string" &&
    typeof item.title === "string" &&
    hasDateTime &&
    dateTime !== null &&
    Number.isFinite(dateTime.getTime()) &&
    localDateString(dateTime) === item.date &&
    `${String(dateTime.getHours()).padStart(2, "0")}:${String(dateTime.getMinutes()).padStart(2, "0")}` === item.time &&
    ["scheduled", "completed", "cancelled"].includes(item.status ?? "") &&
    Array.isArray(item.reminders) &&
    item.reminders.every(
      (reminder) => typeof reminder === "number" && REMINDERS.some((option) => option.value === reminder),
    ) &&
    ["person", "description", "location", "notes"].every(
      (key) => typeof item[key as keyof Appointment] === "string",
    ) &&
    (item.phoneNumber === undefined || typeof item.phoneNumber === "string")
  );
}

function isQuickNote(value: unknown): value is QuickNote {
  if (!value || typeof value !== "object") return false;
  const item = value as Partial<QuickNote>;
  return (
    typeof item.id === "string" &&
    ["name", "phoneNumber", "senderName", "amountSent", "description", "createdAt", "updatedAt"].every(
      (key) => typeof item[key as keyof QuickNote] === "string",
    ) &&
    (item.date === undefined || typeof item.date === "string")
  );
}

function greeting(date: Date) {
  const hour = date.getHours();
  if (hour < 12) return "Good morning";
  if (hour < 18) return "Good afternoon";
  return "Good evening";
}

export default function AppointmentManager() {
  const [appointments, setAppointments] = useState<Appointment[]>([]);
  const [preferences, setPreferences] = useState<Preferences>({
    notificationsEnabled: false,
    defaultReminder: 30,
  });
  const [delivered, setDelivered] = useState<Record<string, string>>({});
  const [page, setPage] = useState<Page>("Dashboard");
  const [calendarView, setCalendarView] = useState<CalendarView>("Month");
  const [calendarDate, setCalendarDate] = useState(() => new Date(0));
  const [selectedDate, setSelectedDate] = useState("1970-01-01");
  const [search, setSearch] = useState("");
  const [quickNoteSearch, setQuickNoteSearch] = useState("");
  const [quickNotes, setQuickNotes] = useState<QuickNote[]>([]);
  const [quickNoteForm, setQuickNoteForm] = useState<QuickNoteForm>(EMPTY_QUICK_NOTE);
  const [editingQuickNote, setEditingQuickNote] = useState<QuickNote | null>(null);
  const [profile, setProfile] = useState<Profile>(EMPTY_PROFILE);
  const [profileDraft, setProfileDraft] = useState<Profile>(EMPTY_PROFILE);
  const [profileEditing, setProfileEditing] = useState(false);
  const [profileImageBlob, setProfileImageBlob] = useState<Blob | null>(null);
  const [profileImageUrl, setProfileImageUrl] = useState("");
  const [pendingProfileImage, setPendingProfileImage] = useState<Blob | null>(null);
  const [statusFilter, setStatusFilter] = useState("all");
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<Appointment | null>(null);
  const [form, setForm] = useState(EMPTY_FORM);
  const [notificationPermission, setNotificationPermission] = useState("unsupported");
  const [darkMode, setDarkMode] = useState(false);
  const [notice, setNotice] = useState("");
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [hydrated, setHydrated] = useState(false);
  const [now, setNow] = useState(0);

  useEffect(() => {
    const initialize = () => {
      try {
        const currentDate = new Date();
        setCalendarDate(currentDate);
        setSelectedDate(localDateString(currentDate));
        const savedAppointments = localStorage.getItem(STORAGE_KEY);
        if (savedAppointments) {
          const parsed: unknown = JSON.parse(savedAppointments);
          if (Array.isArray(parsed)) {
            setAppointments(
              parsed
                .filter(isAppointment)
                .map((appointment) => ({
                  ...appointment,
                  phoneNumber: appointment.phoneNumber ?? "",
                })),
            );
          }
        }
        const savedPreferences = localStorage.getItem(PREFERENCES_KEY);
        if (savedPreferences) {
          const parsed: unknown = JSON.parse(savedPreferences);
          if (
            parsed &&
            typeof parsed === "object" &&
            typeof (parsed as Preferences).notificationsEnabled === "boolean" &&
            REMINDERS.some((option) => option.value === (parsed as Preferences).defaultReminder)
          ) {
            setPreferences(parsed as Preferences);
          }
        }
        const savedDelivery = localStorage.getItem(DELIVERED_KEY);
        if (savedDelivery) {
          const parsed: unknown = JSON.parse(savedDelivery);
          if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
            setDelivered(parsed as Record<string, string>);
          }
        }
        const savedQuickNotes = localStorage.getItem(QUICK_NOTES_KEY);
        if (savedQuickNotes) {
          const parsed: unknown = JSON.parse(savedQuickNotes);
          if (Array.isArray(parsed)) {
            setQuickNotes(
              parsed
                .filter(isQuickNote)
                .map((note) => ({ ...note, date: note.date ?? "" })),
            );
          }
        }
        const savedProfile = localStorage.getItem(PROFILE_KEY);
        if (savedProfile) {
          const parsed: unknown = JSON.parse(savedProfile);
          if (parsed && typeof parsed === "object") {
            const value = parsed as Partial<Profile>;
            const loadedProfile = {
              fullName: typeof value.fullName === "string" ? value.fullName : "",
              email: typeof value.email === "string" ? value.email : "",
              phoneNumber: typeof value.phoneNumber === "string" ? value.phoneNumber : "",
              description: typeof value.description === "string" ? value.description : "",
            };
            setProfile(loadedProfile);
            setProfileDraft(loadedProfile);
          }
        }
        void getProfileImage()
          .then((blob) => {
            if (blob) {
              setProfileImageBlob(blob);
              setProfileImageUrl(URL.createObjectURL(blob));
            }
          })
          .catch((error) => console.error("Could not load the profile picture.", error));
        if ("Notification" in window) setNotificationPermission(Notification.permission);
        setDarkMode(localStorage.getItem("daylight-dark-mode") === "true");
      } catch (error) {
        console.error("Could not load saved appointment data.", error);
        setNotice("Some saved data could not be loaded.");
      }
      setHydrated(true);
    };
    const timer = window.setTimeout(initialize, 0);
    return () => window.clearTimeout(timer);
  }, []);

  useEffect(() => {
    if (!hydrated) return;
    localStorage.setItem(STORAGE_KEY, JSON.stringify(appointments));
  }, [appointments, hydrated]);

  useEffect(() => {
    if (!hydrated) return;
    localStorage.setItem(PREFERENCES_KEY, JSON.stringify(preferences));
  }, [preferences, hydrated]);

  useEffect(() => {
    if (!hydrated) return;
    localStorage.setItem(DELIVERED_KEY, JSON.stringify(delivered));
  }, [delivered, hydrated]);

  useEffect(() => {
    if (!hydrated) return;
    localStorage.setItem(QUICK_NOTES_KEY, JSON.stringify(quickNotes));
  }, [quickNotes, hydrated]);

  useEffect(() => {
    if (!hydrated) return;
    document.documentElement.dataset.theme = darkMode ? "dark" : "light";
    localStorage.setItem("daylight-dark-mode", String(darkMode));
  }, [darkMode, hydrated]);

  useEffect(() => {
    if (!notice) return;
    const timer = window.setTimeout(() => setNotice(""), 3600);
    return () => window.clearTimeout(timer);
  }, [notice]);

  const checkReminders = useCallback(() => {
    if (!preferences.notificationsEnabled || notificationPermission !== "granted") return;
    const now = Date.now();
    const due: { appointment: Appointment; reminder: number; target: number }[] = [];
    for (const appointment of appointments) {
      if (appointment.status !== "scheduled") continue;
      const appointmentTime = dateTimeOf(appointment).getTime();
      if (!Number.isFinite(appointmentTime)) continue;
      for (const reminder of appointment.reminders) {
        const key = `${appointment.id}:${reminder}`;
        const target = appointmentTime - reminder * 60_000;
        const isAppointmentTime = reminder === 0;
        const isDue =
          isAppointmentTime
            ? now >= appointmentTime && now - appointmentTime < 60_000
            : now < appointmentTime && target <= now;
        if (!delivered[key] && isDue) due.push({ appointment, reminder, target });
      }
    }
    if (!due.length) return;
    due.sort((a, b) => a.target - b.target);
    const nextDelivery: Record<string, string> = { ...delivered };
    for (const { appointment, reminder } of due) {
      const key = `${appointment.id}:${reminder}`;
      const eventTime = dateTimeOf(appointment);
      const detail = [
        formatDate(eventTime, { weekday: "short", hour: "numeric", minute: "2-digit" }),
        appointment.person ? `with ${appointment.person}` : "",
        appointment.location,
      ]
        .filter(Boolean)
        .join(" · ");
      try {
        new Notification(appointment.title, {
          body: detail,
          tag: key,
          icon: "/favicon.ico",
        });
        nextDelivery[key] = new Date().toISOString();
      } catch (error) {
        console.error("Could not display a browser notification.", error);
      }
    }
    setDelivered(nextDelivery);
  }, [appointments, delivered, notificationPermission, preferences.notificationsEnabled]);

  useEffect(() => {
    const runChecks = () => {
      setNow(Date.now());
      checkReminders();
    };
    const initialTimer = window.setTimeout(runChecks, 0);
    const interval = window.setInterval(runChecks, 15_000);
    return () => {
      window.clearTimeout(initialTimer);
      window.clearInterval(interval);
    };
  }, [checkReminders]);

  const sortedAppointments = useMemo(
    () =>
      [...appointments].sort(
        (a, b) => dateTimeOf(a).getTime() - dateTimeOf(b).getTime(),
      ),
    [appointments],
  );
  const today = now > 0 ? localDateString(new Date(now)) : selectedDate;
  const todayAppointments = sortedAppointments.filter(
    (item) => item.date === today && item.status !== "cancelled",
  );
  const upcomingAppointments = sortedAppointments.filter(
    (item) => item.status === "scheduled" && dateTimeOf(item).getTime() >= now,
  );
  const overdueAppointments = sortedAppointments.filter(
    (item) =>
      item.status === "scheduled" && now > 0 && dateTimeOf(item).getTime() < now,
  );
  const visibleAppointments = sortedAppointments.filter((item) => {
    const matchesSearch = `${item.title} ${item.person} ${item.location}`
      .toLowerCase()
      .includes(search.toLowerCase());
    const matchesStatus =
      statusFilter === "all" ||
      (statusFilter === "overdue"
        ? item.status === "scheduled" && now > 0 && dateTimeOf(item).getTime() < now
        : item.status === statusFilter);
    return matchesSearch && matchesStatus;
  });
  const selectedAppointments = sortedAppointments.filter(
    (item) => item.date === selectedDate && item.status !== "cancelled",
  );
  const visibleQuickNotes = [...quickNotes]
    .sort((a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime())
    .filter((note) => {
      const query = quickNoteSearch.trim().toLowerCase();
      return (
        !query ||
        note.name.toLowerCase().includes(query) ||
        note.phoneNumber.toLowerCase().includes(query)
      );
    });

  function saveQuickNote(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const name = quickNoteForm.name.trim();
    if (!name) {
      setNotice("Add a name to save this note.");
      return;
    }
    const now = new Date().toISOString();
    if (editingQuickNote) {
      setQuickNotes((current) =>
        current.map((note) =>
          note.id === editingQuickNote.id
            ? {
                ...note,
                ...quickNoteForm,
                date: quickNoteForm.date,
                name,
                phoneNumber: quickNoteForm.phoneNumber.trim(),
                senderName: quickNoteForm.senderName.trim(),
                amountSent: quickNoteForm.amountSent.trim(),
                description: quickNoteForm.description.trim(),
                updatedAt: now,
              }
            : note,
        ),
      );
      setNotice("Quick note updated.");
    } else {
      setQuickNotes((current) => [
        {
          id: createId(),
          ...quickNoteForm,
          date: quickNoteForm.date,
          name,
          phoneNumber: quickNoteForm.phoneNumber.trim(),
          senderName: quickNoteForm.senderName.trim(),
          amountSent: quickNoteForm.amountSent.trim(),
          description: quickNoteForm.description.trim(),
          createdAt: now,
          updatedAt: now,
        },
        ...current,
      ]);
      setNotice("Quick note saved.");
    }
    setEditingQuickNote(null);
    setQuickNoteForm(EMPTY_QUICK_NOTE);
  }

  function editQuickNote(note: QuickNote) {
    setEditingQuickNote(note);
    setQuickNoteForm({
      date: note.date ?? "",
      name: note.name,
      phoneNumber: note.phoneNumber,
      senderName: note.senderName,
      amountSent: note.amountSent,
      description: note.description,
    });
  }

  function deleteQuickNote(note: QuickNote) {
    if (!window.confirm(`Delete the quick note for ${note.name}?`)) return;
    setQuickNotes((current) => current.filter((item) => item.id !== note.id));
    if (editingQuickNote?.id === note.id) {
      setEditingQuickNote(null);
      setQuickNoteForm(EMPTY_QUICK_NOTE);
    }
    setNotice("Quick note deleted.");
  }

  function openNewAppointment(date = selectedDate) {
    setEditing(null);
    setForm({
      ...EMPTY_FORM,
      date,
      time: "09:00",
      reminders: [preferences.defaultReminder],
    });
    setModalOpen(true);
  }

  function openEditAppointment(appointment: Appointment) {
    setEditing(appointment);
    setForm({ ...appointment, reminders: [...appointment.reminders] });
    setModalOpen(true);
  }

  function saveAppointment(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const title = form.title.trim();
    if (!title || !form.date || !form.time) {
      setNotice("Add a title, date, and time to continue.");
      return;
    }
    const candidate: Appointment = {
      ...form,
      id: editing?.id ?? createId(),
      title,
      person: form.person.trim(),
      phoneNumber: form.phoneNumber.trim(),
      description: form.description.trim(),
      location: form.location.trim(),
      notes: form.notes.trim(),
      reminders: [...new Set(form.reminders)],
    };
    if (Number.isNaN(dateTimeOf(candidate).getTime())) {
      setNotice("Choose a valid date and time.");
      return;
    }
    setAppointments((current) =>
      editing
        ? current.map((item) => (item.id === editing.id ? candidate : item))
        : [...current, candidate],
    );
    if (
      editing &&
      (editing.date !== candidate.date ||
        editing.time !== candidate.time ||
        editing.reminders.join(",") !== candidate.reminders.join(","))
    ) {
      setDelivered((current) => {
        const next = { ...current };
        for (const key of Object.keys(next)) {
          if (key.startsWith(`${editing.id}:`)) delete next[key];
        }
        return next;
      });
    }
    setSelectedDate(candidate.date);
    setCalendarDate(new Date(`${candidate.date}T12:00:00`));
    setModalOpen(false);
    setNotice(editing ? "Appointment updated." : "Appointment added.");
  }

  function deleteAppointment(appointment: Appointment) {
    if (!window.confirm(`Delete “${appointment.title}”? This cannot be undone.`)) return;
    setAppointments((current) => current.filter((item) => item.id !== appointment.id));
    setDelivered((current) => {
      const next = { ...current };
      for (const key of Object.keys(next)) {
        if (key.startsWith(`${appointment.id}:`)) delete next[key];
      }
      return next;
    });
    setNotice("Appointment deleted.");
  }

  function updateStatus(appointment: Appointment, status: AppointmentStatus) {
    setAppointments((current) =>
      current.map((item) => (item.id === appointment.id ? { ...item, status } : item)),
    );
  }

  async function enableNotifications() {
    if (!("Notification" in window)) {
      setNotice("This browser does not support notifications.");
      return;
    }
    try {
      const permission = await Notification.requestPermission();
      setNotificationPermission(permission);
      const enabled = permission === "granted";
      setPreferences((current) => ({ ...current, notificationsEnabled: enabled }));
      setNotice(
        enabled
          ? "Browser reminders are enabled."
          : permission === "denied"
            ? "Notifications are blocked in your browser settings."
            : "Notification permission was not granted.",
      );
    } catch (error) {
      console.error("Could not request notification permission.", error);
      setNotice("Could not request notification permission.");
    }
  }

  function toggleNotifications() {
    if (!preferences.notificationsEnabled) {
      void enableNotifications();
    } else {
      setPreferences((current) => ({ ...current, notificationsEnabled: false }));
      setNotice("Browser reminders are paused.");
    }
  }

  function exportAppointments() {
    const file = new Blob(
      [
        JSON.stringify(
          { version: 1, exportedAt: new Date().toISOString(), appointments, preferences },
          null,
          2,
        ),
      ],
      { type: "application/json" },
    );
    const url = URL.createObjectURL(file);
    const link = document.createElement("a");
    link.href = url;
    link.download = `daylight-appointments-${today}.json`;
    link.click();
    URL.revokeObjectURL(url);
    setNotice("Your appointments have been exported.");
  }

  async function importAppointments(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    try {
      const parsed: unknown = JSON.parse(await file.text());
      const rawList = Array.isArray(parsed)
        ? parsed
        : parsed && typeof parsed === "object" && Array.isArray((parsed as { appointments?: unknown }).appointments)
          ? (parsed as { appointments: unknown[] }).appointments
          : null;
      if (!rawList || !rawList.every(isAppointment)) {
        setNotice("That file is not a valid Daylight appointments export.");
        return;
      }
      const normalizedList = rawList
        .filter(isAppointment)
        .map((appointment) => ({
          ...appointment,
          phoneNumber: appointment.phoneNumber ?? "",
        }));
      const merge = window.confirm(
        "Choose OK to add these appointments to your existing list. Choose Cancel to replace your list.",
      );
      setAppointments((current) => {
        if (!merge) return normalizedList;
        const byId = new Map(current.map((item) => [item.id, item]));
        for (const item of normalizedList) byId.set(item.id, item);
        return [...byId.values()];
      });
      if (!Array.isArray(parsed) && typeof parsed === "object" && parsed && "preferences" in parsed) {
        const imported = (parsed as { preferences?: unknown }).preferences;
        if (
          imported &&
          typeof imported === "object" &&
          REMINDERS.some((option) => option.value === (imported as Preferences).defaultReminder)
        ) {
          setPreferences((current) => ({
            ...current,
            defaultReminder: (imported as Preferences).defaultReminder,
          }));
        }
      }
      setNotice(`Imported ${rawList.length} appointment${rawList.length === 1 ? "" : "s"}.`);
    } catch (error) {
      console.error("Could not import appointments.", error);
      setNotice("Could not read that file. Make sure it contains valid JSON.");
    }
  }

  function clearAllData() {
    if (
      !window.confirm(
        "Permanently delete all appointments and reminder history from this browser?",
      )
    ) {
      return;
    }
    setAppointments([]);
    setDelivered({});
    setPreferences({ notificationsEnabled: false, defaultReminder: 30 });
    setDarkMode(false);
    localStorage.removeItem("daylight-dark-mode");
    setNotice("All appointment data has been cleared.");
  }

  async function uploadProfileImage(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    try {
      const compressed = await compressProfileImage(file);
      setPendingProfileImage(compressed);
      setProfileEditing(true);
      if (profileImageUrl.startsWith("blob:")) URL.revokeObjectURL(profileImageUrl);
      setProfileImageUrl(URL.createObjectURL(compressed));
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "Could not process the profile picture.");
    }
  }

  async function saveProfile() {
    const nextProfile = {
      fullName: profileDraft.fullName.trim(),
      email: profileDraft.email.trim(),
      phoneNumber: profileDraft.phoneNumber.trim(),
      description: profileDraft.description.trim(),
    };
    try {
      if (pendingProfileImage !== null) {
        await saveProfileImage(pendingProfileImage);
        setProfileImageBlob(pendingProfileImage);
        setPendingProfileImage(null);
      }
      localStorage.setItem(PROFILE_KEY, JSON.stringify(nextProfile));
      setProfile(nextProfile);
      setProfileDraft(nextProfile);
      setProfileEditing(false);
      setNotice("Profile changes saved.");
    } catch (error) {
      console.error("Could not save the profile.", error);
      setNotice("Could not save the profile picture.");
    }
  }

  function cancelProfileChanges() {
    setProfileDraft(profile);
    setPendingProfileImage(null);
    if (profileImageUrl.startsWith("blob:")) URL.revokeObjectURL(profileImageUrl);
    if (profileImageBlob) setProfileImageUrl(URL.createObjectURL(profileImageBlob));
    else setProfileImageUrl("");
    setProfileEditing(false);
  }

  async function removeProfilePicture() {
    try {
      await saveProfileImage(null);
      setProfileImageBlob(null);
      setPendingProfileImage(null);
      if (profileImageUrl.startsWith("blob:")) URL.revokeObjectURL(profileImageUrl);
      setProfileImageUrl("");
      setNotice("Profile picture removed.");
    } catch (error) {
      console.error("Could not remove the profile picture.", error);
      setNotice("Could not remove the profile picture.");
    }
  }

  function shiftCalendar(amount: number) {
    if (calendarView === "Month") {
      setCalendarDate(new Date(calendarDate.getFullYear(), calendarDate.getMonth() + amount, 1));
    } else {
      const dayShift = calendarView === "Week" ? amount * 7 : amount;
      const next = addDays(calendarDate, dayShift);
      setCalendarDate(next);
      setSelectedDate(localDateString(next));
    }
  }

  const navItems: { name: Page; icon: typeof LayoutDashboard }[] = [
    { name: "Dashboard", icon: LayoutDashboard },
    { name: "Appointments", icon: CalendarDays },
    { name: "Calendar", icon: CalendarDays },
    { name: "Quick Notes", icon: StickyNote },
    { name: "My Profile", icon: UserRound },
    { name: "Settings", icon: Settings },
  ];

  return (
    <div className={`app-shell ${darkMode ? "dark-theme" : ""}`}>
      <aside className={`sidebar ${mobileNavOpen ? "sidebar-open" : ""}`}>
        <a className="brand" href="#" onClick={(event) => { event.preventDefault(); setPage("Dashboard"); }}>
          <span className="brand-mark"><CalendarDays size={19} strokeWidth={2.4} /></span>
          <span>daylight<span className="brand-period">.</span></span>
        </a>
        <div className="workspace-label">PERSONAL SPACE</div>
        <nav className="side-nav" aria-label="Main navigation">
          {navItems.map(({ name, icon: Icon }) => (
            <button
              className={`nav-link ${page === name ? "active" : ""}`}
              key={name}
              onClick={() => { setPage(name); setMobileNavOpen(false); }}
            >
              <Icon size={18} strokeWidth={1.8} />
              <span>{name}</span>
              {name === "Appointments" && appointments.length > 0 && (
                <span className="nav-count">{appointments.length}</span>
              )}
            </button>
          ))}
        </nav>
        <div className="sidebar-spacer" />
        <div className="sidebar-reminder">
          <span className="reminder-icon"><Bell size={17} /></span>
          <strong>{preferences.notificationsEnabled ? "Reminders are on" : "Stay in the loop"}</strong>
          <p>
            {preferences.notificationsEnabled
              ? "We’ll let you know when it’s time."
              : "Turn on browser reminders for your plans."}
          </p>
          <button className="sidebar-reminder-action" onClick={() => setPage("Settings")}>
            {preferences.notificationsEnabled ? "Manage reminders" : "Set up reminders"} <ArrowRight size={14} />
          </button>
        </div>
        <div className="profile-card">
          <button className="profile-card-avatar" aria-label="Open My Profile" onClick={() => setPage("My Profile")}>
            {profileImageUrl ? <img src={profileImageUrl} alt="" /> : <span>{profile.fullName ? profile.fullName.charAt(0).toUpperCase() : "Y"}</span>}
          </button>
          <div className="profile-text"><strong>{profile.fullName || "Your space"}</strong><span>Personal account</span></div>
          <button
            className="icon-button profile-theme"
            title={darkMode ? "Switch to light mode" : "Switch to dark mode"}
            onClick={() => setDarkMode((value) => !value)}
          >
            {darkMode ? <Sun size={17} /> : <Moon size={17} />}
          </button>
        </div>
      </aside>
      {mobileNavOpen && <button className="nav-backdrop" aria-label="Close navigation" onClick={() => setMobileNavOpen(false)} />}

      <main className="main-content">
        <header className="topbar">
          <button className="icon-button mobile-menu" aria-label="Open navigation" onClick={() => setMobileNavOpen(true)}><Menu size={20} /></button>
          <div className="breadcrumbs"><span>Personal space</span><span className="crumb-slash">/</span><strong>{page}</strong></div>
          <div className="topbar-actions">
            <div className="date-chip"><CalendarDays size={15} /> {now > 0 ? formatDate(new Date(now), { weekday: "short", month: "short", day: "numeric" }) : "Today"}</div>
            <button
              className={`top-notification ${preferences.notificationsEnabled ? "notifications-on" : ""}`}
              aria-label="Notification settings"
              title="Notification settings"
              onClick={() => setPage("Settings")}
            >
              <Bell size={17} />
              {preferences.notificationsEnabled && <span />}
            </button>
            <button className="avatar top-avatar profile-card-avatar" aria-label="Open My Profile" onClick={() => setPage("My Profile")}>
              {profileImageUrl ? <img src={profileImageUrl} alt="" /> : <span>{profile.fullName ? profile.fullName.charAt(0).toUpperCase() : "Y"}</span>}
            </button>
          </div>
        </header>

        <div className="page-wrap">
          {page === "Dashboard" && (
            <>
              <section className="welcome-row">
                <div>
                  <div className="eyebrow"><span className="eyebrow-dot" /> YOUR DAY, IN ORDER</div>
                  <h1>{greeting(now > 0 ? new Date(now) : new Date(0))}, there<span className="heading-period">.</span></h1>
                  <p className="page-subtitle">A little space to keep everything you have coming up.</p>
                </div>
                <button className="primary-button" onClick={() => openNewAppointment(today)}><Plus size={17} /> New appointment</button>
              </section>

              <section className="stats-grid" aria-label="Appointment overview">
                <StatCard icon={CalendarDays} color="blue" label="Total appointments" value={appointments.length} foot={`${appointments.length === 1 ? "One thing" : "Everything"} on your calendar`} />
                <StatCard icon={Sun} color="amber" label="Today" value={todayAppointments.length} foot={todayAppointments.length ? `${todayAppointments.length} planned for today` : "A little room to breathe"} />
                <StatCard icon={Clock3} color="violet" label="Upcoming" value={upcomingAppointments.length} foot="On the horizon" />
                <StatCard icon={CheckCircle2} color="green" label="Completed" value={appointments.filter((item) => item.status === "completed").length} foot="Things you’ve taken care of" />
                <StatCard icon={Activity} color="rose" label="Overdue" value={overdueAppointments.length} foot={overdueAppointments.length ? "Needs a status update" : "All caught up"} />
              </section>

              {overdueAppointments.length > 0 && (
                <button className="overdue-banner" onClick={() => { setPage("Appointments"); setStatusFilter("overdue"); }}>
                  <Activity size={17} /><span><strong>{overdueAppointments.length} past appointment{overdueAppointments.length === 1 ? "" : "s"}</strong> need a status update</span><ArrowRight size={16} />
                </button>
              )}

              <section className="dashboard-grid">
                <div className="panel upcoming-panel">
                  <div className="panel-heading">
                    <div><h2>Coming up</h2><p>Your next few plans, all in one place.</p></div>
                    <button className="text-link" onClick={() => setPage("Appointments")}>See all <ArrowRight size={15} /></button>
                  </div>
                  {upcomingAppointments.length ? (
                    <div className="upcoming-list">
                      {upcomingAppointments.slice(0, 5).map((item) => (
                        <AppointmentRow
                          key={item.id}
                          appointment={item}
                          onEdit={openEditAppointment}
                          onDelete={deleteAppointment}
                          onStatus={updateStatus}
                          now={now}
                        />
                      ))}
                    </div>
                  ) : (
                    <EmptyState
                      icon={CalendarDays}
                      title="Nothing on the calendar yet"
                      description="Add an appointment and it’ll show up here."
                      action="Add an appointment"
                      onClick={() => openNewAppointment(today)}
                    />
                  )}
                </div>
                <div className="panel today-panel">
                  <div className="panel-heading">
                    <div><h2>Today</h2><p>{now > 0 ? formatDate(new Date(now), { weekday: "long", month: "long", day: "numeric" }) : "Your schedule"}</p></div>
                    <button className="icon-button" title="Open calendar" onClick={() => setPage("Calendar")}><ArrowRight size={17} /></button>
                  </div>
                  <div className="today-summary">
                    <span className="today-count">{todayAppointments.length}</span>
                    <span>{todayAppointments.length === 1 ? "appointment" : "appointments"} today</span>
                  </div>
                  <div className="today-items">
                    {todayAppointments.length ? todayAppointments.slice(0, 3).map((item) => (
                      <button className="today-item" key={item.id} onClick={() => openEditAppointment(item)}>
                        <span className="today-time">{formatDate(dateTimeOf(item), { hour: "numeric", minute: "2-digit" })}</span>
                        <span className="today-item-title">{item.title}</span>
                      </button>
                    )) : (
                      <div className="today-empty"><span className="today-empty-dot" />No plans on the schedule</div>
                    )}
                  </div>
                  <button className="today-add" onClick={() => openNewAppointment(today)}><Plus size={15} /> Add to today</button>
                </div>
              </section>
              <div className="local-note"><span><Check size={14} /></span> Your appointments are saved privately on this device.</div>
            </>
          )}

          {page === "Appointments" && (
            <>
              <section className="welcome-row compact-welcome">
                <div><div className="eyebrow"><span className="eyebrow-dot" /> YOUR PLANS</div><h1>Appointments<span className="heading-period">.</span></h1><p className="page-subtitle">The details that make your days run smoothly.</p></div>
                <button className="primary-button" onClick={() => openNewAppointment(today)}><Plus size={17} /> New appointment</button>
              </section>
              <section className="panel appointment-list-panel">
                <div className="list-toolbar">
                  <div className="search-box"><Search size={17} /><input aria-label="Search appointments" placeholder="Search appointments..." value={search} onChange={(event) => setSearch(event.target.value)} /></div>
                  <label className="filter-select"><span className="sr-only">Filter appointments</span><select value={statusFilter} onChange={(event) => setStatusFilter(event.target.value)}><option value="all">All statuses</option><option value="scheduled">Scheduled</option><option value="completed">Completed</option><option value="cancelled">Cancelled</option><option value="overdue">Overdue</option></select><ChevronDown size={15} /></label>
                </div>
                {visibleAppointments.length ? (
                  <div className="upcoming-list">
                    {visibleAppointments.map((item) => (
                      <AppointmentRow key={item.id} appointment={item} onEdit={openEditAppointment} onDelete={deleteAppointment} onStatus={updateStatus} showDate now={now} />
                    ))}
                  </div>
                ) : (
                  <EmptyState icon={Search} title={search || statusFilter !== "all" ? "No appointments found" : "Your list is ready when you are"} description={search || statusFilter !== "all" ? "Try another search or choose a different filter." : "Create your first appointment to start keeping track."} action={search || statusFilter !== "all" ? undefined : "Add an appointment"} onClick={() => openNewAppointment(today)} />
                )}
              </section>
            </>
          )}

          {page === "Calendar" && (
            <>
              <section className="welcome-row compact-welcome">
                <div><div className="eyebrow"><span className="eyebrow-dot" /> YOUR SCHEDULE</div><h1>Calendar<span className="heading-period">.</span></h1><p className="page-subtitle">See what’s planned, day by day.</p></div>
                <button className="primary-button" onClick={() => openNewAppointment(selectedDate)}><Plus size={17} /> New appointment</button>
              </section>
              <section className="calendar-layout">
                <div className="panel calendar-panel">
                  <div className="calendar-toolbar">
                    <div className="calendar-month-title">
                      <h2>{calendarView === "Month" ? formatDate(calendarDate, { month: "long", year: "numeric" }) : calendarView === "Week" ? `${formatDate(weekDays(calendarDate)[0], { month: "short", day: "numeric" })} – ${formatDate(weekDays(calendarDate)[6], { month: "short", day: "numeric", year: "numeric" })}` : formatDate(calendarDate, { weekday: "long", month: "long", day: "numeric", year: "numeric" })}</h2>
                      <div className="calendar-arrows"><button className="icon-button" aria-label="Previous" onClick={() => shiftCalendar(-1)}><ArrowLeft size={17} /></button><button className="today-button" onClick={() => { setCalendarDate(new Date()); setSelectedDate(today); }}>Today</button><button className="icon-button" aria-label="Next" onClick={() => shiftCalendar(1)}><ArrowRight size={17} /></button></div>
                    </div>
                    <div className="view-switcher">{(["Month", "Week", "Day"] as CalendarView[]).map((view) => <button key={view} className={calendarView === view ? "selected" : ""} onClick={() => setCalendarView(view)}>{view}</button>)}</div>
                  </div>
                  {calendarView === "Month" ? (
                    <MonthCalendar
                      date={calendarDate}
                      selectedDate={selectedDate}
                      today={today}
                      appointments={appointments}
                      onSelect={(date) => { setSelectedDate(date); setCalendarDate(new Date(`${date}T12:00:00`)); }}
                      onAdd={openNewAppointment}
                    />
                  ) : (
                    <TimelineCalendar
                      view={calendarView}
                      date={calendarDate}
                      selectedDate={selectedDate}
                      appointments={appointments}
                      onSelect={(date) => { setSelectedDate(date); setCalendarDate(new Date(`${date}T12:00:00`)); }}
                      onAdd={openNewAppointment}
                      onEdit={openEditAppointment}
                    />
                  )}
                </div>
                <div className="panel selected-day-panel">
                  <div className="selected-day-heading"><div><span className="selected-day-label">SELECTED DAY</span><h2>{formatDate(new Date(`${selectedDate}T12:00:00`), { weekday: "long" })}</h2><p>{formatDate(new Date(`${selectedDate}T12:00:00`), { month: "long", day: "numeric", year: "numeric" })}</p></div><span className="selected-day-number">{new Date(`${selectedDate}T12:00:00`).getDate()}</span></div>
                  <div className="selected-day-items">
                    {selectedAppointments.length ? selectedAppointments.map((item) => <AppointmentRow compact key={item.id} appointment={item} onEdit={openEditAppointment} onDelete={deleteAppointment} onStatus={updateStatus} now={now} />) : <div className="selected-empty"><CalendarDays size={21} /><strong>A clear day</strong><span>No appointments scheduled.</span></div>}
                  </div>
                  <button className="outline-button full-button" onClick={() => openNewAppointment(selectedDate)}><Plus size={16} /> Add appointment</button>
                </div>
              </section>
            </>
          )}

          {page === "Quick Notes" && (
            <>
              <section className="welcome-row compact-welcome">
                <div><div className="eyebrow"><span className="eyebrow-dot" /> QUICK INFORMATION</div><h1>Quick Notes<span className="heading-period">.</span></h1><p className="page-subtitle">Keep important people and transaction details together.</p></div>
              </section>
              <section className="quick-notes-layout">
                <div className="panel quick-note-form-panel">
                  <div className="panel-heading">
                    <div><h2>{editingQuickNote ? "Edit note" : "New note"}</h2><p>{editingQuickNote ? "Update the saved information." : "Record information quickly."}</p></div>
                  </div>
                  <form onSubmit={saveQuickNote}>
                    <label className="form-field full-field"><span>Date</span><input type="date" value={quickNoteForm.date} onChange={(event) => setQuickNoteForm({ ...quickNoteForm, date: event.target.value })} /></label>
                    <label className="form-field full-field"><span>Name</span><input required maxLength={100} placeholder="Person's name" value={quickNoteForm.name} onChange={(event) => setQuickNoteForm({ ...quickNoteForm, name: event.target.value })} /></label>
                    <label className="form-field full-field"><span>Phone Number</span><input type="tel" maxLength={30} placeholder="Contact number" value={quickNoteForm.phoneNumber} onChange={(event) => setQuickNoteForm({ ...quickNoteForm, phoneNumber: event.target.value })} /></label>
                    <label className="form-field full-field"><span>Sender Name</span><input maxLength={100} placeholder="Who sent the money?" value={quickNoteForm.senderName} onChange={(event) => setQuickNoteForm({ ...quickNoteForm, senderName: event.target.value })} /></label>
                    <label className="form-field full-field"><span>Amount Sent</span><input maxLength={100} placeholder="Amount received or sent" value={quickNoteForm.amountSent} onChange={(event) => setQuickNoteForm({ ...quickNoteForm, amountSent: event.target.value })} /></label>
                    <label className="form-field full-field"><span>Additional Description</span><textarea rows={4} maxLength={1000} placeholder="Transaction details or what you discussed..." value={quickNoteForm.description} onChange={(event) => setQuickNoteForm({ ...quickNoteForm, description: event.target.value })} /></label>
                    <div className="quick-note-form-actions">
                      {editingQuickNote && <button className="cancel-button" type="button" onClick={() => { setEditingQuickNote(null); setQuickNoteForm(EMPTY_QUICK_NOTE); }}>Cancel</button>}
                      <button className="primary-button" type="submit">{editingQuickNote ? "Save changes" : <><Plus size={16} /> Save</>}</button>
                    </div>
                  </form>
                </div>

                <div className="panel quick-note-list-panel">
                  <div className="quick-note-toolbar">
                    <div><h2>Saved notes</h2><p>{quickNotes.length} {quickNotes.length === 1 ? "note" : "notes"} saved</p></div>
                    <div className="search-box"><Search size={17} /><input aria-label="Search quick notes" placeholder="Search name or phone..." value={quickNoteSearch} onChange={(event) => setQuickNoteSearch(event.target.value)} /></div>
                  </div>
                  {visibleQuickNotes.length ? (
                    <div className="quick-note-list">
                      {visibleQuickNotes.map((note) => (
                        <article className="quick-note-card" key={note.id}>
                          <div className="quick-note-card-heading">
                            <div><h3>{note.name}</h3><span>{formatDate(new Date(note.updatedAt), { month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit" })}</span></div>
                            <div className="quick-note-actions">
                              <button className="outline-button" type="button" onClick={() => editQuickNote(note)}>Edit</button>
                              <button className="icon-button quick-note-delete" type="button" aria-label={`Delete note for ${note.name}`} onClick={() => deleteQuickNote(note)}><Trash2 size={16} /></button>
                            </div>
                          </div>
                          <dl className="quick-note-details">
                            {note.date && <div><dt>Date</dt><dd>{formatDate(new Date(`${note.date}T12:00:00`), { month: "short", day: "numeric", year: "numeric" })}</dd></div>}
                            {note.phoneNumber && <div><dt>Phone Number</dt><dd>{note.phoneNumber}</dd></div>}
                            {note.senderName && <div><dt>Sender Name</dt><dd>{note.senderName}</dd></div>}
                            {note.amountSent && <div><dt>Amount Sent</dt><dd>{note.amountSent}</dd></div>}
                            {note.description && <div className="quick-note-description"><dt>Additional Description</dt><dd>{note.description}</dd></div>}
                          </dl>
                        </article>
                      ))}
                    </div>
                  ) : (
                    <EmptyState icon={StickyNote} title={quickNoteSearch ? "No notes found" : "No quick notes yet"} description={quickNoteSearch ? "Try another name or phone number." : "Add your first note using the form."} onClick={() => setQuickNoteSearch("")} />
                  )}
                </div>
              </section>
            </>
          )}

          {page === "My Profile" && (
            <>
              <section className="welcome-row compact-welcome">
                <div><div className="eyebrow"><span className="eyebrow-dot" /> PERSONAL INFORMATION</div><h1>My Profile<span className="heading-period">.</span></h1><p className="page-subtitle">Manage the details shown across your personal space.</p></div>
                <button className="outline-button" type="button" onClick={() => setProfileEditing(true)}><Camera size={15} /> Edit Profile</button>
              </section>
              <section className="profile-page-layout">
                <div className="panel profile-summary-card">
                  <div className="profile-photo-wrap">
                    {profileImageUrl ? <img className="profile-photo" src={profileImageUrl} alt="Profile" /> : <div className="profile-photo profile-photo-placeholder">{profile.fullName ? profile.fullName.charAt(0).toUpperCase() : "Y"}</div>}
                  </div>
                  <h2>{profile.fullName || "Your name"}</h2>
                  <p>{profile.email || "Add your email address"}</p>
                  {profile.description && <div className="profile-description">{profile.description}</div>}
                  <label className="outline-button profile-upload-button">
                    <Upload size={15} /> Upload Photo
                    <input type="file" accept="image/jpeg,image/png,image/webp" onChange={(event) => void uploadProfileImage(event)} />
                  </label>
                  {profileImageUrl && <button className="profile-remove-button" type="button" onClick={() => void removeProfilePicture()}>Remove photo</button>}
                </div>
                <div className="panel profile-form-card">
                  <div className="panel-heading"><div><h2>Personal information</h2><p>{profileEditing ? "Update your profile details." : "Your saved personal details."}</p></div></div>
                  <form onSubmit={(event) => { event.preventDefault(); void saveProfile(); }}>
                    <div className="form-grid">
                      <label className="form-field"><span>Full Name</span><input required maxLength={100} placeholder="Your full name" disabled={!profileEditing} value={profileDraft.fullName} onChange={(event) => setProfileDraft({ ...profileDraft, fullName: event.target.value })} /></label>
                      <label className="form-field"><span>Email Address</span><input type="email" maxLength={150} placeholder="you@example.com" disabled={!profileEditing} value={profileDraft.email} onChange={(event) => setProfileDraft({ ...profileDraft, email: event.target.value })} /></label>
                      <label className="form-field full-field"><span>Phone Number</span><input type="tel" maxLength={30} placeholder="Your phone number" disabled={!profileEditing} value={profileDraft.phoneNumber} onChange={(event) => setProfileDraft({ ...profileDraft, phoneNumber: event.target.value })} /></label>
                    </div>
                    <label className="form-field full-field"><span>Personal Description</span><textarea rows={4} maxLength={500} placeholder="A short description about you..." disabled={!profileEditing} value={profileDraft.description} onChange={(event) => setProfileDraft({ ...profileDraft, description: event.target.value })} /></label>
                    {profileEditing && <div className="quick-note-form-actions"><button className="cancel-button" type="button" onClick={cancelProfileChanges}>Cancel</button><button className="primary-button" type="submit">Save Changes</button></div>}
                  </form>
                </div>
              </section>
            </>
          )}

          {page === "Settings" && (
            <>
              <section className="welcome-row compact-welcome">
                <div><div className="eyebrow"><span className="eyebrow-dot" /> YOUR PREFERENCES</div><h1>Settings<span className="heading-period">.</span></h1><p className="page-subtitle">A few things to make Daylight feel like yours.</p></div>
              </section>
              <section className="settings-grid">
                <div className="panel settings-panel">
                  <div className="settings-section-title"><span className="settings-icon blue-icon"><Bell size={18} /></span><div><h2>Browser reminders</h2><p>Get a nudge when an appointment is coming up.</p></div></div>
                  <div className="settings-row"><div><strong>Enable notifications</strong><span>Reminders appear as browser notifications while this site is open.</span></div><button className={`toggle ${preferences.notificationsEnabled ? "on" : ""}`} role="switch" aria-checked={preferences.notificationsEnabled} aria-label="Enable notifications" onClick={toggleNotifications}><span /></button></div>
                  <div className="settings-row"><div><strong>Browser permission</strong><span>Current permission granted by your browser.</span></div><span className={`permission-badge permission-${notificationPermission}`}>{notificationPermission === "granted" ? "Allowed" : notificationPermission === "denied" ? "Blocked" : notificationPermission === "default" ? "Not requested" : "Unavailable"}</span></div>
                  <div className="settings-row"><div><strong>Default reminder</strong><span>Applied when you create a new appointment.</span></div><label className="filter-select setting-select"><select aria-label="Default reminder time" value={preferences.defaultReminder} onChange={(event) => setPreferences((current) => ({ ...current, defaultReminder: Number(event.target.value) }))}>{REMINDERS.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}</select><ChevronDown size={15} /></label></div>
                  <div className="notification-explainer"><Bell size={15} /><span>Reminders are checked every 15 seconds while Daylight is open. Browser notifications <strong>can’t be guaranteed when the browser and website are completely closed.</strong></span></div>
                </div>
                <div className="panel settings-panel">
                  <div className="settings-section-title"><span className="settings-icon green-icon"><ArrowDownToLine size={18} /></span><div><h2>Your data</h2><p>Everything stays right here, in this browser.</p></div></div>
                  <div className="data-action-row"><div><strong>Export appointments</strong><span>Save a JSON backup to your device.</span></div><button className="outline-button" onClick={exportAppointments}><Download size={15} /> Export JSON</button></div>
                  <div className="data-action-row"><div><strong>Import appointments</strong><span>Restore a backup or bring in a Daylight export.</span></div><label className="outline-button file-button"><FileUp size={15} /> Import JSON<input type="file" accept="application/json,.json" onChange={(event) => void importAppointments(event)} /></label></div>
                  <div className="danger-zone"><div><strong>Clear all data</strong><span>Delete appointments and reminders from this browser.</span></div><button className="danger-button" onClick={clearAllData}><Trash2 size={15} /> Clear data</button></div>
                </div>
                <div className="privacy-note"><span><Check size={15} /></span><div><strong>Private by design</strong><p>Daylight saves your appointments in this browser’s local storage. Your information is not sent to a server. Clearing browser data will remove your appointments, so export a backup if you need one.</p></div></div>
              </section>
            </>
          )}
        </div>
      </main>

      {modalOpen && (
        <div className="modal-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) setModalOpen(false); }}>
          <section className="appointment-modal" role="dialog" aria-modal="true" aria-labelledby="appointment-modal-title">
            <div className="modal-heading"><div><span className="eyebrow"><span className="eyebrow-dot" /> YOUR PLANS</span><h2 id="appointment-modal-title">{editing ? "Edit appointment" : "New appointment"}</h2><p>Add the details now, and leave the rest to Daylight.</p></div><button className="icon-button" aria-label="Close" onClick={() => setModalOpen(false)}><X size={19} /></button></div>
            <form onSubmit={saveAppointment}>
              <label className="form-field full-field"><span>Title <b>*</b></span><input autoFocus maxLength={120} required placeholder="e.g. Catch-up with Alex" value={form.title} onChange={(event) => setForm({ ...form, title: event.target.value })} /></label>
              <div className="form-grid">
                <label className="form-field"><span>Date <b>*</b></span><input type="date" required value={form.date} onChange={(event) => setForm({ ...form, date: event.target.value })} /></label>
                <label className="form-field"><span>Time <b>*</b></span><input type="time" required value={form.time} onChange={(event) => setForm({ ...form, time: event.target.value })} /></label>
                <label className="form-field"><span>Person</span><input maxLength={100} placeholder="Who are you meeting?" value={form.person} onChange={(event) => setForm({ ...form, person: event.target.value })} /></label>
                <label className="form-field"><span>Phone Number</span><input type="tel" maxLength={30} placeholder="Enter phone number" value={form.phoneNumber} onChange={(event) => setForm({ ...form, phoneNumber: event.target.value })} /></label>
                <label className="form-field"><span>Location</span><input maxLength={160} placeholder="Add a place or link" value={form.location} onChange={(event) => setForm({ ...form, location: event.target.value })} /></label>
              </div>
              <label className="form-field full-field"><span>Description</span><textarea rows={2} maxLength={500} placeholder="What’s this appointment about?" value={form.description} onChange={(event) => setForm({ ...form, description: event.target.value })} /></label>
              <label className="form-field full-field"><span>Notes</span><textarea rows={2} maxLength={1000} placeholder="Anything you want to remember..." value={form.notes} onChange={(event) => setForm({ ...form, notes: event.target.value })} /></label>
              <div className="form-section-label">REMIND ME</div>
              <div className="reminder-options">{REMINDERS.map((option) => <label key={option.value} className={`reminder-option ${form.reminders.includes(option.value) ? "checked" : ""}`}><input type="checkbox" checked={form.reminders.includes(option.value)} onChange={(event) => setForm({ ...form, reminders: event.target.checked ? [...form.reminders, option.value] : form.reminders.filter((value) => value !== option.value) })} /><span className="fake-checkbox">{form.reminders.includes(option.value) && <Check size={12} />}</span>{option.label}</label>)}</div>
              {editing && <label className="form-field full-field status-field"><span>Status</span><select value={form.status} onChange={(event) => setForm({ ...form, status: event.target.value as AppointmentStatus })}><option value="scheduled">Scheduled</option><option value="completed">Completed</option><option value="cancelled">Cancelled</option></select></label>}
              <div className="modal-footer"><button className="cancel-button" type="button" onClick={() => setModalOpen(false)}>Cancel</button><button className="primary-button" type="submit">{editing ? "Save changes" : <><Plus size={16} /> Add appointment</>}</button></div>
            </form>
          </section>
        </div>
      )}
      {notice && <div role="status" className="toast"><CheckCircle2 size={17} />{notice}<button aria-label="Dismiss" onClick={() => setNotice("")}><X size={15} /></button></div>}
    </div>
  );
}

function StatCard({
  icon: Icon,
  color,
  label,
  value,
  foot,
}: {
  icon: typeof CalendarDays;
  color: string;
  label: string;
  value: number;
  foot: string;
}) {
  return <div className="stat-card"><div className="stat-top"><span className={`stat-icon ${color}`}><Icon size={18} strokeWidth={1.9} /></span><MoreHorizontal size={18} className="stat-more" /></div><div className="stat-value">{value}</div><div className="stat-label">{label}</div><div className="stat-foot">{foot}</div></div>;
}

function AppointmentRow({
  appointment,
  onEdit,
  onDelete,
  onStatus,
  showDate = false,
  compact = false,
  now,
}: {
  appointment: Appointment;
  onEdit: (appointment: Appointment) => void;
  onDelete: (appointment: Appointment) => void;
  onStatus: (appointment: Appointment, status: AppointmentStatus) => void;
  showDate?: boolean;
  compact?: boolean;
  now: number;
}) {
  const time = dateTimeOf(appointment);
  const overdue = appointment.status === "scheduled" && now > 0 && time.getTime() < now;
  return (
    <article className={`appointment-row ${compact ? "compact-row" : ""}`}>
      <div className={`appointment-date-block ${overdue ? "overdue-date" : ""}`}>
        {showDate && <span className="row-date-day">{formatDate(time, { weekday: "short" })}</span>}
        <span className="row-date-time">{formatDate(time, { hour: "numeric", minute: "2-digit" })}</span>
        {showDate && <span className="row-date-month">{formatDate(time, { month: "short", day: "numeric" })}</span>}
      </div>
      <div className="row-color-bar" />
      <button className="appointment-info" onClick={() => onEdit(appointment)}>
        <span className="appointment-title">{appointment.title}</span>
        <span className="appointment-detail">
          {appointment.person && <><UserRound size={13} /> {appointment.person}</>}
          {appointment.phoneNumber && <><Phone size={13} /> {appointment.phoneNumber}</>}
          {appointment.location && <><MapPin size={13} /> {appointment.location}</>}
          {!appointment.person && !appointment.phoneNumber && !appointment.location && <span>{appointment.description || "No extra details"}</span>}
        </span>
      </button>
      <div className={`status-pill ${overdue ? "status-overdue" : `status-${appointment.status}`}`}>
        <span />{overdue ? "Overdue" : appointment.status}
      </div>
      <div className="row-actions">
        <button className="icon-button row-edit" aria-label={`Edit ${appointment.title}`} onClick={() => onEdit(appointment)}><MoreHorizontal size={18} /></button>
        <button className="icon-button row-delete" aria-label={`Delete ${appointment.title}`} onClick={() => onDelete(appointment)}><Trash2 size={16} /></button>
        {appointment.status === "scheduled" && <button className="complete-button" onClick={() => onStatus(appointment, "completed")} title="Mark completed"><Check size={15} /></button>}
        {appointment.status === "completed" && <button className="reopen-button" onClick={() => onStatus(appointment, "scheduled")} title="Mark scheduled"><Activity size={15} /></button>}
      </div>
    </article>
  );
}

function EmptyState({
  icon: Icon,
  title,
  description,
  action,
  onClick,
}: {
  icon: typeof CalendarDays;
  title: string;
  description: string;
  action?: string;
  onClick: () => void;
}) {
  return <div className="empty-state"><span className="empty-icon"><Icon size={21} /></span><strong>{title}</strong><p>{description}</p>{action && <button className="text-link empty-action" onClick={onClick}>{action} <ArrowRight size={15} /></button>}</div>;
}

function weekDays(date: Date) {
  const sunday = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  sunday.setDate(sunday.getDate() - sunday.getDay());
  return Array.from({ length: 7 }, (_, index) => addDays(sunday, index));
}

function MonthCalendar({
  date,
  selectedDate,
  today,
  appointments,
  onSelect,
  onAdd,
}: {
  date: Date;
  selectedDate: string;
  today: string;
  appointments: Appointment[];
  onSelect: (date: string) => void;
  onAdd: (date: string) => void;
}) {
  const first = new Date(date.getFullYear(), date.getMonth(), 1);
  const offset = first.getDay();
  const days = Array.from({ length: Math.ceil((offset + new Date(date.getFullYear(), date.getMonth() + 1, 0).getDate()) / 7) * 7 }, (_, index) => addDays(first, index - offset));
  const weekdays = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
  return <div className="month-calendar"><div className="weekday-row">{weekdays.map((weekday) => <span key={weekday}>{weekday}</span>)}</div><div className="month-grid">{days.map((day) => {
    const dayKey = localDateString(day);
    const dayAppointments = appointments.filter((item) => item.date === dayKey && item.status !== "cancelled");
    const isCurrentMonth = day.getMonth() === date.getMonth();
    return <button key={dayKey} className={`calendar-cell ${!isCurrentMonth ? "outside-month" : ""} ${dayKey === selectedDate ? "selected" : ""} ${dayKey === today ? "is-today" : ""}`} onClick={() => onSelect(dayKey)} onDoubleClick={() => onAdd(dayKey)} aria-label={`${formatDate(day, { month: "long", day: "numeric" })}${dayAppointments.length ? `, ${dayAppointments.length} appointments` : ""}`}>
      <span className="calendar-day-number">{day.getDate()}</span>
      <span className="calendar-cell-events">{dayAppointments.slice(0, 2).map((item) => <span className="calendar-event" key={item.id}><i />{item.title}</span>)}{dayAppointments.length > 2 && <span className="calendar-more">+{dayAppointments.length - 2} more</span>}</span>
      {dayAppointments.length > 0 && <span className="calendar-dots">{dayAppointments.slice(0, 3).map((item) => <i key={item.id} />)}</span>}
    </button>;
  })}</div></div>;
}

function TimelineCalendar({
  view,
  date,
  selectedDate,
  appointments,
  onSelect,
  onAdd,
  onEdit,
}: {
  view: "Week" | "Day";
  date: Date;
  selectedDate: string;
  appointments: Appointment[];
  onSelect: (date: string) => void;
  onAdd: (date: string) => void;
  onEdit: (appointment: Appointment) => void;
}) {
  const days = view === "Week" ? weekDays(date) : [new Date(date.getFullYear(), date.getMonth(), date.getDate())];
  const hours = Array.from({ length: 14 }, (_, index) => index + 7);
  return <div className={`timeline-calendar ${view === "Day" ? "day-timeline" : ""}`}>
    <div className="timeline-header"><div className="timeline-time-label" />{days.map((day) => <button key={localDateString(day)} className={`timeline-day-header ${localDateString(day) === selectedDate ? "active" : ""}`} onClick={() => onSelect(localDateString(day))}><span>{formatDate(day, { weekday: "short" })}</span><strong>{day.getDate()}</strong></button>)}</div>
    <div className="timeline-body"><div className="timeline-time-labels">{hours.map((hour) => <span key={hour}>{formatDate(new Date(2025, 0, 1, hour), { hour: "numeric" })}</span>)}</div>
      {days.map((day) => {
        const key = localDateString(day);
        const items = appointments.filter((item) => item.date === key && item.status !== "cancelled");
        return <div className="timeline-day-column" key={key} onClick={() => { if (items.length === 0) onAdd(key); }}>
          {hours.map((hour) => <button key={hour} className="timeline-slot" aria-label={`Add appointment on ${formatDate(day, { month: "long", day: "numeric" })} at ${formatDate(new Date(2025, 0, 1, hour), { hour: "numeric" })}`} onClick={(event) => { event.stopPropagation(); onAdd(key); }} />)}
          {items.map((item) => <button key={item.id} className="timeline-event" style={{ top: `${Math.max(0, (Number(item.time.slice(0, 2)) - 7) * 52 + Number(item.time.slice(3, 5)) * 52 / 60)}px` }} onClick={(event) => { event.stopPropagation(); onEdit(item); }}><strong>{item.title}</strong><span>{formatDate(dateTimeOf(item), { hour: "numeric", minute: "2-digit" })}</span></button>)}
        </div>;
      })}
    </div>
  </div>;
}
