"use client";

import { useTheme } from "next-themes";
import { Toaster as SonnerToaster, toast } from "sonner";

type ToastOptions = Parameters<typeof toast.success>[1];

const DEDUPE_WINDOW_MS = 1500;
const recentToastTimestamps = new Map<string, number>();
let isToastPatched = false;

function installToastDeduplication() {
  if (isToastPatched) return;
  isToastPatched = true;

  const wrapMethod = (
    methodName: "success" | "error" | "info" | "warning",
    originalFn: typeof toast.success
  ) => {
    const wrapped = (message: Parameters<typeof toast.success>[0], data?: ToastOptions) => {
      const msgKey = typeof message === "string" ? message.trim() : "";
      const explicitId = data?.id !== undefined ? String(data.id) : "";
      const dedupeKey = explicitId
        ? `${explicitId}:${methodName}:${msgKey}`
        : msgKey
        ? `${methodName}:${msgKey}`
        : "";

      if (dedupeKey) {
        const now = Date.now();
        // Prune stale entries to avoid unbounded map growth
        if (recentToastTimestamps.size > 100) {
          for (const [k, ts] of recentToastTimestamps.entries()) {
            if (now - ts >= DEDUPE_WINDOW_MS) {
              recentToastTimestamps.delete(k);
            }
          }
        }
        const lastShownAt = recentToastTimestamps.get(dedupeKey);
        if (lastShownAt !== undefined && now - lastShownAt < DEDUPE_WINDOW_MS) {
          return explicitId || dedupeKey;
        }
        recentToastTimestamps.set(dedupeKey, now);
      }

      return originalFn(message, {
        ...data,
        id: data?.id ?? (dedupeKey || undefined),
      });
    };

    try {
      (toast as unknown as Record<string, unknown>)[methodName] = wrapped;
    } catch {
      // Ignore if non-writable in environment
    }
  };

  wrapMethod("success", toast.success.bind(toast));
  wrapMethod("error", toast.error.bind(toast));
  wrapMethod("info", toast.info.bind(toast));
  wrapMethod("warning", toast.warning.bind(toast));
}

// Install immediately on module load
installToastDeduplication();

export function Toaster(props: React.ComponentProps<typeof SonnerToaster>) {
  const { resolvedTheme } = useTheme();
  installToastDeduplication();
  return (
    <SonnerToaster
      theme={resolvedTheme === "dark" ? "dark" : resolvedTheme === "light" ? "light" : "system"}
      richColors
      position="top-right"
      mobileOffset={{ top: 64, right: 12, left: 12 }}
      closeButton
      {...props}
    />
  );
}

export { toast };

