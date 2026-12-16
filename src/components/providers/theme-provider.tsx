"use client";

import * as React from "react";
import { ThemeProvider as NextThemesProvider } from "next-themes";

export function ThemeProvider({
  children,
  ...props
}: React.ComponentProps<typeof NextThemesProvider>) {
  // Prevent stale PWA Service Worker / Workbox JS chunk caches from breaking localhost dev
  React.useEffect(() => {
    if (process.env.NODE_ENV !== "development" || typeof window === "undefined") {
      return;
    }

    if ("serviceWorker" in navigator) {
      navigator.serviceWorker
        .getRegistrations()
        .then((registrations) => {
          for (const reg of registrations) {
            reg.unregister().catch(() => {});
          }
        })
        .catch(() => {});
    }

    if ("caches" in window) {
      window.caches
        .keys()
        .then((keys) => {
          for (const key of keys) {
            if (
              key.startsWith("workbox-") ||
              key.startsWith("next-") ||
              key.startsWith("static-")
            ) {
              window.caches.delete(key).catch(() => {});
            }
          }
        })
        .catch(() => {});
    }
  }, []);

  return (
    <NextThemesProvider
      attribute="class"
      defaultTheme="system"
      enableSystem
      disableTransitionOnChange
      {...props}
    >
      {children}
    </NextThemesProvider>
  );
}
