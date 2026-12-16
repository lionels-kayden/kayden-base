"use client";

import React, { useRef, useState } from "react";
import {
  Calendar as CalendarIcon,
  CheckSquare,
  ChevronLeft,
  ChevronRight,
  Sparkles,
  Plus,
  LayoutGrid,
  Columns,
  Clock,
  Send,
  Wand2,
  PanelLeft,
  RefreshCw,
  Download,
  Upload,
} from "lucide-react";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { CalendarViewMode } from "../hooks/use-unified-calendar";
import { format, startOfWeek, endOfWeek, addMinutes } from "date-fns";
import { vi } from "date-fns/locale";
import { quickNlpCreateAction } from "../actions";
import { parseVietnameseNaturalInput } from "@/lib/nlp/vi-parser";
import { isLocalDemoMode } from "@/lib/demo-mode";
import { appendStoredItem, DEMO_STORAGE_KEYS } from "@/lib/offline/local-persistence";
import { CalendarEvent, PersonalTask } from "@/types/database.types";
import { toast } from "sonner";
import { cn } from "@/lib/utils";

interface CalendarHeaderToolbarProps {
  currentView: CalendarViewMode;
  onViewChange: (view: CalendarViewMode) => void;
  selectedDate: Date;
  onGoToToday: () => void;
  onNextPeriod: () => void;
  onPrevPeriod: () => void;
  onOpenCreateModal: () => void;
  onOpenAutoTimeBlock?: () => void;
  onSyncGoogleCalendar?: () => void;
  isSyncingGoogle?: boolean;
  onExportIcs?: () => void;
  onImportIcsFile?: (file: File) => void;
  backlogCount?: number;
  onItemCreated?: (itemType?: "event" | "scheduled_task" | "backlog_task") => void;
  isSidebarOpen?: boolean;
  onToggleSidebar?: () => void;
}

export function CalendarHeaderToolbar({
  currentView,
  onViewChange,
  selectedDate,
  onGoToToday,
  onNextPeriod,
  onPrevPeriod,
  onOpenCreateModal,
  onOpenAutoTimeBlock,
  onSyncGoogleCalendar,
  isSyncingGoogle = false,
  onExportIcs,
  onImportIcsFile,
  backlogCount = 0,
  onItemCreated,
  isSidebarOpen = false,
  onToggleSidebar,
}: CalendarHeaderToolbarProps) {
  const icsInputRef = useRef<HTMLInputElement | null>(null);
  const [nlpText, setNlpText] = useState("");
  const [nlpMode, setNlpMode] = useState<"event" | "task">("event");
  const [isSubmittingNlp, setIsSubmittingNlp] = useState(false);

  // Period label formatting
  let periodLabel = "";
  if (currentView === "month") {
    periodLabel = format(selectedDate, "MMMM 'năm' yyyy", { locale: vi });
    periodLabel = periodLabel.charAt(0).toUpperCase() + periodLabel.slice(1);
  } else if (currentView === "week") {
    const s = startOfWeek(selectedDate, { weekStartsOn: 1 });
    const e = endOfWeek(selectedDate, { weekStartsOn: 1 });
    periodLabel = `Tuần ${format(s, "w", { locale: vi })} (${format(s, "dd/MM")} - ${format(e, "dd/MM/yyyy")})`;
  } else {
    periodLabel = format(selectedDate, "EEEE, 'ngày' dd 'tháng' MM, yyyy", { locale: vi });
    periodLabel = periodLabel.charAt(0).toUpperCase() + periodLabel.slice(1);
  }

  const handleNlpSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!nlpText.trim() || isSubmittingNlp) return;

    const text = nlpText.trim();
    const parsed = parseVietnameseNaturalInput(text, new Date(), { stripMoney: false });

    // Explicit mode chosen by user — NEVER guesses Event vs Task from arbitrary keywords!
    if (nlpMode === "event") {
      // If user omitted date/time when explicitly adding an Event, schedule at 09:00 on selectedDate
      const resolvedStart = parsed.date
        ? parsed.date
        : new Date(
            selectedDate.getFullYear(),
            selectedDate.getMonth(),
            selectedDate.getDate(),
            9,
            0,
            0,
            0
          );

      if (isLocalDemoMode()) {
        const startTime = resolvedStart.toISOString();
        const endTime = addMinutes(resolvedStart, 60).toISOString();
        const newEvent: CalendarEvent = {
          id: `ev-${Date.now()}`,
          user_id: "demo-user",
          project_id: null,
          card_id: null,
          task_id: null,
          title: parsed.cleanedDescription || text,
          description: "",
          start_time: startTime,
          end_time: endTime,
          is_all_day: false,
          color: "#3b82f6",
          location: null,
          google_calendar_event_id: null,
          sync_status: "local",
          created_at: new Date().toISOString(),
          updated_at: new Date().toISOString(),
        };
        appendStoredItem(DEMO_STORAGE_KEYS.CALENDAR_EVENTS, newEvent, false);
        toast.success(
          `Đã tạo sự kiện "${newEvent.title}" lúc ${format(resolvedStart, "HH:mm, dd/MM")}!`
        );
        setNlpText("");
        onItemCreated?.("event");
        return;
      }

      try {
        setIsSubmittingNlp(true);
        const res = await quickNlpCreateAction(
          text,
          "event",
          undefined,
          resolvedStart.toISOString()
        );
        if (!res.success) {
          toast.error(res.error || "Không thể tạo sự kiện lịch.");
          return;
        }
        toast.success(
          `Đã tạo sự kiện "${res.event?.title || text}" lúc ${format(resolvedStart, "HH:mm, dd/MM")}!`
        );
        setNlpText("");
        onItemCreated?.("event");
      } catch {
        toast.error("Lỗi khi tạo sự kiện lịch.");
      } finally {
        setIsSubmittingNlp(false);
      }
      return;
    }

    // Explicit Task mode: creates a PersonalTask (scheduled if date/time mentioned, else backlog)
    const dueDateIso = parsed.date ? parsed.date.toISOString() : null;
    if (isLocalDemoMode()) {
      const newTask: PersonalTask = {
        id: `task-${Date.now()}`,
        user_id: "demo-user",
        project_id: null,
        title: parsed.cleanedDescription || text,
        description: "",
        status: "todo",
        priority: "medium",
        due_date: dueDateIso,
        reminder_at: null,
        estimated_minutes: 30,
        is_recurring: false,
        recurrence_rule: null,
        google_calendar_event_id: null,
        completed_at: null,
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      };
      appendStoredItem(DEMO_STORAGE_KEYS.CALENDAR_TASKS, newTask, true);
      if (dueDateIso) {
        toast.success(
          `Đã thêm nhiệm vụ "${newTask.title}" (hạn ${format(parsed.date!, "HH:mm, dd/MM")})!`
        );
        onItemCreated?.("scheduled_task");
      } else {
        toast.success(`Đã thêm nhiệm vụ "${newTask.title}" vào danh sách Chờ xếp lịch!`);
        onItemCreated?.("backlog_task");
      }
      setNlpText("");
      return;
    }

    try {
      setIsSubmittingNlp(true);
      const res = await quickNlpCreateAction(text, "task", undefined, dueDateIso);
      if (!res.success) {
        toast.error(res.error || "Không thể tạo nhiệm vụ.");
        return;
      }
      const createdType: "scheduled_task" | "backlog_task" = res.task?.due_date
        ? "scheduled_task"
        : "backlog_task";
      toast.success(
        res.task?.due_date
          ? `Đã thêm nhiệm vụ: "${res.task?.title}"`
          : `Đã thêm nhiệm vụ "${res.task?.title}" vào Chờ xếp lịch!`
      );
      setNlpText("");
      onItemCreated?.(createdType);
    } catch {
      toast.error("Lỗi khi tạo nhiệm vụ cá nhân.");
    } finally {
      setIsSubmittingNlp(false);
    }
  };

  return (
    <div className="flex flex-col 2xl:flex-row 2xl:items-center justify-between gap-2.5 p-2.5 rounded-xl border bg-card/60 shadow-xs shrink-0">
      {/* Row 1 (on laptops) / Inline Left+Right (on ultrawide) */}
      <div className="flex flex-wrap items-center justify-between gap-2 2xl:contents">
        {/* Left: Navigation and Period Title */}
        <div className="flex items-center gap-1.5 min-w-0 flex-1">
          {onToggleSidebar && (
            <Button
              variant={isSidebarOpen ? "secondary" : "outline"}
              size="sm"
              onClick={onToggleSidebar}
              className="h-8 px-2 text-xs gap-1 lg:hidden shrink-0"
              aria-label={
                isSidebarOpen
                  ? "Ẩn thanh lớp lịch và chờ xếp lịch"
                  : "Mở thanh lớp lịch và chờ xếp lịch"
              }
              aria-expanded={isSidebarOpen}
              title="Lớp lịch & Chờ xếp lịch"
            >
              <PanelLeft className="h-3.5 w-3.5" />
              {backlogCount > 0 && (
                <span className="text-[10px] font-bold">{backlogCount}</span>
              )}
            </Button>
          )}

          <Button
            variant="outline"
            size="sm"
            onClick={onGoToToday}
            className="h-8 text-xs font-semibold px-2.5 shrink-0"
          >
            Hôm nay
          </Button>

          <div className="flex items-center shrink-0">
            <Button
              variant="ghost"
              size="sm"
              onClick={onPrevPeriod}
              className="h-8 w-8 p-0"
              title="Kỳ trước"
              aria-label="Kỳ trước"
            >
              <ChevronLeft className="h-4 w-4" />
            </Button>
            <Button
              variant="ghost"
              size="sm"
              onClick={onNextPeriod}
              className="h-8 w-8 p-0"
              title="Kỳ sau"
              aria-label="Kỳ sau"
            >
              <ChevronRight className="h-4 w-4" />
            </Button>
          </div>

          <h2
            className="text-sm sm:text-base font-bold text-foreground truncate min-w-0 flex-1 pl-1"
            title={periodLabel}
          >
            {periodLabel}
          </h2>
        </div>

        {/* Right: View Mode Switcher & Action Triggers */}
        <div className="flex flex-wrap items-center justify-between sm:justify-end gap-1.5 sm:gap-2 w-full sm:w-auto 2xl:order-3">
          <div className="flex items-center rounded-lg border bg-muted/40 p-0.5 text-xs">
            <button
              type="button"
              onClick={() => onViewChange("month")}
              className={cn(
                "px-2 sm:px-2.5 py-1 rounded-md font-medium transition-all flex items-center gap-1 whitespace-nowrap focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/30",
                currentView === "month"
                  ? "bg-white dark:bg-background text-blue-600 dark:text-blue-400 shadow-sm font-semibold"
                  : "text-muted-foreground hover:text-foreground"
              )}
            >
              <LayoutGrid className="h-3 w-3" />
              <span>Tháng</span>
            </button>
            <button
              type="button"
              onClick={() => onViewChange("week")}
              className={cn(
                "px-2 sm:px-2.5 py-1 rounded-md font-medium transition-all flex items-center gap-1 whitespace-nowrap focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/30",
                currentView === "week"
                  ? "bg-white dark:bg-background text-blue-600 dark:text-blue-400 shadow-sm font-semibold"
                  : "text-muted-foreground hover:text-foreground"
              )}
            >
              <Columns className="h-3 w-3" />
              <span>Tuần</span>
            </button>
            <button
              type="button"
              onClick={() => onViewChange("day")}
              title="Chế độ Ngày (Time-blocking)"
              className={cn(
                "px-2 sm:px-2.5 py-1 rounded-md font-medium transition-all flex items-center gap-1 whitespace-nowrap focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/30",
                currentView === "day"
                  ? "bg-white dark:bg-background text-blue-600 dark:text-blue-400 shadow-sm font-semibold"
                  : "text-muted-foreground hover:text-foreground"
              )}
            >
              <Clock className="h-3 w-3" />
              <span>Ngày</span>
            </button>
          </div>

          {onSyncGoogleCalendar && (
            <Button
              variant="outline"
              size="sm"
              onClick={onSyncGoogleCalendar}
              disabled={isSyncingGoogle}
              className="h-8 w-8 p-0 md:w-auto md:px-2.5 text-xs gap-1.5 whitespace-nowrap shrink-0"
              title="Đồng bộ 2 chiều với Google Calendar"
              aria-label="Đồng bộ Google Calendar"
            >
              <RefreshCw className={cn("h-3.5 w-3.5", isSyncingGoogle && "animate-spin text-primary")} />
              <span className="hidden md:inline">
                {isSyncingGoogle ? "Đang đồng bộ..." : "Google Calendar"}
              </span>
            </Button>
          )}

          {(onExportIcs || onImportIcsFile) && (
            <>
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button
                    variant="outline"
                    size="sm"
                    className="h-8 w-8 p-0 md:w-auto md:px-2.5 text-xs gap-1 whitespace-nowrap shrink-0"
                    title="Nhập / Xuất tệp iCalendar (.ics)"
                    aria-label="Nhập hoặc xuất lịch .ics"
                  >
                    <Download className="h-3.5 w-3.5 text-muted-foreground" />
                    <span className="hidden md:inline">.ics</span>
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="w-48">
                  {onImportIcsFile && (
                    <DropdownMenuItem
                      onClick={() => icsInputRef.current?.click()}
                      className="text-xs gap-2 cursor-pointer"
                    >
                      <Upload className="h-3.5 w-3.5 text-primary" />
                      <span>Nhập tệp .ics (Apple / Outlook)</span>
                    </DropdownMenuItem>
                  )}
                  {onExportIcs && (
                    <DropdownMenuItem
                      onClick={onExportIcs}
                      className="text-xs gap-2 cursor-pointer"
                    >
                      <Download className="h-3.5 w-3.5 text-emerald-500" />
                      <span>Xuất lịch hiện tại (.ics)</span>
                    </DropdownMenuItem>
                  )}
                </DropdownMenuContent>
              </DropdownMenu>
              {onImportIcsFile && (
                <input
                  ref={icsInputRef}
                  type="file"
                  accept=".ics,text/calendar"
                  className="hidden"
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    if (file) onImportIcsFile(file);
                    e.currentTarget.value = "";
                  }}
                />
              )}
            </>
          )}

          {onOpenAutoTimeBlock && (
            <Button
              variant="outline"
              size="sm"
              onClick={onOpenAutoTimeBlock}
              className="h-8 w-8 p-0 sm:w-auto sm:px-2.5 text-xs gap-1.5 border-primary/30 text-primary hover:bg-primary/10 whitespace-nowrap shrink-0"
              title="Tự động tìm giờ trống và xếp lịch các đầu việc Backlog"
              aria-label="Tự động xếp lịch"
            >
              <Wand2 className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">
                Tự xếp lịch{backlogCount > 0 ? ` (${backlogCount})` : ""}
              </span>
            </Button>
          )}

          <Button
            size="sm"
            onClick={onOpenCreateModal}
            className="h-8 w-8 p-0 sm:w-auto sm:px-2.5 text-xs gap-1.5 whitespace-nowrap shrink-0"
            aria-label="Tạo sự kiện mới"
          >
            <Plus className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">Sự kiện mới</span>
          </Button>
        </div>
      </div>

      {/* Explicit Mode Natural Language Quick Command Input Bar */}
      <form
        onSubmit={handleNlpSubmit}
        className="flex flex-col sm:flex-row sm:items-center gap-1.5 w-full 2xl:flex-1 2xl:max-w-xl 2xl:order-2"
      >
        <div
          className="inline-flex items-center self-start sm:self-auto rounded-lg border bg-muted/40 p-0.5 text-[11px] shrink-0"
          role="group"
          aria-label="Chọn loại tạo nhanh"
        >
          <button
            type="button"
            onClick={() => setNlpMode("event")}
            className={cn(
              "px-2 py-1 rounded-md font-medium transition-all flex items-center gap-1 whitespace-nowrap",
              nlpMode === "event"
                ? "bg-white dark:bg-background text-blue-600 dark:text-blue-400 shadow-sm font-semibold"
                : "text-muted-foreground hover:text-foreground"
            )}
          >
            <CalendarIcon className="h-3 w-3" />
            <span>Sự kiện</span>
          </button>
          <button
            type="button"
            onClick={() => setNlpMode("task")}
            className={cn(
              "px-2 py-1 rounded-md font-medium transition-all flex items-center gap-1 whitespace-nowrap",
              nlpMode === "task"
                ? "bg-white dark:bg-background text-emerald-600 dark:text-emerald-400 shadow-sm font-semibold"
                : "text-muted-foreground hover:text-foreground"
            )}
          >
            <CheckSquare className="h-3 w-3" />
            <span>Nhiệm vụ</span>
          </button>
        </div>

        <div className="flex items-center gap-1.5 flex-1 min-w-0">
          <div className="relative flex-1 min-w-0">
            <Sparkles className="absolute left-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-primary pointer-events-none" />
            <Input
              value={nlpText}
              onChange={(e) => setNlpText(e.target.value)}
              spellCheck={false}
              autoComplete="off"
              placeholder={
                nlpMode === "event"
                  ? "Lệnh NLP Sự kiện: 'Đi khám răng 15h mai', 'Bay Hà Nội thứ 6 8h'..."
                  : "Lệnh NLP Nhiệm vụ: 'Nộp báo cáo thứ 6', 'Đọc 2 chương sách'..."
              }
              className="h-8 pl-8 pr-2.5 text-xs bg-background"
            />
          </div>
          <Button
            type="submit"
            size="sm"
            disabled={isSubmittingNlp || !nlpText.trim()}
            className="h-8 px-3 text-xs gap-1 shrink-0"
          >
            <Send className="h-3 w-3" />
            <span>{nlpMode === "event" ? "Thêm lịch" : "Thêm việc"}</span>
          </Button>
        </div>
      </form>
    </div>
  );
}

