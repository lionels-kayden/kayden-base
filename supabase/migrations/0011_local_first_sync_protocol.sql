-- =============================================================================
-- 0011_local_first_sync_protocol.sql
-- Kayden Base: Additive, non-breaking Local-First Sync Protocol schema
-- Supports: HLC Field-Level LWW, Tombstone Soft Delete, Idempotent Push,
--             Monotonic server_seq Cursor Pull, and Optimistic Conflict Copy.
-- =============================================================================

-- 1. ADDITIVE SYNC METADATA COLUMNS ON CORE TABLES
ALTER TABLE public.projects
    ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS deleted_hlc TEXT,
    ADD COLUMN IF NOT EXISTS sync_version INTEGER NOT NULL DEFAULT 1;

ALTER TABLE public.boards
    ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS deleted_hlc TEXT,
    ADD COLUMN IF NOT EXISTS sync_version INTEGER NOT NULL DEFAULT 1;

ALTER TABLE public.lists
    ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS deleted_hlc TEXT,
    ADD COLUMN IF NOT EXISTS sync_version INTEGER NOT NULL DEFAULT 1;

ALTER TABLE public.cards
    ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS deleted_hlc TEXT,
    ADD COLUMN IF NOT EXISTS sync_version INTEGER NOT NULL DEFAULT 1;

ALTER TABLE public.tasks
    ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS deleted_hlc TEXT,
    ADD COLUMN IF NOT EXISTS sync_version INTEGER NOT NULL DEFAULT 1;

ALTER TABLE public.calendar_events
    ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS deleted_hlc TEXT,
    ADD COLUMN IF NOT EXISTS sync_version INTEGER NOT NULL DEFAULT 1;

ALTER TABLE public.notes
    ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS deleted_hlc TEXT,
    ADD COLUMN IF NOT EXISTS sync_version INTEGER NOT NULL DEFAULT 1;

-- 2. PER-FIELD HYBRID LOGICAL CLOCKS (Field-Level LWW)
CREATE TABLE IF NOT EXISTS public.sync_field_clocks (
    user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    entity_type TEXT NOT NULL,
    entity_id TEXT NOT NULL,
    field_name TEXT NOT NULL,
    hlc TEXT NOT NULL,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT TIMEZONE('utc'::text, NOW()),
    PRIMARY KEY (user_id, entity_type, entity_id, field_name)
);

ALTER TABLE public.sync_field_clocks ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Users manage own sync_field_clocks" ON public.sync_field_clocks;
CREATE POLICY "Users manage own sync_field_clocks"
    ON public.sync_field_clocks FOR ALL
    USING (auth.uid() = user_id)
    WITH CHECK (auth.uid() = user_id);

-- 3. IDEMPOTENT MUTATION LEDGER (Prevents duplicate push processing)
CREATE TABLE IF NOT EXISTS public.sync_processed_mutations (
    user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    mutation_id UUID NOT NULL,
    server_seq BIGINT NOT NULL,
    processed_at TIMESTAMPTZ NOT NULL DEFAULT TIMEZONE('utc'::text, NOW()),
    PRIMARY KEY (user_id, mutation_id)
);

ALTER TABLE public.sync_processed_mutations ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Users manage own sync_processed_mutations" ON public.sync_processed_mutations;
CREATE POLICY "Users manage own sync_processed_mutations"
    ON public.sync_processed_mutations FOR ALL
    USING (auth.uid() = user_id)
    WITH CHECK (auth.uid() = user_id);

-- 4. MONOTONIC CHANGE LOG (Cursor-based delta Pull)
CREATE TABLE IF NOT EXISTS public.sync_change_log (
    seq BIGSERIAL PRIMARY KEY,
    user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    origin_device_id TEXT NOT NULL,
    entity_type TEXT NOT NULL,
    entity_id TEXT NOT NULL,
    op TEXT NOT NULL CHECK (op IN ('upsert', 'delete', 'conflict_copy')),
    fields_json JSONB NOT NULL DEFAULT '{}'::jsonb,
    hlc TEXT NOT NULL,
    deleted_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT TIMEZONE('utc'::text, NOW())
);

CREATE INDEX IF NOT EXISTS idx_sync_change_log_user_seq
    ON public.sync_change_log (user_id, seq);

ALTER TABLE public.sync_change_log ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Users manage own sync_change_log" ON public.sync_change_log;
CREATE POLICY "Users manage own sync_change_log"
    ON public.sync_change_log FOR ALL
    USING (auth.uid() = user_id)
    WITH CHECK (auth.uid() = user_id);

-- 5. OPTIMISTIC CONCURRENCY CONFLICTS (Notes & E2E Vault Conflict Copies)
CREATE TABLE IF NOT EXISTS public.sync_conflicts (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    entity_type TEXT NOT NULL,
    entity_id TEXT NOT NULL,
    device_id TEXT NOT NULL,
    base_version INTEGER NOT NULL,
    server_version INTEGER NOT NULL,
    local_snapshot JSONB NOT NULL,
    server_snapshot JSONB NOT NULL,
    resolved BOOLEAN NOT NULL DEFAULT FALSE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT TIMEZONE('utc'::text, NOW())
);

CREATE INDEX IF NOT EXISTS idx_sync_conflicts_user_unresolved
    ON public.sync_conflicts (user_id, resolved, created_at DESC);

ALTER TABLE public.sync_conflicts ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Users manage own sync_conflicts" ON public.sync_conflicts;
CREATE POLICY "Users manage own sync_conflicts"
    ON public.sync_conflicts FOR ALL
    USING (auth.uid() = user_id)
    WITH CHECK (auth.uid() = user_id);
