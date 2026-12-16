"use client";

import { create } from "zustand";
import {
  getFailedSyncCount,
  getPendingSyncCount,
  initSyncEngine,
  SYNC_QUEUE_CHANGED_EVENT,
} from "./sync-engine";
import { isLocalDemoMode } from "@/lib/demo-mode";

const CONNECTIVITY_POLL_INTERVAL_MS = 20_000;

interface ConnectivityStoreState {
  isOnline: boolean;
  pendingCount: number;
  failedCount: number;
  refreshCounts: () => Promise<void>;
}

let activeSubscribers = 0;
let teardownConnectivity: (() => void) | null = null;
let refreshInFlight: Promise<void> | null = null;

export const useConnectivityStore = create<ConnectivityStoreState>((set) => ({
  isOnline: true,
  pendingCount: 0,
  failedCount: 0,

  refreshCounts: async () => {
    if (typeof window === "undefined") return;
    set({ isOnline: navigator.onLine });
    if (isLocalDemoMode()) {
      set({ pendingCount: 0, failedCount: 0 });
      return;
    }
    if (refreshInFlight) return refreshInFlight;

    refreshInFlight = (async () => {
      try {
        const [pending, failed] = await Promise.all([
          getPendingSyncCount(),
          getFailedSyncCount(),
        ]);
        set({ pendingCount: pending, failedCount: failed });
      } catch {
        // IndexedDB may be unavailable in restricted/private contexts
      } finally {
        refreshInFlight = null;
      }
    })();

    return refreshInFlight;
  },
}));

export function subscribeConnectivity(): () => void {
  if (typeof window === "undefined") return () => {};

  activeSubscribers++;
  if (activeSubscribers === 1 && !teardownConnectivity) {
    const cleanupSync = initSyncEngine();
    const { refreshCounts } = useConnectivityStore.getState();

    const handleOnline = () => {
      useConnectivityStore.setState({ isOnline: true });
      refreshCounts().catch(() => {});
    };

    const handleOffline = () => {
      useConnectivityStore.setState({ isOnline: false });
      refreshCounts().catch(() => {});
    };

    const handleQueueChanged = () => {
      refreshCounts().catch(() => {});
    };

    const handleVisibility = () => {
      if (document.visibilityState === "visible") {
        refreshCounts().catch(() => {});
      }
    };

    window.addEventListener("online", handleOnline);
    window.addEventListener("offline", handleOffline);
    window.addEventListener(SYNC_QUEUE_CHANGED_EVENT, handleQueueChanged);
    document.addEventListener("visibilitychange", handleVisibility);

    refreshCounts().catch(() => {});

    const intervalId = window.setInterval(() => {
      if (document.visibilityState !== "visible" || isLocalDemoMode()) return;
      refreshCounts().catch(() => {});
    }, CONNECTIVITY_POLL_INTERVAL_MS);

    teardownConnectivity = () => {
      window.removeEventListener("online", handleOnline);
      window.removeEventListener("offline", handleOffline);
      window.removeEventListener(SYNC_QUEUE_CHANGED_EVENT, handleQueueChanged);
      document.removeEventListener("visibilitychange", handleVisibility);
      window.clearInterval(intervalId);
      cleanupSync();
    };
  }

  return () => {
    activeSubscribers = Math.max(0, activeSubscribers - 1);
    if (activeSubscribers === 0 && teardownConnectivity) {
      teardownConnectivity();
      teardownConnectivity = null;
    }
  };
}
