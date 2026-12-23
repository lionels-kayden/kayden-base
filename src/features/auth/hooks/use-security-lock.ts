"use client";

import { create } from "zustand";
import { isLocalDemoMode } from "@/lib/demo-mode";
import { clearSensitiveWorkspaceCache } from "@/lib/cache/workspace-cache";
import {
  getSecurityStatusAction,
  lockSecuritySessionAction,
  refreshSecurityUnlockCookieAction,
} from "../actions";

interface SecurityLockState {
  isUnlocked: boolean;
  unlockedAt: number | null;
  lastActivityAt: number | null;
  hydrate: (timeoutMinutes?: number) => void;
  unlock: () => boolean;
  lock: () => void;
  touchActivity: () => void;
  checkAutoLock: (timeoutMinutes: number) => boolean;
}

const STORAGE_KEY = "workspace_security_lock_unlocked_at";
const ACTIVITY_KEY = "workspace_security_lock_last_activity_at";

let pendingHydratePromise: Promise<void> | null = null;
let lastHydratedAt = 0;
let lastServerRefreshAt = 0;
const SERVER_REFRESH_INTERVAL_MS = 3 * 60 * 1000;

export const useSecurityLock = create<SecurityLockState>((set, get) => {
  return {
    // Always start false for 100% SSR/Client hydration consistency; hydrate() runs in useEffect
    isUnlocked: false,
    unlockedAt: null,
    lastActivityAt: null,

    hydrate: (timeoutMinutes = 15) => {
      if (typeof window === "undefined") return;

      // In Production mode, server HttpOnly cookie is the source of truth (prevents sessionStorage forgery)
      if (!isLocalDemoMode()) {
        const nowReq = Date.now();
        if (pendingHydratePromise || nowReq - lastHydratedAt < 2000) {
          return;
        }
        pendingHydratePromise = getSecurityStatusAction()
          .then((status) => {
            lastHydratedAt = Date.now();
            if (!status.authenticated || (status.hasPin && !status.serverUnlocked)) {
              sessionStorage.removeItem(STORAGE_KEY);
              sessionStorage.removeItem(ACTIVITY_KEY);
              set({ isUnlocked: false, unlockedAt: null, lastActivityAt: null });
              return;
            }
            if (status.serverUnlocked) {
              const now = Date.now();
              const storedActivity = sessionStorage.getItem(ACTIVITY_KEY);
              const activityTs = storedActivity ? parseInt(storedActivity, 10) : now;
              const effectiveLast = !isNaN(activityTs) ? activityTs : now;
              const effectiveTimeout = status.autoLockTimeoutMinutes || timeoutMinutes || 15;
              const maxMs = Math.max(1, effectiveTimeout) * 60 * 1000;
              if (now - effectiveLast > maxMs) {
                get().lock();
                return;
              }
              set({ isUnlocked: true, unlockedAt: now, lastActivityAt: effectiveLast });
            }
          })
          .catch(() => {})
          .finally(() => {
            pendingHydratePromise = null;
          });
        return;
      }

      try {
        const stored = sessionStorage.getItem(STORAGE_KEY);
        const storedActivity = sessionStorage.getItem(ACTIVITY_KEY);
        if (stored) {
          const timestamp = parseInt(stored, 10);
          const activityTs = storedActivity ? parseInt(storedActivity, 10) : timestamp;
          if (!isNaN(timestamp)) {
            const effectiveLast = !isNaN(activityTs) ? activityTs : timestamp;
            const maxMs = Math.max(1, timeoutMinutes) * 60 * 1000;
            if (Date.now() - effectiveLast > maxMs) {
              sessionStorage.removeItem(STORAGE_KEY);
              sessionStorage.removeItem(ACTIVITY_KEY);
              set({ isUnlocked: false, unlockedAt: null, lastActivityAt: null });
              return;
            }
            if (!get().isUnlocked) {
              set({
                isUnlocked: true,
                unlockedAt: timestamp,
                lastActivityAt: effectiveLast,
              });
            }
          }
        }
      } catch {
        // ignore
      }
    },

    unlock: () => {
      if (get().isUnlocked) {
        return false;
      }
      const now = Date.now();
      lastServerRefreshAt = now;
      if (typeof window !== "undefined") {
        try {
          sessionStorage.setItem(STORAGE_KEY, now.toString());
          sessionStorage.setItem(ACTIVITY_KEY, now.toString());
        } catch {
          // ignore
        }
      }
      set({ isUnlocked: true, unlockedAt: now, lastActivityAt: now });
      return true;
    },

    lock: () => {
      lastHydratedAt = 0;
      lastServerRefreshAt = 0;
      if (typeof window !== "undefined") {
        try {
          sessionStorage.removeItem(STORAGE_KEY);
          sessionStorage.removeItem(ACTIVITY_KEY);
        } catch {
          // ignore
        }
      }
      set({ isUnlocked: false, unlockedAt: null, lastActivityAt: null });
      clearSensitiveWorkspaceCache();
      lockSecuritySessionAction().catch(() => { });
    },

    touchActivity: () => {
      const { isUnlocked, lastActivityAt } = get();
      if (!isUnlocked) return;
      const now = Date.now();
      if (!isLocalDemoMode() && now - lastServerRefreshAt >= SERVER_REFRESH_INTERVAL_MS) {
        lastServerRefreshAt = now;
        refreshSecurityUnlockCookieAction()
          .then((res) => {
            if (!res.refreshed && get().isUnlocked) {
              get().lock();
            }
          })
          .catch(() => {});
      }
      if (lastActivityAt && now - lastActivityAt < 10000) return;
      if (typeof window !== "undefined") {
        try {
          sessionStorage.setItem(ACTIVITY_KEY, now.toString());
        } catch {
          // ignore
        }
      }
      set({ lastActivityAt: now });
    },

    checkAutoLock: (timeoutMinutes: number) => {
      const { isUnlocked, unlockedAt, lastActivityAt, lock } = get();
      if (!isUnlocked || !unlockedAt) return false;

      const referenceTs = lastActivityAt ?? unlockedAt;
      const elapsedMs = Date.now() - referenceTs;
      const maxMs = Math.max(1, timeoutMinutes) * 60 * 1000;

      if (elapsedMs > maxMs) {
        lock();
        return false;
      }

      return true;
    },
  };
});
