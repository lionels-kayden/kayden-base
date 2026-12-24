"use client";

import React, { useState, useEffect, useCallback, useMemo, Suspense } from "react";
import dynamic from "next/dynamic";
import { useSearchParams } from "next/navigation";
import { SecurityLockGuard } from "@/features/auth/components/security-lock-guard";
import { useSecurityLock } from "@/features/auth/hooks/use-security-lock";
import { useLocalPersistentState, DEMO_STORAGE_KEYS, peekStoredItem } from "@/lib/offline/local-persistence";
import { isLocalDemoMode } from "@/lib/demo-mode";
import {
  Wallet,
  FinanceCategory,
  TransactionWithDetails,
  ExpenseSplitWithParticipants,
  SubscriptionWithDetails,
  CurrencyCode,
  Project,
  KanbanCardWithDetails,
} from "@/types/database.types";
import { useFinanceSummary } from "@/features/finance/hooks/use-finance-summary";
import { NetWorthWalletsBar } from "@/features/finance/components/net-worth-wallets-bar";
import { TransactionsLedger } from "@/features/finance/components/transactions-ledger";
import { useAuthUser } from "@/features/auth/hooks/use-auth-user";
import { useI18n } from "@/lib/i18n/locale-store";
import {
  getWorkspaceCache,
  readWorkspaceUiState,
  saveWorkspaceUiState,
  setWorkspaceCache,
} from "@/lib/cache/workspace-cache";
import {
  getFinanceBootstrapAction,
  type FinanceBootstrapPayload,
} from "@/features/workspace/bootstrap-actions";
import {
  getLiveExchangeRatesAction,
  getYearlyTransactionsAction,
} from "@/features/finance/actions";

const DynamicPanelFallback = () => (
  <div className="rounded-xl border bg-card/40 p-6 flex items-center justify-center min-h-[160px] text-xs text-muted-foreground animate-pulse">
    Đang tải phân hệ...
  </div>
);

const CashflowAnalyticsCharts = dynamic(
  () =>
    import("@/features/finance/components/cashflow-analytics-charts").then(
      (m) => m.CashflowAnalyticsCharts
    ),
  { ssr: false, loading: DynamicPanelFallback }
);

const SplitBillManager = dynamic(
  () =>
    import("@/features/finance/components/split-bill-manager").then(
      (m) => m.SplitBillManager
    ),
  { ssr: false, loading: DynamicPanelFallback }
);

const SubscriptionsTracker = dynamic(
  () =>
    import("@/features/finance/components/subscriptions-tracker").then(
      (m) => m.SubscriptionsTracker
    ),
  { ssr: false, loading: DynamicPanelFallback }
);

const AiReceiptOcrModal = dynamic(
  () =>
    import("@/features/finance/components/ai-receipt-ocr-modal").then(
      (m) => m.AiReceiptOcrModal
    ),
  { ssr: false }
);

const ProjectPnlPanel = dynamic(
  () =>
    import("@/features/finance/components/project-pnl-panel").then(
      (m) => m.ProjectPnlPanel
    ),
  { ssr: false, loading: DynamicPanelFallback }
);

const SavingsGoalsPanel = dynamic(
  () =>
    import("@/features/finance/components/savings-goals-panel").then(
      (m) => m.SavingsGoalsPanel
    ),
  { ssr: false, loading: DynamicPanelFallback }
);

const BankCsvImportModal = dynamic(
  () =>
    import("@/features/finance/components/bank-csv-import-modal").then(
      (m) => m.BankCsvImportModal
    ),
  { ssr: false }
);

const YearlyReportPanel = dynamic(
  () =>
    import("@/features/finance/components/yearly-report-panel").then(
      (m) => m.YearlyReportPanel
    ),
  { ssr: false, loading: DynamicPanelFallback }
);
import { getProjectsAction } from "@/features/boards/actions";
import { getAccessibleCardsAction } from "@/features/calendar/actions";
import { BASELINE_RATES_TO_VND } from "@/lib/currency/exchange-rate";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import {
  Wallet as WalletIcon,
  Receipt,
  Users,
  CalendarClock,
  BarChart3,
  CalendarRange,
  FileSpreadsheet,
  Sparkles,
  ShieldCheck,
  RefreshCw,
  Loader2,
} from "lucide-react";
import { toast } from "sonner";
import { format, subMonths } from "date-fns";
import { cn } from "@/lib/utils";

function getInitialFinanceSeed(): {
  wallets: Wallet[];
  categories: FinanceCategory[];
  transactions: TransactionWithDetails[];
  splits: ExpenseSplitWithParticipants[];
  subscriptions: SubscriptionWithDetails[];
} {
  const nowIso = new Date().toISOString();

  const categories: FinanceCategory[] = [
    {
      id: "cat-food",
      user_id: null,
      name: "Ăn uống & Cà phê",
      type: "expense",
      icon: "utensils",
      color: "#f97316",
      monthly_budget_limit: 4500000,
      is_system: true,
      created_at: nowIso,
    },
    {
      id: "cat-transport",
      user_id: null,
      name: "Di chuyển & Xăng xe",
      type: "expense",
      icon: "car",
      color: "#06b6d4",
      monthly_budget_limit: 1500000,
      is_system: true,
      created_at: nowIso,
    },
    {
      id: "cat-housing",
      user_id: null,
      name: "Nhà cửa & Tiện ích",
      type: "expense",
      icon: "home",
      color: "#8b5cf6",
      monthly_budget_limit: 8000000,
      is_system: true,
      created_at: nowIso,
    },
    {
      id: "cat-saas",
      user_id: null,
      name: "Đăng ký dịch vụ số (SaaS)",
      type: "expense",
      icon: "cloud",
      color: "#3b82f6",
      monthly_budget_limit: 1500000,
      is_system: true,
      created_at: nowIso,
    },
    {
      id: "cat-income-salary",
      user_id: null,
      name: "Tiền lương chính",
      type: "income",
      icon: "briefcase",
      color: "#10b981",
      monthly_budget_limit: null,
      is_system: true,
      created_at: nowIso,
    },
    {
      id: "cat-income-freelance",
      user_id: null,
      name: "Thu nhập Dự án Freelance",
      type: "income",
      icon: "laptop",
      color: "#3b82f6",
      monthly_budget_limit: null,
      is_system: true,
      created_at: nowIso,
    },
  ];

  return {
    wallets: [],
    categories,
    transactions: [],
    splits: [],
    subscriptions: [],
  };
}

function FinanceDashboardContent() {
  const searchParams = useSearchParams();
  const isDemo = isLocalDemoMode();
  const { user } = useAuthUser();
  const { isUnlocked } = useSecurityLock();
  const { t } = useI18n();
  const seed = useMemo(() => getInitialFinanceSeed(), []);

  const cachedFinance = useMemo(
    () =>
      !isDemo && isUnlocked
        ? getWorkspaceCache<FinanceBootstrapPayload>(user?.id, "finance")
        : undefined,
    [isDemo, isUnlocked, user?.id]
  );

  const [activeTab, setActiveTab] = useState<string>("ledger");
  const tabHydratedRef = React.useRef(false);

  useEffect(() => {
    const hasDeepLink =
      Boolean(searchParams.get("desc")) ||
      Boolean(searchParams.get("amount")) ||
      Boolean(searchParams.get("action"));
    if (!hasDeepLink) {
      const saved = readWorkspaceUiState<string>(user?.id, "finance_tab");
      const allowed = new Set([
        "ledger",
        "analytics",
        "splits",
        "subscriptions",
        "projects",
        "savings",
        "yearly",
      ]);
      if (saved && allowed.has(saved)) {
        setActiveTab(saved);
      }
    }
    tabHydratedRef.current = true;
  }, [user?.id, searchParams]);

  useEffect(() => {
    if (!tabHydratedRef.current) return;
    saveWorkspaceUiState(user?.id, "finance_tab", activeTab);
  }, [user?.id, activeTab]);
  const [isLoading, setIsLoading] = useState<boolean>(!isDemo && !cachedFinance);
  const [isRefreshing, setIsRefreshing] = useState<boolean>(false);

  // Read deep-link prefill params (?desc=&amount=&action=new) from Command Palette
  const [ledgerPrefill, setLedgerPrefill] = useState<{
    desc?: string;
    amount?: number;
    openNew?: boolean;
  } | null>(null);

  useEffect(() => {
    const desc = searchParams.get("desc") || undefined;
    const amountRaw = searchParams.get("amount");
    const action = searchParams.get("action");
    const amount = amountRaw ? parseFloat(amountRaw) : undefined;
    if (desc || (amount && !isNaN(amount)) || action === "new") {
      setActiveTab("ledger");
      setLedgerPrefill({
        desc,
        amount: amount && !isNaN(amount) ? amount : undefined,
        openNew: action === "new",
      });
    }
  }, [searchParams]);

  // Core Data states: LocalStorage/Dexie persistence strictly limited to Demo Mode;
  // Production Mode keeps sensitive financial records strictly in memory (React state).
  const [demoWallets, setDemoWallets] = useLocalPersistentState<Wallet[]>(
    DEMO_STORAGE_KEYS.FINANCE_WALLETS,
    () => (isDemo ? seed.wallets : [])
  );
  const [demoCategories, setDemoCategories] = useLocalPersistentState<FinanceCategory[]>(
    DEMO_STORAGE_KEYS.FINANCE_CATEGORIES,
    () => (isDemo ? seed.categories : [])
  );
  const [demoTransactions, setDemoTransactions] = useLocalPersistentState<TransactionWithDetails[]>(
    DEMO_STORAGE_KEYS.FINANCE_TRANSACTIONS,
    () => (isDemo ? seed.transactions : [])
  );
  const [demoSplits, setDemoSplits] = useLocalPersistentState<ExpenseSplitWithParticipants[]>(
    DEMO_STORAGE_KEYS.FINANCE_SPLITS,
    () => (isDemo ? seed.splits : [])
  );
  const [demoSubscriptions, setDemoSubscriptions] = useLocalPersistentState<SubscriptionWithDetails[]>(
    DEMO_STORAGE_KEYS.FINANCE_SUBSCRIPTIONS,
    () => (isDemo ? seed.subscriptions : [])
  );

  const [prodWallets, setProdWallets] = useState<Wallet[]>(() => cachedFinance?.wallets ?? []);
  const [prodCategories, setProdCategories] = useState<FinanceCategory[]>(() => cachedFinance?.categories ?? []);
  const [prodTransactions, setProdTransactions] = useState<TransactionWithDetails[]>(() => cachedFinance?.transactions ?? []);
  const [prodSplits, setProdSplits] = useState<ExpenseSplitWithParticipants[]>(() => cachedFinance?.splits ?? []);
  const [prodSubscriptions, setProdSubscriptions] = useState<SubscriptionWithDetails[]>(() => cachedFinance?.subscriptions ?? []);

  const wallets = isDemo ? demoWallets : prodWallets;
  const setWallets = isDemo ? setDemoWallets : setProdWallets;
  const categories = isDemo ? demoCategories : prodCategories;
  const setCategories = isDemo ? setDemoCategories : setProdCategories;
  const transactions = isDemo ? demoTransactions : prodTransactions;
  const setTransactions = isDemo ? setDemoTransactions : setProdTransactions;
  const splits = isDemo ? demoSplits : prodSplits;
  const setSplits = isDemo ? setDemoSplits : setProdSplits;
  const subscriptions = isDemo ? demoSubscriptions : prodSubscriptions;
  const setSubscriptions = isDemo ? setDemoSubscriptions : setProdSubscriptions;

  const [projects, setProjects] = useState<Project[]>(() => cachedFinance?.projects ?? []);
  const [boardCards, setBoardCards] = useState<
    Pick<KanbanCardWithDetails, "project_id" | "stopwatch_total_seconds">[]
  >(() => cachedFinance?.boardCards ?? []);
  const [prodProjectPnlTransactions, setProdProjectPnlTransactions] = useState<
    Pick<TransactionWithDetails, "project_id" | "type" | "amount_in_vnd">[]
  >(() => cachedFinance?.projectPnlTransactions ?? []);
  const [exchangeRates, setExchangeRates] = useState<Record<CurrencyCode, number>>(
    () => cachedFinance?.rates ?? BASELINE_RATES_TO_VND
  );

  // AI OCR & CSV Import Modal + Yearly Report state
  const [isOcrModalOpen, setIsOcrModalOpen] = useState(false);
  const [isCsvImportOpen, setIsCsvImportOpen] = useState(false);
  const [reportYear, setReportYear] = useState<number>(() => new Date().getFullYear());
  const [prodYearlyTxs, setProdYearlyTxs] = useState<TransactionWithDetails[]>([]);
  const [prodPrevYearlyTxs, setProdPrevYearlyTxs] = useState<TransactionWithDetails[]>([]);
  const [isLoadingYearly, setIsLoadingYearly] = useState(false);
  const [refreshKey, setRefreshKey] = useState(0);

  // Load Data
  const loadFinanceData = useCallback(async () => {
    if (isLocalDemoMode()) {
      const demoProjects = peekStoredItem<Project[]>(DEMO_STORAGE_KEYS.BOARDS_PROJECTS, []);
      const demoCards = peekStoredItem<KanbanCardWithDetails[]>(DEMO_STORAGE_KEYS.BOARDS_CARDS, []);
      setProjects(demoProjects);
      setBoardCards(
        demoCards.map((c) => ({
          project_id: c.project_id,
          stopwatch_total_seconds: c.stopwatch_total_seconds || 0,
        }))
      );
      setIsLoading(false);
      setIsRefreshing(false);
      try {
        const ratesRes = await getLiveExchangeRatesAction();
        if (ratesRes.rates) {
          setExchangeRates(ratesRes.rates);
        }
      } catch {
        // Keep baseline fallback rates when offline
      }
      return;
    }

    if (!isUnlocked) return;
    const existingCache = getWorkspaceCache<FinanceBootstrapPayload>(user?.id, "finance");
    if (!existingCache) {
      setIsLoading(true);
    }

    try {
      setIsRefreshing(true);
      const res = await getFinanceBootstrapAction();
      if (res.success && res.data) {
        const d = res.data;
        setExchangeRates(d.rates || BASELINE_RATES_TO_VND);
        setProjects(d.projects);
        setBoardCards(d.boardCards);
        setWallets(d.wallets);
        setCategories(d.categories);
        setTransactions(d.transactions);
        setProdProjectPnlTransactions(d.projectPnlTransactions);
        setSplits(d.splits);
        setSubscriptions(d.subscriptions);
        setWorkspaceCache<FinanceBootstrapPayload>(user?.id, "finance", d);
      } else if (res.error && !/mở khóa|pin|locked/i.test(res.error)) {
        toast.error(res.error);
      }
    } catch (err) {
      console.warn("[FinancePage] Loading error:", err);
      toast.error("Không thể đồng bộ dữ liệu Tài chính.");
    } finally {
      setIsLoading(false);
      setIsRefreshing(false);
    }
  }, [isUnlocked, user?.id, setWallets, setCategories, setTransactions, setSplits, setSubscriptions]);

  useEffect(() => {
    loadFinanceData();
  }, [isUnlocked, loadFinanceData]);

  useEffect(() => {
    if (isDemo || !isUnlocked || activeTab !== "yearly") return;
    let cancelled = false;
    setIsLoadingYearly(true);
    Promise.all([
      getYearlyTransactionsAction(reportYear),
      getYearlyTransactionsAction(reportYear - 1),
    ])
      .then(([currRes, prevRes]) => {
        if (cancelled) return;
        if (currRes.success) setProdYearlyTxs(currRes.transactions || []);
        if (prevRes.success) setProdPrevYearlyTxs(prevRes.transactions || []);
      })
      .catch(() => {
        if (!cancelled) toast.error("Không thể tải dữ liệu báo cáo năm.");
      })
      .finally(() => {
        if (!cancelled) setIsLoadingYearly(false);
      });
    return () => {
      cancelled = true;
    };
  }, [isDemo, isUnlocked, activeTab, reportYear, refreshKey]);

  const handleManualRefresh = useCallback(() => {
    setRefreshKey((prev) => prev + 1);
    return loadFinanceData();
  }, [loadFinanceData]);

  // Compute live summary metrics
  const summary = useFinanceSummary({
    wallets,
    transactions,
    categories,
    splits,
    subscriptions,
    exchangeRates,
  });

  if (isLoading) {
    return (
      <div className="flex flex-col items-center justify-center min-h-[50vh] space-y-3">
        <Loader2 className="h-8 w-8 animate-spin text-primary" />
        <p className="text-sm font-medium text-muted-foreground">
          Đang khởi tạo Hệ thống Quản lý Tài chính & Tỷ giá hối đoái...
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-6 max-w-7xl mx-auto pb-28">
      {/* 1. Header Bar */}
      <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 border-b pb-4">
        <div>
          <div className="flex items-center gap-2.5">
            <h1 className="text-2xl sm:text-3xl font-bold tracking-tight">
              {t.pages.finance.title}
            </h1>
            <Badge
              variant="outline"
              className="gap-1 border-emerald-500/40 text-emerald-600 bg-emerald-500/10 font-semibold text-xs py-0.5"
            >
              <ShieldCheck className="h-3 w-3" />
              {t.pages.finance.badge}
            </Badge>
          </div>
          <p className="text-xs sm:text-sm text-muted-foreground mt-1">
            {t.pages.finance.subtitle}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 self-stretch sm:self-auto">
          <Button
            variant="outline"
            size="sm"
            onClick={handleManualRefresh}
            disabled={isRefreshing}
            className="h-9 gap-1.5 text-xs"
          >
            <RefreshCw className={cn("h-3.5 w-3.5", isRefreshing && "animate-spin")} />
            <span>Làm mới</span>
          </Button>

          <Button
            variant="outline"
            size="sm"
            onClick={() => setIsCsvImportOpen(true)}
            className="h-9 gap-1.5 text-xs"
          >
            <FileSpreadsheet className="h-3.5 w-3.5 text-emerald-500" />
            <span>Nhập sao kê CSV</span>
          </Button>

          <Button
            size="sm"
            onClick={() => setIsOcrModalOpen(true)}
            className="h-9 gap-1.5 text-xs bg-primary text-primary-foreground shadow-xs"
          >
            <Sparkles className="h-3.5 w-3.5" />
            <span>Quét Hóa Đơn AI</span>
          </Button>
        </div>
      </div>

      {/* 2. Top Net Worth & Multi-Currency Wallets Bar */}
      <NetWorthWalletsBar
        wallets={summary.walletSummaries}
        totalNetWorthVnd={summary.totalNetWorthVnd}
        currencyDistribution={summary.currencyDistribution}
        transactions={transactions}
        exchangeRates={exchangeRates}
        onRefresh={loadFinanceData}
      />

      {/* 3. Main Finance Tabs Navigation */}
      <Tabs
        value={activeTab}
        onValueChange={setActiveTab}
        className="w-full space-y-6"
      >
        <div className="border-b pb-1">
          <div className="overflow-x-auto pb-1">
            <TabsList className="inline-flex w-max min-w-full sm:w-auto h-auto p-1 gap-1">
              <TabsTrigger value="ledger" className="gap-1.5 text-xs font-semibold whitespace-nowrap px-3 py-1.5">
                <Receipt className="h-3.5 w-3.5 shrink-0" />
                <span>Sổ Giao Dịch</span>
              </TabsTrigger>
              <TabsTrigger value="splits" className="gap-1.5 text-xs font-semibold whitespace-nowrap px-3 py-1.5">
                <Users className="h-3.5 w-3.5 shrink-0" />
                <span>Chia Tiền Nhóm ({splits.length})</span>
              </TabsTrigger>
              <TabsTrigger value="subscriptions" className="gap-1.5 text-xs font-semibold whitespace-nowrap px-3 py-1.5">
                <CalendarClock className="h-3.5 w-3.5 shrink-0" />
                <span>Đăng Ký Định Kỳ</span>
              </TabsTrigger>
              <TabsTrigger value="analytics" className="gap-1.5 text-xs font-semibold whitespace-nowrap px-3 py-1.5">
                <BarChart3 className="h-3.5 w-3.5 shrink-0" />
                <span>Dòng Tiền &amp; Ngân Sách</span>
              </TabsTrigger>
              <TabsTrigger value="yearly" className="gap-1.5 text-xs font-semibold whitespace-nowrap px-3 py-1.5">
                <CalendarRange className="h-3.5 w-3.5 shrink-0" />
                <span>Báo Cáo Năm/Quý</span>
              </TabsTrigger>
            </TabsList>
          </div>
        </div>

        {/* TAB 1: SỔ GIAO DỊCH & THU CHI */}
        <TabsContent value="ledger" className="space-y-6 mt-0">
          <TransactionsLedger
            transactions={transactions}
            wallets={wallets}
            categories={categories}
            projects={projects}
            exchangeRates={exchangeRates}
            initialPrefill={ledgerPrefill}
            onPrefillConsumed={() => setLedgerPrefill(null)}
            onRefresh={loadFinanceData}
            onOpenOcrModal={() => setIsOcrModalOpen(true)}
          />
        </TabsContent>

        {/* TAB 2: CHIA TIỀN NHÓM (SPLIT BILLS & SETTLE UP) */}
        <TabsContent value="splits" className="space-y-6 mt-0">
          <SplitBillManager
            splits={splits}
            wallets={wallets}
            projects={projects}
            debtMatrix={summary.debtMatrix}
            exchangeRates={exchangeRates}
            onRefresh={loadFinanceData}
          />
        </TabsContent>

        {/* TAB 3: ĐĂNG KÝ ĐỊNH KỲ (SUBSCRIPTIONS) */}
        <TabsContent value="subscriptions" className="space-y-6 mt-0">
          <SubscriptionsTracker
            subscriptions={subscriptions}
            wallets={wallets}
            categories={categories}
            monthlyBurnVnd={summary.subscriptionsSummary.monthlyBurnVnd}
            yearlyBurnVnd={summary.subscriptionsSummary.yearlyBurnVnd}
            upcomingAlerts={summary.subscriptionsSummary.upcomingAlerts}
            exchangeRates={exchangeRates}
            onRefresh={loadFinanceData}
          />
        </TabsContent>

        {/* TAB 4: BÁO CÁO DÒNG TIỀN, NGÂN SÁCH, PROJECT P&L & MỤC TIÊU TIẾT KIỆM */}
        <TabsContent value="analytics" className="space-y-6 mt-0">
          <CashflowAnalyticsCharts
            transactions={transactions}
            categoryBudgets={summary.categoryBudgets}
            categories={categories}
            incomeThisMonthVnd={summary.currentMonthMetrics.incomeVnd}
            expenseThisMonthVnd={summary.currentMonthMetrics.expenseVnd}
            netSavingsThisMonthVnd={summary.currentMonthMetrics.netSavingsVnd}
            savingsRate={summary.currentMonthMetrics.savingsRate}
            onRefresh={loadFinanceData}
          />

          <SavingsGoalsPanel
            refreshKey={refreshKey}
            wallets={wallets}
            exchangeRates={exchangeRates}
            onWalletSynced={loadFinanceData}
          />

          <ProjectPnlPanel
            projects={projects}
            cards={boardCards}
            transactions={isDemo ? transactions : prodProjectPnlTransactions}
            exchangeRates={exchangeRates}
          />
        </TabsContent>

        {/* TAB 5: BÁO CÁO TỔNG KẾT NĂM & QUÝ */}
        <TabsContent value="yearly" className="space-y-6 mt-0">
          <YearlyReportPanel
            selectedYear={reportYear}
            onYearChange={setReportYear}
            transactions={isDemo ? transactions : prodYearlyTxs}
            previousYearTransactions={isDemo ? transactions : prodPrevYearlyTxs}
            isLoading={!isDemo && isLoadingYearly}
          />
        </TabsContent>
      </Tabs>

      {/* AI RECEIPT OCR MODAL */}
      {isOcrModalOpen && (
        <AiReceiptOcrModal
          isOpen={isOcrModalOpen}
          onOpenChange={setIsOcrModalOpen}
          wallets={wallets}
          categories={categories}
          projects={projects}
          exchangeRates={exchangeRates}
          onTransactionCreated={loadFinanceData}
        />
      )}

      {/* BANK CSV IMPORT MODAL */}
      {isCsvImportOpen && (
        <BankCsvImportModal
          open={isCsvImportOpen}
          onOpenChange={setIsCsvImportOpen}
          wallets={wallets}
          categories={categories}
          existingTransactions={transactions}
          exchangeRates={exchangeRates}
          onImported={() => {
            setRefreshKey((prev) => prev + 1);
            loadFinanceData();
          }}
        />
      )}
    </div>
  );
}

export default function FinancePage() {
  return (
    <SecurityLockGuard moduleName="Tài chính">
      <Suspense
        fallback={
          <div className="flex flex-col items-center justify-center min-h-[50vh] space-y-3">
            <Loader2 className="h-8 w-8 animate-spin text-primary" />
            <p className="text-sm font-medium text-muted-foreground">
              Đang xác thực và tải phân hệ Tài chính...
            </p>
          </div>
        }
      >
        <FinanceDashboardContent />
      </Suspense>
    </SecurityLockGuard>
  );
}
