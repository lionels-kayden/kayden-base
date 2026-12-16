import { z } from "zod";
import { FocusMode, FocusSessionStatus } from "@/types/database.types";

export const focusModeEnum = z.enum([
  "pomodoro",
  "deep_work",
  "stopwatch",
  "short_break",
  "long_break",
]);

export const focusSessionStatusEnum = z.enum([
  "completed",
  "interrupted",
  "in_progress",
]);

export const focusSettingsSchema = z.object({
  focus_minutes: z.coerce
    .number()
    .int()
    .min(1, "Thời gian tập trung tối thiểu 1 phút")
    .max(180, "Tối đa 180 phút")
    .default(25),
  short_break_minutes: z.coerce
    .number()
    .int()
    .min(1, "Nghỉ ngắn tối thiểu 1 phút")
    .max(60, "Tối đa 60 phút")
    .default(5),
  long_break_minutes: z.coerce
    .number()
    .int()
    .min(1, "Nghỉ dài tối thiểu 1 phút")
    .max(90, "Tối đa 90 phút")
    .default(15),
  long_break_interval: z.coerce
    .number()
    .int()
    .min(1, "Khoảng cách tối thiểu 1 phiên")
    .max(12, "Tối đa 12 phiên")
    .default(4),
  auto_start_breaks: z.boolean().default(false),
  auto_start_pomodoros: z.boolean().default(false),
  daily_goal_minutes: z.coerce
    .number()
    .int()
    .min(15, "Mục tiêu ngày tối thiểu 15 phút")
    .max(1440, "Tối đa 1440 phút")
    .default(240),
});

export type FocusSettingsFormData = z.infer<typeof focusSettingsSchema>;

export const createFocusSessionSchema = z.object({
  mode: focusModeEnum,
  planned_seconds: z.number().int().min(0).max(86400),
  actual_seconds: z.number().int().min(0).max(86400).default(0),
  status: focusSessionStatusEnum.default("completed"),
  project_id: z.string().uuid().nullable().optional(),
  card_id: z.string().uuid().nullable().optional(),
  task_id: z.string().uuid().nullable().optional(),
  focus_rating: z.number().int().min(1).max(5).nullable().optional(),
  notes: z.string().max(1000).nullable().optional(),
  started_at: z.string().min(1),
  ended_at: z.string().nullable().optional(),
});

export type CreateFocusSessionFormData = z.infer<typeof createFocusSessionSchema>;

export const updateFocusSessionReviewSchema = z.object({
  focus_rating: z.number().int().min(1).max(5).nullable().optional(),
  notes: z.string().max(1000).trim().nullable().optional(),
});

export type UpdateFocusSessionReviewData = z.infer<
  typeof updateFocusSessionReviewSchema
>;

export const distractionLogSchema = z.object({
  content: z
    .string()
    .min(1, "Nội dung xao nhãng không được để trống")
    .max(500, "Tối đa 500 ký tự")
    .trim(),
  session_id: z.string().uuid().nullable().optional(),
  convert_to_task: z.boolean().default(false),
});

export type DistractionLogFormData = z.infer<typeof distractionLogSchema>;

