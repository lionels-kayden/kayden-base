import type {
  ExpiryAlertLevel,
  FamilyGroupRow,
  PaymentHistoryRow,
  SheetCatalog,
  SheetCustomerRow,
} from "../types";

export const DEFAULT_ZALO_REMINDER_TEMPLATE =
  "Chào {ten_khach}, gói {dich_vu} (nhóm {ma_nhom}) của bạn sắp đến hạn vào ngày {han_dong_tien} ({con_lai}). Gia hạn {chu_ky} tháng là {gia_thu}. Bạn chuyển khoản qua {tai_khoan_nhan} giúp mình nhé!";

/**
 * Extracts a Google Spreadsheet ID from either a full Google Sheets URL or a raw ID.
 */
export function extractSpreadsheetId(input: string): string | null {
  const trimmed = input.trim();
  if (!trimmed) return null;

  if (/^[a-zA-Z0-9_-]{20,80}$/.test(trimmed)) {
    return trimmed;
  }

  const urlMatch = /\/spreadsheets\/d\/([a-zA-Z0-9_-]{20,80})/.exec(trimmed);
  if (urlMatch?.[1]) {
    return urlMatch[1];
  }

  return null;
}

/**
 * Strict SSRF guard for Google Apps Script Web App URLs.
 */
export function isValidAppsScriptUrl(url: string): boolean {
  const trimmed = url.trim();
  if (!trimmed) return false;
  try {
    const parsed = new URL(trimmed);
    return (
      parsed.protocol === "https:" &&
      parsed.hostname === "script.google.com" &&
      parsed.pathname.startsWith("/macros/s/")
    );
  } catch {
    return false;
  }
}

/**
 * RFC-4180 CSV parser supporting quoted fields, escaped quotes (""), and embedded newlines.
 */
export function parseCsvRows(csvText: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let inQuotes = false;

  const clean = csvText.replace(/^\uFEFF/, "");

  for (let i = 0; i < clean.length; i++) {
    const ch = clean[i];
    const next = clean[i + 1];

    if (inQuotes) {
      if (ch === '"' && next === '"') {
        field += '"';
        i++;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        field += ch;
      }
      continue;
    }

    if (ch === '"') {
      inQuotes = true;
    } else if (ch === ",") {
      row.push(field);
      field = "";
    } else if (ch === "\r" && next === "\n") {
      row.push(field);
      rows.push(row);
      row = [];
      field = "";
      i++;
    } else if (ch === "\n" || ch === "\r") {
      row.push(field);
      rows.push(row);
      row = [];
      field = "";
    } else {
      field += ch;
    }
  }

  if (field.length > 0 || row.length > 0) {
    row.push(field);
    rows.push(row);
  }

  return rows;
}

/**
 * Parses formatted VND numbers (e.g. "540.000 ₫", "100,000 đ", "-50.000").
 */
export function parseVndNumber(raw: string | number | null | undefined): number {
  if (typeof raw === "number") {
    return Number.isFinite(raw) ? Math.round(raw) : 0;
  }
  const str = String(raw || "").trim();
  if (!str) return 0;
  const isNeg = str.startsWith("-");
  const digitsOnly = str.replace(/[^\d]/g, "");
  if (!digitsOnly) return 0;
  const parsed = Number.parseInt(digitsOnly, 10);
  if (!Number.isFinite(parsed)) return 0;
  return isNeg ? -parsed : parsed;
}

function parseIntSafe(raw: string | number | null | undefined, fallback = 0): number {
  if (typeof raw === "number") return Number.isFinite(raw) ? Math.round(raw) : fallback;
  const digits = String(raw || "").replace(/[^\d-]/g, "");
  if (!digits) return fallback;
  const n = Number.parseInt(digits, 10);
  return Number.isFinite(n) ? n : fallback;
}

/**
 * Parses Vietnamese dates (`dd/MM/yyyy`, `d/M/yyyy`) or ISO (`yyyy-MM-dd`).
 */
export function parseVietnameseDate(raw: string): Date | null {
  const s = raw.trim();
  if (!s) return null;

  const dmy = /^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/.exec(s);
  if (dmy) {
    const day = Number(dmy[1]);
    const month = Number(dmy[2]);
    const year = Number(dmy[3]);
    const dt = new Date(year, month - 1, day, 0, 0, 0, 0);
    if (
      dt.getFullYear() === year &&
      dt.getMonth() === month - 1 &&
      dt.getDate() === day
    ) {
      return dt;
    }
    return null;
  }

  const ymd = /^(\d{4})[/-](\d{1,2})[/-](\d{1,2})/.exec(s);
  if (ymd) {
    const year = Number(ymd[1]);
    const month = Number(ymd[2]);
    const day = Number(ymd[3]);
    const dt = new Date(year, month - 1, day, 0, 0, 0, 0);
    if (
      dt.getFullYear() === year &&
      dt.getMonth() === month - 1 &&
      dt.getDate() === day
    ) {
      return dt;
    }
    return null;
  }

  return null;
}

export function formatVietnameseDate(date: Date): string {
  const d = String(date.getDate()).padStart(2, "0");
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const y = date.getFullYear();
  return `${d}/${m}/${y}`;
}

export function computeDaysRemaining(dueDateRaw: string, now = new Date()): number | null {
  const due = parseVietnameseDate(dueDateRaw);
  if (!due) return null;
  const todayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 0, 0, 0, 0);
  const diffMs = due.getTime() - todayStart.getTime();
  return Math.round(diffMs / 86_400_000);
}

export function classifyExpiryAlert(
  daysRemaining: number | null,
  sheetAlertText = ""
): ExpiryAlertLevel {
  if (daysRemaining !== null) {
    if (daysRemaining < 0) return "overdue";
    if (daysRemaining <= 3) return "due_soon";
    if (daysRemaining <= 7) return "upcoming";
    return "active";
  }

  const norm = sheetAlertText.trim().toLowerCase();
  if (!norm) return "unknown";
  if (norm.includes("quá hạn") || norm.includes("qua han")) return "overdue";
  if (norm.includes("sắp hết hạn") || norm.includes("hôm nay")) return "due_soon";
  if (norm.includes("còn hạn") || norm.includes("đã gia hạn")) return "active";
  return "unknown";
}

/**
 * Normalizes a Vietnamese phone number for Zalo (0xxxxxxxxx).
 */
export function normalizeZaloPhone(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;

  let digits = trimmed.replace(/[^\d+]/g, "");
  if (digits.startsWith("+84")) {
    digits = "0" + digits.slice(3);
  } else if (digits.startsWith("84") && digits.length >= 11) {
    digits = "0" + digits.slice(2);
  } else {
    digits = digits.replace(/\+/g, "");
  }

  if (/^0\d{8,10}$/.test(digits)) {
    return digits;
  }
  return null;
}

/**
 * Builds a clickable Zalo direct link (`https://zalo.me/...`) from phone number or existing URL.
 */
export function buildZaloUrl(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;

  if (/^https:\/\/(zalo\.me|chat\.zalo\.me)\//i.test(trimmed)) {
    return trimmed;
  }

  const phone = normalizeZaloPhone(trimmed);
  return phone ? `https://zalo.me/${phone}` : null;
}

export function formatVndCurrency(amount: number): string {
  return `${Math.round(amount).toLocaleString("vi-VN")} ₫`;
}

export function renderZaloReminderMessage(
  customer: SheetCustomerRow,
  template = DEFAULT_ZALO_REMINDER_TEMPLATE,
  defaultBankAccount = "",
  preferSheetMessage = true
): string {
  const sheetMsg = customer.reminderMessage?.trim();
  if (preferSheetMessage && sheetMsg) {
    return sheetMsg;
  }

  const remainingLabel =
    customer.daysRemaining === null
      ? customer.expiryAlertText || "sắp đến hạn"
      : customer.daysRemaining < 0
        ? `quá hạn ${Math.abs(customer.daysRemaining)} ngày`
        : customer.daysRemaining === 0
          ? "hết hạn hôm nay"
          : `còn ${customer.daysRemaining} ngày`;

  const replacements: Record<string, string> = {
    "{ten_khach}": customer.fullName || "bạn",
    "{ma_kh}": customer.customerCode || "",
    "{dich_vu}": customer.service || "gói dịch vụ",
    "{ma_nhom}": customer.groupCode || "",
    "{han_dong_tien}": customer.dueDate || "",
    "{con_lai}": remainingLabel,
    "{chu_ky}": String(customer.cycleMonths || 1),
    "{gia_thu}": customer.priceVnd > 0 ? formatVndCurrency(customer.priceVnd) : "theo gói",
    "{tai_khoan_nhan}": defaultBankAccount.trim() || "tài khoản ngân hàng",
  };

  let out = template || DEFAULT_ZALO_REMINDER_TEMPLATE;
  for (const [token, val] of Object.entries(replacements)) {
    out = out.split(token).join(val);
  }
  return out;
}

function findHeaderRowIndex(rows: string[][], expectedColAMarkers: string[]): number {
  const limit = Math.min(rows.length, 6);
  for (let i = 0; i < limit; i++) {
    const colA = String(rows[i]?.[0] || "").trim().toLowerCase();
    if (expectedColAMarkers.some((marker) => colA.includes(marker.toLowerCase()))) {
      return i;
    }
  }
  return 0;
}

function cell(row: string[], idx: number): string {
  return String(row[idx] ?? "").trim();
}

export function parseKhoFamilyRows(rows: string[][]): FamilyGroupRow[] {
  if (rows.length === 0) return [];
  const headerIdx = findHeaderRowIndex(rows, ["mã nhóm"]);
  const result: FamilyGroupRow[] = [];

  for (let i = headerIdx + 1; i < rows.length; i++) {
    const row = rows[i];
    if (!row) continue;
    const groupCode = cell(row, 0);
    if (!groupCode || groupCode.toUpperCase().startsWith("TỔNG")) continue;

    result.push({
      rowNumber: i + 1,
      groupCode,
      adminEmail: cell(row, 1),
      backupEmail: cell(row, 2),
      service: cell(row, 3),
      region: cell(row, 4),
      paymentCardLast4: cell(row, 5),
      billingDay: cell(row, 6),
      monthlyCostVnd: parseVndNumber(cell(row, 7)),
      capacitySlots: parseIntSafe(cell(row, 8), 0),
      usedSlots: parseIntSafe(cell(row, 9), 0),
      emptySlots: parseIntSafe(cell(row, 10), 0),
      fillRateText: cell(row, 11),
      expectedRevenueVnd: parseVndNumber(cell(row, 12)),
      estimatedProfitVnd: parseVndNumber(cell(row, 13)),
      status: cell(row, 14),
      notes: cell(row, 15),
    });
  }

  return result;
}

export function parseKhachHangRows(rows: string[][], now = new Date()): SheetCustomerRow[] {
  if (rows.length === 0) return [];
  const headerIdx = findHeaderRowIndex(rows, ["mã kh"]);
  const result: SheetCustomerRow[] = [];

  for (let i = headerIdx + 1; i < rows.length; i++) {
    const row = rows[i];
    if (!row) continue;
    const customerCode = cell(row, 0);
    const fullName = cell(row, 1);
    if (!customerCode && !fullName) continue;
    if (customerCode.toUpperCase().startsWith("TỔNG")) continue;

    const dueDate = cell(row, 10);
    const rawDaysRemaining = cell(row, 11);
    const parsedDaysFromDate = computeDaysRemaining(dueDate, now);
    const daysRemaining =
      parsedDaysFromDate !== null
        ? parsedDaysFromDate
        : rawDaysRemaining
          ? parseIntSafe(rawDaysRemaining, 0)
          : null;
    const expiryAlertText = cell(row, 12);

    result.push({
      rowNumber: i + 1,
      customerCode,
      fullName,
      zaloContact: cell(row, 2),
      memberEmail: cell(row, 3),
      groupCode: cell(row, 4),
      service: cell(row, 5),
      region: cell(row, 6),
      sourceOrCtv: cell(row, 7),
      startOrRenewDate: cell(row, 8),
      cycleMonths: Math.max(1, parseIntSafe(cell(row, 9), 1)),
      dueDate,
      daysRemaining,
      expiryAlert: classifyExpiryAlert(daysRemaining, expiryAlertText),
      expiryAlertText,
      priceVnd: parseVndNumber(cell(row, 13)),
      processingStatus: cell(row, 14),
      familyRule12m: cell(row, 15),
      reminderMessage: cell(row, 16),
      notes: cell(row, 17),
    });
  }

  return result;
}

export function parseLichSuThuTienRows(rows: string[][]): PaymentHistoryRow[] {
  if (rows.length === 0) return [];
  const headerIdx = findHeaderRowIndex(rows, ["mã gd"]);
  const result: PaymentHistoryRow[] = [];

  for (let i = headerIdx + 1; i < rows.length; i++) {
    const row = rows[i];
    if (!row) continue;
    const txCode = cell(row, 0);
    const paymentDate = cell(row, 1);
    const customerName = cell(row, 4);
    if (!txCode && !paymentDate && !customerName) continue;
    if (txCode.toUpperCase().startsWith("TỔNG")) continue;

    result.push({
      rowNumber: i + 1,
      txCode,
      paymentDate,
      monthYear: cell(row, 2),
      customerCode: cell(row, 3),
      customerName,
      groupCode: cell(row, 5),
      service: cell(row, 6),
      txType: cell(row, 7),
      months: Math.max(1, parseIntSafe(cell(row, 8), 1)),
      amountVnd: parseVndNumber(cell(row, 9)),
      receivingAccount: cell(row, 10),
      sourceOrCtv: cell(row, 11),
      ctvCommissionVnd: parseVndNumber(cell(row, 12)),
      notes: cell(row, 13),
    });
  }

  return result;
}

export function parseDanhMucRows(rows: string[][]): SheetCatalog {
  const catalog: SheetCatalog = {
    services: [],
    regions: [],
    cycles: [],
    processingStatuses: [],
    familyRules: [],
    sources: [],
    txTypes: [],
    receivingAccounts: [],
  };
  if (rows.length === 0) return catalog;

  const headerIdx = findHeaderRowIndex(rows, ["dịch vụ", "danh mục"]);
  const pushUnique = (arr: string[], val: string) => {
    if (val && !arr.includes(val)) arr.push(val);
  };

  for (let i = headerIdx + 1; i < rows.length; i++) {
    const row = rows[i];
    if (!row) continue;
    pushUnique(catalog.services, cell(row, 0));
    pushUnique(catalog.regions, cell(row, 1));
    pushUnique(catalog.cycles, cell(row, 2));
    pushUnique(catalog.processingStatuses, cell(row, 3));
    pushUnique(catalog.familyRules, cell(row, 4));
    pushUnique(catalog.sources, cell(row, 5));
    pushUnique(catalog.txTypes, cell(row, 6));
    pushUnique(catalog.receivingAccounts, cell(row, 7));
  }

  return catalog;
}
