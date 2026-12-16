"use client";

import { useEffect } from "react";
import {
  DEMO_USER,
  DEMO_PROFILE,
  readDemoProfile,
  saveDemoProfilePatch,
  useAuthStore,
  subscribeAuthStore,
} from "../store/use-auth-store";

export { DEMO_USER, DEMO_PROFILE, readDemoProfile, saveDemoProfilePatch };

export function useAuthUser() {
  const user = useAuthStore((s) => s.user);
  const profile = useAuthStore((s) => s.profile);
  const loading = useAuthStore((s) => s.loading);
  const refreshProfile = useAuthStore((s) => s.refreshProfile);

  useEffect(() => {
    return subscribeAuthStore();
  }, []);

  return {
    user,
    profile,
    loading,
    refreshProfile,
    isAuthenticated: !!user,
  };
}
