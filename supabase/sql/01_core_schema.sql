-- =============================================================================
-- Arus — Core Ledger V1 Schema (Stage 2)
-- Execution: Supabase Cloud SQL Editor (PostgreSQL 15+)
-- Scope: 5 Core Ledger Tables, Constraints, Foreign Keys, and Indexes
-- Notes:
--   - Uses TEXT + CHECK constraints (not PostgreSQL ENUM).
--   - Restricted User Deletion: profiles.id -> auth.users(id) ON DELETE CASCADE;
--     all domain FKs and audit FKs use ON DELETE RESTRICT.
--   - No deleted_at/deleted_by on accounts; no email_connection_id on transactions;
--     no deleted_at/updated_at on append-only account_adjustments.
-- =============================================================================

BEGIN;

-- -----------------------------------------------------------------------------
-- 1. public.profiles
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.profiles (
  id            UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  full_name     TEXT NULL,
  base_currency CHAR(3) NOT NULL DEFAULT 'IDR',
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at    TIMESTAMPTZ NOT NULL DEFAULT now(),

  CONSTRAINT chk_profiles_full_name
    CHECK (full_name IS NULL OR char_length(btrim(full_name)) >= 2),
  CONSTRAINT chk_profiles_base_currency
    CHECK (base_currency = 'IDR')
);

-- -----------------------------------------------------------------------------
-- 2. public.accounts
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.accounts (
  id                   UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id              UUID NOT NULL DEFAULT auth.uid(),
  name                 TEXT NOT NULL,
  account_type         TEXT NOT NULL,
  institution_name     TEXT NULL,
  currency             CHAR(3) NOT NULL DEFAULT 'IDR',
  opening_balance      NUMERIC(20,2) NULL,
  opening_balance_date DATE NULL,
  is_active            BOOLEAN NOT NULL DEFAULT true,
  notes                TEXT NULL,
  created_at           TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at           TIMESTAMPTZ NOT NULL DEFAULT now(),

  CONSTRAINT fk_accounts_user
    FOREIGN KEY (user_id) REFERENCES public.profiles(id) ON DELETE RESTRICT,
  CONSTRAINT chk_accounts_name_nonempty
    CHECK (char_length(btrim(name)) > 0),
  CONSTRAINT chk_accounts_type
    CHECK (account_type IN ('CASH', 'BANK', 'E_WALLET', 'INVESTMENT', 'OTHER')),
  CONSTRAINT chk_accounts_currency
    CHECK (currency = 'IDR'),
  CONSTRAINT chk_accounts_opening_non_negative
    CHECK (opening_balance IS NULL OR opening_balance >= 0),
  CONSTRAINT chk_accounts_opening_pair
    CHECK ((opening_balance IS NULL) = (opening_balance_date IS NULL)),
  CONSTRAINT uq_accounts_user_id
    UNIQUE (user_id, id)
);

CREATE INDEX IF NOT EXISTS idx_accounts_user_active
  ON public.accounts (user_id, is_active, created_at);

-- -----------------------------------------------------------------------------
-- 3. public.categories
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.categories (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id       UUID NOT NULL DEFAULT auth.uid(),
  name          TEXT NOT NULL,
  category_type TEXT NOT NULL,
  is_default    BOOLEAN NOT NULL DEFAULT false,
  is_active     BOOLEAN NOT NULL DEFAULT true,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at    TIMESTAMPTZ NOT NULL DEFAULT now(),

  CONSTRAINT fk_categories_user
    FOREIGN KEY (user_id) REFERENCES public.profiles(id) ON DELETE RESTRICT,
  CONSTRAINT chk_categories_name_nonempty
    CHECK (char_length(btrim(name)) > 0),
  CONSTRAINT chk_categories_type
    CHECK (category_type IN ('INCOME', 'EXPENSE')),
  CONSTRAINT uq_categories_user_id_type
    UNIQUE (user_id, id, category_type)
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_categories_unique_name_ci
  ON public.categories (user_id, category_type, lower(btrim(name)));

CREATE INDEX IF NOT EXISTS idx_categories_user_type_active
  ON public.categories (user_id, category_type, is_active);

-- -----------------------------------------------------------------------------
-- 4. public.transactions
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.transactions (
  id                     UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id                UUID NOT NULL DEFAULT auth.uid(),
  transaction_type       TEXT NOT NULL,
  amount                 NUMERIC(20,2) NOT NULL,
  transaction_date       DATE NOT NULL,
  description            TEXT NOT NULL,
  account_id             UUID NOT NULL,
  destination_account_id UUID NULL,
  category_id            UUID NULL,
  payment_method         TEXT NULL,
  notes                  TEXT NULL,
  source_type            TEXT NOT NULL DEFAULT 'MANUAL',
  created_at             TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at             TIMESTAMPTZ NOT NULL DEFAULT now(),
  deleted_at             TIMESTAMPTZ NULL,
  deleted_by             UUID NULL,
  deletion_reason        TEXT NULL,

  CONSTRAINT fk_transactions_user
    FOREIGN KEY (user_id) REFERENCES public.profiles(id) ON DELETE RESTRICT,
  CONSTRAINT fk_transactions_deleted_by
    FOREIGN KEY (deleted_by) REFERENCES auth.users(id) ON DELETE RESTRICT,
  CONSTRAINT fk_transactions_account
    FOREIGN KEY (user_id, account_id)
    REFERENCES public.accounts(user_id, id) ON DELETE RESTRICT,
  CONSTRAINT fk_transactions_dest_account
    FOREIGN KEY (user_id, destination_account_id)
    REFERENCES public.accounts(user_id, id) MATCH SIMPLE ON DELETE RESTRICT,
  CONSTRAINT fk_transactions_category
    FOREIGN KEY (user_id, category_id, transaction_type)
    REFERENCES public.categories(user_id, id, category_type) MATCH SIMPLE ON DELETE RESTRICT,

  CONSTRAINT chk_tx_type
    CHECK (transaction_type IN ('INCOME', 'EXPENSE', 'TRANSFER')),
  CONSTRAINT chk_tx_amount_positive
    CHECK (amount > 0),
  CONSTRAINT chk_tx_description_nonempty
    CHECK (char_length(btrim(description)) > 0),
  CONSTRAINT chk_tx_source_type
    CHECK (source_type IN ('MANUAL', 'GMAIL', 'CSV', 'IMPORT')),
  CONSTRAINT chk_tx_shape
    CHECK (
      (
        transaction_type = 'TRANSFER'
        AND destination_account_id IS NOT NULL
        AND destination_account_id <> account_id
        AND category_id IS NULL
      )
      OR
      (
        transaction_type IN ('INCOME', 'EXPENSE')
        AND destination_account_id IS NULL
        AND category_id IS NOT NULL
      )
    ),
  CONSTRAINT chk_tx_deleted_metadata
    CHECK (
      (deleted_at IS NULL AND deleted_by IS NULL AND deletion_reason IS NULL)
      OR
      (deleted_at IS NOT NULL AND deleted_by IS NOT NULL)
    )
);

CREATE INDEX IF NOT EXISTS idx_tx_user_date_active
  ON public.transactions (user_id, transaction_date DESC, created_at DESC)
  WHERE deleted_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_tx_user_account_date
  ON public.transactions (user_id, account_id, transaction_date)
  WHERE deleted_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_tx_user_dest_date
  ON public.transactions (user_id, destination_account_id, transaction_date)
  WHERE deleted_at IS NULL AND destination_account_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_tx_user_category_date
  ON public.transactions (user_id, category_id, transaction_date)
  WHERE deleted_at IS NULL AND category_id IS NOT NULL;

-- -----------------------------------------------------------------------------
-- 5. public.account_adjustments (Append-only)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.account_adjustments (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id         UUID NOT NULL DEFAULT auth.uid(),
  account_id      UUID NOT NULL,
  adjustment_type TEXT NOT NULL,
  amount_delta    NUMERIC(20,2) NOT NULL,
  effective_date  DATE NOT NULL,
  previous_value  NUMERIC(20,2) NULL,
  new_value       NUMERIC(20,2) NULL,
  note            TEXT NULL,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  created_by      UUID NOT NULL DEFAULT auth.uid(),

  CONSTRAINT fk_adj_user
    FOREIGN KEY (user_id) REFERENCES public.profiles(id) ON DELETE RESTRICT,
  CONSTRAINT fk_adj_created_by
    FOREIGN KEY (created_by) REFERENCES auth.users(id) ON DELETE RESTRICT,
  CONSTRAINT fk_adj_account
    FOREIGN KEY (user_id, account_id)
    REFERENCES public.accounts(user_id, id) ON DELETE RESTRICT,

  CONSTRAINT chk_adj_type
    CHECK (adjustment_type IN ('VALUATION', 'CORRECTION')),
  CONSTRAINT chk_adj_amount_nonzero
    CHECK (amount_delta <> 0),
  CONSTRAINT chk_adj_valuation_values
    CHECK (
      adjustment_type <> 'VALUATION'
      OR (previous_value IS NOT NULL AND new_value IS NOT NULL AND new_value >= 0)
    ),
  CONSTRAINT chk_adj_correction_note
    CHECK (
      adjustment_type <> 'CORRECTION'
      OR char_length(btrim(coalesce(note, ''))) > 0
    )
);

CREATE INDEX IF NOT EXISTS idx_adj_user_account_date
  ON public.account_adjustments (user_id, account_id, effective_date);

COMMIT;
