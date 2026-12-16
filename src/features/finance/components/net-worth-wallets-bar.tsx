"use client";

import React, { useState, useEffect } from "react";
import {
  Wallet,
  CurrencyCode,
  WalletType,
  TransactionWithDetails,
} from "@/types/database.types";
import {
  BASELINE_RATES_TO_VND,
  formatCurrency,
  convertCurrencyWithRates,
  SUPPORTED_CURRENCIES,
} from "@/lib/currency/exchange-rate";
import {
  createWalletAction,
  updateWalletAction,
  archiveWalletAction,
  transferBetweenWalletsAction,
} from "../actions";
import { isLocalDemoMode } from "@/lib/demo-mode";
import {
  appendStoredItem,
  updateStoredItem,
  deleteStoredItem,
  peekStoredItem,
  DEMO_STORAGE_KEYS,
} from "@/lib/offline/local-persistence";
import { CreateWalletFormData, TransferWalletFormData } from "../schemas";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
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
  Wallet as WalletIcon,
  Plus,
  Pencil,
  Trash2,
  ArrowRightLeft,
  Building2,
  CreditCard,
  Banknote,
  Smartphone,
  TrendingUp,
  Coins,
  Check,
  Sparkles,
} from "lucide-react";
import { toast } from "sonner";
import { cn } from "@/lib/utils";

interface NetWorthWalletsBarProps {
  wallets: (Wallet & { balanceInVnd?: number })[];
  totalNetWorthVnd: number;
  currencyDistribution: Record<CurrencyCode, { native: number; inVnd: number }>;
  transactions?: Pick<TransactionWithDetails, "wallet_id" | "to_wallet_id">[];
  exchangeRates?: Record<CurrencyCode, number>;
  onRefresh: () => void;
}

export function NetWorthWalletsBar({
  wallets,
  totalNetWorthVnd,
  currencyDistribution,
  transactions = [],
  exchangeRates = BASELINE_RATES_TO_VND,
  onRefresh,
}: NetWorthWalletsBarProps) {
  const [isCreateOpen, setIsCreateOpen] = useState(false);
  const [editingWallet, setEditingWallet] = useState<Wallet | null>(null);
  const [isTransferOpen, setIsTransferOpen] = useState(false);

  // Create / Edit Wallet Form state
  const [createForm, setCreateForm] = useState<CreateWalletFormData>({
    name: "",
    type: "bank",
    currency: "VND",
    balance: 0,
    credit_limit: null,
    color: "#3b82f6",
    icon: "building-2",
    is_default: false,
  });
  const [balanceInput, setBalanceInput] = useState<string>("0");
  const [creditLimitInput, setCreditLimitInput] = useState<string>("");

  const editingWalletHasTransactions = React.useMemo(() => {
    if (!editingWallet) return false;
    const sourceList =
      transactions.length > 0
        ? transactions
        : isLocalDemoMode()
          ? peekStoredItem<TransactionWithDetails[]>(DEMO_STORAGE_KEYS.FINANCE_TRANSACTIONS, [])
          : [];
    return sourceList.some(
      (tx) => tx.wallet_id === editingWallet.id || tx.to_wallet_id === editingWallet.id
    );
  }, [editingWallet, transactions]);

  const openCreateWalletModal = () => {
    setEditingWallet(null);
    setCreateForm({
      name: "",
      type: "bank",
      currency: "VND",
      balance: 0,
      credit_limit: null,
      color: "#3b82f6",
      icon: "building-2",
      is_default: false,
    });
    setBalanceInput("0");
    setCreditLimitInput("");
    setIsCreateOpen(true);
  };

  const openEditWalletModal = (wallet: Wallet) => {
    setEditingWallet(wallet);
    setCreateForm({
      name: wallet.name,
      type: wallet.type,
      currency: wallet.currency,
      balance: Number(wallet.balance) || 0,
      credit_limit: wallet.credit_limit ? Number(wallet.credit_limit) : null,
      color: wallet.color || "#3b82f6",
      icon: wallet.icon || "building-2",
      is_default: wallet.is_default,
    });
    setBalanceInput(wallet.balance !== undefined && wallet.balance !== null ? String(wallet.balance) : "0");
    setCreditLimitInput(
      wallet.credit_limit !== undefined && wallet.credit_limit !== null
        ? String(wallet.credit_limit)
        : ""
    );
    setIsCreateOpen(true);
  };

  const handleDeleteWallet = async (wallet: Wallet) => {
    if (!confirm(`Bạn có chắc chắn muốn xóa ví "${wallet.name}"?`)) return;

    if (isLocalDemoMode()) {
      const demoTxs =
        transactions.length > 0
          ? transactions
          : peekStoredItem<TransactionWithDetails[]>(DEMO_STORAGE_KEYS.FINANCE_TRANSACTIONS, []);
      const hasTxRefs = demoTxs.some(
        (tx) => tx.wallet_id === wallet.id || tx.to_wallet_id === wallet.id
      );

      if (hasTxRefs) {
        updateStoredItem<Wallet>(DEMO_STORAGE_KEYS.FINANCE_WALLETS, wallet.id, {
          is_archived: true,
          is_default: false,
          updated_at: new Date().toISOString(),
        });
        toast.success(`Đã lưu trữ ví "${wallet.name}" để giữ toàn vẹn lịch sử giao dịch.`);
      } else {
        deleteStoredItem(DEMO_STORAGE_KEYS.FINANCE_WALLETS, wallet.id);
        toast.success(`Đã xóa ví "${wallet.name}" thành công!`);
      }
      onRefresh();
      return;
    }

    try {
      const res = await archiveWalletAction(wallet.id);
      if (res.success) {
        toast.success(`Đã xóa ví "${wallet.name}" thành công!`);
        onRefresh();
      } else {
        toast.error(res.error || "Không thể xóa ví.");
      }
    } catch {
      toast.error("Lỗi khi xóa ví.");
    }
  };

  // Transfer Form state
  const [isSubmittingWallet, setIsSubmittingWallet] = useState(false);
  const [isSubmittingTransfer, setIsSubmittingTransfer] = useState(false);
  const [transferForm, setTransferForm] = useState<TransferWalletFormData>({
    from_wallet_id: wallets[0]?.id || "",
    to_wallet_id: wallets[1]?.id || "",
    amount: 0,
    note: "Chuyển tiền nội bộ",
  });
  const [transferAmountInput, setTransferAmountInput] = useState<string>("");

  // Keep transfer wallet selectors valid when wallets load or modal opens
  useEffect(() => {
    if (wallets.length < 2) return;
    setTransferForm((prev) => {
      const fromValid = wallets.some((w) => w.id === prev.from_wallet_id);
      const fromId = fromValid ? prev.from_wallet_id : wallets[0].id;
      const toValid =
        wallets.some((w) => w.id === prev.to_wallet_id) && prev.to_wallet_id !== fromId;
      const toId = toValid
        ? prev.to_wallet_id
        : wallets.find((w) => w.id !== fromId)?.id || "";
      if (fromId === prev.from_wallet_id && toId === prev.to_wallet_id) return prev;
      return { ...prev, from_wallet_id: fromId, to_wallet_id: toId };
    });
  }, [wallets, isTransferOpen]);

  const getWalletIcon = (type: WalletType) => {
    switch (type) {
      case "bank":
        return <Building2 className="h-4 w-4" />;
      case "credit":
        return <CreditCard className="h-4 w-4" />;
      case "cash":
        return <Banknote className="h-4 w-4" />;
      case "e_wallet":
        return <Smartphone className="h-4 w-4" />;
      case "investment":
        return <TrendingUp className="h-4 w-4" />;
      case "crypto":
        return <Coins className="h-4 w-4" />;
      default:
        return <WalletIcon className="h-4 w-4" />;
    }
  };

  const getWalletTypeLabel = (type: WalletType) => {
    switch (type) {
      case "bank":
        return "Tài khoản Ngân hàng";
      case "credit":
        return "Thẻ Tín dụng";
      case "cash":
        return "Tiền mặt";
      case "e_wallet":
        return "Ví điện tử";
      case "investment":
        return "Đầu tư / Chứng khoán";
      case "crypto":
        return "Tiền mã hóa (Crypto)";
      default:
        return "Ví tiền";
    }
  };

  const handleCreateWallet = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSubmittingWallet) return;
    if (!createForm.name.trim()) {
      toast.error("Vui lòng nhập tên ví.");
      return;
    }

    const parsedBalance = balanceInput.trim() === "" ? 0 : Number(balanceInput);
    if (!Number.isFinite(parsedBalance)) {
      toast.error("Số dư không hợp lệ.");
      return;
    }

    const parsedCreditLimit =
      createForm.type === "credit" && creditLimitInput.trim() !== ""
        ? Number(creditLimitInput)
        : null;
    if (parsedCreditLimit !== null && (!Number.isFinite(parsedCreditLimit) || parsedCreditLimit < 0)) {
      toast.error("Hạn mức tín dụng không hợp lệ.");
      return;
    }

    const payload: CreateWalletFormData = {
      ...createForm,
      name: createForm.name.trim(),
      balance: parsedBalance,
      credit_limit: parsedCreditLimit,
    };

    if (editingWallet && payload.currency !== editingWallet.currency && editingWalletHasTransactions) {
      toast.error(
        "Không thể đổi loại tiền tệ của ví đã có giao dịch phát sinh để tránh sai lệch số dư."
      );
      return;
    }

    if (isLocalDemoMode()) {
      if (payload.is_default) {
        const allDemoWallets = peekStoredItem<Wallet[]>(DEMO_STORAGE_KEYS.FINANCE_WALLETS, []);
        for (const w of allDemoWallets) {
          if (w.is_default && (!editingWallet || w.id !== editingWallet.id)) {
            updateStoredItem<Wallet>(DEMO_STORAGE_KEYS.FINANCE_WALLETS, w.id, {
              is_default: false,
            });
          }
        }
      }

      if (editingWallet) {
        updateStoredItem<Wallet>(DEMO_STORAGE_KEYS.FINANCE_WALLETS, editingWallet.id, {
          name: payload.name,
          type: payload.type,
          currency: payload.currency,
          balance: parsedBalance,
          credit_limit: parsedCreditLimit,
          color: payload.color,
          icon: payload.icon,
          is_default: payload.is_default,
          updated_at: new Date().toISOString(),
        });
        toast.success(`Đã cập nhật ví "${payload.name}" thành công!`);
        setIsCreateOpen(false);
        setEditingWallet(null);
        onRefresh();
        return;
      }

      const newWallet: Wallet = {
        id: `w-${Date.now()}`,
        user_id: "demo-user",
        name: payload.name,
        type: payload.type,
        currency: payload.currency,
        balance: parsedBalance,
        credit_limit: parsedCreditLimit,
        color: payload.color,
        icon: payload.icon,
        is_default: payload.is_default,
        is_archived: false,
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      };
      appendStoredItem(DEMO_STORAGE_KEYS.FINANCE_WALLETS, newWallet, false);
      toast.success(`Đã tạo ví "${payload.name}" thành công!`);
      setIsCreateOpen(false);
      setEditingWallet(null);
      setCreateForm({
        name: "",
        type: "bank",
        currency: "VND",
        balance: 0,
        credit_limit: null,
        color: "#3b82f6",
        icon: "building-2",
        is_default: false,
      });
      setBalanceInput("0");
      setCreditLimitInput("");
      onRefresh();
      return;
    }

    try {
      setIsSubmittingWallet(true);
      if (editingWallet) {
        const res = await updateWalletAction(editingWallet.id, {
          name: payload.name,
          type: payload.type,
          currency: payload.currency,
          balance: parsedBalance,
          credit_limit: parsedCreditLimit,
          color: payload.color,
          icon: payload.icon,
          is_default: payload.is_default,
        });
        if (res.success) {
          toast.success(`Đã cập nhật ví "${payload.name}" thành công!`);
          setIsCreateOpen(false);
          setEditingWallet(null);
          onRefresh();
        } else {
          toast.error(res.error || "Không thể cập nhật ví.");
        }
        return;
      }

      const res = await createWalletAction(payload);
      if (res.success) {
        toast.success(`Đã tạo ví "${payload.name}" thành công!`);
        setIsCreateOpen(false);
        setEditingWallet(null);
        setCreateForm({
          name: "",
          type: "bank",
          currency: "VND",
          balance: 0,
          credit_limit: null,
          color: "#3b82f6",
          icon: "building-2",
          is_default: false,
        });
        setBalanceInput("0");
        setCreditLimitInput("");
        onRefresh();
      } else {
        toast.error(res.error || "Không thể tạo ví.");
      }
    } catch {
      toast.error("Lỗi khi lưu thông tin ví.");
    } finally {
      setIsSubmittingWallet(false);
    }
  };

  const handleTransfer = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSubmittingTransfer) return;
    if (!transferForm.from_wallet_id || !transferForm.to_wallet_id) {
      toast.error("Vui lòng chọn ví nguồn và ví đích.");
      return;
    }
    if (transferForm.from_wallet_id === transferForm.to_wallet_id) {
      toast.error("Ví nguồn và ví đích không được trùng nhau.");
      return;
    }
    const amountVal = Number(transferAmountInput);
    if (!Number.isFinite(amountVal) || amountVal <= 0) {
      toast.error("Số tiền chuyển phải lớn hơn 0.");
      return;
    }

    try {
      setIsSubmittingTransfer(true);

      if (isLocalDemoMode()) {
        const fromW = wallets.find((w) => w.id === transferForm.from_wallet_id);
        const toW = wallets.find((w) => w.id === transferForm.to_wallet_id);
        if (!fromW || !toW) {
          toast.error("Không tìm thấy ví nguồn hoặc ví đích.");
          return;
        }
        const vndConv = convertCurrencyWithRates(amountVal, fromW.currency, "VND", exchangeRates);
        const destConv =
          fromW.currency === toW.currency
            ? { convertedAmount: amountVal }
            : convertCurrencyWithRates(amountVal, fromW.currency, toW.currency, exchangeRates);

        updateStoredItem<Wallet>(DEMO_STORAGE_KEYS.FINANCE_WALLETS, fromW.id, {
          balance: Number(fromW.balance) - amountVal,
        });
        updateStoredItem<Wallet>(DEMO_STORAGE_KEYS.FINANCE_WALLETS, toW.id, {
          balance: Number(toW.balance) + destConv.convertedAmount,
        });

        const nowIso = new Date().toISOString();
        const transferTx: TransactionWithDetails = {
          id: `tx-xfer-${Date.now()}`,
          user_id: "demo-user",
          wallet_id: fromW.id,
          to_wallet_id: toW.id,
          category_id: null,
          project_id: null,
          type: "transfer",
          amount: amountVal,
          currency: fromW.currency,
          exchange_rate_to_vnd: vndConv.rate,
          amount_in_vnd: vndConv.convertedAmount,
          merchant_or_payee: `${fromW.name} → ${toW.name}`,
          note:
            fromW.currency !== toW.currency
              ? `${transferForm.note || "Chuyển tiền nội bộ"} (Nhận: ${formatCurrency(destConv.convertedAmount, toW.currency)})`
              : transferForm.note || "Chuyển tiền nội bộ",
          transaction_date: nowIso,
          receipt_url: null,
          drive_file_id: null,
          receipt_file_name: null,
          ocr_extracted_data: null,
          created_at: nowIso,
          updated_at: nowIso,
          wallet: fromW,
          to_wallet: toW,
        };
        appendStoredItem(DEMO_STORAGE_KEYS.FINANCE_TRANSACTIONS, transferTx, true);

        toast.success("Chuyển tiền giữa các ví thành công!");
        setIsTransferOpen(false);
        setTransferForm({
          from_wallet_id: wallets[0]?.id || "",
          to_wallet_id: wallets[1]?.id || "",
          amount: 0,
          note: "Chuyển tiền nội bộ",
        });
        setTransferAmountInput("");
        onRefresh();
        return;
      }

      const res = await transferBetweenWalletsAction({
        ...transferForm,
        amount: amountVal,
      });
      if (res.success) {
        toast.success("Chuyển tiền giữa các ví thành công!");
        setIsTransferOpen(false);
        setTransferForm({
          from_wallet_id: wallets[0]?.id || "",
          to_wallet_id: wallets[1]?.id || "",
          amount: 0,
          note: "Chuyển tiền nội bộ",
        });
        setTransferAmountInput("");
        onRefresh();
      } else {
        toast.error(res.error || "Lỗi chuyển tiền.");
      }
    } catch {
      toast.error("Không thể hoàn tất giao dịch chuyển tiền.");
    } finally {
      setIsSubmittingTransfer(false);
    }
  };

  // Foreign currency summary list
  const foreignCurrencies = Object.entries(currencyDistribution).filter(
    ([code, val]) => code !== "VND" && val.native !== 0
  );

  return (
    <div className="space-y-4">
      {/* Top Net Worth Card */}
      <div className="rounded-2xl border bg-gradient-to-br from-card via-card to-muted/20 p-5 sm:p-6 shadow-sm">
        <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
                Tổng Tài Sản Ròng (Net Worth)
              </span>
              <Badge variant="outline" className="text-[10px] py-0 whitespace-nowrap shrink-0 border-emerald-500/30 text-emerald-600 bg-emerald-500/10">
                Tỷ giá thời gian thực
              </Badge>
            </div>
            <div className="text-3xl sm:text-4xl font-extrabold tracking-tight text-foreground">
              {formatCurrency(totalNetWorthVnd, "VND")}
            </div>
            {foreignCurrencies.length > 0 && (
              <div className="flex flex-wrap items-center gap-2 pt-1 text-xs text-muted-foreground">
                <span>Bao gồm ngoại tệ:</span>
                {foreignCurrencies.map(([code, val]) => (
                  <span key={code} className="inline-flex items-center gap-1 font-medium text-foreground bg-muted px-2 py-0.5 rounded-md">
                    {formatCurrency(val.native, code as CurrencyCode)} ~ {formatCurrency(val.inVnd, "VND")}
                  </span>
                ))}
              </div>
            )}
          </div>

          <div className="flex items-center gap-2 self-stretch sm:self-auto">
            <Button
              variant="outline"
              size="sm"
              onClick={() => setIsTransferOpen(true)}
              disabled={wallets.length < 2}
              className="gap-1.5 text-xs h-9"
            >
              <ArrowRightLeft className="h-3.5 w-3.5" />
              <span>Chuyển ví</span>
            </Button>
            <Button
              variant="default"
              size="sm"
              onClick={openCreateWalletModal}
              className="gap-1.5 text-xs h-9 bg-primary text-primary-foreground"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>Thêm ví mới</span>
            </Button>
          </div>
        </div>
      </div>

      {/* Wallets Grid (2 cols on compact desktop lg to prevent title/badge crush alongside sidebar, 4 cols at xl) */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3 sm:gap-4">
        {wallets.map((wallet) => {
          const inVnd = wallet.balanceInVnd ?? Number(wallet.balance);
          const isNegative = Number(wallet.balance) < 0;

          return (
            <div
              key={wallet.id}
              className="group relative rounded-xl border bg-card/60 p-4 transition-all hover:shadow-md hover:border-primary/40 space-y-2.5"
            >
              {/* Header row */}
              <div className="flex items-start justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <div
                    className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-white shadow-xs"
                    style={{ backgroundColor: wallet.color }}
                  >
                    {getWalletIcon(wallet.type)}
                  </div>
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5">
                      <h4 className="text-sm font-semibold text-foreground truncate">
                        {wallet.name}
                      </h4>
                      {wallet.is_default && (
                        <Badge variant="secondary" className="text-[10px] px-1.5 py-0 h-4 shrink-0">
                          Mặc định
                        </Badge>
                      )}
                    </div>
                    <p className="text-[11px] text-muted-foreground truncate">
                      {getWalletTypeLabel(wallet.type)}
                    </p>
                  </div>
                </div>

                {/* Edit & Delete Wallet Actions */}
                <div className="flex items-center gap-0.5 shrink-0">
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    onClick={() => openEditWalletModal(wallet)}
                    className="h-7 w-7 text-muted-foreground hover:text-primary"
                    title="Sửa tên / Điều chỉnh số dư ví"
                    aria-label={`Chỉnh sửa ví ${wallet.name}`}
                  >
                    <Pencil className="h-3.5 w-3.5" />
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    onClick={() => handleDeleteWallet(wallet)}
                    className="h-7 w-7 text-muted-foreground hover:text-rose-500"
                    title="Xóa ví"
                    aria-label={`Xóa ví ${wallet.name}`}
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </Button>
                </div>
              </div>

              {/* Balance */}
              <div className="space-y-0.5 pt-1">
                <div className={cn("text-lg font-bold tracking-tight", isNegative && "text-rose-500")}>
                  {formatCurrency(Number(wallet.balance), wallet.currency)}
                </div>
                {wallet.currency !== "VND" && (
                  <p className="text-xs text-muted-foreground">
                    ≈ {formatCurrency(inVnd, "VND")}
                  </p>
                )}
                {wallet.type === "credit" && wallet.credit_limit && (
                  <p className="text-[11px] text-muted-foreground">
                    Hạn mức: {formatCurrency(Number(wallet.credit_limit), wallet.currency)}
                  </p>
                )}
              </div>
            </div>
          );
        })}
      </div>

      {/* CREATE / EDIT WALLET MODAL */}
      <Dialog
        open={isCreateOpen}
        onOpenChange={(open) => {
          setIsCreateOpen(open);
          if (!open) setEditingWallet(null);
        }}
      >
        <DialogContent className="sm:max-w-md">
          <form onSubmit={handleCreateWallet} className="space-y-4">
            <DialogHeader>
              <DialogTitle className="flex items-center gap-2">
                {editingWallet ? (
                  <Pencil className="h-5 w-5 text-primary" />
                ) : (
                  <WalletIcon className="h-5 w-5 text-primary" />
                )}
                <span>{editingWallet ? "Chỉnh Sửa Ví Tài Chính" : "Thêm Ví Tài Chính Mới"}</span>
              </DialogTitle>
              <DialogDescription>
                {editingWallet
                  ? "Cập nhật tên ví, loại ví hoặc điều chỉnh trực tiếp số dư hiện tại của ví."
                  : "Tạo ví tiền mặt, tài khoản ngân hàng, thẻ tín dụng hoặc ví crypto."}
              </DialogDescription>
            </DialogHeader>

            <div className="space-y-3 text-sm">
              <div className="space-y-1">
                <Label htmlFor="wallet_name" className="text-xs">Tên ví *</Label>
                <Input
                  id="wallet_name"
                  placeholder="Ví dụ: Vietcombank Lương, Tiền mặt..."
                  value={createForm.name}
                  onChange={(e) => setCreateForm({ ...createForm, name: e.target.value })}
                  required
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1">
                  <Label className="text-xs">Loại ví</Label>
                  <Select
                    value={createForm.type}
                    onValueChange={(val) => setCreateForm({ ...createForm, type: val as WalletType })}
                  >
                    <SelectTrigger>
                      <SelectValue placeholder="Chọn loại ví" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="bank">Ngân hàng</SelectItem>
                      <SelectItem value="cash">Tiền mặt</SelectItem>
                      <SelectItem value="credit">Thẻ tín dụng</SelectItem>
                      <SelectItem value="e_wallet">Ví điện tử (MoMo/ZaloPay)</SelectItem>
                      <SelectItem value="investment">Đầu tư / Chứng khoán</SelectItem>
                      <SelectItem value="crypto">Tiền mã hóa (Crypto)</SelectItem>
                    </SelectContent>
                  </Select>
                </div>

                <div className="space-y-1">
                  <Label className="text-xs">Loại tiền tệ</Label>
                  <Select
                    value={createForm.currency}
                    disabled={Boolean(editingWallet && editingWalletHasTransactions)}
                    onValueChange={(val) => setCreateForm({ ...createForm, currency: val as CurrencyCode })}
                  >
                    <SelectTrigger>
                      <SelectValue placeholder="Đơn vị tiền tệ" />
                    </SelectTrigger>
                    <SelectContent>
                      {SUPPORTED_CURRENCIES.map((code) => (
                        <SelectItem key={code} value={code}>
                          {code}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  {editingWallet && editingWalletHasTransactions && (
                    <p className="text-[11px] text-amber-600 dark:text-amber-400 leading-snug">
                      Đã khóa tiền tệ vì ví đã có giao dịch phát sinh.
                    </p>
                  )}
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1">
                  <Label htmlFor="wallet_balance" className="text-xs">
                    {editingWallet ? "Số dư hiện tại" : "Số dư ban đầu"}
                  </Label>
                  <Input
                    id="wallet_balance"
                    type="number"
                    step="any"
                    value={balanceInput}
                    onChange={(e) => setBalanceInput(e.target.value)}
                  />
                </div>

                {createForm.type === "credit" && (
                  <div className="space-y-1">
                    <Label htmlFor="credit_limit" className="text-xs">Hạn mức tín dụng</Label>
                    <Input
                      id="credit_limit"
                      type="number"
                      step="any"
                      placeholder="0"
                      value={creditLimitInput}
                      onChange={(e) => setCreditLimitInput(e.target.value)}
                    />
                  </div>
                )}
              </div>

              <div className="space-y-1">
                <Label className="text-xs">Màu sắc đại diện</Label>
                <div className="flex items-center gap-2 pt-1">
                  {["#3b82f6", "#10b981", "#8b5cf6", "#f59e0b", "#ef4444", "#ec4899", "#06b6d4"].map((c) => (
                    <button
                      type="button"
                      key={c}
                      aria-label={`Chọn màu ${c}`}
                      aria-pressed={createForm.color === c}
                      onClick={() => setCreateForm({ ...createForm, color: c })}
                      className={cn(
                        "h-6 w-6 rounded-full border-2 transition-transform",
                        createForm.color === c ? "scale-110 border-foreground" : "border-transparent"
                      )}
                      style={{ backgroundColor: c }}
                    />
                  ))}
                </div>
              </div>

              <div className="flex items-center justify-between rounded-lg border bg-muted/30 px-3 py-2">
                <div className="space-y-0.5">
                  <Label htmlFor="wallet_is_default" className="text-xs font-medium cursor-pointer">
                    Đặt làm ví mặc định
                  </Label>
                  <p className="text-[11px] text-muted-foreground">
                    Ưu tiên chọn ví này khi ghi chi tiêu nhanh
                  </p>
                </div>
                <Switch
                  id="wallet_is_default"
                  checked={createForm.is_default}
                  onCheckedChange={(checked) => setCreateForm({ ...createForm, is_default: checked })}
                />
              </div>
            </div>

            <DialogFooter className="pt-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => {
                  setIsCreateOpen(false);
                  setEditingWallet(null);
                }}
              >
                Hủy
              </Button>
              <Button
                type="submit"
                disabled={isSubmittingWallet}
                size="sm"
                className="bg-primary text-primary-foreground"
              >
                {isSubmittingWallet
                  ? "Đang lưu..."
                  : editingWallet
                    ? "Lưu thay đổi"
                    : "Tạo ví"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* TRANSFER MODAL */}
      <Dialog
        open={isTransferOpen}
        onOpenChange={(open) => {
          setIsTransferOpen(open);
          if (!open) setTransferAmountInput("");
        }}
      >
        <DialogContent className="sm:max-w-md">
          <form onSubmit={handleTransfer} className="space-y-4">
            <DialogHeader>
              <DialogTitle className="flex items-center gap-2">
                <ArrowRightLeft className="h-5 w-5 text-primary" />
                <span>Chuyển Tiền Giữa Các Ví</span>
              </DialogTitle>
              <DialogDescription>
                Tự động điều chỉnh số dư giữa ví nguồn và ví đích theo tỷ giá quy đổi.
              </DialogDescription>
            </DialogHeader>

            <div className="space-y-3 text-sm">
              <div className="space-y-1">
                <Label className="text-xs">Từ ví nguồn *</Label>
                <Select
                  value={transferForm.from_wallet_id}
                  onValueChange={(val) => {
                    const nextTo =
                      val === transferForm.to_wallet_id
                        ? wallets.find((w) => w.id !== val)?.id || ""
                        : transferForm.to_wallet_id;
                    setTransferForm({
                      ...transferForm,
                      from_wallet_id: val,
                      to_wallet_id: nextTo,
                    });
                  }}
                >
                  <SelectTrigger>
                    <SelectValue placeholder="Chọn ví nguồn" />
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

              <div className="space-y-1">
                <Label className="text-xs">Đến ví đích *</Label>
                <Select
                  value={transferForm.to_wallet_id}
                  onValueChange={(val) => setTransferForm({ ...transferForm, to_wallet_id: val })}
                >
                  <SelectTrigger>
                    <SelectValue placeholder="Chọn ví đích" />
                  </SelectTrigger>
                  <SelectContent>
                    {wallets
                      .filter((w) => w.id !== transferForm.from_wallet_id)
                      .map((w) => (
                        <SelectItem key={w.id} value={w.id}>
                          {w.name} ({formatCurrency(Number(w.balance), w.currency)})
                        </SelectItem>
                      ))}
                  </SelectContent>
                </Select>
              </div>

              <div className="space-y-1">
                <Label htmlFor="transfer_amount" className="text-xs">Số tiền chuyển *</Label>
                <Input
                  id="transfer_amount"
                  type="number"
                  step="any"
                  min="0.01"
                  placeholder="0"
                  value={transferAmountInput}
                  onChange={(e) => setTransferAmountInput(e.target.value)}
                  required
                />
              </div>

              <div className="space-y-1">
                <Label htmlFor="transfer_note" className="text-xs">Ghi chú chuyển tiền</Label>
                <Input
                  id="transfer_note"
                  placeholder="Ví dụ: Rút tiền ATM về ví tiền mặt..."
                  value={transferForm.note}
                  onChange={(e) => setTransferForm({ ...transferForm, note: e.target.value })}
                />
              </div>
            </div>

            <DialogFooter className="pt-2">
              <Button type="button" variant="outline" size="sm" onClick={() => setIsTransferOpen(false)}>
                Hủy
              </Button>
              <Button
                type="submit"
                disabled={isSubmittingTransfer}
                size="sm"
                className="bg-primary text-primary-foreground"
              >
                {isSubmittingTransfer ? "Đang chuyển..." : "Xác nhận chuyển"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
