"use client";

import { useEffect, useRef, useState } from "react";

interface WakeLockSentinelLike {
  released: boolean;
  release: () => Promise<void>;
  addEventListener?: (type: string, listener: () => void) => void;
}

/**
 * Keeps mobile/tablet screens awake via Screen Wake Lock API while focus timer is running.
 * Automatically re-acquires when returning to foreground and releases when paused or unmounted.
 */
export function useScreenWakeLock(active: boolean) {
  const [isSupported, setIsSupported] = useState(false);
  const [isLocked, setIsLocked] = useState(false);
  const sentinelRef = useRef<WakeLockSentinelLike | null>(null);

  useEffect(() => {
    setIsSupported(
      typeof navigator !== "undefined" &&
        "wakeLock" in navigator &&
        typeof (navigator as unknown as { wakeLock?: { request?: unknown } }).wakeLock
          ?.request === "function"
    );
  }, []);

  useEffect(() => {
    if (!isSupported) return;
    let cancelled = false;

    const releaseCurrent = async () => {
      const s = sentinelRef.current;
      sentinelRef.current = null;
      if (s && !s.released) {
        try {
          await s.release();
        } catch {
          // ignore
        }
      }
      if (!cancelled) setIsLocked(false);
    };

    const requestLock = async () => {
      if (!active || cancelled) return;
      if (typeof document !== "undefined" && document.visibilityState !== "visible") {
        return;
      }
      try {
        const wakeLockApi = (
          navigator as unknown as {
            wakeLock?: { request: (type: "screen") => Promise<WakeLockSentinelLike> };
          }
        ).wakeLock;
        if (!wakeLockApi) return;

        if (sentinelRef.current && !sentinelRef.current.released) {
          setIsLocked(true);
          return;
        }

        const sentinel = await wakeLockApi.request("screen");
        if (cancelled) {
          sentinel.release().catch(() => {});
          return;
        }
        sentinelRef.current = sentinel;
        setIsLocked(true);
        sentinel.addEventListener?.("release", () => {
          if (!cancelled) setIsLocked(false);
        });
      } catch {
        if (!cancelled) setIsLocked(false);
      }
    };

    if (active) {
      requestLock();
    } else {
      releaseCurrent();
    }

    const handleVisibility = () => {
      if (active && document.visibilityState === "visible") {
        requestLock();
      }
    };
    document.addEventListener("visibilitychange", handleVisibility);

    return () => {
      cancelled = true;
      document.removeEventListener("visibilitychange", handleVisibility);
      releaseCurrent();
    };
  }, [active, isSupported]);

  return { isSupported, isLocked };
}
