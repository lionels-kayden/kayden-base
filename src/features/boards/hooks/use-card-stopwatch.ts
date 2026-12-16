"use client";

import { useState, useEffect, useCallback, useTransition, useRef } from "react";
import { toast } from "sonner";
import { formatCurrency } from "@/lib/currency/exchange-rate";
import { isLocalDemoMode } from "@/lib/demo-mode";
import {
  toggleCardStopwatchAction,
  resetCardStopwatchAction,
  adjustCardTimeAction,
} from "../actions";

interface UseCardStopwatchProps {
  cardId: string;
  initialTotalSeconds: number;
  startedAt: string | null;
  hourlyRate?: number;
  onTimeUpdated?: (
    totalSeconds: number,
    isRunning: boolean,
    startedAt: string | null
  ) => void;
}

export function formatStopwatchTime(totalSeconds: number): string {
  const safeSeconds = Math.max(0, Math.floor(totalSeconds));
  const hours = Math.floor(safeSeconds / 3600);
  const minutes = Math.floor((safeSeconds % 3600) / 60);
  const seconds = safeSeconds % 60;

  const pad = (num: number) => num.toString().padStart(2, "0");

  if (hours > 0) {
    return `${pad(hours)}:${pad(minutes)}:${pad(seconds)}`;
  }
  return `${pad(minutes)}:${pad(seconds)}`;
}

export function useCardStopwatch({
  cardId,
  initialTotalSeconds,
  startedAt,
  hourlyRate = 0,
  onTimeUpdated,
}: UseCardStopwatchProps) {
  const [isPending, startTransition] = useTransition();
  const inFlightRef = useRef(false);
  const [runningStartedAt, setRunningStartedAt] = useState<string | null>(startedAt);
  const [baseTotalSeconds, setBaseTotalSeconds] = useState<number>(initialTotalSeconds);
  const [displaySeconds, setDisplaySeconds] = useState<number>(initialTotalSeconds);

  // Sync when props change from parent/server
  useEffect(() => {
    setRunningStartedAt(startedAt);
    setBaseTotalSeconds(initialTotalSeconds);
  }, [startedAt, initialTotalSeconds]);

  // Live timer interval
  useEffect(() => {
    if (!runningStartedAt) {
      setDisplaySeconds(baseTotalSeconds);
      return;
    }

    const calculateCurrent = () => {
      const startMs = new Date(runningStartedAt).getTime();
      if (isNaN(startMs)) return baseTotalSeconds;
      const elapsed = Math.max(0, Math.floor((Date.now() - startMs) / 1000));
      return baseTotalSeconds + elapsed;
    };

    setDisplaySeconds(calculateCurrent());

    const interval = setInterval(() => {
      setDisplaySeconds(calculateCurrent());
    }, 1000);

    return () => clearInterval(interval);
  }, [runningStartedAt, baseTotalSeconds]);

  const isRunning = !!runningStartedAt;

  const toggle = useCallback(() => {
    if (inFlightRef.current) return;

    if (isLocalDemoMode() || cardId.startsWith("card-")) {
      if (runningStartedAt) {
        const startMs = new Date(runningStartedAt).getTime();
        const elapsed = isNaN(startMs)
          ? 0
          : Math.max(0, Math.floor((Date.now() - startMs) / 1000));
        const newTotal = baseTotalSeconds + elapsed;
        setRunningStartedAt(null);
        setBaseTotalSeconds(newTotal);
        setDisplaySeconds(newTotal);
        onTimeUpdated?.(newTotal, false, null);
      } else {
        const nowIso = new Date().toISOString();
        setRunningStartedAt(nowIso);
        onTimeUpdated?.(baseTotalSeconds, true, nowIso);
      }
      return;
    }

    inFlightRef.current = true;
    startTransition(async () => {
      try {
        const res = await toggleCardStopwatchAction(cardId);
        if (res.success) {
          if (res.isRunning) {
            const serverStartedIso = res.startedAt || new Date().toISOString();
            setRunningStartedAt(serverStartedIso);
            onTimeUpdated?.(baseTotalSeconds, true, serverStartedIso);
          } else {
            setRunningStartedAt(null);
            const newTotal = res.totalSeconds ?? displaySeconds;
            setBaseTotalSeconds(newTotal);
            setDisplaySeconds(newTotal);
            onTimeUpdated?.(newTotal, false, null);
          }
        } else {
          toast.error(res.error || "Không thể bật/tắt bấm giờ.");
        }
      } catch {
        toast.error("Lỗi kết nối khi cập nhật bấm giờ.");
      } finally {
        inFlightRef.current = false;
      }
    });
  }, [cardId, runningStartedAt, baseTotalSeconds, displaySeconds, onTimeUpdated]);

  const reset = useCallback(() => {
    if (inFlightRef.current) return;

    if (isLocalDemoMode() || cardId.startsWith("card-")) {
      setRunningStartedAt(null);
      setBaseTotalSeconds(0);
      setDisplaySeconds(0);
      onTimeUpdated?.(0, false, null);
      return;
    }

    inFlightRef.current = true;
    startTransition(async () => {
      try {
        const res = await resetCardStopwatchAction(cardId);
        if (res.success) {
          setRunningStartedAt(null);
          setBaseTotalSeconds(0);
          setDisplaySeconds(0);
          onTimeUpdated?.(0, false, null);
        } else {
          toast.error(res.error || "Không thể đặt lại thời gian bấm giờ.");
        }
      } catch {
        toast.error("Lỗi kết nối khi đặt lại bấm giờ.");
      } finally {
        inFlightRef.current = false;
      }
    });
  }, [cardId, onTimeUpdated]);

  const adjust = useCallback(
    (secondsDelta: number) => {
      if (inFlightRef.current) return;

      if (isLocalDemoMode() || cardId.startsWith("card-")) {
        const newTotal = Math.max(0, baseTotalSeconds + secondsDelta);
        setBaseTotalSeconds(newTotal);
        if (runningStartedAt) {
          const startMs = new Date(runningStartedAt).getTime();
          const elapsed = isNaN(startMs) ? 0 : Math.max(0, Math.floor((Date.now() - startMs) / 1000));
          setDisplaySeconds(newTotal + elapsed);
        } else {
          setDisplaySeconds(newTotal);
        }
        onTimeUpdated?.(newTotal, !!runningStartedAt, runningStartedAt);
        return;
      }

      inFlightRef.current = true;
      startTransition(async () => {
        try {
          const res = await adjustCardTimeAction(cardId, secondsDelta);
          if (res.success && res.newTotalSeconds !== undefined) {
            setBaseTotalSeconds(res.newTotalSeconds);
            if (runningStartedAt) {
              const startMs = new Date(runningStartedAt).getTime();
              const elapsed = isNaN(startMs)
                ? 0
                : Math.max(0, Math.floor((Date.now() - startMs) / 1000));
              setDisplaySeconds(res.newTotalSeconds + elapsed);
            } else {
              setDisplaySeconds(res.newTotalSeconds);
            }
            onTimeUpdated?.(res.newTotalSeconds, !!runningStartedAt, runningStartedAt);
          } else {
            toast.error(res.error || "Không thể điều chỉnh thời gian bấm giờ.");
          }
        } catch {
          toast.error("Lỗi kết nối khi điều chỉnh bấm giờ.");
        } finally {
          inFlightRef.current = false;
        }
      });
    },
    [cardId, baseTotalSeconds, runningStartedAt, onTimeUpdated]
  );

  const costVnd = Math.round((displaySeconds / 3600) * hourlyRate);
  const formattedCost = formatCurrency(costVnd, "VND");
  const formattedTime = formatStopwatchTime(displaySeconds);

  return {
    isRunning,
    totalSeconds: displaySeconds,
    formattedTime,
    costVnd,
    formattedCost,
    isPending,
    toggle,
    reset,
    adjust,
  };
}
