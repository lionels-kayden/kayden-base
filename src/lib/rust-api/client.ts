"use client";

import { createClient } from "@/lib/supabase/client";

export type SyncEntityTypeName =
  | "projects"
  | "boards"
  | "lists"
  | "cards"
  | "tasks"
  | "calendar_events"
  | "notes"
  | "notebooks"
  | "habits"
  | "habit_logs"
  | "wallets"
  | "transactions"
  | "vault_items";

export interface RustSyncMutation {
  mutation_id: string;
  entity_type: SyncEntityTypeName;
  entity_id: string;
  op: "upsert" | "delete" | "conflict_copy";
  fields: Record<string, unknown>;
  base_version?: number | null;
  hlc: string;
}

export interface RustPushResponse {
  server_seq: number;
  outcomes: Array<{
    mutation_id: string;
    status: "accepted" | "duplicate" | "merged" | "conflict_copy" | "rejected";
    server_seq?: number | null;
    conflict_copy_id?: string | null;
    error?: string | null;
  }>;
}

export interface RustPullResponse {
  server_seq: number;
  deltas: Array<{
    seq: number;
    origin_device_id: string;
    entity_type: SyncEntityTypeName;
    entity_id: string;
    op: "upsert" | "delete" | "conflict_copy";
    fields: Record<string, unknown>;
    hlc: string;
    deleted_at?: string | null;
  }>;
  has_more: boolean;
}

export function getRustApiBaseUrl(): string | null {
  const raw = process.env.NEXT_PUBLIC_RUST_API_URL?.trim();
  if (!raw) return null;
  return raw.replace(/\/+$/, "");
}

export function isRustApiEnabled(): boolean {
  return getRustApiBaseUrl() !== null;
}

async function getAccessToken(): Promise<string | null> {
  try {
    const supabase = createClient();
    const {
      data: { session },
    } = await supabase.auth.getSession();
    return session?.access_token ?? null;
  } catch {
    return null;
  }
}

export async function fetchRustApiJson<T>(
  path: string,
  init?: RequestInit
): Promise<{ ok: boolean; status: number; data?: T; error?: string }> {
  const baseUrl = getRustApiBaseUrl();
  if (!baseUrl) {
    return {
      ok: false,
      status: 0,
      error: "NEXT_PUBLIC_RUST_API_URL is not configured.",
    };
  }

  const token = await getAccessToken();
  const headers = new Headers(init?.headers);
  if (!headers.has("Content-Type") && init?.body) {
    headers.set("Content-Type", "application/json");
  }
  if (token && !headers.has("Authorization")) {
    headers.set("Authorization", `Bearer ${token}`);
  }

  try {
    const normalizedPath = path.startsWith("/") ? path : `/${path}`;
    const res = await fetch(`${baseUrl}${normalizedPath}`, {
      ...init,
      headers,
      cache: "no-store",
    });

    const json = (await res.json().catch(() => null)) as T | { error?: string } | null;
    if (!res.ok) {
      const errMsg =
        json && typeof json === "object" && "error" in json && typeof json.error === "string"
          ? json.error
          : `HTTP ${res.status}`;
      return { ok: false, status: res.status, error: errMsg };
    }

    return { ok: true, status: res.status, data: (json as T) ?? undefined };
  } catch (err: unknown) {
    return {
      ok: false,
      status: 0,
      error: err instanceof Error ? err.message : "Network error calling Rust API.",
    };
  }
}

export async function checkRustApiHealth() {
  return fetchRustApiJson<{
    status: string;
    service: string;
    version: string;
    db: string;
    timestamp: string;
  }>("/health");
}

export async function pushRustSyncBatch(deviceId: string, mutations: RustSyncMutation[]) {
  return fetchRustApiJson<RustPushResponse>("/api/v1/sync/push", {
    method: "POST",
    body: JSON.stringify({ device_id: deviceId, mutations }),
  });
}

export async function pullRustSyncDeltas(
  sinceSeq: number,
  excludeDevice?: string,
  limit = 200
) {
  const qs = new URLSearchParams({
    since_seq: String(Math.max(0, sinceSeq)),
    limit: String(limit),
  });
  if (excludeDevice) qs.set("exclude_device", excludeDevice);
  return fetchRustApiJson<RustPullResponse>(`/api/v1/sync/pull?${qs.toString()}`);
}

/**
 * Opt-in Rust API bootstrap router with transparent fallback to the existing
 * Next.js Server Action when NEXT_PUBLIC_RUST_API_URL is unset, slow, or errors.
 */
export async function fetchRustBootstrapWithFallback<T>(
  path: string,
  fallbackAction: () => Promise<{ success: boolean; data?: T; error?: string }>,
  timeoutMs = 4500
): Promise<{ success: boolean; data?: T; error?: string; source: "rust" | "nextjs" }> {
  if (!isRustApiEnabled()) {
    const res = await fallbackAction();
    return { ...res, source: "nextjs" };
  }

  const controller = typeof AbortController !== "undefined" ? new AbortController() : null;
  const timer = controller ? setTimeout(() => controller.abort(), timeoutMs) : null;

  try {
    const rustRes = await fetchRustApiJson<{
      success: boolean;
      data?: T;
      error?: string;
    }>(path, controller ? { signal: controller.signal } : undefined);

    if (rustRes.ok && rustRes.data?.success && rustRes.data.data !== undefined) {
      return { success: true, data: rustRes.data.data, source: "rust" };
    }
  } catch {
    // Transparent fallback to Next.js Server Action below
  } finally {
    if (timer) clearTimeout(timer);
  }

  const fallbackRes = await fallbackAction();
  return { ...fallbackRes, source: "nextjs" };
}
