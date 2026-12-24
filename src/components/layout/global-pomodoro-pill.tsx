"use client";

import * as React from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  Play,
  Pause,
  Square,
  Timer,
  Flame,
  Coffee,
  Volume2,
  VolumeX,
} from "lucide-react";
import { usePomodoroStore } from "@/features/pomodoro/store/use-pomodoro-store";
import { useAmbientAudioStore } from "@/features/pomodoro/store/use-ambient-audio-store";
import { useI18n } from "@/lib/i18n/locale-store";

function formatClock(secs: number): string {
  const safe = Math.max(0, Math.floor(secs));
  const m = Math.floor(safe / 60);
  const s = safe % 60;
  return `${m.toString().padStart(2, "0")}:${s.toString().padStart(2, "0")}`;
}

export function GlobalPomodoroPill() {
  const pathname = usePathname();
  const { t } = useI18n();
  const mode = usePomodoroStore((s) => s.mode);
  const status = usePomodoroStore((s) => s.status);
  const secondsLeft = usePomodoroStore((s) => s.secondsLeft);
  const stopwatchElapsed = usePomodoroStore((s) => s.stopwatchElapsed);
  const linkedTarget = usePomodoroStore((s) => s.linkedTarget);
  const sessionIntention = usePomodoroStore((s) => s.sessionIntention);
  const start = usePomodoroStore((s) => s.start);
  const pause = usePomodoroStore((s) => s.pause);
  const reset = usePomodoroStore((s) => s.reset);
  const tick = usePomodoroStore((s) => s.tick);
  const hydrate = usePomodoroStore((s) => s.hydrate);

  const ambientPlaying = useAmbientAudioStore((s) => s.isPlaying);
  const ambientMuted = useAmbientAudioStore((s) => s.isMuted);
  const hydrateAmbient = useAmbientAudioStore((s) => s.hydrate);
  const toggleAmbientPlay = useAmbientAudioStore((s) => s.togglePlay);
  const toggleAmbientMute = useAmbientAudioStore((s) => s.toggleMute);

  React.useEffect(() => {
    hydrate();
    hydrateAmbient();
  }, [hydrate, hydrateAmbient]);

  // Single global drift-free ticker across all routes
  React.useEffect(() => {
    if (status !== "running") return;
    const interval = window.setInterval(() => {
      tick();
    }, 250);
    return () => window.clearInterval(interval);
  }, [status, tick]);

  const timeDisplay =
    mode === "stopwatch" ? formatClock(stopwatchElapsed) : formatClock(secondsLeft);

  const prevStatusRef = React.useRef(status);

  // Live document title while timer is running anywhere in Kayden Base
  React.useEffect(() => {
    if (typeof document === "undefined") return;
    const prevStatus = prevStatusRef.current;
    prevStatusRef.current = status;

    if (status === "running") {
      const badge =
        mode === "short_break" || mode === "long_break"
          ? t.pomodoroPill.breakMode
          : mode === "stopwatch"
            ? t.pomodoroPill.flowMode
            : t.pomodoroPill.focusMode;
      document.title = `(${timeDisplay}) ${badge} • Kayden Base`;
    } else if (status === "paused") {
      document.title = `(${t.pomodoroPill.pausedPrefix} ${timeDisplay}) • Kayden Base`;
    } else if (prevStatus !== "idle") {
      document.title = "Kayden Base";
    }
  }, [status, mode, timeDisplay, t.pomodoroPill]);

  if (pathname.startsWith("/pomodoro")) {
    return null;
  }

  // Standalone Global Ambient Audio mini-pill when timer is idle but sound is playing
  if (status === "idle") {
    if (!ambientPlaying) return null;
    return (
      <div
        role="region"
        aria-label={t.pomodoroPill.ambientPlaying}
        className="fixed bottom-[calc(4.75rem+env(safe-area-inset-bottom))] left-3 md:bottom-6 md:right-24 md:left-auto z-40 max-w-[calc(100vw-6rem)]"
      >
        <div className="flex items-center gap-2 rounded-full border border-border/80 bg-card/95 backdrop-blur-xl px-3 py-1.5 shadow-xl overflow-hidden">
          <Link
            href="/pomodoro"
            className="flex items-center gap-2 min-w-0 pr-1 hover:opacity-80 transition-opacity"
            title={t.pomodoroPill.openFocusStudio}
          >
            <span className="flex h-7 w-7 items-center justify-center rounded-full shrink-0 bg-primary/15 text-primary animate-pulse">
              <Volume2 className="h-3.5 w-3.5" />
            </span>
            <div className="min-w-0 leading-tight">
              <p className="text-xs font-semibold text-foreground">
                {t.pomodoroPill.ambientPlaying}
              </p>
              <p className="text-[10px] text-muted-foreground">
                {ambientMuted ? t.pomodoroPill.muted : t.pomodoroPill.playingAcrossTabs}
              </p>
            </div>
          </Link>

          <div className="flex items-center gap-1 border-l border-border/70 pl-1.5 shrink-0">
            <button
              type="button"
              onClick={toggleAmbientMute}
              aria-label={ambientMuted ? t.pomodoroPill.unmuteAmbient : t.pomodoroPill.muteAmbient}
              title={ambientMuted ? t.pomodoroPill.unmuteAmbient : t.pomodoroPill.muteAmbient}
              className="inline-flex h-7 w-7 items-center justify-center rounded-full bg-muted/60 text-foreground hover:bg-muted transition-colors"
            >
              {ambientMuted ? (
                <VolumeX className="h-3.5 w-3.5 text-destructive" />
              ) : (
                <Volume2 className="h-3.5 w-3.5" />
              )}
            </button>
            <button
              type="button"
              onClick={toggleAmbientPlay}
              aria-label={t.pomodoroPill.pauseAmbient}
              title={t.pomodoroPill.pauseAmbient}
              className="inline-flex h-7 w-7 items-center justify-center rounded-full text-muted-foreground hover:text-rose-600 dark:hover:text-rose-400 hover:bg-rose-500/10 transition-colors"
            >
              <Pause className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      </div>
    );
  }

  const isBreak = mode === "short_break" || mode === "long_break";
  const ModeIcon = isBreak ? Coffee : mode === "stopwatch" ? Flame : Timer;
  const subLabel =
    linkedTarget?.title ||
    sessionIntention?.trim() ||
    (isBreak
      ? t.pomodoroPill.breakMode
      : mode === "stopwatch"
        ? t.pomodoroPill.flowMode
        : t.pomodoroPill.focusMode);

  return (
    <div
      role="region"
      aria-label="Bộ đếm Pomodoro đang chạy"
      className="fixed bottom-[calc(4.75rem+env(safe-area-inset-bottom))] left-3 md:bottom-6 md:right-24 md:left-auto z-40 max-w-[calc(100vw-6rem)]"
    >
      <div className="flex items-center gap-2 rounded-full border border-border/80 bg-card/95 backdrop-blur-xl px-3 py-1.5 shadow-xl overflow-hidden">
        <Link
          href="/pomodoro"
          className="flex items-center gap-2 min-w-0 pr-1 hover:opacity-80 transition-opacity"
          title="Mở Focus Studio"
        >
          <span
            className={`flex h-7 w-7 items-center justify-center rounded-full shrink-0 ${
              status === "running"
                ? isBreak
                  ? "bg-emerald-500/15 text-emerald-500 animate-pulse"
                  : "bg-rose-500/15 text-rose-500 animate-pulse"
                : "bg-muted text-muted-foreground"
            }`}
          >
            <ModeIcon className="h-3.5 w-3.5" />
          </span>

          <div className="min-w-0 leading-tight">
            <p className="font-mono text-xs font-bold tabular-nums text-foreground">
              {timeDisplay}
            </p>
            <p className="text-[10px] text-muted-foreground truncate max-w-[110px] sm:max-w-[150px]">
              {subLabel}
            </p>
          </div>
        </Link>

        <div className="flex items-center gap-1 border-l border-border/70 pl-1.5 shrink-0">
          {ambientPlaying && (
            <button
              type="button"
              onClick={toggleAmbientMute}
              aria-label={ambientMuted ? "Bật tiếng âm thanh nền" : "Tắt tiếng âm thanh nền"}
              title={ambientMuted ? "Bật tiếng nhạc nền" : "Tắt tiếng nhạc nền"}
              className="inline-flex h-7 w-7 items-center justify-center rounded-full text-primary hover:bg-primary/10 transition-colors"
            >
              {ambientMuted ? (
                <VolumeX className="h-3.5 w-3.5 text-muted-foreground" />
              ) : (
                <Volume2 className="h-3.5 w-3.5" />
              )}
            </button>
          )}
          {status === "running" ? (
            <button
              type="button"
              onClick={pause}
              aria-label="Tạm dừng Pomodoro"
              title="Tạm dừng"
              className="inline-flex h-7 w-7 items-center justify-center rounded-full bg-amber-500/15 text-amber-600 dark:text-amber-400 hover:bg-amber-500/25 transition-colors"
            >
              <Pause className="h-3.5 w-3.5" />
            </button>
          ) : (
            <button
              type="button"
              onClick={start}
              aria-label="Tiếp tục Pomodoro"
              title="Tiếp tục"
              className="inline-flex h-7 w-7 items-center justify-center rounded-full bg-primary text-primary-foreground hover:bg-primary/90 transition-colors"
            >
              <Play className="h-3.5 w-3.5" />
            </button>
          )}
          <button
            type="button"
            onClick={reset}
            aria-label="Dừng và đặt lại Pomodoro"
            title="Dừng & Đặt lại"
            className="inline-flex h-7 w-7 items-center justify-center rounded-full text-muted-foreground hover:text-rose-600 dark:hover:text-rose-400 hover:bg-rose-500/10 transition-colors"
          >
            <Square className="h-3 w-3" />
          </button>
        </div>
      </div>
    </div>
  );
}
