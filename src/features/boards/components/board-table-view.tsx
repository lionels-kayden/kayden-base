"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  KanbanCardWithDetails,
  KanbanList,
  TaskPriority,
} from "@/types/database.types";
import { Badge } from "@/components/ui/badge";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  ArrowUpDown,
  Calendar,
  CheckCircle2,
  Circle,
  Clock,
  ListChecks,
} from "lucide-react";
import { format, isPast, isToday, isValid, parseISO } from "date-fns";
import { formatCurrency } from "@/lib/currency/exchange-rate";
import { cn } from "@/lib/utils";

interface BoardTableViewProps {
  lists: KanbanList[];
  cards: KanbanCardWithDetails[];
  hourlyRate: number;
  readOnly?: boolean;
  getCardHourlyRate?: (card: KanbanCardWithDetails) => number;
  onCardClick: (card: KanbanCardWithDetails) => void;
  onToggleCompleteCard: (cardId: string, currentCompleted: boolean) => void;
  onMoveCardToList: (cardId: string, targetListId: string) => void;
}

type SortKey = "title" | "list" | "priority" | "due_date" | "stopwatch";

const PRIORITY_RANK: Record<TaskPriority, number> = {
  urgent: 0,
  high: 1,
  medium: 2,
  low: 3,
};

const PRIORITY_CONFIG: Record<TaskPriority, { label: string; badge: string }> = {
  urgent: {
    label: "Khẩn cấp",
    badge: "bg-rose-500/15 text-rose-600 dark:text-rose-400 border-rose-500/30",
  },
  high: {
    label: "Cao",
    badge: "bg-amber-500/15 text-amber-600 dark:text-amber-400 border-amber-500/30",
  },
  medium: {
    label: "Bình thường",
    badge: "bg-blue-500/15 text-blue-600 dark:text-blue-400 border-blue-500/30",
  },
  low: {
    label: "Thấp",
    badge: "bg-slate-500/15 text-slate-600 dark:text-slate-400 border-slate-500/30",
  },
};

function formatDuration(seconds: number): string {
  const safe = Math.max(0, Math.floor(seconds || 0));
  const h = Math.floor(safe / 3600);
  const m = Math.floor((safe % 3600) / 60);
  if (h > 0) return `${h}h ${m}p`;
  return `${m}p`;
}

export function BoardTableView({
  lists,
  cards,
  hourlyRate,
  readOnly = false,
  getCardHourlyRate,
  onCardClick,
  onToggleCompleteCard,
  onMoveCardToList,
}: BoardTableViewProps) {
  const [sortKey, setSortKey] = useState<SortKey>("priority");
  const [sortAsc, setSortAsc] = useState(true);
  const [nowMs, setNowMs] = useState<number | null>(null);

  const hasRunningStopwatch = useMemo(
    () => cards.some((c) => Boolean(c.stopwatch_started_at)),
    [cards]
  );

  useEffect(() => {
    setNowMs(Date.now());
    if (!hasRunningStopwatch) return;
    const timer = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [hasRunningStopwatch]);

  const getCardSeconds = useCallback(
    (card: KanbanCardWithDetails) => {
      let secs = card.stopwatch_total_seconds || 0;
      if (card.stopwatch_started_at && nowMs !== null) {
        const startMs = new Date(card.stopwatch_started_at).getTime();
        if (Number.isFinite(startMs)) {
          secs += Math.max(0, Math.floor((nowMs - startMs) / 1000));
        }
      }
      return secs;
    },
    [nowMs]
  );

  const listMap = useMemo(() => {
    const map = new Map<string, KanbanList>();
    lists.forEach((l) => map.set(l.id, l));
    return map;
  }, [lists]);

  const handleSort = (key: SortKey) => {
    if (sortKey === key) {
      setSortAsc((prev) => !prev);
    } else {
      setSortKey(key);
      setSortAsc(true);
    }
  };

  const sortedCards = useMemo(() => {
    return [...cards].sort((a, b) => {
      let cmp = 0;
      if (sortKey === "title") {
        cmp = (a.title || "").localeCompare(b.title || "", "vi");
      } else if (sortKey === "list") {
        const posA = listMap.get(a.list_id)?.position ?? 999999;
        const posB = listMap.get(b.list_id)?.position ?? 999999;
        cmp = posA - posB;
      } else if (sortKey === "priority") {
        cmp =
          (PRIORITY_RANK[a.priority || "medium"] ?? 2) -
          (PRIORITY_RANK[b.priority || "medium"] ?? 2);
      } else if (sortKey === "due_date") {
        const rawA = a.due_date ? new Date(a.due_date).getTime() : NaN;
        const rawB = b.due_date ? new Date(b.due_date).getTime() : NaN;
        const tsA = Number.isFinite(rawA) ? rawA : Number.MAX_SAFE_INTEGER;
        const tsB = Number.isFinite(rawB) ? rawB : Number.MAX_SAFE_INTEGER;
        cmp = tsA - tsB;
      } else if (sortKey === "stopwatch") {
        cmp = getCardSeconds(b) - getCardSeconds(a);
      }
      return sortAsc ? cmp : -cmp;
    });
  }, [cards, sortKey, sortAsc, listMap, getCardSeconds]);

  if (cards.length === 0) {
    return (
      <div className="flex h-full flex-col items-center justify-center rounded-xl border border-dashed bg-card/40 p-10 text-center space-y-2">
        <p className="text-sm font-semibold text-foreground">Chưa có thẻ công việc nào khớp bộ lọc</p>
        <p className="text-xs text-muted-foreground">
          Thử xóa bộ lọc hoặc tạo thẻ mới từ chế độ Kanban / Mẫu thẻ.
        </p>
      </div>
    );
  }

  return (
    <div className="h-full overflow-auto rounded-xl border bg-card/60 shadow-xs">
      <table className="w-full text-left border-collapse min-w-[820px]">
        <thead className="sticky top-0 z-10 bg-muted/80 backdrop-blur-md border-b text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
          <tr>
            <th className="py-2.5 px-3 w-10 text-center">Xong</th>
            <th className="py-2.5 px-3">
              <button
                type="button"
                onClick={() => handleSort("title")}
                className="inline-flex items-center gap-1 hover:text-foreground"
              >
                <span>Thẻ công việc</span>
                <ArrowUpDown className="h-3 w-3" />
              </button>
            </th>
            <th className="py-2.5 px-3 w-44">
              <button
                type="button"
                onClick={() => handleSort("list")}
                className="inline-flex items-center gap-1 hover:text-foreground"
              >
                <span>Trạng thái (Cột)</span>
                <ArrowUpDown className="h-3 w-3" />
              </button>
            </th>
            <th className="py-2.5 px-3 w-32">
              <button
                type="button"
                onClick={() => handleSort("priority")}
                className="inline-flex items-center gap-1 hover:text-foreground"
              >
                <span>Ưu tiên</span>
                <ArrowUpDown className="h-3 w-3" />
              </button>
            </th>
            <th className="py-2.5 px-3 w-36">
              <button
                type="button"
                onClick={() => handleSort("due_date")}
                className="inline-flex items-center gap-1 hover:text-foreground"
              >
                <span>Hạn chót</span>
                <ArrowUpDown className="h-3 w-3" />
              </button>
            </th>
            <th className="py-2.5 px-3 w-28">Checklist</th>
            <th className="py-2.5 px-3 w-36 text-right">
              <button
                type="button"
                onClick={() => handleSort("stopwatch")}
                className="inline-flex items-center gap-1 hover:text-foreground ml-auto"
              >
                <span>Stopwatch & Giá trị</span>
                <ArrowUpDown className="h-3 w-3" />
              </button>
            </th>
          </tr>
        </thead>
        <tbody className="divide-y divide-border/60 text-xs">
          {sortedCards.map((card) => {
            const priCfg = PRIORITY_CONFIG[card.priority || "medium"] || PRIORITY_CONFIG.medium;
            const parsedDue = card.due_date ? parseISO(card.due_date) : null;
            const validDue = parsedDue && isValid(parsedDue) ? parsedDue : null;
            const mounted = nowMs !== null;
            const overdue = Boolean(
              mounted && validDue && !card.is_completed && isPast(validDue) && !isToday(validDue)
            );
            const dueToday = Boolean(mounted && validDue && isToday(validDue));
            const seconds = getCardSeconds(card);
            const cardRate = getCardHourlyRate ? getCardHourlyRate(card) : hourlyRate;
            const laborVnd = cardRate > 0 ? Math.round((seconds / 3600) * cardRate) : 0;

            return (
              <tr
                key={card.id}
                className="hover:bg-muted/40 transition-colors group"
              >
                <td className="py-2.5 px-3 text-center">
                  <button
                    type="button"
                    disabled={readOnly}
                    onClick={() => !readOnly && onToggleCompleteCard(card.id, card.is_completed)}
                    className="text-muted-foreground hover:text-emerald-500 transition-colors disabled:opacity-50"
                    aria-label={
                      card.is_completed
                        ? `Đánh dấu chưa xong "${card.title}"`
                        : `Đánh dấu hoàn thành "${card.title}"`
                    }
                    title={card.is_completed ? "Đánh dấu chưa xong" : "Đánh dấu hoàn thành"}
                  >
                    {card.is_completed ? (
                      <CheckCircle2 className="h-4 w-4 text-emerald-500" />
                    ) : (
                      <Circle className="h-4 w-4" />
                    )}
                  </button>
                </td>
                <td className="py-2.5 px-3">
                  <button
                    type="button"
                    onClick={() => onCardClick(card)}
                    className="text-left block w-full"
                  >
                    <span
                      className={cn(
                        "block font-semibold text-foreground group-hover:text-primary transition-colors line-clamp-1",
                        card.is_completed && "line-through text-muted-foreground"
                      )}
                    >
                      {card.title}
                    </span>
                    {card.labels && card.labels.length > 0 && (
                      <span className="flex flex-wrap gap-1 mt-1">
                        {card.labels.slice(0, 3).map((lbl) => (
                          <span
                            key={lbl.id}
                            className="text-[10px] px-1.5 py-0 rounded-full text-white font-medium"
                            style={{ backgroundColor: lbl.color }}
                          >
                            {lbl.name}
                          </span>
                        ))}
                      </span>
                    )}
                  </button>
                </td>
                <td className="py-2.5 px-3">
                  <Select
                    disabled={readOnly}
                    value={card.list_id}
                    onValueChange={(newListId) => onMoveCardToList(card.id, newListId)}
                  >
                    <SelectTrigger className="h-7 text-xs bg-background/80">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {lists.map((l) => (
                        <SelectItem key={l.id} value={l.id}>
                          <span className="flex items-center gap-1.5">
                            <span
                              className="h-2 w-2 rounded-full shrink-0"
                              style={{ backgroundColor: l.color }}
                            />
                            <span>{l.name}</span>
                          </span>
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </td>
                <td className="py-2.5 px-3">
                  <Badge variant="outline" className={cn("text-[10px] px-2 py-0 h-5", priCfg.badge)}>
                    {priCfg.label}
                  </Badge>
                </td>
                <td className="py-2.5 px-3">
                  {validDue ? (
                    <span
                      className={cn(
                        "inline-flex items-center gap-1 font-medium",
                        overdue
                          ? "text-rose-600 dark:text-rose-400 font-semibold"
                          : dueToday
                            ? "text-amber-600 dark:text-amber-400"
                            : "text-muted-foreground"
                      )}
                    >
                      <Calendar className="h-3 w-3" />
                      {format(validDue, "dd/MM/yyyy")}
                    </span>
                  ) : (
                    <span className="text-muted-foreground/50">—</span>
                  )}
                </td>
                <td className="py-2.5 px-3">
                  {card.checklist_total > 0 ? (
                    <span className="inline-flex items-center gap-1 text-muted-foreground font-mono">
                      <ListChecks className="h-3.5 w-3.5 text-primary" />
                      {card.checklist_completed}/{card.checklist_total}
                    </span>
                  ) : (
                    <span className="text-muted-foreground/50">—</span>
                  )}
                </td>
                <td className="py-2.5 px-3 text-right">
                  <div className="inline-flex flex-col items-end">
                    <span className="inline-flex items-center gap-1 font-mono font-semibold text-foreground">
                      <Clock className="h-3 w-3 text-amber-500" />
                      {formatDuration(seconds)}
                    </span>
                    {laborVnd > 0 && (
                      <span className="text-[10px] text-emerald-600 dark:text-emerald-400">
                        {formatCurrency(laborVnd, "VND")}
                      </span>
                    )}
                  </div>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
