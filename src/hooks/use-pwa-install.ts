"use client";

import * as React from "react";
import { isDesktopApp } from "@/lib/desktop/tauri-bridge";

interface BeforeInstallPromptEvent extends Event {
  readonly platforms: string[];
  readonly userChoice: Promise<{
    outcome: "accepted" | "dismissed";
    platform: string;
  }>;
  prompt(): Promise<void>;
}

interface PwaSnapshot {
  canInstall: boolean;
  isInstalled: boolean;
  isIOS: boolean;
  isDesktopApp: boolean;
}

let sharedDeferredPrompt: BeforeInstallPromptEvent | null = null;
let sharedIsInstalled = false;
let sharedIsIOS = false;
let sharedIsDesktopApp = false;
let listenersAttached = false;
const subscribers = new Set<() => void>();

function notifySubscribers() {
  subscribers.forEach((cb) => cb());
}

function initPwaListeners() {
  if (typeof window === "undefined") return;

  if (isDesktopApp()) {
    sharedIsDesktopApp = true;
    sharedIsInstalled = true;
    sharedDeferredPrompt = null;
  }

  if (listenersAttached) return;
  listenersAttached = true;

  if (sharedIsDesktopApp) {
    return;
  }

  const standaloneMatch =
    window.matchMedia?.("(display-mode: standalone)").matches ||
    window.matchMedia?.("(display-mode: window-controls-overlay)").matches;
  const navStandalone = (window.navigator as { standalone?: boolean }).standalone === true;
  if (standaloneMatch || navStandalone) {
    sharedIsInstalled = true;
  }

  const ua = window.navigator.userAgent || "";
  sharedIsIOS = /iPad|iPhone|iPod/i.test(ua) && !(window as { MSStream?: unknown }).MSStream;

  window.addEventListener("beforeinstallprompt", (e: Event) => {
    if (isDesktopApp()) return;
    e.preventDefault();
    sharedDeferredPrompt = e as BeforeInstallPromptEvent;
    notifySubscribers();
  });

  window.addEventListener("appinstalled", () => {
    sharedIsInstalled = true;
    sharedDeferredPrompt = null;
    notifySubscribers();
  });
}

function getSnapshot(): PwaSnapshot {
  const desktop = sharedIsDesktopApp || isDesktopApp();
  return {
    canInstall: !desktop && Boolean(sharedDeferredPrompt) && !sharedIsInstalled,
    isInstalled: desktop || sharedIsInstalled,
    isIOS: !desktop && sharedIsIOS,
    isDesktopApp: desktop,
  };
}

export function usePwaInstall() {
  const [state, setState] = React.useState<PwaSnapshot>({
    canInstall: false,
    isInstalled: false,
    isIOS: false,
    isDesktopApp: false,
  });

  React.useEffect(() => {
    initPwaListeners();
    setState(getSnapshot());
    const onChange = () => setState(getSnapshot());
    subscribers.add(onChange);
    return () => {
      subscribers.delete(onChange);
    };
  }, []);

  const promptInstall = React.useCallback(async (): Promise<boolean> => {
    const promptEvent = sharedDeferredPrompt;
    if (sharedIsDesktopApp || isDesktopApp() || !promptEvent) return false;
    try {
      await promptEvent.prompt();
      const choice = await promptEvent.userChoice;
      if (choice.outcome === "accepted") {
        sharedIsInstalled = true;
        return true;
      }
      return false;
    } catch {
      return false;
    } finally {
      // BeforeInstallPromptEvent can only be prompted once in Chromium
      sharedDeferredPrompt = null;
      notifySubscribers();
    }
  }, []);

  return {
    canInstall: state.canInstall,
    isInstalled: state.isInstalled,
    isIOS: state.isIOS,
    isDesktopApp: state.isDesktopApp,
    promptInstall,
  };
}
