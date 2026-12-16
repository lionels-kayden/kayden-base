"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { isLocalDemoMode } from "@/lib/demo-mode";
import {
  MultiIntentVoiceInputSchema,
  MultiIntentExecutePayloadSchema,
  GoogleCalendarSyncSchema,
  GenerateBriefingSchema,
  TelegramTestMessageSchema,
  GoogleDriveTrashSchema,
} from "./schemas";
import {
  parseMultiIntentVoiceCommand,
  executeMultiIntentActions,
} from "./voice-intent-router";
import {
  ensureUserDriveHierarchy,
  getUserDriveFolderTree,
  trashGoogleDriveFile,
  DriveFolderTreeItem,
} from "./google-drive-service";
import { syncGoogleCalendar, CalendarSyncResult } from "./google-calendar-service";
import {
  generateMorningBriefing,
  generateWeeklyReview,
  dispatchTelegramMessage,
} from "./briefing-generator";
import {
  isWebPushConfigured,
  sendWebPushNotification,
  type StoredWebPushSubscription,
} from "@/lib/notifications/web-push";
import {
  MultiIntentParsedAction,
  MultiIntentExecutionResult,
  AIBriefing,
  UserDriveFolder,
  BriefingType,
} from "@/types/database.types";
import { format, subDays, subWeeks } from "date-fns";

const DEMO_USER_ID = "00000000-0000-0000-0000-000000000000";

/**
 * Resolves the authenticated user id.
 * Strictly fails closed (returns null) outside Local Demo Mode.
 */
async function getCurrentUserId(): Promise<string | null> {
  if (isLocalDemoMode()) {
    return DEMO_USER_ID;
  }

  const supabase = await createClient();
  const {
    data: { user },
    error,
  } = await supabase.auth.getUser();

  if (error || !user?.id) return null;
  return user.id;
}

function buildDemoBriefing(type: BriefingType): AIBriefing {
  const now = new Date();
  if (type === "weekly_review") {
    const title = `Báo cáo Tổng kết Tuần (${format(subWeeks(now, 1), "dd/MM")} - ${format(now, "dd/MM/yyyy")})`;
    return {
      id: `demo_weekly_${format(now, "yyyyMMdd")}`,
      user_id: DEMO_USER_ID,
      briefing_type: "weekly_review",
      title,
      summary_markdown: `## 📊 Tổng Kết Tuần (Chế độ Demo)

Chào **bạn**, tuần vừa qua bạn đã duy trì nhịp độ làm việc ổn định!

### 🏆 Thành Tựu Nổi Bật
- **Thời lượng Deep Work:** **6 giờ 15 phút** tập trung trên Pomodoro Studio.
- **Kỷ luật thói quen:** Duy trì chuỗi thói quen tích cực mỗi ngày.

### 🎯 Chiến Lược Tuần Mới
1. Rà soát lại mục tiêu trọng tâm trên 4gaBoards.
2. Khoá trước các khung giờ Time-Blocking buổi sáng cho công việc khó nhất.
3. Kiểm tra ngân sách và các khoản chi định kỳ.`,
      top_priorities: [] as any,
      metrics_snapshot: {
        date: format(now, "yyyy-MM-dd"),
        today_events_count: 0,
        pending_cards_count: 4,
        overdue_cards_count: 0,
        active_habits_count: 3,
        habits_completed_today: 2,
        monthly_budget_spent: 2450000,
        monthly_budget_limit: 15000000,
        primary_currency: "VND",
        focus_minutes_yesterday: 375,
      } as any,
      audio_summary_url: null,
      sent_channels: ["in_app"],
      is_read: false,
      created_at: now.toISOString(),
    };
  }

  const title = `Bản tin sáng ${format(now, "dd/MM/yyyy")} - Sẵn sàng bứt phá`;
  return {
    id: `demo_morning_${format(now, "yyyyMMdd")}`,
    user_id: DEMO_USER_ID,
    briefing_type: "morning_briefing",
    title,
    summary_markdown: `## ☀️ Chào buổi sáng!

Chúc bạn một ngày làm việc tập trung và hiệu quả.

### 🎯 3 Ưu Tiên Hàng Đầu
1. **Hoàn thiện hạng mục ưu tiên trên 4gaBoards**
2. **Duy trì 2 phiên Deep Work 25 phút trước 12:00**
3. **Điểm danh đầy đủ các thói quen sức khỏe trong ngày**

> *"Kỷ luật là cầu nối giữa mục tiêu và thành tựu."*`,
    top_priorities: [
      {
        id: "demo-prio-1",
        title: "Kiểm tra bảng công việc 4gaBoards",
        type: "card",
        urgency: "high",
        project_name: "Kayden Base",
        action_url: "/boards",
      },
      {
        id: "demo-prio-2",
        title: "Khoá lịch Deep Work trên Calendar",
        type: "event",
        urgency: "medium",
        project_name: "Lịch trình",
        action_url: "/calendar",
      },
      {
        id: "demo-prio-3",
        title: "Duy trì chuỗi thói quen hôm nay",
        type: "habit",
        urgency: "medium",
        action_url: "/habits",
      },
    ] as any,
    metrics_snapshot: {
      date: format(now, "yyyy-MM-dd"),
      today_events_count: 2,
      pending_cards_count: 3,
      overdue_cards_count: 0,
      active_habits_count: 3,
      habits_completed_today: 1,
      monthly_budget_spent: 1850000,
      monthly_budget_limit: 15000000,
      primary_currency: "VND",
      focus_minutes_yesterday: 100,
    } as any,
    audio_summary_url: null,
    sent_channels: ["in_app"],
    is_read: false,
    created_at: now.toISOString(),
  };
}

// =============================================================================
// 1. MULTI-INTENT VOICE-TO-ACTION ACTIONS
// =============================================================================

export async function parseVoiceIntentAction(
  transcript: string
): Promise<{ success: boolean; actions?: MultiIntentParsedAction[]; error?: string }> {
  try {
    const valid = MultiIntentVoiceInputSchema.safeParse({ transcript });
    if (!valid.success) {
      return { success: false, error: valid.error.errors[0]?.message };
    }

    const userId = await getCurrentUserId();
    if (!userId) {
      return { success: false, error: "Bạn chưa đăng nhập." };
    }
    const actions = await parseMultiIntentVoiceCommand(userId, transcript);

    return { success: true, actions };
  } catch (err: any) {
    console.error("[parseVoiceIntentAction] Error:", err);
    return { success: false, error: err.message || "Lỗi phân tích khẩu lệnh" };
  }
}

export async function executeMultiIntentAction(
  actions: MultiIntentParsedAction[]
): Promise<{
  success: boolean;
  results?: MultiIntentExecutionResult[];
  error?: string;
}> {
  try {
    const valid = MultiIntentExecutePayloadSchema.safeParse({ actions });
    if (!valid.success) {
      return { success: false, error: valid.error.errors[0]?.message };
    }

    const userId = await getCurrentUserId();
    if (!userId) {
      return { success: false, error: "Bạn chưa đăng nhập." };
    }
    const results = await executeMultiIntentActions(userId, actions);

    // Revalidate affected pages
    revalidatePath("/dashboard");
    revalidatePath("/boards");
    revalidatePath("/calendar");
    revalidatePath("/tasks");
    revalidatePath("/finance");
    revalidatePath("/habits");
    revalidatePath("/network");
    revalidatePath("/notes");

    return { success: true, results };
  } catch (err: any) {
    console.error("[executeMultiIntentAction] Error:", err);
    return { success: false, error: err.message || "Lỗi thực thi chuỗi hành động" };
  }
}

// =============================================================================
// 2. GOOGLE DRIVE HIERARCHY ACTIONS
// =============================================================================

export async function ensureDriveHierarchyAction(): Promise<{
  success: boolean;
  folders?: UserDriveFolder[];
  isMock?: boolean;
  message?: string;
  error?: string;
}> {
  try {
    const userId = await getCurrentUserId();
    if (!userId) {
      return { success: false, error: "Bạn chưa đăng nhập." };
    }
    const res = await ensureUserDriveHierarchy(userId);
    revalidatePath("/settings");
    revalidatePath("/dashboard");
    return {
      success: res.success,
      folders: res.folders,
      isMock: res.isMock,
      message: res.message,
    };
  } catch (err: any) {
    console.error("[ensureDriveHierarchyAction] Error:", err);
    return { success: false, error: err.message || "Lỗi khởi tạo thư mục Google Drive" };
  }
}

export async function getDriveFolderHierarchyAction(): Promise<{
  success: boolean;
  tree?: DriveFolderTreeItem[];
  error?: string;
}> {
  try {
    const userId = await getCurrentUserId();
    if (!userId) {
      return { success: false, error: "Bạn chưa đăng nhập." };
    }
    const tree = await getUserDriveFolderTree(userId);
    return { success: true, tree };
  } catch (err: any) {
    console.error("[getDriveFolderHierarchyAction] Error:", err);
    return { success: false, error: err.message || "Lỗi tải cấu trúc thư mục Google Drive" };
  }
}

export async function trashDriveFileAction(
  fileId: string
): Promise<{ success: boolean; message?: string; error?: string }> {
  try {
    const valid = GoogleDriveTrashSchema.safeParse({ fileId });
    if (!valid.success) {
      return { success: false, error: valid.error.errors[0]?.message };
    }

    const userId = await getCurrentUserId();
    if (!userId) {
      return { success: false, error: "Bạn chưa đăng nhập." };
    }
    const res = await trashGoogleDriveFile(userId, fileId);
    return { success: res.success, message: res.message };
  } catch (err: any) {
    return { success: false, error: err.message || "Lỗi chuyển tệp vào thùng rác Drive" };
  }
}

// =============================================================================
// 3. GOOGLE CALENDAR ACTIONS
// =============================================================================

export async function syncGoogleCalendarAction(
  direction: "push" | "pull" | "both" = "both"
): Promise<CalendarSyncResult> {
  try {
    const valid = GoogleCalendarSyncSchema.safeParse({ direction });
    if (!valid.success) {
      return {
        success: false,
        isMock: false,
        pushedCount: 0,
        pulledCount: 0,
        message: valid.error.errors[0]?.message || "Tham số không hợp lệ",
      };
    }

    const userId = await getCurrentUserId();
    if (!userId) {
      return {
        success: false,
        isMock: false,
        pushedCount: 0,
        pulledCount: 0,
        message: "Bạn chưa đăng nhập.",
      };
    }
    const res = await syncGoogleCalendar(userId, { direction });

    revalidatePath("/calendar");
    revalidatePath("/dashboard");

    return res;
  } catch (err: any) {
    console.error("[syncGoogleCalendarAction] Error:", err);
    return {
      success: false,
      isMock: false,
      pushedCount: 0,
      pulledCount: 0,
      message: err.message || "Lỗi đồng bộ Google Calendar",
    };
  }
}

// =============================================================================
// 4. AI BRIEFING & NOTIFICATION ACTIONS
// =============================================================================

export async function generateBriefingAction(
  type: BriefingType = "morning_briefing"
): Promise<{ success: boolean; briefing?: AIBriefing; error?: string }> {
  try {
    const valid = GenerateBriefingSchema.safeParse({ briefingType: type });
    if (!valid.success) {
      return { success: false, error: valid.error.errors[0]?.message };
    }

    if (isLocalDemoMode()) {
      return { success: true, briefing: buildDemoBriefing(type) };
    }

    const userId = await getCurrentUserId();
    if (!userId) {
      return { success: false, error: "Bạn chưa đăng nhập." };
    }

    const briefing =
      type === "weekly_review"
        ? await generateWeeklyReview(userId)
        : await generateMorningBriefing(userId);

    revalidatePath("/dashboard");
    return { success: true, briefing };
  } catch (err: any) {
    console.error("[generateBriefingAction] Error:", err);
    return { success: false, error: err.message || "Lỗi khởi tạo bản tin AI" };
  }
}

export async function getLatestBriefingAction(
  type?: BriefingType
): Promise<{ success: boolean; briefing?: AIBriefing; error?: string }> {
  try {
    if (isLocalDemoMode()) {
      return { success: true, briefing: buildDemoBriefing(type || "morning_briefing") };
    }

    const userId = await getCurrentUserId();
    if (!userId) {
      return { success: false, error: "Bạn chưa đăng nhập." };
    }
    const supabase = await createClient();

    let query = supabase
      .from("ai_briefings")
      .select("*")
      .eq("user_id", userId)
      .order("created_at", { ascending: false })
      .limit(1);

    if (type) {
      query = query.eq("briefing_type", type);
    }

    const { data: briefings, error } = await query;

    if (error) throw error;

    if (briefings && briefings.length > 0) {
      return { success: true, briefing: briefings[0] as AIBriefing };
    }

    // If none exists, auto-generate the requested briefing type
    const newBriefing =
      type === "weekly_review"
        ? await generateWeeklyReview(userId)
        : await generateMorningBriefing(userId);
    return { success: true, briefing: newBriefing };
  } catch (err: any) {
    console.error("[getLatestBriefingAction] Error:", err);
    return { success: false, error: err.message || "Lỗi tải bản tin AI mới nhất" };
  }
}

export async function markBriefingAsReadAction(
  briefingId: string
): Promise<{ success: boolean; error?: string }> {
  try {
    if (
      isLocalDemoMode() ||
      briefingId.startsWith("demo_") ||
      briefingId.startsWith("temp_")
    ) {
      return { success: true };
    }

    const userId = await getCurrentUserId();
    if (!userId) {
      return { success: false, error: "Bạn chưa đăng nhập." };
    }
    const supabase = await createClient();

    const { error } = await supabase
      .from("ai_briefings")
      .update({ is_read: true })
      .eq("id", briefingId)
      .eq("user_id", userId);

    if (error) throw error;
    revalidatePath("/dashboard");
    return { success: true };
  } catch (err: any) {
    return { success: false, error: err.message || "Lỗi cập nhật trạng thái bản tin" };
  }
}

export async function sendTestTelegramNotificationAction(): Promise<{
  success: boolean;
  message?: string;
  error?: string;
}> {
  try {
    const fixedSystemMsg =
      "🔔 *Thử nghiệm kết nối Telegram Bot thành công!*\nKayden Base sẵn sàng gửi thông báo.";

    if (isLocalDemoMode()) {
      return {
        success: true,
        message: "[Mô phỏng Demo] Đã gửi thử thông báo Telegram thành công!",
      };
    }

    const userId = await getCurrentUserId();
    if (!userId) {
      return { success: false, error: "Bạn chưa đăng nhập." };
    }
    const res = await dispatchTelegramMessage(userId, fixedSystemMsg);

    return {
      success: res.success,
      message: res.message,
      error: res.success ? undefined : res.message,
    };
  } catch (err: any) {
    return { success: false, error: err.message || "Lỗi gửi thông báo Telegram" };
  }
}

export async function sendBriefingToTelegramAction(
  briefingId: string
): Promise<{ success: boolean; message?: string; error?: string }> {
  try {
    if (isLocalDemoMode()) {
      return {
        success: true,
        message: "[Mô phỏng Demo] Đã chuyển tiếp bản tin tới Telegram của bạn!",
      };
    }

    if (briefingId.startsWith("mock_") || briefingId.startsWith("temp_")) {
      return {
        success: false,
        error:
          "Bản tin tạm thời chưa được lưu vào cơ sở dữ liệu nên chưa thể gửi qua Telegram. Vui lòng tạo lại bản tin.",
      };
    }

    const userId = await getCurrentUserId();
    if (!userId) {
      return { success: false, error: "Bạn chưa đăng nhập." };
    }

    const supabase = await createClient();
    const { data: row, error } = await supabase
      .from("ai_briefings")
      .select("title, summary_markdown")
      .eq("id", briefingId)
      .eq("user_id", userId)
      .single();

    if (error || !row) {
      return { success: false, error: "Không tìm thấy bản tin hợp lệ." };
    }

    const msg = `☀️ *${row.title}*\n\n${(row.summary_markdown || "").slice(0, 3500)}`;
    const res = await dispatchTelegramMessage(userId, msg);

    return {
      success: res.success,
      message: res.message,
      error: res.success ? undefined : res.message,
    };
  } catch (err: any) {
    return { success: false, error: err.message || "Lỗi gửi bản tin qua Telegram" };
  }
}

export interface AiTokenUsageStats {
  totalPromptTokens: number;
  totalCompletionTokens: number;
  totalTokens: number;
  callCount: number;
  estimatedCostUsd: number;
  byTaskType: Array<{
    taskType: string;
    tokens: number;
    calls: number;
  }>;
  recentLogs: Array<{
    id: string;
    provider: string;
    model: string;
    taskType: string;
    totalTokens: number;
    createdAt: string;
  }>;
}

function estimateTokenCostUsd(
  model: string,
  promptTokens: number,
  completionTokens: number
): number {
  const m = model.toLowerCase();
  // Blended per-1M rates aligned with current Gemini/OpenAI/Anthropic public tiers
  let inPerM = 0.15;
  let outPerM = 0.6;
  if (m.includes("pro") || m.includes("sonnet") || m.includes("gpt-4o") && !m.includes("mini")) {
    inPerM = 2.5;
    outPerM = 10.0;
  } else if (m.includes("embedding")) {
    inPerM = 0.02;
    outPerM = 0.0;
  }
  return (promptTokens / 1_000_000) * inPerM + (completionTokens / 1_000_000) * outPerM;
}

export async function getAiTokenUsageStatsAction(
  days = 30
): Promise<{ success: boolean; stats?: AiTokenUsageStats; error?: string }> {
  if (isLocalDemoMode()) {
    const now = new Date();
    return {
      success: true,
      stats: {
        totalPromptTokens: 42_850,
        totalCompletionTokens: 11_420,
        totalTokens: 54_270,
        callCount: 28,
        estimatedCostUsd: 0.031,
        byTaskType: [
          { taskType: "fast_nlp", tokens: 18_400, calls: 12 },
          { taskType: "deep_reasoning", tokens: 24_200, calls: 6 },
          { taskType: "vision_ocr", tokens: 8_950, calls: 4 },
          { taskType: "embedding", tokens: 2_720, calls: 6 },
        ],
        recentLogs: [
          {
            id: "demo-ai-1",
            provider: "google",
            model: "gemini-2.0-flash",
            taskType: "fast_nlp",
            totalTokens: 1420,
            createdAt: now.toISOString(),
          },
          {
            id: "demo-ai-2",
            provider: "google",
            model: "gemini-2.0-flash",
            taskType: "deep_reasoning",
            totalTokens: 4850,
            createdAt: subDays(now, 1).toISOString(),
          },
        ],
      },
    };
  }

  try {
    const userId = await getCurrentUserId();
    if (!userId) {
      return { success: false, error: "Bạn chưa đăng nhập." };
    }

    const sinceIso = subDays(new Date(), Math.max(1, Math.min(365, days))).toISOString();
    const supabase = await createClient();
    const { data, error } = await supabase
      .from("ai_token_logs")
      .select("id, provider, model, prompt_tokens, completion_tokens, total_tokens, task_type, created_at")
      .eq("user_id", userId)
      .gte("created_at", sinceIso)
      .order("created_at", { ascending: false })
      .limit(500);

    if (error) {
      return { success: false, error: error.message };
    }

    const rows = data || [];
    let totalPromptTokens = 0;
    let totalCompletionTokens = 0;
    let totalTokens = 0;
    let estimatedCostUsd = 0;
    const byTaskMap: Record<string, { tokens: number; calls: number }> = {};

    for (const r of rows) {
      const p = r.prompt_tokens || 0;
      const c = r.completion_tokens || 0;
      const tot = r.total_tokens || p + c;
      totalPromptTokens += p;
      totalCompletionTokens += c;
      totalTokens += tot;
      estimatedCostUsd += estimateTokenCostUsd(r.model || "", p, c);
      const tType = r.task_type || "fast_nlp";
      if (!byTaskMap[tType]) byTaskMap[tType] = { tokens: 0, calls: 0 };
      byTaskMap[tType].tokens += tot;
      byTaskMap[tType].calls += 1;
    }

    return {
      success: true,
      stats: {
        totalPromptTokens,
        totalCompletionTokens,
        totalTokens,
        callCount: rows.length,
        estimatedCostUsd: Number(estimatedCostUsd.toFixed(4)),
        byTaskType: Object.entries(byTaskMap)
          .map(([taskType, v]) => ({ taskType, tokens: v.tokens, calls: v.calls }))
          .sort((a, b) => b.tokens - a.tokens),
        recentLogs: rows.slice(0, 12).map((r) => ({
          id: r.id,
          provider: r.provider,
          model: r.model,
          taskType: r.task_type,
          totalTokens: r.total_tokens || (r.prompt_tokens || 0) + (r.completion_tokens || 0),
          createdAt: r.created_at,
        })),
      },
    };
  } catch (err: any) {
    return { success: false, error: err.message || "Lỗi tải thống kê AI Token." };
  }
}

export async function sendTestWebPushAction(): Promise<{
  success: boolean;
  message: string;
}> {
  if (isLocalDemoMode()) {
    return {
      success: true,
      message: "Chế độ Demo: sử dụng Notification API trực tiếp trên trình duyệt.",
    };
  }

  try {
    const userId = await getCurrentUserId();
    if (!userId) {
      return { success: false, message: "Bạn chưa đăng nhập." };
    }

    if (!isWebPushConfigured()) {
      return {
        success: false,
        message: "Server chưa cấu hình VAPID Keys (NEXT_PUBLIC_VAPID_PUBLIC_KEY / VAPID_PRIVATE_KEY).",
      };
    }

    const supabase = await createClient();
    const { data: prof } = await supabase
      .from("profiles")
      .select("push_subscription")
      .eq("id", userId)
      .single();

    const sub = prof?.push_subscription as unknown as StoredWebPushSubscription | null;
    if (!sub?.endpoint || !sub?.keys?.p256dh || !sub?.keys?.auth) {
      return {
        success: false,
        message: "Chưa tìm thấy đăng ký Web Push cho thiết bị này. Hãy bấm 'Bật thông báo đẩy' trước.",
      };
    }

    const res = await sendWebPushNotification(sub, {
      title: "Kayden Base",
      body: "Thông báo đẩy PWA (Web Push) đã hoạt động bình thường!",
      url: "/dashboard",
      tag: "workspace-os-test",
    });

    if (res.expired) {
      await supabase
        .from("profiles")
        .update({ push_subscription: null })
        .eq("id", userId);
      return {
        success: false,
        message: "Đăng ký Push trên trình duyệt đã hết hạn, vui lòng bật lại.",
      };
    }

    if (!res.ok) {
      return { success: false, message: res.error || "Không thể gửi Web Push." };
    }

    return { success: true, message: "Đã gửi Web Push kiểm thử thành công!" };
  } catch (err: unknown) {
    return {
      success: false,
      message: err instanceof Error ? err.message : "Lỗi gửi Web Push.",
    };
  }
}

