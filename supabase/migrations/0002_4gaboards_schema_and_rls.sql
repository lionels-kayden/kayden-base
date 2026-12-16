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

