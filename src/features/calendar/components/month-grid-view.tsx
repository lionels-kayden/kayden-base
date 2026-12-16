"use client";

import React, { useState, useEffect } from "react";
import { useDroppable, useDraggable } from "@dnd-kit/core";
import {
  format,
  startOfMonth,
  endOfMonth,
  startOfWeek,
  endOfWeek,
  startOfDay,
  endOfDay,
  eachDayOfInterval,
  isSameMonth,
  isToday,
  parseISO,
} from "date-fns";
import { vi } from "date-fns/locale";
import { UnifiedCalendarItem } from "@/types/database.types";
import { CALENDAR_COLOR_PALETTE } from "../hooks/use-unified-calendar";
import { Badge } from "@/components/ui/badge";
import {
  Popover,
  PopoverTrigger,
  PopoverContent,
} from "@/components/ui/popover";
import {
  Calendar as CalendarIcon,
  CheckCircle2,
  Clock,
  Cloud,
  FolderKanban,
  MoreHorizontal,
  Plus,
  RotateCw,
} from "lucide-react";
import { cn } from "@/lib/utils";

interface MonthGridViewProps {
  selectedDate: Date;
  items: UnifiedCalendarItem[];
  onSelectDate: (date: Date) => void;
  onItemClick: (item: UnifiedCalendarItem) => void;
  onDayClick: (date: Date) => void;
  onUpdateItemColor?: (item: UnifiedCalendarItem, newColor: string) => void;
}

function DraggableMonthEventPill({
  item,
  dayKey,
  startTimeStr,
  onItemClick,
  onUpdateItemColor,
}: {
  item: UnifiedCalendarItem;
  dayKey: string;
  startTimeStr: string;
  onItemClick: (item: UnifiedCalendarItem) => void;
  onUpdateItemColor?: (item: UnifiedCalendarItem, newColor: string) => void;
}) {
  const { attributes, listeners, setNodeRef, isDragging } = useDraggable({
    id: `calendar-item-${dayKey}-${item.id}`,
    data: {
      type: "scheduled-item",
      item,
      title: item.title,
      color: item.color,
    },
  });

  const itemColor = item.color || "#3B82F6";

  return (
    <div
      ref={setNodeRef}
      {...listeners}
      {...attributes}
      onClick={(e) => {
        e.stopPropagation();
        onItemClick(item);
      }}
      style={{
        backgroundColor: `${itemColor}22`,
        borderLeftColor: itemColor,
      }}
      className={cn(
        "group/pill relative flex items-center gap-1 px-1 sm:px-1.5 py-0.5 rounded border-l-2 sm:border-l-4 text-[9px] sm:text-[10px] font-medium truncate cursor-grab active:cursor-grabbing transition-all hover:scale-[1.01] hover:shadow-xs",
        item.isCompleted && "line-through opacity-60",
        isDragging && "opacity-40 ring-2 ring-primary z-50"
      )}
      title={`${startTimeStr} - ${item.title} (Kéo sang ô ngày khác để dời lịch)`}
    >
      {!item.isAllDay && (
        <span className="hidden sm:inline font-mono text-muted-foreground shrink-0 text-[9px]">
          {startTimeStr}
        </span>
      )}
      <span className="truncate text-foreground font-semibold flex-1">
        {item.title}
      </span>
      {item.isRecurring && (
        <RotateCw className="h-2.5 w-2.5 text-muted-foreground shrink-0" />
      )}
      {item.rawEvent?.sync_status === "synced" && (
        <Cloud className="h-2.5 w-2.5 text-sky-500 shrink-0" />
      )}
    </div>
  );
}

function DroppableMonthDayCell({
  day,
  isCurrentMonth,
  isTodayDate,
  dayItems,
  onDayClick,
  onItemClick,
  onUpdateItemColor,
}: {
  day: Date;
  isCurrentMonth: boolean;
  isTodayDate: boolean;
  dayItems: UnifiedCalendarItem[];
  onDayClick: (date: Date) => void;
  onItemClick: (item: UnifiedCalendarItem) => void;
  onUpdateItemColor?: (item: UnifiedCalendarItem, newColor: string) => void;
}) {
  const dayKey = format(day, "yyyy-MM-dd");
  const { isOver, setNodeRef } = useDroppable({
    id: `month-day-${dayKey}`,
    data: {
      date: day,
      hour: 9,
      minute: 0,
      dropSource: "month",
    },
  });

  const maxVisible = 3;
  const visibleItems = dayItems.slice(0, maxVisible);
  const hiddenCount = Math.max(0, dayItems.length - maxVisible);

  return (
    <div
      ref={setNodeRef}
      onClick={() => onDayClick(day)}
      className={cn(
        "group relative min-h-[76px] sm:min-h-[90px] p-1 sm:p-1.5 min-w-0 overflow-hidden flex flex-col transition-colors cursor-pointer",
        !isCurrentMonth && "bg-muted/15 text-muted-foreground/50",
        isCurrentMonth && "hover:bg-muted/30 text-foreground",
        isTodayDate && "bg-primary/5 font-semibold",
        isOver && "bg-primary/15 ring-2 ring-primary ring-inset z-10"
      )}
    >
      {/* Day Number Header */}
      <div className="flex items-center justify-center sm:justify-between px-0.5 sm:px-1 mb-1">
        <span
          className={cn(
            "text-[11px] sm:text-xs rounded-full h-6 w-6 sm:h-5 sm:w-5 shrink-0 flex items-center justify-center font-medium",
            isTodayDate && "bg-primary text-primary-foreground font-bold shadow-xs",
            !isTodayDate && !isCurrentMonth && "text-muted-foreground/40",
            !isTodayDate && isCurrentMonth && "text-foreground"
          )}
        >
          {format(day, "d")}
        </span>

        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onDayClick(day);
          }}
          aria-label="Thêm sự kiện"
          className="hidden sm:inline-flex opacity-0 group-hover:opacity-100 focus-visible:opacity-100 p-0.5 rounded text-muted-foreground hover:text-foreground transition-opacity"
          title="Thêm sự kiện"
        >
          <Plus className="h-3 w-3" />
        </button>
      </div>

      {/* Day Items List */}
      <div className="flex-1 space-y-1 min-w-0">
        {visibleItems.map((item) => {
          const parsedStart =
            typeof item.start === "string" ? parseISO(item.start) : item.start;
          const startTimeStr = !isNaN(parsedStart.getTime())
            ? format(parsedStart, "HH:mm")
            : "";

          return (
            <DraggableMonthEventPill
              key={`${dayKey}-${item.id}`}
              item={item}
              dayKey={dayKey}
              startTimeStr={startTimeStr}
              onItemClick={onItemClick}
              onUpdateItemColor={onUpdateItemColor}
            />
          );
        })}

        {/* Overflow Popover */}
        {hiddenCount > 0 && (
          <Popover>
            <PopoverTrigger
              onClick={(e) => e.stopPropagation()}
              className="text-[9px] sm:text-[10px] text-muted-foreground hover:text-foreground font-semibold px-1 py-0.5 rounded hover:bg-muted w-full text-left whitespace-nowrap truncate"
            >
              +{hiddenCount}
              <span className="hidden sm:inline"> mục khác...</span>
            </PopoverTrigger>
            <PopoverContent
              align="center"
              onClick={(e) => e.stopPropagation()}
              className="w-56 p-2 space-y-1 text-xs z-50"
            >
              <div className="font-semibold text-muted-foreground text-[11px] px-1 pb-1 border-b">
                {format(day, "EEEE, dd/MM/yyyy", { locale: vi })}
              </div>
              <div className="space-y-1 max-h-48 overflow-y-auto pt-1">
                {dayItems.map((item) => (
                  <div
                    key={item.id}
                    onClick={(e) => {
                      e.stopPropagation();
                      onItemClick(item);
                    }}
                    style={{
                      backgroundColor: `${item.color}20`,
                      borderLeftColor: item.color,
                    }}
                    className={cn(
                      "flex items-center gap-1.5 px-2 py-1 rounded border-l-2 text-xs cursor-pointer hover:bg-muted/80",
                      item.isCompleted && "line-through opacity-60"
                    )}
                  >
                    <span className="truncate font-medium text-foreground">
                      {item.title}
                    </span>
                  </div>
                ))}
              </div>
            </PopoverContent>
          </Popover>
        )}
      </div>
    </div>
  );
}

export function MonthGridView({
  selectedDate,
  items,
  onSelectDate,
  onItemClick,
  onDayClick,
  onUpdateItemColor,
}: MonthGridViewProps) {
  const [mounted, setMounted] = useState(false);
  useEffect(() => {
    setMounted(true);
  }, []);

  const monthStart = startOfMonth(selectedDate);
  const monthEnd = endOfMonth(selectedDate);
  const calendarStart = startOfWeek(monthStart, { weekStartsOn: 1 });
  const calendarEnd = endOfWeek(monthEnd, { weekStartsOn: 1 });
  const days = eachDayOfInterval({ start: calendarStart, end: calendarEnd });

  const weekDayHeaders = [
    { short: "T2", full: "Thứ Hai" },
    { short: "T3", full: "Thứ Ba" },
    { short: "T4", full: "Thứ Tư" },
    { short: "T5", full: "Thứ Năm" },
    { short: "T6", full: "Thứ Sáu" },
    { short: "T7", full: "Thứ Bảy" },
    { short: "CN", full: "Chủ Nhật" },
  ];

  // Helper to test if item falls on or spans across date (multi-day aware)
  const getItemsForDay = (date: Date) => {
    const dayStart = startOfDay(date);
    const dayEnd = endOfDay(date);
    return items.filter((item) => {
      try {
        const itemStart = typeof item.start === "string" ? parseISO(item.start) : item.start;
        if (isNaN(itemStart.getTime())) return false;
        const parsedEnd = typeof item.end === "string" ? parseISO(item.end) : item.end;
        const itemEnd =
          parsedEnd && !isNaN(parsedEnd.getTime()) && parsedEnd >= itemStart
            ? parsedEnd
            : itemStart;
        return itemStart <= dayEnd && itemEnd >= dayStart;
      } catch {
        return false;
      }
    });
  };

  return (
    <div className="flex flex-col h-full rounded-xl border bg-card/60 shadow-xs overflow-y-auto select-none">
      {/* Weekday Names Header */}
      <div className="grid grid-cols-7 border-b bg-muted/30 text-center text-xs font-semibold py-2">
        {weekDayHeaders.map((header) => (
          <div key={header.short} className="text-muted-foreground uppercase text-[11px] tracking-wider">
            <span className="sm:hidden">{header.short}</span>
            <span className="hidden sm:inline">{header.full}</span>
          </div>
        ))}
      </div>

      {/* 7-Column Days Grid */}
      <div className="grid grid-cols-7 flex-1 auto-rows-fr divide-x divide-y border-b">
        {days.map((day) => {
          const isCurrentMonth = isSameMonth(day, selectedDate);
          const isTodayDate = mounted && isToday(day);
          const dayItems = getItemsForDay(day);

          return (
            <DroppableMonthDayCell
              key={format(day, "yyyy-MM-dd")}
              day={day}
              isCurrentMonth={isCurrentMonth}
              isTodayDate={isTodayDate}
              dayItems={dayItems}
              onDayClick={onDayClick}
              onItemClick={onItemClick}
              onUpdateItemColor={onUpdateItemColor}
            />
          );
        })}
      </div>
    </div>
  );
}

