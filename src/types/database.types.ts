export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[];

export type CurrencyCode = "VND" | "USD" | "EUR" | "JPY" | "GBP" | "SGD" | "USDT";
export type ProjectRole = "owner" | "admin" | "editor" | "member" | "viewer";
export type TaskPriority = "urgent" | "high" | "medium" | "low";
export type TaskStatus = "todo" | "in_progress" | "done";
export type RecurrenceRule = "daily" | "weekdays" | "weekly" | "monthly";
export type NotificationChannel = "in_app" | "telegram" | "email" | "push";
export type AITaskType = "fast_nlp" | "vision_ocr" | "deep_reasoning" | "embedding" | "voice_stt";
export type SyncActionType = "INSERT" | "UPDATE" | "DELETE";
export type SyncStatusType = "PENDING" | "PROCESSING" | "SUCCESS" | "CONFLICT_RESOLVED" | "FAILED";
export type FocusMode = "pomodoro" | "deep_work" | "stopwatch" | "short_break" | "long_break";
export type FocusSessionStatus = "completed" | "interrupted" | "in_progress";
export type WalletType = "cash" | "bank" | "credit" | "e_wallet" | "investment" | "crypto";
export type TransactionType = "income" | "expense" | "transfer";
export type SplitMethod = "equal" | "exact" | "percentage";
export type BillingCycle = "weekly" | "monthly" | "quarterly" | "yearly";
export type SubscriptionStatus = "active" | "paused" | "cancelled";
export type HabitCategory = "health" | "learning" | "mindfulness" | "productivity" | "finance";
export type HabitFrequency = "daily" | "weekdays" | "weekly";
export type CRMRelationship = "client" | "partner" | "colleague" | "mentor" | "friend" | "family";
export type CRMInteractionType = "call" | "meeting" | "message" | "coffee_meal" | "email" | "gift";
export type VaultCategory = "login" | "bank_card" | "identity_doc" | "crypto_seed" | "api_ssh_key" | "secure_note" | "contract_pdf";
export type NoteType = "note" | "daily_journal" | "web_clip" | "meeting_note";
export type BriefingType = "morning_briefing" | "weekly_review";
export type DriveFolderCategory = "root" | "projects_root" | "project_folder" | "finance_receipts" | "second_brain_notes" | "encrypted_vault";
export type NotificationStatus = "pending" | "sent" | "failed";

export interface Database {
  public: {
    Tables: {
      profiles: {
        Row: {
          id: string;
          email: string;
          full_name: string | null;
          avatar_url: string | null;
          default_currency: CurrencyCode;
          locale: string;
          timezone: string;
          security_pin_hash: string | null;
          biometric_enabled: boolean;
          webauthn_credential_id: string | null;
          webauthn_public_key: string | null;
          lock_finance_module: boolean;
          lock_vault_module: boolean;
          auto_lock_timeout_minutes: number;
          morning_briefing_enabled: boolean;
          morning_briefing_time: string;
          notification_channels: NotificationChannel[];
          telegram_chat_id: string | null;
          push_subscription: Json | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id: string;
          email: string;
          full_name?: string | null;
          avatar_url?: string | null;
          default_currency?: CurrencyCode;
          locale?: string;
          timezone?: string;
          security_pin_hash?: string | null;
          biometric_enabled?: boolean;
          webauthn_credential_id?: string | null;
          webauthn_public_key?: string | null;
          lock_finance_module?: boolean;
          lock_vault_module?: boolean;
          auto_lock_timeout_minutes?: number;
          morning_briefing_enabled?: boolean;
          morning_briefing_time?: string;
          notification_channels?: NotificationChannel[];
          telegram_chat_id?: string | null;
          push_subscription?: Json | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          email?: string;
          full_name?: string | null;
          avatar_url?: string | null;
          default_currency?: CurrencyCode;
          locale?: string;
          timezone?: string;
          security_pin_hash?: string | null;
          biometric_enabled?: boolean;
          webauthn_credential_id?: string | null;
          webauthn_public_key?: string | null;
          lock_finance_module?: boolean;
          lock_vault_module?: boolean;
          auto_lock_timeout_minutes?: number;
          morning_briefing_enabled?: boolean;
          morning_briefing_time?: string;
          notification_channels?: NotificationChannel[];
          telegram_chat_id?: string | null;
          push_subscription?: Json | null;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      user_security_settings: {
        Row: {
          user_id: string;
          security_pin_hash: string | null;
          pin_failed_attempts: number;
          pin_locked_until: string | null;
          biometric_enabled: boolean;
          webauthn_credential_id: string | null;
          webauthn_public_key: string | null;
          webauthn_counter: number;
          webauthn_transports: string[] | null;
          webauthn_challenge: string | null;
          webauthn_challenge_expires_at: string | null;
          lock_finance_module: boolean;
          lock_vault_module: boolean;
          auto_lock_timeout_minutes: number;
          telegram_chat_id: string | null;
          telegram_link_token: string | null;
          telegram_link_expires_at: string | null;
          push_subscription: Json | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          user_id: string;
          security_pin_hash?: string | null;
          pin_failed_attempts?: number;
          pin_locked_until?: string | null;
          biometric_enabled?: boolean;
          webauthn_credential_id?: string | null;
          webauthn_public_key?: string | null;
          webauthn_counter?: number;
          webauthn_transports?: string[] | null;
          webauthn_challenge?: string | null;
          webauthn_challenge_expires_at?: string | null;
          lock_finance_module?: boolean;
          lock_vault_module?: boolean;
          auto_lock_timeout_minutes?: number;
          telegram_chat_id?: string | null;
          telegram_link_token?: string | null;
          telegram_link_expires_at?: string | null;
          push_subscription?: Json | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          user_id?: string;
          security_pin_hash?: string | null;
          pin_failed_attempts?: number;
          pin_locked_until?: string | null;
          biometric_enabled?: boolean;
          webauthn_credential_id?: string | null;
          webauthn_public_key?: string | null;
          webauthn_counter?: number;
          webauthn_transports?: string[] | null;
          webauthn_challenge?: string | null;
          webauthn_challenge_expires_at?: string | null;
          lock_finance_module?: boolean;
          lock_vault_module?: boolean;
          auto_lock_timeout_minutes?: number;
          telegram_chat_id?: string | null;
          telegram_link_token?: string | null;
          telegram_link_expires_at?: string | null;
          push_subscription?: Json | null;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      user_ai_keys: {
        Row: {
          id: string;
          user_id: string;
          provider: "openai" | "anthropic" | "google";
          encrypted_api_key: string;
          is_active: boolean;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          user_id: string;
          provider: "openai" | "anthropic" | "google";
          encrypted_api_key: string;
          is_active?: boolean;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          user_id?: string;
          provider?: "openai" | "anthropic" | "google";
          encrypted_api_key?: string;
          is_active?: boolean;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      ai_token_logs: {
        Row: {
          id: string;
          user_id: string;
          provider: string;
          model: string;
          prompt_tokens: number;
          completion_tokens: number;
          total_tokens: number;
          task_type: AITaskType;
          created_at: string;
        };
        Insert: {
          id?: string;
          user_id: string;
          provider: string;
          model: string;
          prompt_tokens?: number;
          completion_tokens?: number;
          task_type: AITaskType;
          created_at?: string;
        };
        Update: {
          id?: string;
          user_id?: string;
          provider?: string;
          model?: string;
          prompt_tokens?: number;
          completion_tokens?: number;
          task_type?: AITaskType;
          created_at?: string;
        };
        Relationships: [];
      };
      user_google_tokens: {
        Row: {
          id: string;
          user_id: string;
          encrypted_refresh_token: string;
          encrypted_access_token: string | null;
          token_type: string;
          connected_email: string | null;
          scopes: string[];
          is_valid: boolean;
          expires_at: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          user_id: string;
          encrypted_refresh_token: string;
          encrypted_access_token?: string | null;
          token_type?: string;
          connected_email?: string | null;
          scopes?: string[];
          is_valid?: boolean;
          expires_at?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          user_id?: string;
          encrypted_refresh_token?: string;
          encrypted_access_token?: string | null;
          token_type?: string;
          connected_email?: string | null;
          scopes?: string[];
          is_valid?: boolean;
          expires_at?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      sync_audit_logs: {
        Row: {
          id: string;
          user_id: string;
          client_mutation_id: string;
          entity_type: string;
          action: SyncActionType;
          status: "SUCCESS" | "CONFLICT_RESOLVED" | "FAILED";
          error_message: string | null;
          processed_at: string;
        };
        Insert: {
          id?: string;
          user_id: string;
          client_mutation_id: string;
          entity_type: string;
          action: SyncActionType;
          status: "SUCCESS" | "CONFLICT_RESOLVED" | "FAILED";
          error_message?: string | null;
          processed_at?: string;
        };
        Update: {
          id?: string;
          user_id?: string;
          client_mutation_id?: string;
          entity_type?: string;
          action?: SyncActionType;
          status?: "SUCCESS" | "CONFLICT_RESOLVED" | "FAILED";
          error_message?: string | null;
          processed_at?: string;
        };
        Relationships: [];
      };
      tasks: {
        Row: {
          id: string;
          user_id: string;
          project_id: string | null;
          title: string;
          description: string;
          status: TaskStatus;
          priority: TaskPriority;
          due_date: string | null;
          reminder_at: string | null;
          estimated_minutes: number;
          is_recurring: boolean;
          recurrence_rule: RecurrenceRule | null;
          google_calendar_event_id: string | null;
          completed_at: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          user_id: string;
          project_id?: string | null;
          title: string;
          description?: string;
          status?: TaskStatus;
          priority?: TaskPriority;
          due_date?: string | null;
          reminder_at?: string | null;
          estimated_minutes?: number;
          is_recurring?: boolean;
          recurrence_rule?: RecurrenceRule | null;
          google_calendar_event_id?: string | null;
          completed_at?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          user_id?: string;
          project_id?: string | null;
          title?: string;
          description?: string;
          status?: TaskStatus;
          priority?: TaskPriority;
          due_date?: string | null;
          reminder_at?: string | null;
          estimated_minutes?: number;
          is_recurring?: boolean;
          recurrence_rule?: RecurrenceRule | null;
          google_calendar_event_id?: string | null;
          completed_at?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      calendar_events: {
        Row: {
          id: string;
          user_id: string;
          project_id: string | null;
          card_id: string | null;
          task_id: string | null;
          title: string;
          description: string;
          start_time: string;
          end_time: string;
          is_all_day: boolean;
          color: string;
          location: string | null;
          google_calendar_event_id: string | null;
          sync_status: "local" | "synced" | "pending";
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          user_id: string;
          project_id?: string | null;
          card_id?: string | null;
          task_id?: string | null;
          title: string;
          description?: string;
          start_time: string;
          end_time: string;
          is_all_day?: boolean;
          color?: string;
          location?: string | null;
          google_calendar_event_id?: string | null;
          sync_status?: "local" | "synced" | "pending";
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          user_id?: string;
          project_id?: string | null;
          card_id?: string | null;
          task_id?: string | null;
          title?: string;
          description?: string;
          start_time?: string;
          end_time?: string;
          is_all_day?: boolean;
          color?: string;
          location?: string | null;
          google_calendar_event_id?: string | null;
          sync_status?: "local" | "synced" | "pending";
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      focus_settings: {
        Row: {
          user_id: string;
          focus_minutes: number;
          short_break_minutes: number;
          long_break_minutes: number;
          long_break_interval: number;
          auto_start_breaks: boolean;
          auto_start_pomodoros: boolean;
          daily_goal_minutes: number;
          updated_at: string;
        };
        Insert: {
          user_id: string;
          focus_minutes?: number;
          short_break_minutes?: number;
          long_break_minutes?: number;
          long_break_interval?: number;
          auto_start_breaks?: boolean;
          auto_start_pomodoros?: boolean;
          daily_goal_minutes?: number;
          updated_at?: string;
        };
        Update: {
          user_id?: string;
          focus_minutes?: number;
          short_break_minutes?: number;
          long_break_minutes?: number;
          long_break_interval?: number;
          auto_start_breaks?: boolean;
          auto_start_pomodoros?: boolean;
          daily_goal_minutes?: number;
          updated_at?: string;
        };
        Relationships: [];
      };
      focus_sessions: {
        Row: {
          id: string;
          user_id: string;
          project_id: string | null;
          card_id: string | null;
          task_id: string | null;
          mode: FocusMode;
          planned_seconds: number;
          actual_seconds: number;
          status: FocusSessionStatus;
          focus_rating: number | null;
          notes: string | null;
          started_at: string;
          ended_at: string | null;
          created_at: string;
        };
        Insert: {
          id?: string;
          user_id: string;
          project_id?: string | null;
          card_id?: string | null;
          task_id?: string | null;
          mode: FocusMode;
          planned_seconds: number;
          actual_seconds?: number;
          status: FocusSessionStatus;
          focus_rating?: number | null;
          notes?: string | null;
          started_at: string;
          ended_at?: string | null;
          created_at?: string;
        };
        Update: {
          id?: string;
          user_id?: string;
          project_id?: string | null;
          card_id?: string | null;
          task_id?: string | null;
          mode?: FocusMode;
          planned_seconds?: number;
          actual_seconds?: number;
          status?: FocusSessionStatus;
          focus_rating?: number | null;
          notes?: string | null;
          started_at?: string;
          ended_at?: string | null;
          created_at?: string;
        };
        Relationships: [];
      };
      distraction_logs: {
        Row: {
          id: string;
          user_id: string;
          session_id: string | null;
          content: string;
          converted_to_task_id: string | null;
          is_resolved: boolean;
          created_at: string;
        };
        Insert: {
          id?: string;
          user_id: string;
          session_id?: string | null;
          content: string;
          converted_to_task_id?: string | null;
          is_resolved?: boolean;
          created_at?: string;
        };
        Update: {
          id?: string;
          user_id?: string;
          session_id?: string | null;
          content?: string;
          converted_to_task_id?: string | null;
          is_resolved?: boolean;
          created_at?: string;
        };
        Relationships: [];
      };
      projects: {
        Row: {
          id: string;
          owner_id: string;
          name: string;
          description: string | null;
          color: string;
          currency: CurrencyCode;
          total_budget: number;
          default_hourly_rate: number;
          google_drive_folder_id: string | null;
          google_calendar_id: string | null;
          is_archived: boolean;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          owner_id: string;
          name: string;
          description?: string | null;
          color?: string;
          currency?: CurrencyCode;
          total_budget?: number;
          default_hourly_rate?: number;
          google_drive_folder_id?: string | null;
          google_calendar_id?: string | null;
          is_archived?: boolean;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          owner_id?: string;
          name?: string;
          description?: string | null;
          color?: string;
          currency?: CurrencyCode;
          total_budget?: number;
          default_hourly_rate?: number;
          google_drive_folder_id?: string | null;
          google_calendar_id?: string | null;
          is_archived?: boolean;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      project_members: {
        Row: {
          id: string;
          project_id: string;
          user_id: string;
          role: ProjectRole;
          hourly_rate: number | null;
          joined_at: string;
        };
        Insert: {
          id?: string;
          project_id: string;
          user_id: string;
          role?: ProjectRole;
          hourly_rate?: number | null;
          joined_at?: string;
        };
        Update: {
          id?: string;
          project_id?: string;
          user_id?: string;
          role?: ProjectRole;
          hourly_rate?: number | null;
          joined_at?: string;
        };
        Relationships: [];
      };
      boards: {
        Row: {
          id: string;
          project_id: string;
          name: string;
          position: number;
          background_style: string;
          is_starred: boolean;
          created_at: string;
        };
        Insert: {
          id?: string;
          project_id: string;
          name: string;
          position?: number;
          background_style?: string;
          is_starred?: boolean;
          created_at?: string;
        };
        Update: {
          id?: string;
          project_id?: string;
          name?: string;
          position?: number;
          background_style?: string;
          is_starred?: boolean;
          created_at?: string;
        };
        Relationships: [];
      };
      board_labels: {
        Row: {
          id: string;
          board_id: string;
          name: string;
          color: string;
        };
        Insert: {
          id?: string;
          board_id: string;
          name: string;
          color?: string;
        };
        Update: {
          id?: string;
          board_id?: string;
          name?: string;
          color?: string;
        };
        Relationships: [];
      };
      lists: {
        Row: {
          id: string;
          board_id: string;
          project_id: string;
          name: string;
          position: number;
          color: string;
          wip_limit: number | null;
          created_at: string;
        };
        Insert: {
          id?: string;
          board_id: string;
          project_id: string;
          name: string;
          position?: number;
          color?: string;
          wip_limit?: number | null;
          created_at?: string;
        };
        Update: {
          id?: string;
          board_id?: string;
          project_id?: string;
          name?: string;
          position?: number;
          color?: string;
          wip_limit?: number | null;
          created_at?: string;
        };
        Relationships: [];
      };
      cards: {
        Row: {
          id: string;
          list_id: string;
          board_id: string;
          project_id: string;
          creator_id: string;
          title: string;
          description: string;
          position: number;
          priority: TaskPriority;
          due_date: string | null;
          is_completed: boolean;
          cover_attachment_id: string | null;
          stopwatch_total_seconds: number;
          stopwatch_started_at: string | null;
          estimated_seconds: number | null;
          checklist_total: number;
          checklist_completed: number;
          google_calendar_event_id: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          list_id: string;
          board_id: string;
          project_id: string;
          creator_id: string;
          title: string;
          description?: string;
          position?: number;
          priority?: TaskPriority;
          due_date?: string | null;
          is_completed?: boolean;
          cover_attachment_id?: string | null;
          stopwatch_total_seconds?: number;
          stopwatch_started_at?: string | null;
          estimated_seconds?: number | null;
          checklist_total?: number;
          checklist_completed?: number;
          google_calendar_event_id?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          list_id?: string;
          board_id?: string;
          project_id?: string;
          creator_id?: string;
          title?: string;
          description?: string;
          position?: number;
          priority?: TaskPriority;
          due_date?: string | null;
          is_completed?: boolean;
          cover_attachment_id?: string | null;
          stopwatch_total_seconds?: number;
          stopwatch_started_at?: string | null;
          estimated_seconds?: number | null;
          checklist_total?: number;
          checklist_completed?: number;
          google_calendar_event_id?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      card_assignees: {
        Row: {
          card_id: string;
          user_id: string;
          assigned_at: string;
        };
        Insert: {
          card_id: string;
          user_id: string;
          assigned_at?: string;
        };
        Update: {
          card_id?: string;
          user_id?: string;
          assigned_at?: string;
        };
        Relationships: [];
      };
      card_label_links: {
        Row: {
          card_id: string;
          label_id: string;
        };
        Insert: {
          card_id: string;
          label_id: string;
        };
        Update: {
          card_id?: string;
          label_id?: string;
        };
        Relationships: [];
      };
      card_checklists: {
        Row: {
          id: string;
          card_id: string;
          title: string;
          is_completed: boolean;
          position: number;
          created_at: string;
        };
        Insert: {
          id?: string;
          card_id: string;
          title: string;
          is_completed?: boolean;
          position?: number;
          created_at?: string;
        };
        Update: {
          id?: string;
          card_id?: string;
          title?: string;
          is_completed?: boolean;
          position?: number;
          created_at?: string;
        };
        Relationships: [];
      };
      card_attachments: {
        Row: {
          id: string;
          card_id: string;
          uploader_id: string;
          file_name: string;
          file_type: string;
          file_size: number;
          storage_source: "google_drive" | "supabase";
          drive_file_id: string | null;
          file_url: string;
          thumbnail_url: string | null;
          created_at: string;
        };
        Insert: {
          id?: string;
          card_id: string;
          uploader_id: string;
          file_name: string;
          file_type: string;
          file_size?: number;
          storage_source: "google_drive" | "supabase";
          drive_file_id?: string | null;
          file_url: string;
          thumbnail_url?: string | null;
          created_at?: string;
        };
        Update: {
          id?: string;
          card_id?: string;
          uploader_id?: string;
          file_name?: string;
          file_type?: string;
          file_size?: number;
          storage_source?: "google_drive" | "supabase";
          drive_file_id?: string | null;
          file_url?: string;
          thumbnail_url?: string | null;
          created_at?: string;
        };
        Relationships: [];
      };
      card_comments: {
        Row: {
          id: string;
          card_id: string;
          user_id: string;
          content: string;
          is_activity_log: boolean;
          created_at: string;
        };
        Insert: {
          id?: string;
          card_id: string;
          user_id: string;
          content: string;
          is_activity_log?: boolean;
          created_at?: string;
        };
        Update: {
          id?: string;
          card_id?: string;
          user_id?: string;
          content?: string;
          is_activity_log?: boolean;
          created_at?: string;
        };
        Relationships: [];
      };
      notebooks: {
        Row: {
          id: string;
          user_id: string;
          name: string;
          icon: string;
          color: string;
          is_default: boolean;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          user_id: string;
          name: string;
          icon?: string;
          color?: string;
          is_default?: boolean;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          user_id?: string;
          name?: string;
          icon?: string;
          color?: string;
          is_default?: boolean;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      notes: {
        Row: {
          id: string;
          user_id: string;
          notebook_id: string | null;
          project_id: string | null;
          linked_card_id: string | null;
          linked_contact_id: string | null;
          title: string;
          content: string;
          excerpt: string | null;
          note_type: NoteType;
          journal_date: string | null;
          source_url: string | null;
          tags: string[];
          is_pinned: boolean;
          is_archived: boolean;
          word_count: number;
          embedding: number[] | null;
          attached_drive_file_ids: string[];
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          user_id: string;
          notebook_id?: string | null;
          project_id?: string | null;
          linked_card_id?: string | null;
          linked_contact_id?: string | null;
          title: string;
          content?: string;
          excerpt?: string | null;
          note_type?: NoteType;
          journal_date?: string | null;
          source_url?: string | null;
          tags?: string[];
          is_pinned?: boolean;
          is_archived?: boolean;
          word_count?: number;
          embedding?: number[] | null;
          attached_drive_file_ids?: string[];
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          user_id?: string;
          notebook_id?: string | null;
          project_id?: string | null;
          linked_card_id?: string | null;
          linked_contact_id?: string | null;
          title?: string;
          content?: string;
          excerpt?: string | null;
          note_type?: NoteType;
          journal_date?: string | null;
          source_url?: string | null;
          tags?: string[];
          is_pinned?: boolean;
          is_archived?: boolean;
          word_count?: number;
          embedding?: number[] | null;
          attached_drive_file_ids?: string[];
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      note_attachments: {
        Row: {
          id: string;
          note_id: string;
          user_id: string;
          file_name: string;
          file_type: string;
          file_size: number;
          drive_file_id: string | null;
          file_url: string;
          created_at: string;
        };
        Insert: {
          id?: string;
          note_id: string;
          user_id: string;
          file_name: string;
          file_type: string;
          file_size?: number;
          drive_file_id?: string | null;
          file_url: string;
          created_at?: string;
        };
        Update: {
          id?: string;
          note_id?: string;
          user_id?: string;
          file_name?: string;
          file_type?: string;
          file_size?: number;
          drive_file_id?: string | null;
          file_url?: string;
          created_at?: string;
        };
        Relationships: [];
      };
      wallets: {
        Row: {
          id: string;
          user_id: string;
          name: string;
          type: WalletType;
          currency: CurrencyCode;
          balance: number;
          credit_limit: number | null;
          color: string;
          icon: string;
          is_default: boolean;
          is_archived: boolean;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          user_id: string;
          name: string;
          type: WalletType;
          currency?: CurrencyCode;
          balance?: number;
          credit_limit?: number | null;
          color?: string;
          icon?: string;
          is_default?: boolean;
          is_archived?: boolean;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          user_id?: string;
          name?: string;
          type?: WalletType;
          currency?: CurrencyCode;
          balance?: number;
          credit_limit?: number | null;
          color?: string;
          icon?: string;
          is_default?: boolean;
          is_archived?: boolean;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      finance_categories: {
        Row: {
          id: string;
          user_id: string | null;
          name: string;
          type: 'income' | 'expense';
          icon: string | null;
          color: string | null;
          monthly_budget_limit: number | null;
          is_system: boolean;
          created_at: string;
        };
        Insert: {
          id?: string;
          user_id?: string | null;
          name: string;
          type: 'income' | 'expense';
          icon?: string | null;
          color?: string | null;
          monthly_budget_limit?: number | null;
          is_system?: boolean;
          created_at?: string;
        };
        Update: {
          id?: string;
          user_id?: string | null;
          name?: string;
          type?: 'income' | 'expense';
          icon?: string | null;
          color?: string | null;
          monthly_budget_limit?: number | null;
          is_system?: boolean;
          created_at?: string;
        };
        Relationships: [];
      };
      transactions: {
        Row: {
          id: string;
          user_id: string;
          wallet_id: string;
          to_wallet_id: string | null;
          category_id: string | null;
          project_id: string | null;
          type: TransactionType;
          amount: number;
          currency: CurrencyCode;
          exchange_rate_to_vnd: number;
          amount_in_vnd: number;
          merchant_or_payee: string | null;
          note: string | null;
          transaction_date: string;
          receipt_url: string | null;
          drive_file_id: string | null;
          receipt_file_name: string | null;
          ocr_extracted_data: Json | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          user_id: string;
          wallet_id: string;
          to_wallet_id?: string | null;
          category_id?: string | null;
          project_id?: string | null;
          type: TransactionType;
          amount: number;
          currency?: CurrencyCode;
          exchange_rate_to_vnd?: number;
          amount_in_vnd: number;
          merchant_or_payee?: string | null;
          note?: string | null;
          transaction_date?: string;
          receipt_url?: string | null;
          drive_file_id?: string | null;
          receipt_file_name?: string | null;
          ocr_extracted_data?: Json | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          user_id?: string;
          wallet_id?: string;
          to_wallet_id?: string | null;
          category_id?: string | null;
          project_id?: string | null;
          type?: TransactionType;
          amount?: number;
          currency?: CurrencyCode;
          exchange_rate_to_vnd?: number;
          amount_in_vnd?: number;
          merchant_or_payee?: string | null;
          note?: string | null;
          transaction_date?: string;
          receipt_url?: string | null;
          drive_file_id?: string | null;
          receipt_file_name?: string | null;
          ocr_extracted_data?: Json | null;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      expense_splits: {
        Row: {
          id: string;
          creator_id: string;
          project_id: string | null;
          transaction_id: string | null;
          title: string;
          total_amount: number;
          currency: CurrencyCode;
          split_method: SplitMethod;
          note: string | null;
          split_date: string;
          is_fully_settled: boolean;
          created_at: string;
        };
        Insert: {
          id?: string;
          creator_id: string;
          project_id?: string | null;
          transaction_id?: string | null;
          title: string;
          total_amount: number;
          currency?: CurrencyCode;
          split_method: SplitMethod;
          note?: string | null;
          split_date?: string;
          is_fully_settled?: boolean;
          created_at?: string;
        };
        Update: {
          id?: string;
          creator_id?: string;
          project_id?: string | null;
          transaction_id?: string | null;
          title?: string;
          total_amount?: number;
          currency?: CurrencyCode;
          split_method?: SplitMethod;
          note?: string | null;
          split_date?: string;
          is_fully_settled?: boolean;
          created_at?: string;
        };
        Relationships: [];
      };
      expense_split_participants: {
        Row: {
          id: string;
          split_id: string;
          user_id: string | null;
          participant_name: string;
          participant_email: string | null;
          owed_amount: number;
          paid_amount: number;
          is_settled: boolean;
          settled_at: string | null;
          settlement_note: string | null;
          settlement_transaction_id: string | null;
        };
        Insert: {
          id?: string;
          split_id: string;
          user_id?: string | null;
          participant_name: string;
          participant_email?: string | null;
          owed_amount: number;
          paid_amount?: number;
          is_settled?: boolean;
          settled_at?: string | null;
          settlement_note?: string | null;
          settlement_transaction_id?: string | null;
        };
        Update: {
          id?: string;
          split_id?: string;
          user_id?: string | null;
          participant_name?: string;
          participant_email?: string | null;
          owed_amount?: number;
          paid_amount?: number;
          is_settled?: boolean;
          settled_at?: string | null;
          settlement_note?: string | null;
          settlement_transaction_id?: string | null;
        };
        Relationships: [];
      };
      subscriptions: {
        Row: {
          id: string;
          user_id: string;
          wallet_id: string | null;
          category_id: string | null;
          name: string;
          amount: number;
          currency: CurrencyCode;
          billing_cycle: BillingCycle;
          next_billing_date: string;
          remind_days_before: number;
          auto_record: boolean;
          status: SubscriptionStatus;
          service_url: string | null;
          note: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          user_id: string;
          wallet_id?: string | null;
          category_id?: string | null;
          name: string;
          amount: number;
          currency?: CurrencyCode;
          billing_cycle: BillingCycle;
          next_billing_date: string;
          remind_days_before?: number;
          auto_record?: boolean;
          status?: SubscriptionStatus;
          service_url?: string | null;
          note?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          user_id?: string;
          wallet_id?: string | null;
          category_id?: string | null;
          name?: string;
          amount?: number;
          currency?: CurrencyCode;
          billing_cycle?: BillingCycle;
          next_billing_date?: string;
          remind_days_before?: number;
          auto_record?: boolean;
          status?: SubscriptionStatus;
          service_url?: string | null;
          note?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      habits: {
        Row: {
          id: string;
          user_id: string;
          title: string;
          description: string | null;
          category: HabitCategory;
          icon: string;
          color: string;
          frequency: HabitFrequency;
          target_count: number;
          unit: string;
          reminder_time: string | null;
          current_streak: number;
          best_streak: number;
          total_completions: number;
          is_archived: boolean;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          user_id: string;
          title: string;
          description?: string | null;
          category: HabitCategory;
          icon?: string;
          color?: string;
          frequency?: HabitFrequency;
          target_count?: number;
          unit?: string;
          reminder_time?: string | null;
          current_streak?: number;
          best_streak?: number;
          total_completions?: number;
          is_archived?: boolean;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          user_id?: string;
          title?: string;
          description?: string | null;
          category?: HabitCategory;
          icon?: string;
          color?: string;
          frequency?: HabitFrequency;
          target_count?: number;
          unit?: string;
          reminder_time?: string | null;
          current_streak?: number;
          best_streak?: number;
          total_completions?: number;
          is_archived?: boolean;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      habit_logs: {
        Row: {
          id: string;
          habit_id: string;
          user_id: string;
          completed_date: string;
          count: number;
          note: string | null;
          created_at: string;
        };
        Insert: {
          id?: string;
          habit_id: string;
          user_id: string;
          completed_date: string;
          count?: number;
          note?: string | null;
          created_at?: string;
        };
        Update: {
          id?: string;
          habit_id?: string;
          user_id?: string;
          completed_date?: string;
          count?: number;
          note?: string | null;
          created_at?: string;
        };
        Relationships: [];
      };
      crm_contacts: {
        Row: {
          id: string;
          user_id: string;
          project_id: string | null;
          full_name: string;
          relationship: CRMRelationship;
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
        };
        Insert: {
          id?: string;
          user_id: string;
          project_id?: string | null;
          full_name: string;
          relationship: CRMRelationship;
          company?: string | null;
          role_title?: string | null;
          email?: string | null;
          phone?: string | null;
          telegram_handle?: string | null;
          birthday?: string | null;
          contact_frequency_days?: number;
          last_contacted_at?: string | null;
          tags?: string[];
          notes_and_preferences?: string | null;
          is_favorite?: boolean;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          user_id?: string;
          project_id?: string | null;
          full_name?: string;
          relationship?: CRMRelationship;
          company?: string | null;
          role_title?: string | null;
          email?: string | null;
          phone?: string | null;
          telegram_handle?: string | null;
          birthday?: string | null;
          contact_frequency_days?: number;
          last_contacted_at?: string | null;
          tags?: string[];
          notes_and_preferences?: string | null;
          is_favorite?: boolean;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      crm_interactions: {
        Row: {
          id: string;
          contact_id: string;
          user_id: string;
          interaction_type: CRMInteractionType;
          summary: string;
          interaction_date: string;
          follow_up_date: string | null;
          created_at: string;
        };
        Insert: {
          id?: string;
          contact_id: string;
          user_id: string;
          interaction_type: CRMInteractionType;
          summary: string;
          interaction_date?: string;
          follow_up_date?: string | null;
          created_at?: string;
        };
        Update: {
          id?: string;
          contact_id?: string;
          user_id?: string;
          interaction_type?: CRMInteractionType;
          summary?: string;
          interaction_date?: string;
          follow_up_date?: string | null;
          created_at?: string;
        };
        Relationships: [];
      };
      vault_items: {
        Row: {
          id: string;
          user_id: string;
          project_id: string | null;
          title: string;
          category: VaultCategory;
          username_or_identifier: string | null;
          website_url: string | null;
          encrypted_payload: string;
          masked_preview: string;
          drive_file_id: string | null;
          file_url: string | null;
          file_name: string | null;
          is_favorite: boolean;
          last_accessed_at: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          user_id: string;
          project_id?: string | null;
          title: string;
          category: VaultCategory;
          username_or_identifier?: string | null;
          website_url?: string | null;
          encrypted_payload: string;
          masked_preview: string;
          drive_file_id?: string | null;
          file_url?: string | null;
          file_name?: string | null;
          is_favorite?: boolean;
          last_accessed_at?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          user_id?: string;
          project_id?: string | null;
          title?: string;
          category?: VaultCategory;
          username_or_identifier?: string | null;
          website_url?: string | null;
          encrypted_payload?: string;
          masked_preview?: string;
          drive_file_id?: string | null;
          file_url?: string | null;
          file_name?: string | null;
          is_favorite?: boolean;
          last_accessed_at?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      user_drive_folders: {
        Row: {
          id: string;
          user_id: string;
          project_id: string | null;
          folder_category: DriveFolderCategory;
          google_drive_folder_id: string;
          folder_name: string;
          parent_drive_folder_id: string | null;
          web_view_link: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          user_id: string;
          project_id?: string | null;
          folder_category: DriveFolderCategory;
          google_drive_folder_id: string;
          folder_name: string;
          parent_drive_folder_id?: string | null;
          web_view_link?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          user_id?: string;
          project_id?: string | null;
          folder_category?: DriveFolderCategory;
          google_drive_folder_id?: string;
          folder_name?: string;
          parent_drive_folder_id?: string | null;
          web_view_link?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      ai_briefings: {
        Row: {
          id: string;
          user_id: string;
          briefing_type: BriefingType;
          title: string;
          summary_markdown: string;
          top_priorities: Json;
          metrics_snapshot: Json;
          audio_summary_url: string | null;
          sent_channels: string[];
          is_read: boolean;
          created_at: string;
        };
        Insert: {
          id?: string;
          user_id: string;
          briefing_type: BriefingType;
          title: string;
          summary_markdown: string;
          top_priorities?: Json;
          metrics_snapshot?: Json;
          audio_summary_url?: string | null;
          sent_channels?: string[];
          is_read?: boolean;
          created_at?: string;
        };
        Update: {
          id?: string;
          user_id?: string;
          briefing_type?: BriefingType;
          title?: string;
          summary_markdown?: string;
          top_priorities?: Json;
          metrics_snapshot?: Json;
          audio_summary_url?: string | null;
          sent_channels?: string[];
          is_read?: boolean;
          created_at?: string;
        };
        Relationships: [];
      };
      notification_logs: {
        Row: {
          id: string;
          user_id: string;
          channel: NotificationChannel;
          title: string;
          body: string;
          data: Json | null;
          status: NotificationStatus;
          error_message: string | null;
          delivered_at: string | null;
          created_at: string;
        };
        Insert: {
          id?: string;
          user_id: string;
          channel: NotificationChannel;
          title: string;
          body: string;
          data?: Json | null;
          status?: NotificationStatus;
          error_message?: string | null;
          delivered_at?: string | null;
          created_at?: string;
        };
        Update: {
          id?: string;
          user_id?: string;
          channel?: NotificationChannel;
          title?: string;
          body?: string;
          data?: Json | null;
          status?: NotificationStatus;
          error_message?: string | null;
          delivered_at?: string | null;
          created_at?: string;
        };
        Relationships: [];
      };
    };
    Views: {
      [_ in never]: never;
    };
    Functions: {
      match_second_brain_notes: {
        Args: {
          query_embedding: number[];
          match_threshold?: number;
          match_count?: number;
          p_user_id?: string;
        };
        Returns: {
          id: string;
          notebook_id: string | null;
          project_id: string | null;
          linked_card_id: string | null;
          linked_contact_id: string | null;
          title: string;
          content: string;
          excerpt: string | null;
          note_type: NoteType;
          source_url: string | null;
          tags: string[];
          similarity: number;
        }[];
      };
      search_second_brain_notes: {
        Args: {
          query_text: string;
          match_count?: number;
          p_user_id?: string;
        };
        Returns: {
          id: string;
          notebook_id: string | null;
          project_id: string | null;
          title: string;
          content: string;
          excerpt: string | null;
          note_type: NoteType;
          source_url: string | null;
          tags: string[];
          created_at: string;
        }[];
      };
    };
    Enums: {
      currency_code: CurrencyCode;
      project_role: ProjectRole;
      task_priority: TaskPriority;
      notification_channel: NotificationChannel;
      ai_task_type: AITaskType;
      sync_action_type: SyncActionType;
    };
    CompositeTypes: {
      [_ in never]: never;
    };
  };
}

export type Profile = Database["public"]["Tables"]["profiles"]["Row"];
export type ProfileInsert = Database["public"]["Tables"]["profiles"]["Insert"];
export type ProfileUpdate = Database["public"]["Tables"]["profiles"]["Update"];
export type UserSecuritySettings = Database["public"]["Tables"]["user_security_settings"]["Row"];

export type UserAIKey = Database["public"]["Tables"]["user_ai_keys"]["Row"];
export type UserGoogleToken = Database["public"]["Tables"]["user_google_tokens"]["Row"];
export type AITokenLog = Database["public"]["Tables"]["ai_token_logs"]["Row"];

export type Project = Database["public"]["Tables"]["projects"]["Row"];
export type ProjectInsert = Database["public"]["Tables"]["projects"]["Insert"];
export type ProjectUpdate = Database["public"]["Tables"]["projects"]["Update"];

export type ProjectMember = Database["public"]["Tables"]["project_members"]["Row"];
export type ProjectMemberInsert = Database["public"]["Tables"]["project_members"]["Insert"];
export type ProjectMemberUpdate = Database["public"]["Tables"]["project_members"]["Update"];

export type Board = Database["public"]["Tables"]["boards"]["Row"];
export type BoardInsert = Database["public"]["Tables"]["boards"]["Insert"];
export type BoardUpdate = Database["public"]["Tables"]["boards"]["Update"];

export type BoardLabel = Database["public"]["Tables"]["board_labels"]["Row"];
export type BoardLabelInsert = Database["public"]["Tables"]["board_labels"]["Insert"];
export type BoardLabelUpdate = Database["public"]["Tables"]["board_labels"]["Update"];

export type KanbanList = Database["public"]["Tables"]["lists"]["Row"];
export type KanbanListInsert = Database["public"]["Tables"]["lists"]["Insert"];
export type KanbanListUpdate = Database["public"]["Tables"]["lists"]["Update"];

export type KanbanCard = Database["public"]["Tables"]["cards"]["Row"];
export type KanbanCardInsert = Database["public"]["Tables"]["cards"]["Insert"];
export type KanbanCardUpdate = Database["public"]["Tables"]["cards"]["Update"];

export type CardAssignee = Database["public"]["Tables"]["card_assignees"]["Row"];
export type CardLabelLink = Database["public"]["Tables"]["card_label_links"]["Row"];

export type CardChecklist = Database["public"]["Tables"]["card_checklists"]["Row"];
export type CardChecklistInsert = Database["public"]["Tables"]["card_checklists"]["Insert"];
export type CardChecklistUpdate = Database["public"]["Tables"]["card_checklists"]["Update"];

export type CardAttachment = Database["public"]["Tables"]["card_attachments"]["Row"];
export type CardAttachmentInsert = Database["public"]["Tables"]["card_attachments"]["Insert"];
export type CardAttachmentUpdate = Database["public"]["Tables"]["card_attachments"]["Update"];

export type CardComment = Database["public"]["Tables"]["card_comments"]["Row"];
export type CardCommentInsert = Database["public"]["Tables"]["card_comments"]["Insert"];
export type CardCommentUpdate = Database["public"]["Tables"]["card_comments"]["Update"];

export interface ProjectMemberWithProfile extends ProjectMember {
  profile: Pick<Profile, "id" | "email" | "full_name" | "avatar_url">;
}

export interface KanbanCardWithDetails extends KanbanCard {
  assignees?: {
    user_id: string;
    profile: Pick<Profile, "id" | "email" | "full_name" | "avatar_url">;
  }[];
  labels?: BoardLabel[];
  checklists?: CardChecklist[];
  attachments?: CardAttachment[];
  comments_count?: number;
}

export interface KanbanListWithCards extends KanbanList {
  cards: KanbanCardWithDetails[];
}

export interface BoardWithListsAndCards extends Board {
  lists: KanbanListWithCards[];
  labels: BoardLabel[];
}

export interface ProjectWithMembersAndBoards extends Project {
  members: ProjectMemberWithProfile[];
  boards: Board[];
}

export type PersonalTask = Database["public"]["Tables"]["tasks"]["Row"];
export type PersonalTaskInsert = Database["public"]["Tables"]["tasks"]["Insert"];
export type PersonalTaskUpdate = Database["public"]["Tables"]["tasks"]["Update"];

export type CalendarEvent = Database["public"]["Tables"]["calendar_events"]["Row"];
export type CalendarEventInsert = Database["public"]["Tables"]["calendar_events"]["Insert"];
export type CalendarEventUpdate = Database["public"]["Tables"]["calendar_events"]["Update"];

export type CalendarItemType = "event" | "task" | "card";

export interface UnifiedCalendarItem {
  id: string;
  type: CalendarItemType;
  title: string;
  description?: string;
  start: Date | string;
  end: Date | string;
  isAllDay: boolean;
  color: string;
  priority?: TaskPriority;
  status?: TaskStatus;
  projectId?: string | null;
  projectName?: string | null;
  projectColor?: string | null;
  cardId?: string | null;
  taskId?: string | null;
  isCompleted: boolean;
  isRecurring?: boolean;
  recurrenceRule?: RecurrenceRule | null;
  rawEvent?: CalendarEvent;
  rawTask?: PersonalTask;
  rawCard?: KanbanCardWithDetails;
}

export type FocusSettings = Database["public"]["Tables"]["focus_settings"]["Row"];
export type FocusSettingsInsert = Database["public"]["Tables"]["focus_settings"]["Insert"];
export type FocusSettingsUpdate = Database["public"]["Tables"]["focus_settings"]["Update"];

export type FocusSession = Database["public"]["Tables"]["focus_sessions"]["Row"];
export type FocusSessionInsert = Database["public"]["Tables"]["focus_sessions"]["Insert"];
export type FocusSessionUpdate = Database["public"]["Tables"]["focus_sessions"]["Update"];

export type DistractionLog = Database["public"]["Tables"]["distraction_logs"]["Row"];
export type DistractionLogInsert = Database["public"]["Tables"]["distraction_logs"]["Insert"];
export type DistractionLogUpdate = Database["public"]["Tables"]["distraction_logs"]["Update"];

export interface FocusSessionWithRelations extends FocusSession {
  project?: Pick<Project, "id" | "name" | "color" | "default_hourly_rate"> | null;
  card?: Pick<KanbanCard, "id" | "title" | "stopwatch_total_seconds"> | null;
  task?: Pick<PersonalTask, "id" | "title" | "status"> | null;
}

export interface DailyFocusMetric {
  date: string;
  dayName: string;
  focusMinutes: number;
  completedPomodoros: number;
  projectMinutes: Record<string, number>;
}

export interface PeakHourMetric {
  hour: number;
  hourLabel: string;
  totalMinutes: number;
}

// =============================================================================
// MODULE 05: FINANCE DOMAIN TYPES
// =============================================================================

export type Wallet = Database["public"]["Tables"]["wallets"]["Row"];
export type WalletInsert = Database["public"]["Tables"]["wallets"]["Insert"];
export type WalletUpdate = Database["public"]["Tables"]["wallets"]["Update"];

export type FinanceCategory = Database["public"]["Tables"]["finance_categories"]["Row"];
export type FinanceCategoryInsert = Database["public"]["Tables"]["finance_categories"]["Insert"];
export type FinanceCategoryUpdate = Database["public"]["Tables"]["finance_categories"]["Update"];

export type Transaction = Database["public"]["Tables"]["transactions"]["Row"];
export type TransactionInsert = Database["public"]["Tables"]["transactions"]["Insert"];
export type TransactionUpdate = Database["public"]["Tables"]["transactions"]["Update"];

export type ExpenseSplit = Database["public"]["Tables"]["expense_splits"]["Row"];
export type ExpenseSplitInsert = Database["public"]["Tables"]["expense_splits"]["Insert"];
export type ExpenseSplitUpdate = Database["public"]["Tables"]["expense_splits"]["Update"];

export type ExpenseSplitParticipant = Database["public"]["Tables"]["expense_split_participants"]["Row"];
export type ExpenseSplitParticipantInsert = Database["public"]["Tables"]["expense_split_participants"]["Insert"];
export type ExpenseSplitParticipantUpdate = Database["public"]["Tables"]["expense_split_participants"]["Update"];

export type Subscription = Database["public"]["Tables"]["subscriptions"]["Row"];
export type SubscriptionInsert = Database["public"]["Tables"]["subscriptions"]["Insert"];
export type SubscriptionUpdate = Database["public"]["Tables"]["subscriptions"]["Update"];

export interface TransactionWithDetails extends Transaction {
  wallet?: Pick<Wallet, "id" | "name" | "currency" | "color" | "icon" | "type"> | null;
  to_wallet?: Pick<Wallet, "id" | "name" | "currency" | "color" | "icon"> | null;
  category?: Pick<FinanceCategory, "id" | "name" | "color" | "icon" | "type"> | null;
  project?: Pick<Project, "id" | "name" | "color"> | null;
}

export interface ExpenseSplitWithParticipants extends ExpenseSplit {
  participants: ExpenseSplitParticipant[];
  project?: Pick<Project, "id" | "name" | "color"> | null;
  creator?: Pick<Profile, "id" | "full_name" | "email" | "avatar_url"> | null;
}

export interface SubscriptionWithDetails extends Subscription {
  wallet?: Pick<Wallet, "id" | "name" | "currency"> | null;
  category?: Pick<FinanceCategory, "id" | "name" | "color" | "icon"> | null;
}

export interface DebtSettlementSummary {
  participantName: string;
  participantEmail?: string | null;
  totalOwedVnd: number;
  totalPaidVnd: number;
  netOwedVnd: number;
  splitCount: number;
  splits: {
    splitId: string;
    splitTitle: string;
    participantId: string;
    owedAmount: number;
    currency: CurrencyCode;
    owedInVnd: number;
    isSettled: boolean;
  }[];
}

export interface CategorySpendingSummary {
  categoryId: string;
  categoryName: string;
  color: string;
  icon: string;
  actualSpentVnd: number;
  budgetLimitVnd: number | null;
  percentUsed: number;
}

export interface FinanceOverviewMetrics {
  totalNetWorthVnd: number;
  totalIncomeThisMonthVnd: number;
  totalExpenseThisMonthVnd: number;
  netSavingsThisMonthVnd: number;
  totalPendingReceivablesVnd: number;
  totalMonthlySubscriptionsVnd: number;
  currencyBreakdown: Record<CurrencyCode, { native: number; inVnd: number }>;
}

// =============================================================================
// MODULE 06: HABITS, CRM & ENCRYPTED VAULT TYPES
// =============================================================================

export type Habit = Database["public"]["Tables"]["habits"]["Row"];
export type HabitInsert = Database["public"]["Tables"]["habits"]["Insert"];
export type HabitUpdate = Database["public"]["Tables"]["habits"]["Update"];

export type HabitLog = Database["public"]["Tables"]["habit_logs"]["Row"];
export type HabitLogInsert = Database["public"]["Tables"]["habit_logs"]["Insert"];
export type HabitLogUpdate = Database["public"]["Tables"]["habit_logs"]["Update"];

export interface HabitWithLogs extends Habit {
  logs: HabitLog[];
  completedToday?: boolean;
  todayCount?: number;
}

export type CRMContact = Database["public"]["Tables"]["crm_contacts"]["Row"];
export type CRMContactInsert = Database["public"]["Tables"]["crm_contacts"]["Insert"];
export type CRMContactUpdate = Database["public"]["Tables"]["crm_contacts"]["Update"];

export type CRMInteraction = Database["public"]["Tables"]["crm_interactions"]["Row"];
export type CRMInteractionInsert = Database["public"]["Tables"]["crm_interactions"]["Insert"];
export type CRMInteractionUpdate = Database["public"]["Tables"]["crm_interactions"]["Update"];

export interface CRMContactWithInteractions extends CRMContact {
  interactions: CRMInteraction[];
  project?: Pick<Project, "id" | "name" | "color"> | null;
  daysSinceLastContact: number;
  isOverdue: boolean;
}

export type VaultItem = Database["public"]["Tables"]["vault_items"]["Row"];
export type VaultItemInsert = Database["public"]["Tables"]["vault_items"]["Insert"];
export type VaultItemUpdate = Database["public"]["Tables"]["vault_items"]["Update"];

export interface DecryptedVaultSecret {
  password?: string;
  pin?: string;
  cvv?: string;
  seedPhrase?: string;
  secretNote?: string;
  privateKey?: string;
  cardNumber?: string;
  cardExpiry?: string;
  idNumber?: string;
  customFields?: Record<string, string>;
}

// =============================================================================
// MODULE 07: SECOND BRAIN, NOTES, NOTEBOOKS & RAG DOMAIN TYPES
// =============================================================================

export type Notebook = Database["public"]["Tables"]["notebooks"]["Row"];
export type NotebookInsert = Database["public"]["Tables"]["notebooks"]["Insert"];
export type NotebookUpdate = Database["public"]["Tables"]["notebooks"]["Update"];

export type Note = Database["public"]["Tables"]["notes"]["Row"];
export type NoteInsert = Database["public"]["Tables"]["notes"]["Insert"];
export type NoteUpdate = Database["public"]["Tables"]["notes"]["Update"];

export type NoteAttachment = Database["public"]["Tables"]["note_attachments"]["Row"];
export type NoteAttachmentInsert = Database["public"]["Tables"]["note_attachments"]["Insert"];
export type NoteAttachmentUpdate = Database["public"]["Tables"]["note_attachments"]["Update"];

export interface NoteWithDetails extends Note {
  notebook?: Notebook | null;
  attachments: NoteAttachment[];
  project?: Pick<Project, "id" | "name" | "color"> | null;
  linked_card?: Pick<KanbanCard, "id" | "title"> | null;
  linked_contact?: Pick<CRMContact, "id" | "full_name"> | null;
}

export interface NotebookWithNotesCount extends Notebook {
  notes_count: number;
}

export interface RagCitation {
  id: string;
  title: string;
  type: "note" | "card" | "transaction" | "contact";
  excerpt: string;
  url?: string;
  metadata?: Record<string, any>;
}

export interface RagChatMessage {
  id: string;
  role: "user" | "assistant";
  content: string;
  citations?: RagCitation[];
  timestamp: string;
}

// =============================================================================
// MODULE 08: INTEGRATIONS, GOOGLE WORKSPACE, VOICE INTENTS & AI BRIEFINGS
// =============================================================================

export type UserDriveFolder = Database["public"]["Tables"]["user_drive_folders"]["Row"];
export type UserDriveFolderInsert = Database["public"]["Tables"]["user_drive_folders"]["Insert"];
export type UserDriveFolderUpdate = Database["public"]["Tables"]["user_drive_folders"]["Update"];

export type AIBriefing = Database["public"]["Tables"]["ai_briefings"]["Row"];
export type AIBriefingInsert = Database["public"]["Tables"]["ai_briefings"]["Insert"];
export type AIBriefingUpdate = Database["public"]["Tables"]["ai_briefings"]["Update"];

export type NotificationLog = Database["public"]["Tables"]["notification_logs"]["Row"];
export type NotificationLogInsert = Database["public"]["Tables"]["notification_logs"]["Insert"];
export type NotificationLogUpdate = Database["public"]["Tables"]["notification_logs"]["Update"];

export type MultiIntentActionType =
  | "finance_expense"
  | "board_card"
  | "calendar_event"
  | "habit_checkin"
  | "quick_note";

export interface MultiIntentParsedAction {
  id: string;
  type: MultiIntentActionType;
  summary: string;
  confidence: number;
  payload: {
    // finance_expense
    amount?: number;
    currency?: CurrencyCode;
    category_name?: string;
    wallet_id?: string;
    wallet_name?: string;
    note?: string;
    transaction_type?: TransactionType;
    // board_card
    card_title?: string;
    card_description?: string;
    project_id?: string;
    project_name?: string;
    list_id?: string;
    priority?: TaskPriority;
    due_date?: string;
    // calendar_event
    event_title?: string;
    event_description?: string;
    start_time?: string;
    end_time?: string;
    all_day?: boolean;
    location?: string;
    // habit_checkin
    habit_id?: string;
    habit_title?: string;
    count?: number;
    // quick_note
    note_title?: string;
    note_content?: string;
    tags?: string[];
  };
}

export interface MultiIntentExecutionResult {
  actionId: string;
  type: MultiIntentActionType;
  success: boolean;
  message: string;
  data?: any;
  error?: string;
}

export interface BriefingPriorityItem {
  id: string;
  title: string;
  type: "card" | "task" | "event" | "finance" | "habit";
  urgency: "high" | "medium" | "low";
  due_time?: string;
  project_name?: string;
  action_url?: string;
}

export interface BriefingMetricsSnapshot {
  date: string;
  today_events_count: number;
  pending_cards_count: number;
  overdue_cards_count: number;
  active_habits_count: number;
  habits_completed_today: number;
  monthly_budget_spent: number;
  monthly_budget_limit: number;
  primary_currency: CurrencyCode;
  focus_minutes_yesterday: number;
}






