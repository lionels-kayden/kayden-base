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
import { COMMAND_PALETTE_OPEN_EVENT } from "./workspace-events";
import { usePwaInstall } from "@/hooks/use-pwa-install";
import { usePomodoroStore } from "@/features/pomodoro/store/use-pomodoro-store";
import { toast } from "sonner";

const primaryMobileItems = [
  { name: "Dashboard", href: "/dashboard", icon: LayoutDashboard },
  { name: "Projects", href: "/boards", icon: Kanban },
  { name: "Calendar", href: "/calendar", icon: Calendar },
  { name: "Finance", href: "/finance", icon: Wallet },
];

const moreMobileItems = [
  { name: "Nhiệm vụ cá nhân", href: "/tasks", icon: CheckSquare },
  { name: "Focus Studio", href: "/pomodoro", icon: Clock },
  { name: "Family & Sheet", href: "/sheets", icon: FileSpreadsheet },
  { name: "Daily Habits", href: "/habits", icon: Flame },
  { name: "Network & CRM", href: "/network", icon: Users },
  { name: "Second Brain", href: "/notes", icon: Brain },
  { name: "Vault (Bảo mật)", href: "/vault", icon: ShieldCheck },
  { name: "Settings", href: "/settings", icon: Settings },
];

export function MobileNav() {
  const pathname = usePathname();
  const router = useRouter();
  const prefetchedRef = useRef<Set<string>>(new Set());
  const handlePrefetch = (href: string) => {
    if (prefetchedRef.current.has(href)) return;
    prefetchedRef.current.add(href);
    router.prefetch(href);
  };
  const [moreOpen, setMoreOpen] = useState(false);
  const [isLoggingOut, setIsLoggingOut] = useState(false);
  const { isUnlocked, lock } = useSecurityLock();
  const { canInstall, isInstalled, isIOS, promptInstall } = usePwaInstall();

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
    toast.info("Đã khóa các mục bảo mật (Finance & Vault).");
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
      toast.success("Đã đăng xuất khỏi tài khoản.");
      router.push("/login");
      router.refresh();
    } catch {
      toast.error("Đăng xuất thất bại.");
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
              <span className="text-sm font-semibold">Tất cả phân hệ & Bảo mật</span>
              <button
                type="button"
                onClick={() => setMoreOpen(false)}
                className="p-1.5 rounded-md text-muted-foreground hover:text-foreground"
                aria-label="Đóng menu"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-medium text-muted-foreground">Giao diện</span>
              <ThemeToggle variant="segmented" />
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
                <span className="truncate">Tìm kiếm nhanh toàn Workspace...</span>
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

            {(canInstall || (isIOS && !isInstalled)) && (
              <button
                type="button"
                onClick={async () => {
                  if (canInstall) {
                    const ok = await promptInstall();
                    if (ok) {
                      toast.success("Đang cài đặt ứng dụng lên màn hình chính...");
                      setMoreOpen(false);
                    }
                  } else {
                    toast.info('Trên Safari: nhấn biểu tượng Chia sẻ -> "Thêm vào MH chính".');
                  }
                }}
                className="w-full flex items-center justify-center gap-2 py-2 px-3 rounded-xl border border-primary/30 bg-primary/10 text-primary text-xs font-semibold"
              >
                <Download className="h-3.5 w-3.5 shrink-0" />
                <span>Cài ứng dụng lên màn hình chính</span>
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
                  <span>Khóa bảo mật</span>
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
                <span>{isLoggingOut ? "Đang đăng xuất..." : "Đăng xuất"}</span>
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
          <span>Thêm</span>
        </button>
      </nav>
    </>
  );
}
