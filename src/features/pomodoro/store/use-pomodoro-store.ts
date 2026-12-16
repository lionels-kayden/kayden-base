"use client";

import { create } from "zustand";
import {
  FocusMode,
  FocusSettings,
  KanbanCardWithDetails,
} from "@/types/database.types";
import {
  logFocusSessionAction,
  startInProgressFocusSessionAction,
  completeInProgressFocusSessionAction,
} from "../actions";
import { isLocalDemoMode } from "@/lib/demo-mode";
import {
  DEMO_STORAGE_KEYS,
  isWorkspaceBlankMode,
  peekStoredItem,
  setStoredItem,
} from "@/lib/offline/local-persistence";
import {
  ChimeSoundType,
  DEFAULT_FOCUS_STUDIO_PREFS,
  FocusStudioPrefs,
  playCompletionChime,
} from "../lib/focus-studio-utils";
import { useAmbientAudioStore } from "./use-ambient-audio-store";
import { format, subDays } from "date-fns";
import { vi } from "date-fns/locale";
import { toast } from "sonner";

export const POMODORO_SESSION_COMPLETED_EVENT =
  "workspace:pomodoro-session-completed";
export const POMODORO_SESSION_STORAGE_KEY = "workspace_os_active_pomodoro_v1";
export const FOCUS_STUDIO_PREFS_STORAGE_KEY = "workspace_os_focus_studio_prefs_v1";

export type TimerLifecycleStatus = "idle" | "running" | "paused";

export interface PomodoroLinkedTarget {
  title: string;
  projectId: string | null;
  cardId: string | null;
  taskId: string | null;
}

export interface PendingSessionReview {
  localId: string;
  sessionId: string | null;
  mode: FocusMode;
  actualSeconds: number;
  plannedSeconds: number;
  status: "completed" | "interrupted";
  linkedTarget: PomodoroLinkedTarget | null;
  intention: string;
  endedAt: string;
}

export interface PomodoroCompletedDetail {
  sessionId?: string | null;
  mode: FocusMode;
  plannedSeconds: number;
  actualSeconds: number;
  status: "completed" | "interrupted";
  linkedTarget: PomodoroLinkedTarget | null;
  intention?: string | null;
}

export const DEFAULT_POMODORO_SETTINGS: FocusSettings = {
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

export function getPlannedSecondsForMode(
  mode: FocusMode,
  settings: FocusSettings = DEFAULT_POMODORO_SETTINGS,
  studioPrefs: FocusStudioPrefs = DEFAULT_FOCUS_STUDIO_PREFS
): number {
  switch (mode) {
    case "pomodoro":
      return (settings.focus_minutes || 25) * 60;
    case "deep_work":
      return (studioPrefs.deepWorkMinutes || 50) * 60;
    case "short_break":
      return (settings.short_break_minutes || 5) * 60;
    case "long_break":
      return (settings.long_break_minutes || 15) * 60;
    case "stopwatch":
      return 0;
  }
}

let activePomodoroPageListeners = 0;

export function registerPomodoroPageListener(): () => void {
  activePomodoroPageListeners++;
  return () => {
    activePomodoroPageListeners = Math.max(0, activePomodoroPageListeners - 1);
  };
}

let sharedAudioCtx: AudioContext | null = null;
const sessionLogPromises = new Map<string, Promise<string | null>>();

export function unlockPomodoroAudio(): AudioContext | null {
  if (typeof window === "undefined") return null;
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext })
        .webkitAudioContext;
    if (!AudioCtx) return null;
    if (!sharedAudioCtx || (sharedAudioCtx.state as string) === "closed") {
      sharedAudioCtx = new AudioCtx();
    }
    const st = sharedAudioCtx.state as string;
    if (st === "suspended" || st === "interrupted") {
      sharedAudioCtx.resume().catch(() => {});
    }
    return sharedAudioCtx;
  } catch {
    return null;
  }
}

function playUnlockedChime(type: ChimeSoundType): void {
  if (type === "silent") return;
  const ctx = unlockPomodoroAudio();
  if (!ctx) return;
  const st = ctx.state as string;
  if (st === "suspended" || st === "interrupted") {
    ctx
      .resume()
      .then(() => {
        playCompletionChime(type, ctx);
      })
      .catch(() => {});
    return;
  }
  playCompletionChime(type, ctx);
}

interface PersistedPomodoroSnapshot {
  mode: FocusMode;
  status: TimerLifecycleStatus;
  secondsLeft: number;
  currentPlannedSeconds: number;
  stopwatchElapsed: number;
  pomodoroCount: number;
  targetTimeMs: number | null;
  stopwatchStartMs: number | null;
  settings: FocusSettings;
  linkedTarget: PomodoroLinkedTarget | null;
  sessionIntention: string;
}

function persistSnapshot(
  state: PersistedPomodoroSnapshot,
  studioPrefs: FocusStudioPrefs = DEFAULT_FOCUS_STUDIO_PREFS
): void {
  if (typeof window === "undefined") return;
  try {
    const defaultSecs = getPlannedSecondsForMode(state.mode, state.settings, studioPrefs);
    const hasMeaningfulState =
      state.status !== "idle" ||
      state.pomodoroCount > 0 ||
      Boolean(state.sessionIntention) ||
      (state.mode !== "stopwatch" && state.currentPlannedSeconds !== defaultSecs);

    if (!hasMeaningfulState) {
      window.sessionStorage.removeItem(POMODORO_SESSION_STORAGE_KEY);
      return;
    }
    window.sessionStorage.setItem(POMODORO_SESSION_STORAGE_KEY, JSON.stringify(state));
  } catch {
    // ignore storage errors
  }
}

function loadStudioPrefsFromStorage(): FocusStudioPrefs {
  if (typeof window === "undefined") return DEFAULT_FOCUS_STUDIO_PREFS;
  try {
    const raw = window.localStorage.getItem(FOCUS_STUDIO_PREFS_STORAGE_KEY);
    if (!raw) return DEFAULT_FOCUS_STUDIO_PREFS;
    const parsed = JSON.parse(raw) as Partial<FocusStudioPrefs>;
    const deepWorkMinutes =
      typeof parsed.deepWorkMinutes === "number" &&
      Number.isFinite(parsed.deepWorkMinutes)
        ? Math.max(15, Math.min(180, Math.round(parsed.deepWorkMinutes)))
        : DEFAULT_FOCUS_STUDIO_PREFS.deepWorkMinutes;
    const validChimes: ChimeSoundType[] = [
      "singing_bowl",
      "soft_piano",
      "digital_ping",
      "silent",
    ];
    const chimeSound = validChimes.includes(parsed.chimeSound as ChimeSoundType)
      ? (parsed.chimeSound as ChimeSoundType)
      : DEFAULT_FOCUS_STUDIO_PREFS.chimeSound;
    const breathingPattern =
      parsed.breathingPattern === "relax_478" ? "relax_478" : "box_4444";

    return {
      deepWorkMinutes,
      chimeSound,
      autoPauseAmbientOnBreak: Boolean(parsed.autoPauseAmbientOnBreak),
      wakeLockEnabled:
        typeof parsed.wakeLockEnabled === "boolean"
          ? parsed.wakeLockEnabled
          : DEFAULT_FOCUS_STUDIO_PREFS.wakeLockEnabled,
      breathingPattern,
    };
  } catch {
    return DEFAULT_FOCUS_STUDIO_PREFS;
  }
}

function saveStudioPrefsToStorage(prefs: FocusStudioPrefs): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(FOCUS_STUDIO_PREFS_STORAGE_KEY, JSON.stringify(prefs));
  } catch {
    // ignore storage errors
  }
}

function persistDemoCompletionOffPage(detail: PomodoroCompletedDetail): void {
  if (typeof window === "undefined" || !isLocalDemoMode()) return;
  const isWorkMode =
    detail.mode === "pomodoro" ||
    detail.mode === "deep_work" ||
    detail.mode === "stopwatch";
  if (!isWorkMode || detail.actualSeconds <= 0) return;

  try {
    if (detail.linkedTarget?.cardId) {
      const storedCards = peekStoredItem<KanbanCardWithDetails[]>(
        DEMO_STORAGE_KEYS.BOARDS_CARDS,
        []
      );
      if (Array.isArray(storedCards) && storedCards.length > 0) {
        const updatedCards = storedCards.map((c) =>
          c.id === detail.linkedTarget?.cardId
            ? {
                ...c,
                stopwatch_total_seconds:
                  (c.stopwatch_total_seconds || 0) + detail.actualSeconds,
              }
            : c
        );
        setStoredItem(DEMO_STORAGE_KEYS.BOARDS_CARDS, updatedCards);
      }
    }

    const storedProjects = peekStoredItem<
      Array<{ id: string; name: string; color: string; default_hourly_rate?: number | null }>
    >(DEMO_STORAGE_KEYS.BOARDS_PROJECTS, []);
    const linkedProj = detail.linkedTarget?.projectId
      ? storedProjects.find((p) => p.id === detail.linkedTarget?.projectId)
      : undefined;
    const hourlyRate = linkedProj?.default_hourly_rate ?? 0;
    const addedValueVnd = Math.round((detail.actualSeconds / 3600) * hourlyRate);
    const projectLabel = linkedProj?.name || "Khác";

    const now = new Date();
    const todayStr = format(now, "yyyy-MM-dd");
    const currentHour = now.getHours();
    const addedMins = Math.max(1, Math.round(detail.actualSeconds / 60));

    const existingAnalytics = peekStoredItem<{
      totalFocusMinutes: number;
      completedPomodoros: number;
      totalProjectValueVnd: number;
      dailyMetrics: Array<{
        date: string;
        dayName: string;
        focusMinutes: number;
        completedPomodoros: number;
        projectMinutes: Record<string, number>;
      }>;
      heatmapMetrics?: Array<{
        date: string;
        focusMinutes: number;
        completedPomodoros: number;
      }>;
      peakHourMetrics: Array<{
        hour: number;
        hourLabel: string;
        totalMinutes: number;
      }>;
      recentSessions: any[];
    } | null>(DEMO_STORAGE_KEYS.POMODORO_ANALYTICS, null);

    const defaultPeak = Array.from({ length: 24 }, (_, hour) => ({
      hour,
      hourLabel: `${hour.toString().padStart(2, "0")}:00`,
      totalMinutes: 0,
    }));

    const newSessionRecord = {
      id: detail.sessionId || `demo-sess-${Date.now()}`,
      user_id: "demo-user-id",
      project_id: detail.linkedTarget?.projectId || null,
      card_id: detail.linkedTarget?.cardId || null,
      task_id: detail.linkedTarget?.taskId || null,
      mode: detail.mode,
      planned_seconds: detail.plannedSeconds,
      actual_seconds: detail.actualSeconds,
      status: detail.status,
      focus_rating: null,
      notes: detail.intention?.trim() || null,
      started_at: new Date(now.getTime() - detail.actualSeconds * 1000).toISOString(),
      ended_at: now.toISOString(),
      created_at: now.toISOString(),
      project: linkedProj
        ? {
            id: linkedProj.id,
            name: linkedProj.name,
            color: linkedProj.color,
            default_hourly_rate: linkedProj.default_hourly_rate ?? 0,
          }
        : null,
      card: detail.linkedTarget?.cardId
        ? {
            id: detail.linkedTarget.cardId,
            title: detail.linkedTarget.title,
            stopwatch_total_seconds: detail.actualSeconds,
          }
        : null,
      task: detail.linkedTarget?.taskId
        ? {
            id: detail.linkedTarget.taskId,
            title: detail.linkedTarget.title,
            status: "in_progress",
          }
        : null,
    };

    if (existingAnalytics && Array.isArray(existingAnalytics.dailyMetrics)) {
      const hasToday = existingAnalytics.dailyMetrics.some((m) => m.date === todayStr);
      const updatedDaily = hasToday
        ? existingAnalytics.dailyMetrics.map((m) =>
            m.date === todayStr
              ? {
                  ...m,
                  focusMinutes: (m.focusMinutes || 0) + addedMins,
                  completedPomodoros:
                    detail.status === "completed"
                      ? (m.completedPomodoros || 0) + 1
                      : m.completedPomodoros || 0,
                  projectMinutes: {
                    ...(m.projectMinutes || {}),
                    [projectLabel]:
                      ((m.projectMinutes || {})[projectLabel] || 0) + addedMins,
                  },
                }
              : m
          )
        : [
            ...existingAnalytics.dailyMetrics,
            {
              date: todayStr,
              dayName: format(now, "EEE", { locale: vi }),
              focusMinutes: addedMins,
              completedPomodoros: detail.status === "completed" ? 1 : 0,
              projectMinutes: { [projectLabel]: addedMins },
            },
          ].slice(-7);

      const baseHeat = Array.isArray(existingAnalytics.heatmapMetrics)
        ? existingAnalytics.heatmapMetrics
        : [];
      const hasHeatToday = baseHeat.some((h) => h.date === todayStr);
      const updatedHeatmap = hasHeatToday
        ? baseHeat.map((h) =>
            h.date === todayStr
              ? {
                  ...h,
                  focusMinutes: h.focusMinutes + addedMins,
                  completedPomodoros:
                    h.completedPomodoros + (detail.status === "completed" ? 1 : 0),
                }
              : h
          )
        : [
            ...baseHeat,
            {
              date: todayStr,
              focusMinutes: addedMins,
              completedPomodoros: detail.status === "completed" ? 1 : 0,
            },
          ].slice(-84);

      const basePeak =
        Array.isArray(existingAnalytics.peakHourMetrics) &&
        existingAnalytics.peakHourMetrics.length > 0
          ? existingAnalytics.peakHourMetrics
          : defaultPeak;
      const updatedPeak = basePeak.map((h) =>
        h.hour === currentHour
          ? { ...h, totalMinutes: (h.totalMinutes || 0) + addedMins }
          : h
      );

      setStoredItem(DEMO_STORAGE_KEYS.POMODORO_ANALYTICS, {
        ...existingAnalytics,
        totalFocusMinutes: (existingAnalytics.totalFocusMinutes || 0) + addedMins,
        completedPomodoros:
          detail.status === "completed"
            ? (existingAnalytics.completedPomodoros || 0) + 1
            : existingAnalytics.completedPomodoros || 0,
        totalProjectValueVnd:
          (existingAnalytics.totalProjectValueVnd || 0) + addedValueVnd,
        dailyMetrics: updatedDaily,
        heatmapMetrics: updatedHeatmap,
        peakHourMetrics: updatedPeak,
        recentSessions: [
          newSessionRecord,
          ...(Array.isArray(existingAnalytics.recentSessions)
            ? existingAnalytics.recentSessions
            : []),
        ].slice(0, 15),
      });
    } else {
      const days = 7;
      const dailyMetrics = Array.from({ length: days }, (_, i) => {
        const d = subDays(now, days - 1 - i);
        const dateStr = format(d, "yyyy-MM-dd");
        return {
          date: dateStr,
          dayName: format(d, "EEE", { locale: vi }),
          focusMinutes: dateStr === todayStr ? addedMins : 0,
          completedPomodoros:
            dateStr === todayStr && detail.status === "completed" ? 1 : 0,
          projectMinutes:
            dateStr === todayStr ? { [projectLabel]: addedMins } : {},
        };
      });
      const heatmapMetrics = [
        {
          date: todayStr,
          focusMinutes: addedMins,
          completedPomodoros: detail.status === "completed" ? 1 : 0,
        },
      ];
      const peakHourMetrics = defaultPeak.map((h) =>
        h.hour === currentHour ? { ...h, totalMinutes: addedMins } : h
      );
      setStoredItem(DEMO_STORAGE_KEYS.POMODORO_ANALYTICS, {
        totalFocusMinutes: addedMins,
        completedPomodoros: detail.status === "completed" ? 1 : 0,
        totalProjectValueVnd: addedValueVnd,
        dailyMetrics,
        heatmapMetrics,
        peakHourMetrics,
        recentSessions: [newSessionRecord],
      });
    }
  } catch {
    // ignore demo storage persistence errors
  }
}

interface PomodoroStoreState {
  mode: FocusMode;
  status: TimerLifecycleStatus;
  secondsLeft: number;
  currentPlannedSeconds: number;
  stopwatchElapsed: number;
  pomodoroCount: number;
  targetTimeMs: number | null;
  stopwatchStartMs: number | null;
  settings: FocusSettings;
  studioPrefs: FocusStudioPrefs;
  linkedTarget: PomodoroLinkedTarget | null;
  sessionIntention: string;
  activeSessionId: string | null;
  pendingReview: PendingSessionReview | null;
  hydrated: boolean;

  setSettings: (settings: FocusSettings) => void;
  setStudioPrefs: (partial: Partial<FocusStudioPrefs>) => void;
  setLinkedTarget: (target: PomodoroLinkedTarget | null) => void;
  setSessionIntention: (text: string) => void;
  setCustomMinutes: (minutes: number) => void;
  adjustMinutes: (deltaMinutes: number) => void;
  extendAndResume: (extraMinutes: number, resumeMode?: FocusMode) => void;
  resolvePendingSessionId: (localId: string) => Promise<string | null>;
  clearPendingReview: () => void;
  previewChime: (type: ChimeSoundType) => void;
  switchMode: (newMode: FocusMode) => void;
  start: () => void;
  pause: () => void;
  reset: () => void;
  skip: () => void;
  tick: (nowMs?: number) => void;
  hydrate: () => void;
  clearSession: () => void;
}

function buildSnapshotFromState(s: PomodoroStoreState): PersistedPomodoroSnapshot {
  return {
    mode: s.mode,
    status: s.status,
    secondsLeft: s.secondsLeft,
    currentPlannedSeconds: s.currentPlannedSeconds,
    stopwatchElapsed: s.stopwatchElapsed,
    pomodoroCount: s.pomodoroCount,
    targetTimeMs: s.targetTimeMs,
    stopwatchStartMs: s.stopwatchStartMs,
    settings: s.settings,
    linkedTarget: s.linkedTarget,
    sessionIntention: s.sessionIntention,
  };
}

function emitAndLogCompletedSession(
  detail: PomodoroCompletedDetail,
  onServerSessionId?: (localId: string, sessionId: string) => void,
  localReviewId?: string,
  endedAtMs?: number,
  existingSessionId?: string | null
): void {
  const isWorkMode =
    detail.mode === "pomodoro" ||
    detail.mode === "deep_work" ||
    detail.mode === "stopwatch";

  const now = new Date(endedAtMs ?? Date.now());
  const startedAt = new Date(now.getTime() - detail.actualSeconds * 1000).toISOString();

  if (detail.status === "completed") {
    if (isWorkMode) {
      toast.success("🎉 Hoàn thành phiên tập trung!", {
        description: `Đã ghi nhận ${Math.max(1, Math.round(detail.actualSeconds / 60))} phút vào báo cáo năng suất.`,
      });
    } else {
      toast.info("☕ Đã hết giờ nghỉ ngơi!", {
        description: "Nạp năng lượng xong, sẵn sàng bắt đầu phiên làm việc mới.",
      });
    }

    if (
      typeof window !== "undefined" &&
      "Notification" in window &&
      Notification.permission === "granted"
    ) {
      try {
        new Notification(
          isWorkMode ? "Hoàn thành phiên tập trung!" : "Hết giờ nghỉ ngơi!",
          {
            body: isWorkMode
              ? `Đã hoàn thành ${Math.max(1, Math.round(detail.actualSeconds / 60))} phút Deep Work.`
              : "Sẵn sàng cho phiên tập trung tiếp theo.",
          }
        );
      } catch {
        // ignore notification errors
      }
    }
  }

  const isDemoNow = isLocalDemoMode();

  if (isDemoNow) {
    if (activePomodoroPageListeners === 0) {
      persistDemoCompletionOffPage(detail);
    }
    if (typeof window !== "undefined") {
      window.dispatchEvent(
        new CustomEvent<PomodoroCompletedDetail>(POMODORO_SESSION_COMPLETED_EVENT, {
          detail,
        })
      );
    }
  }

  const finalizeOnServer = async () => {
    if (existingSessionId && !isDemoNow) {
      const updated = await completeInProgressFocusSessionAction(existingSessionId, {
        actual_seconds: detail.actualSeconds,
        status: detail.status,
        ended_at: now.toISOString(),
        notes: detail.intention?.trim() || null,
      });
      if (updated.success && updated.session?.id) {
        return updated;
      }
    }
    return logFocusSessionAction({
      mode: detail.mode,
      planned_seconds: detail.plannedSeconds,
      actual_seconds: detail.actualSeconds,
      status: detail.status,
      project_id: isWorkMode ? detail.linkedTarget?.projectId || null : null,
      card_id: isWorkMode ? detail.linkedTarget?.cardId || null : null,
      task_id: isWorkMode ? detail.linkedTarget?.taskId || null : null,
      notes: detail.intention?.trim() || null,
      started_at: startedAt,
      ended_at: now.toISOString(),
    });
  };

  const logPromise: Promise<string | null> = finalizeOnServer()
    .then((res) => {
      const serverId = res.success && res.session?.id ? res.session.id : null;
      if (!res.success && !isDemoNow) {
        toast.error(res.error || "Không thể đồng bộ phiên tập trung lên server.");
      }
      if (serverId && localReviewId && onServerSessionId) {
        onServerSessionId(localReviewId, serverId);
      }
      if (!isDemoNow && typeof window !== "undefined") {
        window.dispatchEvent(
          new CustomEvent<PomodoroCompletedDetail>(POMODORO_SESSION_COMPLETED_EVENT, {
            detail: { ...detail, sessionId: serverId },
          })
        );
      }
      return serverId;
    })
    .catch(() => {
      if (!isDemoNow) {
        toast.error("Mất kết nối khi lưu phiên tập trung.");
      }
      return null;
    });

  if (localReviewId) {
    sessionLogPromises.set(localReviewId, logPromise);
    logPromise.finally(() => {
      setTimeout(() => sessionLogPromises.delete(localReviewId), 60000);
    });
  }
}

export const usePomodoroStore = create<PomodoroStoreState>((set, get) => ({
  mode: "pomodoro",
  status: "idle",
  secondsLeft: 25 * 60,
  currentPlannedSeconds: 25 * 60,
  stopwatchElapsed: 0,
  pomodoroCount: 0,
  targetTimeMs: null,
  stopwatchStartMs: null,
  settings: DEFAULT_POMODORO_SETTINGS,
  studioPrefs: DEFAULT_FOCUS_STUDIO_PREFS,
  linkedTarget: null,
  sessionIntention: "",
  activeSessionId: null,
  pendingReview: null,
  hydrated: false,

  setSettings: (nextSettings) => {
    const s = get();
    const prevModeDefault = getPlannedSecondsForMode(s.mode, s.settings, s.studioPrefs);
    const nextModeDefault = getPlannedSecondsForMode(s.mode, nextSettings, s.studioPrefs);
    const shouldUpdateIdleTimer =
      s.status === "idle" &&
      s.mode !== "stopwatch" &&
      (prevModeDefault !== nextModeDefault ||
        s.currentPlannedSeconds === prevModeDefault);

    set({
      settings: nextSettings,
      ...(shouldUpdateIdleTimer
        ? { secondsLeft: nextModeDefault, currentPlannedSeconds: nextModeDefault }
        : {}),
    });
    persistSnapshot(buildSnapshotFromState(get()), get().studioPrefs);
  },

  setStudioPrefs: (partial) => {
    const s = get();
    const merged: FocusStudioPrefs = {
      ...s.studioPrefs,
      ...partial,
      deepWorkMinutes:
        typeof partial.deepWorkMinutes === "number" &&
        Number.isFinite(partial.deepWorkMinutes)
          ? Math.max(15, Math.min(180, Math.round(partial.deepWorkMinutes)))
          : s.studioPrefs.deepWorkMinutes,
    };
    saveStudioPrefsToStorage(merged);

    if (s.status === "idle" && s.mode === "deep_work") {
      const nextPlanned = getPlannedSecondsForMode("deep_work", s.settings, merged);
      set({
        studioPrefs: merged,
        secondsLeft: nextPlanned,
        currentPlannedSeconds: nextPlanned,
      });
    } else {
      set({ studioPrefs: merged });
    }
  },

  setLinkedTarget: (target) => {
    set({ linkedTarget: target });
    const s = get();
    persistSnapshot(buildSnapshotFromState(s), s.studioPrefs);
  },

  setSessionIntention: (text) => {
    const cleaned = text.slice(0, 140);
    set({ sessionIntention: cleaned });
    persistSnapshot(buildSnapshotFromState(get()), get().studioPrefs);
  },

  setCustomMinutes: (minutes) => {
    const s = get();
    if (s.mode === "stopwatch" || !Number.isFinite(minutes)) return;
    const clampedMins = Math.max(1, Math.min(240, Math.round(minutes)));
    const nextSeconds = clampedMins * 60;
    const now = Date.now();
    const currentRem =
      s.status === "running" && s.targetTimeMs
        ? Math.max(0, Math.ceil((s.targetTimeMs - now) / 1000))
        : s.secondsLeft;
    const elapsedSoFar =
      s.status === "idle" ? 0 : Math.max(0, s.currentPlannedSeconds - currentRem);
    const nextPlanned =
      s.status === "idle"
        ? nextSeconds
        : elapsedSoFar + nextSeconds;
    const nextTargetMs = s.status === "running" ? now + nextSeconds * 1000 : null;

    set({
      secondsLeft: nextSeconds,
      currentPlannedSeconds: nextPlanned,
      targetTimeMs: nextTargetMs,
    });
    persistSnapshot(buildSnapshotFromState(get()), get().studioPrefs);
  },

  adjustMinutes: (deltaMinutes) => {
    const s = get();
    if (s.mode === "stopwatch" || !Number.isFinite(deltaMinutes)) return;
    const deltaSecs = Math.round(deltaMinutes) * 60;
    const now = Date.now();
    const currentRem =
      s.status === "running" && s.targetTimeMs
        ? Math.max(0, Math.ceil((s.targetTimeMs - now) / 1000))
        : s.secondsLeft;

    const nextSeconds =
      deltaSecs < 0
        ? Math.max(Math.min(currentRem, 60), currentRem + deltaSecs)
        : Math.min(240 * 60, currentRem + deltaSecs);

    const elapsedSoFar =
      s.status === "idle" ? 0 : Math.max(0, s.currentPlannedSeconds - currentRem);
    const nextPlanned =
      s.status === "idle"
        ? nextSeconds
        : Math.max(nextSeconds, Math.min(240 * 60, elapsedSoFar + nextSeconds));
    const nextTargetMs = s.status === "running" ? now + nextSeconds * 1000 : null;

    set({
      secondsLeft: nextSeconds,
      currentPlannedSeconds: nextPlanned,
      targetTimeMs: nextTargetMs,
    });
    persistSnapshot(buildSnapshotFromState(get()), get().studioPrefs);
  },

  extendAndResume: (extraMinutes, resumeMode) => {
    const s = get();
    const clamped = Math.max(1, Math.min(180, Math.round(extraMinutes || 5)));
    const secs = clamped * 60;
    const priorMode =
      resumeMode ??
      (s.pendingReview?.mode === "deep_work" ? "deep_work" : s.mode);
    const targetMode: FocusMode =
      priorMode === "deep_work" ? "deep_work" : "pomodoro";
    const now = Date.now();
    const targetMs = now + secs * 1000;

    set({
      pendingReview: null,
      mode: targetMode,
      status: "running",
      secondsLeft: secs,
      currentPlannedSeconds: secs,
      stopwatchElapsed: 0,
      targetTimeMs: targetMs,
      stopwatchStartMs: null,
    });

    persistSnapshot(buildSnapshotFromState(get()), get().studioPrefs);
    useAmbientAudioStore
      .getState()
      .handleTimerModeChange(targetMode, get().studioPrefs.autoPauseAmbientOnBreak, true)
      .catch(() => {});
  },

  resolvePendingSessionId: async (localId) => {
    const cur = get().pendingReview;
    if (cur && cur.localId === localId && cur.sessionId) {
      return cur.sessionId;
    }
    const inflight = sessionLogPromises.get(localId);
    if (!inflight) return cur?.sessionId || null;
    return await inflight;
  },

  clearPendingReview: () => {
    set({ pendingReview: null });
  },

  previewChime: (type) => {
    playUnlockedChime(type);
  },

  switchMode: (newMode) => {
    const { settings, studioPrefs } = get();
    const nextSeconds =
      newMode === "stopwatch"
        ? 0
        : getPlannedSecondsForMode(newMode, settings, studioPrefs);
    set({
      mode: newMode,
      status: "idle",
      targetTimeMs: null,
      stopwatchStartMs: null,
      stopwatchElapsed: 0,
      secondsLeft: nextSeconds,
      currentPlannedSeconds: nextSeconds,
      activeSessionId: null,
    });
    persistSnapshot(buildSnapshotFromState(get()), get().studioPrefs);
  },

  start: () => {
    const s = get();
    if (s.status === "running") return;
    unlockPomodoroAudio();
    const now = Date.now();
    const isFreshWorkStart =
      s.status === "idle" &&
      (s.mode === "pomodoro" || s.mode === "deep_work" || s.mode === "stopwatch");

    useAmbientAudioStore
      .getState()
      .handleTimerModeChange(s.mode, s.studioPrefs.autoPauseAmbientOnBreak, true)
      .catch(() => {});

    if (s.mode === "stopwatch") {
      const startMs = now - s.stopwatchElapsed * 1000;
      const initialDemoSessionId = isFreshWorkStart && isLocalDemoMode() ? `demo-session-${now}` : s.activeSessionId;
      set({
        status: "running",
        stopwatchStartMs: startMs,
        targetTimeMs: null,
        currentPlannedSeconds: 0,
        activeSessionId: initialDemoSessionId,
      });
      persistSnapshot(buildSnapshotFromState(get()), get().studioPrefs);
      if (isFreshWorkStart && !isLocalDemoMode()) {
        startInProgressFocusSessionAction({
          mode: s.mode,
          planned_seconds: 0,
          project_id: s.linkedTarget?.projectId || null,
          card_id: s.linkedTarget?.cardId || null,
          task_id: s.linkedTarget?.taskId || null,
          notes: s.sessionIntention?.trim() || null,
          started_at: new Date(now).toISOString(),
        })
          .then((res) => {
            if (res.success && res.session?.id && get().status === "running") {
              set({ activeSessionId: res.session.id });
            }
          })
          .catch(() => {});
      }
      return;
    }

    const defaultPlanned = getPlannedSecondsForMode(s.mode, s.settings, s.studioPrefs);
    const effectiveSeconds = s.secondsLeft > 0 ? s.secondsLeft : defaultPlanned;
    const effectivePlanned =
      s.currentPlannedSeconds > 0 ? s.currentPlannedSeconds : effectiveSeconds;
    const targetMs = now + effectiveSeconds * 1000;
    const initialDemoSessionId = isFreshWorkStart && isLocalDemoMode() ? `demo-session-${now}` : s.activeSessionId;
    set({
      status: "running",
      secondsLeft: effectiveSeconds,
      currentPlannedSeconds: effectivePlanned,
      targetTimeMs: targetMs,
      stopwatchStartMs: null,
      activeSessionId: initialDemoSessionId,
    });
    persistSnapshot(buildSnapshotFromState(get()), get().studioPrefs);
    if (isFreshWorkStart && !isLocalDemoMode()) {
      startInProgressFocusSessionAction({
        mode: s.mode,
        planned_seconds: effectivePlanned,
        project_id: s.linkedTarget?.projectId || null,
        card_id: s.linkedTarget?.cardId || null,
        task_id: s.linkedTarget?.taskId || null,
        notes: s.sessionIntention?.trim() || null,
        started_at: new Date(now).toISOString(),
      })
        .then((res) => {
          if (res.success && res.session?.id && get().status === "running") {
            set({ activeSessionId: res.session.id });
          }
        })
        .catch(() => {});
    }
  },

  pause: () => {
    const s = get();
    if (s.status !== "running") return;
    const now = Date.now();

    if (s.mode !== "stopwatch" && s.targetTimeMs && s.targetTimeMs <= now) {
      get().tick(now);
      return;
    }

    let nextSeconds = s.secondsLeft;
    let nextElapsed = s.stopwatchElapsed;

    if (s.mode === "stopwatch" && s.stopwatchStartMs) {
      nextElapsed = Math.max(0, Math.floor((now - s.stopwatchStartMs) / 1000));
    } else if (s.targetTimeMs) {
      nextSeconds = Math.max(1, Math.ceil((s.targetTimeMs - now) / 1000));
    }

    set({
      status: "paused",
      secondsLeft: nextSeconds,
      stopwatchElapsed: nextElapsed,
      targetTimeMs: null,
      stopwatchStartMs: null,
    });
    persistSnapshot(buildSnapshotFromState(get()), get().studioPrefs);
  },

  reset: () => {
    const s = get();
    const nextSeconds =
      s.mode === "stopwatch"
        ? 0
        : getPlannedSecondsForMode(s.mode, s.settings, s.studioPrefs);
    set({
      status: "idle",
      targetTimeMs: null,
      stopwatchStartMs: null,
      stopwatchElapsed: 0,
      secondsLeft: nextSeconds,
      currentPlannedSeconds: nextSeconds,
      activeSessionId: null,
    });
    persistSnapshot(buildSnapshotFromState(get()), get().studioPrefs);
  },

  skip: () => {
    const s = get();
    const now = Date.now();

    if (
      s.mode !== "stopwatch" &&
      s.status === "running" &&
      s.targetTimeMs &&
      s.targetTimeMs <= now
    ) {
      get().tick(now);
      return;
    }

    const planned =
      s.currentPlannedSeconds > 0
        ? s.currentPlannedSeconds
        : getPlannedSecondsForMode(s.mode, s.settings, s.studioPrefs);
    let actual = 0;

    if (s.mode === "stopwatch") {
      actual = s.stopwatchStartMs
        ? Math.max(0, Math.floor((now - s.stopwatchStartMs) / 1000))
        : s.stopwatchElapsed;
    } else {
      const liveRemaining = s.targetTimeMs
        ? Math.max(0, Math.ceil((s.targetTimeMs - now) / 1000))
        : s.secondsLeft;
      actual = Math.max(0, planned - liveRemaining);
    }

    const isWorkMode =
      s.mode === "pomodoro" || s.mode === "deep_work" || s.mode === "stopwatch";
    const statusValue: "completed" | "interrupted" =
      s.mode === "stopwatch" ? "completed" : "interrupted";

    if (actual > 0) {
      const localId = `review-${Date.now()}`;
      if (isWorkMode && (statusValue === "completed" || actual >= 60)) {
        set({
          pendingReview: {
            localId,
            sessionId: null,
            mode: s.mode,
            actualSeconds: actual,
            plannedSeconds: s.mode === "stopwatch" ? actual : planned,
            status: statusValue,
            linkedTarget: s.linkedTarget,
            intention: s.sessionIntention,
            endedAt: new Date(now).toISOString(),
          },
        });
      }

      const prevActiveSessionId = s.activeSessionId;
      set({ activeSessionId: null });

      emitAndLogCompletedSession(
        {
          sessionId: localId,
          mode: s.mode,
          plannedSeconds: s.mode === "stopwatch" ? actual : planned,
          actualSeconds: actual,
          status: statusValue,
          linkedTarget: s.linkedTarget,
          intention: s.sessionIntention,
        },
        (targetLocalId, serverSessionId) => {
          const cur = get().pendingReview;
          if (cur && cur.localId === targetLocalId) {
            set({ pendingReview: { ...cur, sessionId: serverSessionId } });
          }
        },
        localId,
        undefined,
        prevActiveSessionId
      );
    } else if (s.activeSessionId) {
      set({ activeSessionId: null });
    }

    // Skipping an interrupted focus session transitions to short_break (not repeated long_break loops)
    const nextMode: FocusMode =
      s.mode === "pomodoro" || s.mode === "deep_work"
        ? "short_break"
        : "pomodoro";

    // Switching to idle nextMode: pause on break if enabled, never auto-resume until user starts
    useAmbientAudioStore
      .getState()
      .handleTimerModeChange(nextMode, s.studioPrefs.autoPauseAmbientOnBreak, false)
      .catch(() => {});

    get().switchMode(nextMode);
  },

  tick: (nowMs = Date.now()) => {
    const s = get();
    if (s.status !== "running") return;

    if (s.mode === "stopwatch") {
      if (s.stopwatchStartMs) {
        const currentElapsed = Math.max(
          0,
          Math.floor((nowMs - s.stopwatchStartMs) / 1000)
        );
        if (currentElapsed !== s.stopwatchElapsed) {
          set({ stopwatchElapsed: currentElapsed });
        }
      }
      return;
    }

    if (!s.targetTimeMs) return;
    const currentRemaining = Math.max(0, Math.ceil((s.targetTimeMs - nowMs) / 1000));

    if (currentRemaining > 0) {
      if (currentRemaining !== s.secondsLeft) {
        set({ secondsLeft: currentRemaining });
      }
      return;
    }

    playUnlockedChime(s.studioPrefs.chimeSound);

    const planned =
      s.currentPlannedSeconds > 0
        ? s.currentPlannedSeconds
        : getPlannedSecondsForMode(s.mode, s.settings, s.studioPrefs);
    const completedMode = s.mode;
    const isWorkMode = completedMode === "pomodoro" || completedMode === "deep_work";
    const nextCount = isWorkMode ? s.pomodoroCount + 1 : s.pomodoroCount;

    let nextMode: FocusMode = "pomodoro";
    let shouldAutoStart = false;

    if (isWorkMode) {
      const isLong = nextCount % (s.settings.long_break_interval || 4) === 0;
      nextMode = isLong ? "long_break" : "short_break";
      shouldAutoStart = Boolean(s.settings.auto_start_breaks);
    } else {
      nextMode = "pomodoro";
      shouldAutoStart = Boolean(s.settings.auto_start_pomodoros);
    }

    const nextPlanned = getPlannedSecondsForMode(nextMode, s.settings, s.studioPrefs);
    const nextStatus: TimerLifecycleStatus = shouldAutoStart ? "running" : "idle";
    const nextTargetMs = shouldAutoStart ? nowMs + nextPlanned * 1000 : null;
    const completedAtMs =
      s.targetTimeMs && nowMs - s.targetTimeMs > 5000 ? s.targetTimeMs : nowMs;
    const localId = `review-${completedAtMs}`;

    const prevActiveSessionId = s.activeSessionId;

    set({
      mode: nextMode,
      status: nextStatus,
      secondsLeft: nextPlanned,
      currentPlannedSeconds: nextPlanned,
      stopwatchElapsed: 0,
      pomodoroCount: nextCount,
      targetTimeMs: nextTargetMs,
      stopwatchStartMs: null,
      activeSessionId: null,
      ...(isWorkMode
        ? {
            pendingReview: {
              localId,
              sessionId: null,
              mode: completedMode,
              actualSeconds: planned,
              plannedSeconds: planned,
              status: "completed",
              linkedTarget: s.linkedTarget,
              intention: s.sessionIntention,
              endedAt: new Date(completedAtMs).toISOString(),
            },
          }
        : {}),
    });

    persistSnapshot(buildSnapshotFromState(get()), get().studioPrefs);

    useAmbientAudioStore
      .getState()
      .handleTimerModeChange(
        nextMode,
        s.studioPrefs.autoPauseAmbientOnBreak,
        shouldAutoStart
      )
      .catch(() => {});

    emitAndLogCompletedSession(
      {
        sessionId: localId,
        mode: completedMode,
        plannedSeconds: planned,
        actualSeconds: planned,
        status: "completed",
        linkedTarget: s.linkedTarget,
        intention: s.sessionIntention,
      },
      (targetLocalId, serverSessionId) => {
        const cur = get().pendingReview;
        if (cur && cur.localId === targetLocalId) {
          set({ pendingReview: { ...cur, sessionId: serverSessionId } });
        }
      },
      localId,
      completedAtMs,
      prevActiveSessionId
    );
  },

  hydrate: () => {
    if (get().hydrated || typeof window === "undefined") return;
    try {
      const studioPrefs = loadStudioPrefsFromStorage();
      const demoStoredSettings = isLocalDemoMode()
        ? peekStoredItem<FocusSettings | null>(DEMO_STORAGE_KEYS.POMODORO_SETTINGS, null)
        : null;
      const raw = window.sessionStorage.getItem(POMODORO_SESSION_STORAGE_KEY);
      if (!raw) {
        const activeSettings = demoStoredSettings || get().settings;
        const planned = getPlannedSecondsForMode(
          get().mode,
          activeSettings,
          studioPrefs
        );
        set({
          studioPrefs,
          settings: activeSettings,
          secondsLeft: planned,
          currentPlannedSeconds: planned,
          hydrated: true,
        });
        return;
      }

      const parsed = JSON.parse(raw) as Partial<PersistedPomodoroSnapshot>;
      const mode: FocusMode = parsed.mode || "pomodoro";
      const status: TimerLifecycleStatus = parsed.status || "idle";
      const settings: FocusSettings =
        status === "idle" && demoStoredSettings
          ? demoStoredSettings
          : parsed.settings || demoStoredSettings || get().settings;
      const now = Date.now();
      const fallbackPlanned = getPlannedSecondsForMode(mode, settings, studioPrefs);
      const currentPlannedSeconds =
        typeof parsed.currentPlannedSeconds === "number" &&
        parsed.currentPlannedSeconds > 0
          ? parsed.currentPlannedSeconds
          : fallbackPlanned;

      let secondsLeft =
        typeof parsed.secondsLeft === "number" ? parsed.secondsLeft : fallbackPlanned;
      let stopwatchElapsed =
        typeof parsed.stopwatchElapsed === "number" ? parsed.stopwatchElapsed : 0;

      if (status === "running") {
        if (mode === "stopwatch" && parsed.stopwatchStartMs) {
          stopwatchElapsed = Math.max(
            0,
            Math.floor((now - parsed.stopwatchStartMs) / 1000)
          );
        } else if (parsed.targetTimeMs) {
          secondsLeft = Math.max(0, Math.ceil((parsed.targetTimeMs - now) / 1000));
        }
      }

      set({
        mode,
        status,
        secondsLeft,
        currentPlannedSeconds,
        stopwatchElapsed,
        pomodoroCount:
          typeof parsed.pomodoroCount === "number" ? parsed.pomodoroCount : 0,
        targetTimeMs: parsed.targetTimeMs ?? null,
        stopwatchStartMs: parsed.stopwatchStartMs ?? null,
        settings,
        studioPrefs,
        linkedTarget: parsed.linkedTarget ?? null,
        sessionIntention:
          typeof parsed.sessionIntention === "string" ? parsed.sessionIntention : "",
        hydrated: true,
      });
    } catch {
      set({ hydrated: true });
    }
  },

  clearSession: () => {
    sessionLogPromises.clear();
    if (typeof window !== "undefined") {
      try {
        window.sessionStorage.removeItem(POMODORO_SESSION_STORAGE_KEY);
      } catch {
        // ignore
      }
    }
    const defaultSecs = getPlannedSecondsForMode(
      "pomodoro",
      DEFAULT_POMODORO_SETTINGS,
      DEFAULT_FOCUS_STUDIO_PREFS
    );
    set({
      mode: "pomodoro",
      status: "idle",
      secondsLeft: defaultSecs,
      currentPlannedSeconds: defaultSecs,
      stopwatchElapsed: 0,
      pomodoroCount: 0,
      targetTimeMs: null,
      stopwatchStartMs: null,
      settings: DEFAULT_POMODORO_SETTINGS,
      studioPrefs: DEFAULT_FOCUS_STUDIO_PREFS,
      linkedTarget: null,
      sessionIntention: "",
      pendingReview: null,
      hydrated: false,
    });
  },
}));
