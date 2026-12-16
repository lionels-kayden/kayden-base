"use client";

import React, { useMemo, useState, useEffect } from "react";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  KanbanCardWithDetails,
  PersonalTask,
  UnifiedCalendarItem,
} from "@/types/database.types";
import {
  computeAutoTimeBlockPlan,
  ProposedTimeBlock,
  WORK_WINDOW_PRESETS,
} from "../utils/auto-time-blocker";
import { Wand2, Clock, CheckSquare, Square, Loader2, Sparkles } from "lucide-react";
import { format, startOfDay } from "date-fns";
import { vi } from "date-fns/locale";

interface AutoTimeBlockModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  targetDate: Date;
  existingItems: UnifiedCalendarItem[];
  tasks: PersonalTask[];
  cards: KanbanCardWithDetails[];
  onApplyPlan: (blocks: ProposedTimeBlock[]) => Promise<void>;
}

const PRIORITY_VI: Record<string, string> = {
  urgent: "Khẩn cấp",
  high: "Cao",
  medium: "Bình thường",
  low: "Thấp",
};

export function AutoTimeBlockModal({
  open,
  onOpenChange,
  targetDate,
  existingItems,
  tasks,
  cards,
  onApplyPlan,
}: AutoTimeBlockModalProps) {
  const [presetKey, setPresetKey] = useState<string>("standard");
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [isApplying, setIsApplying] = useState(false);

  const isPastTargetDate = startOfDay(targetDate) < startOfDay(new Date());
  const effectiveTargetDate = useMemo(
    () => (isPastTargetDate ? new Date() : targetDate),
    [isPastTargetDate, targetDate]
  );

  const proposals = useMemo(() => {
    const preset = WORK_WINDOW_PRESETS[presetKey] || WORK_WINDOW_PRESETS.standard;
    return computeAutoTimeBlockPlan({
      targetDate: effectiveTargetDate,
      existingItems,
      unscheduledTasks: tasks,
      unscheduledCards: cards,
      workWindows: preset.windows,
    });
  }, [effectiveTargetDate, existingItems, tasks, cards, presetKey]);

  useEffect(() => {
    if (open) {
      setSelectedIds(new Set(proposals.map((p) => p.proposalId)));
    }
  }, [open, proposals]);

  const toggleSelect = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const selectedBlocks = proposals.filter((p) => selectedIds.has(p.proposalId));

  const handleConfirm = async () => {
    if (selectedBlocks.length === 0) return;
    setIsApplying(true);
    try {
      await onApplyPlan(selectedBlocks);
      onOpenChange(false);
    } finally {
      setIsApplying(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-[560px] max-h-[85vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Wand2 className="h-5 w-5 text-primary" />
            <span>Tự động xếp lịch (Smart Auto Time-Blocking)</span>
          </DialogTitle>
          <DialogDescription>
            Tự động tìm khung giờ trống trong ngày{" "}
            <strong className="text-foreground">
              {format(effectiveTargetDate, "EEEE, dd/MM/yyyy", { locale: vi })}
            </strong>{" "}
            để xếp các đầu việc Backlog theo độ ưu tiên.
          </DialogDescription>
        </DialogHeader>

        {isPastTargetDate && (
          <div className="rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-xs text-amber-700 dark:text-amber-300">
            Ngày đang xem thuộc quá khứ — hệ thống tự động đề xuất khung giờ cho hôm nay.
          </div>
        )}

        <div className="space-y-4 py-2">
          <div className="space-y-1.5">
            <label className="text-xs font-semibold text-muted-foreground">
              Khung giờ làm việc ưu tiên
            </label>
            <Select value={presetKey} onValueChange={setPresetKey}>
              <SelectTrigger className="h-9 text-xs">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {Object.entries(WORK_WINDOW_PRESETS).map(([key, cfg]) => (
                  <SelectItem key={key} value={key}>
                    {cfg.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          {proposals.length === 0 ? (
            <div className="rounded-xl border border-dashed bg-muted/20 p-8 text-center space-y-2">
              <Sparkles className="h-7 w-7 mx-auto text-muted-foreground/40" />
              <p className="text-sm font-semibold text-foreground">
                Không có đề xuất mới cho ngày này
              </p>
              <p className="text-xs text-muted-foreground max-w-sm mx-auto">
                Toàn bộ đầu việc Backlog đã được xếp lịch hoặc các khung giờ làm việc còn lại trong ngày đã kín. Bạn có thể chuyển sang ngày mai hoặc đổi khung giờ mở rộng.
              </p>
            </div>
          ) : (
            <div className="space-y-2">
              <div className="flex items-center justify-between text-xs text-muted-foreground">
                <span>
                  Đề xuất <strong className="text-foreground">{proposals.length}</strong> khối thời gian phù hợp:
                </span>
                <span>
                  Đã chọn <strong className="text-primary">{selectedBlocks.length}</strong>
                </span>
              </div>

              <div className="space-y-2 max-h-72 overflow-y-auto pr-1">
                {proposals.map((block) => {
                  const checked = selectedIds.has(block.proposalId);
                  return (
                    <button
                      key={block.proposalId}
                      type="button"
                      onClick={() => toggleSelect(block.proposalId)}
                      className={`w-full text-left p-3 rounded-xl border transition-all flex items-start gap-3 ${
                        checked
                          ? "bg-primary/5 border-primary/40 shadow-xs"
                          : "bg-card/50 border-border opacity-60 hover:opacity-100"
                      }`}
                    >
                      <span className="mt-0.5 text-primary shrink-0 block">
                        {checked ? (
                          <CheckSquare className="h-4 w-4" />
                        ) : (
                          <Square className="h-4 w-4 text-muted-foreground" />
                        )}
                      </span>
                      <span className="min-w-0 flex-1 space-y-1 block">
                        <span className="flex items-center justify-between gap-2">
                          <span className="text-xs font-semibold text-foreground truncate">
                            {block.title}
                          </span>
                          <span
                            className="inline-flex items-center rounded-full border px-2 py-0.5 text-[10px] font-semibold shrink-0"
                            style={{ borderColor: block.color, color: block.color }}
                          >
                            {PRIORITY_VI[block.priority] || block.priority}
                          </span>
                        </span>
                        <span className="flex flex-wrap items-center gap-2 text-[11px] text-muted-foreground">
                          <span className="inline-flex items-center gap-1 font-mono font-semibold text-foreground/80">
                            <Clock className="h-3 w-3 text-primary" />
                            {format(block.start, "HH:mm")} – {format(block.end, "HH:mm")}
                          </span>
                          <span>•</span>
                          <span>{block.durationMinutes} phút</span>
                          <span>•</span>
                          <span>{block.itemType === "card" ? "Thẻ 4gaBoards" : "Việc cá nhân"}</span>
                        </span>
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </div>

        <DialogFooter>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => onOpenChange(false)}
            disabled={isApplying}
          >
            Hủy
          </Button>
          <Button
            type="button"
            size="sm"
            onClick={handleConfirm}
            disabled={isApplying || selectedBlocks.length === 0}
            className="gap-1.5"
          >
            {isApplying ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Wand2 className="h-3.5 w-3.5" />
            )}
            <span>Áp dụng {selectedBlocks.length} khối vào Lịch</span>
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
