"use client";

import * as React from "react";
import { QueryClientProvider } from "@tanstack/react-query";
import {
  getWorkspaceQueryClient,
  invalidateWorkspaceCache,
} from "@/lib/cache/workspace-cache";
import { WORKSPACE_DATA_CHANGED_EVENT } from "@/components/layout/workspace-events";

export function QueryProvider({ children }: { children: React.ReactNode }) {
  const [queryClient] = React.useState(() => getWorkspaceQueryClient());

  React.useEffect(() => {
    const handleWorkspaceChanged = () => {
      invalidateWorkspaceCache([
        "dashboard",
        "tasks",
        "calendar",
        "boards",
        "notes",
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
