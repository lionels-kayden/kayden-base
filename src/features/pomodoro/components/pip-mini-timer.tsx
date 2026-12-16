"use client";

import React from "react";
import { createPortal } from "react-dom";
import {
  Play,
  Pause,
  RotateCcw,
  Plus,
  Volume2,
  VolumeX,
  Target,
} from "lucide-react";
import type { FocusMode } from "@/types/database.types";

interface PipMiniTimerProps {
  container: HTMLElement | null;
  mode: FocusMode;
  isRunning: boolean;
  secondsLeft: number;
  stopwatchElapsed: number;
  activeTitle?: string;
  sessionIntention?: string;
  isAmbientPlaying: boolean;
  onStart: () => void;
  onPause: () => void;
  onReset: () => void;
  onAddFiveMinutes: () => void;
  onToggleAmbient: () => void;
}

function formatPipClock(totalSecs: number): string {
  const safe = Math.max(0, Math.floor(totalSecs || 0));
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${mins.toString().padStart(2, "0")}:${secs.toString().padStart(2, "0")}`;
}

export function PipMiniTimer({
  container,
  mode,
  isRunning,
  secondsLeft,
  stopwatchElapsed,
  activeTitle,
  sessionIntention,
  isAmbientPlaying,
  onStart,
  onPause,
  onReset,
  onAddFiveMinutes,
  onToggleAmbient,
}: PipMiniTimerProps) {
  if (!container) return null;

  const modeMeta: Record<FocusMode, { label: string; accent: string }> = {
    pomodoro: { label: "🍅 Pomodoro", accent: "text-rose-500 border-rose-500/30 bg-rose-500/10" },
    deep_work: { label: "⚡ Deep Work", accent: "text-purple-500 border-purple-500/30 bg-purple-500/10" },
    short_break: { label: "☕ Nghỉ ngắn", accent: "text-emerald-500 border-emerald-500/30 bg-emerald-500/10" },
    long_break: { label: "🌿 Nghỉ dài", accent: "text-blue-500 border-blue-500/30 bg-blue-500/10" },
    stopwatch: { label: "⏱ Flow State", accent: "text-amber-500 border-amber-500/30 bg-amber-500/10" },
  };

  const displayTime =
    mode === "stopwatch"
      ? formatPipClock(stopwatchElapsed)
      : formatPipClock(secondsLeft);

  return createPortal(
    <div className="flex flex-col justify-between h-full min-h-[175px] rounded-xl border bg-card/95 p-3.5 shadow-lg select-none">
      {/* Mode + Ambient bar */}
      <div className="flex items-center justify-between gap-2">
        <span
          className={`inline-flex items-center px-2 py-0.5 rounded-full border text-[11px] font-semibold ${modeMeta[mode].accent}`}
        >
          {modeMeta[mode].label}
        </span>

        <button
          type="button"
          onClick={onToggleAmbient}
          className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md border bg-background hover:bg-muted text-[11px] font-medium text-muted-foreground hover:text-foreground transition-colors"
          title={isAmbientPlaying ? "Tạm dừng nhạc nền" : "Bật nhạc nền"}
        >
          {isAmbientPlaying ? (
            <>
              <Volume2 className="h-3 w-3 text-primary" />
              <span>Nhạc bật</span>
            </>
          ) : (
            <>
              <VolumeX className="h-3 w-3" />
              <span>Nhạc tắt</span>
            </>
          )}
        </button>
      </div>

      {/* Big Time + Active Target */}
      <div className="text-center space-y-1 my-1">
        <div className="text-4xl font-black font-mono tracking-tight tabular-nums text-foreground">
          {displayTime}
        </div>
        <div className="flex items-center justify-center gap-1.5 text-[11px] text-muted-foreground px-2">
          <Target className="h-3 w-3 text-primary shrink-0" />
          <span className="truncate font-medium">
            {sessionIntention?.trim() || activeTitle || "Phiên tập trung tự do"}
          </span>
        </div>
      </div>

      {/* Transport Controls */}
      <div className="flex items-center justify-center gap-2 pt-1 border-t">
        <button
          type="button"
          onClick={onReset}
          className="inline-flex h-8 w-8 items-center justify-center rounded-full border bg-background hover:bg-muted text-muted-foreground hover:text-foreground transition-colors"
          title="Đặt lại"
          aria-label="Đặt lại đồng hồ"
        >
          <RotateCcw className="h-3.5 w-3.5" />
        </button>

        <button
          type="button"
          onClick={isRunning ? onPause : onStart}
          className="inline-flex h-8 px-4 items-center justify-center gap-1.5 rounded-full bg-primary text-primary-foreground hover:bg-primary/90 text-xs font-bold shadow-xs transition-colors"
        >
          {isRunning ? (
            <>
              <Pause className="h-3.5 w-3.5" />
              <span>Tạm dừng</span>
            </>
          ) : (
            <>
              <Play className="h-3.5 w-3.5" />
              <span>Bắt đầu</span>
            </>
          )}
        </button>

        {mode !== "stopwatch" && (
          <button
            type="button"
            onClick={onAddFiveMinutes}
            className="inline-flex h-8 px-2.5 items-center justify-center gap-0.5 rounded-full border bg-background hover:bg-muted text-[11px] font-semibold text-foreground transition-colors"
            title="Cộng thêm 5 phút"
          >
            <Plus className="h-3 w-3" />
            <span>5p</span>
          </button>
        )}
      </div>
    </div>,
    container
  );
}
