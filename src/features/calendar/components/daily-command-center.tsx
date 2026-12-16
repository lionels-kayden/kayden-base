"use client";

import React, { useState, useMemo, useEffect } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  Calendar as CalendarIcon,
  CheckCircle2,
  Clock,
  Coins,
  FileText,
  Flame,
  FolderKanban,
  Play,
  Plus,
  RotateCw,
  Send,
  Sparkles,
  Square,
  CheckSquare,
  AlertCircle,
  Timer,
  Zap,
} from "lucide-react";
import {
  Project,
  PersonalTask,
  KanbanCardWithDetails,
  CalendarEvent,
  TaskPriority,
  TaskStatus,
} from "@/types/database.types";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Progress } from "@/components/ui/progress";
import { parseVietnameseNaturalInput } from "@/lib/nlp/vi-parser";
import { formatCurrency } from "@/lib/currency/exchange-rate";
import {
  createPersonalTaskAction,
  quickNlpCreateAction,
  toggleTaskStatusAction,
} from "../actions";
import { updateCardDetailsAction } from "@/features/boards/actions";
import {
  format,
  isToday,
  isPast,
  isValid,
  parseISO,
  startOfDay,
  endOfDay,
  addDays,
  addMonths,
  addMinutes,
} from "date-fns";
import { vi } from "date-fns/locale";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { isLocalDemoMode } from "@/lib/demo-mode";
import {
  updateStoredItem,
  appendStoredItem,
  DEMO_STORAGE_KEYS,
} from "@/lib/offline/local-persistence";
import { usePomodoroStore } from "@/features/pomodoro/store/use-pomodoro-store";

interface DailyCommandCenterProps {
  todayCards: KanbanCardWithDetails[];
  todayTasks: PersonalTask[];
  todayEvents: CalendarEvent[];
  projects: Project[];
  onDataRefresh?: () => void;
  onToggleTask?: (task: PersonalTask) => Promise<boolean | void> | void;
  onToggleCard?: (card: KanbanCardWithDetails) => Promise<boolean | void> | void;
  onQuickCreateTask?: (task: PersonalTask) => void;
  onQuickCreateEvent?: (event: CalendarEvent) => void;
}

export function DailyCommandCenter({
  todayCards,
  todayTasks,
  todayEvents,
  projects,
  onDataRefresh,
  onToggleTask,
  onToggleCard,
  onQuickCreateTask,
  onQuickCreateEvent,
}: DailyCommandCenterProps) {
  // NLP Quick Input State (mounted guard prevents SSR/client relative-date hydration mismatch)
  const router = useRouter();
  const [mounted, setMounted] = useState(false);
  const togglingIdsRef = React.useRef<Set<string>>(new Set());
  const [nlpText, setNlpText] = useState("");
  const [nlpMode, setNlpMode] = useState<"task" | "event">("task");
  const [isSubmittingNlp, setIsSubmittingNlp] = useState(false);

  // Dedicated inline quick-add inside "Nhiệm Vụ Cá Nhân" column
  const [inlineTaskTitle, setInlineTaskTitle] = useState("");
  const [isAddingInlineTask, setIsAddingInlineTask] = useState(false);

  useEffect(() => {
    setMounted(true);
  }, []);

  const parsedPreview = useMemo(
    () =>
      mounted && nlpText.trim()
        ? parseVietnameseNaturalInput(nlpText, new Date(), {
            stripMoney: nlpMode !== "task",
          })
        : { rawText: nlpText, cleanedDescription: nlpText, date: null, money: null },
    [mounted, nlpText, nlpMode]
  );

  // Task filter tab
  const [taskTab, setTaskTab] = useState<"today" | "overdue" | "all">("today");

  const projectMap = useMemo(() => {
    const map = new Map<string, Project>();
    projects.forEach((p) => map.set(p.id, p));
    return map;
  }, [projects]);

  const handleNlpChange = (val: string) => {
    setNlpText(val);
  };

  const handleStartQuickFocus = (
    e: React.MouseEvent,
    target: {
      title: string;
      projectId: string | null;
      cardId: string | null;
      taskId: string | null;
    }
  ) => {
    e.stopPropagation();
    const store = usePomodoroStore.getState();
    const isSameRunning =
      store.status === "running" &&
      store.linkedTarget?.cardId === target.cardId &&
      store.linkedTarget?.taskId === target.taskId;
    if (!isSameRunning) {
      if (
        store.mode === "short_break" ||
        store.mode === "long_break" ||
        store.linkedTarget?.cardId !== target.cardId ||
        store.linkedTarget?.taskId !== target.taskId
      ) {
        store.switchMode("pomodoro");
      }
      store.setLinkedTarget(target);
      store.start();
    }
    const studioHref = target.cardId
      ? `/pomodoro?cardId=${encodeURIComponent(target.cardId)}`
      : target.taskId
        ? `/pomodoro?taskId=${encodeURIComponent(target.taskId)}`
        : "/pomodoro";
    toast.success(`Đang tập trung: "${target.title}"`, {
      action: {
        label: "Mở Studio",
        onClick: () => router.push(studioHref),
      },
    });
  };

  const handleInlineQuickTaskSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const raw = inlineTaskTitle.trim();
    if (!raw || isAddingInlineTask) return;

    const parsed = parseVietnameseNaturalInput(raw, new Date(), { stripMoney: false });
    const dueDateIso = parsed.date ? parsed.date.toISOString() : null;
    const finalTitle = parsed.date && parsed.cleanedDescription ? parsed.cleanedDescription : raw;

    if (isLocalDemoMode()) {
      const nowIso = new Date().toISOString();
      const newTask: PersonalTask = {
        id: `task-${crypto.randomUUID()}`,
        user_id: "demo-user",
        project_id: null,
        title: finalTitle,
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
        created_at: nowIso,
        updated_at: nowIso,
      };
      if (onQuickCreateTask) {
        onQuickCreateTask(newTask);
      } else {
        appendStoredItem(DEMO_STORAGE_KEYS.CALENDAR_TASKS, newTask, true);
        onDataRefresh?.();
      }
      setInlineTaskTitle("");
      toast.success(`Đã thêm nhiệm vụ cá nhân: "${newTask.title}"`);
      return;
    }

    setIsAddingInlineTask(true);
    try {
      const res = await createPersonalTaskAction({
        title: finalTitle,
        description: "",
        project_id: null,
        status: "todo",
        priority: "medium",
        due_date: dueDateIso,
        estimated_minutes: 30,
        is_recurring: false,
      });
      if (!res.success || !res.task) {
        toast.error(res.error || "Không thể thêm nhiệm vụ cá nhân.");
        return;
      }
      setInlineTaskTitle("");
      toast.success(`Đã thêm nhiệm vụ cá nhân: "${res.task.title}"`);
      onDataRefresh?.();
    } catch {
      toast.error("Lỗi khi thêm nhiệm vụ cá nhân.");
    } finally {
      setIsAddingInlineTask(false);
    }
  };

  const handleNlpSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!nlpText.trim() || isSubmittingNlp) return;

    const text = nlpText.trim();
    // Respect explicit user-selected mode (no fragile keyword guessing!)
    const isEvent = nlpMode === "event";

    if (isLocalDemoMode()) {
      if (isEvent) {
        const startTime = parsedPreview.date ? parsedPreview.date.toISOString() : new Date().toISOString();
        const endTime = addMinutes(new Date(startTime), 60).toISOString();
        const newEvent: CalendarEvent = {
          id: `ev-${crypto.randomUUID()}`,
          user_id: "demo-user",
          project_id: null,
          card_id: null,
          task_id: null,
          title: parsedPreview.cleanedDescription || text,
          description: "",
          start_time: startTime,
          end_time: endTime,
          is_all_day: !parsedPreview.date,
          color: "#3b82f6",
          location: null,
          google_calendar_event_id: null,
          sync_status: "local",
          created_at: new Date().toISOString(),
          updated_at: new Date().toISOString(),
        };
        if (onQuickCreateEvent) {
          onQuickCreateEvent(newEvent);
        } else {
          appendStoredItem(DEMO_STORAGE_KEYS.CALENDAR_EVENTS, newEvent, false);
          onDataRefresh?.();
        }
        toast.success(`Đã tạo sự kiện lịch: "${newEvent.title}"`);
      } else {
        const dueDateIso = parsedPreview.date ? parsedPreview.date.toISOString() : null;
        const newTask: PersonalTask = {
          id: `task-${crypto.randomUUID()}`,
          user_id: "demo-user",
          project_id: null,
          title: parsedPreview.cleanedDescription || text,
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
        if (onQuickCreateTask) {
          onQuickCreateTask(newTask);
        } else {
          appendStoredItem(DEMO_STORAGE_KEYS.CALENDAR_TASKS, newTask, true);
          onDataRefresh?.();
        }
        toast.success(`Đã tạo nhiệm vụ cá nhân: "${newTask.title}"`);
      }
      setNlpText("");
      return;
    }

    try {
      setIsSubmittingNlp(true);
      const res = await quickNlpCreateAction(
        text,
        isEvent ? "event" : "task",
        undefined,
        parsedPreview.date ? parsedPreview.date.toISOString() : null
      );

      if (!res.success) {
        toast.error(res.error || "Không thể phân tích câu lệnh.");
        return;
      }

      toast.success(
        res.itemType === "event"
          ? `Đã tạo sự kiện lịch: "${res.event?.title}"`
          : `Đã tạo nhiệm vụ cá nhân: "${res.task?.title}"`
      );
      setNlpText("");
      onDataRefresh?.();
    } catch {
      toast.error("Lỗi khi gửi lệnh.");
    } finally {
      setIsSubmittingNlp(false);
    }
  };

  const handleToggleCardComplete = async (card: KanbanCardWithDetails) => {
    if (togglingIdsRef.current.has(card.id)) return;
    togglingIdsRef.current.add(card.id);
    try {
      const nextVal = !card.is_completed;
      if (onToggleCard) {
        const ok = await onToggleCard(card);
        if (ok === false) return;
      } else if (isLocalDemoMode()) {
        updateStoredItem<KanbanCardWithDetails>(DEMO_STORAGE_KEYS.BOARDS_CARDS, card.id, {
          is_completed: nextVal,
          updated_at: new Date().toISOString(),
        });
        onDataRefresh?.();
      } else {
        try {
          const res = await updateCardDetailsAction(card.id, { is_completed: nextVal });
          if (!res.success) {
            toast.error(res.error || "Không thể cập nhật thẻ.");
            return;
          }
          onDataRefresh?.();
        } catch {
          toast.error("Không thể cập nhật thẻ.");
          return;
        }
      }

      toast.success(nextVal ? "Đã hoàn thành thẻ dự án!" : "Đã mở lại thẻ dự án.");
    } finally {
      togglingIdsRef.current.delete(card.id);
    }
  };

  const handleToggleTaskComplete = async (task: PersonalTask) => {
    if (togglingIdsRef.current.has(task.id)) return;
    togglingIdsRef.current.add(task.id);
    try {
      const nextStatus: TaskStatus = task.status === "done" ? "todo" : "done";
      const nextCompletedAt = nextStatus === "done" ? new Date().toISOString() : null;

      if (onToggleTask) {
        const ok = await onToggleTask(task);
        if (ok === false) return;
      } else if (isLocalDemoMode()) {
        updateStoredItem<PersonalTask>(DEMO_STORAGE_KEYS.CALENDAR_TASKS, task.id, {
          status: nextStatus,
          completed_at: nextCompletedAt,
          is_recurring: nextStatus === "done" && task.is_recurring ? false : task.is_recurring,
          updated_at: new Date().toISOString(),
        });

        // Spawn next recurring instance in Local Demo Mode
        if (nextStatus === "done" && task.is_recurring && task.recurrence_rule) {
          const now = new Date();
          const baseDate = task.due_date ? parseISO(task.due_date) : now;
          let validBase = isValid(baseDate) ? baseDate : now;
          if (validBase < startOfDay(now)) {
            validBase = new Date(
              now.getFullYear(),
              now.getMonth(),
              now.getDate(),
              validBase.getHours(),
              validBase.getMinutes(),
              0,
              0
            );
          }
          let nextDue = addDays(validBase, 1);
          if (task.recurrence_rule === "weekdays") {
            while (nextDue.getDay() === 0 || nextDue.getDay() === 6) {
              nextDue = addDays(nextDue, 1);
            }
          } else if (task.recurrence_rule === "weekly") {
            nextDue = addDays(validBase, 7);
          } else if (task.recurrence_rule === "monthly") {
            nextDue = addMonths(validBase, 1);
          }
          const nowIso = now.toISOString();
          appendStoredItem<PersonalTask>(
            DEMO_STORAGE_KEYS.CALENDAR_TASKS,
            {
              ...task,
              id: `task-rec-${crypto.randomUUID()}`,
              status: "todo",
              due_date: nextDue.toISOString(),
              reminder_at: null,
              google_calendar_event_id: null,
              completed_at: null,
              is_recurring: true,
              created_at: nowIso,
              updated_at: nowIso,
            },
            true
          );
        }

        onDataRefresh?.();
      } else {
        try {
          const res = await toggleTaskStatusAction(task.id, task.status);
          if (!res.success) {
            toast.error(res.error || "Không thể cập nhật công việc.");
            return;
          }
          onDataRefresh?.();
        } catch {
          toast.error("Không thể cập nhật công việc.");
          return;
        }
      }

      toast.success(
        nextStatus === "done"
          ? task.is_recurring
            ? "Đã hoàn thành công việc và tự động lên lịch kỳ kế tiếp!"
            : "Đã hoàn thành nhiệm vụ!"
          : "Đã mở lại nhiệm vụ."
      );
    } finally {
      togglingIdsRef.current.delete(task.id);
    }
  };

  // Filter tasks for column 2 (gate isToday/isPast behind client mounted to prevent SSR hydration mismatch)
  const filteredTasks = useMemo(() => {
    return todayTasks.filter((task) => {
      if (taskTab === "all") return true;

      // Overdue filter: has due_date in the past (before today) and is not done
      if (taskTab === "overdue") {
        if (!mounted || !task.due_date) return false;
        try {
          const d = parseISO(task.due_date);
          return isValid(d) && isPast(d) && !isToday(d) && task.status !== "done";
        } catch {
          return false;
        }
      }

      // Today filter:
      // 1. Due today
      // 2. Completed today (so user sees their progress with green check & strikethrough)
      // 3. No due date AND still open (unscheduled/daily backlog)
      if (!mounted) return !task.due_date && task.status !== "done";
      if (!task.due_date) {
        if (task.status !== "done") return true;
        if (task.completed_at) {
          const completedDate = parseISO(task.completed_at);
          return isValid(completedDate) && isToday(completedDate);
        }
        return false;
      }
      try {
        const d = parseISO(task.due_date);
        if (isValid(d) && isToday(d)) return true;
        if (task.completed_at) {
          const completedDate = parseISO(task.completed_at);
          if (isValid(completedDate) && isToday(completedDate)) return true;
        }
        return false;
      } catch {
        return false;
      }
    });
  }, [todayTasks, taskTab, mounted]);

  // Today time-blocked events filtered to overlap today and sorted by start time
  const sortedTodayEvents = useMemo(() => {
    if (!mounted) return [];
    const now = new Date();
    const todayStart = startOfDay(now);
    const todayEnd = endOfDay(now);
    return todayEvents
      .filter((ev) => {
        const start = parseISO(ev.start_time);
        const end = parseISO(ev.end_time);
        if (!isValid(start)) return false;
        const validEnd = isValid(end) && end >= start ? end : start;
        return start <= todayEnd && validEnd >= todayStart;
      })
      .sort(
        (a, b) => new Date(a.start_time).getTime() - new Date(b.start_time).getTime()
      );
  }, [todayEvents, mounted]);

  // Stats calculation aligned with the "Hôm nay" list (due today, completed today, or open unscheduled backlog)
  const { totalTasksCount, completedTasksCount, todayTaskProgress } = useMemo(() => {
    if (!mounted) {
      return { totalTasksCount: 0, completedTasksCount: 0, todayTaskProgress: 0 };
    }
    const todayRelevant = todayTasks.filter((t) => {
      if (!t.due_date && t.status !== "done") return true;
      if (t.due_date) {
        const d = parseISO(t.due_date);
        if (isValid(d) && isToday(d)) return true;
      }
      if (t.completed_at) {
        const c = parseISO(t.completed_at);
        if (isValid(c) && isToday(c)) return true;
      }
      return false;
    });
    const total = todayRelevant.length;
    const completed = todayRelevant.filter((t) => t.status === "done").length;
    const progress = total > 0 ? Math.round((completed / total) * 100) : 0;
    return { totalTasksCount: total, completedTasksCount: completed, todayTaskProgress: progress };
  }, [todayTasks, mounted]);

  return (
    <div className="space-y-6 max-w-7xl mx-auto">
      {/* 1. Header & Quick NLP Command Bar */}
      <div className="rounded-2xl border bg-gradient-to-r from-blue-500/10 via-background to-emerald-500/10 p-5 shadow-xs space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-2xl font-extrabold tracking-tight flex items-center gap-2">
              <Zap className="h-6 w-6 text-primary fill-primary" />
              <span>Trung tâm Điều khiển Hằng ngày (Daily Command Center)</span>
            </h1>
            <p className="text-xs text-muted-foreground mt-0.5">
              Tổng hợp Thẻ dự án, Nhiệm vụ cá nhân, Lịch trình Time-blocking và Tập trung sâu.
            </p>
          </div>

          <div className="flex items-center gap-3">
            <div className="text-right">
              <p className="text-xs text-muted-foreground">Tiến độ hôm nay</p>
              <p className="text-sm font-bold font-mono text-primary">
                {completedTasksCount}/{totalTasksCount} việc ({todayTaskProgress}%)
              </p>
            </div>
            <div className="w-24">
              <Progress value={todayTaskProgress} className="h-2" />
            </div>
          </div>
        </div>

        {/* Natural Language Smart Input Bar with Explicit Type Toggle */}
        <form onSubmit={handleNlpSubmit} className="space-y-2">
          <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
            <div
              className="inline-flex items-center rounded-lg border bg-background/80 p-1 text-xs shrink-0 self-start sm:self-auto"
              role="group"
              aria-label="Chọn loại mục tạo nhanh"
            >
              <button
                type="button"
                aria-pressed={nlpMode === "task"}
                onClick={() => setNlpMode("task")}
                className={cn(
                  "px-2.5 py-1.5 rounded-md font-medium transition-all flex items-center gap-1.5 whitespace-nowrap",
                  nlpMode === "task"
                    ? "bg-emerald-500/15 text-emerald-700 dark:text-emerald-400 font-semibold shadow-xs"
                    : "text-muted-foreground hover:text-foreground"
                )}
              >
                <CheckSquare className="h-3.5 w-3.5" />
                <span>Nhiệm vụ</span>
              </button>
              <button
                type="button"
                aria-pressed={nlpMode === "event"}
                onClick={() => setNlpMode("event")}
                className={cn(
                  "px-2.5 py-1.5 rounded-md font-medium transition-all flex items-center gap-1.5 whitespace-nowrap",
                  nlpMode === "event"
                    ? "bg-blue-500/15 text-blue-700 dark:text-blue-400 font-semibold shadow-xs"
                    : "text-muted-foreground hover:text-foreground"
                )}
              >
                <CalendarIcon className="h-3.5 w-3.5" />
                <span>Lịch hẹn</span>
              </button>
            </div>

            <div className="relative flex items-center flex-1 min-w-0">
              <Sparkles className="absolute left-3.5 h-4 w-4 text-primary animate-pulse pointer-events-none" />
              <Input
                value={nlpText}
                onChange={(e) => handleNlpChange(e.target.value)}
                spellCheck={false}
                autoComplete="off"
                placeholder={
                  nlpMode === "task"
                    ? "Thêm nhiệm vụ cá nhân: 'Nộp báo cáo thuế chiều mai 15h', 'Đọc sách 30p'..."
                    : "Thêm lịch hẹn: 'Đi khám răng 15h mai', 'Bay Hà Nội thứ 6 8h'..."
                }
                className="pl-10 pr-28 h-11 text-xs sm:text-sm bg-background/90 shadow-xs"
              />
              <Button
                type="submit"
                size="sm"
                disabled={isSubmittingNlp || !nlpText.trim()}
                className="absolute right-1.5 h-8 text-xs px-3 gap-1.5"
              >
                <Send className="h-3.5 w-3.5" />
                <span>{nlpMode === "task" ? "Thêm việc" : "Thêm lịch"}</span>
              </Button>
            </div>
          </div>

          {/* Live NLP Parsed Preview Badges */}
          {mounted && nlpText.trim() && (
            <div className="flex flex-wrap items-center gap-2 px-1 text-xs text-muted-foreground">
              <span className="font-semibold text-foreground">Phân tích:</span>
              {parsedPreview.cleanedDescription && (
                <Badge variant="secondary" className="text-[11px] h-5 font-normal">
                  Tiêu đề: <b className="ml-1 text-foreground">{parsedPreview.cleanedDescription}</b>
                </Badge>
              )}
              {parsedPreview.date && (
                <Badge variant="outline" className="text-[11px] h-5 text-blue-600 dark:text-blue-400 border-blue-500/30">
                  <Clock className="h-3 w-3 mr-1" />
                  {format(parsedPreview.date, "HH:mm, dd/MM/yyyy", { locale: vi })}
                </Badge>
              )}
              {parsedPreview.money && (
                <Badge variant="outline" className="text-[11px] h-5 text-emerald-600 dark:text-emerald-400 border-emerald-500/30">
                  <Coins className="h-3 w-3 mr-1" />
                  {formatCurrency(parsedPreview.money.amount, "VND")}
                </Badge>
              )}
            </div>
          )}
        </form>
      </div>

      {/* 2. Today's Focus Matrix (3-Column Executive Cockpit) */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5 items-start">
        {/* CỘT 1: THẺ DỰ ÁN PROJECTS & KANBAN CẦN LÀM */}
        <div className="rounded-xl border bg-card/70 p-4 shadow-xs space-y-3 flex flex-col min-h-[260px] max-h-[520px] lg:h-[520px]">
          <div className="flex items-center justify-between pb-2 border-b shrink-0">
            <div className="flex items-center gap-2">
              <FolderKanban className="h-4 w-4 text-amber-500" />
              <h3 className="text-sm font-bold text-foreground">
                Thẻ Projects & Kanban
              </h3>
            </div>
            <Badge variant="secondary" className="text-[10px] h-4 font-mono">
              {todayCards.length} thẻ
            </Badge>
          </div>

          <div className="flex-1 overflow-y-auto space-y-2 pr-1">
            {todayCards.map((card) => {
              const proj = projectMap.get(card.project_id);
              const parsedDue = card.due_date ? parseISO(card.due_date) : null;
              const isOverdue = Boolean(
                mounted &&
                  parsedDue &&
                  isValid(parsedDue) &&
                  isPast(parsedDue) &&
                  !isToday(parsedDue) &&
                  !card.is_completed
              );

              return (
                <div
                  key={card.id}
                  className={cn(
                    "p-3 rounded-lg border bg-background hover:bg-muted/40 transition-all shadow-xs space-y-2 group",
                    card.is_completed && "opacity-60 bg-muted/20"
                  )}
                >
                  <div className="flex items-start justify-between gap-2">
                    <button
                      type="button"
                      aria-label={
                        card.is_completed
                          ? `Đánh dấu chưa hoàn thành thẻ "${card.title}"`
                          : `Đánh dấu hoàn thành thẻ "${card.title}"`
                      }
                      onClick={() => handleToggleCardComplete(card)}
                      className="h-7 w-7 -ml-1 -mt-1 inline-flex items-center justify-center rounded-md text-muted-foreground hover:text-primary hover:bg-muted shrink-0 transition-colors cursor-pointer"
                    >
                      {card.is_completed ? (
                        <CheckSquare className="h-4 w-4 text-emerald-500" />
                      ) : (
                        <Square className="h-4 w-4" />
                      )}
                    </button>

                    <Link
                      href={`/boards?cardId=${encodeURIComponent(card.id)}`}
                      className="flex-1 min-w-0 block hover:opacity-90"
                    >
                      <p
                        className={cn(
                          "text-xs font-semibold leading-snug line-clamp-2 text-foreground group-hover:text-primary transition-colors",
                          card.is_completed && "line-through text-muted-foreground"
                        )}
                      >
                        {card.title}
                      </p>

                      <div className="flex flex-wrap items-center gap-2 mt-1.5 text-[10px] text-muted-foreground">
                        {proj && (
                          <span className="flex items-center gap-1 font-medium">
                            <span
                              className="h-1.5 w-1.5 rounded-full"
                              style={{ backgroundColor: proj.color }}
                            />
                            {proj.name}
                          </span>
                        )}

                        {card.checklist_total > 0 && (
                          <span className="font-mono">
                            ✓ {card.checklist_completed}/{card.checklist_total}
                          </span>
                        )}

                        {card.stopwatch_total_seconds > 0 && (
                          <span className="font-mono text-emerald-600 dark:text-emerald-400">
                            ⏱ {Math.round(card.stopwatch_total_seconds / 60)}p
                          </span>
                        )}
                      </div>
                    </Link>

                    {isOverdue && (
                      <Badge variant="destructive" className="text-[9px] px-1 py-0 h-3.5 shrink-0">
                        Quá hạn
                      </Badge>
                    )}

                    {!card.is_completed && (
                      <button
                        type="button"
                        onClick={(e) =>
                          handleStartQuickFocus(e, {
                            title: card.title,
                            projectId: card.project_id || null,
                            cardId: card.id,
                            taskId: null,
                          })
                        }
                        aria-label={`Bắt đầu Pomodoro cho "${card.title}"`}
                        title="Tập trung ngay (Pomodoro)"
                        className="h-8 w-8 rounded-md inline-flex items-center justify-center text-muted-foreground hover:text-rose-600 dark:hover:text-rose-400 hover:bg-rose-500/10 shrink-0 transition-colors"
                      >
                        <Timer className="h-4 w-4" />
                      </button>
                    )}
                  </div>
                </div>
              );
            })}

            {todayCards.length === 0 && (
              <div className="h-44 flex flex-col items-center justify-center border border-dashed rounded-lg text-center p-4 space-y-1 text-muted-foreground">
                <CheckCircle2 className="h-6 w-6 text-emerald-500 mb-1" />
                <p className="text-xs font-semibold text-foreground">Không có thẻ nào đến hạn</p>
                <p className="text-[11px]">Tất cả thẻ Kanban đã được hoàn thành hoặc chưa đến hạn.</p>
              </div>
            )}
          </div>

          <div className="pt-2 border-t shrink-0">
            <Button asChild variant="outline" size="sm" className="w-full text-xs h-7">
              <Link href="/boards">Mở Projects & Kanban</Link>
            </Button>
          </div>
        </div>

        {/* CỘT 2: NHIỆM VỤ CÁ NHÂN & LẶP LẠI */}
        <div className="rounded-xl border bg-card/70 p-4 shadow-xs space-y-3 flex flex-col min-h-[260px] max-h-[520px] lg:h-[520px]">
          <div className="flex items-center justify-between pb-2 border-b shrink-0">
            <div className="flex items-center gap-2">
              <CheckCircle2 className="h-4 w-4 text-emerald-500" />
              <h3 className="text-sm font-bold text-foreground">
                Nhiệm Vụ Cá Nhân
              </h3>
            </div>

            <div role="tablist" aria-label="Lọc nhiệm vụ" className="flex items-center gap-1 text-[10px]">
              {(["today", "overdue", "all"] as const).map((t) => (
                <button
                  key={t}
                  type="button"
                  role="tab"
                  aria-selected={taskTab === t}
                  onClick={() => setTaskTab(t)}
                  className={cn(
                    "px-1.5 py-0.5 rounded font-medium transition-colors",
                    taskTab === t
                      ? "bg-primary text-primary-foreground font-semibold"
                      : "text-muted-foreground hover:text-foreground"
                  )}
                >
                  {t === "today" ? "Hôm nay" : t === "overdue" ? "Quá hạn" : "Tất cả"}
                </button>
              ))}
            </div>
          </div>

          {/* Direct Inline Quick-Add inside Personal Tasks Card */}
          <form onSubmit={handleInlineQuickTaskSubmit} className="flex items-center gap-1.5 shrink-0">
            <Input
              value={inlineTaskTitle}
              onChange={(e) => setInlineTaskTitle(e.target.value)}
              spellCheck={false}
              autoComplete="off"
              placeholder="Thêm nhanh nhiệm vụ cá nhân..."
              className="h-8 text-xs bg-background"
            />
            <Button
              type="submit"
              size="sm"
              disabled={isAddingInlineTask || !inlineTaskTitle.trim()}
              aria-label="Thêm nhiệm vụ cá nhân"
              className="h-8 w-8 p-0 shrink-0 bg-emerald-600 hover:bg-emerald-700 text-white"
            >
              <Plus className="h-3.5 w-3.5" />
            </Button>
          </form>

          <div className="flex-1 overflow-y-auto space-y-2 pr-1">
            {filteredTasks.map((task) => (
              <div
                key={task.id}
                className={cn(
                  "p-2.5 rounded-lg border bg-background hover:bg-muted/40 transition-all shadow-xs flex items-start gap-2",
                  task.status === "done" && "opacity-60 bg-muted/20"
                )}
              >
                <button
                  type="button"
                  aria-label={
                    task.status === "done"
                      ? `Đánh dấu chưa hoàn thành "${task.title}"`
                      : `Đánh dấu hoàn thành "${task.title}"`
                  }
                  onClick={() => handleToggleTaskComplete(task)}
                  className="h-7 w-7 -ml-1 -mt-0.5 inline-flex items-center justify-center rounded-md text-muted-foreground hover:text-primary hover:bg-muted shrink-0 transition-colors cursor-pointer"
                >
                  {task.status === "done" ? (
                    <CheckSquare className="h-4 w-4 text-emerald-500" />
                  ) : (
                    <Square className="h-4 w-4" />
                  )}
                </button>

                <Link
                  href={`/tasks?taskId=${encodeURIComponent(task.id)}`}
                  className="flex-1 min-w-0 block group/task"
                >
                  <p
                    className={cn(
                      "text-xs font-semibold leading-tight text-foreground truncate group-hover/task:text-primary transition-colors",
                      task.status === "done" && "line-through text-muted-foreground"
                    )}
                  >
                    {task.title}
                  </p>

                  <div className="flex items-center gap-2 mt-1 text-[10px] text-muted-foreground">
                    {task.is_recurring && (
                      <span className="flex items-center gap-0.5 text-primary font-medium">
                        <RotateCw className="h-2.5 w-2.5" />
                        {task.recurrence_rule === "daily"
                          ? "Hàng ngày"
                          : task.recurrence_rule === "weekdays"
                          ? "T2-T6"
                          : task.recurrence_rule === "weekly"
                          ? "Hàng tuần"
                          : "Hàng tháng"}
                      </span>
                    )}

                    {task.estimated_minutes != null && task.estimated_minutes > 0 && (
                      <span>• {task.estimated_minutes}p</span>
                    )}

                    {task.priority !== "medium" && (
                      <Badge
                        variant={task.priority === "urgent" || task.priority === "high" ? "destructive" : "secondary"}
                        className="text-[9px] px-1 py-0 h-3"
                      >
                        {task.priority === "urgent" ? "Khẩn" : task.priority === "high" ? "Cao" : "Thấp"}
                      </Badge>
                    )}
                  </div>
                </Link>

                {task.status !== "done" && (
                  <button
                    type="button"
                    onClick={(e) =>
                      handleStartQuickFocus(e, {
                        title: task.title,
                        projectId: task.project_id || null,
                        cardId: null,
                        taskId: task.id,
                      })
                    }
                    aria-label={`Bắt đầu Pomodoro cho "${task.title}"`}
                    title="Tập trung ngay (Pomodoro)"
                    className="h-8 w-8 rounded-md inline-flex items-center justify-center text-muted-foreground hover:text-rose-600 dark:hover:text-rose-400 hover:bg-rose-500/10 shrink-0 transition-colors"
                  >
                    <Timer className="h-4 w-4" />
                  </button>
                )}
              </div>
            ))}

            {filteredTasks.length === 0 && (
              <div className="h-44 flex flex-col items-center justify-center border border-dashed rounded-lg text-center p-4 space-y-1 text-muted-foreground">
                <CheckCircle2 className="h-6 w-6 text-emerald-500 mb-1" />
                <p className="text-xs font-semibold text-foreground">Không có việc cần làm</p>
                <p className="text-[11px]">Tuyệt vời! Bạn đã xử lý xong danh sách.</p>
              </div>
            )}
          </div>

          <div className="pt-2 border-t shrink-0">
            <Button asChild variant="outline" size="sm" className="w-full text-xs h-7">
              <Link href="/tasks">Quản lý Nhiệm vụ cá nhân</Link>
            </Button>
          </div>
        </div>

        {/* CỘT 3: LỊCH TRÌNH TIME-BLOCKING HÔM NAY */}
        <div className="rounded-xl border bg-card/70 p-4 shadow-xs space-y-3 flex flex-col min-h-[260px] max-h-[520px] lg:h-[520px]">
          <div className="flex items-center justify-between pb-2 border-b shrink-0">
            <div className="flex items-center gap-2">
              <Clock className="h-4 w-4 text-blue-500" />
              <h3 className="text-sm font-bold text-foreground">
                Lịch Trình Hôm Nay
              </h3>
            </div>
            <Link href="/calendar">
              <span className="text-[11px] text-primary hover:underline font-semibold">
                Time-blocking →
              </span>
            </Link>
          </div>

          <div className="flex-1 overflow-y-auto space-y-2 pr-1">
            {sortedTodayEvents.map((ev) => {
              const parsedStart = parseISO(ev.start_time);
              const parsedEnd = ev.end_time ? parseISO(ev.end_time) : null;
              const startStr =
                mounted && isValid(parsedStart) ? format(parsedStart, "HH:mm") : "--:--";
              const endStr =
                mounted && parsedEnd && isValid(parsedEnd)
                  ? format(parsedEnd, "HH:mm")
                  : "";
              const proj = ev.project_id ? projectMap.get(ev.project_id) : undefined;

              return (
                <Link
                  key={ev.id}
                  href="/calendar"
                  style={{
                    backgroundColor: `${proj?.color || ev.color}15`,
                    borderLeftColor: proj?.color || ev.color,
                  }}
                  className="block p-2.5 rounded-lg border-l-4 border text-xs space-y-1 transition-all hover:bg-muted/40"
                >
                  <div className="flex items-center justify-between gap-1">
                    <span className="font-mono text-[10px] font-bold text-muted-foreground">
                      {endStr ? `${startStr} - ${endStr}` : startStr}
                    </span>
                    {proj && (
                      <Badge variant="outline" className="text-[9px] px-1 py-0 h-3.5">
                        {proj.name}
                      </Badge>
                    )}
                  </div>
                  <p className="font-semibold text-foreground truncate">{ev.title}</p>
                </Link>
              );
            })}

            {sortedTodayEvents.length === 0 && (
              <div className="h-44 flex flex-col items-center justify-center border border-dashed rounded-lg text-center p-4 space-y-1 text-muted-foreground">
                <Clock className="h-6 w-6 text-muted-foreground/60 mb-1" />
                <p className="text-xs font-semibold text-foreground">Chưa có khung giờ time-blocking</p>
                <p className="text-[11px]">Kéo thả công việc từ kho chờ vào lịch để khoá giờ tập trung.</p>
              </div>
            )}
          </div>

          {/* Quick Focus Button for Module 04 */}
          <div className="pt-2 border-t shrink-0">
            <Button
              asChild
              size="sm"
              className="w-full text-xs h-8 gap-1.5 bg-rose-600 hover:bg-rose-700 text-white"
            >
              <Link href="/pomodoro">
                <Flame className="h-4 w-4 fill-white" />
                <span>Bắt đầu Tập trung (Pomodoro Studio)</span>
              </Link>
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
}
