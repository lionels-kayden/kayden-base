import { TransactionWithDetails } from "@/types/database.types";
import { format, isValid, parseISO } from "date-fns";

/**
 * Escapes a single CSV field safely and mitigates CSV spreadsheet formula injection
 * (cells starting with =, +, -, @, tab, or carriage return in text columns).
 */
export function escapeCsvCell(value: unknown, isNumeric = false): string {
  if (value === null || value === undefined) return "";
  let str = String(value);
  if (!isNumeric && /^[=+\-@\t\r]/.test(str)) {
    str = `'${str}`;
  }
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

/**
 * Generates an Excel-friendly UTF-8 BOM CSV string for Vietnamese Finance ledgers.
 */
export function buildTransactionsCsv(transactions: TransactionWithDetails[]): string {
  const headers = [
    "Ngày giao dịch",
    "Loại",
    "Đối tác / Mô tả",
    "Danh mục",
    "Ví",
    "Ví đích (Chuyển khoản)",
    "Dự án",
    "Số tiền gốc",
    "Tiền tệ",
    "Quy đổi (VND)",
    "Ghi chú",
  ];

  const typeLabel: Record<string, string> = {
    income: "Thu nhập",
    expense: "Chi tiêu",
    transfer: "Chuyển ví",
  };

  const rows = transactions.map((tx) => {
    const parsed = tx.transaction_date ? parseISO(tx.transaction_date) : null;
    const dateFormatted =
      parsed && isValid(parsed) ? format(parsed, "yyyy-MM-dd HH:mm") : tx.transaction_date || "";

    const safeAmount = Number(tx.amount);
    const safeAmountInVnd = Number(tx.amount_in_vnd);

    return [
      escapeCsvCell(dateFormatted),
      escapeCsvCell(typeLabel[tx.type] || tx.type),
      escapeCsvCell(tx.merchant_or_payee || ""),
      escapeCsvCell(tx.category?.name || (tx.type === "transfer" ? "Chuyển nội bộ" : "Chưa phân loại")),
      escapeCsvCell(tx.wallet?.name || ""),
      escapeCsvCell(tx.to_wallet?.name || ""),
      escapeCsvCell(tx.project?.name || ""),
      escapeCsvCell(Number.isFinite(safeAmount) ? safeAmount : 0, true),
      escapeCsvCell(tx.currency),
      escapeCsvCell(Number.isFinite(safeAmountInVnd) ? safeAmountInVnd : 0, true),
      escapeCsvCell(tx.note || ""),
    ].join(",");
  });

  // Prepend UTF-8 BOM so Microsoft Excel opens Vietnamese diacritics cleanly
  return "\uFEFF" + [headers.map((h) => escapeCsvCell(h)).join(","), ...rows].join("\r\n");
}

export function downloadTransactionsCsv(
  transactions: TransactionWithDetails[],
  filename?: string
): void {
  const csv = buildTransactionsCsv(transactions);
  const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download =
    filename || `so-giao-dich-${format(new Date(), "yyyy-MM-dd")}.csv`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
