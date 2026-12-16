"use client";

import * as React from "react";
import {
  Mic,
  MicOff,
  Sparkles,
  X,
  Wallet,
  Kanban,
  Calendar,
  CheckCircle2,
  FileText,
  Play,
  RotateCcw,
  Check,
  AlertCircle,
  Loader2,
  ArrowRight,
  ListTodo,
  Pencil,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { toast } from "sonner";
import {
  parseVoiceIntentAction,
  executeMultiIntentAction,
} from "@/features/integrations/actions";
import {
  MultiIntentParsedAction,
  MultiIntentExecutionResult,
  MultiIntentActionType,
} from "@/types/database.types";
import { isLocalDemoMode } from "@/lib/demo-mode";
import {
  DEMO_STORAGE_KEYS,
  isWorkspaceBlankMode,
  peekStoredItem,
  setStoredItem,
} from "@/lib/offline/local-persistence";
import { WORKSPACE_DATA_CHANGED_EVENT } from "@/components/layout/quick-capture-modal";
import { getInitialCalendarSeed } from "@/features/calendar/demo-seed";
import { generateDemoHabits } from "@/features/habits/demo-seed";
import { generateDemoNotes } from "@/features/notes/demo-seed";
import { BASELINE_RATES_TO_VND } from "@/lib/currency/exchange-rate";
import { addHours, format } from "date-fns";

interface IWindow extends Window {
  SpeechRecognition?: any;
  webkitSpeechRecognition?: any;
}

export const VOICE_ASSISTANT_OPEN_EVENT = "workspace:open-voice-assistant";

export function FloatingVoiceButton() {
  const [isOpen, setIsOpen] = React.useState(false);
  const [isListening, setIsListening] = React.useState(false);
  const [transcript, setTranscript] = React.useState("");
  const [isParsing, setIsParsing] = React.useState(false);
  const [isExecuting, setIsExecuting] = React.useState(false);
  const [parsedActions, setParsedActions] = React.useState<MultiIntentParsedAction[]>([]);
  const [selectedActionIds, setSelectedActionIds] = React.useState<Set<string>>(new Set());
  const [editingActionId, setEditingActionId] = React.useState<string | null>(null);
  const [executionResults, setExecutionResults] = React.useState<MultiIntentExecutionResult[] | null>(null);
  const [isSupported, setIsSupported] = React.useState(true);

  const recognitionRef = React.useRef<any>(null);

  const closeDrawer = React.useCallback(() => {
    if (isListening) {
      try {
        recognitionRef.current?.stop();
      } catch {
        // ignore stop error
      }
    }
    setIsListening(false);
    setIsOpen(false);
  }, [isListening]);

  React.useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        closeDrawer();
      } else if (((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") || (e.altKey && e.key.toLowerCase() === "n")) {
        closeDrawer();
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [isOpen, closeDrawer]);

  React.useEffect(() => {
    const handleOpenVoiceEvent = () => {
      setIsOpen((prev) => !prev);
    };
    window.addEventListener(VOICE_ASSISTANT_OPEN_EVENT, handleOpenVoiceEvent);
    return () => window.removeEventListener(VOICE_ASSISTANT_OPEN_EVENT, handleOpenVoiceEvent);
  }, []);

  React.useEffect(() => {
    if (typeof window === "undefined") return;

    const win = window as unknown as IWindow;
    const SpeechRecognition = win.SpeechRecognition || win.webkitSpeechRecognition;

    if (!SpeechRecognition) {
      setIsSupported(false);
      return;
    }

    const recognition = new SpeechRecognition();
    recognition.continuous = false; // Capture continuous utterance then stop for parsing
    recognition.interimResults = true;
    recognition.lang = "vi-VN";

    recognition.onresult = (event: any) => {
      let currentTranscript = "";
      for (let i = 0; i < event.results.length; i++) {
        currentTranscript += event.results[i][0].transcript;
      }
      if (currentTranscript.trim()) {
        setTranscript(currentTranscript);
      }
    };

    recognition.onerror = (event: any) => {
      console.warn("[VoiceCommand] Speech recognition error:", event.error);
      if (event.error === "not-allowed") {
        toast.error("Vui lòng cấp quyền micro trên trình duyệt để sử dụng khẩu lệnh.");
      }
      setIsListening(false);
    };

    recognition.onend = () => {
      setIsListening(false);
    };

    recognitionRef.current = recognition;

    return () => {
      if (recognitionRef.current) {
        try {
          recognitionRef.current.stop();
        } catch { }
      }
    };
  }, []);

  const toggleListening = () => {
    if (!isOpen) {
      setIsOpen(true);
    }

    if (isListening) {
      try {
        recognitionRef.current?.stop();
      } catch { }
      setIsListening(false);
    } else {
      if (!isSupported) {
        toast.info("Trình duyệt không hỗ trợ nhận diện giọng nói. Bạn có thể gõ trực tiếp bên dưới.");
        return;
      }
      try {
        setTranscript("");
        setParsedActions([]);
        setExecutionResults(null);
        recognitionRef.current?.start();
        setIsListening(true);
      } catch (err) {
        console.error("[VoiceCommand] Start failed:", err);
      }
    }
  };

  const handleParseTranscript = async () => {
    if (!transcript.trim()) {
      toast.error("Vui lòng nói hoặc nhập nội dung khẩu lệnh");
      return;
    }

    setIsParsing(true);
    setExecutionResults(null);
    try {
      const res = await parseVoiceIntentAction(transcript);
      if (res.success && res.actions) {
        setParsedActions(res.actions);
        setSelectedActionIds(new Set(res.actions.map((a) => a.id)));
        if (res.actions.length === 0) {
          toast.info("Không nhận diện được ý định rõ ràng. Vui lòng nói cụ thể hơn.");
        } else {
          toast.success(`Đã phân tích ${res.actions.length} ý định từ khẩu lệnh!`);
        }
      } else {
        toast.error(res.error || "Không thể phân tích khẩu lệnh");
      }
    } catch (err: any) {
      toast.error("Lỗi: " + err.message);
    } finally {
      setIsParsing(false);
    }
  };

  const handleToggleActionSelect = (id: string) => {
    setSelectedActionIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const readOrHydrateDemoArray = <T,>(key: string, getSeedFn: () => T[]): T[] => {
    const existing = peekStoredItem<T[] | null>(key, null);
    if (Array.isArray(existing)) {
      return existing;
    }
    if (isWorkspaceBlankMode()) {
      return [];
    }
    const seeded = getSeedFn();
    setStoredItem(key, seeded, true);
    return seeded;
  };

  const executeActionsInLocalDemo = (
    actionsToRun: MultiIntentParsedAction[]
  ): MultiIntentExecutionResult[] => {
    const nowIso = new Date().toISOString();
    const results: MultiIntentExecutionResult[] = [];
    let didMutate = false;

    for (const action of actionsToRun) {
      try {
        if (action.type === "finance_expense") {
          const amount = action.payload.amount || 0;
          if (amount <= 0) {
            results.push({
              actionId: action.id,
              type: action.type,
              success: false,
              message: "Số tiền không hợp lệ (cần > 0).",
            });
            continue;
          }
          const currency = action.payload.currency || "VND";
          const txType = action.payload.transaction_type || "expense";
          const storedWallets = peekStoredItem<any[] | null>(DEMO_STORAGE_KEYS.FINANCE_WALLETS, null);
          const wallets = Array.isArray(storedWallets) ? storedWallets : [];
          const targetWallet = wallets.find((w) => w.is_default) || wallets[0];
          const rateToVnd = BASELINE_RATES_TO_VND[currency] ?? 1;
          const amountInVnd = Math.round(amount * rateToVnd);
          const newTxId = `tx-voice-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;

          const newTx = {
            id: newTxId,
            user_id: "demo-user-id",
            wallet_id: targetWallet?.id || "w-vcb",
            category_id: null,
            type: txType,
            amount,
            currency,
            exchange_rate_to_vnd: rateToVnd,
            amount_in_vnd: amountInVnd,
            merchant_or_payee: action.payload.note || action.summary,
            note: action.payload.note || action.summary,
            transaction_date: nowIso,
            is_split: false,
            created_at: nowIso,
            updated_at: nowIso,
          };

          const existingTxs = peekStoredItem<any[] | null>(DEMO_STORAGE_KEYS.FINANCE_TRANSACTIONS, null);
          setStoredItem(
            DEMO_STORAGE_KEYS.FINANCE_TRANSACTIONS,
            [...(Array.isArray(existingTxs) ? existingTxs : []), newTx],
            true
          );

          if (targetWallet && Array.isArray(storedWallets) && storedWallets.length > 0) {
            const walletRate = BASELINE_RATES_TO_VND[targetWallet.currency as keyof typeof BASELINE_RATES_TO_VND] ?? 1;
            const deltaInWallet = amountInVnd / walletRate;
            const signedDelta = txType === "income" ? deltaInWallet : -deltaInWallet;
            setStoredItem(
              DEMO_STORAGE_KEYS.FINANCE_WALLETS,
              storedWallets.map((w) =>
                w.id === targetWallet.id
                  ? { ...w, balance: Number((w.balance + signedDelta).toFixed(2)), updated_at: nowIso }
                  : w
              ),
              true
            );
          }

          didMutate = true;
          results.push({
            actionId: action.id,
            type: action.type,
            success: true,
            message: `Đã lưu giao dịch ${amount.toLocaleString("vi-VN")} ${currency}`,
            data: { id: newTxId },
          });
        } else if (action.type === "board_card") {
          const title = action.payload.card_title || action.summary;
          const storedProjects = peekStoredItem<any[] | null>(DEMO_STORAGE_KEYS.BOARDS_PROJECTS, null) || [];
          const storedBoards = peekStoredItem<any[] | null>(DEMO_STORAGE_KEYS.BOARDS_BOARDS, null) || [];
          const storedLists = peekStoredItem<any[] | null>(DEMO_STORAGE_KEYS.BOARDS_LISTS, null) || [];
          const storedCards = peekStoredItem<any[] | null>(DEMO_STORAGE_KEYS.BOARDS_CARDS, null);

          const targetProjectId =
            action.payload.project_id || storedProjects[0]?.id || storedBoards[0]?.project_id || null;
          const targetBoard =
            storedBoards.find((b) => (targetProjectId ? b.project_id === targetProjectId : true)) ||
            storedBoards[0];
          const sortedLists = storedLists
            .filter((l) => (targetBoard ? l.board_id === targetBoard.id : true))
            .sort((a, b) => (a.position || 0) - (b.position || 0));
          const targetList = sortedLists[0] || storedLists[0];

          if (targetList) {
            const existingCards = Array.isArray(storedCards) ? storedCards : [];
            const maxPos = existingCards
              .filter((c) => c.list_id === targetList.id)
              .reduce((m, c) => Math.max(m, c.position || 0), 0);
            const newCardId = `card-voice-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
            const newCard = {
              id: newCardId,
              list_id: targetList.id,
              board_id: targetList.board_id || targetBoard?.id || "seed-board-01",
              project_id: targetList.project_id || targetProjectId || "seed-project-01",
              creator_id: "demo-user-id",
              title,
              description: action.payload.card_description || "",
              position: maxPos + 1000,
              priority: action.payload.priority || "medium",
              due_date: action.payload.due_date || null,
              estimated_seconds: 1800,
              stopwatch_total_seconds: 0,
              stopwatch_started_at: null,
              is_completed: false,
              completed_at: null,
              created_at: nowIso,
              updated_at: nowIso,
              assignees: [],
              labels: [],
              checklists: [],
              attachments: [],
            };
            setStoredItem(DEMO_STORAGE_KEYS.BOARDS_CARDS, [...existingCards, newCard], true);
            didMutate = true;
            results.push({
              actionId: action.id,
              type: action.type,
              success: true,
              message: `Đã tạo thẻ Kanban "${title}"`,
              data: { id: newCardId },
            });
          } else {
            const existingTasks = readOrHydrateDemoArray(
              DEMO_STORAGE_KEYS.CALENDAR_TASKS,
              () => getInitialCalendarSeed("demo-user-id").tasks
            );
            const newTaskId = `task-voice-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
            const newTask = {
              id: newTaskId,
              user_id: "demo-user-id",
              project_id: action.payload.project_id || null,
              title,
              description: action.payload.card_description || "",
              status: "todo",
              priority: action.payload.priority || "medium",
              due_date: action.payload.due_date || null,
              estimated_minutes: 30,
              is_recurring: false,
              recurrence_rule: null,
              reminder_at: null,
              completed_at: null,
              created_at: nowIso,
              updated_at: nowIso,
            };
            setStoredItem(DEMO_STORAGE_KEYS.CALENDAR_TASKS, [newTask, ...existingTasks], true);
            didMutate = true;
            results.push({
              actionId: action.id,
              type: action.type,
              success: true,
              message: `Đã tạo công việc "${title}"`,
              data: { id: newTaskId },
            });
          }
        } else if (action.type === "calendar_event") {
          const title = action.payload.event_title || action.summary;
          const startDate = action.payload.start_time ? new Date(action.payload.start_time) : new Date();
          const validStart = isNaN(startDate.getTime()) ? new Date() : startDate;
          const endDate = action.payload.end_time
            ? new Date(action.payload.end_time)
            : addHours(validStart, 1);
          const validEnd = isNaN(endDate.getTime()) || endDate <= validStart ? addHours(validStart, 1) : endDate;
          const newEvId = `ev-voice-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;

          const existingEvents = readOrHydrateDemoArray(
            DEMO_STORAGE_KEYS.CALENDAR_EVENTS,
            () => getInitialCalendarSeed("demo-user-id").events
          );
          const newEv = {
            id: newEvId,
            user_id: "demo-user-id",
            project_id: null,
            task_id: null,
            card_id: null,
            title,
            description: action.payload.event_description || "",
            start_time: validStart.toISOString(),
            end_time: validEnd.toISOString(),
            is_all_day: Boolean(action.payload.all_day),
            color: "#3b82f6",
            location: action.payload.location || null,
            sync_status: "local",
            google_calendar_event_id: null,
            created_at: nowIso,
            updated_at: nowIso,
          };
          setStoredItem(DEMO_STORAGE_KEYS.CALENDAR_EVENTS, [...existingEvents, newEv], true);
          didMutate = true;
          results.push({
            actionId: action.id,
            type: action.type,
            success: true,
            message: `Đã thêm lịch hẹn "${title}"`,
            data: { id: newEvId },
          });
        } else if (action.type === "habit_checkin") {
          const habitTitle = action.payload.habit_title || "Thói quen";
          const addCount = Math.max(1, action.payload.count || 1);
          const todayStr = format(new Date(), "yyyy-MM-dd");
          const habits = readOrHydrateDemoArray(DEMO_STORAGE_KEYS.HABITS_LIST, generateDemoHabits);
          const matched = habits.find((h) =>
            String(h.title || "").toLowerCase().includes(habitTitle.toLowerCase())
          );

          if (matched) {
            const updatedHabits = habits.map((h) => {
              if (h.id !== matched.id) return h;
              const prevCount = h.todayCount || 0;
              const newCount = prevCount + addCount;
              const wasComplete = prevCount >= h.target_count;
              const isComplete = newCount >= h.target_count;
              const logs = Array.isArray(h.logs) ? [...h.logs] : [];
              const existingIdx = logs.findIndex((l: any) => l.completed_date === todayStr);
              if (existingIdx >= 0) {
                logs[existingIdx] = { ...logs[existingIdx], count: newCount };
              } else {
                logs.push({
                  id: `log-voice-${Date.now()}`,
                  habit_id: h.id,
                  user_id: "demo-user-id",
                  completed_date: todayStr,
                  count: newCount,
                  note: "Voice check-in",
                  created_at: nowIso,
                });
              }
              const nextStreak = h.current_streak + (!wasComplete && isComplete ? 1 : 0);
              return {
                ...h,
                todayCount: newCount,
                completedToday: isComplete,
                total_completions: h.total_completions + (!wasComplete && isComplete ? 1 : 0),
                current_streak: nextStreak,
                best_streak: Math.max(h.best_streak || 0, nextStreak),
                logs,
              };
            });
            setStoredItem(DEMO_STORAGE_KEYS.HABITS_LIST, updatedHabits, true);
            didMutate = true;
            results.push({
              actionId: action.id,
              type: action.type,
              success: true,
              message: `Đã check-in thói quen "${matched.title}" (+${addCount})`,
              data: { id: matched.id },
            });
          } else {
            const newHabitId = `habit-voice-${Date.now()}`;
            const newHabit = {
              id: newHabitId,
              user_id: "demo-user-id",
              title: habitTitle,
              description: "Tạo từ khẩu lệnh",
              category: "productivity" as const,
              frequency: "daily" as const,
              target_count: addCount,
              unit: "lần",
              reminder_time: null,
              color: "#10b981",
              icon: "check-circle",
              current_streak: 1,
              best_streak: 1,
              total_completions: 1,
              is_archived: false,
              todayCount: addCount,
              completedToday: true,
              logs: [
                {
                  id: `log-voice-${Date.now()}`,
                  habit_id: newHabitId,
                  user_id: "demo-user-id",
                  completed_date: todayStr,
                  count: addCount,
                  note: "Voice check-in",
                  created_at: nowIso,
                },
              ],
              created_at: nowIso,
              updated_at: nowIso,
            };
            setStoredItem(DEMO_STORAGE_KEYS.HABITS_LIST, [...habits, newHabit], true);
            didMutate = true;
            results.push({
              actionId: action.id,
              type: action.type,
              success: true,
              message: `Đã tạo & check-in thói quen "${habitTitle}"`,
              data: { id: newHabitId },
            });
          }
        } else {
          const noteTitle = action.payload.note_title || "Ghi chú nhanh";
          const noteContent = action.payload.note_content || action.summary;
          const newNoteId = `note-voice-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
          const existingNotes = readOrHydrateDemoArray(DEMO_STORAGE_KEYS.NOTES_LIST, generateDemoNotes);
          const newNote = {
            id: newNoteId,
            user_id: "demo-user-id",
            notebook_id: null,
            project_id: null,
            linked_card_id: null,
            linked_contact_id: null,
            title: noteTitle,
            content: noteContent,
            excerpt: noteContent.slice(0, 160),
            note_type: "note" as const,
            journal_date: null,
            source_url: null,
            tags: action.payload.tags || ["voice"],
            is_pinned: false,
            is_archived: false,
            word_count: noteContent.trim() ? noteContent.trim().split(/\s+/).length : 0,
            embedding: null,
            attached_drive_file_ids: [],
            attachments: [],
            created_at: nowIso,
            updated_at: nowIso,
          };
          setStoredItem(DEMO_STORAGE_KEYS.NOTES_LIST, [newNote, ...existingNotes], true);
          didMutate = true;
          results.push({
            actionId: action.id,
            type: action.type,
            success: true,
            message: `Đã lưu ghi chú "${noteTitle}"`,
            data: { id: newNoteId },
          });
        }
      } catch (err: any) {
        results.push({
          actionId: action.id,
          type: action.type,
          success: false,
          message: err?.message || "Lỗi thực thi cục bộ",
        });
      }
    }

    if (didMutate && typeof window !== "undefined") {
      window.dispatchEvent(
        new CustomEvent(WORKSPACE_DATA_CHANGED_EVENT, {
          detail: { type: "voice_multi_intent", count: results.filter((r) => r.success).length },
        })
      );
    }

    return results;
  };

  const handleExecuteSelected = async () => {
    const actionsToRun = parsedActions.filter((a) => selectedActionIds.has(a.id));
    if (actionsToRun.length === 0) {
      toast.error("Vui lòng chọn ít nhất một hành động để thực thi");
      return;
    }

    setIsExecuting(true);
    try {
      if (isLocalDemoMode()) {
        const localResults = executeActionsInLocalDemo(actionsToRun);
        setExecutionResults(localResults);
        const successCount = localResults.filter((r) => r.success).length;
        if (successCount === 0) {
          toast.error("Không thể thực thi hành động nào. Vui lòng kiểm tra chi tiết bên dưới.");
        } else if (successCount < actionsToRun.length) {
          toast.warning(`Đã thực thi ${successCount}/${actionsToRun.length} hành động.`);
        } else {
          toast.success(`Đã thực thi thành công ${successCount}/${actionsToRun.length} hành động!`);
        }
        return;
      }

      const res = await executeMultiIntentAction(actionsToRun);
      if (res.success && res.results) {
        setExecutionResults(res.results);
        const successCount = res.results.filter((r) => r.success).length;
        if (successCount === 0) {
          toast.error("Thực thi thất bại (0/" + actionsToRun.length + " hành động thành công).");
        } else if (successCount < actionsToRun.length) {
          toast.warning(`Hoàn tất một phần: ${successCount}/${actionsToRun.length} hành động thành công.`);
        } else {
          toast.success(`Đã thực thi thành công ${successCount}/${actionsToRun.length} hành động!`);
        }
      } else {
        toast.error(res.error || "Lỗi thực thi hành động");
      }
    } catch (err: any) {
      toast.error("Lỗi: " + err.message);
    } finally {
      setIsExecuting(false);
    }
  };

  const getActionIcon = (type: MultiIntentActionType) => {
    switch (type) {
      case "finance_expense":
        return <Wallet className="w-4 h-4 text-emerald-500 shrink-0" />;
      case "board_card":
        return <Kanban className="w-4 h-4 text-purple-500 shrink-0" />;
      case "calendar_event":
        return <Calendar className="w-4 h-4 text-blue-500 shrink-0" />;
      case "habit_checkin":
        return <CheckCircle2 className="w-4 h-4 text-amber-500 shrink-0" />;
      case "quick_note":
        return <FileText className="w-4 h-4 text-indigo-500 shrink-0" />;
    }
  };

  return (
    <>
      {/* Floating Trigger Button (Desktop only — Mobile uses MobileHeader Mic button) */}
      <div className="hidden md:block fixed md:bottom-6 md:right-6 z-40">
        <button
          type="button"
          onClick={toggleListening}
          aria-label="Kích hoạt trợ lý khẩu lệnh đa ý định"
          className={`flex items-center justify-center rounded-full shadow-2xl transition-all duration-300 ${isListening
            ? "bg-rose-600 text-white ring-4 ring-rose-500/40 animate-pulse scale-110"
            : "bg-primary text-white hover:bg-primary/90 hover:scale-105 shadow-primary/30"
            }`}
          style={{ width: "52px", height: "52px" }}
        >
          {isListening ? (
            <MicOff className="h-6 w-6 animate-bounce" />
          ) : (
            <Mic className="h-6 w-6" />
          )}
        </button>
      </div>

      {/* Voice Assistant Multi-Intent Executor Drawer / Modal */}
      {isOpen && (
        <>
          <div
            aria-hidden="true"
            onClick={closeDrawer}
            className="fixed inset-0 z-40 bg-black/20 backdrop-blur-[1px]"
          />
          <div className="fixed bottom-[calc(4.75rem+env(safe-area-inset-bottom))] left-1/2 -translate-x-1/2 md:left-auto md:translate-x-0 md:bottom-24 md:right-6 z-50 w-[92vw] sm:w-[420px] max-h-[calc(100dvh-9.5rem)] md:max-h-[calc(100dvh-8rem)] flex flex-col rounded-2xl border border-border bg-card/95 shadow-2xl backdrop-blur-xl animate-in slide-in-from-bottom-5 duration-200 overflow-hidden">
          {/* Header */}
          <div className="flex items-center justify-between p-4 border-b border-border/60 bg-muted/30">
            <div className="flex items-center space-x-2 text-primary font-semibold text-sm">
              <Sparkles className="h-4 w-4 text-amber-500" />
              <span>Khẩu Lệnh Đa Ý Định (Voice-to-Action)</span>
            </div>
            <button
              type="button"
              aria-label="Đóng trợ lý khẩu lệnh"
              onClick={closeDrawer}
              className="text-muted-foreground hover:text-foreground p-1 rounded-md"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          {/* Content Area */}
          <div className="p-4 space-y-4 overflow-y-auto flex-1">
            {/* Listening Indicator & Transcript Input */}
            <div className="space-y-2">
              <div className="flex items-center justify-between text-xs">
                <div className="flex items-center gap-2">
                  <span
                    className={`inline-block h-2.5 w-2.5 rounded-full ${isListening ? "bg-rose-500 animate-ping" : "bg-muted-foreground/40"
                      }`}
                  />
                  <span className="text-muted-foreground font-medium">
                    {isListening ? "Đang lắng nghe..." : "Nhập hoặc nói câu phức hợp:"}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={toggleListening}
                  className="text-xs text-primary font-medium hover:underline flex items-center gap-1"
                >
                  <Mic className="w-3 h-3" />
                  {isListening ? "Dừng ghi âm" : "Bật mic"}
                </button>
              </div>

              <textarea
                rows={2}
                value={transcript}
                onChange={(e) => setTranscript(e.target.value)}
                spellCheck={false}
                autoComplete="off"
                placeholder="VD: 'Vừa ăn trưa 45k rồi tạo task nộp báo cáo quý 3 hạn chiều mai và đánh dấu uống nước'..."
                className="w-full resize-none rounded-xl border border-input bg-background/80 p-3 text-xs text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-1 focus:ring-primary shadow-inner"
              />

              <Button
                size="sm"
                onClick={handleParseTranscript}
                disabled={isParsing || !transcript.trim()}
                className="w-full h-8 text-xs font-medium gap-1.5 rounded-xl shadow-sm"
              >
                {isParsing ? (
                  <>
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    Đang bóc tách ý định bằng AI...
                  </>
                ) : (
                  <>
                    <Sparkles className="w-3.5 h-3.5 text-amber-500" />
                    Phân tích đa ý định (AI NLP)
                  </>
                )}
              </Button>
            </div>

            {/* Parsed Actions List */}
            {parsedActions.length > 0 && (
              <div className="space-y-2.5 pt-2 border-t border-border/50">
                <div className="flex items-center justify-between text-xs font-semibold text-foreground">
                  <span className="flex items-center gap-1.5">
                    <ListTodo className="w-3.5 h-3.5 text-primary" />
                    Hành động nhận diện ({selectedActionIds.size}/{parsedActions.length})
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      if (selectedActionIds.size === parsedActions.length) {
                        setSelectedActionIds(new Set());
                      } else {
                        setSelectedActionIds(new Set(parsedActions.map((a) => a.id)));
                      }
                    }}
                    className="text-[11px] text-muted-foreground hover:text-foreground"
                  >
                    {selectedActionIds.size === parsedActions.length ? "Bỏ chọn tất cả" : "Chọn tất cả"}
                  </button>
                </div>

                <div className="space-y-2">
                  {parsedActions.map((action) => {
                    const isSelected = selectedActionIds.has(action.id);
                    const isEditing = editingActionId === action.id;
                    const execResult = executionResults?.find((r) => r.actionId === action.id);

                    const patchAction = (
                      summaryVal: string,
                      payloadPatch: Partial<MultiIntentParsedAction["payload"]>
                    ) => {
                      setParsedActions((prev) =>
                        prev.map((a) =>
                          a.id === action.id
                            ? { ...a, summary: summaryVal, payload: { ...a.payload, ...payloadPatch } }
                            : a
                        )
                      );
                    };

                    return (
                      <div
                        key={action.id}
                        onClick={() => {
                          if (!isEditing) handleToggleActionSelect(action.id);
                        }}
                        className={`p-3 rounded-xl border transition-all select-none text-xs flex items-start gap-2.5 ${
                          isEditing ? "cursor-default" : "cursor-pointer"
                        } ${isSelected
                          ? "border-primary/40 bg-primary/5"
                          : "border-border/60 bg-muted/20 opacity-70"
                          }`}
                      >
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            handleToggleActionSelect(action.id);
                          }}
                          aria-label="Chọn hoặc bỏ chọn hành động"
                          className={`mt-0.5 w-4 h-4 rounded border flex items-center justify-center shrink-0 ${isSelected
                            ? "bg-primary border-primary text-white"
                            : "border-muted-foreground/40 bg-background"
                            }`}
                        >
                          {isSelected && <Check className="w-3 h-3 stroke-[3]" />}
                        </button>

                        <div className="flex-1 min-w-0 space-y-1.5">
                          <div className="flex items-center justify-between gap-1.5">
                            <div className="flex items-center gap-1.5 min-w-0">
                              {getActionIcon(action.type)}
                              <span className="font-semibold text-foreground truncate">
                                {action.summary}
                              </span>
                            </div>
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                setEditingActionId(isEditing ? null : action.id);
                              }}
                              title={isEditing ? "Xong chỉnh sửa" : "Chỉnh sửa thông số trước khi thực thi"}
                              className="p-1 rounded text-muted-foreground hover:text-primary hover:bg-primary/10 shrink-0"
                            >
                              {isEditing ? <Check className="w-3.5 h-3.5 text-emerald-500" /> : <Pencil className="w-3 h-3" />}
                            </button>
                          </div>

                          {isEditing && (
                            <div
                              onClick={(e) => e.stopPropagation()}
                              className="space-y-1.5 pt-1.5 border-t border-border/50"
                            >
                              <input
                                type="text"
                                value={action.summary}
                                onChange={(e) => patchAction(e.target.value, {})}
                                placeholder="Mô tả tóm tắt..."
                                className="w-full h-7 px-2 rounded border bg-background text-[11px]"
                              />
                              {action.type === "finance_expense" && (
                                <div className="grid grid-cols-2 gap-1.5">
                                  <input
                                    type="number"
                                    value={action.payload.amount ?? ""}
                                    onChange={(e) =>
                                      patchAction(action.summary, {
                                        amount: Math.max(0, Number(e.target.value) || 0),
                                      })
                                    }
                                    placeholder="Số tiền..."
                                    className="h-7 px-2 rounded border bg-background text-[11px] font-mono"
                                  />
                                  <input
                                    type="text"
                                    value={action.payload.note ?? ""}
                                    onChange={(e) =>
                                      patchAction(action.summary, { note: e.target.value })
                                    }
                                    placeholder="Ghi chú chi..."
                                    className="h-7 px-2 rounded border bg-background text-[11px]"
                                  />
                                </div>
                              )}
                              {action.type === "board_card" && (
                                <input
                                  type="text"
                                  value={action.payload.card_title ?? action.summary}
                                  onChange={(e) =>
                                    patchAction(e.target.value, { card_title: e.target.value })
                                  }
                                  placeholder="Tiêu đề thẻ / nhiệm vụ..."
                                  className="w-full h-7 px-2 rounded border bg-background text-[11px]"
                                />
                              )}
                              {action.type === "calendar_event" && (
                                <input
                                  type="text"
                                  value={action.payload.event_title ?? action.summary}
                                  onChange={(e) =>
                                    patchAction(e.target.value, { event_title: e.target.value })
                                  }
                                  placeholder="Tiêu đề sự kiện..."
                                  className="w-full h-7 px-2 rounded border bg-background text-[11px]"
                                />
                              )}
                              {action.type === "habit_checkin" && (
                                <div className="grid grid-cols-3 gap-1.5">
                                  <input
                                    type="text"
                                    value={action.payload.habit_title ?? ""}
                                    onChange={(e) =>
                                      patchAction(action.summary, { habit_title: e.target.value })
                                    }
                                    placeholder="Tên thói quen..."
                                    className="col-span-2 h-7 px-2 rounded border bg-background text-[11px]"
                                  />
                                  <input
                                    type="number"
                                    min={1}
                                    value={action.payload.count ?? 1}
                                    onChange={(e) =>
                                      patchAction(action.summary, {
                                        count: Math.max(1, parseInt(e.target.value, 10) || 1),
                                      })
                                    }
                                    className="h-7 px-2 rounded border bg-background text-[11px] font-mono"
                                  />
                                </div>
                              )}
                              {action.type === "quick_note" && (
                                <input
                                  type="text"
                                  value={action.payload.note_title ?? action.summary}
                                  onChange={(e) =>
                                    patchAction(e.target.value, { note_title: e.target.value })
                                  }
                                  placeholder="Tiêu đề ghi chú..."
                                  className="w-full h-7 px-2 rounded border bg-background text-[11px]"
                                />
                              )}
                            </div>
                          )}

                          {execResult && (
                            <div
                              className={`text-[11px] font-medium flex items-center gap-1 ${execResult.success ? "text-emerald-500" : "text-red-500"
                                }`}
                            >
                              {execResult.success ? (
                                <CheckCircle2 className="w-3 h-3" />
                              ) : (
                                <AlertCircle className="w-3 h-3" />
                              )}
                              <span>{execResult.message}</span>
                            </div>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>

                {/* 1-Click Execution Button */}
                <Button
                  size="sm"
                  onClick={handleExecuteSelected}
                  disabled={isExecuting || selectedActionIds.size === 0}
                  className="w-full h-9 text-xs font-semibold gap-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white shadow-md mt-2"
                >
                  {isExecuting ? (
                    <>
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      Đang thực thi các hành động...
                    </>
                  ) : (
                    <>
                      <Play className="w-3.5 h-3.5 fill-current" />
                      Thực thi {selectedActionIds.size} hành động (1-Click)
                    </>
                  )}
                </Button>
              </div>
            )}
          </div>
        </div>
        </>
      )}
    </>
  );
}
