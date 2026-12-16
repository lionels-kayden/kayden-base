export type ExpiryAlertLevel =
  | "overdue"
  | "due_soon"
  | "upcoming"
  | "active"
  | "unknown";

export type SheetSyncMode = "empty" | "demo" | "readonly_sheet" | "apps_script_2way";

export interface FamilyGroupRow {
  rowNumber: number;
  groupCode: string;
  adminEmail: string;
  backupEmail: string;
  service: string;
  region: string;
  paymentCardLast4: string;
  billingDay: string;
  monthlyCostVnd: number;
  capacitySlots: number;
  usedSlots: number;
  emptySlots: number;
  fillRateText: string;
  expectedRevenueVnd: number;
  estimatedProfitVnd: number;
  status: string;
  notes: string;
}

export interface SheetCustomerRow {
  rowNumber: number;
  customerCode: string;
  fullName: string;
  zaloContact: string;
  memberEmail: string;
  groupCode: string;
  service: string;
  region: string;
  sourceOrCtv: string;
  startOrRenewDate: string;
  cycleMonths: number;
  dueDate: string;
  daysRemaining: number | null;
  expiryAlert: ExpiryAlertLevel;
  expiryAlertText: string;
  priceVnd: number;
  processingStatus: string;
  familyRule12m: string;
  reminderMessage: string;
  notes: string;
}

export interface PaymentHistoryRow {
  rowNumber: number;
  txCode: string;
  paymentDate: string;
  monthYear: string;
  customerCode: string;
  customerName: string;
  groupCode: string;
  service: string;
  txType: string;
  months: number;
  amountVnd: number;
  receivingAccount: string;
  sourceOrCtv: string;
  ctvCommissionVnd: number;
  notes: string;
}

export interface SheetCatalog {
  services: string[];
  regions: string[];
  cycles: string[];
  processingStatuses: string[];
  familyRules: string[];
  sources: string[];
  txTypes: string[];
  receivingAccounts: string[];
}

export interface SheetConnectionConfig {
  spreadsheetUrl: string;
  spreadsheetId: string;
  appsScriptUrl: string;
  appsScriptSecret: string;
  zaloTemplate: string;
  preferSheetMessage: boolean;
  defaultReceivingAccount: string;
  syncFinanceOnRenew: boolean;
}

export interface SheetsSyncPayload {
  mode: SheetSyncMode;
  syncedAt: string;
  familyGroups: FamilyGroupRow[];
  customers: SheetCustomerRow[];
  paymentHistory: PaymentHistoryRow[];
  catalog: SheetCatalog;
}
