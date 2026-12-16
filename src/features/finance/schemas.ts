import { z } from "zod";
import { safeHttpUrlSchema, uuidSchema } from "@/lib/security/validators";
import {
  CurrencyCode,
  WalletType,
  TransactionType,
  SplitMethod,
  BillingCycle,
  SubscriptionStatus,
} from "@/types/database.types";

export const currencyCodeEnum = z.enum([
  "VND",
  "USD",
  "EUR",
  "JPY",
  "GBP",
  "SGD",
  "USDT",
]);

export const walletTypeEnum = z.enum([
  "cash",
  "bank",
  "credit",
  "e_wallet",
  "investment",
  "crypto",
]);

export const transactionTypeEnum = z.enum(["income", "expense", "transfer"]);

export const splitMethodEnum = z.enum(["equal", "exact", "percentage"]);

export const billingCycleEnum = z.enum([
  "weekly",
  "monthly",
  "quarterly",
  "yearly",
]);

export const subscriptionStatusEnum = z.enum([
  "active",
  "paused",
  "cancelled",
]);

// 1. Wallet Schemas
export const createWalletSchema = z.object({
  name: z
    .string()
    .min(1, "Tên ví không được để trống")
    .max(50, "Tên ví tối đa 50 ký tự")
    .trim(),
  type: walletTypeEnum.default("bank"),
  currency: currencyCodeEnum.default("VND"),
  balance: z.coerce.number().default(0),
  credit_limit: z.coerce.number().nullable().optional(),
  color: z.string().default("#3b82f6"),
  icon: z.string().default("wallet"),
  is_default: z.boolean().default(false),
});

export type CreateWalletFormData = z.infer<typeof createWalletSchema>;

export const transferWalletSchema = z.object({
  from_wallet_id: z.string().uuid("Vui lòng chọn ví nguồn"),
  to_wallet_id: z.string().uuid("Vui lòng chọn ví đích"),
  amount: z.coerce.number().positive("Số tiền chuyển phải lớn hơn 0"),
  note: z.string().max(255, "Ghi chú tối đa 255 ký tự").optional(),
  transaction_date: z.string().optional(),
});

export type TransferWalletFormData = z.infer<typeof transferWalletSchema>;

// 2. Transaction Schemas
export const createTransactionSchema = z.object({
  wallet_id: z.string().uuid("Vui lòng chọn ví giao dịch"),
  to_wallet_id: z.string().uuid().nullable().optional(),
  category_id: z.string().uuid().nullable().optional(),
  project_id: z.string().uuid().nullable().optional(),
  type: transactionTypeEnum.default("expense"),
  amount: z.coerce.number().positive("Số tiền giao dịch phải lớn hơn 0"),
  currency: currencyCodeEnum.default("VND"),
  merchant_or_payee: z.string().max(100).nullable().optional(),
  note: z.string().max(500).nullable().optional(),
  transaction_date: z.string().default(() => new Date().toISOString()),
  receipt_url: safeHttpUrlSchema.nullable().optional().or(z.literal("")),
  drive_file_id: z.string().max(255).nullable().optional(),
  receipt_file_name: z.string().max(255).nullable().optional(),
  ocr_extracted_data: z.record(z.any()).nullable().optional(),
});

export type CreateTransactionFormData = z.infer<typeof createTransactionSchema>;

// 3. Split Bill Schemas
export const splitParticipantItemSchema = z.object({
  user_id: z.string().uuid().nullable().optional(),
  participant_name: z.string().min(1, "Tên thành viên không được để trống").trim(),
  participant_email: z.string().email("Email không hợp lệ").nullable().optional().or(z.literal("")),
  owed_amount: z.coerce.number().min(0, "Số tiền phải >= 0"),
  is_payer: z.boolean().optional(),
});

export const createExpenseSplitSchema = z.object({
  title: z
    .string()
    .min(1, "Tiêu đề chia tiền không được để trống")
    .max(100, "Tiêu đề tối đa 100 ký tự")
    .trim(),
  total_amount: z.coerce.number().positive("Tổng hóa đơn phải lớn hơn 0"),
  currency: currencyCodeEnum.default("VND"),
  split_method: splitMethodEnum.default("equal"),
  project_id: z.string().uuid().nullable().optional(),
  payer_wallet_id: z.string().uuid().nullable().optional(),
  note: z.string().max(500).nullable().optional(),
  split_date: z.string().default(() => new Date().toISOString()),
  participants: z
    .array(splitParticipantItemSchema)
    .min(1, "Cần ít nhất 1 thành viên tham gia chia tiền"),
});

export type CreateExpenseSplitFormData = z.infer<typeof createExpenseSplitSchema>;

export const settleUpParticipantSchema = z.object({
  participant_id: z.string().uuid("ID thành viên không hợp lệ"),
  wallet_id: z.string().uuid("Vui lòng chọn ví nhận tiền tất toán"),
  settlement_note: z
    .string()
    .min(3, "Ghi chú tất toán bắt buộc tối thiểu 3 ký tự (Ví dụ: Đã nhận tiền qua chuyển khoản ACB)")
    .max(500, "Ghi chú tối đa 500 ký tự")
    .trim(),
  amount: z.coerce.number().positive("Số tiền thanh toán phải lớn hơn 0"),
});

export type SettleUpParticipantFormData = z.infer<typeof settleUpParticipantSchema>;

// 4. Subscriptions Schemas
export const createSubscriptionSchema = z.object({
  name: z
    .string()
    .min(1, "Tên dịch vụ không được để trống")
    .max(100, "Tên dịch vụ tối đa 100 ký tự")
    .trim(),
  wallet_id: z.string().uuid().nullable().optional(),
  category_id: z.string().uuid().nullable().optional(),
  amount: z.coerce.number().positive("Chi phí dịch vụ phải lớn hơn 0"),
  currency: currencyCodeEnum.default("VND"),
  billing_cycle: billingCycleEnum.default("monthly"),
  next_billing_date: z.string().min(1, "Ngày thanh toán tiếp theo bắt buộc"),
  remind_days_before: z.coerce.number().int().min(1).max(30).default(3),
  auto_record: z.boolean().default(false),
  status: subscriptionStatusEnum.default("active"),
  service_url: safeHttpUrlSchema.nullable().optional().or(z.literal("")),
  note: z.string().max(500).nullable().optional(),
});

export type CreateSubscriptionFormData = z.infer<typeof createSubscriptionSchema>;

// 5. AI Receipt OCR Response Schema
export const aiReceiptResultSchema = z.object({
  merchant_or_payee: z.string().default("Cửa hàng / Đối tác"),
  amount: z.number().positive(),
  currency: currencyCodeEnum.default("VND"),
  transaction_date: z.string().default(() => new Date().toISOString()),
  category_suggestion: z.string().default("Ăn uống & Cà phê"),
  items_summary: z.string().default("Chi tiết hóa đơn mua hàng"),
  confidence: z.number().min(0).max(1).default(0.9),
});

export type AIReceiptResult = z.infer<typeof aiReceiptResultSchema>;

