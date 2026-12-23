"use client";

import { WORKSPACE_DATA_CHANGED_EVENT } from "@/components/layout/workspace-events";
import { isLocalDemoMode } from "@/lib/demo-mode";
import {
  invokeLocalAckPushed,
  invokeLocalApplyPullDeltas,
  invokeLocalDbStatus,
  invokeLocalPendingOutbox,
  invokeLocalRecordConflict,
  isDesktopApp,
} from "@/lib/desktop/tauri-bridge";
import {
  isRustApiEnabled,
  pullRustSyncDeltas,
  pushRustSyncBatch,
} from "@/lib/rust-api/client";

export const LOCAL_SYNC_REQUEST_EVENT = "kayden:local-sync-request";

export interface LocalFirstSyncSnapshot {
  enabled: boolean;
  syncing: boolean;
  pendingOutbox: number;
  conflictCount: number;
  lastServerSeq: number;
  lastSyncedAt: string | null;
  lastError: string | null;
}

export interface LocalFirstSyncResult {
  skipped: boolean;
  pushed: number;
  pulled: number;
  conflicts: number;
  error: string | null;
}

const SYNC_INTERVAL_MS = 30_000;
const PUSH_BATCH_SIZE = 100;
const PULL_PAGE_SIZE = 200;
const MAX_PULL_PAGES = 10;

let snapshot: LocalFirstSyncSnapshot = {
  enabled: false,
  syncing: false,
  pendingOutbox: 0,
  conflictCount: 0,
  lastServerSeq: 0,
  lastSyncedAt: null,
  lastError: null,
};

let inFlight = false;
const listeners = new Set<(next: LocalFirstSyncSnapshot) => void>();

function emitSnapshot(patch: Partial<LocalFirstSyncSnapshot>) {
  snapshot = { ...snapshot, ...patch };
  listeners.forEach((cb) => cb(snapshot));
}

export function getLocalFirstSyncSnapshot(): LocalFirstSyncSnapshot {
  return snapshot;
}

export function subscribeLocalFirstSyncStatus(
  cb: (next: LocalFirstSyncSnapshot) => void
): () => void {
  listeners.add(cb);
  cb(snapshot);
  return () => {
    listeners.delete(cb);
  };
}

export function isLocalFirstSyncActive(): boolean {
  if (typeof window === "undefined") return false;
  return !isLocalDemoMode() && isDesktopApp() && isRustApiEnabled();
}

export function requestLocalFirstSync(): void {
  if (typeof window === "undefined") return;
  window.dispatchEvent(new CustomEvent(LOCAL_SYNC_REQUEST_EVENT));
}

/**
 * Executes a single re-entrant-safe Push -> Pull cycle between local Tauri SQLite
 * (`kayden-sqlite`) and `kayden-api` (`/api/v1/sync/push`, `/api/v1/sync/pull`).
 */
export async function runLocalFirstSyncCycle(): Promise<LocalFirstSyncResult> {
  if (!isLocalFirstSyncActive()) {
    emitSnapshot({ enabled: false, syncing: false });
    return { skipped: true, pushed: 0, pulled: 0, conflicts: 0, error: null };
  }

  if (typeof navigator !== "undefined" && !navigator.onLine) {
    const status = await invokeLocalDbStatus();
    emitSnapshot({
      enabled: true,
      syncing: false,
      pendingOutbox: status?.pending_outbox_count ?? snapshot.pendingOutbox,
      conflictCount: status?.conflict_count ?? snapshot.conflictCount,
      lastServerSeq: status?.last_server_seq ?? snapshot.lastServerSeq,
    });
    return { skipped: true, pushed: 0, pulled: 0, conflicts: 0, error: null };
  }

  if (inFlight) {
    return { skipped: true, pushed: 0, pulled: 0, conflicts: 0, error: null };
  }

  inFlight = true;
  emitSnapshot({ enabled: true, syncing: true, lastError: null });

  let pushed = 0;
  let pulled = 0;
  let conflicts = 0;
  let errorMsg: string | null = null;

  try {
    const status = await invokeLocalDbStatus();
    if (!status) {
      throw new Error("Không thể đọc trạng thái SQLite cục bộ.");
    }

    let cursorSeq = status.last_server_seq;
    emitSnapshot({
      pendingOutbox: status.pending_outbox_count,
      conflictCount: status.conflict_count,
      lastServerSeq: cursorSeq,
    });

    // 1. PUSH pending local outbox mutations
    const batch = await invokeLocalPendingOutbox(PUSH_BATCH_SIZE);
    if (batch && batch.length > 0) {
      const pushRes = await pushRustSyncBatch(status.device_id, batch);
      if (!pushRes.ok || !pushRes.data) {
        errorMsg = pushRes.error || "Không thể đẩy thay đổi lên máy chủ Rust.";
      } else {
        const byMutationId = new Map(batch.map((m) => [m.mutation_id, m]));
        const ackIds: string[] = [];

        for (const outcome of pushRes.data.outcomes) {
          if (
            outcome.status === "accepted" ||
            outcome.status === "duplicate" ||
            outcome.status === "merged" ||
            outcome.status === "conflict_copy"
          ) {
            ackIds.push(outcome.mutation_id);
            if (outcome.status !== "duplicate") {
              pushed += 1;
            }
          }

          if (outcome.status === "conflict_copy") {
            conflicts += 1;
            const orig = byMutationId.get(outcome.mutation_id);
            if (orig) {
              const titleRaw =
                typeof orig.fields.title === "string" ? orig.fields.title : "Bản ghi";
              await invokeLocalRecordConflict({
                id: outcome.conflict_copy_id || outcome.mutation_id,
                entityType: orig.entity_type,
                entityId: orig.entity_id,
                copyTitle: `${titleRaw} (Xung đột - ${status.device_id})`,
                localPayload: orig.fields,
                serverPayload: {
                  entity_type: orig.entity_type,
                  entity_id: orig.entity_id,
                  server_seq: outcome.server_seq ?? pushRes.data.server_seq,
                },
              });
            }
          }
        }

        if (pushRes.data.server_seq > cursorSeq) {
          cursorSeq = pushRes.data.server_seq;
        }
        if (ackIds.length > 0) {
          await invokeLocalAckPushed(ackIds, cursorSeq);
        }
      }
    }

    // 2. PULL server deltas (paginated cursor)
    for (let page = 0; page < MAX_PULL_PAGES; page++) {
      const pullRes = await pullRustSyncDeltas(cursorSeq, status.device_id, PULL_PAGE_SIZE);
      if (!pullRes.ok || !pullRes.data) {
        if (!errorMsg) {
          errorMsg = pullRes.error || "Không thể kéo thay đổi từ máy chủ Rust.";
        }
        break;
      }

      const nextSeq = Math.max(cursorSeq, pullRes.data.server_seq);
      if (pullRes.data.deltas.length > 0 || nextSeq > cursorSeq) {
        const applied = await invokeLocalApplyPullDeltas(pullRes.data.deltas, nextSeq);
        pulled += applied ?? 0;
        cursorSeq = nextSeq;
      }

      if (!pullRes.data.has_more) {
        break;
      }
    }

    const updatedStatus = await invokeLocalDbStatus();
    emitSnapshot({
      enabled: true,
      syncing: false,
      pendingOutbox: updatedStatus?.pending_outbox_count ?? 0,
      conflictCount: updatedStatus?.conflict_count ?? 0,
      lastServerSeq: updatedStatus?.last_server_seq ?? cursorSeq,
      lastSyncedAt: new Date().toISOString(),
      lastError: errorMsg,
    });

    if (pulled > 0 && typeof window !== "undefined") {
      window.dispatchEvent(new CustomEvent(WORKSPACE_DATA_CHANGED_EVENT));
    }
  } catch (err: unknown) {
    errorMsg = err instanceof Error ? err.message : "Lỗi đồng bộ SQLite 2 chiều.";
    emitSnapshot({ syncing: false, lastError: errorMsg });
  } finally {
    inFlight = false;
  }

  return { skipped: false, pushed, pulled, conflicts, error: errorMsg };
}

/**
 * Starts the automatic 2-way background sync loop (only active in Tauri Desktop
 * when NEXT_PUBLIC_RUST_API_URL is configured and demo mode is off).
 */
export function startLocalFirstSyncEngine(): () => void {
  if (!isLocalFirstSyncActive()) {
    emitSnapshot({ enabled: false, syncing: false });
    return () => {};
  }

  emitSnapshot({ enabled: true });

  const triggerIfVisible = () => {
    if (typeof document !== "undefined" && document.visibilityState === "hidden") {
      return;
    }
    void runLocalFirstSyncCycle();
  };

  // Run an initial sync shortly after mount
  const initialTimer = window.setTimeout(() => {
    void runLocalFirstSyncCycle();
  }, 1500);

  const intervalId = window.setInterval(triggerIfVisible, SYNC_INTERVAL_MS);

  const onOnline = () => {
    void runLocalFirstSyncCycle();
  };
  const onVisibility = () => {
    if (document.visibilityState === "visible") {
      void runLocalFirstSyncCycle();
    }
  };
  const onManualRequest = () => {
    void runLocalFirstSyncCycle();
  };

  window.addEventListener("online", onOnline);
  document.addEventListener("visibilitychange", onVisibility);
  window.addEventListener(LOCAL_SYNC_REQUEST_EVENT, onManualRequest);

  return () => {
    window.clearTimeout(initialTimer);
    window.clearInterval(intervalId);
    window.removeEventListener("online", onOnline);
    document.removeEventListener("visibilitychange", onVisibility);
    window.removeEventListener(LOCAL_SYNC_REQUEST_EVENT, onManualRequest);
  };
}
