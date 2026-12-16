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

