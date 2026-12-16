"use client";

import * as React from "react";
import { WifiOff, AlertTriangle, RefreshCw } from "lucide-react";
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
import { toast } from "sonner";

export function OfflineStatusBanner() {
  const isDemo = isLocalDemoMode();
  const isOnline = useConnectivityStore((s) => s.isOnline);
  const pendingCount = useConnectivityStore((s) => s.pendingCount);
  const failedCount = useConnectivityStore((s) => s.failedCount);
  const refreshCounts = useConnectivityStore((s) => s.refreshCounts);
  const [isSyncing, setIsSyncing] = React.useState(false);

  React.useEffect(() => {
    return subscribeConnectivity();
  }, []);

  // Never show stale remote sync errors in Local Demo Mode
  if (isDemo) {
    if (isOnline) return null;
  } else if (isOnline && failedCount === 0 && pendingCount === 0) {
    return null;
  }

  const handleAction = async () => {
    if (isSyncing || isDemo) return;
    setIsSyncing(true);
    try {
      if (failedCount > 0) {
        const res = await retryFailedSyncItems();
        if (res.failed > 0) {
          toast.warning(`Đã thử lại ${res.retried} mục, nhưng ${res.failed} mục vẫn lỗi.`);
        } else if (res.succeeded > 0) {
          toast.success(`Đã đồng bộ lại thành công ${res.succeeded} thay đổi!`);
        } else if (res.retried > 0) {
          toast.info(`Đã đưa ${res.retried} thay đổi vào hàng đợi đồng bộ.`);
        }
      } else if (isOnline) {
        const res = await flushSyncQueue();
        if (res.failed > 0) {
          toast.warning(`Đồng bộ xong ${res.succeeded} mục, còn ${res.failed} mục chưa thành công.`);
        } else if (res.succeeded > 0) {
          toast.success(`Đã đồng bộ ${res.succeeded} thay đổi ngoại tuyến.`);
        } else {
          toast.info("Không còn thay đổi nào cần đồng bộ thêm.");
        }
      }
      await refreshCounts();
    } finally {
      setIsSyncing(false);
    }
  };

  return (
    <div
      role="status"
      className={
        failedCount > 0 && !isDemo
          ? "px-3 sm:px-4 py-2 border-b border-rose-500/30 bg-rose-500/10 text-rose-700 dark:text-rose-300 flex items-center justify-between gap-2 text-xs shrink-0"
          : "px-3 sm:px-4 py-2 border-b border-amber-500/30 bg-amber-500/10 text-amber-800 dark:text-amber-300 flex items-center justify-between gap-2 text-xs shrink-0"
      }
    >
      <div className="flex items-center gap-2 min-w-0">
        {failedCount > 0 && !isDemo ? (
          <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
        ) : (
          <WifiOff className="h-3.5 w-3.5 shrink-0" />
        )}
        <span className="truncate font-medium">
          {failedCount > 0 && !isDemo
            ? `Có ${failedCount} thay đổi đồng bộ thất bại.`
            : pendingCount > 0 && !isDemo
              ? isOnline
                ? `Đang có ${pendingCount} thay đổi cục bộ chờ đồng bộ lên máy chủ.`
                : `Đang ngoại tuyến • ${pendingCount} thay đổi đang lưu tạm trong máy.`
              : "Đang làm việc ngoại tuyến (Offline Mode)."}
        </span>
      </div>

      {isOnline && !isDemo && (failedCount > 0 || pendingCount > 0) && (
        <Button
          type="button"
          size="sm"
          variant="outline"
          disabled={isSyncing}
          onClick={handleAction}
          className="h-7 px-2.5 text-[11px] gap-1 shrink-0 bg-background/80"
        >
          <RefreshCw className={`h-3 w-3 ${isSyncing ? "animate-spin" : ""}`} />
          <span>{failedCount > 0 ? "Thử lại" : "Đồng bộ ngay"}</span>
        </Button>
      )}
    </div>
  );
}
