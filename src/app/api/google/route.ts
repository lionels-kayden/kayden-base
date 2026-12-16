import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import {
  ensureUserDriveHierarchy,
  trashGoogleDriveFile,
  shareDriveFileWithProjectMembers,
  getUserDriveFolderTree,
} from "@/features/integrations/google-drive-service";
import { syncGoogleCalendar } from "@/features/integrations/google-calendar-service";
import {
  GoogleCalendarSyncSchema,
  GoogleDriveShareSchema,
  GoogleDriveTrashSchema,
} from "@/features/integrations/schemas";
import { checkRateLimit, getAllowedOrigins } from "@/lib/security/validators";

export async function GET() {
  return NextResponse.json({
    status: "ok",
    module: "google",
    capabilities: [
      "drive_hierarchy",
      "calendar_2way_sync",
      "drive_trash_safe_delete",
      "drive_member_share",
    ],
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

    const rl = checkRateLimit(`api:google:${user.id}`, 30, 60_000);
    if (!rl.allowed) {
      return NextResponse.json(
        { error: "Too many requests" },
        { status: 429, headers: { "Retry-After": String(rl.retryAfterSeconds) } }
      );
    }

    const body = await req.json();
    const action = typeof body?.action === "string" ? body.action : "drive_hierarchy";

    switch (action) {
      case "drive_hierarchy": {
        const result = await ensureUserDriveHierarchy(user.id);
        return NextResponse.json(result);
      }

      case "drive_tree": {
        const tree = await getUserDriveFolderTree(user.id);
        return NextResponse.json({ success: true, tree });
      }

      case "calendar_sync": {
        const parsedSync = GoogleCalendarSyncSchema.safeParse({
          direction: body?.direction || "both",
          startDate: body?.startDate,
          endDate: body?.endDate,
        });
        if (!parsedSync.success) {
          return NextResponse.json({ error: "Invalid sync parameters" }, { status: 400 });
        }
        const result = await syncGoogleCalendar(user.id, parsedSync.data);
        return NextResponse.json(result);
      }

      case "trash_file": {
        const parsedTrash = GoogleDriveTrashSchema.safeParse({ fileId: body?.fileId });
        if (!parsedTrash.success) {
          return NextResponse.json({ error: "Invalid fileId" }, { status: 400 });
        }
        const result = await trashGoogleDriveFile(user.id, parsedTrash.data.fileId);
        return NextResponse.json(result);
      }

      case "share_file": {
        const parsedShare = GoogleDriveShareSchema.safeParse({
          fileId: body?.fileId,
          emails: body?.emails,
          role: body?.role || "reader",
        });
        if (!parsedShare.success) {
          return NextResponse.json({ error: "Invalid share parameters" }, { status: 400 });
        }
        const result = await shareDriveFileWithProjectMembers(
          user.id,
          parsedShare.data.fileId,
          parsedShare.data.emails,
          parsedShare.data.role
        );
        return NextResponse.json(result);
      }

      default:
        return NextResponse.json({ error: "Unknown action" }, { status: 400 });
    }
  } catch (err) {
    console.error("[API/Google] Error:", err);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}
