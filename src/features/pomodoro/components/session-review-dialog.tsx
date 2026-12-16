"use client";

import React, { useEffect, useState } from "react";
import { Star, Plus, CheckCircle2, Flame } from "lucide-react";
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
import { Label } from "@/components/ui/label";
import type { PersonalTask } from "@/types/database.types";
import type { PendingSessionReview } from "../store/use-pomodoro-store";
import { cn } from "@/lib/utils";

interface SessionReviewDialogProps {
  open: boolean;
  review: PendingSessionReview | null;
  linkedTask: PersonalTask | null;
  onClose: () => void;
  onSaveReview: (
    rating: number | null,
    notes: string,
    markTaskDone: boolean
  ) => Promise<void> | void;
  onExtend: (
    extraMinutes: number,
    rating: number | null,
    notes: string
  ) => Promise<void> | void;
}

export function SessionReviewDialog({
  open,
  review,
  linkedTask,
  onClose,
  onSaveReview,
  onExtend,
}: SessionReviewDialogProps) {
  const [rating, setRating] = useState<number>(5);
  const [notes, setNotes] = useState<string>("");
  const [markTaskDone, setMarkTaskDone] = useState<boolean>(false);
  const [customMinutes, setCustomMinutes] = useState<string>("5");
  const [isSaving, setIsSaving] = useState<boolean>(false);

  useEffect(() => {
    if (open && review) {
      setRating(5);
      setNotes(review.intention || "");
      setMarkTaskDone(false);
      setCustomMinutes("5");
    }
  }, [open, review]);

  if (!review) return null;

  const actualMinutes = Math.max(1, Math.round(review.actualSeconds / 60));
  const canMarkTaskDone = Boolean(linkedTask && linkedTask.status !== "done");
  const parsedCustom = parseInt(customMinutes, 10);
  const validCustomMinutes =
    Number.isFinite(parsedCustom) && parsedCustom >= 1 && parsedCustom <= 180
      ? parsedCustom
      : 5;

  const handleSave = async () => {
    setIsSaving(true);
    try {
      await onSaveReview(rating, notes.trim(), canMarkTaskDone && markTaskDone);
    } finally {
      setIsSaving(false);
    }
  };

  const handleExtendClick = async (mins: number) => {
    const safeMins = Math.max(1, Math.min(180, Math.round(mins || 5)));
    setIsSaving(true);
    try {
      await onExtend(safeMins, rating, notes.trim());
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(next) => !next && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Flame className="h-4 w-4 text-rose-500 fill-rose-500" />
            <span>Check-in cuối phiên ({actualMinutes} phút)</span>
          </DialogTitle>
          <DialogDescription>
            {review.linkedTarget?.title
              ? `Công việc: ${review.linkedTarget.title}`
              : "Ghi nhanh mức độ tập trung để theo dõi khung giờ vàng của bạn."}
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4 py-1 text-sm">
          {/* 1-5 Star Focus Rating */}
          <div className="space-y-1.5">
            <Label className="text-xs font-semibold">Độ tập trung phiên vừa rồi</Label>
            <div className="flex items-center gap-1.5">
              {[1, 2, 3, 4, 5].map((star) => (
                <button
                  key={star}
                  type="button"
                  onClick={() => setRating(star)}
                  aria-label={`Đánh giá ${star} sao`}
                  className={cn(
                    "p-1.5 rounded-lg border transition-colors",
                    star <= rating
                      ? "bg-amber-500/15 border-amber-500/40 text-amber-500"
                      : "bg-background text-muted-foreground hover:text-foreground"
                  )}
                >
                  <Star
                    className={cn(
                      "h-4 w-4",
                      star <= rating && "fill-amber-500 text-amber-500"
                    )}
                  />
                </button>
              ))}
              <span className="ml-2 text-xs font-mono font-semibold text-muted-foreground">
                {rating}/5 sao
              </span>
            </div>
          </div>

          {/* 1-line Reflection Note */}
          <div className="space-y-1.5">
            <Label htmlFor="session_review_notes" className="text-xs font-semibold">
              Kết quả / Ghi chú 1 dòng
            </Label>
            <Input
              id="session_review_notes"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="VD: Đã hoàn thành API đăng nhập và unit test..."
              maxLength={300}
              className="h-9 text-xs"
            />
          </div>

          {/* Optional Mark Linked PersonalTask Done */}
          {canMarkTaskDone && (
            <label className="flex items-center gap-2 p-2.5 rounded-lg border bg-emerald-500/5 border-emerald-500/20 cursor-pointer text-xs select-none">
              <input
                type="checkbox"
                checked={markTaskDone}
                onChange={(e) => setMarkTaskDone(e.target.checked)}
                className="h-3.5 w-3.5 accent-emerald-600 rounded"
              />
              <CheckCircle2 className="h-3.5 w-3.5 text-emerald-500 shrink-0" />
              <span className="font-medium text-foreground">
                Đánh dấu hoàn thành nhiệm vụ &ldquo;{linkedTask?.title}&rdquo; luôn
              </span>
            </label>
          )}

          {/* Flexible Flow Extension (Preset + Custom Input) */}
          <div className="space-y-2 pt-2 border-t">
            <p className="text-xs font-semibold text-foreground">
              Đang vào guồng (Flow)? Cộng thêm thời gian làm tiếp ngay:
            </p>
            <div className="flex flex-wrap items-center gap-1.5">
              {[5, 10, 15].map((mins) => (
                <Button
                  key={mins}
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={isSaving}
                  onClick={() => handleExtendClick(mins)}
                  className="h-8 text-xs px-2.5 gap-1"
                >
                  <Plus className="h-3 w-3" />
                  <span>{mins} phút</span>
                </Button>
              ))}

              <div className="flex items-center gap-1 ml-auto">
                <Input
                  type="number"
                  min={1}
                  max={180}
                  value={customMinutes}
                  onChange={(e) => setCustomMinutes(e.target.value)}
                  aria-label="Tự nhập số phút cộng thêm"
                  placeholder="Tự nhập"
                  className="h-8 w-20 text-xs font-mono"
                />
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  disabled={isSaving}
                  onClick={() => handleExtendClick(validCustomMinutes)}
                  className="h-8 text-xs px-2.5 shrink-0"
                >
                  +{validCustomMinutes}p tiếp
                </Button>
              </div>
            </div>
          </div>
        </div>

        <DialogFooter className="gap-2 sm:gap-0">
          <Button
            type="button"
            variant="ghost"
            size="sm"
            disabled={isSaving}
            onClick={onClose}
          >
            Bỏ qua
          </Button>
          <Button
            type="button"
            size="sm"
            disabled={isSaving}
            onClick={handleSave}
            className="bg-primary text-primary-foreground"
          >
            Lưu đánh giá
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
