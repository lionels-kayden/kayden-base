import { describe, expect, it } from "vitest";
import { buildTransactionsCsv, escapeCsvCell } from "./export-csv";
import type { TransactionWithDetails } from "@/types/database.types";

describe("escapeCsvCell", () => {
  it("neutralizes spreadsheet formula prefixes on text cells", () => {
    expect(escapeCsvCell("=SUM(A1:A2)")).toBe("'=SUM(A1:A2)");
    expect(escapeCsvCell("+123")).toBe("'+123");
    expect(escapeCsvCell("-cmd")).toBe("'-cmd");
    expect(escapeCsvCell("@evil")).toBe("'@evil");
  });

  it("does not prefix negative numbers when isNumeric is true", () => {
    expect(escapeCsvCell(-50000, true)).toBe("-50000");
  });
});

describe("buildTransactionsCsv", () => {
  it("includes UTF-8 BOM and all expected columns", () => {
    const sample: TransactionWithDetails = {
      id: "tx-1",
      user_id: "user-1",
      wallet_id: "w-1",
      to_wallet_id: null,
      category_id: "cat-1",
      project_id: null,
      type: "expense",
      amount: 55000,
      currency: "VND",
      exchange_rate_to_vnd: 1,
      amount_in_vnd: 55000,
      merchant_or_payee: "Highlands Coffee",
      note: "Cà phê sáng",
      transaction_date: "2026-12-15T08:30:00.000Z",
      receipt_url: null,
      drive_file_id: null,
      receipt_file_name: null,
      ocr_extracted_data: null,
      created_at: "2026-12-15T08:30:00.000Z",
      updated_at: "2026-12-15T08:30:00.000Z",
      wallet: { id: "w-1", name: "Tiền mặt", currency: "VND" } as any,
      category: { id: "cat-1", name: "Ăn uống" } as any,
    };

    const csv = buildTransactionsCsv([sample]);
    expect(csv.startsWith("\uFEFF")).toBe(true);
    expect(csv).toContain("Highlands Coffee");
    expect(csv).toContain("55000");
    expect(csv).toContain("Ăn uống");
  });
});
