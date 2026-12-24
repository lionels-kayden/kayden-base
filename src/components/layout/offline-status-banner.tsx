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
import {
  startLocalFirstSyncEngine,
  subscribeLocalFirstSyncStatus,
  runLocalFirstSyncCycle,
  type LocalFirstSyncSnapshot,
} from "@/lib/rust-api/local-first-sync";
import { isLocalDemoMode } from "@/lib/demo-mode";
import { useI18n } from "@/lib/i18n/locale-store";
import { toast } from "sonner";

export function OfflineStatusBanner() {
  const isDemo = isLocalDemoMode();
  const { t } = useI18n();
  const isOnline = useConnectivityStore((s) => s.isOnline);
  const pendingCount = useConnectivityStore((s) => s.pendingCount);
  const failedCount = useConnectivityStore((s) => s.failedCount);
  const refreshCounts = useConnectivityStore((s) => s.refreshCounts);
  const [isSyncing, setIsSyncing] = React.useState(false);
  const [sqliteSync, setSqliteSync] = React.useState<LocalFirstSyncSnapshot>({
    enabled: false,
    syncing: false,
    pendingOutbox: 0,
    conflictCount: 0,
    lastServerSeq: 0,
    lastSyncedAt: null,
    lastError: null,
  });

  React.useEffect(() => {
    const unsubConnectivity = subscribeConnectivity();
    const unsubSqlite = subscribeLocalFirstSyncStatus(setSqliteSync);
    const stopEngine = startLocalFirstSyncEngine();
    return () => {
      unsubConnectivity();
      unsubSqlite();
      stopEngine();
    };
  }, []);

  const totalPending = pendingCount + (sqliteSync.enabled ? sqliteSync.pendingOutbox : 0);
  const totalConflicts = sqliteSync.enabled ? sqliteSync.conflictCount : 0;

  // Never show stale remote sync errors in Local Demo Mode
  if (isDemo) {
    if (isOnline) return null;
  } else if (isOnline && failedCount === 0 && totalPending === 0 && totalConflicts === 0) {
    return null;
  }

  const handleAction = async () => {
    if (isSyncing || isDemo) return;
    setIsSyncing(true);
    try {
      const sqlitePromise = sqliteSync.enabled
        ? runLocalFirstSyncCycle()
        : Promise.resolve(null);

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
        const [queueRes, sqliteRes] = await Promise.all([
          pendingCount > 0 ? flushSyncQueue() : Promise.resolve({ succeeded: 0, failed: 0 }),
          sqlitePromise,
        ]);
        if (queueRes.failed > 0 || sqliteRes?.error) {
          toast.warning(
            sqliteRes?.error ||
              `Đồng bộ xong ${queueRes.succeeded} mục, còn ${queueRes.failed} mục chưa thành công.`
          );
        } else if (queueRes.succeeded > 0 || (sqliteRes && (sqliteRes.pushed > 0 || sqliteRes.pulled > 0))) {
          const sqliteNote =
            sqliteRes && (sqliteRes.pushed > 0 || sqliteRes.pulled > 0)
              ? ` • SQLite: ↑${sqliteRes.pushed} ↓${sqliteRes.pulled}`
              : "";
          toast.success(
            `Đã đồng bộ ${queueRes.succeeded} thay đổi ngoại tuyến${sqliteNote}.`
          );
        } else {
          toast.info("Không còn thay đổi nào cần đồng bộ thêm.");
        }
      }
      await refreshCounts();
    } finally {
      setIsSyncing(false);
    }
  };

  const hasErrorOrConflict = !isDemo && (failedCount > 0 || totalConflicts > 0);

  return (
    <div
      role="status"
      className={
        hasErrorOrConflict
          ? "px-3 sm:px-4 py-2 border-b border-rose-500/30 bg-rose-500/10 text-rose-700 dark:text-rose-300 flex items-center justify-between gap-2 text-xs shrink-0"
          : "px-3 sm:px-4 py-2 border-b border-amber-500/30 bg-amber-500/10 text-amber-800 dark:text-amber-300 flex items-center justify-between gap-2 text-xs shrink-0"
      }
    >
      <div className="flex items-center gap-2 min-w-0">
        {hasErrorOrConflict ? (
          <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
        ) : (
          <WifiOff className="h-3.5 w-3.5 shrink-0" />
        )}
        <span className="truncate font-medium">
          {failedCount > 0 && !isDemo
            ? `${failedCount} ${t.offlineBanner.failedChanges}`
            : totalConflicts > 0 && !isDemo
              ? `${totalConflicts} ${t.offlineBanner.conflictDetected}`
              : totalPending > 0 && !isDemo
                ? isOnline
                  ? `${totalPending} ${t.offlineBanner.pendingOnline}`
                  : `${totalPending} ${t.offlineBanner.pendingOffline}`
                : t.offlineBanner.offlineMode}
        </span>
      </div>

      {isOnline && !isDemo && (failedCount > 0 || totalPending > 0) && (
        <Button
          type="button"
          size="sm"
          variant="outline"
          disabled={isSyncing || sqliteSync.syncing}
          onClick={handleAction}
          className="h-7 px-2.5 text-[11px] gap-1 shrink-0 bg-background/80"
        >
          <RefreshCw className={`h-3 w-3 ${isSyncing || sqliteSync.syncing ? "animate-spin" : ""}`} />
          <span>{failedCount > 0 ? t.offlineBanner.retry : t.offlineBanner.syncNow}</span>
        </Button>
      )}
    </div>
  );
}
