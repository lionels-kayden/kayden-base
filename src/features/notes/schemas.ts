import { z } from "zod";
import { safeHttpUrlSchema } from "@/lib/security/validators";

export const noteTypeEnum = z.enum([
  "note",
  "daily_journal",
  "web_clip",
  "meeting_note",
]);

export const createNotebookSchema = z.object({
  name: z.string().min(1, "Tên sổ tay không được để trống").max(60, "Tối đa 60 ký tự"),
  icon: z.string().min(1).default("📚"),
  color: z.string().min(1).default("#6366f1"),
  is_default: z.boolean().default(false),
});

export const updateNotebookSchema = createNotebookSchema.partial().extend({
  id: z.string().uuid("ID sổ tay không hợp lệ"),
});

export const createNoteSchema = z.object({
  title: z.string().min(1, "Tiêu đề ghi chú không được để trống").max(200),
  content: z.string().default(""),
  excerpt: z.string().optional().nullable(),
  notebook_id: z.string().uuid().optional().nullable().or(z.literal("")),
  project_id: z.string().uuid().optional().nullable().or(z.literal("")),
  linked_card_id: z.string().uuid().optional().nullable().or(z.literal("")),
  linked_contact_id: z.string().uuid().optional().nullable().or(z.literal("")),
  note_type: noteTypeEnum.default("note"),
  journal_date: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, "Định dạng ngày YYYY-MM-DD")
    .optional()
    .nullable()
    .or(z.literal("")),
  source_url: safeHttpUrlSchema.optional().nullable().or(z.literal("")),
  tags: z.array(z.string()).default([]),
  is_pinned: z.boolean().default(false),
  is_archived: z.boolean().default(false),
  attached_drive_file_ids: z.array(z.string()).optional(),
});

export const updateNoteSchema = createNoteSchema.partial().extend({
  id: z.string().uuid("ID ghi chú không hợp lệ"),
});

export const webClipperSchema = z.object({
  url: z.string().url("URL không hợp lệ. Vui lòng nhập URL hợp lệ (VD: https://...)"),
  raw_content: z.string().optional().nullable(),
  target_notebook_id: z.string().uuid().optional().nullable().or(z.literal("")),
});

export const ragQuerySchema = z.object({
  query: z.string().min(1, "Câu hỏi không được để trống"),
  include_cards: z.boolean().default(true),
  include_finance: z.boolean().default(true),
  include_contacts: z.boolean().default(true),
  match_count: z.number().int().min(1).max(20).default(8),
});

export const createAttachmentSchema = z.object({
  note_id: z.string().uuid(),
  file_name: z.string().min(1),
  file_type: z.string().min(1),
  file_size: z.number().int().min(0).default(0),
  drive_file_id: z.string().optional().nullable(),
  file_url: safeHttpUrlSchema,
});

export type CreateNotebookInput = z.infer<typeof createNotebookSchema>;
export type UpdateNotebookInput = z.infer<typeof updateNotebookSchema>;
export type CreateNoteInput = z.infer<typeof createNoteSchema>;
export type UpdateNoteInput = z.infer<typeof updateNoteSchema>;
export type WebClipperInput = z.infer<typeof webClipperSchema>;
export type RagQueryInput = z.infer<typeof ragQuerySchema>;
export type CreateAttachmentInput = z.infer<typeof createAttachmentSchema>;

