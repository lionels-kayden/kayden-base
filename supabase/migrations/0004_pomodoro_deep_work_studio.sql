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

