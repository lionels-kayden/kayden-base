"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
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
  Wifi,
  WifiOff,
  RefreshCw,
  LogOut,
  Lock,
  Unlock,
  Search,
  PanelLeftClose,
  PanelLeftOpen,
  Download,
  Plus,
  FileSpreadsheet,
} from "lucide-react";
import { NotificationCenter } from "./notification-center";
import { ThemeToggle } from "./theme-toggle";
import { LanguageToggle } from "./language-toggle";
import { useI18n } from "@/lib/i18n/locale-store";
import {
  COMMAND_PALETTE_OPEN_EVENT,
  SIDEBAR_TOGGLE_EVENT,
  QUICK_CAPTURE_OPEN_EVENT,
} from "./workspace-events";
import { usePwaInstall } from "@/hooks/use-pwa-install";
import { AppDownloadDialog } from "./app-download-dialog";
import { cn } from "@/lib/utils";
import { useEffect, useRef, useState } from "react";
import {
  useConnectivityStore,
  subscribeConnectivity,
} from "@/lib/offline/use-connectivity-store";
import { isLocalDemoMode } from "@/lib/demo-mode";
import { clearAllLocalUserCache } from "@/lib/offline/local-persistence";
import { useAuthUser } from "@/features/auth/hooks/use-auth-user";
import { useAuthStore } from "@/features/auth/store/use-auth-store";
import { useSecurityLock } from "@/features/auth/hooks/use-security-lock";
import { signOutAction } from "@/features/auth/actions";
import { usePomodoroStore } from "@/features/pomodoro/store/use-pomodoro-store";
import { useNotificationsStore } from "@/features/integrations/use-notifications-store";
import { toast } from "sonner";

const SIDEBAR_COLLAPSE_STORAGE_KEY = "workspace_os_sidebar_collapsed";

const PRIMARY_PREFETCH_ROUTES = new Set([
  "/dashboard",
  "/boards",
  "/tasks",
  "/calendar",
  "/finance",
]);

export function Sidebar() {
  const pathname = usePathname();
  const router = useRouter();
  const prefetchedRef = useRef<Set<string>>(new Set());
  const handlePrefetch = (href: string) => {
    if (prefetchedRef.current.has(href)) return;
    prefetchedRef.current.add(href);
    router.prefetch(href);
  };
  const { t } = useI18n();
  const navigationGroups = [
    {
      key: "workspace",
      label: t.nav.groups.workspace,
      items: [
        { name: t.nav.items.dashboard.full, href: "/dashboard", icon: LayoutDashboard },
        { name: t.nav.items.boards.full, href: "/boards", icon: Kanban },
        { name: t.nav.items.calendar.full, href: "/calendar", icon: Calendar },
        { name: t.nav.items.tasks.full, href: "/tasks", icon: CheckSquare },
        { name: t.nav.items.pomodoro.full, href: "/pomodoro", icon: Clock },
        { name: t.nav.items.sheets.full, href: "/sheets", icon: FileSpreadsheet },
      ],
    },
    {
      key: "personal",
      label: t.nav.groups.personal,
      items: [
        { name: t.nav.items.finance.full, href: "/finance", icon: Wallet, locked: true },
        { name: t.nav.items.habits.full, href: "/habits", icon: Flame },
        { name: t.nav.items.network.full, href: "/network", icon: Users },
        { name: t.nav.items.notes.full, href: "/notes", icon: Brain },
        { name: t.nav.items.vault.full, href: "/vault", icon: ShieldCheck, locked: true },
      ],
    },
    {
      key: "system",
      label: t.nav.groups.system,
      items: [{ name: t.nav.items.settings.full, href: "/settings", icon: Settings }],
    },
  ];
  const { user, profile } = useAuthUser();
  const { isUnlocked, lock, hydrate } = useSecurityLock();
  const { isDesktopApp } = usePwaInstall();
  const [downloadOpen, setDownloadOpen] = useState<boolean>(false);

  const isOnline = useConnectivityStore((s) => s.isOnline);
  const pendingCount = useConnectivityStore((s) => s.pendingCount);
  const [isLoggingOut, setIsLoggingOut] = useState<boolean>(false);
  const [isCollapsed, setIsCollapsed] = useState<boolean>(false);

  // Persist sidebar rail state cleanly after hydration + Ctrl/Cmd+B shortcut
  useEffect(() => {
    try {
      if (window.localStorage.getItem(SIDEBAR_COLLAPSE_STORAGE_KEY) === "true") {
        setIsCollapsed(true);
      }
    } catch {
      // ignore storage errors
    }

    const toggleCollapse = () => {
      setIsCollapsed((prev) => {
        const next = !prev;
        try {
          window.localStorage.setItem(SIDEBAR_COLLAPSE_STORAGE_KEY, String(next));
        } catch {
          // ignore
        }
        return next;
      });
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key.toLowerCase() === "b" && (e.metaKey || e.ctrlKey) && !e.shiftKey && !e.altKey) {
        const activeTag = (document.activeElement?.tagName || "").toLowerCase();
        const isEditable =
          activeTag === "input" ||
          activeTag === "textarea" ||
          (document.activeElement as HTMLElement | null)?.isContentEditable;
        if (isEditable) return;
        e.preventDefault();
        toggleCollapse();
      }
    };

    window.addEventListener(SIDEBAR_TOGGLE_EVENT, toggleCollapse);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      window.removeEventListener(SIDEBAR_TOGGLE_EVENT, toggleCollapse);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, []);

  const handleToggleCollapsed = () => {
    setIsCollapsed((prev) => {
      const next = !prev;
      try {
        window.localStorage.setItem(SIDEBAR_COLLAPSE_STORAGE_KEY, String(next));
      } catch {
        // ignore
      }
      return next;
    });
  };

  useEffect(() => {
    hydrate(profile?.auto_lock_timeout_minutes || 15);
  }, [hydrate, profile?.auto_lock_timeout_minutes]);

  useEffect(() => {
    return subscribeConnectivity();
  }, []);

  const handleLogout = async () => {
    if (isLoggingOut) return;
    setIsLoggingOut(true);
    try {
      await signOutAction();
      if (!isLocalDemoMode()) {
        await clearAllLocalUserCache();
      }
      lock();
      usePomodoroStore.getState().clearSession();
      const { useAmbientAudioStore } = await import(
        "@/features/pomodoro/store/use-ambient-audio-store"
      );
      useAmbientAudioStore.getState().teardown();
      useNotificationsStore.getState().resetNotifications();
      useAuthStore.getState().resetAuth();
      toast.success(t.nav.logoutSuccess);
      router.push("/login");
      router.refresh();
    } catch {
      toast.error(t.nav.logoutFailed);
    } finally {
      setIsLoggingOut(false);
    }
  };

  const handleManualLock = () => {
    lock();
    toast.info(t.nav.lockSuccess);
  };

  const displayName = profile?.full_name || user?.email?.split("@")[0] || "Người dùng";
  const userEmail = profile?.email || user?.email || "Chưa đăng nhập";
  const initials = displayName.slice(0, 2).toUpperCase();

  return (
    <aside
      className={cn(
        "border-r border-border bg-card/60 backdrop-blur-md flex flex-col justify-between shrink-0 h-screen h-dvh sticky top-0 z-30 transition-[width] duration-200",
        isCollapsed ? "w-[68px]" : "w-64"
      )}
    >
      <div className="flex-1 flex flex-col min-h-0">
        {/* Brand + Shell Controls */}
        <div
          className={cn(
            "h-14 border-b border-border flex items-center shrink-0 gap-1",
            isCollapsed ? "px-2 justify-center" : "px-2.5 justify-between"
          )}
        >
          <Link
            href="/dashboard"
            className="flex items-center gap-2 min-w-0"
            title="Kayden Base"
          >
            <div className="h-8 w-8 rounded-lg bg-primary text-primary-foreground flex items-center justify-center font-bold text-sm shadow-sm shrink-0">
              JK
            </div>
            {!isCollapsed && (
              <span className="font-bold text-[14.5px] tracking-tight whitespace-nowrap">
                Kayden Base
              </span>
            )}
          </Link>

          {!isCollapsed && (
            <div className="flex items-center gap-0.5 shrink-0">
              <LanguageToggle variant="compact" className="h-7 min-w-7 px-1" />
              <ThemeToggle variant="icon" />
              <NotificationCenter compact />
              <button
                type="button"
                onClick={handleToggleCollapsed}
                aria-label={t.nav.collapseSidebar}
                title={t.nav.collapseSidebar}
                className="inline-flex h-7 w-7 items-center justify-center rounded-lg border border-border/60 bg-background/60 text-muted-foreground hover:text-foreground hover:bg-accent/70 transition-colors"
              >
                <PanelLeftClose className="h-3.5 w-3.5" />
              </button>
            </div>
          )}
        </div>

        {/* Expanded trigger row when collapsed */}
        {isCollapsed && (
          <div className="px-2 pt-2 flex flex-col items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={handleToggleCollapsed}
              aria-label={t.nav.expandSidebar}
              title={t.nav.expandSidebar}
              className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-border/60 bg-background/60 text-muted-foreground hover:text-foreground hover:bg-accent/70 transition-colors"
            >
              <PanelLeftOpen className="h-4 w-4" />
            </button>
            <LanguageToggle variant="compact" />
            <ThemeToggle variant="icon" />
            <NotificationCenter compact />
          </div>
        )}

        {/* Quick Global Search (Ctrl+K) & Quick Capture (Alt+N) Triggers */}
        <div className={cn("pt-2.5 pb-1 shrink-0 flex items-center gap-1.5", isCollapsed ? "px-2 flex-col" : "px-3")}>
          <button
            type="button"
            onClick={() => window.dispatchEvent(new CustomEvent(COMMAND_PALETTE_OPEN_EVENT))}
            aria-label="Tìm kiếm nhanh toàn cục"
            title="Tìm kiếm nhanh (Ctrl+K)"
            className={cn(
              "flex items-center rounded-lg border border-border/80 bg-muted/40 hover:bg-accent/60 text-xs text-muted-foreground transition-colors",
              isCollapsed ? "w-full justify-center p-2" : "flex-1 min-w-0 justify-between gap-2 px-2.5 py-1.5"
            )}
          >
            <span className="flex items-center gap-2 min-w-0">
              <Search className="h-3.5 w-3.5 shrink-0" />
              {!isCollapsed && <span className="truncate">{t.nav.quickSearch}</span>}
            </span>
            {!isCollapsed && (
              <kbd className="shrink-0 text-[10px] font-mono px-1.5 py-0.5 rounded bg-background border border-border/80 text-muted-foreground">
                Ctrl K
              </kbd>
            )}
          </button>

          <button
            type="button"
            onClick={() => window.dispatchEvent(new CustomEvent(QUICK_CAPTURE_OPEN_EVENT))}
            aria-label={t.nav.quickCreate}
            title={t.nav.quickCreateTitle}
            className={cn(
              "inline-flex items-center justify-center rounded-lg bg-primary text-primary-foreground hover:bg-primary/90 shadow-xs transition-colors shrink-0",
              isCollapsed ? "w-full p-2" : "h-8 w-8"
            )}
          >
            <Plus className="h-4 w-4" />
          </button>
        </div>

        {/* Grouped Navigation Items */}
        <nav className={cn("py-1.5 space-y-2.5 overflow-y-auto flex-1 min-h-0", isCollapsed ? "px-2" : "px-3")}>
          {navigationGroups.map((group) => (
            <div key={group.key} className="space-y-0.5">
              {!isCollapsed && (
                <p className="px-2.5 pb-0.5 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground/75">
                  {group.label}
                </p>
              )}
              {group.items.map((item) => {
                const isActive = pathname.startsWith(item.href);
                const Icon = item.icon;

                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    prefetch={PRIMARY_PREFETCH_ROUTES.has(item.href)}
                    onMouseEnter={() => handlePrefetch(item.href)}
                    onFocus={() => handlePrefetch(item.href)}
                    aria-label={item.name}
                    title={item.name}
                    className={cn(
                      "flex items-center rounded-lg text-xs font-medium transition-all",
                      isCollapsed ? "justify-center p-2" : "justify-between px-3 py-1.5",
                      isActive
                        ? "bg-primary text-primary-foreground shadow-sm"
                        : "text-muted-foreground hover:text-foreground hover:bg-accent/60"
                    )}
                  >
                    <div className={cn("flex items-center", isCollapsed ? "justify-center" : "space-x-3")}>
                      <Icon className="h-4 w-4 shrink-0" />
                      {!isCollapsed && <span>{item.name}</span>}
                    </div>
                    {!isCollapsed && item.locked && (
                      <span className={cn("text-[10px]", isUnlocked ? "opacity-100" : "opacity-60")}>
                        {isUnlocked ? (
                          <Unlock className={cn("h-3 w-3", isActive ? "text-emerald-200" : "text-emerald-400")} />
                        ) : (
                          <Lock className="h-3 w-3" />
                        )}
                      </span>
                    )}
                  </Link>
                );
              })}
            </div>
          ))}
        </nav>
      </div>

      {/* Footer Area: Compact Status Strip, PWA Install, User Profile & Local Demo Controls */}
      <div className="p-2.5 border-t border-border space-y-2 shrink-0 bg-background/40">
        {!isCollapsed && !isDesktopApp && (
          <button
            type="button"
            onClick={() => setDownloadOpen(true)}
            className="w-full flex items-center justify-center gap-1.5 py-1.5 px-2.5 rounded-lg border border-primary/30 bg-primary/10 text-primary hover:bg-primary/15 text-[11px] font-semibold transition-colors"
          >
            <Download className="h-3.5 w-3.5 shrink-0" />
            <span>{t.nav.downloadApp}</span>
          </button>
        )}

        {/* Combined Security Lock + Online/Sync Status Bar */}
        {isCollapsed ? (
          <div className="flex flex-col items-center gap-1.5">
            {isUnlocked && (
              <button
                type="button"
                onClick={handleManualLock}
                aria-label="Khóa các mục bảo mật"
                title="Khóa Finance & Vault"
                className="p-1.5 rounded-lg border border-amber-500/30 bg-amber-500/10 text-amber-500 hover:bg-amber-500/20"
              >
                <Lock className="h-3.5 w-3.5" />
              </button>
            )}
            <button
              type="button"
              onClick={handleLogout}
              disabled={isLoggingOut}
              title="Đăng xuất"
              aria-label="Đăng xuất khỏi hệ thống"
              className="p-1.5 text-muted-foreground hover:text-rose-600 dark:hover:text-rose-400 rounded-md hover:bg-accent transition-colors"
            >
              <LogOut className="h-4 w-4" />
            </button>
          </div>
        ) : (
          <>
            <div className="flex items-center justify-between gap-1.5 px-2 py-1.5 rounded-lg bg-muted/40 border border-border/50 text-[11px]">
              <div className="flex items-center gap-1.5 min-w-0 text-muted-foreground">
                {isUnlocked ? (
                  <>
                    <Unlock className="h-3 w-3 text-emerald-500 shrink-0" />
                    <span className="text-emerald-600 dark:text-emerald-400 font-medium truncate">
                      {t.nav.unlocked}
                    </span>
                    <button
                      type="button"
                      onClick={handleManualLock}
                      aria-label={t.nav.lockSecurity}
                      className="text-[10px] text-primary hover:underline font-semibold shrink-0"
                    >
                      ({t.nav.lockSecurity})
                    </button>
                  </>
                ) : (
                  <>
                    <Lock className="h-3 w-3 text-amber-500 shrink-0" />
                    <span className="truncate">{t.nav.locked}</span>
                  </>
                )}
              </div>

              <div
                className={cn(
                  "inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md text-[10px] font-semibold shrink-0",
                  isOnline
                    ? "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400"
                    : "bg-amber-500/10 text-amber-600 dark:text-amber-400"
                )}
                title={isOnline ? t.nav.online : t.nav.offline}
              >
                {isOnline ? (
                  <Wifi className="h-3 w-3 shrink-0" />
                ) : (
                  <WifiOff className="h-3 w-3 shrink-0" />
                )}
                <span>{isOnline ? t.nav.online : t.nav.offline}</span>
                {pendingCount > 0 && (
                  <span className="inline-flex items-center ml-0.5">
                    <RefreshCw className="h-2.5 w-2.5 animate-spin mr-0.5" />
                    {pendingCount}
                  </span>
                )}
              </div>
            </div>

            {/* User Card */}
            <div className="flex items-center justify-between p-2 rounded-lg border bg-card/80">
              <div className="flex items-center space-x-2.5 overflow-hidden">
                <div className="h-8 w-8 rounded-full bg-primary/20 text-primary font-bold flex items-center justify-center text-xs shrink-0">
                  {profile?.avatar_url ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={profile.avatar_url}
                      alt={displayName}
                      className="h-8 w-8 rounded-full object-cover"
                    />
                  ) : (
                    initials
                  )}
                </div>
                <div className="overflow-hidden">
                  <p className="text-xs font-semibold text-foreground truncate">{displayName}</p>
                  <p className="text-[10px] text-muted-foreground truncate">{userEmail}</p>
                </div>
              </div>

              <button
                type="button"
                onClick={handleLogout}
                disabled={isLoggingOut}
                title={t.nav.logout}
                aria-label={t.nav.logout}
                className="p-1.5 text-muted-foreground hover:text-rose-600 dark:hover:text-rose-400 rounded-md hover:bg-accent transition-colors shrink-0"
              >
                <LogOut className="h-4 w-4" />
              </button>
            </div>
          </>
        )}
      </div>
      <AppDownloadDialog open={downloadOpen} onOpenChange={setDownloadOpen} />
    </aside>
  );
}
