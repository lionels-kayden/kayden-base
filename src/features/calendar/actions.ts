"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { isLocalDemoMode } from "@/lib/demo-mode";
import { uuidSchema } from "@/lib/security/validators";
import {
  PersonalTaskFormData,
  CalendarEventFormData,
  TimeBlockPayload,
} from "./schemas";
import {
  Database,
  PersonalTask,
  PersonalTaskUpdate,
  CalendarEvent,
  TaskStatus,
  KanbanCardWithDetails,
} from "@/types/database.types";
import { parseVietnameseNaturalInput } from "@/lib/nlp/vi-parser";
import { addMinutes } from "date-fns";
import { deleteEventFromGoogleCalendar } from "@/features/integrations/google-calendar-service";

// =============================================================================
// PERSONAL TASKS ACTIONS
// =============================================================================

export async function getPersonalTasksAction(filter?: {
  status?: TaskStatus;
  projectId?: string;
}): Promise<{
  success: boolean;
  tasks?: PersonalTask[];
  error?: string;
}> {
  if (isLocalDemoMode()) {
    return { success: true, tasks: [] };
  }

  try {
    const supabase = await createClient();
    const {
      data: { user },
      error: userError,
    } = await supabase.auth.getUser();

    if (userError || !user) {
      if (process.env.NEXT_PUBLIC_LOCAL_DEMO_MODE === "true") {
        return { success: true, tasks: [] };
      }
      return { success: false, error: "Bạn chưa đăng nhập." };
    }

    let query = supabase
      .from("tasks")
      .select("*")
      .eq("user_id", user.id)
      .order("due_date", { ascending: true, nullsFirst: false })
      .order("created_at", { ascending: false });

    if (filter?.status) {
      query = query.eq("status", filter.status);
    }
    if (filter?.projectId) {
      query = query.eq("project_id", filter.projectId);
    }

    const { data, error } = await query;
    if (error) {
      return { success: false, error: error.message };
    }

    return { success: true, tasks: (data || []) as PersonalTask[] };
  } catch (err: any) {
    return { success: false, error: err.message || "Lỗi tải danh sách công việc." };
  }
}

export async function createPersonalTaskAction(
  data: PersonalTaskFormData
): Promise<{ success: boolean; task?: PersonalTask; error?: string }> {
  try {
    const supabase = await createClient();
    const {
      data: { user },
      error: userError,
    } = await supabase.auth.getUser();

    if (userError || !user) {
      return { success: false, error: "Bạn chưa đăng nhập." };
    }

    const { data: task, error } = await supabase
      .from("tasks")
      .insert({
        user_id: user.id,
        project_id: data.project_id || null,
        title: data.title,
        description: data.description || "",
        status: data.status || "todo",
        priority: data.priority || "medium",
        due_date: data.due_date || null,
        reminder_at: data.reminder_at || null,
        estimated_minutes: data.estimated_minutes || 30,
        is_recurring: data.is_recurring || false,
        recurrence_rule: data.is_recurring ? data.recurrence_rule || "daily" : null,
      })
      .select()
      .single();

    if (error || !task) {
      return { success: false, error: error?.message || "Không thể tạo công việc." };
    }

    revalidatePath("/calendar");
    revalidatePath("/dashboard");
    revalidatePath("/tasks");
    return { success: true, task: task as PersonalTask };
  } catch (err: any) {
    return { success: false, error: err.message || "Lỗi tạo công việc mới." };
  }
}

export async function updatePersonalTaskAction(
  taskId: string,
  data: Partial<PersonalTaskFormData>
): Promise<{ success: boolean; task?: PersonalTask; error?: string }> {
  try {
    uuidSchema.parse(taskId);
    const supabase = await createClient();
    const {
      data: { user },
      error: userError,
    } = await supabase.auth.getUser();
    if (userError || !user) {
      return { success: false, error: "Bạn chưa đăng nhập." };
    }

    const updatePayload: PersonalTaskUpdate = {
      updated_at: new Date().toISOString(),
    };
    if (data.title !== undefined) updatePayload.title = data.title;
    if (data.description !== undefined) updatePayload.description = data.description;
    if (data.status !== undefined) updatePayload.status = data.status;
    if (data.priority !== undefined) updatePayload.priority = data.priority;
    if (data.due_date !== undefined) updatePayload.due_date = data.due_date;
    if (data.reminder_at !== undefined) updatePayload.reminder_at = data.reminder_at;
    if (data.estimated_minutes !== undefined) updatePayload.estimated_minutes = data.estimated_minutes;
    if (data.is_recurring !== undefined) updatePayload.is_recurring = data.is_recurring;
    if (data.recurrence_rule !== undefined) updatePayload.recurrence_rule = data.recurrence_rule;
    if (data.project_id !== undefined) updatePayload.project_id = data.project_id;

    if (data.status === "done") {
      updatePayload.completed_at = new Date().toISOString();
    } else if (data.status === "todo" || data.status === "in_progress") {
      updatePayload.completed_at = null;
    }

    const { data: task, error } = await supabase
      .from("tasks")
      .update(updatePayload)
      .eq("id", taskId)
      .eq("user_id", user.id)
      .select()
      .single();

    if (error || !task) {
      return { success: false, error: error?.message || "Không thể cập nhật công việc." };
    }

    revalidatePath("/calendar");
    revalidatePath("/dashboard");
    revalidatePath("/tasks");
    return { success: true, task: task as PersonalTask };
  } catch (err: any) {
    return { success: false, error: err.message || "Lỗi cập nhật công việc." };
  }
}

export async function toggleTaskStatusAction(
  taskId: string,
  currentStatus: TaskStatus
): Promise<{ success: boolean; nextStatus?: TaskStatus; error?: string }> {
  try {
    const nextStatus: TaskStatus = currentStatus === "done" ? "todo" : "done";
    const res = await updatePersonalTaskAction(taskId, { status: nextStatus });

    if (!res.success) {
      return { success: false, error: res.error };
    }

    return { success: true, nextStatus };
  } catch (err: any) {
    return { success: false, error: err.message || "Lỗi thay đổi trạng thái công việc." };
  }
}

export async function deletePersonalTaskAction(
  taskId: string
): Promise<{ success: boolean; error?: string }> {
  try {
    uuidSchema.parse(taskId);
    const supabase = await createClient();
    const {
      data: { user },
      error: userError,
    } = await supabase.auth.getUser();
    if (userError || !user) {
      return { success: false, error: "Bạn chưa đăng nhập." };
    }

    const { error } = await supabase
      .from("tasks")
      .delete()
      .eq("id", taskId)
      .eq("user_id", user.id);

    if (error) {
      return { success: false, error: error.message };
    }

    revalidatePath("/calendar");
    revalidatePath("/dashboard");
    revalidatePath("/tasks");
    return { success: true };
  } catch (err: any) {
    return { success: false, error: err.message || "Lỗi khi xoá công việc." };
  }
}

// =============================================================================
// CALENDAR EVENTS & TIME-BLOCKS ACTIONS
// =============================================================================

export async function getCalendarEventsAction(
  startDate: string,
  endDate: string,
  projectIds?: string[]
): Promise<{
  success: boolean;
  events?: CalendarEvent[];
  error?: string;
}> {
  if (isLocalDemoMode()) {
    return { success: true, events: [] };
  }

  try {
    const supabase = await createClient();
    const {
      data: { user },
      error: userError,
    } = await supabase.auth.getUser();

    if (userError || !user) {
      return { success: false, error: "Bạn chưa đăng nhập." };
    }

    // Fetch events where user is owner OR project member
    let query = supabase
      .from("calendar_events")
      .select("*")
      .gte("end_time", startDate)
      .lte("start_time", endDate)
      .order("start_time", { ascending: true });

    const safeProjectIds = (projectIds || []).filter((pid) => uuidSchema.safeParse(pid).success);

    if (safeProjectIds.length > 0) {
      // Personal events OR in selected verified-UUID projects
      query = query.or(
        `user_id.eq.${user.id},project_id.in.(${safeProjectIds.join(",")})`
      );
    } else {
      query = query.eq("user_id", user.id);
    }

    const { data, error } = await query;
    if (error) {
      return { success: false, error: error.message };
    }

    return { success: true, events: (data || []) as CalendarEvent[] };
  } catch (err: any) {
    return { success: false, error: err.message || "Lỗi tải lịch trình." };
  }
}

export async function createCalendarEventAction(
  data: CalendarEventFormData
): Promise<{ success: boolean; event?: CalendarEvent; error?: string }> {
  try {
    const supabase = await createClient();
    const {
      data: { user },
      error: userError,
    } = await supabase.auth.getUser();

    if (userError || !user) {
      return { success: false, error: "Bạn chưa đăng nhập." };
    }

    const { data: event, error } = await supabase
      .from("calendar_events")
      .insert({
        user_id: user.id,
        project_id: data.project_id || null,
        card_id: data.card_id || null,
        task_id: data.task_id || null,
        title: data.title,
        description: data.description || "",
        start_time: data.start_time,
        end_time: data.end_time,
        is_all_day: data.is_all_day || false,
        color: data.color || "#3b82f6",
        location: data.location || null,
      })
      .select()
      .single();

    if (error || !event) {
      return { success: false, error: error?.message || "Không thể tạo sự kiện lịch." };
    }

    revalidatePath("/calendar");
    revalidatePath("/dashboard");
    return { success: true, event: event as CalendarEvent };
  } catch (err: any) {
    return { success: false, error: err.message || "Lỗi tạo sự kiện lịch." };
  }
}

export async function updateCalendarEventAction(
  eventId: string,
  data: Partial<CalendarEventFormData>
): Promise<{ success: boolean; event?: CalendarEvent; error?: string }> {
  try {
    uuidSchema.parse(eventId);
    const supabase = await createClient();
    const {
      data: { user },
      error: userError,
    } = await supabase.auth.getUser();
    if (userError || !user) {
      return { success: false, error: "Bạn chưa đăng nhập." };
    }

    const updatePayload: Database["public"]["Tables"]["calendar_events"]["Update"] = {
      sync_status: "pending",
      updated_at: new Date().toISOString(),
    };
    if (data.title !== undefined) updatePayload.title = data.title;
    if (data.description !== undefined) updatePayload.description = data.description;
    if (data.start_time !== undefined) updatePayload.start_time = data.start_time;
    if (data.end_time !== undefined) updatePayload.end_time = data.end_time;
    if (data.is_all_day !== undefined) updatePayload.is_all_day = data.is_all_day;
    if (data.color !== undefined) updatePayload.color = data.color;
    if (data.location !== undefined) updatePayload.location = data.location;
    if (data.project_id !== undefined) updatePayload.project_id = data.project_id || null;
    if (data.card_id !== undefined) updatePayload.card_id = data.card_id || null;
    if (data.task_id !== undefined) updatePayload.task_id = data.task_id || null;

    const { data: event, error } = await supabase
      .from("calendar_events")
      .update(updatePayload)
      .eq("id", eventId)
      .select()
      .single();

    if (error || !event) {
      return { success: false, error: error?.message || "Không thể cập nhật sự kiện." };
    }

    revalidatePath("/calendar");
    revalidatePath("/dashboard");
    return { success: true, event: event as CalendarEvent };
  } catch (err: any) {
    return { success: false, error: err.message || "Lỗi cập nhật sự kiện." };
  }
}

export async function deleteCalendarEventAction(
  eventId: string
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

    const { data: existing } = await supabase
      .from("calendar_events")
      .select("id, google_calendar_event_id")
      .eq("id", eventId)
      .eq("user_id", user.id)
      .maybeSingle();

    const { error } = await supabase
      .from("calendar_events")
      .delete()
      .eq("id", eventId)
      .eq("user_id", user.id);

    if (error) {
      return { success: false, error: error.message };
    }

    if (existing?.google_calendar_event_id) {
      try {
        await deleteEventFromGoogleCalendar(user.id, existing.google_calendar_event_id);
      } catch {
        // Best-effort 2-way delete
      }
    }

    revalidatePath("/calendar");
    revalidatePath("/dashboard");
    revalidatePath("/tasks");
    return { success: true };
  } catch (err: any) {
    return { success: false, error: err.message || "Lỗi khi xoá sự kiện." };
  }
}

export async function deleteLinkedEventsAction(
  kind: "task" | "card",
  targetId: string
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

    const column = kind === "task" ? "task_id" : "card_id";
    const { data: linkedEvents } = await supabase
      .from("calendar_events")
      .select("google_calendar_event_id")
      .eq(column, targetId)
      .eq("user_id", user.id);

    const { error } = await supabase
      .from("calendar_events")
      .delete()
      .eq(column, targetId)
      .eq("user_id", user.id);

    if (error) {
      return { success: false, error: error.message };
    }

    for (const ev of linkedEvents || []) {
      if (ev.google_calendar_event_id) {
        try {
          await deleteEventFromGoogleCalendar(user.id, ev.google_calendar_event_id);
        } catch {
          // Best-effort 2-way delete
        }
      }
    }

    revalidatePath("/calendar");
    revalidatePath("/dashboard");
    revalidatePath("/tasks");
    return { success: true };
  } catch (err: any) {
    return { success: false, error: err.message || "Lỗi khi xoá sự kiện liên kết." };
  }
}

export async function syncLinkedEventsForTaskAction(
  taskId: string,
  updates: {
    title?: string;
    description?: string;
    project_id?: string | null;
    due_date?: string | null;
    estimated_minutes?: number;
  }
): Promise<{ success: boolean; error?: string }> {
  if (isLocalDemoMode()) {
    return { success: true };
  }

  try {
    const supabase = await createClient();
    const {
      data: { user },
      error: userError,
    } = await supabase.auth.getUser();
    if (userError || !user) {
      return { success: false, error: "Bạn chưa đăng nhập." };
    }

    // If due_date was explicitly cleared, remove linked time-block events
    if (updates.due_date === null) {
      const { error } = await supabase
        .from("calendar_events")
        .delete()
        .eq("task_id", taskId)
        .eq("user_id", user.id);

      if (error) return { success: false, error: error.message };

      revalidatePath("/calendar");
      revalidatePath("/dashboard");
      revalidatePath("/tasks");
      return { success: true };
    }

    const patch: {
      title?: string;
      description?: string;
      project_id?: string | null;
      start_time?: string;
      end_time?: string;
      updated_at: string;
    } = {
      updated_at: new Date().toISOString(),
    };
    if (updates.title !== undefined) patch.title = updates.title;
    if (updates.description !== undefined) patch.description = updates.description;
    if (updates.project_id !== undefined) patch.project_id = updates.project_id;
    if (updates.due_date) {
      const start = new Date(updates.due_date);
      if (!isNaN(start.getTime())) {
        const duration = Math.max(5, updates.estimated_minutes || 30);
        patch.start_time = start.toISOString();
        patch.end_time = addMinutes(start, duration).toISOString();
      }
    }

    const { error } = await supabase
      .from("calendar_events")
      .update(patch)
      .eq("task_id", taskId)
      .eq("user_id", user.id);

    if (error) return { success: false, error: error.message };

    revalidatePath("/calendar");
    revalidatePath("/dashboard");
    revalidatePath("/tasks");
    return { success: true };
  } catch (err: any) {
    return { success: false, error: err.message || "Lỗi đồng bộ sự kiện liên kết." };
  }
}

// =============================================================================
// TIME-BLOCKING ACTIONS (DRAG FROM BACKLOG TO CALENDAR GRID)
// =============================================================================

export async function timeBlockItemAction(
  payload: TimeBlockPayload
): Promise<{ success: boolean; event?: CalendarEvent; error?: string }> {
  try {
    const supabase = await createClient();
    const {
      data: { user },
      error: userError,
    } = await supabase.auth.getUser();

    if (userError || !user) {
      return { success: false, error: "Bạn chưa đăng nhập." };
    }

    const startDate = new Date(payload.start_time);
    const endDate = addMinutes(startDate, payload.duration_minutes || 60);

    const eventInsertPayload: Record<string, any> = {
      user_id: user.id,
      title: payload.title,
      start_time: startDate.toISOString(),
      end_time: endDate.toISOString(),
      is_all_day: false,
      color: payload.color || "#3b82f6",
      project_id: payload.project_id || null,
    };

    if (payload.type === "card") {
      eventInsertPayload.card_id = payload.id;
      await supabase
        .from("cards")
        .update({
          due_date: startDate.toISOString(),
          estimated_seconds: (payload.duration_minutes || 60) * 60,
          updated_at: new Date().toISOString(),
        })
        .eq("id", payload.id);
    } else if (payload.type === "task") {
      eventInsertPayload.task_id = payload.id;
      await supabase
        .from("tasks")
        .update({
          due_date: startDate.toISOString(),
          estimated_minutes: payload.duration_minutes || 30,
          updated_at: new Date().toISOString(),
        })
        .eq("id", payload.id);
    }

    const { data: event, error } = await supabase
      .from("calendar_events")
      .insert(eventInsertPayload as any)
      .select()
      .single();

    if (error || !event) {
      return { success: false, error: error?.message || "Không thể khoá lịch cho công việc." };
    }

    revalidatePath("/calendar");
    revalidatePath("/dashboard");
    return { success: true, event: event as CalendarEvent };
  } catch (err: any) {
    return { success: false, error: err.message || "Lỗi khi thực hiện time-blocking." };
  }
}

// =============================================================================
// UNSCHEDULED BACKLOG FOR TIME-BLOCKING
// =============================================================================

async function fetchAccessibleCards(
  supabase: Awaited<ReturnType<typeof createClient>>,
  userId: string,
  includeCompleted: boolean
): Promise<KanbanCardWithDetails[]> {
  const [assigneesRes, membershipsRes, ownedProjectsRes] = await Promise.all([
    supabase.from("card_assignees").select("card_id").eq("user_id", userId),
    supabase.from("project_members").select("project_id").eq("user_id", userId),
    supabase.from("projects").select("id").eq("owner_id", userId).eq("is_archived", false),
  ]);

  const assignedCardIds = (assigneesRes.data || []).map((a) => a.card_id);
  const accessibleProjectIds = Array.from(
    new Set([
      ...(membershipsRes.data || []).map((m) => m.project_id),
      ...(ownedProjectsRes.data || []).map((p) => p.id),
    ])
  );

  const orFilters: string[] = [`creator_id.eq.${userId}`];
  if (accessibleProjectIds.length > 0) {
    orFilters.push(`project_id.in.(${accessibleProjectIds.join(",")})`);
  }
  if (assignedCardIds.length > 0) {
    orFilters.push(`id.in.(${assignedCardIds.join(",")})`);
  }

  let cardQuery = supabase.from("cards").select("*").or(orFilters.join(","));
  if (!includeCompleted) {
    cardQuery = cardQuery.eq("is_completed", false);
  }
  const { data: cardRows } = await cardQuery.order("due_date", {
    ascending: true,
    nullsFirst: false,
  });

  const cardIds = (cardRows || []).map((c) => c.id);
  const checklistsByCard = new Map<
    string,
    NonNullable<KanbanCardWithDetails["checklists"]>
  >();

  if (cardIds.length > 0) {
    const { data: checklistRows } = await supabase
      .from("card_checklists")
      .select("*")
      .in("card_id", cardIds)
      .order("position", { ascending: true });

    for (const item of checklistRows || []) {
      const existing = checklistsByCard.get(item.card_id) || [];
      existing.push(item);
      checklistsByCard.set(item.card_id, existing);
    }
  }

  return ((cardRows || []) as KanbanCardWithDetails[]).map((c) => {
    const list = checklistsByCard.get(c.id) || [];
    return {
      ...c,
      checklists: list,
      checklist_total: list.length,
      checklist_completed: list.filter((i) => i.is_completed).length,
    };
  });
}

export async function getAccessibleCardsAction(options?: {
  includeCompleted?: boolean;
}): Promise<{
  success: boolean;
  cards?: KanbanCardWithDetails[];
  error?: string;
}> {
  if (isLocalDemoMode()) {
    return { success: true, cards: [] };
  }

  try {
    const supabase = await createClient();
    const {
      data: { user },
      error: userError,
    } = await supabase.auth.getUser();

    if (userError || !user) {
      if (process.env.NEXT_PUBLIC_LOCAL_DEMO_MODE === "true") {
        return { success: true, cards: [] };
      }
      return { success: false, error: "Bạn chưa đăng nhập." };
    }

    const cards = await fetchAccessibleCards(
      supabase,
      user.id,
      options?.includeCompleted ?? true
    );
    return { success: true, cards };
  } catch (err: any) {
    return { success: false, error: err.message || "Lỗi tải danh sách thẻ." };
  }
}

export async function getUnscheduledBacklogAction(): Promise<{
  success: boolean;
  cards?: KanbanCardWithDetails[];
  tasks?: PersonalTask[];
  error?: string;
}> {
  if (isLocalDemoMode()) {
    return { success: true, tasks: [], cards: [] };
  }

  try {
    const supabase = await createClient();
    const {
      data: { user },
      error: userError,
    } = await supabase.auth.getUser();

    if (userError || !user) {
      if (process.env.NEXT_PUBLIC_LOCAL_DEMO_MODE === "true") {
        return { success: true, tasks: [], cards: [] };
      }
      return { success: false, error: "Bạn chưa đăng nhập." };
    }

    // 1. Fetch personal tasks not yet completed
    const { data: tasks } = await supabase
      .from("tasks")
      .select("*")
      .eq("user_id", user.id)
      .neq("status", "done")
      .order("due_date", { ascending: true, nullsFirst: false });

    // 2. Fetch active cards accessible to user (creator, project owner, project member, or card assignee)
    const cards = await fetchAccessibleCards(supabase, user.id, false);

    return {
      success: true,
      tasks: (tasks || []) as PersonalTask[],
      cards,
    };
  } catch (err: any) {
    return { success: false, error: err.message || "Lỗi tải kho việc chờ." };
  }
}

// =============================================================================
// QUICK NATURAL LANGUAGE CREATION (VIETNAMESE NLP)
// =============================================================================

export async function quickNlpCreateAction(
  text: string,
  preferredType?: "task" | "event",
  projectId?: string,
  clientParsedDateIso?: string | null
): Promise<{
  success: boolean;
  itemType?: "task" | "event";
  task?: PersonalTask;
  event?: CalendarEvent;
  error?: string;
}> {
  try {
    const parsed = parseVietnameseNaturalInput(text, new Date(), {
      stripMoney: false,
    });
    const title = parsed.cleanedDescription || text;

    let resolvedDate: Date | null = null;
    if (clientParsedDateIso) {
      const d = new Date(clientParsedDateIso);
      if (!isNaN(d.getTime())) resolvedDate = d;
    } else if (clientParsedDateIso === undefined && parsed.date) {
      resolvedDate = parsed.date;
    }

    const dueDate = resolvedDate ? resolvedDate.toISOString() : null;
    const inferredType: "task" | "event" =
      preferredType ||
      (resolvedDate &&
      /(?<=^|\s)(họp|gặp|hẹn|phỏng vấn|call|meeting|demo|workshop)(?=\s|$|[.,;!?-])/i.test(text)
        ? "event"
        : "task");

    if (inferredType === "event") {
      const startTime = dueDate || new Date().toISOString();
      const endTime = addMinutes(new Date(startTime), 60).toISOString();

      const res = await createCalendarEventAction({
        title,
        description: "",
        start_time: startTime,
        end_time: endTime,
        project_id: projectId || null,
        color: "#3b82f6",
        is_all_day: !resolvedDate,
      });

      if (!res.success) return { success: false, error: res.error };
      return { success: true, itemType: "event", event: res.event };
    } else {
      const res = await createPersonalTaskAction({
        title,
        due_date: dueDate,
        project_id: projectId || null,
        status: "todo",
        priority: "medium",
        estimated_minutes: 30,
        is_recurring: false,
        description: "",
      });

      if (!res.success) return { success: false, error: res.error };
      return { success: true, itemType: "task", task: res.task };
    }
  } catch (err: any) {
    return { success: false, error: err.message || "Lỗi khi phân tích câu lệnh tiếng Việt." };
  }
}
