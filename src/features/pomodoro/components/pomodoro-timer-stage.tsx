"use client";

import React, { memo, useEffect, useState } from "react";
import { createPortal } from "react-dom";
import {
  Play,
  Pause,
  RotateCcw,
  SkipForward,
  Maximize2,
  Minimize2,
  Coffee,
  Brain,
  Timer,
  Volume2,
  VolumeX,
  Target,
  PictureInPicture2,
  Sun,
  Wind,
  Plus,
  Minus,
  Lightbulb,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { FocusMode } from "@/types/database.types";
import {
  BreathingPattern,
  getBreathingPhase,
} from "../lib/focus-studio-utils";
import { cn } from "@/lib/utils";

const BREAK_TIPS = [
  "Quy tắc 20-20-20: nhìn vật cách xa 6m trong 20 giây để thư giãn mắt.",
  "Uống một ngụm nước lọc và đứng dậy thả lỏng vai gáy.",
  "Tránh lướt mạng xã hội khi nghỉ để não thực sự phục hồi cho phiên sau.",
];

interface PomodoroTimerStageProps {
  mode: FocusMode;
  onModeChange: (newMode: FocusMode) => void;
  isRunning: boolean;
  secondsLeft: number;
  stopwatchElapsed: number;
  totalPlannedSeconds: number;
  progressPercent: number;
  pomodoroCount: number;
  isZenMode: boolean;
  onToggleZenMode: () => void;
  onStart: () => void;
  onPause: () => void;
  onReset: () => void;
  onSkip: () => void;
  activeItemTitle?: string;
  activeProjectName?: string;
  activeProjectColor?: string;
  sessionIntention?: string;
  isAmbientPlaying?: boolean;
  onToggleAmbient?: () => void;
  focusMinutes?: number;
  deepWorkMinutes?: number;
  shortBreakMinutes?: number;
  longBreakMinutes?: number;
  onAdjustMinutes?: (delta: number) => void;
  onSetCustomMinutes?: (minutes: number) => void;
  breathingPattern?: BreathingPattern;
  onBreathingPatternChange?: (pattern: BreathingPattern) => void;
  wakeLockSupported?: boolean;
  wakeLockActive?: boolean;
  wakeLockEnabled?: boolean;
  onToggleWakeLock?: () => void;
  pipSupported?: boolean;
  pipOpen?: boolean;
  onTogglePip?: () => void;
  onOpenQuickDistraction?: () => void;
}

export const PomodoroTimerStage = memo(function PomodoroTimerStage({
  mode,
  onModeChange,
  isRunning,
  secondsLeft,
  stopwatchElapsed,
  progressPercent,
  pomodoroCount,
  isZenMode,
  onToggleZenMode,
  onStart,
  onPause,
  onReset,
  onSkip,
  activeItemTitle,
  activeProjectName,
  activeProjectColor,
  sessionIntention,
  isAmbientPlaying = false,
  onToggleAmbient,
  focusMinutes = 25,
  deepWorkMinutes = 50,
  shortBreakMinutes = 5,
  longBreakMinutes = 15,
  onAdjustMinutes,
  onSetCustomMinutes,
  breathingPattern = "box_4444",
  onBreathingPatternChange,
  wakeLockSupported = false,
  wakeLockActive = false,
  wakeLockEnabled = true,
  onToggleWakeLock,
  pipSupported = false,
  pipOpen = false,
  onTogglePip,
  onOpenQuickDistraction,
}: PomodoroTimerStageProps) {
  const [mounted, setMounted] = useState(false);
  const [customMinutesInput, setCustomMinutesInput] = useState<string>("35");
  const [guidedBreakOn, setGuidedBreakOn] = useState<boolean>(true);
  const [breathSec, setBreathSec] = useState<number>(0);

  const isBreakMode = mode === "short_break" || mode === "long_break";

  useEffect(() => {
    setMounted(true);
  }, []);

  // Guided breathing ticker when on break & enabled
  useEffect(() => {
    if (!isBreakMode || !guidedBreakOn) {
      setBreathSec(0);
      return;
    }
    const interval = window.setInterval(() => {
      setBreathSec((prev) => prev + 1);
    }, 1000);
    return () => window.clearInterval(interval);
  }, [isBreakMode, guidedBreakOn]);

  // Lock body scroll and bind Escape key when Zen Mode is active
  useEffect(() => {
    if (!isZenMode) return;

    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        if (
          document.querySelector('[role="dialog"], [role="alertdialog"], [role="menu"]')
        ) {
          return;
        }
        e.preventDefault();
        onToggleZenMode();
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [isZenMode, onToggleZenMode]);

  const formatTime = (totalSecs: number) => {
    const safeSecs = Math.max(0, Math.floor(totalSecs || 0));
    const mins = Math.floor(safeSecs / 60);
    const secs = safeSecs % 60;
    return {
      minutes: mins.toString().padStart(2, "0"),
      seconds: secs.toString().padStart(2, "0"),
    };
  };

  const displayTime =
    mode === "stopwatch" ? formatTime(stopwatchElapsed) : formatTime(secondsLeft);

  const radius = 135;
  const circumference = 2 * Math.PI * radius;
  const rawOffset =
    mode === "stopwatch"
      ? 0
      : circumference -
        (Math.min(100, Math.max(0, progressPercent || 0)) / 100) * circumference;
  const strokeDashoffset = Number.isFinite(rawOffset) ? rawOffset : 0;

  const modeColors: Record<FocusMode, { ring: string; text: string; bg: string }> = {
    pomodoro: { ring: "#ef4444", text: "text-rose-500", bg: "bg-rose-500/10" },
    deep_work: { ring: "#8b5cf6", text: "text-purple-500", bg: "bg-purple-500/10" },
    short_break: { ring: "#10b981", text: "text-emerald-500", bg: "bg-emerald-500/10" },
    long_break: { ring: "#3b82f6", text: "text-blue-500", bg: "bg-blue-500/10" },
    stopwatch: { ring: "#f59e0b", text: "text-amber-500", bg: "bg-amber-500/10" },
  };

  const currentTheme = modeColors[mode];
  const breathState = isBreakMode && guidedBreakOn
    ? getBreathingPhase(breathSec, breathingPattern)
    : null;
  const breathScale =
    breathState?.phase === "inhale" || breathState?.phase === "hold"
      ? "scale-105"
      : "scale-95";
  const tipText = BREAK_TIPS[pomodoroCount % BREAK_TIPS.length];

  const handleApplyCustomMinutes = (e: React.FormEvent) => {
    e.preventDefault();
    const parsed = parseInt(customMinutesInput, 10);
    if (!Number.isFinite(parsed) || !onSetCustomMinutes) return;
    const clamped = Math.max(1, Math.min(240, parsed));
    setCustomMinutesInput(String(clamped));
    onSetCustomMinutes(clamped);
  };

  const modeSelectorPill = (
    <div className="flex flex-wrap items-center justify-center rounded-xl border bg-muted/40 p-1 text-xs gap-0.5">
      <button
        type="button"
        onClick={() => onModeChange("pomodoro")}
        className={cn(
          "px-3 py-1.5 rounded-lg font-semibold transition-colors flex items-center gap-1.5 whitespace-nowrap",
          mode === "pomodoro"
            ? "bg-rose-500 text-white shadow-xs"
            : "text-muted-foreground hover:text-foreground"
        )}
      >
        <span>🍅 Pomodoro ({focusMinutes}p)</span>
      </button>
      <button
        type="button"
        onClick={() => onModeChange("deep_work")}
        className={cn(
          "px-3 py-1.5 rounded-lg font-semibold transition-colors flex items-center gap-1.5 whitespace-nowrap",
          mode === "deep_work"
            ? "bg-purple-600 text-white shadow-xs"
            : "text-muted-foreground hover:text-foreground"
        )}
      >
        <Brain className="h-3.5 w-3.5 shrink-0" />
        <span>Deep Work ({deepWorkMinutes}p)</span>
      </button>
      <button
        type="button"
        onClick={() => onModeChange("short_break")}
        className={cn(
          "px-3 py-1.5 rounded-lg font-semibold transition-colors flex items-center gap-1.5 whitespace-nowrap",
          mode === "short_break"
            ? "bg-emerald-600 text-white shadow-xs"
            : "text-muted-foreground hover:text-foreground"
        )}
      >
        <Coffee className="h-3.5 w-3.5 shrink-0" />
        <span>Nghỉ ngắn ({shortBreakMinutes}p)</span>
      </button>
      <button
        type="button"
        onClick={() => onModeChange("long_break")}
        className={cn(
          "px-3 py-1.5 rounded-lg font-semibold transition-colors flex items-center gap-1.5 whitespace-nowrap",
          mode === "long_break"
            ? "bg-blue-600 text-white shadow-xs"
            : "text-muted-foreground hover:text-foreground"
        )}
      >
        <Coffee className="h-3.5 w-3.5 shrink-0" />
        <span>Nghỉ dài ({longBreakMinutes}p)</span>
      </button>
      <button
        type="button"
        onClick={() => onModeChange("stopwatch")}
        className={cn(
          "px-3 py-1.5 rounded-lg font-semibold transition-colors flex items-center gap-1.5 whitespace-nowrap",
          mode === "stopwatch"
            ? "bg-amber-600 text-white shadow-xs"
            : "text-muted-foreground hover:text-foreground"
        )}
      >
        <Timer className="h-3.5 w-3.5 shrink-0" />
        <span>Flow Tự do</span>
      </button>
    </div>
  );

  const dialVisual = (
    <div className="relative my-2 flex items-center justify-center shrink-0">
      {breathState && (
        <div
          aria-hidden="true"
          className={cn(
            "absolute inset-3 rounded-full bg-emerald-500/10 border border-emerald-500/20 transition-transform duration-1000 ease-in-out pointer-events-none",
            breathScale
          )}
        />
      )}
      <svg
        className={cn(
          "w-60 h-60 sm:w-72 sm:h-72 transform -rotate-90",
          isZenMode &&
            "[@media(orientation:landscape)_and_(max-height:540px)]:w-44 [@media(orientation:landscape)_and_(max-height:540px)]:h-44"
        )}
        viewBox="0 0 288 288"
      >
        <circle
          cx="144"
          cy="144"
          r={radius}
          className="stroke-muted/40"
          strokeWidth="10"
          fill="transparent"
        />
        <circle
          cx="144"
          cy="144"
          r={radius}
          stroke={currentTheme.ring}
          strokeWidth="10"
          strokeDasharray={circumference}
          strokeDashoffset={strokeDashoffset}
          strokeLinecap="round"
          fill="transparent"
          className="transition-all duration-500 ease-in-out"
        />
      </svg>

      {/* Time Text & Status Inside the Ring */}
      <div className="absolute inset-0 flex flex-col items-center justify-center select-none px-4 text-center">
        <div
          className={cn(
            "text-5xl sm:text-6xl font-black font-mono tracking-tight tabular-nums text-foreground",
            isZenMode &&
              "[@media(orientation:landscape)_and_(max-height:540px)]:text-4xl"
          )}
        >
          <span>{displayTime.minutes}</span>
          <span className="animate-pulse">:</span>
          <span>{displayTime.seconds}</span>
        </div>

        <div className="mt-2 flex items-center gap-1.5 text-xs font-semibold text-muted-foreground">
          {mode === "pomodoro" && <span>🍅 Phiên số #{pomodoroCount + 1}</span>}
          {mode === "deep_work" && <span>⚡ Deep Work Studio</span>}
          {mode === "short_break" && (
            <span>
              {breathState
                ? `🌬 ${breathState.label} • ${breathState.secondsLeft}s`
                : "☕ Nghỉ giải lao ngắn"}
            </span>
          )}
          {mode === "long_break" && (
            <span>
              {breathState
                ? `🌬 ${breathState.label} • ${breathState.secondsLeft}s`
                : "🌿 Nghỉ giải lao dài"}
            </span>
          )}
          {mode === "stopwatch" && <span>⏱ Đếm tiến Flow State</span>}
        </div>

        {pomodoroCount > 0 && !breathState && (
          <div className="flex items-center gap-1 mt-2">
            {Array.from({ length: Math.min(pomodoroCount, 8) }).map((_, i) => (
              <span key={i} className="text-xs" title={`Đã xong ${pomodoroCount} cà chua`}>
                🍅
              </span>
            ))}
            {pomodoroCount > 8 && (
              <span className="text-[10px] font-bold text-muted-foreground">
                +{pomodoroCount - 8}
              </span>
            )}
          </div>
        )}
      </div>
    </div>
  );

  const controlsAndBreaks = (
    <div className="flex flex-col items-center gap-3 w-full">
      {/* Main Control Action Buttons */}
      <div className="flex items-center gap-3">
        <Button
          variant="outline"
          size="sm"
          onClick={onReset}
          className="h-10 w-10 p-0 rounded-full"
          title="Đặt lại phiên (R)"
          aria-label="Đặt lại phiên"
        >
          <RotateCcw className="h-4 w-4" />
        </Button>

        <Button
          size="lg"
          onClick={isRunning ? onPause : onStart}
          style={{ backgroundColor: currentTheme.ring }}
          className="h-14 px-8 rounded-full text-white text-base font-bold shadow-lg hover:brightness-110 transition-all gap-2"
        >
          {isRunning ? (
            <>
              <Pause className="h-5 w-5 fill-white" />
              <span>Tạm dừng</span>
            </>
          ) : (
            <>
              <Play className="h-5 w-5 fill-white" />
              <span>Bắt đầu</span>
            </>
          )}
        </Button>

        <Button
          variant="outline"
          size="sm"
          onClick={onSkip}
          className="h-10 w-10 p-0 rounded-full"
          title="Bỏ qua / Kết thúc phiên sớm"
          aria-label="Bỏ qua hoặc kết thúc phiên sớm"
        >
          <SkipForward className="h-4 w-4" />
        </Button>
      </div>

      {/* Flexible Duration Controls (-5p / +5p / Custom input) */}
      {mode !== "stopwatch" && onAdjustMinutes && onSetCustomMinutes && (
        <div className="flex flex-wrap items-center justify-center gap-1.5 pt-1">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => onAdjustMinutes(-5)}
            className="h-7 px-2 text-[11px] font-semibold gap-0.5 rounded-full"
            title="Giảm 5 phút"
          >
            <Minus className="h-3 w-3" />
            <span>5p</span>
          </Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => onAdjustMinutes(5)}
            className="h-7 px-2 text-[11px] font-semibold gap-0.5 rounded-full"
            title="Cộng thêm 5 phút"
          >
            <Plus className="h-3 w-3" />
            <span>5p</span>
          </Button>
          <form onSubmit={handleApplyCustomMinutes} className="flex items-center gap-1">
            <Input
              type="number"
              min={1}
              max={240}
              value={customMinutesInput}
              onChange={(e) => setCustomMinutesInput(e.target.value)}
              aria-label="Tự nhập số phút"
              title="Nhập số phút tùy chỉnh (1-240)"
              className="h-7 w-16 text-[11px] font-mono px-2 bg-background rounded-full"
            />
            <Button
              type="submit"
              variant="secondary"
              size="sm"
              className="h-7 px-2.5 text-[11px] font-semibold rounded-full"
            >
              Đặt phút
            </Button>
          </form>
        </div>
      )}

      {/* Guided Break Breathing & 20-20-20 Card */}
      {isBreakMode && (
        <div className="w-full max-w-md rounded-xl border border-emerald-500/25 bg-emerald-500/5 p-3 space-y-2 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <button
              type="button"
              onClick={() => setGuidedBreakOn((prev) => !prev)}
              className="flex items-center gap-1.5 font-semibold text-emerald-700 dark:text-emerald-300"
            >
              <Wind className="h-3.5 w-3.5" />
              <span>Hít thở dẫn hướng: {guidedBreakOn ? "Đang bật" : "Đang tắt"}</span>
            </button>

            {guidedBreakOn && onBreathingPatternChange && (
              <div className="flex items-center gap-1 text-[10px]">
                <button
                  type="button"
                  onClick={() => onBreathingPatternChange("box_4444")}
                  className={cn(
                    "px-2 py-0.5 rounded-full border font-medium",
                    breathingPattern === "box_4444"
                      ? "bg-emerald-600 text-white border-emerald-600"
                      : "bg-background text-muted-foreground"
                  )}
                >
                  Box 4-4-4-4
                </button>
                <button
                  type="button"
                  onClick={() => onBreathingPatternChange("relax_478")}
                  className={cn(
                    "px-2 py-0.5 rounded-full border font-medium",
                    breathingPattern === "relax_478"
                      ? "bg-emerald-600 text-white border-emerald-600"
                      : "bg-background text-muted-foreground"
                  )}
                >
                  Thư giãn 4-7-8
                </button>
              </div>
            )}
          </div>
          <p className="text-[11px] text-muted-foreground leading-relaxed">{tipText}</p>
        </div>
      )}
    </div>
  );

  const timerDialAndControls = (
    <>
      {dialVisual}
      {controlsAndBreaks}
    </>
  );

  // Fullscreen Zen Mode Overlay (also adapts cleanly to mobile landscape StandBy clock)
  const zenOverlay =
    isZenMode && mounted
      ? createPortal(
          <div className="fixed inset-0 z-[45] h-dvh w-screen bg-background flex flex-col items-center justify-between gap-3 p-4 sm:p-8 overflow-y-auto select-none">
            <div className="w-full flex items-center justify-between gap-2 shrink-0">
              {onOpenQuickDistraction ? (
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    onToggleZenMode();
                    onOpenQuickDistraction();
                  }}
                  className="h-9 px-3 text-xs gap-1.5 rounded-full"
                >
                  <Lightbulb className="h-3.5 w-3.5 text-amber-500" />
                  <span>Ghi xao nhãng (D)</span>
                </Button>
              ) : (
                <div />
              )}

              <Button
                variant="outline"
                size="sm"
                onClick={onToggleZenMode}
                className="h-9 px-3.5 text-xs font-semibold gap-1.5 rounded-full shadow-xs"
                title="Thoát Zen Mode (Nhấn phím Esc)"
                aria-label="Thoát Zen Mode"
              >
                <Minimize2 className="h-3.5 w-3.5" />
                <span>Thoát Zen (Esc)</span>
              </Button>
            </div>

            <div className="flex-1 flex flex-col [@media(orientation:landscape)_and_(max-height:540px)]:flex-row items-center justify-center gap-4 sm:gap-6 w-full max-w-4xl my-auto">
              <div className="flex flex-col items-center">
                {dialVisual}
              </div>
              <div className="flex flex-col items-center gap-3 w-full max-w-md">
                {modeSelectorPill}
                {controlsAndBreaks}
              </div>
            </div>

            <div className="shrink-0 flex flex-wrap items-center justify-center gap-3 px-4 py-2 rounded-full border bg-card/80 shadow-xs text-xs max-w-full sm:max-w-2xl">
              <div className="flex items-center gap-2 min-w-0 max-w-md">
                <Target className="h-3.5 w-3.5 text-primary shrink-0" />
                {sessionIntention?.trim() || activeItemTitle ? (
                  <div className="flex items-center gap-1.5 truncate">
                    {activeProjectName && (
                      <span className="flex items-center gap-1 font-semibold shrink-0">
                        <span
                          className="h-2 w-2 rounded-full"
                          style={{ backgroundColor: activeProjectColor || "#3b82f6" }}
                        />
                        {activeProjectName}:
                      </span>
                    )}
                    <span className="truncate font-medium text-foreground">
                      {sessionIntention?.trim() || activeItemTitle}
                    </span>
                  </div>
                ) : (
                  <span className="text-muted-foreground font-medium">
                    Phiên tập trung tự do
                  </span>
                )}
              </div>

              {onToggleAmbient && (
                <>
                  <div className="h-3.5 w-[1px] bg-border" />
                  <button
                    type="button"
                    onClick={onToggleAmbient}
                    className={cn(
                      "flex items-center gap-1.5 px-2.5 py-1 rounded-full font-semibold transition-colors",
                      isAmbientPlaying
                        ? "bg-primary/15 text-primary"
                        : "text-muted-foreground hover:text-foreground hover:bg-muted"
                    )}
                  >
                    {isAmbientPlaying ? (
                      <>
                        <Volume2 className="h-3.5 w-3.5 animate-pulse" />
                        <span>Nhạc nền: Bật</span>
                      </>
                    ) : (
                      <>
                        <VolumeX className="h-3.5 w-3.5" />
                        <span>Bật nhạc nền</span>
                      </>
                    )}
                  </button>
                </>
              )}
            </div>
          </div>,
          document.body
        )
      : null;

  return (
    <>
      {zenOverlay}
      <div className="flex flex-col items-center justify-center relative p-4 sm:p-6 rounded-2xl border bg-card/60 shadow-sm space-y-4">
        {/* Top Header Row */}
        <div className="w-full flex flex-wrap items-center justify-between gap-2">
          {modeSelectorPill}

          <div className="flex items-center gap-1.5 ml-auto shrink-0">
            {wakeLockSupported && onToggleWakeLock && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={onToggleWakeLock}
                aria-label={wakeLockEnabled ? "Tắt giữ sáng màn hình" : "Bật giữ sáng màn hình"}
                className={cn(
                  "h-8 px-2 text-xs gap-1",
                  wakeLockEnabled &&
                    (wakeLockActive
                      ? "border-amber-500/40 bg-amber-500/10 text-amber-600 dark:text-amber-400"
                      : "text-foreground")
                )}
                title="Giữ sáng màn hình khi đồng hồ chạy (Mobile / StandBy)"
              >
                <Sun className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">
                  {wakeLockEnabled ? "Giữ sáng" : "Tắt giữ sáng"}
                </span>
              </Button>
            )}

            {pipSupported && onTogglePip && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={onTogglePip}
                aria-label={pipOpen ? "Đóng cửa sổ đồng hồ nổi" : "Mở cửa sổ đồng hồ nổi"}
                className={cn(
                  "h-8 px-2 text-xs gap-1",
                  pipOpen && "border-primary/40 bg-primary/10 text-primary"
                )}
                title="Tách cửa sổ đồng hồ nổi luôn trên cùng (Picture-in-Picture)"
              >
                <PictureInPicture2 className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">Cửa sổ nổi</span>
              </Button>
            )}

            <Button
              variant="outline"
              size="sm"
              onClick={onToggleZenMode}
              className="h-8 px-2.5 text-xs gap-1.5 shrink-0"
              title="Bật Không gian Tĩnh lặng Toàn màn hình (F)"
            >
              <Maximize2 className="h-3.5 w-3.5" />
              <span>Zen Room</span>
            </Button>
          </div>
        </div>

        {/* Linked Task / Intention Banner */}
        {(activeItemTitle || sessionIntention?.trim()) && (
          <div className="flex flex-wrap items-center justify-center gap-2 max-w-lg px-3 py-1 rounded-full border bg-background/80 shadow-xs text-xs">
            {activeProjectName && (
              <span className="flex items-center gap-1 font-semibold">
                <span
                  className="h-2 w-2 rounded-full"
                  style={{ backgroundColor: activeProjectColor || "#3b82f6" }}
                />
                {activeProjectName}:
              </span>
            )}
            {activeItemTitle && (
              <span className="truncate max-w-[200px] font-medium text-foreground">
                {activeItemTitle}
              </span>
            )}
            {sessionIntention?.trim() && (
              <span className="truncate max-w-[220px] text-primary font-semibold">
                • {sessionIntention.trim()}
              </span>
            )}
          </div>
        )}

        {timerDialAndControls}
      </div>
    </>
  );
});
