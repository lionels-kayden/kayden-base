"use client";

import React, { useMemo, useState, useRef, useEffect, useCallback } from "react";
import { useDroppable } from "@dnd-kit/core";
import {
  format,
  startOfWeek,
  startOfDay,
  endOfDay,
  addDays,
  addMinutes,
  isToday,
  parseISO,
  differenceInMinutes,
  differenceInCalendarDays,
  getHours,
  getMinutes,
} from "date-fns";
import { vi } from "date-fns/locale";
import { UnifiedCalendarItem } from "@/types/database.types";
import { cn } from "@/lib/utils";
import { Badge } from "@/components/ui/badge";
import { Cloud, RotateCw } from "lucide-react";

const ROW_HEIGHT = 64; // 64px per hour (h-16) => 64/60 px per minute
const MIN_DURATION_MINUTES = 5;
const SNAP_MINUTES = 15;
const START_HOUR_BOUND = 6;
const END_HOUR_BOUND = 24;
const MAX_MINUTE_OF_DAY = END_HOUR_BOUND * 60 - 1; // 23:59
const SHORT_WEEKDAYS_VI = ["CN", "T2", "T3", "T4", "T5", "T6", "T7"] as const;

interface GridPositionedEvent {
  item: UnifiedCalendarItem;
  startDate: Date;
  endDate: Date;
  displayStartMins: number; // relative to midnight, clamped to [360, 1439]
  displayEndMins: number;   // relative to midnight, clamped to [365, 1440]
  isBeingManipulated: boolean;
  colIndex: number;
  colCount: number;
}

function parseItemDate(value: string | Date): Date {
  return typeof value === "string" ? parseISO(value) : new Date(value);
}

/**
 * Computes side-by-side column assignments for overlapping time-grid events
 * within a single day column so concurrent blocks never fully occlude each other.
 */
function layoutOverlappingDayEvents(
  entries: Omit<GridPositionedEvent, "colIndex" | "colCount">[]
): GridPositionedEvent[] {
  if (entries.length === 0) return [];

  const sorted = [...entries].sort((a, b) => {
    if (a.displayStartMins !== b.displayStartMins) {
      return a.displayStartMins - b.displayStartMins;
    }
    return b.displayEndMins - a.displayEndMins;
  });

  const result: GridPositionedEvent[] = [];
  let cluster: Omit<GridPositionedEvent, "colIndex" | "colCount">[] = [];
  let clusterMaxEnd = -1;

  const flushCluster = () => {
    if (cluster.length === 0) return;
    const colEndTimes: number[] = [];
    const placed: Array<{
      entry: Omit<GridPositionedEvent, "colIndex" | "colCount">;
      colIndex: number;
    }> = [];

    for (const entry of cluster) {
      let assignedCol = -1;
      for (let c = 0; c < colEndTimes.length; c++) {
        if (colEndTimes[c] <= entry.displayStartMins) {
          assignedCol = c;
          colEndTimes[c] = entry.displayEndMins;
          break;
        }
      }
      if (assignedCol === -1) {
        assignedCol = colEndTimes.length;
        colEndTimes.push(entry.displayEndMins);
      }
      placed.push({ entry, colIndex: assignedCol });
    }

    const colCount = Math.max(1, colEndTimes.length);
    for (const p of placed) {
      result.push({
        ...p.entry,
        colIndex: p.colIndex,
        colCount,
      });
    }
    cluster = [];
    clusterMaxEnd = -1;
  };

  for (const entry of sorted) {
    if (cluster.length > 0 && entry.displayStartMins >= clusterMaxEnd) {
      flushCluster();
    }
    cluster.push(entry);
    clusterMaxEnd = Math.max(clusterMaxEnd, entry.displayEndMins);
  }
  flushCluster();

  return result;
}

interface TimeBlockingDayWeekViewProps {
  selectedDate: Date;
  viewMode: "day" | "week";
  items: UnifiedCalendarItem[];
  onItemClick: (item: UnifiedCalendarItem) => void;
  onSlotClick: (date: Date, hour: number, minute: number) => void;
  onRangeSelect?: (start: Date, end: Date) => void;
  onEventTimeUpdated?: (
    item: UnifiedCalendarItem,
    newStart: Date,
    newEnd: Date
  ) => void;
  onUpdateItemColor?: (item: UnifiedCalendarItem, newColor: string) => void;
}

interface DraftRangeSelection {
  dayIndex: number;
  startY: number;
  anchorMins: number;
  currentMins: number;
  hasDragged: boolean;
}

interface ActivePointerInteraction {
  item: UnifiedCalendarItem;
  mode: "move" | "resize-top" | "resize-bottom";
  startX: number;
  startY: number;
  initialStartDate: Date;
  initialEndDate: Date;
  initialDayIndex: number;
  currentStartDate: Date;
  currentEndDate: Date;
  currentDayIndex: number;
  hasMoved: boolean;
}

// Droppable 30-minute time slot cell
function DroppableTimeSlot({
  slotId,
  date,
  hour,
  minute,
  onClick,
}: {
  slotId: string;
  date: Date;
  hour: number;
  minute: number;
  isTodaySlot: boolean;
  onClick: () => void;
}) {
  const { setNodeRef, isOver } = useDroppable({
    id: slotId,
    data: {
      date,
      hour,
      minute,
    },
  });

  const timeLabel = `${hour.toString().padStart(2, "0")}:${minute.toString().padStart(2, "0")}`;

  return (
    <div
      ref={setNodeRef}
      onClick={onClick}
      className={cn(
        "group/slot flex-1 relative cursor-pointer",
        minute === 0 && "border-b border-dashed border-slate-100 dark:border-slate-800/50",
        isOver
          ? "bg-primary/20 ring-2 ring-primary ring-inset z-20"
          : "hover:bg-primary/[0.06]"
      )}
    >
      <span className="opacity-0 group-hover/slot:opacity-100 pointer-events-none flex items-center justify-center inset-0 absolute text-[11px] font-medium text-primary/80 select-none">
        + {timeLabel}
      </span>
    </div>
  );
}

export function TimeBlockingDayWeekView({
  selectedDate,
  viewMode,
  items,
  onItemClick,
  onSlotClick,
  onRangeSelect,
  onEventTimeUpdated,
}: TimeBlockingDayWeekViewProps) {
  const columnsContainerRef = useRef<HTMLDivElement | null>(null);
  const [activeInteraction, setActiveInteraction] =
    useState<ActivePointerInteraction | null>(null);
  const activeInteractionRef = useRef<ActivePointerInteraction | null>(null);
  const [draftRange, setDraftRange] = useState<DraftRangeSelection | null>(null);
  const draftRangeRef = useRef<DraftRangeSelection | null>(null);
  const suppressNextSlotClickRef = useRef(false);

  // Client-only mount flag + live current time state (prevents SSR hydration mismatch)
  const [mounted, setMounted] = useState(false);
  const [now, setNow] = useState<Date | null>(null);
  useEffect(() => {
    setMounted(true);
    setNow(new Date());
    const timer = setInterval(() => {
      setNow(new Date());
    }, 60_000);
    return () => clearInterval(timer);
  }, []);

  // Compute displayed columns (1 Day or 7 Days)
  const days = useMemo(() => {
    if (viewMode === "day") {
      return [selectedDate];
    }
    const start = startOfWeek(selectedDate, { weekStartsOn: 1 });
    return Array.from({ length: 7 }, (_, i) => addDays(start, i));
  }, [selectedDate, viewMode]);

  const daysRef = useRef(days);
  daysRef.current = days;
  const onItemClickRef = useRef(onItemClick);
  onItemClickRef.current = onItemClick;
  const onSlotClickRef = useRef(onSlotClick);
  onSlotClickRef.current = onSlotClick;
  const onRangeSelectRef = useRef(onRangeSelect);
  onRangeSelectRef.current = onRangeSelect;
  const onEventTimeUpdatedRef = useRef(onEventTimeUpdated);
  onEventTimeUpdatedRef.current = onEventTimeUpdated;

  // Hours range: 06:00 to 23:00 (18 hours)
  const hours = Array.from({ length: 18 }, (_, i) => i + START_HOUR_BOUND);

  // Current time hour & minute for live indicator inside matching hour cell
  const currentHour = now ? getHours(now) : -1;
  const currentMinute = now ? getMinutes(now) : 0;
  const currentMinutePercent = (currentMinute / 60) * 100;

  // Start Pointer Interaction (Move or Top/Bottom Edge Resize)
  const handleStartPointerInteraction = useCallback(
    (
      e: React.PointerEvent,
      item: UnifiedCalendarItem,
      mode: "move" | "resize-top" | "resize-bottom",
      dayIndex: number
    ) => {
      if (e.button !== 0) return;
      e.stopPropagation();
      e.preventDefault();

      const startDate = parseItemDate(item.start);
      const endDate = parseItemDate(item.end);
      const validEnd =
        !isNaN(endDate.getTime()) && endDate > startDate
          ? endDate
          : addMinutes(startDate, 30);

      const nextState: ActivePointerInteraction = {
        item,
        mode,
        startX: e.clientX,
        startY: e.clientY,
        initialStartDate: startDate,
        initialEndDate: validEnd,
        initialDayIndex: dayIndex,
        currentStartDate: startDate,
        currentEndDate: validEnd,
        currentDayIndex: dayIndex,
        hasMoved: false,
      };
      activeInteractionRef.current = nextState;
      setActiveInteraction(nextState);
    },
    []
  );

  const isInteracting = Boolean(activeInteraction);

  // Global Pointer Move, Up & Cancel Listeners for active drag/resize
  useEffect(() => {
    if (!isInteracting) return;

    const handlePointerMove = (e: PointerEvent) => {
      const prev = activeInteractionRef.current;
      if (!prev) return;

      const dx = e.clientX - prev.startX;
      const dy = e.clientY - prev.startY;
      const dist = Math.hypot(dx, dy);
      const hasMoved = prev.hasMoved || dist > 4;

      if (!hasMoved) return;

      // Snap to 15-minute increments by default (hold Shift for 1-minute fine control)
      const rawDeltaMinutes = (dy / ROW_HEIGHT) * 60;
      const snapStep = e.shiftKey ? 1 : SNAP_MINUTES;
      const minStepDur = e.shiftKey ? MIN_DURATION_MINUTES : SNAP_MINUTES;
      const deltaMinutes = Math.round(rawDeltaMinutes);

      const initStartMins =
        getHours(prev.initialStartDate) * 60 + getMinutes(prev.initialStartDate);
      // Compute true duration via differenceInMinutes so midnight-crossing blocks never collapse
      const durationMins = Math.max(
        MIN_DURATION_MINUTES,
        differenceInMinutes(prev.initialEndDate, prev.initialStartDate) || 30
      );
      const effectiveInitEndMins = Math.min(
        MAX_MINUTE_OF_DAY,
        initStartMins + durationMins
      );

      let nextState: ActivePointerInteraction = prev;
      const currentDays = daysRef.current;

      const isMultiDayOrOvernight =
        startOfDay(prev.initialEndDate).getTime() >
        startOfDay(prev.initialStartDate).getTime();

      if (prev.mode === "move") {
        let nextDayIndex = prev.initialDayIndex;
        if (columnsContainerRef.current && currentDays.length > 1) {
          const rect = columnsContainerRef.current.getBoundingClientRect();
          const relX = e.clientX - rect.left;
          const colIdx = Math.floor((relX / rect.width) * currentDays.length);
          nextDayIndex = Math.max(0, Math.min(currentDays.length - 1, colIdx));
        }

        const targetDayBase = currentDays[nextDayIndex] || prev.initialStartDate;
        const minStartMins = START_HOUR_BOUND * 60;
        const maxStartMins = isMultiDayOrOvernight
          ? MAX_MINUTE_OF_DAY - MIN_DURATION_MINUTES
          : Math.max(
              minStartMins,
              MAX_MINUTE_OF_DAY - Math.min(durationMins, MAX_MINUTE_OF_DAY - minStartMins)
            );
        const rawTargetStart = initStartMins + rawDeltaMinutes;
        const snappedStart =
          snapStep === 1
            ? Math.round(rawTargetStart)
            : Math.round(rawTargetStart / snapStep) * snapStep;
        const clampedStartMins = Math.max(
          minStartMins,
          Math.min(maxStartMins, snappedStart)
        );

        const nextStart = new Date(targetDayBase);
        nextStart.setHours(
          Math.floor(clampedStartMins / 60),
          clampedStartMins % 60,
          0,
          0
        );

        // Preserve exact duration across midnight / multi-day boundaries instead of clamping end to 23:59
        const nextEnd = addMinutes(nextStart, durationMins);

        nextState = {
          ...prev,
          currentDayIndex: nextDayIndex,
          currentStartDate: nextStart,
          currentEndDate: nextEnd,
          hasMoved: true,
        };
      } else if (prev.mode === "resize-top") {
        const minStartMins = START_HOUR_BOUND * 60;
        const maxStartMins = isMultiDayOrOvernight
          ? MAX_MINUTE_OF_DAY
          : Math.max(minStartMins, effectiveInitEndMins - minStepDur);
        const rawTargetStart = initStartMins + rawDeltaMinutes;
        const snappedStart =
          snapStep === 1
            ? Math.round(rawTargetStart)
            : Math.round(rawTargetStart / snapStep) * snapStep;
        const clampedStartMins = Math.max(
          minStartMins,
          Math.min(maxStartMins, snappedStart)
        );

        const nextStart = new Date(prev.initialStartDate);
        nextStart.setHours(
          Math.floor(clampedStartMins / 60),
          clampedStartMins % 60,
          0,
          0
        );
        const maxValidStart = addMinutes(prev.initialEndDate, -minStepDur);
        const finalStart = nextStart > maxValidStart ? maxValidStart : nextStart;

        nextState = {
          ...prev,
          currentStartDate: finalStart,
          hasMoved: true,
        };
      } else {
        if (isMultiDayOrOvernight) {
          const endBaseMins =
            getHours(prev.initialEndDate) * 60 + getMinutes(prev.initialEndDate);
          const rawTargetEnd = endBaseMins + (snapStep === 1 ? deltaMinutes : rawDeltaMinutes);
          const snappedEnd =
            snapStep === 1
              ? Math.round(rawTargetEnd)
              : Math.round(rawTargetEnd / snapStep) * snapStep;
          const clampedEndMins = Math.max(
            0,
            Math.min(MAX_MINUTE_OF_DAY, snappedEnd)
          );
          const nextEnd = new Date(prev.initialEndDate);
          nextEnd.setHours(
            Math.floor(clampedEndMins / 60),
            clampedEndMins % 60,
            0,
            0
          );
          const minValidEnd = addMinutes(prev.initialStartDate, minStepDur);
          const finalEnd = nextEnd < minValidEnd ? minValidEnd : nextEnd;

          nextState = {
            ...prev,
            currentEndDate: finalEnd,
            hasMoved: true,
          };
        } else {
          const minEndMins = Math.min(
            MAX_MINUTE_OF_DAY,
            initStartMins + minStepDur
          );
          const rawTargetEnd = effectiveInitEndMins + rawDeltaMinutes;
          const snappedEnd =
            snapStep === 1
              ? Math.round(rawTargetEnd)
              : Math.round(rawTargetEnd / snapStep) * snapStep;
          const clampedEndMins = Math.max(
            minEndMins,
            Math.min(MAX_MINUTE_OF_DAY, snappedEnd)
          );

          const nextEnd = new Date(prev.initialEndDate);
          nextEnd.setHours(
            Math.floor(clampedEndMins / 60),
            clampedEndMins % 60,
            0,
            0
          );

          nextState = {
            ...prev,
            currentEndDate: nextEnd,
            hasMoved: true,
          };
        }
      }

      activeInteractionRef.current = nextState;
      setActiveInteraction(nextState);
    };

    const handlePointerUp = () => {
      const finished = activeInteractionRef.current;
      activeInteractionRef.current = null;
      setActiveInteraction(null);
      if (!finished) return;

      if (!finished.hasMoved) {
        onItemClickRef.current(finished.item);
      } else {
        onEventTimeUpdatedRef.current?.(
          finished.item,
          finished.currentStartDate,
          finished.currentEndDate
        );
      }
    };

    const handlePointerCancel = () => {
      activeInteractionRef.current = null;
      setActiveInteraction(null);
    };

    window.addEventListener("pointermove", handlePointerMove);
    window.addEventListener("pointerup", handlePointerUp);
    window.addEventListener("pointercancel", handlePointerCancel);
    return () => {
      window.removeEventListener("pointermove", handlePointerMove);
      window.removeEventListener("pointerup", handlePointerUp);
      window.removeEventListener("pointercancel", handlePointerCancel);
    };
  }, [isInteracting]);

  // Drag-to-Create Range Selection on empty column time slots (15-min snap)
  const isDraftingRange = Boolean(draftRange);
  useEffect(() => {
    if (!isDraftingRange) return;

    const getSnappedMinsFromClientY = (clientY: number) => {
      if (!columnsContainerRef.current) return START_HOUR_BOUND * 60;
      const rect = columnsContainerRef.current.getBoundingClientRect();
      const relY = Math.max(0, Math.min(rect.height, clientY - rect.top));
      const rawMins = START_HOUR_BOUND * 60 + (relY / ROW_HEIGHT) * 60;
      const snapped = Math.round(rawMins / SNAP_MINUTES) * SNAP_MINUTES;
      return Math.max(START_HOUR_BOUND * 60, Math.min(END_HOUR_BOUND * 60, snapped));
    };

    const handleMove = (e: PointerEvent) => {
      const prev = draftRangeRef.current;
      if (!prev) return;
      const hasDragged = prev.hasDragged || Math.abs(e.clientY - prev.startY) >= 10;
      if (!hasDragged) return;
      const nextCurrent = getSnappedMinsFromClientY(e.clientY);
      const nextState: DraftRangeSelection = {
        ...prev,
        currentMins: nextCurrent,
        hasDragged: true,
      };
      draftRangeRef.current = nextState;
      setDraftRange(nextState);
    };

    const handleUp = () => {
      const finished = draftRangeRef.current;
      draftRangeRef.current = null;
      setDraftRange(null);
      if (!finished || !finished.hasDragged) return;

      suppressNextSlotClickRef.current = true;
      setTimeout(() => {
        suppressNextSlotClickRef.current = false;
      }, 120);

      const day = daysRef.current[finished.dayIndex];
      if (!day) return;
      const startMins = Math.min(finished.anchorMins, finished.currentMins);
      const rawEndMins = Math.max(finished.anchorMins, finished.currentMins);
      const endMins = Math.min(MAX_MINUTE_OF_DAY, Math.max(startMins + 30, rawEndMins));

      const startD = new Date(day);
      startD.setHours(Math.floor(startMins / 60), startMins % 60, 0, 0);
      const endD = new Date(day);
      endD.setHours(Math.floor(endMins / 60), endMins % 60, 0, 0);

      if (onRangeSelectRef.current) {
        onRangeSelectRef.current(startD, endD);
      } else {
        onSlotClickRef.current(day, Math.floor(startMins / 60), startMins % 60);
      }
    };

    const handleCancel = () => {
      draftRangeRef.current = null;
      setDraftRange(null);
    };

    window.addEventListener("pointermove", handleMove);
    window.addEventListener("pointerup", handleUp);
    window.addEventListener("pointercancel", handleCancel);
    return () => {
      window.removeEventListener("pointermove", handleMove);
      window.removeEventListener("pointerup", handleUp);
      window.removeEventListener("pointercancel", handleCancel);
    };
  }, [isDraftingRange]);

  // Partition items per column into (a) All-Day / Early-Morning (<06:00) strip & (b) Timed Grid (06:00-23:59)
  const columnBuckets = useMemo(() => {
    return days.map((day, dayIndex) => {
      const dayStart = startOfDay(day);
      const dayEnd = endOfDay(day);
      const gridWindowStart = new Date(day);
      gridWindowStart.setHours(START_HOUR_BOUND, 0, 0, 0);
      const gridWindowEnd = new Date(day);
      gridWindowEnd.setHours(23, 59, 59, 999);

      const allDayOrEarly: UnifiedCalendarItem[] = [];
      const timedRaw: Omit<GridPositionedEvent, "colIndex" | "colCount">[] = [];

      for (const item of items) {
        try {
          const isBeingManipulated =
            activeInteraction?.item.id === item.id && activeInteraction.hasMoved;

          if (isBeingManipulated && activeInteraction) {
            if (activeInteraction.currentDayIndex !== dayIndex) continue;
            const s = activeInteraction.currentStartDate;
            const e = activeInteraction.currentEndDate;
            const displayStartMins = Math.max(
              START_HOUR_BOUND * 60,
              getHours(s) * 60 + getMinutes(s)
            );
            const rawEndMins =
              differenceInMinutes(e, startOfDay(s)) > 0
                ? differenceInMinutes(e, startOfDay(s))
                : displayStartMins + 30;
            const displayEndMins = Math.min(
              END_HOUR_BOUND * 60,
              Math.max(displayStartMins + MIN_DURATION_MINUTES, rawEndMins)
            );
            timedRaw.push({
              item,
              startDate: s,
              endDate: e,
              displayStartMins,
              displayEndMins,
              isBeingManipulated: true,
            });
            continue;
          }

          const itemStart = parseItemDate(item.start);
          if (isNaN(itemStart.getTime())) continue;
          const rawEnd = parseItemDate(item.end);
          const itemEnd =
            !isNaN(rawEnd.getTime()) && rawEnd >= itemStart
              ? rawEnd
              : addMinutes(itemStart, 30);

          // Overlap test with this day (supports multi-day events)
          if (itemStart > dayEnd || itemEnd < dayStart) continue;

          if (item.isAllDay) {
            allDayOrEarly.push(item);
            continue;
          }

          // If event ends strictly at or before 06:00 on this day, show in top strip so it is never lost
          if (itemEnd <= gridWindowStart) {
            allDayOrEarly.push(item);
            continue;
          }

          const clampedStart =
            itemStart < gridWindowStart ? gridWindowStart : itemStart;
          const clampedEnd = itemEnd > gridWindowEnd ? gridWindowEnd : itemEnd;

          const displayStartMins =
            getHours(clampedStart) * 60 + getMinutes(clampedStart);
          const clampedDuration = Math.max(
            MIN_DURATION_MINUTES,
            differenceInMinutes(clampedEnd, clampedStart) || 30
          );
          const displayEndMins = Math.min(
            END_HOUR_BOUND * 60,
            displayStartMins + clampedDuration
          );

          timedRaw.push({
            item,
            startDate: itemStart,
            endDate: itemEnd,
            displayStartMins,
            displayEndMins,
            isBeingManipulated: false,
          });
        } catch {
          // ignore malformed event dates
        }
      }

      return {
        allDayOrEarly,
        timedEvents: layoutOverlappingDayEvents(timedRaw),
      };
    });
  }, [days, items, activeInteraction]);

  const hasAnyAllDayOrEarly = columnBuckets.some((b) => b.allDayOrEarly.length > 0);

  return (
    <div className="h-full rounded-xl border bg-card/60 shadow-xs overflow-auto select-none relative">
      <div
        className={cn(
          "flex flex-col min-h-full",
          viewMode === "week" ? "min-w-[640px]" : "min-w-full"
        )}
      >
        {/* Sticky Header + Optional All-Day Banner inside the same scroll container so columns never misalign */}
        <div className="sticky top-0 z-30 bg-card/95 backdrop-blur-xs shrink-0">
          {/* Columns Header (Days) */}
          <div className="flex border-b bg-muted/40">
            {/* Time label spacer */}
            <div className="w-14 sm:w-16 shrink-0 border-r py-2.5 text-center text-[11px] font-bold text-muted-foreground">
              Giờ
            </div>

            {/* Days Header Row */}
            <div className="flex-1 grid grid-flow-col auto-cols-fr divide-x">
              {days.map((day) => {
                const isTodayDay = mounted && isToday(day);
                return (
                  <div
                    key={format(day, "yyyy-MM-dd")}
                    className={cn(
                      "py-2 text-center transition-colors",
                      isTodayDay && "bg-primary/5 font-bold"
                    )}
                  >
                    <div className="text-[11px] font-semibold text-muted-foreground uppercase">
                      <span className="sm:hidden">{SHORT_WEEKDAYS_VI[day.getDay()]}</span>
                      <span className="hidden sm:inline">
                        {format(day, "EEEE", { locale: vi })}
                      </span>
                    </div>
                    <div
                      className={cn(
                        "text-sm font-bold mt-0.5",
                        isTodayDay ? "text-primary font-extrabold" : "text-foreground"
                      )}
                    >
                      {format(day, "dd/MM")}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* All-Day & Early Morning (00:00 - 05:59) Banner Row */}
          {hasAnyAllDayOrEarly && (
            <div className="flex border-b bg-muted/20">
              <div className="w-14 sm:w-16 shrink-0 border-r py-1.5 text-center text-[10px] font-semibold text-muted-foreground flex items-center justify-center">
                Cả ngày
              </div>
              <div className="flex-1 grid grid-flow-col auto-cols-fr divide-x">
                {days.map((day, dayIndex) => {
                  const stripItems = columnBuckets[dayIndex]?.allDayOrEarly || [];
                  return (
                    <div
                      key={`strip-${format(day, "yyyy-MM-dd")}`}
                      className="p-1 space-y-1 min-h-[28px]"
                    >
                      {stripItems.map((item) => {
                        const itemColor = item.color || "#3B82F6";
                        const startObj = parseItemDate(item.start);
                        const timeLabel =
                          item.isAllDay || isNaN(startObj.getTime())
                            ? "Cả ngày"
                            : format(startObj, "HH:mm");
                        return (
                          <button
                            key={item.id}
                            type="button"
                            onClick={() => onItemClick(item)}
                            style={{
                              backgroundColor: `${itemColor}22`,
                              borderLeftColor: itemColor,
                            }}
                            className={cn(
                              "w-full text-left flex items-center gap-1 px-1.5 py-0.5 rounded border-l-4 text-[10px] font-semibold truncate hover:shadow-xs transition-all",
                              item.isCompleted && "line-through opacity-60"
                            )}
                            title={`${timeLabel}: ${item.title}`}
                          >
                            <span className="font-mono text-[9px] text-muted-foreground shrink-0">
                              {timeLabel}
                            </span>
                            <span className="truncate text-foreground">{item.title}</span>
                          </button>
                        );
                      })}
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>

        {/* Time Grid */}
        <div className="flex-1 flex relative">
          {/* Left Hours Scale (06:00 - 23:00) */}
          <div className="w-14 sm:w-16 shrink-0 border-r bg-muted/10 select-none">
            {hours.map((hour) => (
              <div
                key={hour}
                className={cn(
                  "h-16 relative flex items-start justify-end pr-2 pt-1",
                  hour !== START_HOUR_BOUND && "border-t border-slate-100 dark:border-slate-800"
                )}
              >
                <span className="text-[11px] font-mono font-medium text-muted-foreground leading-none">
                  {hour.toString().padStart(2, "0")}:00
                </span>
              </div>
            ))}
          </div>

          {/* Columns Time Slots */}
          <div
            ref={columnsContainerRef}
            className="flex-1 grid grid-flow-col auto-cols-fr divide-x relative"
          >
            {days.map((day, dayIndex) => {
              const isTodayDay = mounted && isToday(day);
              const columnTimedEvents = columnBuckets[dayIndex]?.timedEvents || [];

              return (
                <div
                  key={format(day, "yyyy-MM-dd")}
                  onPointerDown={(e) => {
                    if (e.button !== 0 || !columnsContainerRef.current) return;
                    const rect = columnsContainerRef.current.getBoundingClientRect();
                    const relY = Math.max(0, Math.min(rect.height, e.clientY - rect.top));
                    const rawMins = START_HOUR_BOUND * 60 + (relY / ROW_HEIGHT) * 60;
                    const snapped = Math.max(
                      START_HOUR_BOUND * 60,
                      Math.min(MAX_MINUTE_OF_DAY - 15, Math.floor(rawMins / SNAP_MINUTES) * SNAP_MINUTES)
                    );
                    const nextDraft: DraftRangeSelection = {
                      dayIndex,
                      startY: e.clientY,
                      anchorMins: snapped,
                      currentMins: snapped + 30,
                      hasDragged: false,
                    };
                    draftRangeRef.current = nextDraft;
                    setDraftRange(nextDraft);
                  }}
                  className="relative flex flex-col"
                >
                  {/* Drag-to-create Preview Selection */}
                  {draftRange?.hasDragged && draftRange.dayIndex === dayIndex && (() => {
                    const selStart = Math.min(draftRange.anchorMins, draftRange.currentMins);
                    const selEnd = Math.min(
                      MAX_MINUTE_OF_DAY,
                      Math.max(selStart + 30, Math.max(draftRange.anchorMins, draftRange.currentMins))
                    );
                    const topPx = ((selStart - START_HOUR_BOUND * 60) * ROW_HEIGHT) / 60;
                    const heightPx = Math.max(24, ((selEnd - selStart) * ROW_HEIGHT) / 60);
                    const startLbl = `${Math.floor(selStart / 60).toString().padStart(2, "0")}:${(selStart % 60).toString().padStart(2, "0")}`;
                    const endLbl = `${Math.floor(selEnd / 60).toString().padStart(2, "0")}:${(selEnd % 60).toString().padStart(2, "0")}`;
                    return (
                      <div
                        style={{ top: `${topPx}px`, height: `${heightPx}px` }}
                        className="pointer-events-none absolute left-1 right-1 z-30 rounded-md border-2 border-dashed border-primary bg-primary/15 px-2 py-1 text-[10px] font-bold text-primary shadow-sm"
                      >
                        + {startLbl} – {endLbl}
                      </div>
                    );
                  })()}

                  {/* Continuous Hour Rows (06:00 - 23:00) with 30-min Sub-slots */}
                  {hours.map((hour) => (
                    <div
                      key={hour}
                      className={cn(
                        "h-16 flex flex-col relative",
                        hour !== START_HOUR_BOUND && "border-t border-slate-100 dark:border-slate-800"
                      )}
                    >
                      <DroppableTimeSlot
                        slotId={`slot-${format(day, "yyyy-MM-dd")}-${hour}-00`}
                        date={day}
                        hour={hour}
                        minute={0}
                        isTodaySlot={isTodayDay}
                        onClick={() => {
                          if (suppressNextSlotClickRef.current) return;
                          onSlotClick(day, hour, 0);
                        }}
                      />
                      <DroppableTimeSlot
                        slotId={`slot-${format(day, "yyyy-MM-dd")}-${hour}-30`}
                        date={day}
                        hour={hour}
                        minute={30}
                        isTodaySlot={isTodayDay}
                        onClick={() => {
                          if (suppressNextSlotClickRef.current) return;
                          onSlotClick(day, hour, 30);
                        }}
                      />

                      {/* Red Current Time Indicator Line anchored inside matching hour cell by exact percentage */}
                      {mounted && now && isTodayDay && hour === currentHour && (
                        <div
                          style={{ top: `${currentMinutePercent}%` }}
                          className="pointer-events-none absolute left-0 right-0 z-20 flex items-center -translate-y-1/2"
                        >
                          <div className="w-2.5 h-2.5 rounded-full bg-rose-500 -ml-1.5 shrink-0 shadow-xs" />
                          <span className="ml-1 px-1.5 py-0.5 rounded bg-rose-500 text-white font-mono text-[9px] font-bold leading-none shadow-xs shrink-0">
                            {format(now, "HH:mm")}
                          </span>
                          <div className="h-[2px] flex-1 bg-rose-500 shadow-xs" />
                        </div>
                      )}
                    </div>
                  ))}

                  {/* Render Time-Blocked Event Cards positioned absolutely with side-by-side overlap columns */}
                  {columnTimedEvents.map((entry) => {
                    const {
                      item,
                      startDate,
                      endDate,
                      displayStartMins,
                      displayEndMins,
                      isBeingManipulated,
                      colIndex,
                      colCount,
                    } = entry;

                    const totalMinutesFrom6 = displayStartMins - START_HOUR_BOUND * 60;
                    const durationMins = Math.max(
                      MIN_DURATION_MINUTES,
                      displayEndMins - displayStartMins
                    );

                    const topPx = (totalMinutesFrom6 * ROW_HEIGHT) / 60;
                    const heightPx = Math.max(24, (durationMins * ROW_HEIGHT) / 60);
                    const isShortBlock = heightPx < 36;
                    const handleHeightClass = isShortBlock ? "h-1.5" : "h-2.5";
                    const itemColor = item.color || "#3B82F6";

                    const leftCss = `calc(${(colIndex / colCount) * 100}% + 3px)`;
                    const widthCss = `calc(${(1 / colCount) * 100}% - 6px)`;
                    const spanDays = Math.max(
                      0,
                      differenceInCalendarDays(startOfDay(endDate), startOfDay(startDate))
                    );
                    const multiDayLabel =
                      spanDays >= 1
                        ? `Ngày ${differenceInCalendarDays(startOfDay(day), startOfDay(startDate)) + 1}/${spanDays + 1}`
                        : null;
                    const isSyncedGcal = item.rawEvent?.sync_status === "synced";

                    return (
                      <div
                        key={`${item.id}-${format(day, "yyyy-MM-dd")}`}
                        onPointerDown={(e) =>
                          handleStartPointerInteraction(e, item, "move", dayIndex)
                        }
                        onClick={(e) => e.stopPropagation()}
                        style={{
                          top: `${topPx}px`,
                          height: `${heightPx}px`,
                          left: leftCss,
                          width: widthCss,
                          backgroundColor: `${itemColor}22`,
                          borderColor: itemColor,
                        }}
                        className={cn(
                          "group/event absolute rounded-md border-l-4 border shadow-xs overflow-visible select-none touch-pan-y md:touch-none flex flex-col transition-shadow",
                          isShortBlock ? "px-1.5 py-0.5 justify-center" : "px-1.5 py-1 justify-between",
                          isBeingManipulated
                            ? "z-40 ring-2 ring-primary shadow-xl opacity-95 cursor-grabbing"
                            : "z-10 cursor-grab hover:shadow-md hover:z-20",
                          item.isCompleted && "line-through opacity-60"
                        )}
                        title={`${format(startDate, "HH:mm")} - ${format(endDate, "HH:mm")}: ${item.title} (Kéo thân thẻ để dời giờ/ngày, kéo mép trên/dưới để co giãn thời lượng)`}
                      >
                        {/* TOP EDGE RESIZE HANDLE */}
                        <div
                          onPointerDown={(e) =>
                            handleStartPointerInteraction(
                              e,
                              item,
                              "resize-top",
                              dayIndex
                            )
                          }
                          onClick={(e) => e.stopPropagation()}
                          className={cn(
                            "absolute top-0 left-0 right-0 cursor-ns-resize z-30 flex items-center justify-center group/top-handle touch-none",
                            handleHeightClass
                          )}
                          title="Kéo lên/xuống để chỉnh Giờ bắt đầu (từng phút)"
                        >
                          <div className="w-7 h-1 rounded-full bg-foreground/25 opacity-0 group-hover/event:opacity-100 group-hover/top-handle:bg-primary group-hover/top-handle:h-1.5 transition-all" />
                        </div>

                        {/* EVENT BODY CONTENT */}
                        <div className="min-w-0 overflow-hidden pointer-events-none">
                          {isShortBlock ? (
                            <div className="flex items-center gap-1.5 min-w-0">
                              <span
                                className={cn(
                                  "font-mono text-[9px] font-bold leading-none shrink-0",
                                  isBeingManipulated
                                    ? "text-primary font-extrabold"
                                    : "text-muted-foreground"
                                )}
                              >
                                {format(startDate, "HH:mm")}
                              </span>
                              <span className="text-[11px] font-semibold truncate text-foreground leading-none flex-1">
                                {item.title}
                              </span>
                              {item.isRecurring && (
                                <RotateCw className="h-2.5 w-2.5 text-muted-foreground shrink-0" />
                              )}
                              {isSyncedGcal && (
                                <Cloud className="h-2.5 w-2.5 text-sky-500 shrink-0" />
                              )}
                            </div>
                          ) : (
                            <>
                              <div className="flex items-center justify-between gap-1 min-w-0">
                                <span
                                  className={cn(
                                    "font-mono text-[9px] font-bold leading-none flex items-center gap-1 shrink-0 whitespace-nowrap",
                                    isBeingManipulated
                                      ? "text-primary font-extrabold"
                                      : "text-muted-foreground"
                                  )}
                                >
                                  <span>
                                    {format(startDate, "HH:mm")} - {format(endDate, "HH:mm")}
                                  </span>
                                  {item.isRecurring && (
                                    <RotateCw className="h-2.5 w-2.5 inline shrink-0" />
                                  )}
                                  {isSyncedGcal && (
                                    <Cloud className="h-2.5 w-2.5 text-sky-500 inline shrink-0" />
                                  )}
                                </span>
                                {multiDayLabel ? (
                                  <Badge
                                    variant="secondary"
                                    className="text-[8px] px-1 py-0 h-3.5 shrink-0 font-semibold"
                                  >
                                    {multiDayLabel}
                                  </Badge>
                                ) : (
                                  item.projectName &&
                                  heightPx >= 40 &&
                                  colCount <= 2 && (
                                    <Badge
                                      variant="outline"
                                      className="text-[8px] px-1 py-0 h-3.5 min-w-0 max-w-[45%] sm:max-w-[75px] truncate"
                                    >
                                      {item.projectName}
                                    </Badge>
                                  )
                                )}
                              </div>
                              <p className="text-xs font-semibold truncate text-foreground leading-tight mt-0.5">
                                {item.title}
                              </p>
                            </>
                          )}
                        </div>

                        {/* BOTTOM EDGE RESIZE HANDLE */}
                        <div
                          onPointerDown={(e) =>
                            handleStartPointerInteraction(
                              e,
                              item,
                              "resize-bottom",
                              dayIndex
                            )
                          }
                          onClick={(e) => e.stopPropagation()}
                          className={cn(
                            "absolute bottom-0 left-0 right-0 cursor-ns-resize z-30 flex items-center justify-center group/bottom-handle touch-none",
                            handleHeightClass
                          )}
                          title="Kéo lên/xuống để chỉnh Giờ kết thúc (từng phút)"
                        >
                          <div className="w-7 h-1 rounded-full bg-foreground/25 opacity-0 group-hover/event:opacity-100 group-hover/bottom-handle:bg-primary group-hover/bottom-handle:h-1.5 transition-all" />
                        </div>
                      </div>
                    );
                  })}
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
}

