export interface WorkspaceDesktopInfo {
  platform: "windows" | "macos" | "linux";
  version: string;
  runtime: "tauri-v2";
  bakedUrl?: string | null;
}

interface DesktopWindow extends Window {
  __WORKSPACE_DESKTOP__?: WorkspaceDesktopInfo;
  __TAURI_INTERNALS__?: unknown;
}

/**
 * Returns metadata injected by the native Tauri v2 Windows wrapper, or null in a normal browser/PWA.
 */
export function getDesktopRuntimeInfo(): WorkspaceDesktopInfo | null {
  if (typeof window === "undefined") return null;
  const win = window as DesktopWindow;
  if (win.__WORKSPACE_DESKTOP__ && typeof win.__WORKSPACE_DESKTOP__ === "object") {
    return win.__WORKSPACE_DESKTOP__;
  }
  if (win.__TAURI_INTERNALS__) {
    return {
      platform: "windows",
      version: "0.1.0",
      runtime: "tauri-v2",
    };
  }
  return null;
}

export function isDesktopApp(): boolean {
  return getDesktopRuntimeInfo() !== null;
}

export function getDesktopShortcutHint(): string {
  return isDesktopApp() ? "Ctrl+Shift+Space" : "Alt+N";
}
