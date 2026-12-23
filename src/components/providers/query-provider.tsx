"use client";

import * as React from "react";
import { QueryClientProvider } from "@tanstack/react-query";
import {
  getWorkspaceQueryClient,
  hydrateAllWorkspaceDiskCacheForUser,
  invalidateWorkspaceCache,
} from "@/lib/cache/workspace-cache";
import { WORKSPACE_DATA_CHANGED_EVENT } from "@/components/layout/workspace-events";
import { useAuthStore } from "@/features/auth/store/use-auth-store";
import { isLocalDemoMode } from "@/lib/demo-mode";

export function QueryProvider({ children }: { children: React.ReactNode }) {
  const [queryClient] = React.useState(() => getWorkspaceQueryClient());
  const userId = useAuthStore((s) => s.user?.id);

  React.useEffect(() => {
    if (userId && !isLocalDemoMode()) {
      hydrateAllWorkspaceDiskCacheForUser(userId);
    }
  }, [userId]);

  React.useEffect(() => {
    const handleWorkspaceChanged = () => {
      invalidateWorkspaceCache([
        "dashboard",
        "tasks",
        "calendar",
        "boards",
        "notes",
        "pomodoro",
        "finance",
      ]);
    };
    window.addEventListener(WORKSPACE_DATA_CHANGED_EVENT, handleWorkspaceChanged);
    return () => {
      window.removeEventListener(WORKSPACE_DATA_CHANGED_EVENT, handleWorkspaceChanged);
    };
  }, []);

  return (
    <QueryClientProvider client={queryClient}>
      {children}
    </QueryClientProvider>
  );
}
