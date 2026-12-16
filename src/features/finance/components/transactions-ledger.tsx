"use client";

import React, { useState, useMemo, useEffect, useRef } from "react";
import {
  TransactionWithDetails,
  Wallet,
  FinanceCategory,
  Project,
  TransactionType,
  CurrencyCode,
} from "@/types/database.types";
import {
  formatCurrency,
  SUPPORTED_CURRENCIES,
  BASELINE_RATES_TO_VND,
} from "@/lib/currency/exchange-rate";
import {
  createTransactionAction,
  updateTransactionAction,
  deleteTransactionAction,
} from "../actions";
import { isLocalDemoMode } from "@/lib/demo-mode";
import {
  appendStoredItem,
  updateStoredItem,
  deleteStoredItem,
  DEMO_STORAGE_KEYS,
} from "@/lib/offline/local-persistence";
import { CreateTransactionFormData } from "../schemas";
import { parseVietnameseNaturalInput } from "@/lib/nlp/vi-parser";
import {
  DriveDeleteConfirmModal,
  AttachedDriveFile,
} from "@/components/shared/drive-delete-modal";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Label } from "@/components/ui/label";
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
  Search,
  Plus,
  Pencil,
  Trash2,
  FileText,
  ExternalLink,
  ArrowUpRight,
  ArrowDownLeft,
  ArrowRightLeft,
  Sparkles,
  Filter,
  CheckCircle2,
  Download,
  AlertTriangle,
  X,
} from "lucide-react";
import { downloadTransactionsCsv } from "../utils/export-csv";
import { toast } from "sonner";
import {
  format,
  parseISO,
  isValid,
  startOfMonth,
  endOfMonth,
  subDays,
  startOfDay,
  endOfDay,
} from "date-fns";
import { vi } from "date-fns/locale";
import { cn } from "@/lib/utils";

function convertSync(
  amount: number,
  from: CurrencyCode,
  to: CurrencyCode,
  rates: Record<CurrencyCode, number>
): number {
  if (from === to) return amount;
  const fromRate = rates[from] || BASELINE_RATES_TO_VND[from] || 1;
  const toRate = rates[to] || BASELINE_RATES_TO_VND[to] || 1;
  const raw = (amount * fromRate) / toRate;
  return to === "VND" || to === "JPY" ? Math.round(raw) : Math.round(raw * 100) / 100;
}

function safeFormatTxDate(dateStr: string): string {
  try {
    const parsed = parseISO(dateStr);
    if (!isValid(parsed)) return dateStr || "—";
    return format(parsed, "dd/MM/yyyy HH:mm", { locale: vi });
  } catch {
    return dateStr || "—";
  }
}

function toDatetimeLocalValue(isoOrDate?: string | null): string {
  try {
    const d = isoOrDate ? parseISO(isoOrDate) : new Date();
    const target = isValid(d) ? d : new Date();
    return format(target, "yyyy-MM-dd'T'HH:mm");
  } catch {
    return format(new Date(), "yyyy-MM-dd'T'HH:mm");
  }
}

interface TransactionsLedgerProps {
  transactions: TransactionWithDetails[];
  wallets: Wallet[];
  categories: FinanceCategory[];
  projects?: Project[];
  exchangeRates?: Record<CurrencyCode, number>;
  initialPrefill?: { desc?: string; amount?: number; openNew?: boolean } | null;
  onPrefillConsumed?: () => void;
  onRefresh: () => void;
  onOpenOcrModal?: () => void;
}

export function TransactionsLedger({
  transactions,
  wallets,
  categories,
  projects = [],
  exchangeRates = BASELINE_RATES_TO_VND,
  initialPrefill,
  onPrefillConsumed,
  onRefresh,
  onOpenOcrModal,
}: TransactionsLedgerProps) {
  // Filters state
  const [searchTerm, setSearchTerm] = useState("");
  const [selectedWalletId, setSelectedWalletId] = useState<string>("all");
  const [selectedCategoryId, setSelectedCategoryId] = useState<string>("all");
  const [selectedProjectId, setSelectedProjectId] = useState<string>("all");
  const [selectedType, setSelectedType] = useState<string>("all");
  const [dateRangePreset, setDateRangePreset] = useState<"all" | "this_month" | "last_30_days" | "custom">("all");
  const [customFromDate, setCustomFromDate] = useState("");
  const [customToDate, setCustomToDate] = useState("");

  // Quick NLP Input state
  const [quickInput, setQuickInput] = useState("");
  const [isSubmittingQuick, setIsSubmittingQuick] = useState(false);

  // Manual Transaction Modal state (Create & Edit)
  const [isManualModalOpen, setIsManualModalOpen] = useState(false);
  const [isSubmittingManual, setIsSubmittingManual] = useState(false);
  const [deletingTxId, setDeletingTxId] = useState<string | null>(null);
  const [editingTx, setEditingTx] = useState<TransactionWithDetails | null>(null);
  const [manualAmountInput, setManualAmountInput] = useState<string>("");
  const [manualForm, setManualForm] = useState<CreateTransactionFormData>({
    wallet_id: wallets[0]?.id || "",
    category_id: null,
    project_id: null,
    type: "expense",
    amount: 0,
    currency: "VND",
    merchant_or_payee: "",
    note: "",
    transaction_date: new Date().toISOString(),
  });

  // Handle deep-link prefill from CommandPalette (?desc=&amount=&action=new)
  const prefillAppliedRef = useRef(false);
  useEffect(() => {
    if (!initialPrefill) {
      prefillAppliedRef.current = false;
      return;
    }
    if (prefillAppliedRef.current || wallets.length === 0) return;
    prefillAppliedRef.current = true;
    const defaultWallet = wallets.find((w) => w.is_default) || wallets[0];
    setEditingTx(null);
    const prefillAmt =
      initialPrefill.amount && initialPrefill.amount > 0 ? initialPrefill.amount : 0;
    setManualAmountInput(prefillAmt > 0 ? String(prefillAmt) : "");
    setManualForm({
      wallet_id: defaultWallet?.id || "",
      category_id: null,
      project_id: null,
      type: "expense",
      amount: prefillAmt,
      currency: "VND",
      merchant_or_payee: initialPrefill.desc || "",
      note: initialPrefill.desc || "",
      transaction_date: new Date().toISOString(),
    });
    setIsManualModalOpen(true);
    onPrefillConsumed?.();
  }, [initialPrefill, wallets, onPrefillConsumed]);

  const openCreateModal = () => {
    const defaultWallet = wallets.find((w) => w.is_default) || wallets[0];
    setEditingTx(null);
    setManualAmountInput("");
    setManualForm({
      wallet_id: defaultWallet?.id || "",
      category_id: null,
      project_id: null,
      type: "expense",
      amount: 0,
      currency: defaultWallet?.currency || "VND",
      merchant_or_payee: "",
      note: "",
      transaction_date: new Date().toISOString(),
    });
    setIsManualModalOpen(true);
  };

  const openEditModal = (tx: TransactionWithDetails) => {
    if (tx.type === "transfer") {
      toast.info("Giao dịch chuyển ví không hỗ trợ sửa trực tiếp — hãy xóa và tạo mới.");
      return;
    }
    setEditingTx(tx);
    setManualAmountInput(
      tx.amount !== undefined && tx.amount !== null ? String(tx.amount) : ""
    );
    setManualForm({
      wallet_id: tx.wallet_id || wallets[0]?.id || "",
      category_id: tx.category_id || null,
      project_id: tx.project_id || null,
      type: tx.type,
      amount: Number(tx.amount) || 0,
      currency: tx.currency || "VND",
      merchant_or_payee: tx.merchant_or_payee || "",
      note: tx.note || "",
      transaction_date: tx.transaction_date || new Date().toISOString(),
    });
    setIsManualModalOpen(true);
  };

  // Google Drive Safe Delete Modal state
  const [driveDeleteModalState, setDriveDeleteModalState] = useState<{
    isOpen: boolean;
    transactionId: string | null;
    transaction: TransactionWithDetails | null;
    title: string;
    files: AttachedDriveFile[];
  }>({
    isOpen: false,
    transactionId: null,
    transaction: null,
    title: "",
    files: [],
  });

  // Real-time NLP parsing preview for quick input
  const nlpPreview = useMemo(() => {
    if (!quickInput.trim()) return null;
    return parseVietnameseNaturalInput(quickInput);
  }, [quickInput]);

  // Handle Quick NLP Submission
  const handleQuickSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!quickInput.trim() || isSubmittingQuick) return;

    if (!wallets.length) {
      toast.error("Vui lòng tạo ít nhất một ví tài chính trước.");
      return;
    }

    const parsed = parseVietnameseNaturalInput(quickInput);
    const amount = parsed.money?.amount || 0;
    if (amount <= 0) {
      toast.error("Không nhận diện được số tiền hợp lệ (Ví dụ: 65k, 2 củ, 150000).");
      return;
    }

    const isIncome =
      /(?<![\p{L}\p{N}_])(lương|thưởng|thu\s+nhập|nhận\s+tiền|nhận\s+lương|hoàn\s+tiền|bán\s+được)(?![\p{L}\p{N}_])/iu.test(
        quickInput
      );
    const txType: TransactionType = isIncome ? "income" : "expense";

    // Default target wallet: user's default wallet or first wallet
    const defaultWallet = wallets.find((w) => w.is_default) || wallets[0];

    // Find suggested category scoped to txType
    let matchedCatId: string | null = null;
    const typeCategories = categories.filter((c) => c.type === txType);
    if (isIncome) {
      const match =
        typeCategories.find((c) =>
          /freelance|dự án/i.test(quickInput)
            ? /freelance|dự án/i.test(c.name)
            : /lương|thưởng/i.test(c.name)
        ) || typeCategories[0];
      if (match) matchedCatId = match.id;
    } else if (parsed.categorySuggestion) {
      const suggestionLower = parsed.categorySuggestion.toLowerCase();
      const firstWord = suggestionLower.split(/\s+/)[0];
      const match =
        typeCategories.find((c) => c.name.toLowerCase().includes(suggestionLower)) ||
        typeCategories.find((c) => c.name.toLowerCase().includes(firstWord));
      if (match) matchedCatId = match.id;
    }

    try {
      setIsSubmittingQuick(true);

      if (isLocalDemoMode()) {
        const walletDelta = convertSync(amount, "VND", defaultWallet.currency, exchangeRates);
        const signedDelta = txType === "income" ? walletDelta : -walletDelta;
        const rateToVnd =
          defaultWallet.currency === "VND"
            ? 1
            : exchangeRates[defaultWallet.currency] ||
              BASELINE_RATES_TO_VND[defaultWallet.currency] ||
              1;
        const newTx: TransactionWithDetails = {
          id: `tx-${Date.now()}`,
          user_id: "demo-user",
          wallet_id: defaultWallet.id,
          to_wallet_id: null,
          category_id: matchedCatId,
          project_id: null,
          type: txType,
          amount: walletDelta,
          currency: defaultWallet.currency,
          exchange_rate_to_vnd: rateToVnd,
          amount_in_vnd: amount,
          merchant_or_payee:
            parsed.cleanedDescription || (isIncome ? "Thu nhập nhanh" : "Chi tiêu nhanh"),
          note: quickInput.trim(),
          transaction_date: (parsed.date || new Date()).toISOString(),
          receipt_url: null,
          drive_file_id: null,
          receipt_file_name: null,
          ocr_extracted_data: null,
          created_at: new Date().toISOString(),
          updated_at: new Date().toISOString(),
          wallet: defaultWallet,
          category: categories.find((c) => c.id === matchedCatId),
        };
        appendStoredItem(DEMO_STORAGE_KEYS.FINANCE_TRANSACTIONS, newTx, true);
        updateStoredItem<Wallet>(DEMO_STORAGE_KEYS.FINANCE_WALLETS, defaultWallet.id, {
          balance: Number(defaultWallet.balance) + signedDelta,
        });
        toast.success(
          `Đã ghi nhận ${isIncome ? "thu nhập" : "chi tiêu"}: ${formatCurrency(amount, "VND")}`,
          {
            description: `Ví "${defaultWallet.name}" • ${parsed.cleanedDescription}`,
          }
        );
        setQuickInput("");
        setIsSubmittingQuick(false);
        onRefresh();
        return;
      }

      const res = await createTransactionAction({
        wallet_id: defaultWallet.id,
        category_id: matchedCatId,
        type: txType,
        amount,
        currency: "VND",
        merchant_or_payee:
          parsed.cleanedDescription || (isIncome ? "Thu nhập nhanh" : "Chi tiêu nhanh"),
        note: quickInput.trim(),
        transaction_date: (parsed.date || new Date()).toISOString(),
      });

      if (res.success) {
        toast.success(
          `Đã ghi nhận ${isIncome ? "thu nhập" : "chi tiêu"}: ${formatCurrency(amount, "VND")}`,
          {
            description: `Ví "${defaultWallet.name}" • ${parsed.cleanedDescription}`,
          }
        );
        setQuickInput("");
        onRefresh();
      } else {
        toast.error(res.error || "Không thể tạo giao dịch.");
      }
    } catch {
      toast.error("Lỗi khi ghi nhận giao dịch nhanh.");
    } finally {
      setIsSubmittingQuick(false);
    }
  };

  // Handle Manual Transaction Creation & Editing
  const handleManualSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSubmittingManual) return;
    if (!manualForm.wallet_id) {
      toast.error("Vui lòng chọn ví giao dịch.");
      return;
    }
    const parsedAmount = Number(manualAmountInput);
    if (!Number.isFinite(parsedAmount) || parsedAmount <= 0) {
      toast.error("Số tiền phải lớn hơn 0.");
      return;
    }

    const payload: CreateTransactionFormData = {
      ...manualForm,
      amount: parsedAmount,
      project_id: manualForm.project_id || null,
    };

    if (isLocalDemoMode()) {
      const targetWallet = wallets.find((w) => w.id === payload.wallet_id) || wallets[0];
      const targetCategory = categories.find((c) => c.id === payload.category_id);
      const targetProject = payload.project_id
        ? projects.find((p) => p.id === payload.project_id) || null
        : null;
      const amountVal = parsedAmount;
      const amountInVnd = convertSync(amountVal, payload.currency, "VND", exchangeRates);
      const rateToVnd =
        exchangeRates[payload.currency] ||
        BASELINE_RATES_TO_VND[payload.currency] ||
        1;
      const newWalletAmount = targetWallet
        ? convertSync(amountVal, payload.currency, targetWallet.currency, exchangeRates)
        : amountVal;

      if (editingTx) {
        // 1. Revert old transaction's impact on old wallet (in old wallet's currency), apply new impact on target wallet
        const oldWallet = wallets.find((w) => w.id === editingTx.wallet_id);
        const oldWalletAmount = oldWallet
          ? convertSync(Number(editingTx.amount) || 0, editingTx.currency, oldWallet.currency, exchangeRates)
          : Number(editingTx.amount) || 0;
        const oldRevertDelta = editingTx.type === "income" ? -oldWalletAmount : oldWalletAmount;
        const newApplyDelta = payload.type === "income" ? newWalletAmount : -newWalletAmount;

        if (editingTx.wallet_id === payload.wallet_id) {
          if (targetWallet) {
            updateStoredItem<Wallet>(DEMO_STORAGE_KEYS.FINANCE_WALLETS, targetWallet.id, {
              balance: (Number(targetWallet.balance) || 0) + oldRevertDelta + newApplyDelta,
            });
          }
        } else {
          if (oldWallet) {
            updateStoredItem<Wallet>(DEMO_STORAGE_KEYS.FINANCE_WALLETS, oldWallet.id, {
              balance: (Number(oldWallet.balance) || 0) + oldRevertDelta,
            });
          }
          if (targetWallet) {
            updateStoredItem<Wallet>(DEMO_STORAGE_KEYS.FINANCE_WALLETS, targetWallet.id, {
              balance: (Number(targetWallet.balance) || 0) + newApplyDelta,
            });
          }
        }

        // 2. Update transaction in storage
        updateStoredItem<TransactionWithDetails>(
          DEMO_STORAGE_KEYS.FINANCE_TRANSACTIONS,
          editingTx.id,
          {
            wallet_id: payload.wallet_id,
            category_id: payload.category_id || null,
            project_id: payload.project_id || null,
            type: payload.type,
            amount: amountVal,
            currency: payload.currency,
            exchange_rate_to_vnd: rateToVnd,
            amount_in_vnd: amountInVnd,
            merchant_or_payee: payload.merchant_or_payee || null,
            note: payload.note || null,
            transaction_date: payload.transaction_date,
            updated_at: new Date().toISOString(),
            wallet: targetWallet,
            category: targetCategory,
            project: targetProject
              ? { id: targetProject.id, name: targetProject.name, color: targetProject.color }
              : null,
          }
        );

        toast.success("Đã cập nhật giao dịch và tính lại số dư ví!");
        setIsManualModalOpen(false);
        setEditingTx(null);
        setManualAmountInput("");
        onRefresh();
        return;
      }

      const newTx: TransactionWithDetails = {
        id: `tx-${Date.now()}`,
        user_id: "demo-user",
        wallet_id: payload.wallet_id,
        to_wallet_id: payload.to_wallet_id || null,
        category_id: payload.category_id || null,
        project_id: payload.project_id || null,
        type: payload.type,
        amount: amountVal,
        currency: payload.currency,
        exchange_rate_to_vnd: rateToVnd,
        amount_in_vnd: amountInVnd,
        merchant_or_payee: payload.merchant_or_payee || null,
        note: payload.note || null,
        transaction_date: payload.transaction_date,
        receipt_url: payload.receipt_url || null,
        drive_file_id: payload.drive_file_id || null,
        receipt_file_name: payload.receipt_file_name || null,
        ocr_extracted_data: payload.ocr_extracted_data || null,
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
        wallet: targetWallet,
        category: targetCategory,
        project: targetProject
          ? { id: targetProject.id, name: targetProject.name, color: targetProject.color }
          : null,
      };
      appendStoredItem(DEMO_STORAGE_KEYS.FINANCE_TRANSACTIONS, newTx, true);
      const diff = payload.type === "income" ? newWalletAmount : -newWalletAmount;
      if (targetWallet) {
        updateStoredItem<Wallet>(DEMO_STORAGE_KEYS.FINANCE_WALLETS, targetWallet.id, {
          balance: (Number(targetWallet.balance) || 0) + diff,
        });
      }
      toast.success("Đã thêm giao dịch mới thành công!");
      setIsManualModalOpen(false);
      setEditingTx(null);
      setManualAmountInput("");
      setManualForm({
        wallet_id: wallets[0]?.id || "",
        category_id: null,
        project_id: null,
        type: "expense",
        amount: 0,
        currency: "VND",
        merchant_or_payee: "",
        note: "",
        transaction_date: new Date().toISOString(),
      });
      onRefresh();
      return;
    }

    try {
      setIsSubmittingManual(true);
      const res = editingTx
        ? await updateTransactionAction(editingTx.id, payload)
        : await createTransactionAction(payload);

      if (res.success) {
        toast.success(editingTx ? "Đã cập nhật giao dịch!" : "Đã thêm giao dịch mới thành công!");
        setIsManualModalOpen(false);
        setEditingTx(null);
        setManualAmountInput("");
        setManualForm({
          wallet_id: wallets[0]?.id || "",
          category_id: null,
          project_id: null,
          type: "expense",
          amount: 0,
          currency: "VND",
          merchant_or_payee: "",
          note: "",
          transaction_date: new Date().toISOString(),
        });
        onRefresh();
      } else {
        toast.error(res.error || "Không thể lưu giao dịch.");
      }
    } catch {
      toast.error("Lỗi khi lưu giao dịch.");
    } finally {
      setIsSubmittingManual(false);
    }
  };

  // Helper to delete a transaction & rollback wallet balance in Local Demo Mode
  const deleteDemoTransaction = (tx: TransactionWithDetails) => {
    deleteStoredItem(DEMO_STORAGE_KEYS.FINANCE_TRANSACTIONS, tx.id);
    const txAmount = Number(tx.amount) || 0;
    const storedVndAmount = Number(tx.amount_in_vnd) || 0;
    const targetWallet = wallets.find((w) => w.id === tx.wallet_id);

    const resolveRollbackDelta = (walletCurrency: CurrencyCode): number => {
      if (walletCurrency === tx.currency) return txAmount;
      if (walletCurrency === "VND" && storedVndAmount > 0) return storedVndAmount;
      return convertSync(txAmount, tx.currency, walletCurrency, exchangeRates);
    };

    if (targetWallet) {
      const walletAmt = resolveRollbackDelta(targetWallet.currency);
      // Expense/Transfer deleted -> add back to source wallet; Income deleted -> subtract from wallet
      const diff = tx.type === "income" ? -walletAmt : walletAmt;
      updateStoredItem<Wallet>(DEMO_STORAGE_KEYS.FINANCE_WALLETS, targetWallet.id, {
        balance: (Number(targetWallet.balance) || 0) + diff,
      });
    }

    if (tx.type === "transfer" && tx.to_wallet_id) {
      const destWallet = wallets.find((w) => w.id === tx.to_wallet_id);
      if (destWallet) {
        const destAmt = resolveRollbackDelta(destWallet.currency);
        updateStoredItem<Wallet>(DEMO_STORAGE_KEYS.FINANCE_WALLETS, destWallet.id, {
          balance: (Number(destWallet.balance) || 0) - destAmt,
        });
      }
    }
  };

  // Handle Transaction Deletion with Automatic Wallet Balance Rollback
  const handleDeleteClick = async (tx: TransactionWithDetails) => {
    if (deletingTxId) return;

    const hasDriveFile = Boolean(tx.drive_file_id || tx.receipt_url);

    if (hasDriveFile) {
      setDriveDeleteModalState({
        isOpen: true,
        transactionId: tx.id,
        transaction: tx,
        title: tx.merchant_or_payee || tx.note || "Giao dịch chi tiêu",
        files: [
          {
            id: tx.drive_file_id || "drive-receipt",
            name: tx.receipt_file_name || "Biên lai hóa đơn đính kèm.pdf",
            webViewLink: tx.receipt_url || undefined,
          },
        ],
      });
      return;
    }

    const txLabel = tx.merchant_or_payee || tx.note || "giao dịch này";
    if (!confirm(`Bạn có chắc chắn muốn xóa giao dịch "${txLabel}"? Số dư ví liên kết sẽ được hoàn lại.`)) {
      return;
    }

    if (isLocalDemoMode()) {
      deleteDemoTransaction(tx);
      toast.success("Đã xóa giao dịch và cập nhật lại số dư ví");
      onRefresh();
      return;
    }

    setDeletingTxId(tx.id);
    try {
      const res = await deleteTransactionAction(tx.id, false);
      if (res.success) {
        toast.success("Đã xóa giao dịch và cập nhật lại số dư ví");
        onRefresh();
      } else {
        toast.error(res.error || "Không thể xóa giao dịch.");
      }
    } catch {
      toast.error("Lỗi khi xóa giao dịch.");
    } finally {
      setDeletingTxId(null);
    }
  };

  const handleConfirmDriveDelete = async ({ deleteFromDrive }: { deleteFromDrive: boolean }) => {
    if (!driveDeleteModalState.transactionId || deletingTxId) return;

    if (isLocalDemoMode()) {
      const targetTx =
        driveDeleteModalState.transaction ||
        transactions.find((t) => t.id === driveDeleteModalState.transactionId);
      if (targetTx) {
        deleteDemoTransaction(targetTx);
      }
      toast.success(
        deleteFromDrive
          ? "Đã xóa giao dịch và chuyển tệp biên lai vào Thùng rác Google Drive!"
          : "Đã xóa giao dịch (Tệp biên lai được giữ lại trên Google Drive)."
      );
      setDriveDeleteModalState({
        isOpen: false,
        transactionId: null,
        transaction: null,
        title: "",
        files: [],
      });
      onRefresh();
      return;
    }

    setDeletingTxId(driveDeleteModalState.transactionId);
    try {
      const res = await deleteTransactionAction(
        driveDeleteModalState.transactionId,
        deleteFromDrive
      );

      if (res.success) {
        toast.success(
          deleteFromDrive
            ? "Đã xóa giao dịch và chuyển tệp biên lai vào Thùng rác Google Drive!"
            : "Đã xóa giao dịch (Tệp biên lai được giữ lại trên Google Drive)."
        );
        setDriveDeleteModalState({
          isOpen: false,
          transactionId: null,
          transaction: null,
          title: "",
          files: [],
        });
        onRefresh();
      } else {
        toast.error(res.error || "Lỗi khi xóa giao dịch.");
      }
    } catch {
      toast.error("Lỗi khi xóa giao dịch.");
    } finally {
      setDeletingTxId(null);
    }
  };

  // Filtered Transactions
  const filteredTransactions = useMemo(() => {
    return transactions.filter((tx) => {
      // Search
      const searchLower = searchTerm.toLowerCase();
      const matchSearch =
        !searchTerm ||
        (tx.note && tx.note.toLowerCase().includes(searchLower)) ||
        (tx.merchant_or_payee && tx.merchant_or_payee.toLowerCase().includes(searchLower)) ||
        (tx.category?.name && tx.category.name.toLowerCase().includes(searchLower));

      // Wallet
      const matchWallet =
        selectedWalletId === "all" ||
        tx.wallet_id === selectedWalletId ||
        tx.to_wallet_id === selectedWalletId;

      // Category
      const matchCategory =
        selectedCategoryId === "all" || tx.category_id === selectedCategoryId;

      // Project
      const matchProject =
        selectedProjectId === "all" || tx.project_id === selectedProjectId;

      // Type
      const matchType = selectedType === "all" || tx.type === selectedType;

      // Date range
      let matchDate = true;
      if (dateRangePreset !== "all") {
        const txDate = tx.transaction_date ? parseISO(tx.transaction_date) : null;
        if (!txDate || !isValid(txDate)) {
          matchDate = false;
        } else {
          const now = new Date();
          if (dateRangePreset === "this_month") {
            matchDate = txDate >= startOfMonth(now) && txDate <= endOfMonth(now);
          } else if (dateRangePreset === "last_30_days") {
            matchDate = txDate >= startOfDay(subDays(now, 30)) && txDate <= endOfDay(now);
          } else if (dateRangePreset === "custom") {
            if (customFromDate) {
              const fromD = parseISO(customFromDate);
              if (isValid(fromD) && txDate < startOfDay(fromD)) matchDate = false;
            }
            if (customToDate) {
              const toD = parseISO(customToDate);
              if (isValid(toD) && txDate > endOfDay(toD)) matchDate = false;
            }
          }
        }
      }

      return matchSearch && matchWallet && matchCategory && matchProject && matchType && matchDate;
    });
  }, [
    transactions,
    searchTerm,
    selectedWalletId,
    selectedCategoryId,
    selectedProjectId,
    selectedType,
    dateRangePreset,
    customFromDate,
    customToDate,
  ]);

  const budgetProjection = useMemo(() => {
    if (manualForm.type !== "expense" || !manualForm.category_id) return null;
    const cat = categories.find((c) => c.id === manualForm.category_id);
    if (!cat || !cat.monthly_budget_limit || cat.monthly_budget_limit <= 0) return null;
    const limitVnd = Number(cat.monthly_budget_limit);
    const txRefDate = manualForm.transaction_date ? parseISO(manualForm.transaction_date) : new Date();
    const refMonth = isValid(txRefDate) ? txRefDate : new Date();
    const spentThisMonthVnd = transactions
      .filter((tx) => {
        if (tx.type !== "expense" || tx.category_id !== cat.id) return false;
        if (editingTx && tx.id === editingTx.id) return false;
        try {
          const d = parseISO(tx.transaction_date);
          return (
            isValid(d) &&
            d.getFullYear() === refMonth.getFullYear() &&
            d.getMonth() === refMonth.getMonth()
          );
        } catch {
          return false;
        }
      })
      .reduce((sum, tx) => sum + (Number(tx.amount_in_vnd) || 0), 0);

    const pendingAmount = Number(manualAmountInput) || 0;
    const pendingVnd =
      pendingAmount > 0
        ? convertSync(pendingAmount, manualForm.currency, "VND", exchangeRates)
        : 0;
    const projectedVnd = spentThisMonthVnd + pendingVnd;
    const pct = Math.round((projectedVnd / limitVnd) * 100);
    if (pct < 80) return null;
    return {
      categoryName: cat.name,
      limitVnd,
      projectedVnd,
      pct,
      isOver: projectedVnd > limitVnd,
    };
  }, [
    manualForm.type,
    manualForm.category_id,
    manualForm.currency,
    manualForm.transaction_date,
    manualAmountInput,
    categories,
    transactions,
    editingTx,
    exchangeRates,
  ]);

  const hasActiveFilters =
    Boolean(searchTerm) ||
    selectedWalletId !== "all" ||
    selectedCategoryId !== "all" ||
    selectedProjectId !== "all" ||
    selectedType !== "all" ||
    dateRangePreset !== "all";

  return (
    <div className="space-y-4">
      {/* 1. Quick NLP Expense Entry Bar */}
      <div className="rounded-xl border bg-card/60 p-4 shadow-xs space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 text-xs font-semibold text-muted-foreground uppercase">
            <Sparkles className="h-4 w-4 text-amber-500 shrink-0" />
            <span>Ghi chép Chi tiêu Thông minh (Tiếng Việt Tự Nhiên)</span>
          </div>
          {onOpenOcrModal && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={onOpenOcrModal}
              className="h-7 text-xs gap-1.5 text-primary border-primary/30 hover:bg-primary/10 shrink-0"
            >
              <FileText className="h-3.5 w-3.5" />
              <span>Quét Hóa Đơn AI</span>
            </Button>
          )}
        </div>

        <form onSubmit={handleQuickSubmit} className="flex flex-wrap sm:flex-nowrap gap-2">
          <Input
            placeholder='Ví dụ: "Ăn trưa bún chả 65k", "Đổ xăng xe máy 80k", "Nhận lương dự án 25tr"...'
            value={quickInput}
            onChange={(e) => setQuickInput(e.target.value)}
            disabled={isSubmittingQuick}
            className="text-sm bg-background/80 flex-1 min-w-[200px]"
          />
          <Button
            type="submit"
            disabled={!quickInput.trim() || isSubmittingQuick}
            className="shrink-0 bg-primary text-primary-foreground gap-1.5"
          >
            <span>Ghi nhận</span>
          </Button>
        </form>

        {nlpPreview && nlpPreview.money && (
          <div className="flex flex-wrap items-center gap-2 pt-1 text-xs text-muted-foreground">
            <span>Nhận diện:</span>
            <span className="font-bold text-emerald-600 bg-emerald-500/10 px-2 py-0.5 rounded-md">
              {formatCurrency(nlpPreview.money.amount, "VND")}
            </span>
            {nlpPreview.categorySuggestion && (
              <span className="font-medium text-primary bg-primary/10 px-2 py-0.5 rounded-md">
                {nlpPreview.categorySuggestion}
              </span>
            )}
            <span className="truncate text-foreground font-medium">
              &quot;{nlpPreview.cleanedDescription}&quot;
            </span>
          </div>
        )}
      </div>

      {/* 2. Ledger Controls & Filters */}
      <div className="flex flex-wrap items-center gap-3">
        {/* Search */}
        <div className="relative flex-1 min-w-[220px]">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
          <Input
            placeholder="Tìm theo nội dung, người nhận..."
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            className="pl-9 text-xs h-9"
          />
        </div>

        {/* Wallet Filter */}
        <Select value={selectedWalletId} onValueChange={setSelectedWalletId}>
          <SelectTrigger className="h-9 text-xs w-[160px]">
            <SelectValue placeholder="Tất cả ví" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">Tất cả ví</SelectItem>
            {wallets.map((w) => (
              <SelectItem key={w.id} value={w.id}>
                {w.name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>

        {/* Category Filter */}
        <Select value={selectedCategoryId} onValueChange={setSelectedCategoryId}>
          <SelectTrigger className="h-9 text-xs w-[165px]">
            <SelectValue placeholder="Tất cả danh mục" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">Tất cả danh mục</SelectItem>
            {categories.map((c) => (
              <SelectItem key={c.id} value={c.id}>
                {c.name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>

        {/* Project Filter */}
        {projects.length > 0 && (
          <Select value={selectedProjectId} onValueChange={setSelectedProjectId}>
            <SelectTrigger className="h-9 text-xs w-[155px]">
              <SelectValue placeholder="Tất cả dự án" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">Tất cả dự án</SelectItem>
              {projects.map((p) => (
                <SelectItem key={p.id} value={p.id}>
                  {p.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        )}

        {/* Type Filter */}
        <Select value={selectedType} onValueChange={setSelectedType}>
          <SelectTrigger className="h-9 text-xs w-[145px]">
            <SelectValue placeholder="Loại giao dịch" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">Tất cả loại</SelectItem>
            <SelectItem value="expense">Khoản chi (-)</SelectItem>
            <SelectItem value="income">Khoản thu (+)</SelectItem>
            <SelectItem value="transfer">Chuyển ví (⇄)</SelectItem>
          </SelectContent>
        </Select>

        {/* Date Range Preset */}
        <Select
          value={dateRangePreset}
          onValueChange={(v) =>
            setDateRangePreset(v as "all" | "this_month" | "last_30_days" | "custom")
          }
        >
          <SelectTrigger className="h-9 text-xs w-[150px]">
            <SelectValue placeholder="Khoảng thời gian" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">Mọi thời điểm</SelectItem>
            <SelectItem value="this_month">Tháng này</SelectItem>
            <SelectItem value="last_30_days">30 ngày gần nhất</SelectItem>
            <SelectItem value="custom">Tùy chọn ngày...</SelectItem>
          </SelectContent>
        </Select>

        {dateRangePreset === "custom" && (
          <div className="flex items-center gap-1.5">
            <Input
              type="date"
              aria-label="Từ ngày"
              value={customFromDate}
              onChange={(e) => setCustomFromDate(e.target.value)}
              className="h-9 text-xs w-[135px]"
            />
            <span className="text-xs text-muted-foreground">→</span>
            <Input
              type="date"
              aria-label="Đến ngày"
              value={customToDate}
              onChange={(e) => setCustomToDate(e.target.value)}
              className="h-9 text-xs w-[135px]"
            />
          </div>
        )}

        {hasActiveFilters && (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => {
              setSearchTerm("");
              setSelectedWalletId("all");
              setSelectedCategoryId("all");
              setSelectedProjectId("all");
              setSelectedType("all");
              setDateRangePreset("all");
              setCustomFromDate("");
              setCustomToDate("");
            }}
            className="h-9 px-2.5 text-xs text-muted-foreground hover:text-foreground gap-1"
          >
            <X className="h-3.5 w-3.5" />
            <span>Xóa lọc</span>
          </Button>
        )}

        {/* Export CSV Button */}
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() => {
            if (filteredTransactions.length === 0) {
              toast.info("Không có giao dịch nào để xuất CSV.");
              return;
            }
            const resolvedTransactions = filteredTransactions.map((tx) => ({
              ...tx,
              wallet: wallets.find((w) => w.id === tx.wallet_id) || tx.wallet,
              category: categories.find((c) => c.id === tx.category_id) || tx.category,
            }));
            downloadTransactionsCsv(resolvedTransactions);
            toast.success(`Đã xuất ${resolvedTransactions.length} giao dịch ra tệp CSV!`);
          }}
          className="h-9 gap-1.5 text-xs shrink-0"
          title="Xuất danh sách giao dịch đang lọc ra file CSV (mở chuẩn tiếng Việt bằng Excel)"
          aria-label="Xuất danh sách giao dịch ra tệp CSV"
        >
          <Download className="h-3.5 w-3.5" />
          <span className="hidden sm:inline">Xuất CSV</span>
        </Button>

        {/* Add Manual Transaction Button */}
        <Button
          size="sm"
          onClick={openCreateModal}
          className="h-9 gap-1.5 text-xs bg-primary text-primary-foreground shrink-0"
        >
          <Plus className="h-3.5 w-3.5" />
          <span>Thêm giao dịch</span>
        </Button>
      </div>

      {/* 3. Transactions Table */}
      <div className="rounded-xl border bg-card/60 overflow-hidden shadow-xs">
        <div className="overflow-x-auto">
          <table className="w-full text-xs text-left border-collapse">
            <thead>
              <tr className="border-b bg-muted/40 font-semibold text-muted-foreground">
                <th className="py-3 px-4">Thời gian</th>
                <th className="py-3 px-4">Khoản thu / chi</th>
                <th className="py-3 px-4">Ví tiền</th>
                <th className="py-3 px-4">Danh mục</th>
                <th className="py-3 px-4 text-right">Số tiền</th>
                <th className="py-3 px-4 text-center">Biên lai</th>
                <th className="py-3 px-4 text-center">Thao tác</th>
              </tr>
            </thead>
            <tbody className="divide-y">
              {filteredTransactions.length > 0 ? (
                filteredTransactions.map((tx) => {
                  const isIncome = tx.type === "income";
                  const isExpense = tx.type === "expense";
                  const isTransfer = tx.type === "transfer";
                  const liveWallet = wallets.find((w) => w.id === tx.wallet_id) || tx.wallet;
                  const liveCategory = categories.find((c) => c.id === tx.category_id) || tx.category;
                  const liveProject =
                    tx.project || (tx.project_id ? projects.find((p) => p.id === tx.project_id) : null);

                  return (
                    <tr key={tx.id} className="hover:bg-muted/30 transition-colors">
                      {/* Date */}
                      <td className="py-3 px-4 whitespace-nowrap text-muted-foreground">
                        {safeFormatTxDate(tx.transaction_date)}
                      </td>

                      {/* Title & Payee */}
                      <td className="py-3 px-4">
                        <div className="font-semibold text-foreground">
                          {tx.merchant_or_payee || tx.note || "Giao dịch tài chính"}
                        </div>
                        {tx.merchant_or_payee && tx.note && (
                          <div className="text-[11px] text-muted-foreground truncate max-w-xs">
                            {tx.note}
                          </div>
                        )}
                        {liveProject && (
                          <Badge variant="outline" className="text-[10px] mt-0.5 px-1 py-0 h-4 border-blue-500/30 text-blue-500">
                            {liveProject.name}
                          </Badge>
                        )}
                      </td>

                      {/* Wallet */}
                      <td className="py-3 px-4 whitespace-nowrap">
                        <div className="flex items-center gap-1.5">
                          <span
                            className="h-2 w-2 rounded-full shrink-0"
                            style={{ backgroundColor: liveWallet?.color || "#3b82f6" }}
                          />
                          <span className="font-medium text-foreground">
                            {liveWallet?.name || "Ví chính"}
                          </span>
                        </div>
                        {isTransfer && tx.to_wallet && (
                          <div className="text-[10px] text-muted-foreground flex items-center gap-1 mt-0.5">
                            <ArrowRightLeft className="h-3 w-3" />
                            <span>Đến: {tx.to_wallet.name}</span>
                          </div>
                        )}
                      </td>

                      {/* Category */}
                      <td className="py-3 px-4 whitespace-nowrap">
                        {liveCategory ? (
                          <Badge
                            variant="secondary"
                            className="text-[11px] font-normal"
                            style={{ borderLeft: `3px solid ${liveCategory.color || "#6b7280"}` }}
                          >
                            {liveCategory.name}
                          </Badge>
                        ) : (
                          <span className="text-muted-foreground">Chưa phân loại</span>
                        )}
                      </td>

                      {/* Amount */}
                      <td className="py-3 px-4 whitespace-nowrap text-right">
                        <div
                          className={cn(
                            "font-bold",
                            isIncome && "text-emerald-600",
                            isExpense && "text-rose-600",
                            isTransfer && "text-blue-600"
                          )}
                        >
                          {isIncome && "+"}
                          {isExpense && "-"}
                          {isTransfer && "⇄ "}
                          {formatCurrency(Number(tx.amount), tx.currency)}
                        </div>
                        {tx.currency !== "VND" && (
                          <div className="text-[10px] text-muted-foreground">
                            ≈ {formatCurrency(Number(tx.amount_in_vnd), "VND")}
                          </div>
                        )}
                      </td>

                      {/* Receipt */}
                      <td className="py-3 px-4 text-center whitespace-nowrap">
                        {tx.receipt_url && /^https?:\/\//i.test(tx.receipt_url) ? (
                          <a
                            href={tx.receipt_url}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 text-[11px] text-primary hover:underline"
                            title={tx.receipt_file_name || "Xem biên lai"}
                            aria-label={`Xem biên lai ${tx.receipt_file_name || tx.merchant_or_payee || ""}`.trim()}
                          >
                            <FileText className="h-3.5 w-3.5" />
                            <span className="hidden sm:inline">Xem</span>
                          </a>
                        ) : tx.drive_file_id ? (
                          <Badge variant="outline" className="text-[10px] gap-1 border-blue-500/30 text-blue-600">
                            <FileText className="h-3 w-3" />
                            <span>Drive</span>
                          </Badge>
                        ) : (
                          <span className="text-muted-foreground">—</span>
                        )}
                      </td>

                      {/* Actions */}
                      <td className="py-3 px-4 text-center whitespace-nowrap">
                        <div className="inline-flex items-center justify-center gap-1">
                          {!isTransfer && (
                            <Button
                              variant="ghost"
                              size="icon"
                              onClick={() => openEditModal(tx)}
                              className="h-7 w-7 text-muted-foreground hover:text-primary"
                              title="Sửa giao dịch (cập nhật lại số dư ví)"
                              aria-label={`Sửa giao dịch ${tx.merchant_or_payee || tx.note || ""}`.trim()}
                            >
                              <Pencil className="h-3.5 w-3.5" />
                            </Button>
                          )}
                          <Button
                            variant="ghost"
                            size="icon"
                            disabled={deletingTxId === tx.id}
                            onClick={() => handleDeleteClick(tx)}
                            className="h-7 w-7 text-muted-foreground hover:text-rose-500"
                            title="Xóa giao dịch (hoàn lại số dư ví)"
                            aria-label={`Xóa giao dịch ${tx.merchant_or_payee || tx.note || ""}`.trim()}
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </Button>
                        </div>
                      </td>
                    </tr>
                  );
                })
              ) : (
                <tr>
                  <td colSpan={7} className="py-8 text-center text-muted-foreground">
                    Không tìm thấy giao dịch nào phù hợp.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* MANUAL TRANSACTION CREATION & EDITING MODAL */}
      <Dialog
        open={isManualModalOpen}
        onOpenChange={(open) => {
          setIsManualModalOpen(open);
          if (!open) setEditingTx(null);
        }}
      >
        <DialogContent className="sm:max-w-md">
          <form onSubmit={handleManualSubmit} className="space-y-4">
            <DialogHeader>
              <DialogTitle className="flex items-center gap-2">
                {editingTx ? (
                  <Pencil className="h-5 w-5 text-primary" />
                ) : (
                  <Plus className="h-5 w-5 text-primary" />
                )}
                <span>{editingTx ? "Chỉnh Sửa Giao Dịch" : "Thêm Giao Dịch Mới"}</span>
              </DialogTitle>
              <DialogDescription>
                {editingTx
                  ? "Chỉnh sửa thông tin giao dịch. Số dư ví liên kết sẽ được tự động tính toán lại."
                  : "Ghi nhận khoản thu nhập hoặc chi phí với số dư ví tự động điều chỉnh."}
              </DialogDescription>
            </DialogHeader>

            <div className="space-y-3 text-sm">
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1">
                  <Label className="text-xs">Loại giao dịch *</Label>
                  <Select
                    value={manualForm.type}
                    onValueChange={(val) =>
                      setManualForm({
                        ...manualForm,
                        type: val as TransactionType,
                        category_id: null,
                      })
                    }
                  >
                    <SelectTrigger>
                      <SelectValue placeholder="Chọn loại giao dịch" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="expense">Khoản chi (-)</SelectItem>
                      <SelectItem value="income">Khoản thu (+)</SelectItem>
                    </SelectContent>
                  </Select>
                </div>

                <div className="space-y-1">
                  <Label className="text-xs">Ví thanh toán *</Label>
                  <Select
                    value={manualForm.wallet_id}
                    onValueChange={(val) => setManualForm({ ...manualForm, wallet_id: val })}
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

              <div className="grid grid-cols-3 gap-3">
                <div className="col-span-2 space-y-1">
                  <Label htmlFor="manual_amount" className="text-xs">Số tiền *</Label>
                  <Input
                    id="manual_amount"
                    type="number"
                    step="any"
                    min="0.01"
                    placeholder="0"
                    value={manualAmountInput}
                    onChange={(e) => setManualAmountInput(e.target.value)}
                    required
                  />
                </div>

                <div className="space-y-1">
                  <Label className="text-xs">Đơn vị</Label>
                  <Select
                    value={manualForm.currency}
                    onValueChange={(val) => setManualForm({ ...manualForm, currency: val as CurrencyCode })}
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

              <div className="space-y-1">
                <Label className="text-xs">Danh mục chi tiêu</Label>
                <Select
                  value={manualForm.category_id || "none"}
                  onValueChange={(val) => setManualForm({ ...manualForm, category_id: val === "none" ? null : val })}
                >
                  <SelectTrigger>
                    <SelectValue placeholder="Chọn danh mục" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="none">Chưa phân loại</SelectItem>
                    {categories
                      .filter((c) => c.type === manualForm.type)
                      .map((c) => (
                        <SelectItem key={c.id} value={c.id}>
                          {c.name}
                        </SelectItem>
                      ))}
                  </SelectContent>
                </Select>
              </div>

              <div className="space-y-1">
                <Label className="text-xs">Dự án liên kết (Tùy chọn)</Label>
                <Select
                  value={manualForm.project_id || "none"}
                  onValueChange={(val) =>
                    setManualForm({ ...manualForm, project_id: val === "none" ? null : val })
                  }
                >
                  <SelectTrigger>
                    <SelectValue placeholder="Chọn dự án liên kết" />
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

              <div className="space-y-1">
                <Label htmlFor="manual_date" className="text-xs">Ngày &amp; Giờ giao dịch *</Label>
                <Input
                  id="manual_date"
                  type="datetime-local"
                  value={toDatetimeLocalValue(manualForm.transaction_date)}
                  onChange={(e) => {
                    const val = e.target.value;
                    if (!val) return;
                    const parsed = new Date(val);
                    if (!Number.isNaN(parsed.getTime())) {
                      setManualForm({ ...manualForm, transaction_date: parsed.toISOString() });
                    }
                  }}
                  required
                />
              </div>

              <div className="space-y-1">
                <Label htmlFor="merchant_payee" className="text-xs">Đơn vị / Người nhận</Label>
                <Input
                  id="merchant_payee"
                  placeholder="Ví dụ: Highland Coffee, Shopee, Grab..."
                  value={manualForm.merchant_or_payee || ""}
                  onChange={(e) => setManualForm({ ...manualForm, merchant_or_payee: e.target.value })}
                />
              </div>

              <div className="space-y-1">
                <Label htmlFor="manual_note" className="text-xs">Ghi chú chi tiết</Label>
                <Input
                  id="manual_note"
                  placeholder="Ghi chú thêm về giao dịch..."
                  value={manualForm.note || ""}
                  onChange={(e) => setManualForm({ ...manualForm, note: e.target.value })}
                />
              </div>

              {budgetProjection && (
                <div
                  className={cn(
                    "rounded-lg border px-3 py-2 text-xs flex items-start gap-2",
                    budgetProjection.isOver
                      ? "bg-rose-500/10 border-rose-500/30 text-rose-600 dark:text-rose-400"
                      : "bg-amber-500/10 border-amber-500/30 text-amber-600 dark:text-amber-400"
                  )}
                >
                  <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />
                  <div>
                    <p className="font-semibold">
                      {budgetProjection.isOver
                        ? `Vượt ngân sách "${budgetProjection.categoryName}" (${budgetProjection.pct}%)!`
                        : `Sắp chạm trần ngân sách "${budgetProjection.categoryName}" (${budgetProjection.pct}%)`}
                    </p>
                    <p className="text-[11px] opacity-90">
                      Dự kiến chi tháng: {formatCurrency(budgetProjection.projectedVnd, "VND")} /{" "}
                      {formatCurrency(budgetProjection.limitVnd, "VND")}
                    </p>
                  </div>
                </div>
              )}
            </div>

            <DialogFooter className="pt-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => {
                  setIsManualModalOpen(false);
                  setEditingTx(null);
                }}
              >
                Hủy
              </Button>
              <Button
                type="submit"
                disabled={isSubmittingManual}
                size="sm"
                className="bg-primary text-primary-foreground"
              >
                {isSubmittingManual
                  ? "Đang lưu..."
                  : editingTx
                    ? "Cập nhật giao dịch"
                    : "Lưu giao dịch"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* GOOGLE DRIVE SAFE DELETE CONFIRMATION MODAL */}
      <DriveDeleteConfirmModal
        isOpen={driveDeleteModalState.isOpen}
        onOpenChange={(open) => setDriveDeleteModalState((prev) => ({ ...prev, isOpen: open }))}
        entityTypeLabel="Giao dịch tài chính"
        entityTitle={driveDeleteModalState.title}
        attachedFiles={driveDeleteModalState.files}
        isDeleting={Boolean(deletingTxId)}
        onConfirm={handleConfirmDriveDelete}
      />
    </div>
  );
}
