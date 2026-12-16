"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { isLocalDemoMode } from "@/lib/demo-mode";
import { requireModuleUnlock } from "@/lib/security/module-lock";
import { uuidSchema, formatActionError } from "@/lib/security/validators";
import { CurrencyCode } from "@/types/database.types";
import { convertCurrency } from "@/lib/currency/exchange-rate";
import { z } from "zod";

export interface SavingsGoal {
  id: string;
  user_id: string;
  name: string;
  target_amount: number;
  current_amount: number;
  currency: CurrencyCode;
  target_date: string | null;
  color: string;
  icon: string;
  note: string | null;
  is_completed: boolean;
  created_at: string;
  updated_at: string;
}

const createGoalSchema = z.object({
  name: z.string().min(1, "Tên mục tiêu không được để trống").max(120),
  target_amount: z.number().positive("Mục tiêu phải lớn hơn 0"),
  current_amount: z.number().min(0).default(0),
  currency: z.enum(["VND", "USD", "EUR", "JPY", "GBP", "SGD", "USDT"]).default("VND"),
  target_date: z.string().nullable().optional(),
  color: z.string().default("#10b981"),
  note: z.string().nullable().optional(),
});

export async function getSavingsGoalsAction(): Promise<{
  success: boolean;
  goals?: SavingsGoal[];
  error?: string;
}> {
  if (isLocalDemoMode()) return { success: true, goals: [] };
  try {
    const supabase = await createClient();
    const {
      data: { user },
      error: userError,
    } = await supabase.auth.getUser();
    if (userError || !user) return { success: false, error: "Bạn chưa đăng nhập." };

    const lockError = await requireModuleUnlock(user.id, "finance");
    if (lockError) return { success: false, error: lockError };

    const { data, error } = await (supabase as any)
      .from("savings_goals")
      .select("*")
      .eq("user_id", user.id)
      .order("is_completed", { ascending: true })
      .order("created_at", { ascending: false });

    if (error) {
      return { success: false, error: error.message };
    }
    return { success: true, goals: (data || []) as SavingsGoal[] };
  } catch (err: any) {
    return { success: false, error: err?.message || "Lỗi tải mục tiêu tiết kiệm." };
  }
}

export async function createSavingsGoalAction(
  rawInput: z.infer<typeof createGoalSchema>
): Promise<{ success: boolean; goal?: SavingsGoal; error?: string }> {
  if (isLocalDemoMode()) {
    return { success: false, error: "Chế độ Demo lưu cục bộ trên trình duyệt." };
  }
  try {
    const validated = createGoalSchema.parse(rawInput);
    const supabase = await createClient();
    const {
      data: { user },
      error: userError,
    } = await supabase.auth.getUser();
    if (userError || !user) return { success: false, error: "Bạn chưa đăng nhập." };

    const lockError = await requireModuleUnlock(user.id, "finance");
    if (lockError) return { success: false, error: lockError };

    const isCompleted = validated.current_amount >= validated.target_amount;
    const { data, error } = await (supabase as any)
      .from("savings_goals")
      .insert({
        user_id: user.id,
        name: validated.name,
        target_amount: validated.target_amount,
        current_amount: validated.current_amount,
        currency: validated.currency,
        target_date: validated.target_date || null,
        color: validated.color,
        note: validated.note || null,
        is_completed: isCompleted,
      })
      .select()
      .single();

    if (error || !data) {
      return { success: false, error: error?.message || "Không thể tạo mục tiêu tiết kiệm." };
    }

    revalidatePath("/finance");
    return { success: true, goal: data as SavingsGoal };
  } catch (err: any) {
    return { success: false, error: err?.message || "Lỗi tạo mục tiêu tiết kiệm." };
  }
}

const updateGoalSchema = createGoalSchema.partial();

export async function updateSavingsGoalAction(
  goalId: string,
  rawInput: z.infer<typeof updateGoalSchema>
): Promise<{ success: boolean; goal?: SavingsGoal; error?: string }> {
  if (isLocalDemoMode()) {
    return { success: false, error: "Chế độ Demo lưu cục bộ trên trình duyệt." };
  }
  try {
    uuidSchema.parse(goalId);
    const validated = updateGoalSchema.parse(rawInput);
    const supabase = await createClient();
    const {
      data: { user },
      error: userError,
    } = await supabase.auth.getUser();
    if (userError || !user) return { success: false, error: "Bạn chưa đăng nhập." };

    const lockError = await requireModuleUnlock(user.id, "finance");
    if (lockError) return { success: false, error: lockError };

    const { data: existing, error: fetchErr } = await (supabase as any)
      .from("savings_goals")
      .select("*")
      .eq("id", goalId)
      .eq("user_id", user.id)
      .single();

    if (fetchErr || !existing) {
      return { success: false, error: "Không tìm thấy mục tiêu tiết kiệm." };
    }

    const nextTarget =
      validated.target_amount !== undefined ? validated.target_amount : Number(existing.target_amount);
    const currentAmt =
      validated.current_amount !== undefined ? validated.current_amount : Number(existing.current_amount);

    const { data: updated, error: updateErr } = await (supabase as any)
      .from("savings_goals")
      .update({
        ...(validated.name !== undefined && { name: validated.name }),
        ...(validated.target_amount !== undefined && { target_amount: validated.target_amount }),
        ...(validated.current_amount !== undefined && { current_amount: validated.current_amount }),
        ...(validated.currency !== undefined && { currency: validated.currency }),
        ...(validated.target_date !== undefined && { target_date: validated.target_date || null }),
        ...(validated.color !== undefined && { color: validated.color }),
        ...(validated.note !== undefined && { note: validated.note || null }),
        is_completed: currentAmt >= nextTarget,
        updated_at: new Date().toISOString(),
      })
      .eq("id", goalId)
      .eq("user_id", user.id)
      .select()
      .single();

    if (updateErr || !updated) {
      return { success: false, error: updateErr?.message || "Không thể cập nhật mục tiêu tiết kiệm." };
    }

    revalidatePath("/finance");
    return { success: true, goal: updated as SavingsGoal };
  } catch (err: unknown) {
    return { success: false, error: formatActionError(err, "Lỗi cập nhật mục tiêu tiết kiệm.") };
  }
}

export async function contributeSavingsGoalAction(
  goalId: string,
  addAmount: number,
  options?: { mode?: "deposit" | "withdraw"; walletId?: string | null }
): Promise<{ success: boolean; goal?: SavingsGoal; error?: string }> {
  if (isLocalDemoMode()) {
    return { success: false, error: "Chế độ Demo lưu cục bộ trên trình duyệt." };
  }
  try {
    uuidSchema.parse(goalId);
    if (!Number.isFinite(addAmount) || addAmount <= 0) {
      return { success: false, error: "Số tiền giao dịch phải lớn hơn 0." };
    }
    const mode = options?.mode === "withdraw" ? "withdraw" : "deposit";
    if (options?.walletId) {
      uuidSchema.parse(options.walletId);
    }

    const supabase = await createClient();
    const {
      data: { user },
      error: userError,
    } = await supabase.auth.getUser();
    if (userError || !user) return { success: false, error: "Bạn chưa đăng nhập." };

    const lockError = await requireModuleUnlock(user.id, "finance");
    if (lockError) return { success: false, error: lockError };

    const { data: existing, error: fetchErr } = await (supabase as any)
      .from("savings_goals")
      .select("*")
      .eq("id", goalId)
      .eq("user_id", user.id)
      .single();

    if (fetchErr || !existing) {
      return { success: false, error: "Không tìm thấy mục tiêu tiết kiệm." };
    }

    const currentBalance = Number(existing.current_amount || 0);
    if (mode === "withdraw" && addAmount > currentBalance) {
      return { success: false, error: "Số tiền rút vượt quá số dư hiện có trong quỹ mục tiêu." };
    }

    const nextAmount =
      mode === "withdraw" ? Math.max(0, currentBalance - addAmount) : currentBalance + addAmount;
    const isCompleted = nextAmount >= Number(existing.target_amount || 0);

    const { data: updated, error: updateErr } = await (supabase as any)
      .from("savings_goals")
      .update({
        current_amount: nextAmount,
        is_completed: isCompleted,
        updated_at: new Date().toISOString(),
      })
      .eq("id", goalId)
      .eq("user_id", user.id)
      .select()
      .single();

    if (updateErr || !updated) {
      return { success: false, error: updateErr?.message || "Không thể cập nhật mục tiêu." };
    }

    // Optional synced wallet transaction (deposit deducts from wallet; withdraw credits back)
    if (options?.walletId) {
      const { data: wallet } = await supabase
        .from("wallets")
        .select("*")
        .eq("id", options.walletId)
        .eq("user_id", user.id)
        .single();

      if (wallet) {
        const goalCurrency = (existing.currency || "VND") as CurrencyCode;
        const { convertedAmount: walletDelta } = await convertCurrency(
          addAmount,
          goalCurrency,
          wallet.currency as CurrencyCode
        );
        const { convertedAmount: vndAmount, rate: exchangeRate } = await convertCurrency(
          addAmount,
          goalCurrency,
          "VND"
        );
        const txType = mode === "deposit" ? "expense" : "income";
        const newWalletBalance =
          mode === "deposit"
            ? Number(wallet.balance) - walletDelta
            : Number(wallet.balance) + walletDelta;

        const { error: txErr } = await supabase.from("transactions").insert({
          user_id: user.id,
          wallet_id: wallet.id,
          type: txType,
          amount: addAmount,
          currency: goalCurrency,
          exchange_rate_to_vnd: exchangeRate,
          amount_in_vnd: vndAmount,
          merchant_or_payee: existing.name,
          note:
            mode === "deposit"
              ? `Nạp vào Quỹ Tiết Kiệm: ${existing.name}`
              : `Rút từ Quỹ Tiết Kiệm: ${existing.name}`,
          transaction_date: new Date().toISOString(),
        });

        if (!txErr) {
          await supabase
            .from("wallets")
            .update({ balance: newWalletBalance, updated_at: new Date().toISOString() })
            .eq("id", wallet.id)
            .eq("user_id", user.id);
        }
      }
    }

    revalidatePath("/finance");
    return { success: true, goal: updated as SavingsGoal };
  } catch (err: unknown) {
    return { success: false, error: formatActionError(err, "Lỗi cập nhật mục tiêu tiết kiệm.") };
  }
}

export async function deleteSavingsGoalAction(
  goalId: string
): Promise<{ success: boolean; error?: string }> {
  if (isLocalDemoMode()) {
    return { success: false, error: "Chế độ Demo lưu cục bộ trên trình duyệt." };
  }
  try {
    uuidSchema.parse(goalId);
    const supabase = await createClient();
    const {
      data: { user },
      error: userError,
    } = await supabase.auth.getUser();
    if (userError || !user) return { success: false, error: "Bạn chưa đăng nhập." };

    const lockError = await requireModuleUnlock(user.id, "finance");
    if (lockError) return { success: false, error: lockError };

    const { error } = await (supabase as any)
      .from("savings_goals")
      .delete()
      .eq("id", goalId)
      .eq("user_id", user.id);

    if (error) return { success: false, error: error.message };
    revalidatePath("/finance");
    return { success: true };
  } catch (err: any) {
    return { success: false, error: err?.message || "Lỗi xóa mục tiêu tiết kiệm." };
  }
}
