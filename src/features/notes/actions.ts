"use server";

import { revalidatePath } from "next/cache";
import { after } from "next/server";
import { createClient, createAdminClient } from "@/lib/supabase/server";
import { isLocalDemoMode } from "@/lib/demo-mode";
import {
  CreateNotebookInput,
  createNotebookSchema,
  UpdateNotebookInput,
  updateNotebookSchema,
  CreateNoteInput,
  createNoteSchema,
  UpdateNoteInput,
  updateNoteSchema,
  WebClipperInput,
  webClipperSchema,
  RagQueryInput,
  ragQuerySchema,
  CreateAttachmentInput,
  createAttachmentSchema,
} from "./schemas";
import {
  Notebook,
  NotebookWithNotesCount,
  Note,
  NoteWithDetails,
  NoteAttachment,
  RagCitation,
  KanbanCard,
  CRMContact,
  Transaction,
  NoteType,
} from "@/types/database.types";
import { getAIModel, getEmbeddingModel, logTokenUsage } from "@/lib/ai/gateway";
import { decryptSecret } from "@/lib/security/crypto";
import { isModuleLockedForUser } from "@/lib/security/module-lock";
import { uuidSchema, formatActionError } from "@/lib/security/validators";
import { embed, generateText } from "ai";
import { google } from "googleapis";
import dns from "node:dns/promises";
import http from "node:http";
import https from "node:https";
import net from "node:net";

function sanitizePostgrestTerm(raw: string): string {
  return raw
    .replace(/[,()%*\\"'`]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function extractSearchTokens(rawQuery: string): string[] {
  const stopWords = new Set([
    "là", "gì", "của", "và", "các", "những", "cho", "về", "với", "trong", "đã", "có",
    "tôi", "bạn", "hãy", "tìm", "lại", "tóm", "tắt", "tổng", "hợp", "nào", "này", "khi",
    "được", "đến", "liên", "quan", "the", "and", "for", "with", "what", "about",
  ]);
  const cleaned = sanitizePostgrestTerm(rawQuery).toLowerCase();
  const tokens = cleaned
    .split(/\s+/)
    .filter((w) => w.length >= 2 && !stopWords.has(w));
  const unique = Array.from(new Set(tokens));
  if (unique.length > 0) return unique.slice(0, 5);
  return cleaned ? [cleaned] : [];
}

function isPrivateOrReservedIp(rawIp: string): boolean {
  const ip = rawIp.split("%")[0].trim();
  const lower = ip.toLowerCase();
  if (lower.startsWith("::ffff:")) {
    const v4Part = ip.slice(7);
    if (net.isIPv4(v4Part)) return isPrivateOrReservedIp(v4Part);
    const hexMatch = /^([0-9a-f]{1,4}):([0-9a-f]{1,4})$/i.exec(v4Part);
    if (hexMatch) {
      const hi = parseInt(hexMatch[1], 16);
      const lo = parseInt(hexMatch[2], 16);
      return isPrivateOrReservedIp(
        `${(hi >> 8) & 0xff}.${hi & 0xff}.${(lo >> 8) & 0xff}.${lo & 0xff}`
      );
    }
  }
  const ipVersion = net.isIP(ip);
  if (ipVersion === 4) {
    const parts = ip.split(".").map((p) => Number(p));
    if (parts.length !== 4 || parts.some((n) => Number.isNaN(n))) return true;
    const [a, b, c] = parts;
    if (a === 0 || a === 10 || a === 127) return true;
    if (a === 169 && b === 254) return true; // Link-local / Cloud metadata
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 192 && b === 0 && (c === 0 || c === 2)) return true;
    if (a === 198 && (b === 18 || b === 19 || (b === 51 && c === 100))) return true;
    if (a === 203 && b === 0 && c === 113) return true;
    if (a === 100 && b >= 64 && b <= 127) return true; // CGNAT
    if (a >= 224) return true; // Multicast / reserved
    return false;
  }
  if (ipVersion === 6) {
    if (
      lower === "::1" ||
      lower === "::" ||
      lower === "0:0:0:0:0:0:0:1" ||
      lower === "0:0:0:0:0:0:0:0"
    ) {
      return true;
    }
    if (
      /^f[cd]/i.test(lower) ||
      /^fe[89ab]/i.test(lower) ||
      /^ff/i.test(lower) ||
      lower.startsWith("2001:db8:") ||
      lower.startsWith("2001:0:") ||
      lower.startsWith("2002:") ||
      lower.startsWith("100::")
    ) {
      return true;
    }
    return false;
  }
  return true;
}

interface VerifiedTargetUrl {
  url: URL;
  address: string;
  family: 4 | 6;
}

async function assertSafePublicHttpUrl(rawUrl: string): Promise<VerifiedTargetUrl> {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new Error("URL không hợp lệ.");
  }

  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw new Error("Chỉ hỗ trợ giao thức HTTP hoặc HTTPS.");
  }

  const host = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, "");
  if (
    !host ||
    host === "localhost" ||
    host.endsWith(".localhost") ||
    host.endsWith(".local") ||
    host.endsWith(".internal") ||
    host === "metadata.google.internal"
  ) {
    throw new Error("URL trỏ đến địa chỉ nội bộ không được phép truy cập.");
  }

  const ipVer = net.isIP(host);
  if (ipVer === 4 || ipVer === 6) {
    if (isPrivateOrReservedIp(host)) {
      throw new Error("Địa chỉ IP nội bộ hoặc riêng tư không được phép truy cập.");
    }
    return { url: parsed, address: host, family: ipVer };
  }

  const resolved = await dns.lookup(host, { all: true });
  if (!resolved || resolved.length === 0) {
    throw new Error("Không thể phân giải tên miền của URL.");
  }

  for (const record of resolved) {
    if (isPrivateOrReservedIp(record.address)) {
      throw new Error("Tên miền trỏ đến địa chỉ mạng nội bộ không được phép truy cập.");
    }
  }

  const primary = resolved[0];
  return {
    url: parsed,
    address: primary.address,
    family: primary.family === 6 ? 6 : 4,
  };
}

function requestWithPinnedIp(
  target: VerifiedTargetUrl,
  maxBytes: number
): Promise<{ statusCode: number; location?: string; body: string }> {
  return new Promise((resolve, reject) => {
    const transport = target.url.protocol === "https:" ? https : http;
    const req = transport.request(
      {
        protocol: target.url.protocol,
        hostname: target.url.hostname,
        port: target.url.port || (target.url.protocol === "https:" ? 443 : 80),
        path: `${target.url.pathname}${target.url.search}`,
        method: "GET",
        headers: {
          Host: target.url.host,
          "User-Agent":
            "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36",
          Accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
        },
        lookup: (_hostname, _opts, cb) => {
          cb(null, target.address, target.family);
        },
        timeout: 8000,
      },
      (res) => {
        const statusCode = res.statusCode ?? 0;
        const locationHeader = res.headers.location;
        if (statusCode >= 300 && statusCode < 400 && locationHeader) {
          res.resume();
          resolve({ statusCode, location: locationHeader, body: "" });
          return;
        }
        if (statusCode < 200 || statusCode >= 300) {
          res.resume();
          resolve({ statusCode, body: "" });
          return;
        }

        const chunks: Buffer[] = [];
        let totalBytes = 0;
        let finished = false;
        const finalize = () => {
          if (finished) return;
          finished = true;
          resolve({
            statusCode,
            body: Buffer.concat(chunks).toString("utf-8"),
          });
        };

        res.on("data", (chunk: Buffer) => {
          const remaining = maxBytes - totalBytes;
          if (remaining <= 0) {
            res.destroy();
            finalize();
            return;
          }
          const slice = chunk.byteLength > remaining ? chunk.subarray(0, remaining) : chunk;
          chunks.push(slice);
          totalBytes += slice.byteLength;
          if (totalBytes >= maxBytes) {
            res.destroy();
            finalize();
          }
        });
        res.on("end", finalize);
        res.on("error", (err) => {
          if (!finished) {
            finished = true;
            reject(err);
          }
        });
      }
    );

    req.on("timeout", () => {
      req.destroy(new Error("Quá thời gian kết nối URL."));
    });
    req.on("error", reject);
    req.end();
  });
}

async function fetchSafeHtmlWithLimit(
  initialUrl: string,
  maxBytes = 2 * 1024 * 1024,
  maxRedirects = 3
): Promise<string | null> {
  let currentUrl = initialUrl;

  for (let hop = 0; hop <= maxRedirects; hop++) {
    const safeTarget = await assertSafePublicHttpUrl(currentUrl);
    const res = await requestWithPinnedIp(safeTarget, maxBytes);

    if (res.statusCode >= 300 && res.statusCode < 400) {
      if (!res.location || hop === maxRedirects) return null;
      currentUrl = new URL(res.location, safeTarget.url).toString();
      continue;
    }

    if (res.statusCode < 200 || res.statusCode >= 300) return null;
    return res.body;
  }

  return null;
}

async function computeNoteEmbeddingVector(
  userId: string,
  title: string,
  content: string
): Promise<number[] | null> {
  try {
    const resolved = await getEmbeddingModel(userId);
    if (!resolved) return null;
    const inputText = `${title}\n\n${content}`.trim().slice(0, 8000);
    if (!inputText) return null;

    const { embedding, usage } = await embed({
      model: resolved.model,
      value: inputText,
    });

    if (usage?.tokens) {
      await logTokenUsage({
        userId,
        provider: resolved.provider,
        model: resolved.modelId,
        promptTokens: usage.tokens,
        completionTokens: 0,
        taskType: "embedding",
      });
    }

    if (Array.isArray(embedding) && embedding.length === resolved.dimensions) {
      return embedding;
    }
    return null;
  } catch (err) {
    console.warn("[NotesActions] Embedding generation skipped:", err);
    return null;
  }
}

// =============================================================================
// 1. NOTEBOOK ACTIONS
// =============================================================================

export async function getNotebooksAction(): Promise<{
  success: boolean;
  notebooks?: NotebookWithNotesCount[];
  error?: string;
}> {
  if (isLocalDemoMode()) {
    return { success: true, notebooks: [] };
  }

  try {
    const supabase = await createClient();
    const {
      data: { user },
      error: userError,
    } = await supabase.auth.getUser();

    if (userError || !user) {
      if (process.env.NEXT_PUBLIC_LOCAL_DEMO_MODE === "true") {
        return { success: true, notebooks: [] };
      }
      return { success: false, error: "Bạn chưa đăng nhập." };
    }

    const { data: notebooks, error } = await supabase
      .from("notebooks")
      .select("*")
      .eq("user_id", user.id)
      .order("is_default", { ascending: false })
      .order("name", { ascending: true });

    if (error) {
      return { success: false, error: error.message };
    }

    // Count notes per notebook
    const { data: noteCounts, error: countError } = await supabase
      .from("notes")
      .select("notebook_id")
      .eq("user_id", user.id)
      .eq("is_archived", false);

    const countMap: Record<string, number> = {};
    (noteCounts || []).forEach((n) => {
      if (n.notebook_id) {
        countMap[n.notebook_id] = (countMap[n.notebook_id] || 0) + 1;
      }
    });

    const result: NotebookWithNotesCount[] = (notebooks || []).map((nb) => ({
      ...nb,
      notes_count: countMap[nb.id] || 0,
    }));

    return { success: true, notebooks: result };
  } catch (err: any) {
    return { success: false, error: err.message || "Lỗi lấy danh sách sổ tay." };
  }
}

export async function createNotebookAction(
  rawInput: CreateNotebookInput
): Promise<{ success: boolean; notebook?: Notebook; error?: string }> {
  try {
    const validated = createNotebookSchema.parse(rawInput);
    const supabase = await createClient();
    const {
      data: { user },
      error: userError,
    } = await supabase.auth.getUser();

    if (userError || !user) {
      return { success: false, error: "Bạn chưa đăng nhập." };
    }

    const { data: newNotebook, error } = await supabase
      .from("notebooks")
      .insert({
        user_id: user.id,
        name: validated.name,
        icon: validated.icon,
        color: validated.color,
        is_default: validated.is_default,
      })
      .select()
      .single();

    if (error || !newNotebook) {
      return { success: false, error: error?.message || "Không thể tạo sổ tay." };
    }

    revalidatePath("/notes");
    return { success: true, notebook: newNotebook };
  } catch (err: unknown) {
    return { success: false, error: formatActionError(err, "Lỗi tạo sổ tay mới.") };
  }
}

export async function updateNotebookAction(
  rawInput: UpdateNotebookInput
): Promise<{ success: boolean; error?: string }> {
  try {
    const validated = updateNotebookSchema.parse(rawInput);
    const supabase = await createClient();
    const {
      data: { user },
      error: userError,
    } = await supabase.auth.getUser();

    if (userError || !user) {
      return { success: false, error: "Bạn chưa đăng nhập." };
    }

    const { error } = await supabase
      .from("notebooks")
      .update({
        ...(validated.name && { name: validated.name }),
        ...(validated.icon && { icon: validated.icon }),
        ...(validated.color && { color: validated.color }),
        ...(validated.is_default !== undefined && { is_default: validated.is_default }),
        updated_at: new Date().toISOString(),
      })
      .eq("id", validated.id)
      .eq("user_id", user.id);

    if (error) {
      return { success: false, error: error.message };
    }

    revalidatePath("/notes");
    return { success: true };
  } catch (err: unknown) {
    return { success: false, error: formatActionError(err, "Lỗi cập nhật sổ tay.") };
  }
}

export async function deleteNotebookAction(
  notebookId: string
): Promise<{ success: boolean; error?: string }> {
  try {
    const supabase = await createClient();
    const {
      data: { user },
      error: userError,
    } = await supabase.auth.getUser();

    if (userError || !user) {
      return { success: false, error: "Bạn chưa đăng nhập." };
    }

    const { error } = await supabase
      .from("notebooks")
      .delete()
      .eq("id", notebookId)
      .eq("user_id", user.id);

    if (error) {
      return { success: false, error: error.message };
    }

    revalidatePath("/notes");
    return { success: true };
  } catch (err: unknown) {
    return { success: false, error: formatActionError(err, "Lỗi xóa sổ tay.") };
  }
}

// =============================================================================
// 2. NOTE ACTIONS
// =============================================================================

export async function getNotesAction(filters?: {
  notebookId?: string;
  tag?: string;
  noteType?: string;
  isPinned?: boolean;
  includeArchived?: boolean;
  search?: string;
}): Promise<{
  success: boolean;
  notes?: NoteWithDetails[];
  error?: string;
}> {
  if (isLocalDemoMode()) {
    return { success: true, notes: [] };
  }

  try {
    const supabase = await createClient();
    const {
      data: { user },
      error: userError,
    } = await supabase.auth.getUser();

    if (userError || !user) {
      if (process.env.NEXT_PUBLIC_LOCAL_DEMO_MODE === "true") {
        return { success: true, notes: [] };
      }
      return { success: false, error: "Bạn chưa đăng nhập." };
    }

    let query = supabase
      .from("notes")
      .select(`
        *,
        notebook:notebooks (
          id,
          name,
          icon,
          color
        ),
        project:projects (
          id,
          name,
          color
        ),
        linked_card:cards (
          id,
          title
        ),
        linked_contact:crm_contacts (
          id,
          full_name
        ),
        attachments:note_attachments (*)
      `)
      .eq("user_id", user.id);

    if (!filters?.includeArchived) {
      query = query.eq("is_archived", false);
    }

    if (filters?.notebookId) {
      query = query.eq("notebook_id", filters.notebookId);
    }
    if (filters?.noteType) {
      query = query.eq("note_type", filters.noteType as NoteType);
    }
    if (filters?.isPinned !== undefined) {
      query = query.eq("is_pinned", filters.isPinned);
    }
    if (filters?.tag) {
      query = query.contains("tags", [filters.tag]);
    }
    if (filters?.search) {
      const safeSearch = sanitizePostgrestTerm(filters.search);
      if (safeSearch) {
        query = query.or(`title.ilike.%${safeSearch}%,content.ilike.%${safeSearch}%`);
      }
    }

    query = query
      .order("is_pinned", { ascending: false })
      .order("updated_at", { ascending: false });

    const { data: notes, error } = await query;

    if (error) {
      return { success: false, error: error.message };
    }

    return { success: true, notes: (notes || []) as unknown as NoteWithDetails[] };
  } catch (err: unknown) {
    return { success: false, error: formatActionError(err, "Lỗi lấy danh sách ghi chú.") };
  }
}

export async function saveNoteAction(
  rawInput: CreateNoteInput,
  noteId?: string
): Promise<{ success: boolean; note?: NoteWithDetails; error?: string }> {
  try {
    const validated = createNoteSchema.parse(rawInput);
    const supabase = await createClient();
    const {
      data: { user },
      error: userError,
    } = await supabase.auth.getUser();

    if (userError || !user) {
      return { success: false, error: "Bạn chưa đăng nhập." };
    }

    // Calculate word count
    const words = validated.content.trim() ? validated.content.trim().split(/\s+/).length : 0;
    // Generate automatic excerpt if not provided
    const cleanExcerpt =
      validated.excerpt ||
      validated.content
        .replace(/#+\s+/g, "")
        .replace(/[*_~`]/g, "")
        .slice(0, 160)
        .trim();

    const scheduleEmbeddingSync = (savedNoteId: string) => {
      after(async () => {
        try {
          const embeddingVector = await computeNoteEmbeddingVector(
            user.id,
            validated.title,
            validated.content
          );
          if (!embeddingVector) return;
          const adminSupabase = createAdminClient();
          await adminSupabase
            .from("notes")
            .update({ embedding: embeddingVector })
            .eq("id", savedNoteId)
            .eq("user_id", user.id);
        } catch (embErr) {
          console.warn("[NotesActions] Background embedding sync failed:", embErr);
        }
      });
    };

    if (noteId) {
      // Update existing (do NOT clobber attached_drive_file_ids unless explicitly provided)
      const { data: updated, error } = await supabase
        .from("notes")
        .update({
          title: validated.title,
          content: validated.content,
          excerpt: cleanExcerpt,
          notebook_id: validated.notebook_id || null,
          project_id: validated.project_id || null,
          linked_card_id: validated.linked_card_id || null,
          linked_contact_id: validated.linked_contact_id || null,
          note_type: validated.note_type,
          journal_date: validated.journal_date || null,
          source_url: validated.source_url || null,
          tags: validated.tags,
          is_pinned: validated.is_pinned,
          is_archived: validated.is_archived,
          word_count: words,
          updated_at: new Date().toISOString(),
          ...(validated.attached_drive_file_ids !== undefined
            ? { attached_drive_file_ids: validated.attached_drive_file_ids }
            : {}),
        })
        .eq("id", noteId)
        .eq("user_id", user.id)
        .select(`
          *,
          notebook:notebooks (
            id,
            name,
            icon,
            color
          ),
          project:projects (
            id,
            name,
            color
          ),
          linked_card:cards (
            id,
            title
          ),
          linked_contact:crm_contacts (
            id,
            full_name
          ),
          attachments:note_attachments (*)
        `)
        .single();

      if (error || !updated) {
        return { success: false, error: error?.message || "Không thể cập nhật ghi chú." };
      }

      scheduleEmbeddingSync(updated.id);
      revalidatePath("/notes");
      return { success: true, note: updated as unknown as NoteWithDetails };
    } else {
      // Create new
      const { data: created, error } = await supabase
        .from("notes")
        .insert({
          user_id: user.id,
          notebook_id: validated.notebook_id || null,
          project_id: validated.project_id || null,
          linked_card_id: validated.linked_card_id || null,
          linked_contact_id: validated.linked_contact_id || null,
          title: validated.title,
          content: validated.content,
          excerpt: cleanExcerpt,
          note_type: validated.note_type,
          journal_date: validated.journal_date || null,
          source_url: validated.source_url || null,
          tags: validated.tags,
          is_pinned: validated.is_pinned,
          is_archived: validated.is_archived,
          word_count: words,
          attached_drive_file_ids: validated.attached_drive_file_ids ?? [],
        })
        .select(`
          *,
          notebook:notebooks (
            id,
            name,
            icon,
            color
          ),
          project:projects (
            id,
            name,
            color
          ),
          linked_card:cards (
            id,
            title
          ),
          linked_contact:crm_contacts (
            id,
            full_name
          ),
          attachments:note_attachments (*)
        `)
        .single();

      if (error || !created) {
        return { success: false, error: error?.message || "Không thể lưu ghi chú." };
      }

      scheduleEmbeddingSync(created.id);
      revalidatePath("/notes");
      return { success: true, note: created as unknown as NoteWithDetails };
    }
  } catch (err: unknown) {
    return { success: false, error: formatActionError(err, "Lỗi lưu ghi chú.") };
  }
}

export async function deleteNoteAction(
  noteId: string,
  deleteFromDrive = false
): Promise<{ success: boolean; error?: string }> {
  try {
    uuidSchema.parse(noteId);
    const supabase = await createClient();
    const {
      data: { user },
      error: userError,
    } = await supabase.auth.getUser();

    if (userError || !user) {
      return { success: false, error: "Bạn chưa đăng nhập." };
    }

    // 1. Snapshot Google Drive attachment file IDs before cascade deletion
    const { data: attachments } = await supabase
      .from("note_attachments")
      .select("drive_file_id")
      .eq("note_id", noteId)
      .eq("user_id", user.id);

    // 2. Delete note from Supabase FIRST and verify 1 row was actually deleted (RLS + ownership check)
    const { data: deletedRows, error } = await supabase
      .from("notes")
      .delete()
      .eq("id", noteId)
      .eq("user_id", user.id)
      .select("id");

    if (error) {
      return { success: false, error: error.message };
    }
    if (!deletedRows || deletedRows.length === 0) {
      return {
        success: false,
        error: "Không tìm thấy ghi chú hoặc bạn không có quyền xóa.",
      };
    }

    // 3. Trash Drive files ONLY AFTER DB deletion is confirmed
    if (deleteFromDrive && attachments && attachments.length > 0) {
      const driveFileIds = attachments
        .map((a) => a.drive_file_id)
        .filter((id): id is string => Boolean(id));

      if (driveFileIds.length > 0) {
        try {
          const adminSupabase = createAdminClient();
          const { data: tokenRecord } = await adminSupabase
            .from("user_google_tokens")
            .select("encrypted_refresh_token")
            .eq("user_id", user.id)
            .eq("is_valid", true)
            .maybeSingle();

          if (tokenRecord) {
            const refreshToken = decryptSecret(
              tokenRecord.encrypted_refresh_token,
              `user_google_tokens:${user.id}`
            );
            const oauth2Client = new google.auth.OAuth2(
              process.env.GOOGLE_CLIENT_ID,
              process.env.GOOGLE_CLIENT_SECRET
            );
            oauth2Client.setCredentials({ refresh_token: refreshToken });
            const drive = google.drive({ version: "v3", auth: oauth2Client });

            for (const fileId of driveFileIds) {
              try {
                await drive.files.update({
                  fileId,
                  requestBody: { trashed: true },
                });
              } catch (driveErr) {
                console.warn(`[NotesActions] Failed to trash file ${fileId} on Drive:`, driveErr);
              }
            }
          }
        } catch (authErr) {
          console.warn("[NotesActions] Error authenticating with Drive:", authErr);
        }
      }
    }

    revalidatePath("/notes");
    return { success: true };
  } catch (err: unknown) {
    return { success: false, error: formatActionError(err, "Lỗi xóa ghi chú.") };
  }
}

export async function togglePinNoteAction(
  noteId: string,
  isPinned: boolean
): Promise<{ success: boolean; error?: string }> {
  try {
    const supabase = await createClient();
    const {
      data: { user },
      error: userError,
    } = await supabase.auth.getUser();

    if (userError || !user) {
      return { success: false, error: "Bạn chưa đăng nhập." };
    }

    const { error } = await supabase
      .from("notes")
      .update({ is_pinned: isPinned, updated_at: new Date().toISOString() })
      .eq("id", noteId)
      .eq("user_id", user.id);

    if (error) {
      return { success: false, error: error.message };
    }

    revalidatePath("/notes");
    return { success: true };
  } catch (err: unknown) {
    return { success: false, error: formatActionError(err, "Lỗi ghim ghi chú.") };
  }
}

// =============================================================================
// 3. AI WEB CLIPPER ACTION
// =============================================================================

export async function clipWebUrlWithAiAction(
  rawInput: WebClipperInput
): Promise<{ success: boolean; note?: NoteWithDetails; error?: string }> {
  try {
    const validated = webClipperSchema.parse(rawInput);
    const supabase = await createClient();
    const {
      data: { user },
      error: userError,
    } = await supabase.auth.getUser();

    if (userError || !user) {
      return { success: false, error: "Bạn chưa đăng nhập." };
    }

    // Validate public http/https URL upfront to prevent SSRF
    await assertSafePublicHttpUrl(validated.url);

    let pageTitle = "Web Clip Bài Viết Mới";
    let metaDescription = "";
    const userProvidedContent = (validated.raw_content || "").trim();
    let extractedText = userProvidedContent;

    // 1. Fetch web page content safely (SSRF-hardened + 2MB size cap)
    try {
      const html = await fetchSafeHtmlWithLimit(validated.url, 2 * 1024 * 1024, 3);

      if (html) {
        // Extract title
        const titleMatch = html.match(/<title[^>]*>([^<]+)<\/title>/i);
        if (titleMatch && titleMatch[1]) {
          pageTitle = titleMatch[1].trim().replace(/\s+/g, " ");
        }

        // Extract meta description
        const descMatch =
          html.match(/<meta[^>]*name=["']description["'][^>]*content=["']([^"']+)["']/i) ||
          html.match(/<meta[^>]*property=["']og:description["'][^>]*content=["']([^"']+)["']/i);
        if (descMatch && descMatch[1]) {
          metaDescription = descMatch[1].trim();
        }

        // Clean body text
        const bodyContent = html
          .replace(/<script\b[^<]*(?:(?!<\/script>)<[^<]*)*<\/script>/gi, "")
          .replace(/<style\b[^<]*(?:(?!<\/style>)<[^<]*)*<\/style>/gi, "")
          .replace(/<nav\b[^<]*(?:(?!<\/nav>)<[^<]*)*<\/nav>/gi, "")
          .replace(/<footer\b[^<]*(?:(?!<\/footer>)<[^<]*)*<\/footer>/gi, "")
          .replace(/<[^>]+>/g, " ")
          .replace(/\s+/g, " ")
          .trim();

        // Preserve user-provided content when supplied; combine or fallback cleanly
        if (!userProvidedContent && bodyContent.length > 200) {
          extractedText = bodyContent.slice(0, 4500);
        } else if (userProvidedContent && bodyContent.length > 200) {
          extractedText = `${userProvidedContent}\n\n---\n${bodyContent.slice(0, 2500)}`.slice(0, 4500);
        }
      }
    } catch (fetchErr) {
      console.warn("[WebClipper] Direct HTML fetch failed, using fallback:", fetchErr);
    }

    // 2. Synthesize structured Vietnamese Markdown summary using AI Gateway
    let markdownContent = "";
    let extractedTags: string[] = ["web-clip", "doc-sau"];

    try {
      const { model, provider, modelId } = await getAIModel(user.id, "fast_nlp");
      const prompt = `
Bạn là chuyên gia chắt lọc tri thức (Executive Knowledge Curator) cho hệ thống Second Brain.
Nhiệm vụ: Phân tích bài viết từ URL "${validated.url}" và trích xuất tóm tắt cấu trúc bằng tiếng Việt (vi-VN).

Tiêu đề gốc: ${pageTitle}
Mô tả gốc: ${metaDescription}
Nội dung bài viết:
"""
${extractedText.slice(0, 3500)}
"""

Yêu cầu định dạng đầu ra (Output Format) CHÍNH XÁC theo cấu trúc Markdown sau:
# ${pageTitle}

> 🔗 **Nguồn gốc:** [${validated.url}](${validated.url})  
> 📅 **Đã lưu vào Second Brain:** ${new Date().toLocaleDateString("vi-VN")}

## 💡 Tóm tắt cốt lõi (Executive Summary)
[2-3 câu ngắn gọn nêu bật thông điệp quan trọng nhất]

## 📌 5 Điểm chính (Key Takeaways)
1. **[Điểm 1]:** [Chi tiết ngắn gọn]
2. **[Điểm 2]:** [Chi tiết ngắn gọn]
3. **[Điểm 3]:** [Chi tiết ngắn gọn]
4. **[Điểm 4]:** [Chi tiết ngắn gọn]
5. **[Điểm 5]:** [Chi tiết ngắn gọn]

## 🚀 Hành động gợi ý (Actionable Insights)
- [Gợi ý hành động thực tế có thể áp dụng ngay vào công việc hoặc cuộc sống]
- [Gợi ý áp dụng vào dự án hoặc ghi chú liên quan]

## 🏷️ Nhãn gợi ý (Tags)
#web-clip #kien-thuc #[tag-phu-hop]
`;

      const aiResponse = await generateText({
        model,
        prompt,
      });

      markdownContent = aiResponse.text;
      const tagMatches = Array.from(markdownContent.matchAll(/#([a-z0-9][a-z0-9-_]{1,30})/gi))
        .map((m) => m[1].toLowerCase())
        .filter((tag) => tag !== "tag-phu-hop");
      const uniqueExtractedTags = Array.from(new Set(["web-clip", ...tagMatches])).slice(0, 6);
      if (uniqueExtractedTags.length > 0) {
        extractedTags = uniqueExtractedTags;
      }
      if (aiResponse.usage) {
        await logTokenUsage({
          userId: user.id,
          provider,
          model: modelId,
          promptTokens: aiResponse.usage.promptTokens || 500,
          completionTokens: aiResponse.usage.completionTokens || 400,
          taskType: "fast_nlp",
        });
      }
    } catch (aiErr) {
      console.warn("[WebClipper] AI Gateway call failed or no BYOK key, using structured deterministic fallback:", aiErr);
      // Smart deterministic fallback
      markdownContent = `# ${pageTitle}

> 🔗 **Nguồn gốc:** [${validated.url}](${validated.url})  
> 📅 **Đã lưu vào Second Brain:** ${new Date().toLocaleDateString("vi-VN")}

## 💡 Tóm tắt cốt lõi (Executive Summary)
${metaDescription || "Bài viết chứa đựng thông tin và tài liệu chuyên sâu được lưu trữ lại để phục vụ nghiên cứu và tham khảo trong Second Brain."}

## 📌 Điểm chính trích xuất từ tài liệu (Key Takeaways)
1. **Nội dung gốc:** Tài liệu được phân tích từ liên kết trực tiếp trên Internet.
2. **Tri thức lưu trữ:** Đã lưu trữ bản đọc ngoại tuyến và liên kết tham chiếu an toàn.
3. **Tra cứu ngữ nghĩa:** Sẵn sàng cho việc tìm kiếm ngữ nghĩa và hỏi đáp thông minh qua RAG Assistant.

## 🚀 Hành động gợi ý (Actionable Insights)
- Đọc kỹ lại và bổ sung các ghi chú phản biện cá nhân.
- Liên kết bài viết này với dự án 4gaBoards hoặc đối tác trong CRM nếu có mục tiêu áp dụng chung.

## 🏷️ Nhãn gợi ý
#web-clip #doc-sau #tri-thuc
`;
    }

    // 3. Save into Supabase Notes table (with optional embedding)
    const clipEmbedding = await computeNoteEmbeddingVector(
      user.id,
      pageTitle.slice(0, 200),
      markdownContent
    );

    const { data: createdNote, error: insertError } = await supabase
      .from("notes")
      .insert({
        user_id: user.id,
        notebook_id: validated.target_notebook_id || null,
        title: pageTitle.slice(0, 200),
        content: markdownContent,
        excerpt: (metaDescription || pageTitle).slice(0, 160),
        note_type: "web_clip",
        source_url: validated.url,
        tags: extractedTags,
        word_count: markdownContent.split(/\s+/).length,
        ...(clipEmbedding ? { embedding: clipEmbedding } : {}),
      })
      .select(`
        *,
        notebook:notebooks (
          id,
          name,
          icon,
          color
        ),
        project:projects (
          id,
          name,
          color
        ),
        linked_card:cards (
          id,
          title
        ),
        linked_contact:crm_contacts (
          id,
          full_name
        ),
        attachments:note_attachments (*)
      `)
      .single();

    if (insertError || !createdNote) {
      return { success: false, error: insertError?.message || "Không thể lưu Web Clip." };
    }

    revalidatePath("/notes");
    return { success: true, note: createdNote as unknown as NoteWithDetails };
  } catch (err: unknown) {
    return { success: false, error: formatActionError(err, "Lỗi xử lý AI Web Clipper.") };
  }
}

// =============================================================================
// 4. HYBRID RAG "CHAT WITH YOUR SECOND BRAIN" ACTION
// =============================================================================

export async function askSecondBrainRagAction(
  rawInput: RagQueryInput
): Promise<{
  success: boolean;
  answer?: string;
  citations?: RagCitation[];
  error?: string;
}> {
  try {
    const validated = ragQuerySchema.parse(rawInput);
    const supabase = await createClient();
    const {
      data: { user },
      error: userError,
    } = await supabase.auth.getUser();

    if (userError || !user) {
      return { success: false, error: "Bạn chưa đăng nhập." };
    }

    const queryLower = validated.query.toLowerCase();
    const tokens = extractSearchTokens(validated.query);
    const citations: RagCitation[] = [];
    const contextSnippets: string[] = [];
    const seenNoteIds = new Set<string>();

    // 1. Search Notes (Hybrid: pgvector semantic RPC + tokenized keyword fallback)
    try {
      const queryEmbedding = await computeNoteEmbeddingVector(user.id, "", validated.query);
      if (queryEmbedding) {
        const { data: vectorNotes } = await supabase.rpc("match_second_brain_notes", {
          query_embedding: queryEmbedding,
          match_threshold: 0.55,
          match_count: Math.min(validated.match_count, 6),
        });

        if (Array.isArray(vectorNotes) && vectorNotes.length > 0) {
          vectorNotes.forEach((n: any) => {
            if (!n?.id || seenNoteIds.has(n.id)) return;
            seenNoteIds.add(n.id);
            citations.push({
              id: n.id,
              title: n.title,
              type: "note",
              excerpt: n.excerpt || (n.content || "").slice(0, 140),
              url: n.source_url || undefined,
            });
            contextSnippets.push(`[GHI CHÚ: "${n.title}"]:\n${(n.content || "").slice(0, 800)}`);
          });
        }
      }

      if (tokens.length > 0 && seenNoteIds.size < validated.match_count) {
        const noteOrFilter = tokens
          .flatMap((t) => [`title.ilike.%${t}%`, `content.ilike.%${t}%`])
          .join(",");

        const { data: matchedNotes } = await supabase
          .from("notes")
          .select("id, title, content, excerpt, note_type, source_url")
          .eq("user_id", user.id)
          .eq("is_archived", false)
          .or(noteOrFilter)
          .limit(5);

        if (matchedNotes && matchedNotes.length > 0) {
          matchedNotes.forEach((n) => {
            if (seenNoteIds.has(n.id)) return;
            seenNoteIds.add(n.id);
            citations.push({
              id: n.id,
              title: n.title,
              type: "note",
              excerpt: n.excerpt || n.content.slice(0, 140),
              url: n.source_url || undefined,
            });
            contextSnippets.push(`[GHI CHÚ: "${n.title}"]:\n${n.content.slice(0, 800)}`);
          });
        }
      }
    } catch (noteErr) {
      console.warn("[RAG] Notes search warning:", noteErr);
    }

    // 2. Search 4gaBoards Cards (scoped to projects the user belongs to)
    if (validated.include_cards && tokens.length > 0) {
      try {
        const { data: memberships } = await supabase
          .from("project_members")
          .select("project_id")
          .eq("user_id", user.id);

        const accessibleProjectIds = (memberships || []).map((m) => m.project_id);
        if (accessibleProjectIds.length > 0) {
          const cardOrFilter = tokens
            .flatMap((t) => [`title.ilike.%${t}%`, `description.ilike.%${t}%`])
            .join(",");

          const { data: matchedCards } = await supabase
            .from("cards")
            .select("id, title, description, priority, stopwatch_total_seconds")
            .in("project_id", accessibleProjectIds)
            .or(cardOrFilter)
            .limit(4);

          if (matchedCards && matchedCards.length > 0) {
            matchedCards.forEach((c) => {
              citations.push({
                id: c.id,
                title: `[Thẻ 4gaBoards] ${c.title}`,
                type: "card",
                excerpt: c.description ? c.description.slice(0, 120) : "Thẻ công việc dự án",
              });
              contextSnippets.push(
                `[THẺ 4gaBOARDS: "${c.title}"] (Độ ưu tiên: ${c.priority}, Thời gian ghi nhận: ${Math.round(
                  c.stopwatch_total_seconds / 60
                )} phút):\n${c.description || "Không có mô tả chi tiết"}`
              );
            });
          }
        }
      } catch (cardErr) {
        console.warn("[RAG] Cards search warning:", cardErr);
      }
    }

    // 3. Search CRM Contacts
    if (validated.include_contacts && tokens.length > 0) {
      try {
        const crmOrFilter = tokens
          .flatMap((t) => [
            `full_name.ilike.%${t}%`,
            `company.ilike.%${t}%`,
            `notes_and_preferences.ilike.%${t}%`,
          ])
          .join(",");

        const { data: matchedContacts } = await supabase
          .from("crm_contacts")
          .select("id, full_name, company, role_title, notes_and_preferences, relationship")
          .eq("user_id", user.id)
          .or(crmOrFilter)
          .limit(3);

        if (matchedContacts && matchedContacts.length > 0) {
          matchedContacts.forEach((ct) => {
            citations.push({
              id: ct.id,
              title: `[Liên hệ CRM] ${ct.full_name} (${ct.company || "Cá nhân"})`,
              type: "contact",
              excerpt: ct.notes_and_preferences || `Quan hệ: ${ct.relationship}`,
            });
            contextSnippets.push(
              `[LIÊN HỆ CRM: "${ct.full_name}"] (${ct.role_title || "Vị trí"} tại ${ct.company || "Cá nhân"
              }):\nSở thích & Ghi chú: ${ct.notes_and_preferences || "Chưa có lưu ý đặc biệt"}`
            );
          });
        }
      } catch (crmErr) {
        console.warn("[RAG] CRM search warning:", crmErr);
      }
    }

    // 4. Search Finance Summary / Transactions ONLY if finance module is unlocked and finance keywords present
    const financeLocked = await isModuleLockedForUser(user.id, "finance");
    if (
      !financeLocked &&
      validated.include_finance &&
      (queryLower.includes("tiền") ||
        queryLower.includes("chi tiêu") ||
        queryLower.includes("tài chính") ||
        queryLower.includes("ngân sách") ||
        queryLower.includes("thu nhập") ||
        queryLower.includes("giao dịch"))
    ) {
      try {
        const { data: recentTx } = await supabase
          .from("transactions")
          .select("id, note, merchant_or_payee, amount, currency, type, transaction_date")
          .eq("user_id", user.id)
          .order("transaction_date", { ascending: false })
          .limit(5);

        if (recentTx && recentTx.length > 0) {
          citations.push({
            id: "finance-summary",
            title: "Sổ cái Giao dịch Tài chính gần nhất",
            type: "transaction",
            excerpt: `Ghi nhận ${recentTx.length} giao dịch tài chính gần đây.`,
          });
          const txLines = recentTx
            .map(
              (t) =>
                `- ${t.merchant_or_payee || t.note || "Giao dịch"}: ${t.amount.toLocaleString()} ${t.currency} (${t.type})`
            )
            .join("\n");
          contextSnippets.push(`[TÀI CHÍNH & CHI TIÊU GẦN ĐÂY]:\n${txLines}`);
        }
      } catch (finErr) {
        console.warn("[RAG] Finance search warning:", finErr);
      }
    }

    // 5. Synthesize Answer using AI Gateway or Smart Contextual Synthesis Fallback
    const combinedContext = contextSnippets.join("\n\n---\n\n");

    let answer = "";
    try {
      const { model } = await getAIModel(user.id, "deep_reasoning");
      const systemPrompt = `
Bạn là "Second Brain AI Co-Pilot" - trợ lý cá nhân thông minh và trung thực tuyệt đối của người dùng.
Nhiệm vụ: Trả lời câu hỏi bằng tiếng Việt (vi-VN) tự nhiên, súc tích và có cấu trúc rõ ràng, DỰA TRÊN NGỮ CẢNH DỮ LIỆU ĐƯỢC CUNG CẤP bên dưới (Second Brain Notes, 4gaBoards Cards, CRM Contacts, và Tài chính).

Quy tắc bắt buộc:
1. Luôn trung thực với ngữ cảnh. Nếu thông tin không có trong tài liệu, hãy thành thật nêu rõ.
2. Trích dẫn nguồn thông tin rõ ràng (VD: "Theo Ghi chú X", "Theo Thẻ công việc Y").
3. Định dạng câu trả lời bằng Markdown đẹp mắt với tiêu đề, danh sách dấu gạch đầu dòng, và làm nổi bật các con số hoặc từ khóa quan trọng.
`;

      const prompt = `
DỮ LIỆU NGỮ CẢNH TỪ BỘ NÃO THỨ HAI (SECOND BRAIN):
"""
${combinedContext || "Chưa tìm thấy mục nào khớp chính xác với từ khóa."}
"""

CÂU HỎI CỦA NGƯỜI DÙNG:
"${validated.query}"
`;

      const aiResponse = await generateText({
        model,
        system: systemPrompt,
        prompt,
      });

      answer = aiResponse.text;

      if (aiResponse.usage) {
        await logTokenUsage({
          userId: user.id,
          provider: "ai-gateway",
          model: "deep_reasoning",
          promptTokens: aiResponse.usage.promptTokens || 600,
          completionTokens: aiResponse.usage.completionTokens || 350,
          taskType: "deep_reasoning",
        });
      }
    } catch (aiErr) {
      console.warn("[RAG] AI call failed or no BYOK key, generating structured grounded answer:", aiErr);
      // Smart grounded deterministic answer
      if (citations.length > 0) {
        answer = `Dựa trên dữ liệu tìm thấy trong **Bộ Não Thứ Hai (Second Brain)** của bạn liên quan đến câu hỏi *"**${validated.query}**"*:

### 📌 Thông tin tổng hợp từ hệ thống:
${contextSnippets.map((snippet) => `> ${snippet.replace(/\n/g, "\n> ")}`).join("\n\n")}

### 💡 Đánh giá & Gợi ý từ Second Brain:
- Đã trích xuất thông tin liên quan từ **${citations.length} nguồn tri thức** (Ghi chú, Thẻ công việc 4gaBoards hoặc Liên hệ CRM).
- Bạn có thể bấm trực tiếp vào các **Nguồn trích dẫn bên dưới** để mở ngay văn bản gốc trong trình soạn thảo hoặc xem chi tiết.`;
      } else {
        answer = `Tôi đã quét toàn bộ **Ghi chú Second Brain, Thẻ công việc 4gaBoards, Đối tác CRM và Sổ cái Tài chính** nhưng chưa tìm thấy mục nào khớp với câu hỏi *"**${validated.query}**"*.

**Gợi ý:**
- Bạn có thể thử tìm kiếm với các từ khóa ngắn gọn hơn (VD: *4gaBoards*, *Bảo mật*, *Tiến độ*, *Hợp đồng*).
- Dùng tính năng **AI Web Clipper** để lưu thêm tài liệu liên quan vào kho tri thức của bạn.`;
      }
    }

    return {
      success: true,
      answer,
      citations,
    };
  } catch (err: unknown) {
    return { success: false, error: formatActionError(err, "Lỗi xử lý hỏi đáp Second Brain.") };
  }
}

// =============================================================================
// 5. NOTE ATTACHMENT ACTIONS
// =============================================================================

export async function addNoteAttachmentAction(
  rawInput: CreateAttachmentInput
): Promise<{ success: boolean; attachment?: NoteAttachment; error?: string }> {
  try {
    const validated = createAttachmentSchema.parse(rawInput);
    const supabase = await createClient();
    const {
      data: { user },
      error: userError,
    } = await supabase.auth.getUser();

    if (userError || !user) {
      return { success: false, error: "Bạn chưa đăng nhập." };
    }

    const { data: newAttachment, error } = await supabase
      .from("note_attachments")
      .insert({
        note_id: validated.note_id,
        user_id: user.id,
        file_name: validated.file_name,
        file_type: validated.file_type,
        file_size: validated.file_size,
        drive_file_id: validated.drive_file_id || null,
        file_url: validated.file_url,
      })
      .select()
      .single();

    if (error || !newAttachment) {
      return { success: false, error: error?.message || "Không thể thêm tệp đính kèm." };
    }

    // Also update attached_drive_file_ids on note if it is a Drive file
    if (validated.drive_file_id) {
      const { data: currentNote } = await supabase
        .from("notes")
        .select("attached_drive_file_ids")
        .eq("id", validated.note_id)
        .single();

      if (currentNote) {
        const existingIds = currentNote.attached_drive_file_ids || [];
        if (!existingIds.includes(validated.drive_file_id)) {
          await supabase
            .from("notes")
            .update({
              attached_drive_file_ids: [...existingIds, validated.drive_file_id],
              updated_at: new Date().toISOString(),
            })
            .eq("id", validated.note_id);
        }
      }
    }

    revalidatePath("/notes");
    return { success: true, attachment: newAttachment };
  } catch (err: unknown) {
    return { success: false, error: formatActionError(err, "Lỗi đính kèm tệp.") };
  }
}

export async function deleteNoteAttachmentAction(
  attachmentId: string,
  deleteFromDrive = false
): Promise<{ success: boolean; error?: string }> {
  try {
    uuidSchema.parse(attachmentId);
    const supabase = await createClient();
    const {
      data: { user },
      error: userError,
    } = await supabase.auth.getUser();

    if (userError || !user) {
      return { success: false, error: "Bạn chưa đăng nhập." };
    }

    // 1. Fetch attachment to verify ownership & check Drive file
    const { data: att } = await supabase
      .from("note_attachments")
      .select("id, note_id, drive_file_id")
      .eq("id", attachmentId)
      .eq("user_id", user.id)
      .single();

    if (!att) {
      return { success: false, error: "Không tìm thấy tệp đính kèm." };
    }

    // 2. Delete from Supabase FIRST so DB failure never orphans a trashed Drive file
    const { error } = await supabase
      .from("note_attachments")
      .delete()
      .eq("id", attachmentId)
      .eq("user_id", user.id);

    if (error) {
      return { success: false, error: error.message };
    }

    // 3. Trash Drive file AFTER DB delete succeeds
    if (deleteFromDrive && att.drive_file_id) {
      try {
        const adminSupabase = createAdminClient();
        const { data: tokenRecord } = await adminSupabase
          .from("user_google_tokens")
          .select("encrypted_refresh_token")
          .eq("user_id", user.id)
          .eq("is_valid", true)
          .maybeSingle();

        if (tokenRecord) {
          const refreshToken = decryptSecret(
            tokenRecord.encrypted_refresh_token,
            `user_google_tokens:${user.id}`
          );
          const oauth2Client = new google.auth.OAuth2(
            process.env.GOOGLE_CLIENT_ID,
            process.env.GOOGLE_CLIENT_SECRET
          );
          oauth2Client.setCredentials({ refresh_token: refreshToken });
          const drive = google.drive({ version: "v3", auth: oauth2Client });

          await drive.files.update({
            fileId: att.drive_file_id,
            requestBody: { trashed: true },
          });
        }
      } catch (driveErr) {
        console.warn("[NotesActions] Failed to trash file from Drive:", driveErr);
      }
    }

    // 4. Sync attached_drive_file_ids array on parent note
    if (att.drive_file_id) {
      const { data: parentNote } = await supabase
        .from("notes")
        .select("attached_drive_file_ids")
        .eq("id", att.note_id)
        .eq("user_id", user.id)
        .maybeSingle();

      if (parentNote?.attached_drive_file_ids) {
        const nextIds = parentNote.attached_drive_file_ids.filter(
          (id: string) => id !== att.drive_file_id
        );
        await supabase
          .from("notes")
          .update({
            attached_drive_file_ids: nextIds,
            updated_at: new Date().toISOString(),
          })
          .eq("id", att.note_id)
          .eq("user_id", user.id);
      }
    }

    revalidatePath("/notes");
    return { success: true };
  } catch (err: unknown) {
    return { success: false, error: formatActionError(err, "Lỗi xóa tệp đính kèm.") };
  }
}
