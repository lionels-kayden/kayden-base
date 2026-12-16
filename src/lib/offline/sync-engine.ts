import { db, type OfflineEntityType, SyncQueueItem } from "./dexie-db";
import { createClient } from "@/lib/supabase/client";
import { SyncActionType } from "@/types/database.types";
import { isLocalDemoMode } from "@/lib/demo-mode";

const MAX_RETRIES = 5;
const STALE_PROCESSING_MS = 60_000;
export const SYNC_QUEUE_CHANGED_EVENT = "workspace:sync-queue-changed";
let isFlushing = false;
let flushRequestedAgain = false;
let isInitialized = false;

function dispatchSyncQueueChanged(): void {
  if (typeof window === "undefined") return;
  try {
    window.dispatchEvent(new CustomEvent(SYNC_QUEUE_CHANGED_EVENT));
  } catch {
    // ignore event dispatch errors in restricted contexts
  }
}

const ALLOWED_SUPABASE_COLUMNS: Record<
  Exclude<OfflineMutationParams["entityType"], "transactions">,
  ReadonlySet<string>
> = {
  tasks: new Set([
    "id",
    "user_id",
    "project_id",
    "title",
    "description",
    "status",
    "priority",
    "due_date",
    "estimated_minutes",
    "is_recurring",
    "recurrence_rule",
    "reminder_at",
    "completed_at",
    "google_calendar_event_id",
    "created_at",
    "updated_at",
  ]),
  cards: new Set([
    "id",
    "list_id",
    "board_id",
    "project_id",
    "creator_id",
    "title",
    "description",
    "position",
    "priority",
    "due_date",
    "estimated_seconds",
    "is_completed",
    "created_at",
    "updated_at",
  ]),
  notes: new Set([
    "id",
    "user_id",
    "notebook_id",
    "project_id",
    "linked_card_id",
    "linked_contact_id",
    "title",
    "content",
    "excerpt",
    "note_type",
    "journal_date",
    "source_url",
    "tags",
    "is_pinned",
    "is_archived",
    "word_count",
    "attached_drive_file_ids",
    "created_at",
    "updated_at",
  ]),
  habit_logs: new Set([
    "id",
    "habit_id",
    "user_id",
    "completed_date",
    "count",
    "note",
    "created_at",
  ]),
  calendar_events: new Set([
    "id",
    "user_id",
    "project_id",
    "card_id",
    "task_id",
    "title",
    "description",
    "start_time",
    "end_time",
    "is_all_day",
    "color",
    "location",
    "google_calendar_event_id",
    "sync_status",
    "created_at",
    "updated_at",
  ]),
  habits: new Set([
    "id",
    "user_id",
    "title",
    "description",
    "category",
    "icon",
    "color",
    "frequency",
    "target_count",
    "unit",
    "reminder_time",
    "current_streak",
    "best_streak",
    "total_completions",
    "is_archived",
    "created_at",
    "updated_at",
  ]),
  crm_contacts: new Set([
    "id",
    "user_id",
    "project_id",
    "full_name",
    "relationship",
    "company",
    "role_title",
    "email",
    "phone",
    "telegram_handle",
    "birthday",
    "contact_frequency_days",
    "last_contacted_at",
    "tags",
    "notes_and_preferences",
    "is_favorite",
    "created_at",
    "updated_at",
  ]),
};

function sanitizePayloadForSupabase(
  entityType: Exclude<OfflineMutationParams["entityType"], "transactions">,
  payload: Record<string, unknown>
): Record<string, unknown> {
  const allowed = ALLOWED_SUPABASE_COLUMNS[entityType];
  const sanitized: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(payload)) {
    if (allowed.has(k) && v !== undefined) {
      sanitized[k] = v;
    }
  }
  return sanitized;
}

function getOwnerColumnForEntity(entityType: OfflineMutationParams["entityType"]): string {
  return entityType === "cards" ? "creator_id" : "user_id";
}

function extractQueueItemUserId(
  item: Pick<SyncQueueItem, "userId" | "payload">
): string | undefined {
  if (item.userId) return item.userId;
  const p = item.payload as Record<string, unknown> | undefined;
  if (typeof p?.user_id === "string" && p.user_id) return p.user_id;
  if (typeof p?.creator_id === "string" && p.creator_id) return p.creator_id;
  return undefined;
}

export interface OfflineMutationParams {
  userId?: string;
  entityType: OfflineEntityType;
  action: SyncActionType;
  entityId: string;
  payload: Record<string, unknown>;
}

/**
 * Enqueues a mutation into the offline sync queue.
 * Optimistically updates the local Dexie table, and if online, immediately triggers a flush.
 */
export async function enqueueOfflineMutation({
  userId,
  entityType,
  action,
  entityId,
  payload,
}: OfflineMutationParams): Promise<string> {
  const mutationId = crypto.randomUUID();
  const resolvedUserId = extractQueueItemUserId({ userId, payload });
  const queueItem: SyncQueueItem = {
    id: mutationId,
    userId: resolvedUserId,
    entityType,
    action,
    entityId,
    payload,
    status: "PENDING",
    retryCount: 0,
    createdAt: Date.now(),
  };

  await db.transaction("rw", [db[entityType], db.sync_queue], async () => {
    const table = db[entityType];
    if (action === "INSERT") {
      await table.put({
        ...payload,
        id: entityId,
        _synced: false,
      } as any);
    } else if (action === "UPDATE") {
      const existing = await table.get(entityId);
      if (existing) {
        await table.put({
          ...existing,
          ...payload,
          id: entityId,
          _synced: false,
        } as any);
      }
    } else if (action === "DELETE") {
      await table.delete(entityId);
    }

    await db.sync_queue.add(queueItem);
  });

  dispatchSyncQueueChanged();
  if (typeof window !== "undefined" && navigator.onLine) {
    flushSyncQueue().catch((err) => {
      console.error("[SyncEngine] Auto-flush on mutation error:", err);
    });
  }

  return mutationId;
}

/**
 * Flushes all pending offline mutations to the remote Supabase database in FIFO sequence.
 */
export async function flushSyncQueue(): Promise<{
  processed: number;
  succeeded: number;
  failed: number;
}> {
  if (typeof window === "undefined" || !navigator.onLine || isLocalDemoMode()) {
    return { processed: 0, succeeded: 0, failed: 0 };
  }
  if (isFlushing) {
    flushRequestedAgain = true;
    return { processed: 0, succeeded: 0, failed: 0 };
  }

  isFlushing = true;
  let totalProcessed = 0;
  let totalSucceeded = 0;
  let totalFailed = 0;
  let queueModified = false;

  try {
    const supabase = createClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();

    if (!user) {
      return { processed: 0, succeeded: 0, failed: 0 };
    }

    do {
      flushRequestedAgain = false;

      // Recover items left stranded in PROCESSING by an earlier tab close/crash
      const now = Date.now();
      const stuckItems = await db.sync_queue.where("status").equals("PROCESSING").toArray();
      for (const stuck of stuckItems) {
        if (!stuck.lastAttemptAt || now - stuck.lastAttemptAt > STALE_PROCESSING_MS) {
          await db.sync_queue.update(stuck.id, { status: "PENDING" });
          queueModified = true;
        }
      }

      const pendingItems = await db.sync_queue
        .where("status")
        .equals("PENDING")
        .sortBy("createdAt");

      for (const item of pendingItems) {
        // Cross-user isolation: discard queue mutations owned by a different user account
        const itemOwnerId = extractQueueItemUserId(item);
        if (itemOwnerId && itemOwnerId !== user.id) {
          await db.sync_queue.delete(item.id);
          queueModified = true;
          continue;
        }

        totalProcessed++;
        queueModified = true;
        await db.sync_queue.update(item.id, {
          status: "PROCESSING",
          lastAttemptAt: Date.now(),
        });

        try {
          // Security: Finance transactions MUST go through server actions with 2-layer PIN unlock verification
          if (item.entityType === "transactions") {
            const lockedMsg =
              "Giao dịch Tài chính yêu cầu kết nối trực tuyến và xác thực mã PIN 2 lớp.";
            await db.sync_queue.update(item.id, {
              status: "FAILED",
              retryCount: MAX_RETRIES,
              lastError: lockedMsg,
            });
            totalFailed++;
            continue;
          }

          let supabaseError: { message: string; code?: string } | null = null;
          const targetTable = (supabase as unknown as Record<string, any>).from(item.entityType);
          const ownerCol = getOwnerColumnForEntity(item.entityType);
          const cleanPayload = sanitizePayloadForSupabase(item.entityType, item.payload);

          if (item.action === "INSERT") {
            if (item.entityType === "habit_logs") {
              const { error } = await targetTable.upsert(
                {
                  ...cleanPayload,
                  id: item.entityId,
                  [ownerCol]: user.id,
                },
                { onConflict: "habit_id,completed_date" }
              );
              supabaseError = error;
            } else {
              const { error } = await targetTable.insert({
                ...cleanPayload,
                id: item.entityId,
                [ownerCol]: user.id,
              });
              if (error && error.code === "23505") {
                supabaseError = null;
              } else {
                supabaseError = error;
              }
            }
          } else if (item.action === "UPDATE") {
            const { error } = await targetTable
              .update(cleanPayload)
              .eq("id", item.entityId)
              .eq(ownerCol, user.id);
            supabaseError = error;
          } else if (item.action === "DELETE") {
            const { error } = await targetTable
              .delete()
              .eq("id", item.entityId)
              .eq(ownerCol, user.id);
            supabaseError = error;
          }

          if (supabaseError) {
            throw new Error(supabaseError.message);
          }

          await db.transaction("rw", [db[item.entityType], db.sync_queue], async () => {
            if (item.action !== "DELETE") {
              const localRecord = await db[item.entityType].get(item.entityId);
              if (localRecord) {
                await db[item.entityType].update(item.entityId, { _synced: true } as any);
              }
            }
            await db.sync_queue.delete(item.id);
          });

          try {
            await (supabase as unknown as { from: (t: string) => any })
              .from("sync_audit_logs")
              .insert({
              user_id: user.id,
              client_mutation_id: item.id,
              entity_type: item.entityType,
              action: item.action,
              status: "SUCCESS",
              error_message: null,
            });
          } catch (auditErr) {
            console.debug("[SyncEngine] Non-fatal audit log error:", auditErr);
          }

          totalSucceeded++;
        } catch (err: unknown) {
          totalFailed++;
          const errorMessage =
            err instanceof Error ? err.message : "Unknown error during synchronization";
          const newRetryCount = item.retryCount + 1;

          if (newRetryCount >= MAX_RETRIES) {
            await db.sync_queue.update(item.id, {
              status: "FAILED",
              retryCount: newRetryCount,
              lastError: errorMessage,
            });

            try {
              await (supabase as unknown as { from: (t: string) => any })
                .from("sync_audit_logs")
                .insert({
                user_id: user.id,
                client_mutation_id: item.id,
                entity_type: item.entityType,
                action: item.action,
                status: "FAILED",
                error_message: errorMessage,
              });
            } catch (auditErr) {
              console.debug("[SyncEngine] Non-fatal failure audit log error:", auditErr);
            }
          } else {
            await db.sync_queue.update(item.id, {
              status: "PENDING",
              retryCount: newRetryCount,
              lastError: errorMessage,
            });
          }
        }
      }
    } while (flushRequestedAgain && navigator.onLine);
  } finally {
    isFlushing = false;
    flushRequestedAgain = false;
    if (queueModified) {
      dispatchSyncQueueChanged();
    }
  }

  return { processed: totalProcessed, succeeded: totalSucceeded, failed: totalFailed };
}

/**
 * Initializes listeners for online/offline events and sets up background polling.
 * Safe to call multiple times (idempotent).
 */
export function initSyncEngine(): () => void {
  if (typeof window === "undefined" || isInitialized || isLocalDemoMode()) {
    return () => {};
  }

  isInitialized = true;

  const handleOnline = () => {
    flushSyncQueue().catch((err) => console.error("[SyncEngine] Online trigger failed:", err));
  };

  const handleVisibility = () => {
    if (document.visibilityState === "visible" && navigator.onLine && !isFlushing) {
      flushSyncQueue().catch((err) =>
        console.error("[SyncEngine] Visibility sync trigger failed:", err)
      );
    }
  };

  window.addEventListener("online", handleOnline);
  document.addEventListener("visibilitychange", handleVisibility);

  const intervalId = window.setInterval(() => {
    if (
      typeof document !== "undefined" &&
      document.visibilityState === "visible" &&
      navigator.onLine &&
      !isFlushing
    ) {
      flushSyncQueue().catch((err) => console.error("[SyncEngine] Periodic sync failed:", err));
    }
  }, 45000);

  if (navigator.onLine) {
    flushSyncQueue().catch(() => {});
  }

  return () => {
    window.removeEventListener("online", handleOnline);
    document.removeEventListener("visibilitychange", handleVisibility);
    window.clearInterval(intervalId);
    isInitialized = false;
  };
}

/**
 * Retrieves the count of unsynced pending items in the offline queue.
 */
export async function getPendingSyncCount(): Promise<number> {
  if (typeof window === "undefined") return 0;
  return await db.sync_queue.where("status").anyOf(["PENDING", "PROCESSING"]).count();
}

/**
 * Retrieves the count of permanently failed items awaiting manual retry.
 */
export async function getFailedSyncCount(): Promise<number> {
  if (typeof window === "undefined") return 0;
  return await db.sync_queue.where("status").equals("FAILED").count();
}

/**
 * Resets failed offline mutations back to PENDING and immediately flushes the queue.
 */
export async function retryFailedSyncItems(): Promise<{
  retried: number;
  succeeded: number;
  failed: number;
}> {
  if (typeof window === "undefined") return { retried: 0, succeeded: 0, failed: 0 };
  const failedItems = await db.sync_queue.where("status").equals("FAILED").toArray();
  if (failedItems.length === 0) return { retried: 0, succeeded: 0, failed: 0 };

  await Promise.all(
    failedItems.map((item) =>
      db.sync_queue.update(item.id, {
        status: "PENDING",
        retryCount: 0,
        lastError: undefined,
      })
    )
  );

  if (navigator.onLine && !isLocalDemoMode()) {
    const flushRes = await flushSyncQueue().catch(() => ({
      processed: 0,
      succeeded: 0,
      failed: 0,
    }));
    dispatchSyncQueueChanged();
    return {
      retried: failedItems.length,
      succeeded: flushRes.succeeded,
      failed: flushRes.failed,
    };
  }
  dispatchSyncQueueChanged();
  return { retried: failedItems.length, succeeded: 0, failed: 0 };
}
