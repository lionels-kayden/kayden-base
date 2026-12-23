-- =============================================================================
-- 0012_sync_protocol_phase3_modules.sql
-- Kayden Base: Additive, non-breaking Local-First Sync Protocol metadata
-- Phase 3 modules: Notebooks, Habits, Habit Logs, Finance Wallets,
--                  Append-Only Transactions Ledger, and E2E Encrypted Vault.
-- =============================================================================

ALTER TABLE public.notebooks
    ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS deleted_hlc TEXT,
    ADD COLUMN IF NOT EXISTS sync_version INTEGER NOT NULL DEFAULT 1;

ALTER TABLE public.habits
    ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS deleted_hlc TEXT,
    ADD COLUMN IF NOT EXISTS sync_version INTEGER NOT NULL DEFAULT 1;

ALTER TABLE public.habit_logs
    ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS deleted_hlc TEXT,
    ADD COLUMN IF NOT EXISTS sync_version INTEGER NOT NULL DEFAULT 1;

ALTER TABLE public.wallets
    ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS deleted_hlc TEXT,
    ADD COLUMN IF NOT EXISTS sync_version INTEGER NOT NULL DEFAULT 1;

ALTER TABLE public.transactions
    ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS deleted_hlc TEXT,
    ADD COLUMN IF NOT EXISTS sync_version INTEGER NOT NULL DEFAULT 1;

ALTER TABLE public.vault_items
    ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS deleted_hlc TEXT,
    ADD COLUMN IF NOT EXISTS sync_version INTEGER NOT NULL DEFAULT 1;

CREATE INDEX IF NOT EXISTS idx_transactions_user_wallet_active
    ON public.transactions (user_id, wallet_id)
    WHERE deleted_at IS NULL;
