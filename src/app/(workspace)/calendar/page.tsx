"use client";

import React, { useState, useEffect, useCallback, useMemo, useRef } from "react";
import { useRouter } from "next/navigation";
import {
  DndContext,
  DragEndEvent,
  DragOverlay,
  PointerSensor,
  useSensor,
  useSensors,
} from "@dnd-kit/core";
import {
  Project,
  PersonalTask,
  CalendarEvent,
  FocusSession,
  KanbanCardWithDetails,
  UnifiedCalendarItem,
} from "@/types/database.types";
import dynamic from "next/dynamic";
import {
  getCalendarBootstrapAction,
  type CalendarBootstrapPayload,
} from "@/features/workspace/bootstrap-actions";
import { fetchRustBootstrapWithFallback } from "@/lib/rust-api/client";
import {
  getWorkspaceCache,
  readWorkspaceDiskCache,
  setWorkspaceCache,
} from "@/lib/cache/workspace-cache";
import {
  deleteCardAction,
  updateCardDetailsAction,
} from "@/features/boards/actions";
import {
  timeBlockItemAction,
  createCalendarEventAction,
  createPersonalTaskAction,
  updatePersonalTaskAction,
  updateCalendarEventAction,
  deletePersonalTaskAction,
} from "@/features/calendar/actions";
import {
  useUnifiedCalendar,
  CALENDAR_COLOR_PALETTE,
  CalendarSidebarLayers,
  CalendarHeaderToolbar,
  MonthGridView,
  getInitialCalendarSeed,
} from "@/features/calendar";
import type { ProposedTimeBlock } from "@/features/calendar/utils/auto-time-blocker";
import { WORKSPACE_DATA_CHANGED_EVENT } from "@/components/layout/workspace-events";

const TimeBlockingDayWeekView = dynamic(
  () =>
    import("@/features/calendar/components/time-blocking-day-week-view").then(
      (m) => m.TimeBlockingDayWeekView
    ),
  { ssr: false }
);

const EventTaskModal = dynamic(
  () =>
    import("@/features/calendar/components/event-task-modal").then(
      (m) => m.EventTaskModal
    ),
  { ssr: false }
);

const AutoTimeBlockModal = dynamic(
  () =>
    import("@/features/calendar/components/auto-time-block-modal").then(
      (m) => m.AutoTimeBlockModal
    ),
  { ssr: false }
);
import { enqueueOfflineMutation } from "@/lib/offline/sync-engine";
import { syncGoogleCalendarAction } from "@/features/integrations/actions";
import { POMODORO_SESSION_COMPLETED_EVENT } from "@/features/pomodoro/store/use-pomodoro-store";
import { useAuthUser } from "@/features/auth";
import {
  useLocalPersistentState,
  peekStoredItem,
  DEMO_STORAGE_KEYS,
} from "@/lib/offline/local-persistence";
import { isLocalDemoMode } from "@/lib/demo-mode";
import { Calendar as CalendarIcon, Clock, Loader2 } from "lucide-react";
import { toast } from "sonner";
import {
  format,
  parseISO,
  getHours,
  getMinutes,
  startOfMonth,
  endOfMonth,
  subDays,
  addDays,
  addMinutes,
  differenceInMinutes,
} from "date-fns";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";

const QUICK_START_PRESETS = ["08:00", "09:00", "14:00", "15:00", "20:00"] as const;
const QUICK_DURATION_OPTIONS = [
  { label: "15p", minutes: 15 },
  { label: "30p", minutes: 30 },
  { label: "45p", minutes: 45 },
  { label: "1h", minutes: 60 },
  { label: "1.5h", minutes: 90 },
  { label: "2h", minutes: 120 },
] as const;

function computeEndClock(dateStr: string, startClock: string, durationMins: number): string {
  try {
    const d = new Date(`${dateStr}T${startClock}:00`);
    if (isNaN(d.getTime())) return "10:00";
    const end = addMinutes(d, durationMins);
    const maxSameDay = new Date(`${dateStr}T23:59:00`);
    const clamped = end > maxSameDay ? maxSameDay : end;
    return format(clamped, "HH:mm");
  } catch {
    return "10:00";
  }
}

export default function CalendarPage() {
  const router = useRouter();
  const { user } = useAuthUser();
  const isDemo = isLocalDemoMode();

  const seed = useMemo(
    () => getInitialCalendarSeed(user?.id || "demo-calendar-user"),
    [user]
  );

  const [isLoading, setIsLoading] = useState(!isDemo);
  const [projects, setProjects] = useLocalPersistentState<Project[]>(
    DEMO_STORAGE_KEYS.BOARDS_PROJECTS,
    () => (isDemo ? seed.projects : [])
  );
  const [events, setEvents] = useLocalPersistentState<CalendarEvent[]>(
    DEMO_STORAGE_KEYS.CALENDAR_EVENTS,
    () => (isDemo ? seed.events : [])
  );
  const [tasks, setTasks] = useLocalPersistentState<PersonalTask[]>(
    DEMO_STORAGE_KEYS.CALENDAR_TASKS,
    () => (isDemo ? seed.tasks : [])
  );
  const [cards, setCards] = useLocalPersistentState<KanbanCardWithDetails[]>(
    DEMO_STORAGE_KEYS.BOARDS_CARDS,
    () => (isDemo ? seed.cards : [])
  );
  const [focusSessions, setFocusSessions] = useState<FocusSession[]>([]);

  // Modal State
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [isAutoBlockModalOpen, setIsAutoBlockModalOpen] = useState(false);
  const [modalEditItem, setModalEditItem] = useState<UnifiedCalendarItem | null>(null);
  const [modalDate, setModalDate] = useState<Date>(new Date());
  const [modalStartTime, setModalStartTime] = useState<string | undefined>(undefined);
  const [modalEndTime, setModalEndTime] = useState<string | undefined>(undefined);
  const [sidebarTab, setSidebarTab] = useLocalPersistentState<"layers" | "backlog">(
    "workspace_os_calendar_sidebar_tab",
    "backlog"
  );
  const [isMobileSidebarOpen, setIsMobileSidebarOpen] = useState(false);
  const [isSyncingGoogle, setIsSyncingGoogle] = useState(false);

  // Auto-clean up legacy demo tasks whose due_date was accidentally stamped with created_at
  useEffect(() => {
    if (!isDemo) return;
    if (!Array.isArray(tasks) || tasks.length === 0) return;
    let rescuedCount = 0;
    const cleaned = tasks.map((t) => {
      if (t.due_date && t.created_at) {
        const dueMs = new Date(t.due_date).getTime();
        const createdMs = new Date(t.created_at).getTime();
        if (!isNaN(dueMs) && !isNaN(createdMs) && Math.abs(dueMs - createdMs) < 5000) {
          rescuedCount++;
          return { ...t, due_date: null };
        }
      }
      return t;
    });
    if (rescuedCount > 0) {
      setTasks(cleaned);
      setSidebarTab("backlog");
    }
  }, [isDemo, tasks, setTasks, setSidebarTab]);

  // Active dragging item for DragOverlay
  const [activeDragItem, setActiveDragItem] = useState<{
    type: "card" | "task" | "scheduled-item";
    title: string;
    color?: string;
  } | null>(null);

  // Interactive Time-Picker Modal State when scheduling from "Chờ xếp lịch"
  const [pendingScheduleItem, setPendingScheduleItem] = useState<{
    type: "card" | "task";
    id: string;
    title: string;
    durationMinutes: number;
    color?: string;
  } | null>(null);
  const [pendingDate, setPendingDate] = useState<string>(() =>
    format(new Date(), "yyyy-MM-dd")
  );
  const [pendingStartTime, setPendingStartTime] = useState<string>("09:00");
  const [pendingDuration, setPendingDuration] = useState<number>(30);
  const [pendingEndTime, setPendingEndTime] = useState<string>("09:30");

  const openScheduleTimeBlockPicker = useCallback(
    (
      item: {
        type: "card" | "task";
        id: string;
        title: string;
        durationMinutes: number;
        color?: string;
      },
      targetDate: Date
    ) => {
      const dateStr = format(targetDate, "yyyy-MM-dd");
      const defaultStart = "09:00";
      const dur = item.durationMinutes || 30;
      setPendingScheduleItem(item);
      setPendingDate(dateStr);
      setPendingStartTime(defaultStart);
      setPendingDuration(dur);
      setPendingEndTime(computeEndClock(dateStr, defaultStart, dur));
    },
    []
  );

  // Unified Calendar Hook
  const {
    selectedDate,
    setSelectedDate,
    currentView,
    setCurrentView,
    showPersonal,
    enabledProjectIds,
    showReminders,
    showFocusLogs,
    togglePersonalLayer,
    toggleProjectLayer,
    toggleAllProjects,
    toggleReminders,
    toggleFocusLogs,
    goToToday,
    nextPeriod,
    prevPeriod,
    currentInterval,
    unifiedItems,
  } = useUnifiedCalendar({
    initialEvents: events,
    initialTasks: tasks,
    initialCards: cards,
    initialFocusSessions: focusSessions,
    projects,
  });

  const intervalStartIso = useMemo(
    () => subDays(currentInterval.start, 7).toISOString(),
    [currentInterval.start]
  );
  const intervalEndIso = useMemo(
    () => addDays(currentInterval.end, 7).toISOString(),
    [currentInterval.end]
  );

  const loadSeqRef = useRef(0);

  // Load Calendar Data for current visible interval (single round-trip + SWR cache)
  const loadData = useCallback(async () => {
    if (isLocalDemoMode()) {
      setIsLoading(false);
      return;
    }

    const cacheKey = `${intervalStartIso}|${intervalEndIso}`;
    const cached =
      getWorkspaceCache<CalendarBootstrapPayload>(user?.id, "calendar", cacheKey) ??
      readWorkspaceDiskCache<CalendarBootstrapPayload>(user?.id, "calendar", cacheKey);
    if (cached) {
      setProjects(cached.projects);
      setEvents(cached.events);
      setTasks(cached.tasks);
      setCards(cached.cards);
      setFocusSessions(cached.focusSessions);
      setIsLoading(false);
    }

    const seq = ++loadSeqRef.current;

    try {
      const qs = new URLSearchParams({
        start: intervalStartIso,
        end: intervalEndIso,
      });
      const res = await fetchRustBootstrapWithFallback<CalendarBootstrapPayload>(
        `/api/v1/bootstrap/calendar?${qs.toString()}`,
        () => getCalendarBootstrapAction(intervalStartIso, intervalEndIso)
      );
      if (seq !== loadSeqRef.current) return;

      if (res.success && res.data) {
        const d = res.data;
        setProjects(d.projects);
        setEvents(d.events);
        setTasks(d.tasks);
        setCards(d.cards);
        setFocusSessions(d.focusSessions);
        setWorkspaceCache<CalendarBootstrapPayload>(
          user?.id,
          "calendar",
          d,
          cacheKey
        );
      } else if (res.error) {
        toast.error(res.error);
      }
    } catch (err: any) {
      if (seq !== loadSeqRef.current) return;
      console.error("Lỗi khi tải dữ liệu Lịch:", err);
      toast.error("Không thể đồng bộ dữ liệu Lịch.");
    } finally {
      if (seq === loadSeqRef.current) {
        setIsLoading(false);
      }
    }
  }, [intervalStartIso, intervalEndIso, user?.id, setProjects, setEvents, setTasks, setCards]);

  useEffect(() => {
    if (!isLocalDemoMode()) {
      loadData();
    }
  }, [loadData]);

  // Load Focus Studio logs in Demo mode & keep synced when Pomodoro completes
  useEffect(() => {
    if (!isDemo || typeof window === "undefined") return;
    const syncDemoFocusLogs = () => {
      const stored = peekStoredItem<{ recentSessions?: FocusSession[] } | null>(
        DEMO_STORAGE_KEYS.POMODORO_ANALYTICS,
        null
      );
      setFocusSessions(Array.isArray(stored?.recentSessions) ? stored.recentSessions : []);
    };
    syncDemoFocusLogs();
    window.addEventListener(POMODORO_SESSION_COMPLETED_EVENT, syncDemoFocusLogs);
    window.addEventListener(WORKSPACE_DATA_CHANGED_EVENT, syncDemoFocusLogs);
    return () => {
      window.removeEventListener(POMODORO_SESSION_COMPLETED_EVENT, syncDemoFocusLogs);
      window.removeEventListener(WORKSPACE_DATA_CHANGED_EVENT, syncDemoFocusLogs);
    };
  }, [isDemo]);

  // Sync newly captured tasks/events from QuickCaptureModal in Production mode
  useEffect(() => {
    if (isLocalDemoMode() || typeof window === "undefined") return;
    const handleDataChanged = () => {
      loadData();
    };
    window.addEventListener(WORKSPACE_DATA_CHANGED_EVENT, handleDataChanged);
    return () => window.removeEventListener(WORKSPACE_DATA_CHANGED_EVENT, handleDataChanged);
  }, [loadData]);

  // Filter unscheduled backlog items
  const timeBlockedTaskIds = useMemo(
    () => new Set(events.map((e) => e.task_id).filter(Boolean) as string[]),
    [events]
  );
  const timeBlockedCardIds = useMemo(
    () => new Set(events.map((e) => e.card_id).filter(Boolean) as string[]),
    [events]
  );

  const unscheduledTasks = useMemo(
    () => tasks.filter((t) => t.status !== "done" && !t.due_date && !timeBlockedTaskIds.has(t.id)),
    [tasks, timeBlockedTaskIds]
  );
  const unscheduledCards = useMemo(
    () => cards.filter((c) => !c.is_completed && !c.due_date && !timeBlockedCardIds.has(c.id)),
    [cards, timeBlockedCardIds]
  );

  // Unfiltered timed items across ALL layers so Auto Time-Blocking never double-schedules over hidden layers
  const allScheduledItems = useMemo<UnifiedCalendarItem[]>(() => {
    const items: UnifiedCalendarItem[] = [];
    const projMap = new Map(projects.map((p) => [p.id, p]));
    const taskMap = new Map(tasks.map((t) => [t.id, t]));
    const cardMap = new Map(cards.map((c) => [c.id, c]));

    events.forEach((ev) => {
      const proj = ev.project_id ? projMap.get(ev.project_id) : undefined;
      const linkedTask = ev.task_id ? taskMap.get(ev.task_id) : undefined;
      const linkedCard = ev.card_id ? cardMap.get(ev.card_id) : undefined;
      const derivedCompleted = linkedTask
        ? linkedTask.status === "done"
        : linkedCard
          ? Boolean(linkedCard.is_completed)
          : false;
      items.push({
        id: `event-${ev.id}`,
        type: "event",
        title: ev.title,
        description: ev.description || "",
        start: ev.start_time,
        end: ev.end_time,
        isAllDay: ev.is_all_day,
        color: ev.color || proj?.color || "#3B82F6",
        projectId: ev.project_id,
        projectName: proj?.name,
        projectColor: proj?.color,
        cardId: ev.card_id,
        taskId: ev.task_id,
        isCompleted: derivedCompleted,
        rawEvent: ev,
      });
    });

    tasks.forEach((task) => {
      if (!task.due_date || timeBlockedTaskIds.has(task.id)) return;
      const parsedStart = parseISO(task.due_date);
      if (isNaN(parsedStart.getTime())) return;
      const proj = task.project_id ? projMap.get(task.project_id) : undefined;
      items.push({
        id: `task-${task.id}`,
        type: "task",
        title: task.title,
        description: task.description || "",
        start: parsedStart.toISOString(),
        end: new Date(
          parsedStart.getTime() + (task.estimated_minutes || 30) * 60000
        ).toISOString(),
        isAllDay: false,
        color: (task as any).color || proj?.color || "#10B981",
        priority: task.priority,
        status: task.status,
        projectId: task.project_id,
        projectName: proj?.name,
        projectColor: proj?.color,
        taskId: task.id,
        isCompleted: task.status === "done",
        rawTask: task,
      });
    });

    cards.forEach((card) => {
      if (!card.due_date || timeBlockedCardIds.has(card.id)) return;
      const parsedStart = parseISO(card.due_date);
      if (isNaN(parsedStart.getTime())) return;
      const proj = projMap.get(card.project_id);
      const durationSec = card.estimated_seconds || 3600;
      items.push({
        id: `card-${card.id}`,
        type: "card",
        title: card.title,
        description: card.description || "",
        start: parsedStart.toISOString(),
        end: new Date(parsedStart.getTime() + durationSec * 1000).toISOString(),
        isAllDay: false,
        color: (card as any).color || proj?.color || "#F59E0B",
        priority: card.priority,
        projectId: card.project_id,
        projectName: proj?.name || "Dự án",
        projectColor: proj?.color || "#f59e0b",
        cardId: card.id,
        isCompleted: card.is_completed,
        rawCard: card,
      });
    });

    return items;
  }, [events, tasks, cards, projects, timeBlockedTaskIds, timeBlockedCardIds]);

  const handleQuickAddBacklogTask = useCallback(
    async (title: string, durationMinutes = 30) => {
      const trimmed = title.trim();
      if (!trimmed) return;

      if (isLocalDemoMode()) {
        const nowIso = new Date().toISOString();
        const newTask: PersonalTask = {
          id: `task-${Date.now()}`,
          user_id: user?.id || "demo-calendar-user",
          project_id: null,
          title: trimmed,
          description: "",
          status: "todo",
          priority: "medium",
          due_date: null,
          reminder_at: null,
          estimated_minutes: durationMinutes,
          is_recurring: false,
          recurrence_rule: null,
          google_calendar_event_id: null,
          completed_at: null,
          created_at: nowIso,
          updated_at: nowIso,
        };
        setTasks((prev) => [newTask, ...prev]);
        toast.success(`Đã thêm "${newTask.title}" (${durationMinutes}p) vào Chờ xếp lịch!`);
        return;
      }

      if (typeof navigator !== "undefined" && !navigator.onLine) {
        const offlineId = crypto.randomUUID();
        const offlineNow = new Date().toISOString();
        const offlineTask: PersonalTask = {
          id: offlineId,
          user_id: user?.id || "",
          project_id: null,
          title: trimmed,
          description: "",
          status: "todo",
          priority: "medium",
          due_date: null,
          reminder_at: null,
          estimated_minutes: durationMinutes,
          is_recurring: false,
          recurrence_rule: null,
          google_calendar_event_id: null,
          completed_at: null,
          created_at: offlineNow,
          updated_at: offlineNow,
        };
        setTasks((prev) => [offlineTask, ...prev]);
        await enqueueOfflineMutation({
          userId: user?.id,
          entityType: "tasks",
          action: "INSERT",
          entityId: offlineId,
          payload: offlineTask as unknown as Record<string, unknown>,
        });
        toast.info("Đang ngoại tuyến — đã lưu việc vào hàng đợi đồng bộ!");
        return;
      }

      const res = await createPersonalTaskAction({
        title: trimmed,
        description: "",
        project_id: null,
        status: "todo",
        priority: "medium",
        due_date: null,
        estimated_minutes: durationMinutes,
        is_recurring: false,
        recurrence_rule: null,
      });
      if (!res.success || !res.task) {
        toast.error(res.error || "Không thể thêm việc vào hàng đợi.");
        return;
      }
      setTasks((prev) => [res.task!, ...prev]);
      toast.success(`Đã thêm "${res.task.title}" (${durationMinutes}p) vào Chờ xếp lịch!`);
    },
    [user, setTasks]
  );

  // Update Backlog Item Duration Badge ("15p -> 30p -> 45p -> 60p -> 90p -> 120p")
  const handleUpdateBacklogDuration = useCallback(
    async (item: { type: "card" | "task"; id: string; durationMinutes: number }) => {
      if (item.type === "task") {
        setTasks((prev) =>
          prev.map((t) =>
            t.id === item.id ? { ...t, estimated_minutes: item.durationMinutes } : t
          )
        );
        if (!isLocalDemoMode()) {
          if (typeof navigator !== "undefined" && !navigator.onLine) {
            await enqueueOfflineMutation({
              userId: user?.id,
              entityType: "tasks",
              action: "UPDATE",
              entityId: item.id,
              payload: {
                estimated_minutes: item.durationMinutes,
                updated_at: new Date().toISOString(),
              },
            });
            toast.info(`Đang ngoại tuyến — đã đưa cập nhật ${item.durationMinutes}p vào hàng đợi!`);
            return;
          }
          const res = await updatePersonalTaskAction(item.id, {
            estimated_minutes: item.durationMinutes,
          });
          if (!res.success) {
            toast.error(res.error || "Không thể cập nhật thời lượng.");
            loadData();
            return;
          }
        }
      } else {
        setCards((prev) =>
          prev.map((c) =>
            c.id === item.id
              ? { ...c, estimated_seconds: item.durationMinutes * 60 }
              : c
          )
        );
        if (!isLocalDemoMode()) {
          if (typeof navigator !== "undefined" && !navigator.onLine) {
            await enqueueOfflineMutation({
              userId: user?.id,
              entityType: "cards",
              action: "UPDATE",
              entityId: item.id,
              payload: {
                estimated_seconds: item.durationMinutes * 60,
                updated_at: new Date().toISOString(),
              },
            });
            toast.info(`Đang ngoại tuyến — đã đưa cập nhật ${item.durationMinutes}p vào hàng đợi!`);
            return;
          }
          const res = await updateCardDetailsAction(item.id, {
            estimated_seconds: item.durationMinutes * 60,
          });
          if (!res.success) {
            toast.error(res.error || "Không thể cập nhật thời lượng.");
            loadData();
            return;
          }
        }
      }
      toast.success(`Đã đổi thời lượng dự kiến thành ${item.durationMinutes} phút`);
    },
    [setTasks, setCards, loadData, user?.id]
  );

  // Delete Backlog Item Handler ("Xóa công việc khỏi hàng đợi")
  const handleDeleteBacklogItem = useCallback(
    async (item: { type: "card" | "task"; id: string; title: string }) => {
      if (isLocalDemoMode()) {
        if (item.type === "task") {
          setTasks((prev) => prev.filter((t) => t.id !== item.id));
          setEvents((prev) => prev.filter((ev) => ev.task_id !== item.id));
        } else {
          setCards((prev) => prev.filter((c) => c.id !== item.id));
          setEvents((prev) => prev.filter((ev) => ev.card_id !== item.id));
        }
        toast.success("Đã xóa công việc khỏi hàng đợi");
        return;
      }

      if (typeof navigator !== "undefined" && !navigator.onLine) {
        if (item.type === "task") {
          setTasks((prev) => prev.filter((t) => t.id !== item.id));
          await enqueueOfflineMutation({
            userId: user?.id,
            entityType: "tasks",
            action: "DELETE",
            entityId: item.id,
            payload: {},
          });
        } else {
          setCards((prev) => prev.filter((c) => c.id !== item.id));
          await enqueueOfflineMutation({
            userId: user?.id,
            entityType: "cards",
            action: "DELETE",
            entityId: item.id,
            payload: {},
          });
        }
        toast.info("Đang ngoại tuyến — đã xếp thao tác xóa vào hàng đợi đồng bộ!");
        return;
      }

      try {
        if (item.type === "task") {
          const res = await deletePersonalTaskAction(item.id);
          if (!res.success) {
            toast.error(res.error || "Không thể xóa công việc.");
            return;
          }
          setTasks((prev) => prev.filter((t) => t.id !== item.id));
        } else {
          const res = await deleteCardAction(item.id);
          if (!res.success) {
            toast.error(res.error || "Không thể xóa thẻ dự án.");
            return;
          }
          setCards((prev) => prev.filter((c) => c.id !== item.id));
        }
        toast.success("Đã xóa công việc khỏi hàng đợi");
      } catch {
        toast.error("Không thể xóa công việc.");
      }
    },
    [setTasks, setCards, setEvents, user?.id]
  );
  // DnD Sensors (5px distance constraint)
  const sensors = useSensors(
    useSensor(PointerSensor, {
      activationConstraint: {
        distance: 5,
      },
    })
  );

  // Shared Time-Blocking / Quick Schedule Handler
  const scheduleBacklogItem = useCallback(
    async (
      item: {
        type: "card" | "task";
        id: string;
        title: string;
        durationMinutes: number;
        color?: string;
      },
      slotDate: Date
    ) => {
      const { type, id, title, durationMinutes, color } = item;

      if (isLocalDemoMode()) {
        const matchedCard = type === "card" ? cards.find((c) => c.id === id) : undefined;
        const matchedTask = type === "task" ? tasks.find((t) => t.id === id) : undefined;
        const targetProjectId =
          type === "card"
            ? matchedCard?.project_id || null
            : matchedTask?.project_id || null;

        const newEvent: CalendarEvent = {
          id: `ev-${Date.now()}`,
          user_id: user?.id || "demo-calendar-user",
          project_id: targetProjectId,
          card_id: type === "card" ? id : null,
          task_id: type === "task" ? id : null,
          title,
          description: matchedCard?.description || matchedTask?.description || "",
          start_time: slotDate.toISOString(),
          end_time: new Date(
            slotDate.getTime() + (durationMinutes || 60) * 60000
          ).toISOString(),
          is_all_day: false,
          color: color || "#3b82f6",
          location: null,
          google_calendar_event_id: null,
          sync_status: "local",
          created_at: new Date().toISOString(),
          updated_at: new Date().toISOString(),
        };
        setEvents((prev) => [...prev, newEvent]);
        if (type === "task") {
          setTasks((prev) =>
            prev.map((t) =>
              t.id === id
                ? {
                    ...t,
                    due_date: slotDate.toISOString(),
                    estimated_minutes: durationMinutes || t.estimated_minutes || 30,
                  }
                : t
            )
          );
        } else if (type === "card") {
          setCards((prev) =>
            prev.map((c) =>
              c.id === id
                ? {
                    ...c,
                    due_date: slotDate.toISOString(),
                    estimated_seconds: (durationMinutes || 60) * 60,
                  }
                : c
            )
          );
        }
        toast.success(
          `Đã xếp lịch cho "${title}" (${format(slotDate, "HH:mm")} - ${format(
            addMinutes(slotDate, durationMinutes || 60),
            "HH:mm, dd/MM"
          )})!`
        );
        return;
      }

      if (typeof navigator !== "undefined" && !navigator.onLine) {
        const matchedCard = type === "card" ? cards.find((c) => c.id === id) : undefined;
        const matchedTask = type === "task" ? tasks.find((t) => t.id === id) : undefined;
        const targetProjectId =
          type === "card"
            ? matchedCard?.project_id || null
            : matchedTask?.project_id || null;
        const offlineEventId = crypto.randomUUID();
        const offlineNow = new Date().toISOString();
        const offlineEvent: CalendarEvent = {
          id: offlineEventId,
          user_id: user?.id || "",
          project_id: targetProjectId,
          card_id: type === "card" ? id : null,
          task_id: type === "task" ? id : null,
          title,
          description: matchedCard?.description || matchedTask?.description || "",
          start_time: slotDate.toISOString(),
          end_time: new Date(
            slotDate.getTime() + (durationMinutes || 60) * 60000
          ).toISOString(),
          is_all_day: false,
          color: color || "#3b82f6",
          location: null,
          google_calendar_event_id: null,
          sync_status: "pending",
          created_at: offlineNow,
          updated_at: offlineNow,
        };
        setEvents((prev) => [...prev, offlineEvent]);
        await enqueueOfflineMutation({
          userId: user?.id,
          entityType: "calendar_events",
          action: "INSERT",
          entityId: offlineEventId,
          payload: offlineEvent as unknown as Record<string, unknown>,
        });
        if (type === "task") {
          setTasks((prev) =>
            prev.map((t) =>
              t.id === id
                ? {
                    ...t,
                    due_date: slotDate.toISOString(),
                    estimated_minutes: durationMinutes || t.estimated_minutes || 30,
                  }
                : t
            )
          );
          await enqueueOfflineMutation({
            userId: user?.id,
            entityType: "tasks",
            action: "UPDATE",
            entityId: id,
            payload: {
              due_date: slotDate.toISOString(),
              estimated_minutes: durationMinutes || 30,
              updated_at: offlineNow,
            },
          });
        } else if (type === "card") {
          setCards((prev) =>
            prev.map((c) =>
              c.id === id
                ? {
                    ...c,
                    due_date: slotDate.toISOString(),
                    estimated_seconds: (durationMinutes || 60) * 60,
                  }
                : c
            )
          );
          await enqueueOfflineMutation({
            userId: user?.id,
            entityType: "cards",
            action: "UPDATE",
            entityId: id,
            payload: {
              due_date: slotDate.toISOString(),
              estimated_seconds: (durationMinutes || 60) * 60,
              updated_at: offlineNow,
            },
          });
        }
        toast.info("Đang ngoại tuyến — đã lưu khối giờ vào hàng đợi đồng bộ!");
        return;
      }

      try {
        const matchedCard = type === "card" ? cards.find((c) => c.id === id) : undefined;
        const matchedTask = type === "task" ? tasks.find((t) => t.id === id) : undefined;
        const targetProjectId =
          type === "card"
            ? matchedCard?.project_id || null
            : matchedTask?.project_id || null;

        const res = await timeBlockItemAction({
          type,
          id,
          title,
          start_time: slotDate.toISOString(),
          duration_minutes: durationMinutes || 60,
          color,
          project_id: targetProjectId,
        });

        if (res.success && res.event) {
          toast.success(
            `Đã xếp lịch cho "${title}" vào lúc ${format(slotDate, "HH:mm, dd/MM")}!`
          );
          setEvents((prev) => [...prev, res.event!]);
          if (type === "task") {
            setTasks((prev) =>
              prev.map((t) =>
                t.id === id
                  ? {
                      ...t,
                      due_date: slotDate.toISOString(),
                      estimated_minutes: durationMinutes || t.estimated_minutes || 30,
                    }
                  : t
              )
            );
          } else if (type === "card") {
            setCards((prev) =>
              prev.map((c) =>
                c.id === id
                  ? {
                      ...c,
                      due_date: slotDate.toISOString(),
                      estimated_seconds: (durationMinutes || 60) * 60,
                    }
                  : c
              )
            );
          }
        } else {
          toast.error(res.error || "Không thể khoá giờ.");
        }
      } catch {
        toast.error("Lỗi khi time-blocking.");
      }
    },
    [cards, tasks, user, setEvents, setTasks, setCards]
  );

  // Interactive Drag-to-Move & Top/Bottom Edge Resize Handler for Scheduled Calendar Blocks
  const handleEventTimeUpdated = useCallback(
    async (item: UnifiedCalendarItem, newStart: Date, newEnd: Date) => {
      const startIso = newStart.toISOString();
      const endIso = newEnd.toISOString();
      const durationMins = Math.max(5, differenceInMinutes(newEnd, newStart) || 30);
      const nowIso = new Date().toISOString();

      if (item.rawEvent) {
        const evId = item.rawEvent.id;
        setEvents((prev) =>
          prev.map((ev) =>
            ev.id === evId
              ? { ...ev, start_time: startIso, end_time: endIso, updated_at: nowIso }
              : ev
          )
        );
      }

      if (item.taskId || item.rawTask) {
        const targetTaskId = item.taskId || item.rawTask!.id;
        setTasks((prev) =>
          prev.map((t) =>
            t.id === targetTaskId
              ? {
                  ...t,
                  due_date: startIso,
                  estimated_minutes: durationMins,
                  updated_at: nowIso,
                }
              : t
          )
        );
        if (!item.rawEvent) {
          setEvents((prev) =>
            prev.map((ev) =>
              ev.task_id === targetTaskId
                ? { ...ev, start_time: startIso, end_time: endIso, updated_at: nowIso }
                : ev
            )
          );
        }
      }

      if (item.cardId || item.rawCard) {
        const targetCardId = item.cardId || item.rawCard!.id;
        setCards((prev) =>
          prev.map((c) =>
            c.id === targetCardId
              ? {
                  ...c,
                  due_date: startIso,
                  estimated_seconds: durationMins * 60,
                  updated_at: nowIso,
                }
              : c
          )
        );
        if (!item.rawEvent) {
          setEvents((prev) =>
            prev.map((ev) =>
              ev.card_id === targetCardId
                ? { ...ev, start_time: startIso, end_time: endIso, updated_at: nowIso }
                : ev
            )
          );
        }
      }

      if (!isLocalDemoMode()) {
        if (typeof navigator !== "undefined" && !navigator.onLine) {
          if (item.rawEvent) {
            await enqueueOfflineMutation({
              userId: user?.id,
              entityType: "calendar_events",
              action: "UPDATE",
              entityId: item.rawEvent.id,
              payload: { start_time: startIso, end_time: endIso, updated_at: nowIso },
            });
          }
          if (item.taskId || item.rawTask) {
            await enqueueOfflineMutation({
              userId: user?.id,
              entityType: "tasks",
              action: "UPDATE",
              entityId: item.taskId || item.rawTask!.id,
              payload: { due_date: startIso, estimated_minutes: durationMins, updated_at: nowIso },
            });
          }
          if (item.cardId || item.rawCard) {
            await enqueueOfflineMutation({
              userId: user?.id,
              entityType: "cards",
              action: "UPDATE",
              entityId: item.cardId || item.rawCard!.id,
              payload: {
                due_date: startIso,
                estimated_seconds: durationMins * 60,
                updated_at: nowIso,
              },
            });
          }
          toast.info("Đang ngoại tuyến — đã đưa cập nhật khung giờ vào hàng đợi đồng bộ!");
          return;
        }

        const ops: Promise<{ success: boolean; error?: string }>[] = [];
        if (item.rawEvent) {
          ops.push(
            updateCalendarEventAction(item.rawEvent.id, {
              start_time: startIso,
              end_time: endIso,
            })
          );
        }
        if (item.taskId || item.rawTask) {
          ops.push(
            updatePersonalTaskAction(item.taskId || item.rawTask!.id, {
              due_date: startIso,
              estimated_minutes: durationMins,
            })
          );
        }
        if (item.cardId || item.rawCard) {
          ops.push(
            updateCardDetailsAction(item.cardId || item.rawCard!.id, {
              due_date: startIso,
              estimated_seconds: durationMins * 60,
            })
          );
        }
        const results = await Promise.all(ops);
        const failed = results.find((r) => !r.success);
        if (failed) {
          toast.error(failed.error || "Không thể lưu thay đổi khung giờ.");
          loadData();
          return;
        }
      }

      toast.success(
        `Đã cập nhật khung giờ: ${format(newStart, "HH:mm")} - ${format(
          newEnd,
          "HH:mm, dd/MM"
        )}`
      );
    },
    [setEvents, setTasks, setCards, loadData, user?.id]
  );

  // Quick 1-Click Color Swatch Handler for Calendar Events / Tasks / Cards
  const handleUpdateItemColor = useCallback(
    async (item: UnifiedCalendarItem, newColor: string) => {
      const nowIso = new Date().toISOString();

      if (item.rawEvent) {
        const evId = item.rawEvent.id;
        setEvents((prev) =>
          prev.map((ev) =>
            ev.id === evId ? { ...ev, color: newColor, updated_at: nowIso } : ev
          )
        );
      }

      if (item.taskId || item.rawTask) {
        const targetTaskId = item.taskId || item.rawTask!.id;
        setTasks((prev) =>
          prev.map((t) =>
            t.id === targetTaskId
              ? ({ ...t, color: newColor, updated_at: nowIso } as PersonalTask)
              : t
          )
        );
        if (!item.rawEvent) {
          setEvents((prev) =>
            prev.map((ev) =>
              ev.task_id === targetTaskId
                ? { ...ev, color: newColor, updated_at: nowIso }
                : ev
            )
          );
        }
      }

      if (item.cardId || item.rawCard) {
        const targetCardId = item.cardId || item.rawCard!.id;
        setCards((prev) =>
          prev.map((c) =>
            c.id === targetCardId
              ? ({ ...c, color: newColor, updated_at: nowIso } as KanbanCardWithDetails)
              : c
          )
        );
        if (!item.rawEvent) {
          setEvents((prev) =>
            prev.map((ev) =>
              ev.card_id === targetCardId
                ? { ...ev, color: newColor, updated_at: nowIso }
                : ev
            )
          );
        }
      }

      if (!isLocalDemoMode() && item.rawEvent) {
        if (typeof navigator !== "undefined" && !navigator.onLine) {
          await enqueueOfflineMutation({
            userId: user?.id,
            entityType: "calendar_events",
            action: "UPDATE",
            entityId: item.rawEvent.id,
            payload: { color: newColor, updated_at: nowIso },
          });
          toast.info("Đang ngoại tuyến — đã xếp đổi màu vào hàng đợi đồng bộ!");
          return;
        }
        const res = await updateCalendarEventAction(item.rawEvent.id, { color: newColor });
        if (!res.success) {
          toast.error(res.error || "Không thể đổi màu sự kiện.");
          loadData();
          return;
        }
      }

      toast.success("Đã đổi màu thẻ lịch!");
    },
    [setEvents, setTasks, setCards, loadData, user?.id]
  );

  // DnD Drag End: Time-Blocking Drop Handler
  const handleDragEnd = async (event: DragEndEvent) => {
    const { active, over } = event;
    setActiveDragItem(null);

    if (!over) return;

    const activeData = active.data.current;
    const overData = over.data.current;

    // Support dropping onto any Month Day Cell or Week/Day Time Slot
    if (!activeData?.type || !overData?.date) return;

    // Case 1: Dragging an already-scheduled calendar pill in Month view onto another day cell
    if (activeData.type === "scheduled-item" && activeData.item) {
      const movedItem = activeData.item as UnifiedCalendarItem;
      const oldStart =
        typeof movedItem.start === "string" ? parseISO(movedItem.start) : movedItem.start;
      const oldEnd =
        typeof movedItem.end === "string" ? parseISO(movedItem.end) : movedItem.end;
      const durationMins = Math.max(15, differenceInMinutes(oldEnd, oldStart) || 30);

      const newStart = new Date(overData.date);
      if (overData.dropSource === "month") {
        newStart.setHours(getHours(oldStart), getMinutes(oldStart), 0, 0);
      } else {
        newStart.setHours(
          overData.hour ?? getHours(oldStart),
          overData.minute ?? getMinutes(oldStart),
          0,
          0
        );
      }
      const newEnd = addMinutes(newStart, durationMins);

      if (newStart.getTime() !== oldStart.getTime()) {
        handleEventTimeUpdated(movedItem, newStart, newEnd);
      }
      return;
    }

    const { type, id, title, durationMinutes, color } = activeData;
    const { date, hour, minute, dropSource } = overData;

    // If dropped onto a day cell in Month View -> open custom Time-Block Picker Modal
    if (dropSource === "month") {
      openScheduleTimeBlockPicker(
        {
          type,
          id,
          title,
          durationMinutes: durationMinutes || 30,
          color,
        },
        new Date(date)
      );
      return;
    }

    // If dropped onto a specific hour row in Week or Day View -> snap directly to that hour slot!
    const slotDate = new Date(date);
    slotDate.setHours(hour ?? 9, minute ?? 0, 0, 0);

    await scheduleBacklogItem(
      {
        type,
        id,
        title,
        durationMinutes: durationMinutes || 30,
        color,
      },
      slotDate
    );
  };

  // Quick-Schedule Button Handler -> opens custom Time-Block Picker Modal
  const handleQuickScheduleItem = (item: {
    type: "card" | "task";
    id: string;
    title: string;
    durationMinutes: number;
    color?: string;
  }) => {
    openScheduleTimeBlockPicker(item, selectedDate);
  };

  const handleConfirmPendingSchedule = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!pendingScheduleItem || !pendingDate || !pendingStartTime) return;

    const slotDate = new Date(`${pendingDate}T${pendingStartTime}:00`);
    if (isNaN(slotDate.getTime())) {
      toast.error("Ngày hoặc giờ bắt đầu không hợp lệ.");
      return;
    }

    let finalDuration = pendingDuration || pendingScheduleItem.durationMinutes || 30;
    if (pendingEndTime) {
      const endD = new Date(`${pendingDate}T${pendingEndTime}:00`);
      const diff = differenceInMinutes(endD, slotDate);
      if (diff > 0) {
        finalDuration = diff;
      }
    }

    const itemToSchedule = {
      ...pendingScheduleItem,
      durationMinutes: finalDuration,
    };
    setPendingScheduleItem(null);
    await scheduleBacklogItem(itemToSchedule, slotDate);
  };

  // Open modal for new item on a specific day/slot (clamping 23:00/23:30 end times to 23:59 same day)
  const handleSlotClick = (date: Date, hour: number, minute: number) => {
    const startD = new Date(date);
    startD.setHours(hour, minute, 0, 0);
    const maxSameDay = new Date(date);
    maxSameDay.setHours(23, 59, 0, 0);
    const candidateEnd = addMinutes(startD, 60);
    const endD = candidateEnd > maxSameDay ? maxSameDay : candidateEnd;

    setModalDate(date);
    setModalStartTime(format(startD, "yyyy-MM-dd'T'HH:mm"));
    setModalEndTime(format(endD, "yyyy-MM-dd'T'HH:mm"));
    setModalEditItem(null);
    setIsModalOpen(true);
  };

  const handleRangeSelect = (startD: Date, endD: Date) => {
    setModalDate(startD);
    setModalStartTime(format(startD, "yyyy-MM-dd'T'HH:mm"));
    setModalEndTime(format(endD, "yyyy-MM-dd'T'HH:mm"));
    setModalEditItem(null);
    setIsModalOpen(true);
  };

  const handleSyncGoogleCalendar = async () => {
    if (isSyncingGoogle) return;
    setIsSyncingGoogle(true);
    try {
      if (isDemo) {
        const nowIso = new Date().toISOString();
        setEvents((prev) =>
          prev.map((ev) => ({
            ...ev,
            google_calendar_event_id: ev.google_calendar_event_id || `mock-gcal-${ev.id}`,
            sync_status: "synced",
            updated_at: nowIso,
          }))
        );
        toast.success("Đã đồng bộ 2 chiều Google Calendar (Demo Mode)!");
        return;
      }

      const res = await syncGoogleCalendarAction("both");
      if (res.success) {
        toast.success(res.message || "Đồng bộ Google Calendar 2 chiều thành công!");
        await loadData();
      } else {
        toast.error(res.message || "Đồng bộ Google Calendar gặp lỗi.");
      }
    } catch {
      toast.error("Không thể đồng bộ Google Calendar lúc này.");
    } finally {
      setIsSyncingGoogle(false);
    }
  };

  const handleExportIcs = async () => {
    if (events.length === 0) {
      toast.info("Chưa có sự kiện lịch nào để xuất .ics.");
      return;
    }
    const { buildIcsCalendar, downloadIcsFile } = await import(
      "@/features/calendar/utils/ics-utils"
    );
    const content = buildIcsCalendar(events);
    downloadIcsFile(content);
    toast.success(`Đã xuất ${events.length} sự kiện ra tệp .ics!`);
  };

  const handleImportIcsFile = async (file: File) => {
    try {
      const [raw, { parseIcsCalendar }] = await Promise.all([
        file.text(),
        import("@/features/calendar/utils/ics-utils"),
      ]);
      const parsed = parseIcsCalendar(raw);
      if (parsed.length === 0) {
        toast.warning("Không tìm thấy sự kiện VEVENT hợp lệ trong tệp .ics.");
        return;
      }

      const existingKeys = new Set(
        events.map(
          (ev) =>
            `${ev.title.trim().toLowerCase()}|${new Date(ev.start_time).toISOString().slice(0, 16)}`
        )
      );

      let imported = 0;
      let skippedDup = 0;
      const nowIso = new Date().toISOString();
      const demoNewEvents: CalendarEvent[] = [];

      for (const item of parsed) {
        const key = `${item.title.trim().toLowerCase()}|${new Date(item.startTime).toISOString().slice(0, 16)}`;
        if (existingKeys.has(key)) {
          skippedDup++;
          continue;
        }
        existingKeys.add(key);

        if (isDemo) {
          demoNewEvents.push({
            id: `ev-ics-${Date.now()}-${imported}-${Math.random().toString(36).slice(2, 6)}`,
            user_id: user?.id || "demo-calendar-user",
            project_id: null,
            card_id: null,
            task_id: null,
            title: item.title,
            description: item.description || "",
            start_time: item.startTime,
            end_time: item.endTime,
            is_all_day: item.isAllDay,
            color: "#3b82f6",
            location: item.location || null,
            google_calendar_event_id: null,
            sync_status: "local",
            created_at: nowIso,
            updated_at: nowIso,
          });
          imported++;
        } else {
          const res = await createCalendarEventAction({
            title: item.title,
            description: item.description || "",
            start_time: item.startTime,
            end_time: item.endTime,
            is_all_day: item.isAllDay,
            color: "#3b82f6",
            location: item.location || null,
            project_id: null,
          });
          if (res.success && res.event) {
            imported++;
          }
        }
      }

      if (isDemo && demoNewEvents.length > 0) {
        setEvents((prev) => [...prev, ...demoNewEvents]);
      } else if (!isDemo && imported > 0) {
        await loadData();
      }

      if (imported > 0) {
        toast.success(
          skippedDup > 0
            ? `Đã nhập ${imported} sự kiện từ .ics (bỏ qua ${skippedDup} sự kiện trùng).`
            : `Đã nhập ${imported} sự kiện từ tệp .ics!`
        );
      } else {
        toast.info(`Toàn bộ ${skippedDup} sự kiện trong tệp đã tồn tại trên lịch.`);
      }
    } catch {
      toast.error("Không thể đọc tệp .ics.");
    }
  };

  const handleDayClick = (date: Date) => {
    setModalDate(date);
    setModalStartTime(format(date, "yyyy-MM-dd'T'09:00"));
    setModalEndTime(format(date, "yyyy-MM-dd'T'10:00"));
    setModalEditItem(null);
    setIsModalOpen(true);
  };

  const handleItemClick = (item: UnifiedCalendarItem) => {
    if (item.id.startsWith("focus-")) {
      router.push("/pomodoro");
      return;
    }
    setModalEditItem(item);
    setIsModalOpen(true);
  };

  const handleApplyAutoTimeBlocks = async (blocks: ProposedTimeBlock[]) => {
    if (blocks.length === 0) return;

    if (isDemo) {
      const nowIso = new Date().toISOString();
      const newEvents: CalendarEvent[] = [];
      const taskDueMap = new Map<string, string>();
      const cardDueMap = new Map<string, string>();

      for (const b of blocks) {
        const startIso = b.start.toISOString();
        const endIso = b.end.toISOString();
        newEvents.push({
          id: `ev-auto-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          user_id: user?.id || "demo-calendar-user",
          project_id: b.projectId,
          card_id: b.itemType === "card" ? b.itemId : null,
          task_id: b.itemType === "task" ? b.itemId : null,
          title: b.title,
          description: "Tự động xếp lịch (Smart Time-Blocking)",
          start_time: startIso,
          end_time: endIso,
          is_all_day: false,
          color: b.color,
          location: null,
          google_calendar_event_id: null,
          sync_status: "local",
          created_at: nowIso,
          updated_at: nowIso,
        });
        if (b.itemType === "task") taskDueMap.set(b.itemId, startIso);
        else cardDueMap.set(b.itemId, startIso);
      }

      setEvents((prev) => [...prev, ...newEvents]);
      if (taskDueMap.size > 0) {
        setTasks((prev) =>
          prev.map((t) => (taskDueMap.has(t.id) ? { ...t, due_date: taskDueMap.get(t.id)! } : t))
        );
      }
      if (cardDueMap.size > 0) {
        setCards((prev) =>
          prev.map((c) => (cardDueMap.has(c.id) ? { ...c, due_date: cardDueMap.get(c.id)! } : c))
        );
      }
      if (currentView === "month") setCurrentView("day");
      toast.success(`Đã tự động xếp ${blocks.length} khối công việc vào lịch!`);
      return;
    }

    let okCount = 0;
    for (const b of blocks) {
      const res = await timeBlockItemAction({
        id: b.itemId,
        title: b.title,
        start_time: b.start.toISOString(),
        type: b.itemType,
        duration_minutes: b.durationMinutes,
        project_id: b.projectId,
        color: b.color,
      });
      if (res.success) okCount++;
    }

    if (okCount > 0) {
      if (currentView === "month") setCurrentView("day");
      toast.success(`Đã tự động xếp ${okCount}/${blocks.length} khối công việc vào lịch!`);
      await loadData();
    } else {
      toast.error("Không thể lưu các khối lịch tự động.");
    }
  };

  if (isLoading) {
    return (
      <div className="flex h-[calc(100vh-140px)] w-full items-center justify-center">
        <div className="flex flex-col items-center gap-3">
          <Loader2 className="h-8 w-8 animate-spin text-primary" />
          <p className="text-sm font-medium text-muted-foreground">
            Đang khởi động Lịch Đa Tầng Hợp Nhất...
          </p>
        </div>
      </div>
    );
  }

  return (
    <DndContext
      id="calendar-dnd-context"
      sensors={sensors}
      onDragStart={(e) => {
        const d = e.active.data.current;
        if (d?.title) {
          setActiveDragItem({ type: d.type, title: d.title, color: d.color });
        }
      }}
      onDragEnd={handleDragEnd}
    >
      <div className="flex flex-col h-auto lg:h-[calc(100dvh-3rem)] w-full gap-2.5">
        {/* Top Header & Toolbar */}
        <CalendarHeaderToolbar
          currentView={currentView}
          onViewChange={setCurrentView}
          selectedDate={selectedDate}
          onGoToToday={goToToday}
          onNextPeriod={nextPeriod}
          onPrevPeriod={prevPeriod}
          onOpenAutoTimeBlock={() => setIsAutoBlockModalOpen(true)}
          onSyncGoogleCalendar={handleSyncGoogleCalendar}
          isSyncingGoogle={isSyncingGoogle}
          onExportIcs={handleExportIcs}
          onImportIcsFile={handleImportIcsFile}
          backlogCount={unscheduledTasks.length + unscheduledCards.length}
          isSidebarOpen={isMobileSidebarOpen}
          onToggleSidebar={() => setIsMobileSidebarOpen((prev) => !prev)}
          onOpenCreateModal={() => {
            setModalDate(selectedDate);
            setModalStartTime(undefined);
            setModalEndTime(undefined);
            setModalEditItem(null);
            setIsModalOpen(true);
          }}
          onItemCreated={(itemType) => {
            if (itemType === "backlog_task") {
              setSidebarTab("backlog");
            }
            loadData();
          }}
        />

        {/* Main Content: Sidebar Layers + View Area */}
        <div className="flex-1 flex flex-col lg:flex-row gap-3 overflow-visible lg:overflow-hidden min-h-0">
          {/* Left Sidebar: Mini Calendar + Layers Checkboxes + Unscheduled Drawer */}
          <CalendarSidebarLayers
            className={cn(isMobileSidebarOpen ? "flex" : "hidden", "lg:flex")}
            selectedDate={selectedDate}
            onSelectDate={setSelectedDate}
            showPersonal={showPersonal}
            onTogglePersonal={togglePersonalLayer}
            projects={projects}
            enabledProjectIds={enabledProjectIds}
            onToggleProject={toggleProjectLayer}
            onToggleAllProjects={toggleAllProjects}
            showReminders={showReminders}
            onToggleReminders={toggleReminders}
            showFocusLogs={showFocusLogs}
            onToggleFocusLogs={toggleFocusLogs}
            unscheduledTasks={unscheduledTasks}
            unscheduledCards={unscheduledCards}
            onQuickScheduleItem={handleQuickScheduleItem}
            onDeleteBacklogItem={handleDeleteBacklogItem}
            onUpdateBacklogDuration={handleUpdateBacklogDuration}
            onQuickAddBacklogTask={handleQuickAddBacklogTask}
            activeTab={sidebarTab}
            onActiveTabChange={setSidebarTab}
            onOpenCreateModal={() => {
              setModalDate(selectedDate);
              setModalStartTime(undefined);
              setModalEndTime(undefined);
              setModalEditItem(null);
              setIsModalOpen(true);
            }}
          />

          {/* Right Main Calendar Grid */}
          <div className="flex-1 min-w-0 h-[640px] lg:h-full overflow-hidden">
            {currentView === "month" ? (
              <MonthGridView
                selectedDate={selectedDate}
                items={unifiedItems}
                onSelectDate={setSelectedDate}
                onItemClick={handleItemClick}
                onDayClick={handleDayClick}
                onUpdateItemColor={handleUpdateItemColor}
              />
            ) : (
              <TimeBlockingDayWeekView
                selectedDate={selectedDate}
                viewMode={currentView}
                items={unifiedItems}
                onItemClick={handleItemClick}
                onSlotClick={handleSlotClick}
                onRangeSelect={handleRangeSelect}
                onEventTimeUpdated={handleEventTimeUpdated}
                onUpdateItemColor={handleUpdateItemColor}
              />
            )}
          </div>
        </div>

        {/* Modal: Create/Edit Event or Task */}
        <EventTaskModal
          isOpen={isModalOpen}
          onClose={() => setIsModalOpen(false)}
          selectedDate={modalDate}
          initialStartTime={modalStartTime}
          initialEndTime={modalEndTime}
          editItem={modalEditItem}
          projects={projects}
          onSaved={loadData}
          onMovedToBacklog={() => setSidebarTab("backlog")}
        />

        {/* Modal: Smart Auto Time-Blocking */}
        <AutoTimeBlockModal
          open={isAutoBlockModalOpen}
          onOpenChange={setIsAutoBlockModalOpen}
          targetDate={selectedDate}
          existingItems={allScheduledItems}
          tasks={unscheduledTasks}
          cards={unscheduledCards}
          onApplyPlan={handleApplyAutoTimeBlocks}
        />

        {/* Modal: Chọn Khung Giờ Xếp Lịch (Schedule Time-Block from Backlog) */}
        <Dialog
          open={Boolean(pendingScheduleItem)}
          onOpenChange={(open) => {
            if (!open) setPendingScheduleItem(null);
          }}
        >
          <DialogContent className="sm:max-w-md">
            <DialogHeader>
              <DialogTitle className="text-base font-bold flex items-center gap-2">
                <Clock className="h-4 w-4 text-primary" />
                <span>Chọn Khung Giờ Xếp Lịch</span>
              </DialogTitle>
              <DialogDescription className="sr-only">
                Chọn ngày, giờ bắt đầu, giờ kết thúc, thời lượng và màu sắc để xếp lịch công việc.
              </DialogDescription>
            </DialogHeader>

            {pendingScheduleItem && (
              <form onSubmit={handleConfirmPendingSchedule} className="space-y-4 pt-1">
                {/* Item Summary */}
                <div className="p-2.5 rounded-lg border bg-muted/30 flex items-center gap-2.5">
                  <span
                    className="h-2.5 w-2.5 rounded-full shrink-0"
                    style={{ backgroundColor: pendingScheduleItem.color || "#10b981" }}
                  />
                  <div className="min-w-0 flex-1">
                    <p className="text-xs font-bold text-foreground truncate">
                      {pendingScheduleItem.title}
                    </p>
                    <p className="text-[10px] text-muted-foreground">
                      {pendingScheduleItem.type === "card"
                        ? "Thẻ dự án Kanban"
                        : "Nhiệm vụ cá nhân"}
                    </p>
                  </div>
                </div>

                {/* Date Input */}
                <div className="space-y-1.5">
                  <label className="text-xs font-semibold text-muted-foreground flex items-center gap-1.5">
                    <CalendarIcon className="h-3.5 w-3.5 text-primary" />
                    <span>Ngày thực hiện</span>
                  </label>
                  <Input
                    type="date"
                    value={pendingDate}
                    onChange={(e) => {
                      const d = e.target.value;
                      setPendingDate(d);
                      setPendingEndTime(computeEndClock(d, pendingStartTime, pendingDuration));
                    }}
                    required
                    className="h-9 text-xs"
                  />
                </div>

                {/* Start Time Input + Quick Presets */}
                <div className="space-y-2">
                  <div className="grid grid-cols-2 gap-3">
                    <div className="space-y-1.5">
                      <label className="text-xs font-semibold text-muted-foreground flex items-center gap-1">
                        <Clock className="h-3.5 w-3.5 text-primary" />
                        <span>Giờ bắt đầu</span>
                      </label>
                      <Input
                        type="time"
                        value={pendingStartTime}
                        onChange={(e) => {
                          const s = e.target.value;
                          setPendingStartTime(s);
                          setPendingEndTime(computeEndClock(pendingDate, s, pendingDuration));
                        }}
                        required
                        className="h-9 text-xs"
                      />
                    </div>

                    <div className="space-y-1.5">
                      <label className="text-xs font-semibold text-muted-foreground flex items-center gap-1">
                        <Clock className="h-3.5 w-3.5 text-emerald-500" />
                        <span>Giờ kết thúc</span>
                      </label>
                      <Input
                        type="time"
                        value={pendingEndTime}
                        onChange={(e) => {
                          const endVal = e.target.value;
                          setPendingEndTime(endVal);
                          if (pendingDate && pendingStartTime && endVal) {
                            const s = new Date(`${pendingDate}T${pendingStartTime}:00`);
                            const endD = new Date(`${pendingDate}T${endVal}:00`);
                            const diff = differenceInMinutes(endD, s);
                            if (diff > 0) setPendingDuration(diff);
                          }
                        }}
                        required
                        className="h-9 text-xs"
                      />
                    </div>
                  </div>

                  {/* Quick Start Time Preset Pills */}
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="text-[11px] font-medium text-muted-foreground mr-1">
                      Giờ bắt đầu nhanh:
                    </span>
                    {QUICK_START_PRESETS.map((preset) => (
                      <button
                        key={preset}
                        type="button"
                        onClick={() => {
                          setPendingStartTime(preset);
                          setPendingEndTime(computeEndClock(pendingDate, preset, pendingDuration));
                        }}
                        className={cn(
                          "px-2 py-0.5 rounded-md text-[11px] font-semibold border transition-colors",
                          pendingStartTime === preset
                            ? "bg-primary text-primary-foreground border-primary"
                            : "bg-background hover:bg-muted text-muted-foreground"
                        )}
                      >
                        {preset}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Duration Quick Buttons */}
                <div className="space-y-1.5">
                  <label className="text-xs font-semibold text-muted-foreground">
                    Thời lượng khoá giờ ({pendingDuration} phút)
                  </label>
                  <div className="grid grid-cols-6 gap-1.5">
                    {QUICK_DURATION_OPTIONS.map((opt) => (
                      <button
                        key={opt.minutes}
                        type="button"
                        onClick={() => {
                          setPendingDuration(opt.minutes);
                          setPendingEndTime(
                            computeEndClock(pendingDate, pendingStartTime, opt.minutes)
                          );
                        }}
                        className={cn(
                          "py-1.5 rounded-md text-xs font-semibold border transition-colors",
                          pendingDuration === opt.minutes
                            ? "bg-emerald-600 text-white border-emerald-600 shadow-xs"
                            : "bg-background hover:bg-muted text-muted-foreground"
                        )}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </div>

                {/* 8-Color Palette Selector */}
                <div className="space-y-1.5">
                  <label className="text-xs font-semibold text-muted-foreground">
                    Màu sắc hiển thị trên lịch
                  </label>
                  <div className="flex flex-wrap items-center gap-2 pt-0.5">
                    {CALENDAR_COLOR_PALETTE.map((c) => {
                      const currentHex = (
                        pendingScheduleItem.color || "#3B82F6"
                      ).toLowerCase();
                      const isSelected = currentHex === c.hex.toLowerCase();
                      return (
                        <button
                          key={c.key}
                          type="button"
                          onClick={() =>
                            setPendingScheduleItem((prev) =>
                              prev ? { ...prev, color: c.hex } : prev
                            )
                          }
                          title={c.label}
                          aria-label={`Chọn màu ${c.label}`}
                          aria-pressed={isSelected}
                          className={cn(
                            "h-6 w-6 rounded-full border-2 transition-all",
                            isSelected
                              ? "scale-110 ring-2 ring-offset-2 ring-primary border-white shadow-sm"
                              : "border-transparent opacity-80 hover:opacity-100 hover:scale-105"
                          )}
                          style={{ backgroundColor: c.hex }}
                        />
                      );
                    })}
                  </div>
                </div>

                <DialogFooter className="pt-2">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => setPendingScheduleItem(null)}
                    className="text-xs h-8"
                  >
                    Huỷ
                  </Button>
                  <Button type="submit" size="sm" className="text-xs h-8">
                    Xác nhận xếp lịch
                  </Button>
                </DialogFooter>
              </form>
            )}
          </DialogContent>
        </Dialog>

        {/* Drag Overlay for Backlog Time-Blocking */}
        <DragOverlay>
          {activeDragItem && (
            <div className="p-2.5 rounded-lg border bg-card shadow-2xl opacity-90 text-xs font-semibold flex items-center gap-2 max-w-xs ring-2 ring-primary">
              <span
                className="h-2 w-2 rounded-full"
                style={{ backgroundColor: activeDragItem.color || "#3b82f6" }}
              />
              <span className="truncate">{activeDragItem.title}</span>
            </div>
          )}
        </DragOverlay>
      </div>
    </DndContext>
  );
}
