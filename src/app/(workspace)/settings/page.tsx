"use client";

import { useState, useEffect, useTransition, useRef } from "react";
import { useAuthUser, saveDemoProfilePatch } from "@/features/auth/hooks/use-auth-user";
import {
  updateProfileAction,
  changePasswordAction,
  updateSecuritySettingsAction,
  updateNotificationSettingsAction,
  saveUserAIKeyAction,
  deleteUserAIKeyAction,
  getUserAIKeysSummaryAction,
  getGoogleWorkspaceStatusAction,
  disconnectGoogleWorkspaceAction,
  generateTelegramLinkTokenAction,
} from "@/features/auth/actions";
import {
  sendTestTelegramNotificationAction,
  sendTestWebPushAction,
  getAiTokenUsageStatsAction,
  type AiTokenUsageStats,
} from "@/features/integrations/actions";
import { getNotesAction, getNotebooksAction } from "@/features/notes/actions";
import {
  getTransactionsAction,
  getWalletsAction,
  getFinanceCategoriesAction,
  getExpenseSplitsAction,
  getSubscriptionsAction,
} from "@/features/finance/actions";
import { getSavingsGoalsAction } from "@/features/finance/savings-actions";
import { getPersonalTasksAction, getCalendarEventsAction } from "@/features/calendar/actions";
import { getContactsAction } from "@/features/crm/actions";
import { getHabitsAction } from "@/features/habits/actions";
import { getProjectsAction } from "@/features/boards/actions";
import { PinSetupDialog } from "@/features/auth/components/pin-setup-dialog";
import { ThemeToggle } from "@/components/layout/theme-toggle";
import { LanguageToggle } from "@/components/layout/language-toggle";
import { useI18n } from "@/lib/i18n/locale-store";
import { usePwaInstall } from "@/hooks/use-pwa-install";
import { AppDownloadDialog } from "@/components/layout/app-download-dialog";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { SUPPORTED_CURRENCIES } from "@/lib/currency/exchange-rate";
import { createClient } from "@/lib/supabase/client";
import { toast } from "sonner";
import { format } from "date-fns";
import {
  User,
  Bot,
  Cloud,
  ShieldCheck,
  Bell,
  Save,
  CheckCircle2,
  Trash2,
  KeyRound,
  Fingerprint,
  RefreshCw,
  Send,
  Loader2,
  ExternalLink,
  Sparkles,
  Sun,
  Database,
  Download,
  Upload,
  FileText,
  FileSpreadsheet,
  Camera,
  Lock,
} from "lucide-react";
import { isLocalDemoMode } from "@/lib/demo-mode";
import {
  DEMO_STORAGE_KEYS,
  getStoredItem,
  clearAllWorkspaceToBlank,
  getStoredDemoDataStats,
} from "@/lib/offline/local-persistence";
import type { WorkspaceBackupPayload } from "@/lib/offline/workspace-backup";
import {
  CurrencyCode,
  NoteWithDetails,
  NotificationChannel,
  TransactionWithDetails,
} from "@/types/database.types";
import {
  readWorkspaceUiState,
  saveWorkspaceUiState,
} from "@/lib/cache/workspace-cache";
import { GoogleWorkspaceSyncPanel, AIBriefingCenterModal } from "@/features/integrations";

interface AIKeySummary {
  provider: "openai" | "anthropic" | "google";
  maskedKey: string;
  isActive: boolean;
  updatedAt: string;
}

function urlBase64ToUint8Array(base64String: string): Uint8Array<ArrayBuffer> {
  const padding = "=".repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, "+").replace(/_/g, "/");
  const rawData = atob(base64);
  const buffer = new ArrayBuffer(rawData.length);
  const outputArray = new Uint8Array(buffer);
  for (let i = 0; i < rawData.length; ++i) {
    outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray;
}

const ALLOWED_AVATAR_MIME_TYPES = new Set(["image/png", "image/jpeg", "image/webp"]);
const MAX_RAW_AVATAR_BYTES = 5 * 1024 * 1024;
const MAX_AVATAR_DATA_URL_LENGTH = 140_000;
const AVATAR_SIZE_PX = 192;

async function resizeAvatarToDataUrl(file: File): Promise<string> {
  if (!ALLOWED_AVATAR_MIME_TYPES.has(file.type)) {
    throw new Error("Chỉ hỗ trợ ảnh định dạng PNG, JPG hoặc WebP.");
  }
  if (file.size > MAX_RAW_AVATAR_BYTES) {
    throw new Error("Ảnh gốc quá lớn (tối đa 5MB).");
  }

  const rawDataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () =>
      typeof reader.result === "string"
        ? resolve(reader.result)
        : reject(new Error("Không thể đọc dữ liệu ảnh."));
    reader.onerror = () => reject(new Error("Không thể đọc tệp ảnh."));
    reader.readAsDataURL(file);
  });

  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const el = new window.Image();
    el.onload = () => resolve(el);
    el.onerror = () => reject(new Error("Tệp ảnh không hợp lệ hoặc bị hỏng."));
    el.src = rawDataUrl;
  });

  const minSide = Math.min(img.naturalWidth || img.width, img.naturalHeight || img.height);
  if (!minSide) {
    throw new Error("Không thể xác định kích thước ảnh.");
  }

  const sx = Math.floor(((img.naturalWidth || img.width) - minSide) / 2);
  const sy = Math.floor(((img.naturalHeight || img.height) - minSide) / 2);

  const canvas = document.createElement("canvas");
  canvas.width = AVATAR_SIZE_PX;
  canvas.height = AVATAR_SIZE_PX;
  const ctx = canvas.getContext("2d");
  if (!ctx) {
    throw new Error("Trình duyệt không hỗ trợ xử lý ảnh Canvas.");
  }

  ctx.drawImage(img, sx, sy, minSide, minSide, 0, 0, AVATAR_SIZE_PX, AVATAR_SIZE_PX);

  let output = canvas.toDataURL("image/webp", 0.82);
  if (!output.startsWith("data:image/webp")) {
    output = canvas.toDataURL("image/jpeg", 0.84);
  }
  if (output.length > MAX_AVATAR_DATA_URL_LENGTH) {
    output = canvas.toDataURL("image/jpeg", 0.7);
  }
  if (output.length > MAX_AVATAR_DATA_URL_LENGTH) {
    throw new Error("Ảnh sau khi nén vẫn vượt giới hạn (~100KB). Vui lòng chọn ảnh đơn giản hơn.");
  }

  return output;
}

interface GoogleStatus {
  connected: boolean;
  connectedEmail: string | null;
  scopes: string[];
  updatedAt: string | null;
}

export default function SettingsPage() {
  const { user, profile, loading: isUserLoading, refreshProfile } = useAuthUser();
  const { canInstall, isInstalled, isIOS, isDesktopApp, promptInstall } = usePwaInstall();
  const { t } = useI18n();
  const [downloadDialogOpen, setDownloadDialogOpen] = useState(false);
  const [isPending, startTransition] = useTransition();

  // Tab 1: Profile State
  const [fullName, setFullName] = useState("");
  const [defaultCurrency, setDefaultCurrency] = useState<CurrencyCode>("VND");
  const [timezone, setTimezone] = useState("Asia/Ho_Chi_Minh");
  const [avatarUrl, setAvatarUrl] = useState<string | null>(null);
  const [isProcessingAvatar, setIsProcessingAvatar] = useState(false);
  const avatarFileInputRef = useRef<HTMLInputElement | null>(null);

  // Tab 2: AI BYOK State
  const [aiKeys, setAiKeys] = useState<AIKeySummary[]>([]);
  const [aiTokenStats, setAiTokenStats] = useState<AiTokenUsageStats | null>(null);
  const [selectedProvider, setSelectedProvider] = useState<"openai" | "anthropic" | "google">("google");
  const [apiKeyInput, setApiKeyInput] = useState("");
  const [isSavingAIKey, setIsSavingAIKey] = useState(false);

  // Tab 3: Google Workspace State
  const [googleStatus, setGoogleStatus] = useState<GoogleStatus>({
    connected: false,
    connectedEmail: null,
    scopes: [],
    updatedAt: null,
  });
  const [isLoadingGoogle, setIsLoadingGoogle] = useState(false);

  // Tab 4: Security Lock State
  const [lockFinance, setLockFinance] = useState(true);
  const [lockVault, setLockVault] = useState(true);
  const [autoLockTimeout, setAutoLockTimeout] = useState(15);
  const [isPinDialogOpen, setIsPinDialogOpen] = useState(false);
  const [pinDialogIntent, setPinDialogIntent] = useState<"pin" | "biometric">("pin");
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmNewPassword, setConfirmNewPassword] = useState("");
  const [isChangingPassword, setIsChangingPassword] = useState(false);

  // Tab 5: Notifications State
  const [morningBriefing, setMorningBriefing] = useState(true);
  const [briefingTime, setBriefingTime] = useState("07:00");
  const [channels, setChannels] = useState<NotificationChannel[]>(["in_app", "push"]);
  const [telegramChatId, setTelegramChatId] = useState("");
  const [pendingTelegramUnlink, setPendingTelegramUnlink] = useState(false);
  const [telegramLinkCommand, setTelegramLinkCommand] = useState<string | null>(null);
  const [isGeneratingLink, setIsGeneratingLink] = useState(false);
  const [isBriefingModalOpen, setIsBriefingModalOpen] = useState(false);
  const [pushPermission, setPushPermission] = useState<string>("default");
  const [isPushSubscribed, setIsPushSubscribed] = useState(false);
  const [isPushBusy, setIsPushBusy] = useState(false);

  // Sync state from profile when loaded
  useEffect(() => {
    if (profile) {
      setFullName(profile.full_name || "");
      setDefaultCurrency(profile.default_currency || "VND");
      setTimezone(profile.timezone || "Asia/Ho_Chi_Minh");
      setAvatarUrl(profile.avatar_url || null);

      setLockFinance(profile.lock_finance_module);
      setLockVault(profile.lock_vault_module);
      setAutoLockTimeout(profile.auto_lock_timeout_minutes || 15);

      setMorningBriefing(profile.morning_briefing_enabled);
      setBriefingTime(profile.morning_briefing_time || "07:00");
      setChannels(profile.notification_channels || ["in_app", "push"]);
      setTelegramChatId(profile.telegram_chat_id || "");
      setPendingTelegramUnlink(false);
    }
  }, [profile]);

  // Demo Mode Local Storage Stats & Reset Handler
  const [storageStats, setStorageStats] = useState({ keyCount: 0, approxBytes: 0 });
  const [isExportingBackup, setIsExportingBackup] = useState(false);
  const [isExportingMarkdown, setIsExportingMarkdown] = useState(false);
  const [isExportingCsv, setIsExportingCsv] = useState(false);
  const [activeTab, setActiveTab] = useState<string>("profile");
  const tabHydratedRef = useRef(false);

  useEffect(() => {
    const saved = readWorkspaceUiState<string>(user?.id, "settings_tab");
    const allowed = new Set(["profile", "ai", "google", "security", "notifications", "data"]);
    if (saved && allowed.has(saved)) {
      setActiveTab(saved);
    }
    tabHydratedRef.current = true;
  }, [user?.id]);

  const handleSettingsTabChange = (next: string) => {
    setActiveTab(next);
    saveWorkspaceUiState(user?.id, "settings_tab", next);
  };
  const backupFileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (typeof window === "undefined") return;
    setStorageStats(getStoredDemoDataStats());
    if ("Notification" in window) {
      setPushPermission(Notification.permission);
    }
    if ("serviceWorker" in navigator) {
      navigator.serviceWorker.getRegistration().then(async (reg) => {
        if (!reg) return;
        try {
          const sub = await reg.pushManager?.getSubscription();
          if (sub) setIsPushSubscribed(true);
        } catch {
          // ignore unsupported pushManager
        }
      });
    }
  }, []);

  const DEMO_AI_KEYS_STORAGE = "workspace_demo_ai_keys";
  const DEMO_GOOGLE_STATUS_STORAGE = "workspace_demo_google_status";
  const isDemo = isLocalDemoMode();

  const handleClearLocalWorkspace = async () => {
    if (
      confirm(
        "Bạn có chắc chắn muốn xóa trắng dữ liệu cục bộ? Tất cả thẻ Kanban, lịch, thu chi, ghi chú và két sắt lưu trên trình duyệt sẽ bị xóa."
      )
    ) {
      await clearAllWorkspaceToBlank();
      setStorageStats(getStoredDemoDataStats());
      toast.success("Đã xóa trắng toàn bộ dữ liệu cục bộ!");
      window.location.reload();
    }
  };

  const isPinLockError = (errMsg?: string) =>
    Boolean(errMsg && /mở khóa|pin|locked/i.test(errMsg));

  const handleExportWorkspaceJson = async () => {
    setIsExportingBackup(true);
    try {
      const dateStamp = format(new Date(), "yyyy-MM-dd");
      if (isDemo) {
        const { buildLocalWorkspaceBackupJson, downloadTextFile } = await import(
          "@/lib/offline/workspace-backup"
        );
        const payload = buildLocalWorkspaceBackupJson();
        const count = Object.keys(payload.data).length;
        downloadTextFile(
          JSON.stringify(payload, null, 2),
          `workspace-os-backup-${dateStamp}.json`,
          "application/json;charset=utf-8"
        );
        toast.success(`Đã xuất bản sao lưu Workspace (${count} bảng dữ liệu)!`);
        return;
      }

      const [
        projectsRes,
        notebooksRes,
        notesRes,
        tasksRes,
        eventsRes,
        contactsRes,
        habitsRes,
        walletsRes,
        categoriesRes,
        txRes,
        splitsRes,
        subsRes,
        goalsRes,
      ] = await Promise.all([
        getProjectsAction(),
        getNotebooksAction(),
        getNotesAction(),
        getPersonalTasksAction(),
        getCalendarEventsAction("2020-01-01T00:00:00.000Z", "2035-12-31T23:59:59.999Z"),
        getContactsAction(),
        getHabitsAction(),
        getWalletsAction(),
        getFinanceCategoriesAction(),
        getTransactionsAction({ limit: 5000 }),
        getExpenseSplitsAction(),
        getSubscriptionsAction(),
        getSavingsGoalsAction(),
      ]);

      const exportEntries: Array<{
        key: string;
        label: string;
        success: boolean;
        error?: string;
        value: unknown;
      }> = [
        { key: DEMO_STORAGE_KEYS.BOARDS_PROJECTS, label: "Dự án", success: projectsRes.success, error: projectsRes.error, value: projectsRes.projects || [] },
        { key: DEMO_STORAGE_KEYS.NOTES_NOTEBOOKS, label: "Sổ tay", success: notebooksRes.success, error: notebooksRes.error, value: notebooksRes.notebooks || [] },
        { key: DEMO_STORAGE_KEYS.NOTES_LIST, label: "Ghi chú", success: notesRes.success, error: notesRes.error, value: notesRes.notes || [] },
        { key: DEMO_STORAGE_KEYS.CALENDAR_TASKS, label: "Nhiệm vụ cá nhân", success: tasksRes.success, error: tasksRes.error, value: tasksRes.tasks || [] },
        { key: DEMO_STORAGE_KEYS.CALENDAR_EVENTS, label: "Lịch hẹn", success: eventsRes.success, error: eventsRes.error, value: eventsRes.events || [] },
        { key: DEMO_STORAGE_KEYS.CRM_CONTACTS, label: "CRM", success: contactsRes.success, error: contactsRes.error, value: contactsRes.contacts || [] },
        { key: DEMO_STORAGE_KEYS.HABITS_LIST, label: "Thói quen", success: habitsRes.success, error: habitsRes.error, value: habitsRes.habits || [] },
        { key: DEMO_STORAGE_KEYS.FINANCE_WALLETS, label: "Tài chính (Ví)", success: walletsRes.success, error: walletsRes.error, value: walletsRes.wallets || [] },
        { key: DEMO_STORAGE_KEYS.FINANCE_CATEGORIES, label: "Tài chính (Danh mục)", success: categoriesRes.success, error: categoriesRes.error, value: categoriesRes.categories || [] },
        { key: DEMO_STORAGE_KEYS.FINANCE_TRANSACTIONS, label: "Tài chính (Giao dịch)", success: txRes.success, error: txRes.error, value: txRes.transactions || [] },
        { key: DEMO_STORAGE_KEYS.FINANCE_SPLITS, label: "Tài chính (Chia tiền)", success: splitsRes.success, error: splitsRes.error, value: splitsRes.splits || [] },
        { key: DEMO_STORAGE_KEYS.FINANCE_SUBSCRIPTIONS, label: "Tài chính (Định kỳ)", success: subsRes.success, error: subsRes.error, value: subsRes.subscriptions || [] },
        { key: DEMO_STORAGE_KEYS.FINANCE_SAVINGS_GOALS, label: "Tài chính (Mục tiêu)", success: goalsRes.success, error: goalsRes.error, value: goalsRes.goals || [] },
      ];

      const data: Record<string, unknown> = {};
      const skippedLockedModules: string[] = [];
      const failedModules: string[] = [];

      for (const entry of exportEntries) {
        if (entry.success) {
          data[entry.key] = entry.value;
        } else if (isPinLockError(entry.error)) {
          skippedLockedModules.push(entry.label);
        } else {
          failedModules.push(entry.label);
        }
      }

      if (Object.keys(data).length === 0) {
        toast.error(
          skippedLockedModules.length > 0
            ? "Không thể xuất sao lưu vì các phân hệ đều đang khóa PIN hoặc lỗi tải dữ liệu."
            : "Không thể tải dữ liệu từ máy chủ để sao lưu."
        );
        return;
      }

      const payload: WorkspaceBackupPayload = {
        schemaVersion: "2.0",
        exportedAt: new Date().toISOString(),
        mode: "supabase",
        data,
        ...(skippedLockedModules.length > 0 || failedModules.length > 0
          ? {
              meta: {
                ...(skippedLockedModules.length > 0 ? { skippedLockedModules } : {}),
                ...(failedModules.length > 0 ? { failedModules } : {}),
              },
            }
          : {}),
      };

      const { downloadTextFile } = await import("@/lib/offline/workspace-backup");
      downloadTextFile(
        JSON.stringify(payload, null, 2),
        `workspace-os-backup-${dateStamp}.json`,
        "application/json;charset=utf-8"
      );

      if (skippedLockedModules.length > 0 || failedModules.length > 0) {
        const parts: string[] = [];
        if (skippedLockedModules.length > 0) {
          parts.push(`đang khóa PIN: Tài chính (mở khóa tại /finance để sao lưu đầy đủ)`);
        }
        if (failedModules.length > 0) {
          parts.push(`lỗi tải: ${failedModules.join(", ")}`);
        }
        toast.warning(
          `Đã xuất ${Object.keys(data).length} bảng dữ liệu, nhưng đã bỏ qua (${parts.join("; ")}).`
        );
      } else {
        toast.success(`Đã xuất bản sao lưu dữ liệu Workspace (${Object.keys(data).length} bảng) thành công!`);
      }
    } catch (err: any) {
      toast.error(err?.message || "Lỗi xuất bản sao lưu Workspace.");
    } finally {
      setIsExportingBackup(false);
    }
  };

  const handleExportSecondBrainMarkdown = async () => {
    setIsExportingMarkdown(true);
    try {
      const dateStamp = format(new Date(), "yyyy-MM-dd");
      let notes: NoteWithDetails[] = [];
      if (isDemo) {
        notes = getStoredItem<NoteWithDetails[]>(DEMO_STORAGE_KEYS.NOTES_LIST, []);
      } else {
        const notesRes = await getNotesAction();
        if (!notesRes.success) {
          toast.error(notesRes.error || "Không thể tải ghi chú Second Brain để xuất.");
          return;
        }
        notes = notesRes.notes || [];
      }

      if (notes.length === 0) {
        toast.info("Chưa có ghi chú nào để xuất. Hãy tạo ghi chú hoặc mở phân hệ Second Brain trước.");
        return;
      }

      const { buildSecondBrainMarkdownBundle, downloadTextFile } = await import(
        "@/lib/offline/workspace-backup"
      );
      const md = buildSecondBrainMarkdownBundle(notes);
      downloadTextFile(
        md,
        `second-brain-notes-${dateStamp}.md`,
        "text/markdown;charset=utf-8"
      );
      toast.success(`Đã xuất ${notes.length} ghi chú Second Brain sang tệp Markdown (.md)!`);
    } catch (err: any) {
      toast.error(err?.message || "Lỗi xuất ghi chú Markdown.");
    } finally {
      setIsExportingMarkdown(false);
    }
  };

  const handleExportFinanceCsv = async () => {
    setIsExportingCsv(true);
    try {
      const dateStamp = format(new Date(), "yyyy-MM-dd");
      let txs: TransactionWithDetails[] = [];
      if (isDemo) {
        txs = getStoredItem<TransactionWithDetails[]>(DEMO_STORAGE_KEYS.FINANCE_TRANSACTIONS, []);
      } else {
        const res = await getTransactionsAction({ limit: 5000 });
        if (!res.success) {
          if (isPinLockError(res.error)) {
            toast.warning(
              "Phân hệ Tài chính đang khóa PIN 2 lớp. Vui lòng mở khóa tại trang Tài chính (/finance) trước khi xuất CSV."
            );
          } else {
            toast.error(res.error || "Không thể tải dữ liệu giao dịch tài chính.");
          }
          return;
        }
        txs = res.transactions || [];
      }

      if (txs.length === 0) {
        toast.info("Chưa có giao dịch tài chính nào để xuất CSV.");
        return;
      }

      const { downloadTransactionsCsv } = await import(
        "@/features/finance/utils/export-csv"
      );
      downloadTransactionsCsv(txs, `so-giao-dich-${dateStamp}.csv`);
      toast.success(`Đã xuất ${txs.length} giao dịch Tài chính sang CSV (chuẩn Excel UTF-8)!`);
    } catch (err: any) {
      toast.error(err?.message || "Lỗi xuất sổ giao dịch CSV.");
    } finally {
      setIsExportingCsv(false);
    }
  };

  const handleRestoreBackupFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;

    try {
      const [rawText, backupMod] = await Promise.all([
        file.text(),
        import("@/lib/offline/workspace-backup"),
      ]);
      const parsed = backupMod.parseAndValidateWorkspaceBackup(rawText);
      if (!parsed.valid || !parsed.payload) {
        toast.error(parsed.error || "Tệp sao lưu không hợp lệ.");
        return;
      }

      const exportedDate = parsed.payload.exportedAt.slice(0, 10);
      if (
        !confirm(
          `Xác nhận khôi phục ${parsed.tableCount} bảng dữ liệu từ tệp sao lưu ngày ${exportedDate}? Dữ liệu cục bộ hiện tại ở các bảng tương ứng sẽ được ghi đè.`
        )
      ) {
        return;
      }

      const restoredCount = backupMod.restoreLocalWorkspaceBackup(parsed.payload);
      setStorageStats(getStoredDemoDataStats());
      toast.success(`Đã khôi phục thành công ${restoredCount} bảng dữ liệu! Đang tải lại...`);
      setTimeout(() => window.location.reload(), 600);
    } catch {
      toast.error("Không thể đọc tệp sao lưu. Vui lòng thử lại.");
    }
  };

  // Load AI Keys Summary & Google Status
  const loadAIKeysAndGoogle = async () => {
    if (isDemo) {
      try {
        const rawKeys = localStorage.getItem(DEMO_AI_KEYS_STORAGE);
        if (rawKeys) {
          setAiKeys(JSON.parse(rawKeys));
        } else {
          setAiKeys([]);
        }

        const rawGoogle = localStorage.getItem(DEMO_GOOGLE_STATUS_STORAGE);
        if (rawGoogle) {
          setGoogleStatus(JSON.parse(rawGoogle));
        } else {
          setGoogleStatus({
            connected: false,
            connectedEmail: null,
            scopes: [],
            updatedAt: null,
          });
        }
        const tokenRes = await getAiTokenUsageStatsAction(30);
        if (tokenRes.success && tokenRes.stats) {
          setAiTokenStats(tokenRes.stats);
        }
      } catch {
        // ignore storage errors
      }
      return;
    }

    try {
      const [keys, gStatus, tokenRes] = await Promise.all([
        getUserAIKeysSummaryAction(),
        getGoogleWorkspaceStatusAction(),
        getAiTokenUsageStatsAction(30),
      ]);
      setAiKeys(keys);
      setGoogleStatus(gStatus);
      if (tokenRes.success && tokenRes.stats) {
        setAiTokenStats(tokenRes.stats);
      }
    } catch (err) {
      console.error("[Settings] Error loading background statuses:", err);
    }
  };

  useEffect(() => {
    loadAIKeysAndGoogle();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user]);

  // Tab 1 Action
  const handleAvatarFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setIsProcessingAvatar(true);
    try {
      const compressed = await resizeAvatarToDataUrl(file);
      setAvatarUrl(compressed);
      toast.info("Đã tải ảnh đại diện mới. Hãy bấm 'Lưu thông tin hồ sơ' để áp dụng.");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Không thể xử lý ảnh đại diện.");
    } finally {
      setIsProcessingAvatar(false);
      e.target.value = "";
    }
  };

  const handleSaveProfile = () => {
    startTransition(async () => {
      try {
      if (isDemo) {
        if (!fullName.trim()) {
          toast.error("Vui lòng nhập họ và tên.");
          return;
        }
        saveDemoProfilePatch({
          full_name: fullName.trim(),
          default_currency: defaultCurrency,
          timezone,
          avatar_url: avatarUrl,
        });
          toast.success("Cập nhật thông tin hồ sơ và tiền tệ thành công!");
          refreshProfile();
          return;
        }

        const res = await updateProfileAction({
          fullName,
          defaultCurrency,
          timezone,
          avatarUrl,
        });

        if (res.success) {
          toast.success("Cập nhật thông tin hồ sơ và tiền tệ thành công!");
          refreshProfile();
        } else {
          toast.error(res.error || "Không thể lưu thông tin hồ sơ.");
        }
      } catch {
        toast.error("Lỗi kết nối khi lưu hồ sơ.");
      }
    });
  };

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (newPassword.length < 10) {
      toast.error("Mật khẩu mới phải có ít nhất 10 ký tự.");
      return;
    }
    if (newPassword !== confirmNewPassword) {
      toast.error("Mật khẩu xác nhận không khớp.");
      return;
    }
    if (newPassword === currentPassword) {
      toast.error("Mật khẩu mới phải khác mật khẩu hiện tại.");
      return;
    }

    setIsChangingPassword(true);
    try {
      const res = await changePasswordAction({
        currentPassword,
        newPassword,
        confirmNewPassword,
      });

      if (res.success) {
        setCurrentPassword("");
        setNewPassword("");
        setConfirmNewPassword("");
        if ("demo" in res && res.demo) {
          toast.success("Kiểm tra đổi mật khẩu thành công (Chế độ Demo cục bộ).");
        } else {
          toast.success("Đã cập nhật mật khẩu đăng nhập thành công!");
        }
      } else {
        toast.error(res.error || "Không thể đổi mật khẩu.");
      }
    } catch {
      toast.error("Lỗi kết nối khi đổi mật khẩu.");
    } finally {
      setIsChangingPassword(false);
    }
  };

  // Tab 2 Actions (BYOK)
  const handleSaveAIKey = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = apiKeyInput.trim();
    if (trimmed.length < 10) {
      toast.error("Khóa API không hợp lệ hoặc quá ngắn (tối thiểu 10 ký tự).");
      return;
    }

    setIsSavingAIKey(true);
    try {
      if (isDemo) {
        const maskedKey = `${trimmed.slice(0, 4)}••••••••••••${trimmed.slice(-4)}`;
        const nextKeys: AIKeySummary[] = [
          ...aiKeys.filter((k) => k.provider !== selectedProvider),
          {
            provider: selectedProvider,
            maskedKey,
            isActive: true,
            updatedAt: new Date().toISOString(),
          },
        ];
        localStorage.setItem(DEMO_AI_KEYS_STORAGE, JSON.stringify(nextKeys));
        setAiKeys(nextKeys);
        setApiKeyInput("");
        toast.success(`Đã lưu khóa API (Demo) cho ${selectedProvider.toUpperCase()}!`);
        return;
      }

      const res = await saveUserAIKeyAction(selectedProvider, trimmed);
      if (res.success) {
        toast.success(`Đã mã hóa AES-256-GCM và lưu khóa API cho ${selectedProvider.toUpperCase()}!`);
        setApiKeyInput("");
        await loadAIKeysAndGoogle();
      } else {
        toast.error(res.error || "Không thể lưu khóa API.");
      }
    } catch {
      toast.error("Lỗi kết nối khi lưu khóa API.");
    } finally {
      setIsSavingAIKey(false);
    }
  };

  const handleDeleteAIKey = async (provider: "openai" | "anthropic" | "google") => {
    if (!confirm(`Bạn có chắc chắn muốn xóa khóa API của ${provider.toUpperCase()}?`)) return;

    try {
      if (isDemo) {
        const nextKeys = aiKeys.filter((k) => k.provider !== provider);
        localStorage.setItem(DEMO_AI_KEYS_STORAGE, JSON.stringify(nextKeys));
        setAiKeys(nextKeys);
        toast.success(`Đã xóa cấu hình khóa cho ${provider.toUpperCase()}`);
        return;
      }

      const res = await deleteUserAIKeyAction(provider);
      if (res.success) {
        toast.success(`Đã xóa cấu hình khóa cho ${provider.toUpperCase()}`);
        await loadAIKeysAndGoogle();
      } else {
        toast.error(res.error || "Không thể xóa khóa.");
      }
    } catch {
      toast.error("Lỗi khi xóa khóa API.");
    }
  };

  // Tab 3 Actions (Google Workspace)
  const handleConnectGoogle = async () => {
    if (isDemo) {
      const connectedStatus: GoogleStatus = {
        connected: true,
        connectedEmail: "user@workspace.local",
        scopes: [
          "https://www.googleapis.com/auth/calendar",
          "https://www.googleapis.com/auth/drive.file",
        ],
        updatedAt: new Date().toISOString(),
      };
      localStorage.setItem(DEMO_GOOGLE_STATUS_STORAGE, JSON.stringify(connectedStatus));
      setGoogleStatus(connectedStatus);
      toast.success("Đã kết nối Google Workspace cục bộ.");
      return;
    }

    setIsLoadingGoogle(true);
    try {
      const supabase = createClient();
      const origin = window.location.origin;

      const { error } = await supabase.auth.signInWithOAuth({
        provider: "google",
        options: {
          scopes:
            "openid email profile https://www.googleapis.com/auth/drive.file https://www.googleapis.com/auth/calendar.events",
          queryParams: {
            access_type: "offline",
            prompt: "consent",
          },
          redirectTo: `${origin}/api/auth/callback?next=/settings`,
        },
      });

      if (error) {
        toast.error(`Kết nối thất bại: ${error.message}`);
        setIsLoadingGoogle(false);
      }
    } catch {
      toast.error("Không thể kết nối đến Google OAuth.");
      setIsLoadingGoogle(false);
    }
  };

  const handleDisconnectGoogle = async () => {
    if (!confirm("Ngắt kết nối Google Workspace? Thẻ 4gaBoards và Lịch sẽ tạm dừng đồng bộ Drive/Calendar.")) return;

    setIsLoadingGoogle(true);
    try {
      if (isDemo) {
        const disconnectedStatus: GoogleStatus = {
          connected: false,
          connectedEmail: null,
          scopes: [],
          updatedAt: null,
        };
        localStorage.setItem(DEMO_GOOGLE_STATUS_STORAGE, JSON.stringify(disconnectedStatus));
        setGoogleStatus(disconnectedStatus);
        toast.success("Đã ngắt kết nối Google Workspace (Local Demo Mode).");
        return;
      }

      const res = await disconnectGoogleWorkspaceAction();
      if (res.success) {
        toast.success("Đã ngắt kết nối Google Workspace thành công.");
        await loadAIKeysAndGoogle();
      } else {
        toast.error(res.error || "Không thể ngắt kết nối.");
      }
    } catch {
      toast.error("Lỗi kết nối khi ngắt Google Workspace.");
    } finally {
      setIsLoadingGoogle(false);
    }
  };

  // Tab 4 Action (Security Lock Settings)
  const handleSaveSecuritySettings = () => {
    startTransition(async () => {
      try {
        if (isDemo) {
          saveDemoProfilePatch({
            lock_finance_module: lockFinance,
            lock_vault_module: lockVault,
            auto_lock_timeout_minutes: autoLockTimeout,
            biometric_enabled: profile?.biometric_enabled ?? false,
          });
          toast.success("Cập nhật cài đặt khóa bảo mật 2 lớp thành công!");
          refreshProfile();
          return;
        }

        const res = await updateSecuritySettingsAction({
          lockFinanceModule: lockFinance,
          lockVaultModule: lockVault,
          autoLockTimeoutMinutes: autoLockTimeout,
          biometricEnabled: profile?.biometric_enabled ?? false,
        });

        if (res.success) {
          toast.success("Cập nhật cài đặt khóa bảo mật 2 lớp thành công!");
          refreshProfile();
        } else {
          toast.error(res.error || "Không thể lưu cài đặt bảo mật.");
        }
      } catch {
        toast.error("Lỗi kết nối khi lưu cài đặt bảo mật.");
      }
    });
  };

  // Tab 5 Action (Notification Settings)
  const handleSaveNotifications = () => {
    startTransition(async () => {
      try {
        if (isDemo) {
          saveDemoProfilePatch({
            morning_briefing_enabled: morningBriefing,
            morning_briefing_time: briefingTime,
            notification_channels: channels,
            telegram_chat_id: telegramChatId.trim() || null,
          });
          toast.success("Cập nhật cấu hình thông báo & Morning Briefing thành công!");
          refreshProfile();
          return;
        }

        const res = await updateNotificationSettingsAction({
          morningBriefingEnabled: morningBriefing,
          morningBriefingTime: briefingTime,
          notificationChannels: channels,
          telegramChatId: pendingTelegramUnlink ? null : telegramChatId.trim() || null,
          unlinkTelegram: pendingTelegramUnlink,
        });

        if (res.success) {
          setPendingTelegramUnlink(false);
          toast.success("Cập nhật cấu hình thông báo & Morning Briefing thành công!");
          refreshProfile();
        } else {
          toast.error(res.error || "Không thể lưu cài đặt thông báo.");
        }
      } catch {
        toast.error("Lỗi kết nối khi lưu cấu hình thông báo.");
      }
    });
  };

  const handleEnableWebPush = async () => {
    if (typeof window === "undefined" || !("Notification" in window)) {
      toast.error("Trình duyệt hiện tại không hỗ trợ Web Notification.");
      return;
    }

    setIsPushBusy(true);
    try {
      const perm = await Notification.requestPermission();
      setPushPermission(perm);
      if (perm !== "granted") {
        toast.warning("Bạn chưa cấp quyền thông báo trên trình duyệt.");
        return;
      }

      if (isDemo) {
        setIsPushSubscribed(true);
        new Notification("Kayden Base", {
          body: "Đã bật thông báo Web Push!",
        });
        toast.success("Đã bật Web Notification trên trình duyệt!");
        return;
      }

      const configRes = await fetch("/api/push/subscribe");
      const configJson = await configRes.json();
      if (!configJson?.configured || !configJson?.publicKey) {
        toast.info("Trình duyệt đã cấp quyền Notification. Cần cấu hình VAPID Keys ở server để nhận Push nền khi đóng tab.");
        return;
      }

      if (!("serviceWorker" in navigator)) {
        toast.error("Trình duyệt không hỗ trợ Service Worker.");
        return;
      }

      const reg = await navigator.serviceWorker.ready;
      let subscription = await reg.pushManager.getSubscription();
      if (!subscription) {
        subscription = await reg.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: urlBase64ToUint8Array(configJson.publicKey),
        });
      }

      const saveRes = await fetch("/api/push/subscribe", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(subscription.toJSON()),
      });
      if (saveRes.ok) {
        setIsPushSubscribed(true);
        toast.success("Đã đăng ký Web Push PWA cho thiết bị này!");
      } else {
        toast.error("Không thể lưu đăng ký Push lên hệ thống.");
      }
    } catch {
      toast.error("Không thể kích hoạt Web Push trên thiết bị này.");
    } finally {
      setIsPushBusy(false);
    }
  };

  const handleDisableWebPush = async () => {
    setIsPushBusy(true);
    try {
      if ("serviceWorker" in navigator) {
        const reg = await navigator.serviceWorker.getRegistration();
        const sub = await reg?.pushManager?.getSubscription();
        if (sub) await sub.unsubscribe();
      }
      if (!isDemo) {
        await fetch("/api/push/subscribe", { method: "DELETE" });
      }
      setIsPushSubscribed(false);
      toast.success("Đã hủy đăng ký Web Push trên thiết bị này.");
    } catch {
      toast.error("Lỗi khi hủy đăng ký Web Push.");
    } finally {
      setIsPushBusy(false);
    }
  };

  const handleSendTestPushOnly = async () => {
    setIsPushBusy(true);
    try {
      if (isDemo) {
        if (typeof window !== "undefined" && "Notification" in window) {
          if (Notification.permission === "granted") {
            new Notification("Kayden Base", {
              body: "Thông báo Web Push kiểm thử hoạt động bình thường!",
            });
            toast.success("Đã hiển thị thông báo kiểm thử!");
            return;
          }
        }
        toast.info("Hãy bấm 'Bật thông báo đẩy' để cấp quyền trình duyệt.");
        return;
      }

      const res = await sendTestWebPushAction();
      if (res.success) {
        toast.success(res.message);
      } else if (typeof window !== "undefined" && "Notification" in window && Notification.permission === "granted") {
        new Notification("Kayden Base", {
          body: "Thông báo trình duyệt đang hoạt động (Server chưa gắn VAPID Push nền).",
        });
        toast.info(res.message);
      } else {
        toast.error(res.message);
      }
    } finally {
      setIsPushBusy(false);
    }
  };

  const handleTestNotification = async () => {
    if (!isDemo && channels.includes("telegram") && telegramChatId.trim()) {
      try {
        const res = await sendTestTelegramNotificationAction();
        if (res.success) {
          toast.success(res.message || "Đã gửi thông báo kiểm thử qua Telegram!");
          return;
        }
        toast.error(res.message || "Gửi Telegram kiểm thử thất bại.");
        return;
      } catch {
        toast.error("Lỗi kết nối khi gửi thông báo Telegram.");
        return;
      }
    }

    if (typeof window !== "undefined" && "Notification" in window && channels.includes("push")) {
      if (Notification.permission === "granted") {
        new Notification("Kayden Base", {
          body: "Thông báo kiểm thử hoạt động bình thường!",
        });
      } else if (Notification.permission !== "denied") {
        const perm = await Notification.requestPermission();
        if (perm === "granted") {
          new Notification("Kayden Base", {
            body: "Thông báo kiểm thử hoạt động bình thường!",
          });
        }
      }
    }
    toast.success("Đã gửi thông báo kiểm thử thành công (In-App)!");
  };

  const toggleChannel = (channel: NotificationChannel) => {
    setChannels((prev) =>
      prev.includes(channel) ? prev.filter((c) => c !== channel) : [...prev, channel]
    );
  };

  if (isUserLoading) {
    return (
      <div className="flex h-96 items-center justify-center">
        <Loader2 className="h-8 w-8 animate-spin text-primary" />
      </div>
    );
  }

  return (
    <div className="space-y-6 max-w-5xl mx-auto">
      <div>
        <h1 className="text-3xl font-bold tracking-tight">{t.pages.settings.title}</h1>
        <p className="text-muted-foreground mt-1">{t.pages.settings.subtitle}</p>
      </div>

      <Tabs value={activeTab} onValueChange={handleSettingsTabChange} className="space-y-6">
        <TabsList className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-6 h-auto p-1.5 gap-1 bg-muted/60">
          <TabsTrigger value="profile" className="py-2 px-2 space-x-1.5 text-xs font-semibold overflow-hidden">
            <User className="h-3.5 w-3.5 shrink-0" />
            <span className="truncate">Hồ sơ & Tiền tệ</span>
          </TabsTrigger>
          <TabsTrigger value="ai" className="py-2 px-2 space-x-1.5 text-xs font-semibold overflow-hidden">
            <Bot className="h-3.5 w-3.5 shrink-0" />
            <span className="truncate">AI BYOK</span>
          </TabsTrigger>
          <TabsTrigger value="google" className="py-2 px-2 space-x-1.5 text-xs font-semibold overflow-hidden">
            <Cloud className="h-3.5 w-3.5 shrink-0" />
            <span className="truncate">Google Sync</span>
          </TabsTrigger>
          <TabsTrigger value="security" className="py-2 px-2 space-x-1.5 text-xs font-semibold overflow-hidden">
            <ShieldCheck className="h-3.5 w-3.5 shrink-0" />
            <span className="truncate">Bảo mật 2 Lớp</span>
          </TabsTrigger>
          <TabsTrigger value="notifications" className="py-2 px-2 space-x-1.5 text-xs font-semibold overflow-hidden">
            <Bell className="h-3.5 w-3.5 shrink-0" />
            <span className="truncate">Thông báo</span>
          </TabsTrigger>
          <TabsTrigger value="data" className="py-2 px-2 space-x-1.5 text-xs font-semibold overflow-hidden">
            <Database className="h-3.5 w-3.5 shrink-0" />
            <span className="truncate">Sao lưu & Dữ liệu</span>
          </TabsTrigger>
        </TabsList>

        {/* ========================================================================= */}
        {/* TAB 1: PROFILE & CURRENCY */}
        {/* ========================================================================= */}
        <TabsContent value="profile" className="space-y-6">
          <div className="rounded-xl border bg-card p-6 shadow-sm space-y-5">
            <div className="border-b pb-4">
              <h2 className="text-lg font-semibold">Thông tin cá nhân & Đơn vị tính</h2>
              <p className="text-xs text-muted-foreground mt-0.5">
                Cấu hình ảnh đại diện, tên hiển thị, đơn vị tiền tệ mặc định trong phân hệ Tài chính và múi giờ.
              </p>
            </div>

            <div className="flex flex-col sm:flex-row sm:items-center gap-4 p-4 rounded-xl border bg-muted/30">
              <div className="h-16 w-16 rounded-full bg-primary/20 text-primary font-bold flex items-center justify-center text-lg shrink-0 overflow-hidden border border-border">
                {avatarUrl ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={avatarUrl}
                    alt={fullName || "Avatar"}
                    className="h-full w-full object-cover"
                  />
                ) : (
                  (fullName.trim() || user?.email?.split("@")[0] || "OS").slice(0, 2).toUpperCase()
                )}
              </div>
              <div className="flex-1 min-w-0 space-y-2">
                <div className="flex flex-wrap items-center gap-2">
                  <input
                    ref={avatarFileInputRef}
                    type="file"
                    accept="image/png,image/jpeg,image/webp"
                    onChange={handleAvatarFileChange}
                    className="hidden"
                  />
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={isProcessingAvatar || isPending}
                    onClick={() => avatarFileInputRef.current?.click()}
                    className="gap-1.5 text-xs"
                  >
                    {isProcessingAvatar ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <Camera className="h-3.5 w-3.5" />
                    )}
                    <span>Đổi ảnh đại diện</span>
                  </Button>
                  {avatarUrl && (
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      disabled={isProcessingAvatar || isPending}
                      onClick={() => setAvatarUrl(null)}
                      className="gap-1.5 text-xs text-rose-600 dark:text-rose-400 hover:bg-rose-500/10"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      <span>Xóa ảnh</span>
                    </Button>
                  )}
                </div>
                <p className="text-[11px] text-muted-foreground">
                  PNG, JPG hoặc WebP — tự động cắt vuông và nén gọn 192×192px. Bấm &ldquo;Lưu thông tin hồ sơ&rdquo; để áp dụng.
                </p>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="space-y-2">
                <Label htmlFor="fullName">Họ và tên hiển thị</Label>
                <Input
                  id="fullName"
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  placeholder="VD: Nguyễn Văn A"
                />
              </div>

              <div className="space-y-2">
                <Label htmlFor="email">Địa chỉ Email (Đã xác thực)</Label>
                <Input id="email" value={user?.email || ""} disabled className="bg-muted text-muted-foreground" />
              </div>

              <div className="space-y-2">
                <Label htmlFor="currency">Tiền tệ ưu tiên mặc định</Label>
                <select
                  id="currency"
                  value={defaultCurrency}
                  onChange={(e) => setDefaultCurrency(e.target.value as CurrencyCode)}
                  className="w-full h-10 px-3 rounded-md border border-input bg-background text-sm outline-none focus:ring-2 focus:ring-primary"
                >
                  {SUPPORTED_CURRENCIES.map((curr) => (
                    <option key={curr} value={curr}>
                      {curr} {curr === "VND" ? "(Việt Nam Đồng - Khuyến nghị)" : ""}
                    </option>
                  ))}
                </select>
                <p className="text-[11px] text-muted-foreground">
                  Hệ thống tự động quy đổi mọi khoản thu chi về đơn vị này theo tỷ giá cập nhật mỗi 12 giờ.
                </p>
              </div>

              <div className="space-y-2">
                <Label htmlFor="timezone">Múi giờ làm việc</Label>
                <select
                  id="timezone"
                  value={timezone}
                  onChange={(e) => setTimezone(e.target.value)}
                  className="w-full h-10 px-3 rounded-md border border-input bg-background text-sm outline-none focus:ring-2 focus:ring-primary"
                >
                  <option value="Asia/Ho_Chi_Minh">Asia/Ho_Chi_Minh (GMT+7)</option>
                  <option value="UTC">UTC (GMT+0)</option>
                  <option value="Asia/Tokyo">Asia/Tokyo (GMT+9)</option>
                  <option value="Asia/Singapore">Asia/Singapore (GMT+8)</option>
                  <option value="America/New_York">America/New_York (EST)</option>
                </select>
              </div>
            </div>

            <div className="pt-2 flex justify-end">
              <Button onClick={handleSaveProfile} disabled={isPending} className="space-x-2">
                {isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
                <span>Lưu thông tin hồ sơ</span>
              </Button>
            </div>
          </div>

          <div className="rounded-xl border bg-card p-6 shadow-sm space-y-5">
            <div className="border-b pb-4">
              <h2 className="text-lg font-semibold">Giao diện & Ứng dụng (Desktop / Mobile)</h2>
              <p className="text-xs text-muted-foreground mt-0.5">
                Tùy chỉnh chế độ Sáng/Tối theo hệ thống và cài đặt Kayden Base thành ứng dụng độc lập trên Windows hoặc điện thoại.
              </p>
            </div>

            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <p className="text-sm font-medium">{t.pages.settings.languageRowTitle}</p>
                <p className="text-xs text-muted-foreground">
                  {t.pages.settings.languageRowDesc}
                </p>
              </div>
              <LanguageToggle variant="segmented" />
            </div>

            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-3 border-t border-border/60">
              <div>
                <p className="text-sm font-medium">Chế độ hiển thị</p>
                <p className="text-xs text-muted-foreground">
                  Hỗ trợ Sáng, Tối hoặc tự động đồng bộ theo Windows / iOS / Android.
                </p>
              </div>
              <ThemeToggle variant="segmented" />
            </div>

            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-3 border-t border-border/60">
              <div>
                <div className="flex items-center gap-2 flex-wrap">
                  <p className="text-sm font-medium">{t.pages.settings.installRowTitle}</p>
                  {isDesktopApp && (
                    <Badge
                      variant="outline"
                      className="text-[10px] px-1.5 py-0 h-5 border-emerald-500/40 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 font-semibold"
                    >
                      Windows Desktop App (.exe)
                    </Badge>
                  )}
                </div>
                <p className="text-xs text-muted-foreground mt-0.5">
                  {isDesktopApp
                    ? "Bạn đang chạy phiên bản ứng dụng Windows (.exe) — hỗ trợ khay hệ thống (System Tray) và phím tắt toàn cục Ctrl+Shift+Space."
                    : isInstalled
                      ? "Bạn đang chạy Kayden Base ở chế độ ứng dụng độc lập."
                      : isIOS
                        ? "Trên iPhone/iPad (Safari): nhấn Chia sẻ (Share) -> Thêm vào Màn hình chính."
                        : "Cài đặt ra Desktop Windows hoặc Màn hình chính điện thoại để mở nhanh ngoại tuyến."}
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2 shrink-0">
                {canInstall && (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="gap-1.5 text-xs shrink-0"
                    onClick={async () => {
                      const ok = await promptInstall();
                      if (ok) toast.success("Đang cài đặt Kayden Base thành ứng dụng...");
                    }}
                  >
                    <Download className="h-3.5 w-3.5" />
                    <span>{t.pages.settings.quickPwaBtn}</span>
                  </Button>
                )}
                {!isDesktopApp && (
                  <Button
                    type="button"
                    size="sm"
                    className="gap-1.5 text-xs shrink-0"
                    onClick={() => setDownloadDialogOpen(true)}
                  >
                    <Download className="h-3.5 w-3.5" />
                    <span>{t.pages.settings.installBtn}</span>
                  </Button>
                )}
              </div>
            </div>
          </div>
        </TabsContent>

        {/* ========================================================================= */}
        {/* TAB 2: AI GATEWAY & BYOK */}
        {/* ========================================================================= */}
        <TabsContent value="ai" className="space-y-6">
          <div className="rounded-xl border bg-card p-6 shadow-sm space-y-6">
            <div className="border-b pb-4">
              <h2 className="text-lg font-semibold">Cấu hình Khóa AI Riêng (BYOK)</h2>
              <p className="text-xs text-muted-foreground mt-0.5">
                Tự cung cấp khóa API cá nhân của bạn (Google Gemini, OpenAI, Anthropic Claude). Mọi khóa đều được mã hóa bằng thuật toán <strong>AES-256-GCM</strong> trước khi lưu trữ và không bao giờ xuất hiện ở dạng thô tại máy khách.
              </p>
            </div>

            {/* Configured Keys Table */}
            <div className="space-y-3">
              <h3 className="text-sm font-semibold">Khóa AI đang kích hoạt trên hệ thống:</h3>
              {aiKeys.length === 0 ? (
                <div className="p-4 rounded-lg border border-dashed text-xs text-muted-foreground text-center">
                  Bạn chưa cấu hình khóa BYOK nào. Hệ thống đang sử dụng khóa hệ thống mặc định (.env).
                </div>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                  {aiKeys.map((k) => (
                    <div key={k.provider} className="p-4 rounded-xl border bg-background flex flex-col justify-between space-y-3">
                      <div>
                        <div className="flex items-center justify-between">
                          <span className="font-bold text-xs uppercase text-primary tracking-wider">{k.provider}</span>
                          <span className="px-1.5 py-0.5 rounded text-[10px] bg-emerald-500/20 text-emerald-600 font-semibold flex items-center space-x-1">
                            <CheckCircle2 className="h-3 w-3" />
                            <span>Đã kích hoạt</span>
                          </span>
                        </div>
                        <p className="font-mono text-xs text-muted-foreground mt-2">{k.maskedKey}</p>
                      </div>

                      <div className="flex items-center justify-between pt-2 border-t text-[11px] text-muted-foreground">
                        <span>
                          {k.updatedAt && !Number.isNaN(new Date(k.updatedAt).getTime())
                            ? `Cập nhật: ${format(new Date(k.updatedAt), "dd/MM/yyyy HH:mm")}`
                            : "Đã kích hoạt"}
                        </span>
                        <Button
                          size="sm"
                          variant="ghost"
                          className="h-7 px-2 text-rose-600 dark:text-rose-400 hover:bg-rose-500/10"
                          onClick={() => handleDeleteAIKey(k.provider)}
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </Button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Input New Key Form */}
            <form onSubmit={handleSaveAIKey} className="rounded-xl border bg-muted/40 p-4 space-y-4">
              <h3 className="text-sm font-semibold flex items-center space-x-2">
                <Bot className="h-4 w-4 text-primary" />
                <span>Thêm hoặc thay đổi Khóa API nhà cung cấp:</span>
              </h3>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div className="space-y-1.5">
                  <Label htmlFor="provider">Nhà cung cấp AI</Label>
                  <select
                    id="provider"
                    value={selectedProvider}
                    onChange={(e) => setSelectedProvider(e.target.value as any)}
                    className="w-full h-10 px-3 rounded-md border border-input bg-background text-sm outline-none"
                  >
                    <option value="google">Google Gemini (Gemini 2.0 Flash / Pro)</option>
                    <option value="openai">OpenAI (GPT-4o, GPT-4o-mini)</option>
                    <option value="anthropic">Anthropic Claude (Claude 3.5 Sonnet / Haiku)</option>
                  </select>
                </div>

                <div className="sm:col-span-2 space-y-1.5">
                  <Label htmlFor="apiKey">Mã khóa bí mật API (Secret Key)</Label>
                  <Input
                    id="apiKey"
                    type="password"
                    placeholder="sk-... hoặc AIzaSy..."
                    value={apiKeyInput}
                    onChange={(e) => setApiKeyInput(e.target.value)}
                    required
                  />
                </div>
              </div>

              <div className="flex justify-end pt-1">
                <Button type="submit" disabled={isSavingAIKey} className="space-x-2 text-xs">
                  {isSavingAIKey ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
                  <span>Mã hóa AES-256-GCM & Lưu Khóa</span>
                </Button>
              </div>
            </form>
          </div>

          {/* AI Token Usage & Estimated Cost Dashboard */}
          <div className="rounded-xl border bg-card p-6 shadow-sm space-y-5">
            <div className="border-b pb-4 flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-lg font-semibold">Thống Kê AI Token &amp; Chi Phí (30 ngày qua)</h2>
                <p className="text-xs text-muted-foreground mt-0.5">
                  Theo dõi lượng token đã tiêu thụ qua AI Gateway trên Voice, Receipt OCR, Web Clipper và RAG.
                </p>
              </div>
              {isDemo && (
                <Badge variant="outline" className="text-[11px]">
                  Dữ liệu mô phỏng Demo
                </Badge>
              )}
            </div>

            {aiTokenStats ? (
              <>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                  <div className="p-3.5 rounded-xl border bg-muted/20">
                    <span className="text-[11px] text-muted-foreground block">Tổng Token</span>
                    <p className="text-xl font-bold mt-1 font-mono">
                      {aiTokenStats.totalTokens.toLocaleString("vi-VN")}
                    </p>
                  </div>
                  <div className="p-3.5 rounded-xl border bg-muted/20">
                    <span className="text-[11px] text-muted-foreground block">Prompt / Output</span>
                    <p className="text-sm font-bold mt-1.5 font-mono">
                      {aiTokenStats.totalPromptTokens.toLocaleString("vi-VN")} /{" "}
                      {aiTokenStats.totalCompletionTokens.toLocaleString("vi-VN")}
                    </p>
                  </div>
                  <div className="p-3.5 rounded-xl border bg-muted/20">
                    <span className="text-[11px] text-muted-foreground block">Chi phí ước tính</span>
                    <p className="text-xl font-bold mt-1 font-mono text-emerald-600 dark:text-emerald-400">
                      ${aiTokenStats.estimatedCostUsd.toFixed(4)}
                    </p>
                  </div>
                  <div className="p-3.5 rounded-xl border bg-muted/20">
                    <span className="text-[11px] text-muted-foreground block">Số lượt gọi AI</span>
                    <p className="text-xl font-bold mt-1 font-mono">{aiTokenStats.callCount}</p>
                  </div>
                </div>

                {aiTokenStats.byTaskType.length > 0 && (
                  <div className="space-y-2">
                    <h3 className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">
                      Phân bổ theo tác vụ
                    </h3>
                    <div className="flex flex-wrap gap-2">
                      {aiTokenStats.byTaskType.map((item) => (
                        <div
                          key={item.taskType}
                          className="px-3 py-1.5 rounded-lg border bg-background text-xs flex items-center gap-2"
                        >
                          <span className="font-semibold text-primary">{item.taskType}</span>
                          <span className="font-mono text-muted-foreground">
                            {item.tokens.toLocaleString("vi-VN")} tok ({item.calls} lượt)
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {aiTokenStats.recentLogs.length > 0 && (
                  <div className="space-y-2">
                    <h3 className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">
                      Nhật ký gọi AI gần đây
                    </h3>
                    <div className="divide-y rounded-lg border bg-background/60 text-xs">
                      {aiTokenStats.recentLogs.slice(0, 5).map((log) => (
                        <div
                          key={log.id}
                          className="px-3 py-2 flex flex-wrap items-center justify-between gap-2"
                        >
                          <div className="flex items-center gap-2 min-w-0">
                            <Badge variant="outline" className="text-[10px] uppercase">
                              {log.provider}
                            </Badge>
                            <span className="font-mono font-medium truncate">{log.model}</span>
                            <span className="text-muted-foreground">• {log.taskType}</span>
                          </div>
                          <div className="flex items-center gap-3 font-mono text-[11px] text-muted-foreground shrink-0">
                            <span>{log.totalTokens.toLocaleString("vi-VN")} tokens</span>
                            <span>
                              {!Number.isNaN(new Date(log.createdAt).getTime())
                                ? format(new Date(log.createdAt), "dd/MM HH:mm")
                                : ""}
                            </span>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </>
            ) : (
              <p className="text-xs text-muted-foreground">
                Chưa có nhật ký sử dụng AI nào trong 30 ngày qua.
              </p>
            )}
          </div>
        </TabsContent>

        {/* ========================================================================= */}
        {/* TAB 3: GOOGLE WORKSPACE */}
        {/* ========================================================================= */}
        <TabsContent value="google" className="space-y-6">
          <div className="rounded-xl border bg-card p-6 shadow-sm space-y-6">
            <div className="border-b pb-4">
              <h2 className="text-lg font-semibold">Tích hợp Google Workspace &ldquo;All-in-One&rdquo;</h2>
              <p className="text-xs text-muted-foreground mt-0.5">
                Đồng bộ hai chiều dữ liệu Google Drive (tệp đính kèm thẻ Kanban, hóa đơn) và Google Calendar (Lịch đa tầng, time-blocking).
              </p>
            </div>

            <div className="p-5 rounded-xl border bg-background flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
              <div className="space-y-1.5">
                <div className="flex items-center space-x-2">
                  <Cloud className="h-5 w-5 text-blue-500" />
                  <span className="font-semibold text-sm">Trạng thái kết nối Google:</span>
                  {googleStatus.connected ? (
                    <span className="px-2 py-0.5 rounded-full text-xs font-semibold bg-emerald-500/20 text-emerald-600 dark:text-emerald-400">
                      Đã kết nối
                    </span>
                  ) : (
                    <span className="px-2 py-0.5 rounded-full text-xs font-semibold bg-amber-500/20 text-amber-600 dark:text-amber-400">
                      Chưa kích hoạt
                    </span>
                  )}
                </div>

                {googleStatus.connected && (
                  <div className="text-xs text-muted-foreground space-y-0.5">
                    <p>Tài khoản: <strong className="text-foreground">{googleStatus.connectedEmail}</strong></p>
                    <p>Quyền đã cấp: Google Drive File Scope & Google Calendar Events</p>
                    <p>Khóa Refresh Token: Đã mã hóa AES-256-GCM trong bảng <code className="text-primary">user_google_tokens</code></p>
                  </div>
                )}
              </div>

              <div className="flex flex-wrap gap-2">
                {googleStatus.connected ? (
                  <>
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={handleConnectGoogle}
                      disabled={isLoadingGoogle}
                      className="space-x-1.5 text-xs"
                    >
                      <RefreshCw className="h-3.5 w-3.5" />
                      <span>Cấp lại quyền</span>
                    </Button>
                    <Button
                      variant="destructive"
                      size="sm"
                      onClick={handleDisconnectGoogle}
                      disabled={isLoadingGoogle}
                      className="space-x-1.5 text-xs"
                    >
                      <span>Ngắt kết nối</span>
                    </Button>
                  </>
                ) : (
                  <Button
                    onClick={handleConnectGoogle}
                    disabled={isLoadingGoogle}
                    className="space-x-2 text-xs"
                  >
                    {isLoadingGoogle ? <Loader2 className="h-4 w-4 animate-spin" /> : <Cloud className="h-4 w-4" />}
                    <span>Kết nối Google Drive & Calendar</span>
                  </Button>
                )}
              </div>
            </div>

            {/* Google Drive Hierarchy & Calendar 2-Way Sync Engine */}
            <div className="pt-2">
              <GoogleWorkspaceSyncPanel />
            </div>
          </div>
        </TabsContent>

        {/* ========================================================================= */}
        {/* TAB 4: 2-LAYER SECURITY LOCK */}
        {/* ========================================================================= */}
        <TabsContent value="security" className="space-y-6">
          <div className="rounded-xl border bg-card p-6 shadow-sm space-y-6">
            <div className="border-b pb-4">
              <h2 className="text-lg font-semibold">Khóa Bảo Mật 2 Lớp (PIN & Sinh Trắc Học)</h2>
              <p className="text-xs text-muted-foreground mt-0.5">
                Bảo vệ riêng biệt các phân hệ nhạy cảm (Tài chính & Két sắt bí mật) ngay cả khi máy tính đang đăng nhập ứng dụng.
              </p>
            </div>

            {/* PIN & WebAuthn Management Buttons */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="p-4 rounded-xl border bg-muted/30 space-y-3">
                <div className="flex items-center space-x-2 font-semibold text-sm">
                  <KeyRound className="h-4 w-4 text-primary" />
                  <span>Mã PIN bảo mật 6 số</span>
                </div>
                <p className="text-xs text-muted-foreground">
                  Trạng thái:{" "}
                  {profile?.security_pin_hash ? (
                    <strong className="text-emerald-500">Đã thiết lập (Bảo mật PBKDF2)</strong>
                  ) : (
                    <strong className="text-amber-500">Chưa thiết lập</strong>
                  )}
                </p>
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => {
                    setPinDialogIntent("pin");
                    setIsPinDialogOpen(true);
                  }}
                  className="w-full justify-center text-xs"
                >
                  {profile?.security_pin_hash ? "Đổi mã PIN mới" : "Thiết lập mã PIN 6 số"}
                </Button>
              </div>

              <div className="p-4 rounded-xl border bg-muted/30 space-y-3">
                <div className="flex items-center space-x-2 font-semibold text-sm">
                  <Fingerprint className="h-4 w-4 text-emerald-500" />
                  <span>Sinh trắc học (WebAuthn Passkey)</span>
                </div>
                <p className="text-xs text-muted-foreground">
                  FaceID / TouchID / Windows Hello:{" "}
                  {profile?.biometric_enabled ? (
                    <strong className="text-emerald-500">Đã đăng ký thiết bị</strong>
                  ) : (
                    <strong className="text-muted-foreground">Chưa đăng ký</strong>
                  )}
                </p>
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => {
                    setPinDialogIntent("biometric");
                    setIsPinDialogOpen(true);
                  }}
                  className="w-full justify-center text-xs"
                >
                  Đăng ký thiết bị sinh trắc học
                </Button>
              </div>
            </div>

            {/* Toggles */}
            <div className="space-y-4 pt-2">
              <div className="flex items-center justify-between p-3 rounded-lg border bg-background">
                <div className="space-y-0.5">
                  <Label className="text-sm font-semibold">Khóa phân hệ Tài chính (/finance)</Label>
                  <p className="text-xs text-muted-foreground">Yêu cầu mã PIN hoặc sinh trắc học khi truy cập dữ liệu tiền tệ.</p>
                </div>
                <Switch checked={lockFinance} onCheckedChange={setLockFinance} />
              </div>

              <div className="flex items-center justify-between p-3 rounded-lg border bg-background">
                <div className="space-y-0.5">
                  <Label className="text-sm font-semibold">Khóa phân hệ Két sắt bảo mật (/vault)</Label>
                  <p className="text-xs text-muted-foreground">Bảo vệ các ghi chú mật, khóa API và tài liệu cá nhân.</p>
                </div>
                <Switch checked={lockVault} onCheckedChange={setLockVault} />
              </div>

              <div className="flex items-center justify-between p-3 rounded-lg border bg-background">
                <div className="space-y-0.5">
                  <Label className="text-sm font-semibold">Thời gian tự động khóa khi không tương tác</Label>
                  <p className="text-xs text-muted-foreground">Tự động khóa lại sau khoảng thời gian không sử dụng chuột hoặc bàn phím.</p>
                </div>
                <select
                  value={autoLockTimeout}
                  onChange={(e) => setAutoLockTimeout(parseInt(e.target.value, 10))}
                  className="h-9 px-3 rounded-md border border-input bg-background text-xs font-semibold outline-none"
                >
                  <option value={5}>5 phút</option>
                  <option value={15}>15 phút (Khuyến nghị)</option>
                  <option value={30}>30 phút</option>
                  <option value={60}>60 phút</option>
                </select>
              </div>
            </div>

            <div className="pt-2 flex justify-end">
              <Button onClick={handleSaveSecuritySettings} disabled={isPending} className="space-x-2 text-xs">
                {isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
                <span>Lưu cài đặt bảo mật</span>
              </Button>
            </div>
          </div>

          <form onSubmit={handleChangePassword} className="rounded-xl border bg-card p-6 shadow-sm space-y-5">
            <div className="border-b pb-4">
              <h2 className="text-lg font-semibold flex items-center gap-2">
                <Lock className="h-4 w-4 text-primary" />
                <span>Đổi mật khẩu tài khoản</span>
              </h2>
              <p className="text-xs text-muted-foreground mt-0.5">
                Cập nhật mật khẩu đăng nhập mới (tối thiểu 10 ký tự). Nếu bạn đăng nhập bằng Google và chưa từng đặt mật khẩu riêng, hãy dùng tính năng Quên mật khẩu tại màn hình đăng nhập.
              </p>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <div className="space-y-2">
                <Label htmlFor="currentPassword">Mật khẩu hiện tại</Label>
                <Input
                  id="currentPassword"
                  type="password"
                  autoComplete="current-password"
                  placeholder="••••••••"
                  value={currentPassword}
                  onChange={(e) => setCurrentPassword(e.target.value)}
                  required
                />
              </div>

              <div className="space-y-2">
                <Label htmlFor="newPassword">Mật khẩu mới</Label>
                <Input
                  id="newPassword"
                  type="password"
                  autoComplete="new-password"
                  placeholder="Tối thiểu 10 ký tự"
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  required
                />
              </div>

              <div className="space-y-2">
                <Label htmlFor="confirmNewPassword">Xác nhận mật khẩu mới</Label>
                <Input
                  id="confirmNewPassword"
                  type="password"
                  autoComplete="new-password"
                  placeholder="Nhập lại mật khẩu mới"
                  value={confirmNewPassword}
                  onChange={(e) => setConfirmNewPassword(e.target.value)}
                  required
                />
              </div>
            </div>

            <div className="pt-2 flex justify-end">
              <Button type="submit" variant="outline" disabled={isChangingPassword} className="space-x-2 text-xs">
                {isChangingPassword ? <Loader2 className="h-4 w-4 animate-spin" /> : <KeyRound className="h-4 w-4" />}
                <span>Cập nhật mật khẩu</span>
              </Button>
            </div>
          </form>
        </TabsContent>

        {/* ========================================================================= */}
        {/* TAB 5: BRIEFING & NOTIFICATIONS */}
        {/* ========================================================================= */}
        <TabsContent value="notifications" className="space-y-6">
          <div className="rounded-xl border bg-card p-6 shadow-sm space-y-6">
            <div className="border-b pb-4">
              <h2 className="text-lg font-semibold">Thông Báo & Trợ Lý Sáng Sớm (Morning Briefing)</h2>
              <p className="text-xs text-muted-foreground mt-0.5">
                AI tự động tổng hợp lịch làm việc, thẻ 4gaBoards đến hạn, thói quen cần duy trì và phân tích chi tiêu gửi đến bạn mỗi sáng.
              </p>
            </div>

            <div className="space-y-4">
              <div className="flex items-center justify-between p-3 rounded-lg border bg-background">
                <div className="space-y-0.5">
                  <Label className="text-sm font-semibold">Kích hoạt AI Morning Briefing</Label>
                  <p className="text-xs text-muted-foreground">Gửi bản tin tổng hợp công việc mỗi ngày.</p>
                </div>
                <Switch checked={morningBriefing} onCheckedChange={setMorningBriefing} />
              </div>

              <div className="flex items-center justify-between p-3 rounded-lg border bg-background">
                <div className="space-y-0.5">
                  <Label className="text-sm font-semibold">Thời gian phát bản tin mỗi sáng</Label>
                  <p className="text-xs text-muted-foreground">Định dạng 24 giờ (HH:mm).</p>
                </div>
                <Input
                  type="time"
                  value={briefingTime}
                  onChange={(e) => setBriefingTime(e.target.value)}
                  className="w-32 text-center text-sm font-semibold"
                />
              </div>

              {/* Notification Channels Multi-Select */}
              <div className="p-4 rounded-xl border bg-background space-y-3">
                <Label className="text-sm font-semibold">Kênh tiếp nhận thông báo:</Label>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                  {[
                    { id: "in_app" as NotificationChannel, label: "Thông báo In-App" },
                    { id: "push" as NotificationChannel, label: "Web Push Notification" },
                    { id: "telegram" as NotificationChannel, label: "Telegram Bot" },
                    { id: "email" as NotificationChannel, label: "Email Digest" },
                  ].map((ch) => {
                    const isChecked = channels.includes(ch.id);
                    return (
                      <button
                        key={ch.id}
                        type="button"
                        onClick={() => toggleChannel(ch.id)}
                        className={`p-2.5 rounded-lg border text-xs font-semibold transition-all text-center ${isChecked
                          ? "bg-primary text-primary-foreground border-primary shadow-sm"
                          : "bg-muted/40 text-muted-foreground hover:bg-muted"
                          }`}
                      >
                        {ch.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Web Push Notification Device Registration */}
              {channels.includes("push") && (
                <div className="p-4 rounded-xl border border-indigo-500/20 bg-indigo-500/5 space-y-2.5 animate-in fade-in-0">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                    <div>
                      <Label className="text-xs font-semibold text-indigo-600 dark:text-indigo-400">
                        Web Push Notification (Trình duyệt &amp; PWA)
                      </Label>
                      <p className="text-[11px] text-muted-foreground mt-0.5">
                        Quyền trình duyệt:{" "}
                        <span className="font-semibold">
                          {pushPermission === "granted"
                            ? isPushSubscribed
                              ? "Đã cấp quyền & đăng ký thiết bị"
                              : "Đã cấp quyền"
                            : pushPermission === "denied"
                              ? "Đang bị chặn"
                              : "Chưa kích hoạt"}
                        </span>
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        className="text-xs"
                        disabled={isPushBusy}
                        onClick={handleEnableWebPush}
                      >
                        {isPushSubscribed ? "Đồng bộ lại thiết bị" : "Bật thông báo đẩy"}
                      </Button>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        className="text-xs"
                        disabled={isPushBusy}
                        onClick={handleSendTestPushOnly}
                      >
                        Gửi thử Push
                      </Button>
                      {isPushSubscribed && (
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          className="text-xs text-rose-600"
                          disabled={isPushBusy}
                          onClick={handleDisableWebPush}
                        >
                          Hủy thiết bị
                        </Button>
                      )}
                    </div>
                  </div>
                </div>
              )}

              {/* Telegram Bot ID Input */}
              {channels.includes("telegram") && (
                <div className="p-4 rounded-xl border border-primary/20 bg-primary/5 space-y-2.5 animate-in fade-in-0">
                  {isDemo ? (
                    <>
                      <div className="flex items-center justify-between">
                        <Label htmlFor="telegramId" className="text-xs font-semibold text-primary">
                          Telegram Chat ID cá nhân (Demo Mode)
                        </Label>
                        <a
                          href="https://t.me/userinfobot"
                          target="_blank"
                          rel="noopener noreferrer"
                          className="text-[11px] text-primary hover:underline inline-flex items-center space-x-1"
                        >
                          <span>Lấy Chat ID qua @userinfobot</span>
                          <ExternalLink className="h-3 w-3" />
                        </a>
                      </div>
                      <Input
                        id="telegramId"
                        placeholder="VD: 123456789"
                        value={telegramChatId}
                        onChange={(e) => setTelegramChatId(e.target.value)}
                        className="bg-background text-sm"
                      />
                    </>
                  ) : (
                    <>
                      <div className="flex items-center justify-between gap-2 flex-wrap">
                        <div>
                          <Label className="text-xs font-semibold text-primary">
                            Liên kết Telegram Bot (Xác thực bằng mã 1 lần)
                          </Label>
                          <p className="text-[11px] text-muted-foreground mt-0.5">
                            {pendingTelegramUnlink
                              ? 'Đã đánh dấu hủy liên kết. Nhấn "Lưu cấu hình thông báo" để xác nhận.'
                              : telegramChatId
                                ? `Đã liên kết: ${telegramChatId}`
                                : "Chưa liên kết tài khoản Telegram."}
                          </p>
                        </div>
                        <div className="flex items-center gap-2 flex-wrap">
                          {telegramChatId && !pendingTelegramUnlink && (
                            <Button
                              type="button"
                              variant="ghost"
                              size="sm"
                              className="text-xs text-rose-600 hover:text-rose-700"
                              onClick={() => {
                                setPendingTelegramUnlink(true);
                                setTelegramChatId("");
                                toast.info('Nhấn "Lưu cấu hình thông báo" để hoàn tất hủy liên kết.');
                              }}
                            >
                              Ngắt liên kết
                            </Button>
                          )}
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            className="text-xs"
                            onClick={() => {
                              setPendingTelegramUnlink(false);
                              refreshProfile();
                              toast.info("Đã làm mới trạng thái liên kết Telegram.");
                            }}
                          >
                            <RefreshCw className="h-3 w-3 mr-1" />
                            <span>Kiểm tra trạng thái</span>
                          </Button>
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            className="text-xs"
                            disabled={isGeneratingLink}
                            onClick={async () => {
                              setIsGeneratingLink(true);
                              try {
                                const res = await generateTelegramLinkTokenAction();
                                if (res.success && res.command) {
                                  setTelegramLinkCommand(res.command);
                                  await navigator.clipboard?.writeText(res.command).catch(() => {});
                                  toast.success("Đã tạo & sao chép lệnh /link (hiệu lực 15 phút)!");
                                } else {
                                  toast.error(res.error || "Không thể tạo mã liên kết.");
                                }
                              } finally {
                                setIsGeneratingLink(false);
                              }
                            }}
                          >
                            {isGeneratingLink ? "Đang tạo..." : "Tạo mã liên kết /link"}
                          </Button>
                        </div>
                      </div>
                      {telegramLinkCommand && (
                        <div className="rounded-lg border bg-background p-2.5 text-xs space-y-1">
                          <p className="text-muted-foreground">
                            Gửi chính xác lệnh dưới đây cho Bot Telegram của hệ thống trong vòng 15 phút:
                          </p>
                          <code className="block font-mono text-[11px] bg-muted px-2 py-1 rounded break-all select-all">
                            {telegramLinkCommand}
                          </code>
                        </div>
                      )}
                    </>
                  )}
                </div>
              )}
            </div>

            <div className="pt-2 flex items-center justify-between flex-wrap gap-2">
              <div className="flex items-center gap-2">
                <Button
                  variant="outline"
                  size="sm"
                  onClick={handleTestNotification}
                  className="space-x-1.5 text-xs"
                >
                  <Send className="h-3.5 w-3.5" />
                  <span>Gửi thử thông báo mẫu</span>
                </Button>

                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => setIsBriefingModalOpen(true)}
                  className="space-x-1.5 text-xs text-amber-600 dark:text-amber-400 border-amber-500/30 hover:bg-amber-500/10"
                >
                  <Sun className="h-3.5 w-3.5 text-amber-500" />
                  <span>Mở AI Briefing Center</span>
                </Button>
              </div>

              <Button onClick={handleSaveNotifications} disabled={isPending} className="space-x-2 text-xs">
                {isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
                <span>Lưu cấu hình thông báo</span>
              </Button>
            </div>
          </div>
        </TabsContent>

        {/* ========================================================================= */}
        {/* TAB 6: BACKUP, EXPORT & LOCAL DATA MANAGEMENT */}
        {/* ========================================================================= */}
        <TabsContent value="data" className="space-y-6">
          {/* Backup & Export Center (Available in BOTH Demo and Production Modes) */}
          <div className="rounded-xl border bg-card p-6 shadow-sm space-y-5">
            <div className="border-b pb-4">
              <h2 className="text-lg font-semibold flex items-center gap-2">
                <Download className="h-5 w-5 text-primary" />
                <span>Trung tâm Sao lưu & Xuất dữ liệu (Backup & Export Center)</span>
              </h2>
              <p className="text-xs text-muted-foreground mt-0.5">
                Dữ liệu thuộc toàn quyền sở hữu của bạn. Tải về bản sao lưu chuẩn v2.0 JSON, toàn bộ ghi chú Second Brain (.md) hoặc sổ giao dịch Tài chính (.csv).
              </p>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <div className="rounded-lg border p-4 bg-muted/20 flex flex-col justify-between gap-4">
                <div className="space-y-1.5">
                  <div className="flex items-center gap-2 text-sm font-semibold">
                    <Database className="h-4 w-4 text-primary" />
                    <span>Sao lưu toàn bộ (.JSON)</span>
                  </div>
                  <p className="text-xs text-muted-foreground leading-relaxed">
                    Đóng gói Dự án, Kanban, Tài chính, Thói quen, CRM và Ghi chú thành tệp JSON chuẩn v2.0.
                  </p>
                </div>
                <Button
                  size="sm"
                  onClick={handleExportWorkspaceJson}
                  disabled={isExportingBackup}
                  className="w-full gap-1.5 text-xs"
                >
                  {isExportingBackup ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Download className="h-3.5 w-3.5" />
                  )}
                  <span>Xuất sao lưu JSON</span>
                </Button>
              </div>

              <div className="rounded-lg border p-4 bg-muted/20 flex flex-col justify-between gap-4">
                <div className="space-y-1.5">
                  <div className="flex items-center gap-2 text-sm font-semibold">
                    <FileText className="h-4 w-4 text-violet-500" />
                    <span>Second Brain (.Markdown)</span>
                  </div>
                  <p className="text-xs text-muted-foreground leading-relaxed">
                    Gộp toàn bộ ghi chú, tags và nguồn Web Clipper thành tệp Markdown dễ dàng đọc bằng Obsidian/Notion.
                  </p>
                </div>
                <Button
                  size="sm"
                  variant="outline"
                  onClick={handleExportSecondBrainMarkdown}
                  disabled={isExportingMarkdown}
                  className="w-full gap-1.5 text-xs"
                >
                  {isExportingMarkdown ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <FileText className="h-3.5 w-3.5" />
                  )}
                  <span>Xuất tệp Markdown</span>
                </Button>
              </div>

              <div className="rounded-lg border p-4 bg-muted/20 flex flex-col justify-between gap-4">
                <div className="space-y-1.5">
                  <div className="flex items-center gap-2 text-sm font-semibold">
                    <FileSpreadsheet className="h-4 w-4 text-emerald-500" />
                    <span>Sổ cái Tài chính (.CSV)</span>
                  </div>
                  <p className="text-xs text-muted-foreground leading-relaxed">
                    Xuất danh sách thu chi kèm mã hóa UTF-8 BOM chống lỗi font tiếng Việt khi mở trên Microsoft Excel.
                  </p>
                </div>
                <Button
                  size="sm"
                  variant="outline"
                  onClick={handleExportFinanceCsv}
                  disabled={isExportingCsv}
                  className="w-full gap-1.5 text-xs"
                >
                  {isExportingCsv ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <FileSpreadsheet className="h-3.5 w-3.5" />
                  )}
                  <span>Xuất Sổ cái CSV</span>
                </Button>
              </div>
            </div>

            {isDemo ? (
              <div className="rounded-lg border border-dashed border-primary/30 bg-primary/5 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="space-y-0.5">
                  <div className="text-sm font-semibold flex items-center gap-2">
                    <Upload className="h-4 w-4 text-primary" />
                    <span>Khôi phục từ tệp sao lưu (.JSON)</span>
                  </div>
                  <p className="text-xs text-muted-foreground">
                    Nhập lại tệp <code className="text-[11px]">workspace-os-backup-*.json</code> đã xuất trước đó. Hệ thống tự động kiểm tra hợp lệ và lọc khóa an toàn trước khi nạp.
                  </p>
                </div>
                <input
                  ref={backupFileInputRef}
                  type="file"
                  accept=".json,application/json"
                  onChange={handleRestoreBackupFile}
                  className="hidden"
                />
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => backupFileInputRef.current?.click()}
                  className="shrink-0 gap-1.5 text-xs border-primary/40 hover:bg-primary/10"
                >
                  <Upload className="h-3.5 w-3.5" />
                  <span>Chọn tệp JSON để khôi phục</span>
                </Button>
              </div>
            ) : (
              <div className="rounded-lg border bg-muted/30 p-3.5 text-xs text-muted-foreground">
                🔒 Chế độ Production đang lưu trực tiếp trên cơ sở dữ liệu Supabase PostgreSQL được bảo vệ bởi Row-Level Security (RLS). Bạn có thể tải bản sao lưu định kỳ bằng các nút xuất phía trên bất kỳ lúc nào.
              </div>
            )}
          </div>

          {isDemo && (
            <div className="rounded-xl border bg-card p-6 shadow-sm space-y-6">
              <div className="border-b pb-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div>
                  <h2 className="text-lg font-semibold flex items-center gap-2">
                    <Database className="h-5 w-5 text-primary" />
                    <span>Quản Lý Bộ Nhớ Cục Bộ</span>
                  </h2>
                  <p className="text-xs text-muted-foreground mt-0.5">
                    Bộ nhớ bền vững (LocalStorage & Dexie.js IndexedDB) lưu giữ 100% thao tác của bạn qua các lần F5 reload.
                  </p>
                </div>
                <Button
                  variant="destructive"
                  size="sm"
                  onClick={handleClearLocalWorkspace}
                  className="gap-1.5 text-xs font-semibold shrink-0"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  <span>Xóa trắng dữ liệu cục bộ</span>
                </Button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div className="rounded-lg border p-4 bg-muted/20">
                  <span className="text-xs text-muted-foreground">Tổng số bảng dữ liệu</span>
                  <p className="text-2xl font-bold mt-1 text-foreground">{storageStats.keyCount} bảng</p>
                  <p className="text-[11px] text-muted-foreground mt-0.5">Boards, Lịch, Ví, Ghi chú, Két sắt</p>
                </div>

                <div className="rounded-lg border p-4 bg-muted/20">
                  <span className="text-xs text-muted-foreground">Dung lượng LocalStorage</span>
                  <p className="text-2xl font-bold mt-1 text-foreground">
                    {(storageStats.approxBytes / 1024).toFixed(1)} KB
                  </p>
                  <p className="text-[11px] text-muted-foreground mt-0.5">Dưới ngưỡng an toàn trình duyệt (5MB)</p>
                </div>

                <div className="rounded-lg border p-4 bg-muted/20">
                  <span className="text-xs text-muted-foreground">IndexedDB Offline Mirror</span>
                  <p className="text-2xl font-bold mt-1 text-emerald-600 dark:text-emerald-400">Đang hoạt động</p>
                  <p className="text-[11px] text-muted-foreground mt-0.5">Dexie.js sync-ready</p>
                </div>
              </div>

              <div className="rounded-lg border border-border p-4 bg-muted/30 text-xs space-y-2">
                <p className="font-semibold text-foreground">📌 Cơ chế lưu trữ hoạt động như thế nào?</p>
                <ul className="list-disc list-inside space-y-1 text-muted-foreground leading-relaxed">
                  <li><strong className="text-foreground">Kéo thả Kanban:</strong> Mọi thẻ di chuyển cột, thêm việc con (checklist), bấm giờ đều lưu ngay lập tức.</li>
                  <li><strong className="text-foreground">Lịch & Time-blocking:</strong> Kéo thả công việc từ backlog lên khung giờ được khóa giờ bền vững.</li>
                  <li><strong className="text-foreground">Tài chính & Thu chi:</strong> Thêm giao dịch, chia tiền nhóm, tất toán công nợ và đăng ký định kỳ đều tự động tính lại số dư ví và lưu lại.</li>
                  <li><strong className="text-foreground">Thói quen & CRM:</strong> Chuỗi ngày check-in (streak), biểu đồ GitHub Heatmap và nhật ký gặp gỡ đối tác được bảo toàn 100%.</li>
                  <li><strong className="text-foreground">Ghi chú & Két sắt:</strong> Biên tập Markdown, bài viết lưu bằng Web Clipper và các mục bảo mật AES-256 không bị mất khi F5.</li>
                </ul>
              </div>
            </div>
          )}
        </TabsContent>
      </Tabs>

      <PinSetupDialog
        isOpen={isPinDialogOpen}
        onOpenChange={setIsPinDialogOpen}
        hasExistingPin={!!profile?.security_pin_hash}
        initialIntent={pinDialogIntent}
        onSuccess={() => refreshProfile()}
      />

      <AIBriefingCenterModal
        open={isBriefingModalOpen}
        onOpenChange={setIsBriefingModalOpen}
      />

      <AppDownloadDialog
        open={downloadDialogOpen}
        onOpenChange={setDownloadDialogOpen}
      />
    </div>
  );
}
