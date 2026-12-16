import { z } from "zod";
import { type CurrencyCode } from "@/types/database.types";
import { safeHttpUrlSchema } from "@/lib/security/validators";

export const SUPPORTED_PROJECT_CURRENCIES: [CurrencyCode, ...CurrencyCode[]] = [
  "VND",
  "USD",
  "EUR",
  "JPY",
  "GBP",
  "SGD",
  "USDT",
];

export const projectSchema = z.object({
  name: z.string().min(1, "Tên dự án không được để trống").max(100, "Tên dự án tối đa 100 ký tự").trim(),
  description: z.string().max(1000, "Mô tả tối đa 1000 ký tự").optional().default(""),
  color: z.string().regex(/^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/, "Mã màu Hex không hợp lệ").default("#3b82f6"),
  mode: z.enum(["personal", "team"]).optional().default("personal"),
  currency: z.enum(["VND", "USD", "EUR", "JPY", "GBP", "SGD", "USDT"]).default("VND"),
  total_budget: z.coerce.number().min(0, "Ngân sách không được là số âm").default(0),
  default_hourly_rate: z.coerce.number().min(0, "Đơn giá giờ không được là số âm").default(0),
  google_drive_folder_id: z.string().optional().nullable(),
  google_calendar_id: z.string().optional().nullable(),
});

export type ProjectFormData = z.infer<typeof projectSchema>;

export const boardSchema = z.object({
  name: z.string().min(1, "Tên bảng không được để trống").max(80, "Tên bảng tối đa 80 ký tự").trim(),
  background_style: z.string().default("default"),
  is_starred: z.boolean().default(false),
});

export type BoardFormData = z.infer<typeof boardSchema>;

export const boardLabelSchema = z.object({
  name: z.string().min(1, "Tên nhãn không được để trống").max(50, "Tên nhãn tối đa 50 ký tự").trim(),
  color: z.string().regex(/^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/, "Mã màu Hex không hợp lệ").default("#ef4444"),
});

export type BoardLabelFormData = z.infer<typeof boardLabelSchema>;

export const listSchema = z.object({
  name: z.string().min(1, "Tên danh sách không được để trống").max(60, "Tên danh sách tối đa 60 ký tự").trim(),
  color: z.string().regex(/^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/, "Mã màu Hex không hợp lệ").default("#94a3b8"),
  wip_limit: z.coerce.number().int().min(1, "Giới hạn WIP phải lớn hơn hoặc bằng 1").nullable().optional(),
});

export type ListFormData = z.infer<typeof listSchema>;

export const cardSchema = z.object({
  title: z.string().min(1, "Tiêu đề thẻ không được để trống").max(200, "Tiêu đề tối đa 200 ký tự").trim(),
  description: z.string().default(""),
  priority: z.enum(["urgent", "high", "medium", "low"]).default("medium"),
  due_date: z.string().nullable().optional(),
  estimated_seconds: z.coerce.number().int().min(0, "Thời lượng ước tính không được âm").nullable().optional(),
  is_completed: z.boolean().default(false),
});

export type CardFormData = z.infer<typeof cardSchema>;

export const checklistItemSchema = z.object({
  title: z.string().min(1, "Nội dung mục không được để trống").max(200, "Tối đa 200 ký tự").trim(),
});

export type ChecklistItemFormData = z.infer<typeof checklistItemSchema>;

export const projectMemberSchema = z.object({
  email: z.string().email("Địa chỉ email thành viên không hợp lệ"),
  role: z.enum(["owner", "admin", "editor", "member", "viewer"]).default("editor"),
  hourly_rate: z.coerce.number().min(0, "Đơn giá giờ không được âm").nullable().optional(),
});

export type ProjectMemberFormData = z.infer<typeof projectMemberSchema>;

export const cardAttachmentSchema = z.object({
  file_name: z.string().min(1, "Tên tệp không được để trống"),
  file_type: z.string().default("application/octet-stream"),
  file_size: z.number().int().min(0).default(0),
  storage_source: z.enum(["google_drive", "supabase"]),
  drive_file_id: z.string().nullable().optional(),
  file_url: safeHttpUrlSchema,
  thumbnail_url: safeHttpUrlSchema.nullable().optional(),
});

export type CardAttachmentFormData = z.infer<typeof cardAttachmentSchema>;

export const cardCommentSchema = z.object({
  content: z.string().min(1, "Bình luận không được để trống").max(2000, "Bình luận tối đa 2000 ký tự").trim(),
});

export type CardCommentFormData = z.infer<typeof cardCommentSchema>;
