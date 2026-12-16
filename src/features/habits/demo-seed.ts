import { HabitFrequency, HabitLog, HabitWithLogs } from "@/types/database.types";
import { addDays, format, parseISO, startOfWeek, subDays, subWeeks } from "date-fns";

export const LEGACY_HABIT_DEMO_SEED_ISO = "2026-11-25T12:00:00.000Z";

function isWeekendDate(date: Date): boolean {
  const day = date.getDay();
  return day === 0 || day === 6;
}

/**
 * Recompute today progress, current streak, best streak, and total completions
 * from a habit's completion logs, respecting its frequency ("daily" | "weekdays" | "weekly").
 */
export function recomputeHabitStats(
  logs: Pick<HabitLog, "completed_date" | "count">[],
  targetCount: number,
  prevBestStreak: number,
  referenceDateStr?: string,
  frequency: HabitFrequency = "daily",
  options?: { recalculateBestFromLogs?: boolean }
) {
  const today = referenceDateStr ? parseISO(`${referenceDateStr}T12:00:00`) : new Date();
  const normalizedToday = new Date(today.getFullYear(), today.getMonth(), today.getDate(), 12, 0, 0);
  const todayStr = referenceDateStr || format(normalizedToday, "yyyy-MM-dd");

  const todayLog = logs.find((l) => l.completed_date === todayStr);
  const todayCount = todayLog ? todayLog.count : 0;
  const completedToday = todayCount >= targetCount;

  let currentStreak = 0;
  let bestFromLogs = 0;
  let totalCompletions = 0;

  if (frequency === "weekly") {
    const weekSums = new Map<string, number>();
    for (const log of logs) {
      if (log.count <= 0) continue;
      const d = parseISO(`${log.completed_date}T12:00:00`);
      if (isNaN(d.getTime())) continue;
      const weekKey = format(startOfWeek(d, { weekStartsOn: 1 }), "yyyy-MM-dd");
      weekSums.set(weekKey, (weekSums.get(weekKey) || 0) + log.count);
    }

    const completedWeeks = new Set<string>();
    for (const [weekKey, sum] of weekSums.entries()) {
      if (sum >= targetCount) completedWeeks.add(weekKey);
    }
    totalCompletions = completedWeeks.size;

    const currentWeekStart = startOfWeek(normalizedToday, { weekStartsOn: 1 });
    const currentWeekKey = format(currentWeekStart, "yyyy-MM-dd");
    let cursorWeek = completedWeeks.has(currentWeekKey)
      ? currentWeekStart
      : subWeeks(currentWeekStart, 1);

    for (let i = 0; i < 400; i++) {
      const key = format(cursorWeek, "yyyy-MM-dd");
      if (!completedWeeks.has(key)) break;
      currentStreak += 1;
      cursorWeek = subWeeks(cursorWeek, 1);
    }

    const sortedWeeks = Array.from(completedWeeks).sort();
    let run = 0;
    let prevWeekDate: Date | null = null;
    for (const wk of sortedWeeks) {
      const curDate = parseISO(`${wk}T12:00:00`);
      if (
        prevWeekDate &&
        Math.round((curDate.getTime() - prevWeekDate.getTime()) / 86_400_000) === 7
      ) {
        run += 1;
      } else {
        run = 1;
      }
      if (run > bestFromLogs) bestFromLogs = run;
      prevWeekDate = curDate;
    }
  } else {
    const completedDates = new Set<string>();
    for (const log of logs) {
      if (log.count >= targetCount) {
        completedDates.add(log.completed_date);
      }
    }
    totalCompletions = completedDates.size;

    if (frequency === "weekdays") {
      if (completedDates.has(todayStr)) {
        currentStreak = 1;
        let cursor = subDays(normalizedToday, 1);
        for (let i = 0; i < 2000; i++) {
          const key = format(cursor, "yyyy-MM-dd");
          if (completedDates.has(key)) {
            currentStreak += 1;
          } else if (!isWeekendDate(cursor)) {
            break;
          }
          cursor = subDays(cursor, 1);
        }
      } else {
        let cursor = subDays(normalizedToday, 1);
        for (let i = 0; i < 2000; i++) {
          const key = format(cursor, "yyyy-MM-dd");
          if (completedDates.has(key)) {
            currentStreak += 1;
          } else if (!isWeekendDate(cursor)) {
            break;
          }
          cursor = subDays(cursor, 1);
        }
      }

      const sortedDates = Array.from(completedDates).sort();
      if (sortedDates.length > 0) {
        let cur = parseISO(`${sortedDates[0]}T12:00:00`);
        const end = parseISO(`${sortedDates[sortedDates.length - 1]}T12:00:00`);
        let run = 0;
        for (let i = 0; i < 4000 && cur <= end; i++) {
          const key = format(cur, "yyyy-MM-dd");
          if (completedDates.has(key)) {
            run += 1;
            if (run > bestFromLogs) bestFromLogs = run;
          } else if (!isWeekendDate(cur)) {
            run = 0;
          }
          cur = addDays(cur, 1);
        }
      }
    } else {
      // "daily"
      let cursor = completedDates.has(todayStr)
        ? normalizedToday
        : subDays(normalizedToday, 1);
      for (let i = 0; i < 2000; i++) {
        const key = format(cursor, "yyyy-MM-dd");
        if (!completedDates.has(key)) break;
        currentStreak += 1;
        cursor = subDays(cursor, 1);
      }

      const sortedDates = Array.from(completedDates).sort();
      let run = 0;
      let prevDate: Date | null = null;
      for (const ds of sortedDates) {
        const curDate = parseISO(`${ds}T12:00:00`);
        if (
          prevDate &&
          Math.round((curDate.getTime() - prevDate.getTime()) / 86_400_000) === 1
        ) {
          run += 1;
        } else {
          run = 1;
        }
        if (run > bestFromLogs) bestFromLogs = run;
        prevDate = curDate;
      }
    }
  }

  const bestStreak = options?.recalculateBestFromLogs
    ? Math.max(bestFromLogs, currentStreak)
    : Math.max(prevBestStreak, bestFromLogs, currentStreak);

  return {
    todayCount,
    completedToday,
    current_streak: currentStreak,
    best_streak: bestStreak,
    total_completions: totalCompletions,
  };
}

/**
 * Seed empty habits array in blank workspace mode.
 */
export function generateDemoHabits(_baseDate: Date = new Date()): HabitWithLogs[] {
  void _baseDate;
  return [];
}
