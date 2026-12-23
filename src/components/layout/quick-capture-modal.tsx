"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import {
  Calendar,
  CheckSquare,
  Clock,
  FileText,
  Sparkles,
  Wallet,
  X,
} from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { parseVietnameseNaturalInput } from "@/lib/nlp/vi-parser";
import {
  createCalendarEventAction,
  createPersonalTaskAction,
} from "@/features/calendar/actions";
import { getInitialCalendarSeed } from "@/features/calendar/demo-seed";
import { saveNoteAction } from "@/features/notes/actions";
import { generateDemoNotes } from "@/features/notes/demo-seed";
import {
  createTransactionAction,
  getFinanceCategoriesAction,
  getWalletsAction,
} from "@/features/finance/actions";
import { BASELINE_RATES_TO_VND } from "@/lib/currency/exchange-rate";
import {
  CalendarEvent,
  FinanceCategory,
  NoteWithDetails,
  PersonalTask,
  TaskPriority,
  Wallet as WalletTypeModel,
} from "@/types/database.types";
import { isLocalDemoMode } from "@/lib/demo-mode";
import { usePwaInstall } from "@/hooks/use-pwa-install";
import {
  appendStoredItem,
  DEMO_STORAGE_KEYS,
  isWorkspaceBlankMode,
  peekStoredItem,
  setStoredItem,
} from "@/lib/offline/local-persistence";
import { addMinutes, format } from "date-fns";
import { vi } from "date-fns/locale";
import { toast } from "sonner";
import { cn } from "@/lib/utils";

export const QUICK_CAPTURE_OPEN_EVENT = "workspace:open-quick-capture";
export const WORKSPACE_DATA_CHANGED_EVENT = "workspace:data-changed";

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const TIME_HHMM_RE = /^\d{2}:\d{2}$/;

function getDefaultEventSlot(): { dateStr: string; timeStr: string } {
  const now = new Date();
  const nextHalfHour = new Date(now);
  const mins = nextHalfHour.getMinutes();
  if (mins < 30) {
    nextHalfHour.setMinutes(30, 0, 0);
  } else {
    nextHalfHour.setHours(nextHalfHour.getHours() + 1, 0, 0, 0);
  }
  return {
    dateStr: format(nextHalfHour, "yyyy-MM-dd"),
    timeStr: format(nextHalfHour, "HH:mm"),
  };
}

const PRIORITY_OPTIONS: Array<{ value: TaskPriority; label: string }> = [
  { value: "low", label: "Thấp" },
  { value: "medium", label: "Trung bình" },
  { value: "high", label: "Cao" },
  { value: "urgent", label: "Khẩn cấp" },
];

const TASK_DURATIONS = [15, 30, 45, 60] as const;
const EVENT_DURATIONS = [30, 60, 90] as const;
const QUICK_EXPENSE_AMOUNTS = [50000, 100000, 200000, 500000] as const;

type QuickCaptureMode = "task" | "event" | "note" | "expense";

export function QuickCaptureModal({ autoOpen = false }: { autoOpen?: boolean } = {}) {
  const router = useRouter();
  const { isDesktopApp } = usePwaInstall();
  const shortcutLabel = isDesktopApp ? "Ctrl+Shift+Space" : "Alt+N";
  const [open, setOpen] = React.useState(autoOpen);
  const [mode, setMode] = React.useState<QuickCaptureMode>("task");
  const [title, setTitle] = React.useState("");
  const [priority, setPriority] = React.useState<TaskPriority>("medium");
  const [taskDuration, setTaskDuration] = React.useState<number>(30);
  const [taskDate, setTaskDate] = React.useState<string>("");

  const [eventDate, setEventDate] = React.useState<string>("");
  const [eventTime, setEventTime] = React.useState<string>("09:00");
  const [eventDuration, setEventDuration] = React.useState<number>(60);

  const [noteContent, setNoteContent] = React.useState("");

  const [expenseAmount, setExpenseAmount] = React.useState("");
  const [expenseWallets, setExpenseWallets] = React.useState<WalletTypeModel[]>([]);
  const [expenseCategories, setExpenseCategories] = React.useState<FinanceCategory[]>([]);
  const [expenseWalletId, setExpenseWalletId] = React.useState("");
  const [expenseCategoryId, setExpenseCategoryId] = React.useState("");

  const [isSaving, setIsSaving] = React.useState(false);
  const isSubmittingRef = React.useRef(false);
  const sessionTokenRef = React.useRef(0);

  const resetAndPrefill = React.useCallback((nextMode: QuickCaptureMode = "task") => {
    const slot = getDefaultEventSlot();
    sessionTokenRef.current++;
    setMode(nextMode);
    setTitle("");
    setPriority("medium");
    setTaskDuration(30);
    setTaskDate("");
    setEventDate(slot.dateStr);
    setEventTime(slot.timeStr);
    setEventDuration(60);
    setNoteContent("");
    setExpenseAmount("");
  }, []);

  React.useEffect(() => {
    if (!open || mode !== "expense") return;

    let cancelled = false;
    async function loadFinanceMeta() {
      if (isLocalDemoMode()) {
        const storedWallets = peekStoredItem<WalletTypeModel[]>(
          DEMO_STORAGE_KEYS.FINANCE_WALLETS,
          []
        );
        const storedCategories = peekStoredItem<FinanceCategory[]>(
          DEMO_STORAGE_KEYS.FINANCE_CATEGORIES,
          []
        );
        if (cancelled) return;
        setExpenseWallets(storedWallets);
        const expCats = storedCategories.filter((c) => c.type === "expense");
        setExpenseCategories(expCats);
        if (storedWallets.length > 0 && !storedWallets.some((w) => w.id === expenseWalletId)) {
          const def = storedWallets.find((w) => w.is_default) || storedWallets[0];
          setExpenseWalletId(def.id);
        }
        if (expCats.length > 0 && !expCats.some((c) => c.id === expenseCategoryId)) {
          setExpenseCategoryId(expCats[0].id);
        }
        return;
      }

      try {
        const [wRes, cRes] = await Promise.all([
          getWalletsAction(),
          getFinanceCategoriesAction(),
        ]);
        if (cancelled) return;
        const wList = wRes.success && wRes.wallets ? wRes.wallets : [];
        const cList =
          cRes.success && cRes.categories
            ? cRes.categories.filter((c) => c.type === "expense")
            : [];
        setExpenseWallets(wList);
        setExpenseCategories(cList);
        if (wList.length > 0 && !wList.some((w) => w.id === expenseWalletId)) {
          const def = wList.find((w) => w.is_default) || wList[0];
          setExpenseWalletId(def.id);
        }
        if (cList.length > 0 && !cList.some((c) => c.id === expenseCategoryId)) {
          setExpenseCategoryId(cList[0].id);
        }
      } catch {
        // Silent fallback; user still sees feedback on submit
      }
    }

    loadFinanceMeta();
    return () => {
      cancelled = true;
    };
  }, [open, mode, expenseWalletId, expenseCategoryId]);

  React.useEffect(() => {
    const handleOpenEvent = (ev: Event) => {
      if (isSaving) return;
      const detail = (ev as CustomEvent<{ mode?: QuickCaptureMode }>).detail;
      const nextMode: QuickCaptureMode =
        detail?.mode === "event" || detail?.mode === "note" || detail?.mode === "expense"
          ? detail.mode
          : "task";
      resetAndPrefill(nextMode);
      setOpen(true);
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.isComposing || e.keyCode === 229) return;
      if (e.ctrlKey || e.metaKey || e.shiftKey || !e.altKey) return;
      if (e.key.toLowerCase() !== "n") return;

      const target = e.target as HTMLElement | null;
      const tagName = target?.tagName;
      if (
        tagName === "INPUT" ||
        tagName === "TEXTAREA" ||
        tagName === "SELECT" ||
        target?.isContentEditable
      ) {
        return;
      }

      if (open || document.querySelector('[role="dialog"]:not([data-portal-popup="true"])')) {
        return;
      }

      e.preventDefault();
      resetAndPrefill("task");
      setOpen(true);
    };

    window.addEventListener(QUICK_CAPTURE_OPEN_EVENT, handleOpenEvent);
    window.addEventListener("keydown", handleKeyDown);
    return () => {
      window.removeEventListener(QUICK_CAPTURE_OPEN_EVENT, handleOpenEvent);
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [open, isSaving, resetAndPrefill]);

  const parsedNlp = React.useMemo(() => {
    if (!open || !title.trim()) {
      return null;
    }
    if (mode === "task" && taskDate) {
      return null;
    }
    return parseVietnameseNaturalInput(title, new Date(), {
      stripMoney: mode !== "task",
    });
  }, [open, mode, title, taskDate]);

  const handleOpenChange = (nextOpen: boolean) => {
    if (!nextOpen && isSaving) return;
    setOpen(nextOpen);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const raw = title.trim();
    if (!raw || isSubmittingRef.current || isSaving) return;

    const currentSession = sessionTokenRef.current;
    isSubmittingRef.current = true;
    setIsSaving(true);

    try {
      const nowIso = new Date().toISOString();

      if (mode === "task") {
        let resolvedDueIso: string | null = null;
        let finalTitle = raw;

        if (taskDate) {
          if (!ISO_DATE_RE.test(taskDate)) {
            toast.error("Ngày hạn không hợp lệ.");
            return;
          }
          const parsedExplicit = new Date(`${taskDate}T09:00:00`);
          if (Number.isNaN(parsedExplicit.getTime())) {
            toast.error("Ngày hạn không hợp lệ.");
            return;
          }
          resolvedDueIso = parsedExplicit.toISOString();
        } else if (parsedNlp?.date) {
          resolvedDueIso = parsedNlp.date.toISOString();
          if (parsedNlp.cleanedDescription?.trim()) {
            finalTitle = parsedNlp.cleanedDescription.trim();
          }
        }

        if (isLocalDemoMode()) {
          // Ensure Demo calendar/tasks seed is initialized before appending if unvisited
          if (
            peekStoredItem<PersonalTask[] | null>(DEMO_STORAGE_KEYS.CALENDAR_TASKS, null) === null &&
            !isWorkspaceBlankMode()
          ) {
            const seed = getInitialCalendarSeed("demo-user-id");
            setStoredItem(DEMO_STORAGE_KEYS.CALENDAR_TASKS, seed.tasks, true);
          }

          const newTask: PersonalTask = {
            id: `task-${crypto.randomUUID()}`,
            user_id: "demo-user-id",
            project_id: null,
            title: finalTitle,
            description: "",
            status: "todo",
            priority,
            due_date: resolvedDueIso,
            reminder_at: null,
            estimated_minutes: taskDuration,
            is_recurring: false,
            recurrence_rule: null,
            google_calendar_event_id: null,
            completed_at: null,
            created_at: nowIso,
            updated_at: nowIso,
          };
          appendStoredItem(DEMO_STORAGE_KEYS.CALENDAR_TASKS, newTask, true);
          window.dispatchEvent(
            new CustomEvent(WORKSPACE_DATA_CHANGED_EVENT, {
              detail: { type: "task", item: newTask },
            })
          );
        } else {
          const res = await createPersonalTaskAction({
            title: finalTitle,
            description: "",
            project_id: null,
            status: "todo",
            priority,
            due_date: resolvedDueIso,
            estimated_minutes: taskDuration,
            is_recurring: false,
            recurrence_rule: null,
          });
          if (!res.success || !res.task) {
            toast.error(res.error || "Không thể tạo nhiệm vụ.");
            return;
          }
          window.dispatchEvent(
            new CustomEvent(WORKSPACE_DATA_CHANGED_EVENT, {
              detail: { type: "task", item: res.task },
            })
          );
          router.refresh();
        }

        if (sessionTokenRef.current === currentSession) {
          setOpen(false);
        }
        toast.success(`Đã thêm nhiệm vụ "${finalTitle}"`, {
          action: {
            label: "Xem Tasks",
            onClick: () => router.push("/tasks"),
          },
        });
        return;
      }

      if (mode === "note") {
        const body = noteContent.trim() || raw;
        if (isLocalDemoMode()) {
          if (
            peekStoredItem<NoteWithDetails[] | null>(DEMO_STORAGE_KEYS.NOTES_LIST, null) === null &&
            !isWorkspaceBlankMode()
          ) {
            setStoredItem(DEMO_STORAGE_KEYS.NOTES_LIST, generateDemoNotes(), true);
          }
          const newNote: NoteWithDetails = {
            id: `note-qc-${crypto.randomUUID()}`,
            user_id: "demo-user-id",
            notebook_id: null,
            project_id: null,
            linked_card_id: null,
            linked_contact_id: null,
            title: raw,
            content: `# ${raw}\n\n${body}`,
            excerpt: body.slice(0, 140),
            note_type: "note",
            journal_date: null,
            source_url: null,
            tags: ["quick-capture"],
            is_pinned: false,
            is_archived: false,
            word_count: body.split(/\s+/).filter(Boolean).length,
            embedding: null,
            attached_drive_file_ids: [],
            created_at: nowIso,
            updated_at: nowIso,
            attachments: [],
          };
          appendStoredItem(DEMO_STORAGE_KEYS.NOTES_LIST, newNote, true);
          window.dispatchEvent(
            new CustomEvent(WORKSPACE_DATA_CHANGED_EVENT, {
              detail: { type: "note", item: newNote },
            })
          );
        } else {
          const res = await saveNoteAction({
            title: raw,
            content: `# ${raw}\n\n${body}`,
            excerpt: body.slice(0, 140),
            notebook_id: null,
            project_id: null,
            linked_card_id: null,
            linked_contact_id: null,
            tags: ["quick-capture"],
            is_pinned: false,
            is_archived: false,
            note_type: "note",
            journal_date: null,
            source_url: null,
          });
          if (!res.success || !res.note) {
            toast.error(res.error || "Không thể lưu ghi chú nhanh.");
            return;
          }
          window.dispatchEvent(
            new CustomEvent(WORKSPACE_DATA_CHANGED_EVENT, {
              detail: { type: "note", item: res.note },
            })
          );
          router.refresh();
        }

        if (sessionTokenRef.current === currentSession) {
          setOpen(false);
        }
        toast.success(`Đã lưu ghi chú "${raw}"`, {
          action: {
            label: "Mở Notes",
            onClick: () => router.push("/notes"),
          },
        });
        return;
      }

      if (mode === "expense") {
        const parsedAmount = Number(expenseAmount.replace(/[^\d.]/g, ""));
        if (!Number.isFinite(parsedAmount) || parsedAmount <= 0) {
          toast.error("Vui lòng nhập số tiền chi tiêu hợp lệ (> 0).");
          return;
        }
        const selectedWallet =
          expenseWallets.find((w) => w.id === expenseWalletId) || expenseWallets[0];

        if (isLocalDemoMode()) {
          const currency = selectedWallet?.currency || "VND";
          const rate = BASELINE_RATES_TO_VND[currency] ?? 1;
          const amountInVnd = Math.round(parsedAmount * rate);
          const newTx = {
            id: `tx-qc-${crypto.randomUUID()}`,
            user_id: "demo-user-id",
            wallet_id: selectedWallet?.id || "w-vcb",
            category_id: expenseCategoryId || null,
            type: "expense" as const,
            amount: parsedAmount,
            currency,
            exchange_rate_to_vnd: rate,
            amount_in_vnd: amountInVnd,
            merchant_or_payee: raw,
            note: raw,
            transaction_date: nowIso,
            is_split: false,
            created_at: nowIso,
            updated_at: nowIso,
          };
          const existingTxs = peekStoredItem<any[]>(DEMO_STORAGE_KEYS.FINANCE_TRANSACTIONS, []);
          setStoredItem(DEMO_STORAGE_KEYS.FINANCE_TRANSACTIONS, [newTx, ...existingTxs], true);
          if (selectedWallet) {
            const storedWallets = peekStoredItem<WalletTypeModel[]>(
              DEMO_STORAGE_KEYS.FINANCE_WALLETS,
              []
            );
            setStoredItem(
              DEMO_STORAGE_KEYS.FINANCE_WALLETS,
              storedWallets.map((w) =>
                w.id === selectedWallet.id
                  ? { ...w, balance: Number((w.balance - parsedAmount).toFixed(2)), updated_at: nowIso }
                  : w
              ),
              true
            );
          }
          window.dispatchEvent(
            new CustomEvent(WORKSPACE_DATA_CHANGED_EVENT, {
              detail: { type: "expense", item: newTx },
            })
          );
        } else {
          if (!selectedWallet) {
            toast.error("Vui lòng tạo ví hoặc mở khóa Tài chính tại /finance trước khi ghi chi tiêu.");
            return;
          }
          const res = await createTransactionAction({
            wallet_id: selectedWallet.id,
            category_id: expenseCategoryId || null,
            type: "expense",
            amount: parsedAmount,
            currency: selectedWallet.currency,
            merchant_or_payee: raw,
            note: raw,
            transaction_date: nowIso,
          });
          if (!res.success || !res.transaction) {
            toast.error(res.error || "Không thể ghi nhận khoản chi.");
            return;
          }
          window.dispatchEvent(
            new CustomEvent(WORKSPACE_DATA_CHANGED_EVENT, {
              detail: { type: "expense", item: res.transaction },
            })
          );
          router.refresh();
        }

        if (sessionTokenRef.current === currentSession) {
          setOpen(false);
        }
        toast.success(`Đã ghi chi tiêu "${raw}"`, {
          action: {
            label: "Xem Tài chính",
            onClick: () => router.push("/finance"),
          },
        });
        return;
      }

      // Calendar Event mode
      const effectiveDate = eventDate || format(new Date(), "yyyy-MM-dd");
      const effectiveTime = eventTime || "09:00";
      if (!ISO_DATE_RE.test(effectiveDate) || !TIME_HHMM_RE.test(effectiveTime)) {
        toast.error("Ngày hoặc giờ hẹn không hợp lệ.");
        return;
      }
      const start = new Date(`${effectiveDate}T${effectiveTime}:00`);
      if (Number.isNaN(start.getTime())) {
        toast.error("Ngày hoặc giờ hẹn không hợp lệ.");
        return;
      }
      const end = addMinutes(start, eventDuration);

      if (isLocalDemoMode()) {
        if (
          peekStoredItem<CalendarEvent[] | null>(DEMO_STORAGE_KEYS.CALENDAR_EVENTS, null) === null &&
          !isWorkspaceBlankMode()
        ) {
          const seed = getInitialCalendarSeed("demo-user-id");
          setStoredItem(DEMO_STORAGE_KEYS.CALENDAR_EVENTS, seed.events, true);
        }

        const newEvent: CalendarEvent = {
          id: `ev-${crypto.randomUUID()}`,
          user_id: "demo-user-id",
          project_id: null,
          card_id: null,
          task_id: null,
          title: raw,
          description: "",
          start_time: start.toISOString(),
          end_time: end.toISOString(),
          is_all_day: false,
          color: "#3b82f6",
          location: null,
          google_calendar_event_id: null,
          sync_status: "local",
          created_at: nowIso,
          updated_at: nowIso,
        };
        appendStoredItem(DEMO_STORAGE_KEYS.CALENDAR_EVENTS, newEvent, true);
        window.dispatchEvent(
          new CustomEvent(WORKSPACE_DATA_CHANGED_EVENT, {
            detail: { type: "event", item: newEvent },
          })
        );
      } else {
        const res = await createCalendarEventAction({
          title: raw,
          description: "",
          project_id: null,
          card_id: null,
          task_id: null,
          start_time: start.toISOString(),
          end_time: end.toISOString(),
          is_all_day: false,
          color: "#3b82f6",
          location: null,
        });
        if (!res.success || !res.event) {
          toast.error(res.error || "Không thể tạo lịch hẹn.");
          return;
        }
        window.dispatchEvent(
          new CustomEvent(WORKSPACE_DATA_CHANGED_EVENT, {
            detail: { type: "event", item: res.event },
          })
        );
        router.refresh();
      }

      if (sessionTokenRef.current === currentSession) {
        setOpen(false);
      }
      toast.success(`Đã thêm lịch hẹn "${raw}"`, {
        action: {
          label: "Xem Lịch",
          onClick: () => router.push("/calendar"),
        },
      });
    } catch {
      toast.error("Đã xảy ra lỗi khi lưu nhanh.");
    } finally {
      isSubmittingRef.current = false;
      setIsSaving(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-base">
            <Sparkles className="h-4 w-4 text-primary" />
            <span>Tạo nhanh (Quick Capture)</span>
          </DialogTitle>
          <DialogDescription className="text-xs">
            Ghi lại ngay Nhiệm vụ, Lịch hẹn, Ghi chú hoặc Chi tiêu từ bất kỳ màn hình nào ({shortcutLabel}).
          </DialogDescription>
        </DialogHeader>

        {/* Explicit 4-Mode Segmented Control */}
        <div
          role="tablist"
          aria-label="Loại mục cần tạo nhanh"
          className="grid grid-cols-4 gap-1 rounded-lg bg-muted/60 p-1 border border-border/60"
        >
          <button
            type="button"
            role="tab"
            aria-selected={mode === "task"}
            onClick={() => setMode("task")}
            className={cn(
              "flex items-center justify-center gap-1 rounded-md py-1.5 px-1.5 text-[11px] font-medium transition-all",
              mode === "task"
                ? "bg-background text-foreground shadow-xs font-semibold"
                : "text-muted-foreground hover:text-foreground"
            )}
          >
            <CheckSquare className="h-3.5 w-3.5 text-emerald-500 shrink-0" />
            <span className="truncate">Nhiệm vụ</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={mode === "event"}
            onClick={() => setMode("event")}
            className={cn(
              "flex items-center justify-center gap-1 rounded-md py-1.5 px-1.5 text-[11px] font-medium transition-all",
              mode === "event"
                ? "bg-background text-foreground shadow-xs font-semibold"
                : "text-muted-foreground hover:text-foreground"
            )}
          >
            <Calendar className="h-3.5 w-3.5 text-blue-500 shrink-0" />
            <span className="truncate">Lịch hẹn</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={mode === "note"}
            onClick={() => setMode("note")}
            className={cn(
              "flex items-center justify-center gap-1 rounded-md py-1.5 px-1.5 text-[11px] font-medium transition-all",
              mode === "note"
                ? "bg-background text-foreground shadow-xs font-semibold"
                : "text-muted-foreground hover:text-foreground"
            )}
          >
            <FileText className="h-3.5 w-3.5 text-indigo-500 shrink-0" />
            <span className="truncate">Ghi chú</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={mode === "expense"}
            onClick={() => setMode("expense")}
            className={cn(
              "flex items-center justify-center gap-1 rounded-md py-1.5 px-1.5 text-[11px] font-medium transition-all",
              mode === "expense"
                ? "bg-background text-foreground shadow-xs font-semibold"
                : "text-muted-foreground hover:text-foreground"
            )}
          >
            <Wallet className="h-3.5 w-3.5 text-amber-500 shrink-0" />
            <span className="truncate">Chi tiêu</span>
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="space-y-1.5">
            <Input
              autoFocus
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              spellCheck={false}
              autoComplete="off"
              placeholder={
                mode === "task"
                  ? "VD: Nộp báo cáo thuế chiều mai 15h..."
                  : mode === "event"
                    ? "VD: Họp sync nhóm thiết kế..."
                    : mode === "note"
                      ? "Tiêu đề ghi chú nhanh..."
                      : "VD: Cà phê gặp đối tác, Ăn trưa..."
              }
              className="text-sm"
            />
            {mode === "task" && parsedNlp?.date && (
              <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                <Badge
                  variant="outline"
                  className="text-[11px] h-5 gap-1 text-blue-600 dark:text-blue-400 border-blue-500/30 bg-blue-500/5"
                >
                  <Clock className="h-3 w-3" />
                  <span>Hạn: {format(parsedNlp.date, "HH:mm dd/MM", { locale: vi })}</span>
                </Badge>
              </div>
            )}
          </div>

          {mode === "task" ? (
            <div className="space-y-3 text-xs">
              <div className="space-y-1.5">
                <span className="text-[11px] font-medium text-muted-foreground">Ưu tiên</span>
                <div role="group" aria-label="Mức độ ưu tiên" className="grid grid-cols-4 gap-1.5">
                  {PRIORITY_OPTIONS.map((opt) => (
                    <button
                      key={opt.value}
                      type="button"
                      aria-pressed={priority === opt.value}
                      onClick={() => setPriority(opt.value)}
                      className={cn(
                        "py-1.5 px-2 rounded-md border text-[11px] font-medium transition-colors",
                        priority === opt.value
                          ? "border-primary bg-primary/10 text-primary font-semibold"
                          : "border-border bg-background text-muted-foreground hover:text-foreground"
                      )}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <span className="text-[11px] font-medium text-muted-foreground">
                    Thời lượng ước tính
                  </span>
                  <div role="group" aria-label="Thời lượng ước tính" className="grid grid-cols-4 gap-1">
                    {TASK_DURATIONS.map((mins) => (
                      <button
                        key={mins}
                        type="button"
                        aria-pressed={taskDuration === mins}
                        onClick={() => setTaskDuration(mins)}
                        className={cn(
                          "py-1.5 rounded-md border text-[11px] font-mono transition-colors",
                          taskDuration === mins
                            ? "border-primary bg-primary/10 text-primary font-semibold"
                            : "border-border bg-background text-muted-foreground hover:text-foreground"
                        )}
                      >
                        {mins}p
                      </button>
                    ))}
                  </div>
                </div>

                <div className="space-y-1.5">
                  <span className="text-[11px] font-medium text-muted-foreground">
                    Ngày hạn (tùy chọn)
                  </span>
                  <div className="flex items-center gap-1">
                    <Input
                      type="date"
                      value={taskDate}
                      onChange={(e) => setTaskDate(e.target.value)}
                      aria-label="Ngày hạn nhiệm vụ"
                      className="h-8 text-xs"
                    />
                    {taskDate && (
                      <button
                        type="button"
                        onClick={() => setTaskDate("")}
                        aria-label="Xóa ngày hạn"
                        className="h-8 w-8 inline-flex items-center justify-center rounded-md border text-muted-foreground hover:text-foreground shrink-0"
                      >
                        <X className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>
                </div>
              </div>
            </div>
          ) : mode === "event" ? (
            <div className="space-y-3 text-xs">
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <span className="text-[11px] font-medium text-muted-foreground">Ngày diễn ra</span>
                  <Input
                    type="date"
                    value={eventDate}
                    onChange={(e) => setEventDate(e.target.value)}
                    aria-label="Ngày diễn ra lịch hẹn"
                    className="h-8 text-xs"
                    required
                  />
                </div>
                <div className="space-y-1.5">
                  <span className="text-[11px] font-medium text-muted-foreground">Giờ bắt đầu</span>
                  <Input
                    type="time"
                    value={eventTime}
                    onChange={(e) => setEventTime(e.target.value)}
                    aria-label="Giờ bắt đầu lịch hẹn"
                    className="h-8 text-xs"
                    required
                  />
                </div>
              </div>

              <div className="space-y-1.5">
                <span className="text-[11px] font-medium text-muted-foreground">Thời lượng</span>
                <div role="group" aria-label="Thời lượng lịch hẹn" className="grid grid-cols-3 gap-2">
                  {EVENT_DURATIONS.map((mins) => (
                    <button
                      key={mins}
                      type="button"
                      aria-pressed={eventDuration === mins}
                      onClick={() => setEventDuration(mins)}
                      className={cn(
                        "py-1.5 rounded-md border text-xs font-mono transition-colors",
                        eventDuration === mins
                          ? "border-primary bg-primary/10 text-primary font-semibold"
                          : "border-border bg-background text-muted-foreground hover:text-foreground"
                      )}
                    >
                      {mins} phút
                    </button>
                  ))}
                </div>
              </div>
            </div>
          ) : mode === "note" ? (
            <div className="space-y-2 text-xs">
              <span className="text-[11px] font-medium text-muted-foreground block">
                Nội dung ghi chú (Markdown - gắn nhãn #quick-capture)
              </span>
              <textarea
                rows={4}
                value={noteContent}
                onChange={(e) => setNoteContent(e.target.value)}
                placeholder="Ghi lại ý tưởng, câu nói hay hoặc đầu việc cần suy nghĩ thêm..."
                className="w-full resize-none rounded-lg border border-input bg-background px-3 py-2 text-xs focus:outline-none focus:ring-1 focus:ring-primary"
              />
            </div>
          ) : (
            <div className="space-y-3 text-xs">
              <div className="space-y-1.5">
                <span className="text-[11px] font-medium text-muted-foreground">Số tiền chi</span>
                <Input
                  type="number"
                  min={1}
                  step="any"
                  value={expenseAmount}
                  onChange={(e) => setExpenseAmount(e.target.value)}
                  placeholder="VD: 85000"
                  aria-label="Số tiền chi tiêu"
                  className="h-9 text-sm font-mono font-semibold"
                  required
                />
                <div className="grid grid-cols-4 gap-1.5 pt-0.5">
                  {QUICK_EXPENSE_AMOUNTS.map((amt) => (
                    <button
                      key={amt}
                      type="button"
                      onClick={() => setExpenseAmount(String(amt))}
                      className={cn(
                        "py-1 rounded-md border text-[11px] font-mono transition-colors",
                        Number(expenseAmount) === amt
                          ? "border-primary bg-primary/10 text-primary font-semibold"
                          : "border-border bg-background text-muted-foreground hover:text-foreground"
                      )}
                    >
                      {(amt / 1000).toFixed(0)}k
                    </button>
                  ))}
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <div className="space-y-1">
                  <span className="text-[11px] font-medium text-muted-foreground">Ví thanh toán</span>
                  <select
                    value={expenseWalletId}
                    onChange={(e) => setExpenseWalletId(e.target.value)}
                    aria-label="Ví thanh toán"
                    className="w-full h-8 px-2 rounded-md border border-input bg-background text-xs outline-none"
                  >
                    {expenseWallets.length === 0 ? (
                      <option value="">Ví mặc định</option>
                    ) : (
                      expenseWallets.map((w) => (
                        <option key={w.id} value={w.id}>
                          {w.name} ({w.currency})
                        </option>
                      ))
                    )}
                  </select>
                </div>

                <div className="space-y-1">
                  <span className="text-[11px] font-medium text-muted-foreground">Danh mục</span>
                  <select
                    value={expenseCategoryId}
                    onChange={(e) => setExpenseCategoryId(e.target.value)}
                    aria-label="Danh mục chi tiêu"
                    className="w-full h-8 px-2 rounded-md border border-input bg-background text-xs outline-none"
                  >
                    <option value="">-- Không phân loại --</option>
                    {expenseCategories.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
            </div>
          )}

          <DialogFooter className="gap-2 sm:gap-0">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              disabled={isSaving}
              onClick={() => setOpen(false)}
              className="text-xs"
            >
              Hủy
            </Button>
            <Button
              type="submit"
              size="sm"
              disabled={!title.trim() || isSaving || (mode === "expense" && !expenseAmount.trim())}
              className="text-xs"
            >
              {isSaving
                ? "Đang lưu..."
                : mode === "task"
                  ? "Lưu Nhiệm vụ"
                  : mode === "event"
                    ? "Lưu Lịch hẹn"
                    : mode === "note"
                      ? "Lưu Ghi chú"
                      : "Ghi Chi tiêu"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
