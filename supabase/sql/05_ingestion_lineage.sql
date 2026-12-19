-- =============================================================================
-- Arus — Email Ingestion Lineage & Operational Metadata Schema (Stage 2 ext.)
-- Execution: Supabase Cloud SQL Editor (PostgreSQL 15+) after 03_rls_and_privileges.sql
-- Scope: DAMA-DMBOK2 Metadata, Lineage, Quarantine, and Notification Tables
-- Notes:
--   - Does NOT modify 01_core_schema.sql .. 04_verify_security_and_invariants.sql.
--   - Idempotently adds UNIQUE (user_id, id) on public.transactions so composite
--     tenant-safe foreign keys can reference public.transactions(user_id, id).
--   - Enables and FORCEs Row Level Security on all 5 tables using auth.uid().
--   - Keeps encrypted_token_ref server-only (never granted to authenticated/anon).
-- =============================================================================

BEGIN;

-- -----------------------------------------------------------------------------
-- 0. Ensure composite tenant-safe FK target exists on public.transactions
--    (non-destructive; leaves 01_core_schema.sql untouched)
-- -----------------------------------------------------------------------------
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_catalog.pg_constraint c
    JOIN pg_catalog.pg_class t ON t.oid = c.conrelid
    JOIN pg_catalog.pg_namespace n ON n.oid = t.relnamespace
    WHERE n.nspname = 'public'
      AND t.relname = 'transactions'
      AND c.conname = 'uq_transactions_user_id'
  ) THEN
    ALTER TABLE public.transactions
      ADD CONSTRAINT uq_transactions_user_id UNIQUE (user_id, id);
  END IF;
END;
$$;

-- -----------------------------------------------------------------------------
-- 1. public.email_connections
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.email_connections (
  id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id             UUID NOT NULL DEFAULT auth.uid(),
  provider            TEXT NOT NULL DEFAULT 'GMAIL',
  email_address       TEXT NOT NULL,
  oauth_scope         TEXT NOT NULL,
  status              TEXT NOT NULL DEFAULT 'ACTIVE',
  encrypted_token_ref TEXT NULL,
  last_synced_at      TIMESTAMPTZ NULL,
  created_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at          TIMESTAMPTZ NOT NULL DEFAULT now(),

  CONSTRAINT fk_email_connections_user
    FOREIGN KEY (user_id) REFERENCES public.profiles(id) ON DELETE RESTRICT,
  CONSTRAINT chk_email_conn_provider
    CHECK (provider IN ('GMAIL')),
  CONSTRAINT chk_email_conn_address_nonempty
    CHECK (char_length(btrim(email_address)) > 0),
  CONSTRAINT chk_email_conn_scope_nonempty
    CHECK (char_length(btrim(oauth_scope)) > 0),
  CONSTRAINT chk_email_conn_status
    CHECK (status IN ('ACTIVE', 'PAUSED', 'REVOKED', 'ERROR')),
  CONSTRAINT uq_email_connections_user_id
    UNIQUE (user_id, id)
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_email_connections_user_provider_addr
  ON public.email_connections (user_id, provider, lower(btrim(email_address)));

CREATE INDEX IF NOT EXISTS idx_email_connections_user_status
  ON public.email_connections (user_id, status, last_synced_at DESC);

DROP TRIGGER IF EXISTS trg_email_connections_updated_at ON public.email_connections;
CREATE TRIGGER trg_email_connections_updated_at
  BEFORE UPDATE ON public.email_connections
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at();

-- -----------------------------------------------------------------------------
-- 2. public.ingestion_account_mappings
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.ingestion_account_mappings (
  id                          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id                     UUID NOT NULL DEFAULT auth.uid(),
  bank_code                   TEXT NOT NULL,
  source_hint                 TEXT NOT NULL,
  target_account_id           UUID NOT NULL,
  default_income_category_id  UUID NULL,
  default_income_cat_type     TEXT NOT NULL DEFAULT 'INCOME',
  default_expense_category_id UUID NULL,
  default_expense_cat_type    TEXT NOT NULL DEFAULT 'EXPENSE',
  is_active                   BOOLEAN NOT NULL DEFAULT true,
  created_at                  TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at                  TIMESTAMPTZ NOT NULL DEFAULT now(),

  CONSTRAINT fk_ing_map_user
    FOREIGN KEY (user_id) REFERENCES public.profiles(id) ON DELETE RESTRICT,
  CONSTRAINT fk_ing_map_account
    FOREIGN KEY (user_id, target_account_id)
    REFERENCES public.accounts(user_id, id) ON DELETE RESTRICT,
  CONSTRAINT fk_ing_map_income_category
    FOREIGN KEY (user_id, default_income_category_id, default_income_cat_type)
    REFERENCES public.categories(user_id, id, category_type) MATCH SIMPLE ON DELETE RESTRICT,
  CONSTRAINT fk_ing_map_expense_category
    FOREIGN KEY (user_id, default_expense_category_id, default_expense_cat_type)
    REFERENCES public.categories(user_id, id, category_type) MATCH SIMPLE ON DELETE RESTRICT,

  CONSTRAINT chk_ing_map_bank_code_nonempty
    CHECK (char_length(btrim(bank_code)) > 0),
  CONSTRAINT chk_ing_map_source_hint_nonempty
    CHECK (char_length(btrim(source_hint)) > 0),
  CONSTRAINT chk_ing_map_income_cat_type
    CHECK (default_income_cat_type = 'INCOME'),
  CONSTRAINT chk_ing_map_expense_cat_type
    CHECK (default_expense_cat_type = 'EXPENSE')
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_ing_map_user_bank_hint_ci
  ON public.ingestion_account_mappings (user_id, upper(btrim(bank_code)), lower(btrim(source_hint)));

CREATE INDEX IF NOT EXISTS idx_ing_map_user_active
  ON public.ingestion_account_mappings (user_id, is_active, bank_code);

DROP TRIGGER IF EXISTS trg_ingestion_account_mappings_updated_at ON public.ingestion_account_mappings;
CREATE TRIGGER trg_ingestion_account_mappings_updated_at
  BEFORE UPDATE ON public.ingestion_account_mappings
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at();

-- -----------------------------------------------------------------------------
-- 3. public.processing_logs (DAMA-DMBOK2 Lineage & Idempotency Ledger)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.processing_logs (
  id                    UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id               UUID NOT NULL DEFAULT auth.uid(),
  connection_id         UUID NULL,
  provider_message_id   TEXT NOT NULL,
  sender                TEXT NOT NULL,
  subject               TEXT NOT NULL DEFAULT '',
  bank_code             TEXT NOT NULL DEFAULT 'UNKNOWN',
  classification        TEXT NOT NULL,
  extracted_reference   TEXT NULL,
  extracted_amount      NUMERIC(20,2) NULL,
  extracted_date        DATE NULL,
  ledger_transaction_id UUID NULL,
  processed_at          TIMESTAMPTZ NOT NULL DEFAULT now(),

  CONSTRAINT fk_proc_logs_user
    FOREIGN KEY (user_id) REFERENCES public.profiles(id) ON DELETE RESTRICT,
  CONSTRAINT fk_proc_logs_connection
    FOREIGN KEY (user_id, connection_id)
    REFERENCES public.email_connections(user_id, id) MATCH SIMPLE ON DELETE RESTRICT,
  CONSTRAINT fk_proc_logs_transaction
    FOREIGN KEY (user_id, ledger_transaction_id)
    REFERENCES public.transactions(user_id, id) MATCH SIMPLE ON DELETE RESTRICT,

  CONSTRAINT chk_proc_logs_msg_id_nonempty
    CHECK (char_length(btrim(provider_message_id)) > 0),
  CONSTRAINT chk_proc_logs_sender_nonempty
    CHECK (char_length(btrim(sender)) > 0),
  CONSTRAINT chk_proc_logs_bank_code_nonempty
    CHECK (char_length(btrim(bank_code)) > 0),
  CONSTRAINT chk_proc_logs_classification
    CHECK (classification IN ('INFLOW', 'OUTFLOW', 'NON_TRANSACTION', 'NEEDS_REVIEW', 'DUPLICATE')),
  CONSTRAINT chk_proc_logs_amount_positive
    CHECK (extracted_amount IS NULL OR extracted_amount > 0),
  CONSTRAINT uq_processing_logs_user_id
    UNIQUE (user_id, id),
  CONSTRAINT uq_processing_logs_user_message
    UNIQUE (user_id, provider_message_id)
);

-- Secondary idempotent deduplication key by extracted bank reference.
-- Applies only to accepted INFLOW/OUTFLOW rows so DUPLICATE audit records remain insertable.
CREATE UNIQUE INDEX IF NOT EXISTS uq_processing_logs_ref_dedup
  ON public.processing_logs (
    user_id,
    upper(btrim(bank_code)),
    lower(btrim(extracted_reference)),
    extracted_date,
    extracted_amount
  )
  WHERE extracted_reference IS NOT NULL
    AND char_length(btrim(extracted_reference)) > 0
    AND extracted_date IS NOT NULL
    AND extracted_amount IS NOT NULL
    AND classification IN ('INFLOW', 'OUTFLOW');

CREATE INDEX IF NOT EXISTS idx_proc_logs_user_processed_at
  ON public.processing_logs (user_id, processed_at DESC);

CREATE INDEX IF NOT EXISTS idx_proc_logs_user_classification
  ON public.processing_logs (user_id, classification, processed_at DESC);

-- -----------------------------------------------------------------------------
-- 4. public.quarantine_queue (Exception Handling & Manual Review)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.quarantine_queue (
  id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id             UUID NOT NULL DEFAULT auth.uid(),
  processing_log_id   UUID NOT NULL,
  provider_message_id TEXT NOT NULL,
  raw_excerpt         TEXT NOT NULL,
  parsed_payload_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  quarantine_reason   TEXT NOT NULL,
  review_status       TEXT NOT NULL DEFAULT 'PENDING',
  reviewed_at         TIMESTAMPTZ NULL,
  created_at          TIMESTAMPTZ NOT NULL DEFAULT now(),

  CONSTRAINT fk_quarantine_user
    FOREIGN KEY (user_id) REFERENCES public.profiles(id) ON DELETE RESTRICT,
  CONSTRAINT fk_quarantine_log
    FOREIGN KEY (user_id, processing_log_id)
    REFERENCES public.processing_logs(user_id, id) ON DELETE RESTRICT,

  CONSTRAINT chk_quarantine_msg_id_nonempty
    CHECK (char_length(btrim(provider_message_id)) > 0),
  CONSTRAINT chk_quarantine_reason_nonempty
    CHECK (char_length(btrim(quarantine_reason)) > 0),
  CONSTRAINT chk_quarantine_status
    CHECK (review_status IN ('PENDING', 'APPROVED', 'REJECTED')),
  CONSTRAINT chk_quarantine_review_pair
    CHECK (
      (review_status = 'PENDING' AND reviewed_at IS NULL)
      OR
      (review_status IN ('APPROVED', 'REJECTED') AND reviewed_at IS NOT NULL)
    )
);

CREATE INDEX IF NOT EXISTS idx_quarantine_user_status_created
  ON public.quarantine_queue (user_id, review_status, created_at DESC);

-- -----------------------------------------------------------------------------
-- 5. public.notifications (In-App Ingestion Alerts)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.notifications (
  id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id        UUID NOT NULL DEFAULT auth.uid(),
  transaction_id UUID NULL,
  title          TEXT NOT NULL,
  body           TEXT NOT NULL,
  is_read        BOOLEAN NOT NULL DEFAULT false,
  created_at     TIMESTAMPTZ NOT NULL DEFAULT now(),

  CONSTRAINT fk_notifications_user
    FOREIGN KEY (user_id) REFERENCES public.profiles(id) ON DELETE RESTRICT,
  CONSTRAINT fk_notifications_transaction
    FOREIGN KEY (user_id, transaction_id)
    REFERENCES public.transactions(user_id, id) MATCH SIMPLE ON DELETE RESTRICT,

  CONSTRAINT chk_notifications_title_nonempty
    CHECK (char_length(btrim(title)) > 0),
  CONSTRAINT chk_notifications_body_nonempty
    CHECK (char_length(btrim(body)) > 0)
);

CREATE INDEX IF NOT EXISTS idx_notifications_user_unread_created
  ON public.notifications (user_id, is_read, created_at DESC);

-- -----------------------------------------------------------------------------
-- 6. Enable & FORCE Row Level Security
-- -----------------------------------------------------------------------------
ALTER TABLE public.email_connections          ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.email_connections          FORCE ROW LEVEL SECURITY;

ALTER TABLE public.ingestion_account_mappings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ingestion_account_mappings FORCE ROW LEVEL SECURITY;

ALTER TABLE public.processing_logs            ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.processing_logs            FORCE ROW LEVEL SECURITY;

ALTER TABLE public.quarantine_queue           ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.quarantine_queue           FORCE ROW LEVEL SECURITY;

ALTER TABLE public.notifications              ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.notifications              FORCE ROW LEVEL SECURITY;

-- -----------------------------------------------------------------------------
-- 7. Revoke default & broad privileges (Idempotent cleanup)
-- -----------------------------------------------------------------------------
REVOKE ALL ON TABLE
  public.email_connections,
  public.ingestion_account_mappings,
  public.processing_logs,
  public.quarantine_queue,
  public.notifications
FROM PUBLIC, anon, authenticated;

-- -----------------------------------------------------------------------------
-- 8. Column-Level Least-Privilege Grants for authenticated
--    NOTE: encrypted_token_ref is strictly excluded from authenticated grants.
--    NOTE: processing_logs inserts are performed exclusively by backend Edge
--          Functions using trusted service-role context.
-- -----------------------------------------------------------------------------
GRANT SELECT (
  id,
  user_id,
  provider,
  email_address,
  oauth_scope,
  status,
  last_synced_at,
  created_at,
  updated_at
) ON public.email_connections TO authenticated;

GRANT SELECT,
  INSERT (
    bank_code,
    source_hint,
    target_account_id,
    default_income_category_id,
    default_expense_category_id,
    is_active
  ),
  UPDATE (
    bank_code,
    source_hint,
    target_account_id,
    default_income_category_id,
    default_expense_category_id,
    is_active
  )
ON public.ingestion_account_mappings TO authenticated;

GRANT SELECT ON public.processing_logs TO authenticated;

GRANT SELECT,
  UPDATE (
    review_status,
    reviewed_at
  )
ON public.quarantine_queue TO authenticated;

GRANT SELECT,
  UPDATE (
    is_read
  )
ON public.notifications TO authenticated;

-- -----------------------------------------------------------------------------
-- 9. RLS Policies (Tenant Isolation via auth.uid())
-- -----------------------------------------------------------------------------

-- 9.1 public.email_connections
DROP POLICY IF EXISTS email_connections_select_own ON public.email_connections;
CREATE POLICY email_connections_select_own
  ON public.email_connections
  FOR SELECT
  TO authenticated
  USING (auth.uid() = user_id);

-- 9.2 public.ingestion_account_mappings
DROP POLICY IF EXISTS ingestion_account_mappings_select_own ON public.ingestion_account_mappings;
CREATE POLICY ingestion_account_mappings_select_own
  ON public.ingestion_account_mappings
  FOR SELECT
  TO authenticated
  USING (auth.uid() = user_id);

DROP POLICY IF EXISTS ingestion_account_mappings_insert_own ON public.ingestion_account_mappings;
CREATE POLICY ingestion_account_mappings_insert_own
  ON public.ingestion_account_mappings
  FOR INSERT
  TO authenticated
  WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS ingestion_account_mappings_update_own ON public.ingestion_account_mappings;
CREATE POLICY ingestion_account_mappings_update_own
  ON public.ingestion_account_mappings
  FOR UPDATE
  TO authenticated
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

-- 9.3 public.processing_logs (read-only for authenticated; written by server pipeline)
DROP POLICY IF EXISTS processing_logs_select_own ON public.processing_logs;
CREATE POLICY processing_logs_select_own
  ON public.processing_logs
  FOR SELECT
  TO authenticated
  USING (auth.uid() = user_id);

-- 9.4 public.quarantine_queue
DROP POLICY IF EXISTS quarantine_queue_select_own ON public.quarantine_queue;
CREATE POLICY quarantine_queue_select_own
  ON public.quarantine_queue
  FOR SELECT
  TO authenticated
  USING (auth.uid() = user_id);

DROP POLICY IF EXISTS quarantine_queue_update_own ON public.quarantine_queue;
CREATE POLICY quarantine_queue_update_own
  ON public.quarantine_queue
  FOR UPDATE
  TO authenticated
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

-- 9.5 public.notifications
DROP POLICY IF EXISTS notifications_select_own ON public.notifications;
CREATE POLICY notifications_select_own
  ON public.notifications
  FOR SELECT
  TO authenticated
  USING (auth.uid() = user_id);

DROP POLICY IF EXISTS notifications_update_own ON public.notifications;
CREATE POLICY notifications_update_own
  ON public.notifications
  FOR UPDATE
  TO authenticated
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

COMMIT;
