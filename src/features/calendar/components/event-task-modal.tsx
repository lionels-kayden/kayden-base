"use client";

import React, { useState, useEffect } from "react";
import { useRouter } from "next/navigation";
import {
  Calendar as CalendarIcon,
  Clock,
  Tag,
  FolderKanban,
  RotateCw,
  Trash2,
  Undo2,
  MapPin,
  CheckCircle2,
  Flame,
} from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Switch } from "@/components/ui/switch";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectTrigger,
  SelectValue,
  SelectContent,
  SelectItem,
} from "@/components/ui/select";
import {
  Project,
  UnifiedCalendarItem,
  TaskPriority,
  RecurrenceRule,
} from "@/types/database.types";
import {
  createCalendarEventAction,
  updateCalendarEventAction,
  deleteCalendarEventAction,
  deleteLinkedEventsAction,
  createPersonalTaskAction,
  updatePersonalTaskAction,
  deletePersonalTaskAction,
} from "../actions";
import {
  updateCardDetailsAction,
  deleteCardAction,
} from "@/features/boards/actions";
import { isLocalDemoMode } from "@/lib/demo-mode";
import { usePomodoroStore } from "@/features/pomodoro/store/use-pomodoro-store";
import {
  appendStoredItem,
  updateStoredItem,
  deleteStoredItem,
  getStoredItem,
  setStoredItem,
  DEMO_STORAGE_KEYS,
} from "@/lib/offline/local-persistence";
import {
  format,
  parseISO,
  addHours,
  addMinutes,
  addDays,
  addWeeks,
  addMonths,
  differenceInMinutes,
  differenceInCalendarDays,
} from "date-fns";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { CALENDAR_COLOR_PALETTE } from "../hooks/use-unified-calendar";

interface EventTaskModalProps {
  isOpen: boolean;
  onClose: () => void;
  selectedDate?: Date;
  initialStartTime?: string;
  initialEndTime?: string;
  editItem?: UnifiedCalendarItem | null;
  projects: Project[];
  onSaved: () => void;
  onMovedToBacklog?: () => void;
}

const START_TIME_PRESETS = ["08:00", "09:00", "14:00", "15:00", "20:00"] as const;
const DURATION_PRESETS = [
  { label: "15p", minutes: 15 },
  { label: "30p", minutes: 30 },
  { label: "45p", minutes: 45 },
  { label: "1h", minutes: 60 },
  { label: "1.5h", minutes: 90 },
  { label: "2h", minutes: 120 },
] as const;

function computeEndDateAndClock(
  dateStr: string,
  clockStr: string,
  mins: number
): { endDateStr: string; endClockStr: string } {
  try {
    const baseDate = dateStr || format(new Date(), "yyyy-MM-dd");
    const baseClock = clockStr || "09:00";
    const d = new Date(`${baseDate}T${baseClock}:00`);
    if (isNaN(d.getTime())) return { endDateStr: baseDate, endClockStr: "10:00" };
    const end = addMinutes(d, mins);
    return {
      endDateStr: format(end, "yyyy-MM-dd"),
      endClockStr: format(end, "HH:mm"),
    };
  } catch {
    return { endDateStr: dateStr || format(new Date(), "yyyy-MM-dd"), endClockStr: "10:00" };
  }
}

function generateRecurringSeriesStarts(
  baseStart: Date,
  rule: RecurrenceRule,
  totalCount: number
): Date[] {
  const safeCount = Math.max(1, Math.min(30, totalCount));
  const dates: Date[] = [new Date(baseStart)];
  let cursor = new Date(baseStart);
  while (dates.length < safeCount) {
    if (rule === "daily") {
      cursor = addDays(cursor, 1);
    } else if (rule === "weekdays") {
      do {
        cursor = addDays(cursor, 1);
      } while (cursor.getDay() === 0 || cursor.getDay() === 6);
    } else if (rule === "weekly") {
      cursor = addWeeks(cursor, 1);
    } else if (rule === "monthly") {
      cursor = addMonths(cursor, 1);
    } else {
      break;
    }
    dates.push(new Date(cursor));
  }
  return dates;
}

export function EventTaskModal({
  isOpen,
  onClose,
  selectedDate = new Date(),
  initialStartTime,
  initialEndTime,
  editItem,
  projects,
  onSaved,
  onMovedToBacklog,
}: EventTaskModalProps) {
  const router = useRouter();
  const [tab, setTab] = useState<"event" | "task">("event");

  // Common fields
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [projectId, setProjectId] = useState<string>("none");
  const [color, setColor] = useState("#3b82f6");

  // Unified Date & Time fields (local timezone)
  const [scheduleDate, setScheduleDate] = useState("");
  const [endDate, setEndDate] = useState("");
  const [startTimeClock, setStartTimeClock] = useState("09:00");
  const [endTimeClock, setEndTimeClock] = useState("10:00");
  const [isAllDay, setIsAllDay] = useState(false);
  const [location, setLocation] = useState("");

  // Task specific fields
  const [priority, setPriority] = useState<TaskPriority>("medium");
  const [estimatedMinutes, setEstimatedMinutes] = useState("30");
  const [isRecurring, setIsRecurring] = useState(false);
  const [recurrenceRule, setRecurrenceRule] = useState<RecurrenceRule>("daily");
  const [repeatCount, setRepeatCount] = useState("5");

  const [isSubmitting, setIsSubmitting] = useState(false);

  // Initialize or reset form state
  useEffect(() => {
    if (editItem) {
      setTitle(editItem.title);
      setDescription(editItem.description || "");
      setProjectId(editItem.projectId || "none");
      setColor(editItem.color || "#3b82f6");

      const startObj =
        typeof editItem.start === "string" ? parseISO(editItem.start) : editItem.start;
      const endObj =
        typeof editItem.end === "string" ? parseISO(editItem.end) : editItem.end;

      const validStart = !isNaN(startObj.getTime()) ? startObj : new Date();
      const validEnd =
        !isNaN(endObj.getTime()) && endObj > validStart
          ? endObj
          : addMinutes(validStart, editItem.rawTask?.estimated_minutes || 60);

      const dateStr = format(validStart, "yyyy-MM-dd");
      const endDateStr = format(validEnd, "yyyy-MM-dd");
      const sClock = format(validStart, "HH:mm");
      const eClock = format(validEnd, "HH:mm");
      const diffMins = Math.max(5, differenceInMinutes(validEnd, validStart) || 30);

      setScheduleDate(dateStr);
      setEndDate(endDateStr);
      setStartTimeClock(sClock);
      setEndTimeClock(eClock);
      setEstimatedMinutes(String(diffMins));

      if (editItem.type === "event" || editItem.rawEvent) {
        setTab("event");
        setIsAllDay(Boolean(editItem.isAllDay));
        setLocation(editItem.rawEvent?.location || "");
      } else {
        setTab("task");
        setIsAllDay(false);
        setLocation("");
        setPriority(editItem.priority || "medium");
        setIsRecurring(editItem.rawTask?.is_recurring || false);
        setRecurrenceRule(editItem.rawTask?.recurrence_rule || "daily");
      }
    } else {
      // New item creation defaults
      setTitle("");
      setDescription("");
      setProjectId("none");
      setColor("#3b82f6");

      const base = selectedDate;
      const defaultStartObj = initialStartTime
        ? new Date(initialStartTime)
        : new Date(format(base, "yyyy-MM-dd'T'09:00"));
      const validStart = !isNaN(defaultStartObj.getTime()) ? defaultStartObj : base;
      const rawEndObj = initialEndTime
        ? new Date(initialEndTime)
        : addHours(validStart, 1);
      const validEndObj = !isNaN(rawEndObj.getTime())
        ? rawEndObj
        : addHours(validStart, 1);
      const defaultDuration = Math.max(
        5,
        differenceInMinutes(validEndObj, validStart) || 60
      );

      setScheduleDate(format(validStart, "yyyy-MM-dd"));
      setEndDate(format(validEndObj, "yyyy-MM-dd"));
      setStartTimeClock(format(validStart, "HH:mm"));
      setEndTimeClock(format(validEndObj, "HH:mm"));
      setIsAllDay(false);
      setLocation("");

      setPriority("medium");
      setEstimatedMinutes(String(defaultDuration));
      setIsRecurring(false);
      setRecurrenceRule("daily");
      setRepeatCount("5");
    }
  }, [editItem, isOpen, selectedDate, initialStartTime, initialEndTime]);

  const handleScheduleDateChange = (newStartDateStr: string) => {
    let daySpan = 0;
    if (scheduleDate && endDate) {
      const s = parseISO(scheduleDate);
      const e = parseISO(endDate);
      if (!isNaN(s.getTime()) && !isNaN(e.getTime())) {
        daySpan = Math.max(0, differenceInCalendarDays(e, s));
      }
    }
    setScheduleDate(newStartDateStr);
    if (newStartDateStr) {
      const nextStart = parseISO(newStartDateStr);
      if (!isNaN(nextStart.getTime())) {
        setEndDate(format(addDays(nextStart, daySpan), "yyyy-MM-dd"));
      }
    }
  };

  const handleStartClockChange = (newStartClock: string) => {
    setStartTimeClock(newStartClock);
    const dur = parseInt(estimatedMinutes, 10) || 60;
    const next = computeEndDateAndClock(scheduleDate, newStartClock, dur);
    setEndDate(next.endDateStr);
    setEndTimeClock(next.endClockStr);
  };

  const handleEndClockChange = (newEndClock: string) => {
    setEndTimeClock(newEndClock);
    const effEndDate = (tab === "event" ? endDate : scheduleDate) || scheduleDate;
    if (scheduleDate && effEndDate && startTimeClock && newEndClock) {
      const s = new Date(`${scheduleDate}T${startTimeClock}:00`);
      const e = new Date(`${effEndDate}T${newEndClock}:00`);
      const diff = differenceInMinutes(e, s);
      if (diff > 0) {
        setEstimatedMinutes(String(diff));
      }
    }
  };

  const handleEndDateChange = (newEndDateStr: string) => {
    setEndDate(newEndDateStr);
    if (scheduleDate && newEndDateStr && startTimeClock && endTimeClock) {
      const s = new Date(`${scheduleDate}T${startTimeClock}:00`);
      const e = new Date(`${newEndDateStr}T${endTimeClock}:00`);
      const diff = differenceInMinutes(e, s);
      if (diff > 0) {
        setEstimatedMinutes(String(diff));
      }
    }
  };

  const handleSelectDuration = (mins: number) => {
    setEstimatedMinutes(String(mins));
    const next = computeEndDateAndClock(scheduleDate, startTimeClock, mins);
    setEndDate(next.endDateStr);
    setEndTimeClock(next.endClockStr);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim() || isSubmitting) return;

    try {
      setIsSubmitting(true);
      const targetProjectId = projectId === "none" ? null : projectId;
      const durationMins = Math.max(5, parseInt(estimatedMinutes, 10) || 30);

      const hasDate = Boolean(scheduleDate);
      const computedStart = hasDate
        ? new Date(`${scheduleDate}T${startTimeClock || "09:00"}:00`)
        : new Date();
      const targetEndDate = tab === "event" ? (endDate || scheduleDate) : scheduleDate;
      let computedEnd = hasDate
        ? new Date(`${targetEndDate}T${endTimeClock || "10:00"}:00`)
        : addMinutes(computedStart, durationMins);
      if (isNaN(computedEnd.getTime()) || computedEnd <= computedStart) {
        computedEnd = addMinutes(computedStart, durationMins);
        if (computedEnd <= computedStart) {
          computedEnd = addMinutes(computedStart, 1);
        }
      }

      const startIso = computedStart.toISOString();
      const endIso = computedEnd.toISOString();

      if (isLocalDemoMode()) {
        if (tab === "event") {
          if (editItem?.rawEvent) {
            updateStoredItem<any>(DEMO_STORAGE_KEYS.CALENDAR_EVENTS, editItem.rawEvent.id, {
              title: title.trim(),
              description: description.trim() || null,
              project_id: targetProjectId,
              start_time: startIso,
              end_time: endIso,
              is_all_day: isAllDay,
              color,
              location: location.trim() || null,
              updated_at: new Date().toISOString(),
            });
            // Sync underlying linked task or card if present
            if (editItem.rawEvent.task_id) {
              updateStoredItem<any>(DEMO_STORAGE_KEYS.CALENDAR_TASKS, editItem.rawEvent.task_id, {
                title: title.trim(),
                due_date: startIso,
                estimated_minutes: durationMins,
                color,
                updated_at: new Date().toISOString(),
              });
            }
            if (editItem.rawEvent.card_id) {
              updateStoredItem<any>(DEMO_STORAGE_KEYS.BOARDS_CARDS, editItem.rawEvent.card_id, {
                title: title.trim(),
                due_date: startIso,
                estimated_seconds: durationMins * 60,
                color,
                updated_at: new Date().toISOString(),
              });
            }
            toast.success("Đã lưu thay đổi khung giờ lịch!");
          } else {
            const occCount = isRecurring ? Math.max(2, Math.min(30, parseInt(repeatCount, 10) || 5)) : 1;
            const seriesStarts = isRecurring
              ? generateRecurringSeriesStarts(computedStart, recurrenceRule, occCount)
              : [computedStart];
            const spanMs = Math.max(60000, computedEnd.getTime() - computedStart.getTime());

            seriesStarts.forEach((occStart, idx) => {
              const occEnd = new Date(occStart.getTime() + spanMs);
              const newEvent = {
                id: `ev-${Date.now()}-${idx}`,
                user_id: "demo-calendar-user",
                project_id: targetProjectId,
                card_id: null,
                task_id: null,
                title: title.trim(),
                description: description.trim() || null,
                start_time: occStart.toISOString(),
                end_time: occEnd.toISOString(),
                is_all_day: isAllDay,
                color,
                location: location.trim() || null,
                google_calendar_event_id: null,
                sync_status: "local",
                created_at: new Date().toISOString(),
                updated_at: new Date().toISOString(),
              };
              appendStoredItem(DEMO_STORAGE_KEYS.CALENDAR_EVENTS, newEvent, false);
            });
            toast.success(
              seriesStarts.length > 1
                ? `Đã tạo chuỗi ${seriesStarts.length} sự kiện lặp lại!`
                : "Đã tạo sự kiện lịch mới!"
            );
          }
        } else {
          // Tab Task / Card
          const taskDueIso = hasDate ? startIso : null;
          if (editItem?.rawTask) {
            updateStoredItem<any>(DEMO_STORAGE_KEYS.CALENDAR_TASKS, editItem.rawTask.id, {
              title: title.trim(),
              description: description.trim() || null,
              project_id: targetProjectId,
              priority,
              due_date: taskDueIso,
              estimated_minutes: durationMins,
              color,
              is_recurring: isRecurring,
              recurrence_rule: isRecurring ? recurrenceRule : null,
              updated_at: new Date().toISOString(),
            });
            // Also update any linked time-block event
            const allEvents = getStoredItem<any[]>(DEMO_STORAGE_KEYS.CALENDAR_EVENTS, []);
            const linkedEv = allEvents.find((ev) => ev.task_id === editItem.rawTask!.id);
            if (linkedEv && taskDueIso) {
              updateStoredItem<any>(DEMO_STORAGE_KEYS.CALENDAR_EVENTS, linkedEv.id, {
                title: title.trim(),
                start_time: startIso,
                end_time: endIso,
                color,
                updated_at: new Date().toISOString(),
              });
            }
            toast.success("Đã lưu thay đổi công việc!");
          } else if (editItem?.rawCard) {
            updateStoredItem<any>(DEMO_STORAGE_KEYS.BOARDS_CARDS, editItem.rawCard.id, {
              title: title.trim(),
              description: description.trim() || "",
              priority,
              due_date: taskDueIso,
              estimated_seconds: durationMins * 60,
              color,
              updated_at: new Date().toISOString(),
            });
            const allEvents = getStoredItem<any[]>(DEMO_STORAGE_KEYS.CALENDAR_EVENTS, []);
            const linkedEv = allEvents.find((ev) => ev.card_id === editItem.rawCard!.id);
            if (linkedEv && taskDueIso) {
              updateStoredItem<any>(DEMO_STORAGE_KEYS.CALENDAR_EVENTS, linkedEv.id, {
                title: title.trim(),
                start_time: startIso,
                end_time: endIso,
                color,
                updated_at: new Date().toISOString(),
              });
            }
            toast.success("Đã lưu thay đổi thẻ dự án!");
          } else {
            const newTask = {
              id: `task-${Date.now()}`,
              user_id: "demo-calendar-user",
              project_id: targetProjectId,
              title: title.trim(),
              description: description.trim() || "",
              status: "todo",
              priority,
              due_date: taskDueIso,
              reminder_at: null,
              estimated_minutes: durationMins,
              color,
              is_recurring: isRecurring,
              recurrence_rule: isRecurring ? recurrenceRule : null,
              google_calendar_event_id: null,
              completed_at: null,
              created_at: new Date().toISOString(),
              updated_at: new Date().toISOString(),
            };
            appendStoredItem(DEMO_STORAGE_KEYS.CALENDAR_TASKS, newTask, false);
            toast.success(
              taskDueIso
                ? "Đã tạo và xếp lịch công việc mới!"
                : "Đã thêm công việc vào Chờ xếp lịch!"
            );
          }
        }
        setIsSubmitting(false);
        onSaved();
        onClose();
        return;
      }

      if (tab === "event") {
        if (editItem?.rawEvent) {
          const res = await updateCalendarEventAction(editItem.rawEvent.id, {
            title: title.trim(),
            description: description.trim(),
            project_id: targetProjectId,
            start_time: startIso,
            end_time: endIso,
            is_all_day: isAllDay,
            color,
            location: location.trim() || null,
          });
          if (!res.success) {
            toast.error(res.error || "Không thể cập nhật sự kiện.");
            return;
          }
          if (editItem.rawEvent.task_id) {
            await updatePersonalTaskAction(editItem.rawEvent.task_id, {
              title: title.trim(),
              due_date: startIso,
              estimated_minutes: durationMins,
            });
          }
          if (editItem.rawEvent.card_id) {
            await updateCardDetailsAction(editItem.rawEvent.card_id, {
              title: title.trim(),
              due_date: startIso,
              estimated_seconds: durationMins * 60,
            });
          }
          toast.success("Đã lưu thay đổi sự kiện lịch!");
        } else {
          const occCount = isRecurring ? Math.max(2, Math.min(30, parseInt(repeatCount, 10) || 5)) : 1;
          const seriesStarts = isRecurring
            ? generateRecurringSeriesStarts(computedStart, recurrenceRule, occCount)
            : [computedStart];
          const spanMs = Math.max(60000, computedEnd.getTime() - computedStart.getTime());

          let createdCount = 0;
          let lastError: string | undefined;
          for (const occStart of seriesStarts) {
            const occEnd = new Date(occStart.getTime() + spanMs);
            const res = await createCalendarEventAction({
              title: title.trim(),
              description: description.trim(),
              project_id: targetProjectId,
              start_time: occStart.toISOString(),
              end_time: occEnd.toISOString(),
              is_all_day: isAllDay,
              color,
              location: location.trim() || null,
            });
            if (res.success) {
              createdCount++;
            } else {
              lastError = res.error;
            }
          }
          if (createdCount === 0) {
            toast.error(lastError || "Không thể tạo sự kiện.");
            return;
          }
          toast.success(
            seriesStarts.length > 1
              ? `Đã tạo chuỗi ${createdCount}/${seriesStarts.length} sự kiện lặp lại!`
              : "Đã tạo sự kiện lịch mới!"
          );
        }
      } else {
        // Tab Task / Card
        const taskDueIso = hasDate ? startIso : null;
        if (editItem?.rawTask) {
          const res = await updatePersonalTaskAction(editItem.rawTask.id, {
            title: title.trim(),
            description: description.trim(),
            project_id: targetProjectId,
            priority,
            due_date: taskDueIso,
            estimated_minutes: durationMins,
            is_recurring: isRecurring,
            recurrence_rule: isRecurring ? recurrenceRule : null,
          });
          if (!res.success) {
            toast.error(res.error || "Không thể cập nhật công việc.");
            return;
          }
          toast.success("Đã lưu thay đổi công việc!");
        } else if (editItem?.rawCard) {
          const res = await updateCardDetailsAction(editItem.rawCard.id, {
            title: title.trim(),
            description: description.trim(),
            priority,
            due_date: taskDueIso,
            estimated_seconds: durationMins * 60,
          });
          if (!res.success) {
            toast.error(res.error || "Không thể cập nhật thẻ dự án.");
            return;
          }
          toast.success("Đã lưu thay đổi thẻ dự án!");
        } else {
          const res = await createPersonalTaskAction({
            title: title.trim(),
            description: description.trim(),
            project_id: targetProjectId,
            status: "todo",
            priority,
            due_date: taskDueIso,
            estimated_minutes: durationMins,
            is_recurring: isRecurring,
            recurrence_rule: isRecurring ? recurrenceRule : null,
          });
          if (!res.success) {
            toast.error(res.error || "Không thể tạo công việc.");
            return;
          }
          toast.success("Đã tạo công việc cá nhân mới!");
        }
      }

      onSaved();
      onClose();
    } catch {
      toast.error("Đã xảy ra lỗi khi lưu.");
    } finally {
      setIsSubmitting(false);
    }
  };

  // 1. Permanent Delete: deletes BOTH the calendar event AND any linked task/card so it never jumps back to backlog
  const handleDelete = async () => {
    if (!editItem) return;

    if (isLocalDemoMode()) {
      if (editItem.rawEvent) {
        deleteStoredItem(DEMO_STORAGE_KEYS.CALENDAR_EVENTS, editItem.rawEvent.id);
        // Also permanently delete any linked task or card so it never reappears in "Chờ xếp lịch"
        if (editItem.rawEvent.task_id) {
          deleteStoredItem(DEMO_STORAGE_KEYS.CALENDAR_TASKS, editItem.rawEvent.task_id);
        }
        if (editItem.rawEvent.card_id) {
          deleteStoredItem(DEMO_STORAGE_KEYS.BOARDS_CARDS, editItem.rawEvent.card_id);
        }
      } else if (editItem.rawTask) {
        deleteStoredItem(DEMO_STORAGE_KEYS.CALENDAR_TASKS, editItem.rawTask.id);
        const allEvents = getStoredItem<any[]>(DEMO_STORAGE_KEYS.CALENDAR_EVENTS, []);
        if (allEvents.some((ev) => ev.task_id === editItem.rawTask!.id)) {
          setStoredItem(
            DEMO_STORAGE_KEYS.CALENDAR_EVENTS,
            allEvents.filter((ev) => ev.task_id !== editItem.rawTask!.id),
            true
          );
        }
      } else if (editItem.rawCard) {
        deleteStoredItem(DEMO_STORAGE_KEYS.BOARDS_CARDS, editItem.rawCard.id);
        const allEvents = getStoredItem<any[]>(DEMO_STORAGE_KEYS.CALENDAR_EVENTS, []);
        if (allEvents.some((ev) => ev.card_id === editItem.rawCard!.id)) {
          setStoredItem(
            DEMO_STORAGE_KEYS.CALENDAR_EVENTS,
            allEvents.filter((ev) => ev.card_id !== editItem.rawCard!.id),
            true
          );
        }
      }
      toast.success("Đã xóa vĩnh viễn công việc / sự kiện!");
      onSaved();
      onClose();
      return;
    }

    try {
      if (editItem.rawEvent) {
        const evRes = await deleteCalendarEventAction(editItem.rawEvent.id);
        if (!evRes.success) {
          toast.error(evRes.error || "Không thể xóa sự kiện.");
          return;
        }
        if (editItem.rawEvent.task_id) {
          await deletePersonalTaskAction(editItem.rawEvent.task_id);
        }
        if (editItem.rawEvent.card_id) {
          await deleteCardAction(editItem.rawEvent.card_id);
        }
      } else if (editItem.rawTask) {
        const taskRes = await deletePersonalTaskAction(editItem.rawTask.id);
        if (!taskRes.success) {
          toast.error(taskRes.error || "Không thể xóa công việc.");
          return;
        }
        await deleteLinkedEventsAction("task", editItem.rawTask.id);
      } else if (editItem.rawCard) {
        const cardRes = await deleteCardAction(editItem.rawCard.id);
        if (!cardRes.success) {
          toast.error(cardRes.error || "Không thể xóa thẻ dự án.");
          return;
        }
        await deleteLinkedEventsAction("card", editItem.rawCard.id);
      }
      toast.success("Đã xóa vĩnh viễn công việc / sự kiện!");
      onSaved();
      onClose();
    } catch {
      toast.error("Lỗi khi xoá đối tượng.");
    }
  };

  // 2. Move Back to Backlog ("Đưa về Chờ xếp lịch"): unschedules the item and removes the calendar time-block
  const handleMoveToBacklog = async () => {
    if (!editItem) return;

    if (isLocalDemoMode()) {
      if (editItem.rawEvent) {
        deleteStoredItem(DEMO_STORAGE_KEYS.CALENDAR_EVENTS, editItem.rawEvent.id);
        if (editItem.rawEvent.card_id) {
          updateStoredItem<any>(DEMO_STORAGE_KEYS.BOARDS_CARDS, editItem.rawEvent.card_id, {
            due_date: null,
          });
        } else if (editItem.rawEvent.task_id) {
          updateStoredItem<any>(DEMO_STORAGE_KEYS.CALENDAR_TASKS, editItem.rawEvent.task_id, {
            due_date: null,
            status: "todo",
          });
        } else {
          // Standalone event -> convert to unscheduled personal task in backlog
          const nowIso = new Date().toISOString();
          appendStoredItem(
            DEMO_STORAGE_KEYS.CALENDAR_TASKS,
            {
              id: `task-${Date.now()}`,
              user_id: editItem.rawEvent.user_id || "demo-calendar-user",
              project_id: editItem.rawEvent.project_id || null,
              title: editItem.title,
              description: editItem.description || "",
              status: "todo",
              priority: "medium",
              due_date: null,
              reminder_at: null,
              estimated_minutes: Math.max(5, parseInt(estimatedMinutes, 10) || 30),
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
      } else if (editItem.rawTask) {
        updateStoredItem<any>(DEMO_STORAGE_KEYS.CALENDAR_TASKS, editItem.rawTask.id, {
          due_date: null,
          status: "todo",
        });
        const allEvents = getStoredItem<any[]>(DEMO_STORAGE_KEYS.CALENDAR_EVENTS, []);
        if (allEvents.some((ev) => ev.task_id === editItem.rawTask!.id)) {
          setStoredItem(
            DEMO_STORAGE_KEYS.CALENDAR_EVENTS,
            allEvents.filter((ev) => ev.task_id !== editItem.rawTask!.id),
            true
          );
        }
      } else if (editItem.rawCard) {
        updateStoredItem<any>(DEMO_STORAGE_KEYS.BOARDS_CARDS, editItem.rawCard.id, {
          due_date: null,
        });
        const allEvents = getStoredItem<any[]>(DEMO_STORAGE_KEYS.CALENDAR_EVENTS, []);
        if (allEvents.some((ev) => ev.card_id === editItem.rawCard!.id)) {
          setStoredItem(
            DEMO_STORAGE_KEYS.CALENDAR_EVENTS,
            allEvents.filter((ev) => ev.card_id !== editItem.rawCard!.id),
            true
          );
        }
      }
      toast.success(`Đã đưa "${editItem.title}" về danh sách Chờ xếp lịch!`);
      onMovedToBacklog?.();
      onSaved();
      onClose();
      return;
    }

    try {
      const durationMins = Math.max(5, parseInt(estimatedMinutes, 10) || 30);
      if (editItem.rawEvent) {
        if (editItem.rawEvent.card_id) {
          const cardRes = await updateCardDetailsAction(editItem.rawEvent.card_id, {
            due_date: null,
          });
          if (!cardRes.success) {
            toast.error(cardRes.error || "Không thể gỡ hạn thẻ dự án.");
            return;
          }
          await deleteCalendarEventAction(editItem.rawEvent.id);
        } else if (editItem.rawEvent.task_id) {
          const taskRes = await updatePersonalTaskAction(editItem.rawEvent.task_id, {
            due_date: null,
            status: "todo",
          });
          if (!taskRes.success) {
            toast.error(taskRes.error || "Không thể gỡ hạn công việc.");
            return;
          }
          await deleteCalendarEventAction(editItem.rawEvent.id);
        } else {
          // Convert standalone event into an unscheduled backlog task first, then delete the event
          const createdRes = await createPersonalTaskAction({
            title: editItem.title,
            description: editItem.description || "",
            project_id: editItem.rawEvent.project_id || null,
            status: "todo",
            priority: "medium",
            due_date: null,
            estimated_minutes: durationMins,
            is_recurring: false,
            recurrence_rule: null,
          });
          if (!createdRes.success) {
            toast.error(createdRes.error || "Không thể chuyển sự kiện về hàng đợi.");
            return;
          }
          await deleteCalendarEventAction(editItem.rawEvent.id);
        }
      } else if (editItem.rawTask) {
        const taskRes = await updatePersonalTaskAction(editItem.rawTask.id, {
          due_date: null,
          status: "todo",
        });
        if (!taskRes.success) {
          toast.error(taskRes.error || "Không thể đưa công việc về hàng đợi.");
          return;
        }
        await deleteLinkedEventsAction("task", editItem.rawTask.id);
      } else if (editItem.rawCard) {
        const cardRes = await updateCardDetailsAction(editItem.rawCard.id, {
          due_date: null,
        });
        if (!cardRes.success) {
          toast.error(cardRes.error || "Không thể đưa thẻ dự án về hàng đợi.");
          return;
        }
        await deleteLinkedEventsAction("card", editItem.rawCard.id);
      }
      toast.success(`Đã đưa "${editItem.title}" về danh sách Chờ xếp lịch!`);
      onMovedToBacklog?.();
      onSaved();
      onClose();
    } catch {
      toast.error("Không thể đưa công việc về hàng đợi.");
    }
  };

  return (
    <Dialog open={isOpen} onOpenChange={onClose}>
      <DialogContent className="sm:max-w-lg max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="text-base font-bold">
            {editItem ? "Chỉnh sửa Lịch / Công việc" : "Thêm Sự kiện hoặc Công việc mới"}
          </DialogTitle>
          <DialogDescription className="sr-only">
            Biểu mẫu tạo hoặc chỉnh sửa sự kiện lịch và nhiệm vụ cá nhân.
          </DialogDescription>
        </DialogHeader>

        {/* Tab Switcher (Sự kiện lịch vs Công việc) */}
        {!editItem && (
          <div className="flex rounded-lg border bg-muted/40 p-1 text-xs mt-1">
            <button
              type="button"
              onClick={() => setTab("event")}
              className={cn(
                "flex-1 py-1.5 rounded-md font-semibold transition-colors flex items-center justify-center gap-1.5",
                tab === "event"
                  ? "bg-background text-foreground shadow-xs"
                  : "text-muted-foreground hover:text-foreground"
              )}
            >
              <CalendarIcon className="h-3.5 w-3.5 text-blue-500" />
              <span>Sự kiện lịch</span>
            </button>
            <button
              type="button"
              onClick={() => setTab("task")}
              className={cn(
                "flex-1 py-1.5 rounded-md font-semibold transition-colors flex items-center justify-center gap-1.5",
                tab === "task"
                  ? "bg-background text-foreground shadow-xs"
                  : "text-muted-foreground hover:text-foreground"
              )}
            >
              <CheckCircle2 className="h-3.5 w-3.5 text-emerald-500" />
              <span>Nhiệm vụ cá nhân</span>
            </button>
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4 pt-2">
          {/* Title */}
          <div className="space-y-1.5">
            <label className="text-xs font-semibold text-muted-foreground">
              Tiêu đề <span className="text-destructive">*</span>
            </label>
            <Input
              placeholder={tab === "event" ? "VD: Họp định kỳ với ban điều hành..." : "VD: Viết báo cáo tài chính..."}
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              required
              className="text-sm"
            />
          </div>

          {/* Project Layer Assignment */}
          <div className="space-y-1.5">
            <label className="text-xs font-semibold text-muted-foreground">
              Lớp Lịch / Dự án 4gaBoards
            </label>
            <Select value={projectId} onValueChange={setProjectId}>
              <SelectTrigger className="h-9 text-xs">
                <SelectValue placeholder="Chọn Lớp hiển thị" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="none">
                  <span className="flex items-center gap-2">
                    <span className="h-2 w-2 rounded-full bg-blue-500" />
                    Lịch Cá Nhân (Mặc định)
                  </span>
                </SelectItem>
                {projects.map((p) => (
                  <SelectItem key={p.id} value={p.id}>
                    <span className="flex items-center gap-2">
                      <span
                        className="h-2 w-2 rounded-full"
                        style={{ backgroundColor: p.color }}
                      />
                      Dự án: {p.name}
                    </span>
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          {/* 8-Color Palette Picker */}
          <div className="space-y-1.5">
            <label className="text-xs font-semibold text-muted-foreground flex items-center gap-1.5">
              <Tag className="h-3 w-3 text-primary" />
              <span>Màu sắc thẻ lịch</span>
            </label>
            <div className="flex flex-wrap items-center gap-2 pt-0.5">
              {CALENDAR_COLOR_PALETTE.map((c) => {
                const isSelected = color?.toLowerCase() === c.hex.toLowerCase();
                return (
                  <button
                    key={c.key}
                    type="button"
                    onClick={() => setColor(c.hex)}
                    title={c.label}
                    aria-label={`Chọn màu ${c.label}`}
                    aria-pressed={isSelected}
                    className={cn(
                      "h-6 w-6 rounded-full border-2 transition-all flex items-center justify-center",
                      isSelected
                        ? "scale-110 ring-2 ring-offset-2 ring-primary border-white shadow-sm"
                        : "border-transparent opacity-80 hover:opacity-100 hover:scale-105"
                    )}
                    style={{ backgroundColor: c.hex }}
                  />
                );
              })}
            </div>
          </div>

          {/* UNIFIED DATE, START TIME, END TIME & DURATION CONTROLS */}
          <div className="space-y-3 rounded-lg border bg-muted/20 p-3">
            <div
              className={cn(
                "grid grid-cols-1 gap-2.5",
                tab === "event" && !isAllDay
                  ? "sm:grid-cols-2"
                  : tab === "event"
                    ? "sm:grid-cols-2"
                    : "sm:grid-cols-3"
              )}
            >
              <div className="space-y-1">
                <label className="text-xs font-semibold text-muted-foreground flex items-center gap-1">
                  <CalendarIcon className="h-3 w-3 text-primary" />
                  <span>{tab === "event" ? "Ngày bắt đầu" : "Ngày thực hiện"}</span>
                </label>
                <Input
                  type="date"
                  value={scheduleDate}
                  onChange={(e) => handleScheduleDateChange(e.target.value)}
                  required={tab === "event" || Boolean(editItem)}
                  className="h-8 text-xs bg-background"
                />
              </div>

              {tab === "event" && (
                <div className="space-y-1">
                  <label className="text-xs font-semibold text-muted-foreground flex items-center gap-1">
                    <CalendarIcon className="h-3 w-3 text-emerald-500" />
                    <span>Ngày kết thúc</span>
                  </label>
                  <Input
                    type="date"
                    value={endDate || scheduleDate}
                    min={scheduleDate || undefined}
                    onChange={(e) => handleEndDateChange(e.target.value)}
                    required
                    className="h-8 text-xs bg-background"
                  />
                </div>
              )}

              {!isAllDay && (
                <>
                  <div className="space-y-1">
                    <label className="text-xs font-semibold text-muted-foreground flex items-center gap-1">
                      <Clock className="h-3 w-3 text-primary" />
                      <span>Giờ bắt đầu</span>
                    </label>
                    <Input
                      type="time"
                      value={startTimeClock}
                      onChange={(e) => handleStartClockChange(e.target.value)}
                      required={tab === "event" || Boolean(editItem)}
                      className="h-8 text-xs bg-background"
                    />
                  </div>

                  <div className="space-y-1">
                    <label className="text-xs font-semibold text-muted-foreground flex items-center gap-1">
                      <Clock className="h-3 w-3 text-emerald-500" />
                      <span>Giờ kết thúc</span>
                    </label>
                    <Input
                      type="time"
                      value={endTimeClock}
                      onChange={(e) => handleEndClockChange(e.target.value)}
                      required={tab === "event" || Boolean(editItem)}
                      className="h-8 text-xs bg-background"
                    />
                  </div>
                </>
              )}
            </div>

            {!isAllDay && (
              <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-border/50">
                <div className="flex flex-wrap items-center gap-1">
                  <span className="text-[10px] font-semibold text-muted-foreground mr-1">
                    Giờ nhanh:
                  </span>
                  {START_TIME_PRESETS.map((preset) => (
                    <button
                      key={preset}
                      type="button"
                      onClick={() => handleStartClockChange(preset)}
                      className={cn(
                        "px-1.5 py-0.5 rounded text-[10px] font-medium border transition-colors",
                        startTimeClock === preset
                          ? "bg-primary text-primary-foreground border-primary"
                          : "bg-background hover:bg-muted text-muted-foreground"
                      )}
                    >
                      {preset}
                    </button>
                  ))}
                </div>

                <div className="flex flex-wrap items-center gap-1">
                  <span className="text-[10px] font-semibold text-muted-foreground mr-1">
                    Thời lượng:
                  </span>
                  {DURATION_PRESETS.map((d) => (
                    <button
                      key={d.minutes}
                      type="button"
                      onClick={() => handleSelectDuration(d.minutes)}
                      className={cn(
                        "px-1.5 py-0.5 rounded text-[10px] font-medium border transition-colors",
                        parseInt(estimatedMinutes, 10) === d.minutes
                          ? "bg-emerald-600 text-white border-emerald-600"
                          : "bg-background hover:bg-muted text-muted-foreground"
                      )}
                    >
                      {d.label}
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>

          {/* TAB 1: CALENDAR EVENT EXTRA FIELDS */}
          {tab === "event" && (
            <div className="space-y-3 pt-1">
              <div className="flex items-center space-x-2">
                <Switch
                  id="all-day-switch"
                  checked={isAllDay}
                  onCheckedChange={setIsAllDay}
                />
                <Label htmlFor="all-day-switch" className="text-xs font-medium cursor-pointer">
                  Sự kiện cả ngày
                </Label>
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-muted-foreground flex items-center gap-1">
                  <MapPin className="h-3 w-3" />
                  <span>Địa điểm / Liên kết Meet</span>
                </label>
                <Input
                  placeholder="VD: Phòng họp A2 hoặc https://meet.google.com/..."
                  value={location}
                  onChange={(e) => setLocation(e.target.value)}
                  className="h-9 text-xs"
                />
              </div>
            </div>
          )}

          {/* TAB 2: PERSONAL TASK EXTRA FIELDS */}
          {tab === "task" && (
            <div className="space-y-3 pt-1">
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <label className="text-xs font-semibold text-muted-foreground">
                    Mức độ ưu tiên
                  </label>
                  <Select value={priority} onValueChange={(v) => setPriority(v as TaskPriority)}>
                    <SelectTrigger className="h-9 text-xs">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="urgent">Khẩn cấp</SelectItem>
                      <SelectItem value="high">Ưu tiên cao</SelectItem>
                      <SelectItem value="medium">Bình thường</SelectItem>
                      <SelectItem value="low">Thấp</SelectItem>
                    </SelectContent>
                  </Select>
                </div>

                <div className="space-y-1.5">
                  <label className="text-xs font-semibold text-muted-foreground">
                    Thời lượng dự kiến (phút)
                  </label>
                  <Input
                    type="number"
                    min="5"
                    step="5"
                    value={estimatedMinutes}
                    onChange={(e) => {
                      setEstimatedMinutes(e.target.value);
                      const mins = parseInt(e.target.value, 10);
                      if (!isNaN(mins) && mins > 0) {
                        const next = computeEndDateAndClock(scheduleDate, startTimeClock, mins);
                        setEndDate(next.endDateStr);
                        setEndTimeClock(next.endClockStr);
                      }
                    }}
                    className="h-9 text-xs"
                  />
                </div>
              </div>

              {/* Recurring Task & Series Event Controls */}
              <div className="p-3 rounded-lg border bg-muted/20 space-y-2.5">
                <div className="flex items-center justify-between">
                  <div className="flex items-center space-x-2">
                    <Switch
                      id="recurring-switch"
                      checked={isRecurring}
                      onCheckedChange={setIsRecurring}
                    />
                    <Label htmlFor="recurring-switch" className="text-xs font-medium cursor-pointer">
                      Lặp lại tự động (Recurring)
                    </Label>
                  </div>
                  {isRecurring && <RotateCw className="h-3.5 w-3.5 text-primary animate-spin" />}
                </div>

                {isRecurring && (
                  <div className="space-y-1.5 pt-1">
                    <label className="text-[11px] font-semibold text-muted-foreground">
                      Chu kỳ lặp lại:
                    </label>
                    <Select
                      value={recurrenceRule}
                      onValueChange={(v) => setRecurrenceRule(v as RecurrenceRule)}
                    >
                      <SelectTrigger className="h-8 text-xs bg-background">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="daily">Hàng ngày (Mỗi ngày)</SelectItem>
                        <SelectItem value="weekdays">Các ngày trong tuần (Thứ 2 - Thứ 6)</SelectItem>
                        <SelectItem value="weekly">Hàng tuần</SelectItem>
                        <SelectItem value="monthly">Hàng tháng</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* Recurring Series Option when creating new Event */}
          {tab === "event" && !editItem && (
            <div className="p-3 rounded-lg border bg-muted/20 space-y-2.5">
              <div className="flex items-center justify-between">
                <div className="flex items-center space-x-2">
                  <Switch
                    id="event-recurring-switch"
                    checked={isRecurring}
                    onCheckedChange={setIsRecurring}
                  />
                  <Label htmlFor="event-recurring-switch" className="text-xs font-medium cursor-pointer">
                    Tạo chuỗi sự kiện lặp lại
                  </Label>
                </div>
                {isRecurring && <RotateCw className="h-3.5 w-3.5 text-primary" />}
              </div>

              {isRecurring && (
                <div className="grid grid-cols-2 gap-2 pt-1">
                  <div className="space-y-1">
                    <label className="text-[11px] font-semibold text-muted-foreground">
                      Chu kỳ lặp:
                    </label>
                    <Select
                      value={recurrenceRule}
                      onValueChange={(v) => setRecurrenceRule(v as RecurrenceRule)}
                    >
                      <SelectTrigger className="h-8 text-xs bg-background">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="daily">Hàng ngày</SelectItem>
                        <SelectItem value="weekdays">Thứ 2 - Thứ 6</SelectItem>
                        <SelectItem value="weekly">Hàng tuần</SelectItem>
                        <SelectItem value="monthly">Hàng tháng</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                  <div className="space-y-1">
                    <label className="text-[11px] font-semibold text-muted-foreground">
                      Số lần tạo:
                    </label>
                    <Select value={repeatCount} onValueChange={setRepeatCount}>
                      <SelectTrigger className="h-8 text-xs bg-background">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="3">3 lần</SelectItem>
                        <SelectItem value="5">5 lần</SelectItem>
                        <SelectItem value="7">7 lần</SelectItem>
                        <SelectItem value="10">10 lần</SelectItem>
                        <SelectItem value="14">14 lần</SelectItem>
                        <SelectItem value="30">30 lần</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Description */}
          <div className="space-y-1.5">
            <label className="text-xs font-semibold text-muted-foreground">Ghi chú chi tiết</label>
            <Textarea
              placeholder="Thêm ghi chú, mục tiêu, hoặc liên kết tài liệu..."
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              className="text-xs min-h-[60px]"
            />
          </div>

          <DialogFooter className="flex flex-wrap items-center justify-between gap-2 pt-2">
            {editItem && (
              <div className="flex flex-wrap items-center gap-1.5 mr-auto">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={handleDelete}
                  className="text-destructive border-destructive/30 hover:bg-destructive/10 text-xs h-8"
                  title="Xóa vĩnh viễn khỏi cả Lịch và danh sách Chờ xếp lịch"
                >
                  <Trash2 className="h-3.5 w-3.5 mr-1" />
                  Xóa vĩnh viễn
                </Button>
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  onClick={handleMoveToBacklog}
                  className="text-xs h-8"
                  title="Gỡ khỏi lưới lịch và đưa về cột Chờ xếp lịch"
                >
                  <Undo2 className="h-3.5 w-3.5 mr-1" />
                  Đưa về Chờ xếp lịch
                </Button>
                {!editItem.id.startsWith("focus-") && (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => {
                      const store = usePomodoroStore.getState();
                      store.hydrate();
                      store.switchMode("pomodoro");
                      store.setLinkedTarget({
                        title: editItem.title,
                        projectId: editItem.projectId || null,
                        cardId: editItem.cardId || null,
                        taskId: editItem.taskId || null,
                      });
                      store.start();
                      onClose();
                      const params = new URLSearchParams();
                      if (editItem.cardId) params.set("cardId", editItem.cardId);
                      if (editItem.taskId) params.set("taskId", editItem.taskId);
                      const query = params.toString();
                      router.push(query ? `/pomodoro?${query}` : "/pomodoro");
                    }}
                    className="text-xs h-8 border-rose-500/30 text-rose-600 dark:text-rose-400 hover:bg-rose-500/10"
                    title="Khởi chạy phiên tập trung Pomodoro cho mục này"
                  >
                    <Flame className="h-3.5 w-3.5 mr-1" />
                    Tập trung
                  </Button>
                )}
              </div>
            )}

            <div className="flex items-center gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={onClose}
                className="text-xs h-8"
              >
                Huỷ
              </Button>
              <Button
                type="submit"
                size="sm"
                disabled={isSubmitting || !title.trim()}
                className="text-xs h-8"
              >
                {isSubmitting ? "Đang lưu..." : editItem ? "Lưu thay đổi" : "Tạo mới"}
              </Button>
            </div>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

