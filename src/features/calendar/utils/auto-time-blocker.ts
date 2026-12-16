import {
  KanbanCardWithDetails,
  PersonalTask,
  TaskPriority,
  UnifiedCalendarItem,
} from "@/types/database.types";
import { isSameDay, startOfDay } from "date-fns";

export interface WorkWindow {
  startHour: number;
  startMin: number;
  endHour: number;
  endMin: number;
}

export interface ProposedTimeBlock {
  proposalId: string;
  itemType: "task" | "card";
  itemId: string;
  title: string;
  priority: TaskPriority;
  start: Date;
  end: Date;
  durationMinutes: number;
  color: string;
  projectId: string | null;
}

export const WORK_WINDOW_PRESETS: Record<string, { label: string; windows: WorkWindow[] }> = {
  standard: {
    label: "Giờ hành chính (08:30–12:00 & 13:30–18:00)",
    windows: [
      { startHour: 8, startMin: 30, endHour: 12, endMin: 0 },
      { startHour: 13, startMin: 30, endHour: 18, endMin: 0 },
    ],
  },
  morning_deep: {
    label: "Tập trung buổi sáng (08:00–12:00)",
    windows: [{ startHour: 8, startMin: 0, endHour: 12, endMin: 0 }],
  },
  extended: {
    label: "Mở rộng cả ngày (08:00–12:00, 13:30–18:00, 19:30–21:30)",
    windows: [
      { startHour: 8, startMin: 0, endHour: 12, endMin: 0 },
      { startHour: 13, startMin: 30, endHour: 18, endMin: 0 },
      { startHour: 19, startMin: 30, endHour: 21, endMin: 30 },
    ],
  },
};

const PRIORITY_WEIGHT: Record<TaskPriority, number> = {
  urgent: 0,
  high: 1,
  medium: 2,
  low: 3,
};

const PRIORITY_COLORS: Record<TaskPriority, string> = {
  urgent: "#ef4444",
  high: "#f59e0b",
  medium: "#3b82f6",
  low: "#10b981",
};

interface Interval {
  startMin: number; // minutes since startOfDay
  endMin: number;
}

function mergeIntervals(intervals: Interval[]): Interval[] {
  if (intervals.length === 0) return [];
  const sorted = [...intervals].sort((a, b) => a.startMin - b.startMin);
  const merged: Interval[] = [{ ...sorted[0] }];
  for (let i = 1; i < sorted.length; i++) {
    const prev = merged[merged.length - 1];
    const curr = sorted[i];
    if (curr.startMin <= prev.endMin) {
      prev.endMin = Math.max(prev.endMin, curr.endMin);
    } else {
      merged.push({ ...curr });
    }
  }
  return merged;
}

function subtractBusyFromWindows(windows: Interval[], busy: Interval[]): Interval[] {
  const mergedBusy = mergeIntervals(busy);
  const free: Interval[] = [];

  for (const win of windows) {
    let cursor = win.startMin;
    for (const b of mergedBusy) {
      if (b.endMin <= cursor) continue;
      if (b.startMin >= win.endMin) break;
      if (b.startMin > cursor) {
        free.push({ startMin: cursor, endMin: Math.min(b.startMin, win.endMin) });
      }
      cursor = Math.max(cursor, b.endMin);
      if (cursor >= win.endMin) break;
    }
    if (cursor < win.endMin) {
      free.push({ startMin: cursor, endMin: win.endMin });
    }
  }

  return free.filter((slot) => slot.endMin - slot.startMin >= 15);
}

/**
 * Pure smart time-blocking engine: fits unscheduled tasks & Kanban cards into free
 * slots on `targetDate` sorted by priority (urgent > high > medium > low).
 */
export function computeAutoTimeBlockPlan(params: {
  targetDate: Date;
  existingItems: UnifiedCalendarItem[];
  unscheduledTasks: PersonalTask[];
  unscheduledCards: KanbanCardWithDetails[];
  workWindows?: WorkWindow[];
  breakGapMinutes?: number;
  maxBlocks?: number;
}): ProposedTimeBlock[] {
  const {
    targetDate,
    existingItems,
    unscheduledTasks,
    unscheduledCards,
    workWindows = WORK_WINDOW_PRESETS.standard.windows,
    breakGapMinutes = 10,
    maxBlocks = 8,
  } = params;

  const dayStart = startOfDay(targetDate);
  const dayStartMs = dayStart.getTime();
  const dayEndMs = dayStartMs + 24 * 60 * 60 * 1000;

  // 1. Collect busy timed intervals on targetDate
  const busy: Interval[] = [];
  for (const item of existingItems) {
    if (item.isAllDay) continue;
    const sMs = new Date(item.start).getTime();
    const eMs = new Date(item.end).getTime();
    if (Number.isNaN(sMs) || Number.isNaN(eMs) || eMs <= sMs) continue;
    if (eMs <= dayStartMs || sMs >= dayEndMs) continue;
    const clampedStart = Math.max(dayStartMs, sMs);
    const clampedEnd = Math.min(dayEndMs, eMs);
    busy.push({
      startMin: Math.floor((clampedStart - dayStartMs) / 60000),
      endMin: Math.ceil((clampedEnd - dayStartMs) / 60000),
    });
  }

  // If scheduling for today, avoid scheduling in the past
  const now = new Date();
  if (isSameDay(targetDate, now)) {
    const nowMins = now.getHours() * 60 + now.getMinutes();
    const roundedUp = Math.ceil(nowMins / 15) * 15;
    if (roundedUp > 0) {
      busy.push({ startMin: 0, endMin: Math.min(24 * 60, roundedUp) });
    }
  }

  // 2. Compute free slots inside target work windows
  const windowIntervals: Interval[] = workWindows.map((w) => ({
    startMin: w.startHour * 60 + w.startMin,
    endMin: w.endHour * 60 + w.endMin,
  }));
  const freeSlots = subtractBusyFromWindows(windowIntervals, busy);
  if (freeSlots.length === 0) return [];

  // 3. Gather candidate backlog items (exclude already scheduled or completed)
  type Candidate = {
    itemType: "task" | "card";
    itemId: string;
    title: string;
    priority: TaskPriority;
    durationMinutes: number;
    projectId: string | null;
  };

  const candidates: Candidate[] = [];

  for (const t of unscheduledTasks) {
    if (t.status === "done" || t.due_date) continue;
    candidates.push({
      itemType: "task",
      itemId: t.id,
      title: t.title,
      priority: t.priority || "medium",
      durationMinutes: Math.max(15, Math.min(180, t.estimated_minutes || 30)),
      projectId: t.project_id || null,
    });
  }

  for (const c of unscheduledCards) {
    if (c.is_completed || c.due_date) continue;
    const estMins = c.estimated_seconds ? Math.round(c.estimated_seconds / 60) : 60;
    candidates.push({
      itemType: "card",
      itemId: c.id,
      title: c.title,
      priority: c.priority || "medium",
      durationMinutes: Math.max(15, Math.min(180, estMins)),
      projectId: c.project_id || null,
    });
  }

  // Sort by highest priority first, then shorter/tighter duration to pack cleanly
  candidates.sort((a, b) => {
    const pDiff = PRIORITY_WEIGHT[a.priority] - PRIORITY_WEIGHT[b.priority];
    if (pDiff !== 0) return pDiff;
    return b.durationMinutes - a.durationMinutes;
  });

  // 4. Greedy First-Fit placement into free slots
  const mutableSlots = freeSlots.map((s) => ({ ...s }));
  const proposed: ProposedTimeBlock[] = [];

  for (const cand of candidates) {
    if (proposed.length >= maxBlocks) break;

    for (let i = 0; i < mutableSlots.length; i++) {
      const slot = mutableSlots[i];
      const available = slot.endMin - slot.startMin;
      if (available >= cand.durationMinutes) {
        const startMin = slot.startMin;
        const endMin = startMin + cand.durationMinutes;
        proposed.push({
          proposalId: `${cand.itemType}-${cand.itemId}`,
          itemType: cand.itemType,
          itemId: cand.itemId,
          title: cand.title,
          priority: cand.priority,
          start: new Date(dayStartMs + startMin * 60000),
          end: new Date(dayStartMs + endMin * 60000),
          durationMinutes: cand.durationMinutes,
          color: PRIORITY_COLORS[cand.priority] || "#3b82f6",
          projectId: cand.projectId,
        });
        slot.startMin = endMin + breakGapMinutes;
        break;
      }
    }
  }

  return proposed;
}
