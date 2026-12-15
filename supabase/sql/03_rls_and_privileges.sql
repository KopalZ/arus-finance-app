-- =============================================================================
-- Arus — Core Ledger V1 RLS Policies & Column-Level Privileges (Stage 3)
-- Execution: Supabase Cloud SQL Editor (PostgreSQL 15+) after 02_triggers_and_rpc.sql
-- Notes:
--   - Enables and FORCEs Row Level Security on all 5 core tables.
--   - Applies least-privilege column-level INSERT/UPDATE grants to authenticated.
--   - Denies all table and RPC access to anon and PUBLIC.
--   - Keeps account_adjustments strictly append-only (SELECT + INSERT only).
-- =============================================================================

BEGIN;

-- -----------------------------------------------------------------------------
-- 1. Enable and FORCE Row Level Security
-- -----------------------------------------------------------------------------
ALTER TABLE public.profiles            ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.profiles            FORCE ROW LEVEL SECURITY;

ALTER TABLE public.accounts            ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.accounts            FORCE ROW LEVEL SECURITY;

ALTER TABLE public.categories          ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.categories          FORCE ROW LEVEL SECURITY;

ALTER TABLE public.transactions        ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.transactions        FORCE ROW LEVEL SECURITY;

ALTER TABLE public.account_adjustments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.account_adjustments FORCE ROW LEVEL SECURITY;

-- -----------------------------------------------------------------------------
-- 2. Revoke default & broad privileges (Idempotent cleanup)
-- -----------------------------------------------------------------------------
REVOKE ALL ON TABLE
  public.profiles,
  public.accounts,
  public.categories,
  public.transactions,
  public.account_adjustments
FROM PUBLIC, anon, authenticated;

REVOKE ALL ON FUNCTION public.record_investment_valuation(UUID, NUMERIC, DATE, TEXT)
FROM PUBLIC, anon, authenticated;

REVOKE ALL ON FUNCTION public.handle_new_user()
FROM PUBLIC, anon, authenticated;

REVOKE ALL ON FUNCTION
  public.set_updated_at(),
  public.profiles_before_update(),
  public.accounts_before_update(),
  public.categories_before_update(),
  public.transactions_before_insert_or_update(),
  public.account_adjustments_before_insert()
FROM PUBLIC, anon;

-- -----------------------------------------------------------------------------
-- 3. Column-Level Least-Privilege Grants for authenticated
-- -----------------------------------------------------------------------------
GRANT SELECT, UPDATE (
  full_name
) ON public.profiles TO authenticated;

GRANT SELECT,
  INSERT (
    name,
    account_type,
    institution_name,
    opening_balance,
    opening_balance_date,
    notes
  ),
  UPDATE (
    name,
    account_type,
    institution_name,
    opening_balance,
    opening_balance_date,
    is_active,
    notes
  )
ON public.accounts TO authenticated;

GRANT SELECT,
  INSERT (
    name,
    category_type
  ),
  UPDATE (
    name,
    is_active
  )
ON public.categories TO authenticated;

GRANT SELECT,
  INSERT (
    transaction_type,
    amount,
    transaction_date,
    description,
    account_id,
    destination_account_id,
    category_id,
    payment_method,
    notes,
    source_type
  ),
  UPDATE (
    transaction_type,
    amount,
    transaction_date,
    description,
    account_id,
    destination_account_id,
    category_id,
    payment_method,
    notes,
    deleted_at,
    deletion_reason
  )
ON public.transactions TO authenticated;

GRANT SELECT,
  INSERT (
    account_id,
    adjustment_type,
    amount_delta,
    effective_date,
    previous_value,
    new_value,
    note
  )
ON public.account_adjustments TO authenticated;

GRANT EXECUTE ON FUNCTION public.record_investment_valuation(UUID, NUMERIC, DATE, TEXT)
TO authenticated;

-- -----------------------------------------------------------------------------
-- 4. RLS Policies
-- -----------------------------------------------------------------------------

-- 4.1 public.profiles
DROP POLICY IF EXISTS profiles_select_own ON public.profiles;
CREATE POLICY profiles_select_own
  ON public.profiles
  FOR SELECT
  TO authenticated
  USING (auth.uid() = id);

DROP POLICY IF EXISTS profiles_update_own ON public.profiles;
CREATE POLICY profiles_update_own
  ON public.profiles
  FOR UPDATE
  TO authenticated
  USING (auth.uid() = id)
  WITH CHECK (auth.uid() = id);

-- 4.2 public.accounts
DROP POLICY IF EXISTS accounts_select_own ON public.accounts;
CREATE POLICY accounts_select_own
  ON public.accounts
  FOR SELECT
  TO authenticated
  USING (auth.uid() = user_id);

DROP POLICY IF EXISTS accounts_insert_own ON public.accounts;
CREATE POLICY accounts_insert_own
  ON public.accounts
  FOR INSERT
  TO authenticated
  WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS accounts_update_own ON public.accounts;
CREATE POLICY accounts_update_own
  ON public.accounts
  FOR UPDATE
  TO authenticated
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

-- 4.3 public.categories
DROP POLICY IF EXISTS categories_select_own ON public.categories;
CREATE POLICY categories_select_own
  ON public.categories
  FOR SELECT
  TO authenticated
  USING (auth.uid() = user_id);

DROP POLICY IF EXISTS categories_insert_own ON public.categories;
CREATE POLICY categories_insert_own
  ON public.categories
  FOR INSERT
  TO authenticated
  WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS categories_update_own ON public.categories;
CREATE POLICY categories_update_own
  ON public.categories
  FOR UPDATE
  TO authenticated
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

-- 4.4 public.transactions
DROP POLICY IF EXISTS transactions_select_own ON public.transactions;
CREATE POLICY transactions_select_own
  ON public.transactions
  FOR SELECT
  TO authenticated
  USING (auth.uid() = user_id);

DROP POLICY IF EXISTS transactions_insert_own ON public.transactions;
CREATE POLICY transactions_insert_own
  ON public.transactions
  FOR INSERT
  TO authenticated
  WITH CHECK (
    auth.uid() = user_id
    AND deleted_at IS NULL
    AND deleted_by IS NULL
    AND deletion_reason IS NULL
  );

DROP POLICY IF EXISTS transactions_update_own ON public.transactions;
CREATE POLICY transactions_update_own
  ON public.transactions
  FOR UPDATE
  TO authenticated
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

-- 4.5 public.account_adjustments (append-only)
DROP POLICY IF EXISTS account_adjustments_select_own ON public.account_adjustments;
CREATE POLICY account_adjustments_select_own
  ON public.account_adjustments
  FOR SELECT
  TO authenticated
  USING (auth.uid() = user_id);

DROP POLICY IF EXISTS account_adjustments_insert_own ON public.account_adjustments;
CREATE POLICY account_adjustments_insert_own
  ON public.account_adjustments
  FOR INSERT
  TO authenticated
  WITH CHECK (auth.uid() = user_id AND auth.uid() = created_by);

COMMIT;
