"use client";

import { useMemo, useState, useEffect, useRef } from "react";
import { HabitWithLogs } from "@/types/database.types";
import {
  format,
  subWeeks,
  startOfWeek,
  addDays,
  isSameDay,
  isToday,
  parseISO,
} from "date-fns";
import { vi } from "date-fns/locale";
import { Flame, Trophy, Award, Calendar, CheckCircle2 } from "lucide-react";

interface HabitHeatmapGridProps {
  habits: HabitWithLogs[];
  weeksCount?: number;
}

export function HabitHeatmapGrid({
  habits,
  weeksCount = 20,
}: HabitHeatmapGridProps) {
  const [mounted, setMounted] = useState(false);
  const scrollContainerRef = useRef<HTMLDivElement | null>(null);
  const [referenceDate, setReferenceDate] = useState<Date>(
    () => new Date("2026-11-25T12:00:00.000Z")
  );

  useEffect(() => {
    setMounted(true);
    setReferenceDate(new Date());
    if (scrollContainerRef.current) {
      scrollContainerRef.current.scrollLeft = scrollContainerRef.current.scrollWidth;
    }
  }, []);

  // Generate date matrix for weeksCount weeks ending this week
  const { weeks, dateStatsMap, maxPossiblePerDay } = useMemo(() => {
    const startDate = startOfWeek(subWeeks(referenceDate, weeksCount - 1), {
      weekStartsOn: 1,
    }); // Monday

    const matrix: Date[][] = [];
    let currentDate = startDate;

    for (let w = 0; w < weeksCount; w++) {
      const week: Date[] = [];
      for (let d = 0; d < 7; d++) {
        week.push(currentDate);
        currentDate = addDays(currentDate, 1);
      }
      matrix.push(week);
    }

    // Precalculate completions per date
    const stats: Record<string, { completedHabits: number; habitNames: string[] }> = {};

    habits.forEach((habit) => {
      const target = habit.target_count;
      habit.logs.forEach((log) => {
        if (log.count >= target) {
          if (!stats[log.completed_date]) {
            stats[log.completed_date] = {
              completedHabits: 0,
              habitNames: [],
            };
          }
          stats[log.completed_date].completedHabits += 1;
          stats[log.completed_date].habitNames.push(habit.title);
        }
      });
    });

    return {
      weeks: matrix,
      dateStatsMap: stats,
      maxPossiblePerDay: Math.max(1, habits.length),
    };
  }, [habits, weeksCount, referenceDate]);

  // Overall stats
  const overallStats = useMemo(() => {
    const totalCompletions = habits.reduce(
      (sum, h) => sum + (h.total_completions || 0),
      0
    );
    const longestStreak = habits.reduce(
      (max, h) => Math.max(max, h.best_streak || 0),
      0
    );
    const currentActiveStreaks = habits.filter(
      (h) => (h.current_streak || 0) > 0
    ).length;

    return {
      totalCompletions,
      longestStreak,
      currentActiveStreaks,
    };
  }, [habits]);

  // Month header markers (ensure minimum 3-column distance so labels never overlap)
  const monthLabels = useMemo(() => {
    const labels: { index: number; monthName: string }[] = [];
    let lastMonth = -1;

    weeks.forEach((week, index) => {
      const firstDayOfWeek = week[0];
      const month = firstDayOfWeek.getMonth();
      if (month !== lastMonth) {
        const monthName = format(firstDayOfWeek, "'Thg 'M", { locale: vi });
        const prevLabel = labels[labels.length - 1];

        if (!prevLabel) {
          labels.push({ index, monthName });
        } else if (index - prevLabel.index >= 3) {
          labels.push({ index, monthName });
        } else if (prevLabel.index === 0) {
          // Replace trailing 1-week partial month at column 0 so full month (e.g. Thg 7) renders cleanly without colliding
          labels[labels.length - 1] = { index, monthName };
        }
        lastMonth = month;
      }
    });

    return labels;
  }, [weeks]);

  // Intensity color generator (Light Mode: light -> dark emerald; Dark Mode: muted deep -> bright emerald)
  const getCellColor = (dateStr: string) => {
    const stat = dateStatsMap[dateStr];
    if (!stat || stat.completedHabits === 0) {
      return "bg-muted/40 hover:ring-1 hover:ring-muted-foreground/30";
    }

    const ratio = stat.completedHabits / maxPossiblePerDay;
    if (ratio <= 0.25) {
      return "bg-emerald-200 dark:bg-emerald-900/60 hover:ring-1 hover:ring-emerald-400";
    }
    if (ratio <= 0.5) {
      return "bg-emerald-300 dark:bg-emerald-700/70 hover:ring-1 hover:ring-emerald-500";
    }
    if (ratio <= 0.75) {
      return "bg-emerald-500 dark:bg-emerald-500/85 hover:ring-1 hover:ring-emerald-400";
    }
    return "bg-emerald-600 dark:bg-emerald-400 shadow-sm hover:ring-1 hover:ring-emerald-300";
  };

  return (
    <div className="space-y-4 rounded-xl border bg-card/60 p-5 shadow-sm backdrop-blur-sm">
      {/* Top Header & Stats */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b pb-4">
        <div>
          <h3 className="font-semibold text-base flex items-center space-x-2">
            <Calendar className="h-4 w-4 text-emerald-500" />
            <span>Biểu đồ nhiệt Kiên trì (GitHub Heatmap)</span>
          </h3>
          <p className="text-xs text-muted-foreground mt-0.5">
            Tổng quan mức độ hoàn thành thói quen trong {weeksCount} tuần qua.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 sm:gap-3 text-xs">
          <div className="flex items-center space-x-1.5 bg-muted/50 px-2.5 py-1.5 rounded-lg border">
            <CheckCircle2 className="h-3.5 w-3.5 text-emerald-500" />
            <span className="text-muted-foreground">Tổng hoàn thành:</span>
            <span className="font-bold text-foreground">
              {overallStats.totalCompletions} lần
            </span>
          </div>

          <div className="flex items-center space-x-1.5 bg-muted/50 px-2.5 py-1.5 rounded-lg border">
            <Trophy className="h-3.5 w-3.5 text-amber-500" />
            <span className="text-muted-foreground">Kỷ lục chuỗi:</span>
            <span className="font-bold text-amber-500">
              {overallStats.longestStreak} ngày
            </span>
          </div>
        </div>
      </div>

      {/* Heatmap Grid */}
      <div ref={scrollContainerRef} className="overflow-x-auto pb-2">
        <div className="w-max min-w-full">
          {/* Month labels (13px cell + 3px gap = 16px pitch aligned with heatmap columns) */}
          <div className="flex gap-[3px] text-[10px] text-muted-foreground mb-1.5 ml-7">
            {weeks.map((_, idx) => {
              const label = monthLabels.find((m) => m.index === idx);
              return (
                <div key={idx} className="w-[13px] shrink-0 text-center">
                  {label ? (
                    <span className="font-medium whitespace-nowrap">
                      {label.monthName}
                    </span>
                  ) : null}
                </div>
              );
            })}
          </div>

          <div className="flex">
            {/* Day of week labels */}
            <div className="flex flex-col justify-between text-[9px] text-muted-foreground pr-2 h-[116px] leading-tight select-none">
              <span>T2</span>
              <span>T4</span>
              <span>T6</span>
              <span>CN</span>
            </div>

            {/* Weeks columns */}
            <div className="flex gap-[3px]">
              {weeks.map((week, wIdx) => (
                <div key={wIdx} className="flex flex-col gap-[3px]">
                  {week.map((day) => {
                    const dateStr = format(day, "yyyy-MM-dd");
                    const isFuture = mounted ? day > referenceDate : false;
                    const stat = dateStatsMap[dateStr];
                    const count = stat ? stat.completedHabits : 0;
                    const today = mounted && isToday(day);

                    return (
                      <div
                        key={dateStr}
                        title={
                          isFuture
                            ? `${format(day, "dd/MM/yyyy")}`
                            : `${format(day, "dd/MM/yyyy")}: ${count}/${maxPossiblePerDay} thói quen hoàn thành${
                                stat?.habitNames?.length
                                  ? ` (${stat.habitNames.join(", ")})`
                                  : ""
                              }`
                        }
                        className={`h-[13px] w-[13px] rounded-[2.5px] transition-transform ${
                          isFuture
                            ? "bg-muted/15 cursor-not-allowed opacity-30"
                            : `${getCellColor(dateStr)} cursor-default hover:scale-125`
                        } ${today ? "ring-1 ring-primary ring-offset-1 ring-offset-background" : ""}`}
                      />
                    );
                  })}
                </div>
              ))}
            </div>
          </div>

          {/* Bottom legend */}
          <div className="flex items-center justify-between text-[11px] text-muted-foreground mt-3 pt-2 border-t">
            <span>Dữ liệu ghi nhận từ hệ thống</span>
            <div className="flex items-center space-x-1.5">
              <span>Ít hơn</span>
              <div className="h-2.5 w-2.5 rounded-[2px] bg-muted/40" />
              <div className="h-2.5 w-2.5 rounded-[2px] bg-emerald-200 dark:bg-emerald-900/60" />
              <div className="h-2.5 w-2.5 rounded-[2px] bg-emerald-300 dark:bg-emerald-700/70" />
              <div className="h-2.5 w-2.5 rounded-[2px] bg-emerald-500 dark:bg-emerald-500/85" />
              <div className="h-2.5 w-2.5 rounded-[2px] bg-emerald-600 dark:bg-emerald-400" />
              <span>Nhiều hơn</span>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

