"use client";

import * as React from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Search, WifiOff, RefreshCw, Plus, Mic } from "lucide-react";
import { ThemeToggle } from "./theme-toggle";
import { NotificationCenter } from "./notification-center";
import { COMMAND_PALETTE_OPEN_EVENT } from "./command-palette";
import { QUICK_CAPTURE_OPEN_EVENT } from "./quick-capture-modal";
import { VOICE_ASSISTANT_OPEN_EVENT } from "./floating-voice-button";
import {
  useConnectivityStore,
  subscribeConnectivity,
} from "@/lib/offline/use-connectivity-store";

const ROUTE_TITLES: Array<{ prefix: string; title: string }> = [
  { prefix: "/dashboard", title: "Dashboard" },
  { prefix: "/boards", title: "Projects & Kanban" },
  { prefix: "/calendar", title: "Lịch trình" },
  { prefix: "/tasks", title: "Nhiệm vụ cá nhân" },
  { prefix: "/pomodoro", title: "Focus Studio" },
  { prefix: "/sheets", title: "Family & Sheet" },
  { prefix: "/finance", title: "Tài chính" },
  { prefix: "/habits-crm", title: "Daily Habits" },
  { prefix: "/habits", title: "Daily Habits" },
  { prefix: "/network", title: "Network & CRM" },
  { prefix: "/notes", title: "Second Brain" },
  { prefix: "/vault", title: "Két sắt" },
  { prefix: "/settings", title: "Cài đặt" },
];

export function MobileHeader() {
  const pathname = usePathname();
  const isOnline = useConnectivityStore((s) => s.isOnline);
  const pendingCount = useConnectivityStore((s) => s.pendingCount);

  React.useEffect(() => {
    return subscribeConnectivity();
  }, []);

  const currentTitle =
    ROUTE_TITLES.find((r) => pathname.startsWith(r.prefix))?.title || "Kayden Base";

  return (
    <header className="md:hidden sticky top-0 z-30 pt-safe border-b border-border bg-card/90 backdrop-blur-lg shrink-0">
      <div className="h-14 px-2.5 flex items-center justify-between gap-1.5">
        <Link href="/dashboard" className="flex items-center gap-2 min-w-0 flex-1">
          <div className="h-7 w-7 rounded-lg bg-primary text-primary-foreground flex items-center justify-center font-bold text-xs shadow-sm shrink-0">
            JK
          </div>
          <span className="font-semibold text-sm tracking-tight truncate text-foreground">
            {currentTitle}
          </span>
        </Link>

        <div className="flex items-center gap-1 shrink-0">
          {(!isOnline || pendingCount > 0) && (
            <span
              role="status"
              aria-label={
                !isOnline
                  ? "Đang ngoại tuyến"
                  : `${pendingCount} thay đổi đang chờ đồng bộ`
              }
              title={
                !isOnline
                  ? "Đang ngoại tuyến"
                  : `${pendingCount} thay đổi đang chờ đồng bộ`
              }
              className="inline-flex items-center gap-1 px-1.5 py-1 rounded-md bg-amber-500/15 text-amber-600 dark:text-amber-400 text-[10px] font-semibold"
            >
              {!isOnline ? (
                <WifiOff className="h-3 w-3 shrink-0" />
              ) : (
                <RefreshCw className="h-3 w-3 animate-spin shrink-0" />
              )}
              {pendingCount > 0 && <span>{pendingCount}</span>}
            </span>
          )}

          <button
            type="button"
            onClick={() => window.dispatchEvent(new CustomEvent(QUICK_CAPTURE_OPEN_EVENT))}
            aria-label="Tạo nhanh nhiệm vụ hoặc lịch hẹn"
            title="Tạo nhanh (Alt+N)"
            className="inline-flex h-8 w-8 items-center justify-center rounded-lg bg-primary text-primary-foreground hover:bg-primary/90 shadow-xs transition-colors"
          >
            <Plus className="h-4 w-4" />
          </button>

          <button
            type="button"
            onClick={() => window.dispatchEvent(new CustomEvent(VOICE_ASSISTANT_OPEN_EVENT))}
            aria-label="Mở trợ lý khẩu lệnh AI"
            title="Khẩu lệnh AI"
            className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-border/60 bg-background/60 text-muted-foreground hover:text-foreground hover:bg-accent/70 transition-colors"
          >
            <Mic className="h-4 w-4" />
          </button>

          <button
            type="button"
            onClick={() => window.dispatchEvent(new CustomEvent(COMMAND_PALETTE_OPEN_EVENT))}
            aria-label="Tìm kiếm nhanh"
            title="Tìm kiếm nhanh (Ctrl+K)"
            className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-border/60 bg-background/60 text-muted-foreground hover:text-foreground hover:bg-accent/70 transition-colors"
          >
            <Search className="h-4 w-4" />
          </button>

          <ThemeToggle variant="icon" />

          <NotificationCenter compact />
        </div>
      </div>
    </header>
  );
}
