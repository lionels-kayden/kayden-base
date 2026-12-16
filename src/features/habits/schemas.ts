import { z } from "zod";

export const habitCategoryEnum = z.enum([
  "health",
  "learning",
  "mindfulness",
  "productivity",
  "finance",
]);

export const habitFrequencyEnum = z.enum(["daily", "weekdays", "weekly"]);

export const createHabitSchema = z.object({
  title: z.string().min(1, "Tiêu đề thói quen không được để trống").max(100, "Tối đa 100 ký tự"),
  description: z.string().optional().nullable(),
  category: habitCategoryEnum,
  icon: z.string().min(1).default("check-circle"),
  color: z.string().min(1).default("#10b981"),
  frequency: habitFrequencyEnum.default("daily"),
  target_count: z.number().int().min(1, "Mục tiêu tối thiểu là 1").default(1),
  unit: z.string().min(1, "Đơn vị tính không được trống").default("lần"),
  reminder_time: z.string().optional().nullable(),
});

export const updateHabitSchema = createHabitSchema.partial().extend({
  id: z.string().uuid("ID thói quen không hợp lệ"),
  is_archived: z.boolean().optional(),
});

export const checkInHabitSchema = z.object({
  habit_id: z.string().uuid(),
  completed_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Định dạng ngày phải là YYYY-MM-DD"),
  count: z.number().int().min(0).default(1),
  note: z.string().optional().nullable(),
});

export type CreateHabitInput = z.infer<typeof createHabitSchema>;
export type UpdateHabitInput = z.infer<typeof updateHabitSchema>;
export type CheckInHabitInput = z.infer<typeof checkInHabitSchema>;

