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
