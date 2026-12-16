import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { isLocalDemoMode } from "@/lib/demo-mode";
import { checkRateLimit, getAllowedOrigins } from "@/lib/security/validators";
import {
  extractSpreadsheetId,
  isValidAppsScriptUrl,
  parseCsvRows,
  parseDanhMucRows,
  parseKhachHangRows,
  parseKhoFamilyRows,
  parseLichSuThuTienRows,
} from "@/features/sheets/utils/sheet-parser";
import type { SheetsSyncPayload } from "@/features/sheets/types";

const syncRequestSchema = z.object({
  action: z.enum(["sync", "renew_customer", "update_status", "add_customer"]),
  spreadsheetUrlOrId: z.string().max(500).optional(),
  appsScriptUrl: z.string().max(500).optional(),
  appsScriptSecret: z.string().max(256).optional(),
  payload: z.record(z.unknown()).optional(),
});

const SHEET_TABS = [
  "Kho_Family",
  "Khach_Hang",
  "Lich_Su_Thu_Tien",
  "Danh_Muc",
] as const;

async function fetchSheetTabCsv(
  spreadsheetId: string,
  tabName: string
): Promise<{ ok: true; rows: string[][] } | { ok: false; privateOrMissing: boolean; error: string }> {
  const url = `https://docs.google.com/spreadsheets/d/${encodeURIComponent(
    spreadsheetId
  )}/gviz/tq?tqx=out:csv&sheet=${encodeURIComponent(tabName)}`;

  const res = await fetch(url, {
    method: "GET",
    cache: "no-store",
    headers: {
      "User-Agent": "KaydenBase/1.0",
    },
    signal: AbortSignal.timeout(12_000),
  });

  const contentType = (res.headers.get("content-type") || "").toLowerCase();
  const bodyText = await res.text();

  if (!res.ok) {
    return {
      ok: false,
      privateOrMissing: res.status === 401 || res.status === 403 || res.status === 404,
      error: `Không thể đọc tab ${tabName} (HTTP ${res.status}).`,
    };
  }

  if (contentType.includes("text/html") || bodyText.trimStart().startsWith("<")) {
    return {
      ok: false,
      privateOrMissing: true,
      error:
        "Google Sheet đang ở chế độ riêng tư. Hãy bật 'Bất kỳ ai có đường liên kết -> Người xem' (chỉ đọc) hoặc dán Apps Script Web App URL (đọc/ghi 2 chiều bảo mật).",
    };
  }

  return { ok: true, rows: parseCsvRows(bodyText) };
}

async function callAppsScriptBridge(
  appsScriptUrl: string,
  secret: string,
  action: string,
  extraPayload?: Record<string, unknown>
): Promise<{ ok: boolean; data?: Record<string, unknown>; error?: string }> {
  if (!isValidAppsScriptUrl(appsScriptUrl)) {
    return {
      ok: false,
      error:
        "URL Apps Script không hợp lệ (phải có dạng https://script.google.com/macros/s/...).",
    };
  }

  const res = await fetch(appsScriptUrl.trim(), {
    method: "POST",
    redirect: "follow",
    cache: "no-store",
    headers: {
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      secret,
      action,
      ...(extraPayload || {}),
    }),
    signal: AbortSignal.timeout(15_000),
  });

  const raw = await res.text();
  if (!res.ok) {
    return {
      ok: false,
      error: `Apps Script trả về mã lỗi HTTP ${res.status}.`,
    };
  }

  try {
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    if (!parsed.ok) {
      return {
        ok: false,
        error: String(parsed.error || "Apps Script từ chối yêu cầu."),
      };
    }
    return { ok: true, data: parsed };
  } catch {
    return {
      ok: false,
      error:
        "Phản hồi từ Apps Script không phải JSON hợp lệ (kiểm tra quyền triển khai Web App: Anyone).",
    };
  }
}

export async function POST(req: NextRequest) {
  try {
    const contentType = req.headers.get("content-type") || "";
    if (!contentType.toLowerCase().includes("application/json")) {
      return NextResponse.json(
        { success: false, error: "Unsupported Content-Type" },
        { status: 415 }
      );
    }

    const originHeader = req.headers.get("origin");
    if (originHeader) {
      const allowed = getAllowedOrigins(req.url);
      if (allowed.size > 0 && !allowed.has(originHeader)) {
        return NextResponse.json(
          { success: false, error: "Forbidden origin" },
          { status: 403 }
        );
      }
    }

    let rateLimitKey = "sheets:demo";
    if (!isLocalDemoMode()) {
      const supabase = await createClient();
      const {
        data: { user },
        error: authError,
      } = await supabase.auth.getUser();

      if (authError || !user) {
        return NextResponse.json(
          { success: false, error: "Chưa đăng nhập." },
          { status: 401 }
        );
      }
      rateLimitKey = `sheets:${user.id}`;
    }

    const rl = checkRateLimit(rateLimitKey, 30, 60_000);
    if (!rl.allowed) {
      return NextResponse.json(
        { success: false, error: "Quá nhiều yêu cầu đồng bộ, vui lòng đợi vài giây." },
        { status: 429, headers: { "Retry-After": String(rl.retryAfterSeconds) } }
      );
    }

    const rawBody = await req.json();
    const parsedBody = syncRequestSchema.safeParse(rawBody);
    if (!parsedBody.success) {
      return NextResponse.json(
        {
          success: false,
          error: parsedBody.error.errors[0]?.message || "Dữ liệu yêu cầu không hợp lệ.",
        },
        { status: 400 }
      );
    }

    const {
      action,
      spreadsheetUrlOrId = "",
      appsScriptUrl = "",
      appsScriptSecret = "",
      payload,
    } = parsedBody.data;

    const cleanAppsScriptUrl = appsScriptUrl.trim();
    const cleanSecret = appsScriptSecret.trim();

    if (cleanAppsScriptUrl && !isValidAppsScriptUrl(cleanAppsScriptUrl)) {
      return NextResponse.json(
        {
          success: false,
          error:
            "Apps Script URL phải thuộc domain https://script.google.com/macros/s/...",
        },
        { status: 400 }
      );
    }

    if (action !== "sync") {
      if (!cleanAppsScriptUrl || !cleanSecret) {
        return NextResponse.json(
          {
            success: false,
            error:
              "Cần cấu hình Apps Script Web App URL và API Secret trong tab Kết nối để ghi ngược lên Google Sheet.",
          },
          { status: 400 }
        );
      }

      const bridgeRes = await callAppsScriptBridge(
        cleanAppsScriptUrl,
        cleanSecret,
        action,
        payload
      );
      if (!bridgeRes.ok) {
        return NextResponse.json(
          { success: false, error: bridgeRes.error || "Không thể ghi lên Google Sheet." },
          { status: 502 }
        );
      }

      return NextResponse.json({
        success: true,
        result: bridgeRes.data,
      });
    }

    // 1. Prefer 2-way Apps Script Bridge when both URL and Secret are provided
    if (cleanAppsScriptUrl && cleanSecret) {
      const bridgeRes = await callAppsScriptBridge(
        cleanAppsScriptUrl,
        cleanSecret,
        "read_all"
      );
      if (!bridgeRes.ok) {
        return NextResponse.json(
          { success: false, error: bridgeRes.error || "Đồng bộ Apps Script thất bại." },
          { status: 502 }
        );
      }

      const tabs = (bridgeRes.data?.tabs || {}) as Record<string, string[][]>;
      const syncData: SheetsSyncPayload = {
        mode: "apps_script_2way",
        syncedAt: new Date().toISOString(),
        familyGroups: parseKhoFamilyRows(tabs.Kho_Family || []),
        customers: parseKhachHangRows(tabs.Khach_Hang || []),
        paymentHistory: parseLichSuThuTienRows(tabs.Lich_Su_Thu_Tien || []),
        catalog: parseDanhMucRows(tabs.Danh_Muc || []),
      };

      return NextResponse.json({ success: true, data: syncData });
    }

    // 2. Fallback: Read-only sync via Google Sheets GViz CSV endpoint
    const spreadsheetId = extractSpreadsheetId(spreadsheetUrlOrId);
    if (!spreadsheetId) {
      return NextResponse.json(
        {
          success: false,
          error:
            "Vui lòng nhập Link Google Sheet hợp lệ hoặc cấu hình Apps Script Web App URL + Secret.",
        },
        { status: 400 }
      );
    }

    const results = await Promise.all(
      SHEET_TABS.map((tab) => fetchSheetTabCsv(spreadsheetId, tab))
    );

    const firstFailure = results.find((r) => !r.ok);
    if (firstFailure && !firstFailure.ok) {
      return NextResponse.json(
        { success: false, error: firstFailure.error },
        { status: firstFailure.privateOrMissing ? 403 : 502 }
      );
    }

    const [familyRes, custRes, historyRes, catalogRes] = results;
    const syncData: SheetsSyncPayload = {
      mode: "readonly_sheet",
      syncedAt: new Date().toISOString(),
      familyGroups: familyRes.ok ? parseKhoFamilyRows(familyRes.rows) : [],
      customers: custRes.ok ? parseKhachHangRows(custRes.rows) : [],
      paymentHistory: historyRes.ok ? parseLichSuThuTienRows(historyRes.rows) : [],
      catalog: catalogRes.ok
        ? parseDanhMucRows(catalogRes.rows)
        : {
            services: [],
            regions: [],
            cycles: [],
            processingStatuses: [],
            familyRules: [],
            sources: [],
            txTypes: [],
            receivingAccounts: [],
          },
    };

    return NextResponse.json({ success: true, data: syncData });
  } catch (err: unknown) {
    return NextResponse.json(
      {
        success: false,
        error:
          err instanceof Error
            ? err.message
            : "Lỗi máy chủ khi đồng bộ Google Sheet.",
      },
      { status: 500 }
    );
  }
}
