import type { RustPullResponse, RustSyncMutation } from "@/lib/rust-api/client";

export interface WorkspaceDesktopInfo {
  platform: "windows" | "macos" | "linux";
  version: string;
  runtime: "tauri-v2";
  bakedUrl?: string | null;
}

export interface LocalSqliteStatus {
  device_id: string;
  last_server_seq: number;
  pending_outbox_count: number;
  conflict_count: number;
  entity_counts: Record<string, number>;
}

export interface LocalSqliteEntity {
  entity_type: string;
  entity_id: string;
  payload: Record<string, unknown>;
  version: number;
  deleted_at?: string | null;
  updated_hlc: string;
}

export interface LocalSqliteConflict {
  id: string;
  entity_type: string;
  entity_id: string;
  copy_title: string;
  local_payload: Record<string, unknown>;
  server_payload: Record<string, unknown>;
  created_at_ms: number;
}

interface TauriInternals {
  invoke?: <T = unknown>(cmd: string, args?: Record<string, unknown>) => Promise<T>;
}

interface DesktopWindow extends Window {
  __WORKSPACE_DESKTOP__?: WorkspaceDesktopInfo;
  __TAURI_INTERNALS__?: TauriInternals;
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

async function invokeTauri<T>(
  cmd: string,
  args?: Record<string, unknown>
): Promise<T | null> {
  if (typeof window === "undefined") return null;
  const invoke = (window as DesktopWindow).__TAURI_INTERNALS__?.invoke;
  if (typeof invoke !== "function") return null;
  try {
    return await invoke<T>(cmd, args);
  } catch {
    return null;
  }
}

export async function invokeLocalDbStatus(): Promise<LocalSqliteStatus | null> {
  return invokeTauri<LocalSqliteStatus>("local_db_status");
}

export async function invokeLocalListEntities(
  entityType: string
): Promise<LocalSqliteEntity[] | null> {
  return invokeTauri<LocalSqliteEntity[]>("local_list_entities", {
    entityType,
  });
}

export async function invokeLocalUpsertEntity(
  entityType: string,
  entityId: string,
  fields: Record<string, unknown>,
  baseVersion?: number
): Promise<LocalSqliteEntity | null> {
  return invokeTauri<LocalSqliteEntity>("local_upsert_entity", {
    entityType,
    entityId,
    fields,
    baseVersion: baseVersion ?? null,
  });
}

export async function invokeLocalDeleteEntity(
  entityType: string,
  entityId: string
): Promise<boolean> {
  const res = await invokeTauri<null>("local_delete_entity", {
    entityType,
    entityId,
  });
  return res !== undefined;
}

export async function invokeLocalPendingOutbox(
  limit = 100
): Promise<RustSyncMutation[] | null> {
  return invokeTauri<RustSyncMutation[]>("local_pending_outbox", { limit });
}

export async function invokeLocalAckPushed(
  mutationIds: string[],
  newServerSeq: number
): Promise<boolean> {
  if (typeof window === "undefined") return false;
  const invoke = (window as DesktopWindow).__TAURI_INTERNALS__?.invoke;
  if (typeof invoke !== "function") return false;
  try {
    await invoke<null>("local_ack_pushed_mutations", {
      mutationIds,
      newServerSeq,
    });
    return true;
  } catch {
    return false;
  }
}

export async function invokeLocalApplyPullDeltas(
  deltas: RustPullResponse["deltas"],
  newServerSeq: number
): Promise<number | null> {
  return invokeTauri<number>("local_apply_pull_deltas", {
    deltas,
    newServerSeq,
  });
}

export async function invokeLocalListConflicts(): Promise<LocalSqliteConflict[] | null> {
  return invokeTauri<LocalSqliteConflict[]>("local_list_conflicts");
}

export async function invokeLocalRecordConflict(params: {
  id: string;
  entityType: string;
  entityId: string;
  copyTitle: string;
  localPayload: Record<string, unknown>;
  serverPayload: Record<string, unknown>;
}): Promise<LocalSqliteConflict | null> {
  return invokeTauri<LocalSqliteConflict>("local_record_conflict", params);
}

export async function invokeLocalResolveConflict(
  conflictId: string,
  resolution: "keep_server" | "keep_local" | "keep_both"
): Promise<boolean> {
  const res = await invokeTauri<boolean>("local_resolve_conflict", {
    conflictId,
    resolution,
  });
  return Boolean(res);
}
