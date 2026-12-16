import "server-only";
import { generateText } from "ai";
import { getAIModel } from "@/lib/ai/gateway";
import { createAdminClient } from "@/lib/supabase/server";
import { getServerSecuritySettings } from "@/lib/security/module-lock";
import {
  AIBriefing,
  BriefingMetricsSnapshot,
  BriefingPriorityItem,
  BriefingType,
} from "@/types/database.types";
import { subDays, subWeeks } from "date-fns";
import { formatInTimeZone, fromZonedTime } from "date-fns-tz";
import { parseMultiIntentVoiceCommand, executeMultiIntentActions } from "./voice-intent-router";
import {
  isWebPushConfigured,
  sendWebPushNotification,
  type StoredWebPushSubscription,
} from "@/lib/notifications/web-push";

const DEFAULT_TIMEZONE = "Asia/Ho_Chi_Minh";

function getZonedDayBounds(dateObj: Date, timeZone: string) {
  const dateStr = formatInTimeZone(dateObj, timeZone, "yyyy-MM-dd");
  return {
    dateStr,
    startIso: fromZonedTime(`${dateStr}T00:00:00.000`, timeZone).toISOString(),
    endIso: fromZonedTime(`${dateStr}T23:59:59.999`, timeZone).toISOString(),
  };
}

function getZonedMonthBounds(dateObj: Date, timeZone: string) {
  const year = Number(formatInTimeZone(dateObj, timeZone, "yyyy"));
  const month = Number(formatInTimeZone(dateObj, timeZone, "MM"));
  const lastDay = new Date(year, month, 0).getDate();
  const ym = `${year}-${String(month).padStart(2, "0")}`;
  return {
    startIso: fromZonedTime(`${ym}-01T00:00:00.000`, timeZone).toISOString(),
    endIso: fromZonedTime(
      `${ym}-${String(lastDay).padStart(2, "0")}T23:59:59.999`,
      timeZone
    ).toISOString(),
  };
}

async function getUserAccessibleProjectIds(
  supabase: ReturnType<typeof createAdminClient>,
  userId: string
): Promise<string[]> {
  const [ownedRes, memberRes] = await Promise.all([
    supabase.from("projects").select("id").eq("owner_id", userId),
    supabase.from("project_members").select("project_id").eq("user_id", userId),
  ]);

  return Array.from(
    new Set([
      ...(ownedRes.data || []).map((p) => p.id),
      ...(memberRes.data || []).map((m) => m.project_id),
    ])
  );
}

/**
 * Generates an executive AI Morning Briefing.
 * Aggregates calendar events, overdue/due cards, habits, yesterday's focus, and budget status.
 */
export async function generateMorningBriefing(
  userId: string,
  targetDate?: string,
  options?: { skipTelegramDispatch?: boolean }
): Promise<AIBriefing> {
  const supabase = createAdminClient();
  const dateObj = targetDate ? new Date(targetDate) : new Date();

  // Fetch profile, security settings & accessible projects first so all queries are timezone-aware and tenant-isolated
  const [profileRes, securitySettings, accessibleProjectIds] = await Promise.all([
    supabase
      .from("profiles")
      .select("full_name, default_currency, timezone, notification_channels, push_subscription")
      .eq("id", userId)
      .single(),
    getServerSecuritySettings(userId),
    getUserAccessibleProjectIds(supabase, userId),
  ]);

  const profile = profileRes.data;
  const tz = profile?.timezone || DEFAULT_TIMEZONE;
  const financeProtected = Boolean(
    securitySettings.security_pin_hash && securitySettings.lock_finance_module
  );

  const todayBounds = getZonedDayBounds(dateObj, tz);
  const yesterdayBounds = getZonedDayBounds(subDays(dateObj, 1), tz);
  const monthBounds = getZonedMonthBounds(dateObj, tz);

  const todayStr = todayBounds.dateStr;
  const todayStart = todayBounds.startIso;
  const todayEnd = todayBounds.endIso;
  const yesterdayStart = yesterdayBounds.startIso;
  const yesterdayEnd = yesterdayBounds.endIso;
  const monthStart = monthBounds.startIso;
  const monthEnd = monthBounds.endIso;

  // Build tenant-scoped cards query
  const cardsPromise =
    accessibleProjectIds.length > 0
      ? supabase
        .from("cards")
        .select("id, title, priority, due_date, project_id, projects(name)")
        .eq("is_completed", false)
        .not("due_date", "is", null)
        .lte("due_date", todayEnd)
        .or(
          `creator_id.eq.${userId},project_id.in.(${accessibleProjectIds.join(",")})`
        )
        .order("due_date", { ascending: true })
      : supabase
        .from("cards")
        .select("id, title, priority, due_date, project_id, projects(name)")
        .eq("creator_id", userId)
        .eq("is_completed", false)
        .not("due_date", "is", null)
        .lte("due_date", todayEnd)
        .order("due_date", { ascending: true });

  // 1. Fetch cross-module metrics in parallel
  const [
    eventsRes,
    cardsRes,
    tasksRes,
    focusRes,
    habitsRes,
    habitLogsRes,
    txRes,
    categoriesRes,
  ] = await Promise.all([
    // Today's calendar events (overlap check supports multi-day & all-day events)
    supabase
      .from("calendar_events")
      .select("id, title, start_time, end_time, location")
      .eq("user_id", userId)
      .gte("end_time", todayStart)
      .lte("start_time", todayEnd)
      .order("start_time", { ascending: true }),

    cardsPromise,

    // Personal tasks
    supabase
      .from("tasks")
      .select("id, title, priority, due_date, status")
      .eq("user_id", userId)
      .neq("status", "done")
      .lte("due_date", todayEnd),

    // Yesterday's focus sessions
    supabase
      .from("focus_sessions")
      .select("actual_seconds")
      .eq("user_id", userId)
      .eq("status", "completed")
      .gte("started_at", yesterdayStart)
      .lte("started_at", yesterdayEnd),

    // Active habits
    supabase
      .from("habits")
      .select("id, title, target_count, current_streak")
      .eq("user_id", userId)
      .eq("is_archived", false),

    // Today's habit logs
    supabase
      .from("habit_logs")
      .select("habit_id, count")
      .eq("user_id", userId)
      .eq("completed_date", todayStr),

    // Monthly expenses (skip if Finance module is PIN-locked)
    financeProtected
      ? Promise.resolve({ data: [] as any[] })
      : supabase
        .from("transactions")
        .select("amount_in_vnd")
        .eq("user_id", userId)
        .eq("type", "expense")
        .gte("transaction_date", monthStart)
        .lte("transaction_date", monthEnd),

    // Monthly category limits (skip if Finance module is PIN-locked)
    financeProtected
      ? Promise.resolve({ data: [] as any[] })
      : supabase
        .from("finance_categories")
        .select("monthly_budget_limit")
        .eq("type", "expense")
        .or(`is_system.eq.true,user_id.eq.${userId}`)
        .not("monthly_budget_limit", "is", null),
  ]);

  const events = eventsRes.data || [];
  const cards = cardsRes.data || [];
  const tasks = tasksRes.data || [];
  const focusSessions = focusRes.data || [];
  const habits = habitsRes.data || [];
  const habitLogs = habitLogsRes.data || [];
  const transactions = txRes.data || [];
  const categories = categoriesRes.data || [];

  // Compute metrics
  const totalFocusSecondsYesterday = focusSessions.reduce((acc, s) => acc + (s.actual_seconds || 0), 0);
  const totalFocusMinutesYesterday = Math.round(totalFocusSecondsYesterday / 60);

  const overdueCardsCount = cards.filter((c) => c.due_date && new Date(c.due_date) < new Date(todayStart)).length;
  const pendingCardsCount = cards.length + tasks.length;

  const totalSpentVnd = transactions.reduce((acc, t) => acc + (t.amount_in_vnd || 0), 0);
  const totalBudgetLimitVnd = financeProtected
    ? 0
    : categories.reduce((acc, c) => acc + (c.monthly_budget_limit || 0), 0) || 15_000_000;

  const logCountByHabitId = new Map<string, number>();
  for (const l of habitLogs) {
    logCountByHabitId.set(
      l.habit_id,
      (logCountByHabitId.get(l.habit_id) || 0) + (Number(l.count) || 0)
    );
  }
  const habitsCompletedToday = habits.filter(
    (h) => (logCountByHabitId.get(h.id) || 0) >= (h.target_count || 1)
  ).length;

  const snapshot: BriefingMetricsSnapshot = {
    date: todayStr,
    today_events_count: events.length,
    pending_cards_count: pendingCardsCount,
    overdue_cards_count: overdueCardsCount,
    active_habits_count: habits.length,
    habits_completed_today: habitsCompletedToday,
    monthly_budget_spent: totalSpentVnd,
    monthly_budget_limit: totalBudgetLimitVnd,
    primary_currency: (profile?.default_currency as any) || "VND",
    focus_minutes_yesterday: totalFocusMinutesYesterday,
  };

  // 2. Synthesize Top 3 Priorities
  const topPriorities: BriefingPriorityItem[] = [];

  // Priority 1: High/Urgent cards or overdue cards
  for (const c of cards) {
    if (topPriorities.length >= 2) break;
    const projName = (c as any).projects?.name || "Dự án";
    topPriorities.push({
      id: c.id,
      title: c.title,
      type: "card",
      urgency: c.priority === "urgent" || c.priority === "high" ? "high" : "medium",
      due_time: c.due_date ? formatInTimeZone(new Date(c.due_date), tz, "HH:mm") : undefined,
      project_name: projName,
      action_url: `/boards`,
    });
  }

  // Priority 2: Key Calendar event
  if (events.length > 0 && topPriorities.length < 3) {
    const firstEvent = events[0];
    topPriorities.push({
      id: firstEvent.id,
      title: firstEvent.title,
      type: "event",
      urgency: "high",
      due_time: formatInTimeZone(new Date(firstEvent.start_time), tz, "HH:mm"),
      project_name: firstEvent.location || "Lịch hẹn",
      action_url: `/calendar`,
    });
  }

  // Priority 3: Habit streak or finance health
  if (topPriorities.length < 3 && habits.length > 0) {
    const topHabit = habits[0];
    topPriorities.push({
      id: topHabit.id,
      title: `Duy trì chuỗi: ${topHabit.title} (${topHabit.current_streak} ngày)`,
      type: "habit",
      urgency: "medium",
      action_url: `/habits`,
    });
  }

  // 3. Generate Vietnamese Markdown Summary
  let summaryMarkdown = "";
  const userName = profile?.full_name || "bạn";

  try {
    const aiResolution = await getAIModel(userId, "deep_reasoning");

    const financeLine = financeProtected
      ? "- Tài chính: Đang bật khóa bảo mật PIN 2 lớp (ẩn số liệu chi tiêu & ngân sách — không nhắc con số cụ thể)."
      : `- Ngân sách tháng: Đã chi tiêu ${totalSpentVnd.toLocaleString("vi-VN")} / ${totalBudgetLimitVnd.toLocaleString("vi-VN")} VND.`;

    const prompt = `Hãy soạn một bản tin "AI Morning Briefing" (Chào buổi sáng & Định hướng ngày mới) cho ${userName}.
Thông tin ngày hôm nay (${formatInTimeZone(dateObj, tz, "dd/MM/yyyy")}):
- Lịch hẹn hôm nay: ${events.length} sự kiện (${events.map((e) => `${e.title} lúc ${formatInTimeZone(new Date(e.start_time), tz, "HH:mm")}`).join(", ") || "Không có cuộc hẹn"}).
- Nhiệm vụ cần làm: ${pendingCardsCount} công việc (${overdueCardsCount} thẻ quá hạn).
- Top ưu tiên: ${topPriorities.map((p) => p.title).join(", ")}.
- Thói quen: ${habitsCompletedToday}/${habits.length} hoàn thành.
- Thời gian tập trung hôm qua (Pomodoro): ${totalFocusMinutesYesterday} phút.
${financeLine}

Yêu cầu định dạng:
- Lời chào tràn đầy năng lượng, phong thái trợ lý điều hành cá nhân thông minh, chu đáo.
- Sử dụng Markdown chuyên nghiệp (tiêu đề, bullet points, emoji hợp lý).
- Nêu rõ 3 điều quan trọng nhất phải hoàn thành trước 12:00 và trước 18:00.
- Lời khuyên tập trung / động lực ngắn gọn kết bài.`;

    const aiRes = await generateText({
      model: aiResolution.model,
      prompt,
      temperature: 0.3,
    });

    summaryMarkdown = aiRes.text.trim();
  } catch (err: any) {
    console.warn("[BriefingGenerator] AI generation fallback to deterministic briefing:", err.message);
    summaryMarkdown = generateDeterministicMorningBriefingText(
      userName,
      snapshot,
      topPriorities,
      events,
      tz,
      financeProtected
    );
  }

  // 4. Save to ai_briefings
  const title = `Bản tin sáng ${formatInTimeZone(dateObj, tz, "dd/MM/yyyy")} - Sẵn sàng bứt phá`;

  const { data: savedBriefing, error: saveErr } = await supabase
    .from("ai_briefings")
    .insert({
      user_id: userId,
      briefing_type: "morning_briefing" as BriefingType,
      title,
      summary_markdown: summaryMarkdown,
      top_priorities: topPriorities as any,
      metrics_snapshot: snapshot as any,
      sent_channels: ["in_app"],
      is_read: false,
    })
    .select("*")
    .single();

  if (saveErr) {
    console.error("[BriefingGenerator] Error saving briefing to DB:", saveErr);
  }

  const resultBriefing = (savedBriefing as AIBriefing) || {
    id: `temp_briefing_${Date.now()}`,
    user_id: userId,
    briefing_type: "morning_briefing",
    title,
    summary_markdown: summaryMarkdown,
    top_priorities: topPriorities as any,
    metrics_snapshot: snapshot as any,
    audio_summary_url: null,
    sent_channels: ["in_app"],
    is_read: false,
    created_at: new Date().toISOString(),
  };

  // 5. Dispatch to Telegram & Web Push if enabled
  const channelsList = Array.isArray(profile?.notification_channels)
    ? profile.notification_channels
    : [];
  const telegramChannelEnabled = channelsList.includes("telegram");
  const pushChannelEnabled = channelsList.includes("push");
  const dispatchedChannels: string[] = ["in_app"];

  if (!options?.skipTelegramDispatch && securitySettings.telegram_chat_id && telegramChannelEnabled) {
    try {
      await dispatchTelegramMessage(
        userId,
        `☀️ *${title}*\n\n${summaryMarkdown.slice(0, 3800)}`
      );
      dispatchedChannels.push("telegram");
    } catch (teleErr) {
      console.warn("[BriefingGenerator] Telegram dispatch skipped/failed:", teleErr);
    }
  }

  const pushSub = profile?.push_subscription as unknown as StoredWebPushSubscription | null;
  if (pushChannelEnabled && pushSub?.endpoint && isWebPushConfigured()) {
    try {
      const pushRes = await sendWebPushNotification(pushSub, {
        title: `☀️ ${title}`,
        body: `Hôm nay có ${events.length} lịch hẹn và ${pendingCardsCount} việc đang mở.`,
        url: "/dashboard",
        tag: "morning-briefing",
      });
      if (pushRes.ok) {
        dispatchedChannels.push("push");
      } else if (pushRes.expired) {
        await supabase.from("profiles").update({ push_subscription: null }).eq("id", userId);
      }
    } catch (pushErr) {
      console.warn("[BriefingGenerator] Web Push dispatch failed:", pushErr);
    }
  }

  if (savedBriefing?.id && dispatchedChannels.length > 1) {
    await supabase
      .from("ai_briefings")
      .update({ sent_channels: dispatchedChannels as any })
      .eq("id", savedBriefing.id);
  }

  return resultBriefing;
}

/**
 * Generates an executive AI Weekly Review.
 */
export async function generateWeeklyReview(
  userId: string,
  options?: { skipTelegramDispatch?: boolean }
): Promise<AIBriefing> {
  const supabase = createAdminClient();
  const now = new Date();
  const weekStart = subWeeks(now, 1).toISOString();

  const [profileRes, securitySettings, accessibleProjectIds] = await Promise.all([
    supabase
      .from("profiles")
      .select("full_name, default_currency, timezone, notification_channels, push_subscription")
      .eq("id", userId)
      .single(),
    getServerSecuritySettings(userId),
    getUserAccessibleProjectIds(supabase, userId),
  ]);

  const profile = profileRes.data;
  const tz = profile?.timezone || DEFAULT_TIMEZONE;
  const financeProtected = Boolean(
    securitySettings.security_pin_hash && securitySettings.lock_finance_module
  );

  const cardsPromise =
    accessibleProjectIds.length > 0
      ? supabase
        .from("cards")
        .select("id, title, is_completed")
        .gte("updated_at", weekStart)
        .eq("is_completed", true)
        .or(
          `creator_id.eq.${userId},project_id.in.(${accessibleProjectIds.join(",")})`
        )
      : supabase
        .from("cards")
        .select("id, title, is_completed")
        .eq("creator_id", userId)
        .gte("updated_at", weekStart)
        .eq("is_completed", true);

  const [cardsRes, focusRes, txRes, habitsRes] = await Promise.all([
    cardsPromise,

    supabase
      .from("focus_sessions")
      .select("actual_seconds")
      .eq("user_id", userId)
      .eq("status", "completed")
      .gte("started_at", weekStart),

    financeProtected
      ? Promise.resolve({ data: [] as any[] })
      : supabase
        .from("transactions")
        .select("amount_in_vnd")
        .eq("user_id", userId)
        .eq("type", "expense")
        .gte("transaction_date", weekStart),

    supabase
      .from("habits")
      .select("title, current_streak, best_streak")
      .eq("user_id", userId)
      .eq("is_archived", false),
  ]);

  const completedCards = cardsRes.data || [];
  const focusSessions = focusRes.data || [];
  const transactions = txRes.data || [];
  const habits = habitsRes.data || [];

  const totalFocusMinutes = Math.round(
    focusSessions.reduce((acc, s) => acc + (s.actual_seconds || 0), 0) / 60
  );
  const totalWeeklySpent = transactions.reduce((acc, t) => acc + (t.amount_in_vnd || 0), 0);

  const snapshot: BriefingMetricsSnapshot = {
    date: formatInTimeZone(now, tz, "yyyy-MM-dd"),
    today_events_count: 0,
    pending_cards_count: completedCards.length,
    overdue_cards_count: 0,
    active_habits_count: habits.length,
    habits_completed_today: 0,
    monthly_budget_spent: totalWeeklySpent,
    monthly_budget_limit: 0,
    primary_currency: (profile?.default_currency as any) || "VND",
    focus_minutes_yesterday: totalFocusMinutes,
  };

  const userName = profile?.full_name || "bạn";
  const title = `Báo cáo Tổng kết Tuần (${formatInTimeZone(subWeeks(now, 1), tz, "dd/MM")} - ${formatInTimeZone(now, tz, "dd/MM/yyyy")})`;

  const weeklyFinanceSummaryLine = financeProtected
    ? `- **Bảo mật Tài chính:** Phân hệ Tài chính đang khóa PIN 2 lớp (số liệu chi tiêu tuần được ẩn bảo mật).`
    : `- **Tổng chi tiêu tuần qua:** **${totalWeeklySpent.toLocaleString("vi-VN")} đ**. Mọi dòng tiền đều được kiểm soát minh bạch.`;

  let summaryMarkdown = `## 📊 Tổng Kết Tuần: Hiệu Suất & Thành Tựu

Chào **${userName}**, chúc mừng bạn đã khép lại một tuần làm việc tích cực! Dưới đây là bức tranh toàn cảnh về hiệu suất cá nhân và hệ thống:

### 🏆 Thành Tựu Nổi Bật
- **Công việc hoàn thành:** Đã xử lý dứt điểm **${completedCards.length}** thẻ công việc trên 4gaBoards.
- **Thời lượng Deep Work:** **${Math.floor(totalFocusMinutes / 60)} giờ ${totalFocusMinutes % 60} phút** tập trung cao độ với Pomodoro Studio.
- **Kỷ luật thói quen:** Duy trì chuỗi thói quen ấn tượng với ${habits.map((h) => `${h.title} (🔥 ${h.current_streak} ngày)`).join(", ") || "các thói quen chủ đạo"}.

### 💳 Sức Khỏe Tài Chính
${weeklyFinanceSummaryLine}

### 🎯 Chiến Lược Tuần Mới
1. Rà soát lại mục tiêu lớn của các dự án trọng tâm.
2. Lên lịch Time-Blocking các khung giờ Deep Work cố định từ đầu tuần.
3. Duy trì nhịp độ thể lực và thói quen tích cực!`;

  try {
    const aiResolution = await getAIModel(userId, "deep_reasoning");
    const aiRes = await generateText({
      model: aiResolution.model,
      prompt: `Hãy viết lại báo cáo tổng kết tuần sau đây bằng phong văn truyền cảm hứng, ngắn gọn, súc tích và có tính chiến lược cao:
${summaryMarkdown}`,
      temperature: 0.3,
    });
    if (aiRes.text) summaryMarkdown = aiRes.text.trim();
  } catch (err: any) {
    console.warn("[BriefingGenerator] Using deterministic weekly review:", err.message);
  }

  const { data: savedBriefing } = await supabase
    .from("ai_briefings")
    .insert({
      user_id: userId,
      briefing_type: "weekly_review" as BriefingType,
      title,
      summary_markdown: summaryMarkdown,
      top_priorities: [] as any,
      metrics_snapshot: snapshot as any,
      sent_channels: ["in_app"],
      is_read: false,
    })
    .select("*")
    .single();

  const finalBriefing = (savedBriefing as AIBriefing) || {
    id: `temp_weekly_${Date.now()}`,
    user_id: userId,
    briefing_type: "weekly_review",
    title,
    summary_markdown: summaryMarkdown,
    top_priorities: [] as any,
    metrics_snapshot: snapshot as any,
    audio_summary_url: null,
    sent_channels: ["in_app"],
    is_read: false,
    created_at: new Date().toISOString(),
  };

  const weeklyChannels = Array.isArray(profile?.notification_channels)
    ? profile.notification_channels
    : [];
  const telegramChannelEnabled = weeklyChannels.includes("telegram");
  const pushChannelEnabled = weeklyChannels.includes("push");
  const weeklyDispatched: string[] = ["in_app"];

  if (!options?.skipTelegramDispatch && securitySettings.telegram_chat_id && telegramChannelEnabled) {
    try {
      await dispatchTelegramMessage(
        userId,
        `📈 *${title}*\n\n${summaryMarkdown.slice(0, 3800)}`
      );
      weeklyDispatched.push("telegram");
    } catch (teleErr) {
      console.warn("[BriefingGenerator] Telegram dispatch failed:", teleErr);
    }
  }

  const weeklyPushSub = profile?.push_subscription as unknown as StoredWebPushSubscription | null;
  if (pushChannelEnabled && weeklyPushSub?.endpoint && isWebPushConfigured()) {
    try {
      const pushRes = await sendWebPushNotification(weeklyPushSub, {
        title: `📊 ${title}`,
        body: `Đã hoàn thành ${completedCards.length} thẻ việc và ${totalFocusMinutes} phút Deep Work tuần qua.`,
        url: "/dashboard",
        tag: "weekly-review",
      });
      if (pushRes.ok) {
        weeklyDispatched.push("push");
      } else if (pushRes.expired) {
        await supabase.from("profiles").update({ push_subscription: null }).eq("id", userId);
      }
    } catch (pushErr) {
      console.warn("[BriefingGenerator] Weekly Web Push dispatch failed:", pushErr);
    }
  }

  if (savedBriefing?.id && weeklyDispatched.length > 1) {
    await supabase
      .from("ai_briefings")
      .update({ sent_channels: weeklyDispatched as any })
      .eq("id", savedBriefing.id);
  }

  return finalBriefing;
}

/**
 * Helper to send Telegram message with automatic plain-text fallback when Markdown parsing fails.
 */
async function sendTelegramApiMessage(
  token: string,
  chatId: string,
  text: string
): Promise<{ ok: boolean; description?: string }> {
  const send = async (useMarkdown: boolean) => {
    const res = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(
        useMarkdown
          ? { chat_id: chatId, text, parse_mode: "Markdown" }
          : { chat_id: chatId, text }
      ),
    });
    return res.json();
  };

  const first = await send(true);
  if (first?.ok) return first;

  // Retry without parse_mode if Telegram rejected Markdown entities
  if (
    typeof first?.description === "string" &&
    first.description.toLowerCase().includes("parse entities")
  ) {
    return send(false);
  }
  return first;
}

/**
 * Dispatches an outbound notification to Telegram Bot API.
 */
export async function dispatchTelegramMessage(
  userId: string,
  message: string
): Promise<{ success: boolean; message: string }> {
  const supabase = createAdminClient();
  const token = process.env.TELEGRAM_BOT_TOKEN;

  const securitySettings = await getServerSecuritySettings(userId);
  const chatId = securitySettings.telegram_chat_id;

  if (!chatId) {
    return {
      success: false,
      message: "Người dùng chưa cấu hình Telegram Chat ID trong Cài đặt",
    };
  }

  if (!token) {
    // Log simulated delivery
    await supabase.from("notification_logs").insert({
      user_id: userId,
      channel: "telegram",
      title: "Thông báo Telegram (Mô phỏng)",
      body: message,
      status: "sent",
      delivered_at: new Date().toISOString(),
    });

    return {
      success: true,
      message: "[Mô phỏng] Đã ghi nhận thông báo Telegram (chưa có TELEGRAM_BOT_TOKEN)",
    };
  }

  try {
    const data = await sendTelegramApiMessage(token, String(chatId), message);
    if (!data?.ok) {
      throw new Error(data?.description || "Lỗi phản hồi từ Telegram API");
    }

    await supabase.from("notification_logs").insert({
      user_id: userId,
      channel: "telegram",
      title: "Thông báo Telegram",
      body: message,
      status: "sent",
      delivered_at: new Date().toISOString(),
    });

    return { success: true, message: "Đã gửi thông báo qua Telegram Bot thành công" };
  } catch (err: any) {
    await supabase.from("notification_logs").insert({
      user_id: userId,
      channel: "telegram",
      title: "Thông báo Telegram (Thất bại)",
      body: message,
      status: "failed",
      error_message: err.message,
    });

    throw err;
  }
}

/**
 * Handles incoming Telegram Webhook updates.
 */
export async function handleTelegramWebhook(
  update: any
): Promise<{ ok: boolean; responseText?: string }> {
  if (!update?.message?.chat?.id) return { ok: true };

  const message = update.message;
  const chatId = String(message.chat.id);
  const text = (message.text || "").trim();
  const token = process.env.TELEGRAM_BOT_TOKEN;

  const replyTelegram = async (replyText: string) => {
    if (!token) return;
    try {
      await sendTelegramApiMessage(token, chatId, replyText);
    } catch (e) {
      console.error("[TelegramWebhook] Failed to reply:", e);
    }
  };

  const supabase = createAdminClient();

  // Handle single-use `/link <token>` verification before profile lookup (supports both first-time link and re-linking)
  if (/^\/link(?:@\w+)?(?:\s|$)/i.test(text)) {
    const linkMatch = text.match(/^\/link(?:@\w+)?(?:\s+(\S+))?$/i);
    const linkToken = linkMatch?.[1]?.trim() || "";

    if (!linkToken || !/^[a-f0-9]{16,128}$/i.test(linkToken)) {
      await replyTelegram(
        `⚠️ Cú pháp chưa hợp lệ.\nVui lòng mở ứng dụng web -> *Cài đặt -> Thông báo -> Telegram*, bấm *"Tạo mã liên kết /link"* và gửi nguyên văn lệnh \`/link <mã>\` vào đây.`
      );
      return { ok: true, responseText: "Invalid /link usage" };
    }

    const { data: linkRow, error: linkLookupErr } = await supabase
      .from("user_security_settings")
      .select("user_id, telegram_link_token, telegram_link_expires_at")
      .eq("telegram_link_token", linkToken)
      .maybeSingle();

    const expiresAtMs = linkRow?.telegram_link_expires_at
      ? Date.parse(linkRow.telegram_link_expires_at)
      : NaN;

    if (
      linkLookupErr ||
      !linkRow ||
      linkRow.telegram_link_token !== linkToken ||
      !Number.isFinite(expiresAtMs) ||
      expiresAtMs <= Date.now()
    ) {
      await replyTelegram(
        `❌ Mã liên kết không hợp lệ hoặc đã hết hạn (mỗi mã chỉ dùng một lần trong 15 phút).\nVui lòng vào *Cài đặt -> Thông báo -> Telegram* trên ứng dụng web để tạo mã mới.`
      );
      return { ok: true, responseText: "Invalid or expired link token" };
    }

    const { data: consumedRows, error: consumeErr } = await supabase
      .from("user_security_settings")
      .update({
        telegram_chat_id: chatId,
        telegram_link_token: null,
        telegram_link_expires_at: null,
        updated_at: new Date().toISOString(),
      })
      .eq("user_id", linkRow.user_id)
      .eq("telegram_link_token", linkToken)
      .select("user_id");

    if (consumeErr || !consumedRows || consumedRows.length === 0) {
      await replyTelegram(
        `⚠️ Không thể hoàn tất liên kết Telegram lúc này. Vui lòng tạo lại mã mới trong Cài đặt và thử lại.`
      );
      return { ok: true, responseText: "Failed to consume link token" };
    }

    await replyTelegram(
      `✅ *Đã liên kết Telegram thành công!*\nBạn có thể gõ:\n• \`/briefing\` — Nhận Bản tin sáng\n• \`/status\` — Xem lịch hẹn & việc hôm nay\n• Hoặc nhắn tự nhiên (VD: *"Chi 50k ăn trưa"*, *"Nhắc họp 14h mai"*) để trợ lý thực thi ngay.`
    );
    return { ok: true, responseText: "Telegram linked successfully" };
  }

  // Find linked user via isolated user_security_settings first, with fallback to legacy profiles column
  let linkedUserId: string | null = null;
  const { data: secRow, error: secErr } = await supabase
    .from("user_security_settings")
    .select("user_id")
    .eq("telegram_chat_id", chatId)
    .maybeSingle();

  if (secRow?.user_id) {
    linkedUserId = secRow.user_id;
  } else if (secErr) {
    const { data: legacyRow } = await supabase
      .from("profiles")
      .select("id")
      .eq("telegram_chat_id", chatId)
      .maybeSingle();
    linkedUserId = legacyRow?.id ?? null;
  }

  const { data: userProfile } = linkedUserId
    ? await supabase
      .from("profiles")
      .select("id, full_name, default_currency, timezone")
      .eq("id", linkedUserId)
      .single()
    : { data: null };

  if (!userProfile) {
    // SECURITY: Never link arbitrary profiles from an unauthenticated `/start <user_id>` payload.
    // Users must authenticate on the web app, generate a single-use `/link <token>` command, and send it here.
    if (text.startsWith("/start")) {
      await replyTelegram(
        `👋 Chào bạn! Để kết nối an toàn Telegram với tài khoản *Kayden Base*, vui lòng mở ứng dụng web:\n👉 Vào *Cài đặt -> Thông báo -> Telegram*, bấm *"Tạo mã liên kết /link"* rồi gửi lệnh \`/link <mã>\` tại đây.`
      );
      return { ok: true, responseText: "Link command prompt sent" };
    }

    await replyTelegram(
      `⚠️ Tài khoản Telegram này chưa được liên kết.\nVui lòng mở *Cài đặt -> Thông báo -> Telegram* trên ứng dụng web, bấm *"Tạo mã liên kết /link"* rồi gửi lệnh \`/link <mã>\` vào đây.`
    );
    return { ok: true, responseText: "Unlinked user" };
  }

  const userId = userProfile.id;
  const tz = userProfile.timezone || DEFAULT_TIMEZONE;

  // Handle command: /briefing
  if (text === "/briefing" || text === "/morning") {
    await replyTelegram("⏳ Đang tổng hợp bản tin sáng cho bạn...");
    // Suppress automatic outbound dispatch so Telegram does not receive two duplicate copies
    const briefing = await generateMorningBriefing(userId, undefined, {
      skipTelegramDispatch: true,
    });
    await replyTelegram(`☀️ *${briefing.title}*\n\n${briefing.summary_markdown.slice(0, 3800)}`);
    return { ok: true };
  }

  // Handle command: /status
  if (text === "/status") {
    const now = new Date();
    const { startIso: todayStart, endIso: todayEnd } = getZonedDayBounds(now, tz);

    const { count: eventsCount } = await supabase
      .from("calendar_events")
      .select("id", { count: "exact", head: true })
      .eq("user_id", userId)
      .gte("end_time", todayStart)
      .lte("start_time", todayEnd);

    const { count: tasksCount } = await supabase
      .from("tasks")
      .select("id", { count: "exact", head: true })
      .eq("user_id", userId)
      .neq("status", "done");

    await replyTelegram(
      `📊 *Trạng thái hôm nay (${formatInTimeZone(now, tz, "dd/MM/yyyy")})*\n• Lịch hẹn: *${eventsCount || 0}* sự kiện\n• Việc cần làm: *${tasksCount || 0}* nhiệm vụ\n\nNhập khẩu lệnh hoặc gõ /briefing để xem chi tiết!`
    );
    return { ok: true };
  }

  if (!text) return { ok: true };

  // Handle Natural Language / Multi-intent command
  try {
    const actions = await parseMultiIntentVoiceCommand(userId, text);
    if (actions.length > 0) {
      const results = await executeMultiIntentActions(userId, actions, {
        source: "telegram_webhook",
      });
      const successMsgs = results
        .filter((r) => r.success)
        .map((r) => `✅ ${r.message}`)
        .join("\n");
      const failMsgs = results
        .filter((r) => !r.success)
        .map((r) => `❌ ${r.message}`)
        .join("\n");

      let replyMsg = `🤖 *Đã xử lý khẩu lệnh:*\n${successMsgs}`;
      if (failMsgs) replyMsg += `\n\n*Cảnh báo:*\n${failMsgs}`;

      await replyTelegram(replyMsg);
      return { ok: true, responseText: replyMsg };
    }
  } catch (err: any) {
    await replyTelegram(`⚠️ Không thể xử lý yêu cầu: ${err.message}`);
  }

  return { ok: true };
}

/**
 * Deterministic fallback generator for Morning Briefing.
 */
function generateDeterministicMorningBriefingText(
  userName: string,
  snapshot: BriefingMetricsSnapshot,
  topPriorities: BriefingPriorityItem[],
  events: any[],
  timeZone: string = DEFAULT_TIMEZONE,
  financeProtected = false
): string {
  const priorityList =
    topPriorities.length > 0
      ? topPriorities.map((p, i) => `${i + 1}. **${p.title}** (${p.project_name || "Trọng tâm"})`).join("\n")
      : "1. Rà soát lại bảng công việc 4gaBoards\n2. Xử lý các email quan trọng\n3. Lên lịch Time-Blocking buổi chiều";

  const eventList =
    events.length > 0
      ? events
        .map(
          (e) =>
            `- **${formatInTimeZone(new Date(e.start_time), timeZone, "HH:mm")}**: ${e.title}`
        )
        .join("\n")
      : "- Hôm nay không có cuộc họp cố định. Đây là cơ hội vàng cho Deep Work!";

  return `## ☀️ Chào buổi sáng, ${userName}!

Chúc bạn một ngày làm việc tràn đầy năng lượng và năng suất đỉnh cao. Dưới đây là các điểm mấu chốt cần tập trung hôm nay:

### 🎯 3 Ưu Tiên Hàng Đầu
${priorityList}

### 📅 Lịch Trình Hôm Nay
${eventList}

### 💡 Trạng Thái Hệ Thống
- **Nhiệm vụ đang mở:** **${snapshot.pending_cards_count}** (${snapshot.overdue_cards_count > 0 ? `⚠️ ${snapshot.overdue_cards_count} việc quá hạn` : "Không có việc quá hạn"}).
- **Thói quen hôm nay:** Đã điểm danh **${snapshot.habits_completed_today}/${snapshot.active_habits_count}** thói quen.
- **Tập trung hôm qua:** Đã ghi nhận **${snapshot.focus_minutes_yesterday} phút** Pomodoro.
- **Tài chính tháng:** ${
    financeProtected
      ? "🔒 Đang bật khóa bảo mật PIN 2 lớp (đã ẩn số liệu chi tiêu)."
      : `Đã chi **${snapshot.monthly_budget_spent.toLocaleString("vi-VN")} đ**${
          snapshot.monthly_budget_limit > 0
            ? ` / ${snapshot.monthly_budget_limit.toLocaleString("vi-VN")} đ`
            : ""
        }.`
  }

> *“Kỷ luật là cầu nối giữa mục tiêu và thành tựu.”* Hãy bắt đầu ngày mới bằng việc giải quyết ưu tiên quan trọng nhất ngay bây giờ!`;
}

