"use client";

import { QueryClient } from "@tanstack/react-query";

export type WorkspaceCacheSlice =
  | "dashboard"
  | "boards"
  | "tasks"
  | "calendar"
  | "finance"
  | "habits"
  | "network"
  | "notes"
  | "pomodoro"
  | "vault";

const DEFAULT_MAX_AGE_MS = 45_000;
const DISK_CACHE_PREFIX = "kb_swr_v1:";
const UI_STATE_PREFIX = "kb_ui_v1:";
const DISK_CACHE_TTL_MS = 7 * 24 * 60 * 60 * 1000; // 7 days
const MAX_DISK_ENTRY_CHARS = 400_000; // ~400 KB safety cap per slice

const SENSITIVE_SLICES: readonly WorkspaceCacheSlice[] = ["finance", "vault"];
// Strictly exclude sensitive PIN-protected slices ("finance", "vault") from disk persistence.
const PERSISTABLE_SLICES: ReadonlySet<WorkspaceCacheSlice> = new Set([
  "dashboard",
  "boards",
  "tasks",
  "calendar",
  "habits",
  "network",
  "notes",
  "pomodoro",
]);

interface DiskCacheEnvelope<T> {
  savedAt: number;
  data: T;
}

let browserQueryClient: QueryClient | null = null;
const cacheTimestamps = new Map<string, number>();

function makeQueryKey(
  userId: string | null | undefined,
  slice: WorkspaceCacheSlice,
  subKey?: string
): readonly ["ws", string, WorkspaceCacheSlice, string] {
  const scope = userId || "anon";
  return ["ws", scope, slice, subKey ?? "default"] as const;
}

function makeTimestampKey(
  userId: string | null | undefined,
  slice: WorkspaceCacheSlice,
  subKey?: string
): string {
  return `${userId || "anon"}:${slice}:${subKey ?? "default"}`;
}

function makeDiskKey(
  userId: string,
  slice: WorkspaceCacheSlice,
  subKey?: string
): string {
  return `${DISK_CACHE_PREFIX}${userId}:${slice}:${subKey ?? "default"}`;
}

function evictOldestDiskEntries(maxToRemove = 3): void {
  if (typeof window === "undefined") return;
  try {
    const entries: Array<{ key: string; savedAt: number }> = [];
    for (let i = 0; i < window.localStorage.length; i++) {
      const key = window.localStorage.key(i);
      if (!key || !key.startsWith(DISK_CACHE_PREFIX)) continue;
      let savedAt = 0;
      try {
        const raw = window.localStorage.getItem(key);
        if (raw) {
          const parsed = JSON.parse(raw) as Partial<DiskCacheEnvelope<unknown>>;
          if (typeof parsed.savedAt === "number") savedAt = parsed.savedAt;
        }
      } catch {
        savedAt = 0;
      }
      entries.push({ key, savedAt });
    }
    entries.sort((a, b) => a.savedAt - b.savedAt);
    for (let i = 0; i < Math.min(maxToRemove, entries.length); i++) {
      window.localStorage.removeItem(entries[i].key);
    }
  } catch {
    // ignore storage cleanup errors
  }
}

function writeDiskEntry<T>(
  userId: string | null | undefined,
  slice: WorkspaceCacheSlice,
  data: T,
  subKey?: string
): void {
  if (typeof window === "undefined") return;
  if (!userId || !PERSISTABLE_SLICES.has(slice)) return;

  const key = makeDiskKey(userId, slice, subKey);
  let serialized: string;
  try {
    const envelope: DiskCacheEnvelope<T> = { savedAt: Date.now(), data };
    serialized = JSON.stringify(envelope);
  } catch {
    return;
  }

  if (serialized.length > MAX_DISK_ENTRY_CHARS) {
    return;
  }

  try {
    window.localStorage.setItem(key, serialized);
  } catch {
    // On QuotaExceededError, evict oldest snapshots and retry once
    try {
      evictOldestDiskEntries(4);
      window.localStorage.setItem(key, serialized);
    } catch {
      // ignore if storage still full or blocked
    }
  }
}

function clearAllDiskCache(): void {
  if (typeof window === "undefined") return;
  try {
    const keysToDelete: string[] = [];
    for (let i = 0; i < window.localStorage.length; i++) {
      const key = window.localStorage.key(i);
      if (key && (key.startsWith(DISK_CACHE_PREFIX) || key.startsWith(UI_STATE_PREFIX))) {
        keysToDelete.push(key);
      }
    }
    for (const key of keysToDelete) {
      window.localStorage.removeItem(key);
    }
  } catch {
    // ignore storage errors
  }
}

export function getWorkspaceQueryClient(): QueryClient {
  if (typeof window === "undefined") {
    return new QueryClient({
      defaultOptions: {
        queries: {
          staleTime: 60_000,
          gcTime: 30 * 60_000,
          refetchOnWindowFocus: false,
          retry: 1,
        },
      },
    });
  }

  if (!browserQueryClient) {
    browserQueryClient = new QueryClient({
      defaultOptions: {
        queries: {
          staleTime: 60_000,
          gcTime: 30 * 60_000,
          refetchOnWindowFocus: false,
          retry: 1,
        },
      },
    });
  }

  return browserQueryClient;
}

/**
 * Strictly reads from in-memory React Query cache (SSR/hydration safe).
 */
export function getWorkspaceCache<T>(
  userId: string | null | undefined,
  slice: WorkspaceCacheSlice,
  subKey?: string
): T | undefined {
  if (typeof window === "undefined") return undefined;
  const qc = getWorkspaceQueryClient();
  return qc.getQueryData<T>(makeQueryKey(userId, slice, subKey));
}

/**
 * Reads a persisted non-sensitive snapshot from localStorage (call strictly inside useEffect)
 * and warms the in-memory QueryClient.
 */
export function readWorkspaceDiskCache<T>(
  userId: string | null | undefined,
  slice: WorkspaceCacheSlice,
  subKey?: string
): T | undefined {
  if (typeof window === "undefined") return undefined;
  if (!userId || !PERSISTABLE_SLICES.has(slice)) return undefined;

  const key = makeDiskKey(userId, slice, subKey);
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return undefined;
    const parsed = JSON.parse(raw) as DiskCacheEnvelope<T>;
    if (!parsed || typeof parsed.savedAt !== "number") {
      window.localStorage.removeItem(key);
      return undefined;
    }
    if (Date.now() - parsed.savedAt > DISK_CACHE_TTL_MS) {
      window.localStorage.removeItem(key);
      return undefined;
    }
    const qc = getWorkspaceQueryClient();
    qc.setQueryData<T>(makeQueryKey(userId, slice, subKey), parsed.data);
    return parsed.data;
  } catch {
    return undefined;
  }
}

/**
 * Warms in-memory QueryClient with all valid disk snapshots for a user (call in useEffect).
 */
export function hydrateAllWorkspaceDiskCacheForUser(userId: string): void {
  if (typeof window === "undefined" || !userId) return;
  const userPrefix = `${DISK_CACHE_PREFIX}${userId}:`;
  const qc = getWorkspaceQueryClient();
  const now = Date.now();

  try {
    const expiredKeys: string[] = [];
    for (let i = 0; i < window.localStorage.length; i++) {
      const key = window.localStorage.key(i);
      if (!key || !key.startsWith(userPrefix)) continue;

      const remainder = key.slice(userPrefix.length);
      const colonIdx = remainder.indexOf(":");
      if (colonIdx === -1) continue;
      const slice = remainder.slice(0, colonIdx) as WorkspaceCacheSlice;
      const subKey = remainder.slice(colonIdx + 1) || "default";

      if (!PERSISTABLE_SLICES.has(slice)) {
        expiredKeys.push(key);
        continue;
      }

      try {
        const raw = window.localStorage.getItem(key);
        if (!raw) continue;
        const parsed = JSON.parse(raw) as DiskCacheEnvelope<unknown>;
        if (!parsed || typeof parsed.savedAt !== "number" || now - parsed.savedAt > DISK_CACHE_TTL_MS) {
          expiredKeys.push(key);
          continue;
        }
        const qKey = makeQueryKey(userId, slice, subKey);
        if (qc.getQueryData(qKey) === undefined) {
          qc.setQueryData(qKey, parsed.data);
        }
      } catch {
        expiredKeys.push(key);
      }
    }

    for (const k of expiredKeys) {
      window.localStorage.removeItem(k);
    }
  } catch {
    // ignore storage errors
  }
}

export function setWorkspaceCache<T>(
  userId: string | null | undefined,
  slice: WorkspaceCacheSlice,
  data: T,
  subKey?: string
): void {
  if (typeof window === "undefined") return;
  const qc = getWorkspaceQueryClient();
  qc.setQueryData<T>(makeQueryKey(userId, slice, subKey), data);
  cacheTimestamps.set(makeTimestampKey(userId, slice, subKey), Date.now());
  writeDiskEntry(userId, slice, data, subKey);
}

export function isWorkspaceCacheFresh(
  userId: string | null | undefined,
  slice: WorkspaceCacheSlice,
  maxAgeMs = DEFAULT_MAX_AGE_MS,
  subKey?: string
): boolean {
  if (typeof window === "undefined") return false;
  const ts = cacheTimestamps.get(makeTimestampKey(userId, slice, subKey));
  if (!ts) return false;
  return Date.now() - ts < maxAgeMs;
}

export function invalidateWorkspaceCache(slices?: WorkspaceCacheSlice[]): void {
  if (typeof window === "undefined") return;
  const qc = getWorkspaceQueryClient();

  if (!slices || slices.length === 0) {
    cacheTimestamps.clear();
    qc.invalidateQueries({ queryKey: ["ws"] }).catch(() => {});
    return;
  }

  const sliceSet = new Set<string>(slices);
  for (const key of Array.from(cacheTimestamps.keys())) {
    const parts = key.split(":");
    if (parts.length >= 2 && sliceSet.has(parts[1])) {
      cacheTimestamps.delete(key);
    }
  }

  for (const slice of slices) {
    qc.invalidateQueries({
      predicate: (query) => query.queryKey[0] === "ws" && query.queryKey[2] === slice,
    }).catch(() => {});
  }
}

export function clearSensitiveWorkspaceCache(): void {
  if (typeof window === "undefined") return;
  const qc = getWorkspaceQueryClient();
  const sensitiveSet = new Set<string>(SENSITIVE_SLICES);

  for (const key of Array.from(cacheTimestamps.keys())) {
    const parts = key.split(":");
    if (parts.length >= 2 && sensitiveSet.has(parts[1])) {
      cacheTimestamps.delete(key);
    }
  }

  qc.removeQueries({
    predicate: (query) =>
      query.queryKey[0] === "ws" &&
      typeof query.queryKey[2] === "string" &&
      sensitiveSet.has(query.queryKey[2]),
  });
}

export function clearAllWorkspaceCache(): void {
  cacheTimestamps.clear();
  clearAllDiskCache();
  if (typeof window === "undefined") return;
  getWorkspaceQueryClient().clear();
}

/**
 * Persists lightweight UI state (active project/board/tab/view mode) per user.
 * Strictly client-side (call inside useEffect or event handlers to avoid hydration mismatch).
 */
export function readWorkspaceUiState<T>(
  userId: string | null | undefined,
  pageKey: string
): T | undefined {
  if (typeof window === "undefined") return undefined;
  try {
    const raw = window.localStorage.getItem(`${UI_STATE_PREFIX}${userId || "local"}:${pageKey}`);
    if (!raw) return undefined;
    return JSON.parse(raw) as T;
  } catch {
    return undefined;
  }
}

export function saveWorkspaceUiState<T>(
  userId: string | null | undefined,
  pageKey: string,
  value: T
): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(
      `${UI_STATE_PREFIX}${userId || "local"}:${pageKey}`,
      JSON.stringify(value)
    );
  } catch {
    // ignore quota errors
  }
}
