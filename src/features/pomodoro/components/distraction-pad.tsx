"use client";

import React, { useState } from "react";
import {
  Lightbulb,
  Plus,
  CheckCircle2,
  ArrowRight,
  Sparkles,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import {
  logDistractionAction,
  convertDistractionToTaskAction,
} from "../actions";
import { DistractionLog } from "@/types/database.types";
import { isLocalDemoMode } from "@/lib/demo-mode";
import { appendStoredItem, DEMO_STORAGE_KEYS } from "@/lib/offline/local-persistence";
import { toast } from "sonner";
import { cn } from "@/lib/utils";

interface DistractionPadProps {
  currentSessionId?: string;
  initialDistractions?: DistractionLog[];
  onDistractionsChange?: React.Dispatch<React.SetStateAction<DistractionLog[]>>;
  onTaskCreated?: () => void;
  compact?: boolean;
  inputRef?: React.RefObject<HTMLInputElement | null>;
}

export function DistractionPad({
  currentSessionId,
  initialDistractions = [],
  onDistractionsChange,
  onTaskCreated,
  compact = false,
  inputRef,
}: DistractionPadProps) {
  const [content, setContent] = useState("");
  const [convertToTask, setConvertToTask] = useState(true);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [convertingIds, setConvertingIds] = useState<Set<string>>(new Set());
  const [localDistractions, setLocalDistractions] =
    useState<DistractionLog[]>(initialDistractions);

  const distractions = onDistractionsChange ? initialDistractions : localDistractions;
  const updateDistractions = onDistractionsChange || setLocalDistractions;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!content.trim() || isSubmitting) return;

    try {
      setIsSubmitting(true);
      const res = await logDistractionAction({
        content: content.trim(),
        session_id: currentSessionId,
        convert_to_task: convertToTask,
      });

      if (!res.success || !res.distraction) {
        toast.error(res.error || "Không thể lưu ghi chép.");
        return;
      }

      if (convertToTask && isLocalDemoMode()) {
        const nowIso = new Date().toISOString();
        appendStoredItem(
          DEMO_STORAGE_KEYS.CALENDAR_TASKS,
          {
            id: res.taskId || `task-${Date.now()}`,
            user_id: "demo-calendar-user",
            project_id: null,
            title: content.trim(),
            description: "Ghi nhanh từ phiên tập trung Pomodoro",
            status: "todo",
            priority: "medium",
            due_date: null,
            reminder_at: null,
            estimated_minutes: 30,
            is_recurring: false,
            recurrence_rule: null,
            google_calendar_event_id: null,
            completed_at: null,
            created_at: nowIso,
            updated_at: nowIso,
          },
          true
        );
      }

      updateDistractions((prev) => [res.distraction!, ...prev]);
      setContent("");

      if (convertToTask) {
        toast.success("Đã ghi lại và thêm vào danh sách Nhiệm vụ cá nhân!");
        onTaskCreated?.();
      } else {
        toast.success("Đã ghi lại suy nghĩ xao nhãng.");
      }
    } catch {
      toast.error("Lỗi khi lưu xao nhãng.");
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleConvertExisting = async (distraction: DistractionLog) => {
    if (convertingIds.has(distraction.id)) return;
    setConvertingIds((prev) => new Set(prev).add(distraction.id));
    try {
      const res = await convertDistractionToTaskAction(distraction.id, distraction.content);
      if (res.success) {
        if (isLocalDemoMode()) {
          const nowIso = new Date().toISOString();
          appendStoredItem(
            DEMO_STORAGE_KEYS.CALENDAR_TASKS,
            {
              id: res.taskId || `task-${Date.now()}`,
              user_id: "demo-calendar-user",
              project_id: null,
              title: distraction.content,
              description: "Chuyển từ ghi chép xao nhãng Pomodoro",
              status: "todo",
              priority: "medium",
              due_date: null,
              reminder_at: null,
              estimated_minutes: 30,
              is_recurring: false,
              recurrence_rule: null,
              google_calendar_event_id: null,
              completed_at: null,
              created_at: nowIso,
              updated_at: nowIso,
            },
            true
          );
        }
        updateDistractions((prev) =>
          prev.map((d) =>
            d.id === distraction.id
              ? { ...d, is_resolved: true, converted_to_task_id: res.taskId ?? d.converted_to_task_id }
              : d
          )
        );
        toast.success("Đã chuyển vào danh sách Nhiệm vụ cá nhân!");
        onTaskCreated?.();
      } else {
        toast.error(res.error || "Lỗi chuyển đổi công việc.");
      }
    } catch {
      toast.error("Lỗi chuyển đổi công việc.");
    } finally {
      setConvertingIds((prev) => {
        const next = new Set(prev);
        next.delete(distraction.id);
        return next;
      });
    }
  };

  return (
    <div className={cn("rounded-xl border bg-card/60 p-4 shadow-xs space-y-3", compact && "p-3")}>
      <div className="flex items-center justify-between pb-2 border-b">
        <div className="flex items-center gap-2">
          <Lightbulb className="h-4 w-4 text-amber-500" />
          <h3 className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
            Ghi Nhanh Xao Nhãng (Distraction Capture)
          </h3>
        </div>
        <span className="text-[10px] text-muted-foreground">Giữ đầu óc trống rỗng</span>
      </div>

      {/* Input Form */}
      <form onSubmit={handleSubmit} className="space-y-2">
        <div className="flex items-center gap-1.5">
          <Input
            ref={inputRef}
            value={content}
            onChange={(e) => setContent(e.target.value)}
            placeholder="Ghi nhanh suy nghĩ chợt lóe lên..."
            className="h-8 text-xs bg-background"
          />
          <Button
            type="submit"
            size="sm"
            disabled={isSubmitting || !content.trim()}
            className="h-8 text-xs px-2.5 shrink-0"
          >
            <Plus className="h-3.5 w-3.5 mr-1" />
            Lưu
          </Button>
        </div>

        <label className="flex items-center gap-2 cursor-pointer text-[11px] text-muted-foreground select-none">
          <input
            type="checkbox"
            checked={convertToTask}
            onChange={(e) => setConvertToTask(e.target.checked)}
            className="h-3 w-3 rounded border-gray-300 accent-primary"
          />
          <span>Tự động chuyển vào danh sách Nhiệm vụ cá nhân</span>
        </label>
      </form>

      {/* Recent Distractions Stream */}
      {distractions.length > 0 && (
        <div className="space-y-1.5 pt-1 border-t max-h-36 overflow-y-auto pr-1">
          {distractions.slice(0, 5).map((d) => (
            <div
              key={d.id}
              className="flex items-center justify-between p-1.5 rounded-md border bg-background text-[11px] group"
            >
              <span className={cn("truncate flex-1 mr-2", d.is_resolved && "line-through text-muted-foreground")}>
                {d.content}
              </span>

              {d.is_resolved || d.converted_to_task_id ? (
                <Badge variant="outline" className="text-[9px] px-1 py-0 h-3.5 text-emerald-500 border-emerald-500/30 shrink-0">
                  Đã thành Task
                </Badge>
              ) : (
                <button
                  type="button"
                  disabled={convertingIds.has(d.id)}
                  onClick={() => handleConvertExisting(d)}
                  className="opacity-100 sm:opacity-0 sm:group-hover:opacity-100 focus-visible:opacity-100 disabled:opacity-40 text-primary hover:underline text-[10px] font-semibold flex items-center gap-0.5 shrink-0 transition-opacity"
                >
                  <span>Tạo Task</span>
                  <ArrowRight className="h-2.5 w-2.5" />
                </button>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

