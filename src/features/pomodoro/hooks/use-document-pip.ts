"use client";

import { useCallback, useEffect, useRef, useState } from "react";

interface DocumentPictureInPictureApi {
  requestWindow: (options?: { width?: number; height?: number }) => Promise<Window>;
  window?: Window | null;
}

/**
 * Manages a lightweight always-on-top Floating Mini-Timer via Document Picture-in-Picture API.
 * Gracefully degrades to unsupported on browsers without Document PiP (e.g., mobile Safari/Firefox).
 */
export function useDocumentPip() {
  const [isSupported, setIsSupported] = useState(false);
  const [pipContainer, setPipContainer] = useState<HTMLElement | null>(null);
  const pipWindowRef = useRef<Window | null>(null);
  const themeObserverRef = useRef<MutationObserver | null>(null);

  useEffect(() => {
    setIsSupported(
      typeof window !== "undefined" &&
        "documentPictureInPicture" in window &&
        typeof (
          window as unknown as {
            documentPictureInPicture?: DocumentPictureInPictureApi;
          }
        ).documentPictureInPicture?.requestWindow === "function"
    );
  }, []);

  const disconnectObserver = useCallback(() => {
    if (themeObserverRef.current) {
      themeObserverRef.current.disconnect();
      themeObserverRef.current = null;
    }
  }, []);

  const closePip = useCallback(() => {
    disconnectObserver();
    const win = pipWindowRef.current;
    pipWindowRef.current = null;
    setPipContainer(null);
    if (win && !win.closed) {
      try {
        win.close();
      } catch {
        // ignore
      }
    }
  }, [disconnectObserver]);

  const openPip = useCallback(async () => {
    if (typeof window === "undefined") return false;
    const pipApi = (
      window as unknown as {
        documentPictureInPicture?: DocumentPictureInPictureApi;
      }
    ).documentPictureInPicture;
    if (!pipApi) return false;

    if (pipWindowRef.current && !pipWindowRef.current.closed) {
      pipWindowRef.current.focus();
      return true;
    }

    try {
      const pipWin = await pipApi.requestWindow({ width: 340, height: 210 });
      pipWindowRef.current = pipWin;

      pipWin.document.documentElement.className = document.documentElement.className;
      pipWin.document.title = "Focus Mini-Timer • Kayden Base";

      const styleNodes = document.querySelectorAll('link[rel="stylesheet"], style');
      styleNodes.forEach((node) => {
        try {
          if (node.tagName === "STYLE" && !node.textContent?.trim()) {
            const styleEl = node as HTMLStyleElement;
            if (styleEl.sheet?.cssRules) {
              const cssText = Array.from(styleEl.sheet.cssRules)
                .map((rule) => rule.cssText)
                .join("\n");
              if (cssText) {
                const copy = pipWin.document.createElement("style");
                copy.textContent = cssText;
                pipWin.document.head.appendChild(copy);
                return;
              }
            }
          }
          pipWin.document.head.appendChild(node.cloneNode(true));
        } catch {
          // skip cross-origin restricted style cloning
        }
      });

      // Live-sync dark/light theme changes while PiP window is open
      disconnectObserver();
      const observer = new MutationObserver(() => {
        if (pipWindowRef.current && !pipWindowRef.current.closed) {
          pipWindowRef.current.document.documentElement.className =
            document.documentElement.className;
        }
      });
      observer.observe(document.documentElement, {
        attributes: true,
        attributeFilter: ["class"],
      });
      themeObserverRef.current = observer;

      pipWin.document.body.className =
        "bg-background text-foreground antialiased m-0 p-3 overflow-hidden";

      const mount = pipWin.document.createElement("div");
      mount.id = "focus-pip-root";
      pipWin.document.body.appendChild(mount);

      const handlePageHide = () => {
        disconnectObserver();
        pipWindowRef.current = null;
        setPipContainer(null);
      };
      pipWin.addEventListener("pagehide", handlePageHide, { once: true });

      setPipContainer(mount);
      return true;
    } catch {
      disconnectObserver();
      pipWindowRef.current = null;
      setPipContainer(null);
      return false;
    }
  }, [disconnectObserver]);

  const togglePip = useCallback(async () => {
    if (pipWindowRef.current && !pipWindowRef.current.closed) {
      closePip();
      return false;
    }
    return openPip();
  }, [closePip, openPip]);

  useEffect(() => {
    return () => {
      closePip();
    };
  }, [closePip]);

  return {
    isSupported,
    isOpen: Boolean(pipContainer),
    pipContainer,
    openPip,
    closePip,
    togglePip,
  };
}
