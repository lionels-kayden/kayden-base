"use client";

import * as React from "react";
import Link from "next/link";
import { WifiOff, RefreshCw, Home, CheckSquare, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  flushSyncQueue,
  retryFailedSyncItems,
} from "@/lib/offline/sync-engine";
import {
  useConnectivityStore,
  subscribeConnectivity,
} from "@/lib/offline/use-connectivity-store";
import { isLocalDemoMode } from "@/lib/demo-mode";

export default function OfflineFallbackPage() {
  const isOnline = useConnectivityStore((s) => s.isOnline);
  const pendingCount = useConnectivityStore((s) => s.pendingCount);
  const failedCount = useConnectivityStore((s) => s.failedCount);
  const [checking, setChecking] = React.useState(false);
  const [mounted, setMounted] = React.useState(false);

  React.useEffect(() => {
    setMounted(true);
    return subscribeConnectivity();
  }, []);

  const handleRetry = async () => {
    setChecking(true);
    try {
      if (navigator.onLine && !isLocalDemoMode()) {
        if (failedCount > 0) await retryFailedSyncItems();
        else if (pendingCount > 0) await flushSyncQueue();
      }
      window.location.reload();
    } catch {
      setChecking(false);
    }
  };

  return (
    <div className="min-h-screen min-h-dvh flex flex-col items-center justify-center bg-background text-foreground p-6">
      <div className="w-full max-w-md rounded-2xl border border-border bg-card p-6 sm:p-8 shadow-xl text-center space-y-5">
        <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-amber-500/15 text-amber-500">
          <WifiOff className="h-7 w-7" />
        </div>

        <div className="space-y-1.5">
          <h1 className="text-xl font-bold tracking-tight">
            {mounted && isOnline ? "Kết nối đã sẵn sàng" : "Bạn đang ngoại tuyến (Offline)"}
          </h1>
          <p className="text-xs sm:text-sm text-muted-foreground leading-relaxed">
            Trang này chưa được lưu đệm để mở ngoại tuyến. Các thay đổi cục bộ của bạn vẫn an toàn trong IndexedDB
            {pendingCount > 0 ? ` (${pendingCount} mục đang chờ đồng bộ)` : ""}
            {failedCount > 0 ? ` (${failedCount} mục cần đồng bộ lại)` : ""}.
          </p>
        </div>

        <div className="flex flex-col sm:flex-row gap-2.5 pt-2">
          <Button onClick={handleRetry} disabled={checking} className="flex-1 gap-2 text-xs">
            {checking ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <RefreshCw className="h-4 w-4" />
            )}
            <span>Thử kết nối lại</span>
          </Button>
          <Button variant="outline" asChild className="flex-1 gap-2 text-xs">
            <Link href="/dashboard">
              <Home className="h-4 w-4" />
              <span>Về Dashboard</span>
            </Link>
          </Button>
        </div>

        <div className="pt-2 border-t border-border/60">
          <Link
            href="/tasks"
            className="inline-flex items-center gap-1.5 text-xs font-medium text-primary hover:underline"
          >
            <CheckSquare className="h-3.5 w-3.5" />
            <span>Mở Nhiệm vụ cá nhân</span>
          </Link>
        </div>
      </div>
    </div>
  );
}
