"use server";

import { createClient } from "@/lib/supabase/server";
import { isLocalDemoMode } from "@/lib/demo-mode";
import { requireModuleUnlock } from "@/lib/security/module-lock";
import { uuidSchema } from "@/lib/security/validators";
import {
  BASELINE_RATES_TO_VND,
  CurrencyCode,
  getExchangeRates,
} from "@/lib/currency/exchange-rate";
import {
  Board,
  BoardLabel,
  CalendarEvent,
  CardAttachment,
  CardChecklist,
  DistractionLog,
  ExpenseSplitWithParticipants,
  FinanceCategory,
  FocusSession,
  FocusSettings,
  KanbanCard,
  KanbanCardWithDetails,
  KanbanList,
  NotebookWithNotesCount,
  NoteWithDetails,
  PersonalTask,
  Project,
  ProjectMemberWithProfile,
  SubscriptionWithDetails,
  TransactionWithDetails,
  Wallet,
} from "@/types/database.types";
import { endOfDay, format, startOfDay, subMonths } from "date-fns";
import { fromZonedTime, toZonedTime } from "date-fns-tz";

type ServerSupabase = Awaited<ReturnType<typeof createClient>>;

async function fetchAccessibleCardsInternal(
  supabase: ServerSupabase,
  userId: string,
  includeCompleted: boolean
): Promise<KanbanCardWithDetails[]> {
  const [assigneesRes, membershipsRes, ownedProjectsRes] = await Promise.all([
    supabase.from("card_assignees").select("card_id").eq("user_id", userId),
    supabase.from("project_members").select("project_id").eq("user_id", userId),
    supabase
      .from("projects")
      .select("id")
      .eq("owner_id", userId)
      .eq("is_archived", false),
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

async function fetchUserProjectsInternal(
  supabase: ServerSupabase,
  userId: string
): Promise<Project[]> {
  const { data: memberProjects } = await supabase
    .from("project_members")
    .select("project_id, projects (*)")
    .eq("user_id", userId);

  return (memberProjects || [])
    .map((item: any) => item.projects)
    .filter((p: any): p is Project => !!p && !p.is_archived);
}

// =============================================================================
// 1. DASHBOARD BOOTSTRAP (7 actions -> 1 auth check + parallel SQL)
// =============================================================================

export interface DashboardBootstrapPayload {
  projects: Project[];
  tasks: PersonalTask[];
  events: CalendarEvent[];
  cards: KanbanCardWithDetails[];
  todaySpendVnd: number;
  isFinanceLocked: boolean;
  todayFocusMinutes: number;
  todayFocusSessions: number;
  notesCount: number;
}

export async function getDashboardBootstrapAction(): Promise<{
  success: boolean;
  data?: DashboardBootstrapPayload;
  error?: string;
}> {
  if (isLocalDemoMode()) {
    return {
      success: true,
      data: {
        projects: [],
        tasks: [],
        events: [],
        cards: [],
        todaySpendVnd: 0,
        isFinanceLocked: false,
        todayFocusMinutes: 0,
        todayFocusSessions: 0,
        notesCount: 0,
      },
    };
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

    const now = new Date();
    const todayStart = startOfDay(now).toISOString();
    const todayEnd = endOfDay(now).toISOString();
    const todayEndMs = new Date(todayEnd).getTime();

    const financeLockError = await requireModuleUnlock(user.id, "finance");
    const isFinanceLocked = Boolean(financeLockError);

    const [
      projects,
      tasksRes,
      eventsRes,
      cards,
      txRes,
      focusRes,
      notesCountRes,
      profileRes,
    ] = await Promise.all([
      fetchUserProjectsInternal(supabase, user.id),
      supabase
        .from("tasks")
        .select("*")
        .eq("user_id", user.id)
        .order("due_date", { ascending: true, nullsFirst: false })
        .order("created_at", { ascending: false }),
      supabase
        .from("calendar_events")
        .select("*")
        .eq("user_id", user.id)
        .gte("end_time", todayStart)
        .lte("start_time", todayEnd)
        .order("start_time", { ascending: true }),
      fetchAccessibleCardsInternal(supabase, user.id, true),
      isFinanceLocked
        ? Promise.resolve({ data: null, error: null })
        : supabase
            .from("transactions")
            .select("type, amount_in_vnd, transaction_date")
            .eq("user_id", user.id)
            .gte("transaction_date", todayStart)
            .limit(100),
      supabase
        .from("focus_sessions")
        .select("mode, status, actual_seconds, started_at")
        .eq("user_id", user.id)
        .eq("status", "completed")
        .in("mode", ["pomodoro", "deep_work", "stopwatch"])
        .gte("started_at", new Date(now.getTime() - 2 * 86_400_000).toISOString())
        .limit(200),
      supabase
        .from("notes")
        .select("id", { count: "exact", head: true })
        .eq("user_id", user.id)
        .eq("is_archived", false),
      supabase
        .from("profiles")
        .select("timezone")
        .eq("id", user.id)
        .maybeSingle(),
    ]);

    let todaySpendVnd = 0;
    if (!isFinanceLocked && txRes.data) {
      todaySpendVnd = txRes.data.reduce((sum, tx) => {
        const txMs = new Date(tx.transaction_date).getTime();
        if (tx.type === "expense" && txMs <= todayEndMs) {
          return sum + (tx.amount_in_vnd || 0);
        }
        return sum;
      }, 0);
    }

    const userTz = profileRes.data?.timezone || "Asia/Ho_Chi_Minh";
    const zonedNow = toZonedTime(now, userTz);
    const localTodayStr = format(zonedNow, "yyyy-MM-dd");
    const localDayStartIso = fromZonedTime(startOfDay(zonedNow), userTz).toISOString();
    const localDayStartMs = new Date(localDayStartIso).getTime();

    let todayFocusSeconds = 0;
    let todayFocusSessions = 0;
    for (const s of focusRes.data || []) {
      const sMs = new Date(s.started_at).getTime();
      if (sMs >= localDayStartMs && format(toZonedTime(new Date(s.started_at), userTz), "yyyy-MM-dd") === localTodayStr) {
        todayFocusSeconds += s.actual_seconds || 0;
        if (s.mode === "pomodoro" || s.mode === "deep_work") {
          todayFocusSessions += 1;
        }
      }
    }

    return {
      success: true,
      data: {
        projects,
        tasks: (tasksRes.data || []) as PersonalTask[],
        events: (eventsRes.data || []) as CalendarEvent[],
        cards,
        todaySpendVnd,
        isFinanceLocked,
        todayFocusMinutes: Math.round(todayFocusSeconds / 60),
        todayFocusSessions,
        notesCount: notesCountRes.count ?? 0,
      },
    };
  } catch (err: any) {
    return {
      success: false,
      error: err?.message || "Lỗi tải dữ liệu Dashboard.",
    };
  }
}

// =============================================================================
// 2. BOARDS BOOTSTRAP (3-tier waterfall -> 1 round-trip, 1 auth check)
// =============================================================================

export interface BoardsBootstrapPayload {
  projects: Project[];
  selectedProjectId: string;
  members: ProjectMemberWithProfile[];
  boards: Board[];
  selectedBoardId: string;
  lists: KanbanList[];
  cards: KanbanCardWithDetails[];
  labels: BoardLabel[];
}

export async function getBoardsBootstrapAction(
  preferredProjectId?: string,
  preferredBoardId?: string
): Promise<{
  success: boolean;
  data?: BoardsBootstrapPayload;
  error?: string;
}> {
  if (isLocalDemoMode()) {
    return {
      success: true,
      data: {
        projects: [],
        selectedProjectId: "",
        members: [],
        boards: [],
        selectedBoardId: "",
        lists: [],
        cards: [],
        labels: [],
      },
    };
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

    const projects = await fetchUserProjectsInternal(supabase, user.id);
    if (projects.length === 0) {
      return {
        success: true,
        data: {
          projects: [],
          selectedProjectId: "",
          members: [],
          boards: [],
          selectedBoardId: "",
          lists: [],
          cards: [],
          labels: [],
        },
      };
    }

    const currentProject =
      (preferredProjectId
        ? projects.find((p) => p.id === preferredProjectId)
        : undefined) || projects[0];

    const [membersRes, boardsRes] = await Promise.all([
      supabase
        .from("project_members")
        .select("*, profile:profiles(id, email, full_name, avatar_url)")
        .eq("project_id", currentProject.id),
      supabase
        .from("boards")
        .select("*")
        .eq("project_id", currentProject.id)
        .order("position", { ascending: true }),
    ]);

    const boards = (boardsRes.data || []) as Board[];
    const members = (membersRes.data || []) as unknown as ProjectMemberWithProfile[];

    if (boards.length === 0) {
      return {
        success: true,
        data: {
          projects,
          selectedProjectId: currentProject.id,
          members,
          boards: [],
          selectedBoardId: "",
          lists: [],
          cards: [],
          labels: [],
        },
      };
    }

    const selectedBoardId =
      (preferredBoardId
        ? boards.find((b) => b.id === preferredBoardId)?.id
        : undefined) || boards[0].id;

    const [listsRes, labelsRes, cardsRes] = await Promise.all([
      supabase
        .from("lists")
        .select("*")
        .eq("board_id", selectedBoardId)
        .order("position", { ascending: true }),
      supabase.from("board_labels").select("*").eq("board_id", selectedBoardId),
      supabase
        .from("cards")
        .select("*")
        .eq("board_id", selectedBoardId)
        .order("position", { ascending: true }),
    ]);

    const rawCards = cardsRes.data || [];
    let enrichedCards: KanbanCardWithDetails[] = [];

    if (rawCards.length > 0) {
      const cardIds = rawCards.map((c) => c.id);
      const [assigneesRes, labelLinksRes, checklistsRes, attachmentsRes] =
        await Promise.all([
          supabase
            .from("card_assignees")
            .select("card_id, user_id, profile:profiles(id, email, full_name, avatar_url)")
            .in("card_id", cardIds),
          supabase
            .from("card_label_links")
            .select("card_id, label:board_labels(*)")
            .in("card_id", cardIds),
          supabase
            .from("card_checklists")
            .select("*")
            .in("card_id", cardIds)
            .order("position", { ascending: true }),
          supabase
            .from("card_attachments")
            .select("*")
            .in("card_id", cardIds)
            .order("created_at", { ascending: false }),
        ]);

      const assigneesByCard = new Map<string, any[]>();
      (assigneesRes.data || []).forEach((a) => {
        const list = assigneesByCard.get(a.card_id) || [];
        list.push(a);
        assigneesByCard.set(a.card_id, list);
      });

      const labelsByCard = new Map<string, BoardLabel[]>();
      (labelLinksRes.data || []).forEach((l: any) => {
        if (l.label) {
          const list = labelsByCard.get(l.card_id) || [];
          list.push(l.label);
          labelsByCard.set(l.card_id, list);
        }
      });

      const checklistsByCard = new Map<string, CardChecklist[]>();
      (checklistsRes.data || []).forEach((c) => {
        const list = checklistsByCard.get(c.card_id) || [];
        list.push(c as CardChecklist);
        checklistsByCard.set(c.card_id, list);
      });

      const attachmentsByCard = new Map<string, CardAttachment[]>();
      (attachmentsRes.data || []).forEach((att) => {
        const list = attachmentsByCard.get(att.card_id) || [];
        list.push(att as CardAttachment);
        attachmentsByCard.set(att.card_id, list);
      });

      enrichedCards = rawCards.map((c) => ({
        ...(c as KanbanCard),
        assignees: assigneesByCard.get(c.id) || [],
        labels: labelsByCard.get(c.id) || [],
        checklists: checklistsByCard.get(c.id) || [],
        attachments: attachmentsByCard.get(c.id) || [],
      }));
    }

    return {
      success: true,
      data: {
        projects,
        selectedProjectId: currentProject.id,
        members,
        boards,
        selectedBoardId,
        lists: (listsRes.data || []) as KanbanList[],
        cards: enrichedCards,
        labels: (labelsRes.data || []) as BoardLabel[],
      },
    };
  } catch (err: any) {
    return {
      success: false,
      error: err?.message || "Lỗi tải dữ liệu Kanban.",
    };
  }
}

// =============================================================================
// 3. FINANCE BOOTSTRAP (9 actions -> 1 auth + 1 lock check + parallel SQL)
// =============================================================================

export interface FinanceBootstrapPayload {
  rates: Record<CurrencyCode, number>;
  projects: Project[];
  boardCards: Pick<KanbanCardWithDetails, "project_id" | "stopwatch_total_seconds">[];
  wallets: Wallet[];
  categories: FinanceCategory[];
  transactions: TransactionWithDetails[];
  projectPnlTransactions: Pick<TransactionWithDetails, "project_id" | "type" | "amount_in_vnd">[];
  splits: ExpenseSplitWithParticipants[];
  subscriptions: SubscriptionWithDetails[];
}

export async function getFinanceBootstrapAction(): Promise<{
  success: boolean;
  data?: FinanceBootstrapPayload;
  error?: string;
}> {
  if (isLocalDemoMode()) {
    return {
      success: true,
      data: {
        rates: BASELINE_RATES_TO_VND,
        projects: [],
        boardCards: [],
        wallets: [],
        categories: [],
        transactions: [],
        projectPnlTransactions: [],
        splits: [],
        subscriptions: [],
      },
    };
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

    const lockError = await requireModuleUnlock(user.id, "finance");
    if (lockError) {
      return { success: false, error: lockError };
    }

    const sixMonthsAgoIso = subMonths(new Date(), 6).toISOString();

    const [
      ratesResult,
      projects,
      accessibleCards,
      walletsRes,
      categoriesRes,
      txRes,
      pnlRes,
      splitsRes,
      subsRes,
    ] = await Promise.all([
      getExchangeRates().catch(() => BASELINE_RATES_TO_VND),
      fetchUserProjectsInternal(supabase, user.id),
      fetchAccessibleCardsInternal(supabase, user.id, true),
      supabase
        .from("wallets")
        .select("*")
        .eq("user_id", user.id)
        .order("is_default", { ascending: false })
        .order("created_at", { ascending: true }),
      supabase
        .from("finance_categories")
        .select("*")
        .or(`is_system.eq.true,user_id.eq.${user.id}`)
        .order("type", { ascending: false })
        .order("name", { ascending: true }),
      supabase
        .from("transactions")
        .select(`
          *,
          wallet:wallets!transactions_wallet_id_fkey(id, name, currency, color, icon, type),
          to_wallet:wallets!transactions_to_wallet_id_fkey(id, name, currency, color, icon),
          category:finance_categories(id, name, color, icon, type),
          project:projects(id, name, color)
        `)
        .eq("user_id", user.id)
        .gte("transaction_date", sixMonthsAgoIso)
        .order("transaction_date", { ascending: false })
        .limit(500),
      supabase
        .from("transactions")
        .select("project_id, type, amount_in_vnd")
        .eq("user_id", user.id)
        .not("project_id", "is", null)
        .in("type", ["income", "expense"])
        .limit(5000),
      supabase
        .from("expense_splits")
        .select(`
          *,
          participants:expense_split_participants(*),
          project:projects(id, name, color),
          creator:profiles(id, full_name, email, avatar_url)
        `)
        .eq("creator_id", user.id)
        .order("split_date", { ascending: false }),
      supabase
        .from("subscriptions")
        .select(`
          *,
          wallet:wallets(id, name, currency),
          category:finance_categories(id, name, color, icon)
        `)
        .eq("user_id", user.id)
        .order("next_billing_date", { ascending: true }),
    ]);

    return {
      success: true,
      data: {
        rates: ratesResult || BASELINE_RATES_TO_VND,
        projects,
        boardCards: accessibleCards.map((c) => ({
          project_id: c.project_id,
          stopwatch_total_seconds: c.stopwatch_total_seconds || 0,
        })),
        wallets: (walletsRes.data || []) as Wallet[],
        categories: (categoriesRes.data || []) as FinanceCategory[],
        transactions: (txRes.data || []) as unknown as TransactionWithDetails[],
        projectPnlTransactions: (pnlRes.data || []) as Pick<
          TransactionWithDetails,
          "project_id" | "type" | "amount_in_vnd"
        >[],
        splits: (splitsRes.data || []) as unknown as ExpenseSplitWithParticipants[],
        subscriptions: (subsRes.data || []) as unknown as SubscriptionWithDetails[],
      },
    };
  } catch (err: any) {
    return {
      success: false,
      error: err?.message || "Lỗi đồng bộ dữ liệu Tài chính.",
    };
  }
}

// =============================================================================
// 4. CALENDAR BOOTSTRAP (5 actions -> 1 round-trip, 1 auth check)
// =============================================================================

export interface CalendarBootstrapPayload {
  projects: Project[];
  tasks: PersonalTask[];
  cards: KanbanCardWithDetails[];
  events: CalendarEvent[];
  focusSessions: FocusSession[];
}

export async function getCalendarBootstrapAction(
  intervalStartIso: string,
  intervalEndIso: string
): Promise<{
  success: boolean;
  data?: CalendarBootstrapPayload;
  error?: string;
}> {
  if (isLocalDemoMode()) {
    return {
      success: true,
      data: {
        projects: [],
        tasks: [],
        cards: [],
        events: [],
        focusSessions: [],
      },
    };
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

    const [projects, tasksRes, cards, focusRes] = await Promise.all([
      fetchUserProjectsInternal(supabase, user.id),
      supabase
        .from("tasks")
        .select("*")
        .eq("user_id", user.id)
        .order("due_date", { ascending: true, nullsFirst: false })
        .order("created_at", { ascending: false }),
      fetchAccessibleCardsInternal(supabase, user.id, true),
      supabase
        .from("focus_sessions")
        .select("*")
        .eq("user_id", user.id)
        .eq("status", "completed")
        .in("mode", ["pomodoro", "deep_work", "stopwatch"])
        .gte("started_at", intervalStartIso)
        .lte("started_at", intervalEndIso)
        .order("started_at", { ascending: true })
        .limit(200),
    ]);

    const safeProjectIds = projects
      .map((p) => p.id)
      .filter((pid) => uuidSchema.safeParse(pid).success);

    let eventsQuery = supabase
      .from("calendar_events")
      .select("*")
      .gte("end_time", intervalStartIso)
      .lte("start_time", intervalEndIso)
      .order("start_time", { ascending: true });

    if (safeProjectIds.length > 0) {
      eventsQuery = eventsQuery.or(
        `user_id.eq.${user.id},project_id.in.(${safeProjectIds.join(",")})`
      );
    } else {
      eventsQuery = eventsQuery.eq("user_id", user.id);
    }

    const eventsRes = await eventsQuery;

    return {
      success: true,
      data: {
        projects,
        tasks: (tasksRes.data || []) as PersonalTask[],
        cards,
        events: (eventsRes.data || []) as CalendarEvent[],
        focusSessions: (focusRes.data || []) as FocusSession[],
      },
    };
  } catch (err: any) {
    return {
      success: false,
      error: err?.message || "Lỗi đồng bộ dữ liệu Lịch.",
    };
  }
}

// =============================================================================
// 5. NOTES BOOTSTRAP (5 actions -> 1 round-trip, 1 auth check)
// =============================================================================

export interface NotesBootstrapPayload {
  notebooks: NotebookWithNotesCount[];
  notes: NoteWithDetails[];
  linkedProjects: { id: string; name: string; color: string }[];
  linkedCards: { id: string; title: string }[];
  linkedContacts: { id: string; full_name: string }[];
}

export async function getNotesBootstrapAction(): Promise<{
  success: boolean;
  data?: NotesBootstrapPayload;
  error?: string;
}> {
  if (isLocalDemoMode()) {
    return {
      success: true,
      data: {
        notebooks: [],
        notes: [],
        linkedProjects: [],
        linkedCards: [],
        linkedContacts: [],
      },
    };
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

    const [notebooksRes, notesRes, projects, cards, contactsRes] =
      await Promise.all([
        supabase
          .from("notebooks")
          .select("*")
          .eq("user_id", user.id)
          .order("is_default", { ascending: false })
          .order("name", { ascending: true }),
        supabase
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
          .eq("user_id", user.id)
          .order("is_pinned", { ascending: false })
          .order("updated_at", { ascending: false }),
        fetchUserProjectsInternal(supabase, user.id),
        fetchAccessibleCardsInternal(supabase, user.id, false),
        supabase
          .from("crm_contacts")
          .select("id, full_name")
          .eq("user_id", user.id)
          .order("full_name", { ascending: true }),
      ]);

    const notes = (notesRes.data || []) as unknown as NoteWithDetails[];
    const countMap: Record<string, number> = {};
    for (const n of notes) {
      if (n.notebook_id && !n.is_archived) {
        countMap[n.notebook_id] = (countMap[n.notebook_id] || 0) + 1;
      }
    }

    const notebooks: NotebookWithNotesCount[] = (notebooksRes.data || []).map(
      (nb) => ({
        ...nb,
        notes_count: countMap[nb.id] || 0,
      })
    );

    return {
      success: true,
      data: {
        notebooks,
        notes,
        linkedProjects: projects.map((p) => ({
          id: p.id,
          name: p.name,
          color: p.color,
        })),
        linkedCards: cards.map((c) => ({ id: c.id, title: c.title })),
        linkedContacts: (contactsRes.data || []).map((ct) => ({
          id: ct.id,
          full_name: ct.full_name,
        })),
      },
    };
  } catch (err: any) {
    return {
      success: false,
      error: err?.message || "Lỗi tải dữ liệu Ghi chú.",
    };
  }
}

// =============================================================================
// 6. TASKS BOOTSTRAP (2 actions -> 1 round-trip, 1 auth check)
// =============================================================================

export interface TasksBootstrapPayload {
  tasks: PersonalTask[];
  projects: Project[];
}

export async function getTasksBootstrapAction(): Promise<{
  success: boolean;
  data?: TasksBootstrapPayload;
  error?: string;
}> {
  if (isLocalDemoMode()) {
    return {
      success: true,
      data: { tasks: [], projects: [] },
    };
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

    const [tasksRes, projects] = await Promise.all([
      supabase
        .from("tasks")
        .select("*")
        .eq("user_id", user.id)
        .order("due_date", { ascending: true, nullsFirst: false })
        .order("created_at", { ascending: false }),
      fetchUserProjectsInternal(supabase, user.id),
    ]);

    return {
      success: true,
      data: {
        tasks: (tasksRes.data || []) as PersonalTask[],
        projects,
      },
    };
  } catch (err: any) {
    return {
      success: false,
      error: err?.message || "Lỗi tải danh sách công việc.",
    };
  }
}

// =============================================================================
// 7. POMODORO / FOCUS STUDIO BOOTSTRAP (4 actions -> 1 round-trip, 1 auth check)
// =============================================================================

export interface PomodoroBootstrapPayload {
  settings: FocusSettings;
  projects: Project[];
  tasks: PersonalTask[];
  cards: KanbanCardWithDetails[];
  distractions: DistractionLog[];
}

export async function getPomodoroBootstrapAction(): Promise<{
  success: boolean;
  data?: PomodoroBootstrapPayload;
  error?: string;
}> {
  const fallbackSettings: FocusSettings = {
    user_id: "demo-user-id",
    focus_minutes: 25,
    short_break_minutes: 5,
    long_break_minutes: 15,
    long_break_interval: 4,
    auto_start_breaks: false,
    auto_start_pomodoros: false,
    daily_goal_minutes: 240,
    updated_at: new Date().toISOString(),
  };

  if (isLocalDemoMode()) {
    return {
      success: true,
      data: {
        settings: fallbackSettings,
        projects: [],
        tasks: [],
        cards: [],
        distractions: [],
      },
    };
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

    const [settingsRes, projects, tasksRes, cards, distRes] = await Promise.all([
      supabase
        .from("focus_settings")
        .select("*")
        .eq("user_id", user.id)
        .maybeSingle(),
      fetchUserProjectsInternal(supabase, user.id),
      supabase
        .from("tasks")
        .select("*")
        .eq("user_id", user.id)
        .neq("status", "done")
        .order("due_date", { ascending: true, nullsFirst: false }),
      fetchAccessibleCardsInternal(supabase, user.id, false),
      supabase
        .from("distraction_logs")
        .select("*")
        .eq("user_id", user.id)
        .order("created_at", { ascending: false })
        .limit(20),
    ]);

    const settings: FocusSettings = settingsRes.data
      ? (settingsRes.data as FocusSettings)
      : { ...fallbackSettings, user_id: user.id };

    return {
      success: true,
      data: {
        settings,
        projects,
        tasks: (tasksRes.data || []) as PersonalTask[],
        cards,
        distractions: (distRes.data || []) as DistractionLog[],
      },
    };
  } catch (err: any) {
    return {
      success: false,
      error: err?.message || "Lỗi tải dữ liệu Focus Studio.",
    };
  }
}
