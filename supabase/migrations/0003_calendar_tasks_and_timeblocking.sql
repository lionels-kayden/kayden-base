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

