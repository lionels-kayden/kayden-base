"use client";

import React, { useState, useEffect } from "react";
import {
  SubscriptionWithDetails,
  Wallet,
  FinanceCategory,
  CurrencyCode,
  BillingCycle,
  TransactionWithDetails,
} from "@/types/database.types";
import {
  BASELINE_RATES_TO_VND,
  formatCurrency,
  convertCurrencyWithRates,
  SUPPORTED_CURRENCIES,
} from "@/lib/currency/exchange-rate";
import {
  createSubscriptionAction,
  updateSubscriptionAction,
  paySubscriptionAction,
  deleteSubscriptionAction,
} from "../actions";
import { SubscriptionStatus } from "@/types/database.types";
import { isLocalDemoMode } from "@/lib/demo-mode";
import {
  appendStoredItem,
  updateStoredItem,
  deleteStoredItem,
  DEMO_STORAGE_KEYS,
} from "@/lib/offline/local-persistence";
import { CreateSubscriptionFormData } from "../schemas";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Switch } from "@/components/ui/switch";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "@/components/ui/dialog";
import {
  CalendarClock,
  Plus,
  AlertTriangle,
  CreditCard,
  ExternalLink,
  Trash2,
  CheckCircle2,
  Flame,
  Zap,
  RotateCw,
  Pencil,
  Pause,
  Play,
} from "lucide-react";
import { toast } from "sonner";
import {
  format,
  parseISO,
  differenceInCalendarDays,
  startOfDay,
  addWeeks,
  addMonths,
  addYears,
  isValid,
} from "date-fns";
import { vi } from "date-fns/locale";
import { cn } from "@/lib/utils";

function advanceBillingDate(dateStr: string, cycle: BillingCycle): string {
  const parsed = parseISO(dateStr);
  const base = isValid(parsed) ? parsed : new Date();
  let next: Date;
  switch (cycle) {
    case "weekly":
      next = addWeeks(base, 1);
      break;
    case "quarterly":
      next = addMonths(base, 3);
      break;
    case "yearly":
      next = addYears(base, 1);
      break;
    case "monthly":
    default:
      next = addMonths(base, 1);
      break;
  }
  return format(next, "yyyy-MM-dd");
}

function getCycleShortUnit(cycle: BillingCycle): string {
  switch (cycle) {
    case "weekly":
      return "tuần";
    case "quarterly":
      return "quý";
    case "yearly":
      return "năm";
    case "monthly":
    default:
      return "tháng";
  }
}

interface SubscriptionsTrackerProps {
  subscriptions: SubscriptionWithDetails[];
  wallets: Wallet[];
  categories: FinanceCategory[];
  monthlyBurnVnd: number;
  yearlyBurnVnd: number;
  upcomingAlerts: SubscriptionWithDetails[];
  exchangeRates?: Record<CurrencyCode, number>;
  onRefresh: () => void;
}

export function SubscriptionsTracker({
  subscriptions,
  wallets,
  categories,
  monthlyBurnVnd,
  yearlyBurnVnd,
  upcomingAlerts,
  exchangeRates = BASELINE_RATES_TO_VND,
  onRefresh,
}: SubscriptionsTrackerProps) {
  const [isCreateOpen, setIsCreateOpen] = useState(false);
  const [editingSub, setEditingSub] = useState<SubscriptionWithDetails | null>(null);
  const [isCreating, setIsCreating] = useState(false);
  const [payingSubId, setPayingSubId] = useState<string | null>(null);
  const [amountInput, setAmountInput] = useState<string>("");

  // Quick Pay Modal State
  const [quickPayState, setQuickPayState] = useState<{
    isOpen: boolean;
    sub: SubscriptionWithDetails | null;
    walletId: string;
  }>({
    isOpen: false,
    sub: null,
    walletId: wallets[0]?.id || "",
  });

  // Create Form State
  const [createForm, setCreateForm] = useState<CreateSubscriptionFormData>({
    name: "",
    wallet_id: wallets[0]?.id || null,
    category_id: null,
    amount: 0,
    currency: "VND",
    billing_cycle: "monthly",
    next_billing_date: format(new Date(), "yyyy-MM-dd"),
    remind_days_before: 3,
    auto_record: false,
    status: "active",
    service_url: "",
    note: "",
  });

  // Sync default wallet once wallets load if modal hasn't been touched
  useEffect(() => {
    if (isCreateOpen && !createForm.wallet_id && wallets.length > 0) {
      setCreateForm((prev) => ({
        ...prev,
        wallet_id: wallets.find((w) => w.is_default)?.id || wallets[0].id,
      }));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isCreateOpen, wallets]);

  const getCycleLabel = (cycle: BillingCycle) => {
    switch (cycle) {
      case "weekly":
        return "Hàng tuần";
      case "quarterly":
        return "Hàng quý (3 tháng)";
      case "yearly":
        return "Hàng năm";
      case "monthly":
      default:
        return "Hàng tháng";
    }
  };

  const resetCreateForm = () => {
    setEditingSub(null);
    setAmountInput("");
    setCreateForm({
      name: "",
      wallet_id: wallets.find((w) => w.is_default)?.id || wallets[0]?.id || null,
      category_id: null,
      amount: 0,
      currency: "VND",
      billing_cycle: "monthly",
      next_billing_date: format(new Date(), "yyyy-MM-dd"),
      remind_days_before: 3,
      auto_record: false,
      status: "active",
      service_url: "",
      note: "",
    });
  };

  const openEditSub = (sub: SubscriptionWithDetails) => {
    setEditingSub(sub);
    setAmountInput(String(Number(sub.amount) || 0));
    setCreateForm({
      name: sub.name,
      wallet_id: sub.wallet_id || null,
      category_id: sub.category_id || null,
      amount: Number(sub.amount) || 0,
      currency: sub.currency,
      billing_cycle: sub.billing_cycle,
      next_billing_date: sub.next_billing_date,
      remind_days_before: sub.remind_days_before || 3,
      auto_record: Boolean(sub.auto_record),
      status: sub.status,
      service_url: sub.service_url || "",
      note: sub.note || "",
    });
    setIsCreateOpen(true);
  };

  const handleToggleSubStatus = async (sub: SubscriptionWithDetails) => {
    const nextStatus: SubscriptionStatus = sub.status === "active" ? "paused" : "active";
    if (isLocalDemoMode()) {
      updateStoredItem<SubscriptionWithDetails>(DEMO_STORAGE_KEYS.FINANCE_SUBSCRIPTIONS, sub.id, {
        status: nextStatus,
        updated_at: new Date().toISOString(),
      });
      toast.success(nextStatus === "paused" ? `Đã tạm dừng "${sub.name}"` : `Đã kích hoạt lại "${sub.name}"`);
      onRefresh();
      return;
    }

    try {
      const res = await updateSubscriptionAction(sub.id, { status: nextStatus });
      if (res.success) {
        toast.success(nextStatus === "paused" ? `Đã tạm dừng "${sub.name}"` : `Đã kích hoạt lại "${sub.name}"`);
        onRefresh();
      } else {
        toast.error(res.error || "Không thể đổi trạng thái gói đăng ký.");
      }
    } catch {
      toast.error("Lỗi khi đổi trạng thái gói đăng ký.");
    }
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isCreating) return;
    if (!createForm.name.trim()) {
      toast.error("Vui lòng nhập tên dịch vụ.");
      return;
    }
    const parsedAmount = Number(amountInput);
    if (!Number.isFinite(parsedAmount) || parsedAmount <= 0) {
      toast.error("Chi phí dịch vụ phải lớn hơn 0.");
      return;
    }

    const payload: CreateSubscriptionFormData = {
      ...createForm,
      name: createForm.name.trim(),
      amount: parsedAmount,
    };

    try {
      setIsCreating(true);

      if (isLocalDemoMode()) {
        const targetWallet = payload.wallet_id
          ? wallets.find((w) => w.id === payload.wallet_id)
          : undefined;
        const targetCategory = payload.category_id
          ? categories.find((c) => c.id === payload.category_id)
          : undefined;

        if (editingSub) {
          updateStoredItem<SubscriptionWithDetails>(
            DEMO_STORAGE_KEYS.FINANCE_SUBSCRIPTIONS,
            editingSub.id,
            {
              wallet_id: payload.wallet_id || null,
              category_id: payload.category_id || null,
              name: payload.name,
              amount: parsedAmount,
              currency: payload.currency,
              billing_cycle: payload.billing_cycle,
              next_billing_date: payload.next_billing_date,
              remind_days_before: payload.remind_days_before,
              auto_record: payload.auto_record,
              status: payload.status,
              service_url: payload.service_url?.trim() || null,
              note: payload.note?.trim() || null,
              updated_at: new Date().toISOString(),
              wallet: targetWallet ? { id: targetWallet.id, name: targetWallet.name, currency: targetWallet.currency } : undefined,
              category: targetCategory
                ? { id: targetCategory.id, name: targetCategory.name, color: targetCategory.color, icon: targetCategory.icon }
                : undefined,
            }
          );
          toast.success(`Đã cập nhật gói "${payload.name}"!`);
          setIsCreateOpen(false);
          resetCreateForm();
          onRefresh();
          return;
        }

        const newSub: SubscriptionWithDetails = {
          id: `sub-${Date.now()}`,
          user_id: "demo-user",
          wallet_id: payload.wallet_id || null,
          category_id: payload.category_id || null,
          name: payload.name,
          amount: parsedAmount,
          currency: payload.currency,
          billing_cycle: payload.billing_cycle,
          next_billing_date: payload.next_billing_date,
          remind_days_before: payload.remind_days_before,
          auto_record: payload.auto_record,
          status: payload.status,
          service_url: payload.service_url?.trim() || null,
          note: payload.note?.trim() || null,
          created_at: new Date().toISOString(),
          updated_at: new Date().toISOString(),
          wallet: targetWallet ? { id: targetWallet.id, name: targetWallet.name, currency: targetWallet.currency } : undefined,
          category: targetCategory
            ? { id: targetCategory.id, name: targetCategory.name, color: targetCategory.color, icon: targetCategory.icon }
            : undefined,
        };
        appendStoredItem(DEMO_STORAGE_KEYS.FINANCE_SUBSCRIPTIONS, newSub, false);
        toast.success(`Đã thêm gói đăng ký "${payload.name}" thành công!`);
        setIsCreateOpen(false);
        resetCreateForm();
        onRefresh();
        return;
      }

      const res = editingSub
        ? await updateSubscriptionAction(editingSub.id, payload)
        : await createSubscriptionAction(payload);
      if (res.success) {
        toast.success(
          editingSub
            ? `Đã cập nhật gói "${payload.name}"!`
            : `Đã thêm gói đăng ký "${payload.name}" thành công!`
        );
        setIsCreateOpen(false);
        resetCreateForm();
        onRefresh();
      } else {
        toast.error(res.error || "Không thể lưu gói đăng ký.");
      }
    } catch {
      toast.error("Lỗi khi lưu gói đăng ký dịch vụ.");
    } finally {
      setIsCreating(false);
    }
  };

  const openQuickPay = (sub: SubscriptionWithDetails) => {
    if (sub.status !== "active") {
      toast.error("Chỉ có thể thanh toán cho gói đăng ký đang hoạt động.");
      return;
    }
    if (wallets.length === 0) {
      toast.error("Vui lòng tạo ít nhất một ví tài chính trước khi thanh toán.");
      return;
    }
    const validWalletId =
      sub.wallet_id && wallets.some((w) => w.id === sub.wallet_id)
        ? sub.wallet_id
        : wallets.find((w) => w.is_default)?.id || wallets[0].id;
    setQuickPayState({
      isOpen: true,
      sub,
      walletId: validWalletId,
    });
  };

  const handleConfirmPay = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!quickPayState.sub || !quickPayState.walletId || payingSubId) return;
    if (quickPayState.sub.status !== "active") {
      toast.error("Gói đăng ký hiện không ở trạng thái hoạt động.");
      return;
    }

    try {
      setPayingSubId(quickPayState.sub.id);

      if (isLocalDemoMode()) {
        const targetSub = quickPayState.sub;
        const targetWallet = wallets.find((w) => w.id === quickPayState.walletId);
        const nextDate = advanceBillingDate(targetSub.next_billing_date, targetSub.billing_cycle);
        const nowIso = new Date().toISOString();

        updateStoredItem<SubscriptionWithDetails>(DEMO_STORAGE_KEYS.FINANCE_SUBSCRIPTIONS, targetSub.id, {
          next_billing_date: nextDate,
          updated_at: nowIso,
        });

        if (targetWallet) {
          const subAmount = Number(targetSub.amount) || 0;
          const vndConv = convertCurrencyWithRates(subAmount, targetSub.currency, "VND", exchangeRates);
          const walletConv =
            targetWallet.currency !== targetSub.currency
              ? convertCurrencyWithRates(subAmount, targetSub.currency, targetWallet.currency, exchangeRates)
              : { convertedAmount: subAmount };

          updateStoredItem<Wallet>(DEMO_STORAGE_KEYS.FINANCE_WALLETS, targetWallet.id, {
            balance: (Number(targetWallet.balance) || 0) - walletConv.convertedAmount,
          });

          const matchedCat = categories.find((c) => c.id === targetSub.category_id);
          const expenseTx: TransactionWithDetails = {
            id: `tx-sub-${Date.now()}`,
            user_id: "demo-user",
            wallet_id: targetWallet.id,
            to_wallet_id: null,
            category_id: targetSub.category_id || null,
            project_id: null,
            type: "expense",
            amount: walletConv.convertedAmount,
            currency: targetWallet.currency,
            exchange_rate_to_vnd:
              targetWallet.currency === "VND"
                ? 1
                : walletConv.convertedAmount > 0
                  ? vndConv.convertedAmount / walletConv.convertedAmount
                  : vndConv.rate,
            amount_in_vnd: vndConv.convertedAmount,
            merchant_or_payee: targetSub.name,
            note: `Gia hạn dịch vụ định kỳ: ${targetSub.name} (${getCycleLabel(targetSub.billing_cycle)})`,
            transaction_date: nowIso,
            receipt_url: null,
            drive_file_id: null,
            receipt_file_name: null,
            ocr_extracted_data: null,
            created_at: nowIso,
            updated_at: nowIso,
            wallet: targetWallet,
            category: matchedCat,
          };
          appendStoredItem(DEMO_STORAGE_KEYS.FINANCE_TRANSACTIONS, expenseTx, true);
        }
        toast.success(`Đã ghi nhận thanh toán "${targetSub.name}" thành công!`, {
          description: `Hạn thanh toán tiếp theo: ${nextDate}`,
        });
        setQuickPayState({ isOpen: false, sub: null, walletId: "" });
        onRefresh();
        return;
      }

      const res = await paySubscriptionAction(
        quickPayState.sub.id,
        quickPayState.walletId
      );

      if (res.success) {
        toast.success(
          `Đã ghi nhận thanh toán "${quickPayState.sub.name}" thành công!`,
          {
            description: `Hạn thanh toán tiếp theo: ${res.nextDate}`,
          }
        );
        setQuickPayState({ isOpen: false, sub: null, walletId: "" });
        onRefresh();
      } else {
        toast.error(res.error || "Lỗi khi ghi nhận thanh toán.");
      }
    } catch {
      toast.error("Không thể ghi nhận thanh toán.");
    } finally {
      setPayingSubId(null);
    }
  };

  const handleDelete = async (id: string, name: string) => {
    if (confirm(`Bạn có chắc chắn muốn xóa gói đăng ký "${name}"?`)) {
      if (isLocalDemoMode()) {
        deleteStoredItem(DEMO_STORAGE_KEYS.FINANCE_SUBSCRIPTIONS, id);
        toast.success("Đã xóa gói đăng ký.");
        onRefresh();
        return;
      }
      try {
        const res = await deleteSubscriptionAction(id);
        if (res.success) {
          toast.success("Đã xóa gói đăng ký.");
          onRefresh();
        } else {
          toast.error(res.error || "Không thể xóa gói đăng ký.");
        }
      } catch {
        toast.error("Lỗi khi xóa gói đăng ký.");
      }
    }
  };

  return (
    <div className="space-y-6">
      {/* 1. Header & Burn-Rate Cards */}
      <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 border-b pb-4">
        <div>
          <h2 className="text-xl font-bold tracking-tight text-foreground flex items-center gap-2">
            <CalendarClock className="h-5 w-5 text-primary" />
            <span>Đăng Ký Định Kỳ & Hóa Đơn Lặp Lại</span>
          </h2>
          <p className="text-xs text-muted-foreground mt-0.5">
            Theo dõi chi phí cố định (ChatGPT, Netflix, tiền nhà, điện nước) và cảnh báo sắp đến hạn thanh toán.
          </p>
        </div>

        <Button
          size="sm"
          onClick={() => {
            resetCreateForm();
            setIsCreateOpen(true);
          }}
          className="gap-1.5 text-xs bg-primary text-primary-foreground self-stretch sm:self-auto"
        >
          <Plus className="h-4 w-4" />
          <span>Thêm Gói Đăng Ký Mới</span>
        </Button>
      </div>

      {/* Burn-rate Overview Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <div className="rounded-xl border bg-card/60 p-4 shadow-xs space-y-1">
          <div className="flex items-center justify-between text-xs font-semibold text-muted-foreground uppercase">
            <span>Chi phí cố định Hàng tháng</span>
            <Flame className="h-4 w-4 text-rose-500" />
          </div>
          <div className="text-2xl font-bold tracking-tight text-rose-600">
            {formatCurrency(monthlyBurnVnd, "VND")}
            <span className="text-xs font-normal text-muted-foreground ml-1">/ tháng</span>
          </div>
          <p className="text-[11px] text-muted-foreground">
            Bao gồm {subscriptions.filter((s) => s.status === "active").length} dịch vụ đang hoạt động
          </p>
        </div>

        <div className="rounded-xl border bg-card/60 p-4 shadow-xs space-y-1">
          <div className="flex items-center justify-between text-xs font-semibold text-muted-foreground uppercase">
            <span>Dự toán Chi phí Cả năm</span>
            <Zap className="h-4 w-4 text-amber-500" />
          </div>
          <div className="text-2xl font-bold tracking-tight text-foreground">
            {formatCurrency(yearlyBurnVnd, "VND")}
            <span className="text-xs font-normal text-muted-foreground ml-1">/ năm</span>
          </div>
          <p className="text-[11px] text-muted-foreground">
            Tổng ngân sách cho SaaS, tiện ích và các dịch vụ lặp lại
          </p>
        </div>
      </div>

      {/* 2. Upcoming Burn-Rate Alert Banner */}
      {upcomingAlerts.length > 0 && (
        <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-4 space-y-2">
          <div className="flex items-center gap-2 text-amber-600 font-bold text-xs uppercase tracking-wider">
            <AlertTriangle className="h-4 w-4" />
            <span>Cảnh Báo Sắp Đến Hạn / Quá Hạn Thanh Toán</span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-2.5 pt-1">
            {upcomingAlerts.map((sub) => {
              const parsedNext = parseISO(sub.next_billing_date);
              const daysLeft = isValid(parsedNext)
                ? differenceInCalendarDays(parsedNext, startOfDay(new Date()))
                : 0;
              return (
                <div
                  key={sub.id}
                  className="flex items-center justify-between p-2.5 rounded-lg border bg-background/90 text-xs shadow-xs"
                >
                  <div className="space-y-0.5">
                    <p className="font-semibold text-foreground">{sub.name}</p>
                    <p className="font-bold text-rose-600">
                      {formatCurrency(Number(sub.amount), sub.currency)}
                    </p>
                    <p
                      className={cn(
                        "text-[10px] font-medium",
                        daysLeft < 0 ? "text-rose-600 font-bold" : "text-amber-600"
                      )}
                    >
                      {daysLeft < 0
                        ? `Quá hạn ${Math.abs(daysLeft)} ngày!`
                        : daysLeft === 0
                          ? "Hôm nay đến hạn!"
                          : `Còn ${daysLeft} ngày nữa`}
                    </p>
                  </div>

                  <Button
                    size="sm"
                    onClick={() => openQuickPay(sub)}
                    className="h-7 text-[11px] px-2 bg-emerald-600 hover:bg-emerald-700 text-white gap-1"
                  >
                    <CheckCircle2 className="h-3 w-3" />
                    <span>Thanh toán</span>
                  </Button>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* 3. Subscriptions Grid */}
      <div className="space-y-4">
        <h3 className="text-sm font-bold text-foreground">
          Danh Sách Gói Dịch Vụ & Hóa Đơn Định Kỳ ({subscriptions.length})
        </h3>

        {subscriptions.length > 0 ? (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {subscriptions.map((sub) => {
              const nextDate = parseISO(sub.next_billing_date);
              const validNext = isValid(nextDate);
              const daysLeft = validNext
                ? differenceInCalendarDays(nextDate, startOfDay(new Date()))
                : 999;
              const isOverdue = validNext && daysLeft < 0;
              const isUrgent = validNext && daysLeft <= (sub.remind_days_before || 3);

              return (
                <div
                  key={sub.id}
                  className={cn(
                    "rounded-xl border bg-card/60 p-4 shadow-xs space-y-3 transition-all",
                    isOverdue
                      ? "border-rose-500/50 shadow-sm"
                      : isUrgent && "border-amber-500/40 shadow-sm"
                  )}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="flex items-center gap-1.5">
                        <h4 className="font-bold text-sm text-foreground">
                          {sub.name}
                        </h4>
                        {sub.service_url && /^https?:\/\//i.test(sub.service_url) && (
                          <a
                            href={sub.service_url}
                            target="_blank"
                            rel="noopener noreferrer"
                            aria-label={`Mở trang dịch vụ ${sub.name}`}
                            className="text-muted-foreground hover:text-primary"
                          >
                            <ExternalLink className="h-3 w-3" />
                          </a>
                        )}
                      </div>
                      <p className="text-[11px] text-muted-foreground mt-0.5 flex items-center gap-1.5 flex-wrap">
                        <span>Chu kỳ: {getCycleLabel(sub.billing_cycle)}</span>
                        {sub.auto_record && (
                          <Badge
                            variant="secondary"
                            className="text-[10px] px-1.5 py-0 h-4 bg-primary/10 text-primary"
                          >
                            Tự trừ ví
                          </Badge>
                        )}
                        {sub.status !== "active" && (
                          <Badge
                            variant="outline"
                            className="text-[10px] px-1.5 py-0 h-4 border-muted-foreground/30 text-muted-foreground"
                          >
                            {sub.status === "paused" ? "Tạm dừng" : "Đã hủy"}
                          </Badge>
                        )}
                      </p>
                    </div>

                    <div className="flex items-center gap-0.5">
                      {sub.status !== "cancelled" && (
                        <Button
                          variant="ghost"
                          size="icon"
                          onClick={() => handleToggleSubStatus(sub)}
                          className="h-7 w-7 text-muted-foreground hover:text-amber-500"
                          title={sub.status === "active" ? "Tạm dừng gói" : "Kích hoạt lại gói"}
                          aria-label={sub.status === "active" ? `Tạm dừng ${sub.name}` : `Kích hoạt lại ${sub.name}`}
                        >
                          {sub.status === "active" ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
                        </Button>
                      )}
                      <Button
                        variant="ghost"
                        size="icon"
                        onClick={() => openEditSub(sub)}
                        className="h-7 w-7 text-muted-foreground hover:text-primary"
                        title="Sửa gói đăng ký"
                        aria-label={`Sửa gói ${sub.name}`}
                      >
                        <Pencil className="h-3.5 w-3.5" />
                      </Button>
                      <Button
                        variant="ghost"
                        size="icon"
                        onClick={() => handleDelete(sub.id, sub.name)}
                        className="h-7 w-7 text-muted-foreground hover:text-rose-500"
                        title="Xóa gói"
                        aria-label={`Xóa gói đăng ký ${sub.name}`}
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </Button>
                    </div>
                  </div>

                  <div className="space-y-1">
                    <div className="text-lg font-bold text-foreground">
                      {formatCurrency(Number(sub.amount), sub.currency)}
                      <span className="text-xs font-normal text-muted-foreground ml-1">
                        / {getCycleShortUnit(sub.billing_cycle)}
                      </span>
                    </div>

                    <div className="flex items-center justify-between text-xs pt-1 border-t text-muted-foreground">
                      <span>Hạn tiếp theo:</span>
                      <span
                        className={cn(
                          "font-medium",
                          isOverdue
                            ? "text-rose-600 font-bold"
                            : isUrgent
                              ? "text-amber-600 font-bold"
                              : "text-foreground"
                        )}
                      >
                        {validNext ? format(nextDate, "dd/MM/yyyy", { locale: vi }) : sub.next_billing_date}
                      </span>
                    </div>
                  </div>

                  <div className="flex items-center justify-between pt-1">
                    {sub.wallet ? (
                      <span className="text-[11px] text-muted-foreground truncate">
                        Ví: {sub.wallet.name}
                      </span>
                    ) : (
                      <span className="text-[11px] text-muted-foreground italic">
                        Chưa gán ví cố định
                      </span>
                    )}

                    <Button
                      size="sm"
                      variant="outline"
                      disabled={sub.status !== "active"}
                      onClick={() => openQuickPay(sub)}
                      className="h-7 text-xs px-2.5 gap-1.5 text-primary border-primary/30 hover:bg-primary/10 disabled:opacity-50"
                    >
                      <RotateCw className="h-3 w-3" />
                      <span>{sub.status === "active" ? "Thanh toán" : "Không hoạt động"}</span>
                    </Button>
                  </div>
                </div>
              );
            })}
          </div>
        ) : (
          <div className="rounded-xl border border-dashed p-8 text-center text-muted-foreground">
            Chưa có gói đăng ký nào. Bấm &quot;Thêm Gói Đăng Ký Mới&quot; để quản lý chi phí định kỳ.
          </div>
        )}
      </div>

      {/* CREATE / EDIT SUBSCRIPTION MODAL */}
      <Dialog
        open={isCreateOpen}
        onOpenChange={(open) => {
          setIsCreateOpen(open);
          if (!open) resetCreateForm();
        }}
      >
        <DialogContent className="sm:max-w-md max-h-[90vh] overflow-y-auto">
          <form onSubmit={handleCreate} className="space-y-4">
            <DialogHeader>
              <DialogTitle className="flex items-center gap-2">
                <CalendarClock className="h-5 w-5 text-primary" />
                <span>{editingSub ? "Chỉnh Sửa Gói Đăng Ký" : "Thêm Dịch Vụ / Hóa Đơn Định Kỳ Mới"}</span>
              </DialogTitle>
              <DialogDescription>
                Theo dõi chi phí dịch vụ phần mềm, tiền nhà, điện nước định kỳ.
              </DialogDescription>
            </DialogHeader>

            <div className="space-y-3 text-sm">
              <div className="space-y-1">
                <Label className="text-xs">Tên dịch vụ *</Label>
                <Input
                  placeholder="Ví dụ: ChatGPT Plus, Netflix 4K, Tiền thuê nhà..."
                  value={createForm.name}
                  onChange={(e) => setCreateForm({ ...createForm, name: e.target.value })}
                  required
                />
              </div>

              <div className="grid grid-cols-3 gap-3">
                <div className="col-span-2 space-y-1">
                  <Label className="text-xs">Chi phí định kỳ *</Label>
                  <Input
                    type="number"
                    step="any"
                    min="0.01"
                    placeholder="0"
                    value={amountInput}
                    onChange={(e) => setAmountInput(e.target.value)}
                    required
                  />
                </div>

                <div className="space-y-1">
                  <Label className="text-xs">Tiền tệ</Label>
                  <Select
                    value={createForm.currency}
                    onValueChange={(val) => setCreateForm({ ...createForm, currency: val as CurrencyCode })}
                  >
                    <SelectTrigger>
                      <SelectValue placeholder="Tiền tệ" />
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
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1">
                  <Label className="text-xs">Chu kỳ thanh toán</Label>
                  <Select
                    value={createForm.billing_cycle}
                    onValueChange={(val) => setCreateForm({ ...createForm, billing_cycle: val as BillingCycle })}
                  >
                    <SelectTrigger>
                      <SelectValue placeholder="Chu kỳ" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="weekly">Hàng tuần</SelectItem>
                      <SelectItem value="monthly">Hàng tháng</SelectItem>
                      <SelectItem value="quarterly">Hàng quý</SelectItem>
                      <SelectItem value="yearly">Hàng năm</SelectItem>
                    </SelectContent>
                  </Select>
                </div>

                <div className="space-y-1">
                  <Label className="text-xs">Kỳ thanh toán tới *</Label>
                  <Input
                    type="date"
                    value={createForm.next_billing_date}
                    onChange={(e) => setCreateForm({ ...createForm, next_billing_date: e.target.value })}
                    required
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1">
                  <Label className="text-xs">Ví thanh toán mặc định</Label>
                  <Select
                    value={createForm.wallet_id || "none"}
                    onValueChange={(val) => setCreateForm({ ...createForm, wallet_id: val === "none" ? null : val })}
                  >
                    <SelectTrigger>
                      <SelectValue placeholder="Chọn ví thanh toán" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="none">Không chỉ định ví</SelectItem>
                      {wallets.map((w) => (
                        <SelectItem key={w.id} value={w.id}>
                          {w.name} ({formatCurrency(Number(w.balance), w.currency)})
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>

                <div className="space-y-1">
                  <Label className="text-xs">Danh mục chi tiêu</Label>
                  <Select
                    value={createForm.category_id || "none"}
                    onValueChange={(val) => setCreateForm({ ...createForm, category_id: val === "none" ? null : val })}
                  >
                    <SelectTrigger>
                      <SelectValue placeholder="Chọn danh mục" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="none">Chưa phân loại</SelectItem>
                      {categories
                        .filter((c) => c.type === "expense")
                        .map((c) => (
                          <SelectItem key={c.id} value={c.id}>
                            {c.name}
                          </SelectItem>
                        ))}
                    </SelectContent>
                  </Select>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1">
                  <Label className="text-xs">Trạng thái</Label>
                  <Select
                    value={createForm.status}
                    onValueChange={(val) => setCreateForm({ ...createForm, status: val as SubscriptionStatus })}
                  >
                    <SelectTrigger>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="active">Đang hoạt động</SelectItem>
                      <SelectItem value="paused">Tạm dừng</SelectItem>
                      <SelectItem value="cancelled">Đã hủy</SelectItem>
                    </SelectContent>
                  </Select>
                </div>

                <div className="space-y-1">
                  <Label className="text-xs">Đường dẫn dịch vụ (URL)</Label>
                  <Input
                    placeholder="https://..."
                    value={createForm.service_url || ""}
                    onChange={(e) => setCreateForm({ ...createForm, service_url: e.target.value })}
                  />
                </div>
              </div>

              <div className="flex items-center justify-between rounded-lg border bg-muted/30 px-3 py-2">
                <div className="space-y-0.5 pr-2">
                  <Label htmlFor="sub_auto_record" className="text-xs font-medium cursor-pointer">
                    Tự động ghi chi tiêu khi đến hạn
                  </Label>
                  <p className="text-[11px] text-muted-foreground">
                    Cron mỗi ngày tự trừ ví mặc định (nếu đã chọn ví) và dời kỳ tiếp theo
                  </p>
                </div>
                <Switch
                  id="sub_auto_record"
                  checked={Boolean(createForm.auto_record)}
                  onCheckedChange={(checked) => setCreateForm({ ...createForm, auto_record: checked })}
                />
              </div>
            </div>

            <DialogFooter className="pt-2">
              <Button type="button" variant="outline" size="sm" onClick={() => setIsCreateOpen(false)}>
                Hủy
              </Button>
              <Button type="submit" disabled={isCreating} size="sm" className="bg-primary text-primary-foreground">
                {isCreating ? "Đang lưu..." : editingSub ? "Lưu thay đổi" : "Tạo gói đăng ký"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* QUICK PAY CONFIRMATION MODAL */}
      <Dialog
        open={quickPayState.isOpen}
        onOpenChange={(open) => setQuickPayState((prev) => ({ ...prev, isOpen: open }))}
      >
        <DialogContent className="sm:max-w-md">
          <form onSubmit={handleConfirmPay} className="space-y-4">
            <DialogHeader>
              <DialogTitle className="flex items-center gap-2">
                <CreditCard className="h-5 w-5 text-emerald-500" />
                <span>Ghi Nhận Thanh Toán Định Kỳ</span>
              </DialogTitle>
              <DialogDescription>
                Tự động trừ số dư ví và gia hạn ngày thanh toán tiếp theo.
              </DialogDescription>
            </DialogHeader>

            <div className="space-y-3 text-sm">
              <div className="p-3.5 rounded-lg border bg-muted/40 space-y-1 text-xs">
                <div className="flex items-center justify-between">
                  <span className="text-muted-foreground">Dịch vụ:</span>
                  <span className="font-bold text-foreground">
                    {quickPayState.sub?.name}
                  </span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-muted-foreground">Chu kỳ:</span>
                  <span className="font-medium text-foreground">
                    {quickPayState.sub && getCycleLabel(quickPayState.sub.billing_cycle)}
                  </span>
                </div>
                <div className="flex items-center justify-between pt-1 border-t">
                  <span className="text-muted-foreground">Số tiền trừ:</span>
                  <span className="font-extrabold text-rose-600 text-sm">
                    {quickPayState.sub &&
                      formatCurrency(
                        Number(quickPayState.sub.amount),
                        quickPayState.sub.currency
                      )}
                  </span>
                </div>
              </div>

              <div className="space-y-1">
                <Label className="text-xs font-semibold">Ví trừ tiền *</Label>
                <Select
                  value={quickPayState.walletId}
                  onValueChange={(val) => setQuickPayState((prev) => ({ ...prev, walletId: val }))}
                >
                  <SelectTrigger>
                    <SelectValue placeholder="Chọn ví thanh toán" />
                  </SelectTrigger>
                  <SelectContent>
                    {wallets.map((w) => (
                      <SelectItem key={w.id} value={w.id}>
                        {w.name} ({formatCurrency(Number(w.balance), w.currency)})
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>

            <DialogFooter className="pt-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setQuickPayState((prev) => ({ ...prev, isOpen: false }))}
              >
                Hủy
              </Button>
              <Button
                type="submit"
                disabled={Boolean(payingSubId)}
                size="sm"
                className="bg-emerald-600 hover:bg-emerald-700 text-white gap-1.5"
              >
                <CheckCircle2 className="h-4 w-4" />
                <span>Xác Nhận Đã Trả</span>
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
