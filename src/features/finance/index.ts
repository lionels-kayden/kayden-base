export const FINANCE_FEATURE_META = {
  name: "finance",
  version: "1.0.0",
  title: "Advanced Personal & Group Finance Engine",
} as const;

// Schemas & Types
export * from "./schemas";

// Server Actions
export * from "./actions";

// Hooks
export { useFinanceSummary } from "./hooks/use-finance-summary";

// Components
export { NetWorthWalletsBar } from "./components/net-worth-wallets-bar";
export { CashflowAnalyticsCharts } from "./components/cashflow-analytics-charts";
export { TransactionsLedger } from "./components/transactions-ledger";
export { AiReceiptOcrModal } from "./components/ai-receipt-ocr-modal";
export { SplitBillManager } from "./components/split-bill-manager";
export { SubscriptionsTracker } from "./components/subscriptions-tracker";
