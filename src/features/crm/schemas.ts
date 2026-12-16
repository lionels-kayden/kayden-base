import { z } from "zod";

export const crmRelationshipEnum = z.enum([
  "client",
  "partner",
  "colleague",
  "mentor",
  "friend",
  "family",
]);

export const crmInteractionTypeEnum = z.enum([
  "call",
  "meeting",
  "message",
  "coffee_meal",
  "email",
  "gift",
]);

export const createContactSchema = z.object({
  full_name: z.string().min(1, "Họ và tên không được để trống").max(100),
  relationship: crmRelationshipEnum.default("partner"),
  company: z.string().optional().nullable(),
  role_title: z.string().optional().nullable(),
  email: z.string().email("Email không hợp lệ").optional().nullable().or(z.literal("")),
  phone: z.string().optional().nullable(),
  telegram_handle: z.string().optional().nullable(),
  birthday: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Định dạng ngày YYYY-MM-DD").optional().nullable().or(z.literal("")),
  contact_frequency_days: z.number().int().min(1).default(30),
  tags: z.array(z.string()).default([]),
  notes_and_preferences: z.string().optional().nullable(),
  is_favorite: z.boolean().default(false),
  project_id: z.string().uuid().optional().nullable().or(z.literal("")),
});

export const updateContactSchema = createContactSchema.partial().extend({
  id: z.string().uuid("ID liên hệ không hợp lệ"),
});

export const createInteractionSchema = z.object({
  contact_id: z.string().uuid("ID liên hệ không hợp lệ"),
  interaction_type: crmInteractionTypeEnum.default("coffee_meal"),
  summary: z.string().min(1, "Nội dung tóm tắt không được để trống"),
  interaction_date: z.string().min(1, "Thời gian tương tác không được để trống"),
  follow_up_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Định dạng ngày YYYY-MM-DD").optional().nullable().or(z.literal("")),
});

export type CreateContactInput = z.infer<typeof createContactSchema>;
export type UpdateContactInput = z.infer<typeof updateContactSchema>;
export type CreateInteractionInput = z.infer<typeof createInteractionSchema>;

