"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { addMonths, format } from "date-fns";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Badge } from "@/components/ui/badge";
import {
  readWorkspaceUiState,
  saveWorkspaceUiState,
} from "@/lib/cache/workspace-cache";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { toast } from "sonner";
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  Copy,
  ExternalLink,
  Eye,
  EyeOff,
  FileSpreadsheet,
  KeyRound,
  Layers,
  Link2,
  Loader2,
  MessageCircle,
  Plus,
  Receipt,
  RefreshCw,
  RotateCw,
  Search,
  Sparkles,
  Users,
  Wallet as WalletIcon,
} from "lucide-react";
import type {
  ExpiryAlertLevel,
  FamilyGroupRow,
  PaymentHistoryRow,
  SheetConnectionConfig,
  SheetCustomerRow,
  SheetsSyncPayload,
} from "../types";
import {
  DEFAULT_ZALO_REMINDER_TEMPLATE,
  buildZaloUrl,
  classifyExpiryAlert,
  computeDaysRemaining,
  extractSpreadsheetId,
  formatVietnameseDate,
  formatVndCurrency,
  isValidAppsScriptUrl,
  parseVndNumber,
  renderZaloReminderMessage,
} from "../utils/sheet-parser";
import { buildFamilyAppsScriptCode } from "../utils/apps-script-template";
import { useI18n } from "@/lib/i18n/locale-store";
import { buildEmptySheetsPayload } from "../demo-seed";
import { isLocalDemoMode } from "@/lib/demo-mode";
import {
  DEMO_STORAGE_KEYS,
  peekStoredItem,
  setStoredItem,
} from "@/lib/offline/local-persistence";
import { BASELINE_RATES_TO_VND } from "@/lib/currency/exchange-rate";
import {
  createTransactionAction,
  getWalletsAction,
} from "@/features/finance/actions";
import type { CurrencyCode, Wallet } from "@/types/database.types";

const CONFIG_STORAGE_KEY = "workspace_family_sheet_config_v1";
const CACHE_STORAGE_KEY = "workspace_family_sheet_cache_v1";

const DEFAULT_CONFIG: SheetConnectionConfig = {
  spreadsheetUrl: "",
  spreadsheetId: "",
  appsScriptUrl: "",
  appsScriptSecret: "",
  zaloTemplate: DEFAULT_ZALO_REMINDER_TEMPLATE,
  preferSheetMessage: true,
  defaultReceivingAccount: "",
  syncFinanceOnRenew: true,
};

type CustomerFilterChip = "all" | "urgent" | "upcoming" | "overdue" | "active";

function maskPhone(raw: string): string {
  const clean = raw.trim();
  if (!clean) return "Chưa có";
  if (clean.length <= 4) return "••••";
  return `••••••${clean.slice(-4)}`;
}

function maskEmail(raw: string): string {
  const clean = raw.trim();
  if (!clean) return "—";
  const parts = clean.split("@");
  if (parts.length !== 2) return clean;
  const [local, domain] = parts;
  const prefix = local.slice(0, Math.min(2, local.length));
  return `${prefix}***@${domain}`;
}

async function copyToClipboard(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // fallback below
  }
  try {
    const el = document.createElement("textarea");
    el.value = text;
    el.setAttribute("readonly", "");
    el.style.position = "fixed";
    el.style.opacity = "0";
    document.body.appendChild(el);
    el.select();
    const ok = document.execCommand("copy");
    document.body.removeChild(el);
    return ok;
  } catch {
    return false;
  }
}

function getAlertBadge(level: ExpiryAlertLevel, daysRemaining: number | null, fallbackText: string) {
  if (level === "overdue") {
    const label =
      daysRemaining !== null
        ? `Quá hạn ${Math.abs(daysRemaining)} ngày`
        : fallbackText || "Quá hạn";
    return (
      <Badge variant="destructive" className="text-[10px] px-2 py-0.5 whitespace-nowrap">
        {label}
      </Badge>
    );
  }
  if (level === "due_soon") {
    const label =
      daysRemaining === 0
        ? "Hết hạn hôm nay"
        : daysRemaining !== null
          ? `Còn ${daysRemaining} ngày`
          : fallbackText || "Sắp hết hạn";
    return (
      <Badge className="text-[10px] px-2 py-0.5 whitespace-nowrap bg-amber-500/15 text-amber-700 dark:text-amber-300 border border-amber-500/30 hover:bg-amber-500/20">
        {label}
      </Badge>
    );
  }
  if (level === "upcoming") {
    const label =
      daysRemaining !== null ? `Còn ${daysRemaining} ngày` : fallbackText || "Còn < 7 ngày";
    return (
      <Badge className="text-[10px] px-2 py-0.5 whitespace-nowrap bg-sky-500/15 text-sky-700 dark:text-sky-300 border border-sky-500/30 hover:bg-sky-500/20">
        {label}
      </Badge>
    );
  }
  if (level === "active") {
    const label =
      daysRemaining !== null ? `Còn ${daysRemaining} ngày` : fallbackText || "Còn hạn";
    return (
      <Badge className="text-[10px] px-2 py-0.5 whitespace-nowrap bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border border-emerald-500/30 hover:bg-emerald-500/20">
        {label}
      </Badge>
    );
  }
  return (
    <Badge variant="secondary" className="text-[10px] px-2 py-0.5 whitespace-nowrap">
      {fallbackText || "Chưa rõ hạn"}
    </Badge>
  );
}

const ALERT_SORT_PRIORITY: Record<ExpiryAlertLevel, number> = {
  overdue: 0,
  due_soon: 1,
  upcoming: 2,
  unknown: 3,
  active: 4,
};

export function SheetsManagerWorkspace() {
  const { t } = useI18n();
  const [config, setConfig] = useState<SheetConnectionConfig>(DEFAULT_CONFIG);
  const [data, setData] = useState<SheetsSyncPayload>(() => buildEmptySheetsPayload());
  const [activeTab, setActiveTab] = useState("customers");
  const tabHydratedRef = useRef(false);

  useEffect(() => {
    const saved = readWorkspaceUiState<string>(null, "sheets_tab");
    if (saved && ["customers", "family", "history", "connect"].includes(saved)) {
      setActiveTab(saved);
    }
    tabHydratedRef.current = true;
  }, []);

  useEffect(() => {
    if (!tabHydratedRef.current) return;
    saveWorkspaceUiState(null, "sheets_tab", activeTab);
  }, [activeTab]);
  const [isSyncing, setIsSyncing] = useState(false);
  const [hideSensitive, setHideSensitive] = useState(true);

  // Filters
  const [searchTerm, setSearchTerm] = useState("");
  const [filterChip, setFilterChip] = useState<CustomerFilterChip>("all");
  const [selectedGroupFilter, setSelectedGroupFilter] = useState<string>("all");
  const [historySearch, setHistorySearch] = useState("");

  // Renew modal
  const [renewTarget, setRenewTarget] = useState<SheetCustomerRow | null>(null);
  const [renewMonths, setRenewMonths] = useState(1);
  const [renewPriceVnd, setRenewPriceVnd] = useState("50000");
  const [renewStartDate, setRenewStartDate] = useState(() => formatVietnameseDate(new Date()));
  const [renewAccount, setRenewAccount] = useState("");
  const [renewNotes, setRenewNotes] = useState("");
  const [renewRecordFinance, setRenewRecordFinance] = useState(true);
  const [isRenewSubmitting, setIsRenewSubmitting] = useState(false);

  // Add customer modal
  const [addModalOpen, setAddModalOpen] = useState(false);
  const [newCustomerGroup, setNewCustomerGroup] = useState("");
  const [newCustomerCode, setNewCustomerCode] = useState("");
  const [newCustomerName, setNewCustomerName] = useState("");
  const [newCustomerZalo, setNewCustomerZalo] = useState("");
  const [newCustomerEmail, setNewCustomerEmail] = useState("");
  const [newCustomerSource, setNewCustomerSource] = useState("Trực tiếp (FB/Zalo)");
  const [newCustomerStart, setNewCustomerStart] = useState(() => formatVietnameseDate(new Date()));
  const [newCustomerMonths, setNewCustomerMonths] = useState(1);
  const [newCustomerPrice, setNewCustomerPrice] = useState("50000");
  const [newCustomerNotes, setNewCustomerNotes] = useState("");
  const [isAddSubmitting, setIsAddSubmitting] = useState(false);

  const [statusUpdatingRow, setStatusUpdatingRow] = useState<number | null>(null);
  const [copiedSecretCode, setCopiedSecretCode] = useState(false);

  const runSyncWithConfig = async (
    targetConfig: SheetConnectionConfig,
    silent = false
  ): Promise<boolean> => {
    const has2Way = Boolean(
      targetConfig.appsScriptUrl.trim() && targetConfig.appsScriptSecret.trim()
    );
    const hasLink = Boolean(extractSpreadsheetId(targetConfig.spreadsheetUrl));
    if (!has2Way && !hasLink) {
      if (!silent) {
        toast.info("Chưa có Link Google Sheet — hãy dán link Sheet ở tab Kết nối.");
      }
      return false;
    }

    setIsSyncing(true);
    try {
      const res = await fetch("/api/sheets/sync", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "sync",
          spreadsheetUrlOrId: targetConfig.spreadsheetUrl,
          appsScriptUrl: targetConfig.appsScriptUrl,
          appsScriptSecret: targetConfig.appsScriptSecret,
        }),
      });
      const json = (await res.json()) as {
        success?: boolean;
        error?: string;
        data?: SheetsSyncPayload;
      };
      if (!res.ok || !json.success || !json.data) {
        if (!silent) {
          toast.error(json.error || "Không thể đồng bộ Google Sheet.");
        }
        return false;
      }

      setData(json.data);
      try {
        window.localStorage.setItem(CACHE_STORAGE_KEY, JSON.stringify(json.data));
      } catch {
        // ignore storage quota errors
      }
      if (!silent) {
        toast.success(
          `Đã đồng bộ ${json.data.customers.length} khách hàng & ${json.data.familyGroups.length} nhóm Family!`
        );
      }
      return true;
    } catch {
      if (!silent) {
        toast.error("Lỗi kết nối khi đồng bộ Google Sheet.");
      }
      return false;
    } finally {
      setIsSyncing(false);
    }
  };

  // Hydrate saved config & cached data on client mount
  useEffect(() => {
    let loadedConfig = DEFAULT_CONFIG;
    try {
      const rawCfg = window.localStorage.getItem(CONFIG_STORAGE_KEY);
      if (rawCfg) {
        loadedConfig = { ...DEFAULT_CONFIG, ...JSON.parse(rawCfg) };
        setConfig(loadedConfig);
        setRenewRecordFinance(loadedConfig.syncFinanceOnRenew);
      }
      const rawCache = window.localStorage.getItem(CACHE_STORAGE_KEY);
      if (rawCache) {
        const parsedCache = JSON.parse(rawCache) as SheetsSyncPayload;
        if (parsedCache && parsedCache.mode !== "demo" && Array.isArray(parsedCache.customers)) {
          setData(parsedCache);
        }
      }
    } catch {
      // ignore storage errors
    }

    if (
      loadedConfig.spreadsheetUrl.trim() ||
      (loadedConfig.appsScriptUrl.trim() && loadedConfig.appsScriptSecret.trim())
    ) {
      void runSyncWithConfig(loadedConfig, true);
    }
  }, []);

  const persistConfig = (next: SheetConnectionConfig) => {
    setConfig(next);
    try {
      window.localStorage.setItem(CONFIG_STORAGE_KEY, JSON.stringify(next));
    } catch {
      // ignore
    }
  };

  const persistDataCache = (next: SheetsSyncPayload) => {
    setData(next);
    try {
      window.localStorage.setItem(CACHE_STORAGE_KEY, JSON.stringify(next));
    } catch {
      // ignore
    }
  };

  const metrics = useMemo(() => {
    const overdueCount = data.customers.filter((c) => c.expiryAlert === "overdue").length;
    const dueSoonCount = data.customers.filter((c) => c.expiryAlert === "due_soon").length;
    const urgentCount = overdueCount + dueSoonCount;
    const totalCapacity = data.familyGroups.reduce((sum, g) => sum + g.capacitySlots, 0);
    const totalUsed = data.familyGroups.reduce((sum, g) => sum + g.usedSlots, 0);
    const totalEmpty = Math.max(0, totalCapacity - totalUsed);
    const expectedRevenue = data.familyGroups.reduce((sum, g) => sum + g.expectedRevenueVnd, 0);
    return {
      overdueCount,
      dueSoonCount,
      urgentCount,
      totalCustomers: data.customers.length,
      totalCapacity,
      totalUsed,
      totalEmpty,
      expectedRevenue,
    };
  }, [data]);

  const sortedAndFilteredCustomers = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return [...data.customers]
      .filter((c) => {
        if (selectedGroupFilter !== "all" && c.groupCode !== selectedGroupFilter) {
          return false;
        }
        if (filterChip === "urgent") {
          if (c.expiryAlert !== "overdue" && c.expiryAlert !== "due_soon") return false;
        } else if (filterChip === "upcoming") {
          if (c.expiryAlert !== "due_soon" && c.expiryAlert !== "upcoming") return false;
        } else if (filterChip === "overdue") {
          if (c.expiryAlert !== "overdue") return false;
        } else if (filterChip === "active") {
          if (c.expiryAlert !== "active") return false;
        }

        if (!q) return true;
        return (
          c.fullName.toLowerCase().includes(q) ||
          c.customerCode.toLowerCase().includes(q) ||
          c.zaloContact.toLowerCase().includes(q) ||
          c.memberEmail.toLowerCase().includes(q) ||
          c.groupCode.toLowerCase().includes(q) ||
          c.service.toLowerCase().includes(q)
        );
      })
      .sort((a, b) => {
        const pa = ALERT_SORT_PRIORITY[a.expiryAlert];
        const pb = ALERT_SORT_PRIORITY[b.expiryAlert];
        if (pa !== pb) return pa - pb;
        const da = a.daysRemaining ?? 9999;
        const db = b.daysRemaining ?? 9999;
        return da - db;
      });
  }, [data.customers, searchTerm, filterChip, selectedGroupFilter]);

  const filteredHistory = useMemo(() => {
    const q = historySearch.trim().toLowerCase();
    if (!q) return data.paymentHistory;
    return data.paymentHistory.filter(
      (h) =>
        h.customerName.toLowerCase().includes(q) ||
        h.customerCode.toLowerCase().includes(q) ||
        h.txCode.toLowerCase().includes(q) ||
        h.groupCode.toLowerCase().includes(q) ||
        h.service.toLowerCase().includes(q)
    );
  }, [data.paymentHistory, historySearch]);

  const totalHistoryVnd = useMemo(
    () => filteredHistory.reduce((sum, h) => sum + h.amountVnd, 0),
    [filteredHistory]
  );

  const is2WayReady = Boolean(
    isValidAppsScriptUrl(config.appsScriptUrl) && config.appsScriptSecret.trim()
  );

  const effectiveBankAccount =
    config.defaultReceivingAccount.trim() ||
    data.catalog.receivingAccounts[0] ||
    "";

  const handleCopyReminder = async (customer: SheetCustomerRow) => {
    const msg = renderZaloReminderMessage(
      customer,
      config.zaloTemplate,
      effectiveBankAccount,
      config.preferSheetMessage
    );
    const copied = await copyToClipboard(msg);
    if (copied) {
      toast.success(`Đã sao chép tin nhắn nhắc cho ${customer.fullName}!`);
    } else {
      toast.error("Trình duyệt không cho phép sao chép tự động.");
    }
  };

  const handleOpenZaloAndCopy = async (customer: SheetCustomerRow) => {
    const msg = renderZaloReminderMessage(
      customer,
      config.zaloTemplate,
      effectiveBankAccount,
      config.preferSheetMessage
    );
    const copied = await copyToClipboard(msg);
    const zaloUrl = buildZaloUrl(customer.zaloContact);
    if (zaloUrl) {
      window.open(zaloUrl, "_blank", "noopener,noreferrer");
      toast.success(
        copied
          ? `Đã copy mẫu tin & mở Zalo của ${customer.fullName} (chỉ cần Ctrl+V / Dán để gửi)!`
          : `Đang mở Zalo của ${customer.fullName}...`
      );
    } else {
      toast.warning("Khách hàng chưa có số điện thoại Zalo hợp lệ.");
    }
  };

  const handleUpdateCustomerStatus = async (
    customer: SheetCustomerRow,
    nextStatus: string
  ) => {
    setStatusUpdatingRow(customer.rowNumber);
    try {
      if (is2WayReady) {
        const res = await fetch("/api/sheets/sync", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            action: "update_status",
            appsScriptUrl: config.appsScriptUrl,
            appsScriptSecret: config.appsScriptSecret,
            payload: {
              rowNumber: customer.rowNumber,
              processingStatus: nextStatus,
            },
          }),
        });
        const json = (await res.json()) as { success?: boolean; error?: string };
        if (!res.ok || !json.success) {
          toast.error(json.error || "Không thể cập nhật trạng thái lên Sheet.");
          return;
        }
      }

      persistDataCache({
        ...data,
        customers: data.customers.map((c) =>
          c.rowNumber === customer.rowNumber && c.customerCode === customer.customerCode
            ? { ...c, processingStatus: nextStatus }
            : c
        ),
      });
      toast.success(
        is2WayReady
          ? `Đã cập nhật trạng thái "${nextStatus}" lên Google Sheet!`
          : `Đã cập nhật trạng thái "${nextStatus}" (cục bộ).`
      );
    } catch {
      toast.error("Lỗi khi cập nhật trạng thái khách hàng.");
    } finally {
      setStatusUpdatingRow(null);
    }
  };

  const openRenewModal = (customer: SheetCustomerRow) => {
    setRenewTarget(customer);
    setRenewMonths(Math.max(1, customer.cycleMonths || 1));
    setRenewPriceVnd(String(customer.priceVnd || 50000));
    setRenewStartDate(formatVietnameseDate(new Date()));
    setRenewAccount(effectiveBankAccount);
    setRenewNotes("");
    setRenewRecordFinance(config.syncFinanceOnRenew);
  };

  const recordRevenueToFinanceModule = async (
    customer: SheetCustomerRow,
    amountVnd: number,
    months: number
  ) => {
    if (amountVnd <= 0) return;
    const nowIso = new Date().toISOString();
    const note = `Gia hạn ${customer.service} (${customer.groupCode}) - ${months} tháng`;

    if (isLocalDemoMode()) {
      const wallets = peekStoredItem<Wallet[]>(DEMO_STORAGE_KEYS.FINANCE_WALLETS, []);
      const targetWallet = wallets.find((w) => w.is_default) || wallets[0];
      const existingTxs = peekStoredItem<Record<string, unknown>[]>(
        DEMO_STORAGE_KEYS.FINANCE_TRANSACTIONS,
        []
      );
      const newTx = {
        id: `tx-sheet-${Date.now()}`,
        user_id: "demo-user-id",
        wallet_id: targetWallet?.id || "w-vcb",
        category_id: null,
        type: "income",
        amount: amountVnd,
        currency: "VND",
        exchange_rate_to_vnd: 1,
        amount_in_vnd: amountVnd,
        merchant_or_payee: customer.fullName,
        note,
        transaction_date: nowIso,
        is_split: false,
        created_at: nowIso,
        updated_at: nowIso,
      };
      setStoredItem(
        DEMO_STORAGE_KEYS.FINANCE_TRANSACTIONS,
        [newTx, ...(Array.isArray(existingTxs) ? existingTxs : [])],
        true
      );
      if (targetWallet && wallets.length > 0) {
        const walletRate =
          BASELINE_RATES_TO_VND[targetWallet.currency as CurrencyCode] ?? 1;
        const deltaInWallet = amountVnd / walletRate;
        setStoredItem(
          DEMO_STORAGE_KEYS.FINANCE_WALLETS,
          wallets.map((w) =>
            w.id === targetWallet.id
              ? {
                  ...w,
                  balance: Number((Number(w.balance) + deltaInWallet).toFixed(2)),
                  updated_at: nowIso,
                }
              : w
          ),
          true
        );
      }
      toast.success(`Đã ghi thu ${formatVndCurrency(amountVnd)} vào module Tài chính!`);
      return;
    }

    try {
      const walletsRes = await getWalletsAction();
      const walletsList = walletsRes.success && walletsRes.wallets ? walletsRes.wallets : [];
      const targetWallet = walletsList.find((w) => w.is_default) || walletsList[0];
      if (!targetWallet) {
        toast.info("Chưa có ví trong /finance để tự ghi nhận giao dịch thu.");
        return;
      }
      const txRes = await createTransactionAction({
        wallet_id: targetWallet.id,
        type: "income",
        amount: amountVnd,
        currency: "VND",
        merchant_or_payee: customer.fullName,
        note,
        transaction_date: nowIso,
      });
      if (txRes.success) {
        toast.success(`Đã ghi thu ${formatVndCurrency(amountVnd)} vào module Tài chính!`);
      } else {
        toast.info(
          txRes.error ||
            "Đã gia hạn khách nhưng chưa ghi sang Tài chính (hãy mở khóa PIN /finance trước)."
        );
      }
    } catch {
      toast.info("Đã gia hạn khách, nhưng không thể tự đồng bộ sang module Tài chính.");
    }
  };

  const handleSubmitRenew = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!renewTarget) return;

    const amount = parseVndNumber(renewPriceVnd);
    if (amount < 0) {
      toast.error("Số tiền gia hạn không hợp lệ.");
      return;
    }

    setIsRenewSubmitting(true);
    const txCode = `GH-${Date.now().toString().slice(-6)}`;
    try {
      if (is2WayReady) {
        const res = await fetch("/api/sheets/sync", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            action: "renew_customer",
            appsScriptUrl: config.appsScriptUrl,
            appsScriptSecret: config.appsScriptSecret,
            payload: {
              rowNumber: renewTarget.rowNumber,
              customerCode: renewTarget.customerCode,
              customerName: renewTarget.fullName,
              groupCode: renewTarget.groupCode,
              service: renewTarget.service,
              sourceOrCtv: renewTarget.sourceOrCtv,
              startOrRenewDate: renewStartDate,
              cycleMonths: renewMonths,
              priceVnd: amount,
              processingStatus: "Đã gia hạn",
              receivingAccount: renewAccount,
              notes: renewNotes || renewTarget.notes,
              txCode,
              txType: "Gia hạn",
              recordPayment: true,
              paymentNotes: renewNotes || "Gia hạn từ Kayden Base",
            },
          }),
        });
        const json = (await res.json()) as { success?: boolean; error?: string };
        if (!res.ok || !json.success) {
          toast.error(json.error || "Không thể ghi gia hạn lên Google Sheet.");
          return;
        }
        await runSyncWithConfig(config, true);
      } else {
        const nextDue = formatVietnameseDate(addMonths(new Date(), renewMonths));
        const nextDays = computeDaysRemaining(nextDue);
        const newHist: PaymentHistoryRow = {
          rowNumber: data.paymentHistory.length + 2,
          txCode,
          paymentDate: renewStartDate,
          monthYear: format(new Date(), "MM/yyyy"),
          customerCode: renewTarget.customerCode,
          customerName: renewTarget.fullName,
          groupCode: renewTarget.groupCode,
          service: renewTarget.service,
          txType: "Gia hạn",
          months: renewMonths,
          amountVnd: amount,
          receivingAccount: renewAccount,
          sourceOrCtv: renewTarget.sourceOrCtv,
          ctvCommissionVnd: 0,
          notes: renewNotes || "Gia hạn từ Kayden Base",
        };
        persistDataCache({
          ...data,
          customers: data.customers.map((c) =>
            c.rowNumber === renewTarget.rowNumber && c.customerCode === renewTarget.customerCode
              ? {
                  ...c,
                  startOrRenewDate: renewStartDate,
                  cycleMonths: renewMonths,
                  dueDate: nextDue,
                  daysRemaining: nextDays,
                  expiryAlert: classifyExpiryAlert(nextDays, "Còn hạn"),
                  expiryAlertText: "Còn hạn",
                  priceVnd: amount,
                  processingStatus: "Đã gia hạn",
                  notes: renewNotes || c.notes,
                }
              : c
          ),
          paymentHistory: [newHist, ...data.paymentHistory],
        });
      }

      if (renewRecordFinance) {
        await recordRevenueToFinanceModule(renewTarget, amount, renewMonths);
      }

      toast.success(
        is2WayReady
          ? `Đã gia hạn +${renewMonths} tháng cho ${renewTarget.fullName} trên Google Sheet!`
          : `Đã gia hạn +${renewMonths} tháng cho ${renewTarget.fullName} (chế độ cục bộ — gắn Apps Script để ghi thẳng lên Sheet).`
      );
      setRenewTarget(null);
    } catch {
      toast.error("Lỗi khi xử lý gia hạn khách hàng.");
    } finally {
      setIsRenewSubmitting(false);
    }
  };

  const openAddCustomerModal = (presetGroup?: FamilyGroupRow) => {
    const fallbackGroup = presetGroup || data.familyGroups[0];
    const groupCode = fallbackGroup?.groupCode || "";
    const existingInGroup = data.customers.filter((c) => c.groupCode === groupCode).length;
    setNewCustomerGroup(groupCode);
    setNewCustomerCode(groupCode ? `${groupCode}-${existingInGroup + 1}` : "");
    setNewCustomerName("");
    setNewCustomerZalo("");
    setNewCustomerEmail("");
    setNewCustomerSource(data.catalog.sources[0] || "Trực tiếp (FB/Zalo)");
    setNewCustomerStart(formatVietnameseDate(new Date()));
    setNewCustomerMonths(1);
    setNewCustomerPrice("50000");
    setNewCustomerNotes("");
    setAddModalOpen(true);
  };

  const handleSubmitAddCustomer = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newCustomerName.trim()) {
      toast.error("Vui lòng nhập tên khách hàng.");
      return;
    }
    const price = parseVndNumber(newCustomerPrice);
    const matchedGroup = data.familyGroups.find((g) => g.groupCode === newCustomerGroup);

    setIsAddSubmitting(true);
    try {
      if (is2WayReady) {
        const res = await fetch("/api/sheets/sync", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            action: "add_customer",
            appsScriptUrl: config.appsScriptUrl,
            appsScriptSecret: config.appsScriptSecret,
            payload: {
              customerCode: newCustomerCode.trim(),
              fullName: newCustomerName.trim(),
              zaloContact: newCustomerZalo.trim(),
              memberEmail: newCustomerEmail.trim(),
              groupCode: newCustomerGroup,
              sourceOrCtv: newCustomerSource,
              startOrRenewDate: newCustomerStart,
              cycleMonths: newCustomerMonths,
              priceVnd: price,
              processingStatus: "Còn hạn",
              notes: newCustomerNotes.trim(),
            },
          }),
        });
        const json = (await res.json()) as { success?: boolean; error?: string };
        if (!res.ok || !json.success) {
          toast.error(json.error || "Không thể thêm khách lên Google Sheet.");
          return;
        }
        await runSyncWithConfig(config, true);
      } else {
        const nextDue = formatVietnameseDate(addMonths(new Date(), newCustomerMonths));
        const nextDays = computeDaysRemaining(nextDue);
        const created: SheetCustomerRow = {
          rowNumber: data.customers.length + 2,
          customerCode: newCustomerCode.trim() || `KH-${Date.now().toString().slice(-4)}`,
          fullName: newCustomerName.trim(),
          zaloContact: newCustomerZalo.trim(),
          memberEmail: newCustomerEmail.trim(),
          groupCode: newCustomerGroup,
          service: matchedGroup?.service || data.catalog.services[0] || "Google One",
          region: matchedGroup?.region || "Việt Nam",
          sourceOrCtv: newCustomerSource,
          startOrRenewDate: newCustomerStart,
          cycleMonths: newCustomerMonths,
          dueDate: nextDue,
          daysRemaining: nextDays,
          expiryAlert: classifyExpiryAlert(nextDays, "Còn hạn"),
          expiryAlertText: "Còn hạn",
          priceVnd: price,
          processingStatus: "Còn hạn",
          familyRule12m: "Đủ điều kiện (0 lần/12T)",
          reminderMessage: "",
          notes: newCustomerNotes.trim(),
        };
        persistDataCache({
          ...data,
          customers: [created, ...data.customers],
        });
      }

      toast.success(
        is2WayReady
          ? `Đã thêm khách "${newCustomerName.trim()}" lên Google Sheet!`
          : `Đã thêm khách "${newCustomerName.trim()}" (cục bộ).`
      );
      setAddModalOpen(false);
    } catch {
      toast.error("Lỗi khi thêm khách hàng mới.");
    } finally {
      setIsAddSubmitting(false);
    }
  };

  const handleSaveAndSyncConnection = async (e: React.FormEvent) => {
    e.preventDefault();
    const extractedId = extractSpreadsheetId(config.spreadsheetUrl) || "";
    const nextConfig: SheetConnectionConfig = {
      ...config,
      spreadsheetId: extractedId,
    };
    persistConfig(nextConfig);
    await runSyncWithConfig(nextConfig, false);
  };

  const handleGenerateRandomSecret = () => {
    const bytes = new Uint8Array(16);
    crypto.getRandomValues(bytes);
    const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
    persistConfig({ ...config, appsScriptSecret: hex });
    toast.success("Đã tạo mã API Secret mới!");
  };

  const appsScriptSnippet = useMemo(
    () => buildFamilyAppsScriptCode(config.appsScriptSecret.trim() || undefined),
    [config.appsScriptSecret]
  );

  const previewSampleCustomer = data.customers[0];
  const templatePreviewText = previewSampleCustomer
    ? renderZaloReminderMessage(
        previewSampleCustomer,
        config.zaloTemplate,
        effectiveBankAccount,
        false
      )
    : "";

  return (
    <div className="space-y-6 max-w-7xl mx-auto">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div className="space-y-1 min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-2xl sm:text-3xl font-bold tracking-tight flex items-center gap-2">
              <FileSpreadsheet className="h-6 w-6 text-emerald-600 dark:text-emerald-400 shrink-0" />
              <span>{t.pages.sheets.title}</span>
            </h1>
            {data.mode === "apps_script_2way" ? (
              <Badge className="text-[11px] bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border border-emerald-500/30 whitespace-nowrap shrink-0">
                Đồng bộ 2 chiều (Apps Script)
              </Badge>
            ) : data.mode === "readonly_sheet" ? (
              <Badge className="text-[11px] bg-sky-500/15 text-sky-700 dark:text-sky-300 border border-sky-500/30 whitespace-nowrap shrink-0">
                Chỉ đọc Google Sheet
              </Badge>
            ) : (
              <Badge variant="secondary" className="text-[11px] whitespace-nowrap shrink-0">
                Chưa kết nối Sheet
              </Badge>
            )}
          </div>
          <p className="text-xs sm:text-sm text-muted-foreground">
            Theo dõi kho Family Slots, lọc khách sắp hết hạn, nhắn nhắc Zalo 1 chạm và gia hạn đồng bộ 2 chiều với Google Sheet.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => setHideSensitive((v) => !v)}
            className="gap-1.5 text-xs"
          >
            {hideSensitive ? <Eye className="h-3.5 w-3.5" /> : <EyeOff className="h-3.5 w-3.5" />}
            <span>{hideSensitive ? "Hiện SĐT/Email" : "Ẩn SĐT/Email"}</span>
          </Button>

          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => {
              if (!config.spreadsheetUrl.trim() && !is2WayReady) {
                setActiveTab("connect");
                toast.info("Hãy dán Link Google Sheet của bạn ở tab Kết nối.");
                return;
              }
              void runSyncWithConfig(config, false);
            }}
            disabled={isSyncing}
            className="gap-1.5 text-xs"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${isSyncing ? "animate-spin" : ""}`} />
            <span>{isSyncing ? "Đang đồng bộ..." : "Đồng bộ ngay"}</span>
          </Button>

          {config.spreadsheetUrl.trim() && (
            <Button asChild variant="outline" size="sm" className="gap-1.5 text-xs">
              <a
                href={config.spreadsheetUrl}
                target="_blank"
                rel="noopener noreferrer"
              >
                <ExternalLink className="h-3.5 w-3.5" />
                <span>Mở Sheet</span>
              </a>
            </Button>
          )}
        </div>
      </div>

      {/* 4 KPI Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <button
          type="button"
          onClick={() => {
            setActiveTab("customers");
            setFilterChip("urgent");
          }}
          className="text-left p-4 rounded-xl border bg-card hover:border-amber-500/50 transition-colors shadow-xs space-y-1"
        >
          <div className="flex items-center justify-between text-xs font-semibold text-amber-600 dark:text-amber-400">
            <span>Cần nhắc Zalo (≤3N)</span>
            <AlertTriangle className="h-4 w-4 shrink-0" />
          </div>
          <p className="text-2xl font-bold text-foreground">{metrics.urgentCount}</p>
          <p className="text-[11px] text-muted-foreground">
            {metrics.overdueCount} quá hạn • {metrics.dueSoonCount} sắp đến hạn
          </p>
        </button>

        <button
          type="button"
          onClick={() => {
            setActiveTab("customers");
            setFilterChip("all");
          }}
          className="text-left p-4 rounded-xl border bg-card hover:border-primary/50 transition-colors shadow-xs space-y-1"
        >
          <div className="flex items-center justify-between text-xs font-semibold text-primary">
            <span>Tổng khách hàng</span>
            <Users className="h-4 w-4 shrink-0" />
          </div>
          <p className="text-2xl font-bold text-foreground">{metrics.totalCustomers}</p>
          <p className="text-[11px] text-muted-foreground">
            Trên {data.familyGroups.length} nhóm Family
          </p>
        </button>

        <button
          type="button"
          onClick={() => setActiveTab("family")}
          className="text-left p-4 rounded-xl border bg-card hover:border-emerald-500/50 transition-colors shadow-xs space-y-1"
        >
          <div className="flex items-center justify-between text-xs font-semibold text-emerald-600 dark:text-emerald-400">
            <span>Kho Slot Family</span>
            <Layers className="h-4 w-4 shrink-0" />
          </div>
          <p className="text-2xl font-bold text-foreground">
            {metrics.totalUsed}/{metrics.totalCapacity}
          </p>
          <p className="text-[11px] text-muted-foreground">
            Còn {metrics.totalEmpty} slot trống
          </p>
        </button>

        <button
          type="button"
          onClick={() => setActiveTab("history")}
          className="text-left p-4 rounded-xl border bg-card hover:border-blue-500/50 transition-colors shadow-xs space-y-1"
        >
          <div className="flex items-center justify-between text-xs font-semibold text-blue-600 dark:text-blue-400">
            <span>Doanh thu dự kiến</span>
            <WalletIcon className="h-4 w-4 shrink-0" />
          </div>
          <p className="text-xl sm:text-2xl font-bold text-foreground truncate">
            {formatVndCurrency(metrics.expectedRevenue)}
          </p>
          <p className="text-[11px] text-muted-foreground">Mỗi tháng từ kho nhóm</p>
        </button>
      </div>

      {/* Main Workspace Tabs */}
      <Tabs value={activeTab} onValueChange={setActiveTab} className="space-y-4">
        <TabsList className="grid grid-cols-2 sm:grid-cols-4 h-auto p-1 gap-1 bg-muted/60">
          <TabsTrigger value="customers" className="py-2 px-2 text-xs font-semibold gap-1.5">
            <MessageCircle className="h-3.5 w-3.5 shrink-0" />
            <span className="truncate">Khách hàng &amp; Zalo</span>
          </TabsTrigger>
          <TabsTrigger value="family" className="py-2 px-2 text-xs font-semibold gap-1.5">
            <Layers className="h-3.5 w-3.5 shrink-0" />
            <span className="truncate">Kho Family ({data.familyGroups.length})</span>
          </TabsTrigger>
          <TabsTrigger value="history" className="py-2 px-2 text-xs font-semibold gap-1.5">
            <Receipt className="h-3.5 w-3.5 shrink-0" />
            <span className="truncate">Lịch sử thu ({data.paymentHistory.length})</span>
          </TabsTrigger>
          <TabsTrigger value="connect" className="py-2 px-2 text-xs font-semibold gap-1.5">
            <Link2 className="h-3.5 w-3.5 shrink-0" />
            <span className="truncate">Kết nối &amp; Mẫu Zalo</span>
          </TabsTrigger>
        </TabsList>

        {/* ===================================================================== */}
        {/* TAB 1: KHACH HANG & NHAC ZALO                                         */}
        {/* ===================================================================== */}
        <TabsContent value="customers" className="space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center gap-2.5">
            <div className="relative flex-1 min-w-0">
              <Search className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
              <Input
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                placeholder="Tìm tên khách, mã KH, SĐT Zalo, email, nhóm..."
                className="pl-9 h-9 text-xs bg-card"
              />
            </div>

            <div className="flex items-center gap-2">
              <select
                value={selectedGroupFilter}
                onChange={(e) => setSelectedGroupFilter(e.target.value)}
                aria-label="Lọc theo nhóm Family"
                className="h-9 px-2.5 rounded-md border border-input bg-card text-xs outline-none flex-1 sm:flex-none"
              >
                <option value="all">Tất cả nhóm ({data.familyGroups.length})</option>
                {data.familyGroups.map((g) => (
                  <option key={g.groupCode} value={g.groupCode}>
                    {g.groupCode} • {g.service}
                  </option>
                ))}
              </select>

              <Button
                type="button"
                size="sm"
                onClick={() => openAddCustomerModal()}
                className="h-9 gap-1.5 text-xs shrink-0"
              >
                <Plus className="h-3.5 w-3.5" />
                <span>Thêm khách</span>
              </Button>
            </div>
          </div>

          {/* Filter Chips */}
          <div className="flex items-center gap-1.5 overflow-x-auto pb-1 no-scrollbar">
            {[
              { id: "all" as const, label: `Tất cả (${data.customers.length})` },
              { id: "urgent" as const, label: `Cần nhắc ngay (${metrics.urgentCount})` },
              {
                id: "upcoming" as const,
                label: `Sắp hết hạn ≤7N (${data.customers.filter((c) => c.expiryAlert === "due_soon" || c.expiryAlert === "upcoming").length})`,
              },
              { id: "overdue" as const, label: `Quá hạn (${metrics.overdueCount})` },
              {
                id: "active" as const,
                label: `Còn hạn (${data.customers.filter((c) => c.expiryAlert === "active").length})`,
              },
            ].map((chip) => (
              <button
                key={chip.id}
                type="button"
                onClick={() => setFilterChip(chip.id)}
                className={`px-3 py-1.5 rounded-full text-xs font-medium whitespace-nowrap transition-colors border ${
                  filterChip === chip.id
                    ? "bg-primary text-primary-foreground border-primary shadow-xs"
                    : "bg-card text-muted-foreground border-border hover:text-foreground"
                }`}
              >
                {chip.label}
              </button>
            ))}
          </div>

          {/* Customer Cards Grid */}
          {sortedAndFilteredCustomers.length === 0 ? (
            <div className="rounded-xl border border-dashed bg-card/50 p-8 text-center text-xs text-muted-foreground space-y-3">
              {data.customers.length === 0 ? (
                <>
                  <p className="text-sm font-medium text-foreground">
                    Chưa có dữ liệu khách hàng nào
                  </p>
                  <p>
                    Dán Link Google Sheet của bạn ở tab Kết nối hoặc bấm Thêm khách để bắt đầu quản lý.
                  </p>
                  <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
                    <Button
                      type="button"
                      size="sm"
                      onClick={() => setActiveTab("connect")}
                      className="text-xs gap-1.5"
                    >
                      <Link2 className="h-3.5 w-3.5" />
                      <span>Kết nối Google Sheet ngay</span>
                    </Button>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => openAddCustomerModal()}
                      className="text-xs gap-1.5"
                    >
                      <Plus className="h-3.5 w-3.5" />
                      <span>Thêm khách thủ công</span>
                    </Button>
                  </div>
                </>
              ) : (
                <>
                  <p>Không tìm thấy khách hàng nào khớp bộ lọc hiện tại.</p>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => {
                      setSearchTerm("");
                      setFilterChip("all");
                      setSelectedGroupFilter("all");
                    }}
                  >
                    Xóa bộ lọc
                  </Button>
                </>
              )}
            </div>
          ) : (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
              {sortedAndFilteredCustomers.map((customer) => {
                const zaloUrl = buildZaloUrl(customer.zaloContact);
                const isStatusBusy = statusUpdatingRow === customer.rowNumber;
                return (
                  <div
                    key={`${customer.rowNumber}-${customer.customerCode}`}
                    className="rounded-xl border bg-card p-4 shadow-xs space-y-3 flex flex-col justify-between"
                  >
                    <div className="space-y-2">
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="font-semibold text-sm text-foreground truncate">
                              {customer.fullName || "Chưa rõ tên"}
                            </span>
                            {customer.customerCode && (
                              <span className="font-mono text-[10px] px-1.5 py-0.5 rounded bg-muted text-muted-foreground">
                                {customer.customerCode}
                              </span>
                            )}
                          </div>
                          <p className="text-xs text-muted-foreground mt-0.5 truncate">
                            {customer.groupCode ? `${customer.groupCode} • ` : ""}
                            {customer.service || "Chưa gán dịch vụ"}
                          </p>
                        </div>

                        <div className="shrink-0">
                          {getAlertBadge(
                            customer.expiryAlert,
                            customer.daysRemaining,
                            customer.expiryAlertText
                          )}
                        </div>
                      </div>

                      <div className="grid grid-cols-2 gap-2 text-xs bg-muted/35 rounded-lg p-2.5 border border-border/60">
                        <div className="min-w-0">
                          <p className="text-[10px] text-muted-foreground">Zalo / SĐT</p>
                          <p className="font-mono font-medium text-foreground truncate">
                            {hideSensitive
                              ? maskPhone(customer.zaloContact)
                              : customer.zaloContact || "—"}
                          </p>
                        </div>
                        <div className="min-w-0">
                          <p className="text-[10px] text-muted-foreground">Email tham gia</p>
                          <p className="font-mono text-foreground truncate">
                            {hideSensitive
                              ? maskEmail(customer.memberEmail)
                              : customer.memberEmail || "—"}
                          </p>
                        </div>
                        <div className="min-w-0">
                          <p className="text-[10px] text-muted-foreground">Hạn đóng tiền</p>
                          <p className="font-medium text-foreground truncate">
                            {customer.dueDate || "—"} ({customer.cycleMonths}T)
                          </p>
                        </div>
                        <div className="min-w-0">
                          <p className="text-[10px] text-muted-foreground">Giá thu / kỳ</p>
                          <p className="font-semibold text-emerald-600 dark:text-emerald-400 truncate">
                            {customer.priceVnd > 0 ? formatVndCurrency(customer.priceVnd) : "—"}
                          </p>
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-muted-foreground">
                        <span>
                          Trạng thái:{" "}
                          <strong className="text-foreground">
                            {customer.processingStatus || "Còn hạn"}
                          </strong>
                        </span>
                        {customer.familyRule12m && (
                          <span className="truncate">{customer.familyRule12m}</span>
                        )}
                      </div>
                      {customer.notes && (
                        <p className="text-[11px] text-muted-foreground italic line-clamp-1">
                          Ghi chú: {customer.notes}
                        </p>
                      )}
                    </div>

                    {/* Action Bar */}
                    <div className="flex flex-wrap items-center gap-1.5 pt-2 border-t border-border/60">
                      <Button
                        type="button"
                        size="sm"
                        disabled={!zaloUrl}
                        onClick={() => void handleOpenZaloAndCopy(customer)}
                        className="h-8 px-2.5 text-xs gap-1 bg-blue-600 hover:bg-blue-700 text-white"
                      >
                        <MessageCircle className="h-3.5 w-3.5" />
                        <span>Nhắn Zalo</span>
                      </Button>

                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() => void handleCopyReminder(customer)}
                        className="h-8 px-2.5 text-xs gap-1"
                      >
                        <Copy className="h-3.5 w-3.5" />
                        <span>Copy tin</span>
                      </Button>

                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() => openRenewModal(customer)}
                        className="h-8 px-2.5 text-xs gap-1 border-emerald-500/35 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-500/10"
                      >
                        <RotateCw className="h-3.5 w-3.5" />
                        <span>Gia hạn</span>
                      </Button>

                      <select
                        value={customer.processingStatus || "Còn hạn"}
                        disabled={isStatusBusy}
                        onChange={(e) =>
                          void handleUpdateCustomerStatus(customer, e.target.value)
                        }
                        aria-label={`Đổi trạng thái xử lý của ${customer.fullName}`}
                        className="h-8 px-2 rounded-md border border-input bg-background text-[11px] outline-none ml-auto"
                      >
                        {Array.from(
                          new Set([
                            ...(data.catalog.processingStatuses.length > 0
                              ? data.catalog.processingStatuses
                              : ["Còn hạn", "Sắp hết hạn", "Quá hạn", "Đã gia hạn"]),
                            "Đã nhắc Zalo",
                            "Chờ phản hồi",
                            customer.processingStatus || "Còn hạn",
                          ])
                        )
                          .filter(Boolean)
                          .map((st) => (
                            <option key={st} value={st}>
                              {st}
                            </option>
                          ))}
                      </select>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </TabsContent>

        {/* ===================================================================== */}
        {/* TAB 2: KHO FAMILY SLOTS                                               */}
        {/* ===================================================================== */}
        <TabsContent value="family" className="space-y-4">
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {data.familyGroups.map((group) => {
              const fillPct =
                group.capacitySlots > 0
                  ? Math.min(100, Math.round((group.usedSlots / group.capacitySlots) * 100))
                  : 0;
              const hasFreeSlots = group.emptySlots > 0;
              return (
                <div
                  key={`${group.rowNumber}-${group.groupCode}`}
                  className="rounded-xl border bg-card p-5 shadow-xs space-y-4 flex flex-col justify-between"
                >
                  <div className="space-y-3">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <span className="font-mono font-bold text-sm px-2 py-0.5 rounded bg-primary/10 text-primary">
                            {group.groupCode}
                          </span>
                          <span className="text-xs text-muted-foreground truncate">
                            {group.region || "Việt Nam"}
                          </span>
                        </div>
                        <h3 className="font-semibold text-base text-foreground mt-1.5 truncate">
                          {group.service}
                        </h3>
                      </div>

                      <Badge
                        className={`text-[10px] whitespace-nowrap shrink-0 ${
                          hasFreeSlots
                            ? "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border border-emerald-500/30"
                            : "bg-muted text-muted-foreground"
                        }`}
                      >
                        {hasFreeSlots ? `Còn ${group.emptySlots} slot` : group.status || "Đầy"}
                      </Badge>
                    </div>

                    <div className="space-y-1.5">
                      <div className="flex items-center justify-between text-xs">
                        <span className="text-muted-foreground">Tỷ lệ lấp đầy</span>
                        <span className="font-semibold text-foreground">
                          {group.usedSlots}/{group.capacitySlots} slot ({group.fillRateText || `${fillPct}%`})
                        </span>
                      </div>
                      <div className="h-2 rounded-full bg-muted overflow-hidden">
                        <div
                          className={`h-full rounded-full transition-all ${
                            fillPct >= 100 ? "bg-primary" : "bg-emerald-500"
                          }`}
                          style={{ width: `${fillPct}%` }}
                        />
                      </div>
                    </div>

                    <div className="grid grid-cols-2 gap-2 text-xs bg-muted/35 rounded-lg p-2.5 border border-border/60">
                      <div className="min-w-0 col-span-2">
                        <p className="text-[10px] text-muted-foreground">Email Chủ hộ (Admin)</p>
                        <p className="font-mono text-foreground truncate">
                          {hideSensitive ? maskEmail(group.adminEmail) : group.adminEmail || "—"}
                        </p>
                      </div>
                      <div>
                        <p className="text-[10px] text-muted-foreground">Chi phí gốc / tháng</p>
                        <p className="font-medium text-foreground">
                          {formatVndCurrency(group.monthlyCostVnd)}
                        </p>
                      </div>
                      <div>
                        <p className="text-[10px] text-muted-foreground">Lãi ước tính</p>
                        <p className="font-semibold text-emerald-600 dark:text-emerald-400">
                          {formatVndCurrency(group.estimatedProfitVnd)}
                        </p>
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center gap-2 pt-2 border-t border-border/60">
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => {
                        setSelectedGroupFilter(group.groupCode);
                        setFilterChip("all");
                        setActiveTab("customers");
                      }}
                      className="flex-1 h-8 text-xs"
                    >
                      Xem khách ({group.usedSlots})
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      onClick={() => openAddCustomerModal(group)}
                      className="h-8 text-xs gap-1"
                    >
                      <Plus className="h-3.5 w-3.5" />
                      <span>Vào slot</span>
                    </Button>
                  </div>
                </div>
              );
            })}
          </div>
        </TabsContent>

        {/* ===================================================================== */}
        {/* TAB 3: LICH SU THU TIEN                                               */}
        {/* ===================================================================== */}
        <TabsContent value="history" className="space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="relative flex-1 max-w-md">
              <Search className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
              <Input
                value={historySearch}
                onChange={(e) => setHistorySearch(e.target.value)}
                placeholder="Tìm mã giao dịch, tên khách, nhóm, dịch vụ..."
                className="pl-9 h-9 text-xs bg-card"
              />
            </div>

            <div className="px-3 py-1.5 rounded-lg border bg-card text-xs flex items-center gap-2 self-start sm:self-auto">
              <span className="text-muted-foreground">Tổng thu lọc được:</span>
              <strong className="text-emerald-600 dark:text-emerald-400">
                {formatVndCurrency(totalHistoryVnd)}
              </strong>
            </div>
          </div>

          <div className="space-y-2.5">
            {filteredHistory.length === 0 ? (
              <div className="rounded-xl border border-dashed bg-card/50 p-8 text-center text-xs text-muted-foreground">
                Chưa có giao dịch thu tiền nào khớp bộ lọc.
              </div>
            ) : (
              filteredHistory.map((item) => (
                <div
                  key={`${item.rowNumber}-${item.txCode}-${item.customerCode}`}
                  className="rounded-xl border bg-card p-3.5 shadow-xs flex flex-col sm:flex-row sm:items-center justify-between gap-2"
                >
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="font-mono text-[10px] px-1.5 py-0.5 rounded bg-muted text-muted-foreground">
                        {item.txCode || "GD"}
                      </span>
                      <span className="font-semibold text-sm text-foreground truncate">
                        {item.customerName || item.customerCode}
                      </span>
                      <Badge variant="outline" className="text-[10px] py-0">
                        {item.txType || "Thu tiền"} • {item.months}T
                      </Badge>
                    </div>
                    <p className="text-xs text-muted-foreground truncate">
                      {item.paymentDate} • {item.groupCode} • {item.service}
                      {item.receivingAccount ? ` • ${item.receivingAccount}` : ""}
                    </p>
                  </div>

                  <div className="text-left sm:text-right shrink-0">
                    <p className="font-bold text-sm text-emerald-600 dark:text-emerald-400">
                      +{formatVndCurrency(item.amountVnd)}
                    </p>
                    {item.sourceOrCtv && (
                      <p className="text-[11px] text-muted-foreground">{item.sourceOrCtv}</p>
                    )}
                  </div>
                </div>
              ))
            )}
          </div>
        </TabsContent>

        {/* ===================================================================== */}
        {/* TAB 4: KET NOI GOOGLE SHEET & MAU TIN NHAN ZALO                       */}
        {/* ===================================================================== */}
        <TabsContent value="connect" className="space-y-5">
          {/* Card 1 & 2: Sheet Link + Apps Script 2-Way */}
          <form
            onSubmit={handleSaveAndSyncConnection}
            className="rounded-xl border bg-card p-5 sm:p-6 shadow-xs space-y-5"
          >
            <div className="border-b pb-3.5">
              <h2 className="text-base sm:text-lg font-semibold flex items-center gap-2">
                <Link2 className="h-4 w-4 text-primary" />
                <span>Kết nối Google Sheet (Cách 2 — Đồng bộ 2 chiều)</span>
              </h2>
              <p className="text-xs text-muted-foreground mt-1">
                Dán Link Google Sheet để đọc ngay các tab <code>Kho_Family</code>, <code>Khach_Hang</code>, <code>Lich_Su_Thu_Tien</code>, <code>Danh_Muc</code>. Dán thêm <strong>Apps Script Web App URL + API Secret</strong> nếu muốn Gia hạn / Đổi trạng thái / Thêm khách ghi thẳng ngược lên Sheet.
              </p>
            </div>

            <div className="space-y-4">
              <div className="space-y-1.5">
                <Label htmlFor="sheet-url" className="text-xs">
                  Link Google Sheet của bạn
                </Label>
                <Input
                  id="sheet-url"
                  type="url"
                  placeholder="https://docs.google.com/spreadsheets/d/..."
                  value={config.spreadsheetUrl}
                  onChange={(e) =>
                    setConfig((prev) => ({ ...prev, spreadsheetUrl: e.target.value }))
                  }
                  className="bg-background text-xs font-mono"
                />
                <p className="text-[11px] text-muted-foreground">
                  Chế độ chỉ đọc yêu cầu Sheet bật chia sẻ &ldquo;Bất kỳ ai có đường liên kết → Người xem&rdquo;. Nếu muốn giữ Sheet riêng tư tuyệt đối, hãy dùng Apps Script bên dưới.
                </p>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-2 border-t border-border/60">
                <div className="space-y-1.5">
                  <Label htmlFor="apps-script-url" className="text-xs">
                    Apps Script Web App URL (Để ghi 2 chiều)
                  </Label>
                  <Input
                    id="apps-script-url"
                    type="url"
                    placeholder="https://script.google.com/macros/s/.../exec"
                    value={config.appsScriptUrl}
                    onChange={(e) =>
                      setConfig((prev) => ({ ...prev, appsScriptUrl: e.target.value }))
                    }
                    className="bg-background text-xs font-mono"
                  />
                </div>

                <div className="space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <Label htmlFor="apps-script-secret" className="text-xs">
                      API Secret (Khớp với Code.gs)
                    </Label>
                    <button
                      type="button"
                      onClick={handleGenerateRandomSecret}
                      className="text-[11px] font-medium text-primary hover:underline inline-flex items-center gap-1"
                    >
                      <KeyRound className="h-3 w-3" />
                      <span>Tạo mã ngẫu nhiên</span>
                    </button>
                  </div>
                  <Input
                    id="apps-script-secret"
                    type="password"
                    placeholder="Dán mã API_SECRET..."
                    value={config.appsScriptSecret}
                    onChange={(e) =>
                      setConfig((prev) => ({ ...prev, appsScriptSecret: e.target.value }))
                    }
                    className="bg-background text-xs font-mono"
                  />
                </div>
              </div>

              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-2">
                <div className="flex items-center gap-2 text-xs text-muted-foreground">
                  {is2WayReady ? (
                    <>
                      <CheckCircle2 className="h-4 w-4 text-emerald-500 shrink-0" />
                      <span className="text-emerald-600 dark:text-emerald-400 font-medium">
                        Đã sẵn sàng đọc &amp; ghi 2 chiều qua Apps Script
                      </span>
                    </>
                  ) : (
                    <>
                      <Clock className="h-4 w-4 text-amber-500 shrink-0" />
                      <span>Hiện đang chạy Đọc CSV hoặc Demo (cần Apps Script để ghi ngược lên Sheet)</span>
                    </>
                  )}
                </div>

                <Button type="submit" disabled={isSyncing} className="gap-1.5 text-xs">
                  {isSyncing ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <RefreshCw className="h-3.5 w-3.5" />
                  )}
                  <span>Lưu cấu hình &amp; Đồng bộ ngay</span>
                </Button>
              </div>
            </div>

            {/* Apps Script Code Snippet Box */}
            <div className="rounded-xl border bg-muted/35 p-4 space-y-3">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <div>
                  <h3 className="text-xs font-semibold text-foreground">
                    Mã cầu nối Google Apps Script (Code.gs) — Tự bảo toàn công thức trên Sheet
                  </h3>
                  <p className="text-[11px] text-muted-foreground">
                    Mở Sheet → <strong>Tiện ích mở rộng → Apps Script</strong> → dán đoạn mã này →{" "}
                    <strong>Triển khai → Ứng dụng web (Anyone)</strong> → dán URL vào ô trên.
                  </p>
                </div>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={async () => {
                    const ok = await copyToClipboard(appsScriptSnippet);
                    if (ok) {
                      setCopiedSecretCode(true);
                      toast.success("Đã sao chép toàn bộ mã Code.gs!");
                      setTimeout(() => setCopiedSecretCode(false), 2500);
                    }
                  }}
                  className="gap-1.5 text-xs shrink-0 self-start sm:self-auto"
                >
                  <Copy className="h-3.5 w-3.5" />
                  <span>{copiedSecretCode ? "Đã sao chép!" : "Copy mã Code.gs"}</span>
                </Button>
              </div>
            </div>
          </form>

          {/* Card 3: Zalo Reminder Template & Finance Auto-Sync */}
          <div className="rounded-xl border bg-card p-5 sm:p-6 shadow-xs space-y-5">
            <div className="border-b pb-3.5">
              <h2 className="text-base sm:text-lg font-semibold flex items-center gap-2">
                <Sparkles className="h-4 w-4 text-primary" />
                <span>Mẫu tin nhắn nhắc Zalo &amp; Tài chính</span>
              </h2>
              <p className="text-xs text-muted-foreground mt-1">
                Tùy chỉnh nội dung copy nhanh khi bấm nút &ldquo;Nhắn Zalo&rdquo;.
              </p>
            </div>

            <div className="space-y-4">
              <div className="flex items-center justify-between gap-3 p-3 rounded-lg border bg-background">
                <div className="space-y-0.5">
                  <Label className="text-xs sm:text-sm font-medium">
                    Ưu tiên mẫu tin có sẵn ở cột Q trên Sheet
                  </Label>
                  <p className="text-[11px] text-muted-foreground">
                    Nếu dòng khách trên Sheet đã có công thức tạo sẵn cột &ldquo;Mẫu tin nhắn nhắc&rdquo;, dùng trực tiếp nội dung đó.
                  </p>
                </div>
                <Switch
                  checked={config.preferSheetMessage}
                  onCheckedChange={(checked) =>
                    persistConfig({ ...config, preferSheetMessage: checked })
                  }
                />
              </div>

              <div className="flex items-center justify-between gap-3 p-3 rounded-lg border bg-background">
                <div className="space-y-0.5">
                  <Label className="text-xs sm:text-sm font-medium">
                    Mặc định ghi doanh thu sang Tài chính (/finance) khi Gia hạn
                  </Label>
                  <p className="text-[11px] text-muted-foreground">
                    Tự tạo giao dịch thu tiền VND vào ví mặc định khi bạn bấm Gia hạn trên web.
                  </p>
                </div>
                <Switch
                  checked={config.syncFinanceOnRenew}
                  onCheckedChange={(checked) =>
                    persistConfig({ ...config, syncFinanceOnRenew: checked })
                  }
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="default-bank" className="text-xs">
                  Tài khoản ngân hàng nhận tiền mặc định (cho biến {"{tai_khoan_nhan}"})
                </Label>
                <Input
                  id="default-bank"
                  placeholder="VD: MBBank - 085289..."
                  value={config.defaultReceivingAccount}
                  onChange={(e) =>
                    persistConfig({ ...config, defaultReceivingAccount: e.target.value })
                  }
                  className="bg-background text-xs"
                />
              </div>

              <div className="space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <Label htmlFor="zalo-template" className="text-xs">
                    Mẫu tin nhắn dự phòng / tùy chỉnh
                  </Label>
                  <button
                    type="button"
                    onClick={() =>
                      persistConfig({
                        ...config,
                        zaloTemplate: DEFAULT_ZALO_REMINDER_TEMPLATE,
                      })
                    }
                    className="text-[11px] text-primary hover:underline"
                  >
                    Khôi phục mẫu mặc định
                  </button>
                </div>
                <Textarea
                  id="zalo-template"
                  rows={3}
                  value={config.zaloTemplate}
                  onChange={(e) =>
                    persistConfig({ ...config, zaloTemplate: e.target.value })
                  }
                  className="bg-background text-xs"
                />
                <div className="flex flex-wrap gap-1.5">
                  {[
                    "{ten_khach}",
                    "{dich_vu}",
                    "{ma_nhom}",
                    "{han_dong_tien}",
                    "{con_lai}",
                    "{chu_ky}",
                    "{gia_thu}",
                    "{tai_khoan_nhan}",
                  ].map((token) => (
                    <button
                      key={token}
                      type="button"
                      onClick={() =>
                        persistConfig({
                          ...config,
                          zaloTemplate: `${config.zaloTemplate} ${token}`.trim(),
                        })
                      }
                      className="px-2 py-0.5 rounded border bg-muted/50 hover:bg-accent text-[10px] font-mono text-foreground"
                    >
                      +{token}
                    </button>
                  ))}
                </div>
              </div>

              {templatePreviewText && (
                <div className="rounded-lg border bg-muted/40 p-3 space-y-1">
                  <p className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
                    Xem trước mẫu tin tùy chỉnh:
                  </p>
                  <p className="text-xs text-foreground leading-relaxed">
                    {templatePreviewText}
                  </p>
                </div>
              )}
            </div>
          </div>
        </TabsContent>
      </Tabs>

      {/* ======================================================================= */}
      {/* MODAL: GIA HAN KHACH HANG                                               */}
      {/* ======================================================================= */}
      <Dialog
        open={Boolean(renewTarget)}
        onOpenChange={(open) => {
          if (!open) setRenewTarget(null);
        }}
      >
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Gia hạn dịch vụ khách hàng</DialogTitle>
            <DialogDescription>
              {renewTarget
                ? `${renewTarget.fullName} (${renewTarget.customerCode}) • ${renewTarget.groupCode} - ${renewTarget.service}`
                : ""}
            </DialogDescription>
          </DialogHeader>

          <form onSubmit={handleSubmitRenew} className="space-y-4">
            <div className="space-y-1.5">
              <Label className="text-xs">Chọn nhanh chu kỳ gia hạn</Label>
              <div className="grid grid-cols-5 gap-1.5">
                {[1, 2, 3, 6, 12].map((m) => (
                  <button
                    key={m}
                    type="button"
                    onClick={() => {
                      setRenewMonths(m);
                      if (renewTarget && renewTarget.priceVnd > 0) {
                        const basePerMonth = Math.round(
                          renewTarget.priceVnd / Math.max(1, renewTarget.cycleMonths || 1)
                        );
                        setRenewPriceVnd(String(basePerMonth * m));
                      }
                    }}
                    className={`py-1.5 rounded-md border text-xs font-semibold transition-colors ${
                      renewMonths === m
                        ? "bg-primary text-primary-foreground border-primary"
                        : "bg-background text-foreground hover:bg-accent"
                    }`}
                  >
                    +{m}T
                  </button>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label htmlFor="renew-date" className="text-xs">
                  Ngày gia hạn (dd/MM/yyyy)
                </Label>
                <Input
                  id="renew-date"
                  value={renewStartDate}
                  onChange={(e) => setRenewStartDate(e.target.value)}
                  required
                  className="text-xs"
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="renew-price" className="text-xs">
                  Số tiền thu (VNĐ)
                </Label>
                <Input
                  id="renew-price"
                  inputMode="numeric"
                  value={renewPriceVnd}
                  onChange={(e) => setRenewPriceVnd(e.target.value)}
                  required
                  className="text-xs"
                />
              </div>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="renew-account" className="text-xs">
                Tài khoản nhận tiền
              </Label>
              <Input
                id="renew-account"
                placeholder="VD: MBBank - ..."
                value={renewAccount}
                onChange={(e) => setRenewAccount(e.target.value)}
                className="text-xs"
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="renew-notes" className="text-xs">
                Ghi chú đối soát (tùy chọn)
              </Label>
              <Input
                id="renew-notes"
                placeholder="VD: Đã nhận CK qua Zalo"
                value={renewNotes}
                onChange={(e) => setRenewNotes(e.target.value)}
                className="text-xs"
              />
            </div>

            <div className="flex items-center justify-between gap-2 p-3 rounded-lg border bg-muted/30">
              <Label htmlFor="renew-finance-switch" className="text-xs cursor-pointer">
                Tự ghi thu nhập vào module Tài chính (/finance)
              </Label>
              <Switch
                id="renew-finance-switch"
                checked={renewRecordFinance}
                onCheckedChange={setRenewRecordFinance}
              />
            </div>

            <DialogFooter className="gap-2">
              <Button
                type="button"
                variant="outline"
                onClick={() => setRenewTarget(null)}
                className="text-xs"
              >
                Hủy
              </Button>
              <Button type="submit" disabled={isRenewSubmitting} className="text-xs gap-1.5">
                {isRenewSubmitting && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                <span>Xác nhận gia hạn</span>
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* ======================================================================= */}
      {/* MODAL: THEM KHACH HANG MOI                                              */}
      {/* ======================================================================= */}
      <Dialog open={addModalOpen} onOpenChange={setAddModalOpen}>
        <DialogContent className="sm:max-w-md max-h-[90dvh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Thêm khách hàng mới</DialogTitle>
            <DialogDescription>
              {is2WayReady
                ? "Thêm khách mới trực tiếp vào tab Khach_Hang trên Google Sheet."
                : "Thêm khách vào danh sách làm việc (hãy cấu hình Apps Script để ghi thẳng lên Google Sheet)."}
            </DialogDescription>
          </DialogHeader>

          <form onSubmit={handleSubmitAddCustomer} className="space-y-3.5">
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label htmlFor="add-group" className="text-xs">
                  Nhóm Family
                </Label>
                <select
                  id="add-group"
                  value={newCustomerGroup}
                  onChange={(e) => {
                    const nextGroup = e.target.value;
                    setNewCustomerGroup(nextGroup);
                    const countInGroup = data.customers.filter(
                      (c) => c.groupCode === nextGroup
                    ).length;
                    setNewCustomerCode(nextGroup ? `${nextGroup}-${countInGroup + 1}` : "");
                  }}
                  className="w-full h-9 px-2.5 rounded-md border border-input bg-background text-xs outline-none"
                >
                  {data.familyGroups.map((g) => (
                    <option key={g.groupCode} value={g.groupCode}>
                      {g.groupCode} ({g.emptySlots} trống)
                    </option>
                  ))}
                </select>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="add-code" className="text-xs">
                  Mã KH
                </Label>
                <Input
                  id="add-code"
                  value={newCustomerCode}
                  onChange={(e) => setNewCustomerCode(e.target.value)}
                  placeholder="VD: JK-3-4"
                  className="text-xs font-mono"
                />
              </div>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="add-name" className="text-xs">
                Tên khách hàng
              </Label>
              <Input
                id="add-name"
                value={newCustomerName}
                onChange={(e) => setNewCustomerName(e.target.value)}
                placeholder="Nguyễn Văn A"
                required
                className="text-xs"
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label htmlFor="add-zalo" className="text-xs">
                  SĐT / Link Zalo
                </Label>
                <Input
                  id="add-zalo"
                  value={newCustomerZalo}
                  onChange={(e) => setNewCustomerZalo(e.target.value)}
                  placeholder="09xxxxxxxx"
                  className="text-xs"
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="add-email" className="text-xs">
                  Email tham gia
                </Label>
                <Input
                  id="add-email"
                  type="email"
                  value={newCustomerEmail}
                  onChange={(e) => setNewCustomerEmail(e.target.value)}
                  placeholder="khach@gmail.com"
                  className="text-xs"
                />
              </div>
            </div>

            <div className="grid grid-cols-3 gap-2.5">
              <div className="space-y-1.5">
                <Label htmlFor="add-start" className="text-xs">
                  Ngày bắt đầu
                </Label>
                <Input
                  id="add-start"
                  value={newCustomerStart}
                  onChange={(e) => setNewCustomerStart(e.target.value)}
                  className="text-xs"
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="add-months" className="text-xs">
                  Chu kỳ (tháng)
                </Label>
                <Input
                  id="add-months"
                  type="number"
                  min={1}
                  max={24}
                  value={newCustomerMonths}
                  onChange={(e) => setNewCustomerMonths(Math.max(1, Number(e.target.value) || 1))}
                  className="text-xs"
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="add-price" className="text-xs">
                  Giá thu (VNĐ)
                </Label>
                <Input
                  id="add-price"
                  inputMode="numeric"
                  value={newCustomerPrice}
                  onChange={(e) => setNewCustomerPrice(e.target.value)}
                  className="text-xs"
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label htmlFor="add-source" className="text-xs">
                  Nguồn / CTV
                </Label>
                <Input
                  id="add-source"
                  value={newCustomerSource}
                  onChange={(e) => setNewCustomerSource(e.target.value)}
                  className="text-xs"
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="add-notes" className="text-xs">
                  Ghi chú
                </Label>
                <Input
                  id="add-notes"
                  value={newCustomerNotes}
                  onChange={(e) => setNewCustomerNotes(e.target.value)}
                  className="text-xs"
                />
              </div>
            </div>

            <DialogFooter className="gap-2 pt-2">
              <Button
                type="button"
                variant="outline"
                onClick={() => setAddModalOpen(false)}
                className="text-xs"
              >
                Hủy
              </Button>
              <Button type="submit" disabled={isAddSubmitting} className="text-xs gap-1.5">
                {isAddSubmitting && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                <span>Lưu khách hàng</span>
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
