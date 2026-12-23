"use client";

import { create } from "zustand";
import { User } from "@supabase/supabase-js";
import { createClient } from "@/lib/supabase/client";
import { Profile } from "@/types/database.types";
import { isLocalDemoMode } from "@/lib/demo-mode";
import { clearAllLocalUserCache } from "@/lib/offline/local-persistence";
import { clearAllWorkspaceCache } from "@/lib/cache/workspace-cache";
import { getSecurityStatusAction } from "../actions";

const DEMO_PROFILE_STORAGE_KEY = "workspace_demo_profile";
const DEMO_PROFILE_EVENT = "workspace-demo-profile-updated";
export const AUTH_USER_CHANGED_EVENT = "workspace:auth-user-changed";
const TOKEN_REFRESH_PROFILE_TTL_MS = 5 * 60_000;
const PROFILE_STALE_TTL_MS = 60_000;

export const DEMO_USER: User = {
  id: "demo-user-id",
  app_metadata: { provider: "email" },
  user_metadata: { full_name: "Người dùng" },
  aud: "authenticated",
  created_at: "2026-01-01T00:00:00.000Z",
  email: "user@workspace.local",
  phone: "",
  role: "authenticated",
  updated_at: "2026-01-01T00:00:00.000Z",
};

export const DEMO_PROFILE: Profile = {
  id: "demo-user-id",
  email: "user@workspace.local",
  full_name: "Người dùng",
  avatar_url: null,
  default_currency: "VND",
  locale: "vi-VN",
  timezone: "Asia/Ho_Chi_Minh",
  security_pin_hash: "123456",
  biometric_enabled: false,
  webauthn_credential_id: null,
  webauthn_public_key: null,
  lock_finance_module: true,
  lock_vault_module: true,
  auto_lock_timeout_minutes: 15,
  morning_briefing_enabled: true,
  morning_briefing_time: "07:00",
  notification_channels: ["in_app", "telegram", "push"],
  telegram_chat_id: null,
  push_subscription: null,
  created_at: "2026-01-01T00:00:00.000Z",
  updated_at: "2026-01-01T00:00:00.000Z",
};

export function readDemoProfile(): Profile {
  if (typeof window === "undefined") return DEMO_PROFILE;
  try {
    const raw = localStorage.getItem(DEMO_PROFILE_STORAGE_KEY);
    if (raw) {
      return { ...DEMO_PROFILE, ...JSON.parse(raw) };
    }
  } catch {
    // ignore
  }
  return DEMO_PROFILE;
}

export function saveDemoProfilePatch(patch: Partial<Profile>): Profile {
  const next: Profile = {
    ...readDemoProfile(),
    ...patch,
    updated_at: new Date().toISOString(),
  };
  if (typeof window !== "undefined") {
    try {
      localStorage.setItem(DEMO_PROFILE_STORAGE_KEY, JSON.stringify(next));
      window.dispatchEvent(new CustomEvent(DEMO_PROFILE_EVENT));
    } catch {
      // ignore
    }
  }
  return next;
}

interface AuthStoreState {
  user: User | null;
  profile: Profile | null;
  loading: boolean;
  initialized: boolean;
  lastProfileUserId: string | null;
  lastProfileFetchAt: number;
  fetchProfile: (userId: string, options?: { force?: boolean }) => Promise<void>;
  refreshProfile: () => Promise<void>;
  ensureInitialized: () => Promise<void>;
  resetAuth: () => void;
}

let activeSubscribers = 0;
let authEpoch = 0;
let teardownListener: (() => void) | null = null;
let initInFlight: Promise<void> | null = null;
let profileInFlight: { userId: string; promise: Promise<void> } | null = null;
let profileFetchSeq = 0;
let pendingProfileTimer: number | null = null;
let sharedSupabase: ReturnType<typeof createClient> | null = null;

function dispatchAuthUserChanged(userId: string | null): void {
  if (typeof window === "undefined") return;
  try {
    window.dispatchEvent(
      new CustomEvent(AUTH_USER_CHANGED_EVENT, { detail: { userId } })
    );
  } catch {
    // ignore
  }
}

function getSharedSupabaseClient() {
  if (isLocalDemoMode()) return null;
  if (!sharedSupabase) {
    sharedSupabase = createClient();
  }
  return sharedSupabase;
}

const initialIsDemo = isLocalDemoMode();

export const useAuthStore = create<AuthStoreState>((set, get) => ({
  user: initialIsDemo ? DEMO_USER : null,
  profile: initialIsDemo ? DEMO_PROFILE : null,
  loading: !initialIsDemo,
  initialized: false,
  lastProfileUserId: null,
  lastProfileFetchAt: 0,

  fetchProfile: async (userId: string, options?: { force?: boolean }) => {
    const isDemo = isLocalDemoMode();
    if (isDemo || userId === "demo-user-id") {
      set({
        profile: readDemoProfile(),
        lastProfileUserId: "demo-user-id",
        lastProfileFetchAt: Date.now(),
      });
      return;
    }

    const force = Boolean(options?.force);
    const state = get();
    if (
      !force &&
      state.lastProfileUserId === userId &&
      state.profile &&
      Date.now() - state.lastProfileFetchAt < PROFILE_STALE_TTL_MS
    ) {
      return;
    }

    if (!force && profileInFlight && profileInFlight.userId === userId) {
      return profileInFlight.promise;
    }

    const supabase = getSharedSupabaseClient();
    if (!supabase) return;

    const seq = ++profileFetchSeq;
    let runFetch!: Promise<void>;
    runFetch = (async () => {
      try {
        // Explicit safe display/preference column selection ONLY — never query security hashes or WebAuthn keys directly
        const [profileRes, secStatus] = await Promise.all([
          supabase
            .from("profiles")
            .select(
              "id, email, full_name, avatar_url, default_currency, locale, timezone, morning_briefing_enabled, morning_briefing_time, notification_channels, created_at, updated_at"
            )
            .eq("id", userId)
            .single(),
          getSecurityStatusAction().catch(() => null),
        ]);

        if (seq !== profileFetchSeq) return;

        if (!profileRes.error && profileRes.data) {
          const safeRow = profileRes.data as Record<string, any>;
          const composed: Profile = {
            id: safeRow.id,
            email: safeRow.email,
            full_name: safeRow.full_name,
            avatar_url: safeRow.avatar_url,
            default_currency: safeRow.default_currency,
            locale: safeRow.locale,
            timezone: safeRow.timezone,
            morning_briefing_enabled: safeRow.morning_briefing_enabled,
            morning_briefing_time: safeRow.morning_briefing_time,
            notification_channels: safeRow.notification_channels,
            created_at: safeRow.created_at,
            updated_at: safeRow.updated_at,
            // Non-secret booleans sourced exclusively from server action
            security_pin_hash: secStatus?.hasPin ? "SET" : null,
            biometric_enabled: Boolean(secStatus?.biometricEnabled),
            webauthn_credential_id: null,
            webauthn_public_key: null,
            lock_finance_module: secStatus?.lockFinanceModule ?? true,
            lock_vault_module: secStatus?.lockVaultModule ?? true,
            auto_lock_timeout_minutes: secStatus?.autoLockTimeoutMinutes ?? 15,
            telegram_chat_id: secStatus?.telegramChatIdMasked ?? null,
            push_subscription: null,
          };
          set({
            profile: composed,
            lastProfileUserId: userId,
            lastProfileFetchAt: Date.now(),
          });
        } else {
          set({
            profile: null,
            lastProfileUserId: userId,
            lastProfileFetchAt: Date.now(),
          });
        }
      } catch (err) {
        if (seq !== profileFetchSeq) return;
        console.warn("[useAuthStore] Error fetching profile:", err);
        set({ profile: null });
      } finally {
        if (profileInFlight?.promise === runFetch) {
          profileInFlight = null;
        }
      }
    })();

    profileInFlight = { userId, promise: runFetch };
    return runFetch;
  },

  refreshProfile: async () => {
    const isDemo = isLocalDemoMode();
    const currentUser = get().user;
    if (isDemo || currentUser?.id === "demo-user-id") {
      set({ profile: readDemoProfile() });
      return;
    }
    if (!currentUser) {
      set({ profile: null, lastProfileUserId: null, lastProfileFetchAt: 0 });
      return;
    }
    await get().fetchProfile(currentUser.id, { force: true });
  },

  ensureInitialized: async () => {
    if (typeof window === "undefined") return;
    if (get().initialized) return;
    if (initInFlight) return initInFlight;

    const isDemo = isLocalDemoMode();
    if (isDemo) {
      set({
        user: DEMO_USER,
        profile: readDemoProfile(),
        loading: false,
        initialized: true,
        lastProfileUserId: "demo-user-id",
        lastProfileFetchAt: Date.now(),
      });
      if (!teardownListener) {
        const handleDemoUpdate = () => set({ profile: readDemoProfile() });
        window.addEventListener(DEMO_PROFILE_EVENT, handleDemoUpdate);
        teardownListener = () => {
          window.removeEventListener(DEMO_PROFILE_EVENT, handleDemoUpdate);
        };
      }
      return;
    }

    const supabase = getSharedSupabaseClient();
    if (!supabase) {
      set({ loading: false, initialized: true });
      return;
    }

    const epoch = authEpoch;
    initInFlight = (async () => {
      try {
        const {
          data: { user: currentUser },
        } = await supabase.auth.getUser();

        if (epoch !== authEpoch || activeSubscribers === 0) {
          return;
        }

        if (currentUser) {
          set({ user: currentUser });
          dispatchAuthUserChanged(currentUser.id);
          await get().fetchProfile(currentUser.id);
        } else {
          set({
            user: null,
            profile: null,
            lastProfileUserId: null,
            lastProfileFetchAt: 0,
          });
          dispatchAuthUserChanged(null);
        }
      } catch (err) {
        if (epoch !== authEpoch || activeSubscribers === 0) return;
        console.warn("[useAuthStore] Init error:", err);
      } finally {
        if (epoch === authEpoch && activeSubscribers > 0) {
          set({ loading: false, initialized: true });
        }
        initInFlight = null;
      }

      if (epoch !== authEpoch || activeSubscribers === 0) {
        return;
      }

      if (!teardownListener) {
        const {
          data: { subscription },
        } = supabase.auth.onAuthStateChange((event, session) => {
          const prevUserId = get().user?.id ?? null;
          const authUser = session?.user ?? null;
          if (event === "SIGNED_OUT" || !authUser) {
            profileFetchSeq++;
            profileInFlight = null;
            if (pendingProfileTimer !== null) {
              window.clearTimeout(pendingProfileTimer);
              pendingProfileTimer = null;
            }
            if (prevUserId && !isLocalDemoMode()) {
              clearAllLocalUserCache().catch(() => {});
            }
            if (typeof window !== "undefined") {
              import("@/features/pomodoro/store/use-pomodoro-store")
                .then((m) => m.usePomodoroStore.getState().clearSession())
                .catch(() => {});
              import("@/features/pomodoro/store/use-ambient-audio-store")
                .then((m) => m.useAmbientAudioStore.getState().teardown())
                .catch(() => {});
            }
            dispatchAuthUserChanged(null);
            set({
              user: null,
              profile: null,
              loading: false,
              lastProfileUserId: null,
              lastProfileFetchAt: 0,
            });
            return;
          }

          if (prevUserId && prevUserId !== authUser.id && !isLocalDemoMode()) {
            clearAllLocalUserCache().catch(() => {});
            if (typeof window !== "undefined") {
              import("@/features/pomodoro/store/use-pomodoro-store")
                .then((m) => m.usePomodoroStore.getState().clearSession())
                .catch(() => {});
              import("@/features/pomodoro/store/use-ambient-audio-store")
                .then((m) => m.useAmbientAudioStore.getState().teardown())
                .catch(() => {});
            }
          }
          if (prevUserId !== authUser.id) {
            dispatchAuthUserChanged(authUser.id);
          }

          set({ user: authUser, loading: false });

          if (event === "TOKEN_REFRESHED") {
            const s = get();
            if (
              s.lastProfileUserId === authUser.id &&
              s.profile &&
              Date.now() - s.lastProfileFetchAt < TOKEN_REFRESH_PROFILE_TTL_MS
            ) {
              return;
            }
          }

          const forceRefresh = event === "USER_UPDATED" || event === "SIGNED_IN";
          if (pendingProfileTimer !== null) {
            window.clearTimeout(pendingProfileTimer);
          }
          pendingProfileTimer = window.setTimeout(() => {
            pendingProfileTimer = null;
            get()
              .fetchProfile(authUser.id, { force: forceRefresh })
              .catch(() => {});
          }, 0);
        });

        teardownListener = () => {
          if (pendingProfileTimer !== null) {
            window.clearTimeout(pendingProfileTimer);
            pendingProfileTimer = null;
          }
          subscription.unsubscribe();
        };
      }
    })();

    return initInFlight;
  },

  resetAuth: () => {
    authEpoch++;
    profileFetchSeq++;
    profileInFlight = null;
    initInFlight = null;
    if (typeof window !== "undefined" && pendingProfileTimer !== null) {
      window.clearTimeout(pendingProfileTimer);
      pendingProfileTimer = null;
    }
    if (isLocalDemoMode()) {
      set({
        user: DEMO_USER,
        profile: readDemoProfile(),
        loading: false,
      });
      return;
    }
    dispatchAuthUserChanged(null);
    clearAllWorkspaceCache();
    set({
      user: null,
      profile: null,
      loading: false,
      initialized: false,
      lastProfileUserId: null,
      lastProfileFetchAt: 0,
    });
  },
}));

export function subscribeAuthStore(): () => void {
  activeSubscribers++;
  useAuthStore.getState().ensureInitialized().catch(() => {});
  return () => {
    activeSubscribers = Math.max(0, activeSubscribers - 1);
    if (activeSubscribers === 0) {
      authEpoch++;
      if (teardownListener) {
        teardownListener();
        teardownListener = null;
      }
      useAuthStore.setState({ initialized: false });
    }
  };
}
