-- =============================================================================
-- === 0000_init_core_extensions.sql ===
-- =============================================================================
-- =============================================================================
-- 0000_init_core_extensions.sql
-- Personal & Workspace OS: Core Extensions, Enums, and Infrastructure Tables
-- =============================================================================

-- 1. EXTENSIONS
CREATE EXTENSION IF NOT EXISTS "uuid-ossp";
CREATE EXTENSION IF NOT EXISTS "pgcrypto";
CREATE EXTENSION IF NOT EXISTS "vector";

-- 2. CORE ENUMS
DO $$ BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'currency_code') THEN
        CREATE TYPE currency_code AS ENUM ('VND', 'USD', 'EUR', 'JPY', 'GBP', 'SGD', 'USDT');
    END IF;
END $$;

DO $$ BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'project_role') THEN
        CREATE TYPE project_role AS ENUM ('owner', 'admin', 'editor', 'member', 'viewer');
    END IF;
END $$;

DO $$ BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'task_priority') THEN
        CREATE TYPE task_priority AS ENUM ('urgent', 'high', 'medium', 'low');
    END IF;
END $$;

DO $$ BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'notification_channel') THEN
        CREATE TYPE notification_channel AS ENUM ('in_app', 'telegram', 'email', 'push');
    END IF;
END $$;

DO $$ BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'ai_task_type') THEN
        CREATE TYPE ai_task_type AS ENUM ('fast_nlp', 'vision_ocr', 'deep_reasoning', 'embedding', 'voice_stt');
    END IF;
END $$;

DO $$ BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'sync_action_type') THEN
        CREATE TYPE sync_action_type AS ENUM ('INSERT', 'UPDATE', 'DELETE');
    END IF;
END $$;

-- 3. UPDATED_AT TRIGGER FUNCTION
CREATE OR REPLACE FUNCTION update_timestamp_column()
RETURNS TRIGGER AS $$
BEGIN
    NEW.updated_at = TIMEZONE('utc'::text, NOW());
    RETURN NEW;
END;
$$ LANGUAGE plpgsql SET search_path = public;

-- 4. BASE USER PROFILES
CREATE TABLE IF NOT EXISTS public.profiles (
    id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
    email TEXT NOT NULL,
    full_name TEXT,
    avatar_url TEXT,
    default_currency currency_code NOT NULL DEFAULT 'VND',
    locale TEXT NOT NULL DEFAULT 'vi-VN',
    timezone TEXT NOT NULL DEFAULT 'Asia/Ho_Chi_Minh',
    created_at TIMESTAMP WITH TIME ZONE DEFAULT TIMEZONE('utc'::text, NOW()) NOT NULL,
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT TIMEZONE('utc'::text, NOW()) NOT NULL
);

ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Users can view their own profile"
    ON public.profiles FOR SELECT
    USING (auth.uid() = id);

CREATE POLICY "Users can update their own profile"
    ON public.profiles FOR UPDATE
    USING (auth.uid() = id);

CREATE POLICY "Users can insert their own profile"
    ON public.profiles FOR INSERT
    WITH CHECK (auth.uid() = id);

DROP TRIGGER IF EXISTS trigger_profiles_updated_at ON public.profiles;
CREATE TRIGGER trigger_profiles_updated_at
    BEFORE UPDATE ON public.profiles
    FOR EACH ROW EXECUTE FUNCTION update_timestamp_column();

-- 5. USER BYOK AI KEYS (Encrypted via AES-256-GCM)
CREATE TABLE IF NOT EXISTS public.user_ai_keys (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    provider TEXT NOT NULL CHECK (provider IN ('openai', 'anthropic', 'google')),
    encrypted_api_key TEXT NOT NULL,
    is_active BOOLEAN NOT NULL DEFAULT true,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT TIMEZONE('utc'::text, NOW()) NOT NULL,
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT TIMEZONE('utc'::text, NOW()) NOT NULL,
    CONSTRAINT uq_user_provider UNIQUE(user_id, provider)
);

ALTER TABLE public.user_ai_keys ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Users can view their own AI keys"
    ON public.user_ai_keys FOR SELECT
    USING (auth.uid() = user_id);

CREATE POLICY "Users can insert their own AI keys"
    ON public.user_ai_keys FOR INSERT
    WITH CHECK (auth.uid() = user_id);

CREATE POLICY "Users can update their own AI keys"
    ON public.user_ai_keys FOR UPDATE
    USING (auth.uid() = user_id);

CREATE POLICY "Users can delete their own AI keys"
    ON public.user_ai_keys FOR DELETE
    USING (auth.uid() = user_id);

DROP TRIGGER IF EXISTS trigger_user_ai_keys_updated_at ON public.user_ai_keys;
CREATE TRIGGER trigger_user_ai_keys_updated_at
    BEFORE UPDATE ON public.user_ai_keys
    FOR EACH ROW EXECUTE FUNCTION update_timestamp_column();

-- 6. AI TOKEN USAGE LOGS
CREATE TABLE IF NOT EXISTS public.ai_token_logs (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    provider TEXT NOT NULL,
    model TEXT NOT NULL,
    prompt_tokens INTEGER NOT NULL DEFAULT 0,
    completion_tokens INTEGER NOT NULL DEFAULT 0,
    total_tokens INTEGER GENERATED ALWAYS AS (prompt_tokens + completion_tokens) STORED,
    task_type ai_task_type NOT NULL,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT TIMEZONE('utc'::text, NOW()) NOT NULL
);

ALTER TABLE public.ai_token_logs ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Users can view their own AI token logs"
    ON public.ai_token_logs FOR SELECT
    USING (auth.uid() = user_id);

CREATE POLICY "Users can insert their own AI token logs"
    ON public.ai_token_logs FOR INSERT
    WITH CHECK (auth.uid() = user_id);

CREATE INDEX IF NOT EXISTS idx_ai_token_logs_user_id ON public.ai_token_logs(user_id);
CREATE INDEX IF NOT EXISTS idx_ai_token_logs_created_at ON public.ai_token_logs(created_at);

-- 7. USER GOOGLE WORKSPACE OAUTH TOKENS (Encrypted refresh tokens)
CREATE TABLE IF NOT EXISTS public.user_google_tokens (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    encrypted_refresh_token TEXT NOT NULL,
    scopes TEXT[] NOT NULL DEFAULT '{}',
    is_valid BOOLEAN NOT NULL DEFAULT true,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT TIMEZONE('utc'::text, NOW()) NOT NULL,
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT TIMEZONE('utc'::text, NOW()) NOT NULL,
    CONSTRAINT uq_user_google_token UNIQUE(user_id)
);

ALTER TABLE public.user_google_tokens ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Users can view their own Google tokens"
    ON public.user_google_tokens FOR SELECT
    USING (auth.uid() = user_id);

CREATE POLICY "Users can upsert their own Google tokens"
    ON public.user_google_tokens FOR ALL
    USING (auth.uid() = user_id)
    WITH CHECK (auth.uid() = user_id);

DROP TRIGGER IF EXISTS trigger_user_google_tokens_updated_at ON public.user_google_tokens;
CREATE TRIGGER trigger_user_google_tokens_updated_at
    BEFORE UPDATE ON public.user_google_tokens
    FOR EACH ROW EXECUTE FUNCTION update_timestamp_column();

-- 8. SYNC AUDIT LOGS (Tracks offline client synchronization reconciliation)
CREATE TABLE IF NOT EXISTS public.sync_audit_logs (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    client_mutation_id TEXT NOT NULL,
    entity_type TEXT NOT NULL,
    action sync_action_type NOT NULL,
    status TEXT NOT NULL CHECK (status IN ('SUCCESS', 'CONFLICT_RESOLVED', 'FAILED')),
    error_message TEXT,
    processed_at TIMESTAMP WITH TIME ZONE DEFAULT TIMEZONE('utc'::text, NOW()) NOT NULL
);

ALTER TABLE public.sync_audit_logs ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Users can view their own sync logs"
    ON public.sync_audit_logs FOR SELECT
    USING (auth.uid() = user_id);

CREATE POLICY "Users can insert their own sync logs"
    ON public.sync_audit_logs FOR INSERT
    WITH CHECK (auth.uid() = user_id);

CREATE INDEX IF NOT EXISTS idx_sync_audit_logs_user_id ON public.sync_audit_logs(user_id);
CREATE INDEX IF NOT EXISTS idx_sync_audit_logs_client_mutation_id ON public.sync_audit_logs(client_mutation_id);



-- =============================================================================
-- === 0001_auth_security_and_settings.sql ===
-- =============================================================================
-- =============================================================================
-- 0001_auth_security_and_settings.sql
-- Personal & Workspace OS: Auth Enhancements, PIN/WebAuthn, and Settings Hub
-- =============================================================================

-- 1. ENHANCE public.profiles TABLE WITH SECURITY & SETTINGS COLUMNS
ALTER TABLE public.profiles 
    ADD COLUMN IF NOT EXISTS security_pin_hash TEXT NULL,
    ADD COLUMN IF NOT EXISTS biometric_enabled BOOLEAN NOT NULL DEFAULT FALSE,
    ADD COLUMN IF NOT EXISTS webauthn_credential_id TEXT NULL,
    ADD COLUMN IF NOT EXISTS webauthn_public_key TEXT NULL,
    ADD COLUMN IF NOT EXISTS lock_finance_module BOOLEAN NOT NULL DEFAULT TRUE,
    ADD COLUMN IF NOT EXISTS lock_vault_module BOOLEAN NOT NULL DEFAULT TRUE,
    ADD COLUMN IF NOT EXISTS auto_lock_timeout_minutes INTEGER NOT NULL DEFAULT 15,
    ADD COLUMN IF NOT EXISTS morning_briefing_enabled BOOLEAN NOT NULL DEFAULT TRUE,
    ADD COLUMN IF NOT EXISTS morning_briefing_time TEXT NOT NULL DEFAULT '07:00',
    ADD COLUMN IF NOT EXISTS notification_channels notification_channel[] NOT NULL DEFAULT ARRAY['in_app']::notification_channel[],
    ADD COLUMN IF NOT EXISTS telegram_chat_id TEXT NULL,
    ADD COLUMN IF NOT EXISTS push_subscription JSONB NULL;

-- 2. ENHANCE public.user_google_tokens FOR ALL-IN-ONE WORKSPACE SYNC
ALTER TABLE public.user_google_tokens
    ADD COLUMN IF NOT EXISTS encrypted_access_token TEXT NULL,
    ADD COLUMN IF NOT EXISTS token_type TEXT NOT NULL DEFAULT 'Bearer',
    ADD COLUMN IF NOT EXISTS connected_email TEXT NULL,
    ADD COLUMN IF NOT EXISTS expires_at TIMESTAMP WITH TIME ZONE NULL;

-- Ensure unique constraint on user_id for UPSERT operations (avoid duplicating 0000 constraint)
DO $$ BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint
        WHERE conname IN ('uq_user_google_token', 'uq_user_google_tokens_user_id')
          AND conrelid = 'public.user_google_tokens'::regclass
    ) THEN
        ALTER TABLE public.user_google_tokens
            ADD CONSTRAINT uq_user_google_token UNIQUE (user_id);
    END IF;
END $$;

-- 3. ENSURE UNIQUE CONSTRAINT ON public.user_ai_keys FOR UPSERT (avoid duplicating 0000 constraint)
DO $$ BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint
        WHERE conname IN ('uq_user_provider', 'uq_user_ai_keys_user_provider')
          AND conrelid = 'public.user_ai_keys'::regclass
    ) THEN
        ALTER TABLE public.user_ai_keys
            ADD CONSTRAINT uq_user_provider UNIQUE (user_id, provider);
    END IF;
END $$;

-- 4. AUTOMATIC PROFILE CREATION TRIGGER (AFTER INSERT ON auth.users)
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS TRIGGER AS $$
DECLARE
    raw_meta JSONB;
    user_name TEXT;
    avatar TEXT;
BEGIN
    raw_meta := NEW.raw_user_meta_data;
    
    user_name := COALESCE(
        raw_meta->>'full_name',
        raw_meta->>'name',
        split_part(NEW.email, '@', 1)
    );
    
    avatar := COALESCE(
        raw_meta->>'avatar_url',
        raw_meta->>'picture',
        NULL
    );

    INSERT INTO public.profiles (
        id,
        email,
        full_name,
        avatar_url,
        default_currency,
        locale,
        timezone,
        lock_finance_module,
        lock_vault_module,
        auto_lock_timeout_minutes,
        morning_briefing_enabled,
        morning_briefing_time,
        notification_channels
    ) VALUES (
        NEW.id,
        NEW.email,
        user_name,
        avatar,
        'VND',
        'vi-VN',
        'Asia/Ho_Chi_Minh',
        TRUE,
        TRUE,
        15,
        TRUE,
        '07:00',
        ARRAY['in_app']::notification_channel[]
    )
    ON CONFLICT (id) DO UPDATE SET
        email = EXCLUDED.email,
        full_name = COALESCE(public.profiles.full_name, EXCLUDED.full_name),
        avatar_url = COALESCE(public.profiles.avatar_url, EXCLUDED.avatar_url),
        updated_at = TIMEZONE('utc'::text, NOW());

    RETURN NEW;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public;

-- Recreate trigger cleanly
DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;
CREATE TRIGGER on_auth_user_created
    AFTER INSERT ON auth.users
    FOR EACH ROW EXECUTE FUNCTION public.handle_new_user();

-- 5. INDEXES FOR HIGH-THROUGHPUT LOOKUPS
CREATE INDEX IF NOT EXISTS idx_profiles_email ON public.profiles(email);
CREATE INDEX IF NOT EXISTS idx_user_google_tokens_user_id ON public.user_google_tokens(user_id);
CREATE INDEX IF NOT EXISTS idx_user_ai_keys_user_id ON public.user_ai_keys(user_id);



-- =============================================================================
-- === 0002_4gaboards_schema_and_rls.sql ===
-- =============================================================================
-- =============================================================================
-- 0002_4gaboards_schema_and_rls.sql
-- Personal & Workspace OS: 4gaBoards Kanban Relational Hierarchy & RBAC
-- Projects -> Boards -> Lists -> Cards (with Checklists, Stopwatch, Attachments)
-- =============================================================================

-- 1. EXTEND project_role ENUM IF NEEDED
DO $$ BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_enum 
        WHERE enumtypid = 'project_role'::regtype AND enumlabel = 'editor'
    ) THEN
        ALTER TYPE project_role ADD VALUE 'editor';
    END IF;
END $$;

-- 2. PROJECTS TABLE
CREATE TABLE IF NOT EXISTS public.projects (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    owner_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    description TEXT,
    color TEXT NOT NULL DEFAULT '#3b82f6',
    currency currency_code NOT NULL DEFAULT 'VND',
    total_budget NUMERIC(18,2) NOT NULL DEFAULT 0,
    default_hourly_rate NUMERIC(18,2) NOT NULL DEFAULT 0,
    google_drive_folder_id TEXT,
    google_calendar_id TEXT,
    is_archived BOOLEAN NOT NULL DEFAULT FALSE,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT TIMEZONE('utc'::text, NOW()) NOT NULL,
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT TIMEZONE('utc'::text, NOW()) NOT NULL
);

ALTER TABLE public.projects ENABLE ROW LEVEL SECURITY;

-- 3. PROJECT MEMBERS TABLE (RBAC)
CREATE TABLE IF NOT EXISTS public.project_members (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    project_id UUID NOT NULL REFERENCES public.projects(id) ON DELETE CASCADE,
    user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
    role project_role NOT NULL DEFAULT 'editor',
    hourly_rate NUMERIC(18,2) NULL,
    joined_at TIMESTAMP WITH TIME ZONE DEFAULT TIMEZONE('utc'::text, NOW()) NOT NULL,
    CONSTRAINT uq_project_member UNIQUE (project_id, user_id)
);

ALTER TABLE public.project_members ENABLE ROW LEVEL SECURITY;

-- Trigger: Automatically make project owner a member with 'owner' role
CREATE OR REPLACE FUNCTION public.handle_new_project_owner()
RETURNS TRIGGER AS $$
BEGIN
    INSERT INTO public.project_members (project_id, user_id, role, hourly_rate)
    VALUES (NEW.id, NEW.owner_id, 'owner', NEW.default_hourly_rate)
    ON CONFLICT (project_id, user_id) DO NOTHING;
    RETURN NEW;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public;

DROP TRIGGER IF EXISTS tr_new_project_owner ON public.projects;
CREATE TRIGGER tr_new_project_owner
    AFTER INSERT ON public.projects
    FOR EACH ROW EXECUTE FUNCTION public.handle_new_project_owner();

-- Helper function: Check if auth user is project member with minimum role
CREATE OR REPLACE FUNCTION public.is_project_member(target_project_id UUID, min_role project_role DEFAULT 'viewer')
RETURNS BOOLEAN AS $$
DECLARE
    user_role project_role;
BEGIN
    SELECT role INTO user_role 
    FROM public.project_members
    WHERE project_id = target_project_id AND user_id = auth.uid();

    IF user_role IS NULL THEN
        RETURN FALSE;
    END IF;

    IF min_role = 'viewer' THEN
        RETURN TRUE;
    ELSIF min_role IN ('member', 'editor') AND user_role IN ('member', 'editor', 'admin', 'owner') THEN
        RETURN TRUE;
    ELSIF min_role = 'admin' AND user_role IN ('admin', 'owner') THEN
        RETURN TRUE;
    ELSIF min_role = 'owner' AND user_role = 'owner' THEN
        RETURN TRUE;
    END IF;

    RETURN FALSE;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER STABLE SET search_path = public;

-- 4. BOARDS TABLE (Level 2 of 4gaBoards)
CREATE TABLE IF NOT EXISTS public.boards (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    project_id UUID NOT NULL REFERENCES public.projects(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    position DOUBLE PRECISION NOT NULL DEFAULT 1000,
    background_style TEXT NOT NULL DEFAULT 'default',
    is_starred BOOLEAN NOT NULL DEFAULT FALSE,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT TIMEZONE('utc'::text, NOW()) NOT NULL
);

ALTER TABLE public.boards ENABLE ROW LEVEL SECURITY;

-- 5. BOARD LABELS TABLE
CREATE TABLE IF NOT EXISTS public.board_labels (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    board_id UUID NOT NULL REFERENCES public.boards(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    color TEXT NOT NULL DEFAULT '#ef4444'
);

ALTER TABLE public.board_labels ENABLE ROW LEVEL SECURITY;

-- 6. LISTS TABLE (Level 3 of 4gaBoards - Kanban Columns)
CREATE TABLE IF NOT EXISTS public.lists (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    board_id UUID NOT NULL REFERENCES public.boards(id) ON DELETE CASCADE,
    project_id UUID NOT NULL REFERENCES public.projects(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    position DOUBLE PRECISION NOT NULL DEFAULT 1000,
    color TEXT NOT NULL DEFAULT '#94a3b8',
    wip_limit INTEGER NULL,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT TIMEZONE('utc'::text, NOW()) NOT NULL
);

ALTER TABLE public.lists ENABLE ROW LEVEL SECURITY;

-- 7. CARDS TABLE (Level 4 of 4gaBoards)
CREATE TABLE IF NOT EXISTS public.cards (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    list_id UUID NOT NULL REFERENCES public.lists(id) ON DELETE CASCADE,
    board_id UUID NOT NULL REFERENCES public.boards(id) ON DELETE CASCADE,
    project_id UUID NOT NULL REFERENCES public.projects(id) ON DELETE CASCADE,
    creator_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
    title TEXT NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    position DOUBLE PRECISION NOT NULL DEFAULT 1000,
    priority task_priority NOT NULL DEFAULT 'medium',
    due_date TIMESTAMP WITH TIME ZONE NULL,
    is_completed BOOLEAN NOT NULL DEFAULT FALSE,
    cover_attachment_id UUID NULL,
    stopwatch_total_seconds INTEGER NOT NULL DEFAULT 0,
    stopwatch_started_at TIMESTAMP WITH TIME ZONE NULL,
    estimated_seconds INTEGER NULL,
    checklist_total INTEGER NOT NULL DEFAULT 0,
    checklist_completed INTEGER NOT NULL DEFAULT 0,
    google_calendar_event_id TEXT NULL,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT TIMEZONE('utc'::text, NOW()) NOT NULL,
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT TIMEZONE('utc'::text, NOW()) NOT NULL
);

ALTER TABLE public.cards ENABLE ROW LEVEL SECURITY;

-- Indexes for high-speed drag-and-drop & Module 03/04 cross-queries
CREATE INDEX IF NOT EXISTS idx_cards_list_position ON public.cards(list_id, position);
CREATE INDEX IF NOT EXISTS idx_cards_board_id ON public.cards(board_id);
CREATE INDEX IF NOT EXISTS idx_cards_due_date ON public.cards(project_id, due_date);
CREATE INDEX IF NOT EXISTS idx_lists_board_position ON public.lists(board_id, position);

-- 8. CARD ASSIGNEES & LABELS
CREATE TABLE IF NOT EXISTS public.card_assignees (
    card_id UUID NOT NULL REFERENCES public.cards(id) ON DELETE CASCADE,
    user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
    assigned_at TIMESTAMP WITH TIME ZONE DEFAULT TIMEZONE('utc'::text, NOW()) NOT NULL,
    PRIMARY KEY (card_id, user_id)
);

ALTER TABLE public.card_assignees ENABLE ROW LEVEL SECURITY;

CREATE TABLE IF NOT EXISTS public.card_label_links (
    card_id UUID NOT NULL REFERENCES public.cards(id) ON DELETE CASCADE,
    label_id UUID NOT NULL REFERENCES public.board_labels(id) ON DELETE CASCADE,
    PRIMARY KEY (card_id, label_id)
);

ALTER TABLE public.card_label_links ENABLE ROW LEVEL SECURITY;

-- 9. CARD CHECKLISTS (Sub-tasks)
CREATE TABLE IF NOT EXISTS public.card_checklists (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    card_id UUID NOT NULL REFERENCES public.cards(id) ON DELETE CASCADE,
    title TEXT NOT NULL,
    is_completed BOOLEAN NOT NULL DEFAULT FALSE,
    position DOUBLE PRECISION NOT NULL DEFAULT 1000,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT TIMEZONE('utc'::text, NOW()) NOT NULL
);

ALTER TABLE public.card_checklists ENABLE ROW LEVEL SECURITY;

-- Trigger: Sync checklist_total and checklist_completed counts onto cards row
CREATE OR REPLACE FUNCTION public.sync_card_checklist_counts()
RETURNS TRIGGER AS $$
DECLARE
    target_card_id UUID;
    v_total INT;
    v_completed INT;
BEGIN
    target_card_id := COALESCE(NEW.card_id, OLD.card_id);

    SELECT 
        COUNT(*),
        COUNT(*) FILTER (WHERE is_completed = TRUE)
    INTO v_total, v_completed
    FROM public.card_checklists
    WHERE card_id = target_card_id;

    UPDATE public.cards
    SET 
        checklist_total = v_total,
        checklist_completed = v_completed,
        updated_at = TIMEZONE('utc'::text, NOW())
    WHERE id = target_card_id;

    RETURN NULL;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public;

DROP TRIGGER IF EXISTS tr_sync_checklists ON public.card_checklists;
CREATE TRIGGER tr_sync_checklists
    AFTER INSERT OR UPDATE OR DELETE ON public.card_checklists
    FOR EACH ROW EXECUTE FUNCTION public.sync_card_checklist_counts();

-- 10. CARD ATTACHMENTS (Google Drive & Local/Supabase)
CREATE TABLE IF NOT EXISTS public.card_attachments (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    card_id UUID NOT NULL REFERENCES public.cards(id) ON DELETE CASCADE,
    uploader_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
    file_name TEXT NOT NULL,
    file_type TEXT NOT NULL,
    file_size INTEGER NOT NULL DEFAULT 0,
    storage_source TEXT NOT NULL CHECK (storage_source IN ('google_drive', 'supabase')),
    drive_file_id TEXT NULL,
    file_url TEXT NOT NULL,
    thumbnail_url TEXT NULL,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT TIMEZONE('utc'::text, NOW()) NOT NULL
);

ALTER TABLE public.card_attachments ENABLE ROW LEVEL SECURITY;

-- 11. CARD COMMENTS & ACTIVITY LOG
CREATE TABLE IF NOT EXISTS public.card_comments (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    card_id UUID NOT NULL REFERENCES public.cards(id) ON DELETE CASCADE,
    user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
    content TEXT NOT NULL,
    is_activity_log BOOLEAN NOT NULL DEFAULT FALSE,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT TIMEZONE('utc'::text, NOW()) NOT NULL
);

ALTER TABLE public.card_comments ENABLE ROW LEVEL SECURITY;

-- 12. ROW LEVEL SECURITY POLICIES

-- Allow project teammates to see basic profile info of co-members in shared projects
CREATE POLICY "Project teammates can view member profiles" ON public.profiles
    FOR SELECT USING (
        auth.uid() = id
        OR EXISTS (
            SELECT 1
            FROM public.project_members pm_self
            JOIN public.project_members pm_other
              ON pm_self.project_id = pm_other.project_id
            WHERE pm_self.user_id = auth.uid()
              AND pm_other.user_id = profiles.id
        )
    );

-- Projects (include owner_id = auth.uid() so INSERT ... RETURNING works before AFTER INSERT trigger)
CREATE POLICY "Members can view projects" ON public.projects
    FOR SELECT USING (owner_id = auth.uid() OR public.is_project_member(id, 'viewer'));

CREATE POLICY "Authenticated users can create projects" ON public.projects
    FOR INSERT WITH CHECK (auth.uid() = owner_id);

CREATE POLICY "Admins or owners can update projects" ON public.projects
    FOR UPDATE USING (public.is_project_member(id, 'admin'));

CREATE POLICY "Owners can delete projects" ON public.projects
    FOR DELETE USING (public.is_project_member(id, 'owner'));

-- Project Members (protect 'owner' role rows from non-owner admin modifications/deletions)
CREATE POLICY "Members can view project members" ON public.project_members
    FOR SELECT USING (public.is_project_member(project_id, 'viewer'));

CREATE POLICY "Admins can add non-owner members" ON public.project_members
    FOR INSERT WITH CHECK (
        (public.is_project_member(project_id, 'owner'))
        OR (public.is_project_member(project_id, 'admin') AND role <> 'owner')
    );

CREATE POLICY "Admins can update non-owner members" ON public.project_members
    FOR UPDATE USING (
        (public.is_project_member(project_id, 'owner'))
        OR (public.is_project_member(project_id, 'admin') AND role <> 'owner')
    )
    WITH CHECK (
        (public.is_project_member(project_id, 'owner'))
        OR (public.is_project_member(project_id, 'admin') AND role <> 'owner')
    );

CREATE POLICY "Admins can remove non-owner members" ON public.project_members
    FOR DELETE USING (
        (public.is_project_member(project_id, 'owner'))
        OR (public.is_project_member(project_id, 'admin') AND role <> 'owner')
    );

-- Boards
CREATE POLICY "Members can view boards" ON public.boards
    FOR SELECT USING (public.is_project_member(project_id, 'viewer'));

CREATE POLICY "Editors can modify boards" ON public.boards
    FOR ALL USING (public.is_project_member(project_id, 'editor'))
    WITH CHECK (public.is_project_member(project_id, 'editor'));

-- Board Labels
CREATE POLICY "Members can view board labels" ON public.board_labels
    FOR SELECT USING (
        EXISTS (
            SELECT 1 FROM public.boards b
            WHERE b.id = board_labels.board_id AND public.is_project_member(b.project_id, 'viewer')
        )
    );

CREATE POLICY "Editors can manage board labels" ON public.board_labels
    FOR ALL USING (
        EXISTS (
            SELECT 1 FROM public.boards b
            WHERE b.id = board_labels.board_id AND public.is_project_member(b.project_id, 'editor')
        )
    );

-- Lists
CREATE POLICY "Members can view lists" ON public.lists
    FOR SELECT USING (public.is_project_member(project_id, 'viewer'));

CREATE POLICY "Editors can modify lists" ON public.lists
    FOR ALL USING (public.is_project_member(project_id, 'editor'))
    WITH CHECK (public.is_project_member(project_id, 'editor'));

-- Cards
CREATE POLICY "Members can view cards" ON public.cards
    FOR SELECT USING (public.is_project_member(project_id, 'viewer'));

CREATE POLICY "Editors can modify cards" ON public.cards
    FOR ALL USING (public.is_project_member(project_id, 'editor'))
    WITH CHECK (public.is_project_member(project_id, 'editor'));

-- Card Assignees, Labels, Checklists, Attachments, Comments
CREATE POLICY "Members can view assignees" ON public.card_assignees
    FOR SELECT USING (
        EXISTS (SELECT 1 FROM public.cards c WHERE c.id = card_assignees.card_id AND public.is_project_member(c.project_id, 'viewer'))
    );
CREATE POLICY "Editors can manage assignees" ON public.card_assignees
    FOR ALL USING (
        EXISTS (SELECT 1 FROM public.cards c WHERE c.id = card_assignees.card_id AND public.is_project_member(c.project_id, 'editor'))
    );

CREATE POLICY "Members can view label links" ON public.card_label_links
    FOR SELECT USING (
        EXISTS (SELECT 1 FROM public.cards c WHERE c.id = card_label_links.card_id AND public.is_project_member(c.project_id, 'viewer'))
    );
CREATE POLICY "Editors can manage label links" ON public.card_label_links
    FOR ALL USING (
        EXISTS (SELECT 1 FROM public.cards c WHERE c.id = card_label_links.card_id AND public.is_project_member(c.project_id, 'editor'))
    );

CREATE POLICY "Members can view checklists" ON public.card_checklists
    FOR SELECT USING (
        EXISTS (SELECT 1 FROM public.cards c WHERE c.id = card_checklists.card_id AND public.is_project_member(c.project_id, 'viewer'))
    );
CREATE POLICY "Editors can manage checklists" ON public.card_checklists
    FOR ALL USING (
        EXISTS (SELECT 1 FROM public.cards c WHERE c.id = card_checklists.card_id AND public.is_project_member(c.project_id, 'editor'))
    );

CREATE POLICY "Members can view attachments" ON public.card_attachments
    FOR SELECT USING (
        EXISTS (SELECT 1 FROM public.cards c WHERE c.id = card_attachments.card_id AND public.is_project_member(c.project_id, 'viewer'))
    );
CREATE POLICY "Editors can manage attachments" ON public.card_attachments
    FOR ALL USING (
        EXISTS (SELECT 1 FROM public.cards c WHERE c.id = card_attachments.card_id AND public.is_project_member(c.project_id, 'editor'))
    );

CREATE POLICY "Members can view comments" ON public.card_comments
    FOR SELECT USING (
        EXISTS (SELECT 1 FROM public.cards c WHERE c.id = card_comments.card_id AND public.is_project_member(c.project_id, 'viewer'))
    );
CREATE POLICY "Editors can insert comments" ON public.card_comments
    FOR INSERT WITH CHECK (
        auth.uid() = user_id AND
        EXISTS (SELECT 1 FROM public.cards c WHERE c.id = card_comments.card_id AND public.is_project_member(c.project_id, 'editor'))
    );



-- =============================================================================
-- === 0003_calendar_tasks_and_timeblocking.sql ===
-- =============================================================================
-- =============================================================================
-- 0003_calendar_tasks_and_timeblocking.sql
-- Personal & Workspace OS: Standalone Tasks, Calendar Events, Time-Blocking & Recurring Tasks
-- =============================================================================

-- 1. STANDALONE PERSONAL & PROJECT TASKS TABLE
CREATE TABLE IF NOT EXISTS public.tasks (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
    project_id UUID NULL REFERENCES public.projects(id) ON DELETE SET NULL,
    title TEXT NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    status TEXT NOT NULL DEFAULT 'todo' CHECK (status IN ('todo', 'in_progress', 'done')),
    priority task_priority NOT NULL DEFAULT 'medium',
    due_date TIMESTAMP WITH TIME ZONE NULL,
    reminder_at TIMESTAMP WITH TIME ZONE NULL,
    estimated_minutes INTEGER NOT NULL DEFAULT 30,
    is_recurring BOOLEAN NOT NULL DEFAULT FALSE,
    recurrence_rule TEXT NULL CHECK (recurrence_rule IN ('daily', 'weekdays', 'weekly', 'monthly')),
    google_calendar_event_id TEXT NULL,
    completed_at TIMESTAMP WITH TIME ZONE NULL,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT TIMEZONE('utc'::text, NOW()) NOT NULL,
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT TIMEZONE('utc'::text, NOW()) NOT NULL
);

ALTER TABLE public.tasks ENABLE ROW LEVEL SECURITY;

CREATE INDEX IF NOT EXISTS idx_tasks_user_status_due ON public.tasks(user_id, status, due_date);
CREATE INDEX IF NOT EXISTS idx_tasks_project_id ON public.tasks(project_id);

-- Tasks RLS Policies
CREATE POLICY "Users can view their own tasks" ON public.tasks
    FOR SELECT USING (auth.uid() = user_id);

CREATE POLICY "Users can create their own tasks" ON public.tasks
    FOR INSERT WITH CHECK (auth.uid() = user_id);

CREATE POLICY "Users can update their own tasks" ON public.tasks
    FOR UPDATE USING (auth.uid() = user_id)
    WITH CHECK (auth.uid() = user_id);

CREATE POLICY "Users can delete their own tasks" ON public.tasks
    FOR DELETE USING (auth.uid() = user_id);


-- 2. CALENDAR EVENTS & TIME-BLOCKS TABLE
CREATE TABLE IF NOT EXISTS public.calendar_events (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
    project_id UUID NULL REFERENCES public.projects(id) ON DELETE CASCADE,
    card_id UUID NULL REFERENCES public.cards(id) ON DELETE CASCADE,
    task_id UUID NULL REFERENCES public.tasks(id) ON DELETE CASCADE,
    title TEXT NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    start_time TIMESTAMP WITH TIME ZONE NOT NULL,
    end_time TIMESTAMP WITH TIME ZONE NOT NULL,
    is_all_day BOOLEAN NOT NULL DEFAULT FALSE,
    color TEXT NOT NULL DEFAULT '#3b82f6',
    location TEXT NULL,
    google_calendar_event_id TEXT NULL,
    sync_status TEXT NOT NULL DEFAULT 'local' CHECK (sync_status IN ('local', 'synced', 'pending')),
    created_at TIMESTAMP WITH TIME ZONE DEFAULT TIMEZONE('utc'::text, NOW()) NOT NULL,
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT TIMEZONE('utc'::text, NOW()) NOT NULL
);

ALTER TABLE public.calendar_events ENABLE ROW LEVEL SECURITY;

CREATE INDEX IF NOT EXISTS idx_cal_events_user_time ON public.calendar_events(user_id, start_time, end_time);
CREATE INDEX IF NOT EXISTS idx_cal_events_project ON public.calendar_events(project_id, start_time);
CREATE INDEX IF NOT EXISTS idx_cal_events_card_id ON public.calendar_events(card_id);
CREATE INDEX IF NOT EXISTS idx_cal_events_task_id ON public.calendar_events(task_id);
CREATE UNIQUE INDEX IF NOT EXISTS uq_cal_events_user_google_event
    ON public.calendar_events(user_id, google_calendar_event_id)
    WHERE google_calendar_event_id IS NOT NULL;

-- Calendar Events RLS Policies
CREATE POLICY "Users can view their personal events or project events they are a member of" ON public.calendar_events
    FOR SELECT USING (
        auth.uid() = user_id
        OR (
            project_id IS NOT NULL 
            AND public.is_project_member(project_id, 'viewer')
        )
    );

CREATE POLICY "Users can create calendar events" ON public.calendar_events
    FOR INSERT WITH CHECK (auth.uid() = user_id);

CREATE POLICY "Users can update their personal events or project editors can update project events" ON public.calendar_events
    FOR UPDATE USING (
        auth.uid() = user_id
        OR (
            project_id IS NOT NULL 
            AND public.is_project_member(project_id, 'editor')
        )
    );

CREATE POLICY "Users can delete their personal events or project editors can delete project events" ON public.calendar_events
    FOR DELETE USING (
        auth.uid() = user_id
        OR (
            project_id IS NOT NULL 
            AND public.is_project_member(project_id, 'editor')
        )
    );


-- 3. RECURRING TASK GENERATOR TRIGGER
-- When a recurring task is completed, schedule the next iteration automatically
CREATE OR REPLACE FUNCTION public.handle_recurring_task_completion()
RETURNS TRIGGER AS $$
DECLARE
    next_due TIMESTAMP WITH TIME ZONE;
    base_date TIMESTAMP WITH TIME ZONE;
    user_tz TEXT;
    day_of_week INT;
BEGIN
    -- Only trigger when transitioning from NOT done to done, and is_recurring = TRUE
    IF NEW.status = 'done' AND (OLD.status IS DISTINCT FROM 'done') AND NEW.is_recurring = TRUE THEN
        NEW.completed_at := TIMEZONE('utc'::text, NOW());

        SELECT COALESCE(timezone, 'Asia/Ho_Chi_Minh') INTO user_tz
        FROM public.profiles
        WHERE id = NEW.user_id;
        user_tz := COALESCE(user_tz, 'Asia/Ho_Chi_Minh');

        base_date := COALESCE(NEW.due_date, TIMEZONE('utc'::text, NOW()));

        IF NEW.recurrence_rule = 'daily' THEN
            next_due := base_date + INTERVAL '1 day';
        ELSIF NEW.recurrence_rule = 'weekdays' THEN
            day_of_week := EXTRACT(DOW FROM (base_date AT TIME ZONE user_tz)); -- 0=Sun, 1=Mon, ..., 5=Fri, 6=Sat
            IF day_of_week = 5 THEN -- Friday -> next Monday (+3 days)
                next_due := base_date + INTERVAL '3 days';
            ELSIF day_of_week = 6 THEN -- Saturday -> next Monday (+2 days)
                next_due := base_date + INTERVAL '2 days';
            ELSE
                next_due := base_date + INTERVAL '1 day';
            END IF;
        ELSIF NEW.recurrence_rule = 'weekly' THEN
            next_due := base_date + INTERVAL '7 days';
        ELSIF NEW.recurrence_rule = 'monthly' THEN
            next_due := base_date + INTERVAL '1 month';
        ELSE
            next_due := base_date + INTERVAL '1 day';
        END IF;

        -- Insert the next task instance
        INSERT INTO public.tasks (
            user_id,
            project_id,
            title,
            description,
            status,
            priority,
            due_date,
            reminder_at,
            estimated_minutes,
            is_recurring,
            recurrence_rule
        ) VALUES (
            NEW.user_id,
            NEW.project_id,
            NEW.title,
            NEW.description,
            'todo',
            NEW.priority,
            next_due,
            CASE
                WHEN NEW.reminder_at IS NOT NULL AND NEW.due_date IS NOT NULL
                THEN next_due - (NEW.due_date - NEW.reminder_at)
                ELSE NULL
            END,
            NEW.estimated_minutes,
            TRUE,
            NEW.recurrence_rule
        );

        -- Mark completed instance non-recurring so toggling done->todo->done cannot spawn duplicates
        NEW.is_recurring := FALSE;
    END IF;

    RETURN NEW;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public;

DROP TRIGGER IF EXISTS tr_recurring_task ON public.tasks;
CREATE TRIGGER tr_recurring_task
    BEFORE UPDATE ON public.tasks
    FOR EACH ROW EXECUTE FUNCTION public.handle_recurring_task_completion();



-- =============================================================================
-- === 0004_pomodoro_deep_work_studio.sql ===
-- =============================================================================
-- =============================================================================
-- 0004_pomodoro_deep_work_studio.sql
-- Personal & Workspace OS: Pomodoro Engine, Focus Sessions, Distraction Logs & 4gaBoards Sync
-- =============================================================================

-- 1. FOCUS SETTINGS TABLE (User Timer Preferences)
CREATE TABLE IF NOT EXISTS public.focus_settings (
    user_id UUID PRIMARY KEY REFERENCES public.profiles(id) ON DELETE CASCADE,
    focus_minutes INTEGER NOT NULL DEFAULT 25 CHECK (focus_minutes BETWEEN 1 AND 180),
    short_break_minutes INTEGER NOT NULL DEFAULT 5 CHECK (short_break_minutes BETWEEN 1 AND 60),
    long_break_minutes INTEGER NOT NULL DEFAULT 15 CHECK (long_break_minutes BETWEEN 1 AND 90),
    long_break_interval INTEGER NOT NULL DEFAULT 4 CHECK (long_break_interval BETWEEN 1 AND 12),
    auto_start_breaks BOOLEAN NOT NULL DEFAULT FALSE,
    auto_start_pomodoros BOOLEAN NOT NULL DEFAULT FALSE,
    daily_goal_minutes INTEGER NOT NULL DEFAULT 240 CHECK (daily_goal_minutes BETWEEN 15 AND 1440),
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT TIMEZONE('utc'::text, NOW()) NOT NULL
);

ALTER TABLE public.focus_settings ENABLE ROW LEVEL SECURITY;

-- Focus Settings RLS Policies
CREATE POLICY "Users can view their focus settings" ON public.focus_settings
    FOR SELECT USING (auth.uid() = user_id);

CREATE POLICY "Users can insert their focus settings" ON public.focus_settings
    FOR INSERT WITH CHECK (auth.uid() = user_id);

CREATE POLICY "Users can update their focus settings" ON public.focus_settings
    FOR UPDATE USING (auth.uid() = user_id)
    WITH CHECK (auth.uid() = user_id);


-- 2. FOCUS SESSIONS TABLE (Deep Work & Pomodoro Session Logs)
CREATE TABLE IF NOT EXISTS public.focus_sessions (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
    project_id UUID NULL REFERENCES public.projects(id) ON DELETE SET NULL,
    card_id UUID NULL REFERENCES public.cards(id) ON DELETE SET NULL,
    task_id UUID NULL REFERENCES public.tasks(id) ON DELETE SET NULL,
    mode TEXT NOT NULL CHECK (mode IN ('pomodoro', 'deep_work', 'stopwatch', 'short_break', 'long_break')),
    planned_seconds INTEGER NOT NULL DEFAULT 1500,
    actual_seconds INTEGER NOT NULL DEFAULT 0,
    status TEXT NOT NULL CHECK (status IN ('completed', 'interrupted', 'in_progress')),
    focus_rating INTEGER NULL CHECK (focus_rating BETWEEN 1 AND 5),
    notes TEXT NULL,
    started_at TIMESTAMP WITH TIME ZONE NOT NULL,
    ended_at TIMESTAMP WITH TIME ZONE NULL,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT TIMEZONE('utc'::text, NOW()) NOT NULL
);

ALTER TABLE public.focus_sessions ENABLE ROW LEVEL SECURITY;

CREATE INDEX IF NOT EXISTS idx_focus_sessions_user_time ON public.focus_sessions(user_id, started_at);
CREATE INDEX IF NOT EXISTS idx_focus_sessions_card_id ON public.focus_sessions(card_id);
CREATE INDEX IF NOT EXISTS idx_focus_sessions_project_id ON public.focus_sessions(project_id);

-- Focus Sessions RLS Policies
CREATE POLICY "Users can view their own focus sessions" ON public.focus_sessions
    FOR SELECT USING (auth.uid() = user_id);

CREATE POLICY "Users can create their own focus sessions" ON public.focus_sessions
    FOR INSERT WITH CHECK (auth.uid() = user_id);

CREATE POLICY "Users can update their own focus sessions" ON public.focus_sessions
    FOR UPDATE USING (auth.uid() = user_id)
    WITH CHECK (auth.uid() = user_id);

CREATE POLICY "Users can delete their own focus sessions" ON public.focus_sessions
    FOR DELETE USING (auth.uid() = user_id);


-- 3. TRIGGER: AUTOMATICALLY SYNC FOCUS SESSION TIME INTO 4gaBOARDS CARD STOPWATCH
CREATE OR REPLACE FUNCTION public.sync_focus_session_to_card_stopwatch()
RETURNS TRIGGER AS $$
DECLARE
    delta_seconds INT := 0;
BEGIN
    -- Never count break intervals toward billable/worked card stopwatch time
    IF NEW.mode NOT IN ('pomodoro', 'deep_work', 'stopwatch') THEN
        RETURN NEW;
    END IF;

    IF TG_OP = 'INSERT' THEN
        IF NEW.card_id IS NOT NULL AND NEW.actual_seconds > 0 THEN
            delta_seconds := NEW.actual_seconds;
        END IF;
    ELSIF TG_OP = 'UPDATE' THEN
        IF NEW.card_id IS NOT NULL THEN
            delta_seconds := COALESCE(NEW.actual_seconds, 0) - COALESCE(OLD.actual_seconds, 0);
        END IF;
    END IF;

    IF delta_seconds > 0 AND NEW.card_id IS NOT NULL THEN
        UPDATE public.cards
        SET 
            stopwatch_total_seconds = COALESCE(stopwatch_total_seconds, 0) + delta_seconds,
            updated_at = TIMEZONE('utc'::text, NOW())
        WHERE id = NEW.card_id;
    END IF;

    RETURN NEW;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public;

DROP TRIGGER IF EXISTS tr_sync_focus_to_card ON public.focus_sessions;
CREATE TRIGGER tr_sync_focus_to_card
    AFTER INSERT OR UPDATE ON public.focus_sessions
    FOR EACH ROW EXECUTE FUNCTION public.sync_focus_session_to_card_stopwatch();


-- 4. DISTRACTION LOGS TABLE (Tâm trí xao nhãng trong phiên tập trung)
CREATE TABLE IF NOT EXISTS public.distraction_logs (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
    session_id UUID NULL REFERENCES public.focus_sessions(id) ON DELETE CASCADE,
    content TEXT NOT NULL,
    converted_to_task_id UUID NULL REFERENCES public.tasks(id) ON DELETE SET NULL,
    is_resolved BOOLEAN NOT NULL DEFAULT FALSE,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT TIMEZONE('utc'::text, NOW()) NOT NULL
);

ALTER TABLE public.distraction_logs ENABLE ROW LEVEL SECURITY;

CREATE INDEX IF NOT EXISTS idx_distraction_logs_user ON public.distraction_logs(user_id, created_at);

-- Distraction Logs RLS Policies
CREATE POLICY "Users can view their distraction logs" ON public.distraction_logs
    FOR SELECT USING (auth.uid() = user_id);

CREATE POLICY "Users can create their distraction logs" ON public.distraction_logs
    FOR INSERT WITH CHECK (auth.uid() = user_id);

CREATE POLICY "Users can update their distraction logs" ON public.distraction_logs
    FOR UPDATE USING (auth.uid() = user_id)
    WITH CHECK (auth.uid() = user_id);

CREATE POLICY "Users can delete their distraction logs" ON public.distraction_logs
    FOR DELETE USING (auth.uid() = user_id);



-- =============================================================================
-- === 0005_finance_wallets_splits_and_subscriptions.sql ===
-- =============================================================================
-- =============================================================================
-- MODULE 05: ADVANCED PERSONAL & GROUP FINANCE ENGINE
-- (Wallets, Categories, Transactions, Split Bills, Subscriptions & Balance Triggers)
-- =============================================================================

-- 1. WALLETS (Cash, Bank, Credit, E-Wallet, Investment, Crypto)
CREATE TABLE IF NOT EXISTS public.wallets (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    type TEXT NOT NULL CHECK (type IN ('cash', 'bank', 'credit', 'e_wallet', 'investment', 'crypto')),
    currency public.currency_code NOT NULL DEFAULT 'VND',
    balance NUMERIC(18, 2) NOT NULL DEFAULT 0,
    credit_limit NUMERIC(18, 2) NULL,
    color TEXT NOT NULL DEFAULT '#3b82f6',
    icon TEXT NOT NULL DEFAULT 'wallet',
    is_default BOOLEAN NOT NULL DEFAULT false,
    is_archived BOOLEAN NOT NULL DEFAULT false,
    created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now())
);

-- Index for wallets
CREATE INDEX IF NOT EXISTS idx_wallets_user_id ON public.wallets(user_id);
CREATE INDEX IF NOT EXISTS idx_wallets_currency ON public.wallets(currency);

-- 2. FINANCE CATEGORIES (System & User-custom with Monthly Budgets in VND)
CREATE TABLE IF NOT EXISTS public.finance_categories (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NULL REFERENCES public.profiles(id) ON DELETE CASCADE, -- NULL means global system category
    name TEXT NOT NULL,
    type TEXT NOT NULL CHECK (type IN ('income', 'expense')),
    icon TEXT NULL,
    color TEXT NULL,
    monthly_budget_limit NUMERIC(18, 2) NULL, -- in VND
    is_system BOOLEAN NOT NULL DEFAULT false,
    created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now())
);

-- Index for categories
CREATE INDEX IF NOT EXISTS idx_finance_categories_user_id ON public.finance_categories(user_id);
CREATE INDEX IF NOT EXISTS idx_finance_categories_type ON public.finance_categories(type);

-- 3. TRANSACTIONS (Income, Expense, Transfer with Receipt & Drive Attachment metadata)
CREATE TABLE IF NOT EXISTS public.transactions (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
    wallet_id UUID NOT NULL REFERENCES public.wallets(id) ON DELETE CASCADE,
    to_wallet_id UUID NULL REFERENCES public.wallets(id) ON DELETE SET NULL,
    category_id UUID NULL REFERENCES public.finance_categories(id) ON DELETE SET NULL,
    project_id UUID NULL REFERENCES public.projects(id) ON DELETE SET NULL,
    type TEXT NOT NULL CHECK (type IN ('income', 'expense', 'transfer')),
    amount NUMERIC(18, 2) NOT NULL CHECK (amount > 0),
    wallet_amount NUMERIC(18, 2) NULL CHECK (wallet_amount IS NULL OR wallet_amount > 0),
    to_wallet_amount NUMERIC(18, 2) NULL CHECK (to_wallet_amount IS NULL OR to_wallet_amount > 0),
    currency public.currency_code NOT NULL DEFAULT 'VND',
    exchange_rate_to_vnd NUMERIC(18, 6) NOT NULL DEFAULT 1,
    amount_in_vnd NUMERIC(18, 2) NOT NULL,
    merchant_or_payee TEXT NULL,
    note TEXT NULL,
    transaction_date TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),
    receipt_url TEXT NULL,
    drive_file_id TEXT NULL,
    receipt_file_name TEXT NULL,
    ocr_extracted_data JSONB NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now())
);

-- Indexes for transactions
CREATE INDEX IF NOT EXISTS idx_transactions_user_id ON public.transactions(user_id);
CREATE INDEX IF NOT EXISTS idx_transactions_wallet_id ON public.transactions(wallet_id);
CREATE INDEX IF NOT EXISTS idx_transactions_category_id ON public.transactions(category_id);
CREATE INDEX IF NOT EXISTS idx_transactions_project_id ON public.transactions(project_id);
CREATE INDEX IF NOT EXISTS idx_transactions_date ON public.transactions(transaction_date);

-- Ensure cross-currency wallet native amount columns exist on upgraded schemas
ALTER TABLE public.transactions
    ADD COLUMN IF NOT EXISTS wallet_amount NUMERIC(18, 2) NULL CHECK (wallet_amount IS NULL OR wallet_amount > 0),
    ADD COLUMN IF NOT EXISTS to_wallet_amount NUMERIC(18, 2) NULL CHECK (to_wallet_amount IS NULL OR to_wallet_amount > 0);

-- 4. ATOMIC BALANCE TRIGGER: Update Wallet Balance on Transaction Mutations
CREATE OR REPLACE FUNCTION public.tr_sync_wallet_balance_on_transaction()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_old_src NUMERIC(18, 2);
    v_old_dst NUMERIC(18, 2);
    v_new_src NUMERIC(18, 2);
    v_new_dst NUMERIC(18, 2);
BEGIN
    IF (TG_OP = 'INSERT') THEN
        v_new_src := COALESCE(NEW.wallet_amount, NEW.amount);
        v_new_dst := COALESCE(NEW.to_wallet_amount, NEW.amount);

        IF NEW.type = 'income' THEN
            UPDATE public.wallets
            SET balance = balance + v_new_src, updated_at = now()
            WHERE id = NEW.wallet_id;
        ELSIF NEW.type = 'expense' THEN
            UPDATE public.wallets
            SET balance = balance - v_new_src, updated_at = now()
            WHERE id = NEW.wallet_id;
        ELSIF NEW.type = 'transfer' THEN
            UPDATE public.wallets
            SET balance = balance - v_new_src, updated_at = now()
            WHERE id = NEW.wallet_id;

            IF NEW.to_wallet_id IS NOT NULL THEN
                UPDATE public.wallets
                SET balance = balance + v_new_dst, updated_at = now()
                WHERE id = NEW.to_wallet_id;
            END IF;
        END IF;
        RETURN NEW;

    ELSIF (TG_OP = 'DELETE') THEN
        v_old_src := COALESCE(OLD.wallet_amount, OLD.amount);
        v_old_dst := COALESCE(OLD.to_wallet_amount, OLD.amount);

        IF OLD.type = 'income' THEN
            UPDATE public.wallets
            SET balance = balance - v_old_src, updated_at = now()
            WHERE id = OLD.wallet_id;
        ELSIF OLD.type = 'expense' THEN
            UPDATE public.wallets
            SET balance = balance + v_old_src, updated_at = now()
            WHERE id = OLD.wallet_id;
        ELSIF OLD.type = 'transfer' THEN
            UPDATE public.wallets
            SET balance = balance + v_old_src, updated_at = now()
            WHERE id = OLD.wallet_id;

            IF OLD.to_wallet_id IS NOT NULL THEN
                UPDATE public.wallets
                SET balance = balance - v_old_dst, updated_at = now()
                WHERE id = OLD.to_wallet_id;
            END IF;
        END IF;
        RETURN OLD;

    ELSIF (TG_OP = 'UPDATE') THEN
        v_old_src := COALESCE(OLD.wallet_amount, OLD.amount);
        v_old_dst := COALESCE(OLD.to_wallet_amount, OLD.amount);
        v_new_src := COALESCE(NEW.wallet_amount, NEW.amount);
        v_new_dst := COALESCE(NEW.to_wallet_amount, NEW.amount);

        -- Revert OLD effect
        IF OLD.type = 'income' THEN
            UPDATE public.wallets
            SET balance = balance - v_old_src, updated_at = now()
            WHERE id = OLD.wallet_id;
        ELSIF OLD.type = 'expense' THEN
            UPDATE public.wallets
            SET balance = balance + v_old_src, updated_at = now()
            WHERE id = OLD.wallet_id;
        ELSIF OLD.type = 'transfer' THEN
            UPDATE public.wallets
            SET balance = balance + v_old_src, updated_at = now()
            WHERE id = OLD.wallet_id;

            IF OLD.to_wallet_id IS NOT NULL THEN
                UPDATE public.wallets
                SET balance = balance - v_old_dst, updated_at = now()
                WHERE id = OLD.to_wallet_id;
            END IF;
        END IF;

        -- Apply NEW effect
        IF NEW.type = 'income' THEN
            UPDATE public.wallets
            SET balance = balance + v_new_src, updated_at = now()
            WHERE id = NEW.wallet_id;
        ELSIF NEW.type = 'expense' THEN
            UPDATE public.wallets
            SET balance = balance - v_new_src, updated_at = now()
            WHERE id = NEW.wallet_id;
        ELSIF NEW.type = 'transfer' THEN
            UPDATE public.wallets
            SET balance = balance - v_new_src, updated_at = now()
            WHERE id = NEW.wallet_id;

            IF NEW.to_wallet_id IS NOT NULL THEN
                UPDATE public.wallets
                SET balance = balance + v_new_dst, updated_at = now()
                WHERE id = NEW.to_wallet_id;
            END IF;
        END IF;
        RETURN NEW;
    END IF;

    RETURN NULL;
END;
$$;

DROP TRIGGER IF EXISTS tr_update_wallet_balance_on_transaction ON public.transactions;
CREATE TRIGGER tr_update_wallet_balance_on_transaction
AFTER INSERT OR UPDATE OR DELETE ON public.transactions
FOR EACH ROW
EXECUTE FUNCTION public.tr_sync_wallet_balance_on_transaction();

-- 5. EXPENSE SPLITS (Split-Bill Engine with settlement status)
CREATE TABLE IF NOT EXISTS public.expense_splits (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    creator_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
    project_id UUID NULL REFERENCES public.projects(id) ON DELETE SET NULL,
    transaction_id UUID NULL REFERENCES public.transactions(id) ON DELETE SET NULL,
    title TEXT NOT NULL,
    total_amount NUMERIC(18, 2) NOT NULL,
    currency public.currency_code NOT NULL DEFAULT 'VND',
    split_method TEXT NOT NULL CHECK (split_method IN ('equal', 'exact', 'percentage')),
    note TEXT NULL,
    split_date TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),
    is_fully_settled BOOLEAN NOT NULL DEFAULT false,
    created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now())
);

CREATE INDEX IF NOT EXISTS idx_expense_splits_creator_id ON public.expense_splits(creator_id);
CREATE INDEX IF NOT EXISTS idx_expense_splits_project_id ON public.expense_splits(project_id);

-- 6. EXPENSE SPLIT PARTICIPANTS (With Mandatory Settlement Note)
CREATE TABLE IF NOT EXISTS public.expense_split_participants (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    split_id UUID NOT NULL REFERENCES public.expense_splits(id) ON DELETE CASCADE,
    user_id UUID NULL REFERENCES public.profiles(id) ON DELETE SET NULL,
    participant_name TEXT NOT NULL,
    participant_email TEXT NULL,
    owed_amount NUMERIC(18, 2) NOT NULL CHECK (owed_amount >= 0),
    paid_amount NUMERIC(18, 2) NOT NULL DEFAULT 0 CHECK (paid_amount >= 0),
    is_settled BOOLEAN NOT NULL DEFAULT false,
    settled_at TIMESTAMPTZ NULL,
    settlement_note TEXT NULL, -- Mandatory note when settling up!
    settlement_transaction_id UUID NULL REFERENCES public.transactions(id) ON DELETE SET NULL
);

CREATE INDEX IF NOT EXISTS idx_split_participants_split_id ON public.expense_split_participants(split_id);
CREATE INDEX IF NOT EXISTS idx_split_participants_user_id ON public.expense_split_participants(user_id);

-- 7. SUBSCRIPTIONS & RECURRING BILLS
CREATE TABLE IF NOT EXISTS public.subscriptions (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
    wallet_id UUID NULL REFERENCES public.wallets(id) ON DELETE SET NULL,
    category_id UUID NULL REFERENCES public.finance_categories(id) ON DELETE SET NULL,
    name TEXT NOT NULL,
    amount NUMERIC(18, 2) NOT NULL,
    currency public.currency_code NOT NULL DEFAULT 'VND',
    billing_cycle TEXT NOT NULL CHECK (billing_cycle IN ('weekly', 'monthly', 'quarterly', 'yearly')),
    next_billing_date DATE NOT NULL,
    remind_days_before INTEGER NOT NULL DEFAULT 3,
    auto_record BOOLEAN NOT NULL DEFAULT false,
    status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'paused', 'cancelled')),
    service_url TEXT NULL,
    note TEXT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now())
);

CREATE INDEX IF NOT EXISTS idx_subscriptions_user_id ON public.subscriptions(user_id);
CREATE INDEX IF NOT EXISTS idx_subscriptions_next_date ON public.subscriptions(next_billing_date);

-- =============================================================================
-- ROW LEVEL SECURITY (RLS) POLICIES
-- =============================================================================

ALTER TABLE public.wallets ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.finance_categories ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.transactions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.expense_splits ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.expense_split_participants ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.subscriptions ENABLE ROW LEVEL SECURITY;

-- Wallets: user owns
CREATE POLICY "Users can manage own wallets" ON public.wallets
    FOR ALL USING (auth.uid() = user_id);

-- Finance Categories: user owns or system category
CREATE POLICY "Users can read system or own categories" ON public.finance_categories
    FOR SELECT USING (is_system = true OR auth.uid() = user_id);

CREATE POLICY "Users can manage own categories" ON public.finance_categories
    FOR ALL USING (auth.uid() = user_id AND is_system = false);

-- Transactions: user owns
CREATE POLICY "Users can manage own transactions" ON public.transactions
    FOR ALL USING (auth.uid() = user_id);

-- Expense splits: creator owns or project member
CREATE POLICY "Creators can manage expense splits" ON public.expense_splits
    FOR ALL USING (auth.uid() = creator_id);

CREATE POLICY "Participants can read expense split participants" ON public.expense_split_participants
    FOR SELECT USING (
        EXISTS (
            SELECT 1 FROM public.expense_splits s
            WHERE s.id = expense_split_participants.split_id
            AND (s.creator_id = auth.uid() OR expense_split_participants.user_id = auth.uid())
        )
    );

CREATE POLICY "Creators can manage split participants" ON public.expense_split_participants
    FOR ALL USING (
        EXISTS (
            SELECT 1 FROM public.expense_splits s
            WHERE s.id = expense_split_participants.split_id
            AND s.creator_id = auth.uid()
        )
    );

-- Subscriptions: user owns
CREATE POLICY "Users can manage own subscriptions" ON public.subscriptions
    FOR ALL USING (auth.uid() = user_id);

-- =============================================================================
-- SEED DEFAULT SYSTEM CATEGORIES
-- =============================================================================
INSERT INTO public.finance_categories (name, type, icon, color, monthly_budget_limit, is_system) VALUES
    ('Ăn uống & Cà phê', 'expense', 'utensils', '#f97316', 4500000, true),
    ('Di chuyển & Xăng xe', 'expense', 'car', '#06b6d4', 1500000, true),
    ('Nhà cửa & Tiện ích', 'expense', 'home', '#8b5cf6', 7000000, true),
    ('Mua sắm & Tiêu dùng', 'expense', 'shopping-bag', '#ec4899', 3000000, true),
    ('Đăng ký dịch vụ số (SaaS)', 'expense', 'cloud', '#3b82f6', 1200000, true),
    ('Giải trí & Du lịch', 'expense', 'gamepad-2', '#10b981', 2000000, true),
    ('Sức khỏe & Y tế', 'expense', 'heart-pulse', '#ef4444', 1000000, true),
    ('Giáo dục & Sách', 'expense', 'book-open', '#eab308', 1000000, true),
    ('Tiền lương chính', 'income', 'briefcase', '#10b981', NULL, true),
    ('Thu nhập Dự án Freelance', 'income', 'laptop', '#3b82f6', NULL, true),
    ('Đầu tư & Lãi suất', 'income', 'trending-up', '#8b5cf6', NULL, true),
    ('Thu khác / Hoàn tiền', 'income', 'gift', '#f59e0b', NULL, true)
ON CONFLICT DO NOTHING;



-- =============================================================================
-- === 0006_habits_crm_and_encrypted_vault.sql ===
-- =============================================================================
-- =============================================================================
-- MODULE 06: HABIT TRACKER (GITHUB HEATMAP), PERSONAL CRM & ENCRYPTED VAULT
-- (Habits, Habit Logs, CRM Contacts, Interactions, Encrypted Vault & Triggers)
-- =============================================================================

-- 1. HABITS TABLE
CREATE TABLE IF NOT EXISTS public.habits (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
    title TEXT NOT NULL,
    description TEXT NULL,
    category TEXT NOT NULL CHECK (category IN ('health', 'learning', 'mindfulness', 'productivity', 'finance')),
    icon TEXT NOT NULL DEFAULT 'check-circle',
    color TEXT NOT NULL DEFAULT '#10b981',
    frequency TEXT NOT NULL DEFAULT 'daily' CHECK (frequency IN ('daily', 'weekdays', 'weekly')),
    target_count INTEGER NOT NULL DEFAULT 1,
    unit TEXT NOT NULL DEFAULT 'lần',
    reminder_time TEXT NULL,
    current_streak INTEGER NOT NULL DEFAULT 0,
    best_streak INTEGER NOT NULL DEFAULT 0,
    total_completions INTEGER NOT NULL DEFAULT 0,
    is_archived BOOLEAN NOT NULL DEFAULT false,
    created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now())
);

CREATE INDEX IF NOT EXISTS idx_habits_user_id ON public.habits(user_id);
CREATE INDEX IF NOT EXISTS idx_habits_category ON public.habits(category);

-- 2. HABIT LOGS TABLE
CREATE TABLE IF NOT EXISTS public.habit_logs (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    habit_id UUID NOT NULL REFERENCES public.habits(id) ON DELETE CASCADE,
    user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
    completed_date DATE NOT NULL,
    count INTEGER NOT NULL DEFAULT 1,
    note TEXT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),
    CONSTRAINT uq_habit_log_date UNIQUE (habit_id, completed_date)
);

CREATE INDEX IF NOT EXISTS idx_habit_logs_habit_id ON public.habit_logs(habit_id);
CREATE INDEX IF NOT EXISTS idx_habit_logs_date ON public.habit_logs(completed_date);
CREATE INDEX IF NOT EXISTS idx_habit_logs_user_date ON public.habit_logs(user_id, completed_date);

-- 3. HABIT STREAK RECALCULATION TRIGGER (Timezone & Frequency aware)
CREATE OR REPLACE FUNCTION public.tr_calculate_habit_streak()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_habit_id UUID;
    v_user_id UUID;
    v_target_count INTEGER;
    v_frequency TEXT;
    v_tz TEXT;
    v_today DATE;
    v_total_completions INTEGER;
    v_streak INTEGER := 0;
    v_check_date DATE;
    v_has_completed BOOLEAN;
BEGIN
    IF (TG_OP = 'DELETE') THEN
        v_habit_id := OLD.habit_id;
    ELSE
        v_habit_id := NEW.habit_id;
    END IF;

    SELECT user_id, target_count, frequency
    INTO v_user_id, v_target_count, v_frequency
    FROM public.habits
    WHERE id = v_habit_id;

    IF NOT FOUND THEN
        RETURN NULL;
    END IF;

    SELECT COALESCE(timezone, 'Asia/Ho_Chi_Minh') INTO v_tz
    FROM public.profiles
    WHERE id = v_user_id;
    v_tz := COALESCE(v_tz, 'Asia/Ho_Chi_Minh');

    v_today := (NOW() AT TIME ZONE v_tz)::date;

    -- Count total completions where count >= target_count scoped by habit & owner
    SELECT COUNT(*) INTO v_total_completions
    FROM public.habit_logs
    WHERE habit_id = v_habit_id AND user_id = v_user_id AND count >= v_target_count;

    -- Start checking from user's local today
    v_check_date := v_today;

    SELECT EXISTS (
        SELECT 1 FROM public.habit_logs
        WHERE habit_id = v_habit_id AND user_id = v_user_id
          AND completed_date = v_check_date AND count >= v_target_count
    ) INTO v_has_completed;

    IF NOT v_has_completed THEN
        -- Step back to previous scheduled day (skipping weekends for weekdays habits)
        v_check_date := v_today - 1;
        IF v_frequency = 'weekdays' THEN
            WHILE EXTRACT(DOW FROM v_check_date) IN (0, 6) LOOP
                v_check_date := v_check_date - 1;
            END LOOP;
        END IF;

        SELECT EXISTS (
            SELECT 1 FROM public.habit_logs
            WHERE habit_id = v_habit_id AND user_id = v_user_id
              AND completed_date = v_check_date AND count >= v_target_count
        ) INTO v_has_completed;
    END IF;

    -- Walk backwards while consecutive scheduled days are completed
    IF v_has_completed THEN
        WHILE EXISTS (
            SELECT 1 FROM public.habit_logs
            WHERE habit_id = v_habit_id AND user_id = v_user_id
              AND completed_date = v_check_date AND count >= v_target_count
        ) LOOP
            v_streak := v_streak + 1;
            v_check_date := v_check_date - 1;
            IF v_frequency = 'weekdays' THEN
                WHILE EXTRACT(DOW FROM v_check_date) IN (0, 6) LOOP
                    v_check_date := v_check_date - 1;
                END LOOP;
            END IF;
        END LOOP;
    ELSE
        v_streak := 0;
    END IF;

    -- Update habit stats
    UPDATE public.habits
    SET 
        total_completions = v_total_completions,
        current_streak = v_streak,
        best_streak = GREATEST(best_streak, v_streak),
        updated_at = now()
    WHERE id = v_habit_id;

    IF (TG_OP = 'DELETE') THEN
        RETURN OLD;
    END IF;
    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS tr_update_habit_streak ON public.habit_logs;
CREATE TRIGGER tr_update_habit_streak
AFTER INSERT OR UPDATE OR DELETE ON public.habit_logs
FOR EACH ROW
EXECUTE FUNCTION public.tr_calculate_habit_streak();

-- 4. PERSONAL & PARTNER CRM CONTACTS
CREATE TABLE IF NOT EXISTS public.crm_contacts (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
    project_id UUID NULL REFERENCES public.projects(id) ON DELETE SET NULL,
    full_name TEXT NOT NULL,
    relationship TEXT NOT NULL CHECK (relationship IN ('client', 'partner', 'colleague', 'mentor', 'friend', 'family')),
    company TEXT NULL,
    role_title TEXT NULL,
    email TEXT NULL,
    phone TEXT NULL,
    telegram_handle TEXT NULL,
    birthday DATE NULL,
    contact_frequency_days INTEGER NOT NULL DEFAULT 30,
    last_contacted_at TIMESTAMPTZ NULL,
    tags TEXT[] NOT NULL DEFAULT '{}',
    notes_and_preferences TEXT NULL,
    is_favorite BOOLEAN NOT NULL DEFAULT false,
    created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now())
);

CREATE INDEX IF NOT EXISTS idx_crm_contacts_user_id ON public.crm_contacts(user_id);
CREATE INDEX IF NOT EXISTS idx_crm_contacts_relationship ON public.crm_contacts(relationship);
CREATE INDEX IF NOT EXISTS idx_crm_contacts_last_contacted ON public.crm_contacts(last_contacted_at);

-- 5. CRM INTERACTION LOGS
CREATE TABLE IF NOT EXISTS public.crm_interactions (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    contact_id UUID NOT NULL REFERENCES public.crm_contacts(id) ON DELETE CASCADE,
    user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
    interaction_type TEXT NOT NULL CHECK (interaction_type IN ('call', 'meeting', 'message', 'coffee_meal', 'email', 'gift')),
    summary TEXT NOT NULL,
    interaction_date TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),
    follow_up_date DATE NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now())
);

CREATE INDEX IF NOT EXISTS idx_crm_interactions_contact ON public.crm_interactions(contact_id);
CREATE INDEX IF NOT EXISTS idx_crm_interactions_user ON public.crm_interactions(user_id);
CREATE INDEX IF NOT EXISTS idx_crm_interactions_date ON public.crm_interactions(interaction_date);

-- 6. TRIGGER TO SYNC LAST CONTACTED AT ON CRM CONTACTS (Never regress on backdated logs)
CREATE OR REPLACE FUNCTION public.tr_sync_crm_last_contacted()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
    UPDATE public.crm_contacts
    SET 
        last_contacted_at = CASE
            WHEN last_contacted_at IS NULL THEN NEW.interaction_date
            ELSE GREATEST(last_contacted_at, NEW.interaction_date)
        END,
        updated_at = now()
    WHERE id = NEW.contact_id AND user_id = NEW.user_id;

    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS tr_crm_sync_last_interaction ON public.crm_interactions;
CREATE TRIGGER tr_crm_sync_last_interaction
AFTER INSERT ON public.crm_interactions
FOR EACH ROW
EXECUTE FUNCTION public.tr_sync_crm_last_contacted();

-- 7. AES-256-GCM ENCRYPTED VAULT ITEMS
CREATE TABLE IF NOT EXISTS public.vault_items (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
    project_id UUID NULL REFERENCES public.projects(id) ON DELETE SET NULL,
    title TEXT NOT NULL,
    category TEXT NOT NULL CHECK (category IN ('login', 'bank_card', 'identity_doc', 'crypto_seed', 'api_ssh_key', 'secure_note', 'contract_pdf')),
    username_or_identifier TEXT NULL,
    website_url TEXT NULL,
    encrypted_payload TEXT NOT NULL, -- AES-256-GCM ciphertext storing JSON
    masked_preview TEXT NOT NULL,   -- e.g. '••••••••9482'
    drive_file_id TEXT NULL,
    file_url TEXT NULL,
    file_name TEXT NULL,
    is_favorite BOOLEAN NOT NULL DEFAULT false,
    last_accessed_at TIMESTAMPTZ NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now())
);

CREATE INDEX IF NOT EXISTS idx_vault_items_user_id ON public.vault_items(user_id);
CREATE INDEX IF NOT EXISTS idx_vault_items_category ON public.vault_items(category);

-- =============================================================================
-- ROW LEVEL SECURITY (RLS) POLICIES
-- =============================================================================

ALTER TABLE public.habits ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.habit_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.crm_contacts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.crm_interactions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.vault_items ENABLE ROW LEVEL SECURITY;

-- Habits: user owns
CREATE POLICY "Users can manage own habits" ON public.habits
    FOR ALL USING (auth.uid() = user_id)
    WITH CHECK (auth.uid() = user_id);

-- Habit Logs: user owns log AND owns parent habit
CREATE POLICY "Users can manage own habit logs" ON public.habit_logs
    FOR ALL
    USING (
        auth.uid() = user_id
        AND EXISTS (
            SELECT 1 FROM public.habits h
            WHERE h.id = habit_logs.habit_id AND h.user_id = auth.uid()
        )
    )
    WITH CHECK (
        auth.uid() = user_id
        AND EXISTS (
            SELECT 1 FROM public.habits h
            WHERE h.id = habit_logs.habit_id AND h.user_id = auth.uid()
        )
    );

-- CRM Contacts: user owns
CREATE POLICY "Users can manage own CRM contacts" ON public.crm_contacts
    FOR ALL USING (auth.uid() = user_id)
    WITH CHECK (auth.uid() = user_id);

-- CRM Interactions: user owns interaction AND owns parent contact
CREATE POLICY "Users can manage own CRM interactions" ON public.crm_interactions
    FOR ALL
    USING (
        auth.uid() = user_id
        AND EXISTS (
            SELECT 1 FROM public.crm_contacts c
            WHERE c.id = crm_interactions.contact_id AND c.user_id = auth.uid()
        )
    )
    WITH CHECK (
        auth.uid() = user_id
        AND EXISTS (
            SELECT 1 FROM public.crm_contacts c
            WHERE c.id = crm_interactions.contact_id AND c.user_id = auth.uid()
        )
    );

-- Vault Items: user owns
CREATE POLICY "Users can manage own vault items" ON public.vault_items
    FOR ALL USING (auth.uid() = user_id)
    WITH CHECK (auth.uid() = user_id);



-- =============================================================================
-- === 0007_second_brain_notes_and_pgvector_rag.sql ===
-- =============================================================================
-- =============================================================================
-- MODULE 07: SECOND BRAIN NOTES, AI WEB CLIPPER & PGVECTOR RAG CHAT
-- (Notebooks, Notes, Note Attachments, Vector Embeddings & Similarity RPC)
-- =============================================================================

-- Ensure vector extension exists
CREATE EXTENSION IF NOT EXISTS "vector";

-- 1. NOTEBOOKS TABLE (Folders / Workspaces)
CREATE TABLE IF NOT EXISTS public.notebooks (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    icon TEXT NOT NULL DEFAULT '📚',
    color TEXT NOT NULL DEFAULT '#6366f1',
    is_default BOOLEAN NOT NULL DEFAULT false,
    created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now())
);

CREATE INDEX IF NOT EXISTS idx_notebooks_user_id ON public.notebooks(user_id);

-- 2. NOTES TABLE (Second Brain Knowledge Base, Journals, Web Clips)
CREATE TABLE IF NOT EXISTS public.notes (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
    notebook_id UUID NULL REFERENCES public.notebooks(id) ON DELETE SET NULL,
    project_id UUID NULL REFERENCES public.projects(id) ON DELETE SET NULL,
    linked_card_id UUID NULL REFERENCES public.cards(id) ON DELETE SET NULL,
    linked_contact_id UUID NULL REFERENCES public.crm_contacts(id) ON DELETE SET NULL,
    title TEXT NOT NULL,
    content TEXT NOT NULL DEFAULT '',
    excerpt TEXT NULL,
    note_type TEXT NOT NULL DEFAULT 'note' CHECK (note_type IN ('note', 'daily_journal', 'web_clip', 'meeting_note')),
    journal_date DATE NULL,
    source_url TEXT NULL,
    tags TEXT[] NOT NULL DEFAULT '{}',
    is_pinned BOOLEAN NOT NULL DEFAULT false,
    is_archived BOOLEAN NOT NULL DEFAULT false,
    word_count INTEGER NOT NULL DEFAULT 0,
    embedding vector(1536) NULL,
    attached_drive_file_ids TEXT[] NOT NULL DEFAULT '{}',
    created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now())
);

CREATE INDEX IF NOT EXISTS idx_notes_user_id ON public.notes(user_id);
CREATE INDEX IF NOT EXISTS idx_notes_notebook_id ON public.notes(notebook_id);
CREATE INDEX IF NOT EXISTS idx_notes_project_id ON public.notes(project_id);
CREATE INDEX IF NOT EXISTS idx_notes_linked_card ON public.notes(linked_card_id);
CREATE INDEX IF NOT EXISTS idx_notes_linked_contact ON public.notes(linked_contact_id);
CREATE INDEX IF NOT EXISTS idx_notes_note_type ON public.notes(note_type);
CREATE INDEX IF NOT EXISTS idx_notes_journal_date ON public.notes(journal_date);
CREATE INDEX IF NOT EXISTS idx_notes_is_pinned ON public.notes(is_pinned);
CREATE INDEX IF NOT EXISTS idx_notes_tags ON public.notes USING GIN(tags);

-- Vector Cosine Index for fast RAG search (using HNSW for high performance)
CREATE INDEX IF NOT EXISTS idx_notes_embedding_hnsw 
    ON public.notes 
    USING hnsw (embedding vector_cosine_ops)
    WITH (m = 16, ef_construction = 64);

-- 3. NOTE ATTACHMENTS TABLE (Google Drive & Stored Files)
CREATE TABLE IF NOT EXISTS public.note_attachments (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    note_id UUID NOT NULL REFERENCES public.notes(id) ON DELETE CASCADE,
    user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
    file_name TEXT NOT NULL,
    file_type TEXT NOT NULL,
    file_size INTEGER NOT NULL DEFAULT 0,
    drive_file_id TEXT NULL,
    file_url TEXT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now())
);

CREATE INDEX IF NOT EXISTS idx_note_attachments_note ON public.note_attachments(note_id);
CREATE INDEX IF NOT EXISTS idx_note_attachments_user ON public.note_attachments(user_id);
CREATE INDEX IF NOT EXISTS idx_note_attachments_drive ON public.note_attachments(drive_file_id);

-- 4. PGVECTOR COSINE SIMILARITY RPC FOR RAG SEARCH (Strictly scoped to auth.uid())
CREATE OR REPLACE FUNCTION public.match_second_brain_notes(
    query_embedding vector(1536),
    match_threshold float DEFAULT 0.60,
    match_count int DEFAULT 8,
    p_user_id uuid DEFAULT NULL
)
RETURNS TABLE (
    id uuid,
    notebook_id uuid,
    project_id uuid,
    linked_card_id uuid,
    linked_contact_id uuid,
    title text,
    content text,
    excerpt text,
    note_type text,
    source_url text,
    tags text[],
    similarity float
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_caller_id uuid := auth.uid();
BEGIN
    -- Never allow cross-tenant reads: ignore caller-supplied p_user_id for authenticated clients
    IF v_caller_id IS NULL THEN
        RETURN;
    END IF;

    RETURN QUERY
    SELECT
        n.id,
        n.notebook_id,
        n.project_id,
        n.linked_card_id,
        n.linked_contact_id,
        n.title,
        n.content,
        n.excerpt,
        n.note_type,
        n.source_url,
        n.tags,
        (1 - (n.embedding <=> query_embedding))::float AS similarity
    FROM public.notes n
    WHERE 
        n.user_id = v_caller_id
        AND n.is_archived = false
        AND n.embedding IS NOT NULL
        AND (1 - (n.embedding <=> query_embedding)) >= match_threshold
    ORDER BY n.embedding <=> query_embedding ASC
    LIMIT LEAST(GREATEST(match_count, 1), 50);
END;
$$;

REVOKE ALL ON FUNCTION public.match_second_brain_notes(vector(1536), float, int, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.match_second_brain_notes(vector(1536), float, int, uuid) TO authenticated;

-- Keyword Search Fallback RPC (Strictly scoped to auth.uid())
CREATE OR REPLACE FUNCTION public.search_second_brain_notes(
    query_text text,
    match_count int DEFAULT 10,
    p_user_id uuid DEFAULT NULL
)
RETURNS TABLE (
    id uuid,
    notebook_id uuid,
    project_id uuid,
    title text,
    content text,
    excerpt text,
    note_type text,
    source_url text,
    tags text[],
    created_at timestamptz
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_caller_id uuid := auth.uid();
BEGIN
    IF v_caller_id IS NULL THEN
        RETURN;
    END IF;

    RETURN QUERY
    SELECT
        n.id,
        n.notebook_id,
        n.project_id,
        n.title,
        n.content,
        n.excerpt,
        n.note_type,
        n.source_url,
        n.tags,
        n.created_at
    FROM public.notes n
    WHERE 
        n.user_id = v_caller_id
        AND n.is_archived = false
        AND (
            n.title ILIKE '%' || query_text || '%'
            OR n.content ILIKE '%' || query_text || '%'
            OR query_text = ANY(n.tags)
        )
    ORDER BY n.is_pinned DESC, n.updated_at DESC
    LIMIT LEAST(GREATEST(match_count, 1), 50);
END;
$$;

REVOKE ALL ON FUNCTION public.search_second_brain_notes(text, int, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.search_second_brain_notes(text, int, uuid) TO authenticated;

-- 5. ROW LEVEL SECURITY (RLS) POLICIES
ALTER TABLE public.notebooks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.notes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.note_attachments ENABLE ROW LEVEL SECURITY;

-- Notebooks RLS
CREATE POLICY "Users can manage own notebooks" ON public.notebooks
    FOR ALL USING (auth.uid() = user_id)
    WITH CHECK (auth.uid() = user_id);

-- Notes RLS
CREATE POLICY "Users can manage own notes" ON public.notes
    FOR ALL USING (auth.uid() = user_id)
    WITH CHECK (auth.uid() = user_id);

-- Note Attachments RLS (verify user owns both attachment and parent note)
CREATE POLICY "Users can manage own note attachments" ON public.note_attachments
    FOR ALL
    USING (
        auth.uid() = user_id
        AND EXISTS (
            SELECT 1 FROM public.notes n
            WHERE n.id = note_attachments.note_id AND n.user_id = auth.uid()
        )
    )
    WITH CHECK (
        auth.uid() = user_id
        AND EXISTS (
            SELECT 1 FROM public.notes n
            WHERE n.id = note_attachments.note_id AND n.user_id = auth.uid()
        )
    );



-- =============================================================================
-- === 0008_integrations_drive_briefings_and_automations.sql ===
-- =============================================================================
-- =============================================================================
-- MODULE 08: GOOGLE WORKSPACE BRIDGE, MULTI-INTENT VOICE & AI BRIEFINGS
-- (user_drive_folders, ai_briefings, notification_logs & RLS)
-- =============================================================================

-- 1. USER DRIVE FOLDERS TABLE
-- Tracks the automated hierarchical Google Drive folder structure per user and project
CREATE TABLE IF NOT EXISTS public.user_drive_folders (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
    project_id UUID NULL REFERENCES public.projects(id) ON DELETE SET NULL,
    folder_category TEXT NOT NULL CHECK (
        folder_category IN (
            'root', 
            'projects_root', 
            'project_folder', 
            'finance_receipts', 
            'second_brain_notes', 
            'encrypted_vault'
        )
    ),
    google_drive_folder_id TEXT NOT NULL,
    folder_name TEXT NOT NULL,
    parent_drive_folder_id TEXT NULL,
    web_view_link TEXT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),
    CONSTRAINT uq_user_drive_folders_user_cat_proj UNIQUE NULLS NOT DISTINCT (user_id, folder_category, project_id)
);

CREATE INDEX IF NOT EXISTS idx_user_drive_folders_user ON public.user_drive_folders(user_id);
CREATE INDEX IF NOT EXISTS idx_user_drive_folders_project ON public.user_drive_folders(project_id);
CREATE INDEX IF NOT EXISTS idx_user_drive_folders_cat ON public.user_drive_folders(folder_category);
CREATE INDEX IF NOT EXISTS idx_user_drive_folders_drive_id ON public.user_drive_folders(google_drive_folder_id);

-- 2. AI BRIEFINGS TABLE
-- Stores generated Daily Morning Briefings and Weekly Reviews
CREATE TABLE IF NOT EXISTS public.ai_briefings (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
    briefing_type TEXT NOT NULL CHECK (briefing_type IN ('morning_briefing', 'weekly_review')),
    title TEXT NOT NULL,
    summary_markdown TEXT NOT NULL,
    top_priorities JSONB NOT NULL DEFAULT '[]'::jsonb,
    metrics_snapshot JSONB NOT NULL DEFAULT '{}'::jsonb,
    audio_summary_url TEXT NULL,
    sent_channels TEXT[] NOT NULL DEFAULT '{}',
    is_read BOOLEAN NOT NULL DEFAULT false,
    created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now())
);

CREATE INDEX IF NOT EXISTS idx_ai_briefings_user ON public.ai_briefings(user_id);
CREATE INDEX IF NOT EXISTS idx_ai_briefings_type ON public.ai_briefings(briefing_type);
CREATE INDEX IF NOT EXISTS idx_ai_briefings_created_at ON public.ai_briefings(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_ai_briefings_unread ON public.ai_briefings(user_id, is_read) WHERE is_read = false;

-- 3. NOTIFICATION LOGS TABLE
-- Tracks all outbound notifications across In-App, Telegram, Push, and Email
CREATE TABLE IF NOT EXISTS public.notification_logs (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
    channel TEXT NOT NULL CHECK (channel IN ('in_app', 'telegram', 'push', 'email')),
    title TEXT NOT NULL,
    body TEXT NOT NULL,
    data JSONB NULL DEFAULT '{}'::jsonb,
    status TEXT NOT NULL DEFAULT 'sent' CHECK (status IN ('pending', 'sent', 'failed')),
    error_message TEXT NULL,
    delivered_at TIMESTAMPTZ NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now())
);

CREATE INDEX IF NOT EXISTS idx_notification_logs_user ON public.notification_logs(user_id);
CREATE INDEX IF NOT EXISTS idx_notification_logs_channel ON public.notification_logs(channel);
CREATE INDEX IF NOT EXISTS idx_notification_logs_status ON public.notification_logs(status);
CREATE INDEX IF NOT EXISTS idx_notification_logs_created ON public.notification_logs(created_at DESC);

-- =============================================================================
-- ROW LEVEL SECURITY (RLS) POLICIES
-- =============================================================================

ALTER TABLE public.user_drive_folders ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ai_briefings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.notification_logs ENABLE ROW LEVEL SECURITY;

-- user_drive_folders RLS
CREATE POLICY "Users can manage their own drive folders"
    ON public.user_drive_folders
    FOR ALL
    USING (auth.uid() = user_id)
    WITH CHECK (auth.uid() = user_id);

-- ai_briefings RLS
CREATE POLICY "Users can manage their own briefings"
    ON public.ai_briefings
    FOR ALL
    USING (auth.uid() = user_id)
    WITH CHECK (auth.uid() = user_id);

-- notification_logs RLS
CREATE POLICY "Users can manage their own notification logs"
    ON public.notification_logs
    FOR ALL
    USING (auth.uid() = user_id)
    WITH CHECK (auth.uid() = user_id);



-- =============================================================================
-- === 0009_savings_goals_and_enhancements.sql ===
-- =============================================================================
-- =============================================================================
-- 0009_savings_goals_and_enhancements.sql
-- Personal & Workspace OS v2.0: Finance Savings Goals & RLS
-- =============================================================================

CREATE TABLE IF NOT EXISTS public.savings_goals (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    target_amount NUMERIC(18, 2) NOT NULL CHECK (target_amount > 0),
    current_amount NUMERIC(18, 2) NOT NULL DEFAULT 0 CHECK (current_amount >= 0),
    currency public.currency_code NOT NULL DEFAULT 'VND',
    target_date DATE NULL,
    color TEXT NOT NULL DEFAULT '#10b981',
    icon TEXT NOT NULL DEFAULT 'piggy-bank',
    note TEXT NULL,
    is_completed BOOLEAN NOT NULL DEFAULT false,
    created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now())
);

CREATE INDEX IF NOT EXISTS idx_savings_goals_user_id ON public.savings_goals(user_id);

DROP TRIGGER IF EXISTS trigger_savings_goals_updated_at ON public.savings_goals;
CREATE TRIGGER trigger_savings_goals_updated_at
    BEFORE UPDATE ON public.savings_goals
    FOR EACH ROW EXECUTE FUNCTION update_timestamp_column();

ALTER TABLE public.savings_goals ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Users can manage own savings goals"
    ON public.savings_goals
    FOR ALL
    USING (auth.uid() = user_id)
    WITH CHECK (auth.uid() = user_id);


-- =============================================================================
-- === 0010_security_hardening_multitenant.sql ===
-- =============================================================================
-- =============================================================================
-- 0010_security_hardening_multitenant.sql
-- Multi-Tenant Security Hardening:
--   C1: Isolate PIN hash, WebAuthn credentials, Telegram Chat ID & Push keys from profiles
--   C2: Block client-side bypass of 2-layer lock settings on profiles
--   C3: Prevent cross-tenant wallet balance tampering in transactions RLS & trigger
--   H2: Enforce editor RBAC + upper bound on focus_sessions -> cards stopwatch trigger
--   H7: Prevent project owner_id hijack, event user_id hijack & cross-project inserts
--   M2: Enforce unique telegram_chat_id binding
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. ISOLATED SERVER-ONLY SECURITY SETTINGS TABLE (Fixes C1, C2, H5, M2)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.user_security_settings (
    user_id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
    security_pin_hash TEXT NULL,
    pin_failed_attempts INTEGER NOT NULL DEFAULT 0,
    pin_locked_until TIMESTAMP WITH TIME ZONE NULL,
    biometric_enabled BOOLEAN NOT NULL DEFAULT FALSE,
    webauthn_credential_id TEXT NULL,
    webauthn_public_key TEXT NULL,
    webauthn_counter BIGINT NOT NULL DEFAULT 0,
    webauthn_transports TEXT[] NULL,
    webauthn_challenge TEXT NULL,
    webauthn_challenge_expires_at TIMESTAMP WITH TIME ZONE NULL,
    lock_finance_module BOOLEAN NOT NULL DEFAULT TRUE,
    lock_vault_module BOOLEAN NOT NULL DEFAULT TRUE,
    auto_lock_timeout_minutes INTEGER NOT NULL DEFAULT 15 CHECK (auto_lock_timeout_minutes BETWEEN 1 AND 120),
    telegram_chat_id TEXT NULL,
    telegram_link_token TEXT NULL,
    telegram_link_expires_at TIMESTAMP WITH TIME ZONE NULL,
    push_subscription JSONB NULL,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT TIMEZONE('utc'::text, NOW()) NOT NULL,
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT TIMEZONE('utc'::text, NOW()) NOT NULL
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_user_security_settings_telegram_chat_id
    ON public.user_security_settings(telegram_chat_id)
    WHERE telegram_chat_id IS NOT NULL;

ALTER TABLE public.user_security_settings ENABLE ROW LEVEL SECURITY;

-- Strict isolation: no policies for anon/authenticated; revoke all direct PostgREST access.
-- Only Next.js Server Actions using service_role after auth.getUser() may read/write this table.
REVOKE ALL ON TABLE public.user_security_settings FROM anon, authenticated;

DROP TRIGGER IF EXISTS trigger_user_security_settings_updated_at ON public.user_security_settings;
CREATE TRIGGER trigger_user_security_settings_updated_at
    BEFORE UPDATE ON public.user_security_settings
    FOR EACH ROW EXECUTE FUNCTION update_timestamp_column();

-- Backfill existing profile security fields into user_security_settings (idempotent)
INSERT INTO public.user_security_settings (
    user_id,
    security_pin_hash,
    biometric_enabled,
    webauthn_credential_id,
    webauthn_public_key,
    lock_finance_module,
    lock_vault_module,
    auto_lock_timeout_minutes,
    telegram_chat_id,
    push_subscription
)
SELECT
    id,
    security_pin_hash,
    COALESCE(biometric_enabled, FALSE),
    webauthn_credential_id,
    webauthn_public_key,
    COALESCE(lock_finance_module, TRUE),
    COALESCE(lock_vault_module, TRUE),
    GREATEST(1, LEAST(120, COALESCE(auto_lock_timeout_minutes, 15))),
    telegram_chat_id,
    push_subscription
FROM public.profiles
ON CONFLICT (user_id) DO UPDATE SET
    security_pin_hash = COALESCE(public.user_security_settings.security_pin_hash, EXCLUDED.security_pin_hash),
    webauthn_credential_id = COALESCE(public.user_security_settings.webauthn_credential_id, EXCLUDED.webauthn_credential_id),
    webauthn_public_key = COALESCE(public.user_security_settings.webauthn_public_key, EXCLUDED.webauthn_public_key),
    telegram_chat_id = COALESCE(public.user_security_settings.telegram_chat_id, EXCLUDED.telegram_chat_id),
    push_subscription = COALESCE(public.user_security_settings.push_subscription, EXCLUDED.push_subscription);

-- Scrub sensitive secrets from public.profiles so teammates can never read them via RLS
UPDATE public.profiles
SET
    security_pin_hash = NULL,
    webauthn_credential_id = NULL,
    webauthn_public_key = NULL,
    telegram_chat_id = NULL,
    push_subscription = NULL
WHERE
    security_pin_hash IS NOT NULL
    OR webauthn_credential_id IS NOT NULL
    OR webauthn_public_key IS NOT NULL
    OR telegram_chat_id IS NOT NULL
    OR push_subscription IS NOT NULL;

-- Automatically seed user_security_settings whenever a new profile is created
CREATE OR REPLACE FUNCTION public.sync_new_profile_security_settings()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
    INSERT INTO public.user_security_settings (
        user_id,
        lock_finance_module,
        lock_vault_module,
        auto_lock_timeout_minutes
    ) VALUES (
        NEW.id,
        COALESCE(NEW.lock_finance_module, TRUE),
        COALESCE(NEW.lock_vault_module, TRUE),
        GREATEST(1, LEAST(120, COALESCE(NEW.auto_lock_timeout_minutes, 15)))
    )
    ON CONFLICT (user_id) DO NOTHING;

    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trigger_sync_new_profile_security_settings ON public.profiles;
CREATE TRIGGER trigger_sync_new_profile_security_settings
    AFTER INSERT ON public.profiles
    FOR EACH ROW EXECUTE FUNCTION public.sync_new_profile_security_settings();

-- Block client-side (authenticated/anon) updates to legacy security columns on public.profiles
CREATE OR REPLACE FUNCTION public.protect_profile_security_columns()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
    IF current_user IN ('authenticated', 'anon') THEN
        IF (NEW.security_pin_hash IS DISTINCT FROM OLD.security_pin_hash)
           OR (NEW.biometric_enabled IS DISTINCT FROM OLD.biometric_enabled)
           OR (NEW.webauthn_credential_id IS DISTINCT FROM OLD.webauthn_credential_id)
           OR (NEW.webauthn_public_key IS DISTINCT FROM OLD.webauthn_public_key)
           OR (NEW.lock_finance_module IS DISTINCT FROM OLD.lock_finance_module)
           OR (NEW.lock_vault_module IS DISTINCT FROM OLD.lock_vault_module)
           OR (NEW.auto_lock_timeout_minutes IS DISTINCT FROM OLD.auto_lock_timeout_minutes)
           OR (NEW.telegram_chat_id IS DISTINCT FROM OLD.telegram_chat_id)
           OR (NEW.push_subscription IS DISTINCT FROM OLD.push_subscription) THEN
            RAISE EXCEPTION 'Security settings columns on profiles cannot be modified directly by client sessions';
        END IF;
    END IF;
    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trigger_protect_profile_security_columns ON public.profiles;
CREATE TRIGGER trigger_protect_profile_security_columns
    BEFORE UPDATE ON public.profiles
    FOR EACH ROW EXECUTE FUNCTION public.protect_profile_security_columns();

-- Safe public profile projection for teammate lookups (security_invoker preserves profiles RLS)
CREATE OR REPLACE VIEW public.public_profiles
WITH (security_invoker = true) AS
SELECT id, full_name, avatar_url
FROM public.profiles;

GRANT SELECT ON public.public_profiles TO authenticated;

-- -----------------------------------------------------------------------------
-- 2. PREVENT CROSS-TENANT WALLET BALANCE TAMPERING (Fixes C3)
-- -----------------------------------------------------------------------------
DROP POLICY IF EXISTS "Users can manage own transactions" ON public.transactions;
DROP POLICY IF EXISTS "Users can view own transactions" ON public.transactions;
DROP POLICY IF EXISTS "Users can insert own transactions" ON public.transactions;
DROP POLICY IF EXISTS "Users can update own transactions" ON public.transactions;
DROP POLICY IF EXISTS "Users can delete own transactions" ON public.transactions;

CREATE POLICY "Users can view own transactions" ON public.transactions
    FOR SELECT USING (auth.uid() = user_id);

CREATE POLICY "Users can insert own transactions" ON public.transactions
    FOR INSERT WITH CHECK (
        auth.uid() = user_id
        AND EXISTS (
            SELECT 1 FROM public.wallets w
            WHERE w.id = transactions.wallet_id AND w.user_id = auth.uid()
        )
        AND (
            transactions.to_wallet_id IS NULL
            OR EXISTS (
                SELECT 1 FROM public.wallets w2
                WHERE w2.id = transactions.to_wallet_id AND w2.user_id = auth.uid()
            )
        )
    );

CREATE POLICY "Users can update own transactions" ON public.transactions
    FOR UPDATE
    USING (auth.uid() = user_id)
    WITH CHECK (
        auth.uid() = user_id
        AND EXISTS (
            SELECT 1 FROM public.wallets w
            WHERE w.id = transactions.wallet_id AND w.user_id = auth.uid()
        )
        AND (
            transactions.to_wallet_id IS NULL
            OR EXISTS (
                SELECT 1 FROM public.wallets w2
                WHERE w2.id = transactions.to_wallet_id AND w2.user_id = auth.uid()
            )
        )
    );

CREATE POLICY "Users can delete own transactions" ON public.transactions
    FOR DELETE USING (auth.uid() = user_id);

-- Harden SECURITY DEFINER wallet balance trigger to enforce user_id ownership on every UPDATE
CREATE OR REPLACE FUNCTION public.tr_sync_wallet_balance_on_transaction()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_old_src NUMERIC(18, 2);
    v_old_dst NUMERIC(18, 2);
    v_new_src NUMERIC(18, 2);
    v_new_dst NUMERIC(18, 2);
BEGIN
    IF (TG_OP = 'INSERT') THEN
        v_new_src := COALESCE(NEW.wallet_amount, NEW.amount);
        v_new_dst := COALESCE(NEW.to_wallet_amount, NEW.amount);

        IF NEW.type = 'income' THEN
            UPDATE public.wallets
            SET balance = balance + v_new_src, updated_at = now()
            WHERE id = NEW.wallet_id AND user_id = NEW.user_id;
            IF NOT FOUND THEN
                RAISE EXCEPTION 'Unauthorized wallet reference on transaction insert';
            END IF;
        ELSIF NEW.type = 'expense' THEN
            UPDATE public.wallets
            SET balance = balance - v_new_src, updated_at = now()
            WHERE id = NEW.wallet_id AND user_id = NEW.user_id;
            IF NOT FOUND THEN
                RAISE EXCEPTION 'Unauthorized wallet reference on transaction insert';
            END IF;
        ELSIF NEW.type = 'transfer' THEN
            UPDATE public.wallets
            SET balance = balance - v_new_src, updated_at = now()
            WHERE id = NEW.wallet_id AND user_id = NEW.user_id;
            IF NOT FOUND THEN
                RAISE EXCEPTION 'Unauthorized source wallet reference on transfer insert';
            END IF;

            IF NEW.to_wallet_id IS NOT NULL THEN
                UPDATE public.wallets
                SET balance = balance + v_new_dst, updated_at = now()
                WHERE id = NEW.to_wallet_id AND user_id = NEW.user_id;
                IF NOT FOUND THEN
                    RAISE EXCEPTION 'Unauthorized destination wallet reference on transfer insert';
                END IF;
            END IF;
        END IF;
        RETURN NEW;

    ELSIF (TG_OP = 'DELETE') THEN
        v_old_src := COALESCE(OLD.wallet_amount, OLD.amount);
        v_old_dst := COALESCE(OLD.to_wallet_amount, OLD.amount);

        IF OLD.type = 'income' THEN
            UPDATE public.wallets
            SET balance = balance - v_old_src, updated_at = now()
            WHERE id = OLD.wallet_id AND user_id = OLD.user_id;
        ELSIF OLD.type = 'expense' THEN
            UPDATE public.wallets
            SET balance = balance + v_old_src, updated_at = now()
            WHERE id = OLD.wallet_id AND user_id = OLD.user_id;
        ELSIF OLD.type = 'transfer' THEN
            UPDATE public.wallets
            SET balance = balance + v_old_src, updated_at = now()
            WHERE id = OLD.wallet_id AND user_id = OLD.user_id;

            IF OLD.to_wallet_id IS NOT NULL THEN
                UPDATE public.wallets
                SET balance = balance - v_old_dst, updated_at = now()
                WHERE id = OLD.to_wallet_id AND user_id = OLD.user_id;
            END IF;
        END IF;
        RETURN OLD;

    ELSIF (TG_OP = 'UPDATE') THEN
        v_old_src := COALESCE(OLD.wallet_amount, OLD.amount);
        v_old_dst := COALESCE(OLD.to_wallet_amount, OLD.amount);
        v_new_src := COALESCE(NEW.wallet_amount, NEW.amount);
        v_new_dst := COALESCE(NEW.to_wallet_amount, NEW.amount);

        -- Revert OLD effect
        IF OLD.type = 'income' THEN
            UPDATE public.wallets
            SET balance = balance - v_old_src, updated_at = now()
            WHERE id = OLD.wallet_id AND user_id = OLD.user_id;
        ELSIF OLD.type = 'expense' THEN
            UPDATE public.wallets
            SET balance = balance + v_old_src, updated_at = now()
            WHERE id = OLD.wallet_id AND user_id = OLD.user_id;
        ELSIF OLD.type = 'transfer' THEN
            UPDATE public.wallets
            SET balance = balance + v_old_src, updated_at = now()
            WHERE id = OLD.wallet_id AND user_id = OLD.user_id;

            IF OLD.to_wallet_id IS NOT NULL THEN
                UPDATE public.wallets
                SET balance = balance - v_old_dst, updated_at = now()
                WHERE id = OLD.to_wallet_id AND user_id = OLD.user_id;
            END IF;
        END IF;

        -- Apply NEW effect
        IF NEW.type = 'income' THEN
            UPDATE public.wallets
            SET balance = balance + v_new_src, updated_at = now()
            WHERE id = NEW.wallet_id AND user_id = NEW.user_id;
            IF NOT FOUND THEN
                RAISE EXCEPTION 'Unauthorized wallet reference on transaction update';
            END IF;
        ELSIF NEW.type = 'expense' THEN
            UPDATE public.wallets
            SET balance = balance - v_new_src, updated_at = now()
            WHERE id = NEW.wallet_id AND user_id = NEW.user_id;
            IF NOT FOUND THEN
                RAISE EXCEPTION 'Unauthorized wallet reference on transaction update';
            END IF;
        ELSIF NEW.type = 'transfer' THEN
            UPDATE public.wallets
            SET balance = balance - v_new_src, updated_at = now()
            WHERE id = NEW.wallet_id AND user_id = NEW.user_id;
            IF NOT FOUND THEN
                RAISE EXCEPTION 'Unauthorized source wallet reference on transfer update';
            END IF;

            IF NEW.to_wallet_id IS NOT NULL THEN
                UPDATE public.wallets
                SET balance = balance + v_new_dst, updated_at = now()
                WHERE id = NEW.to_wallet_id AND user_id = NEW.user_id;
                IF NOT FOUND THEN
                    RAISE EXCEPTION 'Unauthorized destination wallet reference on transfer update';
                END IF;
            END IF;
        END IF;
        RETURN NEW;
    END IF;

    RETURN NULL;
END;
$$;

-- -----------------------------------------------------------------------------
-- 3. FIX FOCUS_SESSIONS -> CARDS STOPWATCH TAMPERING (Fixes H2)
-- -----------------------------------------------------------------------------
DO $$ BEGIN
    ALTER TABLE public.focus_sessions
        DROP CONSTRAINT IF EXISTS chk_focus_sessions_actual_seconds_bounds;
    ALTER TABLE public.focus_sessions
        ADD CONSTRAINT chk_focus_sessions_actual_seconds_bounds
        CHECK (actual_seconds >= 0 AND actual_seconds <= 86400);
EXCEPTION WHEN undefined_table THEN
    NULL;
END $$;

DROP POLICY IF EXISTS "Users can create their own focus sessions" ON public.focus_sessions;
CREATE POLICY "Users can create their own focus sessions" ON public.focus_sessions
    FOR INSERT WITH CHECK (
        auth.uid() = user_id
        AND (
            card_id IS NULL
            OR EXISTS (
                SELECT 1 FROM public.cards c
                WHERE c.id = focus_sessions.card_id
                  AND public.is_project_member(c.project_id, 'editor')
            )
        )
    );

DROP POLICY IF EXISTS "Users can update their own focus sessions" ON public.focus_sessions;
CREATE POLICY "Users can update their own focus sessions" ON public.focus_sessions
    FOR UPDATE
    USING (auth.uid() = user_id)
    WITH CHECK (
        auth.uid() = user_id
        AND (
            card_id IS NULL
            OR EXISTS (
                SELECT 1 FROM public.cards c
                WHERE c.id = focus_sessions.card_id
                  AND public.is_project_member(c.project_id, 'editor')
            )
        )
    );

CREATE OR REPLACE FUNCTION public.sync_focus_session_to_card_stopwatch()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    delta_seconds INT := 0;
    target_project_id UUID;
    caller_has_editor BOOLEAN := FALSE;
BEGIN
    IF NEW.mode NOT IN ('pomodoro', 'deep_work', 'stopwatch') THEN
        RETURN NEW;
    END IF;

    IF TG_OP = 'INSERT' THEN
        IF NEW.card_id IS NOT NULL AND NEW.actual_seconds > 0 THEN
            delta_seconds := LEAST(86400, NEW.actual_seconds);
        END IF;
    ELSIF TG_OP = 'UPDATE' THEN
        IF NEW.card_id IS NOT NULL THEN
            delta_seconds := COALESCE(NEW.actual_seconds, 0) - COALESCE(OLD.actual_seconds, 0);
        END IF;
    END IF;

    IF delta_seconds > 0 AND NEW.card_id IS NOT NULL THEN
        SELECT project_id INTO target_project_id
        FROM public.cards
        WHERE id = NEW.card_id;

        IF target_project_id IS NULL THEN
            RETURN NEW;
        END IF;

        SELECT EXISTS (
            SELECT 1 FROM public.project_members pm
            WHERE pm.project_id = target_project_id
              AND pm.user_id = NEW.user_id
              AND pm.role IN ('member', 'editor', 'admin', 'owner')
        ) INTO caller_has_editor;

        IF NOT caller_has_editor THEN
            RAISE EXCEPTION 'Unauthorized card stopwatch update from focus session';
        END IF;

        UPDATE public.cards
        SET
            stopwatch_total_seconds = GREATEST(0, COALESCE(stopwatch_total_seconds, 0) + delta_seconds),
            updated_at = TIMEZONE('utc'::text, NOW())
        WHERE id = NEW.card_id;
    END IF;

    RETURN NEW;
END;
$$;

-- -----------------------------------------------------------------------------
-- 4. FIX 4gaBOARDS & CALENDAR RLS PRIVILEGE ESCALATIONS (Fixes H7)
-- -----------------------------------------------------------------------------

-- 4a. Prevent non-owner admins from hijacking projects.owner_id
CREATE OR REPLACE FUNCTION public.protect_project_owner_id()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
    IF current_user IN ('authenticated', 'anon') THEN
        IF NEW.owner_id IS DISTINCT FROM OLD.owner_id AND auth.uid() IS DISTINCT FROM OLD.owner_id THEN
            RAISE EXCEPTION 'Only project owner can transfer project ownership';
        END IF;
    END IF;
    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trigger_protect_project_owner_id ON public.projects;
CREATE TRIGGER trigger_protect_project_owner_id
    BEFORE UPDATE ON public.projects
    FOR EACH ROW EXECUTE FUNCTION public.protect_project_owner_id();

-- 4b. Tighten cards INSERT/UPDATE/DELETE policies so creator_id & board/list/project match
DROP POLICY IF EXISTS "Editors can modify cards" ON public.cards;
DROP POLICY IF EXISTS "Editors can insert cards" ON public.cards;
DROP POLICY IF EXISTS "Editors can update cards" ON public.cards;
DROP POLICY IF EXISTS "Editors can delete cards" ON public.cards;

CREATE POLICY "Editors can insert cards" ON public.cards
    FOR INSERT WITH CHECK (
        auth.uid() = creator_id
        AND public.is_project_member(project_id, 'editor')
        AND EXISTS (
            SELECT 1 FROM public.lists l
            WHERE l.id = cards.list_id
              AND l.board_id = cards.board_id
              AND l.project_id = cards.project_id
        )
    );

CREATE POLICY "Editors can update cards" ON public.cards
    FOR UPDATE
    USING (public.is_project_member(project_id, 'editor'))
    WITH CHECK (
        public.is_project_member(project_id, 'editor')
        AND EXISTS (
            SELECT 1 FROM public.lists l
            WHERE l.id = cards.list_id
              AND l.board_id = cards.board_id
              AND l.project_id = cards.project_id
        )
    );

CREATE OR REPLACE FUNCTION public.protect_card_immutable_columns()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
    IF current_user IN ('authenticated', 'anon') THEN
        IF NEW.creator_id IS DISTINCT FROM OLD.creator_id THEN
            RAISE EXCEPTION 'Cannot reassign card creator_id';
        END IF;
    END IF;
    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trigger_protect_card_immutable_columns ON public.cards;
CREATE TRIGGER trigger_protect_card_immutable_columns
    BEFORE UPDATE ON public.cards
    FOR EACH ROW EXECUTE FUNCTION public.protect_card_immutable_columns();

CREATE POLICY "Editors can delete cards" ON public.cards
    FOR DELETE USING (public.is_project_member(project_id, 'editor'));

-- 4c. Tighten card_attachments so uploader_id must match auth.uid() on INSERT
DROP POLICY IF EXISTS "Editors can manage attachments" ON public.card_attachments;
DROP POLICY IF EXISTS "Editors can insert attachments" ON public.card_attachments;
DROP POLICY IF EXISTS "Editors can update attachments" ON public.card_attachments;
DROP POLICY IF EXISTS "Editors can delete attachments" ON public.card_attachments;

CREATE POLICY "Editors can insert attachments" ON public.card_attachments
    FOR INSERT WITH CHECK (
        auth.uid() = uploader_id
        AND EXISTS (
            SELECT 1 FROM public.cards c
            WHERE c.id = card_attachments.card_id
              AND public.is_project_member(c.project_id, 'editor')
        )
    );

CREATE POLICY "Editors can update attachments" ON public.card_attachments
    FOR UPDATE USING (
        EXISTS (
            SELECT 1 FROM public.cards c
            WHERE c.id = card_attachments.card_id
              AND public.is_project_member(c.project_id, 'editor')
        )
    );

CREATE POLICY "Editors can delete attachments" ON public.card_attachments
    FOR DELETE USING (
        EXISTS (
            SELECT 1 FROM public.cards c
            WHERE c.id = card_attachments.card_id
              AND public.is_project_member(c.project_id, 'editor')
        )
    );

-- 4d. Tighten calendar_events INSERT/UPDATE policies & block user_id mutation
DROP POLICY IF EXISTS "Users can create calendar events" ON public.calendar_events;
CREATE POLICY "Users can create calendar events" ON public.calendar_events
    FOR INSERT WITH CHECK (
        auth.uid() = user_id
        AND (
            project_id IS NULL
            OR public.is_project_member(project_id, 'editor')
        )
        AND (
            task_id IS NULL
            OR EXISTS (
                SELECT 1 FROM public.tasks t
                WHERE t.id = calendar_events.task_id
                  AND t.user_id = auth.uid()
            )
        )
        AND (
            card_id IS NULL
            OR EXISTS (
                SELECT 1 FROM public.cards c
                WHERE c.id = calendar_events.card_id
                  AND public.is_project_member(c.project_id, 'editor')
            )
        )
    );

DROP POLICY IF EXISTS "Users can update their personal events or project editors can update project events" ON public.calendar_events;
CREATE POLICY "Users can update their personal events or project editors can update project events" ON public.calendar_events
    FOR UPDATE
    USING (
        auth.uid() = user_id
        OR (project_id IS NOT NULL AND public.is_project_member(project_id, 'editor'))
    )
    WITH CHECK (
        (
            (project_id IS NULL AND auth.uid() = user_id)
            OR (project_id IS NOT NULL AND public.is_project_member(project_id, 'editor'))
        )
        AND (
            task_id IS NULL
            OR EXISTS (
                SELECT 1 FROM public.tasks t
                WHERE t.id = calendar_events.task_id
                  AND t.user_id = auth.uid()
            )
        )
        AND (
            card_id IS NULL
            OR EXISTS (
                SELECT 1 FROM public.cards c
                WHERE c.id = calendar_events.card_id
                  AND public.is_project_member(c.project_id, 'editor')
            )
        )
    );

CREATE OR REPLACE FUNCTION public.protect_calendar_event_owner()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
    IF current_user IN ('authenticated', 'anon') THEN
        IF NEW.user_id IS DISTINCT FROM OLD.user_id THEN
            RAISE EXCEPTION 'Cannot reassign calendar event owner';
        END IF;
        IF NEW.project_id IS DISTINCT FROM OLD.project_id AND OLD.project_id IS NOT NULL AND NEW.user_id <> auth.uid() THEN
            RAISE EXCEPTION 'Cannot move another user''s project calendar event across projects';
        END IF;
    END IF;
    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trigger_protect_calendar_event_owner ON public.calendar_events;
CREATE TRIGGER trigger_protect_calendar_event_owner
    BEFORE UPDATE ON public.calendar_events
    FOR EACH ROW EXECUTE FUNCTION public.protect_calendar_event_owner();


