"use client";

import React, { useState } from "react";
import {
  ExpenseSplitWithParticipants,
  ExpenseSplitParticipant,
  Wallet,
  Project,
  CurrencyCode,
  SplitMethod,
  DebtSettlementSummary,
  TransactionWithDetails,
} from "@/types/database.types";
import {
  BASELINE_RATES_TO_VND,
  formatCurrency,
  convertCurrencyWithRates,
  SUPPORTED_CURRENCIES,
} from "@/lib/currency/exchange-rate";
import {
  createExpenseSplitAction,
  settleExpenseSplitParticipantAction,
  deleteExpenseSplitAction,
} from "../actions";
import { isLocalDemoMode } from "@/lib/demo-mode";
import {
  appendStoredItem,
  updateStoredItem,
  deleteStoredItem,
  getStoredItem,
  setStoredItem,
  DEMO_STORAGE_KEYS,
} from "@/lib/offline/local-persistence";
import {
  CreateExpenseSplitFormData,
  SettleUpParticipantFormData,
} from "../schemas";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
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
  Users,
  Plus,
  CheckCircle2,
  Trash2,
  Receipt,
  UserCheck,
  CreditCard,
  Clock,
  Sparkles,
  ArrowRight,
  HandCoins,
} from "lucide-react";
import { toast } from "sonner";
import { format, parseISO, isValid } from "date-fns";
import { vi } from "date-fns/locale";
import { cn } from "@/lib/utils";

const DEFAULT_PARTICIPANTS = [
  { name: "Tôi (Người thanh toán)", email: "", amountInput: "", percentInput: "50" },
  { name: "Đồng nghiệp A", email: "", amountInput: "", percentInput: "50" },
];

function getCurrencyMinorFactor(code: CurrencyCode): number {
  return code === "VND" || code === "JPY" ? 1 : 100;
}

function safeFormatSplitDate(dateStr: string): string {
  try {
    const parsed = parseISO(dateStr);
    if (!isValid(parsed)) return dateStr || "—";
    return format(parsed, "dd/MM/yyyy", { locale: vi });
  } catch {
    return dateStr || "—";
  }
}

interface SplitBillManagerProps {
  splits: ExpenseSplitWithParticipants[];
  wallets: Wallet[];
  projects: Project[];
  debtMatrix: {
    totalPendingReceivablesVnd: number;
    debtors: DebtSettlementSummary[];
  };
  exchangeRates?: Record<CurrencyCode, number>;
  onRefresh: () => void;
}

export function SplitBillManager({
  splits,
  wallets,
  projects,
  debtMatrix,
  exchangeRates = BASELINE_RATES_TO_VND,
  onRefresh,
}: SplitBillManagerProps) {
  // Modals state
  const [isCreateOpen, setIsCreateOpen] = useState(false);
  const [settleModalState, setSettleModalState] = useState<{
    isOpen: boolean;
    participant: ExpenseSplitParticipant | null;
    splitTitle: string;
    currency: CurrencyCode;
  }>({
    isOpen: false,
    participant: null,
    splitTitle: "",
    currency: "VND",
  });

  // Create Form State
  const [title, setTitle] = useState("");
  const [totalAmountInput, setTotalAmountInput] = useState<string>("");
  const [currency, setCurrency] = useState<CurrencyCode>("VND");
  const [splitMethod, setSplitMethod] = useState<SplitMethod>("equal");
  const [projectId, setProjectId] = useState<string | null>(null);
  const [payerWalletId, setPayerWalletId] = useState<string>("none");
  const [note, setNote] = useState("");
  const [isCreating, setIsCreating] = useState<boolean>(false);
  const [participants, setParticipants] = useState<
    { name: string; email: string; amountInput: string; percentInput: string }[]
  >(DEFAULT_PARTICIPANTS.map((p) => ({ ...p })));

  // Settle Up Form State (with MANDATORY settlement note)
  const [settleWalletId, setSettleWalletId] = useState<string>(
    wallets[0]?.id || ""
  );
  const [settlementNote, setSettlementNote] = useState<string>("");
  const [isSettling, setIsSettling] = useState<boolean>(false);

  // Recalculate split amounts distributing rounding remainder in currency minor units
  const handleRecalculate = (
    method: SplitMethod,
    total: number,
    currentParts: typeof participants,
    curr: CurrencyCode = currency
  ) => {
    if (currentParts.length === 0) return currentParts;

    if (method === "equal") {
      if (!Number.isFinite(total) || total <= 0) {
        return currentParts.map((p) => ({ ...p, amountInput: "" }));
      }
      const factor = getCurrencyMinorFactor(curr);
      const totalMinor = Math.round(total * factor);
      const baseMinor = Math.floor(totalMinor / currentParts.length);
      const remainder = totalMinor - baseMinor * currentParts.length;
      return currentParts.map((p, idx) => ({
        ...p,
        amountInput: String((baseMinor + (idx < remainder ? 1 : 0)) / factor),
      }));
    }

    if (method === "percentage") {
      const factor = getCurrencyMinorFactor(curr);
      const hasValidPercents = currentParts.every(
        (p) => p.percentInput.trim() !== "" && Number.isFinite(Number(p.percentInput))
      );
      const normalizedParts = hasValidPercents
        ? currentParts
        : currentParts.map((p, idx) => {
            const basePct = Math.floor((10000 / currentParts.length)) / 100;
            const pct =
              idx === 0
                ? Math.round((100 - basePct * (currentParts.length - 1)) * 100) / 100
                : basePct;
            return { ...p, percentInput: String(pct) };
          });

      if (!Number.isFinite(total) || total <= 0) {
        return normalizedParts.map((p) => ({ ...p, amountInput: "" }));
      }

      return normalizedParts.map((p) => {
        const pct = Math.max(0, Number(p.percentInput) || 0);
        const computed = Math.round(((total * pct) / 100) * factor) / factor;
        return { ...p, amountInput: String(computed) };
      });
    }

    return currentParts;
  };

  const getParsedTotal = (raw: string = totalAmountInput): number => {
    const num = Number(raw);
    return Number.isFinite(num) && num > 0 ? num : 0;
  };

  const resetCreateForm = () => {
    setTitle("");
    setTotalAmountInput("");
    setCurrency("VND");
    setSplitMethod("equal");
    setProjectId(null);
    setPayerWalletId("none");
    setNote("");
    setParticipants(DEFAULT_PARTICIPANTS.map((p) => ({ ...p })));
  };

  const handleTotalChange = (rawVal: string) => {
    setTotalAmountInput(rawVal);
    const parsed = getParsedTotal(rawVal);
    setParticipants((prev) => handleRecalculate(splitMethod, parsed, prev, currency));
  };

  const handleCurrencyChange = (val: CurrencyCode) => {
    setCurrency(val);
    setParticipants((prev) => handleRecalculate(splitMethod, getParsedTotal(), prev, val));
  };

  const handleMethodChange = (val: SplitMethod) => {
    setSplitMethod(val);
    setParticipants((prev) => handleRecalculate(val, getParsedTotal(), prev, currency));
  };

  const addParticipant = () => {
    const updated = [
      ...participants,
      { name: `Thành viên ${participants.length + 1}`, email: "", amountInput: "", percentInput: "0" },
    ];
    if (splitMethod === "percentage") {
      const equalPct = Math.floor((10000 / updated.length)) / 100;
      const rebalanced = updated.map((p, idx) => ({
        ...p,
        percentInput: String(
          idx === 0
            ? Math.round((100 - equalPct * (updated.length - 1)) * 100) / 100
            : equalPct
        ),
      }));
      setParticipants(handleRecalculate(splitMethod, getParsedTotal(), rebalanced, currency));
      return;
    }
    setParticipants(handleRecalculate(splitMethod, getParsedTotal(), updated, currency));
  };

  const removeParticipant = (index: number) => {
    if (index === 0 || participants.length <= 1) return;
    const updated = participants.filter((_, i) => i !== index);
    if (splitMethod === "percentage") {
      const equalPct = Math.floor((10000 / updated.length)) / 100;
      const rebalanced = updated.map((p, idx) => ({
        ...p,
        percentInput: String(
          idx === 0
            ? Math.round((100 - equalPct * (updated.length - 1)) * 100) / 100
            : equalPct
        ),
      }));
      setParticipants(handleRecalculate(splitMethod, getParsedTotal(), rebalanced, currency));
      return;
    }
    setParticipants(handleRecalculate(splitMethod, getParsedTotal(), updated, currency));
  };

  // Submit Create Split Bill
  const handleCreateSplit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isCreating) return;
    if (!title.trim()) {
      toast.error("Vui lòng nhập tiêu đề hóa đơn chia tiền.");
      return;
    }
    const parsedTotal = Number(totalAmountInput);
    if (!Number.isFinite(parsedTotal) || parsedTotal <= 0) {
      toast.error("Tổng số tiền phải lớn hơn 0.");
      return;
    }

    if (participants.some((p) => !p.name.trim())) {
      toast.error("Tên thành viên không được để trống.");
      return;
    }

    const parsedParticipants = participants.map((p) => ({
      ...p,
      parsedAmount: p.amountInput.trim() === "" ? 0 : Number(p.amountInput),
    }));

    if (parsedParticipants.some((p) => !Number.isFinite(p.parsedAmount) || p.parsedAmount < 0)) {
      toast.error("Số tiền mỗi thành viên không hợp lệ hoặc âm.");
      return;
    }

    if (splitMethod === "percentage") {
      const sumPct = participants.reduce((acc, p) => acc + (Number(p.percentInput) || 0), 0);
      if (Math.abs(sumPct - 100) > 0.2) {
        toast.error(`Tổng tỷ lệ phần trăm (${sumPct.toFixed(1)}%) phải bằng 100%.`);
        return;
      }
    }

    if (splitMethod === "exact") {
      const sumParts = parsedParticipants.reduce((acc, p) => acc + p.parsedAmount, 0);
      const tolerance = getCurrencyMinorFactor(currency) === 1 ? 1 : 0.02;
      if (Math.abs(sumParts - parsedTotal) > tolerance) {
        toast.error(
          `Tổng phần chia (${formatCurrency(sumParts, currency)}) chưa khớp với tổng hóa đơn (${formatCurrency(parsedTotal, currency)}).`
        );
        return;
      }
    }

    try {
      setIsCreating(true);
      const normalizedProjectId = projectId && projectId !== "none" ? projectId : null;
      const normalizedWalletId = payerWalletId && payerWalletId !== "none" ? payerWalletId : null;
      const linkedProject = normalizedProjectId
        ? projects.find((p) => p.id === normalizedProjectId) || null
        : null;

      const payload: CreateExpenseSplitFormData = {
        title: title.trim(),
        total_amount: parsedTotal,
        currency,
        split_method: splitMethod,
        project_id: normalizedProjectId,
        payer_wallet_id: normalizedWalletId,
        note: note.trim() || undefined,
        split_date: new Date().toISOString(),
        participants: parsedParticipants.map((p, idx) => ({
          participant_name: p.name.trim(),
          participant_email: p.email.trim() || undefined,
          owed_amount: p.parsedAmount,
          is_payer: idx === 0,
        })),
      };

      if (isLocalDemoMode()) {
        const splitId = `split-${Date.now()}`;
        const nowIso = new Date().toISOString();
        let createdTxId: string | null = null;
        if (normalizedWalletId) {
          const payerWallet = wallets.find((w) => w.id === normalizedWalletId);
          if (payerWallet) {
            const walletDelta = convertCurrencyWithRates(
              parsedTotal,
              currency,
              payerWallet.currency,
              exchangeRates
            ).convertedAmount;
            const vndAmount = convertCurrencyWithRates(
              parsedTotal,
              currency,
              "VND",
              exchangeRates
            ).convertedAmount;
            createdTxId = `tx-splitbill-${Date.now()}`;
            const billTx: TransactionWithDetails = {
              id: createdTxId,
              user_id: "demo-user",
              wallet_id: payerWallet.id,
              to_wallet_id: null,
              category_id: null,
              project_id: normalizedProjectId,
              type: "expense",
              amount: parsedTotal,
              currency,
              exchange_rate_to_vnd:
                exchangeRates[currency] || BASELINE_RATES_TO_VND[currency] || 1,
              amount_in_vnd: vndAmount,
              merchant_or_payee: title.trim(),
              note: `Ứng trước hóa đơn chia nhóm: ${title.trim()}`,
              transaction_date: nowIso,
              receipt_url: null,
              drive_file_id: null,
              receipt_file_name: null,
              ocr_extracted_data: null,
              created_at: nowIso,
              updated_at: nowIso,
              wallet: payerWallet,
              project: linkedProject
                ? { id: linkedProject.id, name: linkedProject.name, color: linkedProject.color }
                : null,
            };
            appendStoredItem(DEMO_STORAGE_KEYS.FINANCE_TRANSACTIONS, billTx, true);
            updateStoredItem<Wallet>(DEMO_STORAGE_KEYS.FINANCE_WALLETS, payerWallet.id, {
              balance: Number(payerWallet.balance) - walletDelta,
            });
          }
        }
        const demoParts = parsedParticipants.map((p, idx) => {
          const isPayer = idx === 0;
          const owed = p.parsedAmount;
          return {
            id: `part-${Date.now()}-${idx}`,
            split_id: splitId,
            user_id: isPayer ? "demo-user" : null,
            participant_name: p.name.trim(),
            participant_email: p.email.trim() || null,
            owed_amount: owed,
            paid_amount: isPayer ? owed : 0,
            is_settled: isPayer,
            settled_at: isPayer ? nowIso : null,
            settlement_note: isPayer ? "Người thanh toán hóa đơn" : null,
            settlement_transaction_id: null,
          };
        });
        const newSplit: ExpenseSplitWithParticipants = {
          id: splitId,
          creator_id: "demo-user",
          project_id: normalizedProjectId,
          transaction_id: createdTxId,
          title: title.trim(),
          total_amount: parsedTotal,
          currency,
          split_method: splitMethod,
          note: note.trim() || null,
          split_date: payload.split_date,
          is_fully_settled: demoParts.every((p) => p.is_settled),
          created_at: nowIso,
          participants: demoParts,
          project: linkedProject
            ? { id: linkedProject.id, name: linkedProject.name, color: linkedProject.color }
            : null,
        };
        appendStoredItem(DEMO_STORAGE_KEYS.FINANCE_SPLITS, newSplit, true);
        toast.success(`Đã tạo hóa đơn chia tiền "${title.trim()}" thành công!`);
        setIsCreateOpen(false);
        resetCreateForm();
        onRefresh();
        return;
      }

      const res = await createExpenseSplitAction(payload);
      if (res.success) {
        toast.success(`Đã tạo hóa đơn chia tiền "${title.trim()}" thành công!`);
        setIsCreateOpen(false);
        resetCreateForm();
        onRefresh();
      } else {
        toast.error(res.error || "Không thể tạo hóa đơn chia tiền.");
      }
    } catch {
      toast.error("Lỗi khi tạo hóa đơn chia tiền.");
    } finally {
      setIsCreating(false);
    }
  };

  // Open Settle Up Modal
  const openSettleModal = (
    participant: ExpenseSplitParticipant,
    splitTitle: string,
    curr: CurrencyCode
  ) => {
    if (wallets.length === 0) {
      toast.error("Vui lòng tạo ít nhất một ví tài chính trước khi tất toán.");
      return;
    }
    setSettleModalState({
      isOpen: true,
      participant,
      splitTitle,
      currency: curr,
    });
    setSettlementNote(
      `Chuyển khoản ngày ${format(new Date(), "dd/MM/yyyy")} - Đã nhận đủ`
    );
    setSettleWalletId(wallets.find((w) => w.is_default)?.id || wallets[0]?.id || "");
  };

  // Submit Settle Up with Mandatory Note
  const handleConfirmSettle = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSettling || !settleModalState.participant) return;

    if (!settleWalletId) {
      toast.error("Vui lòng chọn ví nhận tiền tất toán.");
      return;
    }

    if (!settlementNote.trim() || settlementNote.trim().length < 3) {
      toast.error("Ghi chú tất toán bắt buộc tối thiểu 3 ký tự.");
      return;
    }

    try {
      setIsSettling(true);

      if (isLocalDemoMode()) {
        const storedSplits = getStoredItem<ExpenseSplitWithParticipants[]>(DEMO_STORAGE_KEYS.FINANCE_SPLITS, []);
        const partId = settleModalState.participant.id;
        const remainingOwed = Math.max(
          0,
          (Number(settleModalState.participant.owed_amount) || 0) -
            (Number(settleModalState.participant.paid_amount) || 0)
        );
        const nowIso = new Date().toISOString();

        const targetWallet = wallets.find((w) => w.id === settleWalletId);
        const settlementTxId = remainingOwed > 0 ? `tx-settle-${Date.now()}` : null;

        const updatedSplits = storedSplits.map((s) => {
          const hasPart = s.participants.some((p) => p.id === partId);
          if (!hasPart) return s;
          const updatedParts = s.participants.map((p) =>
            p.id === partId
              ? {
                  ...p,
                  paid_amount: p.owed_amount,
                  is_settled: true,
                  settled_at: nowIso,
                  settlement_note: settlementNote.trim(),
                  settlement_transaction_id: settlementTxId,
                }
              : p
          );
          const isAll = updatedParts.every((p) => p.is_settled);
          return { ...s, participants: updatedParts, is_fully_settled: isAll };
        });
        setStoredItem(DEMO_STORAGE_KEYS.FINANCE_SPLITS, updatedSplits);

        // Credit target wallet & append income ledger entry only when owed amount > 0
        if (targetWallet && remainingOwed > 0 && settlementTxId) {
          const vndConv = convertCurrencyWithRates(remainingOwed, settleModalState.currency, "VND", exchangeRates);
          const walletConv =
            targetWallet.currency !== settleModalState.currency
              ? convertCurrencyWithRates(remainingOwed, settleModalState.currency, targetWallet.currency, exchangeRates)
              : { convertedAmount: remainingOwed };

          updateStoredItem<Wallet>(DEMO_STORAGE_KEYS.FINANCE_WALLETS, targetWallet.id, {
            balance: Number(targetWallet.balance) + walletConv.convertedAmount,
          });
          const incomeTx: TransactionWithDetails = {
            id: settlementTxId,
            user_id: "demo-user",
            wallet_id: targetWallet.id,
            to_wallet_id: null,
            category_id: null,
            project_id: null,
            type: "income",
            amount: walletConv.convertedAmount,
            currency: targetWallet.currency,
            exchange_rate_to_vnd:
              targetWallet.currency === "VND"
                ? 1
                : walletConv.convertedAmount > 0
                  ? vndConv.convertedAmount / walletConv.convertedAmount
                  : vndConv.rate,
            amount_in_vnd: vndConv.convertedAmount,
            merchant_or_payee: settleModalState.participant.participant_name,
            note: `Tất toán chia tiền: ${settleModalState.splitTitle} • ${settlementNote.trim()}`,
            transaction_date: nowIso,
            receipt_url: null,
            drive_file_id: null,
            receipt_file_name: null,
            ocr_extracted_data: null,
            created_at: nowIso,
            updated_at: nowIso,
            wallet: targetWallet,
          };
          appendStoredItem(DEMO_STORAGE_KEYS.FINANCE_TRANSACTIONS, incomeTx, true);
        }

        toast.success(
          `Đã tất toán công nợ cho "${settleModalState.participant.participant_name}"!`,
          {
            description:
              remainingOwed > 0
                ? `Đã tự động cộng ${formatCurrency(remainingOwed, settleModalState.currency)} vào ví.`
                : "Khoản chia tiền 0 ₫ đã được đánh dấu tất toán.",
          }
        );
        setSettleModalState({
          isOpen: false,
          participant: null,
          splitTitle: "",
          currency: "VND",
        });
        setIsSettling(false);
        onRefresh();
        return;
      }

      const res = await settleExpenseSplitParticipantAction({
        participant_id: settleModalState.participant.id,
        wallet_id: settleWalletId,
        settlement_note: settlementNote.trim(),
        amount: Number(settleModalState.participant.owed_amount),
      });

      if (res.success) {
        toast.success(
          `Đã tất toán công nợ cho "${settleModalState.participant.participant_name}"!`,
          {
            description: `Đã tự động cộng ${formatCurrency(
              Number(settleModalState.participant.owed_amount),
              settleModalState.currency
            )} vào ví.`,
          }
        );
        setSettleModalState({
          isOpen: false,
          participant: null,
          splitTitle: "",
          currency: "VND",
        });
        onRefresh();
      } else {
        toast.error(res.error || "Không thể tất toán.");
      }
    } catch {
      toast.error("Lỗi khi tất toán công nợ.");
    } finally {
      setIsSettling(false);
    }
  };

  // Delete Split
  const handleDeleteSplit = async (id: string, name: string) => {
    if (confirm(`Bạn có chắc chắn muốn xóa hóa đơn chia tiền "${name}"?`)) {
      if (isLocalDemoMode()) {
        deleteStoredItem(DEMO_STORAGE_KEYS.FINANCE_SPLITS, id);
        toast.success("Đã xóa hóa đơn chia tiền.");
        onRefresh();
        return;
      }
      try {
        const res = await deleteExpenseSplitAction(id);
        if (res.success) {
          toast.success("Đã xóa hóa đơn chia tiền.");
          onRefresh();
        } else {
          toast.error(res.error || "Không thể xóa hóa đơn.");
        }
      } catch {
        toast.error("Lỗi khi xóa hóa đơn chia tiền.");
      }
    }
  };

  return (
    <div className="space-y-6">
      {/* 1. Header & Receivables Overview */}
      <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 border-b pb-4">
        <div>
          <h2 className="text-xl font-bold tracking-tight text-foreground flex items-center gap-2">
            <Users className="h-5 w-5 text-primary" />
            <span>Chia Tiền Nhóm & Quản Lý Công Nợ</span>
          </h2>
          <p className="text-xs text-muted-foreground mt-0.5">
            Mô hình Splitwise: Chia đều hoặc theo phần trăm, theo dõi ai nợ ai và tất toán công nợ kèm ghi chú đối soát.
          </p>
        </div>

        <Button
          size="sm"
          onClick={() => setIsCreateOpen(true)}
          className="gap-1.5 text-xs bg-primary text-primary-foreground self-stretch sm:self-auto"
        >
          <Plus className="h-4 w-4" />
          <span>Tạo Hóa Đơn Chia Tiền</span>
        </Button>
      </div>

      {/* 2. Debtors "Who Owes Whom" Matrix Bar */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        {/* Total Receivables Card */}
        <div className="rounded-xl border bg-card/60 p-4 shadow-xs space-y-1">
          <div className="flex items-center justify-between text-xs font-semibold text-muted-foreground uppercase">
            <span>Tổng tiền chờ thu hồi</span>
            <HandCoins className="h-4 w-4 text-emerald-500" />
          </div>
          <div className="text-2xl font-bold tracking-tight text-emerald-600">
            {formatCurrency(debtMatrix.totalPendingReceivablesVnd, "VND")}
          </div>
          <p className="text-[11px] text-muted-foreground">
            {debtMatrix.debtors.length} thành viên còn nợ các hóa đơn
          </p>
        </div>

        {/* Debtors List (2 cols) */}
        <div className="md:col-span-2 rounded-xl border bg-card/60 p-4 shadow-xs space-y-2">
          <div className="text-xs font-semibold text-muted-foreground uppercase">
            Danh sách Thành viên cần thanh toán (Who Owes Whom)
          </div>
          {debtMatrix.debtors.length > 0 ? (
            <div className="flex flex-wrap gap-2 pt-1">
              {debtMatrix.debtors.map((debtor) => (
                <div
                  key={debtor.participantName}
                  className="flex items-center gap-2 px-3 py-1.5 rounded-lg border bg-background/80 text-xs shadow-xs"
                >
                  <div className="h-6 w-6 rounded-full bg-primary/10 text-primary font-bold flex items-center justify-center text-[10px]">
                    {debtor.participantName.charAt(0).toUpperCase()}
                  </div>
                  <div>
                    <span className="font-semibold text-foreground">
                      {debtor.participantName}:
                    </span>{" "}
                    <span className="font-bold text-rose-600">
                      {formatCurrency(debtor.netOwedVnd, "VND")}
                    </span>
                    <span className="text-[10px] text-muted-foreground ml-1">
                      ({debtor.splitCount} hóa đơn)
                    </span>
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <p className="text-xs text-muted-foreground italic pt-1">
              Tất cả các thành viên đã tất toán sòng phẳng! Không có khoản nợ nào.
            </p>
          )}
        </div>
      </div>

      {/* 3. Splits List */}
      <div className="space-y-4">
        <h3 className="text-sm font-bold text-foreground">
          Danh Sách Hóa Đơn Chia Tiền Gần Đây
        </h3>

        {splits.length > 0 ? (
          <div className="grid grid-cols-1 gap-4">
            {splits.map((split) => {
              const parts = split.participants || [];
              const settledCount = parts.filter((p) => p.is_settled).length;
              const totalCount = parts.length;
              const linkedProject =
                split.project || (split.project_id ? projects.find((p) => p.id === split.project_id) : null);

              return (
                <div
                  key={split.id}
                  className="rounded-xl border bg-card/60 p-4 shadow-xs space-y-3"
                >
                  {/* Split Header */}
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b pb-3">
                    <div className="space-y-0.5 min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <h4 className="font-bold text-base text-foreground">
                          {split.title}
                        </h4>
                        {split.is_fully_settled ? (
                          <Badge variant="outline" className="text-[10px] border-emerald-500/40 text-emerald-600 bg-emerald-500/10 gap-1">
                            <CheckCircle2 className="h-3 w-3" />
                            Đã tất toán toàn bộ
                          </Badge>
                        ) : (
                          <Badge variant="outline" className="text-[10px] border-amber-500/40 text-amber-600 bg-amber-500/10 gap-1">
                            <Clock className="h-3 w-3" />
                            Chờ tất toán ({settledCount}/{totalCount})
                          </Badge>
                        )}
                        {linkedProject && (
                          <Badge variant="outline" className="text-[10px] border-blue-500/30 text-blue-500">
                            {linkedProject.name}
                          </Badge>
                        )}
                      </div>

                      <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                        <span>
                          Ngày tạo: {safeFormatSplitDate(split.split_date)}
                        </span>
                        <span>•</span>
                        <span>
                          Phương thức: {split.split_method === "equal" ? "Chia đều" : "Tùy chỉnh"}
                        </span>
                        {split.note && (
                          <>
                            <span>•</span>
                            <span className="italic truncate max-w-xs">{split.note}</span>
                          </>
                        )}
                      </div>
                    </div>

                    <div className="flex items-center gap-3 self-end sm:self-auto shrink-0">
                      <div className="text-right">
                        <span className="text-xs text-muted-foreground">Tổng bill:</span>
                        <div className="text-lg font-bold text-foreground">
                          {formatCurrency(Number(split.total_amount), split.currency)}
                        </div>
                      </div>

                      <Button
                        variant="ghost"
                        size="icon"
                        onClick={() => handleDeleteSplit(split.id, split.title)}
                        className="h-8 w-8 text-muted-foreground hover:text-rose-500"
                        title="Xóa hóa đơn"
                        aria-label={`Xóa hóa đơn ${split.title}`}
                      >
                        <Trash2 className="h-4 w-4" />
                      </Button>
                    </div>
                  </div>

                  {/* Participants Row */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-2.5 pt-1">
                    {parts.map((p) => (
                      <div
                        key={p.id}
                        className={cn(
                          "flex items-center justify-between p-2.5 rounded-lg border text-xs",
                          p.is_settled
                            ? "bg-emerald-500/5 border-emerald-500/20"
                            : "bg-background/60"
                        )}
                      >
                        <div className="space-y-0.5 min-w-0 pr-2">
                          <div className="font-semibold text-foreground truncate">
                            {p.participant_name}
                          </div>
                          <div className="font-bold text-foreground">
                            {formatCurrency(Number(p.owed_amount), split.currency)}
                          </div>
                          {p.settlement_note && (
                            <p className="text-[10px] text-muted-foreground italic truncate" title={p.settlement_note}>
                              {p.settlement_note}
                            </p>
                          )}
                        </div>

                        <div>
                          {p.is_settled ? (
                            <Badge variant="outline" className="text-[10px] text-emerald-600 border-emerald-500/40 bg-emerald-500/10">
                              Đã trả
                            </Badge>
                          ) : (
                            <Button
                              size="sm"
                              variant="outline"
                              onClick={() => openSettleModal(p, split.title, split.currency)}
                              className="h-7 text-[11px] px-2 text-primary border-primary/30 hover:bg-primary/10 gap-1"
                            >
                              <UserCheck className="h-3 w-3" />
                              <span>Tất toán</span>
                            </Button>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              );
            })}
          </div>
        ) : (
          <div className="rounded-xl border border-dashed p-8 text-center text-muted-foreground">
            Chưa có hóa đơn chia tiền nào. Bấm &quot;Tạo Hóa Đơn Chia Tiền&quot; để bắt đầu chia sẻ chi phí với nhóm.
          </div>
        )}
      </div>

      {/* CREATE EXPENSE SPLIT MODAL */}
      <Dialog
        open={isCreateOpen}
        onOpenChange={(open) => {
          setIsCreateOpen(open);
          if (!open) resetCreateForm();
        }}
      >
        <DialogContent className="sm:max-w-xl max-h-[90vh] overflow-y-auto">
          <form onSubmit={handleCreateSplit} className="space-y-4">
            <DialogHeader>
              <DialogTitle className="flex items-center gap-2">
                <Users className="h-5 w-5 text-primary" />
                <span>Tạo Hóa Đơn Chia Tiền Nhóm Mới</span>
              </DialogTitle>
              <DialogDescription>
                Nhập tổng hóa đơn và danh sách thành viên tham gia để hệ thống tính toán phần đóng góp.
              </DialogDescription>
            </DialogHeader>

            <div className="space-y-3 text-sm">
              <div className="space-y-1">
                <Label className="text-xs">Tiêu đề hóa đơn *</Label>
                <Input
                  placeholder="Ví dụ: Ăn tối tổng kết Sprint, Tiền phòng khách sạn..."
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  required
                />
              </div>

              <div className="grid grid-cols-3 gap-3">
                <div className="col-span-2 space-y-1">
                  <Label className="text-xs">Tổng số tiền hóa đơn *</Label>
                  <Input
                    type="number"
                    step="any"
                    min="0.01"
                    placeholder="0"
                    value={totalAmountInput}
                    onChange={(e) => handleTotalChange(e.target.value)}
                    required
                  />
                </div>

                <div className="space-y-1">
                  <Label className="text-xs">Tiền tệ</Label>
                  <Select value={currency} onValueChange={(val) => handleCurrencyChange(val as CurrencyCode)}>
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
                  <Label className="text-xs">Phương thức chia</Label>
                  <Select value={splitMethod} onValueChange={(val) => handleMethodChange(val as SplitMethod)}>
                    <SelectTrigger>
                      <SelectValue placeholder="Phương thức" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="equal">Chia đều (Equal)</SelectItem>
                      <SelectItem value="percentage">Chia theo tỷ lệ (%)</SelectItem>
                      <SelectItem value="exact">Số tiền tùy chỉnh (Exact)</SelectItem>
                    </SelectContent>
                  </Select>
                </div>

                <div className="space-y-1">
                  <Label className="text-xs">Liên kết Dự án (Tùy chọn)</Label>
                  <Select
                    value={projectId || "none"}
                    onValueChange={(val) => setProjectId(val === "none" ? null : val)}
                  >
                    <SelectTrigger>
                      <SelectValue placeholder="Dự án 4gaBoards" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="none">Không liên kết</SelectItem>
                      {projects.map((p) => (
                        <SelectItem key={p.id} value={p.id}>
                          {p.name}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              </div>

              {/* Participants List */}
              <div className="space-y-2 pt-2 border-t">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <Label className="text-xs font-semibold">
                    Danh sách Thành viên ({participants.length})
                  </Label>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={addParticipant}
                    className="h-7 text-xs text-primary gap-1"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    <span>Thêm người</span>
                  </Button>
                </div>

                <div className="space-y-2 max-h-48 overflow-y-auto p-1">
                  {participants.map((p, idx) => (
                    <div key={idx} className="flex items-center gap-2">
                      <Input
                        placeholder="Tên thành viên"
                        value={p.name}
                        onChange={(e) => {
                          const nextName = e.target.value;
                          setParticipants((prev) =>
                            prev.map((item, i) =>
                              i === idx ? { ...item, name: nextName } : item
                            )
                          );
                        }}
                        className="text-xs h-8 flex-1 min-w-0"
                        required
                      />

                      {idx === 0 && (
                        <Badge
                          variant="secondary"
                          className="text-[10px] px-1.5 py-0 h-5 shrink-0 whitespace-nowrap"
                        >
                          Người trả
                        </Badge>
                      )}

                      {splitMethod === "percentage" && (
                        <div className="flex items-center gap-1 shrink-0">
                          <Input
                            type="number"
                            step="0.1"
                            min="0"
                            max="100"
                            aria-label={`Tỷ lệ phần trăm của ${p.name || idx + 1}`}
                            value={p.percentInput}
                            onChange={(e) => {
                              const nextPct = e.target.value;
                              const pctNum = Math.max(0, Number(nextPct) || 0);
                              const totalVal = getParsedTotal();
                              const factor = getCurrencyMinorFactor(currency);
                              const computedAmt =
                                totalVal > 0
                                  ? String(Math.round(((totalVal * pctNum) / 100) * factor) / factor)
                                  : "";
                              setParticipants((prev) =>
                                prev.map((item, i) =>
                                  i === idx
                                    ? { ...item, percentInput: nextPct, amountInput: computedAmt }
                                    : item
                                )
                              );
                            }}
                            className="text-xs h-8 w-16 text-right"
                          />
                          <span className="text-[11px] text-muted-foreground">%</span>
                        </div>
                      )}

                      <Input
                        type="number"
                        step="any"
                        placeholder="Số tiền"
                        value={p.amountInput}
                        disabled={splitMethod !== "exact"}
                        onChange={(e) => {
                          const nextAmount = e.target.value;
                          setParticipants((prev) =>
                            prev.map((item, i) =>
                              i === idx ? { ...item, amountInput: nextAmount } : item
                            )
                          );
                        }}
                        className="text-xs h-8 w-28 text-right shrink-0"
                      />

                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        disabled={idx === 0 || participants.length <= 1}
                        onClick={() => removeParticipant(idx)}
                        className="h-8 w-8 text-muted-foreground hover:text-rose-500 shrink-0"
                        aria-label={`Xóa thành viên ${p.name || idx + 1}`}
                        title={idx === 0 ? "Không thể xóa người trả" : "Xóa thành viên"}
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </Button>
                    </div>
                  ))}
                </div>
              </div>

              {wallets.length > 0 && (
                <div className="space-y-1">
                  <Label className="text-xs">Ghi nhận khoản chi ứng trước vào Ví (Tùy chọn)</Label>
                  <Select value={payerWalletId} onValueChange={setPayerWalletId}>
                    <SelectTrigger>
                      <SelectValue placeholder="Không trừ ví ngay" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="none">Không trừ ví ngay (chỉ theo dõi chia tiền)</SelectItem>
                      {wallets.map((w) => (
                        <SelectItem key={w.id} value={w.id}>
                          Trừ vào {w.name} ({formatCurrency(Number(w.balance), w.currency)})
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              )}

              <div className="space-y-1">
                <Label className="text-xs">Ghi chú thêm</Label>
                <Input
                  placeholder="Ghi chú chi tiết về hóa đơn..."
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                />
              </div>
            </div>

            <DialogFooter className="pt-2">
              <Button type="button" variant="outline" size="sm" onClick={() => setIsCreateOpen(false)}>
                Hủy
              </Button>
              <Button type="submit" disabled={isCreating} size="sm" className="bg-primary text-primary-foreground">
                {isCreating ? "Đang tạo..." : "Tạo hóa đơn"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* SETTLE UP MODAL WITH MANDATORY SETTLEMENT NOTE */}
      <Dialog
        open={settleModalState.isOpen}
        onOpenChange={(open) =>
          setSettleModalState((prev) => ({ ...prev, isOpen: open }))
        }
      >
        <DialogContent className="sm:max-w-md">
          <form onSubmit={handleConfirmSettle} className="space-y-4">
            <DialogHeader>
              <DialogTitle className="flex items-center gap-2">
                <UserCheck className="h-5 w-5 text-emerald-500" />
                <span>Tất Toán Công Nợ Chia Tiền</span>
              </DialogTitle>
              <DialogDescription>
                Xác nhận đã nhận tiền từ thành viên và tự động ghi nhận vào số dư ví tài chính của bạn.
              </DialogDescription>
            </DialogHeader>

            <div className="space-y-3 text-sm">
              {/* Participant & Amount Summary Banner */}
              <div className="p-3.5 rounded-lg border bg-muted/40 space-y-1 text-xs">
                <div className="flex items-center justify-between">
                  <span className="text-muted-foreground">Người thanh toán:</span>
                  <span className="font-bold text-foreground">
                    {settleModalState.participant?.participant_name}
                  </span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-muted-foreground">Hóa đơn liên quan:</span>
                  <span className="font-medium text-foreground">
                    {settleModalState.splitTitle}
                  </span>
                </div>
                <div className="flex items-center justify-between pt-1 border-t">
                  <span className="text-muted-foreground">Số tiền tất toán:</span>
                  <span className="font-extrabold text-emerald-600 text-sm">
                    {formatCurrency(
                      Number(settleModalState.participant?.owed_amount || 0),
                      settleModalState.currency
                    )}
                  </span>
                </div>
              </div>

              {/* Target Wallet Selector */}
              <div className="space-y-1">
                <Label className="text-xs font-semibold">
                  Ví nhận tiền thanh toán *
                </Label>
                <Select
                  value={settleWalletId}
                  onValueChange={setSettleWalletId}
                >
                  <SelectTrigger>
                    <SelectValue placeholder="Chọn ví nhận tiền" />
                  </SelectTrigger>
                  <SelectContent>
                    {wallets.map((w) => (
                      <SelectItem key={w.id} value={w.id}>
                        {w.name} ({formatCurrency(Number(w.balance), w.currency)})
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <p className="text-[11px] text-muted-foreground">
                  Số tiền sẽ được tự động cộng vào số dư của ví này.
                </p>
              </div>

              {/* MANDATORY SETTLEMENT NOTE */}
              <div className="space-y-1">
                <div className="flex items-center justify-between">
                  <Label htmlFor="settlement_note" className="text-xs font-semibold">
                    Ghi chú tất toán (Bắt buộc) *
                  </Label>
                  <span className="text-[10px] text-rose-500 font-semibold">
                    Tối thiểu 3 ký tự
                  </span>
                </div>
                <Input
                  id="settlement_note"
                  placeholder="Ví dụ: Chuyển khoản Vietcombank 15/05, Nhận tiền mặt..."
                  value={settlementNote}
                  onChange={(e) => setSettlementNote(e.target.value)}
                  required
                />
                <p className="text-[11px] text-muted-foreground">
                  Lưu bằng chứng phương thức thanh toán để phục vụ đối soát công nợ.
                </p>
              </div>
            </div>

            <DialogFooter className="pt-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() =>
                  setSettleModalState((prev) => ({ ...prev, isOpen: false }))
                }
              >
                Hủy
              </Button>
              <Button
                type="submit"
                disabled={isSettling || !settlementNote.trim() || settlementNote.trim().length < 3}
                size="sm"
                className="bg-emerald-600 hover:bg-emerald-700 text-white gap-1.5"
              >
                <CheckCircle2 className="h-4 w-4" />
                <span>Xác Nhận Đã Nhận Đủ</span>
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
