"use server";

import { createClient } from "@/lib/supabase/server";
import { isLocalDemoMode } from "@/lib/demo-mode";
import { isModuleLockedForUser } from "@/lib/security/module-lock";
import { differenceInCalendarDays, isValid, parseISO, setYear } from "date-fns";

export interface GlobalSearchResultItem {
  id: string;
  type: "note" | "card" | "task" | "contact" | "transaction";
  title: string;
  subtitle: string;
  href: string;
}

export interface GlobalSearchResponse {
  success: boolean;
  items: GlobalSearchResultItem[];
  error?: string;
}

export interface WorkspaceAlertItem {
  id: string;
  category: "finance" | "crm" | "board" | "briefing" | "system";
  severity: "urgent" | "warning" | "info";
  title: string;
  description: string;
  href: string;
  createdAt: string;
}

function sanitizeTerm(raw: string): string {
  return raw
    .replace(/[,()%*\\"'`]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export async function globalSearchWorkspaceAction(
  rawQuery: string
): Promise<GlobalSearchResponse> {
  if (isLocalDemoMode()) {
    return { success: true, items: [] };
  }

  const term = sanitizeTerm(rawQuery);
  if (term.length < 2) {
    return { success: true, items: [] };
  }

  try {
    const supabase = await createClient();
    const {
      data: { user },
      error: userError,
    } = await supabase.auth.getUser();

    if (userError || !user) {
      return { success: false, items: [], error: "Chưa đăng nhập." };
    }

    const items: GlobalSearchResultItem[] = [];

    // Fetch accessible project IDs for tenant-isolated Kanban card search
    const [{ data: memberships }, financeLocked] = await Promise.all([
      supabase
        .from("project_members")
        .select("project_id")
        .eq("user_id", user.id),
      isModuleLockedForUser(user.id, "finance"),
    ]);
    const projectIds = (memberships || []).map((m) => m.project_id);

    const [notesRes, cardsRes, tasksRes, contactsRes, txRes] = await Promise.all([
      supabase
        .from("notes")
        .select("id, title, excerpt, note_type")
        .eq("user_id", user.id)
        .eq("is_archived", false)
        .or(`title.ilike.%${term}%,content.ilike.%${term}%`)
        .order("updated_at", { ascending: false })
        .limit(5),
      projectIds.length > 0
        ? supabase
            .from("cards")
            .select("id, title, priority, due_date")
            .in("project_id", projectIds)
            .or(`title.ilike.%${term}%,description.ilike.%${term}%`)
            .order("updated_at", { ascending: false })
            .limit(5)
        : Promise.resolve({ data: [] as any[] }),
      supabase
        .from("tasks")
        .select("id, title, status, priority, due_date")
        .eq("user_id", user.id)
        .or(`title.ilike.%${term}%,description.ilike.%${term}%`)
        .order("updated_at", { ascending: false })
        .limit(5),
      supabase
        .from("crm_contacts")
        .select("id, full_name, company, role_title")
        .eq("user_id", user.id)
        .or(`full_name.ilike.%${term}%,company.ilike.%${term}%,notes_and_preferences.ilike.%${term}%`)
        .limit(5),
      financeLocked
        ? Promise.resolve({ data: [] as any[] })
        : supabase
            .from("transactions")
            .select("id, merchant_or_payee, note, amount, currency, type")
            .eq("user_id", user.id)
            .or(`merchant_or_payee.ilike.%${term}%,note.ilike.%${term}%`)
            .order("transaction_date", { ascending: false })
            .limit(4),
    ]);

    for (const n of notesRes.data || []) {
      items.push({
        id: n.id,
        type: "note",
        title: n.title || "Ghi chú không tiêu đề",
        subtitle: n.excerpt || (n.note_type === "web_clip" ? "Web Clip" : "Second Brain"),
        href: `/notes?noteId=${encodeURIComponent(n.id)}`,
      });
    }

    for (const c of cardsRes.data || []) {
      items.push({
        id: c.id,
        type: "card",
        title: c.title,
        subtitle: `Thẻ 4gaBoards • Ưu tiên: ${c.priority}`,
        href: `/boards?cardId=${encodeURIComponent(c.id)}`,
      });
    }

    for (const t of tasksRes.data || []) {
      const statusLabel =
        t.status === "done" ? "Đã xong" : t.status === "in_progress" ? "Đang làm" : "Cần làm";
      items.push({
        id: t.id,
        type: "task",
        title: t.title,
        subtitle: `Nhiệm vụ cá nhân • ${statusLabel}`,
        href: `/tasks?taskId=${encodeURIComponent(t.id)}`,
      });
    }

    for (const ct of contactsRes.data || []) {
      items.push({
        id: ct.id,
        type: "contact",
        title: ct.full_name,
        subtitle: [ct.role_title, ct.company].filter(Boolean).join(" • ") || "Liên hệ CRM",
        href: `/network?contactId=${encodeURIComponent(ct.id)}`,
      });
    }

    for (const tx of txRes.data || []) {
      const sign = tx.type === "income" ? "+" : "-";
      items.push({
        id: tx.id,
        type: "transaction",
        title: tx.merchant_or_payee || tx.note || "Giao dịch tài chính",
        subtitle: `${sign}${Number(tx.amount || 0).toLocaleString("vi-VN")} ${tx.currency}`,
        href: "/finance",
      });
    }

    return { success: true, items };
  } catch (err: any) {
    return {
      success: false,
      items: [],
      error: err?.message || "Lỗi tìm kiếm toàn cục.",
    };
  }
}

export async function getWorkspaceNotificationsAction(): Promise<{
  success: boolean;
  alerts: WorkspaceAlertItem[];
  error?: string;
}> {
  if (isLocalDemoMode()) {
    return { success: true, alerts: [] };
  }

  try {
    const supabase = await createClient();
    const {
      data: { user },
      error: userError,
    } = await supabase.auth.getUser();

    if (userError || !user) {
      return { success: false, alerts: [], error: "Chưa đăng nhập." };
    }

    const alerts: WorkspaceAlertItem[] = [];
    const now = new Date();
    const todayMidnight = new Date(now.getFullYear(), now.getMonth(), now.getDate());

    const financeLocked = await isModuleLockedForUser(user.id, "finance");

    const [subsRes, contactsRes, tasksRes, briefingsRes, logsRes] = await Promise.all([
      financeLocked
        ? Promise.resolve({ data: [] as any[] })
        : supabase
            .from("subscriptions")
            .select("id, name, amount, currency, next_billing_date, remind_days_before")
            .eq("user_id", user.id)
            .eq("status", "active"),
      supabase
        .from("crm_contacts")
        .select("id, full_name, birthday, last_contacted_at, created_at, contact_frequency_days")
        .eq("user_id", user.id),
      supabase
        .from("tasks")
        .select("id, title, due_date, priority")
        .eq("user_id", user.id)
        .neq("status", "done")
        .not("due_date", "is", null)
        .limit(20),
      supabase
        .from("ai_briefings")
        .select("id, title, briefing_type, created_at")
        .eq("user_id", user.id)
        .eq("is_read", false)
        .order("created_at", { ascending: false })
        .limit(3),
      supabase
        .from("notification_logs")
        .select("id, title, body, created_at")
        .eq("user_id", user.id)
        .eq("channel", "in_app")
        .order("created_at", { ascending: false })
        .limit(5),
    ]);

    // 1. Upcoming / overdue subscriptions
    for (const sub of subsRes.data || []) {
      const due = parseISO(sub.next_billing_date);
      if (!isValid(due)) continue;
      const diff = differenceInCalendarDays(due, todayMidnight);
      if (diff <= (sub.remind_days_before ?? 3)) {
        alerts.push({
          id: `sub-${sub.id}-${sub.next_billing_date}`,
          category: "finance",
          severity: diff <= 0 ? "urgent" : "warning",
          title:
            diff < 0
              ? `Hóa đơn quá hạn ${Math.abs(diff)} ngày: ${sub.name}`
              : diff === 0
                ? `Hóa đơn đến hạn hôm nay: ${sub.name}`
                : `Hóa đơn sắp đến hạn (${diff} ngày): ${sub.name}`,
          description: `Số tiền ${Number(sub.amount).toLocaleString("vi-VN")} ${sub.currency}`,
          href: "/finance",
          createdAt: now.toISOString(),
        });
      }
    }

    // 2. CRM Birthdays (<= 7 days) & overdue follow-ups
    for (const ct of contactsRes.data || []) {
      if (ct.birthday) {
        const bdate = parseISO(ct.birthday);
        if (isValid(bdate)) {
          let nextBday = setYear(bdate, todayMidnight.getFullYear());
          if (nextBday < todayMidnight) {
            nextBday = setYear(bdate, todayMidnight.getFullYear() + 1);
          }
          const daysToBday = differenceInCalendarDays(nextBday, todayMidnight);
          if (daysToBday >= 0 && daysToBday <= 7) {
            alerts.push({
              id: `bday-${ct.id}-${nextBday.getFullYear()}`,
              category: "crm",
              severity: daysToBday <= 1 ? "urgent" : "info",
              title:
                daysToBday === 0
                  ? `Hôm nay là sinh nhật ${ct.full_name}! 🎂`
                  : `Sinh nhật ${ct.full_name} sau ${daysToBday} ngày`,
              description: "Chuẩn bị lời chúc hoặc quà tri ân đối tác.",
              href: `/network?contactId=${encodeURIComponent(ct.id)}`,
              createdAt: now.toISOString(),
            });
          }
        }
      }

      const refStr = ct.last_contacted_at || ct.created_at;
      if (refStr) {
        const refDate = parseISO(refStr);
        if (isValid(refDate)) {
          const daysAgo = differenceInCalendarDays(now, refDate);
          if (daysAgo > ct.contact_frequency_days) {
            alerts.push({
              id: `crm-overdue-${ct.id}`,
              category: "crm",
              severity: "warning",
              title: `Cần kết nối lại với ${ct.full_name}`,
              description: `Đã ${daysAgo} ngày chưa tương tác (nhịp chăm sóc ${ct.contact_frequency_days} ngày).`,
              href: `/network?contactId=${encodeURIComponent(ct.id)}`,
              createdAt: now.toISOString(),
            });
          }
        }
      }
    }

    // 3. Overdue personal tasks (strictly before today to match /tasks overdue tab)
    for (const task of tasksRes.data || []) {
      if (!task.due_date) continue;
      const due = parseISO(task.due_date);
      if (isValid(due) && due < todayMidnight) {
        alerts.push({
          id: `task-overdue-${task.id}`,
          category: "board",
          severity: task.priority === "urgent" ? "urgent" : "warning",
          title: `Công việc quá hạn: ${task.title}`,
          description: "Mở Nhiệm vụ cá nhân để xử lý hoặc xếp lại hạn.",
          href: "/tasks?tab=overdue",
          createdAt: task.due_date,
        });
      }
    }

    // 4. Unread AI Briefings
    for (const br of briefingsRes.data || []) {
      alerts.push({
        id: `briefing-${br.id}`,
        category: "briefing",
        severity: "info",
        title: br.title,
        description:
          br.briefing_type === "weekly_review"
            ? "Báo cáo tổng kết tuần AI mới sẵn sàng."
            : "Bản tin Morning Briefing mới từ AI.",
        href: "/dashboard",
        createdAt: br.created_at,
      });
    }

    // 5. Recent in-app notification logs
    for (const log of logsRes.data || []) {
      alerts.push({
        id: `log-${log.id}`,
        category: "system",
        severity: "info",
        title: log.title,
        description: log.body,
        href: "/dashboard",
        createdAt: log.created_at,
      });
    }

    // Sort urgent first
    const weight = { urgent: 0, warning: 1, info: 2 };
    alerts.sort((a, b) => weight[a.severity] - weight[b.severity]);

    return { success: true, alerts: alerts.slice(0, 20) };
  } catch (err: any) {
    return {
      success: false,
      alerts: [],
      error: err?.message || "Lỗi tải thông báo.",
    };
  }
}

export async function markBriefingsReadAction(): Promise<{ success: boolean }> {
  if (isLocalDemoMode()) return { success: true };
  try {
    const supabase = await createClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (!user) return { success: false };

    await supabase
      .from("ai_briefings")
      .update({ is_read: true })
      .eq("user_id", user.id)
      .eq("is_read", false);

    return { success: true };
  } catch {
    return { success: false };
  }
}
