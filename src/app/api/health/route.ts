import { NextResponse } from "next/server";
import { isLocalDemoMode } from "@/lib/demo-mode";

export const dynamic = "force-dynamic";

const ALLOWED_DESKTOP_ORIGINS = new Set([
  "http://tauri.localhost",
  "https://tauri.localhost",
  "tauri://localhost",
]);

function buildHealthHeaders(req: Request): Record<string, string> {
  const origin = req.headers.get("origin") ?? "";
  const allowOrigin = ALLOWED_DESKTOP_ORIGINS.has(origin) ? origin : "*";
  return {
    "Access-Control-Allow-Origin": allowOrigin,
    "Access-Control-Allow-Methods": "GET, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type, Cache-Control",
    Vary: "Origin",
    "Cache-Control": "no-store, max-age=0",
  };
}

export async function OPTIONS(req: Request) {
  return new NextResponse(null, {
    status: 204,
    headers: buildHealthHeaders(req),
  });
}

export async function GET(req: Request) {
  return NextResponse.json(
    {
      ok: true,
      service: "personal-workspace-os",
      version: "0.1.0",
      mode: isLocalDemoMode() ? "demo" : "production",
      timestamp: new Date().toISOString(),
    },
    {
      status: 200,
      headers: buildHealthHeaders(req),
    }
  );
}
