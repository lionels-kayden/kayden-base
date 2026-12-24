"use client";

import React, {
  useState,
  useEffect,
  useMemo,
  useCallback,
  useRef,
  Suspense,
} from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import {
  CheckSquare,
  Square,
  Plus,
  Search,
  Calendar,
  Clock,
  RotateCw,
  Trash2,
  Pencil,
  Timer,
  AlertTriangle,
  Inbox,
  CheckCircle2,
  FolderKanban,
  Sparkles,
  CalendarDays,
  Loader2,
  Play,
  Pause,
  X,
  SlidersHorizontal,
  ArrowUpDown,
  RotateCcw,
} from "lucide-react";
import {
  PersonalTask,
  Project,
  Board,
  KanbanList,
  KanbanCardWithDetails,
  CalendarEvent,
  TaskPriority,
  TaskStatus,
  RecurrenceRule,
} from "@/types/database.types";
import { useAuthUser } from "@/features/auth";
import { isLocalDemoMode } from "@/lib/demo-mode";
import { useI18n } from "@/lib/i18n/locale-store";
import {
  useLocalPersistentState,
  DEMO_STORAGE_KEYS,
  peekStoredItem,
  setStoredItem,
  dedupeById,
  isWorkspaceBlankMode,
  EVENT_UPDATE,
  EVENT_BLANK,
  EVENT_RESET,
} from "@/lib/offline/local-persistence";
import { enqueueOfflineMutation } from "@/lib/offline/sync-engine";
import { getInitialCalendarSeed } from "@/features/calendar/demo-seed";
import {
  getTasksBootstrapAction,
  type TasksBootstrapPayload,
} from "@/features/workspace/bootstrap-actions";
import { fetchRustBootstrapWithFallback } from "@/lib/rust-api/client";
import {
  getWorkspaceCache,
  readWorkspaceDiskCache,
  readWorkspaceUiState,
  saveWorkspaceUiState,
  setWorkspaceCache,
} from "@/lib/cache/workspace-cache";
import {
  getPersonalTasksAction,
  createPersonalTaskAction,
  updatePersonalTaskAction,
  deletePersonalTaskAction,
  syncLinkedEventsForTaskAction,
} from "@/features/calendar/actions";
import {
  getProjectByIdAction,
  getBoardListsAction,
  createCardAction,
  updateCardDetailsAction,
} from "@/features/boards/actions";
import { parseVietnameseNaturalInput } from "@/lib/nlp/vi-parser";
import { usePomodoroStore } from "@/features/pomodoro/store/use-pomodoro-store";
import { WORKSPACE_DATA_CHANGED_EVENT } from "@/components/layout/workspace-events";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Progress } from "@/components/ui/progress";
import {
  Select,
  SelectTrigger,
  SelectValue,
  SelectContent,
  SelectItem,
} from "@/components/ui/select";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "@/components/ui/dialog";
import {
  AlertDialog,
  AlertDialogContent,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogCancel,
  AlertDialogAction,
} from "@/components/ui/alert-dialog";
import { cn } from "@/lib/utils";
import { toast } from "sonner";
import {
  format,
  parseISO,
  isValid,
  isToday,
  isFuture,
  addDays,
  addWeeks,
  addMonths,
  addMinutes,
  startOfDay,
} from "date-fns";
import { vi } from "date-fns/locale";

type TaskViewTab = "open" | "today" | "inbox" | "upcoming" | "overdue" | "done";
type TaskSortOption = "priority" | "due_date" | "created_at" | "duration";

const VALID_TABS: TaskViewTab[] = [
  "open",
  "today",
  "inbox",
  "upcoming",
  "overdue",
  "done",
];

const PRIORITY_META: Record<
  TaskPriority,
  { label: string; badgeClass: string; order: number }
> = {
  urgent: {
    label: "Khẩn cấp",
    badgeClass:
      "bg-rose-500/15 text-rose-600 dark:text-rose-400 border-rose-500/30",
    order: 0,
  },
  high: {
    label: "Cao",
    badgeClass:
      "bg-amber-500/15 text-amber-700 dark:text-amber-400 border-amber-500/30",
    order: 1,
  },
  medium: {
    label: "Bình thường",
    badgeClass:
      "bg-blue-500/10 text-blue-600 dark:text-blue-400 border-blue-500/25",
    order: 2,
  },
  low: {
    label: "Thấp",
    badgeClass: "bg-muted text-muted-foreground border-border",
    order: 3,
  },
};

const RECURRENCE_LABELS: Record<string, string> = {
  none: "Không lặp",
  daily: "Hằng ngày",
  weekdays: "Thứ 2 – Thứ 6",
  weekly: "Hằng tuần",
  monthly: "Hằng tháng",
};

const DURATION_OPTIONS = [15, 30, 45, 60, 90, 120];

function computeNextRecurrenceIso(
  baseIso: string | null,
  rule: RecurrenceRule | null
): string {
  const now = new Date();
  const baseDate = baseIso ? parseISO(baseIso) : now;
  let anchor = isValid(baseDate) ? baseDate : now;

  // If task was overdue from a prior day, anchor to today preserving its clock time
  if (anchor < startOfDay(now)) {
    anchor = new Date(
      now.getFullYear(),
      now.getMonth(),
      now.getDate(),
      anchor.getHours(),
      anchor.getMinutes(),
      0,
      0
    );
  }

  if (rule === "daily") return addDays(anchor, 1).toISOString();
  if (rule === "weekdays") {
    let next = addDays(anchor, 1);
    while (next.getDay() === 0 || next.getDay() === 6) {
      next = addDays(next, 1);
    }
    return next.toISOString();
  }
  if (rule === "weekly") return addWeeks(anchor, 1).toISOString();
  if (rule === "monthly") return addMonths(anchor, 1).toISOString();
  return addDays(anchor, 1).toISOString();
}

function combineDateAndTime(dateStr: string, timeStr: string): string | null {
  if (!dateStr) return null;
  const clock = timeStr || "09:00";
  const d = new Date(`${dateStr}T${clock}:00`);
  if (isNaN(d.getTime())) return null;
  return d.toISOString();
}

function toLocalDateStr(iso: string | null): string {
  if (!iso) return "";
  const d = parseISO(iso);
  return isValid(d) ? format(d, "yyyy-MM-dd") : "";
}

function toLocalTimeStr(iso: string | null): string {
  if (!iso) return "";
  const d = parseISO(iso);
  return isValid(d) ? format(d, "HH:mm") : "";
}

function toTimestamp(iso: string | null | undefined, fallback: number): number {
  if (!iso) return fallback;
  const ms = Date.parse(iso);
  return Number.isFinite(ms) ? ms : fallback;
}

function syncDemoLinkedCalendarEvents(
  taskId: string,
  action: "update" | "delete",
  updates?: {
    title?: string;
    description?: string;
    project_id?: string | null;
    due_date?: string | null;
    estimated_minutes?: number;
    color?: string;
  }
) {
  const existingEvents = peekStoredItem<CalendarEvent[]>(
    DEMO_STORAGE_KEYS.CALENDAR_EVENTS,
    []
  );
  if (!existingEvents.some((ev) => ev.task_id === taskId)) return;

  if (action === "delete" || updates?.due_date === null) {
    setStoredItem(
      DEMO_STORAGE_KEYS.CALENDAR_EVENTS,
      existingEvents.filter((ev) => ev.task_id !== taskId)
    );
    return;
  }

  const nowIso = new Date().toISOString();
  const nextEvents = existingEvents.map((ev) => {
    if (ev.task_id !== taskId) return ev;
    const nextStart = updates?.due_date || ev.start_time;
    const parsedStart = parseISO(nextStart);
    const duration = Math.max(5, updates?.estimated_minutes || 30);
    const nextEnd = isValid(parsedStart)
      ? addMinutes(parsedStart, duration).toISOString()
      : ev.end_time;
    return {
      ...ev,
      title: updates?.title ?? ev.title,
      description: updates?.description ?? ev.description,
      project_id:
        updates?.project_id !== undefined ? updates.project_id : ev.project_id,
      color: updates?.color || ev.color,
      start_time: nextStart,
      end_time: nextEnd,
      updated_at: nowIso,
    };
  });
  setStoredItem(DEMO_STORAGE_KEYS.CALENDAR_EVENTS, nextEvents);
}

function PersonalTasksContent() {
  const { user } = useAuthUser();
  const router = useRouter();
  const searchParams = useSearchParams();
  const isDemo = isLocalDemoMode();
  const { t } = useI18n();

  const [mounted, setMounted] = useState(false);
  useEffect(() => {
    setMounted(true);
  }, []);

  const initialDemoSeed = useMemo(
    () => (isDemo ? getInitialCalendarSeed(user?.id || "demo-user") : null),
    [isDemo, user?.id]
  );

  // Separate Demo persistent storage from Production state so Production never leaks into workspace_demo_*
  const [demoTasks, setDemoTasks] = useLocalPersistentState<PersonalTask[]>(
    DEMO_STORAGE_KEYS.CALENDAR_TASKS,
    () => (!isDemo || isWorkspaceBlankMode() ? [] : initialDemoSeed?.tasks || [])
  );
  const cachedTasks = useMemo(
    () =>
      !isDemo
        ? getWorkspaceCache<TasksBootstrapPayload>(user?.id, "tasks")
        : undefined,
    [isDemo, user?.id]
  );

  const [prodTasks, setProdTasks] = useState<PersonalTask[]>(() => cachedTasks?.tasks ?? []);

  const tasks = isDemo ? demoTasks : prodTasks;
  const setTasks = useCallback(
    (updater: React.SetStateAction<PersonalTask[]>) => {
      if (isDemo) {
        setDemoTasks(updater);
      } else {
        setProdTasks(updater);
      }
    },
    [isDemo, setDemoTasks]
  );

  const [projects, setProjects] = useState<Project[]>(() => cachedTasks?.projects ?? []);
  const [isLoading, setIsLoading] = useState(!isDemo && !cachedTasks);

  // View, Filter & Sort state
  const [activeTab, setActiveTab] = useState<TaskViewTab>("open");
  const tabHydratedRef = useRef(false);

  useEffect(() => {
    if (!searchParams.get("tab") && !searchParams.get("taskId")) {
      const savedTab = readWorkspaceUiState<string>(user?.id, "tasks_tab");
      if (savedTab && VALID_TABS.includes(savedTab as TaskViewTab)) {
        setActiveTab(savedTab as TaskViewTab);
      }
    }
    tabHydratedRef.current = true;
  }, [user?.id, searchParams]);

  useEffect(() => {
    if (!tabHydratedRef.current) return;
    saveWorkspaceUiState(user?.id, "tasks_tab", activeTab);
  }, [user?.id, activeTab]);
  const [searchQuery, setSearchQuery] = useState("");
  const [priorityFilter, setPriorityFilter] = useState<TaskPriority | "all">("all");
  const [projectFilter, setProjectFilter] = useState<string>("all");
  const [sortBy, setSortBy] = useState<TaskSortOption>("priority");

  // Quick-Add Composer State (dedicated strictly to Personal Tasks)
  const [quickTitle, setQuickTitle] = useState("");
  const [quickPriority, setQuickPriority] = useState<TaskPriority>("medium");
  const [quickDuration, setQuickDuration] = useState<string>("30");
  const [quickDate, setQuickDate] = useState("");
  const [quickTime, setQuickTime] = useState("");
  const [quickRecurrence, setQuickRecurrence] = useState<string>("none");
  const [quickProjectId, setQuickProjectId] = useState<string>("none");
  const [showMobileOptions, setShowMobileOptions] = useState(false);
  const [isCreating, setIsCreating] = useState(false);

  // Detail Create/Edit Modal State
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingTask, setEditingTask] = useState<PersonalTask | null>(null);
  const [formTitle, setFormTitle] = useState("");
  const [formDescription, setFormDescription] = useState("");
  const [formPriority, setFormPriority] = useState<TaskPriority>("medium");
  const [formStatus, setFormStatus] = useState<TaskStatus>("todo");
  const [formDate, setFormDate] = useState("");
  const [formTime, setFormTime] = useState("");
  const [formDuration, setFormDuration] = useState<string>("30");
  const [formRecurrence, setFormRecurrence] = useState<string>("none");
  const [formProjectId, setFormProjectId] = useState<string>("none");
  const [isSavingModal, setIsSavingModal] = useState(false);

  // Confirmation Dialog States (Radix AlertDialog instead of window.confirm)
  const [pendingDeleteTask, setPendingDeleteTask] = useState<PersonalTask | null>(
    null
  );
  const [isClearDoneOpen, setIsClearDoneOpen] = useState(false);
  const [isClearingDone, setIsClearingDone] = useState(false);

  // Promote Task -> 4gaBoards Kanban Card Dialog
  const [promoteTaskTarget, setPromoteTaskTarget] = useState<PersonalTask | null>(null);
  const [promoteProjectId, setPromoteProjectId] = useState<string>("");
  const [promoteBoardId, setPromoteBoardId] = useState<string>("");
  const [promoteListId, setPromoteListId] = useState<string>("");
  const [promoteBoards, setPromoteBoards] = useState<Board[]>([]);
  const [promoteLists, setPromoteLists] = useState<KanbanList[]>([]);
  const [isPromoting, setIsPromoting] = useState(false);

  const openPromoteModal = async (task: PersonalTask) => {
    setPromoteTaskTarget(task);
    const defaultProjId =
      (task.project_id && projects.some((p) => p.id === task.project_id)
        ? task.project_id
        : projects[0]?.id) || "";
    setPromoteProjectId(defaultProjId);
    setPromoteBoardId("");
    setPromoteListId("");
    if (defaultProjId) {
      await loadBoardsAndListsForProject(defaultProjId);
    }
  };

  const loadBoardsAndListsForProject = async (projId: string) => {
    if (!projId) {
      setPromoteBoards([]);
      setPromoteLists([]);
      return;
    }
    if (isDemo) {
      const demoBoards = peekStoredItem<Board[]>(DEMO_STORAGE_KEYS.BOARDS_BOARDS, []).filter(
        (b) => b.project_id === projId
      );
      const demoLists = peekStoredItem<KanbanList[]>(DEMO_STORAGE_KEYS.BOARDS_LISTS, []).filter(
        (l) => l.project_id === projId
      );
      setPromoteBoards(demoBoards);
      const firstBoardId = demoBoards[0]?.id || "";
      setPromoteBoardId(firstBoardId);
      const boardLists = demoLists
        .filter((l) => l.board_id === firstBoardId)
        .sort((a, b) => a.position - b.position);
      setPromoteLists(boardLists);
      setPromoteListId(boardLists[0]?.id || "");
      return;
    }
    const res = await getProjectByIdAction(projId);
    if (res.success && res.boards) {
      setPromoteBoards(res.boards);
      const firstBoardId = res.boards[0]?.id || "";
      setPromoteBoardId(firstBoardId);
      if (firstBoardId) {
        const listRes = await getBoardListsAction(firstBoardId);
        const boardLists = (listRes.success && listRes.lists ? listRes.lists : []).sort(
          (a, b) => a.position - b.position
        );
        setPromoteLists(boardLists);
        setPromoteListId(boardLists[0]?.id || "");
      } else {
        setPromoteLists([]);
        setPromoteListId("");
      }
    }
  };

  const handleConfirmPromote = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!promoteTaskTarget || !promoteProjectId || !promoteBoardId || !promoteListId || isPromoting) {
      toast.error("Vui lòng chọn Dự án, Bảng và Cột đích trên 4gaBoards.");
      return;
    }
    setIsPromoting(true);
    try {
      const t = promoteTaskTarget;
      const estimatedSeconds = t.estimated_minutes ? t.estimated_minutes * 60 : null;
      if (isDemo) {
        const existingCards = peekStoredItem<KanbanCardWithDetails[]>(
          DEMO_STORAGE_KEYS.BOARDS_CARDS,
          []
        );
        const maxPos = existingCards
          .filter((c) => c.list_id === promoteListId)
          .reduce((m, c) => Math.max(m, c.position || 0), 0);
        const cardId = `card-${crypto.randomUUID()}`;
        const nowIso = new Date().toISOString();
        const newCard: KanbanCardWithDetails = {
          id: cardId,
          board_id: promoteBoardId,
          list_id: promoteListId,
          project_id: promoteProjectId,
          creator_id: user?.id || "demo-current-user",
          title: t.title,
          description: t.description || "",
          position: maxPos + 1000,
          priority: t.priority,
          due_date: t.due_date || null,
          is_completed: t.status === "done",
          cover_attachment_id: null,
          stopwatch_total_seconds: 0,
          stopwatch_started_at: null,
          estimated_seconds: estimatedSeconds,
          checklist_total: 0,
          checklist_completed: 0,
          google_calendar_event_id: null,
          created_at: nowIso,
          updated_at: nowIso,
          assignees: [],
          labels: [],
          checklists: [],
          attachments: [],
        };
        setStoredItem(DEMO_STORAGE_KEYS.BOARDS_CARDS, [...existingCards, newCard], true);
        const calCards = peekStoredItem<KanbanCardWithDetails[]>(
          DEMO_STORAGE_KEYS.CALENDAR_CARDS,
          []
        );
        setStoredItem(DEMO_STORAGE_KEYS.CALENDAR_CARDS, [...calCards, newCard], true);
        setPromoteTaskTarget(null);
        toast.success(`Đã đẩy "${t.title}" thành thẻ trên 4gaBoards!`, {
          action: {
            label: "Mở thẻ",
            onClick: () => router.push(`/boards?cardId=${encodeURIComponent(cardId)}`),
          },
        });
        return;
      }

      const createRes = await createCardAction(
        promoteBoardId,
        promoteListId,
        promoteProjectId,
        t.title,
        t.priority
      );
      if (!createRes.success || !createRes.card) {
        toast.error(createRes.error || "Không thể tạo thẻ Kanban.");
        return;
      }
      await updateCardDetailsAction(createRes.card.id, {
        description: t.description || "",
        due_date: t.due_date || null,
        estimated_seconds: estimatedSeconds ?? 0,
      });
      const createdId = createRes.card.id;
      setPromoteTaskTarget(null);
      toast.success(`Đã đẩy "${t.title}" thành thẻ trên 4gaBoards!`, {
        action: {
          label: "Mở thẻ",
          onClick: () => router.push(`/boards?cardId=${encodeURIComponent(createdId)}`),
        },
      });
    } catch {
      toast.error("Lỗi khi đẩy nhiệm vụ sang 4gaBoards.");
    } finally {
      setIsPromoting(false);
    }
  };

  // Refs for keyboard shortcuts & one-shot URL deep-links
  const quickInputRef = useRef<HTMLInputElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const handledQueryRef = useRef<string>("");

  const loadDemoProjects = useCallback(() => {
    const blank = isWorkspaceBlankMode();
    const hasStoredBoardsProjects =
      typeof window !== "undefined" &&
      window.localStorage.getItem(`workspace_demo_${DEMO_STORAGE_KEYS.BOARDS_PROJECTS}`) !== null;
    const boardProjects = peekStoredItem<Project[]>(
      DEMO_STORAGE_KEYS.BOARDS_PROJECTS,
      []
    );
    const calProjects = peekStoredItem<Project[]>(
      DEMO_STORAGE_KEYS.CALENDAR_PROJECTS,
      []
    );
    const merged = dedupeById([
      ...boardProjects,
      ...calProjects,
      ...(!blank && !hasStoredBoardsProjects ? initialDemoSeed?.projects || [] : []),
    ]);
    setProjects(merged);
  }, [initialDemoSeed]);

  const loadData = useCallback(async () => {
    if (isDemo) {
      loadDemoProjects();
      setIsLoading(false);
      return;
    }

    const existingCache =
      getWorkspaceCache<TasksBootstrapPayload>(user?.id, "tasks") ??
      readWorkspaceDiskCache<TasksBootstrapPayload>(user?.id, "tasks");
    if (existingCache) {
      setProdTasks(existingCache.tasks);
      setProjects(existingCache.projects);
      setIsLoading(false);
    } else {
      setIsLoading(true);
    }
    try {
      const res = await fetchRustBootstrapWithFallback<TasksBootstrapPayload>(
        "/api/v1/bootstrap/tasks",
        () => getTasksBootstrapAction()
      );
      if (res.success && res.data) {
        setProdTasks(res.data.tasks);
        setProjects(res.data.projects);
        setWorkspaceCache<TasksBootstrapPayload>(user?.id, "tasks", res.data);
      } else if (res.error) {
        toast.error(res.error);
      }
    } catch {
      toast.error("Không thể tải danh sách nhiệm vụ cá nhân.");
    } finally {
      setIsLoading(false);
    }
  }, [isDemo, user?.id, loadDemoProjects]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  // Sync newly captured tasks from QuickCaptureModal in Supabase production mode
  useEffect(() => {
    if (isDemo || typeof window === "undefined") return;
    const handleDataChanged = (ev: Event) => {
      const detail = (ev as CustomEvent<{ type?: string; item?: PersonalTask }>).detail;
      if (detail?.type !== "task") return;
      if (detail.item) {
        setProdTasks((prev) => dedupeById([detail.item!, ...prev]));
      } else {
        loadData();
      }
    };
    window.addEventListener(WORKSPACE_DATA_CHANGED_EVENT, handleDataChanged);
    return () => window.removeEventListener(WORKSPACE_DATA_CHANGED_EVENT, handleDataChanged);
  }, [isDemo, loadData]);

  // Keep Demo projects synced across Blank Slate, Reset Demo, or Boards edits
  useEffect(() => {
    if (!isDemo || typeof window === "undefined") return;
    const handleSync = () => loadDemoProjects();
    window.addEventListener(EVENT_UPDATE, handleSync);
    window.addEventListener(EVENT_BLANK, handleSync);
    window.addEventListener(EVENT_RESET, handleSync);
    window.addEventListener("storage", handleSync);
    return () => {
      window.removeEventListener(EVENT_UPDATE, handleSync);
      window.removeEventListener(EVENT_BLANK, handleSync);
      window.removeEventListener(EVENT_RESET, handleSync);
      window.removeEventListener("storage", handleSync);
    };
  }, [isDemo, loadDemoProjects]);

  const openCreateModal = useCallback(() => {
    setEditingTask(null);
    setFormTitle("");
    setFormDescription("");
    setFormPriority("medium");
    setFormStatus("todo");
    setFormDate("");
    setFormTime("");
    setFormDuration("30");
    setFormRecurrence("none");
    setFormProjectId("none");
    setIsModalOpen(true);
  }, []);

  const openEditModal = useCallback((task: PersonalTask) => {
    setEditingTask(task);
    setFormTitle(task.title);
    setFormDescription(task.description || "");
    setFormPriority(task.priority || "medium");
    setFormStatus(task.status || "todo");
    setFormDate(toLocalDateStr(task.due_date));
    setFormTime(toLocalTimeStr(task.due_date));
    setFormDuration(String(task.estimated_minutes || 30));
    setFormRecurrence(
      task.is_recurring && task.recurrence_rule ? task.recurrence_rule : "none"
    );
    setFormProjectId(task.project_id || "none");
    setIsModalOpen(true);
  }, []);

  // Handle ?action=new, ?tab=..., and ?taskId=... deep-links once and clean URL
  useEffect(() => {
    const action = searchParams.get("action");
    const tabParam = searchParams.get("tab");
    const taskIdParam = searchParams.get("taskId");
    const sig = `${action || ""}|${tabParam || ""}|${taskIdParam || ""}`;

    if (sig === "||") {
      handledQueryRef.current = "";
      return;
    }
    if (handledQueryRef.current === sig) return;

    if (action === "new") {
      handledQueryRef.current = sig;
      openCreateModal();
      router.replace("/tasks", { scroll: false });
      return;
    }

    if (tabParam && VALID_TABS.includes(tabParam as TaskViewTab)) {
      setActiveTab(tabParam as TaskViewTab);
      if (!taskIdParam) {
        handledQueryRef.current = sig;
        router.replace("/tasks", { scroll: false });
        return;
      }
    }

    if (taskIdParam && !isLoading) {
      const target = tasks.find((t) => t.id === taskIdParam);
      if (target) {
        handledQueryRef.current = sig;
        if (!tabParam && target.status === "done") setActiveTab("done");
        openEditModal(target);
        router.replace("/tasks", { scroll: false });
      }
    }
  }, [searchParams, isLoading, tasks, openCreateModal, openEditModal, router]);

  // Keyboard shortcuts: '/' focuses Search, 'n' focuses Quick-Add when not typing
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.isComposing || e.keyCode === 229) return;
      if (e.metaKey || e.ctrlKey || e.altKey || isModalOpen || pendingDeleteTask || isClearDoneOpen) {
        return;
      }
      if (document.querySelector('[role="dialog"]:not([data-portal-popup="true"])')) {
        return;
      }
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.tagName === "SELECT" ||
          target.isContentEditable)
      ) {
        return;
      }
      if (e.key === "/") {
        e.preventDefault();
        searchInputRef.current?.focus();
      } else if (e.key.toLowerCase() === "n") {
        e.preventDefault();
        quickInputRef.current?.focus();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [isModalOpen, pendingDeleteTask, isClearDoneOpen]);

  const projectMap = useMemo(() => {
    const map = new Map<string, Project>();
    projects.forEach((p) => map.set(p.id, p));
    return map;
  }, [projects]);

  // Live optional date hint from Vietnamese text inside quick-add input (preserving money amounts!)
  const quickNlpPreview = useMemo(() => {
    if (!mounted || !quickTitle.trim()) return null;
    return parseVietnameseNaturalInput(quickTitle, new Date(), { stripMoney: false });
  }, [mounted, quickTitle]);

  // Dynamic duration options so custom values resized on Calendar (e.g. 50p, 75p) appear cleanly
  const modalDurationOptions = useMemo(() => {
    const parsed = parseInt(formDuration, 10);
    if (Number.isFinite(parsed) && parsed > 0 && !DURATION_OPTIONS.includes(parsed)) {
      return [...DURATION_OPTIONS, parsed].sort((a, b) => a - b);
    }
    return DURATION_OPTIONS;
  }, [formDuration]);

  // Count how many non-default quick-add metadata options are active (for mobile drawer badge)
  const activeQuickOptionsCount = useMemo(() => {
    let c = 0;
    if (quickPriority !== "medium") c++;
    if (quickDuration !== "30") c++;
    if (quickDate) c++;
    if (quickRecurrence !== "none") c++;
    if (quickProjectId !== "none") c++;
    return c;
  }, [quickPriority, quickDuration, quickDate, quickRecurrence, quickProjectId]);

  const hasActiveFilters = Boolean(
    searchQuery.trim() || priorityFilter !== "all" || projectFilter !== "all"
  );

  const resetAllFilters = () => {
    setSearchQuery("");
    setPriorityFilter("all");
    setProjectFilter("all");
  };

  // Dedicated Quick-Add Handler — ALWAYS creates a PersonalTask (never guesses Event)
  const handleQuickAddTask = async (e: React.FormEvent) => {
    e.preventDefault();
    const raw = quickTitle.trim();
    if (!raw || isCreating) return;

    const parsed = parseVietnameseNaturalInput(raw, new Date(), { stripMoney: false });
    const explicitDueIso = combineDateAndTime(quickDate, quickTime);
    const resolvedDueIso =
      explicitDueIso ?? (parsed.date ? parsed.date.toISOString() : null);
    const finalTitle = explicitDueIso
      ? raw
      : parsed.date && parsed.cleanedDescription
        ? parsed.cleanedDescription
        : raw;

    const isRecurring = quickRecurrence !== "none";
    const recurrenceRule = isRecurring ? (quickRecurrence as RecurrenceRule) : null;
    const estMinutes = Math.max(5, parseInt(quickDuration, 10) || 30);
    const projectId = quickProjectId !== "none" ? quickProjectId : null;

    if (isDemo) {
      const nowIso = new Date().toISOString();
      const newTask: PersonalTask = {
        id: `task-${crypto.randomUUID()}`,
        user_id: user?.id || "demo-user",
        project_id: projectId,
        title: finalTitle,
        description: "",
        status: "todo",
        priority: quickPriority,
        due_date: resolvedDueIso,
        reminder_at: null,
        estimated_minutes: estMinutes,
        is_recurring: isRecurring,
        recurrence_rule: recurrenceRule,
        google_calendar_event_id: null,
        completed_at: null,
        created_at: nowIso,
        updated_at: nowIso,
      };
      setTasks((prev) => dedupeById([newTask, ...prev]));
      setQuickTitle("");
      setQuickDate("");
      setQuickTime("");
      setQuickRecurrence("none");
      toast.success(
        resolvedDueIso
          ? `Đã thêm nhiệm vụ "${newTask.title}" (hạn ${format(parseISO(resolvedDueIso), "HH:mm dd/MM")})`
          : `Đã thêm nhiệm vụ "${newTask.title}" vào danh sách chờ xếp lịch!`
      );
      return;
    }

    if (typeof navigator !== "undefined" && !navigator.onLine) {
      const offlineId = crypto.randomUUID();
      const offlineNow = new Date().toISOString();
      const offlineTask: PersonalTask = {
        id: offlineId,
        user_id: user?.id || "",
        project_id: projectId,
        title: finalTitle,
        description: "",
        status: "todo",
        priority: quickPriority,
        due_date: resolvedDueIso,
        estimated_minutes: estMinutes,
        is_recurring: isRecurring,
        recurrence_rule: recurrenceRule,
        reminder_at: null,
        completed_at: null,
        google_calendar_event_id: null,
        created_at: offlineNow,
        updated_at: offlineNow,
      };
      setProdTasks((prev) => dedupeById([offlineTask, ...prev]));
      setQuickTitle("");
      setQuickDate("");
      setQuickTime("");
      setQuickRecurrence("none");
      await enqueueOfflineMutation({
        userId: user?.id,
        entityType: "tasks",
        action: "INSERT",
        entityId: offlineId,
        payload: offlineTask as unknown as Record<string, unknown>,
      });
      toast.info("Đang ngoại tuyến — đã lưu thao tác vào hàng đợi đồng bộ!");
      return;
    }

    setIsCreating(true);
    try {
      const res = await createPersonalTaskAction({
        title: finalTitle,
        description: "",
        project_id: projectId,
        status: "todo",
        priority: quickPriority,
        due_date: resolvedDueIso,
        estimated_minutes: estMinutes,
        is_recurring: isRecurring,
        recurrence_rule: recurrenceRule,
      });
      if (!res.success || !res.task) {
        toast.error(res.error || "Không thể tạo nhiệm vụ.");
        return;
      }
      setTasks((prev) => dedupeById([res.task!, ...prev]));
      setQuickTitle("");
      setQuickDate("");
      setQuickTime("");
      setQuickRecurrence("none");
      toast.success(`Đã thêm nhiệm vụ "${res.task.title}"!`);
    } catch {
      toast.error("Lỗi khi tạo nhiệm vụ mới.");
    } finally {
      setIsCreating(false);
    }
  };

  const handleSaveModal = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = formTitle.trim();
    if (!trimmed || isSavingModal) return;

    const dueIso = combineDateAndTime(formDate, formTime);
    const isRecurring = formRecurrence !== "none";
    const recurrenceRule = isRecurring ? (formRecurrence as RecurrenceRule) : null;
    const estMinutes = Math.max(5, parseInt(formDuration, 10) || 30);
    const projectId = formProjectId !== "none" ? formProjectId : null;
    const projColor = projectId ? projectMap.get(projectId)?.color || "#10b981" : "#10b981";
    const nowIso = new Date().toISOString();

    const transitioningToDoneRecurring =
      Boolean(editingTask) &&
      editingTask!.status !== "done" &&
      formStatus === "done" &&
      isRecurring &&
      Boolean(recurrenceRule);

    if (isDemo) {
      if (editingTask) {
        setTasks((prev) => {
          const updated = prev.map((t) =>
            t.id === editingTask.id
              ? {
                ...t,
                title: trimmed,
                description: formDescription.trim(),
                priority: formPriority,
                status: formStatus,
                due_date: dueIso,
                estimated_minutes: estMinutes,
                is_recurring: transitioningToDoneRecurring ? false : isRecurring,
                recurrence_rule: recurrenceRule,
                project_id: projectId,
                completed_at: formStatus === "done" ? t.completed_at || nowIso : null,
                updated_at: nowIso,
              }
              : t
          );

          if (transitioningToDoneRecurring) {
            const spawned: PersonalTask = {
              ...editingTask,
              id: `task-rec-${crypto.randomUUID()}`,
              title: trimmed,
              description: formDescription.trim(),
              priority: formPriority,
              project_id: projectId,
              estimated_minutes: estMinutes,
              status: "todo",
              due_date: computeNextRecurrenceIso(dueIso, recurrenceRule),
              reminder_at: null,
              google_calendar_event_id: null,
              completed_at: null,
              is_recurring: true,
              recurrence_rule: recurrenceRule,
              created_at: nowIso,
              updated_at: nowIso,
            };
            return dedupeById([spawned, ...updated]);
          }
          return updated;
        });

        syncDemoLinkedCalendarEvents(editingTask.id, "update", {
          title: trimmed,
          description: formDescription.trim(),
          project_id: projectId,
          due_date: dueIso,
          estimated_minutes: estMinutes,
          color: projColor,
        });

        toast.success(
          transitioningToDoneRecurring
            ? "Đã hoàn thành và tự động tạo kỳ lặp kế tiếp!"
            : "Đã cập nhật nhiệm vụ cá nhân!"
        );
      } else {
        const created: PersonalTask = {
          id: `task-${crypto.randomUUID()}`,
          user_id: user?.id || "demo-user",
          project_id: projectId,
          title: trimmed,
          description: formDescription.trim(),
          status: formStatus,
          priority: formPriority,
          due_date: dueIso,
          reminder_at: null,
          estimated_minutes: estMinutes,
          is_recurring: isRecurring,
          recurrence_rule: recurrenceRule,
          google_calendar_event_id: null,
          completed_at: formStatus === "done" ? nowIso : null,
          created_at: nowIso,
          updated_at: nowIso,
        };
        setTasks((prev) => dedupeById([created, ...prev]));
        toast.success(`Đã tạo nhiệm vụ "${created.title}"!`);
      }
      setIsModalOpen(false);
      return;
    }

    setIsSavingModal(true);
    try {
      if (editingTask) {
        const res = await updatePersonalTaskAction(editingTask.id, {
          title: trimmed,
          description: formDescription.trim(),
          priority: formPriority,
          status: formStatus,
          due_date: dueIso,
          estimated_minutes: estMinutes,
          is_recurring: isRecurring,
          recurrence_rule: recurrenceRule,
          project_id: projectId,
        });
        if (!res.success || !res.task) {
          toast.error(res.error || "Không thể cập nhật nhiệm vụ.");
          return;
        }

        // Sync linked calendar_events (updates or deletes if due_date was cleared)
        await syncLinkedEventsForTaskAction(editingTask.id, {
          title: trimmed,
          description: formDescription.trim(),
          project_id: projectId,
          due_date: dueIso,
          estimated_minutes: estMinutes,
        });

        if (transitioningToDoneRecurring) {
          // Postgres trigger tr_recurring_task already spawned the next row and cleared is_recurring on done row
          const refreshed = await getPersonalTasksAction();
          if (refreshed.success && refreshed.tasks) {
            setProdTasks(refreshed.tasks);
          } else {
            setProdTasks((prev) =>
              prev.map((t) => (t.id === editingTask.id ? res.task! : t))
            );
          }
          toast.success("Đã hoàn thành và tự động tạo kỳ lặp kế tiếp!");
        } else {
          setProdTasks((prev) =>
            prev.map((t) => (t.id === editingTask.id ? res.task! : t))
          );
          toast.success("Đã cập nhật nhiệm vụ cá nhân!");
        }
      } else {
        const res = await createPersonalTaskAction({
          title: trimmed,
          description: formDescription.trim(),
          priority: formPriority,
          status: formStatus,
          due_date: dueIso,
          estimated_minutes: estMinutes,
          is_recurring: isRecurring,
          recurrence_rule: recurrenceRule,
          project_id: projectId,
        });
        if (!res.success || !res.task) {
          toast.error(res.error || "Không thể tạo nhiệm vụ.");
          return;
        }
        setProdTasks((prev) => dedupeById([res.task!, ...prev]));
        toast.success(`Đã tạo nhiệm vụ "${res.task.title}"!`);
      }
      setIsModalOpen(false);
    } catch {
      toast.error("Lỗi khi lưu nhiệm vụ.");
    } finally {
      setIsSavingModal(false);
    }
  };

  const handleToggleInProgress = async (task: PersonalTask) => {
    if (task.status === "done") return;
    const nextStatus: TaskStatus =
      task.status === "in_progress" ? "todo" : "in_progress";
    const nowIso = new Date().toISOString();

    if (isDemo) {
      setTasks((prev) =>
        prev.map((t) =>
          t.id === task.id ? { ...t, status: nextStatus, updated_at: nowIso } : t
        )
      );
      toast.success(
        nextStatus === "in_progress"
          ? `Đang thực hiện: "${task.title}"`
          : `Đã tạm dừng: "${task.title}"`
      );
      return;
    }

    const previous = prodTasks;
    setProdTasks((prev) =>
      prev.map((t) =>
        t.id === task.id ? { ...t, status: nextStatus, updated_at: nowIso } : t
      )
    );
    try {
      const res = await updatePersonalTaskAction(task.id, { status: nextStatus });
      if (!res.success) {
        setProdTasks(previous);
        toast.error(res.error || "Không thể cập nhật trạng thái.");
        return;
      }
      toast.success(
        nextStatus === "in_progress"
          ? `Đang thực hiện: "${task.title}"`
          : `Đã tạm dừng: "${task.title}"`
      );
    } catch {
      setProdTasks(previous);
      toast.error("Lỗi khi cập nhật trạng thái.");
    }
  };

  const handleToggleComplete = async (task: PersonalTask) => {
    const nextStatus: TaskStatus = task.status === "done" ? "todo" : "done";
    const nowIso = new Date().toISOString();
    const shouldSpawnRecurring =
      nextStatus === "done" && task.is_recurring && Boolean(task.recurrence_rule);

    if (isDemo) {
      setTasks((prev) => {
        const updated = prev.map((t) =>
          t.id === task.id
            ? {
              ...t,
              status: nextStatus,
              completed_at: nextStatus === "done" ? nowIso : null,
              // Clear is_recurring on completed copy so unchecking/rechecking never duplicates
              is_recurring: shouldSpawnRecurring ? false : t.is_recurring,
              updated_at: nowIso,
            }
            : t
        );
        if (shouldSpawnRecurring) {
          const nextTask: PersonalTask = {
            ...task,
            id: `task-rec-${crypto.randomUUID()}`,
            status: "todo",
            due_date: computeNextRecurrenceIso(task.due_date, task.recurrence_rule),
            reminder_at: null,
            google_calendar_event_id: null,
            completed_at: null,
            is_recurring: true,
            created_at: nowIso,
            updated_at: nowIso,
          };
          return dedupeById([nextTask, ...updated]);
        }
        return updated;
      });
      toast.success(
        shouldSpawnRecurring
          ? "Đã hoàn thành và tự động tạo kỳ lặp kế tiếp!"
          : nextStatus === "done"
            ? "Đã hoàn thành nhiệm vụ!"
            : "Đã mở lại nhiệm vụ."
      );
      return;
    }

    const previous = prodTasks;
    setProdTasks((prev) =>
      prev.map((t) =>
        t.id === task.id
          ? {
            ...t,
            status: nextStatus,
            completed_at: nextStatus === "done" ? nowIso : null,
            is_recurring: shouldSpawnRecurring ? false : t.is_recurring,
          }
          : t
      )
    );
    if (typeof navigator !== "undefined" && !navigator.onLine) {
      await enqueueOfflineMutation({
        userId: user?.id,
        entityType: "tasks",
        action: "UPDATE",
        entityId: task.id,
        payload: {
          status: nextStatus,
          completed_at: nextStatus === "done" ? nowIso : null,
          updated_at: nowIso,
        },
      });
      toast.info("Đang ngoại tuyến — đã lưu thao tác vào hàng đợi đồng bộ!");
      return;
    }
    try {
      const res = await updatePersonalTaskAction(task.id, { status: nextStatus });
      if (!res.success) {
        setProdTasks(previous);
        toast.error(res.error || "Không thể cập nhật trạng thái.");
        return;
      }
      if (shouldSpawnRecurring) {
        // Postgres trigger tr_recurring_task already spawned the next recurring task — refresh to show it without duplicates
        const refreshed = await getPersonalTasksAction();
        if (refreshed.success && refreshed.tasks) {
          setProdTasks(refreshed.tasks);
        }
        toast.success("Đã hoàn thành và tự động tạo kỳ lặp kế tiếp!");
      } else {
        toast.success(
          nextStatus === "done" ? "Đã hoàn thành nhiệm vụ!" : "Đã mở lại nhiệm vụ."
        );
      }
    } catch {
      setProdTasks(previous);
      toast.error("Lỗi khi cập nhật trạng thái.");
    }
  };

  const confirmDeleteTask = async () => {
    const task = pendingDeleteTask;
    if (!task) return;
    setPendingDeleteTask(null);

    if (isDemo) {
      setTasks((prev) => prev.filter((t) => t.id !== task.id));
      syncDemoLinkedCalendarEvents(task.id, "delete");
      toast.success("Đã xóa nhiệm vụ và đồng bộ lại Lịch.");
      return;
    }

    const previous = prodTasks;
    setProdTasks((prev) => prev.filter((t) => t.id !== task.id));
    if (typeof navigator !== "undefined" && !navigator.onLine) {
      await enqueueOfflineMutation({
        userId: user?.id,
        entityType: "tasks",
        action: "DELETE",
        entityId: task.id,
        payload: { id: task.id },
      });
      toast.info("Đang ngoại tuyến — đã lưu thao tác xóa vào hàng đợi đồng bộ!");
      return;
    }
    try {
      // FK ON DELETE CASCADE on calendar_events.task_id automatically removes linked events in Supabase
      const res = await deletePersonalTaskAction(task.id);
      if (!res.success) {
        setProdTasks(previous);
        toast.error(res.error || "Không thể xóa nhiệm vụ.");
        return;
      }
      toast.success("Đã xóa nhiệm vụ.");
    } catch {
      setProdTasks(previous);
      toast.error("Lỗi khi xóa nhiệm vụ.");
    }
  };

  const confirmClearCompleted = async () => {
    const completedList = tasks.filter((t) => t.status === "done");
    if (completedList.length === 0) {
      setIsClearDoneOpen(false);
      return;
    }

    if (isDemo) {
      setTasks((prev) => prev.filter((t) => t.status !== "done"));
      completedList.forEach((t) => syncDemoLinkedCalendarEvents(t.id, "delete"));
      setIsClearDoneOpen(false);
      toast.success(`Đã dọn sạch ${completedList.length} nhiệm vụ đã hoàn thành.`);
      return;
    }

    setIsClearingDone(true);
    try {
      const results = await Promise.all(
        completedList.map((t) => deletePersonalTaskAction(t.id))
      );
      const failedIds = new Set(
        completedList
          .filter((_, idx) => !results[idx]?.success)
          .map((t) => t.id)
      );
      setProdTasks((prev) =>
        prev.filter((t) => t.status !== "done" || failedIds.has(t.id))
      );
      setIsClearDoneOpen(false);
      if (failedIds.size > 0) {
        toast.error(`Không thể xóa ${failedIds.size} nhiệm vụ.`);
      } else {
        toast.success(`Đã dọn sạch ${completedList.length} nhiệm vụ đã hoàn thành.`);
      }
    } catch {
      toast.error("Lỗi khi dọn danh sách đã hoàn thành.");
    } finally {
      setIsClearingDone(false);
    }
  };

  // Classification metrics (hydration-safe via `mounted`)
  const metrics = useMemo(() => {
    const open = tasks.filter((t) => t.status !== "done");
    const done = tasks.filter((t) => t.status === "done");
    const inbox = open.filter((t) => !t.due_date);

    let todayCount = 0;
    let overdueCount = 0;
    let upcomingCount = 0;

    if (mounted) {
      const todayStart = startOfDay(new Date());
      for (const t of open) {
        if (!t.due_date) continue;
        const d = parseISO(t.due_date);
        if (!isValid(d)) continue;
        if (isToday(d)) todayCount++;
        else if (d < todayStart) overdueCount++;
        else if (isFuture(d)) upcomingCount++;
      }
    }

    const total = tasks.length;
    const completionRate = total > 0 ? Math.round((done.length / total) * 100) : 0;

    return {
      openCount: open.length,
      doneCount: done.length,
      inboxCount: inbox.length,
      todayCount,
      overdueCount,
      upcomingCount,
      completionRate,
    };
  }, [tasks, mounted]);

  const filteredTasks = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const todayStart = mounted ? startOfDay(new Date()) : null;

    return tasks
      .filter((t) => {
        if (activeTab === "done") {
          if (t.status !== "done") return false;
        } else {
          if (t.status === "done") return false;
          if (activeTab === "inbox") {
            if (t.due_date) return false;
          } else if (activeTab === "today") {
            if (!mounted || !t.due_date) return false;
            const d = parseISO(t.due_date);
            if (!isValid(d) || !isToday(d)) return false;
          } else if (activeTab === "overdue") {
            if (!mounted || !todayStart || !t.due_date) return false;
            const d = parseISO(t.due_date);
            if (!isValid(d) || isToday(d) || d >= todayStart) return false;
          } else if (activeTab === "upcoming") {
            if (!mounted || !todayStart || !t.due_date) return false;
            const d = parseISO(t.due_date);
            if (!isValid(d) || isToday(d) || d < todayStart) return false;
          }
        }

        if (priorityFilter !== "all" && t.priority !== priorityFilter) return false;
        if (projectFilter !== "all") {
          if (projectFilter === "personal" && t.project_id !== null) return false;
          if (projectFilter !== "personal" && t.project_id !== projectFilter) return false;
        }
        if (q) {
          const hay = `${t.title} ${t.description || ""}`.toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      })
      .sort((a, b) => {
        // On "done" tab with default sort, show most recently completed first
        if (activeTab === "done" && sortBy === "priority") {
          return (
            toTimestamp(b.completed_at || b.updated_at, 0) -
            toTimestamp(a.completed_at || a.updated_at, 0)
          );
        }

        if (sortBy === "due_date") {
          const aDue = toTimestamp(a.due_date, Number.MAX_SAFE_INTEGER);
          const bDue = toTimestamp(b.due_date, Number.MAX_SAFE_INTEGER);
          if (aDue !== bDue) return aDue - bDue;
          return (
            (PRIORITY_META[a.priority]?.order ?? 2) -
            (PRIORITY_META[b.priority]?.order ?? 2)
          );
        }

        if (sortBy === "created_at") {
          return toTimestamp(b.created_at, 0) - toTimestamp(a.created_at, 0);
        }

        if (sortBy === "duration") {
          const dDiff = (a.estimated_minutes || 30) - (b.estimated_minutes || 30);
          if (dDiff !== 0) return dDiff;
        }

        // Default: in_progress tasks boost subtly within same priority, then priority -> earliest due -> newest created
        const pDiff =
          (PRIORITY_META[a.priority]?.order ?? 2) -
          (PRIORITY_META[b.priority]?.order ?? 2);
        if (pDiff !== 0) return pDiff;
        if (a.status === "in_progress" && b.status !== "in_progress") return -1;
        if (b.status === "in_progress" && a.status !== "in_progress") return 1;
        const aDue = toTimestamp(a.due_date, Number.MAX_SAFE_INTEGER);
        const bDue = toTimestamp(b.due_date, Number.MAX_SAFE_INTEGER);
        if (aDue !== bDue) return aDue - bDue;
        return toTimestamp(b.created_at, 0) - toTimestamp(a.created_at, 0);
      });
  }, [tasks, activeTab, searchQuery, priorityFilter, projectFilter, sortBy, mounted]);

  const applyQuickDatePreset = (offsetDays: number) => {
    const target = addDays(new Date(), offsetDays);
    setQuickDate(format(target, "yyyy-MM-dd"));
    if (!quickTime) setQuickTime("09:00");
  };

  const applyModalDatePreset = (offsetDays: number) => {
    const target = addDays(new Date(), offsetDays);
    setFormDate(format(target, "yyyy-MM-dd"));
    if (!formTime) setFormTime("09:00");
  };

  if (isLoading) {
    return (
      <div className="flex h-[calc(100dvh-10rem)] items-center justify-center">
        <div className="flex flex-col items-center gap-3">
          <Loader2 className="h-8 w-8 animate-spin text-primary" />
          <p className="text-sm text-muted-foreground">Đang tải Nhiệm vụ cá nhân...</p>
        </div>
      </div>
    );
  }

  const nowDate = mounted ? new Date() : null;
  const todayStartDate = nowDate ? startOfDay(nowDate) : null;

  return (
    <div className="max-w-6xl mx-auto space-y-4 sm:space-y-5 pb-24">
      {/* 1. Header */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
        <div className="min-w-0 flex-1">
          <h1 className="text-xl sm:text-2xl font-bold tracking-tight flex items-center gap-2">
            <CheckSquare className="h-6 w-6 sm:h-7 sm:w-7 text-emerald-500 shrink-0" />
            <span className="truncate">{t.pages.tasks.title}</span>
          </h1>
          <p className="text-xs sm:text-sm text-muted-foreground mt-0.5">
            {t.pages.tasks.subtitle}
          </p>
        </div>

        <div className="flex items-center gap-2 shrink-0 flex-wrap">
          <Button asChild variant="outline" size="sm" className="h-9 text-xs gap-1.5 whitespace-nowrap">
            <Link href="/calendar">
              <CalendarDays className="h-3.5 w-3.5 text-primary" />
              <span>Xếp giờ trên Lịch</span>
            </Link>
          </Button>
          <Button
            size="sm"
            onClick={openCreateModal}
            className="h-9 text-xs gap-1.5 whitespace-nowrap"
          >
            <Plus className="h-4 w-4" />
            <span>Tạo nhiệm vụ chi tiết</span>
          </Button>
        </div>
      </div>

      {/* 2. Summary KPI Strip (Compact 3+2 on Mobile, 5 cols on Desktop) */}
      <div className="grid grid-cols-3 sm:grid-cols-5 gap-2 sm:gap-3">
        <button
          type="button"
          onClick={() => setActiveTab("open")}
          className={cn(
            "text-left p-2.5 sm:p-3.5 rounded-xl border bg-card/70 hover:bg-muted/40 transition-colors",
            activeTab === "open" && "ring-2 ring-primary/30 border-primary/40"
          )}
        >
          <span className="text-[10px] sm:text-[11px] font-semibold uppercase tracking-wider text-muted-foreground block truncate">
            Đang mở
          </span>
          <span className="text-xl sm:text-2xl font-bold font-mono mt-0.5 block">
            {metrics.openCount}
          </span>
        </button>

        <button
          type="button"
          onClick={() => setActiveTab("today")}
          className={cn(
            "text-left p-2.5 sm:p-3.5 rounded-xl border bg-card/70 hover:bg-muted/40 transition-colors",
            activeTab === "today" && "ring-2 ring-blue-500/30 border-blue-500/40"
          )}
        >
          <span className="text-[10px] sm:text-[11px] font-semibold uppercase tracking-wider text-blue-600 dark:text-blue-400 block truncate">
            Hôm nay
          </span>
          <span className="text-xl sm:text-2xl font-bold font-mono mt-0.5 block">
            {metrics.todayCount}
          </span>
        </button>

        <button
          type="button"
          onClick={() => setActiveTab("overdue")}
          className={cn(
            "text-left p-2.5 sm:p-3.5 rounded-xl border bg-card/70 hover:bg-muted/40 transition-colors",
            activeTab === "overdue" && "ring-2 ring-rose-500/30 border-rose-500/40"
          )}
        >
          <span className="text-[10px] sm:text-[11px] font-semibold uppercase tracking-wider text-rose-600 dark:text-rose-400 block truncate">
            Quá hạn
          </span>
          <span className="text-xl sm:text-2xl font-bold font-mono mt-0.5 block text-rose-600 dark:text-rose-400">
            {metrics.overdueCount}
          </span>
        </button>

        <button
          type="button"
          onClick={() => setActiveTab("inbox")}
          className={cn(
            "text-left p-2.5 sm:p-3.5 rounded-xl border bg-card/70 hover:bg-muted/40 transition-colors",
            activeTab === "inbox" && "ring-2 ring-amber-500/30 border-amber-500/40"
          )}
        >
          <span className="text-[10px] sm:text-[11px] font-semibold uppercase tracking-wider text-amber-600 dark:text-amber-400 block truncate">
            Chờ xếp lịch
          </span>
          <span className="text-xl sm:text-2xl font-bold font-mono mt-0.5 block">
            {metrics.inboxCount}
          </span>
        </button>

        <button
          type="button"
          onClick={() => setActiveTab("done")}
          className={cn(
            "text-left p-2.5 sm:p-3.5 rounded-xl border bg-card/70 hover:bg-muted/40 transition-colors col-span-2 sm:col-span-1",
            activeTab === "done" && "ring-2 ring-emerald-500/30 border-emerald-500/40"
          )}
        >
          <span className="flex items-center justify-between text-[10px] sm:text-[11px] font-semibold uppercase tracking-wider text-emerald-600 dark:text-emerald-400 gap-1">
            <span className="truncate">Hoàn thành</span>
            <span className="font-mono shrink-0">{metrics.completionRate}%</span>
          </span>
          <span className="text-xl sm:text-2xl font-bold font-mono mt-0.5 block">
            {metrics.doneCount}
          </span>
          <Progress value={metrics.completionRate} className="h-1.5 mt-1" />
        </button>
      </div>

      {/* 3. Dedicated Personal Task Quick-Add Composer */}
      <form
        onSubmit={handleQuickAddTask}
        className="rounded-xl border border-emerald-500/25 bg-card/80 p-3.5 sm:p-4 shadow-xs space-y-2.5 sm:space-y-3"
      >
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <div className="flex items-center gap-2 text-xs font-semibold text-foreground">
            <CheckCircle2 className="h-4 w-4 text-emerald-500 shrink-0" />
            <span>Thêm nhanh Nhiệm vụ cá nhân</span>
          </div>
          <span className="hidden sm:inline text-[11px] text-muted-foreground">
            Luôn tạo Nhiệm vụ cá nhân • Phím tắt <kbd className="px-1 py-0.5 rounded bg-muted font-mono text-[10px]">N</kbd> nhập nhanh, <kbd className="px-1 py-0.5 rounded bg-muted font-mono text-[10px]">/</kbd> tìm kiếm
          </span>
        </div>

        <div className="flex flex-col sm:flex-row gap-2">
          <div className="relative flex-1 min-w-0">
            <Input
              ref={quickInputRef}
              aria-label="Tiêu đề nhiệm vụ cá nhân mới"
              value={quickTitle}
              onChange={(e) => setQuickTitle(e.target.value)}
              spellCheck={false}
              autoComplete="off"
              placeholder="VD: Đóng tiền điện 500k chiều mai 15h, Ôn bài IELTS..."
              className="h-10 bg-background text-sm"
            />
          </div>
          <Button
            type="submit"
            disabled={isCreating || !quickTitle.trim()}
            className="h-10 px-4 text-xs font-semibold gap-1.5 shrink-0 bg-emerald-600 hover:bg-emerald-700 text-white"
          >
            {isCreating ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <Plus className="h-4 w-4" />
            )}
            <span>Thêm nhiệm vụ</span>
          </Button>
        </div>

        {/* Mobile compact options toggle + quick date shortcuts */}
        <div className="flex sm:hidden items-center justify-between gap-2 pt-0.5">
          <button
            type="button"
            onClick={() => setShowMobileOptions((prev) => !prev)}
            className={cn(
              "inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md border text-[11px] font-medium transition-colors",
              showMobileOptions || activeQuickOptionsCount > 0
                ? "border-primary/40 bg-primary/10 text-primary"
                : "border-border bg-background text-muted-foreground"
            )}
          >
            <SlidersHorizontal className="h-3 w-3" />
            <span>Tùy chọn</span>
            {activeQuickOptionsCount > 0 && (
              <span className="px-1 rounded-full bg-primary text-primary-foreground text-[10px] font-mono">
                {activeQuickOptionsCount}
              </span>
            )}
          </button>

          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => applyQuickDatePreset(0)}
              className="px-2 py-1 rounded-md border bg-background hover:bg-muted text-[11px] font-medium text-muted-foreground hover:text-foreground"
            >
              Hôm nay
            </button>
            <button
              type="button"
              onClick={() => applyQuickDatePreset(1)}
              className="px-2 py-1 rounded-md border bg-background hover:bg-muted text-[11px] font-medium text-muted-foreground hover:text-foreground"
            >
              Ngày mai
            </button>
          </div>
        </div>

        {/* Inline metadata pickers (collapsible on mobile, always visible on sm+) */}
        <div
          className={cn(
            "grid grid-cols-2 sm:flex sm:flex-wrap items-center gap-2 pt-0.5",
            !showMobileOptions && "hidden sm:flex"
          )}
        >
          <div className="w-full sm:w-32">
            <Select
              value={quickPriority}
              onValueChange={(v) => setQuickPriority(v as TaskPriority)}
            >
              <SelectTrigger aria-label="Độ ưu tiên" className="h-8 text-xs bg-background">
                <SelectValue placeholder="Ưu tiên" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="urgent">Khẩn cấp</SelectItem>
                <SelectItem value="high">Ưu tiên cao</SelectItem>
                <SelectItem value="medium">Bình thường</SelectItem>
                <SelectItem value="low">Thấp</SelectItem>
              </SelectContent>
            </Select>
          </div>

          <div className="w-full sm:w-28">
            <Select value={quickDuration} onValueChange={setQuickDuration}>
              <SelectTrigger
                aria-label="Thời lượng dự kiến"
                className="h-8 text-xs bg-background"
              >
                <SelectValue placeholder="Thời lượng" />
              </SelectTrigger>
              <SelectContent>
                {DURATION_OPTIONS.map((m) => (
                  <SelectItem key={m} value={String(m)}>
                    {m} phút
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div className="col-span-2 sm:col-span-1 flex items-center gap-1.5 flex-wrap">
            <Input
              type="date"
              aria-label="Ngày hạn"
              value={quickDate}
              onChange={(e) => {
                const next = e.target.value;
                setQuickDate(next);
                if (!next) setQuickTime("");
              }}
              className="h-8 flex-1 sm:flex-none sm:w-36 text-xs bg-background px-2"
            />
            {quickDate && (
              <>
                <Input
                  type="time"
                  aria-label="Giờ hạn"
                  value={quickTime}
                  onChange={(e) => setQuickTime(e.target.value)}
                  className="h-8 w-28 text-xs bg-background px-2"
                />
                <button
                  type="button"
                  onClick={() => {
                    setQuickDate("");
                    setQuickTime("");
                  }}
                  aria-label="Xóa ngày hạn"
                  title="Xóa hạn (chuyển về Chờ xếp lịch)"
                  className="h-8 w-8 inline-flex items-center justify-center rounded-md border bg-background text-muted-foreground hover:text-destructive hover:border-destructive/40 transition-colors shrink-0"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </>
            )}
            {!quickDate && (
              <div className="hidden sm:flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => applyQuickDatePreset(0)}
                  className="h-8 px-2 rounded-md border bg-background hover:bg-muted text-[11px] font-medium text-muted-foreground hover:text-foreground transition-colors"
                >
                  Hôm nay
                </button>
                <button
                  type="button"
                  onClick={() => applyQuickDatePreset(1)}
                  className="h-8 px-2 rounded-md border bg-background hover:bg-muted text-[11px] font-medium text-muted-foreground hover:text-foreground transition-colors"
                >
                  Mai
                </button>
              </div>
            )}
          </div>

          <div className="w-full sm:w-36">
            <Select value={quickRecurrence} onValueChange={setQuickRecurrence}>
              <SelectTrigger
                aria-label="Chu kỳ lặp lại"
                className="h-8 text-xs bg-background"
              >
                <SelectValue placeholder="Lặp lại" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="none">Không lặp</SelectItem>
                <SelectItem value="daily">Hằng ngày</SelectItem>
                <SelectItem value="weekdays">Thứ 2 – Thứ 6</SelectItem>
                <SelectItem value="weekly">Hằng tuần</SelectItem>
                <SelectItem value="monthly">Hằng tháng</SelectItem>
              </SelectContent>
            </Select>
          </div>

          {projects.length > 0 && (
            <div className="w-full sm:w-44">
              <Select value={quickProjectId} onValueChange={setQuickProjectId}>
                <SelectTrigger
                  aria-label="Dự án liên kết"
                  className="h-8 text-xs bg-background"
                >
                  <SelectValue placeholder="Gắn dự án" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="none">Cá nhân (Riêng lẻ)</SelectItem>
                  {projects.map((p) => (
                    <SelectItem key={p.id} value={p.id}>
                      {p.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          )}
        </div>

        {/* Live NLP Preview Badge (always visible when date detected, even on mobile) */}
        {!quickDate && quickNlpPreview?.date && (
          <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
            <Badge
              variant="outline"
              className="h-6 text-[11px] gap-1 text-blue-600 dark:text-blue-400 border-blue-500/30 bg-blue-500/5"
            >
              <Sparkles className="h-3 w-3 shrink-0" />
              <span>
                Hạn: {format(quickNlpPreview.date, "HH:mm, dd/MM", { locale: vi })}
              </span>
            </Badge>
            {quickNlpPreview.cleanedDescription && (
              <Badge variant="secondary" className="h-6 text-[11px] font-normal">
                Tiêu đề: <b className="ml-1 text-foreground">{quickNlpPreview.cleanedDescription}</b>
              </Badge>
            )}
          </div>
        )}
      </form>

      {/* 4. View Tabs (Row 1 - Zero Clipping) & Search/Filters/Sort (Row 2) */}
      <div className="space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="max-w-full overflow-x-auto pb-0.5">
            <div
              role="tablist"
              aria-label="Phân loại danh sách nhiệm vụ"
              className="inline-flex items-center rounded-lg border bg-muted/40 p-1 gap-1 text-xs"
            >
              {(
                [
                  { id: "open", label: "Đang mở", count: metrics.openCount },
                  { id: "today", label: "Hôm nay", count: metrics.todayCount },
                  { id: "inbox", label: "Chờ xếp lịch", count: metrics.inboxCount },
                  { id: "upcoming", label: "Sắp tới", count: metrics.upcomingCount },
                  { id: "overdue", label: "Quá hạn", count: metrics.overdueCount },
                  { id: "done", label: "Đã xong", count: metrics.doneCount },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={activeTab === tab.id}
                  onClick={() => setActiveTab(tab.id)}
                  className={cn(
                    "px-2.5 py-1.5 rounded-md font-medium whitespace-nowrap transition-all flex items-center gap-1.5",
                    activeTab === tab.id
                      ? "bg-background text-foreground shadow-xs font-semibold"
                      : "text-muted-foreground hover:text-foreground"
                  )}
                >
                  <span>{tab.label}</span>
                  <span
                    className={cn(
                      "text-[10px] font-mono px-1.5 py-0.5 rounded-full leading-none",
                      tab.id === "overdue" && tab.count > 0
                        ? "bg-rose-500/15 text-rose-600 dark:text-rose-400 font-semibold"
                        : "bg-muted text-muted-foreground"
                    )}
                  >
                    {tab.count}
                  </span>
                </button>
              ))}
            </div>
          </div>

          {activeTab === "done" && metrics.doneCount > 0 && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setIsClearDoneOpen(true)}
              className="h-8 text-xs gap-1.5 text-destructive border-destructive/30 hover:bg-destructive/10 hover:text-destructive shrink-0"
            >
              <Trash2 className="h-3.5 w-3.5" />
              <span>Dọn việc đã xong ({metrics.doneCount})</span>
            </Button>
          )}
        </div>

        {/* Row 2: Search + Filters + Sort + Clear Filters */}
        <div className="grid grid-cols-2 sm:flex sm:flex-wrap items-center gap-2">
          <div className="relative col-span-2 sm:flex-1 sm:min-w-[200px] sm:max-w-xs">
            <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-muted-foreground pointer-events-none" />
            <Input
              ref={searchInputRef}
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Tìm nhiệm vụ... (nhấn /)"
              className="h-8 pl-8 pr-7 text-xs bg-background"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery("")}
                aria-label="Xóa từ khóa tìm kiếm"
                className="absolute right-2 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>

          <div className="w-full sm:w-36">
            <Select
              value={priorityFilter}
              onValueChange={(v) => setPriorityFilter(v as TaskPriority | "all")}
            >
              <SelectTrigger
                aria-label="Lọc theo ưu tiên"
                className="h-8 text-xs bg-background"
              >
                <SelectValue placeholder="Ưu tiên" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">Mọi ưu tiên</SelectItem>
                <SelectItem value="urgent">Khẩn cấp</SelectItem>
                <SelectItem value="high">Cao</SelectItem>
                <SelectItem value="medium">Bình thường</SelectItem>
                <SelectItem value="low">Thấp</SelectItem>
              </SelectContent>
            </Select>
          </div>

          {projects.length > 0 && (
            <div className="w-full sm:w-40">
              <Select value={projectFilter} onValueChange={setProjectFilter}>
                <SelectTrigger
                  aria-label="Lọc theo dự án"
                  className="h-8 text-xs bg-background"
                >
                  <SelectValue placeholder="Phân loại" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">Mọi nguồn</SelectItem>
                  <SelectItem value="personal">Chỉ cá nhân</SelectItem>
                  {projects.map((p) => (
                    <SelectItem key={p.id} value={p.id}>
                      {p.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          )}

          <div className="col-span-2 sm:col-span-1 w-full sm:w-44 sm:ml-auto">
            <Select
              value={sortBy}
              onValueChange={(v) => setSortBy(v as TaskSortOption)}
            >
              <SelectTrigger
                aria-label="Sắp xếp danh sách"
                className="h-8 text-xs bg-background"
              >
                <span className="flex items-center gap-1.5 truncate">
                  <ArrowUpDown className="h-3 w-3 text-muted-foreground shrink-0" />
                  <SelectValue placeholder="Sắp xếp" />
                </span>
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="priority">
                  {activeTab === "done" ? "Xong gần nhất" : "Theo độ ưu tiên"}
                </SelectItem>
                <SelectItem value="due_date">Hạn sớm nhất</SelectItem>
                <SelectItem value="created_at">Mới tạo nhất</SelectItem>
                <SelectItem value="duration">Thời lượng ngắn trước</SelectItem>
              </SelectContent>
            </Select>
          </div>

          {hasActiveFilters && (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={resetAllFilters}
              className="col-span-2 sm:col-span-1 h-8 px-2.5 text-xs gap-1 text-muted-foreground hover:text-foreground"
            >
              <RotateCcw className="h-3 w-3" />
              <span>Xóa bộ lọc</span>
            </Button>
          )}
        </div>
      </div>

      {/* 5. Task List */}
      <div className="space-y-2">
        {filteredTasks.map((task) => {
          const parsedDue = task.due_date ? parseISO(task.due_date) : null;
          const validDue = parsedDue && isValid(parsedDue) ? parsedDue : null;
          const isOverdueTask =
            mounted &&
            todayStartDate !== null &&
            validDue !== null &&
            task.status !== "done" &&
            !isToday(validDue) &&
            validDue < todayStartDate;
          const isTodayTask = mounted && validDue !== null && isToday(validDue);
          const isLateToday =
            isTodayTask &&
            nowDate !== null &&
            validDue !== null &&
            task.status !== "done" &&
            validDue < nowDate;
          const proj = task.project_id ? projectMap.get(task.project_id) : undefined;
          const pMeta = PRIORITY_META[task.priority] || PRIORITY_META.medium;

          return (
            <div
              key={task.id}
              className={cn(
                "group flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 sm:gap-3 p-3 sm:p-3.5 rounded-xl border bg-card/80 hover:bg-muted/30 transition-all shadow-xs",
                task.status === "in_progress" &&
                "border-indigo-500/40 bg-indigo-500/[0.03]",
                task.status === "done" && "opacity-65 bg-muted/20"
              )}
            >
              <div className="flex items-start gap-3 flex-1 min-w-0">
                <button
                  type="button"
                  onClick={() => handleToggleComplete(task)}
                  aria-label={
                    task.status === "done"
                      ? `Mở lại nhiệm vụ "${task.title}"`
                      : `Hoàn thành nhiệm vụ "${task.title}"`
                  }
                  className="mt-0.5 text-muted-foreground hover:text-emerald-600 transition-colors shrink-0"
                >
                  {task.status === "done" ? (
                    <CheckSquare className="h-5 w-5 text-emerald-500" />
                  ) : (
                    <Square className="h-5 w-5" />
                  )}
                </button>

                <div className="flex-1 min-w-0 space-y-1">
                  <div className="flex items-center gap-2 flex-wrap">
                    <button
                      type="button"
                      onClick={() => openEditModal(task)}
                      className={cn(
                        "text-left text-sm font-semibold text-foreground hover:text-primary transition-colors break-words",
                        task.status === "done" && "line-through text-muted-foreground"
                      )}
                    >
                      {task.title}
                    </button>

                    {task.status === "in_progress" && (
                      <Badge
                        variant="outline"
                        className="text-[10px] px-1.5 py-0 h-5 gap-1 border-indigo-500/40 bg-indigo-500/10 text-indigo-600 dark:text-indigo-400 font-semibold"
                      >
                        <span className="h-1.5 w-1.5 rounded-full bg-indigo-500 animate-pulse" />
                        <span>Đang làm</span>
                      </Badge>
                    )}
                  </div>

                  {task.description && (
                    <p className="text-xs text-muted-foreground line-clamp-2">
                      {task.description}
                    </p>
                  )}

                  <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                    <Badge
                      variant="outline"
                      className={cn(
                        "text-[10px] px-1.5 py-0 h-5 font-medium",
                        pMeta.badgeClass
                      )}
                    >
                      {pMeta.label}
                    </Badge>

                    {validDue ? (
                      <Badge
                        variant="outline"
                        className={cn(
                          "text-[10px] px-1.5 py-0 h-5 font-mono gap-1",
                          isOverdueTask
                            ? "border-rose-500/40 bg-rose-500/10 text-rose-600 dark:text-rose-400"
                            : isLateToday
                              ? "border-amber-500/40 bg-amber-500/10 text-amber-700 dark:text-amber-400"
                              : isTodayTask
                                ? "border-blue-500/40 bg-blue-500/10 text-blue-600 dark:text-blue-400"
                                : "text-muted-foreground"
                        )}
                      >
                        {isOverdueTask || isLateToday ? (
                          <AlertTriangle className="h-2.5 w-2.5" />
                        ) : (
                          <Calendar className="h-2.5 w-2.5" />
                        )}
                        <span>
                          {mounted
                            ? `${format(validDue, "HH:mm dd/MM/yyyy", { locale: vi })}${isLateToday ? " • Trễ giờ" : ""}`
                            : "--"}
                        </span>
                      </Badge>
                    ) : (
                      <Badge
                        variant="outline"
                        className="text-[10px] px-1.5 py-0 h-5 border-dashed text-muted-foreground gap-1"
                      >
                        <Inbox className="h-2.5 w-2.5" />
                        <span>Chờ xếp lịch</span>
                      </Badge>
                    )}

                    {task.estimated_minutes != null && task.estimated_minutes > 0 && (
                      <Badge
                        variant="secondary"
                        className="text-[10px] px-1.5 py-0 h-5 gap-1 font-mono"
                      >
                        <Clock className="h-2.5 w-2.5" />
                        <span>{task.estimated_minutes}p</span>
                      </Badge>
                    )}

                    {task.is_recurring && task.recurrence_rule && (
                      <Badge
                        variant="outline"
                        className="text-[10px] px-1.5 py-0 h-5 gap-1 border-primary/30 text-primary"
                      >
                        <RotateCw className="h-2.5 w-2.5" />
                        <span>{RECURRENCE_LABELS[task.recurrence_rule] || "Lặp lại"}</span>
                      </Badge>
                    )}

                    {proj && (
                      <Badge
                        variant="outline"
                        className="text-[10px] px-1.5 py-0 h-5 gap-1"
                      >
                        <span
                          className="h-2 w-2 rounded-full shrink-0"
                          style={{ backgroundColor: proj.color || "#3b82f6" }}
                        />
                        <FolderKanban className="h-2.5 w-2.5 text-muted-foreground" />
                        <span className="truncate max-w-[140px]">{proj.name}</span>
                      </Badge>
                    )}
                  </div>
                </div>
              </div>

              {/* Row Actions (neatly aligned at bottom-right on mobile, right on sm+) */}
              <div className="flex items-center justify-end gap-1 shrink-0 pt-1.5 sm:pt-0 border-t border-border/50 sm:border-t-0">
                {task.status !== "done" && (
                  <>
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      onClick={() => handleToggleInProgress(task)}
                      aria-label={
                        task.status === "in_progress"
                          ? `Tạm dừng nhiệm vụ "${task.title}"`
                          : `Bắt đầu làm nhiệm vụ "${task.title}"`
                      }
                      title={
                        task.status === "in_progress"
                          ? "Tạm dừng (chuyển về Cần làm)"
                          : "Bắt đầu làm (Đang làm)"
                      }
                      className={cn(
                        "h-8 w-8 p-0",
                        task.status === "in_progress"
                          ? "text-indigo-600 dark:text-indigo-400 bg-indigo-500/10 hover:bg-indigo-500/20"
                          : "text-muted-foreground hover:text-indigo-600"
                      )}
                    >
                      {task.status === "in_progress" ? (
                        <Pause className="h-3.5 w-3.5" />
                      ) : (
                        <Play className="h-3.5 w-3.5" />
                      )}
                    </Button>

                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      onClick={() => {
                        const store = usePomodoroStore.getState();
                        const target = {
                          title: task.title,
                          projectId: task.project_id || null,
                          cardId: null,
                          taskId: task.id,
                        };
                        const isSameRunning =
                          store.status === "running" && store.linkedTarget?.taskId === task.id;
                        if (!isSameRunning) {
                          if (
                            store.mode === "short_break" ||
                            store.mode === "long_break" ||
                            store.linkedTarget?.taskId !== task.id
                          ) {
                            store.switchMode("pomodoro");
                          }
                          store.setLinkedTarget(target);
                          store.start();
                        }
                        toast.success(`Đang tập trung Pomodoro: "${task.title}"`, {
                          action: {
                            label: "Mở Studio",
                            onClick: () =>
                              router.push(`/pomodoro?taskId=${encodeURIComponent(task.id)}`),
                          },
                        });
                      }}
                      aria-label={`Tập trung Pomodoro cho "${task.title}"`}
                      title="Tập trung ngay (Pomodoro)"
                      className="h-8 w-8 p-0 text-muted-foreground hover:text-rose-600 dark:hover:text-rose-400 hover:bg-rose-500/10"
                    >
                      <Timer className="h-4 w-4" />
                    </Button>
                  </>
                )}

                {projects.length > 0 && task.status !== "done" && (
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={() => openPromoteModal(task)}
                    aria-label={`Đẩy "${task.title}" sang 4gaBoards`}
                    title="Đẩy thành thẻ Kanban (4gaBoards)"
                    className="h-8 w-8 p-0 text-muted-foreground hover:text-blue-600"
                  >
                    <FolderKanban className="h-3.5 w-3.5" />
                  </Button>
                )}

                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => openEditModal(task)}
                  aria-label={`Chỉnh sửa nhiệm vụ "${task.title}"`}
                  title="Chỉnh sửa / Đặt lịch"
                  className="h-8 w-8 p-0 text-muted-foreground hover:text-foreground"
                >
                  <Pencil className="h-3.5 w-3.5" />
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => setPendingDeleteTask(task)}
                  aria-label={`Xóa nhiệm vụ "${task.title}"`}
                  title="Xóa nhiệm vụ"
                  className="h-8 w-8 p-0 text-muted-foreground hover:text-destructive"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </Button>
              </div>
            </div>
          );
        })}

        {filteredTasks.length === 0 && (
          <div className="rounded-xl border border-dashed bg-card/40 p-8 sm:p-10 text-center space-y-2.5">
            <CheckCircle2 className="h-9 w-9 text-emerald-500/70 mx-auto" />
            <p className="text-sm font-semibold text-foreground">
              {hasActiveFilters
                ? "Không tìm thấy nhiệm vụ khớp bộ lọc"
                : "Không có nhiệm vụ nào trong mục này"}
            </p>
            <p className="text-xs text-muted-foreground max-w-md mx-auto">
              {hasActiveFilters
                ? "Hãy thử xóa bớt bộ lọc tìm kiếm hoặc chuyển sang tab khác."
                : "Hãy thêm nhiệm vụ mới ngay ở thanh nhập phía trên hoặc chuyển sang tab khác để xem các việc đã lên lịch."}
            </p>
            {hasActiveFilters && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={resetAllFilters}
                className="h-8 text-xs gap-1.5 mt-1"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                <span>Xóa tất cả bộ lọc</span>
              </Button>
            )}
          </div>
        )}
      </div>

      {/* 6. Compact Create / Edit Personal Task Modal (fits comfortably inside 768px desktop height) */}
      <Dialog open={isModalOpen} onOpenChange={setIsModalOpen}>
        <DialogContent className="sm:max-w-lg p-5 gap-3">
          <DialogHeader className="space-y-1">
            <DialogTitle className="text-base sm:text-lg">
              {editingTask ? "Chỉnh sửa Nhiệm vụ cá nhân" : "Tạo Nhiệm vụ cá nhân mới"}
            </DialogTitle>
            <DialogDescription className="text-xs">
              Thiết lập chi tiết mức ưu tiên, hạn hoàn thành, thời lượng dự kiến và chu kỳ lặp lại.
            </DialogDescription>
          </DialogHeader>

          <form onSubmit={handleSaveModal} className="space-y-3">
            <div className="space-y-1">
              <Label htmlFor="task-title" className="text-xs">
                Tiêu đề nhiệm vụ *
              </Label>
              <Input
                id="task-title"
                required
                value={formTitle}
                onChange={(e) => setFormTitle(e.target.value)}
                placeholder="VD: Hoàn thiện hồ sơ quyết toán thuế"
                className="h-9 text-sm"
              />
            </div>

            <div className="space-y-1">
              <Label htmlFor="task-desc" className="text-xs">
                Ghi chú / Mô tả
              </Label>
              <Textarea
                id="task-desc"
                rows={2}
                value={formDescription}
                onChange={(e) => setFormDescription(e.target.value)}
                placeholder="Chi tiết các bước cần làm, tài liệu liên quan..."
                className="min-h-[60px] text-sm"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <div className="space-y-1">
                <Label htmlFor="task-priority" className="text-xs">
                  Độ ưu tiên
                </Label>
                <Select
                  value={formPriority}
                  onValueChange={(v) => setFormPriority(v as TaskPriority)}
                >
                  <SelectTrigger
                    id="task-priority"
                    aria-label="Độ ưu tiên"
                    className="h-9 text-xs"
                  >
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="urgent">Khẩn cấp</SelectItem>
                    <SelectItem value="high">Cao</SelectItem>
                    <SelectItem value="medium">Bình thường</SelectItem>
                    <SelectItem value="low">Thấp</SelectItem>
                  </SelectContent>
                </Select>
              </div>

              <div className="space-y-1">
                <Label htmlFor="task-status" className="text-xs">
                  Trạng thái
                </Label>
                <Select
                  value={formStatus}
                  onValueChange={(v) => setFormStatus(v as TaskStatus)}
                >
                  <SelectTrigger
                    id="task-status"
                    aria-label="Trạng thái"
                    className="h-9 text-xs"
                  >
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="todo">Cần làm</SelectItem>
                    <SelectItem value="in_progress">Đang làm</SelectItem>
                    <SelectItem value="done">Đã hoàn thành</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <div className="space-y-1">
                <div className="flex items-center justify-between gap-1">
                  <Label htmlFor="task-date" className="text-xs">
                    Ngày hạn
                  </Label>
                  <div className="flex items-center gap-1 text-[10px]">
                    <button
                      type="button"
                      onClick={() => applyModalDatePreset(0)}
                      className="text-primary hover:underline font-medium"
                    >
                      Hôm nay
                    </button>
                    <span className="text-muted-foreground">•</span>
                    <button
                      type="button"
                      onClick={() => applyModalDatePreset(1)}
                      className="text-primary hover:underline font-medium"
                    >
                      Mai
                    </button>
                    {formDate && (
                      <>
                        <span className="text-muted-foreground">•</span>
                        <button
                          type="button"
                          onClick={() => {
                            setFormDate("");
                            setFormTime("");
                          }}
                          className="text-destructive hover:underline font-medium"
                        >
                          Xóa hạn
                        </button>
                      </>
                    )}
                  </div>
                </div>
                <Input
                  id="task-date"
                  type="date"
                  value={formDate}
                  onChange={(e) => {
                    const next = e.target.value;
                    setFormDate(next);
                    if (!next) setFormTime("");
                  }}
                  className="h-9 text-xs"
                />
              </div>

              <div className="space-y-1">
                <Label htmlFor="task-time" className="text-xs">
                  Giờ hạn (mặc định 09:00)
                </Label>
                <Input
                  id="task-time"
                  type="time"
                  value={formTime}
                  disabled={!formDate}
                  onChange={(e) => setFormTime(e.target.value)}
                  className="h-9 text-xs"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <div className="space-y-1">
                <Label htmlFor="task-duration" className="text-xs">
                  Thời lượng dự kiến
                </Label>
                <Select value={formDuration} onValueChange={setFormDuration}>
                  <SelectTrigger
                    id="task-duration"
                    aria-label="Thời lượng dự kiến"
                    className="h-9 text-xs"
                  >
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {modalDurationOptions.map((m) => (
                      <SelectItem key={m} value={String(m)}>
                        {m} phút
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              <div className="space-y-1">
                <Label htmlFor="task-recurrence" className="text-xs">
                  Chu kỳ lặp lại
                </Label>
                <Select value={formRecurrence} onValueChange={setFormRecurrence}>
                  <SelectTrigger
                    id="task-recurrence"
                    aria-label="Chu kỳ lặp lại"
                    className="h-9 text-xs"
                  >
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="none">Không lặp</SelectItem>
                    <SelectItem value="daily">Hằng ngày</SelectItem>
                    <SelectItem value="weekdays">Thứ 2 – Thứ 6</SelectItem>
                    <SelectItem value="weekly">Hằng tuần</SelectItem>
                    <SelectItem value="monthly">Hằng tháng</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>

            {projects.length > 0 && (
              <div className="space-y-1">
                <Label htmlFor="task-project" className="text-xs">
                  Gắn dự án (tùy chọn)
                </Label>
                <Select value={formProjectId} onValueChange={setFormProjectId}>
                  <SelectTrigger
                    id="task-project"
                    aria-label="Gắn dự án"
                    className="h-9 text-xs"
                  >
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="none">Cá nhân (Không gắn dự án)</SelectItem>
                    {projects.map((p) => (
                      <SelectItem key={p.id} value={p.id}>
                        {p.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            )}

            <DialogFooter className="pt-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="h-9"
                onClick={() => setIsModalOpen(false)}
              >
                Hủy
              </Button>
              <Button
                type="submit"
                size="sm"
                className="h-9"
                disabled={isSavingModal || !formTitle.trim()}
              >
                {isSavingModal && (
                  <Loader2 className="h-4 w-4 animate-spin mr-1.5" />
                )}
                {editingTask ? "Lưu thay đổi" : "Tạo nhiệm vụ"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* 7. Delete Task Confirmation AlertDialog */}
      <AlertDialog
        open={Boolean(pendingDeleteTask)}
        onOpenChange={(open) => {
          if (!open) setPendingDeleteTask(null);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Xác nhận xóa nhiệm vụ?</AlertDialogTitle>
            <AlertDialogDescription>
              Bạn có chắc muốn xóa nhiệm vụ{" "}
              <span className="font-semibold text-foreground">
                &ldquo;{pendingDeleteTask?.title}&rdquo;
              </span>
              ? Các khung giờ Time-blocking liên kết với nhiệm vụ này trên Lịch cũng sẽ được gỡ bỏ.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Hủy</AlertDialogCancel>
            <AlertDialogAction
              onClick={confirmDeleteTask}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            >
              Xóa nhiệm vụ
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* 8. Clear Completed Tasks Confirmation AlertDialog */}
      <AlertDialog open={isClearDoneOpen} onOpenChange={setIsClearDoneOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Dọn sạch việc đã hoàn thành?</AlertDialogTitle>
            <AlertDialogDescription>
              Hành động này sẽ xóa vĩnh viễn{" "}
              <span className="font-semibold text-foreground">
                {metrics.doneCount} nhiệm vụ
              </span>{" "}
              trong mục Đã xong. Bạn không thể hoàn tác thao tác này.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={isClearingDone}>Hủy</AlertDialogCancel>
            <AlertDialogAction
              onClick={(e) => {
                e.preventDefault();
                confirmClearCompleted();
              }}
              disabled={isClearingDone}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            >
              {isClearingDone ? "Đang dọn..." : "Xóa tất cả"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* 9. Promote Task to 4gaBoards Card Dialog */}
      <Dialog
        open={Boolean(promoteTaskTarget)}
        onOpenChange={(open) => !open && setPromoteTaskTarget(null)}
      >
        <DialogContent className="sm:max-w-md">
          <form onSubmit={handleConfirmPromote} className="space-y-4">
            <DialogHeader>
              <DialogTitle className="flex items-center gap-2 text-base">
                <FolderKanban className="h-4 w-4 text-blue-500" />
                <span>Đẩy nhiệm vụ sang 4gaBoards</span>
              </DialogTitle>
              <DialogDescription>
                Chuyển &ldquo;{promoteTaskTarget?.title}&rdquo; thành thẻ công việc trên bảng dự án Kanban.
              </DialogDescription>
            </DialogHeader>

            <div className="space-y-3 text-xs">
              <div className="space-y-1">
                <Label className="text-xs">Dự án đích</Label>
                <Select
                  value={promoteProjectId}
                  onValueChange={(v) => {
                    setPromoteProjectId(v);
                    loadBoardsAndListsForProject(v);
                  }}
                >
                  <SelectTrigger className="h-9 text-xs">
                    <SelectValue placeholder="Chọn dự án" />
                  </SelectTrigger>
                  <SelectContent>
                    {projects.map((p) => (
                      <SelectItem key={p.id} value={p.id}>
                        {p.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <div className="space-y-1">
                  <Label className="text-xs">Bảng Kanban</Label>
                  <Select
                    value={promoteBoardId}
                    onValueChange={async (bId) => {
                      setPromoteBoardId(bId);
                      if (isDemo) {
                        const demoLists = peekStoredItem<KanbanList[]>(
                          DEMO_STORAGE_KEYS.BOARDS_LISTS,
                          []
                        )
                          .filter((l) => l.board_id === bId)
                          .sort((a, b) => a.position - b.position);
                        setPromoteLists(demoLists);
                        setPromoteListId(demoLists[0]?.id || "");
                      } else if (bId) {
                        const listRes = await getBoardListsAction(bId);
                        if (listRes.success && listRes.lists) {
                          const boardLists = [...listRes.lists].sort(
                            (a, b) => a.position - b.position
                          );
                          setPromoteLists(boardLists);
                          setPromoteListId(boardLists[0]?.id || "");
                        }
                      }
                    }}
                  >
                    <SelectTrigger className="h-9 text-xs">
                      <SelectValue placeholder="Chọn bảng" />
                    </SelectTrigger>
                    <SelectContent>
                      {promoteBoards.map((b) => (
                        <SelectItem key={b.id} value={b.id}>
                          {b.name}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>

                <div className="space-y-1">
                  <Label className="text-xs">Cột công việc</Label>
                  <Select value={promoteListId} onValueChange={setPromoteListId}>
                    <SelectTrigger className="h-9 text-xs">
                      <SelectValue placeholder="Chọn cột" />
                    </SelectTrigger>
                    <SelectContent>
                      {promoteLists.map((l) => (
                        <SelectItem key={l.id} value={l.id}>
                          {l.name}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              </div>
            </div>

            <DialogFooter>
              <Button type="button" variant="outline" size="sm" onClick={() => setPromoteTaskTarget(null)}>
                Hủy
              </Button>
              <Button type="submit" size="sm" disabled={isPromoting || !promoteListId}>
                {isPromoting ? "Đang tạo thẻ..." : "Đẩy sang 4gaBoards"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}

export default function PersonalTasksPage() {
  return (
    <Suspense
      fallback={
        <div className="flex h-96 items-center justify-center">
          <Loader2 className="h-8 w-8 animate-spin text-primary" />
        </div>
      }
    >
      <PersonalTasksContent />
    </Suspense>
  );
}
