import type { SheetsSyncPayload } from "./types";

export function buildEmptySheetsPayload(now = new Date()): SheetsSyncPayload {
  return {
    mode: "empty",
    syncedAt: now.toISOString(),
    familyGroups: [],
    customers: [],
    paymentHistory: [],
    catalog: {
      services: ["Google AI Pro", "Google One 5TB"],
      regions: ["Việt Nam"],
      cycles: ["1", "2", "3", "6", "12"],
      processingStatuses: [
        "Còn hạn",
        "Đã nhắc Zalo",
        "Chờ phản hồi",
        "Sắp hết hạn",
        "Quá hạn",
        "Đã gia hạn",
      ],
      familyRules: [
        "Đủ điều kiện (0 lần/12T)",
        "Đã đổi 1 lần (Cần chờ)",
        "Không xác định",
      ],
      sources: ["Trực tiếp (FB/Zalo)", "Website"],
      txTypes: ["Mới", "Gia hạn", "Nâng cấp", "Hoàn tiền"],
      receivingAccounts: [],
    },
  };
}

export function buildDemoSheetsPayload(now = new Date()): SheetsSyncPayload {
  return buildEmptySheetsPayload(now);
}
