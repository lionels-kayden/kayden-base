import { type NextRequest } from "next/server";
import { updateSession } from "@/lib/supabase/middleware";

export async function middleware(request: NextRequest) {
  return await updateSession(request);
}

export const config = {
  matcher: [
    /*
     * Match all request paths except for the ones starting with:
     * - _next/static (static files)
     * - _next/image (image optimization files)
     * - favicon.ico, manifest.json, sw.js, workbox-*.js, worker-*.js, fallback-*.js, swe-worker-*.js
     * - api/health, api/cron, api/telegram/webhook (machine-callable endpoints with their own auth/CORS)
     * - public folder image files (.svg, .png, etc.)
     */
    "/((?!_next/static|_next/image|favicon\\.ico|manifest\\.json|sw\\.js|workbox-.*\\.js|worker-.*\\.js|fallback-.*\\.js|swe-worker-.*\\.js|api/health|api/cron|api/telegram/webhook|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)",
  ],
};

