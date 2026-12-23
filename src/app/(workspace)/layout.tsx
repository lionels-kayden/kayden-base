import { Sidebar } from "@/components/layout/sidebar";
import { MobileHeader } from "@/components/layout/mobile-header";
import { MobileNav } from "@/components/layout/mobile-nav";
import { LazyWorkspaceModals } from "@/components/layout/lazy-workspace-modals";
import { FloatingVoiceButton } from "@/components/layout/floating-voice-button";
import { GlobalPomodoroPill } from "@/components/layout/global-pomodoro-pill";
import { GlobalFocusMediaHost } from "@/components/layout/global-focus-media-host";
import { OfflineStatusBanner } from "@/components/layout/offline-status-banner";

export default function WorkspaceLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <div className="flex h-screen h-dvh overflow-hidden bg-background text-foreground">
      {/* Desktop Sidebar (Windows / Desktop adaptive rail) */}
      <div className="hidden md:flex">
        <Sidebar />
      </div>

      {/* Main Content Area */}
      <div className="flex-1 flex flex-col min-w-0 h-full overflow-hidden pb-[calc(4.25rem+env(safe-area-inset-bottom))] md:pb-0 relative">
        <MobileHeader />
        <OfflineStatusBanner />
        <LazyWorkspaceModals />
        <main className="flex-1 p-3 sm:p-4 md:p-6 pb-24 md:pb-24 overflow-y-auto overflow-x-hidden">{children}</main>
        {/* Global Persistent Pomodoro Mini-Player, Media Host & Voice Assistant FAB */}
        <GlobalFocusMediaHost />
        <GlobalPomodoroPill />
        <FloatingVoiceButton />
      </div>

      {/* Mobile Bottom Navigation */}
      <MobileNav />
    </div>
  );
}
