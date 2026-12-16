"use client";

import { useEffect, useRef } from "react";
import { FocusMode, FocusSettings } from "@/types/database.types";
import {
  usePomodoroStore,
  registerPomodoroPageListener,
  POMODORO_SESSION_COMPLETED_EVENT,
  PomodoroCompletedDetail,
} from "../store/use-pomodoro-store";

interface UsePomodoroTimerProps {
  settings: FocusSettings;
  onSessionComplete?: (session: {
    mode: FocusMode;
    plannedSeconds: number;
    actualSeconds: number;
    status: "completed" | "interrupted";
    alreadyLogged?: boolean;
  }) => void;
}

export function usePomodoroTimer({
  settings,
  onSessionComplete,
}: UsePomodoroTimerProps) {
  const mode = usePomodoroStore((s) => s.mode);
  const status = usePomodoroStore((s) => s.status);
  const secondsLeft = usePomodoroStore((s) => s.secondsLeft);
  const stopwatchElapsed = usePomodoroStore((s) => s.stopwatchElapsed);
  const pomodoroCount = usePomodoroStore((s) => s.pomodoroCount);
  const currentPlannedSeconds = usePomodoroStore((s) => s.currentPlannedSeconds);
  const studioPrefs = usePomodoroStore((s) => s.studioPrefs);
  const sessionIntention = usePomodoroStore((s) => s.sessionIntention);
  const activeSessionId = usePomodoroStore((s) => s.activeSessionId);
  const pendingReview = usePomodoroStore((s) => s.pendingReview);

  const setSettings = usePomodoroStore((s) => s.setSettings);
  const setStudioPrefs = usePomodoroStore((s) => s.setStudioPrefs);
  const setSessionIntention = usePomodoroStore((s) => s.setSessionIntention);
  const setCustomMinutes = usePomodoroStore((s) => s.setCustomMinutes);
  const adjustMinutes = usePomodoroStore((s) => s.adjustMinutes);
  const extendAndResume = usePomodoroStore((s) => s.extendAndResume);
  const resolvePendingSessionId = usePomodoroStore((s) => s.resolvePendingSessionId);
  const clearPendingReview = usePomodoroStore((s) => s.clearPendingReview);
  const previewChime = usePomodoroStore((s) => s.previewChime);
  const switchMode = usePomodoroStore((s) => s.switchMode);
  const start = usePomodoroStore((s) => s.start);
  const pause = usePomodoroStore((s) => s.pause);
  const reset = usePomodoroStore((s) => s.reset);
  const skip = usePomodoroStore((s) => s.skip);
  const hydrate = usePomodoroStore((s) => s.hydrate);

  const onSessionCompleteRef = useRef(onSessionComplete);
  useEffect(() => {
    onSessionCompleteRef.current = onSessionComplete;
  }, [onSessionComplete]);

  useEffect(() => {
    hydrate();
  }, [hydrate]);

  useEffect(() => {
    setSettings(settings);
  }, [settings, setSettings]);

  // Listen to global completion events (sessions are logged once inside usePomodoroStore)
  useEffect(() => {
    if (typeof window === "undefined") return;
    const unregister = registerPomodoroPageListener();
    const handler = (ev: Event) => {
      const customEv = ev as CustomEvent<PomodoroCompletedDetail>;
      if (!customEv.detail) return;
      onSessionCompleteRef.current?.({
        mode: customEv.detail.mode,
        plannedSeconds: customEv.detail.plannedSeconds,
        actualSeconds: customEv.detail.actualSeconds,
        status: customEv.detail.status,
        alreadyLogged: true,
      });
    };
    window.addEventListener(POMODORO_SESSION_COMPLETED_EVENT, handler);
    return () => {
      unregister();
      window.removeEventListener(POMODORO_SESSION_COMPLETED_EVENT, handler);
    };
  }, []);

  const totalPlanned = mode === "stopwatch" ? 0 : currentPlannedSeconds;
  const progressPercent =
    mode === "stopwatch"
      ? 100
      : totalPlanned > 0
        ? Math.min(100, Math.round(((totalPlanned - secondsLeft) / totalPlanned) * 100))
        : 0;

  return {
    mode,
    setMode: switchMode,
    isRunning: status === "running",
    status,
    secondsLeft,
    stopwatchElapsed,
    totalPlannedSeconds: totalPlanned,
    progressPercent,
    pomodoroCount,
    studioPrefs,
    setStudioPrefs,
    sessionIntention,
    setSessionIntention,
    setCustomMinutes,
    adjustMinutes,
    extendAndResume,
    resolvePendingSessionId,
    activeSessionId,
    pendingReview,
    clearPendingReview,
    previewChime,
    start,
    pause,
    reset,
    skip,
  };
}
