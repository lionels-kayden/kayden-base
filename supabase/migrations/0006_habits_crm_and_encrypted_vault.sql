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

