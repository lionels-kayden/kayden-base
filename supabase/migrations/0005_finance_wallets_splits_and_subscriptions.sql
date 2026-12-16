-- =============================================================================
-- MODULE 05: ADVANCED PERSONAL & GROUP FINANCE ENGINE
-- (Wallets, Categories, Transactions, Split Bills, Subscriptions & Balance Triggers)
-- =============================================================================

-- 1. WALLETS (Cash, Bank, Credit, E-Wallet, Investment, Crypto)
CREATE TABLE IF NOT EXISTS public.wallets (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    type TEXT NOT NULL CHECK (type IN ('cash', 'bank', 'credit', 'e_wallet', 'investment', 'crypto')),
    currency public.currency_code NOT NULL DEFAULT 'VND',
    balance NUMERIC(18, 2) NOT NULL DEFAULT 0,
    credit_limit NUMERIC(18, 2) NULL,
    color TEXT NOT NULL DEFAULT '#3b82f6',
    icon TEXT NOT NULL DEFAULT 'wallet',
    is_default BOOLEAN NOT NULL DEFAULT false,
    is_archived BOOLEAN NOT NULL DEFAULT false,
    created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now())
);

-- Index for wallets
CREATE INDEX IF NOT EXISTS idx_wallets_user_id ON public.wallets(user_id);
CREATE INDEX IF NOT EXISTS idx_wallets_currency ON public.wallets(currency);

-- 2. FINANCE CATEGORIES (System & User-custom with Monthly Budgets in VND)
CREATE TABLE IF NOT EXISTS public.finance_categories (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NULL REFERENCES public.profiles(id) ON DELETE CASCADE, -- NULL means global system category
    name TEXT NOT NULL,
    type TEXT NOT NULL CHECK (type IN ('income', 'expense')),
    icon TEXT NULL,
    color TEXT NULL,
    monthly_budget_limit NUMERIC(18, 2) NULL, -- in VND
    is_system BOOLEAN NOT NULL DEFAULT false,
    created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now())
);

-- Index for categories
CREATE INDEX IF NOT EXISTS idx_finance_categories_user_id ON public.finance_categories(user_id);
CREATE INDEX IF NOT EXISTS idx_finance_categories_type ON public.finance_categories(type);

-- 3. TRANSACTIONS (Income, Expense, Transfer with Receipt & Drive Attachment metadata)
CREATE TABLE IF NOT EXISTS public.transactions (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
    wallet_id UUID NOT NULL REFERENCES public.wallets(id) ON DELETE CASCADE,
    to_wallet_id UUID NULL REFERENCES public.wallets(id) ON DELETE SET NULL,
    category_id UUID NULL REFERENCES public.finance_categories(id) ON DELETE SET NULL,
    project_id UUID NULL REFERENCES public.projects(id) ON DELETE SET NULL,
    type TEXT NOT NULL CHECK (type IN ('income', 'expense', 'transfer')),
    amount NUMERIC(18, 2) NOT NULL CHECK (amount > 0),
    wallet_amount NUMERIC(18, 2) NULL CHECK (wallet_amount IS NULL OR wallet_amount > 0),
    to_wallet_amount NUMERIC(18, 2) NULL CHECK (to_wallet_amount IS NULL OR to_wallet_amount > 0),
    currency public.currency_code NOT NULL DEFAULT 'VND',
    exchange_rate_to_vnd NUMERIC(18, 6) NOT NULL DEFAULT 1,
    amount_in_vnd NUMERIC(18, 2) NOT NULL,
    merchant_or_payee TEXT NULL,
    note TEXT NULL,
    transaction_date TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),
    receipt_url TEXT NULL,
    drive_file_id TEXT NULL,
    receipt_file_name TEXT NULL,
    ocr_extracted_data JSONB NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now())
);

-- Indexes for transactions
CREATE INDEX IF NOT EXISTS idx_transactions_user_id ON public.transactions(user_id);
CREATE INDEX IF NOT EXISTS idx_transactions_wallet_id ON public.transactions(wallet_id);
CREATE INDEX IF NOT EXISTS idx_transactions_category_id ON public.transactions(category_id);
CREATE INDEX IF NOT EXISTS idx_transactions_project_id ON public.transactions(project_id);
CREATE INDEX IF NOT EXISTS idx_transactions_date ON public.transactions(transaction_date);

-- Ensure cross-currency wallet native amount columns exist on upgraded schemas
ALTER TABLE public.transactions
    ADD COLUMN IF NOT EXISTS wallet_amount NUMERIC(18, 2) NULL CHECK (wallet_amount IS NULL OR wallet_amount > 0),
    ADD COLUMN IF NOT EXISTS to_wallet_amount NUMERIC(18, 2) NULL CHECK (to_wallet_amount IS NULL OR to_wallet_amount > 0);

-- 4. ATOMIC BALANCE TRIGGER: Update Wallet Balance on Transaction Mutations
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
            WHERE id = NEW.wallet_id;
        ELSIF NEW.type = 'expense' THEN
            UPDATE public.wallets
            SET balance = balance - v_new_src, updated_at = now()
            WHERE id = NEW.wallet_id;
        ELSIF NEW.type = 'transfer' THEN
            UPDATE public.wallets
            SET balance = balance - v_new_src, updated_at = now()
            WHERE id = NEW.wallet_id;

            IF NEW.to_wallet_id IS NOT NULL THEN
                UPDATE public.wallets
                SET balance = balance + v_new_dst, updated_at = now()
                WHERE id = NEW.to_wallet_id;
            END IF;
        END IF;
        RETURN NEW;

    ELSIF (TG_OP = 'DELETE') THEN
        v_old_src := COALESCE(OLD.wallet_amount, OLD.amount);
        v_old_dst := COALESCE(OLD.to_wallet_amount, OLD.amount);

        IF OLD.type = 'income' THEN
            UPDATE public.wallets
            SET balance = balance - v_old_src, updated_at = now()
            WHERE id = OLD.wallet_id;
        ELSIF OLD.type = 'expense' THEN
            UPDATE public.wallets
            SET balance = balance + v_old_src, updated_at = now()
            WHERE id = OLD.wallet_id;
        ELSIF OLD.type = 'transfer' THEN
            UPDATE public.wallets
            SET balance = balance + v_old_src, updated_at = now()
            WHERE id = OLD.wallet_id;

            IF OLD.to_wallet_id IS NOT NULL THEN
                UPDATE public.wallets
                SET balance = balance - v_old_dst, updated_at = now()
                WHERE id = OLD.to_wallet_id;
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
            WHERE id = OLD.wallet_id;
        ELSIF OLD.type = 'expense' THEN
            UPDATE public.wallets
            SET balance = balance + v_old_src, updated_at = now()
            WHERE id = OLD.wallet_id;
        ELSIF OLD.type = 'transfer' THEN
            UPDATE public.wallets
            SET balance = balance + v_old_src, updated_at = now()
            WHERE id = OLD.wallet_id;

            IF OLD.to_wallet_id IS NOT NULL THEN
                UPDATE public.wallets
                SET balance = balance - v_old_dst, updated_at = now()
                WHERE id = OLD.to_wallet_id;
            END IF;
        END IF;

        -- Apply NEW effect
        IF NEW.type = 'income' THEN
            UPDATE public.wallets
            SET balance = balance + v_new_src, updated_at = now()
            WHERE id = NEW.wallet_id;
        ELSIF NEW.type = 'expense' THEN
            UPDATE public.wallets
            SET balance = balance - v_new_src, updated_at = now()
            WHERE id = NEW.wallet_id;
        ELSIF NEW.type = 'transfer' THEN
            UPDATE public.wallets
            SET balance = balance - v_new_src, updated_at = now()
            WHERE id = NEW.wallet_id;

            IF NEW.to_wallet_id IS NOT NULL THEN
                UPDATE public.wallets
                SET balance = balance + v_new_dst, updated_at = now()
                WHERE id = NEW.to_wallet_id;
            END IF;
        END IF;
        RETURN NEW;
    END IF;

    RETURN NULL;
END;
$$;

DROP TRIGGER IF EXISTS tr_update_wallet_balance_on_transaction ON public.transactions;
CREATE TRIGGER tr_update_wallet_balance_on_transaction
AFTER INSERT OR UPDATE OR DELETE ON public.transactions
FOR EACH ROW
EXECUTE FUNCTION public.tr_sync_wallet_balance_on_transaction();

-- 5. EXPENSE SPLITS (Split-Bill Engine with settlement status)
CREATE TABLE IF NOT EXISTS public.expense_splits (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    creator_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
    project_id UUID NULL REFERENCES public.projects(id) ON DELETE SET NULL,
    transaction_id UUID NULL REFERENCES public.transactions(id) ON DELETE SET NULL,
    title TEXT NOT NULL,
    total_amount NUMERIC(18, 2) NOT NULL,
    currency public.currency_code NOT NULL DEFAULT 'VND',
    split_method TEXT NOT NULL CHECK (split_method IN ('equal', 'exact', 'percentage')),
    note TEXT NULL,
    split_date TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),
    is_fully_settled BOOLEAN NOT NULL DEFAULT false,
    created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now())
);

CREATE INDEX IF NOT EXISTS idx_expense_splits_creator_id ON public.expense_splits(creator_id);
CREATE INDEX IF NOT EXISTS idx_expense_splits_project_id ON public.expense_splits(project_id);

-- 6. EXPENSE SPLIT PARTICIPANTS (With Mandatory Settlement Note)
CREATE TABLE IF NOT EXISTS public.expense_split_participants (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    split_id UUID NOT NULL REFERENCES public.expense_splits(id) ON DELETE CASCADE,
    user_id UUID NULL REFERENCES public.profiles(id) ON DELETE SET NULL,
    participant_name TEXT NOT NULL,
    participant_email TEXT NULL,
    owed_amount NUMERIC(18, 2) NOT NULL CHECK (owed_amount >= 0),
    paid_amount NUMERIC(18, 2) NOT NULL DEFAULT 0 CHECK (paid_amount >= 0),
    is_settled BOOLEAN NOT NULL DEFAULT false,
    settled_at TIMESTAMPTZ NULL,
    settlement_note TEXT NULL, -- Mandatory note when settling up!
    settlement_transaction_id UUID NULL REFERENCES public.transactions(id) ON DELETE SET NULL
);

CREATE INDEX IF NOT EXISTS idx_split_participants_split_id ON public.expense_split_participants(split_id);
CREATE INDEX IF NOT EXISTS idx_split_participants_user_id ON public.expense_split_participants(user_id);

-- 7. SUBSCRIPTIONS & RECURRING BILLS
CREATE TABLE IF NOT EXISTS public.subscriptions (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
    wallet_id UUID NULL REFERENCES public.wallets(id) ON DELETE SET NULL,
    category_id UUID NULL REFERENCES public.finance_categories(id) ON DELETE SET NULL,
    name TEXT NOT NULL,
    amount NUMERIC(18, 2) NOT NULL,
    currency public.currency_code NOT NULL DEFAULT 'VND',
    billing_cycle TEXT NOT NULL CHECK (billing_cycle IN ('weekly', 'monthly', 'quarterly', 'yearly')),
    next_billing_date DATE NOT NULL,
    remind_days_before INTEGER NOT NULL DEFAULT 3,
    auto_record BOOLEAN NOT NULL DEFAULT false,
    status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'paused', 'cancelled')),
    service_url TEXT NULL,
    note TEXT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now())
);

CREATE INDEX IF NOT EXISTS idx_subscriptions_user_id ON public.subscriptions(user_id);
CREATE INDEX IF NOT EXISTS idx_subscriptions_next_date ON public.subscriptions(next_billing_date);

-- =============================================================================
-- ROW LEVEL SECURITY (RLS) POLICIES
-- =============================================================================

ALTER TABLE public.wallets ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.finance_categories ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.transactions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.expense_splits ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.expense_split_participants ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.subscriptions ENABLE ROW LEVEL SECURITY;

-- Wallets: user owns
CREATE POLICY "Users can manage own wallets" ON public.wallets
    FOR ALL USING (auth.uid() = user_id);

-- Finance Categories: user owns or system category
CREATE POLICY "Users can read system or own categories" ON public.finance_categories
    FOR SELECT USING (is_system = true OR auth.uid() = user_id);

CREATE POLICY "Users can manage own categories" ON public.finance_categories
    FOR ALL USING (auth.uid() = user_id AND is_system = false);

-- Transactions: user owns
CREATE POLICY "Users can manage own transactions" ON public.transactions
    FOR ALL USING (auth.uid() = user_id);

-- Expense splits: creator owns or project member
CREATE POLICY "Creators can manage expense splits" ON public.expense_splits
    FOR ALL USING (auth.uid() = creator_id);

CREATE POLICY "Participants can read expense split participants" ON public.expense_split_participants
    FOR SELECT USING (
        EXISTS (
            SELECT 1 FROM public.expense_splits s
            WHERE s.id = expense_split_participants.split_id
            AND (s.creator_id = auth.uid() OR expense_split_participants.user_id = auth.uid())
        )
    );

CREATE POLICY "Creators can manage split participants" ON public.expense_split_participants
    FOR ALL USING (
        EXISTS (
            SELECT 1 FROM public.expense_splits s
            WHERE s.id = expense_split_participants.split_id
            AND s.creator_id = auth.uid()
        )
    );

-- Subscriptions: user owns
CREATE POLICY "Users can manage own subscriptions" ON public.subscriptions
    FOR ALL USING (auth.uid() = user_id);

-- =============================================================================
-- SEED DEFAULT SYSTEM CATEGORIES
-- =============================================================================
INSERT INTO public.finance_categories (name, type, icon, color, monthly_budget_limit, is_system) VALUES
    ('Ăn uống & Cà phê', 'expense', 'utensils', '#f97316', 4500000, true),
    ('Di chuyển & Xăng xe', 'expense', 'car', '#06b6d4', 1500000, true),
    ('Nhà cửa & Tiện ích', 'expense', 'home', '#8b5cf6', 7000000, true),
    ('Mua sắm & Tiêu dùng', 'expense', 'shopping-bag', '#ec4899', 3000000, true),
    ('Đăng ký dịch vụ số (SaaS)', 'expense', 'cloud', '#3b82f6', 1200000, true),
    ('Giải trí & Du lịch', 'expense', 'gamepad-2', '#10b981', 2000000, true),
    ('Sức khỏe & Y tế', 'expense', 'heart-pulse', '#ef4444', 1000000, true),
    ('Giáo dục & Sách', 'expense', 'book-open', '#eab308', 1000000, true),
    ('Tiền lương chính', 'income', 'briefcase', '#10b981', NULL, true),
    ('Thu nhập Dự án Freelance', 'income', 'laptop', '#3b82f6', NULL, true),
    ('Đầu tư & Lãi suất', 'income', 'trending-up', '#8b5cf6', NULL, true),
    ('Thu khác / Hoàn tiền', 'income', 'gift', '#f59e0b', NULL, true)
ON CONFLICT DO NOTHING;

