"use client";

import React, { useState, useEffect, useCallback, useRef } from "react";
import { db } from "./dexie-db";

export const STORAGE_PREFIX = "workspace_demo_";
export const EVENT_RESET = "workspace-demo-reset";
export const EVENT_UPDATE = "workspace-demo-update";
export const EVENT_BLANK = "workspace-demo-blank";
export const WORKSPACE_BLANK_MODE_KEY = "workspace_os_blank_mode";
const DEMO_PURGE_FLAG_KEY = "workspace_os_demo_purged_v1";

const LEGACY_DEMO_USER_KEYS = [
  "boards_projects",
  "boards_boards",
  "boards_lists",
  "boards_cards",
  "boards_labels",
  "boards_members",
  "calendar_projects",
  "calendar_events",
  "calendar_tasks",
  "calendar_cards",
  "finance_wallets",
  "finance_transactions",
  "finance_splits",
  "finance_subscriptions",
  "finance_savings_goals",
  "habits_list",
  "crm_contacts",
  "notes_notebooks",
  "notes_list",
  "vault_items",
  "vault_demo_secrets",
  "pomodoro_analytics",
  "pomodoro_distractions",
  "focus_microsteps",
] as const;

let legacyPurgeChecked = false;

function ensureLegacyDemoDataPurgedOnce(): void {
  if (typeof window === "undefined" || legacyPurgeChecked) return;
  legacyPurgeChecked = true;
  try {
    if (localStorage.getItem(DEMO_PURGE_FLAG_KEY) === "true") return;

    for (const k of LEGACY_DEMO_USER_KEYS) {
      const fullKey = STORAGE_PREFIX + k;
      localStorage.removeItem(fullKey);
      inMemoryCache.delete(fullKey);
    }

    localStorage.removeItem("workspace_demo_ai_keys");
    localStorage.removeItem("workspace_demo_google_status");
    localStorage.removeItem("workspace_demo_profile");

    const sheetCacheRaw = localStorage.getItem("workspace_family_sheet_cache_v1");
    if (sheetCacheRaw) {
      try {
        const parsedSheet = JSON.parse(sheetCacheRaw) as { mode?: string };
        if (parsedSheet?.mode === "demo") {
          localStorage.removeItem("workspace_family_sheet_cache_v1");
        }
      } catch {
        // ignore parse errors
      }
    }

    localStorage.setItem(WORKSPACE_BLANK_MODE_KEY, "true");
    localStorage.setItem(DEMO_PURGE_FLAG_KEY, "true");
    void clearAllDexieTables();
  } catch {
    // ignore storage errors
  }
}

/**
 * Check if the workspace is in Blank Slate mode (defaults to true).
 */
export function isWorkspaceBlankMode(): boolean {
  if (typeof window === "undefined") return true;
  try {
    return localStorage.getItem(WORKSPACE_BLANK_MODE_KEY) !== "false";
  } catch {
    return true;
  }
}

/**
 * Enable or disable Blank Slate mode in localStorage.
 */
export function setWorkspaceBlankMode(enabled: boolean): void {
  if (typeof window === "undefined") return;
  try {
    if (enabled) {
      localStorage.setItem(WORKSPACE_BLANK_MODE_KEY, "true");
      const keysToClear = [
        DEMO_STORAGE_KEYS.BOARDS_PROJECTS,
        DEMO_STORAGE_KEYS.BOARDS_BOARDS,
        DEMO_STORAGE_KEYS.BOARDS_LISTS,
        DEMO_STORAGE_KEYS.BOARDS_CARDS,
        DEMO_STORAGE_KEYS.CALENDAR_PROJECTS,
        DEMO_STORAGE_KEYS.CALENDAR_EVENTS,
        DEMO_STORAGE_KEYS.CALENDAR_TASKS,
        DEMO_STORAGE_KEYS.CALENDAR_CARDS,
        DEMO_STORAGE_KEYS.FINANCE_WALLETS,
        DEMO_STORAGE_KEYS.FINANCE_TRANSACTIONS,
        DEMO_STORAGE_KEYS.FINANCE_SPLITS,
        DEMO_STORAGE_KEYS.FINANCE_SUBSCRIPTIONS,
        DEMO_STORAGE_KEYS.FINANCE_SAVINGS_GOALS,
        DEMO_STORAGE_KEYS.HABITS_LIST,
        DEMO_STORAGE_KEYS.CRM_CONTACTS,
        DEMO_STORAGE_KEYS.NOTES_NOTEBOOKS,
        DEMO_STORAGE_KEYS.NOTES_LIST,
        DEMO_STORAGE_KEYS.VAULT_ITEMS,
        DEMO_STORAGE_KEYS.POMODORO_DISTRACTIONS,
      ];
      for (const k of keysToClear) {
        const fullKey = STORAGE_PREFIX + k;
        localStorage.setItem(fullKey, JSON.stringify([]));
        inMemoryCache.set(fullKey, []);
      }
      localStorage.removeItem(STORAGE_PREFIX + DEMO_STORAGE_KEYS.POMODORO_ANALYTICS);
      inMemoryCache.delete(STORAGE_PREFIX + DEMO_STORAGE_KEYS.POMODORO_ANALYTICS);
      const vaultSecretsKey = STORAGE_PREFIX + DEMO_STORAGE_KEYS.VAULT_SECRETS;
      localStorage.setItem(vaultSecretsKey, JSON.stringify({}));
      inMemoryCache.set(vaultSecretsKey, {});
    } else {
      localStorage.removeItem(WORKSPACE_BLANK_MODE_KEY);
    }
    window.dispatchEvent(new CustomEvent(EVENT_UPDATE, { detail: { key: "blank_mode" } }));
  } catch {
    // ignore
  }
}

/**
 * Standard Storage Keys across all workspace modules
 */
export const DEMO_STORAGE_KEYS = {
  // 4gaBoards Kanban
  BOARDS_PROJECTS: "boards_projects",
  BOARDS_BOARDS: "boards_boards",
  BOARDS_LISTS: "boards_lists",
  BOARDS_CARDS: "boards_cards",
  BOARDS_LABELS: "boards_labels",
  BOARDS_MEMBERS: "boards_members",

  // Master Calendar & Backlog
  CALENDAR_PROJECTS: "calendar_projects",
  CALENDAR_EVENTS: "calendar_events",
  CALENDAR_TASKS: "calendar_tasks",
  CALENDAR_CARDS: "calendar_cards",

  // Finance Engine
  FINANCE_WALLETS: "finance_wallets",
  FINANCE_CATEGORIES: "finance_categories",
  FINANCE_TRANSACTIONS: "finance_transactions",
  FINANCE_SPLITS: "finance_splits",
  FINANCE_SUBSCRIPTIONS: "finance_subscriptions",
  FINANCE_SAVINGS_GOALS: "finance_savings_goals",

  // Habits & CRM
  HABITS_LIST: "habits_list",
  CRM_CONTACTS: "crm_contacts",

  // Second Brain
  NOTES_NOTEBOOKS: "notes_notebooks",
  NOTES_LIST: "notes_list",

  // Encrypted Vault
  VAULT_ITEMS: "vault_items",
  VAULT_SECRETS: "vault_demo_secrets",

  // Focus Studio (Pomodoro)
  POMODORO_SETTINGS: "pomodoro_settings",
  POMODORO_ANALYTICS: "pomodoro_analytics",
  POMODORO_DISTRACTIONS: "pomodoro_distractions",
  FOCUS_MICROSTEPS: "focus_microsteps",
} as const;

/**
 * Asynchronously mirrors stored objects into Dexie.js (IndexedDB) inside atomic transactions
 * without blocking UI thread execution.
 */
async function mirrorToDexie(key: string, data: any) {
  if (typeof window === "undefined" || !db) return;
  try {
    if (key === DEMO_STORAGE_KEYS.BOARDS_CARDS) {
      if (Array.isArray(data)) {
        const mapped = data.map((c: any) => ({
          id: c.id,
          board_id: c.board_id || "default-board",
          project_id: c.project_id,
          list_id: c.list_id || c.column_id || "default-list",
          creator_id: c.creator_id || c.user_id || "demo-user",
          title: c.title || "",
          description: c.description || null,
          position: c.position || 1000,
          priority: c.priority || "medium",
          due_date: c.due_date || null,
          is_completed: Boolean(c.is_completed),
          attached_drive_file_ids: Array.isArray(c.attached_drive_file_ids) ? c.attached_drive_file_ids : [],
          created_at: c.created_at || new Date().toISOString(),
          updated_at: c.updated_at || new Date().toISOString(),
          _synced: true,
        }));
        await db.transaction("rw", db.cards, async () => {
          await db.cards.clear();
          if (mapped.length > 0) await db.cards.bulkPut(mapped);
        });
      }
    } else if (key === DEMO_STORAGE_KEYS.CALENDAR_TASKS) {
      if (Array.isArray(data)) {
        const mapped = data.map((t: any) => ({
          id: t.id,
          user_id: t.user_id || "demo-user",
          project_id: t.project_id || null,
          title: t.title || "",
          description: t.description || null,
          status: (t.status || (t.is_completed ? "done" : "todo")) as "todo" | "in_progress" | "done",
          priority: t.priority || "medium",
          due_date: t.due_date || null,
          created_at: t.created_at || new Date().toISOString(),
          updated_at: t.updated_at || new Date().toISOString(),
          _synced: true,
        }));
        await db.transaction("rw", db.tasks, async () => {
          await db.tasks.clear();
          if (mapped.length > 0) await db.tasks.bulkPut(mapped);
        });
      }
    } else if (key === DEMO_STORAGE_KEYS.FINANCE_TRANSACTIONS) {
      if (Array.isArray(data)) {
        const mapped = data.map((tx: any) => ({
          id: tx.id,
          user_id: tx.user_id || "demo-user",
          wallet_id: tx.wallet_id || undefined,
          category_id: tx.category_id || null,
          type: tx.type || "expense",
          amount: tx.amount || 0,
          currency: tx.currency || "VND",
          amount_in_vnd: tx.amount_in_vnd || tx.amount || 0,
          note: tx.note || tx.merchant_or_payee || null,
          merchant_or_payee: tx.merchant_or_payee || null,
          transaction_date: tx.transaction_date || new Date().toISOString(),
          is_split: Boolean(tx.is_split),
          attached_receipt_file_ids: tx.drive_file_id ? [tx.drive_file_id] : [],
          created_at: tx.created_at || new Date().toISOString(),
          updated_at: tx.updated_at || new Date().toISOString(),
          _synced: true,
        }));
        await db.transaction("rw", db.transactions, async () => {
          await db.transactions.clear();
          if (mapped.length > 0) await db.transactions.bulkPut(mapped);
        });
      }
    } else if (key === DEMO_STORAGE_KEYS.NOTES_LIST) {
      if (Array.isArray(data)) {
        const mapped = data.map((n: any) => ({
          id: n.id,
          user_id: n.user_id || "demo-user",
          notebook_id: n.notebook_id || null,
          project_id: n.project_id || null,
          title: n.title || "",
          content: n.content || "",
          excerpt: n.excerpt || null,
          note_type: n.note_type || "note",
          tags: n.tags || [],
          is_pinned: Boolean(n.is_pinned),
          is_archived: Boolean(n.is_archived),
          attached_drive_file_ids: n.attached_drive_file_ids || [],
          created_at: n.created_at || new Date().toISOString(),
          updated_at: n.updated_at || new Date().toISOString(),
          _synced: true,
        }));
        await db.transaction("rw", db.notes, async () => {
          await db.notes.clear();
          if (mapped.length > 0) await db.notes.bulkPut(mapped);
        });
      }
    }
  } catch (err) {
    // Non-blocking log
    console.debug(`[LocalPersistence] Dexie background mirror note:`, err);
  }
}

/**
 * In-memory cache to guarantee synchronous, non-blocking reads
 * and prevent JSON.parse overhead on every render.
 */
const inMemoryCache = new Map<string, any>();
const writeDebounceTimers = new Map<string, ReturnType<typeof setTimeout>>();
const pendingWrites = new Map<string, () => void>();
let flushListenerInstalled = false;

function flushAllPendingWrites(): void {
  if (pendingWrites.size === 0) return;
  const fns = Array.from(pendingWrites.values());
  pendingWrites.clear();
  writeDebounceTimers.forEach((t) => clearTimeout(t));
  writeDebounceTimers.clear();
  for (const fn of fns) {
    try {
      fn();
    } catch {
      // ignore
    }
  }
}

function ensureFlushListener(): void {
  if (typeof window === "undefined" || flushListenerInstalled) return;
  flushListenerInstalled = true;
  window.addEventListener("pagehide", flushAllPendingWrites);
  window.addEventListener("beforeunload", flushAllPendingWrites);
}

const DEMO_SEED_IDS = new Set([
  "seed-project-01",
  "seed-proj-01",
  "seed-board-01",
  "seed-board-02",
  "card-1",
  "card-2",
  "card-3",
  "proj-1",
  "proj-2",
  "ev-1",
  "ev-2",
  "ev-3",
  "task-1",
  "task-2",
  "task-3",
  "card-seed-1",
  "card-seed-2",
  "goal-emergency",
  "goal-macbook",
  "h1",
  "h2",
  "h3",
  "h4",
  "h5",
  "c1",
  "c2",
  "c3",
  "c4",
  "nb-1",
  "nb-2",
  "nb-3",
  "nb-4",
  "note-1",
  "note-2",
  "note-3",
  "note-4",
  "vault-1",
  "vault-2",
  "vault-3",
  "vault-4",
  "vault-5",
  "vault-6",
]);

/**
 * Strictly read-only peek into in-memory cache or localStorage.
 * NEVER writes `fallback` into cache or localStorage, preventing cross-module
 * lookups (NotificationCenter, CommandPalette, Backup) from wiping unvisited module seeds.
 */
export function peekStoredItem<T>(storageKey: string, fallback: T): T {
  if (typeof window === "undefined") {
    return fallback;
  }

  ensureLegacyDemoDataPurgedOnce();
  const fullKey = STORAGE_PREFIX + storageKey;
  if (inMemoryCache.has(fullKey)) {
    const cached = inMemoryCache.get(fullKey);
    if (cached === null && fallback !== null) return fallback;
    return cached as T;
  }

  try {
    const raw = localStorage.getItem(fullKey);
    if (raw !== null && raw !== "undefined" && raw !== "null") {
      const parsed = JSON.parse(raw) as T;
      if (parsed === null && fallback !== null) return fallback;
      return parsed;
    }
  } catch {
    // ignore parse errors on peek
  }

  return fallback;
}

/**
 * Retrieve stored item from in-memory cache or localStorage or initialize with seed data.
 */
export function getStoredItem<T>(storageKey: string, initialSeedData: T | (() => T)): T {
  if (typeof window === "undefined") {
    return typeof initialSeedData === "function" ? (initialSeedData as () => T)() : initialSeedData;
  }

  ensureLegacyDemoDataPurgedOnce();
  const fullKey = STORAGE_PREFIX + storageKey;
  const blankModeActive = isWorkspaceBlankMode();

  // Instant in-memory cache check
  if (inMemoryCache.has(fullKey)) {
    const cached = inMemoryCache.get(fullKey) as T;
    if (cached === null && initialSeedData !== null) {
      inMemoryCache.delete(fullKey);
    } else {
      if (
        blankModeActive &&
        Array.isArray(cached) &&
        cached.length > 0 &&
        cached.every((item: any) => item && typeof item.id === "string" && DEMO_SEED_IDS.has(item.id))
      ) {
        const emptyArr = [] as unknown as T;
        inMemoryCache.set(fullKey, emptyArr);
        try {
          localStorage.setItem(fullKey, JSON.stringify([]));
        } catch {
          // ignore
        }
        return emptyArr;
      }
      return cached;
    }
  }

  try {
    const raw = localStorage.getItem(fullKey);
    if (raw !== null && raw !== "undefined" && raw !== "null") {
      const parsed = JSON.parse(raw) as T;
      if (parsed !== null || initialSeedData === null) {
        if (
          blankModeActive &&
          Array.isArray(parsed) &&
          parsed.length > 0 &&
          parsed.every((item: any) => item && typeof item.id === "string" && DEMO_SEED_IDS.has(item.id))
        ) {
          const emptyArr = [] as unknown as T;
          inMemoryCache.set(fullKey, emptyArr);
          localStorage.setItem(fullKey, JSON.stringify([]));
          return emptyArr;
        }
        inMemoryCache.set(fullKey, parsed);
        return parsed;
      }
    }
  } catch (e) {
    console.warn(`[LocalPersistence] Failed to parse ${fullKey}:`, e);
  }

  // If in blank mode and key is uninitialized:
  // if initialSeedData produces an array, return [] as default blank state
  if (blankModeActive) {
    const seed = typeof initialSeedData === "function" ? (initialSeedData as () => T)() : initialSeedData;
    const blankValue = (Array.isArray(seed) ? [] : seed) as T;
    inMemoryCache.set(fullKey, blankValue);
    try {
      localStorage.setItem(fullKey, JSON.stringify(blankValue));
      mirrorToDexie(storageKey, blankValue);
    } catch (e) {
      console.warn(`[LocalPersistence] Failed to write blank ${fullKey}:`, e);
    }
    return blankValue;
  }

  // Fallback: evaluate initialSeedData and persist for future reads
  const seed = typeof initialSeedData === "function" ? (initialSeedData as () => T)() : initialSeedData;
  inMemoryCache.set(fullKey, seed);

  try {
    localStorage.setItem(fullKey, JSON.stringify(seed));
    mirrorToDexie(storageKey, seed);
  } catch (e) {
    console.warn(`[LocalPersistence] Failed to write initial seed ${fullKey}:`, e);
  }
  return seed;
}

/**
 * Utility to deduplicate an array of objects by their `id` property.
 */
export function dedupeById<T extends { id: string }>(items: T[]): T[] {
  if (!Array.isArray(items)) return [];
  const seen = new Set<string>();
  return items.filter((item) => {
    if (!item || !item.id || seen.has(item.id)) return false;
    seen.add(item.id);
    return true;
  });
}

/**
 * Write item with in-memory immediacy, 300ms disk debounce (flushed on pagehide), and deferred update notifications.
 */
export function setStoredItem<T>(
  storageKey: string,
  value: T,
  immediate = false,
  sourceId?: string
): void {
  if (typeof window === "undefined") return;
  ensureFlushListener();

  const fullKey = STORAGE_PREFIX + storageKey;
  inMemoryCache.set(fullKey, value);

  const doWrite = () => {
    try {
      localStorage.setItem(fullKey, JSON.stringify(value));
      mirrorToDexie(storageKey, value);
    } catch (e) {
      console.error(`[LocalPersistence] Failed to set ${fullKey}:`, e);
    }
  };

  if (immediate) {
    if (writeDebounceTimers.has(fullKey)) {
      clearTimeout(writeDebounceTimers.get(fullKey)!);
      writeDebounceTimers.delete(fullKey);
    }
    pendingWrites.delete(fullKey);
    doWrite();
  } else {
    if (writeDebounceTimers.has(fullKey)) {
      clearTimeout(writeDebounceTimers.get(fullKey)!);
    }
    pendingWrites.set(fullKey, doWrite);
    const timer = setTimeout(() => {
      writeDebounceTimers.delete(fullKey);
      pendingWrites.delete(fullKey);
      doWrite();
    }, 300);
    writeDebounceTimers.set(fullKey, timer);
  }

  // Defer cross-component event dispatch via microtask so it never fires synchronously inside a React state updater
  queueMicrotask(() => {
    if (typeof window !== "undefined") {
      window.dispatchEvent(
        new CustomEvent(EVENT_UPDATE, {
          detail: { key: storageKey, sourceId },
        })
      );
    }
  });
}

/**
 * Remove a specific key from localStorage.
 */
export function removeStoredItem(storageKey: string): void {
  if (typeof window === "undefined") return;
  const fullKey = STORAGE_PREFIX + storageKey;
  inMemoryCache.delete(fullKey);
  if (writeDebounceTimers.has(fullKey)) {
    clearTimeout(writeDebounceTimers.get(fullKey)!);
    writeDebounceTimers.delete(fullKey);
  }
  pendingWrites.delete(fullKey);
  localStorage.removeItem(fullKey);
  queueMicrotask(() => {
    if (typeof window !== "undefined") {
      window.dispatchEvent(
        new CustomEvent(EVENT_UPDATE, {
          detail: { key: storageKey },
        })
      );
    }
  });
}

/**
 * Append or prepend an item to a stored array.
 */
export function appendStoredItem<T>(storageKey: string, item: T, prepend = true): void {
  const current = getStoredItem<T[]>(storageKey, []);
  const updated = prepend ? [item, ...current] : [...current, item];
  setStoredItem(storageKey, updated);
}

/**
 * Update an item in a stored array by ID.
 */
export function updateStoredItem<T extends { id: string }>(
  storageKey: string,
  id: string,
  updates: Partial<T>
): void {
  const current = getStoredItem<T[]>(storageKey, []);
  const updated = current.map((item) => (item.id === id ? { ...item, ...updates } : item));
  setStoredItem(storageKey, updated);
}

/**
 * Delete an item from a stored array by ID.
 */
export function deleteStoredItem<T extends { id: string }>(storageKey: string, id: string): void {
  const current = getStoredItem<T[]>(storageKey, []);
  const updated = current.filter((item) => item.id !== id);
  setStoredItem(storageKey, updated);
}

async function clearAllDexieTables(): Promise<void> {
  if (typeof window === "undefined" || !db) return;
  await Promise.allSettled([
    db.cards.clear(),
    db.tasks.clear(),
    db.transactions.clear(),
    db.notes.clear(),
    db.habit_logs.clear(),
    db.sync_queue.clear(),
  ]);
}

/**
 * Clears all cached localStorage keys and IndexedDB tables (e.g. on logout in production).
 */
export async function clearAllLocalUserCache(): Promise<void> {
  if (typeof window === "undefined") return;
  inMemoryCache.clear();
  writeDebounceTimers.forEach((t) => clearTimeout(t));
  writeDebounceTimers.clear();
  pendingWrites.clear();

  const keysToRemove: string[] = [];
  for (let i = 0; i < localStorage.length; i++) {
    const key = localStorage.key(i);
    if (key && key.startsWith(STORAGE_PREFIX)) {
      keysToRemove.push(key);
    }
  }
  keysToRemove.forEach((k) => localStorage.removeItem(k));
  try {
    const alertKeys: string[] = [];
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (k && (k === "workspace_os_read_alert_ids" || k.startsWith("workspace_os_read_alert_ids:"))) {
        alertKeys.push(k);
      }
    }
    alertKeys.forEach((k) => localStorage.removeItem(k));
    localStorage.removeItem("workspace_os_focus_studio_prefs_v1");
    localStorage.removeItem("workspace_os_ambient_audio_v1");
    sessionStorage.removeItem("workspace_os_active_pomodoro_v1");
  } catch {
    // ignore
  }
  try {
    if ("caches" in window) {
      const cacheNames = await window.caches.keys();
      await Promise.all(cacheNames.map((name) => window.caches.delete(name)));
    }
  } catch {
    // ignore cache storage errors
  }
  await clearAllDexieTables();
}

/**
 * Wipe out all demo/existing projects, boards, lists, cards, and modules
 * to a completely blank slate.
 */
export async function clearAllWorkspaceToBlank(): Promise<void> {
  if (typeof window === "undefined") return;

  setWorkspaceBlankMode(true);

  inMemoryCache.clear();
  writeDebounceTimers.forEach((t) => clearTimeout(t));
  writeDebounceTimers.clear();
  pendingWrites.clear();

  // Explicitly write empty arrays to all known user-data array storage keys
  // (Keep FINANCE_CATEGORIES intact so Blank Slate users still have system categories)
  const arrayKeys = [
    DEMO_STORAGE_KEYS.BOARDS_PROJECTS,
    DEMO_STORAGE_KEYS.BOARDS_BOARDS,
    DEMO_STORAGE_KEYS.BOARDS_LISTS,
    DEMO_STORAGE_KEYS.BOARDS_CARDS,
    DEMO_STORAGE_KEYS.BOARDS_LABELS,
    DEMO_STORAGE_KEYS.BOARDS_MEMBERS,
    DEMO_STORAGE_KEYS.CALENDAR_PROJECTS,
    DEMO_STORAGE_KEYS.CALENDAR_EVENTS,
    DEMO_STORAGE_KEYS.CALENDAR_TASKS,
    DEMO_STORAGE_KEYS.CALENDAR_CARDS,
    DEMO_STORAGE_KEYS.FINANCE_WALLETS,
    DEMO_STORAGE_KEYS.FINANCE_TRANSACTIONS,
    DEMO_STORAGE_KEYS.FINANCE_SPLITS,
    DEMO_STORAGE_KEYS.FINANCE_SUBSCRIPTIONS,
    DEMO_STORAGE_KEYS.FINANCE_SAVINGS_GOALS,
    DEMO_STORAGE_KEYS.HABITS_LIST,
    DEMO_STORAGE_KEYS.CRM_CONTACTS,
    DEMO_STORAGE_KEYS.NOTES_NOTEBOOKS,
    DEMO_STORAGE_KEYS.NOTES_LIST,
    DEMO_STORAGE_KEYS.VAULT_ITEMS,
    DEMO_STORAGE_KEYS.POMODORO_DISTRACTIONS,
    DEMO_STORAGE_KEYS.FOCUS_MICROSTEPS,
  ];

  for (const k of arrayKeys) {
    const fullKey = STORAGE_PREFIX + k;
    try {
      localStorage.setItem(fullKey, JSON.stringify([]));
      inMemoryCache.set(fullKey, []);
    } catch {
      // ignore
    }
  }

  // Also clear object-type demo caches like Pomodoro analytics & Vault demo secrets
  try {
    localStorage.removeItem(STORAGE_PREFIX + DEMO_STORAGE_KEYS.POMODORO_ANALYTICS);
    localStorage.removeItem(STORAGE_PREFIX + DEMO_STORAGE_KEYS.POMODORO_SETTINGS);
    localStorage.removeItem("workspace_os_focus_studio_prefs_v1");
    localStorage.removeItem("workspace_os_ambient_audio_v1");
    const vaultSecretsKey = STORAGE_PREFIX + DEMO_STORAGE_KEYS.VAULT_SECRETS;
    localStorage.setItem(vaultSecretsKey, JSON.stringify({}));
    inMemoryCache.set(vaultSecretsKey, {});
  } catch {
    // ignore
  }

  // Await Dexie table clears before caller reloads
  await clearAllDexieTables();

  // Notify all active listeners to refresh to blank
  window.dispatchEvent(new CustomEvent(EVENT_BLANK));
  window.dispatchEvent(new CustomEvent(EVENT_UPDATE, { detail: { key: "all" } }));
}

/**
 * Reset all demo storage keys and notify all active listeners to re-seed.
 */
export async function resetAllWorkspaceDemoData(): Promise<void> {
  if (typeof window === "undefined") return;

  setWorkspaceBlankMode(false);
  await clearAllLocalUserCache();

  // Notify all active components to re-initialize with fresh seed data
  window.dispatchEvent(new CustomEvent(EVENT_RESET));
}

/**
 * Get statistics of currently stored demo items.
 */
export function getStoredDemoDataStats(): { keyCount: number; approxBytes: number } {
  if (typeof window === "undefined") return { keyCount: 0, approxBytes: 0 };

  let count = 0;
  let bytes = 0;

  for (let i = 0; i < localStorage.length; i++) {
    const key = localStorage.key(i);
    if (key && key.startsWith(STORAGE_PREFIX)) {
      count++;
      const val = localStorage.getItem(key) || "";
      bytes += key.length * 2 + val.length * 2;
    }
  }

  return { keyCount: count, approxBytes: bytes };
}

/**
 * React Hook: useLocalPersistentState
 * Provides stateful persistence backed by in-memory cache, debounced localStorage, and Dexie.js.
 * Automatically synchronizes changes across tabs and survives F5 page refreshes without infinite loops.
 */
export function useLocalPersistentState<T>(
  storageKey: string,
  initialSeedData: T | (() => T)
): [T, React.Dispatch<React.SetStateAction<T>>, () => void] {
  const instanceId = useRef(
    typeof crypto !== "undefined" && crypto.randomUUID
      ? crypto.randomUUID()
      : Math.random().toString(36).slice(2)
  );

  const initialSeedRef = useRef(initialSeedData);
  initialSeedRef.current = initialSeedData;

  const getSeed = useCallback(() => {
    const raw = initialSeedRef.current;
    return typeof raw === "function" ? (raw as () => T)() : raw;
  }, []);

  // Always initialize with initialSeedData first for 100% SSR safety and 0 hydration mismatch
  const [state, setStateInternal] = useState<T>(() => {
    return typeof initialSeedData === "function" ? (initialSeedData as () => T)() : initialSeedData;
  });

  const stateRef = useRef<T>(state);
  stateRef.current = state;

  useEffect(() => {
    if (typeof window === "undefined") return;

    ensureLegacyDemoDataPurgedOnce();
    // Safely hydrate from localStorage on client mount (runs once per storageKey)
    const stored = getStoredItem<T>(storageKey, getSeed);
    stateRef.current = stored;
    setStateInternal(stored);

    // Handler when user triggers "Khôi phục dữ liệu mẫu"
    const handleReset = () => {
      const freshSeed = getSeed();
      setStoredItem(storageKey, freshSeed, true, instanceId.current);
      stateRef.current = freshSeed;
      setStateInternal(freshSeed);
    };

    // Handler when user triggers "Xóa trắng"
    const handleBlank = () => {
      const storedBlank = getStoredItem<T>(storageKey, getSeed);
      stateRef.current = storedBlank;
      setStateInternal(storedBlank);
    };

    // Handler for updates from other components
    const handleCustomUpdate = (e: Event) => {
      const customEvent = e as CustomEvent<{ key?: string; sourceId?: string }>;
      if (customEvent.detail?.sourceId === instanceId.current) return;
      const eventKey = customEvent.detail?.key;
      if (
        !customEvent.detail ||
        eventKey === storageKey ||
        eventKey === "all" ||
        eventKey === "blank_mode"
      ) {
        const latest = getStoredItem<T>(storageKey, getSeed);
        stateRef.current = latest;
        setStateInternal(latest);
      }
    };

    // Handler for cross-window / cross-tab storage changes
    const handleStorage = (e: StorageEvent) => {
      if (e.key === STORAGE_PREFIX + storageKey && e.newValue) {
        try {
          const parsed = JSON.parse(e.newValue);
          inMemoryCache.set(e.key, parsed);
          stateRef.current = parsed;
          setStateInternal(parsed);
        } catch {
          // Ignore
        }
      }
    };

    window.addEventListener(EVENT_RESET, handleReset);
    window.addEventListener(EVENT_BLANK, handleBlank);
    window.addEventListener(EVENT_UPDATE, handleCustomUpdate);
    window.addEventListener("storage", handleStorage);

    return () => {
      window.removeEventListener(EVENT_RESET, handleReset);
      window.removeEventListener(EVENT_BLANK, handleBlank);
      window.removeEventListener(EVENT_UPDATE, handleCustomUpdate);
      window.removeEventListener("storage", handleStorage);
    };
  }, [storageKey, getSeed]);

  // Persistent state setter (keeps side effects strictly outside React's state updater)
  const setState: React.Dispatch<React.SetStateAction<T>> = useCallback(
    (action) => {
      const prevState = stateRef.current;
      const nextState =
        typeof action === "function" ? (action as (prev: T) => T)(prevState) : action;
      stateRef.current = nextState;
      setStateInternal(nextState);
      setStoredItem(storageKey, nextState, false, instanceId.current);
    },
    [storageKey]
  );

  // Reset this specific key back to seed
  const resetKey = useCallback(() => {
    const freshSeed = getSeed();
    setStoredItem(storageKey, freshSeed, true, instanceId.current);
    stateRef.current = freshSeed;
    setStateInternal(freshSeed);
  }, [storageKey, getSeed]);

  return [state, setState, resetKey];
}
