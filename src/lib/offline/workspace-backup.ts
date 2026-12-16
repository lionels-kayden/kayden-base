"use client";

import {
  DEMO_STORAGE_KEYS,
  EVENT_UPDATE,
  STORAGE_PREFIX,
  peekStoredItem,
  setStoredItem,
  setWorkspaceBlankMode,
} from "./local-persistence";
import { NoteWithDetails } from "@/types/database.types";
import { format } from "date-fns";

export interface WorkspaceBackupPayload {
  schemaVersion: "2.0";
  exportedAt: string;
  mode: "local_demo" | "supabase";
  data: Record<string, unknown>;
  meta?: {
    skippedLockedModules?: string[];
    failedModules?: string[];
  };
}

// Security: Never include plaintext `VAULT_SECRETS` (`vault_demo_secrets`) in unencrypted JSON backups.
const KNOWN_BACKUP_KEYS: readonly string[] = Array.from(
  new Set([...Object.values(DEMO_STORAGE_KEYS), "finance_savings_goals"])
).filter((key) => key !== DEMO_STORAGE_KEYS.VAULT_SECRETS);

export function downloadTextFile(
  content: string,
  filename: string,
  mimeType = "application/json;charset=utf-8"
): void {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/**
 * Collects all known Local Demo Workspace tables into a structured v2.0 JSON backup.
 * Uses strictly read-only `peekStoredItem` so unvisited tables are NEVER overwritten with null.
 */
export function buildLocalWorkspaceBackupJson(): WorkspaceBackupPayload {
  const data: Record<string, unknown> = {};
  for (const key of KNOWN_BACKUP_KEYS) {
    const val = peekStoredItem<unknown>(key, null);
    if (val !== null) {
      data[key] = val;
    }
  }
  return {
    schemaVersion: "2.0",
    exportedAt: new Date().toISOString(),
    mode: "local_demo",
    data,
  };
}

/**
 * Validates and parses an uploaded JSON backup strictly against known storage keys.
 */
export function parseAndValidateWorkspaceBackup(rawJson: string): {
  valid: boolean;
  payload?: WorkspaceBackupPayload;
  tableCount?: number;
  error?: string;
} {
  try {
    const parsed = JSON.parse(rawJson);
    if (
      !parsed ||
      typeof parsed !== "object" ||
      Array.isArray(parsed) ||
      !parsed.data ||
      typeof parsed.data !== "object" ||
      Array.isArray(parsed.data)
    ) {
      return { valid: false, error: "Cấu trúc tệp sao lưu không hợp lệ (thiếu trường data)." };
    }
    const allowedSet = new Set(KNOWN_BACKUP_KEYS);
    const sanitizedData: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(parsed.data as Record<string, unknown>)) {
      if (!allowedSet.has(k)) continue;
      if (v === undefined || (typeof v !== "object" || v === null)) {
        return {
          valid: false,
          error: `Dữ liệu bảng "${k}" trong tệp sao lưu không hợp lệ.`,
        };
      }
      sanitizedData[k] = v;
    }
    const tableCount = Object.keys(sanitizedData).length;
    if (tableCount === 0) {
      return { valid: false, error: "Tệp sao lưu không chứa bảng dữ liệu Kayden Base hợp lệ nào." };
    }
    return {
      valid: true,
      tableCount,
      payload: {
        schemaVersion: "2.0",
        exportedAt: typeof parsed.exportedAt === "string" ? parsed.exportedAt : new Date().toISOString(),
        mode: parsed.mode === "supabase" ? "supabase" : "local_demo",
        data: sanitizedData,
      },
    };
  } catch {
    return { valid: false, error: "Không thể đọc tệp JSON. Vui lòng kiểm tra định dạng tệp." };
  }
}

/**
 * Restores a validated backup into local workspace persistence.
 */
export function restoreLocalWorkspaceBackup(payload: WorkspaceBackupPayload): number {
  setWorkspaceBlankMode(false);
  let restoredCount = 0;
  for (const [key, value] of Object.entries(payload.data)) {
    if (!KNOWN_BACKUP_KEYS.includes(key)) continue;
    setStoredItem(key, value, true);
    restoredCount++;
  }
  if (typeof window !== "undefined") {
    window.dispatchEvent(new CustomEvent(EVENT_UPDATE, { detail: { key: "backup_restore" } }));
  }
  return restoredCount;
}

/**
 * Bundles Second Brain notes into a single readable Markdown export file.
 */
export function buildSecondBrainMarkdownBundle(notes: NoteWithDetails[]): string {
  const header = [
    `# Second Brain Export — Kayden Base`,
    `> Xuất lúc: ${format(new Date(), "HH:mm dd/MM/yyyy")} • Tổng cộng: ${notes.length} ghi chú`,
    "",
    "---",
    "",
  ].join("\n");

  const body = notes
    .map((n, idx) => {
      const meta = [
        `<!-- Note ${idx + 1}: ${n.id} -->`,
        `## ${n.title || "Ghi chú không tiêu đề"}`,
        `- **Loại:** ${n.note_type}`,
        n.tags?.length ? `- **Tags:** ${n.tags.map((t) => `#${t}`).join(" ")}` : null,
        n.source_url ? `- **Nguồn:** ${n.source_url}` : null,
        `- **Cập nhật:** ${n.updated_at}`,
        "",
        n.content || "",
        "",
        "---",
        "",
      ]
        .filter((line) => line !== null)
        .join("\n");
      return meta;
    })
    .join("\n");

  return header + body;
}

export function getWorkspaceBackupStats(): { keys: string[]; totalBytes: number } {
  if (typeof window === "undefined") return { keys: [], totalBytes: 0 };
  const foundKeys: string[] = [];
  let totalBytes = 0;
  for (const k of KNOWN_BACKUP_KEYS) {
    const raw = localStorage.getItem(STORAGE_PREFIX + k);
    if (raw) {
      foundKeys.push(k);
      totalBytes += raw.length * 2;
    }
  }
  return { keys: foundKeys, totalBytes };
}
