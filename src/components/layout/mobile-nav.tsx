"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  LayoutDashboard,
  Kanban,
  Calendar,
  CheckSquare,
  Wallet,
  Settings,
  Clock,
  Flame,
  Users,
  Brain,
  ShieldCheck,
  MoreHorizontal,
  X,
  Lock,
  LogOut,
  Search,
  Loader2,
  Download,
  FileSpreadsheet,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { useSecurityLock } from "@/features/auth/hooks/use-security-lock";
import { useAuthStore } from "@/features/auth/store/use-auth-store";
import { signOutAction } from "@/features/auth/actions";
import { useNotificationsStore } from "@/features/integrations/use-notifications-store";
import { isLocalDemoMode } from "@/lib/demo-mode";
import { clearAllLocalUserCache } from "@/lib/offline/local-persistence";
import { ThemeToggle } from "./theme-toggle";
import { LanguageToggle } from "./language-toggle";
import { useI18n } from "@/lib/i18n/locale-store";
import { COMMAND_PALETTE_OPEN_EVENT } from "./workspace-events";
import { usePwaInstall } from "@/hooks/use-pwa-install";
import { AppDownloadDialog } from "./app-download-dialog";
import { usePomodoroStore } from "@/features/pomodoro/store/use-pomodoro-store";
import { toast } from "sonner";

export function MobileNav() {
  const pathname = usePathname();
  const router = useRouter();
  const { t } = useI18n();
  const primaryMobileItems = [
    { name: t.nav.items.dashboard.short, href: "/dashboard", icon: LayoutDashboard },
    { name: t.nav.items.boards.short, href: "/boards", icon: Kanban },
    { name: t.nav.items.calendar.short, href: "/calendar", icon: Calendar },
    { name: t.nav.items.finance.short, href: "/finance", icon: Wallet },
  ];
  const moreMobileItems = [
    { name: t.nav.items.tasks.full, href: "/tasks", icon: CheckSquare },
    { name: t.nav.items.pomodoro.full, href: "/pomodoro", icon: Clock },
    { name: t.nav.items.sheets.full, href: "/sheets", icon: FileSpreadsheet },
    { name: t.nav.items.habits.full, href: "/habits", icon: Flame },
    { name: t.nav.items.network.full, href: "/network", icon: Users },
    { name: t.nav.items.notes.full, href: "/notes", icon: Brain },
    { name: t.nav.items.vault.full, href: "/vault", icon: ShieldCheck },
    { name: t.nav.items.settings.full, href: "/settings", icon: Settings },
  ];
  const prefetchedRef = useRef<Set<string>>(new Set());
  const handlePrefetch = (href: string) => {
    if (prefetchedRef.current.has(href)) return;
    prefetchedRef.current.add(href);
    router.prefetch(href);
  };
  const [moreOpen, setMoreOpen] = useState(false);
  const [isLoggingOut, setIsLoggingOut] = useState(false);
  const { isUnlocked, lock } = useSecurityLock();
  const { isDesktopApp } = usePwaInstall();
  const [downloadOpen, setDownloadOpen] = useState(false);

  const isMoreRouteActive = moreMobileItems.some((item) => pathname.startsWith(item.href));

  useEffect(() => {
    setMoreOpen(false);
  }, [pathname]);

  useEffect(() => {
    if (!moreOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        if (document.querySelector('[data-portal-popup="true"]')) return;
        e.preventDefault();
        setMoreOpen(false);
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [moreOpen]);

  const handleManualLock = () => {
    lock();
    setMoreOpen(false);
    toast.info(t.nav.lockSuccess);
  };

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
      setMoreOpen(false);
      toast.success(t.nav.logoutSuccess);
      router.push("/login");
      router.refresh();
    } catch {
      toast.error(t.nav.logoutFailed);
    } finally {
      setIsLoggingOut(false);
    }
  };

  return (
    <>
      {moreOpen && (
        <div
          className="md:hidden fixed inset-0 z-50 bg-black/50 backdrop-blur-sm flex items-end"
          onClick={() => setMoreOpen(false)}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Tất cả phân hệ & Bảo mật"
            className="w-full max-h-[85dvh] overflow-y-auto rounded-t-2xl border-t border-border bg-card p-4 pb-[calc(1.5rem+env(safe-area-inset-bottom))] space-y-3 shadow-2xl animate-in slide-in-from-bottom-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between pb-2 border-b border-border/60">
              <span className="text-sm font-semibold">{t.nav.navigationMenu}</span>
              <button
                type="button"
                onClick={() => setMoreOpen(false)}
                className="p-1.5 rounded-md text-muted-foreground hover:text-foreground"
                aria-label={t.nav.closeMenu}
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-medium text-muted-foreground">
                {t.nav.languageLabel}
              </span>
              <LanguageToggle variant="segmented" />
            </div>

            <div className="flex items-center justify-between gap-2">
              <ThemeToggle variant="segmented" className="w-full justify-center" />
            </div>

            <button
              type="button"
              onClick={() => {
                setMoreOpen(false);
                window.dispatchEvent(new CustomEvent(COMMAND_PALETTE_OPEN_EVENT));
              }}
              className="w-full flex items-center justify-between gap-2 px-3 py-2.5 rounded-xl border border-border/80 bg-muted/40 hover:bg-accent/60 text-xs font-medium text-muted-foreground hover:text-foreground transition-colors"
            >
              <span className="flex items-center gap-2 min-w-0">
                <Search className="h-4 w-4 shrink-0 text-primary" />
                <span className="truncate">{t.nav.quickSearch}</span>
              </span>
              <kbd className="shrink-0 text-[10px] font-mono px-1.5 py-0.5 rounded bg-background border border-border/80 text-muted-foreground">
                Ctrl K
              </kbd>
            </button>

            <div className="grid grid-cols-2 gap-2">
              {moreMobileItems.map((item) => {
                const isActive = pathname.startsWith(item.href);
                const Icon = item.icon;
                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    prefetch={false}
                    onMouseEnter={() => handlePrefetch(item.href)}
                    onTouchStart={() => handlePrefetch(item.href)}
                    onClick={() => setMoreOpen(false)}
                    className={cn(
                      "flex items-center gap-2.5 p-3 rounded-xl border text-xs font-medium transition-colors",
                      isActive
                        ? "bg-primary text-primary-foreground border-primary"
                        : "bg-muted/30 text-foreground border-border/60 hover:bg-accent"
                    )}
                  >
                    <Icon className="h-4 w-4 shrink-0" />
                    <span className="truncate">{item.name}</span>
                  </Link>
                );
              })}
            </div>

            {!isDesktopApp && (
              <button
                type="button"
                onClick={() => {
                  setMoreOpen(false);
                  setDownloadOpen(true);
                }}
                className="w-full flex items-center justify-center gap-2 py-2 px-3 rounded-xl border border-primary/30 bg-primary/10 text-primary text-xs font-semibold"
              >
                <Download className="h-3.5 w-3.5 shrink-0" />
                <span>{t.nav.downloadAppMobile}</span>
              </button>
            )}

            <div className="flex items-center gap-2 pt-2 border-t border-border/60">
              {isUnlocked && (
                <button
                  type="button"
                  onClick={handleManualLock}
                  className="flex-1 flex items-center justify-center gap-1.5 py-2 px-3 rounded-xl border border-amber-500/30 bg-amber-500/10 text-amber-600 dark:text-amber-400 text-xs font-semibold"
                >
                  <Lock className="h-3.5 w-3.5" />
                  <span>{t.nav.lockSecurity}</span>
                </button>
              )}
              <button
                type="button"
                onClick={handleLogout}
                disabled={isLoggingOut}
                className="flex-1 flex items-center justify-center gap-1.5 py-2 px-3 rounded-xl border border-rose-500/35 bg-rose-500/10 text-rose-600 dark:text-rose-400 text-xs font-semibold disabled:opacity-50 disabled:cursor-not-allowed"
              >
                {isLoggingOut ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <LogOut className="h-3.5 w-3.5" />
                )}
                <span>{isLoggingOut ? t.nav.loggingOut : t.nav.logout}</span>
              </button>
            </div>
          </div>
        </div>
      )}

      <nav className="md:hidden fixed bottom-0 left-0 right-0 z-40 bg-card/90 backdrop-blur-lg border-t border-border flex items-center justify-around min-h-16 px-2 pb-[env(safe-area-inset-bottom)]">
        {primaryMobileItems.map((item) => {
          const isActive = pathname.startsWith(item.href);
          const Icon = item.icon;

          return (
            <Link
              key={item.href}
              href={item.href}
              prefetch={true}
              onTouchStart={() => handlePrefetch(item.href)}
              className={cn(
                "flex flex-col items-center justify-center flex-1 py-1 text-[11px] font-medium transition-colors",
                isActive ? "text-primary" : "text-muted-foreground hover:text-foreground"
              )}
            >
              <Icon className="h-5 w-5 mb-0.5" />
              <span>{item.name}</span>
            </Link>
          );
        })}

        <button
          type="button"
          onClick={() => setMoreOpen((prev) => !prev)}
          aria-expanded={moreOpen}
          className={cn(
            "flex flex-col items-center justify-center flex-1 py-1 text-[11px] font-medium transition-colors",
            moreOpen || isMoreRouteActive
              ? "text-primary"
              : "text-muted-foreground hover:text-foreground"
          )}
        >
          <MoreHorizontal className="h-5 w-5 mb-0.5" />
          <span>{t.nav.more}</span>
        </button>
      </nav>
      <AppDownloadDialog open={downloadOpen} onOpenChange={setDownloadOpen} />
    </>
  );
}
