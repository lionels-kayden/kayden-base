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

