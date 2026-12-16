"use client";

import React, { useMemo } from "react";
import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  ResponsiveContainer,
} from "recharts";
import {
  DailyFocusMetric,
  PeakHourMetric,
  FocusSessionWithRelations,
  Project,
} from "@/types/database.types";
import {
  Clock,
  TrendingUp,
  Coins,
  Flame,
  Award,
  Star,
  CalendarDays,
  Layers,
  Loader2,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Progress } from "@/components/ui/progress";
import { formatCurrency } from "@/lib/currency/exchange-rate";
import { format, parseISO } from "date-fns";
import { vi } from "date-fns/locale";
import {
  buildHeatmapGrid,
  computeFocusStreaks,
  computeProjectBreakdown,
  computeRatingSummary,
} from "../lib/focus-studio-utils";
import { cn } from "@/lib/utils";

interface FocusAnalyticsPanelProps {
  totalFocusMinutes: number;
  completedPomodoros: number;
  totalProjectValueVnd: number;
  dailyGoalMinutes: number;
  dailyMetrics: DailyFocusMetric[];
  peakHourMetrics: PeakHourMetric[];
  recentSessions: FocusSessionWithRelations[];
  heatmapMetrics?: Array<{
    date: string;
    focusMinutes: number;
    completedPomodoros: number;
  }>;
  projects?: Project[];
  rangeDays?: 7 | 14 | 30;
  onRangeDaysChange?: (days: 7 | 14 | 30) => void;
  isRefreshing?: boolean;
}

const HEATMAP_LEVEL_CLASSES: Record<0 | 1 | 2 | 3 | 4, string> = {
  0: "bg-muted/50 border-border/40",
  1: "bg-emerald-500/25 border-emerald-500/30",
  2: "bg-emerald-500/50 border-emerald-500/50",
  3: "bg-emerald-500/75 border-emerald-500/70",
  4: "bg-emerald-500 border-emerald-400",
};

export function FocusAnalyticsPanel({
  totalFocusMinutes,
  completedPomodoros,
  totalProjectValueVnd,
  dailyGoalMinutes,
  dailyMetrics,
  peakHourMetrics,
  recentSessions,
  heatmapMetrics,
  projects,
  rangeDays = 7,
  onRangeDaysChange,
  isRefreshing = false,
}: FocusAnalyticsPanelProps) {
  const safeTotalFocusMinutes = Number.isFinite(totalFocusMinutes)
    ? Math.max(0, Math.round(totalFocusMinutes))
    : 0;
  const safeCompletedPomodoros = Number.isFinite(completedPomodoros)
    ? Math.max(0, completedPomodoros)
    : 0;
  const safeProjectValueVnd = Number.isFinite(totalProjectValueVnd)
    ? totalProjectValueVnd
    : 0;
  const safeDailyGoalMinutes =
    Number.isFinite(dailyGoalMinutes) && dailyGoalMinutes > 0
      ? dailyGoalMinutes
      : 240;
  const safeDailyMetrics = useMemo(
    () => (Array.isArray(dailyMetrics) ? dailyMetrics : []),
    [dailyMetrics]
  );
  const safePeakHourMetrics = useMemo(
    () => (Array.isArray(peakHourMetrics) ? peakHourMetrics : []),
    [peakHourMetrics]
  );
  const safeRecentSessions = useMemo(
    () => (Array.isArray(recentSessions) ? recentSessions : []),
    [recentSessions]
  );

  const [mounted, setMounted] = React.useState(false);
  React.useEffect(() => {
    setMounted(true);
  }, []);

  const todayDateStr = mounted ? format(new Date(), "yyyy-MM-dd") : "";
  const todayMetric = todayDateStr
    ? safeDailyMetrics.find((m) => m.date === todayDateStr)
    : undefined;
  const todayFocusMinutes = Number.isFinite(todayMetric?.focusMinutes)
    ? todayMetric!.focusMinutes
    : 0;

  const goalPercent = Math.min(
    100,
    Math.round((todayFocusMinutes / safeDailyGoalMinutes) * 100)
  );

  const heatmapSource = useMemo(() => {
    if (Array.isArray(heatmapMetrics) && heatmapMetrics.length > 0) {
      return heatmapMetrics;
    }
    return safeDailyMetrics.map((d) => ({
      date: d.date,
      focusMinutes: d.focusMinutes,
      completedPomodoros: d.completedPomodoros,
    }));
  }, [heatmapMetrics, safeDailyMetrics]);

  const streakStats = useMemo(
    () => computeFocusStreaks(heatmapSource, safeDailyGoalMinutes, todayDateStr),
    [heatmapSource, safeDailyGoalMinutes, todayDateStr]
  );

  const heatmapCells = useMemo(
    () => buildHeatmapGrid(heatmapSource, safeDailyGoalMinutes, 12, todayDateStr),
    [heatmapSource, safeDailyGoalMinutes, todayDateStr]
  );

  const projectBreakdown = useMemo(
    () => computeProjectBreakdown(safeDailyMetrics, safeRecentSessions, projects),
    [safeDailyMetrics, safeRecentSessions, projects]
  );

  const ratingSummary = useMemo(
    () => computeRatingSummary(safeRecentSessions),
    [safeRecentSessions]
  );

  return (
    <div className="space-y-6">
      {/* Range Filter Header */}
      {onRangeDaysChange && (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-xs text-muted-foreground">
            <CalendarDays className="h-4 w-4 text-primary" />
            <span>Khoảng thời gian phân tích:</span>
            {isRefreshing && <Loader2 className="h-3.5 w-3.5 animate-spin text-primary" />}
          </div>
          <div className="inline-flex items-center rounded-xl border bg-muted/40 p-1 text-xs gap-1">
            {([7, 14, 30] as const).map((days) => (
              <button
                key={days}
                type="button"
                onClick={() => onRangeDaysChange(days)}
                className={cn(
                  "px-3 py-1 rounded-lg font-semibold transition-colors",
                  rangeDays === days
                    ? "bg-background text-foreground shadow-xs"
                    : "text-muted-foreground hover:text-foreground"
                )}
              >
                {days} ngày
              </button>
            ))}
          </div>
        </div>
      )}

      {/* 4 Top Metric Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {/* Metric 1: Total Focus Minutes */}
        <div className="p-4 rounded-xl border bg-card/60 shadow-xs space-y-1">
          <div className="flex items-center justify-between text-muted-foreground">
            <span className="text-[11px] font-semibold uppercase tracking-wider">
              Tổng Thời Gian ({rangeDays} ngày)
            </span>
            <Clock className="h-4 w-4 text-primary" />
          </div>
          <div className="text-2xl font-bold font-mono text-foreground">
            {Math.floor(safeTotalFocusMinutes / 60)}h {safeTotalFocusMinutes % 60}p
          </div>
          <p className="text-[11px] text-muted-foreground">
            {safeTotalFocusMinutes} phút ghi nhận
          </p>
        </div>

        {/* Metric 2: Completed Pomodoros + Rating Summary */}
        <div className="p-4 rounded-xl border bg-card/60 shadow-xs space-y-1">
          <div className="flex items-center justify-between text-muted-foreground">
            <span className="text-[11px] font-semibold uppercase tracking-wider">
              Phiên Hoàn Thành
            </span>
            <span className="text-base">🍅</span>
          </div>
          <div className="text-2xl font-bold font-mono text-foreground">
            {safeCompletedPomodoros} Pomodoro
          </div>
          <p className="text-[11px] text-muted-foreground flex items-center gap-1">
            {ratingSummary.averageRating !== null ? (
              <>
                <Star className="h-3 w-3 fill-amber-500 text-amber-500" />
                <span>
                  TB {ratingSummary.averageRating}/5 ({ratingSummary.ratedCount} đánh giá)
                </span>
              </>
            ) : (
              <span>Đã hoàn thành trọn vẹn</span>
            )}
          </p>
        </div>

        {/* Metric 3: Focus Streak + Daily Goal Progress */}
        <div className="p-4 rounded-xl border bg-card/60 shadow-xs space-y-2">
          <div className="flex items-center justify-between text-muted-foreground">
            <span className="text-[11px] font-semibold uppercase tracking-wider">
              Chuỗi & Mục Tiêu Ngày
            </span>
            <Flame className="h-4 w-4 text-rose-500 fill-rose-500" />
          </div>
          <div className="flex items-baseline justify-between gap-2">
            <span className="text-xl font-bold font-mono text-foreground">
              {streakStats.currentStreak} ngày
            </span>
            <span className="text-[11px] text-muted-foreground font-mono">
              Kỷ lục {streakStats.longestStreak} ngày · {goalPercent}% hôm nay
            </span>
          </div>
          <Progress value={goalPercent} className="h-1.5" />
        </div>

        {/* Metric 4: Project Value Generated in VND */}
        <div className="p-4 rounded-xl border bg-card/60 shadow-xs space-y-1">
          <div className="flex items-center justify-between text-muted-foreground">
            <span className="text-[11px] font-semibold uppercase tracking-wider">
              Giá Trị Giờ Công (VND)
            </span>
            <Coins className="h-4 w-4 text-emerald-500" />
          </div>
          <div className="text-2xl font-bold font-mono text-emerald-600 dark:text-emerald-400">
            {formatCurrency(safeProjectValueVnd, "VND")}
          </div>
          <p className="text-[11px] text-muted-foreground">
            Tính từ thẻ dự án đã gắn
          </p>
        </div>
      </div>

      {/* 12-Week Activity Heatmap + Project Breakdown */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* 12-Week Heatmap (84 days) */}
        <div className="lg:col-span-7 p-4 rounded-xl border bg-card/60 shadow-xs space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-bold text-foreground">
                Bản Đồ Nhiệt 12 Tuần Tập Trung
              </h3>
              <p className="text-xs text-muted-foreground">
                {streakStats.activeDays} ngày hoạt động · {streakStats.goalHitDays} ngày đạt mục tiêu ({safeDailyGoalMinutes}p)
              </p>
            </div>
            <div className="flex items-center gap-1 text-[10px] text-muted-foreground">
              <span>Ít</span>
              {([0, 1, 2, 3, 4] as const).map((lvl) => (
                <span
                  key={lvl}
                  className={cn(
                    "h-3 w-3 rounded-[3px] border",
                    HEATMAP_LEVEL_CLASSES[lvl]
                  )}
                />
              ))}
              <span>Nhiều</span>
            </div>
          </div>

          <div className="overflow-x-auto pb-1">
            <div
              role="grid"
              aria-label="Bản đồ nhiệt tập trung 12 tuần"
              className="grid grid-flow-col grid-rows-7 gap-1.5 min-w-[260px] w-fit"
            >
              {heatmapCells.map((cell) => (
                <div
                  key={cell.date}
                  data-heatmap-cell="true"
                  title={`${cell.date}: ${cell.focusMinutes} phút (${cell.completedPomodoros} phiên)`}
                  className={cn(
                    "h-4 w-4 sm:h-[18px] sm:w-[18px] rounded-[4px] border transition-colors",
                    HEATMAP_LEVEL_CLASSES[cell.level]
                  )}
                />
              ))}
            </div>
          </div>
        </div>

        {/* Project Breakdown */}
        <div className="lg:col-span-5 p-4 rounded-xl border bg-card/60 shadow-xs space-y-3">
          <div className="flex items-center justify-between">
            <div>
              <h3 className="text-sm font-bold text-foreground">
                Phân Bổ Theo Dự Án
              </h3>
              <p className="text-xs text-muted-foreground">
                Tỷ trọng thời gian trong {rangeDays} ngày qua
              </p>
            </div>
            <Layers className="h-4 w-4 text-primary" />
          </div>

          {projectBreakdown.length > 0 ? (
            <div className="space-y-2.5">
              {projectBreakdown.slice(0, 5).map((item) => (
                <div key={item.projectName} className="space-y-1 text-xs">
                  <div className="flex items-center justify-between gap-2">
                    <span className="flex items-center gap-1.5 font-medium text-foreground truncate min-w-0">
                      <span
                        className="h-2.5 w-2.5 rounded-full shrink-0"
                        style={{ backgroundColor: item.color }}
                      />
                      <span className="truncate">{item.projectName}</span>
                    </span>
                    <span className="font-mono text-[11px] text-muted-foreground shrink-0">
                      {item.minutes}p ({item.percent}%)
                    </span>
                  </div>
                  <div className="h-2 w-full rounded-full bg-muted/60 overflow-hidden">
                    <div
                      className="h-full rounded-full transition-all"
                      style={{
                        width: `${Math.max(4, item.percent)}%`,
                        backgroundColor: item.color,
                      }}
                    />
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <div className="py-8 text-center text-xs text-muted-foreground border border-dashed rounded-lg">
              Chưa có dữ liệu phân bổ dự án trong khoảng thời gian này.
            </div>
          )}
        </div>
      </div>

      {/* 2 Charts Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        {/* Chart 1: Focus Minutes Bar Chart */}
        <div className="p-4 rounded-xl border bg-card/60 shadow-xs space-y-3">
          <div className="flex items-center justify-between">
            <div>
              <h3 className="text-sm font-bold text-foreground">
                Thời Gian Tập Trung {rangeDays} Ngày Gần Nhất
              </h3>
              <p className="text-xs text-muted-foreground">
                Số phút hoàn thành mỗi ngày
              </p>
            </div>
            <TrendingUp className="h-4 w-4 text-primary" />
          </div>

          <div className="h-56 w-full pt-2">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={safeDailyMetrics}>
                <XAxis
                  dataKey="dayName"
                  stroke="#888888"
                  fontSize={11}
                  tickLine={false}
                  axisLine={false}
                />
                <YAxis
                  stroke="#888888"
                  fontSize={11}
                  tickLine={false}
                  axisLine={false}
                  tickFormatter={(val) => `${val}p`}
                />
                <Tooltip
                  formatter={(val: any) => [`${val} phút`, "Thời gian"]}
                  labelFormatter={(lbl) => `Ngày: ${lbl}`}
                  contentStyle={{
                    backgroundColor: "hsl(var(--card))",
                    borderColor: "hsl(var(--border))",
                    borderRadius: "8px",
                    fontSize: "12px",
                  }}
                />
                <Bar dataKey="focusMinutes" fill="#3b82f6" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        {/* Chart 2: Peak Focus Hours Distribution */}
        <div className="p-4 rounded-xl border bg-card/60 shadow-xs space-y-3">
          <div className="flex items-center justify-between">
            <div>
              <h3 className="text-sm font-bold text-foreground">
                Khung Giờ Vàng (Peak Focus Hours)
              </h3>
              <p className="text-xs text-muted-foreground">
                Phân bổ giờ trong ngày bạn tập trung cao độ nhất
              </p>
            </div>
            <Award className="h-4 w-4 text-amber-500" />
          </div>

          <div className="h-56 w-full pt-2">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={safePeakHourMetrics}>
                <XAxis
                  dataKey="hourLabel"
                  stroke="#888888"
                  fontSize={10}
                  tickLine={false}
                  axisLine={false}
                />
                <YAxis
                  stroke="#888888"
                  fontSize={11}
                  tickLine={false}
                  axisLine={false}
                  tickFormatter={(val) => `${val}p`}
                />
                <Tooltip
                  formatter={(val: any) => [`${val} phút`, "Tập trung"]}
                  labelFormatter={(lbl) => `Khung giờ: ${lbl}`}
                  contentStyle={{
                    backgroundColor: "hsl(var(--card))",
                    borderColor: "hsl(var(--border))",
                    borderRadius: "8px",
                    fontSize: "12px",
                  }}
                />
                <Bar dataKey="totalMinutes" fill="#8b5cf6" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
      </div>

      {/* Recent Session History Table */}
      <div className="p-4 rounded-xl border bg-card/60 shadow-xs space-y-3">
        <h3 className="text-sm font-bold text-foreground">
          Lịch Sử Phiên Tập Trung Gần Đây
        </h3>

        <div className="divide-y rounded-lg border bg-background overflow-hidden text-xs">
          {safeRecentSessions.map((session) => {
            const parsedStart = session.started_at ? parseISO(session.started_at) : null;
            const dateStr =
              parsedStart && !isNaN(parsedStart.getTime())
                ? format(parsedStart, "HH:mm, dd/MM", { locale: vi })
                : "--:--";
            const mins = Number.isFinite(session.actual_seconds)
              ? Math.round(session.actual_seconds / 60)
              : 0;

            return (
              <div
                key={session.id}
                className="flex flex-wrap items-center justify-between p-3 gap-2 hover:bg-muted/30 transition-colors"
              >
                <div className="flex items-center gap-3 min-w-0 flex-1">
                  <span className="text-sm shrink-0">
                    {session.mode === "pomodoro" || session.mode === "deep_work"
                      ? "🍅"
                      : session.mode === "stopwatch"
                        ? "⏱"
                        : "☕"}
                  </span>
                  <div className="min-w-0">
                    <p className="font-semibold text-foreground truncate">
                      {session.card?.title || session.task?.title || "Tập trung tự do"}
                    </p>
                    <div className="flex flex-wrap items-center gap-2 text-[10px] text-muted-foreground mt-0.5">
                      <span>{dateStr}</span>
                      {session.project && (
                        <span className="flex items-center gap-1">
                          <span
                            className="h-1.5 w-1.5 rounded-full"
                            style={{ backgroundColor: session.project.color }}
                          />
                          {session.project.name}
                        </span>
                      )}
                      {session.notes && (
                        <span className="italic truncate max-w-[260px]">
                          &ldquo;{session.notes}&rdquo;
                        </span>
                      )}
                    </div>
                  </div>
                </div>

                <div className="flex items-center gap-2.5 shrink-0">
                  {typeof session.focus_rating === "number" && (
                    <span className="inline-flex items-center gap-0.5 text-[11px] font-semibold text-amber-500">
                      <Star className="h-3 w-3 fill-amber-500 text-amber-500" />
                      {session.focus_rating}/5
                    </span>
                  )}
                  <span className="font-mono font-bold text-foreground">
                    {mins} phút
                  </span>
                  <Badge
                    variant={session.status === "completed" ? "default" : "secondary"}
                    className="text-[10px] px-1.5 py-0 h-4"
                  >
                    {session.status === "completed" ? "Hoàn thành" : "Tạm dừng"}
                  </Badge>
                </div>
              </div>
            );
          })}

          {safeRecentSessions.length === 0 && (
            <div className="p-6 text-center text-muted-foreground text-xs">
              Chưa có phiên tập trung nào. Bắt đầu phiên đầu tiên của bạn!
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
