"use client";

import React, { useState, useEffect, useCallback, useMemo, useRef } from "react";
import Link from "next/link";
import dynamic from "next/dynamic";
import { useAuthUser } from "@/features/auth/hooks/use-auth-user";
import {
  useLocalPersistentState,
  DEMO_STORAGE_KEYS,
  peekStoredItem,
  updateStoredItem,
  dedupeById,
  isWorkspaceBlankMode,
  EVENT_UPDATE,
  EVENT_BLANK,
  EVENT_RESET,
} from "@/lib/offline/local-persistence";
import { isLocalDemoMode } from "@/lib/demo-mode";
import { useI18n } from "@/lib/i18n/locale-store";
import {
  AIBriefing,
  Project,
  PersonalTask,
  CalendarEvent,
  KanbanCardWithDetails,
  TaskStatus,
  TransactionWithDetails,
  DailyFocusMetric,
  NoteWithDetails,
} from "@/types/database.types";
import { getDashboardBootstrapAction, type DashboardBootstrapPayload } from "@/features/workspace/bootstrap-actions";
import { fetchRustBootstrapWithFallback } from "@/lib/rust-api/client";
import {
  getWorkspaceCache,
  readWorkspaceDiskCache,
  setWorkspaceCache,
} from "@/lib/cache/workspace-cache";
import { updateCardDetailsAction } from "@/features/boards/actions";
import { toggleTaskStatusAction } from "@/features/calendar/actions";
import { DailyCommandCenter } from "@/features/calendar/components/daily-command-center";
import { getInitialCalendarSeed } from "@/features/calendar/demo-seed";
import {
  Coins,
  Clock,
  CheckCircle2,
  FileText,
  ShieldCheck,
  ChevronDown,
  Sun,
  Sparkles,
  RefreshCw,
  Lock,
  SlidersHorizontal,
  ArrowUp,
  ArrowDown,
  RotateCcw,
} from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { DashboardBriefingWidget } from "@/features/integrations/components/dashboard-briefing-widget";
import { formatCurrency } from "@/lib/currency/exchange-rate";
import {
  format,
  startOfDay,
  endOfDay,
  isSameDay,
  parseISO,
  isValid,
  addDays,
  addMonths,
} from "date-fns";
import { syncGoogleCalendarAction } from "@/features/integrations/actions";
import { WORKSPACE_DATA_CHANGED_EVENT } from "@/components/layout/workspace-events";
import { toast } from "sonner";

const AIBriefingCenterModal = dynamic(
  () =>
    import("@/features/integrations/components/ai-briefing-center-modal").then(
      (m) => m.AIBriefingCenterModal
    ),
  { ssr: false }
);

export type DashboardWidgetId =
  | "briefing_banner"
  | "command_center"
  | "ai_briefing_card"
  | "kpi_grid"
  | "system_health";

interface DashboardWidgetConfig {
  id: DashboardWidgetId;
  label: string;
  visible: boolean;
}

const DASHBOARD_LAYOUT_STORAGE_KEY = "workspace_os_dashboard_layout_v1";

const DEFAULT_DASHBOARD_WIDGETS: DashboardWidgetConfig[] = [
  { id: "briefing_banner", label: "Banner AI Morning Briefing & Đồng bộ Lịch", visible: true },
  { id: "command_center", label: "Daily Command Center (Lịch & Nhiệm vụ hôm nay)", visible: true },
  { id: "ai_briefing_card", label: "Tóm tắt AI Daily / Weekly Briefing trực tiếp", visible: true },
  { id: "kpi_grid", label: "4 Thẻ KPI Tài chính / Focus / Boards / Notes", visible: true },
  { id: "system_health", label: "Trạng thái Hạ tầng & Bảo mật", visible: true },
];

export default function DashboardPage() {
  const { user } = useAuthUser();
  const isDemo = isLocalDemoMode();
  const { t } = useI18n();

  const calendarSeed = useMemo(
    () =>
      isDemo
        ? getInitialCalendarSeed(user?.id || "demo-user")
        : { projects: [], events: [], tasks: [], cards: [] },
    [isDemo, user?.id]
  );

  const cachedDashboard = useMemo(
    () =>
      !isDemo
        ? getWorkspaceCache<DashboardBootstrapPayload>(user?.id, "dashboard")
        : undefined,
    [isDemo, user?.id]
  );

  const [isLoading, setIsLoading] = useState(!isDemo && !cachedDashboard);
  const [demoProjects, setDemoProjects] = useLocalPersistentState<Project[]>(
    DEMO_STORAGE_KEYS.CALENDAR_PROJECTS,
    () => (isDemo ? calendarSeed.projects : [])
  );
  const [demoCards, setDemoCards] = useLocalPersistentState<KanbanCardWithDetails[]>(
    DEMO_STORAGE_KEYS.CALENDAR_CARDS,
    () => (isDemo ? calendarSeed.cards : [])
  );
  const [demoTasks, setDemoTasks] = useLocalPersistentState<PersonalTask[]>(
    DEMO_STORAGE_KEYS.CALENDAR_TASKS,
    () => (isDemo ? calendarSeed.tasks : [])
  );
  const [demoEvents, setDemoEvents] = useLocalPersistentState<CalendarEvent[]>(
    DEMO_STORAGE_KEYS.CALENDAR_EVENTS,
    () => (isDemo ? calendarSeed.events : [])
  );

  const [prodProjects, setProdProjects] = useState<Project[]>(() => cachedDashboard?.projects ?? []);
  const [prodCards, setProdCards] = useState<KanbanCardWithDetails[]>(() => cachedDashboard?.cards ?? []);
  const [prodTasks, setProdTasks] = useState<PersonalTask[]>(() => cachedDashboard?.tasks ?? []);
  const [prodEvents, setProdEvents] = useState<CalendarEvent[]>(() => cachedDashboard?.events ?? []);

  const projects = isDemo ? demoProjects : prodProjects;
  const setProjects = isDemo ? setDemoProjects : setProdProjects;
  const todayCards = isDemo ? demoCards : prodCards;
  const setTodayCards = isDemo ? setDemoCards : setProdCards;
  const todayTasks = isDemo ? demoTasks : prodTasks;
  const setTodayTasks = isDemo ? setDemoTasks : setProdTasks;
  const todayEvents = isDemo ? demoEvents : prodEvents;
  const setTodayEvents = isDemo ? setDemoEvents : setProdEvents;

  // Live operational KPI metrics & cross-module Boards sync derived from actual data
  const [todaySpendVnd, setTodaySpendVnd] = useState<number>(() => cachedDashboard?.todaySpendVnd ?? 0);
  const [isFinanceLocked, setIsFinanceLocked] = useState<boolean>(() => cachedDashboard?.isFinanceLocked ?? false);
  const [todayFocusMinutes, setTodayFocusMinutes] = useState<number>(() => cachedDashboard?.todayFocusMinutes ?? 0);
  const [todayFocusSessions, setTodayFocusSessions] = useState<number>(() => cachedDashboard?.todayFocusSessions ?? 0);
  const [notesCount, setNotesCount] = useState<number>(() => cachedDashboard?.notesCount ?? 0);
  const [demoBoardCards, setDemoBoardCards] = useState<KanbanCardWithDetails[] | null>(null);
  const [demoBoardProjects, setDemoBoardProjects] = useState<Project[] | null>(null);

  const [showSystemHealth, setShowSystemHealth] = useState(false);
  const [briefingModalOpen, setBriefingModalOpen] = useState(false);
  const [selectedModalBriefing, setSelectedModalBriefing] = useState<AIBriefing | null>(null);
  const [isSyncingCalendar, setIsSyncingCalendar] = useState(false);
  const [mounted, setMounted] = useState(false);
  const [widgetsLayout, setWidgetsLayout] = useState<DashboardWidgetConfig[]>(
    DEFAULT_DASHBOARD_WIDGETS
  );
  const [customizeOpen, setCustomizeOpen] = useState(false);
  const lastDashboardSyncRef = useRef<number>(0);

  useEffect(() => {
    setMounted(true);
    try {
      const raw = window.localStorage.getItem(DASHBOARD_LAYOUT_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as Array<{ id: DashboardWidgetId; visible: boolean }>;
        if (Array.isArray(parsed) && parsed.length > 0) {
          const mapById = new Map(DEFAULT_DASHBOARD_WIDGETS.map((w) => [w.id, w]));
          const next: DashboardWidgetConfig[] = [];
          const seen = new Set<DashboardWidgetId>();
          for (const item of parsed) {
            const def = mapById.get(item.id);
            if (def && !seen.has(def.id)) {
              seen.add(def.id);
              next.push({ id: def.id, label: def.label, visible: Boolean(item.visible) });
            }
          }
          for (const def of DEFAULT_DASHBOARD_WIDGETS) {
            if (!seen.has(def.id)) next.push(def);
          }
          setWidgetsLayout(next);
        }
      }
    } catch {
      // ignore invalid stored dashboard layout
    }
  }, []);

  const persistWidgetsLayout = useCallback((next: DashboardWidgetConfig[]) => {
    setWidgetsLayout(next);
    try {
      window.localStorage.setItem(
        DASHBOARD_LAYOUT_STORAGE_KEY,
        JSON.stringify(next.map((w) => ({ id: w.id, visible: w.visible })))
      );
    } catch {
      // ignore storage errors
    }
  }, []);

  const moveWidget = (index: number, delta: -1 | 1) => {
    const target = index + delta;
    if (target < 0 || target >= widgetsLayout.length) return;
    const next = [...widgetsLayout];
    const [removed] = next.splice(index, 1);
    next.splice(target, 0, removed);
    persistWidgetsLayout(next);
  };

  const computeDemoOperationalMetrics = useCallback(() => {
    if (!isDemo || typeof window === "undefined") return;
    const now = new Date();
    const todayStr = format(now, "yyyy-MM-dd");

    // 1. Finance today spend (strictly read-only peek so unvisited Finance seed is never overwritten)
    const txs = peekStoredItem<TransactionWithDetails[]>(DEMO_STORAGE_KEYS.FINANCE_TRANSACTIONS, []);
    const spend = txs.reduce((sum, tx) => {
      if (tx.type !== "expense" || !tx.transaction_date) return sum;
      const d = parseISO(tx.transaction_date);
      if (isValid(d) && isSameDay(d, now)) {
        return sum + (tx.amount_in_vnd || tx.amount || 0);
      }
      return sum;
    }, 0);
    setTodaySpendVnd(spend);

    // 2. Pomodoro focus today
    const analytics = peekStoredItem<{ dailyMetrics?: DailyFocusMetric[] } | null>(
      DEMO_STORAGE_KEYS.POMODORO_ANALYTICS,
      null
    );
    const todayMetric = analytics?.dailyMetrics?.find((m) => m.date === todayStr);
    setTodayFocusMinutes(todayMetric?.focusMinutes || 0);
    setTodayFocusSessions(todayMetric?.completedPomodoros || 0);

    // 3. Notes count
    const notes = peekStoredItem<NoteWithDetails[]>(DEMO_STORAGE_KEYS.NOTES_LIST, []);
    setNotesCount(notes.filter((n) => !n.is_archived).length);

    // 4. Sync 4gaBoards cards & projects into Dashboard when initialized in Demo mode
    const boardCards = peekStoredItem<KanbanCardWithDetails[] | null>(
      DEMO_STORAGE_KEYS.BOARDS_CARDS,
      null
    );
    setDemoBoardCards(Array.isArray(boardCards) ? boardCards : null);

    const boardProjects = peekStoredItem<Project[] | null>(
      DEMO_STORAGE_KEYS.BOARDS_PROJECTS,
      null
    );
    setDemoBoardProjects(Array.isArray(boardProjects) ? boardProjects : null);
  }, [isDemo]);

  const loadData = useCallback(async () => {
    if (isDemo) {
      computeDemoOperationalMetrics();
      setIsLoading(false);
      return;
    }

    const existingCache =
      getWorkspaceCache<DashboardBootstrapPayload>(user?.id, "dashboard") ??
      readWorkspaceDiskCache<DashboardBootstrapPayload>(user?.id, "dashboard");
    if (existingCache) {
      setProjects(existingCache.projects);
      setTodayTasks(existingCache.tasks);
      setTodayEvents(existingCache.events);
      setTodayCards(existingCache.cards);
      setIsFinanceLocked(existingCache.isFinanceLocked);
      setTodaySpendVnd(existingCache.todaySpendVnd);
      setTodayFocusMinutes(existingCache.todayFocusMinutes);
      setTodayFocusSessions(existingCache.todayFocusSessions);
      setNotesCount(existingCache.notesCount);
      setIsLoading(false);
    } else {
      setIsLoading(true);
    }
    try {
      const res = await fetchRustBootstrapWithFallback<DashboardBootstrapPayload>(
        "/api/v1/bootstrap/dashboard",
        () => getDashboardBootstrapAction()
      );
      if (res.success && res.data) {
        const d = res.data;
        setProjects(d.projects);
        setTodayTasks(d.tasks);
        setTodayEvents(d.events);
        setTodayCards(d.cards);
        setIsFinanceLocked(d.isFinanceLocked);
        setTodaySpendVnd(d.todaySpendVnd);
        setTodayFocusMinutes(d.todayFocusMinutes);
        setTodayFocusSessions(d.todayFocusSessions);
        setNotesCount(d.notesCount);
        setWorkspaceCache<DashboardBootstrapPayload>(user?.id, "dashboard", d);
        lastDashboardSyncRef.current = Date.now();
      }
    } catch (err: any) {
      console.error("Lỗi khi tải dữ liệu Dashboard:", err);
    } finally {
      setIsLoading(false);
    }
  }, [
    isDemo,
    user?.id,
    computeDemoOperationalMetrics,
    setProjects,
    setTodayTasks,
    setTodayEvents,
    setTodayCards,
  ]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  // Sync newly captured tasks/events & tab return stale refresh in Production mode
  useEffect(() => {
    if (isDemo || typeof window === "undefined") return;
    const handleDataChanged = () => {
      loadData();
    };
    const handleVisibility = () => {
      if (
        document.visibilityState === "visible" &&
        Date.now() - lastDashboardSyncRef.current > 90_000
      ) {
        loadData();
      }
    };
    window.addEventListener(WORKSPACE_DATA_CHANGED_EVENT, handleDataChanged);
    document.addEventListener("visibilitychange", handleVisibility);
    return () => {
      window.removeEventListener(WORKSPACE_DATA_CHANGED_EVENT, handleDataChanged);
      document.removeEventListener("visibilitychange", handleVisibility);
    };
  }, [isDemo, loadData]);

  // Listen for cross-module demo updates, blank slate, and demo reset events
  useEffect(() => {
    if (!isDemo || typeof window === "undefined") return;
    const handleSync = () => {
      computeDemoOperationalMetrics();
    };
    window.addEventListener(EVENT_UPDATE, handleSync);
    window.addEventListener(EVENT_BLANK, handleSync);
    window.addEventListener(EVENT_RESET, handleSync);
    window.addEventListener("storage", handleSync);
    return () => {
      window.removeEventListener(EVENT_UPDATE, handleSync);
      window.removeEventListener(EVENT_BLANK, handleSync);
      window.removeEventListener(EVENT_RESET, handleSync);
      window.removeEventListener("storage", handleSync);
    };
  }, [isDemo, computeDemoOperationalMetrics]);

  const effectiveProjects = useMemo(() => {
    if (!isDemo || demoBoardProjects === null) return projects;
    if (isWorkspaceBlankMode()) return demoBoardProjects;
    return dedupeById([...demoBoardProjects, ...projects]);
  }, [isDemo, demoBoardProjects, projects]);

  const effectiveCards = useMemo(() => {
    if (!isDemo || demoBoardCards === null) return todayCards;
    return demoBoardCards;
  }, [isDemo, demoBoardCards, todayCards]);

  // Optimistic & Persistent Task Status Toggle (with recurring spawn in Demo mode)
  const handleToggleTask = useCallback(
    async (task: PersonalTask) => {
      const nextStatus: TaskStatus = task.status === "done" ? "todo" : "done";
      const now = new Date();
      const nowIso = now.toISOString();
      const nextCompletedAt = nextStatus === "done" ? nowIso : null;
      const shouldSpawnRecurring =
        isDemo && nextStatus === "done" && task.is_recurring && task.recurrence_rule;

      setTodayTasks((prev) => {
        const updated = prev.map((t) =>
          t.id === task.id
            ? {
              ...t,
              status: nextStatus,
              completed_at: nextCompletedAt,
              is_recurring: shouldSpawnRecurring ? false : t.is_recurring,
              updated_at: nowIso,
            }
            : t
        );

        if (shouldSpawnRecurring) {
          const parsedDue = task.due_date ? parseISO(task.due_date) : now;
          let anchor = isValid(parsedDue) ? parsedDue : now;
          if (anchor < startOfDay(now)) {
            anchor = new Date(
              now.getFullYear(),
              now.getMonth(),
              now.getDate(),
              anchor.getHours(),
              anchor.getMinutes(),
              0,
              0
            );
          }
          let nextDue = addDays(anchor, 1);
          if (task.recurrence_rule === "weekdays") {
            while (nextDue.getDay() === 0 || nextDue.getDay() === 6) {
              nextDue = addDays(nextDue, 1);
            }
          } else if (task.recurrence_rule === "weekly") {
            nextDue = addDays(anchor, 7);
          } else if (task.recurrence_rule === "monthly") {
            nextDue = addMonths(anchor, 1);
          }

          const spawned: PersonalTask = {
            ...task,
            id: `task-rec-${crypto.randomUUID()}`,
            status: "todo",
            due_date: nextDue.toISOString(),
            reminder_at: null,
            google_calendar_event_id: null,
            completed_at: null,
            is_recurring: true,
            created_at: nowIso,
            updated_at: nowIso,
          };
          return dedupeById([spawned, ...updated]);
        }

        return updated;
      });

      if (!isDemo) {
        try {
          const res = await toggleTaskStatusAction(task.id, task.status);
          if (!res.success) {
            toast.error(res.error || "Không thể cập nhật trạng thái công việc.");
            loadData();
            return false;
          } else if (task.is_recurring && nextStatus === "done") {
            // Reload so DB-spawned next recurring instance appears immediately
            loadData();
          }
          return true;
        } catch {
          toast.error("Không thể cập nhật trạng thái công việc.");
          loadData();
          return false;
        }
      }
      return true;
    },
    [isDemo, setTodayTasks, loadData]
  );

  // Optimistic & Persistent Card Status Toggle
  const handleToggleCard = useCallback(
    async (card: KanbanCardWithDetails): Promise<boolean> => {
      const nextVal = !card.is_completed;
      const nowIso = new Date().toISOString();
      setTodayCards((prev) =>
        prev.map((c) =>
          c.id === card.id ? { ...c, is_completed: nextVal, updated_at: nowIso } : c
        )
      );
      if (isDemo) {
        if (demoBoardCards !== null) {
          setDemoBoardCards((prev) =>
            prev
              ? prev.map((c) =>
                c.id === card.id ? { ...c, is_completed: nextVal, updated_at: nowIso } : c
              )
              : prev
          );
          updateStoredItem<KanbanCardWithDetails>(DEMO_STORAGE_KEYS.BOARDS_CARDS, card.id, {
            is_completed: nextVal,
            updated_at: nowIso,
          });
        }
        return true;
      }
      try {
        const res = await updateCardDetailsAction(card.id, { is_completed: nextVal });
        if (!res.success) {
          toast.error(res.error || "Không thể cập nhật thẻ công việc.");
          loadData();
          return false;
        }
        return true;
      } catch {
        toast.error("Không thể cập nhật thẻ công việc.");
        loadData();
        return false;
      }
    },
    [isDemo, demoBoardCards, setTodayCards, loadData]
  );

  // Quick NLP Create Callbacks
  const handleQuickCreateTask = useCallback(
    (newTask: PersonalTask) => {
      setTodayTasks((prev) => [newTask, ...prev]);
    },
    [setTodayTasks]
  );

  const handleQuickCreateEvent = useCallback(
    (newEvent: CalendarEvent) => {
      setTodayEvents((prev) => [...prev, newEvent]);
    },
    [setTodayEvents]
  );

  // Filter events overlapping today for accurate banner counts
  const eventsForToday = useMemo(() => {
    const now = new Date();
    const dayStart = startOfDay(now);
    const dayEnd = endOfDay(now);
    return todayEvents.filter((ev) => {
      const s = parseISO(ev.start_time);
      const e = parseISO(ev.end_time);
      if (!isValid(s) || !isValid(e)) return false;
      return s <= dayEnd && e >= dayStart;
    });
  }, [todayEvents]);

  const pendingWorkCount = useMemo(
    () =>
      effectiveCards.filter((c) => !c.is_completed).length +
      todayTasks.filter((t) => t.status !== "done").length,
    [effectiveCards, todayTasks]
  );

  const renderWidget = (widgetId: DashboardWidgetId) => {
    switch (widgetId) {
      case "briefing_banner":
        return (
          <div
            key="briefing_banner"
            className="rounded-2xl border border-amber-500/20 bg-gradient-to-r from-amber-500/10 via-orange-500/5 to-indigo-500/5 p-4 sm:p-5 flex flex-col md:flex-row md:items-center justify-between gap-4 shadow-xs"
          >
            <div className="flex items-center gap-3.5">
              <div className="w-12 h-12 rounded-2xl bg-amber-500/20 border border-amber-500/30 flex items-center justify-center text-amber-500 shrink-0 shadow-inner">
                <Sun className="w-6 h-6 animate-spin-slow" />
              </div>
              <div>
                <div className="flex items-center gap-2 flex-wrap">
                  <h2 className="text-base sm:text-lg font-bold tracking-tight text-foreground">
                    AI Morning Briefing: Sẵn sàng cho ngày mới!
                  </h2>
                  <span className="inline-flex items-center gap-1 rounded-full bg-amber-500/15 border border-amber-500/30 px-2 py-0.5 text-[10px] font-semibold text-amber-600 dark:text-amber-400">
                    <Sparkles className="w-3 h-3" /> Điều hành tự động
                  </span>
                </div>
                <p className="text-xs text-muted-foreground mt-0.5">
                  Hôm nay có {mounted ? eventsForToday.length : 0} lịch hẹn, {pendingWorkCount} việc đang mở cần xử lý.
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2 self-start md:self-auto flex-wrap">
              <button
                type="button"
                onClick={async () => {
                  setIsSyncingCalendar(true);
                  try {
                    toast.info("Đang đồng bộ Google Calendar...");
                    const res = await syncGoogleCalendarAction("both");
                    if (res.success) toast.success(res.message);
                    else toast.error(res.message);
                    loadData();
                  } catch (e: any) {
                    toast.error("Lỗi đồng bộ: " + e.message);
                  } finally {
                    setIsSyncingCalendar(false);
                  }
                }}
                disabled={isSyncingCalendar}
                className="inline-flex items-center gap-1.5 h-8 px-3 rounded-xl border border-border/80 bg-background/80 hover:bg-background text-xs font-medium text-foreground transition-all shadow-xs cursor-pointer"
              >
                <RefreshCw
                  className={`w-3.5 h-3.5 text-indigo-500 ${isSyncingCalendar ? "animate-spin" : ""}`}
                />
                Đồng bộ Lịch
              </button>

              <button
                type="button"
                onClick={() => {
                  setSelectedModalBriefing(null);
                  setBriefingModalOpen(true);
                }}
                className="inline-flex items-center gap-1.5 h-8 px-3.5 rounded-xl bg-amber-500 hover:bg-amber-600 text-slate-950 text-xs font-semibold transition-all shadow-sm cursor-pointer"
              >
                <Sparkles className="w-3.5 h-3.5" />
                Đọc Bản Tin Sáng
              </button>

              <button
                type="button"
                onClick={() => setCustomizeOpen(true)}
                className="inline-flex items-center gap-1.5 h-8 px-2.5 rounded-xl border border-border/80 bg-background/80 hover:bg-background text-xs font-medium text-muted-foreground hover:text-foreground transition-all shadow-xs cursor-pointer"
                title="Tuỳ biến widget Dashboard"
              >
                <SlidersHorizontal className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">Tuỳ biến</span>
              </button>
            </div>
          </div>
        );

      case "command_center":
        return (
          <DailyCommandCenter
            key="command_center"
            todayCards={effectiveCards}
            todayTasks={todayTasks}
            todayEvents={eventsForToday}
            projects={effectiveProjects}
            onDataRefresh={loadData}
            onToggleTask={handleToggleTask}
            onToggleCard={handleToggleCard}
            onQuickCreateTask={handleQuickCreateTask}
            onQuickCreateEvent={handleQuickCreateEvent}
          />
        );

      case "ai_briefing_card":
        return (
          <DashboardBriefingWidget
            key="ai_briefing_card"
            onOpenFullModal={(initial) => {
              setSelectedModalBriefing(initial || null);
              setBriefingModalOpen(true);
            }}
          />
        );

      case "kpi_grid":
        return (
          <div key="kpi_grid" className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <Link href="/finance" className="p-4 rounded-xl border bg-card/60 shadow-xs hover:border-primary/40 hover:bg-card transition-colors block">
              <div className="flex items-center justify-between text-muted-foreground mb-1.5">
                <span className="text-[11px] font-semibold uppercase tracking-wider">
                  Chi tiêu hôm nay
                </span>
                {!isDemo && isFinanceLocked ? (
                  <Lock className="h-4 w-4 text-amber-500" />
                ) : (
                  <Coins className="h-4 w-4 text-emerald-500" />
                )}
              </div>
              <div className="text-xl font-bold font-mono">
                {!isDemo && isFinanceLocked ? (
                  <span className="text-amber-600 dark:text-amber-400">Đang khóa PIN</span>
                ) : (
                  formatCurrency(todaySpendVnd, "VND")
                )}
              </div>
              <p className="text-[11px] text-muted-foreground mt-0.5">
                {isLoading
                  ? "Đang tải..."
                  : !isDemo && isFinanceLocked
                    ? "Mở khóa tại /finance để xem chi tiêu"
                    : "Tổng hợp từ sổ giao dịch hôm nay"}
              </p>
            </Link>

            <Link href="/pomodoro" className="p-4 rounded-xl border bg-card/60 shadow-xs hover:border-primary/40 hover:bg-card transition-colors block">
              <div className="flex items-center justify-between text-muted-foreground mb-1.5">
                <span className="text-[11px] font-semibold uppercase tracking-wider">
                  Focus Studio
                </span>
                <Clock className="h-4 w-4 text-rose-500" />
              </div>
              <div className="text-xl font-bold font-mono">{todayFocusSessions} phiên</div>
              <p className="text-[11px] text-muted-foreground mt-0.5">
                Đã hoàn thành {todayFocusMinutes} phút tập trung hôm nay
              </p>
            </Link>

            <Link href="/boards" className="p-4 rounded-xl border bg-card/60 shadow-xs hover:border-primary/40 hover:bg-card transition-colors block">
              <div className="flex items-center justify-between text-muted-foreground mb-1.5">
                <span className="text-[11px] font-semibold uppercase tracking-wider">
                  Projects & Kanban
                </span>
                <CheckCircle2 className="h-4 w-4 text-blue-500" />
              </div>
              <div className="text-xl font-bold font-mono">
                {effectiveCards.filter((c) => c.is_completed).length} / {effectiveCards.length} thẻ
              </div>
              <p className="text-[11px] text-muted-foreground mt-0.5">
                Đã đồng bộ thời gian thực
              </p>
            </Link>

            <Link href="/notes" className="p-4 rounded-xl border bg-card/60 shadow-xs hover:border-primary/40 hover:bg-card transition-colors block">
              <div className="flex items-center justify-between text-muted-foreground mb-1.5">
                <span className="text-[11px] font-semibold uppercase tracking-wider">
                  Second Brain Notes
                </span>
                <FileText className="h-4 w-4 text-purple-500" />
              </div>
              <div className="text-xl font-bold font-mono">
                {notesCount} {t.pages.dashboard.notesCountSuffix}
              </div>
              <p className="text-[11px] text-muted-foreground mt-0.5">
                Vector Search RAG sẵn sàng
              </p>
            </Link>
          </div>
        );

      case "system_health":
        return (
          <div key="system_health" className="rounded-xl border bg-card/40 p-4 space-y-3">
            <button
              type="button"
              aria-expanded={showSystemHealth}
              onClick={() => setShowSystemHealth((prev) => !prev)}
              className="w-full flex items-center justify-between text-xs font-semibold text-muted-foreground hover:text-foreground transition-colors"
            >
              <span className="flex items-center gap-2">
                <ShieldCheck className="h-4 w-4 text-emerald-500" />
                <span>Trạng thái Hạ tầng Hệ điều hành & Phân hệ Bảo mật</span>
              </span>
              <ChevronDown
                className={`h-4 w-4 transition-transform duration-200 ${showSystemHealth ? "rotate-180" : ""
                  }`}
              />
            </button>

            {showSystemHealth && (
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-2 text-xs border-t">
                <div className="p-3 rounded-lg border bg-background space-y-1">
                  <span className="text-muted-foreground font-medium">Bảo mật PIN & WebAuthn</span>
                  <p className="font-semibold text-emerald-600 dark:text-emerald-400">
                    ✓ Hoạt động (PBKDF2 + Passkey)
                  </p>
                </div>
                <div className="p-3 rounded-lg border bg-background space-y-1">
                  <span className="text-muted-foreground font-medium">Đồng bộ Offline (Dexie.js)</span>
                  <p className="font-semibold text-emerald-600 dark:text-emerald-400">
                    ✓ IndexedDB Active & Auto-sync
                  </p>
                </div>
                <div className="p-3 rounded-lg border bg-background space-y-1">
                  <span className="text-muted-foreground font-medium">Mã hoá Khóa API (AES-256)</span>
                  <p className="font-semibold text-emerald-600 dark:text-emerald-400">
                    ✓ Vault Secured
                  </p>
                </div>
              </div>
            )}
          </div>
        );
    }
  };

  const bannerVisible = widgetsLayout.some((w) => w.id === "briefing_banner" && w.visible);

  return (
    <div className="space-y-8 max-w-7xl mx-auto pb-8">
      {!bannerVisible && (
        <div className="flex justify-end">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => setCustomizeOpen(true)}
            className="gap-1.5 text-xs"
          >
            <SlidersHorizontal className="h-3.5 w-3.5" />
            <span>Tuỳ biến Dashboard</span>
          </Button>
        </div>
      )}

      {widgetsLayout.filter((w) => w.visible).map((w) => renderWidget(w.id))}

      {briefingModalOpen && (
        <AIBriefingCenterModal
          open={briefingModalOpen}
          onOpenChange={setBriefingModalOpen}
          initialBriefing={selectedModalBriefing}
        />
      )}

      <Dialog open={customizeOpen} onOpenChange={setCustomizeOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="text-base font-bold flex items-center gap-2">
              <SlidersHorizontal className="h-4 w-4 text-primary" />
              <span>Tuỳ Biến Giao Diện Dashboard</span>
            </DialogTitle>
            <DialogDescription className="text-xs">
              Bật/tắt các khối thông tin và sắp xếp thứ tự hiển thị theo thói quen làm việc của bạn.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-2 py-2">
            {widgetsLayout.map((w, idx) => (
              <div
                key={w.id}
                className="flex items-center justify-between gap-2 rounded-xl border bg-muted/20 px-3 py-2.5 text-xs"
              >
                <span className="font-medium flex-1 truncate">{w.label}</span>
                <div className="flex items-center gap-1 shrink-0">
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    className="h-7 w-7"
                    disabled={idx === 0}
                    onClick={() => moveWidget(idx, -1)}
                    aria-label="Di chuyển lên"
                  >
                    <ArrowUp className="h-3.5 w-3.5" />
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    className="h-7 w-7"
                    disabled={idx === widgetsLayout.length - 1}
                    onClick={() => moveWidget(idx, 1)}
                    aria-label="Di chuyển xuống"
                  >
                    <ArrowDown className="h-3.5 w-3.5" />
                  </Button>
                  <Switch
                    checked={w.visible}
                    onCheckedChange={(checked) => {
                      const next = widgetsLayout.map((item) =>
                        item.id === w.id ? { ...item, visible: checked } : item
                      );
                      persistWidgetsLayout(next);
                    }}
                  />
                </div>
              </div>
            ))}
          </div>

          <DialogFooter className="gap-2 sm:justify-between">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="gap-1.5 text-xs"
              onClick={() => {
                persistWidgetsLayout(DEFAULT_DASHBOARD_WIDGETS);
                toast.success("Đã khôi phục bố cục Dashboard mặc định.");
              }}
            >
              <RotateCcw className="h-3.5 w-3.5" />
              <span>Khôi phục mặc định</span>
            </Button>
            <Button type="button" size="sm" onClick={() => setCustomizeOpen(false)}>
              Xong
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
