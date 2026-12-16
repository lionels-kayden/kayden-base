"use server";

import { z } from "zod";
import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { isLocalDemoMode } from "@/lib/demo-mode";
import { uuidSchema } from "@/lib/security/validators";
import {
  focusSettingsSchema,
  FocusSettingsFormData,
  createFocusSessionSchema,
  CreateFocusSessionFormData,
  updateFocusSessionReviewSchema,
  UpdateFocusSessionReviewData,
  distractionLogSchema,
  DistractionLogFormData,
} from "./schemas";
import {
  FocusSettings,
  FocusSession,
  DistractionLog,
  FocusSessionWithRelations,
  DailyFocusMetric,
  PeakHourMetric,
} from "@/types/database.types";
import {
  subDays,
  startOfDay,
  format,
  parseISO,
  eachDayOfInterval,
} from "date-fns";
import { toZonedTime, formatInTimeZone, fromZonedTime } from "date-fns-tz";
import { vi } from "date-fns/locale";

// =============================================================================
// FOCUS SETTINGS ACTIONS
// =============================================================================

export async function getFocusSettingsAction(): Promise<{
  success: boolean;
  settings?: FocusSettings;
  error?: string;
}> {
  if (isLocalDemoMode()) {
    return {
      success: true,
      settings: {
        user_id: "demo-user-id",
        focus_minutes: 25,
        short_break_minutes: 5,
        long_break_minutes: 15,
        long_break_interval: 4,
        auto_start_breaks: false,
        auto_start_pomodoros: false,
        daily_goal_minutes: 240,
        updated_at: new Date().toISOString(),
      },
    };
  }

  try {
    const supabase = await createClient();
    const {
      data: { user },
      error: userError,
    } = await supabase.auth.getUser();

    if (userError || !user) {
      return { success: false, error: "Bạn chưa đăng nhập." };
    }

    const { data, error } = await supabase
      .from("focus_settings")
      .select("*")
      .eq("user_id", user.id)
      .maybeSingle();

    if (error) {
      return { success: false, error: error.message };
    }

    if (!data) {
      // Create defaults
      const defaultSettings = {
        user_id: user.id,
        focus_minutes: 25,
        short_break_minutes: 5,
        long_break_minutes: 15,
        long_break_interval: 4,
        auto_start_breaks: false,
        auto_start_pomodoros: false,
        daily_goal_minutes: 240,
        updated_at: new Date().toISOString(),
      };

      const { data: created, error: insertError } = await supabase
        .from("focus_settings")
        .insert(defaultSettings)
        .select()
        .single();

      if (insertError) {
        return { success: true, settings: defaultSettings as FocusSettings };
      }

      return { success: true, settings: created as FocusSettings };
    }

    return { success: true, settings: data as FocusSettings };
  } catch (err: any) {
    return { success: false, error: err.message || "Lỗi tải cài đặt Pomodoro." };
  }
}

export async function saveFocusSettingsAction(
  data: FocusSettingsFormData
): Promise<{ success: boolean; settings?: FocusSettings; error?: string }> {
  const parsed = focusSettingsSchema.safeParse(data);
  if (!parsed.success) {
    return {
      success: false,
      error: parsed.error.errors[0]?.message || "Cấu hình Pomodoro không hợp lệ.",
    };
  }
  const validated = parsed.data;

  if (isLocalDemoMode()) {
    return {
      success: true,
      settings: {
        user_id: "demo-user-id",
        ...validated,
        updated_at: new Date().toISOString(),
      },
    };
  }

  try {
    const supabase = await createClient();
    const {
      data: { user },
      error: userError,
    } = await supabase.auth.getUser();

    if (userError || !user) {
      return { success: false, error: "Bạn chưa đăng nhập." };
    }

    const payload = {
      user_id: user.id,
      ...validated,
      updated_at: new Date().toISOString(),
    };

    const { data: updated, error } = await supabase
      .from("focus_settings")
      .upsert(payload)
      .select()
      .single();

    if (error || !updated) {
      return { success: false, error: error?.message || "Không thể lưu cài đặt." };
    }

    revalidatePath("/pomodoro");
    return { success: true, settings: updated as FocusSettings };
  } catch (err: any) {
    return { success: false, error: err.message || "Lỗi lưu cài đặt Pomodoro." };
  }
}

// =============================================================================
// FOCUS SESSIONS & 4gaBOARDS SYNC ACTIONS
// =============================================================================

export async function logFocusSessionAction(
  data: CreateFocusSessionFormData
): Promise<{ success: boolean; session?: FocusSession; error?: string }> {
  if (isLocalDemoMode()) {
    const nowIso = new Date().toISOString();
    return {
      success: true,
      session: {
        id: `demo-sess-${Date.now()}`,
        user_id: "demo-user-id",
        project_id: data.project_id || null,
        card_id: data.card_id || null,
        task_id: data.task_id || null,
        mode: data.mode,
        planned_seconds: data.planned_seconds,
        actual_seconds: data.actual_seconds,
        status: data.status,
        focus_rating: data.focus_rating || null,
        notes: data.notes || null,
        started_at: data.started_at,
        ended_at: data.ended_at || nowIso,
        created_at: nowIso,
      },
    };
  }

  const parsed = createFocusSessionSchema.safeParse(data);
  if (!parsed.success) {
    return {
      success: false,
      error: parsed.error.errors[0]?.message || "Dữ liệu phiên tập trung không hợp lệ.",
    };
  }
  const validated = parsed.data;

  try {
    const supabase = await createClient();
    const {
      data: { user },
      error: userError,
    } = await supabase.auth.getUser();

    if (userError || !user) {
      return { success: false, error: "Bạn chưa đăng nhập." };
    }

    const { data: session, error } = await supabase
      .from("focus_sessions")
      .insert({
        user_id: user.id,
        project_id: validated.project_id || null,
        card_id: validated.card_id || null,
        task_id: validated.task_id || null,
        mode: validated.mode,
        planned_seconds: validated.planned_seconds,
        actual_seconds: validated.actual_seconds,
        status: validated.status,
        focus_rating: validated.focus_rating || null,
        notes: validated.notes || null,
        started_at: validated.started_at,
        ended_at: validated.ended_at || new Date().toISOString(),
      })
      .select()
      .single();

    if (error || !session) {
      return { success: false, error: error?.message || "Không thể lưu phiên tập trung." };
    }

    // Trigger tr_sync_focus_to_card will automatically sync actual_seconds into card stopwatch
    revalidatePath("/pomodoro");
    revalidatePath("/boards");
    revalidatePath("/dashboard");
    return { success: true, session: session as FocusSession };
  } catch (err: any) {
    return { success: false, error: err.message || "Lỗi lưu phiên tập trung." };
  }
}

export async function updateFocusSessionReviewAction(
  sessionId: string,
  review: UpdateFocusSessionReviewData
): Promise<{ success: boolean; error?: string }> {
  const parsedReview = updateFocusSessionReviewSchema.safeParse(review);
  if (!parsedReview.success) {
    return {
      success: false,
      error: parsedReview.error.errors[0]?.message || "Đánh giá không hợp lệ.",
    };
  }

  if (isLocalDemoMode()) {
    return { success: true };
  }

  const parsedId = uuidSchema.safeParse(sessionId);
  if (!parsedId.success) {
    return { success: false, error: "ID phiên tập trung không hợp lệ." };
  }

  try {
    const supabase = await createClient();
    const {
      data: { user },
      error: userError,
    } = await supabase.auth.getUser();

    if (userError || !user) {
      return { success: false, error: "Bạn chưa đăng nhập." };
    }

    const updatePayload: { focus_rating?: number | null; notes?: string | null } = {};
    if (parsedReview.data.focus_rating !== undefined) {
      updatePayload.focus_rating = parsedReview.data.focus_rating;
    }
    if (parsedReview.data.notes !== undefined) {
      updatePayload.notes = parsedReview.data.notes;
    }

    if (Object.keys(updatePayload).length === 0) {
      return { success: true };
    }

    const { error } = await supabase
      .from("focus_sessions")
      .update(updatePayload)
      .eq("id", parsedId.data)
      .eq("user_id", user.id);

    if (error) {
      return { success: false, error: error.message };
    }

    revalidatePath("/pomodoro");
    return { success: true };
  } catch (err: any) {
    return { success: false, error: err.message || "Lỗi lưu đánh giá phiên tập trung." };
  }
}

// =============================================================================
// DISTRACTION PAD & CONVERT TO TASK ACTIONS
// =============================================================================

export async function getDistractionsAction(limit = 20): Promise<{
  success: boolean;
  distractions?: DistractionLog[];
  error?: string;
}> {
  if (isLocalDemoMode()) {
    return { success: true, distractions: [] };
  }

  const safeLimit = Math.max(1, Math.min(100, Math.round(limit || 20)));

  try {
    const supabase = await createClient();
    const {
      data: { user },
      error: userError,
    } = await supabase.auth.getUser();

    if (userError || !user) {
      return { success: false, error: "Bạn chưa đăng nhập." };
    }

    const { data, error } = await supabase
      .from("distraction_logs")
      .select("*")
      .eq("user_id", user.id)
      .order("created_at", { ascending: false })
      .limit(safeLimit);

    if (error) {
      return { success: false, error: error.message };
    }

    return { success: true, distractions: (data || []) as DistractionLog[] };
  } catch (err: any) {
    return { success: false, error: err.message || "Lỗi tải danh sách xao nhãng." };
  }
}

export async function logDistractionAction(
  data: DistractionLogFormData
): Promise<{
  success: boolean;
  distraction?: DistractionLog;
  taskId?: string;
  error?: string;
}> {
  if (isLocalDemoMode()) {
    const parsedDemo = distractionLogSchema
      .omit({ session_id: true })
      .safeParse(data);
    if (!parsedDemo.success) {
      return {
        success: false,
        error: parsedDemo.error.errors[0]?.message || "Nội dung xao nhãng không hợp lệ.",
      };
    }
    const nowIso = new Date().toISOString();
    const taskId = parsedDemo.data.convert_to_task
      ? `demo-task-${Date.now()}`
      : undefined;
    return {
      success: true,
      distraction: {
        id: `demo-dist-${Date.now()}`,
        user_id: "demo-user-id",
        session_id: data.session_id || null,
        content: parsedDemo.data.content,
        converted_to_task_id: taskId || null,
        is_resolved: Boolean(parsedDemo.data.convert_to_task),
        created_at: nowIso,
      },
      taskId,
    };
  }

  const parsed = distractionLogSchema.safeParse(data);
  if (!parsed.success) {
    return {
      success: false,
      error: parsed.error.errors[0]?.message || "Dữ liệu ghi chú xao nhãng không hợp lệ.",
    };
  }
  const validated = parsed.data;

  try {
    const supabase = await createClient();
    const {
      data: { user },
      error: userError,
    } = await supabase.auth.getUser();

    if (userError || !user) {
      return { success: false, error: "Bạn chưa đăng nhập." };
    }

    let createdTaskId: string | null = null;

    if (validated.convert_to_task) {
      const { data: newTask } = await supabase
        .from("tasks")
        .insert({
          user_id: user.id,
          title: validated.content,
          status: "todo",
          priority: "medium",
          estimated_minutes: 15,
          description: "Ghi nhanh từ phiên tập trung Pomodoro",
        })
        .select("id")
        .single();

      if (newTask) {
        createdTaskId = newTask.id;
      }
    }

    const { data: distraction, error } = await supabase
      .from("distraction_logs")
      .insert({
        user_id: user.id,
        session_id: validated.session_id || null,
        content: validated.content,
        converted_to_task_id: createdTaskId,
        is_resolved: Boolean(createdTaskId),
      })
      .select()
      .single();

    if (error || !distraction) {
      return { success: false, error: error?.message || "Không thể lưu ghi chép xao nhãng." };
    }

    revalidatePath("/pomodoro");
    revalidatePath("/calendar");
    revalidatePath("/dashboard");
    revalidatePath("/tasks");
    return {
      success: true,
      distraction: distraction as DistractionLog,
      taskId: createdTaskId || undefined,
    };
  } catch (err: any) {
    return { success: false, error: err.message || "Lỗi ghi lại suy nghĩ xao nhãng." };
  }
}

const distractionContentSchema = z
  .string()
  .trim()
  .min(1, "Nội dung không được để trống")
  .max(500, "Tối đa 500 ký tự");

export async function convertDistractionToTaskAction(
  distractionId: string,
  content: string
): Promise<{ success: boolean; taskId?: string; error?: string }> {
  const parsedContent = distractionContentSchema.safeParse(content);
  if (!parsedContent.success) {
    return {
      success: false,
      error: parsedContent.error.errors[0]?.message || "Nội dung không hợp lệ.",
    };
  }

  try {
    if (isLocalDemoMode()) {
      return {
        success: true,
        taskId: `demo-task-${Date.now()}`,
      };
    }

    const parsedId = uuidSchema.safeParse(distractionId);
    if (!parsedId.success) {
      return { success: false, error: "ID ghi chú không hợp lệ." };
    }

    const supabase = await createClient();
    const {
      data: { user },
      error: userError,
    } = await supabase.auth.getUser();

    if (userError || !user) {
      return { success: false, error: "Bạn chưa đăng nhập." };
    }

    // Verify ownership of distraction row before creating task
    const { data: existingDist, error: distLookupError } = await supabase
      .from("distraction_logs")
      .select("id")
      .eq("id", parsedId.data)
      .eq("user_id", user.id)
      .maybeSingle();

    if (distLookupError || !existingDist) {
      return { success: false, error: "Không tìm thấy ghi chú xao nhãng hợp lệ." };
    }

    const { data: newTask, error: taskError } = await supabase
      .from("tasks")
      .insert({
        user_id: user.id,
        title: parsedContent.data,
        status: "todo",
        priority: "medium",
        estimated_minutes: 15,
        description: "Chuyển từ ghi chép xao nhãng Pomodoro",
      })
      .select("id")
      .single();

    if (taskError || !newTask) {
      return { success: false, error: taskError?.message || "Không thể tạo công việc." };
    }

    const { error: updateErr } = await supabase
      .from("distraction_logs")
      .update({ converted_to_task_id: newTask.id, is_resolved: true })
      .eq("id", parsedId.data)
      .eq("user_id", user.id);

    if (updateErr) {
      return { success: false, error: updateErr.message };
    }

    revalidatePath("/pomodoro");
    revalidatePath("/calendar");
    revalidatePath("/dashboard");
    revalidatePath("/tasks");
    return { success: true, taskId: newTask.id };
  } catch (err: any) {
    return { success: false, error: err.message || "Lỗi chuyển đổi công việc." };
  }
}

// =============================================================================
// DEEP WORK ANALYTICS ACTIONS
// =============================================================================

export async function getFocusAnalyticsAction(days = 7): Promise<{
  success: boolean;
  totalFocusMinutes?: number;
  completedPomodoros?: number;
  totalProjectValueVnd?: number;
  dailyMetrics?: DailyFocusMetric[];
  heatmapMetrics?: Array<{
    date: string;
    focusMinutes: number;
    completedPomodoros: number;
  }>;
  peakHourMetrics?: PeakHourMetric[];
  recentSessions?: FocusSessionWithRelations[];
  error?: string;
}> {
  const safeDays = Math.max(7, Math.min(30, Math.round(days || 7)));

  if (isLocalDemoMode()) {
    return {
      success: true,
      totalFocusMinutes: 75,
      completedPomodoros: 3,
      totalProjectValueVnd: 312500,
      dailyMetrics: [],
      heatmapMetrics: [],
      peakHourMetrics: [],
      recentSessions: [],
    };
  }

  try {
    const supabase = await createClient();
    const {
      data: { user },
      error: userError,
    } = await supabase.auth.getUser();

    if (userError || !user) {
      return { success: false, error: "Bạn chưa đăng nhập." };
    }

    // Read user's IANA timezone so daily & peak-hour buckets align with local time
    const { data: profile } = await supabase
      .from("profiles")
      .select("timezone")
      .eq("id", user.id)
      .maybeSingle();
    const userTz = profile?.timezone || "Asia/Ho_Chi_Minh";

    const zonedNow = toZonedTime(new Date(), userTz);
    const fetchDays = Math.max(safeDays, 84);
    const startDate = fromZonedTime(
      startOfDay(subDays(zonedNow, fetchDays - 1)),
      userTz
    ).toISOString();

    // 1. Fetch sessions
    const { data: sessions, error } = await supabase
      .from("focus_sessions")
      .select(`
        *,
        project:projects(id, name, color, default_hourly_rate),
        card:cards(id, title, stopwatch_total_seconds),
        task:tasks(id, title, status)
      `)
      .eq("user_id", user.id)
      .gte("started_at", startDate)
      .order("started_at", { ascending: false });

    if (error) {
      return { success: false, error: error.message };
    }

    const allSessions = (sessions || []) as unknown as FocusSessionWithRelations[];
    const intervalDays = eachDayOfInterval({
      start: subDays(startOfDay(zonedNow), safeDays - 1),
      end: startOfDay(zonedNow),
    });
    const windowDateSet = new Set(intervalDays.map((d) => format(d, "yyyy-MM-dd")));

    const sessionList: FocusSessionWithRelations[] = [];
    const windowDayBuckets = new Map<
      string,
      { totalSeconds: number; completedPomodoros: number; projectSeconds: Record<string, number> }
    >();
    const peakHourSeconds = new Array<number>(24).fill(0);
    const heatmapBuckets = new Map<
      string,
      { totalSeconds: number; completedPomodoros: number }
    >();

    let totalSeconds = 0;
    let completedPomodoros = 0;
    let totalProjectValueVnd = 0;

    allSessions.forEach((s) => {
      const isWorkMode =
        s.mode === "pomodoro" || s.mode === "deep_work" || s.mode === "stopwatch";
      if (!isWorkMode) return;

      try {
        const parsedStart = parseISO(s.started_at);
        const sDate = formatInTimeZone(parsedStart, userTz, "yyyy-MM-dd");
        const actual = Math.max(0, s.actual_seconds || 0);

        const prevHeat = heatmapBuckets.get(sDate) || {
          totalSeconds: 0,
          completedPomodoros: 0,
        };
        heatmapBuckets.set(sDate, {
          totalSeconds: prevHeat.totalSeconds + actual,
          completedPomodoros:
            prevHeat.completedPomodoros + (s.status === "completed" ? 1 : 0),
        });

        if (!windowDateSet.has(sDate)) return;

        sessionList.push(s);
        totalSeconds += actual;
        if (s.status === "completed") completedPomodoros += 1;

        const hourlyRate = s.project?.default_hourly_rate ?? 0;
        totalProjectValueVnd += Math.round((actual / 3600) * hourlyRate);

        const dayBucket = windowDayBuckets.get(sDate) || {
          totalSeconds: 0,
          completedPomodoros: 0,
          projectSeconds: {},
        };
        dayBucket.totalSeconds += actual;
        if (s.status === "completed") dayBucket.completedPomodoros += 1;
        const pName = s.project?.name || "Khác";
        dayBucket.projectSeconds[pName] = (dayBucket.projectSeconds[pName] || 0) + actual;
        windowDayBuckets.set(sDate, dayBucket);

        const sHour = parseInt(formatInTimeZone(parsedStart, userTz, "H"), 10);
        if (sHour >= 0 && sHour < 24) {
          peakHourSeconds[sHour] += actual;
        }
      } catch {
        // ignore malformed timestamps
      }
    });

    const totalFocusMinutes = Math.round(totalSeconds / 60);

    const dailyMetrics: DailyFocusMetric[] = intervalDays.map((d) => {
      const dateStr = format(d, "yyyy-MM-dd");
      const dayName =
        safeDays <= 7
          ? format(d, "EEE", { locale: vi })
          : format(d, "dd/MM", { locale: vi });
      const b = windowDayBuckets.get(dateStr);
      const projectMinutes: Record<string, number> = {};
      if (b) {
        for (const [pName, secs] of Object.entries(b.projectSeconds)) {
          projectMinutes[pName] = Math.round(secs / 60);
        }
      }
      return {
        date: dateStr,
        dayName,
        focusMinutes: b ? Math.round(b.totalSeconds / 60) : 0,
        completedPomodoros: b ? b.completedPomodoros : 0,
        projectMinutes,
      };
    });

    const heatmapInterval = eachDayOfInterval({
      start: subDays(startOfDay(zonedNow), 83),
      end: startOfDay(zonedNow),
    });
    const heatmapMetrics = heatmapInterval.map((d) => {
      const dateStr = format(d, "yyyy-MM-dd");
      const entry = heatmapBuckets.get(dateStr);
      return {
        date: dateStr,
        focusMinutes: entry ? Math.round(entry.totalSeconds / 60) : 0,
        completedPomodoros: entry ? entry.completedPomodoros : 0,
      };
    });

    const peakHourMetrics: PeakHourMetric[] = Array.from({ length: 24 }, (_, hour) => ({
      hour,
      hourLabel: `${hour.toString().padStart(2, "0")}:00`,
      totalMinutes: Math.round(peakHourSeconds[hour] / 60),
    }));

    return {
      success: true,
      totalFocusMinutes,
      completedPomodoros,
      totalProjectValueVnd,
      dailyMetrics,
      heatmapMetrics,
      peakHourMetrics,
      recentSessions: sessionList.slice(0, 15),
    };
  } catch (err: any) {
    return { success: false, error: err.message || "Lỗi tính toán thống kê tập trung." };
  }
}

export async function startInProgressFocusSessionAction(
  data: Omit<CreateFocusSessionFormData, "actual_seconds" | "status" | "ended_at" | "focus_rating">
): Promise<{
  success: boolean;
  session?: FocusSession;
  error?: string;
}> {
  if (isLocalDemoMode()) {
    const nowIso = new Date().toISOString();
    return {
      success: true,
      session: {
        id: `demo-session-${Date.now()}`,
        user_id: "demo-user-id",
        project_id: data.project_id || null,
        card_id: data.card_id || null,
        task_id: data.task_id || null,
        mode: data.mode,
        planned_seconds: data.planned_seconds,
        actual_seconds: 0,
        status: "in_progress",
        focus_rating: null,
        notes: data.notes || null,
        started_at: data.started_at || nowIso,
        ended_at: null,
        created_at: nowIso,
      },
    };
  }

  const parsed = createFocusSessionSchema.safeParse({
    ...data,
    actual_seconds: 0,
    status: "in_progress",
    ended_at: null,
  });
  if (!parsed.success) {
    return {
      success: false,
      error: parsed.error.errors[0]?.message || "Dữ liệu phiên tập trung không hợp lệ.",
    };
  }
  const validated = parsed.data;

  try {
    const supabase = await createClient();
    const {
      data: { user },
      error: userError,
    } = await supabase.auth.getUser();

    if (userError || !user) {
      return { success: false, error: "Bạn chưa đăng nhập." };
    }

    const { data: session, error } = await supabase
      .from("focus_sessions")
      .insert({
        user_id: user.id,
        project_id: validated.project_id || null,
        card_id: validated.card_id || null,
        task_id: validated.task_id || null,
        mode: validated.mode,
        planned_seconds: validated.planned_seconds,
        actual_seconds: 0,
        status: "in_progress",
        focus_rating: null,
        notes: validated.notes || null,
        started_at: validated.started_at,
        ended_at: null,
      })
      .select()
      .single();

    if (error || !session) {
      return { success: false, error: error?.message || "Không thể khởi tạo phiên tập trung." };
    }

    return { success: true, session: session as FocusSession };
  } catch (err: any) {
    return { success: false, error: err.message || "Lỗi khởi tạo phiên tập trung." };
  }
}

export async function completeInProgressFocusSessionAction(
  sessionId: string,
  data: {
    actual_seconds: number;
    status: "completed" | "interrupted";
    ended_at?: string;
    notes?: string | null;
  }
): Promise<{
  success: boolean;
  session?: FocusSession;
  error?: string;
}> {
  if (isLocalDemoMode()) {
    return { success: true };
  }

  const idParsed = uuidSchema.safeParse(sessionId);
  if (!idParsed.success) {
    return { success: false, error: "ID phiên tập trung không hợp lệ." };
  }

  try {
    const supabase = await createClient();
    const {
      data: { user },
      error: userError,
    } = await supabase.auth.getUser();

    if (userError || !user) {
      return { success: false, error: "Bạn chưa đăng nhập." };
    }

    const safeActual = Math.max(0, Math.min(86400, Math.round(data.actual_seconds)));
    const { data: updated, error } = await supabase
      .from("focus_sessions")
      .update({
        actual_seconds: safeActual,
        status: data.status,
        ended_at: data.ended_at || new Date().toISOString(),
        ...(data.notes !== undefined ? { notes: data.notes?.trim() || null } : {}),
      })
      .eq("id", idParsed.data)
      .eq("user_id", user.id)
      .select()
      .maybeSingle();

    if (error || !updated) {
      return { success: false, error: error?.message || "Không tìm thấy phiên để cập nhật." };
    }

    revalidatePath("/pomodoro");
    revalidatePath("/boards");
    revalidatePath("/dashboard");
    revalidatePath("/calendar");
    return { success: true, session: updated as FocusSession };
  } catch (err: any) {
    return { success: false, error: err.message || "Lỗi hoàn tất phiên tập trung." };
  }
}

export async function getFocusSessionsForRangeAction(
  startIso: string,
  endIso: string
): Promise<{
  success: boolean;
  sessions?: FocusSession[];
  error?: string;
}> {
  if (isLocalDemoMode()) {
    return { success: true, sessions: [] };
  }

  try {
    const supabase = await createClient();
    const {
      data: { user },
      error: userError,
    } = await supabase.auth.getUser();

    if (userError || !user) {
      return { success: false, error: "Bạn chưa đăng nhập." };
    }

    const { data, error } = await supabase
      .from("focus_sessions")
      .select("*")
      .eq("user_id", user.id)
      .eq("status", "completed")
      .in("mode", ["pomodoro", "deep_work", "stopwatch"])
      .gte("started_at", startIso)
      .lte("started_at", endIso)
      .order("started_at", { ascending: true })
      .limit(200);

    if (error) {
      return { success: false, error: error.message };
    }

    return { success: true, sessions: (data || []) as FocusSession[] };
  } catch (err: any) {
    return { success: false, error: err.message || "Lỗi tải nhật ký tập trung." };
  }
}

