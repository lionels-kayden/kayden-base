import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { isLocalDemoMode } from "@/lib/demo-mode";
import { getVapidPublicKey, isWebPushConfigured } from "@/lib/notifications/web-push";
import { z } from "zod";
import type { Json } from "@/types/database.types";

const pushSubscriptionSchema = z.object({
  endpoint: z
    .string()
    .url()
    .refine((val) => val.startsWith("https://"), "Push endpoint must use HTTPS."),
  expirationTime: z.number().nullable().optional(),
  keys: z.object({
    p256dh: z.string().min(16).max(512),
    auth: z.string().min(8).max(256),
  }),
});

export async function GET() {
  return NextResponse.json({
    configured: isWebPushConfigured(),
    publicKey: getVapidPublicKey() || null,
  });
}

export async function POST(request: NextRequest) {
  if (isLocalDemoMode()) {
    return NextResponse.json({ success: true, demo: true });
  }

  try {
    const supabase = await createClient();
    const {
      data: { user },
      error: authError,
    } = await supabase.auth.getUser();

    if (authError || !user?.id) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const body = await request.json();
    const parsed = pushSubscriptionSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: "Invalid Web Push subscription payload." },
        { status: 400 }
      );
    }

    const { error } = await supabase
      .from("profiles")
      .update({
        push_subscription: parsed.data as unknown as Json,
        updated_at: new Date().toISOString(),
      })
      .eq("id", user.id);

    if (error) {
      return NextResponse.json({ error: error.message }, { status: 500 });
    }

    return NextResponse.json({ success: true });
  } catch {
    return NextResponse.json({ error: "Failed to save push subscription." }, { status: 500 });
  }
}

export async function DELETE() {
  if (isLocalDemoMode()) {
    return NextResponse.json({ success: true, demo: true });
  }

  try {
    const supabase = await createClient();
    const {
      data: { user },
      error: authError,
    } = await supabase.auth.getUser();

    if (authError || !user?.id) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const { error } = await supabase
      .from("profiles")
      .update({
        push_subscription: null,
        updated_at: new Date().toISOString(),
      })
      .eq("id", user.id);

    if (error) {
      return NextResponse.json({ error: error.message }, { status: 500 });
    }

    return NextResponse.json({ success: true });
  } catch {
    return NextResponse.json({ error: "Failed to remove push subscription." }, { status: 500 });
  }
}
