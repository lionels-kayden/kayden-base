import { z } from "zod";
import { TaskPriority, TaskStatus, RecurrenceRule } from "@/types/database.types";

export const taskPriorityEnum = z.enum(["urgent", "high", "medium", "low"]);
export const taskStatusEnum = z.enum(["todo", "in_progress", "done"]);
export const recurrenceRuleEnum = z.enum(["daily", "weekdays", "weekly", "monthly"]);

export const personalTaskSchema = z.object({
  title: z
    .string()
    .min(1, "Tiêu đề công việc không được để trống")
    .max(250, "Tiêu đề tối đa 250 ký tự")
    .trim(),
  description: z.string().default(""),
  project_id: z.string().uuid("Dự án không hợp lệ").nullable().optional(),
  status: taskStatusEnum.default("todo"),
  priority: taskPriorityEnum.default("medium"),
  due_date: z.string().nullable().optional(),
  reminder_at: z.string().nullable().optional(),
  estimated_minutes: z.coerce.number().int().min(5, "Tối thiểu 5 phút").default(30),
  is_recurring: z.boolean().default(false),
  recurrence_rule: recurrenceRuleEnum.nullable().optional(),
});

export type PersonalTaskFormData = z.infer<typeof personalTaskSchema>;

export const calendarEventSchema = z.object({
  title: z
    .string()
    .min(1, "Tiêu đề sự kiện không được để trống")
    .max(200, "Tiêu đề tối đa 200 ký tự")
    .trim(),
  description: z.string().default(""),
  project_id: z.string().uuid().nullable().optional(),
  card_id: z.string().uuid().nullable().optional(),
  task_id: z.string().uuid().nullable().optional(),
  start_time: z.string().min(1, "Thời gian bắt đầu là bắt buộc"),
  end_time: z.string().min(1, "Thời gian kết thúc là bắt buộc"),
  is_all_day: z.boolean().default(false),
  color: z.string().default("#3b82f6"),
  location: z.string().nullable().optional(),
}).refine(
  (data) => {
    if (data.is_all_day) return true;
    return new Date(data.end_time) >= new Date(data.start_time);
  },
  {
    message: "Thời gian kết thúc phải sau hoặc bằng thời gian bắt đầu",
    path: ["end_time"],
  }
);

export type CalendarEventFormData = z.infer<typeof calendarEventSchema>;

export const timeBlockSchema = z.object({
  type: z.enum(["card", "task", "event"]),
  id: z.string().min(1, "ID đối tượng không hợp lệ"),
  title: z.string().min(1, "Tiêu đề không được để trống"),
  start_time: z.string().min(1, "Thời gian bắt đầu là bắt buộc"),
  duration_minutes: z.coerce.number().int().min(15).default(60),
  project_id: z.string().uuid().nullable().optional(),
  color: z.string().optional(),
});

export type TimeBlockPayload = z.infer<typeof timeBlockSchema>;

export const nlpQuickAddSchema = z.object({
  text: z.string().min(2, "Vui lòng nhập ít nhất 2 ký tự").trim(),
  type: z.enum(["task", "event"]).default("task"),
  projectId: z.string().uuid().nullable().optional(),
});

export type NlpQuickAddFormData = z.infer<typeof nlpQuickAddSchema>;

