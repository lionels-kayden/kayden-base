import { CurrencyCode } from "@/types/database.types";
import { SUPPORTED_CURRENCIES } from "@/lib/currency/exchange-rate";

export interface CsvColumnMapping {
  dateCol: number;
  amountCol: number;
  debitCol: number;
  creditCol: number;
  typeCol: number;
  merchantCol: number;
  noteCol: number;
  currencyCol: number;
  categoryCol: number;
}

export interface ParsedCsvImportRow {
  rowIndex: number;
  transactionDate: string;
  type: "income" | "expense";
  amount: number;
  currency: CurrencyCode;
  merchantOrPayee: string;
  note: string;
  categoryHint: string;
  duplicateKey: string;
  isDuplicate: boolean;
}

function normalizeHeader(input: string): string {
  return input
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/đ/g, "d")
    .replace(/Đ/g, "d")
    .toLowerCase()
    .trim();
}

export function detectCsvDelimiter(sampleText: string): "," | ";" | "\t" {
  const firstLine = sampleText.replace(/^\uFEFF/, "").split(/\r?\n/)[0] || "";
  let commas = 0;
  let semis = 0;
  let tabs = 0;
  let inQuotes = false;

  for (let i = 0; i < firstLine.length; i++) {
    const ch = firstLine[i];
    if (ch === '"') {
      inQuotes = !inQuotes;
    } else if (!inQuotes) {
      if (ch === ",") commas++;
      else if (ch === ";") semis++;
      else if (ch === "\t") tabs++;
    }
  }

  if (tabs >= semis && tabs >= commas && tabs > 0) return "\t";
  if (semis > commas) return ";";
  return ",";
}

/**
 * RFC-4180 compliant CSV/TSV parser supporting BOM, multi-line quoted cells, and escaped quotes.
 */
export function parseCsvMatrix(rawText: string, explicitDelimiter?: "," | ";" | "\t"): string[][] {
  const text = (rawText || "").replace(/^\uFEFF/, "");
  if (!text.trim()) return [];
  const delimiter = explicitDelimiter || detectCsvDelimiter(text);

  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let inQuotes = false;

  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    const next = text[i + 1];

    if (inQuotes) {
      if (ch === '"' && next === '"') {
        cell += '"';
        i++;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        cell += ch;
      }
      continue;
    }

    if (ch === '"') {
      inQuotes = true;
    } else if (ch === delimiter) {
      row.push(cell.trim());
      cell = "";
    } else if (ch === "\r" && next === "\n") {
      row.push(cell.trim());
      if (row.some((c) => c.length > 0)) rows.push(row);
      row = [];
      cell = "";
      i++;
    } else if (ch === "\n" || ch === "\r") {
      row.push(cell.trim());
      if (row.some((c) => c.length > 0)) rows.push(row);
      row = [];
      cell = "";
    } else {
      cell += ch;
    }
  }

  if (cell.length > 0 || row.length > 0) {
    row.push(cell.trim());
    if (row.some((c) => c.length > 0)) rows.push(row);
  }

  return rows;
}

export function autoDetectColumnMapping(headers: string[]): CsvColumnMapping {
  const norm = headers.map(normalizeHeader);
  const findCol = (patterns: RegExp[]): number =>
    norm.findIndex((h) => patterns.some((p) => p.test(h)));

  return {
    dateCol: findCol([/ngay/, /\bdate\b/, /time/, /thoi gian/, /posting/]),
    amountCol: findCol([/so tien goc/, /so tien/, /\bamount\b/, /value/, /gia tri/]),
    debitCol: findCol([/ghi no/, /phat sinh no/, /\bdebit\b/, /rut/, /chi ra/]),
    creditCol: findCol([/ghi co/, /phat sinh co/, /\bcredit\b/, /nop/, /thu vao/]),
    typeCol: findCol([/^loai$/, /loai giao dich/, /\btype\b/, /dc/]),
    merchantCol: findCol([/doi tac/, /merchant/, /payee/, /noi dung/, /dien giai/, /mo ta/, /description/]),
    noteCol: findCol([/ghi chu/, /\bnote\b/, /remark/, /memo/]),
    currencyCol: findCol([/tien te/, /loai tien/, /\bcurrency\b/, /\bccy\b/]),
    categoryCol: findCol([/danh muc/, /\bcategory\b/]),
  };
}

export function parseFlexibleMoney(raw: string): number | null {
  if (!raw || typeof raw !== "string") return null;
  let cleaned = raw
    .replace(/\b(VND|USD|EUR|JPY|GBP|SGD|USDT)\b/gi, "")
    .replace(/[₫đ$€£¥\s]/g, "")
    .trim();
  if (!cleaned) return null;

  let sign = 1;
  if (cleaned.startsWith("(") && cleaned.endsWith(")")) {
    sign = -1;
    cleaned = cleaned.slice(1, -1).trim();
  } else if (cleaned.startsWith("-")) {
    sign = -1;
    cleaned = cleaned.slice(1).trim();
  } else if (cleaned.startsWith("+")) {
    cleaned = cleaned.slice(1).trim();
  }

  if (!/^\d[\d.,]*$/.test(cleaned)) return null;

  // Determine decimal vs thousand separators carefully:
  // "1.500.000" -> 1500000; "1,500,000.50" -> 1500000.50; "1.500.000,25" -> 1500000.25
  const dots = (cleaned.match(/\./g) || []).length;
  const commas = (cleaned.match(/,/g) || []).length;

  let numericStr = cleaned;
  if (dots > 0 && commas > 0) {
    if (cleaned.lastIndexOf(",") > cleaned.lastIndexOf(".")) {
      numericStr = cleaned.replace(/\./g, "").replace(",", ".");
    } else {
      numericStr = cleaned.replace(/,/g, "");
    }
  } else if (dots > 1) {
    numericStr = cleaned.replace(/\./g, "");
  } else if (commas > 1) {
    numericStr = cleaned.replace(/,/g, "");
  } else if (dots === 1) {
    const [, dec = ""] = cleaned.split(".");
    numericStr = dec.length === 3 ? cleaned.replace(".", "") : cleaned;
  } else if (commas === 1) {
    const [, dec = ""] = cleaned.split(",");
    numericStr = dec.length === 3 ? cleaned.replace(",", "") : cleaned.replace(",", ".");
  }

  const num = Number(numericStr);
  if (!Number.isFinite(num) || num === 0) return null;
  return sign * num;
}

export function parseFlexibleDateIso(raw: string): string | null {
  const s = (raw || "").trim();
  if (!s) return null;

  // dd/MM/yyyy or dd-MM-yyyy with optional HH:mm(:ss)
  const dmyMatch = /^(\d{1,2})[/-](\d{1,2})[/-](\d{2,4})(?:\s+(\d{1,2}):(\d{2})(?::(\d{2}))?)?$/.exec(
    s
  );
  if (dmyMatch) {
    const day = Number(dmyMatch[1]);
    const month = Number(dmyMatch[2]);
    let year = Number(dmyMatch[3]);
    if (year < 100) year += 2000;
    const hh = dmyMatch[4] ? Number(dmyMatch[4]) : 9;
    const mm = dmyMatch[5] ? Number(dmyMatch[5]) : 0;
    const ss = dmyMatch[6] ? Number(dmyMatch[6]) : 0;
    const d = new Date(year, month - 1, day, hh, mm, ss);
    if (
      !isNaN(d.getTime()) &&
      d.getFullYear() === year &&
      d.getMonth() === month - 1 &&
      d.getDate() === day
    ) {
      return d.toISOString();
    }
  }

  // yyyy-MM-dd or yyyy/MM/dd with optional HH:mm(:ss)
  const ymdMatch = /^(\d{4})[/-](\d{1,2})[/-](\d{1,2})(?:[T\s](\d{1,2}):(\d{2})(?::(\d{2}))?)?/.exec(
    s
  );
  if (ymdMatch) {
    const year = Number(ymdMatch[1]);
    const month = Number(ymdMatch[2]);
    const day = Number(ymdMatch[3]);
    const hh = ymdMatch[4] ? Number(ymdMatch[4]) : 9;
    const mm = ymdMatch[5] ? Number(ymdMatch[5]) : 0;
    const ss = ymdMatch[6] ? Number(ymdMatch[6]) : 0;
    if (s.includes("Z") || /[+-]\d{2}:\d{2}$/.test(s)) {
      const iso = new Date(s);
      if (!isNaN(iso.getTime())) return iso.toISOString();
    }
    const d = new Date(year, month - 1, day, hh, mm, ss);
    if (
      !isNaN(d.getTime()) &&
      d.getFullYear() === year &&
      d.getMonth() === month - 1 &&
      d.getDate() === day
    ) {
      return d.toISOString();
    }
  }

  return null;
}

export function buildTransactionDuplicateKey(params: {
  transactionDate: string;
  type: string;
  amount: number;
  merchantOrPayee?: string | null;
}): string {
  const datePart = (params.transactionDate || "").slice(0, 10);
  const merchantPart = normalizeHeader(params.merchantOrPayee || "").slice(0, 48);
  const roundedAmt = Math.round(Math.abs(Number(params.amount) || 0) * 100);
  return `${datePart}|${params.type}|${roundedAmt}|${merchantPart}`;
}

export function parseMappedCsvTransactions(
  dataRows: string[][],
  mapping: CsvColumnMapping,
  defaultCurrency: CurrencyCode,
  existingDuplicateKeys: ReadonlySet<string> = new Set()
): ParsedCsvImportRow[] {
  const results: ParsedCsvImportRow[] = [];

  dataRows.forEach((cols, idx) => {
    const getCell = (colIdx: number) => (colIdx >= 0 && colIdx < cols.length ? cols[colIdx] : "");

    const dateIso = parseFlexibleDateIso(getCell(mapping.dateCol));
    if (!dateIso) return;

    let amount = 0;
    let type: "income" | "expense" = "expense";

    const debitVal = mapping.debitCol >= 0 ? parseFlexibleMoney(getCell(mapping.debitCol)) : null;
    const creditVal = mapping.creditCol >= 0 ? parseFlexibleMoney(getCell(mapping.creditCol)) : null;
    const signedAmt = mapping.amountCol >= 0 ? parseFlexibleMoney(getCell(mapping.amountCol)) : null;

    if (creditVal && Math.abs(creditVal) > 0 && (!debitVal || Math.abs(debitVal) === 0)) {
      amount = Math.abs(creditVal);
      type = "income";
    } else if (debitVal && Math.abs(debitVal) > 0) {
      amount = Math.abs(debitVal);
      type = "expense";
    } else if (signedAmt !== null && Math.abs(signedAmt) > 0) {
      amount = Math.abs(signedAmt);
      type = signedAmt > 0 ? "income" : "expense";
    } else {
      return;
    }

    const typeCell = normalizeHeader(getCell(mapping.typeCol));
    if (typeCell) {
      if (/(thu|income|credit|\bcr\b|nop|nhan)/.test(typeCell)) {
        type = "income";
      } else if (/(chi|expense|debit|\bdr\b|rut|tra)/.test(typeCell)) {
        type = "expense";
      }
    }

    const rawCurr = getCell(mapping.currencyCol).toUpperCase().trim() as CurrencyCode;
    const currency: CurrencyCode = (SUPPORTED_CURRENCIES as readonly string[]).includes(rawCurr)
      ? rawCurr
      : defaultCurrency;

    const merchantOrPayee = getCell(mapping.merchantCol).slice(0, 100);
    const note = getCell(mapping.noteCol).slice(0, 500);
    const categoryHint = getCell(mapping.categoryCol).slice(0, 80);

    const duplicateKey = buildTransactionDuplicateKey({
      transactionDate: dateIso,
      type,
      amount,
      merchantOrPayee,
    });

    results.push({
      rowIndex: idx + 1,
      transactionDate: dateIso,
      type,
      amount,
      currency,
      merchantOrPayee: merchantOrPayee || (type === "income" ? "Thu nhập từ sao kê" : "Chi tiêu từ sao kê"),
      note,
      categoryHint,
      duplicateKey,
      isDuplicate: existingDuplicateKeys.has(duplicateKey),
    });
  });

  return results;
}
