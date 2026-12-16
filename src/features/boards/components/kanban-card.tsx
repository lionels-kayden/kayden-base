"use client";

import React, { memo, useEffect, useState } from "react";
import { useSortable } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import {
  Calendar,
  CheckSquare,
  Clock,
  Paperclip,
  Play,
  Square,
  Pause,
  AlertCircle,
} from "lucide-react";
import { KanbanCardWithDetails } from "@/types/database.types";
import { Badge } from "@/components/ui/badge";
import { Progress } from "@/components/ui/progress";
import { cn } from "@/lib/utils";
import { formatStopwatchTime, useCardStopwatch } from "../hooks/use-card-stopwatch";
import { format, isPast, isToday, isValid, parseISO } from "date-fns";
import { vi } from "date-fns/locale";

interface KanbanCardProps {
  card: KanbanCardWithDetails;
  hourlyRate?: number;
  onClick: (card: KanbanCardWithDetails) => void;
  onToggleComplete?: (cardId: string, currentCompleted: boolean) => void;
  onTimeUpdated?: (
    cardId: string,
    totalSeconds: number,
    startedAt: string | null
  ) => void;
}

/**
 * Pure presentational preview for DragOverlay (avoids registering duplicate useSortable IDs).
 */
export function KanbanCardPreview({ card }: { card: KanbanCardWithDetails }) {
  return (
    <div
      className={cn(
        "flex flex-col gap-2 rounded-lg border bg-card p-3 shadow-2xl select-none",
        card.is_completed && "opacity-75 bg-muted/40"
      )}
    >
      {card.labels && card.labels.length > 0 && (
        <div className="flex flex-wrap items-center gap-1">
          {card.labels.map((label) => (
            <span
              key={label.id}
              style={{
                backgroundColor: `${label.color}25`,
                color: label.color,
                borderColor: `${label.color}40`,
              }}
              className="inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-semibold border"
            >
              {label.name}
            </span>
          ))}
        </div>
      )}
      <span
        className={cn(
          "text-sm font-medium leading-snug line-clamp-3 text-foreground",
          card.is_completed && "line-through text-muted-foreground"
        )}
      >
        {card.title}
      </span>
    </div>
  );
}

export const KanbanCard = memo(function KanbanCard({
  card,
  hourlyRate = 0,
  onClick,
  onToggleComplete,
  onTimeUpdated,
}: KanbanCardProps) {
  const {
    attributes,
    listeners,
    setNodeRef,
    transform,
    transition,
    isDragging,
  } = useSortable({
    id: card.id,
    data: {
      type: "Card",
      card,
    },
  });

  const style: React.CSSProperties = {
    transform: CSS.Translate.toString(transform),
    transition,
  };

  const { isRunning, formattedTime, toggle, formattedCost } = useCardStopwatch({
    cardId: card.id,
    initialTotalSeconds: card.stopwatch_total_seconds,
    startedAt: card.stopwatch_started_at,
    hourlyRate,
    onTimeUpdated: (totalSeconds, _running, startedAt) => {
      onTimeUpdated?.(card.id, totalSeconds, startedAt);
    },
  });

  const [mounted, setMounted] = useState(false);
  useEffect(() => {
    setMounted(true);
  }, []);

  // Due date formatting
  let dueDateText = "";
  let isOverdue = false;
  let isDueToday = false;

  if (card.due_date) {
    try {
      const parsedDate = parseISO(card.due_date);
      if (isValid(parsedDate)) {
        dueDateText = format(parsedDate, "dd/MM", { locale: vi });
        isOverdue =
          mounted && isPast(parsedDate) && !isToday(parsedDate) && !card.is_completed;
        isDueToday = mounted && isToday(parsedDate) && !card.is_completed;
      }
    } catch {
      // Fallback
    }
  }

  // Priority color
  const priority = card.priority || "medium";
  const priorityVariant = {
    urgent: "destructive",
    high: "warning",
    medium: "secondary",
    low: "outline",
  }[priority] as "destructive" | "warning" | "secondary" | "outline";

  const priorityLabel = {
    urgent: "Khẩn cấp",
    high: "Ưu tiên cao",
    medium: "Bình thường",
    low: "Thấp",
  }[priority];

  // Checklist calculations
  const hasChecklist = card.checklist_total > 0;
  const checklistPercent = hasChecklist
    ? Math.min(100, Math.max(0, Math.round((card.checklist_completed / card.checklist_total) * 100)))
    : 0;
  const isChecklistDone = hasChecklist && card.checklist_completed >= card.checklist_total;

  const handleCardClick = (e: React.MouseEvent) => {
    // Avoid triggering detail modal when clicking interactive buttons
    if (
      (e.target as HTMLElement).closest("button") ||
      (e.target as HTMLElement).closest("input")
    ) {
      return;
    }
    onClick(card);
  };

  return (
    <div
      ref={setNodeRef}
      style={style}
      {...attributes}
      {...listeners}
      onClick={handleCardClick}
      className={cn(
        "group relative flex flex-col gap-2 rounded-lg border bg-card p-3 shadow-xs transition-all hover:shadow-md cursor-grab active:cursor-grabbing select-none",
        isDragging && "opacity-40 ring-2 ring-primary rotate-1 z-50 touch-none",
        card.is_completed && "opacity-75 bg-muted/40"
      )}
    >
      {/* Top row: Labels & Quick Priority */}
      <div className="flex flex-wrap items-center justify-between gap-1.5">
        <div className="flex flex-wrap items-center gap-1 max-w-[80%]">
          {card.labels && card.labels.length > 0
            ? card.labels.map((label) => (
                <span
                  key={label.id}
                  style={{ backgroundColor: `${label.color}25`, color: label.color, borderColor: `${label.color}40` }}
                  className="inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-semibold border"
                >
                  {label.name}
                </span>
              ))
            : null}
        </div>

        {priority !== "medium" && (
          <Badge variant={priorityVariant} className="text-[10px] px-1.5 py-0 h-4">
            {priorityLabel}
          </Badge>
        )}
      </div>

      {/* Main Title & Complete Toggle */}
      <div className="flex items-start gap-2">
        <button
          type="button"
          aria-label={
            card.is_completed
              ? `Đánh dấu chưa hoàn thành "${card.title}"`
              : `Đánh dấu hoàn thành "${card.title}"`
          }
          onPointerDown={(e) => e.stopPropagation()}
          onKeyDown={(e) => e.stopPropagation()}
          onClick={(e) => {
            e.stopPropagation();
            onToggleComplete?.(card.id, card.is_completed);
          }}
          className="mt-0.5 text-muted-foreground hover:text-primary transition-colors shrink-0"
        >
          {card.is_completed ? (
            <CheckSquare className="h-4 w-4 text-emerald-500" />
          ) : (
            <Square className="h-4 w-4" />
          )}
        </button>

        <span
          className={cn(
            "text-sm font-medium leading-snug line-clamp-3 flex-1 text-foreground",
            card.is_completed && "line-through text-muted-foreground"
          )}
        >
          {card.title}
        </span>
      </div>

      {/* Checklist Progress Bar */}
      {hasChecklist && (
        <div className="space-y-1 pt-1">
          <div className="flex items-center justify-between text-[11px] text-muted-foreground">
            <span className="flex items-center gap-1 font-mono">
              <CheckSquare className="h-3 w-3" />
              {card.checklist_completed}/{card.checklist_total}
            </span>
            <span className="text-[10px]">{checklistPercent}%</span>
          </div>
          <Progress
            value={checklistPercent}
            className="h-1.5"
            indicatorClassName={cn(
              "transition-colors",
              isChecklistDone ? "bg-emerald-500" : "bg-primary"
            )}
          />
        </div>
      )}

      {/* Bottom Meta Badges & Assignees */}
      <div className="flex items-center justify-between gap-2 pt-1 border-t border-border/40 text-xs text-muted-foreground">
        <div className="flex flex-wrap items-center gap-2">
          {/* Live Stopwatch Badge */}
          {(isRunning || card.stopwatch_total_seconds > 0) && (
            <div
              className={cn(
                "inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 font-mono text-[11px] font-medium transition-colors border",
                isRunning
                  ? "bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border-emerald-500/30 animate-pulse"
                  : "bg-muted text-muted-foreground border-border"
              )}
              title={hourlyRate > 0 ? `Chi phí ước tính: ${formattedCost}` : undefined}
            >
              <button
                type="button"
                aria-label={isRunning ? "Tạm dừng đồng hồ bấm giờ" : "Bắt đầu đồng hồ bấm giờ"}
                onPointerDown={(e) => e.stopPropagation()}
                onKeyDown={(e) => e.stopPropagation()}
                onClick={(e) => {
                  e.stopPropagation();
                  toggle();
                }}
                className="hover:scale-110 transition-transform p-0.5 rounded"
              >
                {isRunning ? (
                  <Pause className="h-3 w-3 text-emerald-600 dark:text-emerald-400" />
                ) : (
                  <Play className="h-3 w-3 text-muted-foreground hover:text-foreground" />
                )}
              </button>
              <span>{formattedTime}</span>
            </div>
          )}

          {/* Due date badge */}
          {card.due_date && dueDateText && (
            <div
              className={cn(
                "inline-flex items-center gap-1 text-[11px] px-1.5 py-0.5 rounded font-medium",
                isOverdue && "bg-destructive/15 text-destructive font-semibold",
                isDueToday && "bg-amber-500/15 text-amber-600 dark:text-amber-400 font-semibold",
                !isOverdue && !isDueToday && "bg-muted text-muted-foreground"
              )}
            >
              {isOverdue ? (
                <AlertCircle className="h-3 w-3 text-destructive" />
              ) : (
                <Calendar className="h-3 w-3" />
              )}
              <span>{dueDateText}</span>
            </div>
          )}

          {/* Attachment count */}
          {card.attachments && card.attachments.length > 0 && (
            <div className="inline-flex items-center gap-0.5 text-[11px] text-muted-foreground">
              <Paperclip className="h-3 w-3" />
              <span>{card.attachments.length}</span>
            </div>
          )}
        </div>

        {/* Assignees Avatars */}
        {card.assignees && card.assignees.length > 0 && (
          <div className="flex -space-x-1.5 overflow-hidden ml-auto">
            {card.assignees.slice(0, 3).map((assignee) => {
              const name = assignee.profile?.full_name || assignee.profile?.email || "U";
              const initials = name
                .split(" ")
                .map((n) => n[0])
                .slice(0, 2)
                .join("")
                .toUpperCase();

              return (
                <div
                  key={assignee.user_id}
                  className="inline-flex h-5 w-5 items-center justify-center rounded-full bg-primary/20 text-[9px] font-bold text-primary ring-1 ring-background"
                  title={name}
                >
                  {initials}
                </div>
              );
            })}
            {card.assignees.length > 3 && (
              <div className="inline-flex h-5 w-5 items-center justify-center rounded-full bg-muted text-[8px] font-medium text-muted-foreground ring-1 ring-background">
                +{card.assignees.length - 3}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
});

