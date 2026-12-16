import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { parseMultiIntentVoiceCommand, executeMultiIntentActions } from "@/features/integrations/voice-intent-router";
import { generateMorningBriefing, generateWeeklyReview } from "@/features/integrations/briefing-generator";
import {
  GenerateBriefingSchema,
  MultiIntentExecutePayloadSchema,
  MultiIntentVoiceInputSchema,
} from "@/features/integrations/schemas";
import { checkRateLimit, getAllowedOrigins } from "@/lib/security/validators";

export async function GET() {
  return NextResponse.json({
    status: "ok",
    module: "ai",
    endpoints: ["/api/ai?action=voice_intent", "/api/ai?action=execute_actions", "/api/ai?action=briefing"],
    version: "1.0.0",
  });
}

export async function POST(req: NextRequest) {
  try {
    const contentType = req.headers.get("content-type") || "";
    if (!contentType.toLowerCase().includes("application/json")) {
      return NextResponse.json({ error: "Unsupported Content-Type" }, { status: 415 });
    }

    const originHeader = req.headers.get("origin");
    if (originHeader) {
      const allowed = getAllowedOrigins(req.url);
      if (allowed.size > 0 && !allowed.has(originHeader)) {
        return NextResponse.json({ error: "Forbidden origin" }, { status: 403 });
      }
    }

    const supabase = await createClient();
    const {
      data: { user },
      error: authError,
    } = await supabase.auth.getUser();

    if (authError || !user) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const rl = checkRateLimit(`api:ai:${user.id}`, 30, 60_000);
    if (!rl.allowed) {
      return NextResponse.json(
        { error: "Too many requests" },
        { status: 429, headers: { "Retry-After": String(rl.retryAfterSeconds) } }
      );
    }

    const body = await req.json();
    const action = typeof body?.action === "string" ? body.action : "voice_intent";

    switch (action) {
      case "voice_intent": {
        const parsedVoice = MultiIntentVoiceInputSchema.safeParse({
          transcript: body?.transcript,
        });
        if (!parsedVoice.success) {
          return NextResponse.json({ error: "Invalid transcript" }, { status: 400 });
        }
        const actions = await parseMultiIntentVoiceCommand(user.id, parsedVoice.data.transcript);
        return NextResponse.json({ success: true, actions });
      }

      case "execute_actions": {
        const parsedPayload = MultiIntentExecutePayloadSchema.safeParse({
          actions: body?.actions,
        });
        if (!parsedPayload.success) {
          return NextResponse.json(
            { error: "Invalid actions payload" },
            { status: 400 }
          );
        }
        const results = await executeMultiIntentActions(user.id, parsedPayload.data.actions);
        return NextResponse.json({ success: true, results });
      }

      case "briefing": {
        const parsedBriefing = GenerateBriefingSchema.safeParse({
          briefingType: body?.type || "morning_briefing",
          targetDate: body?.targetDate,
        });
        if (!parsedBriefing.success) {
          return NextResponse.json({ error: "Invalid briefing parameters" }, { status: 400 });
        }
        const briefing =
          parsedBriefing.data.briefingType === "weekly_review"
            ? await generateWeeklyReview(user.id)
            : await generateMorningBriefing(user.id, parsedBriefing.data.targetDate);
        return NextResponse.json({ success: true, briefing });
      }

      default:
        return NextResponse.json({ error: "Unknown action" }, { status: 400 });
    }
  } catch (err) {
    console.error("[API/AI] Error:", err);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}
