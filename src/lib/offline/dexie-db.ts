import Dexie, { type Table } from "dexie";
import {
  CurrencyCode,
  NoteType,
  TaskPriority,
  TaskStatus,
  SyncActionType,
  SyncStatusType,
} from "@/types/database.types";

export interface LocalTask {
  id: string;
  user_id: string;
  project_id?: string | null;
  title: string;
  description: string | null;
  status: TaskStatus;
  priority: TaskPriority;
  due_date: string | null;
  estimated_minutes?: number;
  is_recurring?: boolean;
  recurrence_rule?: string | null;
  completed_at?: string | null;
  created_at: string;
  updated_at: string;
  completed?: boolean;
  _synced?: boolean;
}

export interface LocalCard {
  id: string;
  board_id: string;
  project_id?: string;
  list_id: string;
  creator_id: string;
  title: string;
  description: string | null;
  position: number;
  priority: TaskPriority;
  due_date?: string | null;
  is_completed?: boolean;
  attached_drive_file_ids: string[];
  created_at: string;
  updated_at: string;
  column_id?: string;
  user_id?: string;
  content?: string | null;
  _synced?: boolean;
}

export interface LocalTransaction {
  id: string;
  user_id: string;
  wallet_id?: string;
  category_id?: string | null;
  type?: "income" | "expense" | "transfer";
  amount: number;
  currency: CurrencyCode;
  amount_in_vnd: number;
  note: string | null;
  merchant_or_payee?: string | null;
  transaction_date: string;
  is_split: boolean;
  attached_receipt_file_ids?: string[];
  created_at: string;
  updated_at: string;
  amount_vnd?: number;
  category?: string;
  description?: string;
  _synced?: boolean;
}

export interface LocalNote {
  id: string;
  user_id: string;
  notebook_id?: string | null;
  project_id?: string | null;
  linked_card_id?: string | null;
  linked_contact_id?: string | null;
  title: string;
  content: string;
  excerpt?: string | null;
  note_type?: NoteType;
  journal_date?: string | null;
  source_url?: string | null;
  tags: string[];
  is_pinned?: boolean;
  is_archived?: boolean;
  word_count?: number;
  attached_drive_file_ids: string[];
  created_at: string;
  updated_at: string;
  is_vault?: boolean;
  embedding?: number[] | null;
  _synced?: boolean;
}

export interface LocalHabit {
  id: string;
  user_id: string;
  title: string;
  description: string | null;
  category: string;
  icon: string;
  color: string;
  frequency: string;
  target_count: number;
  unit: string;
  reminder_time: string | null;
  current_streak: number;
  best_streak: number;
  total_completions: number;
  is_archived: boolean;
  created_at: string;
  updated_at: string;
  _synced?: boolean;
}

export interface LocalHabitLog {
  id: string;
  habit_id: string;
  user_id: string;
  completed_date: string;
  count: number;
  note: string | null;
  created_at: string;
  log_date?: string;
  completed?: boolean;
  value?: number | null;
  notes?: string | null;
  _synced?: boolean;
}

export interface LocalCalendarEvent {
  id: string;
  user_id: string;
  project_id?: string | null;
  card_id?: string | null;
  task_id?: string | null;
  title: string;
  description: string;
  start_time: string;
  end_time: string;
  is_all_day: boolean;
  color: string;
  location: string | null;
  google_calendar_event_id?: string | null;
  sync_status: "local" | "synced" | "pending";
  created_at: string;
  updated_at: string;
  _synced?: boolean;
}

export interface LocalCrmContact {
  id: string;
  user_id: string;
  project_id?: string | null;
  full_name: string;
  relationship: string;
  company: string | null;
  role_title: string | null;
  email: string | null;
  phone: string | null;
  telegram_handle: string | null;
  birthday: string | null;
  contact_frequency_days: number;
  last_contacted_at: string | null;
  tags: string[];
  notes_and_preferences: string | null;
  is_favorite: boolean;
  created_at: string;
  updated_at: string;
  _synced?: boolean;
}

export type OfflineEntityType =
  | "tasks"
  | "cards"
  | "transactions"
  | "notes"
  | "habit_logs"
  | "calendar_events"
  | "habits"
  | "crm_contacts";

export interface SyncQueueItem {
  id: string;
  userId?: string;
  entityType: OfflineEntityType;
  action: SyncActionType;
  entityId: string;
  payload: Record<string, unknown>;
  status: SyncStatusType;
  retryCount: number;
  createdAt: number;
  lastAttemptAt?: number;
  lastError?: string;
}

export class WorkspaceDexieDB extends Dexie {
  tasks!: Table<LocalTask, string>;
  cards!: Table<LocalCard, string>;
  transactions!: Table<LocalTransaction, string>;
  notes!: Table<LocalNote, string>;
  habits!: Table<LocalHabit, string>;
  habit_logs!: Table<LocalHabitLog, string>;
  calendar_events!: Table<LocalCalendarEvent, string>;
  crm_contacts!: Table<LocalCrmContact, string>;
  sync_queue!: Table<SyncQueueItem, string>;

  constructor() {
    super("WorkspaceOS_OfflineDB");

    this.version(1).stores({
      tasks: "id, user_id, completed, priority, due_date, updated_at",
      cards: "id, board_id, column_id, user_id, position, updated_at",
      transactions: "id, user_id, transaction_date, category, currency, updated_at",
      notes: "id, user_id, is_vault, updated_at, *tags",
      habit_logs: "id, habit_id, user_id, log_date, completed",
      sync_queue: "id, entityType, action, entityId, status, createdAt, retryCount",
    });

    this.version(2).stores({
      tasks: "id, user_id, status, priority, due_date, updated_at",
      cards: "id, board_id, list_id, creator_id, position, updated_at",
      transactions: "id, user_id, wallet_id, category_id, transaction_date, currency, updated_at",
      notes: "id, user_id, notebook_id, is_archived, updated_at, *tags",
      habit_logs: "id, habit_id, user_id, completed_date",
      sync_queue: "id, entityType, action, entityId, status, createdAt, retryCount",
    });

    this.version(3).stores({
      tasks: "id, user_id, status, priority, due_date, updated_at",
      cards: "id, board_id, list_id, creator_id, position, updated_at",
      transactions: "id, user_id, wallet_id, category_id, transaction_date, currency, updated_at",
      notes: "id, user_id, notebook_id, is_archived, updated_at, *tags",
      habits: "id, user_id, category, is_archived, updated_at",
      habit_logs: "id, habit_id, user_id, completed_date",
      calendar_events: "id, user_id, project_id, start_time, end_time, updated_at",
      crm_contacts: "id, user_id, project_id, relationship, updated_at",
      sync_queue: "id, entityType, action, entityId, status, createdAt, retryCount",
    });
  }
}

export const db = new WorkspaceDexieDB();
