"use client";

import { useState, useEffect, useRef } from "react";
import {
  useLocalPersistentState,
  DEMO_STORAGE_KEYS,
  isWorkspaceBlankMode,
} from "@/lib/offline/local-persistence";
import {
  getWorkspaceCache,
  readWorkspaceDiskCache,
  setWorkspaceCache,
} from "@/lib/cache/workspace-cache";
import { isLocalDemoMode } from "@/lib/demo-mode";
import { useI18n } from "@/lib/i18n/locale-store";
import { fetchRustBootstrapWithFallback } from "@/lib/rust-api/client";
import { useAuthUser } from "@/features/auth/hooks/use-auth-user";
import { enqueueOfflineMutation } from "@/lib/offline/sync-engine";
import { Button } from "@/components/ui/button";
import {
  HabitWeeklyMatrix,
  HabitHeatmapGrid,
  HabitModal,
  getHabitsAction,
  createHabitAction,
  updateHabitAction,
  checkInHabitAction,
  deleteHabitAction,
  CreateHabitInput,
} from "@/features/habits";
import {
  generateDemoHabits,
  LEGACY_HABIT_DEMO_SEED_ISO,
  recomputeHabitStats,
} from "@/features/habits/demo-seed";
import { HabitWithLogs } from "@/types/database.types";
import { format } from "date-fns";
import { Flame, Plus, CalendarCheck } from "lucide-react";
import { toast } from "sonner";

export default function DailyHabitsPage() {
  const isDemo = isLocalDemoMode();
  const { user } = useAuthUser();
  const { t } = useI18n();

  // Habits State: persistent localStorage in demo mode, pure React state in production
  const [demoHabits, setDemoHabits] = useLocalPersistentState<HabitWithLogs[]>(
    DEMO_STORAGE_KEYS.HABITS_LIST,
    () =>
      isLocalDemoMode() && !isWorkspaceBlankMode()
        ? generateDemoHabits(new Date(LEGACY_HABIT_DEMO_SEED_ISO))
        : []
  );
  const [prodHabits, setProdHabits] = useState<HabitWithLogs[]>(() =>
    !isDemo ? getWorkspaceCache<HabitWithLogs[]>(user?.id, "habits") ?? [] : []
  );
  const habits = isDemo ? demoHabits : prodHabits;
  const setHabits = isDemo ? setDemoHabits : setProdHabits;

  const [habitModalOpen, setHabitModalOpen] = useState(false);
  const [editingHabit, setEditingHabit] = useState<HabitWithLogs | null>(null);
  const checkInSeqRef = useRef<Record<string, number>>({});

  // In Demo Mode, re-anchor unmodified stock 2026-11-25 demo habits to today and keep streaks synced to today
  useEffect(() => {
    if (!isDemo || demoHabits.length === 0) return;

    const now = new Date();
    const todayStr = format(now, "yyyy-MM-dd");
    const isUntouchedLegacyStock =
      demoHabits.length === 5 &&
      demoHabits.every(
        (h) =>
          h.created_at === LEGACY_HABIT_DEMO_SEED_ISO &&
          h.updated_at === LEGACY_HABIT_DEMO_SEED_ISO
      );

    if (isUntouchedLegacyStock) {
      setDemoHabits(generateDemoHabits(now));
      return;
    }

    let changed = false;
    const synced = demoHabits.map((h) => {
      const stats = recomputeHabitStats(
        h.logs,
        h.target_count,
        h.best_streak,
        todayStr,
        h.frequency
      );
      if (
        h.todayCount !== stats.todayCount ||
        h.completedToday !== stats.completedToday ||
        h.current_streak !== stats.current_streak ||
        h.best_streak !== stats.best_streak ||
        h.total_completions !== stats.total_completions
      ) {
        changed = true;
        return { ...h, ...stats };
      }
      return h;
    });

    if (changed) {
      setDemoHabits(synced);
    }
  }, [isDemo, demoHabits, setDemoHabits]);

  // Initial load for Supabase production mode
  useEffect(() => {
    if (isDemo) return;

    const cachedHabits =
      getWorkspaceCache<HabitWithLogs[]>(user?.id, "habits") ??
      readWorkspaceDiskCache<HabitWithLogs[]>(user?.id, "habits");
    if (cachedHabits) {
      setProdHabits(cachedHabits);
    }

    async function loadHabits() {
      try {
        const res = await fetchRustBootstrapWithFallback<{
          habits: Array<HabitWithLogs>;
          todayStr: string;
        }>(
          "/api/v1/bootstrap/habits?include_archived=true",
          async () => {
            const actionRes = await getHabitsAction(true);
            if (!actionRes.success) {
              return { success: false, error: actionRes.error };
            }
            return {
              success: true,
              data: {
                habits: actionRes.habits || [],
                todayStr: format(new Date(), "yyyy-MM-dd"),
              },
            };
          }
        );
        if (res.success && res.data) {
          const next: HabitWithLogs[] =
            res.source === "rust"
              ? res.data.habits.map((h) => {
                  const logs = Array.isArray(h.logs) ? h.logs : [];
                  const stats = recomputeHabitStats(
                    logs,
                    h.target_count,
                    h.best_streak || 0,
                    res.data!.todayStr,
                    h.frequency
                  );
                  return {
                    ...h,
                    logs,
                    ...stats,
                  };
                })
              : res.data.habits;
          setProdHabits(next);
          setWorkspaceCache<HabitWithLogs[]>(user?.id, "habits", next);
        } else if (res.error) {
          toast.error(res.error);
        }
      } catch {
        toast.error("Không thể tải danh sách thói quen.");
      }
    }

    loadHabits();
  }, [isDemo, user?.id]);

  // Ensure body scroll is unlocked and viewport starts at top on mount
  useEffect(() => {
    document.body.style.overflow = "";
    window.scrollTo({ top: 0 });
  }, []);

  const handleSaveHabit = async (data: CreateHabitInput, habitId?: string): Promise<boolean> => {
    if (isDemo) {
      if (habitId) {
        setHabits((prev) =>
          prev.map((h) => {
            if (h.id !== habitId) return h;
            const stats = recomputeHabitStats(
              h.logs,
              data.target_count,
              h.best_streak,
              undefined,
              data.frequency,
              { recalculateBestFromLogs: true }
            );
            return {
              ...h,
              ...data,
              ...stats,
              updated_at: new Date().toISOString(),
            };
          })
        );
        toast.success("Đã cập nhật thói quen!");
      } else {
        const newHabit: HabitWithLogs = {
          id: `habit-${Date.now()}`,
          user_id: "demo-user",
          title: data.title,
          description: data.description || null,
          category: data.category,
          icon: data.icon,
          color: data.color,
          frequency: data.frequency,
          target_count: data.target_count,
          unit: data.unit,
          reminder_time: data.reminder_time || null,
          current_streak: 0,
          best_streak: 0,
          total_completions: 0,
          is_archived: false,
          created_at: new Date().toISOString(),
          updated_at: new Date().toISOString(),
          logs: [],
          todayCount: 0,
          completedToday: false,
        };
        setHabits((prev) => [...prev, newHabit]);
        toast.success("Đã tạo thói quen mới!");
      }
      return true;
    }

    if (!isDemo && typeof navigator !== "undefined" && !navigator.onLine) {
      const offlineNow = new Date().toISOString();
      if (habitId) {
        setHabits((prev) =>
          prev.map((h) => {
            if (h.id !== habitId) return h;
            const stats = recomputeHabitStats(
              h.logs,
              data.target_count,
              h.best_streak,
              undefined,
              data.frequency,
              { recalculateBestFromLogs: true }
            );
            return {
              ...h,
              ...data,
              ...stats,
              updated_at: offlineNow,
            };
          })
        );
        await enqueueOfflineMutation({
          userId: user?.id,
          entityType: "habits",
          action: "UPDATE",
          entityId: habitId,
          payload: { ...data, updated_at: offlineNow },
        });
      } else {
        const offlineHabitId = crypto.randomUUID();
        const offlineHabit: HabitWithLogs = {
          id: offlineHabitId,
          user_id: user?.id || "",
          title: data.title,
          description: data.description || null,
          category: data.category,
          icon: data.icon,
          color: data.color,
          frequency: data.frequency,
          target_count: data.target_count,
          unit: data.unit,
          reminder_time: data.reminder_time || null,
          current_streak: 0,
          best_streak: 0,
          total_completions: 0,
          is_archived: false,
          created_at: offlineNow,
          updated_at: offlineNow,
          logs: [],
          todayCount: 0,
          completedToday: false,
        };
        setHabits((prev) => [...prev, offlineHabit]);
        await enqueueOfflineMutation({
          userId: user?.id,
          entityType: "habits",
          action: "INSERT",
          entityId: offlineHabitId,
          payload: offlineHabit as unknown as Record<string, unknown>,
        });
      }
      toast.info("Đang ngoại tuyến — đã lưu thói quen vào hàng đợi đồng bộ!");
      return true;
    }

    try {
      if (habitId) {
        const res = await updateHabitAction({ id: habitId, ...data });
        if (res.success) {
          toast.success("Đã cập nhật thói quen!");
          setHabits((prev) =>
            prev.map((h) => {
              if (h.id !== habitId) return h;
              const stats = recomputeHabitStats(
                h.logs,
                data.target_count,
                h.best_streak,
                undefined,
                data.frequency,
                { recalculateBestFromLogs: true }
              );
              return {
                ...h,
                ...data,
                ...stats,
                updated_at: new Date().toISOString(),
              };
            })
          );
          return true;
        }
        toast.error(res.error || "Không thể cập nhật thói quen.");
        return false;
      } else {
        const res = await createHabitAction(data);
        if (res.success && res.habit) {
          toast.success("Đã tạo thói quen mới!");
          setHabits((prev) => [...prev, res.habit!]);
          return true;
        }
        toast.error(res.error || "Không thể tạo thói quen mới.");
        return false;
      }
    } catch {
      toast.error("Lỗi kết nối khi lưu thói quen.");
      return false;
    }
  };

  const handleCheckIn = async (
    habitId: string,
    dateStr: string,
    newCount: number,
    note?: string | null
  ) => {
    const safeCount = Math.max(0, newCount);
    const seqKey = `${habitId}-${dateStr}`;
    const nextSeq = (checkInSeqRef.current[seqKey] || 0) + 1;
    checkInSeqRef.current[seqKey] = nextSeq;
    const previousSnapshot = habits.find((h) => h.id === habitId);

    // Optimistic local update
    setHabits((prev) =>
      prev.map((h) => {
        if (h.id !== habitId) return h;

        const existingLogIdx = h.logs.findIndex((l) => l.completed_date === dateStr);
        const updatedLogs = [...h.logs];

        if (existingLogIdx >= 0) {
          if (safeCount === 0) {
            updatedLogs.splice(existingLogIdx, 1);
          } else {
            updatedLogs[existingLogIdx] = {
              ...updatedLogs[existingLogIdx],
              count: safeCount,
              ...(note !== undefined ? { note } : {}),
            };
          }
        } else if (safeCount > 0) {
          updatedLogs.push({
            id: `log-${Date.now()}`,
            habit_id: habitId,
            user_id: h.user_id,
            completed_date: dateStr,
            count: safeCount,
            note: note ?? null,
            created_at: new Date().toISOString(),
          });
        }

        const stats = recomputeHabitStats(
          updatedLogs,
          h.target_count,
          h.best_streak,
          undefined,
          h.frequency
        );

        return {
          ...h,
          logs: updatedLogs,
          ...stats,
          updated_at: new Date().toISOString(),
        };
      })
    );

    if (isDemo) return;

    if (typeof navigator !== "undefined" && !navigator.onLine) {
      const existingLog = previousSnapshot?.logs.find((l) => l.completed_date === dateStr);
      const existingNote = note !== undefined ? note : existingLog?.note ?? null;
      const logEntityId = existingLog?.id || crypto.randomUUID();
      await enqueueOfflineMutation({
        userId: user?.id,
        entityType: "habit_logs",
        action: existingLog ? "UPDATE" : "INSERT",
        entityId: logEntityId,
        payload: {
          id: logEntityId,
          habit_id: habitId,
          user_id: user?.id || "",
          completed_date: dateStr,
          count: safeCount,
          note: existingNote,
          created_at: existingLog?.created_at || new Date().toISOString(),
        },
      });
      toast.info("Đang ngoại tuyến — đã lưu check-in vào hàng đợi đồng bộ!");
      return;
    }

    // Persist to Supabase and rollback on error ONLY if no newer check-in superseded this one
    try {
      const existingNote =
        note !== undefined
          ? note
          : previousSnapshot?.logs.find((l) => l.completed_date === dateStr)?.note ?? null;
      const res = await checkInHabitAction({
        habit_id: habitId,
        completed_date: dateStr,
        count: safeCount,
        note: existingNote,
      });
      if (!res.success && checkInSeqRef.current[seqKey] === nextSeq) {
        if (previousSnapshot) {
          setHabits((prev) => prev.map((h) => (h.id === habitId ? previousSnapshot : h)));
        }
        toast.error(res.error || "Không thể lưu tiến độ thói quen.");
      }
    } catch {
      if (checkInSeqRef.current[seqKey] === nextSeq && previousSnapshot) {
        setHabits((prev) => prev.map((h) => (h.id === habitId ? previousSnapshot : h)));
      }
      toast.error("Lỗi kết nối khi lưu tiến độ thói quen.");
    }
  };

  const handleToggleArchiveHabit = async (habitId: string, isArchived: boolean) => {
    if (isDemo) {
      setHabits((prev) =>
        prev.map((h) =>
          h.id === habitId
            ? { ...h, is_archived: isArchived, updated_at: new Date().toISOString() }
            : h
        )
      );
      toast.success(isArchived ? "Đã lưu trữ thói quen!" : "Đã khôi phục thói quen!");
      return;
    }

    if (typeof navigator !== "undefined" && !navigator.onLine) {
      const offlineNow = new Date().toISOString();
      setHabits((prev) =>
        prev.map((h) =>
          h.id === habitId ? { ...h, is_archived: isArchived, updated_at: offlineNow } : h
        )
      );
      await enqueueOfflineMutation({
        userId: user?.id,
        entityType: "habits",
        action: "UPDATE",
        entityId: habitId,
        payload: { is_archived: isArchived, updated_at: offlineNow },
      });
      toast.info("Đang ngoại tuyến — đã xếp cập nhật lưu trữ vào hàng đợi đồng bộ!");
      return;
    }

    try {
      const res = await updateHabitAction({ id: habitId, is_archived: isArchived });
      if (res.success) {
        setHabits((prev) =>
          prev.map((h) =>
            h.id === habitId
              ? { ...h, is_archived: isArchived, updated_at: new Date().toISOString() }
              : h
          )
        );
        toast.success(isArchived ? "Đã lưu trữ thói quen!" : "Đã khôi phục thói quen!");
      } else {
        toast.error(res.error || "Không thể thay đổi trạng thái lưu trữ.");
      }
    } catch {
      toast.error("Lỗi kết nối khi cập nhật thói quen.");
    }
  };

  const handleDeleteHabit = async (habitId: string) => {
    const targetHabit = habits.find((h) => h.id === habitId);
    if (
      !confirm(
        `Bạn có chắc chắn muốn xóa thói quen "${targetHabit?.title || "này"}"? Toàn bộ lịch sử check-in sẽ bị xóa.`
      )
    ) {
      return;
    }

    if (isDemo) {
      setHabits((prev) => prev.filter((h) => h.id !== habitId));
      toast.success("Đã xóa thói quen!");
      return;
    }

    if (typeof navigator !== "undefined" && !navigator.onLine) {
      setHabits((prev) => prev.filter((h) => h.id !== habitId));
      await enqueueOfflineMutation({
        userId: user?.id,
        entityType: "habits",
        action: "DELETE",
        entityId: habitId,
        payload: {},
      });
      toast.info("Đang ngoại tuyến — đã xếp thao tác xóa vào hàng đợi đồng bộ!");
      return;
    }

    try {
      const res = await deleteHabitAction(habitId);
      if (res.success) {
        setHabits((prev) => prev.filter((h) => h.id !== habitId));
        toast.success("Đã xóa thói quen!");
      } else {
        toast.error(res.error || "Không thể xóa thói quen.");
      }
    } catch {
      toast.error("Lỗi kết nối khi xóa thói quen.");
    }
  };

  return (
    <div className="space-y-6 max-w-7xl mx-auto animate-in fade-in-50 duration-200">
      {/* Page Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div className="flex items-start gap-3">
          <div className="h-10 w-10 rounded-xl bg-orange-500/10 text-orange-500 flex items-center justify-center shrink-0 border border-orange-500/20">
            <Flame className="h-5 w-5" />
          </div>
          <div>
            <h1 className="text-2xl sm:text-3xl font-bold tracking-tight">
              {t.pages.habits.title}
            </h1>
            <p className="text-muted-foreground mt-0.5 text-sm">
              {t.pages.habits.subtitle}
            </p>
          </div>
        </div>

        <Button
          onClick={() => {
            setEditingHabit(null);
            setHabitModalOpen(true);
          }}
          className="gap-1.5 justify-center shadow-sm bg-blue-600 hover:bg-blue-700 text-white self-start sm:self-auto"
        >
          <Plus className="h-4 w-4" />
          <span>{t.pages.habits.createBtn}</span>
        </Button>
      </div>

      {/* GitHub-style Heatmap Grid */}
      <HabitHeatmapGrid habits={habits.filter((h) => !h.is_archived)} weeksCount={20} />

      {/* 7-day Weekly Interactive Matrix */}
      <div className="space-y-3">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h2 className="font-semibold text-lg flex items-center space-x-2">
              <CalendarCheck className="h-5 w-5 text-emerald-500" />
              <span>Ma trận Check-in 7 Ngày</span>
            </h2>
            <p className="text-xs text-muted-foreground">
              Bấm vào ô ngày để tích hoàn thành hoặc tăng số lượng tiến độ hôm nay.
            </p>
          </div>

          <Button
            size="sm"
            onClick={() => {
              setEditingHabit(null);
              setHabitModalOpen(true);
            }}
            className="gap-1.5 bg-blue-600 hover:bg-blue-700 text-white shadow-sm self-start sm:self-auto"
          >
            <Plus className="h-4 w-4" />
            <span>Thêm thói quen</span>
          </Button>
        </div>

        <HabitWeeklyMatrix
          habits={habits}
          onCheckIn={handleCheckIn}
          onCreateHabit={() => {
            setEditingHabit(null);
            setHabitModalOpen(true);
          }}
          onEditHabit={(h) => {
            setEditingHabit(h);
            setHabitModalOpen(true);
          }}
          onToggleArchive={handleToggleArchiveHabit}
          onDeleteHabit={handleDeleteHabit}
        />
      </div>

      {/* Create / Edit Habit Modal */}
      <HabitModal
        open={habitModalOpen}
        onOpenChange={setHabitModalOpen}
        habitToEdit={editingHabit}
        onSave={handleSaveHabit}
      />
    </div>
  );
}
