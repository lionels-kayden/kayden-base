import { z } from "zod";

// =============================================================================
// MULTI-INTENT VOICE COMMAND SCHEMAS
// =============================================================================

export const MultiIntentVoiceInputSchema = z.object({
  transcript: z.string().min(1, "Vui lòng cung cấp nội dung khẩu lệnh").max(2000, "Khẩu lệnh tối đa 2000 ký tự"),
});

export const MultiIntentActionTypeSchema = z.enum([
  "finance_expense",
  "board_card",
  "calendar_event",
  "habit_checkin",
  "quick_note",
]);

export const MultiIntentParsedActionSchema = z.object({
  id: z.string(),
  type: MultiIntentActionTypeSchema,
  summary: z.string(),
  confidence: z.number().min(0).max(1),
  payload: z.object({
    // finance_expense
    amount: z.number().optional(),
    currency: z.enum(["VND", "USD", "EUR", "JPY", "GBP", "SGD", "USDT"]).optional(),
    category_name: z.string().optional(),
    wallet_id: z.string().optional(),
    wallet_name: z.string().optional(),
    note: z.string().optional(),
    transaction_type: z.enum(["income", "expense", "transfer"]).optional(),
    // board_card
    card_title: z.string().optional(),
    card_description: z.string().optional(),
    project_id: z.string().optional(),
    project_name: z.string().optional(),
    list_id: z.string().optional(),
    priority: z.enum(["urgent", "high", "medium", "low"]).optional(),
    due_date: z.string().optional(),
    // calendar_event
    event_title: z.string().optional(),
    event_description: z.string().optional(),
    start_time: z.string().optional(),
    end_time: z.string().optional(),
    all_day: z.boolean().optional(),
    location: z.string().optional(),
    // habit_checkin
    habit_id: z.string().optional(),
    habit_title: z.string().optional(),
    count: z.number().optional(),
    // quick_note
    note_title: z.string().optional(),
    note_content: z.string().optional(),
    tags: z.array(z.string()).optional(),
  }),
});

export const MultiIntentExecutePayloadSchema = z.object({
  actions: z.array(MultiIntentParsedActionSchema).max(20, "Tối đa 20 hành động mỗi lần thực thi"),
});

// =============================================================================
// GOOGLE WORKSPACE SCHEMAS
// =============================================================================

export const GoogleDriveEnsureHierarchySchema = z.object({
  forceRefresh: z.boolean().optional().default(false),
});

export const GoogleDriveShareSchema = z.object({
  fileId: z.string().min(1, "Thiếu Google Drive fileId").max(255),
  emails: z.array(z.string().email("Email không hợp lệ")).min(1, "Cần ít nhất 1 email").max(20, "Tối đa 20 email mỗi lần chia sẻ"),
  role: z.enum(["reader", "commenter", "writer"]).default("reader"),
});

export const GoogleDriveTrashSchema = z.object({
  fileId: z.string().min(1, "Thiếu Google Drive fileId"),
});

export const GoogleCalendarSyncSchema = z.object({
  direction: z.enum(["push", "pull", "both"]).default("both"),
  startDate: z.string().optional(),
  endDate: z.string().optional(),
});

// =============================================================================
// AI BRIEFING SCHEMAS
// =============================================================================

export const GenerateBriefingSchema = z.object({
  briefingType: z.enum(["morning_briefing", "weekly_review"]).default("morning_briefing"),
  targetDate: z.string().optional(),
});

export const TelegramTestMessageSchema = z.object({
  message: z.string().min(1, "Nội dung tin nhắn không được để trống").max(1000),
});

export type MultiIntentVoiceInput = z.infer<typeof MultiIntentVoiceInputSchema>;
export type GoogleCalendarSyncOptions = z.infer<typeof GoogleCalendarSyncSchema>;
export type GenerateBriefingInput = z.infer<typeof GenerateBriefingSchema>;
