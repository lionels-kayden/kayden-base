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

