"use client";

import React, { useMemo, useState } from "react";
import {
  FolderKanban,
  Coins,
  CheckSquare,
  Search,
  X,
  ChevronDown,
  Target,
  Plus,
  CheckCircle2,
  ListChecks,
} from "lucide-react";
import {
  Project,
  KanbanCardWithDetails,
  PersonalTask,
} from "@/types/database.types";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { formatCurrency } from "@/lib/currency/exchange-rate";
import {
  DEMO_STORAGE_KEYS,
  useLocalPersistentState,
} from "@/lib/offline/local-persistence";
import { searchFocusTargets } from "../lib/focus-studio-utils";
import { cn } from "@/lib/utils";

interface SessionMicroStep {
  id: string;
  title: string;
  done: boolean;
}

interface TaskCardLinkerProps {
  projects: Project[];
  cards: KanbanCardWithDetails[];
  tasks: PersonalTask[];
  selectedCardId?: string | null;
  selectedTaskId?: string | null;
  onSelectCard: (card: KanbanCardWithDetails | null) => void;
  onSelectTask: (task: PersonalTask | null) => void;
  currentElapsedSeconds?: number;
  sessionIntention?: string;
  onIntentionChange?: (text: string) => void;
  onToggleTaskDone?: (task: PersonalTask) => void;
  onToggleCardChecklist?: (
    cardId: string,
    checklistId: string,
    nextCompleted: boolean
  ) => void;
  onAddCardChecklist?: (cardId: string, title: string) => void;
}

export function TaskCardLinker({
  projects,
  cards,
  tasks,
  selectedCardId,
  selectedTaskId,
  onSelectCard,
  onSelectTask,
  currentElapsedSeconds = 0,
  sessionIntention = "",
  onIntentionChange,
  onToggleTaskDone,
  onToggleCardChecklist,
  onAddCardChecklist,
}: TaskCardLinkerProps) {
  const [searchTerm, setSearchTerm] = useState("");
  const [filterChip, setFilterChip] = useState<"all" | "card" | "task">("all");
  const [pickerOpen, setPickerOpen] = useState(false);
  const [newStepTitle, setNewStepTitle] = useState("");
  const [microSteps, setMicroSteps] = useLocalPersistentState<SessionMicroStep[]>(
    DEMO_STORAGE_KEYS.FOCUS_MICROSTEPS,
    []
  );

  const selectedCard = cards.find((c) => c.id === selectedCardId);
  const selectedTask = tasks.find((t) => t.id === selectedTaskId);
  const activeProjectId = selectedCard?.project_id || selectedTask?.project_id;
  const activeProject = activeProjectId
    ? projects.find((p) => p.id === activeProjectId)
    : undefined;

  const hourlyRate = activeProject?.default_hourly_rate ?? 0;
  const cardAccumulatedSeconds =
    (selectedCard?.stopwatch_total_seconds || 0) + currentElapsedSeconds;
  const projectValueVnd = Math.round((cardAccumulatedSeconds / 3600) * hourlyRate);

  const effectiveQuery = useMemo(() => {
    const trimmed = searchTerm.trim();
    if (filterChip === "all") return trimmed;
    if (trimmed.includes("@card") || trimmed.includes("@task")) return trimmed;
    return `${filterChip === "card" ? "@card" : "@task"} ${trimmed}`.trim();
  }, [searchTerm, filterChip]);

  const { cards: filteredCards, tasks: filteredTasks } = useMemo(
    () => searchFocusTargets(effectiveQuery, projects, cards, tasks, selectedTaskId),
    [effectiveQuery, projects, cards, tasks, selectedTaskId]
  );

  const cardChecklists = selectedCard?.checklists || [];

  const handleAddMicroStep = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = newStepTitle.trim();
    if (!trimmed) return;

    if (selectedCard && onAddCardChecklist) {
      onAddCardChecklist(selectedCard.id, trimmed);
      setNewStepTitle("");
      return;
    }

    setMicroSteps((prev) => [
      ...(Array.isArray(prev) ? prev : []),
      { id: `step-${Date.now()}`, title: trimmed, done: false },
    ]);
    setNewStepTitle("");
  };

  const handleToggleLocalStep = (id: string) => {
    setMicroSteps((prev) =>
      (Array.isArray(prev) ? prev : []).map((st) =>
        st.id === id ? { ...st, done: !st.done } : st
      )
    );
  };

  const handleClearDoneLocalSteps = () => {
    setMicroSteps((prev) =>
      (Array.isArray(prev) ? prev : []).filter((st) => !st.done)
    );
  };

  const safeMicroSteps = Array.isArray(microSteps) ? microSteps : [];

  return (
    <div className="rounded-xl border bg-card/60 p-4 shadow-xs space-y-3">
      <div className="flex items-center justify-between pb-2 border-b gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <FolderKanban className="h-4 w-4 text-primary shrink-0" />
          <h3 className="text-xs font-bold uppercase tracking-wider text-muted-foreground truncate">
            LIÊN KẾT THẺ DỰ ÁN / CÔNG VIỆC
          </h3>
        </div>

        {(selectedCard || selectedTask) && (
          <button
            type="button"
            onClick={() => {
              onSelectCard(null);
              onSelectTask(null);
            }}
            className="text-[11px] text-muted-foreground hover:text-destructive flex items-center gap-1 font-medium shrink-0"
          >
            <X className="h-3 w-3" />
            <span>Bỏ liên kết</span>
          </button>
        )}
      </div>

      {/* Zero-LLM Local Search-Key Picker Bar */}
      <div className="space-y-2">
        <div className="flex items-center gap-1.5">
          <div className="relative flex-1 min-w-0">
            <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-muted-foreground pointer-events-none" />
            <Input
              value={searchTerm}
              onFocus={() => setPickerOpen(true)}
              onChange={(e) => {
                setSearchTerm(e.target.value);
                setPickerOpen(true);
              }}
              placeholder="Search key: từ khóa, #dự_án, @card, @task..."
              aria-label="Tìm nhanh thẻ dự án hoặc nhiệm vụ theo từ khóa"
              className="h-8 pl-8 pr-7 text-xs bg-background"
            />
            {searchTerm && (
              <button
                type="button"
                onClick={() => setSearchTerm("")}
                aria-label="Xóa từ khóa tìm kiếm"
                className="absolute right-2 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
              >
                <X className="h-3 w-3" />
              </button>
            )}
          </div>

          <button
            type="button"
            onClick={() => setPickerOpen((prev) => !prev)}
            className="h-8 px-2.5 rounded-md border bg-background hover:bg-muted text-xs font-medium flex items-center gap-1 shrink-0 transition-colors"
            title="Mở/đóng danh sách chọn việc"
          >
            <span className="hidden sm:inline">Chọn việc</span>
            <ChevronDown
              className={cn(
                "h-3.5 w-3.5 text-muted-foreground transition-transform",
                pickerOpen && "rotate-180"
              )}
            />
          </button>
        </div>

        {/* Collapsible Instant Search Results */}
        {pickerOpen && (
          <div className="rounded-lg border bg-background p-2 space-y-2 shadow-sm">
            <div className="flex flex-wrap items-center justify-between gap-1.5 pb-1.5 border-b">
              <div className="flex items-center gap-1 text-[10px] font-semibold">
                {(
                  [
                    { key: "all", label: "Tất cả" },
                    { key: "card", label: "@card Dự án" },
                    { key: "task", label: "@task Cá nhân" },
                  ] as const
                ).map((chip) => (
                  <button
                    key={chip.key}
                    type="button"
                    onClick={() => setFilterChip(chip.key)}
                    className={cn(
                      "px-2 py-0.5 rounded-full border transition-colors",
                      filterChip === chip.key
                        ? "bg-primary text-primary-foreground border-primary"
                        : "bg-muted/40 text-muted-foreground hover:text-foreground"
                    )}
                  >
                    {chip.label}
                  </button>
                ))}
              </div>
              <button
                type="button"
                onClick={() => setPickerOpen(false)}
                className="text-[10px] text-muted-foreground hover:text-foreground px-1"
              >
                Đóng
              </button>
            </div>

            <div className="space-y-2 max-h-52 overflow-y-auto pr-1 text-xs">
              {filteredCards.length > 0 && (
                <div className="space-y-1">
                  <span className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground px-1">
                    Thẻ dự án ({filteredCards.length})
                  </span>
                  {filteredCards.slice(0, 15).map((card) => {
                    const proj = projects.find((p) => p.id === card.project_id);
                    return (
                      <button
                        key={card.id}
                        type="button"
                        onClick={() => {
                          onSelectCard(card);
                          onSelectTask(null);
                          setPickerOpen(false);
                        }}
                        className={cn(
                          "w-full text-left p-1.5 rounded-md hover:bg-muted flex items-center justify-between gap-2 transition-colors",
                          card.id === selectedCardId && "bg-muted font-bold text-primary"
                        )}
                      >
                        <span className="block truncate flex-1 min-w-0">
                          <span className="block truncate font-medium">{card.title}</span>
                          {proj && (
                            <span className="block truncate text-[10px] text-muted-foreground">
                              #{proj.name}
                            </span>
                          )}
                        </span>
                        {card.priority !== "medium" && (
                          <span className="inline-flex items-center rounded-full border px-1.5 py-0 h-4 text-[9px] font-semibold text-foreground shrink-0">
                            {card.priority}
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>
              )}

              {filteredTasks.length > 0 && (
                <div className="space-y-1 pt-1 border-t">
                  <span className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground px-1">
                    Nhiệm vụ cá nhân ({filteredTasks.length})
                  </span>
                  {filteredTasks.slice(0, 15).map((task) => {
                    const taskProj = task.project_id
                      ? projects.find((p) => p.id === task.project_id)
                      : undefined;
                    return (
                      <button
                        key={task.id}
                        type="button"
                        onClick={() => {
                          onSelectTask(task);
                          onSelectCard(null);
                          setPickerOpen(false);
                        }}
                        className={cn(
                          "w-full text-left p-1.5 rounded-md hover:bg-muted flex items-center justify-between gap-2 transition-colors",
                          task.id === selectedTaskId && "bg-muted font-bold text-primary"
                        )}
                      >
                        <span className="block truncate font-medium flex-1 min-w-0">
                          {task.title}
                        </span>
                        <span className="inline-flex items-center rounded-full border border-transparent bg-secondary text-secondary-foreground px-1.5 py-0 h-4 text-[9px] font-semibold shrink-0 max-w-[100px] truncate">
                          {taskProj ? taskProj.name : "Cá nhân"}
                        </span>
                      </button>
                    );
                  })}
                </div>
              )}

              {filteredCards.length === 0 && filteredTasks.length === 0 && (
                <p className="text-center text-muted-foreground py-3 text-[11px]">
                  Không khớp từ khóa nào. Thử bỏ dấu hoặc đổi `@card` / `@task`.
                </p>
              )}
            </div>
          </div>
        )}
      </div>

      {/* Selected Item View */}
      {selectedCard ? (
        <div className="p-3 rounded-lg border bg-background space-y-2">
          <div className="flex items-start justify-between gap-2">
            <div className="flex-1 min-w-0">
              {activeProject && (
                <div className="flex items-center gap-1.5 text-[11px] font-semibold text-primary mb-1">
                  <span
                    className="h-2 w-2 rounded-full"
                    style={{ backgroundColor: activeProject.color }}
                  />
                  <span>{activeProject.name}</span>
                </div>
              )}
              <p className="text-xs font-bold text-foreground line-clamp-2">
                {selectedCard.title}
              </p>
            </div>
            <Badge variant="secondary" className="text-[10px] h-4 shrink-0">
              Thẻ dự án
            </Badge>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t text-[11px] text-muted-foreground">
            <div className="flex items-center gap-2 font-mono">
              {selectedCard.checklist_total > 0 && (
                <span className="flex items-center gap-1">
                  <CheckSquare className="h-3 w-3 text-emerald-500" />
                  {selectedCard.checklist_completed}/{selectedCard.checklist_total}
                </span>
              )}
              <span>⏱ {Math.round(cardAccumulatedSeconds / 60)} phút</span>
            </div>

            {hourlyRate > 0 && (
              <div className="flex items-center gap-1 font-semibold text-emerald-600 dark:text-emerald-400">
                <Coins className="h-3.5 w-3.5" />
                <span>{formatCurrency(projectValueVnd, "VND")}</span>
              </div>
            )}
          </div>
        </div>
      ) : selectedTask ? (
        <div className="p-3 rounded-lg border bg-background space-y-2">
          <div className="flex items-start justify-between gap-2">
            <div className="flex-1 min-w-0">
              {activeProject ? (
                <div className="flex items-center gap-1.5 text-[11px] font-semibold text-primary mb-1">
                  <span
                    className="h-2 w-2 rounded-full shrink-0"
                    style={{ backgroundColor: activeProject.color }}
                  />
                  <span className="truncate">{activeProject.name}</span>
                </div>
              ) : (
                <Badge
                  variant="outline"
                  className="text-[10px] h-4 text-emerald-500 border-emerald-500/30 mb-1"
                >
                  Nhiệm vụ cá nhân
                </Badge>
              )}
              <p
                className={cn(
                  "text-xs font-bold text-foreground line-clamp-2",
                  selectedTask.status === "done" && "line-through text-muted-foreground"
                )}
              >
                {selectedTask.title}
              </p>
            </div>
            {onToggleTaskDone && (
              <button
                type="button"
                onClick={() => onToggleTaskDone(selectedTask)}
                className={cn(
                  "inline-flex items-center gap-1 px-2 py-1 rounded-md border text-[10px] font-semibold shrink-0 transition-colors",
                  selectedTask.status === "done"
                    ? "bg-emerald-500/15 border-emerald-500/40 text-emerald-600 dark:text-emerald-400"
                    : "bg-background hover:bg-emerald-500/10 text-muted-foreground hover:text-emerald-600"
                )}
              >
                <CheckCircle2 className="h-3 w-3" />
                <span>{selectedTask.status === "done" ? "Đã xong" : "Hoàn thành"}</span>
              </button>
            )}
          </div>
        </div>
      ) : (
        <div className="p-2.5 rounded-lg border border-dashed text-center text-[11px] text-muted-foreground">
          Chưa gắn thẻ công việc — dùng ô <strong className="text-foreground">Search key</strong> ở trên để tìm nhanh theo <code className="text-[10px]">#dự_án</code>, <code className="text-[10px]">@card</code>, <code className="text-[10px]">@task</code>.
        </div>
      )}

      {/* Session Intention + Micro-Checklist */}
      <div className="space-y-2.5 pt-2 border-t">
        {onIntentionChange && (
          <div className="relative">
            <Target className="absolute left-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-rose-500 pointer-events-none" />
            <Input
              value={sessionIntention}
              onChange={(e) => onIntentionChange(e.target.value)}
              placeholder="Mục tiêu 1 câu cho phiên này (VD: Xong màn hình thanh toán)..."
              maxLength={140}
              aria-label="Mục tiêu 1 câu cho phiên tập trung"
              className="h-8 pl-8 text-xs bg-background"
            />
          </div>
        )}

        {/* Interactive Checklist (Card Checklist if linked & present/editable, else local micro-steps) */}
        <div className="space-y-1.5">
          <div className="flex items-center justify-between text-[11px] text-muted-foreground">
            <span className="flex items-center gap-1 font-medium">
              <ListChecks className="h-3.5 w-3.5 text-primary" />
              <span>
                {selectedCard && onAddCardChecklist
                  ? "Checklist thẻ dự án"
                  : "Các bước nhỏ phiên này"}
              </span>
            </span>
            {!selectedCard && safeMicroSteps.some((s) => s.done) && (
              <button
                type="button"
                onClick={handleClearDoneLocalSteps}
                className="text-[10px] hover:text-foreground underline"
              >
                Dọn bước đã xong
              </button>
            )}
          </div>

          {selectedCard && cardChecklists.length > 0 && (
            <div className="space-y-1 max-h-28 overflow-y-auto pr-1">
              {cardChecklists.map((item) => (
                <label
                  key={item.id}
                  className="flex items-center gap-2 px-2 py-1 rounded-md border bg-background text-xs cursor-pointer hover:bg-muted/40"
                >
                  <input
                    type="checkbox"
                    checked={Boolean(item.is_completed)}
                    onChange={() =>
                      onToggleCardChecklist?.(
                        selectedCard.id,
                        item.id,
                        !item.is_completed
                      )
                    }
                    className="h-3.5 w-3.5 accent-primary rounded"
                  />
                  <span
                    className={cn(
                      "flex-1 truncate",
                      item.is_completed && "line-through text-muted-foreground"
                    )}
                  >
                    {item.title}
                  </span>
                </label>
              ))}
            </div>
          )}

          {!selectedCard && safeMicroSteps.length > 0 && (
            <div className="space-y-1 max-h-28 overflow-y-auto pr-1">
              {safeMicroSteps.map((step) => (
                <label
                  key={step.id}
                  className="flex items-center gap-2 px-2 py-1 rounded-md border bg-background text-xs cursor-pointer hover:bg-muted/40"
                >
                  <input
                    type="checkbox"
                    checked={step.done}
                    onChange={() => handleToggleLocalStep(step.id)}
                    className="h-3.5 w-3.5 accent-primary rounded"
                  />
                  <span
                    className={cn(
                      "flex-1 truncate",
                      step.done && "line-through text-muted-foreground"
                    )}
                  >
                    {step.title}
                  </span>
                </label>
              ))}
            </div>
          )}

          <form onSubmit={handleAddMicroStep} className="flex items-center gap-1.5">
            <Input
              value={newStepTitle}
              onChange={(e) => setNewStepTitle(e.target.value)}
              placeholder="Thêm bước nhỏ cần tick xong..."
              aria-label="Thêm bước nhỏ cần tick xong"
              className="h-7 text-[11px] bg-background flex-1"
            />
            <button
              type="submit"
              disabled={!newStepTitle.trim()}
              aria-label="Thêm bước nhỏ"
              className="h-7 px-2 rounded-md border bg-background hover:bg-muted disabled:opacity-40 text-[11px] font-medium flex items-center gap-0.5 shrink-0"
            >
              <Plus className="h-3 w-3" />
              <span>Thêm</span>
            </button>
          </form>
        </div>
      </div>
    </div>
  );
}
