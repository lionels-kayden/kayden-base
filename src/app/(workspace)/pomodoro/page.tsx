"use client";

import React, {
  useState,
  useEffect,
  useCallback,
  useMemo,
  useRef,
  Suspense,
} from "react";
import dynamic from "next/dynamic";
import { useSearchParams, useRouter } from "next/navigation";
import {
  FocusMode,
  FocusSettings,
  Project,
  KanbanCardWithDetails,
  PersonalTask,
  FocusSessionWithRelations,
  DailyFocusMetric,
  PeakHourMetric,
  DistractionLog,
} from "@/types/database.types";
import { usePomodoroTimer } from "@/features/pomodoro/hooks/use-pomodoro-timer";
import { useAmbientSoundMixer } from "@/features/pomodoro/hooks/use-ambient-sound-mixer";
import { useScreenWakeLock } from "@/features/pomodoro/hooks/use-screen-wake-lock";
import { useDocumentPip } from "@/features/pomodoro/hooks/use-document-pip";
import { PomodoroTimerStage } from "@/features/pomodoro/components/pomodoro-timer-stage";
import { TaskCardLinker } from "@/features/pomodoro/components/task-card-linker";
import { DistractionPad } from "@/features/pomodoro/components/distraction-pad";
import { SessionReviewDialog } from "@/features/pomodoro/components/session-review-dialog";
import { PipMiniTimer } from "@/features/pomodoro/components/pip-mini-timer";
import type { ChimeSoundType } from "@/features/pomodoro/lib/focus-studio-utils";
import {
  getWorkspaceCache,
  readWorkspaceDiskCache,
  readWorkspaceUiState,
  saveWorkspaceUiState,
  setWorkspaceCache,
} from "@/lib/cache/workspace-cache";
import {
  getPomodoroBootstrapAction,
  type PomodoroBootstrapPayload,
} from "@/features/workspace/bootstrap-actions";
import { fetchRustBootstrapWithFallback } from "@/lib/rust-api/client";
import {
  saveFocusSettingsAction,
  logFocusSessionAction,
  updateFocusSessionReviewAction,
  getFocusAnalyticsAction,
} from "@/features/pomodoro/actions";

const DynamicPomodoroFallback = () => (
  <div className="rounded-xl border bg-card/40 p-6 flex items-center justify-center min-h-[160px] text-xs text-muted-foreground animate-pulse">
    Đang tải...
  </div>
);

const AmbientSoundMixer = dynamic(
  () =>
    import("@/features/pomodoro/components/ambient-sound-mixer").then(
      (m) => m.AmbientSoundMixer
    ),
  { ssr: false, loading: DynamicPomodoroFallback }
);

const FocusAnalyticsPanel = dynamic(
  () =>
    import("@/features/pomodoro/components/focus-analytics-panel").then(
      (m) => m.FocusAnalyticsPanel
    ),
  { ssr: false, loading: DynamicPomodoroFallback }
);

import { usePomodoroStore } from "@/features/pomodoro/store/use-pomodoro-store";
import {
  toggleCardChecklistAction,
  addCardChecklistAction,
} from "@/features/boards/actions";
import {
  getPersonalTasksAction,
  toggleTaskStatusAction,
} from "@/features/calendar/actions";
import { getInitialCalendarSeed } from "@/features/calendar/demo-seed";
import { useAuthUser } from "@/features/auth/hooks/use-auth-user";
import { useI18n } from "@/lib/i18n/locale-store";
import { WORKSPACE_DATA_CHANGED_EVENT } from "@/components/layout/workspace-events";
import {
  useLocalPersistentState,
  DEMO_STORAGE_KEYS,
  peekStoredItem,
  isWorkspaceBlankMode,
} from "@/lib/offline/local-persistence";
import { isLocalDemoMode } from "@/lib/demo-mode";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "@/components/ui/dialog";
import { Progress } from "@/components/ui/progress";
import {
  Settings,
  Flame,
  Clock,
  Sparkles,
  BarChart3,
  Timer,
  Maximize2,
  Loader2,
  Volume2,
  Keyboard,
} from "lucide-react";
import { toast } from "sonner";
import { subDays, format } from "date-fns";
import { vi } from "date-fns/locale";

const DEFAULT_SETTINGS: FocusSettings = {
  user_id: "demo-user",
  focus_minutes: 25,
  short_break_minutes: 5,
  long_break_minutes: 15,
  long_break_interval: 4,
  auto_start_breaks: false,
  auto_start_pomodoros: false,
  daily_goal_minutes: 240,
  updated_at: "2026-01-01T00:00:00.000Z",
};

interface HeatmapBucket {
  date: string;
  focusMinutes: number;
  completedPomodoros: number;
}

interface PomodoroAnalyticsData {
  totalFocusMinutes: number;
  completedPomodoros: number;
  totalProjectValueVnd: number;
  dailyMetrics: DailyFocusMetric[];
  heatmapMetrics?: HeatmapBucket[];
  peakHourMetrics: PeakHourMetric[];
  recentSessions: FocusSessionWithRelations[];
}

function createEmptyAnalytics(): PomodoroAnalyticsData {
  const days = 7;
  const dailyMetrics: DailyFocusMetric[] = Array.from({ length: days }, (_, i) => {
    const d = subDays(new Date(), days - 1 - i);
    return {
      date: format(d, "yyyy-MM-dd"),
      dayName: format(d, "EEE", { locale: vi }),
      focusMinutes: 0,
      completedPomodoros: 0,
      projectMinutes: {},
    };
  });

  const peakHourMetrics: PeakHourMetric[] = Array.from({ length: 24 }, (_, hour) => ({
    hour,
    hourLabel: `${hour.toString().padStart(2, "0")}:00`,
    totalMinutes: 0,
  }));

  return {
    totalFocusMinutes: 0,
    completedPomodoros: 0,
    totalProjectValueVnd: 0,
    dailyMetrics,
    heatmapMetrics: [],
    peakHourMetrics,
    recentSessions: [],
  };
}

const EMPTY_ANALYTICS: PomodoroAnalyticsData = createEmptyAnalytics();

function getSeedAnalytics(_dailyGoalMinutes: number): PomodoroAnalyticsData {
  return createEmptyAnalytics();
}

function PomodoroStudioSkeleton() {
  return (
    <div className="flex flex-col items-center justify-center min-h-[60vh] space-y-4">
      <Loader2 className="h-8 w-8 animate-spin text-primary" />
      <p className="text-sm font-medium text-muted-foreground">
        Đang khởi động Pomodoro Deep Work Studio...
      </p>
    </div>
  );
}

function PomodoroStudioContent() {
  const searchParams = useSearchParams();
  const router = useRouter();
  const paramCardId = searchParams.get("cardId");
  const paramTaskId = searchParams.get("taskId");
  const paramAction = searchParams.get("action");
  const appliedParamRef = useRef<string>("");
  const autoStartAppliedRef = useRef(false);
  const distractionInputRef = useRef<HTMLInputElement | null>(null);

  const { user } = useAuthUser();
  const isDemo = isLocalDemoMode();
  const { t } = useI18n();

  const [settings, setSettings] = useLocalPersistentState<FocusSettings>(
    DEMO_STORAGE_KEYS.POMODORO_SETTINGS,
    DEFAULT_SETTINGS
  );
  const [isSettingsOpen, setIsSettingsOpen] = useState(false);
  const [settingsForm, setSettingsForm] = useState<{
    focus_minutes: string;
    deep_work_minutes: string;
    short_break_minutes: string;
    long_break_minutes: string;
    long_break_interval: string;
    daily_goal_minutes: string;
    auto_start_breaks: boolean;
    auto_start_pomodoros: boolean;
    chime_sound: ChimeSoundType;
    auto_pause_ambient_on_break: boolean;
    wake_lock_enabled: boolean;
  }>({
    focus_minutes: "25",
    deep_work_minutes: "50",
    short_break_minutes: "5",
    long_break_minutes: "15",
    long_break_interval: "4",
    daily_goal_minutes: "240",
    auto_start_breaks: false,
    auto_start_pomodoros: false,
    chime_sound: "singing_bowl",
    auto_pause_ambient_on_break: false,
    wake_lock_enabled: true,
  });

  const safeSettings = useMemo<FocusSettings>(
    () => (settings && typeof settings === "object" ? settings : DEFAULT_SETTINGS),
    [settings]
  );

  const [projects, setProjects] = useLocalPersistentState<Project[]>(
    DEMO_STORAGE_KEYS.BOARDS_PROJECTS,
    () =>
      !isDemo || isWorkspaceBlankMode()
        ? []
        : getInitialCalendarSeed(user?.id || "demo-user").projects
  );
  const [cards, setCards] = useLocalPersistentState<KanbanCardWithDetails[]>(
    DEMO_STORAGE_KEYS.BOARDS_CARDS,
    () =>
      !isDemo || isWorkspaceBlankMode()
        ? []
        : getInitialCalendarSeed(user?.id || "demo-user").cards
  );
  const [tasks, setTasks] = useLocalPersistentState<PersonalTask[]>(
    DEMO_STORAGE_KEYS.CALENDAR_TASKS,
    () =>
      !isDemo || isWorkspaceBlankMode()
        ? []
        : getInitialCalendarSeed(user?.id || "demo-user").tasks
  );
  const [selectedCard, setSelectedCard] = useState<KanbanCardWithDetails | null>(null);
  const [selectedTask, setSelectedTask] = useState<PersonalTask | null>(null);

  const cachedPomodoro = useMemo(
    () =>
      !isDemo
        ? getWorkspaceCache<PomodoroBootstrapPayload>(user?.id, "pomodoro")
        : undefined,
    [isDemo, user?.id]
  );

  const [activeTab, setActiveTab] = useState<string>("studio");
  const tabHydratedRef = useRef(false);

  useEffect(() => {
    if (!paramAction && !paramCardId && !paramTaskId) {
      const saved = readWorkspaceUiState<string>(user?.id, "pomodoro_tab");
      if (saved && (saved === "studio" || saved === "analytics" || saved === "settings")) {
        setActiveTab(saved);
      }
    }
    tabHydratedRef.current = true;
  }, [user?.id, paramAction, paramCardId, paramTaskId]);

  useEffect(() => {
    if (!tabHydratedRef.current) return;
    saveWorkspaceUiState(user?.id, "pomodoro_tab", activeTab);
  }, [user?.id, activeTab]);
  const [isZenMode, setIsZenMode] = useState<boolean>(false);
  const [isLoading, setIsLoading] = useState<boolean>(!isDemo && !cachedPomodoro);
  const [rangeDays, setRangeDays] = useState<7 | 14 | 30>(7);
  const [isAnalyticsRefreshing, setIsAnalyticsRefreshing] = useState<boolean>(false);

  const [distractions, setDistractions] = useLocalPersistentState<DistractionLog[]>(
    DEMO_STORAGE_KEYS.POMODORO_DISTRACTIONS,
    []
  );

  const [analyticsData, setAnalyticsData] =
    useLocalPersistentState<PomodoroAnalyticsData>(
      DEMO_STORAGE_KEYS.POMODORO_ANALYTICS,
      () =>
        !isDemo || isWorkspaceBlankMode()
          ? createEmptyAnalytics()
          : getSeedAnalytics(DEFAULT_SETTINGS.daily_goal_minutes)
    );

  const safeAnalytics = useMemo<PomodoroAnalyticsData>(
    () =>
      analyticsData && Array.isArray(analyticsData.dailyMetrics)
        ? {
            totalFocusMinutes: Number.isFinite(analyticsData.totalFocusMinutes)
              ? analyticsData.totalFocusMinutes
              : 0,
            completedPomodoros: Number.isFinite(analyticsData.completedPomodoros)
              ? analyticsData.completedPomodoros
              : 0,
            totalProjectValueVnd: Number.isFinite(analyticsData.totalProjectValueVnd)
              ? analyticsData.totalProjectValueVnd
              : 0,
            dailyMetrics: analyticsData.dailyMetrics,
            heatmapMetrics: Array.isArray(analyticsData.heatmapMetrics)
              ? analyticsData.heatmapMetrics
              : [],
            peakHourMetrics: Array.isArray(analyticsData.peakHourMetrics)
              ? analyticsData.peakHourMetrics
              : EMPTY_ANALYTICS.peakHourMetrics,
            recentSessions: Array.isArray(analyticsData.recentSessions)
              ? analyticsData.recentSessions
              : [],
          }
        : EMPTY_ANALYTICS,
    [analyticsData]
  );

  const ambientMixer = useAmbientSoundMixer();
  const rangeDaysRef = useRef<7 | 14 | 30>(rangeDays);
  rangeDaysRef.current = rangeDays;

  const refreshAnalytics = useCallback(
    async (targetDays?: 7 | 14 | 30) => {
      if (isLocalDemoMode()) return;
      const daysToFetch = targetDays ?? rangeDaysRef.current;
      try {
        setIsAnalyticsRefreshing(true);
        const res = await getFocusAnalyticsAction(daysToFetch);
        if (res.success && Array.isArray(res.dailyMetrics)) {
          const emptyFallback = createEmptyAnalytics();
          const nextAnalytics: PomodoroAnalyticsData = {
            totalFocusMinutes: res.totalFocusMinutes || 0,
            completedPomodoros: res.completedPomodoros || 0,
            totalProjectValueVnd: res.totalProjectValueVnd || 0,
            dailyMetrics:
              res.dailyMetrics.length > 0 ? res.dailyMetrics : emptyFallback.dailyMetrics,
            heatmapMetrics: Array.isArray(res.heatmapMetrics) ? res.heatmapMetrics : [],
            peakHourMetrics:
              Array.isArray(res.peakHourMetrics) && res.peakHourMetrics.length > 0
                ? res.peakHourMetrics
                : emptyFallback.peakHourMetrics,
            recentSessions: Array.isArray(res.recentSessions) ? res.recentSessions : [],
          };
          setAnalyticsData(nextAnalytics);
          setWorkspaceCache<PomodoroAnalyticsData>(
            user?.id,
            "pomodoro",
            nextAnalytics,
            "analytics"
          );
        }
      } catch {
        // keep current analytics fallback
      } finally {
        setIsAnalyticsRefreshing(false);
      }
    },
    [setAnalyticsData, user?.id]
  );

  const handleSessionComplete = useCallback(
    async (session: {
      mode: FocusMode;
      plannedSeconds: number;
      actualSeconds: number;
      status: "completed" | "interrupted";
      alreadyLogged?: boolean;
    }) => {
      try {
        const isWorkMode =
          session.mode === "pomodoro" ||
          session.mode === "deep_work" ||
          session.mode === "stopwatch";
        const now = new Date();
        const startedAt = new Date(
          now.getTime() - session.actualSeconds * 1000
        ).toISOString();

        const resolvedProjectId = isWorkMode
          ? selectedCard?.project_id || selectedTask?.project_id || null
          : null;

        let loggedSuccess = Boolean(session.alreadyLogged);
        let loggedSessionId: string | undefined;

        if (!session.alreadyLogged) {
          const res = await logFocusSessionAction({
            mode: session.mode,
            planned_seconds: session.plannedSeconds,
            actual_seconds: session.actualSeconds,
            status: session.status,
            project_id: resolvedProjectId,
            card_id: isWorkMode ? selectedCard?.id || null : null,
            task_id: isWorkMode ? selectedTask?.id || null : null,
            started_at: startedAt,
            ended_at: now.toISOString(),
          });
          loggedSuccess = res.success;
          loggedSessionId = res.session?.id;

          if (res.success && session.status === "completed") {
            if (isWorkMode) {
              toast.success("🎉 Hoàn thành phiên tập trung!", {
                description: `Đã ghi nhận ${Math.max(1, Math.round(session.actualSeconds / 60))} phút vào báo cáo năng suất.`,
              });
            } else {
              toast.info("☕ Đã hết giờ nghỉ ngơi!", {
                description: "Nạp năng lượng xong, sẵn sàng bắt đầu phiên làm việc mới.",
              });
            }
          }
        }

        if (loggedSuccess) {
          if (selectedCard && isWorkMode) {
            const nextSecs =
              (selectedCard.stopwatch_total_seconds || 0) + session.actualSeconds;
            setSelectedCard((prev) =>
              prev ? { ...prev, stopwatch_total_seconds: nextSecs } : null
            );
            setCards((prev) =>
              prev.map((c) =>
                c.id === selectedCard.id ? { ...c, stopwatch_total_seconds: nextSecs } : c
              )
            );
          }

          if (isDemo && isWorkMode && session.actualSeconds > 0) {
            const addedMins = Math.max(1, Math.round(session.actualSeconds / 60));
            const todayStr = format(now, "yyyy-MM-dd");
            const currentHour = now.getHours();
            const linkedProj = resolvedProjectId
              ? projects.find((p) => p.id === resolvedProjectId)
              : undefined;
            const hourlyRate = linkedProj?.default_hourly_rate ?? 0;
            const addedValueVnd = Math.round((session.actualSeconds / 3600) * hourlyRate);

            setAnalyticsData((prev) => {
              const base =
                prev && Array.isArray(prev.dailyMetrics)
                  ? prev
                  : createEmptyAnalytics();
              const hasToday = base.dailyMetrics.some((m) => m.date === todayStr);
              const updatedDaily = hasToday
                ? base.dailyMetrics.map((m) =>
                    m.date === todayStr
                      ? {
                          ...m,
                          focusMinutes: (m.focusMinutes || 0) + addedMins,
                          completedPomodoros:
                            session.status === "completed"
                              ? (m.completedPomodoros || 0) + 1
                              : m.completedPomodoros || 0,
                          projectMinutes: {
                            ...(m.projectMinutes || {}),
                            [linkedProj?.name || "Khác"]:
                              ((m.projectMinutes || {})[linkedProj?.name || "Khác"] || 0) +
                              addedMins,
                          },
                        }
                      : m
                  )
                : [
                    ...base.dailyMetrics,
                    {
                      date: todayStr,
                      dayName: format(now, "EEE", { locale: vi }),
                      focusMinutes: addedMins,
                      completedPomodoros: session.status === "completed" ? 1 : 0,
                      projectMinutes: {
                        [linkedProj?.name || "Khác"]: addedMins,
                      },
                    },
                  ].slice(-7);

              const baseHeatmap = Array.isArray(base.heatmapMetrics)
                ? base.heatmapMetrics
                : [];
              const hasHeatToday = baseHeatmap.some((h) => h.date === todayStr);
              const updatedHeatmap = hasHeatToday
                ? baseHeatmap.map((h) =>
                    h.date === todayStr
                      ? {
                          ...h,
                          focusMinutes: h.focusMinutes + addedMins,
                          completedPomodoros:
                            h.completedPomodoros +
                            (session.status === "completed" ? 1 : 0),
                        }
                      : h
                  )
                : [
                    ...baseHeatmap,
                    {
                      date: todayStr,
                      focusMinutes: addedMins,
                      completedPomodoros: session.status === "completed" ? 1 : 0,
                    },
                  ].slice(-84);

              const basePeak =
                Array.isArray(base.peakHourMetrics) && base.peakHourMetrics.length > 0
                  ? base.peakHourMetrics
                  : createEmptyAnalytics().peakHourMetrics;
              const updatedPeak = basePeak.map((h) =>
                h.hour === currentHour
                  ? { ...h, totalMinutes: (h.totalMinutes || 0) + addedMins }
                  : h
              );

              const newSessionRecord: FocusSessionWithRelations = {
                id: loggedSessionId || `demo-sess-${Date.now()}`,
                user_id: user?.id || "demo-user-id",
                project_id: resolvedProjectId,
                card_id: selectedCard?.id || null,
                task_id: selectedTask?.id || null,
                mode: session.mode,
                planned_seconds: session.plannedSeconds,
                actual_seconds: session.actualSeconds,
                status: session.status,
                focus_rating: null,
                notes: null,
                started_at: startedAt,
                ended_at: now.toISOString(),
                created_at: now.toISOString(),
                project: linkedProj
                  ? {
                      id: linkedProj.id,
                      name: linkedProj.name,
                      color: linkedProj.color,
                      default_hourly_rate: linkedProj.default_hourly_rate,
                    }
                  : null,
                card: selectedCard
                  ? {
                      id: selectedCard.id,
                      title: selectedCard.title,
                      stopwatch_total_seconds:
                        (selectedCard.stopwatch_total_seconds || 0) +
                        session.actualSeconds,
                    }
                  : null,
                task: selectedTask
                  ? {
                      id: selectedTask.id,
                      title: selectedTask.title,
                      status: selectedTask.status,
                    }
                  : null,
              };

              return {
                ...base,
                totalFocusMinutes: (base.totalFocusMinutes || 0) + addedMins,
                completedPomodoros:
                  session.status === "completed"
                    ? (base.completedPomodoros || 0) + 1
                    : base.completedPomodoros || 0,
                totalProjectValueVnd: (base.totalProjectValueVnd || 0) + addedValueVnd,
                dailyMetrics: updatedDaily,
                heatmapMetrics: updatedHeatmap,
                peakHourMetrics: updatedPeak,
                recentSessions: [
                  newSessionRecord,
                  ...(Array.isArray(base.recentSessions) ? base.recentSessions : []),
                ].slice(0, 15),
              };
            });
          }

          refreshAnalytics(rangeDays);
        }
      } catch (err: any) {
        console.error("Error logging focus session:", err);
      }
    },
    [
      selectedCard,
      selectedTask,
      projects,
      user?.id,
      isDemo,
      rangeDays,
      refreshAnalytics,
      setCards,
      setAnalyticsData,
    ]
  );

  const timer = usePomodoroTimer({
    settings: safeSettings,
    onSessionComplete: handleSessionComplete,
  });

  const wakeLock = useScreenWakeLock(
    timer.isRunning && timer.studioPrefs.wakeLockEnabled
  );
  const pip = useDocumentPip();

  const openSettingsDialog = useCallback(() => {
    setSettingsForm({
      focus_minutes: String(safeSettings.focus_minutes || 25),
      deep_work_minutes: String(timer.studioPrefs.deepWorkMinutes || 50),
      short_break_minutes: String(safeSettings.short_break_minutes || 5),
      long_break_minutes: String(safeSettings.long_break_minutes || 15),
      long_break_interval: String(safeSettings.long_break_interval || 4),
      daily_goal_minutes: String(safeSettings.daily_goal_minutes || 240),
      auto_start_breaks: Boolean(safeSettings.auto_start_breaks),
      auto_start_pomodoros: Boolean(safeSettings.auto_start_pomodoros),
      chime_sound: timer.studioPrefs.chimeSound,
      auto_pause_ambient_on_break: timer.studioPrefs.autoPauseAmbientOnBreak,
      wake_lock_enabled: timer.studioPrefs.wakeLockEnabled,
    });
    setIsSettingsOpen(true);
  }, [safeSettings, timer.studioPrefs]);

  const currentElapsedSeconds = useMemo(() => {
    if (timer.mode === "short_break" || timer.mode === "long_break") {
      return 0;
    }
    if (timer.mode === "stopwatch") {
      return timer.stopwatchElapsed;
    }
    return Math.max(0, timer.totalPlannedSeconds - timer.secondsLeft);
  }, [
    timer.mode,
    timer.stopwatchElapsed,
    timer.totalPlannedSeconds,
    timer.secondsLeft,
  ]);

  useEffect(() => {
    let isMounted = true;

    async function loadInitialData() {
      try {
        if (isDemo) {
          setIsLoading(false);
          return;
        }

        const cached =
          getWorkspaceCache<PomodoroBootstrapPayload>(user?.id, "pomodoro") ??
          readWorkspaceDiskCache<PomodoroBootstrapPayload>(user?.id, "pomodoro");
        if (cached) {
          setSettings(cached.settings);
          setProjects(cached.projects);
          setCards(cached.cards);
          setTasks(cached.tasks);
          setDistractions(cached.distractions);
          setIsLoading(false);
        }

        const cachedAnalytics =
          getWorkspaceCache<PomodoroAnalyticsData>(user?.id, "pomodoro", "analytics") ??
          readWorkspaceDiskCache<PomodoroAnalyticsData>(user?.id, "pomodoro", "analytics");
        if (cachedAnalytics) {
          setAnalyticsData(cachedAnalytics);
        }

        const res = await fetchRustBootstrapWithFallback<PomodoroBootstrapPayload>(
          "/api/v1/bootstrap/pomodoro",
          () => getPomodoroBootstrapAction()
        );
        if (!isMounted) return;

        if (res.success && res.data) {
          const d = res.data;
          setSettings(d.settings);
          setProjects(d.projects);
          setCards(d.cards);
          setTasks(d.tasks);
          setDistractions(d.distractions);
          setWorkspaceCache<PomodoroBootstrapPayload>(user?.id, "pomodoro", d);
        }

        // Release UI immediately; analytics updates silently in background
        setIsLoading(false);
        void refreshAnalytics(rangeDaysRef.current);
      } catch (err: any) {
        console.error("Failed to load Pomodoro studio data:", err);
      } finally {
        if (isMounted) setIsLoading(false);
      }
    }

    loadInitialData();

    return () => {
      isMounted = false;
    };
  }, [
    isDemo,
    user?.id,
    refreshAnalytics,
    setSettings,
    setProjects,
    setCards,
    setTasks,
    setDistractions,
    setAnalyticsData,
  ]);

  // Refresh personal tasks in Supabase mode when Alt+N QuickCapture creates a task
  useEffect(() => {
    if (isDemo || typeof window === "undefined") return;
    const handleWorkspaceChanged = (ev: Event) => {
      const customEv = ev as CustomEvent<{ type?: string }>;
      if (customEv.detail?.type === "task") {
        getPersonalTasksAction()
          .then((res) => {
            if (res.success && res.tasks) setTasks(res.tasks);
          })
          .catch(() => {});
      }
    };
    window.addEventListener(WORKSPACE_DATA_CHANGED_EVENT, handleWorkspaceChanged);
    return () => {
      window.removeEventListener(WORKSPACE_DATA_CHANGED_EVENT, handleWorkspaceChanged);
    };
  }, [isDemo, setTasks]);

  useEffect(() => {
    const key = `${paramCardId || ""}:${paramTaskId || ""}`;
    if (key === ":" || appliedParamRef.current === key) return;

    if (paramCardId && cards.length > 0) {
      const match = cards.find((c) => c.id === paramCardId);
      if (match) {
        setSelectedCard(match);
        setSelectedTask(null);
        appliedParamRef.current = key;
      }
    } else if (paramTaskId && tasks.length > 0) {
      const match = tasks.find((t) => t.id === paramTaskId);
      if (match) {
        setSelectedTask(match);
        setSelectedCard(null);
        appliedParamRef.current = key;
      }
    }
  }, [paramCardId, paramTaskId, cards, tasks]);

  const storeLinkedTarget = usePomodoroStore((s) => s.linkedTarget);
  const setStoreLinkedTarget = usePomodoroStore((s) => s.setLinkedTarget);
  const restoredTargetRef = useRef(false);

  const handleSelectLinkedCard = useCallback(
    (card: KanbanCardWithDetails | null) => {
      restoredTargetRef.current = true;
      setSelectedCard(card);
      if (card) {
        setSelectedTask(null);
      } else {
        setStoreLinkedTarget(null);
      }
    },
    [setStoreLinkedTarget]
  );

  const handleSelectLinkedTask = useCallback(
    (task: PersonalTask | null) => {
      restoredTargetRef.current = true;
      setSelectedTask(task);
      if (task) {
        setSelectedCard(null);
      } else {
        setStoreLinkedTarget(null);
      }
    },
    [setStoreLinkedTarget]
  );

  useEffect(() => {
    if (
      restoredTargetRef.current ||
      selectedCard ||
      selectedTask ||
      paramCardId ||
      paramTaskId
    ) {
      return;
    }
    if (storeLinkedTarget) {
      if (storeLinkedTarget.cardId && cards.length > 0) {
        const match = cards.find((c) => c.id === storeLinkedTarget.cardId);
        if (match) {
          setSelectedCard(match);
          restoredTargetRef.current = true;
        }
      } else if (storeLinkedTarget.taskId && tasks.length > 0) {
        const match = tasks.find((t) => t.id === storeLinkedTarget.taskId);
        if (match) {
          setSelectedTask(match);
          restoredTargetRef.current = true;
        }
      }
    }
  }, [storeLinkedTarget, selectedCard, selectedTask, paramCardId, paramTaskId, cards, tasks]);

  useEffect(() => {
    if (selectedCard) {
      setStoreLinkedTarget({
        title: selectedCard.title,
        projectId: selectedCard.project_id || null,
        cardId: selectedCard.id,
        taskId: null,
      });
    } else if (selectedTask) {
      setStoreLinkedTarget({
        title: selectedTask.title,
        projectId: selectedTask.project_id || null,
        cardId: null,
        taskId: selectedTask.id,
      });
    } else if (restoredTargetRef.current) {
      setStoreLinkedTarget(null);
    }
  }, [selectedCard, selectedTask, setStoreLinkedTarget]);

  const startTimer = timer.start;
  useEffect(() => {
    if (paramAction === "start" && !isLoading && !autoStartAppliedRef.current) {
      autoStartAppliedRef.current = true;
      startTimer();
      router.replace("/pomodoro");
    }
  }, [paramAction, isLoading, startTimer, router]);

  // Global Keyboard Shortcuts inside Focus Studio (guarded against inputs, dialogs, and modifiers)
  const togglePlayRef = useRef<() => void>(() => {});
  togglePlayRef.current = () => {
    if (timer.isRunning) timer.pause();
    else timer.start();
  };
  const resetTimer = timer.reset;
  const toggleAmbientSound = ambientMixer.togglePlay;

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.isComposing || e.keyCode === 229 || e.repeat) return;
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.tagName === "SELECT" ||
          target.isContentEditable)
      ) {
        return;
      }
      if (document.querySelector('[role="dialog"], [role="alertdialog"], [role="menu"]')) {
        return;
      }

      if (e.code === "Space") {
        if (
          target?.closest(
            "button, a, [role='slider'], [role='tab'], [role='button'], [role='checkbox'], [role='switch'], [role='radio'], [role='menuitem'], [role='option'], [role='combobox']"
          )
        ) {
          return;
        }
        e.preventDefault();
        togglePlayRef.current();
      } else if (e.key === "r" || e.key === "R") {
        e.preventDefault();
        resetTimer();
      } else if (e.key === "f" || e.key === "F") {
        e.preventDefault();
        setIsZenMode((prev) => {
          const next = !prev;
          if (next) setActiveTab("studio");
          return next;
        });
      } else if (e.key === "m" || e.key === "M") {
        e.preventDefault();
        toggleAmbientSound();
      } else if (e.key === "d" || e.key === "D") {
        e.preventDefault();
        setIsZenMode(false);
        setActiveTab("studio");
        window.setTimeout(() => {
          distractionInputRef.current?.focus();
        }, 40);
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [resetTimer, toggleAmbientSound]);

  const handleSaveSettings = async () => {
    const clamp = (raw: string, min: number, max: number, fallback: number) => {
      const parsed = parseInt(raw, 10);
      if (isNaN(parsed)) return fallback;
      return Math.max(min, Math.min(max, parsed));
    };

    const payload = {
      focus_minutes: clamp(settingsForm.focus_minutes, 1, 180, 25),
      short_break_minutes: clamp(settingsForm.short_break_minutes, 1, 60, 5),
      long_break_minutes: clamp(settingsForm.long_break_minutes, 1, 90, 15),
      long_break_interval: clamp(settingsForm.long_break_interval, 1, 12, 4),
      daily_goal_minutes: clamp(settingsForm.daily_goal_minutes, 15, 1440, 240),
      auto_start_breaks: settingsForm.auto_start_breaks,
      auto_start_pomodoros: settingsForm.auto_start_pomodoros,
    };

    try {
      const res = await saveFocusSettingsAction(payload);
      if (res.success && res.settings) {
        timer.setStudioPrefs({
          deepWorkMinutes: clamp(settingsForm.deep_work_minutes, 15, 180, 50),
          chimeSound: settingsForm.chime_sound,
          autoPauseAmbientOnBreak: settingsForm.auto_pause_ambient_on_break,
          wakeLockEnabled: settingsForm.wake_lock_enabled,
        });
        setSettings(res.settings);
        setIsSettingsOpen(false);
        toast.success("Đã cập nhật cấu hình Pomodoro thành công!");
      } else {
        toast.error(res.error || "Không thể lưu cài đặt.");
      }
    } catch {
      toast.error("Lỗi khi cập nhật cài đặt.");
    }
  };

  const handleToggleTaskDone = useCallback(
    async (task: PersonalTask) => {
      const prevStatus = task.status;
      const prevCompletedAt = task.completed_at;
      const nextStatus = task.status === "done" ? "todo" : "done";
      const nextCompletedAt =
        nextStatus === "done" ? new Date().toISOString() : null;

      setTasks((prev) =>
        prev.map((t) =>
          t.id === task.id
            ? { ...t, status: nextStatus, completed_at: nextCompletedAt }
            : t
        )
      );
      setSelectedTask((prev) =>
        prev && prev.id === task.id
          ? { ...prev, status: nextStatus, completed_at: nextCompletedAt }
          : prev
      );

      if (!isDemo) {
        const res = await toggleTaskStatusAction(task.id, task.status);
        if (!res.success) {
          setTasks((prev) =>
            prev.map((t) =>
              t.id === task.id
                ? { ...t, status: prevStatus, completed_at: prevCompletedAt }
                : t
            )
          );
          setSelectedTask((prev) =>
            prev && prev.id === task.id
              ? { ...prev, status: prevStatus, completed_at: prevCompletedAt }
              : prev
          );
          toast.error(res.error || "Không thể cập nhật trạng thái nhiệm vụ.");
          return;
        }
      }
      toast.success(
        nextStatus === "done"
          ? `Đã hoàn thành "${task.title}"!`
          : `Đã mở lại "${task.title}"`
      );
    },
    [isDemo, setTasks]
  );

  const handleToggleCardChecklist = useCallback(
    async (cardId: string, checklistId: string, nextCompleted: boolean) => {
      const applyState = (completedFlag: boolean) => (card: KanbanCardWithDetails) => {
        if (card.id !== cardId) return card;
        const nextList = (card.checklists || []).map((c) =>
          c.id === checklistId ? { ...c, is_completed: completedFlag } : c
        );
        const completedCount = nextList.filter((c) => c.is_completed).length;
        return {
          ...card,
          checklists: nextList,
          checklist_completed: completedCount,
          checklist_total: nextList.length,
        };
      };

      setCards((prev) => prev.map(applyState(nextCompleted)));
      setSelectedCard((prev) => (prev ? applyState(nextCompleted)(prev) : null));

      if (!isDemo) {
        const res = await toggleCardChecklistAction(checklistId, nextCompleted);
        if (!res.success) {
          setCards((prev) => prev.map(applyState(!nextCompleted)));
          setSelectedCard((prev) => (prev ? applyState(!nextCompleted)(prev) : null));
          toast.error(res.error || "Không thể cập nhật checklist.");
        }
      }
    },
    [isDemo, setCards]
  );

  const handleAddCardChecklist = useCallback(
    async (cardId: string, title: string) => {
      let createdItem = {
        id: `chk-${Date.now()}`,
        card_id: cardId,
        title,
        is_completed: false,
        position: Date.now(),
        created_at: new Date().toISOString(),
      };

      if (!isDemo) {
        const res = await addCardChecklistAction(cardId, title);
        if (!res.success || !res.checklist) {
          toast.error(res.error || "Không thể thêm checklist.");
          return;
        }
        createdItem = res.checklist;
      }

      const appendChecklist = (card: KanbanCardWithDetails): KanbanCardWithDetails => {
        if (card.id !== cardId) return card;
        const nextList = [...(card.checklists || []), createdItem];
        return {
          ...card,
          checklists: nextList,
          checklist_total: nextList.length,
        };
      };

      setCards((prev) => prev.map(appendChecklist));
      setSelectedCard((prev) => (prev ? appendChecklist(prev) : null));
    },
    [isDemo, setCards]
  );

  const persistSessionReview = useCallback(
    async (rating: number | null, notes: string): Promise<boolean> => {
      const review = timer.pendingReview;
      if (!review) return false;

      if (!isDemo) {
        const resolvedId =
          review.sessionId || (await timer.resolvePendingSessionId(review.localId));
        if (!resolvedId) {
          toast.error("Chưa đồng bộ được phiên với server để lưu đánh giá.");
          return false;
        }
        const res = await updateFocusSessionReviewAction(resolvedId, {
          focus_rating: rating,
          notes: notes || null,
        });
        if (!res.success) {
          toast.error(res.error || "Không thể lưu đánh giá phiên tập trung.");
          return false;
        }
        return true;
      }

      setAnalyticsData((prev) => {
        if (!prev || !Array.isArray(prev.recentSessions)) return prev;
        const updated = prev.recentSessions.map((sess, idx) =>
          idx === 0 || (review.sessionId && sess.id === review.sessionId)
            ? { ...sess, focus_rating: rating, notes: notes || null }
            : sess
        );
        return { ...prev, recentSessions: updated };
      });
      return true;
    },
    [timer, isDemo, setAnalyticsData]
  );

  const handleSaveReview = useCallback(
    async (rating: number | null, notes: string, markTaskDone: boolean) => {
      const ok = await persistSessionReview(rating, notes);
      if (markTaskDone && selectedTask && selectedTask.status !== "done") {
        await handleToggleTaskDone(selectedTask);
      }
      timer.clearPendingReview();
      refreshAnalytics(rangeDays);
      if (ok) {
        toast.success("Đã lưu check-in phiên tập trung!");
      }
    },
    [
      persistSessionReview,
      selectedTask,
      handleToggleTaskDone,
      timer,
      refreshAnalytics,
      rangeDays,
    ]
  );

  const handleExtendSession = useCallback(
    async (extraMinutes: number, rating: number | null, notes: string) => {
      await persistSessionReview(rating, notes);
      timer.extendAndResume(extraMinutes);
      toast.success(`Đã cộng thêm ${extraMinutes} phút — tiếp tục guồng tập trung!`);
    },
    [persistSessionReview, timer]
  );

  const handleRangeDaysChange = useCallback(
    (days: 7 | 14 | 30) => {
      setRangeDays(days);
      if (!isDemo) {
        refreshAnalytics(days);
      }
    },
    [isDemo, refreshAnalytics]
  );

  const activeProject = useMemo(() => {
    const pid = selectedCard?.project_id || selectedTask?.project_id;
    if (!pid) return undefined;
    return projects.find((p) => p.id === pid);
  }, [selectedCard, selectedTask, projects]);

  const activeItemTitle = selectedCard?.title || selectedTask?.title;

  const todayFocusMinutes = useMemo(() => {
    const todayStr = format(new Date(), "yyyy-MM-dd");
    const todayBucket = safeAnalytics.dailyMetrics.find((m) => m.date === todayStr);
    return todayBucket?.focusMinutes ?? 0;
  }, [safeAnalytics.dailyMetrics]);

  const todayProgressPercent = useMemo(() => {
    const goal = safeSettings.daily_goal_minutes || 240;
    return Math.min(100, Math.round((todayFocusMinutes / goal) * 100));
  }, [safeSettings.daily_goal_minutes, todayFocusMinutes]);

  // In Demo mode, expand dailyMetrics dynamically from heatmapMetrics when 14 or 30 days is selected
  const displayedAnalytics = useMemo(() => {
    if (!isDemo || rangeDays === 7) return safeAnalytics;
    const heat = safeAnalytics.heatmapMetrics || [];
    if (heat.length === 0) return safeAnalytics;

    const sliced = heat.slice(-rangeDays);
    const expandedDaily: DailyFocusMetric[] = sliced.map((h) => {
      const existing = safeAnalytics.dailyMetrics.find((m) => m.date === h.date);
      return {
        date: h.date,
        dayName: format(new Date(`${h.date}T00:00:00`), "dd/MM", { locale: vi }),
        focusMinutes: h.focusMinutes,
        completedPomodoros: h.completedPomodoros,
        projectMinutes:
          existing?.projectMinutes ||
          (h.focusMinutes > 0
            ? {
                "Dự án Kayden Base": Math.round(h.focusMinutes * 0.6),
                "Tối ưu hoá Hiệu năng Next.js": Math.round(h.focusMinutes * 0.4),
              }
            : {}),
      };
    });
    const totalFocusMinutes = expandedDaily.reduce((s, d) => s + d.focusMinutes, 0);
    const completedPomodoros = expandedDaily.reduce(
      (s, d) => s + d.completedPomodoros,
      0
    );
    const totalProjectValueVnd = Math.round((totalFocusMinutes / 60) * 250000);

    return {
      ...safeAnalytics,
      totalFocusMinutes,
      completedPomodoros,
      totalProjectValueVnd,
      dailyMetrics: expandedDaily,
    };
  }, [isDemo, rangeDays, safeAnalytics]);

  if (isLoading) {
    return <PomodoroStudioSkeleton />;
  }

  return (
    <div className="space-y-6 max-w-7xl mx-auto pb-12">
      {/* Top Header & Navigation Bar */}
      <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 border-b pb-4">
        <div>
          <div className="flex items-center gap-2.5">
            <h1 className="text-2xl sm:text-3xl font-bold tracking-tight">
              {t.pages.pomodoro.title}
            </h1>
            <Badge
              variant="outline"
              className="gap-1 border-rose-500/40 text-rose-500 font-semibold text-xs py-0.5"
            >
              <Flame className="h-3 w-3 fill-rose-500 text-rose-500" />
              {t.pages.pomodoro.badge}
            </Badge>
          </div>
          <p className="text-xs sm:text-sm text-muted-foreground mt-1">
            {t.pages.pomodoro.subtitle}
          </p>
        </div>

        {/* Header Actions */}
        <div className="flex items-center gap-2 self-stretch sm:self-auto">
          <div className="hidden md:flex items-center gap-2 px-3 py-1.5 rounded-xl border bg-card/60 text-xs">
            <Clock className="h-3.5 w-3.5 text-primary" />
            <span className="text-muted-foreground">Mục tiêu hôm nay:</span>
            <span className="font-bold text-foreground">
              {todayFocusMinutes}/{safeSettings.daily_goal_minutes}p
            </span>
            <span className="text-[11px] font-semibold text-emerald-600 dark:text-emerald-400">
              ({todayProgressPercent}%)
            </span>
          </div>

          <Button
            variant="outline"
            size="sm"
            onClick={openSettingsDialog}
            className="h-9 gap-1.5 text-xs"
          >
            <Settings className="h-3.5 w-3.5" />
            <span>Cài đặt</span>
          </Button>

          <Button
            variant="default"
            size="sm"
            onClick={() => {
              setActiveTab("studio");
              setIsZenMode(true);
            }}
            className="h-9 gap-1.5 text-xs bg-rose-600 hover:bg-rose-700 text-white shadow-xs"
          >
            <Maximize2 className="h-3.5 w-3.5" />
            <span>Zen Fullscreen</span>
          </Button>
        </div>
      </div>

      {/* Main Tabs Navigation */}
      <Tabs
        value={activeTab}
        onValueChange={setActiveTab}
        className="w-full space-y-6"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <TabsList className="grid grid-cols-2 w-full sm:w-auto sm:min-w-[320px]">
            <TabsTrigger value="studio" className="gap-1.5 text-xs font-semibold">
              <Timer className="h-3.5 w-3.5" />
              <span>Phòng Tập Trung</span>
            </TabsTrigger>
            <TabsTrigger value="analytics" className="gap-1.5 text-xs font-semibold">
              <BarChart3 className="h-3.5 w-3.5" />
              <span>Thống Kê ({safeAnalytics.completedPomodoros} 🍅)</span>
            </TabsTrigger>
          </TabsList>

          {/* Subtle Keyboard Shortcuts Legend (Desktop) */}
          <div className="hidden xl:flex items-center gap-2 text-[11px] text-muted-foreground">
            <Keyboard className="h-3.5 w-3.5" />
            <span>
              <kbd className="px-1.5 py-0.5 rounded border bg-muted text-[10px]">Space</kbd> Chạy/Dừng ·{" "}
              <kbd className="px-1.5 py-0.5 rounded border bg-muted text-[10px]">R</kbd> Đặt lại ·{" "}
              <kbd className="px-1.5 py-0.5 rounded border bg-muted text-[10px]">F</kbd> Zen ·{" "}
              <kbd className="px-1.5 py-0.5 rounded border bg-muted text-[10px]">M</kbd> Nhạc ·{" "}
              <kbd className="px-1.5 py-0.5 rounded border bg-muted text-[10px]">D</kbd> Xao nhãng
            </span>
          </div>
        </div>

        {/* TAB 1: STUDIO WORKSPACE */}
        <TabsContent value="studio" forceMount className="space-y-6 mt-0">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            {/* Left / Main Column: Task Linker & Timer Stage */}
            <div className="lg:col-span-7 space-y-6">
              <TaskCardLinker
                projects={projects}
                cards={cards}
                tasks={tasks}
                selectedCardId={selectedCard?.id}
                selectedTaskId={selectedTask?.id}
                onSelectCard={handleSelectLinkedCard}
                onSelectTask={handleSelectLinkedTask}
                currentElapsedSeconds={currentElapsedSeconds}
                sessionIntention={timer.sessionIntention}
                onIntentionChange={timer.setSessionIntention}
                onToggleTaskDone={handleToggleTaskDone}
                onToggleCardChecklist={handleToggleCardChecklist}
                onAddCardChecklist={handleAddCardChecklist}
              />

              <PomodoroTimerStage
                mode={timer.mode}
                onModeChange={timer.setMode}
                isRunning={timer.isRunning}
                secondsLeft={timer.secondsLeft}
                stopwatchElapsed={timer.stopwatchElapsed}
                totalPlannedSeconds={timer.totalPlannedSeconds}
                progressPercent={timer.progressPercent}
                pomodoroCount={timer.pomodoroCount}
                isZenMode={isZenMode}
                onToggleZenMode={() => setIsZenMode((prev) => !prev)}
                onStart={timer.start}
                onPause={timer.pause}
                onReset={timer.reset}
                onSkip={timer.skip}
                activeItemTitle={activeItemTitle}
                activeProjectName={activeProject?.name}
                activeProjectColor={activeProject?.color}
                sessionIntention={timer.sessionIntention}
                isAmbientPlaying={ambientMixer.isPlaying}
                onToggleAmbient={ambientMixer.togglePlay}
                focusMinutes={safeSettings.focus_minutes || 25}
                deepWorkMinutes={timer.studioPrefs.deepWorkMinutes || 50}
                shortBreakMinutes={safeSettings.short_break_minutes || 5}
                longBreakMinutes={safeSettings.long_break_minutes || 15}
                onAdjustMinutes={timer.adjustMinutes}
                onSetCustomMinutes={timer.setCustomMinutes}
                breathingPattern={timer.studioPrefs.breathingPattern}
                onBreathingPatternChange={(pattern) =>
                  timer.setStudioPrefs({ breathingPattern: pattern })
                }
                wakeLockSupported={wakeLock.isSupported}
                wakeLockActive={wakeLock.isLocked}
                wakeLockEnabled={timer.studioPrefs.wakeLockEnabled}
                onToggleWakeLock={() =>
                  timer.setStudioPrefs({
                    wakeLockEnabled: !timer.studioPrefs.wakeLockEnabled,
                  })
                }
                pipSupported={pip.isSupported}
                pipOpen={pip.isOpen}
                onTogglePip={pip.togglePip}
                onOpenQuickDistraction={() => {
                  setActiveTab("studio");
                  window.setTimeout(() => distractionInputRef.current?.focus(), 60);
                }}
              />

              <div className="p-4 rounded-xl border border-dashed bg-muted/20 text-xs text-muted-foreground flex items-center gap-3">
                <Sparkles className="h-4 w-4 text-amber-500 shrink-0" />
                <p>
                  <strong className="text-foreground">Nguyên tắc Tập trung Sâu:</strong> Đặt mục tiêu 1 câu rõ ràng, gõ <code className="text-[11px]">D</code> nếu nảy ra việc xao nhãng, và giữ màn hình tập trung trọn vẹn một phiên.
                </p>
              </div>
            </div>

            {/* Right Column: Ambient Sound Mixer & Distraction Pad */}
            <div className="lg:col-span-5 space-y-6">
              <div className="p-4 rounded-xl border bg-card/60 shadow-xs space-y-2">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-semibold text-foreground flex items-center gap-1.5">
                    <Flame className="h-3.5 w-3.5 text-rose-500" />
                    Tiến độ Mục tiêu Hằng ngày
                  </span>
                  <span className="font-bold text-foreground">
                    {todayFocusMinutes} / {safeSettings.daily_goal_minutes} phút
                  </span>
                </div>
                <Progress value={todayProgressPercent} className="h-2" />
                <p className="text-[11px] text-muted-foreground">
                  Đã đạt {todayProgressPercent}% mục tiêu. Tiếp tục nỗ lực để duy trì chuỗi làm việc hiệu quả!
                </p>
              </div>

              <AmbientSoundMixer
                mixer={ambientMixer}
                isZenMode={isZenMode}
                timerMode={timer.mode}
                isTimerRunning={timer.isRunning}
                autoPauseOnBreak={timer.studioPrefs.autoPauseAmbientOnBreak}
                onToggleAutoPauseOnBreak={(checked) =>
                  timer.setStudioPrefs({ autoPauseAmbientOnBreak: checked })
                }
              />

              <DistractionPad
                inputRef={distractionInputRef}
                currentSessionId={timer.activeSessionId || undefined}
                initialDistractions={distractions}
                onDistractionsChange={setDistractions}
                onTaskCreated={() => {
                  if (isLocalDemoMode()) {
                    const localTasks = peekStoredItem<PersonalTask[]>(
                      DEMO_STORAGE_KEYS.CALENDAR_TASKS,
                      []
                    );
                    setTasks(localTasks);
                    return;
                  }
                  getPersonalTasksAction().then((res) => {
                    if (res.success && res.tasks) setTasks(res.tasks);
                  });
                }}
              />
            </div>
          </div>
        </TabsContent>

        {/* TAB 2: ANALYTICS & DEEP WORK INSIGHTS */}
        <TabsContent value="analytics" className="space-y-6 mt-0">
          <FocusAnalyticsPanel
            totalFocusMinutes={displayedAnalytics.totalFocusMinutes}
            completedPomodoros={displayedAnalytics.completedPomodoros}
            totalProjectValueVnd={displayedAnalytics.totalProjectValueVnd}
            dailyGoalMinutes={safeSettings.daily_goal_minutes}
            dailyMetrics={displayedAnalytics.dailyMetrics}
            peakHourMetrics={displayedAnalytics.peakHourMetrics}
            recentSessions={displayedAnalytics.recentSessions}
            heatmapMetrics={displayedAnalytics.heatmapMetrics}
            projects={projects}
            rangeDays={rangeDays}
            onRangeDaysChange={handleRangeDaysChange}
            isRefreshing={isAnalyticsRefreshing}
          />
        </TabsContent>
      </Tabs>

      {/* Document Picture-in-Picture Portal */}
      <PipMiniTimer
        container={pip.pipContainer}
        mode={timer.mode}
        isRunning={timer.isRunning}
        secondsLeft={timer.secondsLeft}
        stopwatchElapsed={timer.stopwatchElapsed}
        activeTitle={activeItemTitle}
        sessionIntention={timer.sessionIntention}
        isAmbientPlaying={ambientMixer.isPlaying}
        onStart={timer.start}
        onPause={timer.pause}
        onReset={timer.reset}
        onAddFiveMinutes={() => timer.adjustMinutes(5)}
        onToggleAmbient={ambientMixer.togglePlay}
      />

      {/* Post-Session Check-in & Flexible Flow Extension Dialog */}
      <SessionReviewDialog
        open={Boolean(timer.pendingReview)}
        review={timer.pendingReview}
        linkedTask={selectedTask}
        onClose={timer.clearPendingReview}
        onSaveReview={handleSaveReview}
        onExtend={handleExtendSession}
      />

      {/* SETTINGS DIALOG */}
      <Dialog open={isSettingsOpen} onOpenChange={setIsSettingsOpen}>
        <DialogContent className="sm:max-w-md max-h-[90dvh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Settings className="h-4 w-4 text-primary" />
              <span>Cấu hình Focus Studio</span>
            </DialogTitle>
            <DialogDescription>
              Tùy chỉnh thời lượng phiên (kể cả Deep Work), âm báo kết thúc và chế độ chạy nền.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4 py-2 text-sm">
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label htmlFor="focus_minutes" className="text-xs">
                  🍅 Pomodoro (phút)
                </Label>
                <Input
                  id="focus_minutes"
                  type="number"
                  min={1}
                  max={180}
                  value={settingsForm.focus_minutes}
                  onChange={(e) =>
                    setSettingsForm((prev) => ({
                      ...prev,
                      focus_minutes: e.target.value,
                    }))
                  }
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="deep_work_minutes" className="text-xs">
                  ⚡ Deep Work (phút)
                </Label>
                <Input
                  id="deep_work_minutes"
                  type="number"
                  min={15}
                  max={180}
                  value={settingsForm.deep_work_minutes}
                  onChange={(e) =>
                    setSettingsForm((prev) => ({
                      ...prev,
                      deep_work_minutes: e.target.value,
                    }))
                  }
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label htmlFor="short_break_minutes" className="text-xs">
                  ☕ Nghỉ ngắn (phút)
                </Label>
                <Input
                  id="short_break_minutes"
                  type="number"
                  min={1}
                  max={60}
                  value={settingsForm.short_break_minutes}
                  onChange={(e) =>
                    setSettingsForm((prev) => ({
                      ...prev,
                      short_break_minutes: e.target.value,
                    }))
                  }
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="long_break_minutes" className="text-xs">
                  🌿 Nghỉ dài (phút)
                </Label>
                <Input
                  id="long_break_minutes"
                  type="number"
                  min={1}
                  max={90}
                  value={settingsForm.long_break_minutes}
                  onChange={(e) =>
                    setSettingsForm((prev) => ({
                      ...prev,
                      long_break_minutes: e.target.value,
                    }))
                  }
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label htmlFor="long_break_interval" className="text-xs">
                  🔄 Chu kỳ nghỉ dài (phiên)
                </Label>
                <Input
                  id="long_break_interval"
                  type="number"
                  min={1}
                  max={12}
                  value={settingsForm.long_break_interval}
                  onChange={(e) =>
                    setSettingsForm((prev) => ({
                      ...prev,
                      long_break_interval: e.target.value,
                    }))
                  }
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="daily_goal_minutes" className="text-xs">
                  🎯 Mục tiêu ngày (phút)
                </Label>
                <Input
                  id="daily_goal_minutes"
                  type="number"
                  min={15}
                  max={1440}
                  value={settingsForm.daily_goal_minutes}
                  onChange={(e) =>
                    setSettingsForm((prev) => ({
                      ...prev,
                      daily_goal_minutes: e.target.value,
                    }))
                  }
                />
              </div>
            </div>

            {/* Completion Chime Sound Selector */}
            <div className="space-y-1.5 pt-2 border-t">
              <Label htmlFor="chime_sound_select" className="text-xs">
                🔔 Âm báo khi hết giờ
              </Label>
              <div className="flex items-center gap-2">
                <select
                  id="chime_sound_select"
                  value={settingsForm.chime_sound}
                  onChange={(e) =>
                    setSettingsForm((prev) => ({
                      ...prev,
                      chime_sound: e.target.value as ChimeSoundType,
                    }))
                  }
                  className="flex-1 h-9 rounded-md border border-input bg-background px-3 py-1 text-xs shadow-xs focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
                >
                  <option value="singing_bowl">Chuông thiền (Singing Bowl)</option>
                  <option value="soft_piano">Piano nhẹ nhàng</option>
                  <option value="digital_ping">Digital Ping gọn nhẹ</option>
                  <option value="silent">Im lặng (Chỉ thông báo)</option>
                </select>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => timer.previewChime(settingsForm.chime_sound)}
                  className="h-9 text-xs gap-1 shrink-0"
                >
                  <Volume2 className="h-3.5 w-3.5" />
                  <span>Nghe thử</span>
                </Button>
              </div>
            </div>

            <div className="pt-2 border-t space-y-3">
              <div className="flex items-center justify-between gap-3">
                <div>
                  <p className="text-xs font-medium text-foreground">
                    Tự động chuyển sang phiên nghỉ
                  </p>
                  <p className="text-[11px] text-muted-foreground">
                    Tự động đếm giờ nghỉ khi phiên tập trung kết thúc
                  </p>
                </div>
                <Switch
                  aria-label="Tự động chuyển sang phiên nghỉ"
                  checked={settingsForm.auto_start_breaks}
                  onCheckedChange={(checked) =>
                    setSettingsForm((prev) => ({
                      ...prev,
                      auto_start_breaks: checked,
                    }))
                  }
                />
              </div>

              <div className="flex items-center justify-between gap-3">
                <div>
                  <p className="text-xs font-medium text-foreground">
                    Tự động bắt đầu Pomodoro tiếp theo
                  </p>
                  <p className="text-[11px] text-muted-foreground">
                    Bắt đầu phiên tập trung mới ngay khi hết giờ nghỉ
                  </p>
                </div>
                <Switch
                  aria-label="Tự động bắt đầu Pomodoro tiếp theo"
                  checked={settingsForm.auto_start_pomodoros}
                  onCheckedChange={(checked) =>
                    setSettingsForm((prev) => ({
                      ...prev,
                      auto_start_pomodoros: checked,
                    }))
                  }
                />
              </div>

              <div className="flex items-center justify-between gap-3">
                <div>
                  <p className="text-xs font-medium text-foreground">
                    Tự tạm dừng nhạc nền khi nghỉ
                  </p>
                  <p className="text-[11px] text-muted-foreground">
                    Tạm ngưng White Noise khi nghỉ và tự bật lại lúc vào phiên mới
                  </p>
                </div>
                <Switch
                  aria-label="Tự tạm dừng nhạc nền khi nghỉ"
                  checked={settingsForm.auto_pause_ambient_on_break}
                  onCheckedChange={(checked) =>
                    setSettingsForm((prev) => ({
                      ...prev,
                      auto_pause_ambient_on_break: checked,
                    }))
                  }
                />
              </div>

              <div className="flex items-center justify-between gap-3">
                <div>
                  <p className="text-xs font-medium text-foreground">
                    Giữ sáng màn hình (Wake Lock)
                  </p>
                  <p className="text-[11px] text-muted-foreground">
                    Chống tắt màn hình điện thoại PWA khi đồng hồ đang chạy
                  </p>
                </div>
                <Switch
                  aria-label="Giữ sáng màn hình"
                  checked={settingsForm.wake_lock_enabled}
                  onCheckedChange={(checked) =>
                    setSettingsForm((prev) => ({
                      ...prev,
                      wake_lock_enabled: checked,
                    }))
                  }
                />
              </div>
            </div>
          </div>

          <DialogFooter className="gap-2 sm:gap-0">
            <Button
              variant="outline"
              size="sm"
              onClick={() => setIsSettingsOpen(false)}
            >
              Hủy
            </Button>
            <Button
              variant="default"
              size="sm"
              onClick={handleSaveSettings}
              className="bg-primary text-primary-foreground"
            >
              Lưu thay đổi
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

export default function PomodoroPage() {
  return (
    <Suspense fallback={<PomodoroStudioSkeleton />}>
      <PomodoroStudioContent />
    </Suspense>
  );
}
