-- =============================================================================
-- Arus — Core Ledger V1 Triggers, Shared Locking, Provisioning, and RPC (Stage 2)
-- Execution: Supabase Cloud SQL Editor (PostgreSQL 15+) after 01_core_schema.sql
-- Notes:
--   - All functions set search_path = '' and use schema-qualified references.
--   - Shared row locking on public.accounts uses ORDER BY id ASC FOR UPDATE
--     across transactions, account_adjustments, and record_investment_valuation.
--   - record_investment_valuation uses SECURITY INVOKER and inserts only the
--     7 columns granted to authenticated.
-- =============================================================================

BEGIN;

-- -----------------------------------------------------------------------------
-- 1. Shared updated_at trigger function (4 mutable tables only)
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.set_updated_at()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  NEW.updated_at := pg_catalog.now();
  RETURN NEW;
END;
$$;

-- -----------------------------------------------------------------------------
-- 2. public.profiles BEFORE UPDATE guard
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.profiles_before_update()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  IF NEW.id IS DISTINCT FROM OLD.id THEN
    RAISE EXCEPTION 'Kolom id pada profil tidak dapat diubah.';
  END IF;
  IF NEW.base_currency IS DISTINCT FROM OLD.base_currency THEN
    RAISE EXCEPTION 'Mata uang dasar tidak dapat diubah pada V1.';
  END IF;
  IF NEW.created_at IS DISTINCT FROM OLD.created_at THEN
    RAISE EXCEPTION 'Kolom created_at pada profil tidak dapat diubah.';
  END IF;

  IF NEW.full_name IS NOT NULL THEN
    NEW.full_name := pg_catalog.btrim(NEW.full_name);
    IF pg_catalog.char_length(NEW.full_name) = 0 THEN
      NEW.full_name := NULL;
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_profiles_01_guard ON public.profiles;
CREATE TRIGGER trg_profiles_01_guard
  BEFORE UPDATE ON public.profiles
  FOR EACH ROW
  EXECUTE FUNCTION public.profiles_before_update();

DROP TRIGGER IF EXISTS trg_profiles_02_updated_at ON public.profiles;
CREATE TRIGGER trg_profiles_02_updated_at
  BEFORE UPDATE ON public.profiles
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at();

-- -----------------------------------------------------------------------------
-- 3. public.accounts BEFORE UPDATE guard (TR-5.1-03 & account_type lock)
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.accounts_before_update()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  IF NEW.id IS DISTINCT FROM OLD.id THEN
    RAISE EXCEPTION 'Kolom id pada rekening tidak dapat diubah.';
  END IF;
  IF NEW.user_id IS DISTINCT FROM OLD.user_id THEN
    RAISE EXCEPTION 'Kepemilikan user_id pada rekening tidak dapat diubah.';
  END IF;
  IF NEW.currency IS DISTINCT FROM OLD.currency THEN
    RAISE EXCEPTION 'Mata uang rekening tidak dapat diubah pada V1.';
  END IF;
  IF NEW.created_at IS DISTINCT FROM OLD.created_at THEN
    RAISE EXCEPTION 'Kolom created_at pada rekening tidak dapat diubah.';
  END IF;

  -- Lock account_type once VALUATION adjustments exist
  IF NEW.account_type IS DISTINCT FROM OLD.account_type THEN
    IF EXISTS (
      SELECT 1
      FROM public.account_adjustments a
      WHERE a.account_id = OLD.id
        AND a.adjustment_type = 'VALUATION'
    ) THEN
      RAISE EXCEPTION 'Jenis rekening tidak dapat diubah karena sudah memiliki riwayat valuasi investasi.';
    END IF;
  END IF;

  -- TR-5.1-03: Allow first-time baseline initialization (NULL -> known >= 0).
  -- Once opening_balance is known, disallow subsequent edits if any ledger
  -- entry exists (active OR soft-deleted transactions, or any adjustment).
  IF OLD.opening_balance IS NOT NULL
     AND (
       NEW.opening_balance IS DISTINCT FROM OLD.opening_balance
       OR NEW.opening_balance_date IS DISTINCT FROM OLD.opening_balance_date
     ) THEN
    IF EXISTS (
      SELECT 1
      FROM public.transactions t
      WHERE t.account_id = OLD.id
         OR t.destination_account_id = OLD.id
    ) OR EXISTS (
      SELECT 1
      FROM public.account_adjustments a
      WHERE a.account_id = OLD.id
    ) THEN
      RAISE EXCEPTION 'Saldo awal dan tanggal saldo awal terkunci karena rekening sudah memiliki riwayat transaksi atau penyesuaian.';
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_accounts_01_guard ON public.accounts;
CREATE TRIGGER trg_accounts_01_guard
  BEFORE UPDATE ON public.accounts
  FOR EACH ROW
  EXECUTE FUNCTION public.accounts_before_update();

DROP TRIGGER IF EXISTS trg_accounts_02_updated_at ON public.accounts;
CREATE TRIGGER trg_accounts_02_updated_at
  BEFORE UPDATE ON public.accounts
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at();

-- -----------------------------------------------------------------------------
-- 4. public.categories BEFORE UPDATE guard
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.categories_before_update()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  IF NEW.id IS DISTINCT FROM OLD.id THEN
    RAISE EXCEPTION 'Kolom id pada kategori tidak dapat diubah.';
  END IF;
  IF NEW.user_id IS DISTINCT FROM OLD.user_id THEN
    RAISE EXCEPTION 'Kepemilikan user_id pada kategori tidak dapat diubah.';
  END IF;
  IF NEW.category_type IS DISTINCT FROM OLD.category_type THEN
    RAISE EXCEPTION 'Jenis kategori tidak dapat diubah setelah dibuat.';
  END IF;
  IF NEW.is_default IS DISTINCT FROM OLD.is_default THEN
    RAISE EXCEPTION 'Status is_default pada kategori tidak dapat diubah.';
  END IF;
  IF NEW.created_at IS DISTINCT FROM OLD.created_at THEN
    RAISE EXCEPTION 'Kolom created_at pada kategori tidak dapat diubah.';
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_categories_01_guard ON public.categories;
CREATE TRIGGER trg_categories_01_guard
  BEFORE UPDATE ON public.categories
  FOR EACH ROW
  EXECUTE FUNCTION public.categories_before_update();

DROP TRIGGER IF EXISTS trg_categories_02_updated_at ON public.categories;
CREATE TRIGGER trg_categories_02_updated_at
  BEFORE UPDATE ON public.categories
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at();

-- -----------------------------------------------------------------------------
-- 5. public.transactions BEFORE INSERT / UPDATE (TG_OP branching + shared lock)
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.transactions_before_insert_or_update()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = ''
AS $$
DECLARE
  v_actor         UUID;
  v_lock_ids      UUID[];
  v_src_acc       RECORD;
  v_dst_acc       RECORD;
  v_cat           RECORD;
BEGIN
  v_actor := auth.uid();
  IF v_actor IS NULL THEN
    RAISE EXCEPTION 'Sesi autentikasi diperlukan untuk mengubah transaksi.';
  END IF;

  IF TG_OP = 'INSERT' THEN
    -- Server-controlled identity & audit metadata (never reads OLD on INSERT)
    NEW.user_id := v_actor;
    NEW.created_at := pg_catalog.now();
    NEW.updated_at := NEW.created_at;
    NEW.deleted_at := NULL;
    NEW.deleted_by := NULL;
    NEW.deletion_reason := NULL;

    -- Shared deterministic account lock (ORDER BY id ASC FOR UPDATE)
    SELECT pg_catalog.array_agg(s.acc_id ORDER BY s.acc_id ASC)
    INTO v_lock_ids
    FROM (
      SELECT DISTINCT u.acc_id
      FROM pg_catalog.unnest(ARRAY[NEW.account_id, NEW.destination_account_id]) AS u(acc_id)
      WHERE u.acc_id IS NOT NULL
    ) s;

    IF v_lock_ids IS NOT NULL THEN
      PERFORM 1
      FROM public.accounts a
      WHERE a.id = ANY(v_lock_ids)
      ORDER BY a.id ASC
      FOR UPDATE;
    END IF;

    -- Source / primary account must belong to user and be active
    SELECT a.user_id, a.is_active
    INTO v_src_acc
    FROM public.accounts a
    WHERE a.id = NEW.account_id AND a.user_id = NEW.user_id;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'Rekening tidak ditemukan atau bukan milik pengguna.';
    END IF;
    IF NOT v_src_acc.is_active THEN
      RAISE EXCEPTION 'Rekening nonaktif tidak dapat digunakan untuk transaksi baru.';
    END IF;

    -- Destination account (for TRANSFER) must belong to user and be active
    IF NEW.destination_account_id IS NOT NULL THEN
      SELECT a.user_id, a.is_active
      INTO v_dst_acc
      FROM public.accounts a
      WHERE a.id = NEW.destination_account_id AND a.user_id = NEW.user_id;

      IF NOT FOUND THEN
        RAISE EXCEPTION 'Rekening tujuan tidak ditemukan atau bukan milik pengguna.';
      END IF;
      IF NOT v_dst_acc.is_active THEN
        RAISE EXCEPTION 'Rekening tujuan nonaktif tidak dapat digunakan untuk transaksi baru.';
      END IF;
    END IF;

    -- Category (for INCOME / EXPENSE) must belong to user, match type, and be active
    IF NEW.category_id IS NOT NULL THEN
      SELECT c.user_id, c.category_type, c.is_active
      INTO v_cat
      FROM public.categories c
      WHERE c.id = NEW.category_id AND c.user_id = NEW.user_id;

      IF NOT FOUND OR v_cat.category_type <> NEW.transaction_type THEN
        RAISE EXCEPTION 'Kategori tidak ditemukan, bukan milik pengguna, atau tidak sesuai jenis transaksi.';
      END IF;
      IF NOT v_cat.is_active THEN
        RAISE EXCEPTION 'Kategori nonaktif tidak dapat digunakan untuk transaksi baru.';
      END IF;
    END IF;

    RETURN NEW;

  ELSIF TG_OP = 'UPDATE' THEN
    -- Shared deterministic account lock across OLD and NEW accounts
    SELECT pg_catalog.array_agg(s.acc_id ORDER BY s.acc_id ASC)
    INTO v_lock_ids
    FROM (
      SELECT DISTINCT u.acc_id
      FROM pg_catalog.unnest(ARRAY[
        OLD.account_id,
        OLD.destination_account_id,
        NEW.account_id,
        NEW.destination_account_id
      ]) AS u(acc_id)
      WHERE u.acc_id IS NOT NULL
    ) s;

    IF v_lock_ids IS NOT NULL THEN
      PERFORM 1
      FROM public.accounts a
      WHERE a.id = ANY(v_lock_ids)
      ORDER BY a.id ASC
      FOR UPDATE;
    END IF;

    -- Immutable system fields
    IF NEW.id IS DISTINCT FROM OLD.id THEN
      RAISE EXCEPTION 'Kolom id pada transaksi tidak dapat diubah.';
    END IF;
    IF NEW.user_id IS DISTINCT FROM OLD.user_id THEN
      RAISE EXCEPTION 'Kepemilikan user_id pada transaksi tidak dapat diubah.';
    END IF;
    IF NEW.source_type IS DISTINCT FROM OLD.source_type THEN
      RAISE EXCEPTION 'Kolom source_type pada transaksi tidak dapat diubah.';
    END IF;
    IF NEW.created_at IS DISTINCT FROM OLD.created_at THEN
      RAISE EXCEPTION 'Kolom created_at pada transaksi tidak dapat diubah.';
    END IF;

    -- Lifecycle Branch 1: Already soft-deleted -> remain deleted (disallowed)
    IF OLD.deleted_at IS NOT NULL AND NEW.deleted_at IS NOT NULL THEN
      RAISE EXCEPTION 'Transaksi yang sudah dihapus tidak dapat diedit sebelum dipulihkan.';
    END IF;

    -- Lifecycle Branch 2: Active -> Soft-deleted
    IF OLD.deleted_at IS NULL AND NEW.deleted_at IS NOT NULL THEN
      IF NEW.transaction_type IS DISTINCT FROM OLD.transaction_type
         OR NEW.amount IS DISTINCT FROM OLD.amount
         OR NEW.transaction_date IS DISTINCT FROM OLD.transaction_date
         OR NEW.description IS DISTINCT FROM OLD.description
         OR NEW.account_id IS DISTINCT FROM OLD.account_id
         OR NEW.destination_account_id IS DISTINCT FROM OLD.destination_account_id
         OR NEW.category_id IS DISTINCT FROM OLD.category_id
         OR NEW.payment_method IS DISTINCT FROM OLD.payment_method
         OR NEW.notes IS DISTINCT FROM OLD.notes THEN
        RAISE EXCEPTION 'Penghapusan transaksi tidak boleh mengubah data isi transaksi secara bersamaan.';
      END IF;

      NEW.deleted_at := pg_catalog.now();
      NEW.deleted_by := v_actor;
      RETURN NEW;
    END IF;

    -- Lifecycle Branch 3: Soft-deleted -> Restored (must preserve content, use active entities & valid post-baseline date)
    IF OLD.deleted_at IS NOT NULL AND NEW.deleted_at IS NULL THEN
      IF NEW.transaction_type IS DISTINCT FROM OLD.transaction_type
         OR NEW.amount IS DISTINCT FROM OLD.amount
         OR NEW.transaction_date IS DISTINCT FROM OLD.transaction_date
         OR NEW.description IS DISTINCT FROM OLD.description
         OR NEW.account_id IS DISTINCT FROM OLD.account_id
         OR NEW.destination_account_id IS DISTINCT FROM OLD.destination_account_id
         OR NEW.category_id IS DISTINCT FROM OLD.category_id
         OR NEW.payment_method IS DISTINCT FROM OLD.payment_method
         OR NEW.notes IS DISTINCT FROM OLD.notes THEN
        RAISE EXCEPTION 'Pemulihan transaksi tidak boleh mengubah data isi transaksi secara bersamaan.';
      END IF;

      NEW.deleted_by := NULL;
      NEW.deletion_reason := NULL;

      SELECT a.user_id, a.is_active, a.opening_balance_date
      INTO v_src_acc
      FROM public.accounts a
      WHERE a.id = NEW.account_id AND a.user_id = NEW.user_id;

      IF NOT FOUND THEN
        RAISE EXCEPTION 'Rekening tidak ditemukan atau bukan milik pengguna.';
      END IF;
      IF NOT v_src_acc.is_active THEN
        RAISE EXCEPTION 'Transaksi tidak dapat dipulihkan karena rekening masih nonaktif.';
      END IF;
      IF v_src_acc.opening_balance_date IS NOT NULL
         AND NEW.transaction_date < v_src_acc.opening_balance_date THEN
        RAISE EXCEPTION 'Transaksi sebelum tanggal saldo awal rekening tidak dapat dipulihkan ke ledger aktif.';
      END IF;

      IF NEW.destination_account_id IS NOT NULL THEN
        SELECT a.user_id, a.is_active, a.opening_balance_date
        INTO v_dst_acc
        FROM public.accounts a
        WHERE a.id = NEW.destination_account_id AND a.user_id = NEW.user_id;

        IF NOT FOUND THEN
          RAISE EXCEPTION 'Rekening tujuan tidak ditemukan atau bukan milik pengguna.';
        END IF;
        IF NOT v_dst_acc.is_active THEN
          RAISE EXCEPTION 'Transaksi tidak dapat dipulihkan karena rekening tujuan masih nonaktif.';
        END IF;
        IF v_dst_acc.opening_balance_date IS NOT NULL
           AND NEW.transaction_date < v_dst_acc.opening_balance_date THEN
          RAISE EXCEPTION 'Transaksi sebelum tanggal saldo awal rekening tujuan tidak dapat dipulihkan ke ledger aktif.';
        END IF;
      END IF;

      IF NEW.category_id IS NOT NULL THEN
        SELECT c.user_id, c.category_type, c.is_active
        INTO v_cat
        FROM public.categories c
        WHERE c.id = NEW.category_id AND c.user_id = NEW.user_id;

        IF NOT FOUND OR v_cat.category_type <> NEW.transaction_type THEN
          RAISE EXCEPTION 'Kategori tidak ditemukan atau tidak sesuai jenis transaksi.';
        END IF;
        IF NOT v_cat.is_active THEN
          RAISE EXCEPTION 'Transaksi tidak dapat dipulihkan karena kategori masih nonaktif.';
        END IF;
      END IF;

      RETURN NEW;
    END IF;

    -- Lifecycle Branch 4: Active -> Active (per-column historical preservation per OD-5.1-07)
    NEW.deleted_by := NULL;
    NEW.deletion_reason := NULL;

    IF NEW.account_id IS DISTINCT FROM OLD.account_id THEN
      SELECT a.user_id, a.is_active
      INTO v_src_acc
      FROM public.accounts a
      WHERE a.id = NEW.account_id AND a.user_id = NEW.user_id;

      IF NOT FOUND THEN
        RAISE EXCEPTION 'Rekening baru tidak ditemukan atau bukan milik pengguna.';
      END IF;
      IF NOT v_src_acc.is_active THEN
        RAISE EXCEPTION 'Rekening nonaktif tidak dapat dipilih sebagai rekening baru saat mengubah transaksi.';
      END IF;
    END IF;

    IF NEW.destination_account_id IS NOT NULL
       AND NEW.destination_account_id IS DISTINCT FROM OLD.destination_account_id THEN
      SELECT a.user_id, a.is_active
      INTO v_dst_acc
      FROM public.accounts a
      WHERE a.id = NEW.destination_account_id AND a.user_id = NEW.user_id;

      IF NOT FOUND THEN
        RAISE EXCEPTION 'Rekening tujuan baru tidak ditemukan atau bukan milik pengguna.';
      END IF;
      IF NOT v_dst_acc.is_active THEN
        RAISE EXCEPTION 'Rekening tujuan nonaktif tidak dapat dipilih sebagai rekening baru saat mengubah transaksi.';
      END IF;
    END IF;

    IF NEW.category_id IS NOT NULL
       AND (
         NEW.category_id IS DISTINCT FROM OLD.category_id
         OR NEW.transaction_type IS DISTINCT FROM OLD.transaction_type
       ) THEN
      SELECT c.user_id, c.category_type, c.is_active
      INTO v_cat
      FROM public.categories c
      WHERE c.id = NEW.category_id AND c.user_id = NEW.user_id;

      IF NOT FOUND OR v_cat.category_type <> NEW.transaction_type THEN
        RAISE EXCEPTION 'Kategori baru tidak ditemukan atau tidak sesuai jenis transaksi.';
      END IF;
      IF NOT v_cat.is_active THEN
        RAISE EXCEPTION 'Kategori nonaktif tidak dapat dipilih sebagai kategori baru saat mengubah transaksi.';
      END IF;
    END IF;

    RETURN NEW;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_transactions_01_guard ON public.transactions;
CREATE TRIGGER trg_transactions_01_guard
  BEFORE INSERT OR UPDATE ON public.transactions
  FOR EACH ROW
  EXECUTE FUNCTION public.transactions_before_insert_or_update();

DROP TRIGGER IF EXISTS trg_transactions_02_updated_at ON public.transactions;
CREATE TRIGGER trg_transactions_02_updated_at
  BEFORE UPDATE ON public.transactions
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at();

-- -----------------------------------------------------------------------------
-- 6. public.account_adjustments BEFORE INSERT (direct INSERT & RPC guard)
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.account_adjustments_before_insert()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = ''
AS $$
DECLARE
  v_actor          UUID;
  v_acc            RECORD;
  v_tx_net         NUMERIC(20,2);
  v_adj_net        NUMERIC(20,2);
  v_prev           NUMERIC(20,2);
  v_has_subsequent BOOLEAN;
BEGIN
  v_actor := auth.uid();
  IF v_actor IS NULL THEN
    RAISE EXCEPTION 'Sesi autentikasi diperlukan untuk mencatat penyesuaian rekening.';
  END IF;

  -- Server-forced ownership and audit metadata
  NEW.user_id := v_actor;
  NEW.created_by := v_actor;
  NEW.created_at := pg_catalog.now();

  IF NEW.amount_delta IS NULL OR NEW.amount_delta = 0 THEN
    RAISE EXCEPTION 'Nilai amount_delta penyesuaian tidak boleh nol.';
  END IF;

  -- Lock account row
  SELECT a.user_id, a.account_type, a.is_active, a.opening_balance, a.opening_balance_date
  INTO v_acc
  FROM public.accounts a
  WHERE a.id = NEW.account_id
  FOR UPDATE;

  IF NOT FOUND OR v_acc.user_id <> NEW.user_id THEN
    RAISE EXCEPTION 'Rekening tidak ditemukan atau bukan milik pengguna.';
  END IF;
  IF NOT v_acc.is_active THEN
    RAISE EXCEPTION 'Rekening nonaktif tidak dapat menerima penyesuaian saldo.';
  END IF;
  IF v_acc.opening_balance IS NULL OR v_acc.opening_balance_date IS NULL THEN
    RAISE EXCEPTION 'Penyesuaian hanya dapat dicatat pada rekening yang memiliki saldo awal diketahui.';
  END IF;
  IF NEW.effective_date < v_acc.opening_balance_date THEN
    RAISE EXCEPTION 'Tanggal efektif penyesuaian tidak boleh lebih awal dari tanggal saldo awal rekening.';
  END IF;

  -- Anti-bypass invariant checks for VALUATION (direct PostgREST INSERT or RPC)
  IF NEW.adjustment_type = 'VALUATION' THEN
    IF v_acc.account_type <> 'INVESTMENT' THEN
      RAISE EXCEPTION 'Penyesuaian VALUATION hanya berlaku untuk rekening bertipe INVESTMENT.';
    END IF;

    SELECT
      EXISTS (
        SELECT 1
        FROM public.transactions t
        WHERE t.user_id = NEW.user_id
          AND t.deleted_at IS NULL
          AND (t.account_id = NEW.account_id OR t.destination_account_id = NEW.account_id)
          AND t.transaction_date > NEW.effective_date
      )
      OR
      EXISTS (
        SELECT 1
        FROM public.account_adjustments a
        WHERE a.user_id = NEW.user_id
          AND a.account_id = NEW.account_id
          AND a.effective_date > NEW.effective_date
      )
    INTO v_has_subsequent;

    IF v_has_subsequent THEN
      RAISE EXCEPTION 'Backdated valuation ditolak karena sudah ada transaksi atau penyesuaian setelah tanggal efektif tersebut.';
    END IF;

    SELECT coalesce(SUM(
      CASE
        WHEN t.transaction_type = 'INCOME' AND t.account_id = NEW.account_id THEN t.amount
        WHEN t.transaction_type = 'EXPENSE' AND t.account_id = NEW.account_id THEN -t.amount
        WHEN t.transaction_type = 'TRANSFER' AND t.destination_account_id = NEW.account_id THEN t.amount
        WHEN t.transaction_type = 'TRANSFER' AND t.account_id = NEW.account_id THEN -t.amount
        ELSE 0
      END
    ), 0)
    INTO v_tx_net
    FROM public.transactions t
    WHERE t.user_id = NEW.user_id
      AND t.deleted_at IS NULL
      AND (t.account_id = NEW.account_id OR t.destination_account_id = NEW.account_id)
      AND t.transaction_date >= v_acc.opening_balance_date
      AND t.transaction_date <= NEW.effective_date;

    SELECT coalesce(SUM(a.amount_delta), 0)
    INTO v_adj_net
    FROM public.account_adjustments a
    WHERE a.user_id = NEW.user_id
      AND a.account_id = NEW.account_id
      AND a.effective_date >= v_acc.opening_balance_date
      AND a.effective_date <= NEW.effective_date;

    v_prev := v_acc.opening_balance + v_tx_net + v_adj_net;

    IF NEW.previous_value IS DISTINCT FROM v_prev THEN
      RAISE EXCEPTION 'Nilai previous_value (%) tidak sesuai dengan saldo ledger as-of tanggal efektif (%).',
        NEW.previous_value, v_prev;
    END IF;
    IF NEW.new_value IS NULL OR NEW.new_value < 0 THEN
      RAISE EXCEPTION 'Nilai new_value valuasi investasi wajib >= 0.';
    END IF;
    IF NEW.amount_delta IS DISTINCT FROM (NEW.new_value - v_prev) THEN
      RAISE EXCEPTION 'Nilai amount_delta tidak konsisten dengan selisih new_value - previous_value.';
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_account_adjustments_01_guard ON public.account_adjustments;
CREATE TRIGGER trg_account_adjustments_01_guard
  BEFORE INSERT ON public.account_adjustments
  FOR EACH ROW
  EXECUTE FUNCTION public.account_adjustments_before_insert();

-- -----------------------------------------------------------------------------
-- 7. RPC: public.record_investment_valuation
--    SECURITY INVOKER, SET search_path = '', inserts ONLY the 7 granted columns.
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.record_investment_valuation(
  p_account_id     UUID,
  p_new_value      NUMERIC(20,2),
  p_effective_date DATE,
  p_note           TEXT DEFAULT NULL
)
RETURNS public.account_adjustments
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
  v_actor          UUID;
  v_acc            RECORD;
  v_has_subsequent BOOLEAN;
  v_tx_net         NUMERIC(20,2);
  v_adj_net        NUMERIC(20,2);
  v_prev           NUMERIC(20,2);
  v_delta          NUMERIC(20,2);
  v_inserted       public.account_adjustments;
BEGIN
  v_actor := auth.uid();
  IF v_actor IS NULL THEN
    RAISE EXCEPTION 'Sesi autentikasi diperlukan untuk mencatat valuasi investasi.';
  END IF;
  IF p_new_value IS NULL OR p_new_value < 0 THEN
    RAISE EXCEPTION 'Nilai valuasi investasi baru wajib >= 0.';
  END IF;
  IF p_new_value <> pg_catalog.round(p_new_value, 2) THEN
    RAISE EXCEPTION 'Nilai valuasi investasi maksimal memiliki 2 angka desimal.';
  END IF;
  IF p_effective_date IS NULL THEN
    RAISE EXCEPTION 'Tanggal efektif valuasi wajib diisi.';
  END IF;

  -- Lock target account row atomically (visible via RLS to owner)
  SELECT a.id, a.user_id, a.account_type, a.is_active, a.opening_balance, a.opening_balance_date
  INTO v_acc
  FROM public.accounts a
  WHERE a.id = p_account_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Rekening investasi tidak ditemukan atau bukan milik pengguna.';
  END IF;
  IF NOT v_acc.is_active THEN
    RAISE EXCEPTION 'Rekening investasi nonaktif tidak dapat menerima valuasi baru.';
  END IF;
  IF v_acc.account_type <> 'INVESTMENT' THEN
    RAISE EXCEPTION 'Valuasi investasi hanya dapat dicatat pada rekening bertipe INVESTMENT.';
  END IF;
  IF v_acc.opening_balance IS NULL OR v_acc.opening_balance_date IS NULL THEN
    RAISE EXCEPTION 'Rekening investasi harus memiliki saldo awal yang diketahui sebelum valuasi dicatat.';
  END IF;
  IF p_effective_date < v_acc.opening_balance_date THEN
    RAISE EXCEPTION 'Tanggal efektif valuasi tidak boleh lebih awal dari tanggal saldo awal rekening.';
  END IF;

  SELECT
    EXISTS (
      SELECT 1
      FROM public.transactions t
      WHERE t.user_id = v_actor
        AND t.deleted_at IS NULL
        AND (t.account_id = p_account_id OR t.destination_account_id = p_account_id)
        AND t.transaction_date > p_effective_date
    )
    OR
    EXISTS (
      SELECT 1
      FROM public.account_adjustments a
      WHERE a.user_id = v_actor
        AND a.account_id = p_account_id
        AND a.effective_date > p_effective_date
    )
  INTO v_has_subsequent;

  IF v_has_subsequent THEN
    RAISE EXCEPTION 'Valuasi backdated ditolak karena terdapat transaksi atau penyesuaian setelah tanggal efektif.';
  END IF;

  SELECT coalesce(SUM(
    CASE
      WHEN t.transaction_type = 'INCOME' AND t.account_id = p_account_id THEN t.amount
      WHEN t.transaction_type = 'EXPENSE' AND t.account_id = p_account_id THEN -t.amount
      WHEN t.transaction_type = 'TRANSFER' AND t.destination_account_id = p_account_id THEN t.amount
      WHEN t.transaction_type = 'TRANSFER' AND t.account_id = p_account_id THEN -t.amount
      ELSE 0
    END
  ), 0)
  INTO v_tx_net
  FROM public.transactions t
  WHERE t.user_id = v_actor
    AND t.deleted_at IS NULL
    AND (t.account_id = p_account_id OR t.destination_account_id = p_account_id)
    AND t.transaction_date >= v_acc.opening_balance_date
    AND t.transaction_date <= p_effective_date;

  SELECT coalesce(SUM(a.amount_delta), 0)
  INTO v_adj_net
  FROM public.account_adjustments a
  WHERE a.user_id = v_actor
    AND a.account_id = p_account_id
    AND a.effective_date >= v_acc.opening_balance_date
    AND a.effective_date <= p_effective_date;

  v_prev := v_acc.opening_balance + v_tx_net + v_adj_net;
  v_delta := p_new_value - v_prev;

  IF v_delta = 0 THEN
    RAISE EXCEPTION 'Nilai valuasi baru sama dengan nilai tercatat saat ini; perubahan nol tidak perlu dicatat.';
  END IF;

  -- Column list strictly matches authenticated column-level GRANT INSERT
  INSERT INTO public.account_adjustments (
    account_id,
    adjustment_type,
    amount_delta,
    effective_date,
    previous_value,
    new_value,
    note
  )
  VALUES (
    p_account_id,
    'VALUATION',
    v_delta,
    p_effective_date,
    v_prev,
    p_new_value,
    NULLIF(pg_catalog.btrim(p_note), '')
  )
  RETURNING * INTO v_inserted;

  RETURN v_inserted;
END;
$$;

-- -----------------------------------------------------------------------------
-- 8. Default user provisioning trigger on auth.users (OD-5.1-08)
--    Creates 1 profile + 6 canonical categories matching INITIAL_MOCK_CATEGORIES.
--    Any failure aborts user creation atomically.
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_raw_name  TEXT;
  v_full_name TEXT;
BEGIN
  v_raw_name := pg_catalog.btrim(coalesce(NEW.raw_user_meta_data ->> 'full_name', ''));
  IF pg_catalog.char_length(v_raw_name) >= 2 THEN
    v_full_name := v_raw_name;
  ELSE
    v_full_name := NULL;
  END IF;

  INSERT INTO public.profiles (id, full_name, base_currency)
  VALUES (NEW.id, v_full_name, 'IDR');

  INSERT INTO public.categories (user_id, name, category_type, is_default, is_active)
  VALUES
    (NEW.id, 'Gaji', 'INCOME', true, true),
    (NEW.id, 'Pendapatan Lepas', 'INCOME', true, true),
    (NEW.id, 'Makanan & Minuman', 'EXPENSE', true, true),
    (NEW.id, 'Transportasi', 'EXPENSE', true, true),
    (NEW.id, 'Belanja', 'EXPENSE', true, true),
    (NEW.id, 'Tagihan', 'EXPENSE', true, true);

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;
CREATE TRIGGER on_auth_user_created
  AFTER INSERT ON auth.users
  FOR EACH ROW
  EXECUTE FUNCTION public.handle_new_user();

COMMIT;
