import crypto from "crypto";
import { NextRequest, NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/server";
import { addMonths, addWeeks, addYears, format, parseISO, isValid } from "date-fns";
import { formatInTimeZone, fromZonedTime } from "date-fns-tz";
import { convertCurrency, CurrencyCode } from "@/lib/currency/exchange-rate";
import {
  generateMorningBriefing,
  generateWeeklyReview,
  handleTelegramWebhook,
} from "@/features/integrations/briefing-generator";

export const maxDuration = 60;

const DEFAULT_TIMEZONE = "Asia/Ho_Chi_Minh";

function parseTimeToMinutes(hhmm: string | null | undefined, fallback = 7 * 60): number {
  if (!hhmm) return fallback;
  const m = /^(\d{1,2}):(\d{2})/.exec(hhmm.trim());
  if (!m) return fallback;
  const h = Number(m[1]);
  const min = Number(m[2]);
  if (!Number.isFinite(h) || !Number.isFinite(min) || h < 0 || h > 23 || min < 0 || min > 59) {
    return fallback;
  }
  return h * 60 + min;
}

function circularMinutesDiff(a: number, b: number): number {
  const raw = Math.abs(a - b);
  return Math.min(raw, 1440 - raw);
}

function advanceBillingDate(currentDateStr: string, cycle: string): string {
  const parsed = parseISO(currentDateStr);
  const base = isValid(parsed) ? parsed : new Date();
  let nextDate: Date;
  if (cycle === "weekly") nextDate = addWeeks(base, 1);
  else if (cycle === "quarterly") nextDate = addMonths(base, 3);
  else if (cycle === "yearly") nextDate = addYears(base, 1);
  else nextDate = addMonths(base, 1);
  return format(nextDate, "yyyy-MM-dd");
}

async function processDueAutoSubscriptions(
  supabase: ReturnType<typeof createAdminClient>,
  userId: string,
  localDateStr: string
): Promise<number> {
  const { data: dueSubs } = await supabase
    .from("subscriptions")
    .select("id, name, wallet_id, category_id, amount, currency, billing_cycle, next_billing_date")
    .eq("user_id", userId)
    .eq("status", "active")
    .eq("auto_record", true)
    .not("wallet_id", "is", null)
    .lte("next_billing_date", localDateStr);

  if (!dueSubs || dueSubs.length === 0) return 0;

  let recorded = 0;
  for (const sub of dueSubs) {
    if (!sub.wallet_id) continue;
    const { data: walletRow } = await supabase
      .from("wallets")
      .select("id, currency, balance")
      .eq("id", sub.wallet_id)
      .eq("user_id", userId)
      .maybeSingle();

    if (!walletRow) continue;

    const subCurrency = (sub.currency || "VND") as CurrencyCode;
    const walletCurrency = (walletRow.currency || "VND") as CurrencyCode;
    const subAmt = Number(sub.amount) || 0;
    if (subAmt <= 0) continue;

    const vndConv = await convertCurrency(subAmt, subCurrency, "VND");
    const walletConv =
      subCurrency === walletCurrency
        ? { convertedAmount: subAmt }
        : await convertCurrency(subAmt, subCurrency, walletCurrency);

    const nextDate = advanceBillingDate(sub.next_billing_date, sub.billing_cycle);

    const { data: insertedTx, error: txErr } = await supabase
      .from("transactions")
      .insert({
        user_id: userId,
        wallet_id: walletRow.id,
        category_id: sub.category_id || null,
        type: "expense",
        amount: walletConv.convertedAmount,
        currency: walletCurrency,
        exchange_rate_to_vnd:
          walletCurrency === "VND"
            ? 1
            : walletConv.convertedAmount > 0
              ? vndConv.convertedAmount / walletConv.convertedAmount
              : vndConv.rate,
        amount_in_vnd: vndConv.convertedAmount,
        merchant_or_payee: sub.name,
        note: `Tự động ghi nhận định kỳ (${sub.billing_cycle})`,
        transaction_date: new Date().toISOString(),
      })
      .select("id")
      .single();

    if (txErr || !insertedTx) continue;

    const { error: updErr } = await supabase
      .from("subscriptions")
      .update({
        next_billing_date: nextDate,
        updated_at: new Date().toISOString(),
      })
      .eq("id", sub.id)
      .eq("user_id", userId)
      .eq("next_billing_date", sub.next_billing_date);

    if (updErr) {
      await supabase.from("transactions").delete().eq("id", insertedTx.id).eq("user_id", userId);
      continue;
    }

    await supabase
      .from("wallets")
      .update({
        balance: Number(walletRow.balance) - walletConv.convertedAmount,
        updated_at: new Date().toISOString(),
      })
      .eq("id", walletRow.id)
      .eq("user_id", userId);

    recorded++;
  }
  return recorded;
}

function timingSafeCompare(a: string, b: string): boolean {
  const bufA = Buffer.from(a, "utf8");
  const bufB = Buffer.from(b, "utf8");
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

/**
 * GET: Automated Scheduled Cron Endpoint
 * Invoked daily (e.g. at 06:30 AM vi-VN) for Morning Briefings,
 * or weekly on Monday mornings for Weekly Reviews.
 */
export async function GET(req: NextRequest) {
  const authHeader = req.headers.get("authorization") || "";
  const cronSecret = process.env.CRON_SECRET?.trim();

  if (!cronSecret || !timingSafeCompare(authHeader, `Bearer ${cronSecret}`)) {
    return NextResponse.json({ error: "Unauthorized cron trigger" }, { status: 401 });
  }

  const { searchParams } = new URL(req.url);
  const type = searchParams.get("type") || "morning_briefing";
  const force = searchParams.get("force") === "true";
  const supabase = createAdminClient();
  const now = new Date();

  // Find all profiles that have morning_briefing_enabled = true
  const { data: profiles, error } = await supabase
    .from("profiles")
    .select("id, email, full_name, morning_briefing_enabled, morning_briefing_time, timezone")
    .eq("morning_briefing_enabled", true);

  if (error || !profiles || profiles.length === 0) {
    return NextResponse.json({
      status: "ok",
      processedCount: 0,
      skippedCount: 0,
      message: "No users configured for automated briefings",
    });
  }

  const results: { userId: string; status: "success" | "failed" | "skipped"; error?: string }[] = [];

  for (const user of profiles) {
    try {
      const tz = user.timezone || DEFAULT_TIMEZONE;
      const localDateStr = formatInTimeZone(now, tz, "yyyy-MM-dd");

      if (type !== "weekly_review") {
        try {
          await processDueAutoSubscriptions(supabase, user.id, localDateStr);
        } catch (subErr) {
          console.warn(`[Cron] Auto subscription processing failed for ${user.id}:`, subErr);
        }
      }

      if (!force) {
        const localTimeStr = formatInTimeZone(now, tz, "HH:mm");
        const localMinutes = parseTimeToMinutes(localTimeStr);
        const preferredMinutes = parseTimeToMinutes(user.morning_briefing_time, 7 * 60);

        // Only dispatch within +/-30m window of user's configured briefing time
        if (circularMinutesDiff(localMinutes, preferredMinutes) > 30) {
          results.push({ userId: user.id, status: "skipped" });
          continue;
        }

        if (type === "weekly_review") {
          const isoWeekday = formatInTimeZone(now, tz, "i"); // 1 = Monday
          if (isoWeekday !== "1") {
            results.push({ userId: user.id, status: "skipped" });
            continue;
          }
          const sixDaysAgo = new Date(now.getTime() - 6 * 86_400_000).toISOString();
          const { count } = await supabase
            .from("ai_briefings")
            .select("id", { count: "exact", head: true })
            .eq("user_id", user.id)
            .eq("briefing_type", "weekly_review")
            .gte("created_at", sixDaysAgo);
          if ((count ?? 0) > 0) {
            results.push({ userId: user.id, status: "skipped" });
            continue;
          }
        } else {
          const localDayStartIso = fromZonedTime(`${localDateStr}T00:00:00.000`, tz).toISOString();
          const { count } = await supabase
            .from("ai_briefings")
            .select("id", { count: "exact", head: true })
            .eq("user_id", user.id)
            .eq("briefing_type", "morning_briefing")
            .gte("created_at", localDayStartIso);
          if ((count ?? 0) > 0) {
            results.push({ userId: user.id, status: "skipped" });
            continue;
          }
        }
      }

      if (type === "weekly_review") {
        await generateWeeklyReview(user.id);
      } else {
        await generateMorningBriefing(user.id);
      }
      results.push({ userId: user.id, status: "success" });
    } catch (err) {
      console.error(`[Cron] Briefing generation failed for ${user.id}:`, err);
      results.push({ userId: user.id, status: "failed", error: "Briefing generation failed" });
    }
  }

  return NextResponse.json({
    status: "ok",
    type,
    processedCount: results.filter((r) => r.status !== "skipped").length,
    skippedCount: results.filter((r) => r.status === "skipped").length,
    successCount: results.filter((r) => r.status === "success").length,
    results,
  });
}

/**
 * POST: Telegram Bot Incoming Webhook
 * Processes Telegram chat commands (/briefing, /status, /spend, /task, or free voice text)
 */
export async function POST(req: NextRequest) {
  try {
    const webhookSecret = process.env.TELEGRAM_WEBHOOK_SECRET?.trim();
    if (!webhookSecret) {
      return NextResponse.json(
        { ok: false, error: "Telegram webhook secret is not configured" },
        { status: 503 }
      );
    }

    const providedSecret = req.headers.get("x-telegram-bot-api-secret-token") || "";
    if (!timingSafeCompare(providedSecret, webhookSecret)) {
      return NextResponse.json({ ok: false, error: "Unauthorized webhook" }, { status: 401 });
    }

    const update = await req.json();
    const result = await handleTelegramWebhook(update);
    return NextResponse.json(result);
  } catch (err) {
    console.error("[API/Cron/TelegramWebhook] Error:", err);
    return NextResponse.json(
      { ok: false, error: "Failed to process webhook" },
      { status: 200 } // Always return 200 to Telegram so it doesn't repeatedly retry broken updates
    );
  }
}
