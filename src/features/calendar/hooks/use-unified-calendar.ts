"use client";

import { useState, useMemo, useCallback } from "react";
import {
  PersonalTask,
  CalendarEvent,
  KanbanCardWithDetails,
  Project,
  FocusSession,
  RecurrenceRule,
  UnifiedCalendarItem,
} from "@/types/database.types";
import {
  format,
  addMonths,
  subMonths,
  addWeeks,
  subWeeks,
  addDays,
  subDays,
  startOfMonth,
  endOfMonth,
  startOfWeek,
  endOfWeek,
  startOfDay,
  endOfDay,
  parseISO,
} from "date-fns";

/**
 * Generates future virtual occurrence timestamps for a recurring task within [rangeStart, rangeEnd],
 * excluding the anchor date itself so the primary instance remains cleanly editable.
 */
function expandRecurringTaskOccurrences(
  baseStart: Date,
  rule: RecurrenceRule,
  rangeStart: Date,
  rangeEnd: Date,
  maxOccurrences = 60
): Date[] {
  const occurrences: Date[] = [];
  const baseDayMs = startOfDay(baseStart).getTime();
  const minDayMs = startOfDay(rangeStart).getTime();
  const maxDayMs = endOfDay(rangeEnd).getTime();
  if (maxDayMs <= baseDayMs) return occurrences;

  let cursor = new Date(baseStart);
  let steps = 0;

  while (steps < 120 && occurrences.length < maxOccurrences) {
    steps++;
    if (rule === "daily") {
      cursor = addDays(cursor, 1);
    } else if (rule === "weekdays") {
      do {
        cursor = addDays(cursor, 1);
      } while (cursor.getDay() === 0 || cursor.getDay() === 6);
    } else if (rule === "weekly") {
      cursor = addWeeks(cursor, 1);
    } else if (rule === "monthly") {
      cursor = addMonths(cursor, 1);
    } else {
      break;
    }

    const cursorMs = cursor.getTime();
    if (cursorMs > maxDayMs) break;
    if (cursorMs >= minDayMs) {
      occurrences.push(new Date(cursor));
    }
  }

  return occurrences;
}

export type CalendarViewMode = "month" | "week" | "day";

export const CALENDAR_COLOR_PALETTE = [
  { key: "blue", label: "Xanh dương", hex: "#3B82F6" },
  { key: "purple", label: "Tím", hex: "#8B5CF6" },
  { key: "emerald", label: "Xanh ngọc", hex: "#10B981" },
  { key: "amber", label: "Vàng hổ phách", hex: "#F59E0B" },
  { key: "rose", label: "Đỏ hồng", hex: "#F43F5E" },
  { key: "cyan", label: "Xanh lơ", hex: "#06B6D4" },
  { key: "indigo", label: "Chàm", hex: "#6366F1" },
  { key: "slate", label: "Xám đá", hex: "#64748B" },
] as const;

interface UseUnifiedCalendarProps {
  initialEvents: CalendarEvent[];
  initialTasks: PersonalTask[];
  initialCards: KanbanCardWithDetails[];
  initialFocusSessions?: FocusSession[];
  projects: Project[];
}

export function useUnifiedCalendar({
  initialEvents,
  initialTasks,
  initialCards,
  initialFocusSessions = [],
  projects,
}: UseUnifiedCalendarProps) {
  // Calendar Date & View
  const [selectedDate, setSelectedDate] = useState<Date>(new Date());
  const [currentView, setCurrentView] = useState<CalendarViewMode>("month");

  // Layers Active State
  const [showPersonal, setShowPersonal] = useState<boolean>(true);
  const [disabledProjectIds, setDisabledProjectIds] = useState<string[]>([]);
  const [showReminders, setShowReminders] = useState<boolean>(true);
  const [showFocusLogs, setShowFocusLogs] = useState<boolean>(true);

  const enabledProjectIds = useMemo(
    () => projects.map((p) => p.id).filter((id) => !disabledProjectIds.includes(id)),
    [projects, disabledProjectIds]
  );

  // Projects Map by ID for quick O(1) lookups
  const projectMap = useMemo(() => {
    const map = new Map<string, Project>();
    projects.forEach((p) => map.set(p.id, p));
    return map;
  }, [projects]);

  // Layer Toggles
  const togglePersonalLayer = useCallback(() => {
    setShowPersonal((prev) => !prev);
  }, []);

  const toggleProjectLayer = useCallback((projectId: string) => {
    setDisabledProjectIds((prev) =>
      prev.includes(projectId)
        ? prev.filter((id) => id !== projectId)
        : [...prev, projectId]
    );
  }, []);

  const toggleAllProjects = useCallback(
    (enable: boolean) => {
      if (enable) {
        setDisabledProjectIds([]);
      } else {
        setDisabledProjectIds(projects.map((p) => p.id));
      }
    },
    [projects]
  );

  const toggleReminders = useCallback(() => {
    setShowReminders((prev) => !prev);
  }, []);

  const toggleFocusLogs = useCallback(() => {
    setShowFocusLogs((prev) => !prev);
  }, []);

  // Navigation
  const goToToday = useCallback(() => {
    setSelectedDate(new Date());
  }, []);

  const nextPeriod = useCallback(() => {
    setSelectedDate((prev) => {
      if (currentView === "month") return addMonths(prev, 1);
      if (currentView === "week") return addWeeks(prev, 1);
      return addDays(prev, 1);
    });
  }, [currentView]);

  const prevPeriod = useCallback(() => {
    setSelectedDate((prev) => {
      if (currentView === "month") return subMonths(prev, 1);
      if (currentView === "week") return subWeeks(prev, 1);
      return subDays(prev, 1);
    });
  }, [currentView]);

  // Date Range of Current View
  const currentInterval = useMemo(() => {
    if (currentView === "month") {
      const monthStart = startOfMonth(selectedDate);
      const monthEnd = endOfMonth(selectedDate);
      return {
        start: startOfWeek(monthStart, { weekStartsOn: 1 }), // Monday start
        end: endOfWeek(monthEnd, { weekStartsOn: 1 }),
      };
    } else if (currentView === "week") {
      return {
        start: startOfWeek(selectedDate, { weekStartsOn: 1 }),
        end: endOfWeek(selectedDate, { weekStartsOn: 1 }),
      };
    } else {
      return {
        start: startOfDay(selectedDate),
        end: endOfDay(selectedDate),
      };
    }
  }, [currentView, selectedDate]);

  // UNIFIED ITEMS MERGE & LAYER FILTERING
  const unifiedItems = useMemo<UnifiedCalendarItem[]>(() => {
    const items: UnifiedCalendarItem[] = [];
    const timeBlockedTaskIds = new Set<string>();
    const timeBlockedCardIds = new Set<string>();

    const taskMap = new Map<string, PersonalTask>();
    initialTasks.forEach((t) => taskMap.set(t.id, t));

    const cardMap = new Map<string, KanbanCardWithDetails>();
    initialCards.forEach((c) => cardMap.set(c.id, c));

    // 1. Calendar Events (Free-form events & time-blocks)
    initialEvents.forEach((ev) => {
      const isPersonal = !ev.project_id;
      if (isPersonal && !showPersonal) return;
      if (!isPersonal && !enabledProjectIds.includes(ev.project_id!)) return;

      // Only suppress standalone task/card duplicates when the time-block event is actually visible
      if (ev.task_id) timeBlockedTaskIds.add(ev.task_id);
      if (ev.card_id) timeBlockedCardIds.add(ev.card_id);

      const proj = ev.project_id ? projectMap.get(ev.project_id) : undefined;
      const linkedTask = ev.task_id ? taskMap.get(ev.task_id) : undefined;
      const linkedCard = ev.card_id ? cardMap.get(ev.card_id) : undefined;
      const derivedCompleted = linkedTask
        ? linkedTask.status === "done"
        : linkedCard
          ? Boolean(linkedCard.is_completed)
          : false;

      items.push({
        id: `event-${ev.id}`,
        type: "event",
        title: ev.title,
        description: ev.description || "",
        start: ev.start_time,
        end: ev.end_time,
        isAllDay: ev.is_all_day,
        color: ev.color || proj?.color || "#3B82F6",
        projectId: ev.project_id,
        projectName: proj?.name,
        projectColor: proj?.color,
        cardId: ev.card_id,
        taskId: ev.task_id,
        isCompleted: derivedCompleted,
        rawEvent: ev,
      });
    });

    // 2. Standalone Personal Tasks (with due_date — controlled by "Nhắc nhở & Hạn chót" layer)
    initialTasks.forEach((task) => {
      if (!showReminders) return;
      if (!task.due_date || timeBlockedTaskIds.has(task.id)) return;

      const isPersonal = !task.project_id;
      if (isPersonal && !showPersonal) return;
      if (!isPersonal && !enabledProjectIds.includes(task.project_id!)) return;

      const parsedStart = parseISO(task.due_date);
      if (isNaN(parsedStart.getTime())) return;

      const proj = task.project_id ? projectMap.get(task.project_id) : undefined;
      const startDate = parsedStart.toISOString();
      const endDate = new Date(
        parsedStart.getTime() + (task.estimated_minutes || 30) * 60000
      ).toISOString();

      items.push({
        id: `task-${task.id}`,
        type: "task",
        title: task.title,
        description: task.description || "",
        start: startDate,
        end: endDate,
        isAllDay: false,
        color: (task as any).color || proj?.color || "#10B981",
        priority: task.priority,
        status: task.status,
        projectId: task.project_id,
        projectName: proj?.name,
        projectColor: proj?.color,
        taskId: task.id,
        isCompleted: task.status === "done",
        isRecurring: task.is_recurring,
        recurrenceRule: task.recurrence_rule,
        rawTask: task,
      });

      // Project future virtual occurrences in the visible window
      if (task.is_recurring && task.recurrence_rule && task.status !== "done") {
        const futureDates = expandRecurringTaskOccurrences(
          parsedStart,
          task.recurrence_rule,
          currentInterval.start,
          currentInterval.end
        );
        for (const occDate of futureDates) {
          const occStartIso = occDate.toISOString();
          const occEndIso = new Date(
            occDate.getTime() + (task.estimated_minutes || 30) * 60000
          ).toISOString();
          items.push({
            id: `task-${task.id}-rec-${format(occDate, "yyyy-MM-dd")}`,
            type: "task",
            title: task.title,
            description: task.description || "",
            start: occStartIso,
            end: occEndIso,
            isAllDay: false,
            color: (task as any).color || proj?.color || "#10B981",
            priority: task.priority,
            status: task.status,
            projectId: task.project_id,
            projectName: proj?.name,
            projectColor: proj?.color,
            taskId: task.id,
            isCompleted: false,
            isRecurring: true,
            recurrenceRule: task.recurrence_rule,
            rawTask: task,
          });
        }
      }
    });

    // Also project recurring tasks that were time-blocked on their base date
    if (showReminders && timeBlockedTaskIds.size > 0) {
      initialTasks.forEach((task) => {
        if (!timeBlockedTaskIds.has(task.id)) return;
        if (!task.is_recurring || !task.recurrence_rule || !task.due_date || task.status === "done") return;
        const isPersonal = !task.project_id;
        if (isPersonal && !showPersonal) return;
        if (!isPersonal && !enabledProjectIds.includes(task.project_id!)) return;

        const parsedStart = parseISO(task.due_date);
        if (isNaN(parsedStart.getTime())) return;
        const proj = task.project_id ? projectMap.get(task.project_id) : undefined;
        const futureDates = expandRecurringTaskOccurrences(
          parsedStart,
          task.recurrence_rule,
          currentInterval.start,
          currentInterval.end
        );
        for (const occDate of futureDates) {
          items.push({
            id: `task-${task.id}-rec-${format(occDate, "yyyy-MM-dd")}`,
            type: "task",
            title: task.title,
            description: task.description || "",
            start: occDate.toISOString(),
            end: new Date(occDate.getTime() + (task.estimated_minutes || 30) * 60000).toISOString(),
            isAllDay: false,
            color: (task as any).color || proj?.color || "#10B981",
            priority: task.priority,
            status: task.status,
            projectId: task.project_id,
            projectName: proj?.name,
            projectColor: proj?.color,
            taskId: task.id,
            isCompleted: false,
            isRecurring: true,
            recurrenceRule: task.recurrence_rule,
            rawTask: task,
          });
        }
      });
    }

    // 3. 4gaBoards Project Cards (with due_date — controlled by "Nhắc nhở & Hạn chót" layer)
    initialCards.forEach((card) => {
      if (!showReminders) return;
      if (!card.due_date || timeBlockedCardIds.has(card.id)) return;
      if (!enabledProjectIds.includes(card.project_id)) return;

      const parsedStart = parseISO(card.due_date);
      if (isNaN(parsedStart.getTime())) return;

      const proj = projectMap.get(card.project_id);
      const startDate = parsedStart.toISOString();
      const durationSec = card.estimated_seconds || 3600;
      const endDate = new Date(
        parsedStart.getTime() + durationSec * 1000
      ).toISOString();

      items.push({
        id: `card-${card.id}`,
        type: "card",
        title: card.title,
        description: card.description || "",
        start: startDate,
        end: endDate,
        isAllDay: false,
        color: (card as any).color || proj?.color || "#F59E0B",
        priority: card.priority,
        projectId: card.project_id,
        projectName: proj?.name || "Dự án",
        projectColor: proj?.color || "#f59e0b",
        cardId: card.id,
        isCompleted: card.is_completed,
        rawCard: card,
      });
    });

    // 4. Focus Studio Sessions (Completed Pomodoro / Deep Work / Stopwatch logs)
    if (showFocusLogs && initialFocusSessions.length > 0) {
      initialFocusSessions.forEach((session) => {
        if (session.status !== "completed") return;
        if (
          session.mode !== "pomodoro" &&
          session.mode !== "deep_work" &&
          session.mode !== "stopwatch"
        ) {
          return;
        }
        const isPersonal = !session.project_id;
        if (isPersonal && !showPersonal) return;
        if (!isPersonal && !enabledProjectIds.includes(session.project_id!)) return;

        const parsedStart = parseISO(session.started_at);
        if (isNaN(parsedStart.getTime())) return;

        const minDurationMs = Math.max(15 * 60, session.actual_seconds || 0) * 1000;
        const parsedEnd = session.ended_at ? parseISO(session.ended_at) : null;
        const endIso =
          parsedEnd &&
          !isNaN(parsedEnd.getTime()) &&
          parsedEnd.getTime() - parsedStart.getTime() >= 60000
            ? parsedEnd.toISOString()
            : new Date(parsedStart.getTime() + minDurationMs).toISOString();

        const proj = session.project_id ? projectMap.get(session.project_id) : undefined;
        const linkedCard = session.card_id ? cardMap.get(session.card_id) : undefined;
        const linkedTask = session.task_id ? taskMap.get(session.task_id) : undefined;
        const minutes = Math.max(1, Math.round((session.actual_seconds || 0) / 60));
        const targetLabel = linkedCard?.title || linkedTask?.title || proj?.name;

        items.push({
          id: `focus-${session.id}`,
          type: "event",
          title: targetLabel ? `🍅 ${targetLabel} (${minutes}p)` : `🍅 Tập trung (${minutes}p)`,
          description: session.notes || "Phiên tập trung Pomodoro đã hoàn thành",
          start: parsedStart.toISOString(),
          end: endIso,
          isAllDay: false,
          color: "#EC4899",
          projectId: session.project_id,
          projectName: proj?.name,
          projectColor: proj?.color,
          cardId: session.card_id,
          taskId: session.task_id,
          isCompleted: true,
        });
      });
    }

    return items;
  }, [
    initialEvents,
    initialTasks,
    initialCards,
    initialFocusSessions,
    currentInterval.start,
    currentInterval.end,
    showPersonal,
    showReminders,
    showFocusLogs,
    enabledProjectIds,
    projectMap,
  ]);

  return {
    selectedDate,
    setSelectedDate,
    currentView,
    setCurrentView,
    showPersonal,
    enabledProjectIds,
    showReminders,
    showFocusLogs,
    togglePersonalLayer,
    toggleProjectLayer,
    toggleAllProjects,
    toggleReminders,
    toggleFocusLogs,
    goToToday,
    nextPeriod,
    prevPeriod,
    currentInterval,
    unifiedItems,
    projectMap,
  };
}

