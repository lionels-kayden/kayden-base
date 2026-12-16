"use client";

import React, { useState, useEffect } from "react";
import { useDraggable } from "@dnd-kit/core";
import {
  Calendar as CalendarIcon,
  CalendarPlus,
  Check,
  CheckSquare,
  ChevronLeft,
  ChevronRight,
  Clock,
  FolderKanban,
  GripVertical,
  Layers,
  Plus,
  Square,
  Tag,
  Trash2,
  User,
} from "lucide-react";
import {
  Project,
  PersonalTask,
  KanbanCardWithDetails,
} from "@/types/database.types";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import {
  format,
  startOfMonth,
  endOfMonth,
  startOfWeek,
  endOfWeek,
  eachDayOfInterval,
  isSameMonth,
  isSameDay,
  isToday,
  addMonths,
  subMonths,
} from "date-fns";
import { vi } from "date-fns/locale";

const DURATION_STEPS = [15, 30, 45, 60, 90, 120] as const;

function getNextDuration(current: number): number {
  const idx = DURATION_STEPS.indexOf(current as (typeof DURATION_STEPS)[number]);
  if (idx === -1) return 30;
  return DURATION_STEPS[(idx + 1) % DURATION_STEPS.length];
}

interface CalendarSidebarLayersProps {
  selectedDate: Date;
  onSelectDate: (date: Date) => void;
  showPersonal: boolean;
  onTogglePersonal: () => void;
  projects: Project[];
  enabledProjectIds: string[];
  onToggleProject: (projectId: string) => void;
  onToggleAllProjects: (enable: boolean) => void;
  showReminders: boolean;
  onToggleReminders: () => void;
  showFocusLogs?: boolean;
  onToggleFocusLogs?: () => void;
  unscheduledTasks: PersonalTask[];
  unscheduledCards: KanbanCardWithDetails[];
  onOpenCreateModal: () => void;
  onQuickScheduleItem?: (item: {
    type: "card" | "task";
    id: string;
    title: string;
    durationMinutes: number;
    color?: string;
  }) => void;
  onDeleteBacklogItem?: (item: {
    type: "card" | "task";
    id: string;
    title: string;
  }) => void;
  onUpdateBacklogDuration?: (item: {
    type: "card" | "task";
    id: string;
    durationMinutes: number;
  }) => void;
  onQuickAddBacklogTask?: (title: string, durationMinutes?: number) => void;
  activeTab?: "layers" | "backlog";
  onActiveTabChange?: (tab: "layers" | "backlog") => void;
  className?: string;
}

// Draggable Backlog Item for Time-Blocking
function DraggableBacklogItem({
  id,
  type,
  title,
  color,
  priority,
  durationMinutes = 60,
  projectBadge,
  onQuickSchedule,
  onDelete,
  onCycleDuration,
}: {
  id: string;
  type: "card" | "task";
  title: string;
  color?: string;
  priority?: string;
  durationMinutes?: number;
  projectBadge?: string;
  onQuickSchedule?: () => void;
  onDelete?: () => void;
  onCycleDuration?: (nextDuration: number) => void;
}) {
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, isDragging } = useDraggable({
    id: `backlog-${type}-${id}`,
    data: {
      type,
      id,
      title,
      color,
      durationMinutes,
    },
  });

  return (
    <div
      ref={setNodeRef}
      className={cn(
        "flex items-center gap-2 p-2 rounded-lg border bg-card/80 hover:bg-muted/60 text-xs shadow-xs transition-all select-none group",
        isDragging && "opacity-40 ring-2 ring-primary rotate-1 z-50"
      )}
    >
      <button
        ref={setActivatorNodeRef}
        type="button"
        {...listeners}
        {...attributes}
        aria-label={`Kéo thả ${title} vào lịch`}
        title="Kéo thả vào lịch để khoá giờ"
        className="p-0.5 -ml-0.5 rounded text-muted-foreground/60 hover:text-foreground cursor-grab active:cursor-grabbing touch-none shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40"
      >
        <GripVertical className="h-3.5 w-3.5" />
      </button>
      <div
        className="h-2 w-2 rounded-full shrink-0"
        style={{ backgroundColor: color || "#3b82f6" }}
      />
      <div className="flex-1 min-w-0">
        <p className="truncate font-medium text-foreground">{title}</p>
        <div className="flex items-center gap-1.5 text-[10px] text-muted-foreground mt-0.5">
          {projectBadge && (
            <span className="truncate max-w-[90px]">{projectBadge}</span>
          )}
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onCycleDuration?.(getNextDuration(durationMinutes));
            }}
            aria-label={`Đổi thời lượng dự kiến (${durationMinutes} phút)`}
            className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded border border-border/70 bg-muted/50 hover:bg-primary/15 hover:text-primary hover:border-primary/40 font-semibold transition-colors"
            title="Nhấn để đổi thời lượng dự kiến (15p • 30p • 45p • 60p • 90p • 120p)"
          >
            <Clock className="h-2.5 w-2.5" />
            <span>{durationMinutes}p</span>
          </button>
        </div>
      </div>
      {priority && priority !== "medium" && (
        <Badge
          variant={priority === "urgent" || priority === "high" ? "destructive" : "secondary"}
          className="text-[9px] px-1 py-0 h-3.5 shrink-0"
        >
          {priority === "urgent" ? "Khẩn" : priority === "high" ? "Cao" : "Thấp"}
        </Badge>
      )}
      <div className="flex items-center gap-0.5 shrink-0">
        {onQuickSchedule && (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onQuickSchedule();
            }}
            aria-label={`Chọn khung giờ xếp lịch cho ${title}`}
            className="p-1 rounded-md hover:bg-primary/15 text-muted-foreground hover:text-primary transition-colors"
            title="Chọn khung giờ xếp lịch"
          >
            <CalendarPlus className="h-3.5 w-3.5" />
          </button>
        )}
        {onDelete && (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onDelete();
            }}
            aria-label={`Xóa công việc ${title}`}
            className="p-1 rounded-md hover:bg-destructive/15 text-muted-foreground hover:text-destructive transition-colors"
            title="Xóa công việc"
          >
            <Trash2 className="h-3.5 w-3.5" />
          </button>
        )}
      </div>
    </div>
  );
}

export function CalendarSidebarLayers({
  selectedDate,
  onSelectDate,
  showPersonal,
  onTogglePersonal,
  projects,
  enabledProjectIds,
  onToggleProject,
  onToggleAllProjects,
  showReminders,
  onToggleReminders,
  showFocusLogs = true,
  onToggleFocusLogs,
  unscheduledTasks,
  unscheduledCards,
  onOpenCreateModal,
  onQuickScheduleItem,
  onDeleteBacklogItem,
  onUpdateBacklogDuration,
  onQuickAddBacklogTask,
  activeTab: controlledTab,
  onActiveTabChange,
  className,
}: CalendarSidebarLayersProps) {
  const [mounted, setMounted] = useState(false);
  const [miniMonth, setMiniMonth] = useState<Date>(selectedDate);
  const [internalTab, setInternalTab] = useState<"layers" | "backlog">("backlog");
  const [quickTaskTitle, setQuickTaskTitle] = useState("");
  const [quickTaskDuration, setQuickTaskDuration] = useState<number>(30);

  useEffect(() => {
    setMounted(true);
  }, []);

  // Keep mini calendar synced whenever selectedDate navigates to another month
  const selectedYear = selectedDate.getFullYear();
  const selectedMonth = selectedDate.getMonth();
  useEffect(() => {
    setMiniMonth((prev) =>
      prev.getFullYear() === selectedYear && prev.getMonth() === selectedMonth
        ? prev
        : new Date(selectedYear, selectedMonth, 1)
    );
  }, [selectedYear, selectedMonth]);

  const activeTab = controlledTab ?? internalTab;
  const setActiveTab = (tab: "layers" | "backlog") => {
    setInternalTab(tab);
    onActiveTabChange?.(tab);
  };

  const handleQuickAddSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = quickTaskTitle.trim();
    if (!trimmed || !onQuickAddBacklogTask) return;
    onQuickAddBacklogTask(trimmed, quickTaskDuration);
    setQuickTaskTitle("");
  };

  // Mini Calendar grid computation
  const monthStart = startOfMonth(miniMonth);
  const monthEnd = endOfMonth(miniMonth);
  const calendarStart = startOfWeek(monthStart, { weekStartsOn: 1 });
  const calendarEnd = endOfWeek(monthEnd, { weekStartsOn: 1 });
  const miniDays = eachDayOfInterval({ start: calendarStart, end: calendarEnd });

  const isAllProjectsEnabled =
    projects.length > 0 && enabledProjectIds.length === projects.length;

  return (
    <div
      className={cn(
        "w-full lg:w-72 shrink-0 flex flex-col gap-3 rounded-xl border bg-card/60 p-3 shadow-xs max-h-[520px] lg:max-h-none lg:h-full min-h-0 overflow-hidden",
        className
      )}
    >
      {/* Mini Calendar Header */}
      <div className="space-y-2">
        <div className="flex items-center justify-between px-1">
          <span className="text-xs font-bold text-foreground">
            {format(miniMonth, "MMMM yyyy", { locale: vi }).replace("tháng", "Tháng")}
          </span>
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => setMiniMonth((prev) => subMonths(prev, 1))}
              className="p-1 rounded hover:bg-muted text-muted-foreground"
              aria-label="Tháng trước"
              title="Tháng trước"
            >
              <ChevronLeft className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={() => setMiniMonth((prev) => addMonths(prev, 1))}
              className="p-1 rounded hover:bg-muted text-muted-foreground"
              aria-label="Tháng sau"
              title="Tháng sau"
            >
              <ChevronRight className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>

        {/* Mini Calendar Days Grid */}
        <div className="grid grid-cols-7 gap-1 text-center text-[10px]">
          {["T2", "T3", "T4", "T5", "T6", "T7", "CN"].map((day) => (
            <span key={day} className="font-semibold text-muted-foreground py-0.5">
              {day}
            </span>
          ))}
          {miniDays.map((d) => {
            const isSelected = isSameDay(d, selectedDate);
            const isCurrentMonth = isSameMonth(d, miniMonth);
            const isTodayDate = mounted && isToday(d);

            return (
              <button
                key={format(d, "yyyy-MM-dd")}
                type="button"
                onClick={() => {
                  onSelectDate(d);
                  if (!isSameMonth(d, miniMonth)) setMiniMonth(d);
                }}
                className={cn(
                  "h-6 w-full rounded flex items-center justify-center font-medium transition-colors",
                  !isCurrentMonth && "text-muted-foreground/40",
                  isCurrentMonth && !isSelected && "hover:bg-muted text-foreground",
                  isTodayDate && !isSelected && "text-primary font-bold",
                  isSelected && "bg-primary text-primary-foreground font-bold shadow-xs"
                )}
              >
                {format(d, "d")}
              </button>
            );
          })}
        </div>
      </div>

      {/* Tabs Switcher: Lớp Lịch vs Chờ xếp lịch */}
      <div className="grid grid-cols-2 gap-1 rounded-lg border bg-muted/40 p-1 text-xs">
        <button
          type="button"
          onClick={() => setActiveTab("layers")}
          className={cn(
            "min-w-0 py-1.5 px-1.5 rounded-md font-medium transition-all flex items-center justify-center gap-1 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/30",
            activeTab === "layers"
              ? "bg-white dark:bg-background text-blue-600 dark:text-blue-400 shadow-sm font-semibold"
              : "text-muted-foreground hover:text-foreground"
          )}
        >
          <Layers className="h-3.5 w-3.5 shrink-0" />
          <span className="truncate">Lớp Lịch</span>
        </button>
        <button
          type="button"
          onClick={() => setActiveTab("backlog")}
          className={cn(
            "min-w-0 py-1.5 px-1.5 rounded-md font-medium transition-all flex items-center justify-center gap-1 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/30",
            activeTab === "backlog"
              ? "bg-white dark:bg-background text-blue-600 dark:text-blue-400 shadow-sm font-semibold"
              : "text-muted-foreground hover:text-foreground"
          )}
        >
          <Clock className="h-3.5 w-3.5 shrink-0" />
          <span className="truncate">Chờ xếp lịch</span>
          {(unscheduledTasks.length > 0 || unscheduledCards.length > 0) && (
            <span className="inline-flex items-center justify-center rounded-full bg-secondary text-secondary-foreground font-semibold h-4 min-w-[16px] px-1 text-[9px] leading-none shrink-0">
              {unscheduledTasks.length + unscheduledCards.length}
            </span>
          )}
        </button>
      </div>

      {/* TAB 1: CALENDAR LAYERS */}
      {activeTab === "layers" && (
        <div className="flex-1 min-h-0 space-y-4 overflow-y-auto px-0.5 pb-1">
          {/* Layer 1: Personal Calendar */}
          <div className="space-y-1.5">
            <h4 className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
              LỊCH CÁ NHÂN
            </h4>
            <label className="flex items-center gap-2 cursor-pointer p-1.5 rounded-md hover:bg-muted/40 transition-colors text-xs">
              <input
                type="checkbox"
                checked={showPersonal}
                onChange={onTogglePersonal}
                className="h-3.5 w-3.5 rounded border-gray-300 text-primary focus:ring-primary accent-primary"
              />
              <span className="h-2.5 w-2.5 rounded-full bg-blue-500 shrink-0" />
              <span className="font-medium text-foreground">Sự kiện & Nhiệm vụ riêng</span>
            </label>

            <label className="flex items-center gap-2 cursor-pointer p-1.5 rounded-md hover:bg-muted/40 transition-colors text-xs">
              <input
                type="checkbox"
                checked={showReminders}
                onChange={onToggleReminders}
                className="h-3.5 w-3.5 rounded border-gray-300 text-primary focus:ring-primary accent-primary"
              />
              <span className="h-2.5 w-2.5 rounded-full bg-emerald-500 shrink-0" />
              <span className="font-medium text-foreground">Nhắc nhở & Hạn chót</span>
            </label>

            {onToggleFocusLogs && (
              <label className="flex items-center gap-2 cursor-pointer p-1.5 rounded-md hover:bg-muted/40 transition-colors text-xs">
                <input
                  type="checkbox"
                  checked={showFocusLogs}
                  onChange={onToggleFocusLogs}
                  className="h-3.5 w-3.5 rounded border-gray-300 text-primary focus:ring-primary accent-primary"
                />
                <span className="h-2.5 w-2.5 rounded-full bg-pink-500 shrink-0" />
                <span className="font-medium text-foreground">Nhật ký tập trung (Pomodoro)</span>
              </label>
            )}
          </div>

          {/* Layer 2: Project Calendars */}
          <div className="space-y-2 pt-2 border-t">
            <div className="flex items-center justify-between">
              <h4 className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
                LỊCH DỰ ÁN ({projects.length})
              </h4>
              {projects.length > 0 && (
                <button
                  type="button"
                  onClick={() => onToggleAllProjects(!isAllProjectsEnabled)}
                  className="text-[10px] text-primary hover:underline font-medium"
                >
                  {isAllProjectsEnabled ? "Bỏ chọn tất cả" : "Chọn tất cả"}
                </button>
              )}
            </div>

            <div className="space-y-1">
              {projects.map((proj) => {
                const isChecked = enabledProjectIds.includes(proj.id);
                return (
                  <label
                    key={proj.id}
                    className="flex items-center gap-2 cursor-pointer p-1.5 rounded-md hover:bg-muted/40 transition-colors text-xs"
                  >
                    <input
                      type="checkbox"
                      checked={isChecked}
                      onChange={() => onToggleProject(proj.id)}
                      className="h-3.5 w-3.5 rounded border-gray-300 accent-primary"
                    />
                    <span
                      className="h-2.5 w-2.5 rounded-full shrink-0"
                      style={{ backgroundColor: proj.color }}
                    />
                    <span className="truncate font-medium text-foreground">
                      {proj.name}
                    </span>
                  </label>
                );
              })}

              {projects.length === 0 && (
                <p className="text-[11px] text-muted-foreground italic px-1 py-1">
                  Chưa có lịch dự án nào.
                </p>
              )}
            </div>
          </div>
        </div>
      )}

      {/* TAB 2: UNSCHEDULED BACKLOG DRAWER */}
      {activeTab === "backlog" && (
        <div className="flex-1 min-h-0 flex flex-col gap-2.5">
          <p className="text-[11px] text-muted-foreground leading-normal px-0.5 shrink-0">
            Kéo thả công việc vào ô ngày/khung giờ trên lịch hoặc nhấn biểu tượng lịch để xếp nhanh.
          </p>

          {/* Inline Quick-Add Input for Backlog Queue (Pinned outside scroll container so focus ring never clips) */}
          {onQuickAddBacklogTask && (
            <form onSubmit={handleQuickAddSubmit} className="flex items-center gap-1.5 px-0.5 shrink-0">
              <div className="relative flex-1 min-w-0">
                <Input
                  value={quickTaskTitle}
                  onChange={(e) => setQuickTaskTitle(e.target.value)}
                  spellCheck={false}
                  autoComplete="off"
                  placeholder="Thêm việc vào hàng đợi..."
                  className="h-8 text-xs bg-background pl-2.5 pr-12"
                />
                <button
                  type="button"
                  onClick={() => setQuickTaskDuration((prev) => getNextDuration(prev))}
                  aria-label={`Chọn thời lượng dự kiến (${quickTaskDuration} phút)`}
                  className="absolute right-1.5 top-1/2 -translate-y-1/2 px-1.5 py-0.5 rounded text-[10px] font-semibold bg-muted hover:bg-primary/15 hover:text-primary text-muted-foreground transition-colors"
                  title="Nhấn để chọn thời lượng dự kiến (15p • 30p • 45p • 60p • 90p • 120p)"
                >
                  {quickTaskDuration}p
                </button>
              </div>
              <Button
                type="submit"
                size="sm"
                disabled={!quickTaskTitle.trim()}
                className="h-8 w-8 p-0 shrink-0"
                title="Thêm vào danh sách Chờ xếp lịch"
                aria-label="Thêm vào danh sách Chờ xếp lịch"
              >
                <Plus className="h-3.5 w-3.5" />
              </Button>
            </form>
          )}

          <div className="flex-1 min-h-0 overflow-y-auto px-0.5 pb-1 space-y-2">
            {/* Project Cards */}
            {unscheduledCards.length > 0 && (
              <div className="space-y-1.5">
                <span className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground px-1">
                  THẺ DỰ ÁN ({unscheduledCards.length})
                </span>
                {unscheduledCards.map((card) => {
                  const proj = projects.find((p) => p.id === card.project_id);
                  const cardColor = proj?.color || "#f59e0b";
                  const durationMinutes = Math.round((card.estimated_seconds || 3600) / 60);
                  return (
                    <DraggableBacklogItem
                      key={card.id}
                      id={card.id}
                      type="card"
                      title={card.title}
                      color={cardColor}
                      priority={card.priority}
                      durationMinutes={durationMinutes}
                      projectBadge={proj?.name || "Dự án"}
                      onQuickSchedule={
                        onQuickScheduleItem
                          ? () =>
                              onQuickScheduleItem({
                                type: "card",
                                id: card.id,
                                title: card.title,
                                durationMinutes,
                                color: cardColor,
                              })
                          : undefined
                      }
                      onDelete={
                        onDeleteBacklogItem
                          ? () =>
                              onDeleteBacklogItem({
                                type: "card",
                                id: card.id,
                                title: card.title,
                              })
                          : undefined
                      }
                      onCycleDuration={
                        onUpdateBacklogDuration
                          ? (nextDuration) =>
                              onUpdateBacklogDuration({
                                type: "card",
                                id: card.id,
                                durationMinutes: nextDuration,
                              })
                          : undefined
                      }
                    />
                  );
                })}
              </div>
            )}

            {/* Standalone Personal Tasks */}
            {unscheduledTasks.length > 0 && (
              <div className="space-y-1.5">
                <span className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground px-1">
                  VIỆC CÁ NHÂN ({unscheduledTasks.length})
                </span>
                {unscheduledTasks.map((task) => {
                  const proj = task.project_id
                    ? projects.find((p) => p.id === task.project_id)
                    : undefined;
                  const taskColor = proj?.color || "#10b981";
                  const durationMinutes = task.estimated_minutes || 30;
                  return (
                    <DraggableBacklogItem
                      key={task.id}
                      id={task.id}
                      type="task"
                      title={task.title}
                      color={taskColor}
                      priority={task.priority}
                      durationMinutes={durationMinutes}
                      projectBadge={proj?.name || "Cá nhân"}
                      onQuickSchedule={
                        onQuickScheduleItem
                          ? () =>
                              onQuickScheduleItem({
                                type: "task",
                                id: task.id,
                                title: task.title,
                                durationMinutes,
                                color: taskColor,
                              })
                          : undefined
                      }
                      onDelete={
                        onDeleteBacklogItem
                          ? () =>
                              onDeleteBacklogItem({
                                type: "task",
                                id: task.id,
                                title: task.title,
                              })
                          : undefined
                      }
                      onCycleDuration={
                        onUpdateBacklogDuration
                          ? (nextDuration) =>
                              onUpdateBacklogDuration({
                                type: "task",
                                id: task.id,
                                durationMinutes: nextDuration,
                              })
                          : undefined
                      }
                    />
                  );
                })}
              </div>
            )}

            {unscheduledCards.length === 0 && unscheduledTasks.length === 0 && (
              <div className="p-4 text-center border border-dashed rounded-lg text-muted-foreground text-xs">
                Không có công việc chờ xếp lịch.
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

