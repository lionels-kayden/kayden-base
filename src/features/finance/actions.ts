"use server";

import { revalidatePath } from "next/cache";
import { createClient, createAdminClient } from "@/lib/supabase/server";
import { isLocalDemoMode } from "@/lib/demo-mode";
import {
  CreateWalletFormData,
  createWalletSchema,
  TransferWalletFormData,
  transferWalletSchema,
  CreateTransactionFormData,
  createTransactionSchema,
  CreateExpenseSplitFormData,
  createExpenseSplitSchema,
  SettleUpParticipantFormData,
  settleUpParticipantSchema,
  CreateSubscriptionFormData,
  createSubscriptionSchema,
  AIReceiptResult,
  aiReceiptResultSchema,
  currencyCodeEnum,
} from "./schemas";
import {
  Wallet,
  WalletUpdate,
  FinanceCategory,
  Transaction,
  TransactionUpdate,
  TransactionWithDetails,
  ExpenseSplitWithParticipants,
  SubscriptionUpdate,
  SubscriptionWithDetails,
} from "@/types/database.types";
import {
  BASELINE_RATES_TO_VND,
  convertCurrency,
  convertCurrencyWithRates,
  CurrencyCode,
  getExchangeRates,
} from "@/lib/currency/exchange-rate";
import { parseVietnameseMoney, parseVietnameseNaturalInput } from "@/lib/nlp/vi-parser";
import { getAIModel } from "@/lib/ai/gateway";
import { decryptSecret } from "@/lib/security/crypto";
import { requireModuleUnlock } from "@/lib/security/module-lock";
import { uuidSchema, formatActionError } from "@/lib/security/validators";
import { generateObject } from "ai";
import { google } from "googleapis";
import { addMonths, addWeeks, addYears, format, parseISO, isValid } from "date-fns";
import { z } from "zod";

const createFinanceCategorySchema = z.object({
  name: z.string().trim().min(1, "Tên danh mục không được để trống").max(80, "Tối đa 80 ký tự"),
  type: z.enum(["income", "expense"]),
  icon: z.string().trim().max(40).optional(),
  color: z.string().trim().max(24).optional(),
  monthly_budget_limit: z.number().nonnegative("Hạn mức ngân sách không hợp lệ").nullable().optional(),
});

function parseSafeReceiptImage(dataUrl: string): Buffer | null {
  const match = /^data:image\/(png|jpeg|jpg|webp);base64,([A-Za-z0-9+/=\s]+)$/i.exec(dataUrl.trim());
  if (!match) return null;
  const mimeSubtype = match[1].toLowerCase();
  const base64Body = match[2].replace(/\s+/g, "");
  if (base64Body.length > 5_600_000) return null;
  const buf = Buffer.from(base64Body, "base64");
  if (buf.byteLength < 12 || buf.byteLength > 4 * 1024 * 1024) return null;

  const isPng = buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47;
  const isJpeg = buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff;
  const isWebp =
    buf.subarray(0, 4).toString("ascii") === "RIFF" &&
    buf.subarray(8, 12).toString("ascii") === "WEBP";

  if (
    (mimeSubtype === "png" && isPng) ||
    ((mimeSubtype === "jpeg" || mimeSubtype === "jpg") && isJpeg) ||
    (mimeSubtype === "webp" && isWebp)
  ) {
    return buf;
  }
  return null;
}

// =============================================================================
// 1. WALLET ACTIONS
// =============================================================================

export async function getWalletsAction(): Promise<{
  success: boolean;
  wallets?: Wallet[];
  error?: string;
}> {
  if (isLocalDemoMode()) {
    return { success: true, wallets: [] };
  }

  try {
    const supabase = await createClient();
    const {
      data: { user },
      error: userError,
    } = await supabase.auth.getUser();

    if (userError || !user) {
      return { success: false, error: "Bạn chưa đăng nhập." };
    }

    const lockError = await requireModuleUnlock(user.id, "finance");
    if (lockError) {
      return { success: false, error: lockError };
    }

    const { data, error } = await supabase
      .from("wallets")
      .select("*")
      .eq("user_id", user.id)
      .eq("is_archived", false)
      .order("is_default", { ascending: false })
      .order("created_at", { ascending: true });

    if (error) {
      return { success: false, error: error.message };
    }

    return { success: true, wallets: data as Wallet[] };
  } catch (err: any) {
    return { success: false, error: err.message || "Lỗi lấy danh sách ví." };
  }
}

export async function createWalletAction(
  rawInput: CreateWalletFormData
): Promise<{ success: boolean; wallet?: Wallet; error?: string }> {
  try {
    const data = createWalletSchema.parse(rawInput);
    const supabase = await createClient();
    const {
      data: { user },
      error: userError,
    } = await supabase.auth.getUser();

    if (userError || !user) {
      return { success: false, error: "Bạn chưa đăng nhập." };
    }

    const lockError = await requireModuleUnlock(user.id, "finance");
    if (lockError) {
      return { success: false, error: lockError };
    }

    // If marked default, unset existing defaults first
    if (data.is_default) {
      await supabase
        .from("wallets")
        .update({ is_default: false })
        .eq("user_id", user.id);
    }

    const { data: newWallet, error } = await supabase
      .from("wallets")
      .insert({
        user_id: user.id,
        name: data.name,
        type: data.type,
        currency: data.currency,
        balance: data.balance || 0,
        credit_limit: data.credit_limit || null,
        color: data.color || "#3b82f6",
        icon: data.icon || "wallet",
        is_default: data.is_default,
      })
      .select()
      .single();

    if (error || !newWallet) {
      return { success: false, error: error?.message || "Không thể tạo ví mới." };
    }

    revalidatePath("/finance");
    return { success: true, wallet: newWallet as Wallet };
  } catch (err: any) {
    return { success: false, error: err.message || "Lỗi tạo ví tài chính." };
  }
}

export async function updateWalletAction(
  id: string,
  rawData: Partial<CreateWalletFormData>
): Promise<{ success: boolean; wallet?: Wallet; error?: string }> {
  try {
    uuidSchema.parse(id);
    const data = createWalletSchema.partial().parse(rawData);
    const supabase = await createClient();
    const {
      data: { user },
      error: userError,
    } = await supabase.auth.getUser();

    if (userError || !user) {
      return { success: false, error: "Bạn chưa đăng nhập." };
    }

    const lockError = await requireModuleUnlock(user.id, "finance");
    if (lockError) {
      return { success: false, error: lockError };
    }

    const { data: existingWallet, error: existingErr } = await supabase
      .from("wallets")
      .select("id, currency")
      .eq("id", id)
      .eq("user_id", user.id)
      .single();

    if (existingErr || !existingWallet) {
      return { success: false, error: "Không tìm thấy ví hoặc bạn không có quyền cập nhật." };
    }

    if (data.currency !== undefined && data.currency !== existingWallet.currency) {
      const { count: txCount, error: txCountErr } = await supabase
        .from("transactions")
        .select("id", { count: "exact", head: true })
        .eq("user_id", user.id)
        .or(`wallet_id.eq.${id},to_wallet_id.eq.${id}`);

      if (txCountErr) {
        return { success: false, error: "Không thể kiểm tra lịch sử giao dịch của ví." };
      }
      if ((txCount ?? 0) > 0) {
        return {
          success: false,
          error:
            "Không thể đổi loại tiền tệ của ví đã có giao dịch phát sinh để tránh sai lệch số dư. Hãy tạo ví mới với đơn vị tiền tệ mong muốn.",
        };
      }
    }

    if (data.is_default) {
      await supabase
        .from("wallets")
        .update({ is_default: false })
        .eq("user_id", user.id);
    }

    const updateFields: WalletUpdate = {
      updated_at: new Date().toISOString(),
    };
    if (data.name !== undefined) updateFields.name = data.name;
    if (data.type !== undefined) updateFields.type = data.type;
    if (data.currency !== undefined) updateFields.currency = data.currency;
    if (data.balance !== undefined) updateFields.balance = data.balance;
    if (data.credit_limit !== undefined) updateFields.credit_limit = data.credit_limit;
    if (data.color !== undefined) updateFields.color = data.color;
    if (data.icon !== undefined) updateFields.icon = data.icon;
    if (data.is_default !== undefined) updateFields.is_default = data.is_default;

    const { data: updated, error } = await supabase
      .from("wallets")
      .update(updateFields)
      .eq("id", id)
      .eq("user_id", user.id)
      .select()
      .single();

    if (error || !updated) {
      return { success: false, error: error?.message || "Không thể cập nhật ví." };
    }

    revalidatePath("/finance");
    return { success: true, wallet: updated as Wallet };
  } catch (err: any) {
    return { success: false, error: err.message || "Lỗi cập nhật ví." };
  }
}

export async function transferBetweenWalletsAction(
  rawData: TransferWalletFormData
): Promise<{ success: boolean; transaction?: Transaction; error?: string }> {
  try {
    const data = transferWalletSchema.parse(rawData);
    const supabase = await createClient();
    const {
      data: { user },
      error: userError,
    } = await supabase.auth.getUser();

    if (userError || !user) {
      return { success: false, error: "Bạn chưa đăng nhập." };
    }

    const lockError = await requireModuleUnlock(user.id, "finance");
    if (lockError) {
      return { success: false, error: lockError };
    }

    if (data.from_wallet_id === data.to_wallet_id) {
      return { success: false, error: "Ví nguồn và ví đích không được trùng nhau." };
    }

    // Verify both source and destination wallets belong to user
    const { data: walletRows, error: wErr } = await supabase
      .from("wallets")
      .select("id, currency, balance")
      .eq("user_id", user.id)
      .in("id", [data.from_wallet_id, data.to_wallet_id]);

    if (wErr || !walletRows || walletRows.length < 2) {
      return { success: false, error: "Không tìm thấy ví nguồn hoặc ví đích hợp lệ." };
    }

    const sourceWallet = walletRows.find((w) => w.id === data.from_wallet_id)!;
    const destWallet = walletRows.find((w) => w.id === data.to_wallet_id)!;

    const sourceCurrency = (sourceWallet.currency || "VND") as CurrencyCode;
    const destCurrency = (destWallet.currency || "VND") as CurrencyCode;
    const { convertedAmount: amountInVnd, rate: rateToVnd } = await convertCurrency(
      data.amount,
      sourceCurrency,
      "VND"
    );

    const destConv =
      sourceCurrency === destCurrency
        ? { convertedAmount: data.amount }
        : await convertCurrency(data.amount, sourceCurrency, destCurrency);

    const baseInsert: Record<string, any> = {
      user_id: user.id,
      wallet_id: data.from_wallet_id,
      to_wallet_id: data.to_wallet_id,
      type: "transfer",
      amount: data.amount,
      currency: sourceCurrency,
      exchange_rate_to_vnd: rateToVnd,
      amount_in_vnd: amountInVnd,
      note:
        sourceCurrency !== destCurrency
          ? `${data.note || "Chuyển tiền giữa các ví"} (Quy đổi: ${data.amount} ${sourceCurrency} → ${destConv.convertedAmount} ${destCurrency})`
          : data.note || "Chuyển tiền giữa các ví",
      transaction_date: data.transaction_date || new Date().toISOString(),
    };

    // Pass to_wallet_amount when cross-currency; fallback gracefully if DB predates column migration
    let tx: any = null;
    let insertErr: any = null;

    if (sourceCurrency !== destCurrency) {
      const attempt = await supabase
        .from("transactions")
        .insert({
          ...baseInsert,
          wallet_amount: data.amount,
          to_wallet_amount: destConv.convertedAmount,
        } as any)
        .select()
        .single();
      tx = attempt.data;
      insertErr = attempt.error;

      // Legacy DB without to_wallet_amount column: insert base row and apply cross-currency delta correction
      if (insertErr && String(insertErr.message || "").includes("column")) {
        const retry = await supabase
          .from("transactions")
          .insert(baseInsert as any)
          .select()
          .single();
        tx = retry.data;
        insertErr = retry.error;
        if (!insertErr && tx) {
          const correctionDelta = destConv.convertedAmount - data.amount;
          if (Math.abs(correctionDelta) > 0.0001) {
            await supabase
              .from("wallets")
              .update({
                balance: Number(destWallet.balance) + destConv.convertedAmount,
                updated_at: new Date().toISOString(),
              })
              .eq("id", destWallet.id)
              .eq("user_id", user.id);
          }
        }
      }
    } else {
      const res = await supabase
        .from("transactions")
        .insert(baseInsert as any)
        .select()
        .single();
      tx = res.data;
      insertErr = res.error;
    }

    if (insertErr || !tx) {
      return { success: false, error: insertErr?.message || "Không thể thực hiện chuyển tiền." };
    }

    revalidatePath("/finance");
    return { success: true, transaction: tx as Transaction };
  } catch (err: any) {
    return { success: false, error: err.message || "Lỗi thực hiện chuyển ví." };
  }
}

export async function archiveWalletAction(
  id: string
): Promise<{ success: boolean; error?: string }> {
  try {
    uuidSchema.parse(id);
    const supabase = await createClient();
    const {
      data: { user },
      error: userError,
    } = await supabase.auth.getUser();

    if (userError || !user) {
      return { success: false, error: "Bạn chưa đăng nhập." };
    }

    const lockError = await requireModuleUnlock(user.id, "finance");
    if (lockError) {
      return { success: false, error: lockError };
    }

    const { error } = await supabase
      .from("wallets")
      .update({ is_archived: true, updated_at: new Date().toISOString() })
      .eq("id", id)
      .eq("user_id", user.id);

    if (error) {
      return { success: false, error: error.message };
    }

    revalidatePath("/finance");
    return { success: true };
  } catch (err: any) {
    return { success: false, error: err.message || "Lỗi lưu trữ ví." };
  }
}

// =============================================================================
// 2. CATEGORY ACTIONS
// =============================================================================

export async function getFinanceCategoriesAction(): Promise<{
  success: boolean;
  categories?: FinanceCategory[];
  error?: string;
}> {
  if (isLocalDemoMode()) {
    return { success: true, categories: [] };
  }

  try {
    const supabase = await createClient();
    const {
      data: { user },
      error: userError,
    } = await supabase.auth.getUser();

    if (userError || !user) {
      return { success: false, error: "Bạn chưa đăng nhập." };
    }

    const lockError = await requireModuleUnlock(user.id, "finance");
    if (lockError) {
      return { success: false, error: lockError };
    }

    const { data, error } = await supabase
      .from("finance_categories")
      .select("*")
      .or(`is_system.eq.true,user_id.eq.${user.id}`)
      .order("type", { ascending: false })
      .order("name", { ascending: true });

    if (error) {
      return { success: false, error: error.message };
    }

    return { success: true, categories: data as FinanceCategory[] };
  } catch (err: any) {
    return { success: false, error: err.message || "Lỗi lấy danh mục tài chính." };
  }
}

export async function createFinanceCategoryAction(rawData: {
  name: string;
  type: "income" | "expense";
  icon?: string;
  color?: string;
  monthly_budget_limit?: number | null;
}): Promise<{ success: boolean; category?: FinanceCategory; error?: string }> {
  try {
    const parsed = createFinanceCategorySchema.safeParse(rawData);
    if (!parsed.success) {
      return {
        success: false,
        error: parsed.error.errors[0]?.message || "Dữ liệu danh mục không hợp lệ.",
      };
    }
    const data = parsed.data;
    const supabase = await createClient();
    const {
      data: { user },
      error: userError,
    } = await supabase.auth.getUser();

    if (userError || !user) {
      return { success: false, error: "Bạn chưa đăng nhập." };
    }

    const lockError = await requireModuleUnlock(user.id, "finance");
    if (lockError) {
      return { success: false, error: lockError };
    }

    const { data: newCat, error } = await supabase
      .from("finance_categories")
      .insert({
        user_id: user.id,
        name: data.name,
        type: data.type,
        icon: data.icon || "tag",
        color: data.color || "#6b7280",
        monthly_budget_limit: data.monthly_budget_limit || null,
        is_system: false,
      })
      .select()
      .single();

    if (error || !newCat) {
      return { success: false, error: error?.message || "Không thể tạo danh mục." };
    }

    revalidatePath("/finance");
    return { success: true, category: newCat as FinanceCategory };
  } catch (err: unknown) {
    return { success: false, error: formatActionError(err, "Lỗi tạo danh mục chi tiêu.") };
  }
}

export async function updateFinanceCategoryAction(
  id: string,
  rawData: {
    name?: string;
    color?: string;
    icon?: string;
    monthly_budget_limit?: number | null;
  }
): Promise<{ success: boolean; category?: FinanceCategory; error?: string }> {
  try {
    uuidSchema.parse(id);
    const parsed = createFinanceCategorySchema.partial().parse(rawData);
    const supabase = await createClient();
    const {
      data: { user },
      error: userError,
    } = await supabase.auth.getUser();

    if (userError || !user) {
      return { success: false, error: "Bạn chưa đăng nhập." };
    }

    const lockError = await requireModuleUnlock(user.id, "finance");
    if (lockError) {
      return { success: false, error: lockError };
    }

    const { data: existing } = await supabase
      .from("finance_categories")
      .select("id, user_id, is_system")
      .eq("id", id)
      .single();

    if (!existing || (existing.user_id && existing.user_id !== user.id)) {
      return { success: false, error: "Không tìm thấy danh mục hợp lệ." };
    }

    // For system categories, allow updating monthly_budget_limit/color if owned or insert override blocked cleanly
    const updatePayload: {
      monthly_budget_limit?: number | null;
      name?: string;
      color?: string;
      icon?: string;
    } = {};
    if (parsed.monthly_budget_limit !== undefined) {
      updatePayload.monthly_budget_limit = parsed.monthly_budget_limit;
    }
    if (!existing.is_system) {
      if (parsed.name !== undefined) updatePayload.name = parsed.name;
      if (parsed.color !== undefined) updatePayload.color = parsed.color;
      if (parsed.icon !== undefined) updatePayload.icon = parsed.icon;
    }

    if (Object.keys(updatePayload).length === 0) {
      return { success: false, error: "Không có thay đổi hợp lệ để cập nhật." };
    }

    const { data: updated, error } = await supabase
      .from("finance_categories")
      .update(updatePayload)
      .eq("id", id)
      .select()
      .single();

    if (error || !updated) {
      return { success: false, error: error?.message || "Không thể cập nhật danh mục." };
    }

    revalidatePath("/finance");
    return { success: true, category: updated as FinanceCategory };
  } catch (err: unknown) {
    return { success: false, error: formatActionError(err, "Lỗi cập nhật danh mục.") };
  }
}

export async function deleteFinanceCategoryAction(
  id: string
): Promise<{ success: boolean; error?: string }> {
  try {
    uuidSchema.parse(id);
    const supabase = await createClient();
    const {
      data: { user },
      error: userError,
    } = await supabase.auth.getUser();

    if (userError || !user) {
      return { success: false, error: "Bạn chưa đăng nhập." };
    }

    const lockError = await requireModuleUnlock(user.id, "finance");
    if (lockError) {
      return { success: false, error: lockError };
    }

    const { data: existing } = await supabase
      .from("finance_categories")
      .select("id, user_id, is_system")
      .eq("id", id)
      .single();

    if (!existing) {
      return { success: false, error: "Không tìm thấy danh mục." };
    }
    if (existing.is_system || existing.user_id !== user.id) {
      return { success: false, error: "Không thể xóa danh mục hệ thống mặc định." };
    }

    const { error } = await supabase
      .from("finance_categories")
      .delete()
      .eq("id", id)
      .eq("user_id", user.id);

    if (error) {
      return { success: false, error: error.message };
    }

    revalidatePath("/finance");
    return { success: true };
  } catch (err: unknown) {
    return { success: false, error: formatActionError(err, "Lỗi xóa danh mục.") };
  }
}

// =============================================================================
// 3. TRANSACTION ACTIONS
// =============================================================================

export async function getTransactionsAction(filters?: {
  walletId?: string;
  categoryId?: string;
  type?: "income" | "expense" | "transfer";
  sinceDate?: string;
  limit?: number;
}): Promise<{
  success: boolean;
  transactions?: TransactionWithDetails[];
  error?: string;
}> {
  if (isLocalDemoMode()) {
    return { success: true, transactions: [] };
  }

  try {
    const supabase = await createClient();
    const {
      data: { user },
      error: userError,
    } = await supabase.auth.getUser();

    if (userError || !user) {
      return { success: false, error: "Bạn chưa đăng nhập." };
    }

    const lockError = await requireModuleUnlock(user.id, "finance");
    if (lockError) {
      return { success: false, error: lockError };
    }

    let query = supabase
      .from("transactions")
      .select(`
        *,
        wallet:wallets!transactions_wallet_id_fkey(id, name, currency, color, icon, type),
        to_wallet:wallets!transactions_to_wallet_id_fkey(id, name, currency, color, icon),
        category:finance_categories(id, name, color, icon, type),
        project:projects(id, name, color)
      `)
      .eq("user_id", user.id)
      .order("transaction_date", { ascending: false })
      .limit(Math.min(500, Math.max(1, filters?.limit || 500)));

    if (filters?.sinceDate) {
      query = query.gte("transaction_date", filters.sinceDate);
    }
    if (filters?.walletId) {
      const safeWalletId = uuidSchema.parse(filters.walletId);
      query = query.or(`wallet_id.eq.${safeWalletId},to_wallet_id.eq.${safeWalletId}`);
    }
    if (filters?.categoryId) {
      const safeCatId = uuidSchema.parse(filters.categoryId);
      query = query.eq("category_id", safeCatId);
    }
    if (filters?.type) {
      query = query.eq("type", filters.type);
    }

    const { data, error } = await query;

    if (error) {
      return { success: false, error: error.message };
    }

    return { success: true, transactions: data as unknown as TransactionWithDetails[] };
  } catch (err: any) {
    return { success: false, error: err.message || "Lỗi lấy danh sách giao dịch." };
  }
}

export async function getProjectPnlTransactionsAction(): Promise<{
  success: boolean;
  transactions?: Pick<TransactionWithDetails, "project_id" | "type" | "amount_in_vnd">[];
  error?: string;
}> {
  if (isLocalDemoMode()) {
    return { success: true, transactions: [] };
  }

  try {
    const supabase = await createClient();
    const {
      data: { user },
      error: userError,
    } = await supabase.auth.getUser();

    if (userError || !user) {
      return { success: false, error: "Bạn chưa đăng nhập." };
    }

    const lockError = await requireModuleUnlock(user.id, "finance");
    if (lockError) {
      return { success: false, error: lockError };
    }

    const { data, error } = await supabase
      .from("transactions")
      .select("project_id, type, amount_in_vnd")
      .eq("user_id", user.id)
      .not("project_id", "is", null)
      .in("type", ["income", "expense"])
      .limit(5000);

    if (error) {
      return { success: false, error: error.message };
    }

    return {
      success: true,
      transactions: (data || []) as Pick<
        TransactionWithDetails,
        "project_id" | "type" | "amount_in_vnd"
      >[],
    };
  } catch (err: any) {
    return {
      success: false,
      error: err.message || "Lỗi lấy dữ liệu thu chi theo dự án.",
    };
  }
}

export async function getLiveExchangeRatesAction(): Promise<{
  success: boolean;
  rates: Record<CurrencyCode, number>;
}> {
  try {
    const rates = await getExchangeRates();
    return { success: true, rates };
  } catch {
    return { success: false, rates: BASELINE_RATES_TO_VND };
  }
}

export async function createTransactionAction(
  rawData: CreateTransactionFormData
): Promise<{ success: boolean; transaction?: Transaction; error?: string }> {
  try {
    const data = createTransactionSchema.parse(rawData);
    const supabase = await createClient();
    const {
      data: { user },
      error: userError,
    } = await supabase.auth.getUser();

    if (userError || !user) {
      return { success: false, error: "Bạn chưa đăng nhập." };
    }

    const lockError = await requireModuleUnlock(user.id, "finance");
    if (lockError) {
      return { success: false, error: lockError };
    }

    // Fetch target wallet to ensure wallet ownership and native currency alignment
    const { data: walletRow, error: wErr } = await supabase
      .from("wallets")
      .select("id, currency")
      .eq("id", data.wallet_id)
      .eq("user_id", user.id)
      .single();

    if (wErr || !walletRow) {
      return { success: false, error: "Ví giao dịch không tồn tại hoặc không thuộc quyền sở hữu của bạn." };
    }

    const walletCurrency = (walletRow.currency || "VND") as CurrencyCode;
    const txCurrency = (data.currency || walletCurrency) as CurrencyCode;

    // Convert to VND for reporting AND convert into wallet's native currency so wallet balance stays exact
    const vndConv = await convertCurrency(data.amount, txCurrency, "VND");
    const walletConv =
      txCurrency === walletCurrency
        ? { convertedAmount: data.amount }
        : await convertCurrency(data.amount, txCurrency, walletCurrency);

    const effectiveRateToVnd =
      walletCurrency === "VND"
        ? 1
        : walletConv.convertedAmount > 0
          ? vndConv.convertedAmount / walletConv.convertedAmount
          : vndConv.rate;

    const noteSuffix =
      txCurrency !== walletCurrency
        ? ` [Gốc: ${data.amount.toLocaleString("vi-VN")} ${txCurrency}]`
        : "";

    const { data: newTx, error } = await supabase
      .from("transactions")
      .insert({
        user_id: user.id,
        wallet_id: data.wallet_id,
        to_wallet_id: data.to_wallet_id || null,
        category_id: data.category_id || null,
        project_id: data.project_id || null,
        type: data.type,
        amount: walletConv.convertedAmount,
        currency: walletCurrency,
        exchange_rate_to_vnd: effectiveRateToVnd,
        amount_in_vnd: vndConv.convertedAmount,
        merchant_or_payee: data.merchant_or_payee || null,
        note: data.note ? `${data.note}${noteSuffix}` : noteSuffix ? noteSuffix.trim() : null,
        transaction_date: data.transaction_date || new Date().toISOString(),
        receipt_url: data.receipt_url || null,
        drive_file_id: data.drive_file_id || null,
        receipt_file_name: data.receipt_file_name || null,
        ocr_extracted_data: data.ocr_extracted_data || null,
      })
      .select()
      .single();

    if (error || !newTx) {
      return { success: false, error: error?.message || "Không thể tạo giao dịch." };
    }

    revalidatePath("/finance");
    revalidatePath("/dashboard");
    return { success: true, transaction: newTx as Transaction };
  } catch (err: any) {
    return { success: false, error: err.message || "Lỗi ghi nhận giao dịch." };
  }
}

export async function updateTransactionAction(
  id: string,
  rawData: Partial<CreateTransactionFormData>
): Promise<{ success: boolean; transaction?: Transaction; error?: string }> {
  try {
    uuidSchema.parse(id);
    const data = createTransactionSchema.partial().parse(rawData);
    const supabase = await createClient();
    const {
      data: { user },
      error: userError,
    } = await supabase.auth.getUser();

    if (userError || !user) {
      return { success: false, error: "Bạn chưa đăng nhập." };
    }

    const lockError = await requireModuleUnlock(user.id, "finance");
    if (lockError) {
      return { success: false, error: lockError };
    }

    const { data: existing, error: fetchErr } = await supabase
      .from("transactions")
      .select("id, type, amount, currency, wallet_id")
      .eq("id", id)
      .eq("user_id", user.id)
      .single();

    if (fetchErr || !existing) {
      return { success: false, error: "Không tìm thấy giao dịch cần sửa." };
    }

    if (existing.type === "transfer") {
      return {
        success: false,
        error: "Không hỗ trợ chỉnh sửa trực tiếp giao dịch chuyển ví; vui lòng xóa và tạo lại.",
      };
    }

    const updatePayload: TransactionUpdate = {
      updated_at: new Date().toISOString(),
    };
    if (data.wallet_id !== undefined) updatePayload.wallet_id = data.wallet_id;
    if (data.category_id !== undefined) updatePayload.category_id = data.category_id;
    if (data.project_id !== undefined) updatePayload.project_id = data.project_id;
    if (data.type !== undefined && data.type !== "transfer") updatePayload.type = data.type;
    if (data.merchant_or_payee !== undefined) updatePayload.merchant_or_payee = data.merchant_or_payee;
    if (data.note !== undefined) updatePayload.note = data.note;
    if (data.transaction_date !== undefined) updatePayload.transaction_date = data.transaction_date;
    if (data.receipt_url !== undefined) updatePayload.receipt_url = data.receipt_url || null;
    if (data.drive_file_id !== undefined) updatePayload.drive_file_id = data.drive_file_id;
    if (data.receipt_file_name !== undefined) updatePayload.receipt_file_name = data.receipt_file_name;

    const nextWalletId = data.wallet_id ?? existing.wallet_id;
    const nextAmount = data.amount !== undefined ? Number(data.amount) : Number(existing.amount);
    const nextInputCurrency = (data.currency ?? existing.currency) as CurrencyCode;

    if (
      data.amount !== undefined ||
      data.currency !== undefined ||
      data.wallet_id !== undefined
    ) {
      const { data: walletRow, error: wErr } = await supabase
        .from("wallets")
        .select("currency")
        .eq("id", nextWalletId)
        .eq("user_id", user.id)
        .single();

      if (wErr || !walletRow) {
        return {
          success: false,
          error: "Ví giao dịch không tồn tại hoặc không thuộc quyền sở hữu của bạn.",
        };
      }

      const walletCurrency = (walletRow.currency || nextInputCurrency) as CurrencyCode;
      const vndConv = await convertCurrency(nextAmount, nextInputCurrency, "VND");
      const walletConv =
        nextInputCurrency === walletCurrency
          ? { convertedAmount: nextAmount }
          : await convertCurrency(nextAmount, nextInputCurrency, walletCurrency);

      updatePayload.amount = walletConv.convertedAmount;
      updatePayload.currency = walletCurrency;
      updatePayload.amount_in_vnd = vndConv.convertedAmount;
      updatePayload.exchange_rate_to_vnd =
        walletCurrency === "VND"
          ? 1
          : walletConv.convertedAmount > 0
            ? vndConv.convertedAmount / walletConv.convertedAmount
            : vndConv.rate;
    }

    const { data: updated, error } = await supabase
      .from("transactions")
      .update(updatePayload)
      .eq("id", id)
      .eq("user_id", user.id)
      .select()
      .single();

    if (error || !updated) {
      return { success: false, error: error?.message || "Không thể cập nhật giao dịch." };
    }

    revalidatePath("/finance");
    revalidatePath("/dashboard");
    return { success: true, transaction: updated as Transaction };
  } catch (err: any) {
    return { success: false, error: err.message || "Lỗi cập nhật giao dịch." };
  }
}

export async function deleteTransactionAction(
  id: string,
  deleteFromDrive = false
): Promise<{ success: boolean; error?: string }> {
  try {
    uuidSchema.parse(id);
    const supabase = await createClient();
    const {
      data: { user },
      error: userError,
    } = await supabase.auth.getUser();

    if (userError || !user) {
      return { success: false, error: "Bạn chưa đăng nhập." };
    }

    const lockError = await requireModuleUnlock(user.id, "finance");
    if (lockError) {
      return { success: false, error: lockError };
    }

    // 1. Fetch transaction to verify ownership & check for Google Drive attachment
    const { data: tx } = await supabase
      .from("transactions")
      .select("drive_file_id")
      .eq("id", id)
      .eq("user_id", user.id)
      .single();

    if (!tx) {
      return { success: false, error: "Không tìm thấy giao dịch cần xóa." };
    }

    // 2. Delete from Supabase FIRST. Trigger tr_sync_wallet_balance_on_transaction reverses the balance automatically!
    const { error } = await supabase
      .from("transactions")
      .delete()
      .eq("id", id)
      .eq("user_id", user.id);

    if (error) {
      return { success: false, error: error.message };
    }

    // 3. After DB delete succeeds, trash Google Drive attachment if requested
    if (deleteFromDrive && tx.drive_file_id) {
      try {
        const adminSupabase = createAdminClient();
        const { data: tokenRecord } = await adminSupabase
          .from("user_google_tokens")
          .select("encrypted_refresh_token")
          .eq("user_id", user.id)
          .eq("is_valid", true)
          .maybeSingle();

        if (tokenRecord) {
          const refreshToken = decryptSecret(
            tokenRecord.encrypted_refresh_token,
            `user_google_tokens:${user.id}`
          );
          const oauth2Client = new google.auth.OAuth2(
            process.env.GOOGLE_CLIENT_ID,
            process.env.GOOGLE_CLIENT_SECRET
          );
          oauth2Client.setCredentials({ refresh_token: refreshToken });

          const drive = google.drive({ version: "v3", auth: oauth2Client });
          await drive.files.update({
            fileId: tx.drive_file_id,
            requestBody: { trashed: true },
          });
        }
      } catch (driveErr) {
        console.warn("[FinanceActions] Could not delete file from Google Drive:", driveErr);
      }
    }

    revalidatePath("/finance");
    revalidatePath("/dashboard");
    return { success: true };
  } catch (err: any) {
    return { success: false, error: err.message || "Lỗi xóa giao dịch." };
  }
}

// =============================================================================
// 4. GROUP EXPENSE SPLIT & SETTLEMENT WITH MANDATORY NOTE
// =============================================================================

export async function getExpenseSplitsAction(): Promise<{
  success: boolean;
  splits?: ExpenseSplitWithParticipants[];
  error?: string;
}> {
  if (isLocalDemoMode()) {
    return { success: true, splits: [] };
  }

  try {
    const supabase = await createClient();
    const {
      data: { user },
      error: userError,
    } = await supabase.auth.getUser();

    if (userError || !user) {
      return { success: false, error: "Bạn chưa đăng nhập." };
    }

    const lockError = await requireModuleUnlock(user.id, "finance");
    if (lockError) {
      return { success: false, error: lockError };
    }

    const { data, error } = await supabase
      .from("expense_splits")
      .select(`
        *,
        participants:expense_split_participants(*),
        project:projects(id, name, color),
        creator:profiles(id, full_name, email, avatar_url)
      `)
      .eq("creator_id", user.id)
      .order("split_date", { ascending: false });

    if (error) {
      return { success: false, error: error.message };
    }

    return { success: true, splits: data as unknown as ExpenseSplitWithParticipants[] };
  } catch (err: any) {
    return { success: false, error: err.message || "Lỗi lấy danh sách chia tiền nhóm." };
  }
}

export async function createExpenseSplitAction(
  rawData: CreateExpenseSplitFormData
): Promise<{ success: boolean; split?: ExpenseSplitWithParticipants; error?: string }> {
  try {
    const data = createExpenseSplitSchema.parse(rawData);
    const supabase = await createClient();
    const {
      data: { user },
      error: userError,
    } = await supabase.auth.getUser();

    if (userError || !user) {
      return { success: false, error: "Bạn chưa đăng nhập." };
    }

    const lockError = await requireModuleUnlock(user.id, "finance");
    if (lockError) {
      return { success: false, error: lockError };
    }

    // 1. Optional payer upfront wallet expense recording
    let linkedTxId: string | null = null;
    if (data.payer_wallet_id) {
      const { data: payerWallet } = await supabase
        .from("wallets")
        .select("*")
        .eq("id", data.payer_wallet_id)
        .eq("user_id", user.id)
        .single();

      if (payerWallet) {
        const { convertedAmount: walletDelta } = await convertCurrency(
          data.total_amount,
          data.currency,
          payerWallet.currency as CurrencyCode
        );
        const { convertedAmount: vndAmount, rate: exchangeRate } = await convertCurrency(
          data.total_amount,
          data.currency,
          "VND"
        );
        const { data: createdTx, error: txErr } = await supabase
          .from("transactions")
          .insert({
            user_id: user.id,
            wallet_id: payerWallet.id,
            project_id: data.project_id || null,
            type: "expense",
            amount: data.total_amount,
            currency: data.currency,
            exchange_rate_to_vnd: exchangeRate,
            amount_in_vnd: vndAmount,
            merchant_or_payee: data.title,
            note: `Ứng trước hóa đơn chia nhóm: ${data.title}`,
            transaction_date: data.split_date,
          })
          .select("id")
          .single();

        if (!txErr && createdTx) {
          linkedTxId = createdTx.id;
          await supabase
            .from("wallets")
            .update({
              balance: Number(payerWallet.balance) - walletDelta,
              updated_at: new Date().toISOString(),
            })
            .eq("id", payerWallet.id)
            .eq("user_id", user.id);
        }
      }
    }

    // 2. Insert parent expense_splits
    const allPreSettled =
      data.participants.length > 0 && data.participants.every((p) => Boolean(p.is_payer));

    const { data: split, error: splitError } = await supabase
      .from("expense_splits")
      .insert({
        creator_id: user.id,
        project_id: data.project_id || null,
        transaction_id: linkedTxId,
        title: data.title,
        total_amount: data.total_amount,
        currency: data.currency,
        split_method: data.split_method,
        note: data.note || null,
        split_date: data.split_date,
        is_fully_settled: allPreSettled,
      })
      .select()
      .single();

    if (splitError || !split) {
      return { success: false, error: splitError?.message || "Không thể tạo hóa đơn chia tiền." };
    }

    // 2. Insert participants (payer's own share starts settled so user doesn't owe themselves)
    const nowIso = new Date().toISOString();
    const participantsPayload = data.participants.map((p) => {
      const isPayer = Boolean(p.is_payer);
      return {
        split_id: split.id,
        user_id: p.user_id || (isPayer ? user.id : null),
        participant_name: p.participant_name,
        participant_email: p.participant_email || null,
        owed_amount: p.owed_amount,
        paid_amount: isPayer ? p.owed_amount : 0,
        is_settled: isPayer,
        settled_at: isPayer ? nowIso : null,
        settlement_note: isPayer ? "Người thanh toán hóa đơn" : null,
      };
    });

    const { data: createdParticipants, error: partError } = await supabase
      .from("expense_split_participants")
      .insert(participantsPayload)
      .select();

    if (partError) {
      await supabase
        .from("expense_splits")
        .delete()
        .eq("id", split.id)
        .eq("creator_id", user.id);
      return { success: false, error: partError.message };
    }

    revalidatePath("/finance");
    return {
      success: true,
      split: {
        ...split,
        participants: createdParticipants || [],
      } as unknown as ExpenseSplitWithParticipants,
    };
  } catch (err: any) {
    return { success: false, error: err.message || "Lỗi tạo phiên chia tiền." };
  }
}

/**
 * Settle Up a participant's share with a MANDATORY settlement note and target wallet.
 * Atomically claims the unsettled participant before creating the incoming transaction.
 */
export async function settleExpenseSplitParticipantAction(
  rawData: SettleUpParticipantFormData
): Promise<{ success: boolean; error?: string }> {
  try {
    const data = settleUpParticipantSchema.parse(rawData);
    const supabase = await createClient();
    const {
      data: { user },
      error: userError,
    } = await supabase.auth.getUser();

    if (userError || !user) {
      return { success: false, error: "Bạn chưa đăng nhập." };
    }

    const lockError = await requireModuleUnlock(user.id, "finance");
    if (lockError) {
      return { success: false, error: lockError };
    }

    if (!data.settlement_note || data.settlement_note.trim().length < 3) {
      return {
        success: false,
        error: "Ghi chú tất toán bắt buộc tối thiểu 3 ký tự để đối soát công nợ rõ ràng.",
      };
    }

    // 1. Fetch participant and verify ownership via parent split
    const { data: participant, error: partError } = await supabase
      .from("expense_split_participants")
      .select("*")
      .eq("id", data.participant_id)
      .single();

    if (partError || !participant) {
      return { success: false, error: "Không tìm thấy thông tin thành viên chia tiền." };
    }

    if (participant.is_settled) {
      return { success: false, error: "Thành viên này đã được tất toán trước đó." };
    }

    const { data: parentSplit } = await supabase
      .from("expense_splits")
      .select("id, title, creator_id, currency")
      .eq("id", participant.split_id)
      .maybeSingle();

    if (!parentSplit || parentSplit.creator_id !== user.id) {
      return { success: false, error: "Bạn không có quyền tất toán hóa đơn chia tiền này." };
    }

    // 2. Fetch target wallet owned by user
    const { data: wallet, error: walletErr } = await supabase
      .from("wallets")
      .select("id, currency")
      .eq("id", data.wallet_id)
      .eq("user_id", user.id)
      .single();

    if (walletErr || !wallet) {
      return { success: false, error: "Ví nhận tiền không hợp lệ." };
    }

    const splitCurrency = (parentSplit.currency || "VND") as CurrencyCode;
    const walletCurrency = (wallet.currency || "VND") as CurrencyCode;
    const remainingOwed = Math.max(
      0,
      (Number(participant.owed_amount) || 0) - (Number(participant.paid_amount) || 0)
    );

    if (remainingOwed > 0 && (data.amount <= 0 || data.amount > remainingOwed + 0.01)) {
      return {
        success: false,
        error: "Số tiền tất toán không hợp lệ hoặc vượt quá khoản còn nợ.",
      };
    }

    const settledAmount = remainingOwed <= 0 ? 0 : data.amount;

    // 3. Atomically claim participant as settled first to prevent race/double-credit
    const nowIso = new Date().toISOString();
    const { data: claimed, error: claimErr } = await supabase
      .from("expense_split_participants")
      .update({
        is_settled: true,
        paid_amount: (Number(participant.paid_amount) || 0) + settledAmount,
        settled_at: nowIso,
        settlement_note: data.settlement_note.trim(),
      })
      .eq("id", data.participant_id)
      .eq("is_settled", false)
      .select("id")
      .maybeSingle();

    if (claimErr || !claimed) {
      return {
        success: false,
        error: claimErr?.message || "Thành viên này đã được tất toán trước đó.",
      };
    }

    // 4. If remainingOwed > 0, convert and insert 'income' transaction; skip 0-amount wallet transaction when owed_amount === 0
    if (settledAmount > 0) {
      const vndConv = await convertCurrency(settledAmount, splitCurrency, "VND");
      const walletConv =
        splitCurrency === walletCurrency
          ? { convertedAmount: settledAmount }
          : await convertCurrency(settledAmount, splitCurrency, walletCurrency);

      const { data: settlementTx, error: txError } = await supabase
        .from("transactions")
        .insert({
          user_id: user.id,
          wallet_id: data.wallet_id,
          type: "income",
          amount: walletConv.convertedAmount,
          currency: walletCurrency,
          exchange_rate_to_vnd:
            walletCurrency === "VND"
              ? 1
              : walletConv.convertedAmount > 0
                ? vndConv.convertedAmount / walletConv.convertedAmount
                : vndConv.rate,
          amount_in_vnd: vndConv.convertedAmount,
          merchant_or_payee: participant.participant_name,
          note: `Tất toán chia tiền: ${parentSplit.title || "Hóa đơn nhóm"} • ${data.settlement_note.trim()}`,
          transaction_date: nowIso,
        })
        .select("id")
        .single();

      if (txError || !settlementTx) {
        // Rollback participant claim if transaction insert failed
        await supabase
          .from("expense_split_participants")
          .update({
            is_settled: false,
            paid_amount: participant.paid_amount || 0,
            settled_at: null,
            settlement_note: null,
          })
          .eq("id", data.participant_id);
        return { success: false, error: txError?.message || "Lỗi tạo giao dịch nhận tiền." };
      }

      // Link transaction id to participant
      await supabase
        .from("expense_split_participants")
        .update({ settlement_transaction_id: settlementTx.id })
        .eq("id", data.participant_id);
    }

    // 5. Check if all participants for this split are now settled
    const { data: allParticipants } = await supabase
      .from("expense_split_participants")
      .select("is_settled")
      .eq("split_id", participant.split_id);

    if (
      allParticipants &&
      allParticipants.length > 0 &&
      allParticipants.every((p) => p.is_settled)
    ) {
      await supabase
        .from("expense_splits")
        .update({ is_fully_settled: true })
        .eq("id", participant.split_id);
    }

    revalidatePath("/finance");
    return { success: true };
  } catch (err: any) {
    return { success: false, error: err.message || "Lỗi tất toán công nợ chia tiền." };
  }
}

export async function deleteExpenseSplitAction(
  id: string
): Promise<{ success: boolean; error?: string }> {
  try {
    uuidSchema.parse(id);
    const supabase = await createClient();
    const {
      data: { user },
      error: userError,
    } = await supabase.auth.getUser();

    if (userError || !user) {
      return { success: false, error: "Bạn chưa đăng nhập." };
    }

    const lockError = await requireModuleUnlock(user.id, "finance");
    if (lockError) {
      return { success: false, error: lockError };
    }

    const { error } = await supabase
      .from("expense_splits")
      .delete()
      .eq("id", id)
      .eq("creator_id", user.id);

    if (error) {
      return { success: false, error: error.message };
    }

    revalidatePath("/finance");
    return { success: true };
  } catch (err: any) {
    return { success: false, error: err.message || "Lỗi xóa hóa đơn chia tiền." };
  }
}

// =============================================================================
// 5. SUBSCRIPTION & RECURRING BILL ACTIONS
// =============================================================================

export async function getSubscriptionsAction(): Promise<{
  success: boolean;
  subscriptions?: SubscriptionWithDetails[];
  error?: string;
}> {
  if (isLocalDemoMode()) {
    return { success: true, subscriptions: [] };
  }

  try {
    const supabase = await createClient();
    const {
      data: { user },
      error: userError,
    } = await supabase.auth.getUser();

    if (userError || !user) {
      return { success: false, error: "Bạn chưa đăng nhập." };
    }

    const lockError = await requireModuleUnlock(user.id, "finance");
    if (lockError) {
      return { success: false, error: lockError };
    }

    const { data, error } = await supabase
      .from("subscriptions")
      .select(`
        *,
        wallet:wallets(id, name, currency),
        category:finance_categories(id, name, color, icon)
      `)
      .eq("user_id", user.id)
      .order("next_billing_date", { ascending: true });

    if (error) {
      return { success: false, error: error.message };
    }

    return { success: true, subscriptions: data as unknown as SubscriptionWithDetails[] };
  } catch (err: any) {
    return { success: false, error: err.message || "Lỗi lấy danh sách đăng ký định kỳ." };
  }
}

export async function createSubscriptionAction(
  rawData: CreateSubscriptionFormData
): Promise<{ success: boolean; subscription?: SubscriptionWithDetails; error?: string }> {
  try {
    const data = createSubscriptionSchema.parse(rawData);
    const supabase = await createClient();
    const {
      data: { user },
      error: userError,
    } = await supabase.auth.getUser();

    if (userError || !user) {
      return { success: false, error: "Bạn chưa đăng nhập." };
    }

    const lockError = await requireModuleUnlock(user.id, "finance");
    if (lockError) {
      return { success: false, error: lockError };
    }

    const { data: newSub, error } = await supabase
      .from("subscriptions")
      .insert({
        user_id: user.id,
        wallet_id: data.wallet_id || null,
        category_id: data.category_id || null,
        name: data.name,
        amount: data.amount,
        currency: data.currency,
        billing_cycle: data.billing_cycle,
        next_billing_date: data.next_billing_date,
        remind_days_before: data.remind_days_before || 3,
        auto_record: data.auto_record,
        status: data.status,
        service_url: data.service_url || null,
        note: data.note || null,
      })
      .select(`
        *,
        wallet:wallets(id, name, currency),
        category:finance_categories(id, name, color, icon)
      `)
      .single();

    if (error || !newSub) {
      return { success: false, error: error?.message || "Không thể tạo đăng ký định kỳ." };
    }

    revalidatePath("/finance");
    return { success: true, subscription: newSub as unknown as SubscriptionWithDetails };
  } catch (err: any) {
    return { success: false, error: err.message || "Lỗi tạo đăng ký dịch vụ." };
  }
}

export async function updateSubscriptionAction(
  id: string,
  rawData: Partial<CreateSubscriptionFormData>
): Promise<{ success: boolean; subscription?: SubscriptionWithDetails; error?: string }> {
  try {
    uuidSchema.parse(id);
    const data = createSubscriptionSchema.partial().parse(rawData);
    const supabase = await createClient();
    const {
      data: { user },
      error: userError,
    } = await supabase.auth.getUser();

    if (userError || !user) {
      return { success: false, error: "Bạn chưa đăng nhập." };
    }

    const lockError = await requireModuleUnlock(user.id, "finance");
    if (lockError) {
      return { success: false, error: lockError };
    }

    const updateFields: SubscriptionUpdate = {
      updated_at: new Date().toISOString(),
    };
    if (data.name !== undefined) updateFields.name = data.name;
    if (data.wallet_id !== undefined) updateFields.wallet_id = data.wallet_id;
    if (data.category_id !== undefined) updateFields.category_id = data.category_id;
    if (data.amount !== undefined) updateFields.amount = data.amount;
    if (data.currency !== undefined) updateFields.currency = data.currency;
    if (data.billing_cycle !== undefined) updateFields.billing_cycle = data.billing_cycle;
    if (data.next_billing_date !== undefined) updateFields.next_billing_date = data.next_billing_date;
    if (data.remind_days_before !== undefined) updateFields.remind_days_before = data.remind_days_before;
    if (data.auto_record !== undefined) updateFields.auto_record = data.auto_record;
    if (data.status !== undefined) updateFields.status = data.status;
    if (data.service_url !== undefined) updateFields.service_url = data.service_url || null;
    if (data.note !== undefined) updateFields.note = data.note;

    const { data: updated, error } = await supabase
      .from("subscriptions")
      .update(updateFields)
      .eq("id", id)
      .eq("user_id", user.id)
      .select(`
        *,
        wallet:wallets(id, name, currency),
        category:finance_categories(id, name, color, icon)
      `)
      .single();

    if (error || !updated) {
      return { success: false, error: error?.message || "Không thể cập nhật gói đăng ký." };
    }

    revalidatePath("/finance");
    return { success: true, subscription: updated as unknown as SubscriptionWithDetails };
  } catch (err: any) {
    return { success: false, error: err.message || "Lỗi cập nhật đăng ký." };
  }
}

export async function paySubscriptionAction(
  subscriptionId: string,
  targetWalletId: string
): Promise<{ success: boolean; nextDate?: string; error?: string }> {
  try {
    uuidSchema.parse(subscriptionId);
    uuidSchema.parse(targetWalletId);
    const supabase = await createClient();
    const {
      data: { user },
      error: userError,
    } = await supabase.auth.getUser();

    if (userError || !user) {
      return { success: false, error: "Bạn chưa đăng nhập." };
    }

    const lockError = await requireModuleUnlock(user.id, "finance");
    if (lockError) {
      return { success: false, error: lockError };
    }

    // 1. Fetch subscription details
    const { data: sub, error: subError } = await supabase
      .from("subscriptions")
      .select("*")
      .eq("id", subscriptionId)
      .eq("user_id", user.id)
      .single();

    if (subError || !sub) {
      return { success: false, error: "Không tìm thấy thông tin gói đăng ký." };
    }

    if (sub.status !== "active") {
      return {
        success: false,
        error: "Chỉ có thể thanh toán cho gói đăng ký đang ở trạng thái hoạt động.",
      };
    }

    // 2. Fetch target wallet and convert subscription cost to wallet currency & VND
    const { data: walletRow, error: walletErr } = await supabase
      .from("wallets")
      .select("id, currency")
      .eq("id", targetWalletId)
      .eq("user_id", user.id)
      .single();

    if (walletErr || !walletRow) {
      return { success: false, error: "Ví thanh toán không hợp lệ." };
    }

    const subCurrency = (sub.currency || "VND") as CurrencyCode;
    const walletCurrency = (walletRow.currency || "VND") as CurrencyCode;

    const vndConv = await convertCurrency(Number(sub.amount), subCurrency, "VND");
    const walletConv =
      subCurrency === walletCurrency
        ? { convertedAmount: Number(sub.amount) }
        : await convertCurrency(Number(sub.amount), subCurrency, walletCurrency);

    const { data: insertedTx, error: txInsertErr } = await supabase
      .from("transactions")
      .insert({
        user_id: user.id,
        wallet_id: targetWalletId,
        category_id: sub.category_id || null,
        type: "expense",
        amount: walletConv.convertedAmount,
        currency: walletCurrency,
        exchange_rate_to_vnd:
          walletCurrency === "VND"
            ? 1
            : walletConv.convertedAmount > 0
              ? vndConv.convertedAmount / walletConv.convertedAmount
              : vndConv.rate,
        amount_in_vnd: vndConv.convertedAmount,
        merchant_or_payee: sub.name,
        note:
          subCurrency !== walletCurrency
            ? `Gia hạn dịch vụ định kỳ: ${sub.name} (${sub.amount} ${subCurrency}, chu kỳ ${sub.billing_cycle})`
            : `Gia hạn dịch vụ định kỳ: ${sub.name} (${sub.billing_cycle})`,
        transaction_date: new Date().toISOString(),
      })
      .select("id")
      .single();

    if (txInsertErr || !insertedTx) {
      return { success: false, error: txInsertErr?.message || "Không thể ghi nhận giao dịch thanh toán." };
    }

    // 3. Advance next_billing_date using safe parseISO
    const parsedDate = parseISO(sub.next_billing_date);
    const currentDate = isValid(parsedDate) ? parsedDate : new Date();
    let nextDate: Date;
    switch (sub.billing_cycle) {
      case "weekly":
        nextDate = addWeeks(currentDate, 1);
        break;
      case "quarterly":
        nextDate = addMonths(currentDate, 3);
        break;
      case "yearly":
        nextDate = addYears(currentDate, 1);
        break;
      case "monthly":
      default:
        nextDate = addMonths(currentDate, 1);
        break;
    }

    const nextDateStr = format(nextDate, "yyyy-MM-dd");

    const { error: updateSubErr } = await supabase
      .from("subscriptions")
      .update({
        next_billing_date: nextDateStr,
        updated_at: new Date().toISOString(),
      })
      .eq("id", subscriptionId)
      .eq("user_id", user.id);

    if (updateSubErr) {
      // Rollback transaction insert so wallet balance & next billing date remain consistent
      await supabase
        .from("transactions")
        .delete()
        .eq("id", insertedTx.id)
        .eq("user_id", user.id);
      return { success: false, error: updateSubErr.message || "Không thể cập nhật kỳ thanh toán tiếp theo." };
    }

    revalidatePath("/finance");
    return { success: true, nextDate: nextDateStr };
  } catch (err: any) {
    return { success: false, error: err.message || "Lỗi thanh toán gói định kỳ." };
  }
}

export async function deleteSubscriptionAction(
  id: string
): Promise<{ success: boolean; error?: string }> {
  try {
    uuidSchema.parse(id);
    const supabase = await createClient();
    const {
      data: { user },
      error: userError,
    } = await supabase.auth.getUser();

    if (userError || !user) {
      return { success: false, error: "Bạn chưa đăng nhập." };
    }

    const lockError = await requireModuleUnlock(user.id, "finance");
    if (lockError) {
      return { success: false, error: lockError };
    }

    const { error } = await supabase
      .from("subscriptions")
      .delete()
      .eq("id", id)
      .eq("user_id", user.id);

    if (error) {
      return { success: false, error: error.message };
    }

    revalidatePath("/finance");
    return { success: true };
  } catch (err: any) {
    return { success: false, error: err.message || "Lỗi xóa gói đăng ký." };
  }
}

// =============================================================================
// 6. AI RECEIPT OCR SCANNER ACTION
// =============================================================================

export async function scanReceiptWithAiAction(input: {
  imageBase64?: string;
  mimeType?: string;
  textSnippet?: string;
}): Promise<{
  success: boolean;
  data?: AIReceiptResult;
  isFallback?: boolean;
  error?: string;
}> {
  try {
    let userId: string | null = null;
    if (isLocalDemoMode()) {
      userId = "00000000-0000-0000-0000-000000000000";
    } else {
      const supabase = await createClient();
      const {
        data: { user },
        error: userError,
      } = await supabase.auth.getUser();
      if (userError || !user) {
        return { success: false, error: "Bạn chưa đăng nhập." };
      }
      const lockError = await requireModuleUnlock(user.id, "finance");
      if (lockError) {
        return { success: false, error: lockError };
      }
      userId = user.id;
    }

    // 1. If imageBase64 is provided, validate strict image data-URL + magic bytes (no URL SSRF!)
    if (input.imageBase64) {
      const safeImageBuffer = parseSafeReceiptImage(input.imageBase64);
      if (!safeImageBuffer) {
        return {
          success: false,
          error: "Ảnh hóa đơn không hợp lệ (chỉ hỗ trợ PNG/JPEG/WEBP <= 4MB).",
        };
      }
      try {
        const resolved = await getAIModel(userId, "vision_ocr");

        const result = await generateObject({
          model: resolved.model,
          schema: aiReceiptResultSchema,
          system: `Bạn là trợ lý kế toán chuyên nghiệp nhận diện hóa đơn, biên lai tính tiền và màn hình chuyển khoản ngân hàng tại Việt Nam.
Hãy phân tích hình ảnh đính kèm và trích xuất dữ liệu có cấu trúc:
- merchant_or_payee: Tên cửa hàng, nhà hàng, quán cà phê hoặc người nhận chuyển khoản
- amount: Tổng số tiền thanh toán (dạng số dương, theo đơn vị currency)
- currency: VND, USD, EUR, JPY, GBP, SGD, USDT (mặc định VND)
- transaction_date: Ngày giờ giao dịch (chuỗi ISO 8601)
- category_suggestion: Danh mục chi tiêu phù hợp nhất bằng tiếng Việt (Ăn uống & Cà phê, Di chuyển & Xăng xe, Mua sắm & Tiêu dùng, Nhà cửa & Tiện ích, Đăng ký dịch vụ số (SaaS), Giải trí & Du lịch, v.v.)
- items_summary: Tóm tắt các món/nội dung giao dịch chính
- confidence: Độ tin cậy trích xuất (từ 0.0 đến 1.0)`,
          messages: [
            {
              role: "user",
              content: [
                {
                  type: "text",
                  text: "Trích xuất thông tin hóa đơn/chuyển khoản từ ảnh sau:",
                },
                {
                  type: "image",
                  image: safeImageBuffer,
                },
              ],
            },
          ],
        });

        if (result?.object) {
          const parsedDate = parseISO(result.object.transaction_date);
          return {
            success: true,
            data: {
              ...result.object,
              transaction_date: isValid(parsedDate)
                ? parsedDate.toISOString()
                : new Date().toISOString(),
            },
            isFallback: false,
          };
        }
      } catch (aiErr) {
        console.warn("[AIScanReceipt] AI Vision OCR failed:", aiErr);
      }
    }

    // 2. Local NLP fallback ONLY when textSnippet is actual text containing a monetary amount (never filenames like IMG-20261205-WA0012.jpg)
    const rawText = (input.textSnippet || "").trim();
    const looksLikeFilename =
      /\.(jpe?g|png|webp|heic|gif|bmp|pdf)$/i.test(rawText) ||
      /^(?:IMG|DSC|PXL|Screenshot|Zalo|WA)[-_ ]?\d+/i.test(rawText);

    if (rawText && !looksLikeFilename) {
      const parsedNlp = parseVietnameseNaturalInput(rawText);
      const parsedMoney = parseVietnameseMoney(rawText);
      const extractedAmount = parsedMoney?.amount || parsedNlp.money?.amount || 0;

      if (extractedAmount > 0) {
        const fallbackResult: AIReceiptResult = {
          merchant_or_payee: parsedNlp.cleanedDescription || "Giao dịch từ biên lai",
          amount: extractedAmount,
          currency: "VND",
          transaction_date: (parsedNlp.date || new Date()).toISOString(),
          category_suggestion: parsedNlp.categorySuggestion || "Ăn uống & Cà phê",
          items_summary: rawText.slice(0, 120),
          confidence: 0.7,
        };
        return { success: true, data: fallbackResult, isFallback: true };
      }
    }

    return {
      success: false,
      error:
        "Không thể tự động trích xuất từ ảnh (cần cấu hình AI Vision Key trong Cài đặt). Vui lòng nhập số tiền và chi tiết hóa đơn thủ công bên dưới.",
    };
  } catch (err: any) {
    return {
      success: false,
      error: err.message || "Lỗi quét và nhận diện hóa đơn.",
    };
  }
}

const bulkImportRowSchema = z.object({
  type: z.enum(["income", "expense"]),
  amount: z.number().positive("Số tiền phải > 0").max(1_000_000_000_000),
  currency: currencyCodeEnum.default("VND"),
  transaction_date: z.string().min(4),
  merchant_or_payee: z.string().max(100).optional().nullable(),
  note: z.string().max(500).optional().nullable(),
  category_id: uuidSchema.optional().nullable(),
});

const bulkImportPayloadSchema = z.object({
  wallet_id: uuidSchema,
  rows: z.array(bulkImportRowSchema).min(1, "Cần ít nhất 1 dòng để nhập").max(200, "Tối đa 200 giao dịch mỗi lần nhập"),
});

export async function getYearlyTransactionsAction(year: number): Promise<{
  success: boolean;
  transactions?: TransactionWithDetails[];
  error?: string;
}> {
  if (isLocalDemoMode()) {
    return { success: true, transactions: [] };
  }

  try {
    const safeYear = Math.max(2000, Math.min(2100, Math.floor(Number(year) || new Date().getFullYear())));
    const supabase = await createClient();
    const {
      data: { user },
      error: userError,
    } = await supabase.auth.getUser();

    if (userError || !user) {
      return { success: false, error: "Bạn chưa đăng nhập." };
    }

    const lockError = await requireModuleUnlock(user.id, "finance");
    if (lockError) {
      return { success: false, error: lockError };
    }

    const startIso = new Date(Date.UTC(safeYear, 0, 1, 0, 0, 0, 0)).toISOString();
    const endIso = new Date(Date.UTC(safeYear, 11, 31, 23, 59, 59, 999)).toISOString();

    const { data, error } = await supabase
      .from("transactions")
      .select(`
        *,
        wallet:wallets!transactions_wallet_id_fkey(id, name, currency, color, icon, type),
        to_wallet:wallets!transactions_to_wallet_id_fkey(id, name, currency, color, icon),
        category:finance_categories(id, name, color, icon, type),
        project:projects(id, name, color)
      `)
      .eq("user_id", user.id)
      .gte("transaction_date", startIso)
      .lte("transaction_date", endIso)
      .order("transaction_date", { ascending: false })
      .limit(5000);

    if (error) {
      return { success: false, error: error.message };
    }

    return { success: true, transactions: (data || []) as unknown as TransactionWithDetails[] };
  } catch (err: unknown) {
    return { success: false, error: formatActionError(err, "Lỗi tải báo cáo giao dịch năm.") };
  }
}

export async function bulkImportTransactionsAction(rawInput: {
  wallet_id: string;
  rows: Array<{
    type: "income" | "expense";
    amount: number;
    currency?: CurrencyCode;
    transaction_date: string;
    merchant_or_payee?: string | null;
    note?: string | null;
    category_id?: string | null;
  }>;
}): Promise<{ success: boolean; importedCount?: number; error?: string }> {
  if (isLocalDemoMode()) {
    return { success: true, importedCount: rawInput.rows.length };
  }

  try {
    const parsed = bulkImportPayloadSchema.parse(rawInput);
    const supabase = await createClient();
    const {
      data: { user },
      error: userError,
    } = await supabase.auth.getUser();

    if (userError || !user) {
      return { success: false, error: "Bạn chưa đăng nhập." };
    }

    const lockError = await requireModuleUnlock(user.id, "finance");
    if (lockError) {
      return { success: false, error: lockError };
    }

    const { data: walletRow, error: wErr } = await supabase
      .from("wallets")
      .select("id, currency")
      .eq("id", parsed.wallet_id)
      .eq("user_id", user.id)
      .single();

    if (wErr || !walletRow) {
      return { success: false, error: "Ví nhận giao dịch không hợp lệ hoặc không thuộc quyền sở hữu của bạn." };
    }

    const walletCurrency = (walletRow.currency || "VND") as CurrencyCode;
    const rates = await getExchangeRates();

    const insertRows = parsed.rows.map((row) => {
      const txCurrency = (row.currency || walletCurrency) as CurrencyCode;
      const vndConv = convertCurrencyWithRates(row.amount, txCurrency, "VND", rates);
      const walletConv =
        txCurrency === walletCurrency
          ? { convertedAmount: row.amount }
          : convertCurrencyWithRates(row.amount, txCurrency, walletCurrency, rates);

      const effectiveRateToVnd =
        walletCurrency === "VND"
          ? 1
          : walletConv.convertedAmount > 0
            ? vndConv.convertedAmount / walletConv.convertedAmount
            : vndConv.rate;

      const noteSuffix =
        txCurrency !== walletCurrency
          ? ` [Gốc: ${row.amount.toLocaleString("vi-VN")} ${txCurrency}]`
          : "";
      const baseNote = (row.note || "").trim();

      const parsedDate = new Date(row.transaction_date);
      const safeDateIso = !isNaN(parsedDate.getTime())
        ? parsedDate.toISOString()
        : new Date().toISOString();

      return {
        user_id: user.id,
        wallet_id: walletRow.id,
        to_wallet_id: null,
        category_id: row.category_id || null,
        project_id: null,
        type: row.type,
        amount: walletConv.convertedAmount,
        currency: walletCurrency,
        exchange_rate_to_vnd: effectiveRateToVnd,
        amount_in_vnd: vndConv.convertedAmount,
        merchant_or_payee: row.merchant_or_payee?.trim() || null,
        note: baseNote ? `${baseNote}${noteSuffix}` : noteSuffix ? noteSuffix.trim() : null,
        transaction_date: safeDateIso,
      };
    });

    const { data: inserted, error } = await supabase
      .from("transactions")
      .insert(insertRows)
      .select("id");

    if (error) {
      return { success: false, error: error.message };
    }

    revalidatePath("/finance");
    revalidatePath("/dashboard");
    return { success: true, importedCount: inserted?.length ?? insertRows.length };
  } catch (err: unknown) {
    return { success: false, error: formatActionError(err, "Lỗi nhập hàng loạt giao dịch CSV.") };
  }
}
