"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { isLocalDemoMode } from "@/lib/demo-mode";
import {
  CreateHabitInput,
  createHabitSchema,
  UpdateHabitInput,
  updateHabitSchema,
  CheckInHabitInput,
  checkInHabitSchema,
} from "./schemas";
import { HabitFrequency, HabitWithLogs, HabitLog } from "@/types/database.types";
import { subDays } from "date-fns";
import { formatInTimeZone } from "date-fns-tz";
import { recomputeHabitStats } from "./demo-seed";
import { formatActionError } from "@/lib/security/validators";

async function syncHabitStreaksInDb(
  supabase: Awaited<ReturnType<typeof createClient>>,
  userId: string,
  habitId: string,
  options?: { recalculateBestFromLogs?: boolean }
) {
  const [{ data: profile }, { data: habitRow }] = await Promise.all([
    supabase.from("profiles").select("timezone").eq("id", userId).maybeSingle(),
    supabase
      .from("habits")
      .select("target_count, frequency, best_streak")
      .eq("id", habitId)
      .eq("user_id", userId)
      .maybeSingle(),
  ]);

  if (!habitRow) return;

  const userTz = profile?.timezone || "Asia/Ho_Chi_Minh";
  const now = new Date();
  const todayStr = formatInTimeZone(now, userTz, "yyyy-MM-dd");
  const lookbackStart = formatInTimeZone(subDays(now, 365), userTz, "yyyy-MM-dd");

  const { data: logsData } = await supabase
    .from("habit_logs")
    .select("completed_date, count")
    .eq("habit_id", habitId)
    .eq("user_id", userId)
    .gte("completed_date", lookbackStart)
    .order("completed_date", { ascending: true });

  const stats = recomputeHabitStats(
    logsData || [],
    habitRow.target_count,
    habitRow.best_streak || 0,
    todayStr,
    (habitRow.frequency as HabitFrequency) || "daily",
    options
  );

  await supabase
    .from("habits")
    .update({
      current_streak: stats.current_streak,
      best_streak: stats.best_streak,
      total_completions: stats.total_completions,
      updated_at: new Date().toISOString(),
    })
    .eq("id", habitId)
    .eq("user_id", userId);
}

export async function getHabitsAction(includeArchived = false): Promise<{
  success: boolean;
  habits?: HabitWithLogs[];
  error?: string;
}> {
  if (isLocalDemoMode()) {
    return { success: true, habits: [] };
  }

  try {
    const supabase = await createClient();
    const {
      data: { user },
      error: userError,
    } = await supabase.auth.getUser();

    if (userError || !user) {
      if (process.env.NEXT_PUBLIC_LOCAL_DEMO_MODE === "true") {
        return { success: true, habits: [] };
      }
      return { success: false, error: "Bạn chưa đăng nhập." };
    }

    const { data: profile } = await supabase
      .from("profiles")
      .select("timezone")
      .eq("id", user.id)
      .maybeSingle();

    const userTz = profile?.timezone || "Asia/Ho_Chi_Minh";
    const now = new Date();
    const todayStr = formatInTimeZone(now, userTz, "yyyy-MM-dd");
    const lookbackStart = formatInTimeZone(subDays(now, 180), userTz, "yyyy-MM-dd");

    // Fetch habits
    let habitsQuery = supabase
      .from("habits")
      .select("*")
      .eq("user_id", user.id);

    if (!includeArchived) {
      habitsQuery = habitsQuery.eq("is_archived", false);
    }

    const { data: habitsData, error: habitsError } = await habitsQuery.order("created_at", {
      ascending: true,
    });

    if (habitsError) {
      return { success: false, error: habitsError.message };
    }

    if (!habitsData || habitsData.length === 0) {
      return { success: true, habits: [] };
    }

    const habitIds = habitsData.map((h) => h.id);

    // Fetch habit logs for all habits from last 180 days
    const { data: logsData, error: logsError } = await supabase
      .from("habit_logs")
      .select("*")
      .in("habit_id", habitIds)
      .gte("completed_date", lookbackStart)
      .order("completed_date", { ascending: true });

    if (logsError) {
      return { success: false, error: logsError.message };
    }

    const logsByHabitId: Record<string, HabitLog[]> = {};
    (logsData || []).forEach((log) => {
      if (!logsByHabitId[log.habit_id]) {
        logsByHabitId[log.habit_id] = [];
      }
      logsByHabitId[log.habit_id].push(log);
    });

    const result: HabitWithLogs[] = habitsData.map((habit) => {
      const logs = logsByHabitId[habit.id] || [];
      const stats = recomputeHabitStats(
        logs,
        habit.target_count,
        habit.best_streak || 0,
        todayStr,
        habit.frequency
      );

      return {
        ...habit,
        logs,
        todayCount: stats.todayCount,
        completedToday: stats.completedToday,
        current_streak: stats.current_streak,
        best_streak: stats.best_streak,
        total_completions: stats.total_completions,
      };
    });

    return { success: true, habits: result };
  } catch (err: unknown) {
    return { success: false, error: formatActionError(err, "Lỗi lấy danh sách thói quen.") };
  }
}

export async function createHabitAction(
  rawInput: CreateHabitInput
): Promise<{ success: boolean; habit?: HabitWithLogs; error?: string }> {
  try {
    const validated = createHabitSchema.parse(rawInput);
    const supabase = await createClient();
    const {
      data: { user },
      error: userError,
    } = await supabase.auth.getUser();

    if (userError || !user) {
      return { success: false, error: "Bạn chưa đăng nhập." };
    }

    const { data: newHabit, error } = await supabase
      .from("habits")
      .insert({
        user_id: user.id,
        title: validated.title,
        description: validated.description || null,
        category: validated.category,
        icon: validated.icon || "check-circle",
        color: validated.color || "#10b981",
        frequency: validated.frequency,
        target_count: validated.target_count,
        unit: validated.unit || "lần",
        reminder_time: validated.reminder_time || null,
      })
      .select()
      .single();

    if (error || !newHabit) {
      return { success: false, error: error?.message || "Không thể tạo thói quen." };
    }

    revalidatePath("/habits");
    return {
      success: true,
      habit: {
        ...newHabit,
        logs: [],
        todayCount: 0,
        completedToday: false,
      },
    };
  } catch (err: unknown) {
    return { success: false, error: formatActionError(err, "Lỗi tạo thói quen mới.") };
  }
}

export async function updateHabitAction(
  rawInput: UpdateHabitInput
): Promise<{ success: boolean; error?: string }> {
  try {
    const validated = updateHabitSchema.parse(rawInput);
    const supabase = await createClient();
    const {
      data: { user },
      error: userError,
    } = await supabase.auth.getUser();

    if (userError || !user) {
      return { success: false, error: "Bạn chưa đăng nhập." };
    }

    const { error } = await supabase
      .from("habits")
      .update({
        ...(validated.title && { title: validated.title }),
        ...(validated.description !== undefined && { description: validated.description }),
        ...(validated.category && { category: validated.category }),
        ...(validated.icon && { icon: validated.icon }),
        ...(validated.color && { color: validated.color }),
        ...(validated.frequency && { frequency: validated.frequency }),
        ...(validated.target_count && { target_count: validated.target_count }),
        ...(validated.unit && { unit: validated.unit }),
        ...(validated.reminder_time !== undefined && { reminder_time: validated.reminder_time }),
        ...(validated.is_archived !== undefined && { is_archived: validated.is_archived }),
        updated_at: new Date().toISOString(),
      })
      .eq("id", validated.id)
      .eq("user_id", user.id);

    if (error) {
      return { success: false, error: error.message };
    }

    if (validated.target_count !== undefined || validated.frequency !== undefined) {
      await syncHabitStreaksInDb(supabase, user.id, validated.id, {
        recalculateBestFromLogs: true,
      });
    }

    revalidatePath("/habits");
    return { success: true };
  } catch (err: unknown) {
    return { success: false, error: formatActionError(err, "Lỗi cập nhật thói quen.") };
  }
}

export async function checkInHabitAction(
  rawInput: CheckInHabitInput
): Promise<{ success: boolean; error?: string }> {
  try {
    const validated = checkInHabitSchema.parse(rawInput);
    const supabase = await createClient();
    const {
      data: { user },
      error: userError,
    } = await supabase.auth.getUser();

    if (userError || !user) {
      return { success: false, error: "Bạn chưa đăng nhập." };
    }

    // Upsert into habit_logs on unique constraint (habit_id, completed_date)
    const { error } = await supabase
      .from("habit_logs")
      .upsert(
        {
          habit_id: validated.habit_id,
          user_id: user.id,
          completed_date: validated.completed_date,
          count: validated.count,
          note: validated.note || null,
        },
        { onConflict: "habit_id,completed_date" }
      );

    if (error) {
      return { success: false, error: error.message };
    }

    await syncHabitStreaksInDb(supabase, user.id, validated.habit_id);

    revalidatePath("/habits");
    return { success: true };
  } catch (err: unknown) {
    return { success: false, error: formatActionError(err, "Lỗi ghi nhận tiến độ thói quen.") };
  }
}

export async function deleteHabitAction(
  habitId: string
): Promise<{ success: boolean; error?: string }> {
  try {
    const supabase = await createClient();
    const {
      data: { user },
      error: userError,
    } = await supabase.auth.getUser();

    if (userError || !user) {
      return { success: false, error: "Bạn chưa đăng nhập." };
    }

    const { error } = await supabase
      .from("habits")
      .delete()
      .eq("id", habitId)
      .eq("user_id", user.id);

    if (error) {
      return { success: false, error: error.message };
    }

    revalidatePath("/habits");
    return { success: true };
  } catch (err: unknown) {
    return { success: false, error: formatActionError(err, "Lỗi xóa thói quen.") };
  }
}

