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
const SENSITIVE_SLICES: readonly WorkspaceCacheSlice[] = ["finance", "vault"];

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

export function getWorkspaceCache<T>(
  userId: string | null | undefined,
  slice: WorkspaceCacheSlice,
  subKey?: string
): T | undefined {
  if (typeof window === "undefined") return undefined;
  const qc = getWorkspaceQueryClient();
  return qc.getQueryData<T>(makeQueryKey(userId, slice, subKey));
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
  if (typeof window === "undefined") return;
  getWorkspaceQueryClient().clear();
}
