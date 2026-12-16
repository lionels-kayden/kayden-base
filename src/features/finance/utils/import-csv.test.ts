import { describe, expect, it } from "vitest";
import {
  autoDetectColumnMapping,
  buildTransactionDuplicateKey,
  parseCsvMatrix,
  parseFlexibleDateIso,
  parseFlexibleMoney,
  parseMappedCsvTransactions,
} from "./import-csv";

describe("finance import-csv utils", () => {
  it("parses RFC-4180 semicolon and comma CSVs with quoted fields", () => {
    const raw = `\uFEFF"Ngày giao dịch";"Nội dung";"Ghi nợ";"Ghi có"\r\n"15/12/2026";"Cơm trưa, Highlands";"125.000";""\r\n"16/12/2026";"Lương tháng 12";"";"25.000.000"`;
    const matrix = parseCsvMatrix(raw);
    expect(matrix).toHaveLength(3);
    expect(matrix[1][1]).toBe("Cơm trưa, Highlands");

    const mapping = autoDetectColumnMapping(matrix[0]);
    expect(mapping.dateCol).toBe(0);
    expect(mapping.merchantCol).toBe(1);
    expect(mapping.debitCol).toBe(2);
    expect(mapping.creditCol).toBe(3);

    const existingKey = buildTransactionDuplicateKey({
      transactionDate: parseFlexibleDateIso("15/12/2026")!,
      type: "expense",
      amount: 125000,
      merchantOrPayee: "Cơm trưa, Highlands",
    });

    const parsed = parseMappedCsvTransactions(matrix.slice(1), mapping, "VND", new Set([existingKey]));
    expect(parsed).toHaveLength(2);
    expect(parsed[0].type).toBe("expense");
    expect(parsed[0].amount).toBe(125000);
    expect(parsed[0].isDuplicate).toBe(true);
    expect(parsed[1].type).toBe("income");
    expect(parsed[1].amount).toBe(25000000);
    expect(parsed[1].isDuplicate).toBe(false);
  });

  it("parses flexible money formats accurately", () => {
    expect(parseFlexibleMoney("1.500.000 đ")).toBe(1_500_000);
    expect(parseFlexibleMoney("-450,000 VND")).toBe(-450_000);
    expect(parseFlexibleMoney("$1,250.75")).toBe(1250.75);
    expect(parseFlexibleMoney("(320.000)")).toBe(-320_000);
  });

  it("parses dd/MM/yyyy and yyyy-MM-dd dates cleanly", () => {
    const d1 = parseFlexibleDateIso("05/12/2026 14:30");
    expect(d1).toBeTruthy();
    expect(new Date(d1!).getDate()).toBe(5);

    const d2 = parseFlexibleDateIso("2026-12-01");
    expect(d2).toBeTruthy();
    expect(new Date(d2!).getMonth()).toBe(11);
  });
});
