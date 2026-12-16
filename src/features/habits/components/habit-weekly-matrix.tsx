"use client";

import { useState, useMemo, useEffect } from "react";
import { HabitWithLogs, HabitCategory } from "@/types/database.types";
import {
  format,
  subDays,
  addDays,
  isToday,
  isSameDay,
  parseISO,
} from "date-fns";
import { vi } from "date-fns/locale";
import {
  Flame,
  Trophy,
  Check,
  Plus,
  Minus,
  MoreVertical,
  Pencil,
  Trash2,
  Droplets,
  BookOpen,
  Dumbbell,
  Sparkles,
  Brain,
  Wallet,
  CheckCircle2,
  Calendar,
  ChevronLeft,
  ChevronRight,
  Archive,
  ArchiveRestore,
  MessageSquare,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";

interface HabitWeeklyMatrixProps {
  habits: HabitWithLogs[];
  onCheckIn: (
    habitId: string,
    dateStr: string,
    newCount: number,
    note?: string | null
  ) => Promise<void>;
  onCreateHabit?: () => void;
  onEditHabit: (habit: HabitWithLogs) => void;
  onToggleArchive?: (habitId: string, isArchived: boolean) => Promise<void>;
  onDeleteHabit: (habitId: string) => Promise<void>;
}

const CATEGORY_LABELS: Record<HabitCategory, { label: string; color: string }> = {
  health: { label: "Sức khỏe", color: "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400" },
  learning: { label: "Học tập", color: "bg-blue-500/10 text-blue-600 dark:text-blue-400" },
  mindfulness: { label: "Chánh niệm", color: "bg-purple-500/10 text-purple-600 dark:text-purple-400" },
  productivity: { label: "Hiệu suất", color: "bg-amber-500/10 text-amber-600 dark:text-amber-400" },
  finance: { label: "Tài chính", color: "bg-indigo-500/10 text-indigo-600 dark:text-indigo-400" },
};

function renderHabitIcon(iconName: string, className = "h-4 w-4") {
  switch (iconName) {
    case "droplets":
      return <Droplets className={className} />;
    case "book-open":
      return <BookOpen className={className} />;
    case "dumbbell":
      return <Dumbbell className={className} />;
    case "sparkles":
      return <Sparkles className={className} />;
    case "brain":
      return <Brain className={className} />;
    case "wallet":
      return <Wallet className={className} />;
    case "flame":
      return <Flame className={className} />;
    default:
      return <CheckCircle2 className={className} />;
  }
}

export function HabitWeeklyMatrix({
  habits,
  onCheckIn,
  onCreateHabit,
  onEditHabit,
  onToggleArchive,
  onDeleteHabit,
}: HabitWeeklyMatrixProps) {
  const [mounted, setMounted] = useState(false);
  const [referenceDate, setReferenceDate] = useState<Date>(
    () => new Date("2026-11-25T12:00:00.000Z")
  );
  const [weekOffset, setWeekOffset] = useState(0);
  const [showArchived, setShowArchived] = useState(false);
  const [selectedCategory, setSelectedCategory] = useState<string>("all");
  const [updatingId, setUpdatingId] = useState<string | null>(null);
  const [notePopoverHabitId, setNotePopoverHabitId] = useState<string | null>(null);
  const [noteDraft, setNoteDraft] = useState("");

  useEffect(() => {
    setMounted(true);
    setReferenceDate(new Date());
  }, []);

  // Generate 7-day window shifted by weekOffset * 7 days
  const weekDays = useMemo(() => {
    const windowEnd = subDays(referenceDate, weekOffset * 7);
    const days = [];
    for (let i = 6; i >= 0; i--) {
      days.push(subDays(windowEnd, i));
    }
    return days;
  }, [referenceDate, weekOffset]);

  const activeHabits = useMemo(
    () => habits.filter((h) => !h.is_archived),
    [habits]
  );
  const archivedCount = useMemo(
    () => habits.filter((h) => Boolean(h.is_archived)).length,
    [habits]
  );

  const scopedHabits = useMemo(
    () => (showArchived ? habits.filter((h) => Boolean(h.is_archived)) : activeHabits),
    [habits, activeHabits, showArchived]
  );

  const filteredHabits = useMemo(() => {
    if (selectedCategory === "all") return scopedHabits;
    return scopedHabits.filter((h) => h.category === selectedCategory);
  }, [scopedHabits, selectedCategory]);

  const handleCellClick = async (
    habit: HabitWithLogs,
    day: Date,
    currentCount: number
  ) => {
    const dateStr = format(day, "yyyy-MM-dd");
    const target = habit.target_count;
    const actionKey = `${habit.id}-${dateStr}`;
    if (updatingId === actionKey) return;

    setUpdatingId(actionKey);
    try {
      let nextCount = 0;
      if (currentCount >= target) {
        // Already reached target -> toggle to 0
        nextCount = 0;
      } else if (target > 1) {
        // Multi-count habit -> increment by 1
        nextCount = currentCount + 1;
      } else {
        // Binary habit -> mark 1
        nextCount = 1;
      }
      await onCheckIn(habit.id, dateStr, nextCount);
    } finally {
      setUpdatingId(null);
    }
  };

  const handleQuickAddToday = async (habit: HabitWithLogs) => {
    const todayStr = format(new Date(), "yyyy-MM-dd");
    const todayCount = habit.todayCount || 0;
    if (habit.target_count === 1 && todayCount >= 1) return;
    const nextCount = todayCount + 1;
    await onCheckIn(habit.id, todayStr, nextCount);
  };

  const handleQuickReduceToday = async (habit: HabitWithLogs) => {
    const todayStr = format(new Date(), "yyyy-MM-dd");
    const todayCount = habit.todayCount || 0;
    if (todayCount <= 0) return;
    const nextCount = todayCount - 1;
    await onCheckIn(habit.id, todayStr, nextCount);
  };

  return (
    <div className="space-y-4">
      {/* Category Filter Pills & Week Window Controls */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 overflow-x-auto pb-1 text-sm scrollbar-none">
          <Button
            variant={selectedCategory === "all" && !showArchived ? "default" : "outline"}
            size="sm"
            className="rounded-full text-xs h-7 px-3"
            onClick={() => {
              setShowArchived(false);
              setSelectedCategory("all");
            }}
          >
            Tất cả ({activeHabits.length})
          </Button>
          {(Object.keys(CATEGORY_LABELS) as HabitCategory[]).map((cat) => {
            const count = activeHabits.filter((h) => h.category === cat).length;
            return (
              <Button
                key={cat}
                variant={selectedCategory === cat && !showArchived ? "default" : "outline"}
                size="sm"
                className="rounded-full text-xs h-7 px-3 whitespace-nowrap"
                onClick={() => {
                  setShowArchived(false);
                  setSelectedCategory(cat);
                }}
              >
                {CATEGORY_LABELS[cat].label} ({count})
              </Button>
            );
          })}
          {onToggleArchive && (
            <Button
              variant={showArchived ? "secondary" : "outline"}
              size="sm"
              className="rounded-full text-xs h-7 px-3 whitespace-nowrap gap-1"
              onClick={() => setShowArchived((prev) => !prev)}
            >
              <Archive className="h-3 w-3" />
              <span>Đã lưu trữ ({archivedCount})</span>
            </Button>
          )}
        </div>

        <div className="inline-flex items-center gap-1 rounded-lg border bg-card/70 px-1.5 py-0.5 text-xs">
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="h-6 w-6"
            onClick={() => setWeekOffset((w) => w + 1)}
            title="Xem 7 ngày trước"
            aria-label="Tuần trước"
          >
            <ChevronLeft className="h-3.5 w-3.5" />
          </Button>
          <span className="font-medium text-muted-foreground px-1 min-w-[100px] text-center">
            {format(weekDays[0], "dd/MM")} – {format(weekDays[weekDays.length - 1], "dd/MM")}
          </span>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="h-6 w-6"
            onClick={() => setWeekOffset((w) => Math.max(0, w - 1))}
            disabled={weekOffset === 0}
            title="Xem 7 ngày tiếp theo"
            aria-label="Tuần sau"
          >
            <ChevronRight className="h-3.5 w-3.5" />
          </Button>
          {weekOffset > 0 && (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="h-6 px-1.5 text-[11px] text-primary"
              onClick={() => setWeekOffset(0)}
            >
              Hiện tại
            </Button>
          )}
        </div>
      </div>

      {/* Habit Matrix Container */}
      <div className="rounded-xl border bg-card/60 shadow-sm overflow-hidden backdrop-blur-sm">
        {filteredHabits.length === 0 ? (
          <div className="p-12 text-center space-y-3">
            <CheckCircle2 className="mx-auto h-10 w-10 text-muted-foreground/40" />
            <h3 className="font-semibold text-lg">Chưa có thói quen nào trong mục này</h3>
            <p className="text-sm text-muted-foreground max-w-sm mx-auto">
              Hãy tạo thói quen đầu tiên để xây dựng chuỗi streak và duy trì kỷ luật bản thân.
            </p>
            {onCreateHabit && (
              <div className="pt-2">
                <Button
                  type="button"
                  onClick={onCreateHabit}
                  className="bg-blue-600 hover:bg-blue-700 text-white shadow-sm gap-1.5"
                >
                  <Plus className="h-4 w-4" />
                  <span>Tạo Thói Quen Đầu Tiên</span>
                </Button>
              </div>
            )}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse min-w-[700px]">
              <thead>
                <tr className="border-b bg-muted/40 text-xs font-semibold text-muted-foreground">
                  <th className="py-3 px-4 w-[280px]">Thói quen & Mục tiêu</th>
                  <th className="py-3 px-3 text-center w-[120px]">Chuỗi Streak</th>
                  <th className="py-3 px-3 text-center w-[110px]">Hôm nay</th>
                  {weekDays.map((day) => {
                    const today = mounted && isToday(day);
                    const dayName = format(day, "EEEEEE", { locale: vi });
                    return (
                      <th
                        key={day.toISOString()}
                        className={`py-3 px-2 text-center w-[48px] ${
                          today
                            ? "bg-primary/10 text-primary font-bold border-x border-primary/20"
                            : ""
                        }`}
                      >
                        <div className="text-[11px] uppercase tracking-wider">
                          {dayName === "cn" ? "CN" : dayName.toUpperCase()}
                        </div>
                        <div className="text-sm font-semibold">{format(day, "dd")}</div>
                      </th>
                    );
                  })}
                  <th className="py-3 px-3 text-right w-[100px]">Thao tác</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border/60 text-sm">
                {filteredHabits.map((habit) => {
                  const todayCount = habit.todayCount || 0;
                  const isDoneToday = todayCount >= habit.target_count;
                  const target = habit.target_count;

                  return (
                    <tr
                      key={habit.id}
                      className="hover:bg-muted/30 transition-colors group"
                    >
                      {/* Habit info */}
                      <td className="py-3 px-4">
                        <div className="flex items-center space-x-3">
                          <div
                            className="flex items-center justify-center h-9 w-9 rounded-lg shrink-0 text-white shadow-sm"
                            style={{ backgroundColor: habit.color }}
                          >
                            {renderHabitIcon(habit.icon, "h-5 w-5")}
                          </div>
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center space-x-2">
                              <span className="font-semibold text-foreground truncate">
                                {habit.title}
                              </span>
                              <Badge
                                variant="secondary"
                                className={`text-[10px] px-1.5 py-0 h-4 font-normal ${
                                  CATEGORY_LABELS[habit.category]?.color || ""
                                }`}
                              >
                                {CATEGORY_LABELS[habit.category]?.label || habit.category}
                              </Badge>
                              {habit.frequency !== "daily" && (
                                <Badge
                                  variant="outline"
                                  className="text-[10px] px-1.5 py-0 h-4 font-normal text-muted-foreground"
                                >
                                  {habit.frequency === "weekdays" ? "T2-T6" : "Hàng tuần"}
                                </Badge>
                              )}
                            </div>
                            <div className="text-xs text-muted-foreground flex items-center space-x-2 mt-0.5">
                              <span>
                                Mục tiêu: {target} {habit.unit}/ngày
                              </span>
                              {habit.reminder_time && (
                                <>
                                  <span>•</span>
                                  <span>Nhắc lúc {habit.reminder_time}</span>
                                </>
                              )}
                            </div>
                          </div>
                        </div>
                      </td>

                      {/* Streak info */}
                      <td className="py-3 px-3 text-center">
                        <div className="inline-flex flex-col items-center">
                          <div className="flex items-center space-x-1 font-bold text-amber-500">
                            <Flame className="h-4 w-4 fill-amber-500 animate-pulse" />
                            <span>{habit.current_streak} ngày</span>
                          </div>
                          <div className="text-[11px] text-muted-foreground flex items-center space-x-1">
                            <Trophy className="h-3 w-3 text-muted-foreground" />
                            <span>Kỷ lục: {habit.best_streak}</span>
                          </div>
                        </div>
                      </td>

                      {/* Today progress */}
                      <td className="py-3 px-3 text-center">
                        <div className="inline-flex items-center justify-center space-x-1">
                          {(target > 1 || todayCount > 0) && (
                            <Button
                              variant="ghost"
                              size="icon"
                              className="h-6 w-6 text-muted-foreground hover:text-foreground"
                              onClick={() => handleQuickReduceToday(habit)}
                              disabled={todayCount <= 0}
                              title={target === 1 ? "Bỏ hoàn thành hôm nay" : "Giảm 1"}
                            >
                              <Minus className="h-3 w-3" />
                            </Button>
                          )}
                          <span
                            className={`font-semibold text-xs px-2 py-0.5 rounded-full ${
                              isDoneToday
                                ? "bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 font-bold"
                                : "bg-muted text-muted-foreground"
                            }`}
                          >
                            {todayCount}/{target} {habit.unit}
                          </span>
                          <Button
                            variant="ghost"
                            size="icon"
                            className="h-6 w-6 text-muted-foreground hover:text-foreground"
                            onClick={() => handleQuickAddToday(habit)}
                            disabled={target === 1 && todayCount >= 1}
                            title={target === 1 ? "Đánh dấu hoàn thành hôm nay" : "Tăng 1"}
                          >
                            <Plus className="h-3 w-3" />
                          </Button>
                        </div>
                      </td>

                      {/* 7 Days Grid Cells */}
                      {weekDays.map((day) => {
                        const dateStr = format(day, "yyyy-MM-dd");
                        const dayLog = habit.logs.find(
                          (l) => l.completed_date === dateStr
                        );
                        const dayCount = dayLog ? dayLog.count : 0;
                        const isCompleted = dayCount >= target;
                        const isPartial = dayCount > 0 && dayCount < target;
                        const isCurrentDay = mounted && isToday(day);
                        const isUpdating = updatingId === `${habit.id}-${dateStr}`;
                        const isWeekendRest =
                          habit.frequency === "weekdays" &&
                          (day.getDay() === 0 || day.getDay() === 6);

                        return (
                          <td
                            key={dateStr}
                            className={`py-3 px-1 text-center ${
                              isCurrentDay
                                ? "bg-primary/5 border-x border-primary/20"
                                : isWeekendRest
                                  ? "bg-muted/20"
                                  : ""
                            }`}
                          >
                            <button
                              type="button"
                              disabled={isUpdating}
                              onClick={() => handleCellClick(habit, day, dayCount)}
                              title={`${format(day, "dd/MM/yyyy")}: ${dayCount}/${target} ${habit.unit}${
                                dayLog?.note ? ` · "${dayLog.note}"` : ""
                              }${isWeekendRest ? " (Cuối tuần)" : ""}`}
                              className={`mx-auto h-8 w-8 rounded-lg flex items-center justify-center text-xs font-semibold transition-all transform active:scale-95 ${
                                isCompleted
                                  ? "text-white shadow-sm ring-1 ring-black/10"
                                  : isPartial
                                  ? "border-2 border-dashed font-bold text-foreground"
                                  : "border border-border/80 bg-background/60 hover:bg-muted text-muted-foreground/40 hover:text-foreground"
                              }`}
                              style={{
                                backgroundColor: isCompleted
                                  ? habit.color
                                  : isPartial
                                  ? `${habit.color}25`
                                  : undefined,
                                borderColor: isPartial ? habit.color : undefined,
                              }}
                            >
                              {isCompleted ? (
                                target > 1 ? (
                                  <span className="text-[11px]">{dayCount}</span>
                                ) : (
                                  <Check className="h-4 w-4 stroke-[3]" />
                                )
                              ) : isPartial ? (
                                <span className="text-[10px]" style={{ color: habit.color }}>
                                  {dayCount}
                                </span>
                              ) : (
                                <span className="text-muted-foreground/30">•</span>
                              )}
                            </button>
                          </td>
                        );
                      })}

                      {/* Row actions: Today Note + Edit + Archive + Delete */}
                      <td className="py-3 px-3 text-right">
                        <div className="inline-flex items-center justify-end gap-1">
                          {(() => {
                            const todayStr = format(referenceDate, "yyyy-MM-dd");
                            const todayLog = habit.logs.find((l) => l.completed_date === todayStr);
                            return (
                              <Popover
                                open={notePopoverHabitId === habit.id}
                                onOpenChange={(open) => {
                                  if (open) {
                                    setNotePopoverHabitId(habit.id);
                                    setNoteDraft(todayLog?.note || "");
                                  } else {
                                    setNotePopoverHabitId(null);
                                  }
                                }}
                              >
                                <PopoverTrigger asChild>
                                  <Button
                                    type="button"
                                    variant="ghost"
                                    size="icon"
                                    title={todayLog?.note ? `Ghi chú hôm nay: ${todayLog.note}` : "Thêm ghi chú check-in hôm nay"}
                                    className={`h-7 w-7 ${
                                      todayLog?.note
                                        ? "text-primary bg-primary/10"
                                        : "text-muted-foreground hover:text-primary"
                                    }`}
                                  >
                                    <MessageSquare className="h-3.5 w-3.5" />
                                  </Button>
                                </PopoverTrigger>
                                <PopoverContent align="end" className="w-64 p-3 space-y-2">
                                  <div className="text-xs font-semibold">
                                    Ghi chú check-in hôm nay
                                  </div>
                                  <Input
                                    value={noteDraft}
                                    onChange={(e) => setNoteDraft(e.target.value)}
                                    placeholder="Cảm nhận / kết quả hôm nay..."
                                    className="h-8 text-xs"
                                  />
                                  <div className="flex justify-end gap-1.5">
                                    <Button
                                      type="button"
                                      variant="ghost"
                                      size="sm"
                                      className="h-7 text-xs"
                                      onClick={() => setNotePopoverHabitId(null)}
                                    >
                                      Đóng
                                    </Button>
                                    <Button
                                      type="button"
                                      size="sm"
                                      className="h-7 text-xs"
                                      onClick={async () => {
                                        const countToSave = Math.max(1, todayLog?.count || habit.todayCount || 1);
                                        await onCheckIn(
                                          habit.id,
                                          todayStr,
                                          countToSave,
                                          noteDraft.trim() || null
                                        );
                                        setNotePopoverHabitId(null);
                                      }}
                                    >
                                      Lưu ghi chú
                                    </Button>
                                  </div>
                                </PopoverContent>
                              </Popover>
                            );
                          })()}
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon"
                            onClick={() => onEditHabit(habit)}
                            title="Chỉnh sửa thói quen"
                            className="h-7 w-7 text-muted-foreground hover:text-primary hover:bg-primary/10"
                          >
                            <Pencil className="h-3.5 w-3.5" />
                          </Button>
                          {onToggleArchive && (
                            <Button
                              type="button"
                              variant="ghost"
                              size="icon"
                              onClick={() => onToggleArchive(habit.id, !habit.is_archived)}
                              title={habit.is_archived ? "Khôi phục thói quen" : "Lưu trữ thói quen"}
                              className="h-7 w-7 text-muted-foreground hover:text-amber-600 hover:bg-amber-500/10"
                            >
                              {habit.is_archived ? (
                                <ArchiveRestore className="h-3.5 w-3.5 text-amber-500" />
                              ) : (
                                <Archive className="h-3.5 w-3.5" />
                              )}
                            </Button>
                          )}
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon"
                            onClick={() => onDeleteHabit(habit.id)}
                            title="Xóa thói quen"
                            className="h-7 w-7 text-muted-foreground hover:text-destructive hover:bg-destructive/10"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </Button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}

