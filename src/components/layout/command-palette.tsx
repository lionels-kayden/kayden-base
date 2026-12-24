"use client";

import * as React from "react";
import dynamic from "next/dynamic";
import { useRouter } from "next/navigation";
import { useTheme } from "next-themes";
import { Command } from "cmdk";
import {
  LayoutDashboard,
  Kanban,
  Calendar,
  CheckSquare,
  Clock,
  Wallet,
  Flame,
  Users,
  Brain,
  ShieldCheck,
  Settings,
  PlusCircle,
  Search,
  Sparkles,
  Sun,
  Moon,
  Monitor,
  PanelLeft,
  RefreshCw,
  FolderTree,
  FileText,
  CreditCard,
  Loader2,
  Zap,
  FileSpreadsheet,
  Globe,
} from "lucide-react";
import { useI18n } from "@/lib/i18n/locale-store";
import { parseVietnameseNaturalInput, ParsedNaturalInput } from "@/lib/nlp/vi-parser";
import { syncGoogleCalendarAction, ensureDriveHierarchyAction } from "@/features/integrations/actions";

const AIBriefingCenterModal = dynamic(
  () =>
    import("@/features/integrations/components/ai-briefing-center-modal").then(
      (m) => m.AIBriefingCenterModal
    ),
  { ssr: false }
);
import {
  globalSearchWorkspaceAction,
  GlobalSearchResultItem,
} from "@/features/integrations/global-search-action";
import { isLocalDemoMode } from "@/lib/demo-mode";
import { DEMO_STORAGE_KEYS, peekStoredItem } from "@/lib/offline/local-persistence";
import { usePwaInstall } from "@/hooks/use-pwa-install";
import { QUICK_CAPTURE_OPEN_EVENT } from "./workspace-events";
import { toast } from "sonner";

export const COMMAND_PALETTE_OPEN_EVENT = "workspace-open-command-palette";
export const SIDEBAR_TOGGLE_EVENT = "workspace-toggle-sidebar";

function searchDemoWorkspace(rawQuery: string): GlobalSearchResultItem[] {
  const term = rawQuery.trim().toLowerCase();
  if (term.length < 2) return [];
  const results: GlobalSearchResultItem[] = [];

  const notes = peekStoredItem<any[]>(DEMO_STORAGE_KEYS.NOTES_LIST, []);
  for (const n of notes) {
    if (
      String(n.title || "").toLowerCase().includes(term) ||
      String(n.content || "").toLowerCase().includes(term) ||
      (Array.isArray(n.tags) && n.tags.some((t: string) => t.toLowerCase().includes(term)))
    ) {
      results.push({
        id: n.id,
        type: "note",
        title: n.title || "Ghi chú không tiêu đề",
        subtitle: n.excerpt || "Second Brain Note",
        href: `/notes?noteId=${encodeURIComponent(n.id)}`,
      });
      if (results.filter((r) => r.type === "note").length >= 4) break;
    }
  }

  const cards = peekStoredItem<any[]>(DEMO_STORAGE_KEYS.BOARDS_CARDS, []);
  for (const c of cards) {
    if (
      String(c.title || "").toLowerCase().includes(term) ||
      String(c.description || "").toLowerCase().includes(term)
    ) {
      results.push({
        id: c.id,
        type: "card",
        title: c.title,
        subtitle: `Thẻ 4gaBoards • Ưu tiên: ${c.priority || "medium"}`,
        href: `/boards?cardId=${encodeURIComponent(c.id)}`,
      });
      if (results.filter((r) => r.type === "card").length >= 4) break;
    }
  }

  const tasks = peekStoredItem<any[]>(DEMO_STORAGE_KEYS.CALENDAR_TASKS, []);
  for (const t of tasks) {
    if (
      String(t.title || "").toLowerCase().includes(term) ||
      String(t.description || "").toLowerCase().includes(term)
    ) {
      const statusLabel =
        t.status === "done" ? "Đã xong" : t.status === "in_progress" ? "Đang làm" : "Cần làm";
      results.push({
        id: t.id,
        type: "task",
        title: t.title,
        subtitle: `Nhiệm vụ cá nhân • ${statusLabel}`,
        href: `/tasks?taskId=${encodeURIComponent(t.id)}`,
      });
      if (results.filter((r) => r.type === "task").length >= 4) break;
    }
  }

  const contacts = peekStoredItem<any[]>(DEMO_STORAGE_KEYS.CRM_CONTACTS, []);
  for (const ct of contacts) {
    if (
      String(ct.full_name || "").toLowerCase().includes(term) ||
      String(ct.company || "").toLowerCase().includes(term) ||
      String(ct.notes_and_preferences || "").toLowerCase().includes(term)
    ) {
      results.push({
        id: ct.id,
        type: "contact",
        title: ct.full_name,
        subtitle: [ct.role_title, ct.company].filter(Boolean).join(" • ") || "Đối tác CRM",
        href: `/network?contactId=${encodeURIComponent(ct.id)}`,
      });
      if (results.filter((r) => r.type === "contact").length >= 4) break;
    }
  }

  const txs = peekStoredItem<any[]>(DEMO_STORAGE_KEYS.FINANCE_TRANSACTIONS, []);
  for (const tx of txs) {
    if (
      String(tx.merchant_or_payee || "").toLowerCase().includes(term) ||
      String(tx.note || "").toLowerCase().includes(term)
    ) {
      const sign = tx.type === "income" ? "+" : "-";
      results.push({
        id: tx.id,
        type: "transaction",
        title: tx.merchant_or_payee || tx.note || "Giao dịch tài chính",
        subtitle: `${sign}${Number(tx.amount || 0).toLocaleString("vi-VN")} ${tx.currency || "VND"}`,
        href: "/finance",
      });
      if (results.filter((r) => r.type === "transaction").length >= 3) break;
    }
  }

  return results;
}

export function CommandPalette({ autoOpen = false }: { autoOpen?: boolean } = {}) {
  const { isDesktopApp } = usePwaInstall();
  const quickCaptureShortcut = isDesktopApp ? "Ctrl+Shift+Space" : "Alt+N";
  const [open, setOpen] = React.useState(autoOpen);
  const [query, setQuery] = React.useState("");
  const [parsed, setParsed] = React.useState<ParsedNaturalInput | null>(null);
  const [briefingModalOpen, setBriefingModalOpen] = React.useState(false);
  const [searchResults, setSearchResults] = React.useState<GlobalSearchResultItem[]>([]);
  const [isSearching, setIsSearching] = React.useState(false);
  const router = useRouter();
  const { setTheme } = useTheme();
  const { t, toggleLocale, locale } = useI18n();

  const closePalette = React.useCallback(() => {
    setOpen(false);
  }, []);

  React.useEffect(() => {
    if (!open) {
      setQuery("");
      setParsed(null);
      setSearchResults([]);
      setIsSearching(false);
    }
  }, [open]);

  React.useEffect(() => {
    const down = (e: KeyboardEvent) => {
      if (e.isComposing || e.keyCode === 229) return;
      if (e.key.toLowerCase() === "k" && (e.metaKey || e.ctrlKey)) {
        if (!open && document.querySelector('[role="dialog"]:not([data-portal-popup="true"])')) {
          return;
        }
        e.preventDefault();
        setOpen((prev) => !prev);
      } else if (e.key === "Escape" && open) {
        e.preventDefault();
        e.stopPropagation();
        setOpen(false);
      }
    };

    const handleCustomOpen = () => setOpen(true);

    document.addEventListener("keydown", down);
    window.addEventListener(COMMAND_PALETTE_OPEN_EVENT, handleCustomOpen);
    return () => {
      document.removeEventListener("keydown", down);
      window.removeEventListener(COMMAND_PALETTE_OPEN_EVENT, handleCustomOpen);
    };
  }, [open]);

  // Debounced cross-module Global Search (works in both Local Demo & Production Supabase)
  React.useEffect(() => {
    if (!open) return;
    const trimmed = query.trim();
    if (trimmed.length < 2) {
      setSearchResults([]);
      setIsSearching(false);
      return;
    }

    if (isLocalDemoMode()) {
      setSearchResults(searchDemoWorkspace(trimmed));
      setIsSearching(false);
      return;
    }

    let cancelled = false;
    setIsSearching(true);
    const timer = setTimeout(async () => {
      try {
        const res = await globalSearchWorkspaceAction(trimmed);
        if (!cancelled && res.success) {
          setSearchResults(res.items);
        }
      } finally {
        if (!cancelled) setIsSearching(false);
      }
    }, 220);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [open, query]);

  const handleQueryChange = (val: string) => {
    setQuery(val);
    if (val.trim().length > 2) {
      setParsed(parseVietnameseNaturalInput(val));
    } else {
      setParsed(null);
    }
  };

  const runCommand = (command: () => void) => {
    closePalette();
    command();
  };

  return (
    <>
      {open && (
        <div
          className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-start justify-center pt-12 sm:pt-20 p-4 overflow-y-auto"
          onClick={closePalette}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Tìm kiếm và điều hướng nhanh"
            className="w-full max-w-xl rounded-xl border border-border bg-card shadow-2xl overflow-hidden animate-in fade-in-0 zoom-in-95"
            onClick={(e) => e.stopPropagation()}
          >
            <Command className="w-full" shouldFilter={true}>
              <div className="flex items-center border-b border-border px-3">
                <Search className="mr-2 h-4 w-4 shrink-0 text-muted-foreground" />
                <Command.Input
                  value={query}
                  onValueChange={handleQueryChange}
                  placeholder={t.commandPalette.placeholder}
                  className="w-full bg-transparent py-3 text-sm outline-none placeholder:text-muted-foreground"
                  autoFocus
                />
                {isSearching && (
                  <Loader2 className="h-3.5 w-3.5 animate-spin text-muted-foreground shrink-0" />
                )}
              </div>

              <Command.List className="max-h-[min(24rem,55dvh)] overflow-y-auto p-2 text-sm text-foreground">
                {/* Global Cross-Module Search Results */}
                {searchResults.length > 0 && (
                  <Command.Group
                    heading={`Kết quả tìm kiếm toàn Workspace (${searchResults.length})`}
                    className="px-2 py-1.5 [&_[cmdk-group-heading]]:text-xs [&_[cmdk-group-heading]]:font-semibold [&_[cmdk-group-heading]]:text-indigo-600 dark:[&_[cmdk-group-heading]]:text-indigo-400"
                  >
                    {searchResults.map((item) => (
                      <Command.Item
                        key={`${item.type}-${item.id}`}
                        value={`${item.title} ${item.subtitle} ${query}`}
                        onSelect={() => runCommand(() => router.push(item.href))}
                        className="flex items-center justify-between gap-2 px-2.5 py-2 rounded-md hover:bg-accent data-[selected=true]:bg-accent data-[selected=true]:text-accent-foreground cursor-pointer"
                      >
                        <div className="flex items-center space-x-2.5 min-w-0">
                          {item.type === "note" && <FileText className="h-4 w-4 text-purple-500 shrink-0" />}
                          {item.type === "card" && <Kanban className="h-4 w-4 text-indigo-500 shrink-0" />}
                          {item.type === "task" && <CheckSquare className="h-4 w-4 text-emerald-500 shrink-0" />}
                          {item.type === "contact" && <Users className="h-4 w-4 text-violet-500 shrink-0" />}
                          {item.type === "transaction" && <CreditCard className="h-4 w-4 text-emerald-500 shrink-0" />}
                          <div className="min-w-0">
                            <p className="text-xs font-semibold text-foreground truncate">{item.title}</p>
                            <p className="text-[11px] text-muted-foreground truncate">{item.subtitle}</p>
                          </div>
                        </div>
                        <span className="text-[10px] text-muted-foreground shrink-0">Mở →</span>
                      </Command.Item>
                    ))}
                  </Command.Group>
                )}
                {/* Live Natural Language Intent Detection */}
                {parsed && parsed.money && (
                  <Command.Group
                    heading="Nhận diện ý định tiếng Việt (NLP)"
                    className="px-2 py-1.5 [&_[cmdk-group-heading]]:text-xs [&_[cmdk-group-heading]]:font-semibold [&_[cmdk-group-heading]]:text-primary"
                  >
                    <Command.Item
                      value={`nlp-expense ${parsed.cleanedDescription} ${parsed.money.formatted} ${query}`}
                      onSelect={() =>
                        runCommand(() =>
                          router.push(
                            `/finance?desc=${encodeURIComponent(parsed.cleanedDescription)}&amount=${parsed.money?.amount}`
                          )
                        )
                      }
                      className="flex items-center justify-between px-3 py-2.5 rounded-lg bg-primary/10 border border-primary/20 hover:bg-primary/20 data-[selected=true]:bg-accent data-[selected=true]:text-accent-foreground cursor-pointer mb-2"
                    >
                      <div className="flex items-center space-x-2.5">
                        <Sparkles className="h-4 w-4 text-primary shrink-0" />
                        <div className="text-xs">
                          <p className="font-semibold text-foreground">
                            Tạo giao dịch chi tiêu: <span className="text-primary font-bold">{parsed.money.formatted}</span>
                          </p>
                          <p className="text-muted-foreground">
                            Nội dung: &ldquo;{parsed.cleanedDescription}&rdquo; {parsed.categorySuggestion ? `• ${parsed.categorySuggestion}` : ""}
                          </p>
                        </div>
                      </div>
                      <span className="text-[11px] font-semibold text-primary">Nhấn để lưu →</span>
                    </Command.Item>
                  </Command.Group>
                )}

                <Command.Empty className="py-6 text-center text-sm text-muted-foreground">
                  {t.commandPalette.empty}
                </Command.Empty>

                <Command.Group
                  heading="AI & Tích Hợp Google"
                  className="px-2 py-1.5 [&_[cmdk-group-heading]]:text-xs [&_[cmdk-group-heading]]:font-semibold [&_[cmdk-group-heading]]:text-amber-600 dark:[&_[cmdk-group-heading]]:text-amber-400"
                >
                  <Command.Item
                    onSelect={() =>
                      runCommand(() =>
                        window.dispatchEvent(new CustomEvent(QUICK_CAPTURE_OPEN_EVENT))
                      )
                    }
                    className="flex items-center justify-between px-2.5 py-2 rounded-md hover:bg-accent data-[selected=true]:bg-accent data-[selected=true]:text-accent-foreground cursor-pointer"
                  >
                    <div className="flex items-center space-x-2">
                      <Zap className="h-4 w-4 text-emerald-500" />
                      <span>Tạo nhanh Nhiệm vụ / Lịch hẹn</span>
                    </div>
                    <kbd className="text-[10px] font-mono text-muted-foreground bg-muted px-1.5 py-0.5 rounded">
                      {quickCaptureShortcut}
                    </kbd>
                  </Command.Item>
                  <Command.Item
                    onSelect={() => runCommand(() => setBriefingModalOpen(true))}
                    className="flex items-center space-x-2 px-2.5 py-2 rounded-md hover:bg-accent data-[selected=true]:bg-accent data-[selected=true]:text-accent-foreground cursor-pointer"
                  >
                    <Sun className="h-4 w-4 text-amber-500" />
                    <span>Xem AI Morning Briefing & Tổng kết tuần</span>
                  </Command.Item>
                  <Command.Item
                    onSelect={() =>
                      runCommand(async () => {
                        toast.info("Đang đồng bộ Google Calendar...");
                        const res = await syncGoogleCalendarAction("both");
                        if (res.success) toast.success(res.message);
                        else toast.error(res.message);
                      })
                    }
                    className="flex items-center space-x-2 px-2.5 py-2 rounded-md hover:bg-accent data-[selected=true]:bg-accent data-[selected=true]:text-accent-foreground cursor-pointer"
                  >
                    <RefreshCw className="h-4 w-4 text-indigo-500" />
                    <span>Đồng bộ tức thời Google Calendar (2 Chiều)</span>
                  </Command.Item>
                  <Command.Item
                    onSelect={() =>
                      runCommand(async () => {
                        toast.info("Đang đồng bộ cây thư mục Drive...");
                        const res = await ensureDriveHierarchyAction();
                        if (res.success) toast.success(res.message || "Đã đồng bộ Drive");
                        else toast.error(res.error || "Lỗi đồng bộ Drive");
                      })
                    }
                    className="flex items-center space-x-2 px-2.5 py-2 rounded-md hover:bg-accent data-[selected=true]:bg-accent data-[selected=true]:text-accent-foreground cursor-pointer"
                  >
                    <FolderTree className="h-4 w-4 text-blue-500" />
                    <span>Đồng bộ cấu trúc thư mục Google Drive</span>
                  </Command.Item>
                </Command.Group>

                <Command.Group
                  heading={t.commandPalette.groupNavigate}
                  className="px-2 py-1.5 mt-2 [&_[cmdk-group-heading]]:text-xs [&_[cmdk-group-heading]]:font-semibold [&_[cmdk-group-heading]]:text-muted-foreground"
                >
                  <Command.Item
                    onSelect={() => runCommand(() => router.push("/dashboard"))}
                    className="flex items-center space-x-2 px-2.5 py-2 rounded-md hover:bg-accent data-[selected=true]:bg-accent data-[selected=true]:text-accent-foreground cursor-pointer"
                  >
                    <LayoutDashboard className="h-4 w-4 text-blue-500" />
                    <span>{t.nav.items.dashboard.full}</span>
                  </Command.Item>
                  <Command.Item
                    onSelect={() => runCommand(() => router.push("/boards"))}
                    className="flex items-center space-x-2 px-2.5 py-2 rounded-md hover:bg-accent data-[selected=true]:bg-accent data-[selected=true]:text-accent-foreground cursor-pointer"
                  >
                    <Kanban className="h-4 w-4 text-indigo-500" />
                    <span>{t.nav.items.boards.full}</span>
                  </Command.Item>
                  <Command.Item
                    onSelect={() => runCommand(() => router.push("/calendar"))}
                    className="flex items-center space-x-2 px-2.5 py-2 rounded-md hover:bg-accent data-[selected=true]:bg-accent data-[selected=true]:text-accent-foreground cursor-pointer"
                  >
                    <Calendar className="h-4 w-4 text-amber-500" />
                    <span>{t.nav.items.calendar.full}</span>
                  </Command.Item>
                  <Command.Item
                    onSelect={() => runCommand(() => router.push("/tasks"))}
                    className="flex items-center space-x-2 px-2.5 py-2 rounded-md hover:bg-accent data-[selected=true]:bg-accent data-[selected=true]:text-accent-foreground cursor-pointer"
                  >
                    <CheckSquare className="h-4 w-4 text-emerald-500" />
                    <span>{t.nav.items.tasks.full}</span>
                  </Command.Item>
                  <Command.Item
                    onSelect={() => runCommand(() => router.push("/pomodoro"))}
                    className="flex items-center space-x-2 px-2.5 py-2 rounded-md hover:bg-accent data-[selected=true]:bg-accent data-[selected=true]:text-accent-foreground cursor-pointer"
                  >
                    <Clock className="h-4 w-4 text-rose-500" />
                    <span>{t.nav.items.pomodoro.full}</span>
                  </Command.Item>
                  <Command.Item
                    onSelect={() => runCommand(() => router.push("/sheets"))}
                    className="flex items-center space-x-2 px-2.5 py-2 rounded-md hover:bg-accent data-[selected=true]:bg-accent data-[selected=true]:text-accent-foreground cursor-pointer"
                  >
                    <FileSpreadsheet className="h-4 w-4 text-emerald-500" />
                    <span>{t.nav.items.sheets.full}</span>
                  </Command.Item>
                  <Command.Item
                    onSelect={() => runCommand(() => router.push("/finance"))}
                    className="flex items-center space-x-2 px-2.5 py-2 rounded-md hover:bg-accent data-[selected=true]:bg-accent data-[selected=true]:text-accent-foreground cursor-pointer"
                  >
                    <Wallet className="h-4 w-4 text-emerald-500" />
                    <span>{t.nav.items.finance.full}</span>
                  </Command.Item>
                  <Command.Item
                    onSelect={() => runCommand(() => router.push("/habits"))}
                    className="flex items-center space-x-2 px-2.5 py-2 rounded-md hover:bg-accent data-[selected=true]:bg-accent data-[selected=true]:text-accent-foreground cursor-pointer"
                  >
                    <Flame className="h-4 w-4 text-orange-500" />
                    <span>{t.nav.items.habits.full}</span>
                  </Command.Item>
                  <Command.Item
                    onSelect={() => runCommand(() => router.push("/network"))}
                    className="flex items-center space-x-2 px-2.5 py-2 rounded-md hover:bg-accent data-[selected=true]:bg-accent data-[selected=true]:text-accent-foreground cursor-pointer"
                  >
                    <Users className="h-4 w-4 text-violet-500" />
                    <span>{t.nav.items.network.full}</span>
                  </Command.Item>
                  <Command.Item
                    onSelect={() => runCommand(() => router.push("/notes"))}
                    className="flex items-center space-x-2 px-2.5 py-2 rounded-md hover:bg-accent data-[selected=true]:bg-accent data-[selected=true]:text-accent-foreground cursor-pointer"
                  >
                    <Brain className="h-4 w-4 text-purple-500" />
                    <span>{t.nav.items.notes.full}</span>
                  </Command.Item>
                  <Command.Item
                    onSelect={() => runCommand(() => router.push("/vault"))}
                    className="flex items-center space-x-2 px-2.5 py-2 rounded-md hover:bg-accent data-[selected=true]:bg-accent data-[selected=true]:text-accent-foreground cursor-pointer"
                  >
                    <ShieldCheck className="h-4 w-4 text-teal-500" />
                    <span>{t.nav.items.vault.full}</span>
                  </Command.Item>
                  <Command.Item
                    onSelect={() => runCommand(() => router.push("/settings"))}
                    className="flex items-center space-x-2 px-2.5 py-2 rounded-md hover:bg-accent data-[selected=true]:bg-accent data-[selected=true]:text-accent-foreground cursor-pointer"
                  >
                    <Settings className="h-4 w-4 text-slate-500" />
                    <span>{t.nav.items.settings.full}</span>
                  </Command.Item>
                </Command.Group>

                <Command.Group
                  heading="Tác vụ nhanh"
                  className="px-2 py-1.5 mt-2 [&_[cmdk-group-heading]]:text-xs [&_[cmdk-group-heading]]:font-semibold [&_[cmdk-group-heading]]:text-muted-foreground"
                >
                  <Command.Item
                    onSelect={() => runCommand(() => router.push("/tasks?action=new"))}
                    className="flex items-center space-x-2 px-2.5 py-2 rounded-md hover:bg-accent data-[selected=true]:bg-accent data-[selected=true]:text-accent-foreground cursor-pointer"
                  >
                    <PlusCircle className="h-4 w-4 text-emerald-500" />
                    <span>Tạo nhiệm vụ cá nhân mới</span>
                  </Command.Item>
                  <Command.Item
                    onSelect={() => runCommand(() => router.push("/finance?action=new"))}
                    className="flex items-center space-x-2 px-2.5 py-2 rounded-md hover:bg-accent data-[selected=true]:bg-accent data-[selected=true]:text-accent-foreground cursor-pointer"
                  >
                    <PlusCircle className="h-4 w-4 text-emerald-500" />
                    <span>Ghi nhanh khoản chi tiêu mới</span>
                  </Command.Item>
                  <Command.Item
                    onSelect={() => runCommand(() => router.push("/boards?action=new-card"))}
                    className="flex items-center space-x-2 px-2.5 py-2 rounded-md hover:bg-accent data-[selected=true]:bg-accent data-[selected=true]:text-accent-foreground cursor-pointer"
                  >
                    <PlusCircle className="h-4 w-4 text-blue-500" />
                    <span>Tạo thẻ công việc mới (Projects & Kanban)</span>
                  </Command.Item>
                  <Command.Item
                    onSelect={() => runCommand(() => router.push("/pomodoro?action=start"))}
                    className="flex items-center space-x-2 px-2.5 py-2 rounded-md hover:bg-accent data-[selected=true]:bg-accent data-[selected=true]:text-accent-foreground cursor-pointer"
                  >
                    <Clock className="h-4 w-4 text-rose-500" />
                    <span>Bắt đầu phiên Pomodoro 25 phút</span>
                  </Command.Item>
                </Command.Group>

                <Command.Group
                  heading={t.commandPalette.groupTheme}
                  className="px-2 py-1.5 mt-2 [&_[cmdk-group-heading]]:text-xs [&_[cmdk-group-heading]]:font-semibold [&_[cmdk-group-heading]]:text-muted-foreground"
                >
                  <Command.Item
                    onSelect={() =>
                      runCommand(() => {
                        toggleLocale();
                        toast.success(
                          locale === "vi"
                            ? "Switched to English"
                            : "Đã chuyển sang Tiếng Việt"
                        );
                      })
                    }
                    className="flex items-center space-x-2 px-2.5 py-2 rounded-md hover:bg-accent data-[selected=true]:bg-accent data-[selected=true]:text-accent-foreground cursor-pointer"
                  >
                    <Globe className="h-4 w-4 text-primary" />
                    <span>{t.commandPalette.actionSwitchLanguage}</span>
                  </Command.Item>
                  <Command.Item
                    onSelect={() =>
                      runCommand(() => {
                        setTheme("dark");
                        toast.success(t.commandPalette.themeDark);
                      })
                    }
                    className="flex items-center space-x-2 px-2.5 py-2 rounded-md hover:bg-accent data-[selected=true]:bg-accent data-[selected=true]:text-accent-foreground cursor-pointer"
                  >
                    <Moon className="h-4 w-4 text-indigo-400" />
                    <span>{t.commandPalette.themeDark}</span>
                  </Command.Item>
                  <Command.Item
                    onSelect={() =>
                      runCommand(() => {
                        setTheme("light");
                        toast.success(t.commandPalette.themeLight);
                      })
                    }
                    className="flex items-center space-x-2 px-2.5 py-2 rounded-md hover:bg-accent data-[selected=true]:bg-accent data-[selected=true]:text-accent-foreground cursor-pointer"
                  >
                    <Sun className="h-4 w-4 text-amber-500" />
                    <span>{t.commandPalette.themeLight}</span>
                  </Command.Item>
                  <Command.Item
                    onSelect={() =>
                      runCommand(() => {
                        setTheme("system");
                        toast.success(t.commandPalette.themeSystem);
                      })
                    }
                    className="flex items-center space-x-2 px-2.5 py-2 rounded-md hover:bg-accent data-[selected=true]:bg-accent data-[selected=true]:text-accent-foreground cursor-pointer"
                  >
                    <Monitor className="h-4 w-4 text-sky-500" />
                    <span>{t.commandPalette.themeSystem}</span>
                  </Command.Item>
                  <Command.Item
                    onSelect={() =>
                      runCommand(() => window.dispatchEvent(new CustomEvent(SIDEBAR_TOGGLE_EVENT)))
                    }
                    className="flex items-center space-x-2 px-2.5 py-2 rounded-md hover:bg-accent data-[selected=true]:bg-accent data-[selected=true]:text-accent-foreground cursor-pointer"
                  >
                    <PanelLeft className="h-4 w-4 text-muted-foreground" />
                    <span>{t.commandPalette.actionToggleSidebar}</span>
                  </Command.Item>
                </Command.Group>
              </Command.List>
            </Command>
          </div>
        </div>
      )}

      {/* Embedded AI Briefing Center Modal accessible anywhere via Ctrl+K */}
      {briefingModalOpen && (
        <AIBriefingCenterModal
          open={briefingModalOpen}
          onOpenChange={setBriefingModalOpen}
        />
      )}
    </>
  );
}
