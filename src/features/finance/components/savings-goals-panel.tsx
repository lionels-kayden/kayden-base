"use client";

import React, { useEffect, useState } from "react";
import { isLocalDemoMode } from "@/lib/demo-mode";
import { DEMO_STORAGE_KEYS, useLocalPersistentState } from "@/lib/offline/local-persistence";
import {
  contributeSavingsGoalAction,
  createSavingsGoalAction,
  deleteSavingsGoalAction,
  getSavingsGoalsAction,
  updateSavingsGoalAction,
  SavingsGoal,
} from "../savings-actions";
import { CurrencyCode, Wallet, TransactionWithDetails } from "@/types/database.types";
import {
  BASELINE_RATES_TO_VND,
  convertCurrencyWithRates,
  formatCurrency,
  SUPPORTED_CURRENCIES,
} from "@/lib/currency/exchange-rate";
import {
  appendStoredItem,
  updateStoredItem,
} from "@/lib/offline/local-persistence";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Progress } from "@/components/ui/progress";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  PiggyBank,
  Plus,
  Trash2,
  Target,
  CheckCircle2,
  Calendar,
  TrendingUp,
  Pencil,
  MinusCircle,
} from "lucide-react";
import { differenceInCalendarDays, format, isValid, parseISO } from "date-fns";
import { toast } from "sonner";

function getDemoSavingsSeed(): SavingsGoal[] {
  return [];
}

const GOAL_COLORS = ["#10b981", "#3b82f6", "#8b5cf6", "#f59e0b", "#ec4899", "#06b6d4"];

interface SavingsGoalsPanelProps {
  refreshKey?: number;
  wallets?: Wallet[];
  exchangeRates?: Record<CurrencyCode, number>;
  onWalletSynced?: () => void;
}

export function SavingsGoalsPanel({
  refreshKey = 0,
  wallets = [],
  exchangeRates = BASELINE_RATES_TO_VND,
  onWalletSynced,
}: SavingsGoalsPanelProps) {
  const isDemo = isLocalDemoMode();

  const [demoGoals, setDemoGoals] = useLocalPersistentState<SavingsGoal[]>(
    DEMO_STORAGE_KEYS.FINANCE_SAVINGS_GOALS,
    () => (isLocalDemoMode() ? getDemoSavingsSeed() : [])
  );
  const [prodGoals, setProdGoals] = useState<SavingsGoal[]>([]);
  const goals = isDemo ? demoGoals : prodGoals;
  const setGoals = isDemo ? setDemoGoals : setProdGoals;

  const [createOpen, setCreateOpen] = useState(false);
  const [editingGoal, setEditingGoal] = useState<SavingsGoal | null>(null);
  const [name, setName] = useState("");
  const [targetAmount, setTargetAmount] = useState("");
  const [currentAmount, setCurrentAmount] = useState("");
  const [currency, setCurrency] = useState<CurrencyCode>("VND");
  const [targetDate, setTargetDate] = useState("");
  const [color, setColor] = useState("#10b981");
  const [submitting, setSubmitting] = useState(false);

  const [depositGoal, setDepositGoal] = useState<SavingsGoal | null>(null);
  const [depositMode, setDepositMode] = useState<"deposit" | "withdraw">("deposit");
  const [depositAmount, setDepositAmount] = useState("");
  const [depositWalletId, setDepositWalletId] = useState<string>("none");

  const resetGoalForm = () => {
    setEditingGoal(null);
    setName("");
    setTargetAmount("");
    setCurrentAmount("");
    setCurrency("VND");
    setTargetDate("");
    setColor("#10b981");
  };

  const openEditGoalModal = (goal: SavingsGoal) => {
    setEditingGoal(goal);
    setName(goal.name);
    setTargetAmount(String(goal.target_amount));
    setCurrentAmount(String(goal.current_amount));
    setCurrency(goal.currency);
    setTargetDate(goal.target_date || "");
    setColor(goal.color || "#10b981");
    setCreateOpen(true);
  };

  useEffect(() => {
    if (isDemo) return;
    let cancelled = false;
    getSavingsGoalsAction()
      .then((res) => {
        if (!cancelled && res.success) {
          setProdGoals(res.goals || []);
        }
      })
      .catch(() => {
        if (!cancelled) {
          toast.error("Không thể tải danh sách mục tiêu tiết kiệm.");
        }
      });
    return () => {
      cancelled = true;
    };
  }, [isDemo, refreshKey]);

  const handleCreateGoal = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting) return;
    const targetVal = Number(targetAmount);
    const currVal = Math.max(0, Number(currentAmount) || 0);
    if (!name.trim() || !Number.isFinite(targetVal) || targetVal <= 0) {
      toast.error("Vui lòng nhập tên và số tiền mục tiêu hợp lệ.");
      return;
    }

    if (isDemo) {
      const nowIso = new Date().toISOString();
      if (editingGoal) {
        setGoals((prev) =>
          prev.map((g) =>
            g.id === editingGoal.id
              ? {
                  ...g,
                  name: name.trim(),
                  target_amount: targetVal,
                  current_amount: currVal,
                  currency,
                  target_date: targetDate || null,
                  color,
                  is_completed: currVal >= targetVal,
                  updated_at: nowIso,
                }
              : g
          )
        );
        toast.success(`Đã cập nhật mục tiêu "${name.trim()}"!`);
        resetGoalForm();
        setCreateOpen(false);
        return;
      }

      const newGoal: SavingsGoal = {
        id: `goal-${Date.now()}`,
        user_id: "demo-user",
        name: name.trim(),
        target_amount: targetVal,
        current_amount: currVal,
        currency,
        target_date: targetDate || null,
        color,
        icon: "piggy-bank",
        note: null,
        is_completed: currVal >= targetVal,
        created_at: nowIso,
        updated_at: nowIso,
      };
      setGoals((prev) => [newGoal, ...prev]);
      toast.success(`Đã tạo mục tiêu tiết kiệm "${newGoal.name}"!`);
      resetGoalForm();
      setCreateOpen(false);
      return;
    }

    setSubmitting(true);
    try {
      const res = editingGoal
        ? await updateSavingsGoalAction(editingGoal.id, {
            name: name.trim(),
            target_amount: targetVal,
            current_amount: currVal,
            currency,
            target_date: targetDate || null,
            color,
          })
        : await createSavingsGoalAction({
            name: name.trim(),
            target_amount: targetVal,
            current_amount: currVal,
            currency,
            target_date: targetDate || null,
            color,
          });
      if (res.success && res.goal) {
        if (editingGoal) {
          setGoals((prev) => prev.map((g) => (g.id === editingGoal.id ? res.goal! : g)));
          toast.success(`Đã cập nhật mục tiêu "${res.goal.name}"!`);
        } else {
          setGoals((prev) => [res.goal!, ...prev]);
          toast.success(`Đã tạo mục tiêu "${res.goal.name}"!`);
        }
        resetGoalForm();
        setCreateOpen(false);
      } else {
        toast.error(res.error || "Không thể lưu mục tiêu tiết kiệm.");
      }
    } catch {
      toast.error("Lỗi kết nối khi lưu mục tiêu tiết kiệm.");
    } finally {
      setSubmitting(false);
    }
  };

  const handleDepositSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!depositGoal || submitting) return;
    const addVal = Number(depositAmount);
    if (!Number.isFinite(addVal) || addVal <= 0) {
      toast.error("Số tiền phải lớn hơn 0.");
      return;
    }
    if (depositMode === "withdraw" && addVal > depositGoal.current_amount) {
      toast.error("Số tiền rút vượt quá số dư hiện có trong quỹ mục tiêu.");
      return;
    }

    const syncedWallet =
      depositWalletId !== "none" ? wallets.find((w) => w.id === depositWalletId) : undefined;

    if (isDemo) {
      setGoals((prev) =>
        prev.map((g) => {
          if (g.id !== depositGoal.id) return g;
          const next =
            depositMode === "withdraw"
              ? Math.max(0, g.current_amount - addVal)
              : g.current_amount + addVal;
          return {
            ...g,
            current_amount: next,
            is_completed: next >= g.target_amount,
            updated_at: new Date().toISOString(),
          };
        })
      );

      if (syncedWallet) {
        const walletDelta = convertCurrencyWithRates(
          addVal,
          depositGoal.currency,
          syncedWallet.currency,
          exchangeRates
        ).convertedAmount;
        const vndAmount = convertCurrencyWithRates(
          addVal,
          depositGoal.currency,
          "VND",
          exchangeRates
        ).convertedAmount;
        const newBal =
          depositMode === "deposit"
            ? Number(syncedWallet.balance) - walletDelta
            : Number(syncedWallet.balance) + walletDelta;
        updateStoredItem<Wallet>(DEMO_STORAGE_KEYS.FINANCE_WALLETS, syncedWallet.id, {
          balance: newBal,
        });
        const syncTx: TransactionWithDetails = {
          id: `tx-goal-${Date.now()}`,
          user_id: "demo-user",
          wallet_id: syncedWallet.id,
          to_wallet_id: null,
          category_id: null,
          project_id: null,
          type: depositMode === "deposit" ? "expense" : "income",
          amount: addVal,
          currency: depositGoal.currency,
          exchange_rate_to_vnd:
            exchangeRates[depositGoal.currency] || BASELINE_RATES_TO_VND[depositGoal.currency] || 1,
          amount_in_vnd: vndAmount,
          merchant_or_payee: depositGoal.name,
          note:
            depositMode === "deposit"
              ? `Nạp vào Quỹ Tiết Kiệm: ${depositGoal.name}`
              : `Rút từ Quỹ Tiết Kiệm: ${depositGoal.name}`,
          transaction_date: new Date().toISOString(),
          receipt_url: null,
          drive_file_id: null,
          receipt_file_name: null,
          ocr_extracted_data: null,
          created_at: new Date().toISOString(),
          updated_at: new Date().toISOString(),
          wallet: syncedWallet,
        };
        appendStoredItem(DEMO_STORAGE_KEYS.FINANCE_TRANSACTIONS, syncTx, true);
        onWalletSynced?.();
      }

      toast.success(
        depositMode === "withdraw"
          ? `Đã rút ${formatCurrency(addVal, depositGoal.currency)} từ "${depositGoal.name}"!`
          : `Đã trích lập thêm ${formatCurrency(addVal, depositGoal.currency)} vào "${depositGoal.name}"!`
      );
      setDepositAmount("");
      setDepositGoal(null);
      return;
    }

    setSubmitting(true);
    try {
      const res = await contributeSavingsGoalAction(depositGoal.id, addVal, {
        mode: depositMode,
        walletId: syncedWallet ? syncedWallet.id : null,
      });
      if (res.success && res.goal) {
        setGoals((prev) => prev.map((g) => (g.id === depositGoal.id ? res.goal! : g)));
        if (syncedWallet) onWalletSynced?.();
        toast.success(
          depositMode === "withdraw"
            ? "Đã rút bớt số dư mục tiêu tiết kiệm!"
            : "Đã cập nhật số dư mục tiêu tiết kiệm!"
        );
        setDepositAmount("");
        setDepositGoal(null);
      } else {
        toast.error(res.error || "Không thể cập nhật mục tiêu.");
      }
    } catch {
      toast.error("Lỗi kết nối khi cập nhật mục tiêu tiết kiệm.");
    } finally {
      setSubmitting(false);
    }
  };

  const handleDeleteGoal = async (goal: SavingsGoal) => {
    if (!confirm(`Xóa mục tiêu tiết kiệm "${goal.name}"?`)) return;
    if (isDemo) {
      setGoals((prev) => prev.filter((g) => g.id !== goal.id));
      toast.success("Đã xóa mục tiêu tiết kiệm.");
      return;
    }
    try {
      const res = await deleteSavingsGoalAction(goal.id);
      if (res.success) {
        setGoals((prev) => prev.filter((g) => g.id !== goal.id));
        toast.success("Đã xóa mục tiêu tiết kiệm.");
      } else {
        toast.error(res.error || "Không thể xóa mục tiêu.");
      }
    } catch {
      toast.error("Lỗi kết nối khi xóa mục tiêu tiết kiệm.");
    }
  };

  return (
    <div className="rounded-xl border bg-card/60 p-5 shadow-xs space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
        <div>
          <h3 className="text-base font-bold flex items-center gap-2">
            <PiggyBank className="h-4 w-4 text-emerald-500" />
            <span>Mục tiêu Tiết kiệm & Quỹ dự phòng (Savings Goals)</span>
          </h3>
          <p className="text-xs text-muted-foreground mt-0.5">
            Theo dõi tiến độ tích lũy và định mức tiết kiệm hàng tháng cho từng mục tiêu tài chính.
          </p>
        </div>
        <Button
          size="sm"
          onClick={() => {
            resetGoalForm();
            setCreateOpen(true);
          }}
          className="h-8 text-xs gap-1.5 self-start sm:self-auto"
        >
          <Plus className="h-3.5 w-3.5" />
          <span>Thêm mục tiêu</span>
        </Button>
      </div>

      {goals.length === 0 ? (
        <div className="rounded-xl border border-dashed p-8 text-center text-xs text-muted-foreground space-y-2">
          <Target className="h-7 w-7 mx-auto opacity-40" />
          <p className="font-semibold text-foreground">Chưa có mục tiêu tiết kiệm nào</p>
          <p>Tạo mục tiêu quỹ dự phòng, mua thiết bị hoặc du lịch để theo dõi tiến độ tự động.</p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {goals.map((goal) => {
            const pct =
              goal.target_amount > 0
                ? Math.min(100, Math.round((goal.current_amount / goal.target_amount) * 100))
                : 0;
            const remaining = Math.max(0, goal.target_amount - goal.current_amount);
            const parsedTargetDate = goal.target_date ? parseISO(goal.target_date) : null;
            const daysLeft =
              parsedTargetDate && isValid(parsedTargetDate)
                ? differenceInCalendarDays(parsedTargetDate, new Date())
                : null;
            const monthlyNeed =
              daysLeft !== null && daysLeft > 0 && remaining > 0
                ? Math.ceil(remaining / Math.max(1, daysLeft / 30))
                : null;

            return (
              <div
                key={goal.id}
                className="rounded-xl border bg-background/70 p-4 space-y-3 flex flex-col justify-between"
              >
                <div className="space-y-2.5">
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      <span
                        className="h-3 w-3 rounded-full shrink-0"
                        style={{ backgroundColor: goal.color }}
                      />
                      <h4 className="font-semibold text-sm truncate">{goal.name}</h4>
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      {goal.is_completed ? (
                        <Badge className="bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border-emerald-500/30 text-[10px] gap-1">
                          <CheckCircle2 className="h-3 w-3" />
                          <span>Đạt 100%</span>
                        </Badge>
                      ) : (
                        <Badge variant="outline" className="text-[10px] font-mono">
                          {pct}%
                        </Badge>
                      )}
                      <button
                        type="button"
                        onClick={() => openEditGoalModal(goal)}
                        className="p-1 text-muted-foreground hover:text-primary rounded"
                        title="Chỉnh sửa mục tiêu"
                        aria-label={`Sửa mục tiêu ${goal.name}`}
                      >
                        <Pencil className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDeleteGoal(goal)}
                        className="p-1 text-muted-foreground hover:text-destructive rounded"
                        title="Xóa mục tiêu"
                        aria-label={`Xóa mục tiêu ${goal.name}`}
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>

                  <div className="flex items-baseline justify-between text-xs">
                    <span className="font-bold font-mono text-sm text-foreground">
                      {formatCurrency(goal.current_amount, goal.currency)}
                    </span>
                    <span className="text-muted-foreground font-mono">
                      / {formatCurrency(goal.target_amount, goal.currency)}
                    </span>
                  </div>

                  <Progress
                    value={pct}
                    className="h-2"
                    indicatorClassName={goal.is_completed ? "bg-emerald-500" : "bg-primary"}
                  />

                  <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-muted-foreground">
                    <span>
                      Còn thiếu:{" "}
                      <strong className="text-foreground font-mono">
                        {formatCurrency(remaining, goal.currency)}
                      </strong>
                    </span>
                    {parsedTargetDate && isValid(parsedTargetDate) && (
                      <span className="inline-flex items-center gap-1">
                        <Calendar className="h-3 w-3" />
                        Hạn {format(parsedTargetDate, "dd/MM/yyyy")}
                        {daysLeft !== null && daysLeft >= 0 ? ` (${daysLeft} ngày)` : ""}
                      </span>
                    )}
                  </div>

                  {monthlyNeed !== null && !goal.is_completed && (
                    <div className="text-[11px] text-emerald-600 dark:text-emerald-400 bg-emerald-500/10 px-2.5 py-1 rounded-md flex items-center gap-1.5">
                      <TrendingUp className="h-3 w-3 shrink-0" />
                      <span>
                        Cần tích lũy ~<strong>{formatCurrency(monthlyNeed, goal.currency)}</strong>/tháng để đúng hạn
                      </span>
                    </div>
                  )}
                </div>

                <div className="pt-2 border-t flex justify-end gap-2">
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    disabled={goal.current_amount <= 0}
                    className="h-7 text-xs gap-1 text-muted-foreground hover:text-rose-600"
                    onClick={() => {
                      setDepositGoal(goal);
                      setDepositMode("withdraw");
                      setDepositAmount("");
                      setDepositWalletId("none");
                    }}
                  >
                    <MinusCircle className="h-3 w-3" />
                    <span>Rút bớt</span>
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    className="h-7 text-xs gap-1"
                    onClick={() => {
                      setDepositGoal(goal);
                      setDepositMode("deposit");
                      setDepositAmount("");
                      setDepositWalletId("none");
                    }}
                  >
                    <Plus className="h-3 w-3" />
                    <span>Trích lập thêm</span>
                  </Button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Create / Edit Goal Dialog */}
      <Dialog
        open={createOpen}
        onOpenChange={(open) => {
          setCreateOpen(open);
          if (!open) resetGoalForm();
        }}
      >
        <DialogContent className="sm:max-w-[440px]">
          <form onSubmit={handleCreateGoal}>
            <DialogHeader>
              <DialogTitle>{editingGoal ? "Chỉnh sửa mục tiêu tiết kiệm" : "Tạo mục tiêu tiết kiệm mới"}</DialogTitle>
              <DialogDescription>
                Đặt đích tài chính rõ ràng để theo dõi mức độ hoàn thành hàng tháng.
              </DialogDescription>
            </DialogHeader>
            <div className="grid gap-3 py-4 text-xs">
              <div className="space-y-1">
                <Label>Tên mục tiêu *</Label>
                <Input
                  placeholder="VD: Quỹ dự phòng 6 tháng, Mua xe, Du lịch Nhật..."
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  required
                />
              </div>
              <div className="grid grid-cols-2 gap-2.5">
                <div className="space-y-1">
                  <Label>Số tiền mục tiêu *</Label>
                  <Input
                    type="number"
                    min="0.01"
                    step="any"
                    placeholder="50000000"
                    value={targetAmount}
                    onChange={(e) => setTargetAmount(e.target.value)}
                    required
                  />
                </div>
                <div className="space-y-1">
                  <Label>Đã tích lũy sẵn</Label>
                  <Input
                    type="number"
                    min="0"
                    step="any"
                    placeholder="0"
                    value={currentAmount}
                    onChange={(e) => setCurrentAmount(e.target.value)}
                  />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-2.5">
                <div className="space-y-1">
                  <Label>Tiền tệ</Label>
                  <Select value={currency} onValueChange={(v) => setCurrency(v as CurrencyCode)}>
                    <SelectTrigger className="h-9">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {SUPPORTED_CURRENCIES.map((code) => (
                        <SelectItem key={code} value={code}>
                          {code}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-1">
                  <Label>Ngày mục tiêu</Label>
                  <Input
                    type="date"
                    value={targetDate}
                    onChange={(e) => setTargetDate(e.target.value)}
                  />
                </div>
              </div>
              <div className="space-y-1">
                <Label>Màu đại diện</Label>
                <div className="flex items-center gap-2 pt-1">
                  {GOAL_COLORS.map((c) => (
                    <button
                      key={c}
                      type="button"
                      onClick={() => setColor(c)}
                      aria-label={`Chọn màu ${c}`}
                      aria-pressed={color === c}
                      style={{ backgroundColor: c }}
                      className={`h-6 w-6 rounded-full transition-transform ${
                        color === c ? "scale-125 ring-2 ring-offset-2 ring-primary" : "opacity-75"
                      }`}
                    />
                  ))}
                </div>
              </div>
            </div>
            <DialogFooter>
              <Button type="button" variant="outline" size="sm" onClick={() => setCreateOpen(false)}>
                Hủy
              </Button>
              <Button type="submit" size="sm" disabled={submitting}>
                Lưu mục tiêu
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Contribute / Withdraw Dialog */}
      <Dialog open={Boolean(depositGoal)} onOpenChange={(o) => !o && setDepositGoal(null)}>
        <DialogContent className="sm:max-w-[400px]">
          <form onSubmit={handleDepositSubmit}>
            <DialogHeader>
              <DialogTitle>
                {depositMode === "withdraw" ? "Rút bớt khỏi quỹ tiết kiệm" : "Trích lập thêm vào quỹ"}
              </DialogTitle>
              <DialogDescription>{depositGoal?.name}</DialogDescription>
            </DialogHeader>
            <div className="py-4 space-y-3 text-xs">
              <div className="space-y-1">
                <Label>
                  {depositMode === "withdraw"
                    ? `Số tiền rút (${depositGoal?.currency || "VND"})`
                    : `Số tiền nạp thêm (${depositGoal?.currency || "VND"})`}
                </Label>
                <Input
                  type="number"
                  min="0.01"
                  step="any"
                  placeholder="2000000"
                  value={depositAmount}
                  onChange={(e) => setDepositAmount(e.target.value)}
                  required
                  autoFocus
                />
              </div>

              {wallets.length > 0 && (
                <div className="space-y-1">
                  <Label>Đồng bộ số dư Ví (Tùy chọn)</Label>
                  <Select value={depositWalletId} onValueChange={setDepositWalletId}>
                    <SelectTrigger className="h-9">
                      <SelectValue placeholder="Không trừ / cộng vào ví" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="none">Chỉ cập nhật số dư quỹ (không ghi giao dịch ví)</SelectItem>
                      {wallets.map((w) => (
                        <SelectItem key={w.id} value={w.id}>
                          {w.name} ({formatCurrency(Number(w.balance), w.currency)})
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              )}
            </div>
            <DialogFooter>
              <Button type="button" variant="outline" size="sm" onClick={() => setDepositGoal(null)}>
                Hủy
              </Button>
              <Button type="submit" size="sm" disabled={submitting}>
                {depositMode === "withdraw" ? "Xác nhận rút" : "Xác nhận nạp"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
