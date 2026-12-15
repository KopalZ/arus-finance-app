-- =============================================================================
-- Arus — Core Ledger V1 Transactional Security & Accounting Verification Script
-- Execution: Supabase Cloud SQL Editor (privileged postgres session)
-- Behavior:
--   - Wrapped in BEGIN; ... ROLLBACK; so no synthetic test data persists.
--   - Simulates anon & authenticated roles via SET LOCAL ROLE and JWT claims.
--   - Every security & invariant assertion must pass; any failure raises an error.
-- Note:
--   - Section A inserts two temporary rows into auth.users to also verify
--     public.handle_new_user() provisioning atomically inside the rollback.
--   - Run AFTER 01_core_schema.sql, 02_triggers_and_rpc.sql, and 03_rls_and_privileges.sql.
-- =============================================================================

BEGIN;

-- Store temporary IDs cleanly across DO blocks via transaction-local GUCs
SELECT
  pg_catalog.set_config('arus.test_user_a', gen_random_uuid()::text, true),
  pg_catalog.set_config('arus.test_user_b', gen_random_uuid()::text, true);

-- =============================================================================
-- SECTION A: Provisioning & Default Categories Check (as postgres)
-- =============================================================================
DO $$
DECLARE
  v_user_a UUID := pg_catalog.current_setting('arus.test_user_a')::uuid;
  v_user_b UUID := pg_catalog.current_setting('arus.test_user_b')::uuid;
  v_name_a TEXT;
  v_name_b TEXT;
  v_cat_a  INT;
  v_cat_b  INT;
BEGIN
  INSERT INTO auth.users (
    id, instance_id, aud, role, email, encrypted_password,
    email_confirmed_at, raw_app_meta_data, raw_user_meta_data,
    created_at, updated_at
  )
  VALUES
    (
      v_user_a, '00000000-0000-0000-0000-000000000000'::uuid,
      'authenticated', 'authenticated',
      'verify-a-' || v_user_a::text || '@example.test',
      'synthetic-hash-not-for-login',
      pg_catalog.now(),
      '{"provider":"email","providers":["email"]}'::jsonb,
      '{"full_name":"  User Alpha  "}'::jsonb,
      pg_catalog.now(), pg_catalog.now()
    ),
    (
      v_user_b, '00000000-0000-0000-0000-000000000000'::uuid,
      'authenticated', 'authenticated',
      'verify-b-' || v_user_b::text || '@example.test',
      'synthetic-hash-not-for-login',
      pg_catalog.now(),
      '{"provider":"email","providers":["email"]}'::jsonb,
      '{"full_name":" X "}'::jsonb,
      pg_catalog.now(), pg_catalog.now()
    );

  SELECT full_name INTO v_name_a FROM public.profiles WHERE id = v_user_a;
  SELECT full_name INTO v_name_b FROM public.profiles WHERE id = v_user_b;

  IF v_name_a IS DISTINCT FROM 'User Alpha' THEN
    RAISE EXCEPTION 'FAIL A1: User A full_name expected "User Alpha", got %', v_name_a;
  END IF;
  IF v_name_b IS NOT NULL THEN
    RAISE EXCEPTION 'FAIL A2: User B short full_name (" X ") should sanitize to NULL, got %', v_name_b;
  END IF;

  SELECT COUNT(*) INTO v_cat_a FROM public.categories WHERE user_id = v_user_a AND is_default = true;
  SELECT COUNT(*) INTO v_cat_b FROM public.categories WHERE user_id = v_user_b AND is_default = true;

  IF v_cat_a <> 6 OR v_cat_b <> 6 THEN
    RAISE EXCEPTION 'FAIL A3: Expected 6 default categories per user, got A=%, B=%', v_cat_a, v_cat_b;
  END IF;

  RAISE NOTICE 'PASS Section A: Provisioning & 6 default categories verified.';
END $$;

-- =============================================================================
-- SECTION B: Anonymous Role (anon) Must Be Denied All Access
-- =============================================================================
SET LOCAL ROLE anon;
SELECT pg_catalog.set_config('request.jwt.claims', '{"role":"anon"}', true);
SELECT pg_catalog.set_config('request.jwt.claim.role', 'anon', true);
SELECT pg_catalog.set_config('request.jwt.claim.sub', '', true);

DO $$
DECLARE
  v_tbl TEXT;
  v_denied BOOLEAN;
BEGIN
  FOREACH v_tbl IN ARRAY ARRAY[
    'public.profiles',
    'public.accounts',
    'public.categories',
    'public.transactions',
    'public.account_adjustments'
  ]
  LOOP
    v_denied := false;
    BEGIN
      EXECUTE 'SELECT COUNT(*) FROM ' || v_tbl;
    EXCEPTION WHEN insufficient_privilege THEN
      v_denied := true;
    END;
    IF NOT v_denied THEN
      RAISE EXCEPTION 'FAIL B1: anon unexpectedly allowed SELECT on %', v_tbl;
    END IF;
  END LOOP;

  v_denied := false;
  BEGIN
    EXECUTE 'SELECT * FROM public.record_investment_valuation(gen_random_uuid(), 1000, DATE ''2026-01-01'', NULL)';
  EXCEPTION WHEN insufficient_privilege THEN
    v_denied := true;
  END;
  IF NOT v_denied THEN
    RAISE EXCEPTION 'FAIL B2: anon unexpectedly allowed EXECUTE on record_investment_valuation';
  END IF;

  RAISE NOTICE 'PASS Section B: anon denied on all 5 tables and valuation RPC.';
END $$;

RESET ROLE;

-- =============================================================================
-- SECTION C: User A Setup, Privilege Spoofing Rejection, Valuation & Ledger Rules
-- =============================================================================
SET LOCAL ROLE authenticated;

DO $$
DECLARE
  v_user_a UUID := pg_catalog.current_setting('arus.test_user_a')::uuid;
  v_acc_bca UUID;
  v_acc_invest UUID;
  v_acc_cash UUID;
  v_cat_gaji UUID;
  v_cat_makan UUID;
  v_cat_belanja UUID;
  v_tx_hist UUID;
  v_tx_prebaseline UUID;
  v_tx_other UUID;
  v_adj RECORD;
  v_rejected BOOLEAN;
  v_cnt INT;
BEGIN
  -- Act as User A
  PERFORM pg_catalog.set_config(
    'request.jwt.claims',
    json_build_object('sub', v_user_a::text, 'role', 'authenticated')::text,
    true
  );
  PERFORM pg_catalog.set_config('request.jwt.claim.sub', v_user_a::text, true);
  PERFORM pg_catalog.set_config('request.jwt.claim.role', 'authenticated', true);

  -- Lookup User A default categories
  SELECT id INTO STRICT v_cat_gaji
  FROM public.categories
  WHERE user_id = v_user_a AND category_type = 'INCOME' AND name = 'Gaji';

  SELECT id INTO STRICT v_cat_makan
  FROM public.categories
  WHERE user_id = v_user_a AND category_type = 'EXPENSE' AND name = 'Makanan & Minuman';

  SELECT id INTO STRICT v_cat_belanja
  FROM public.categories
  WHERE user_id = v_user_a AND category_type = 'EXPENSE' AND name = 'Belanja';

  -- C1: System column INSERT/UPDATE spoofing must fail with 42501
  v_rejected := false;
  BEGIN
    EXECUTE $sql$
      INSERT INTO public.accounts (user_id, name, account_type)
      VALUES (gen_random_uuid(), 'Spoof', 'BANK')
    $sql$;
  EXCEPTION WHEN insufficient_privilege THEN
    v_rejected := true;
  END;
  IF NOT v_rejected THEN
    RAISE EXCEPTION 'FAIL C1a: INSERT with explicit user_id on accounts should fail (42501).';
  END IF;

  v_rejected := false;
  BEGIN
    EXECUTE $sql$
      INSERT INTO public.categories (user_id, name, category_type, is_default)
      VALUES (auth.uid(), 'Spoof Cat', 'EXPENSE', true)
    $sql$;
  EXCEPTION WHEN insufficient_privilege THEN
    v_rejected := true;
  END;
  IF NOT v_rejected THEN
    RAISE EXCEPTION 'FAIL C1b: INSERT with explicit is_default/user_id on categories should fail (42501).';
  END IF;

  v_rejected := false;
  BEGIN
    EXECUTE $sql$
      INSERT INTO public.transactions (
        transaction_type, amount, transaction_date, description,
        account_id, category_id, deleted_at, deleted_by
      ) VALUES (
        'EXPENSE', 10000, DATE '2026-02-01', 'Spoof',
        gen_random_uuid(), gen_random_uuid(), now(), auth.uid()
      )
    $sql$;
  EXCEPTION WHEN insufficient_privilege THEN
    v_rejected := true;
  END;
  IF NOT v_rejected THEN
    RAISE EXCEPTION 'FAIL C1c: INSERT with deleted_at/deleted_by on transactions should fail (42501).';
  END IF;

  v_rejected := false;
  BEGIN
    EXECUTE $sql$
      INSERT INTO public.account_adjustments (
        user_id, created_by, account_id, adjustment_type,
        amount_delta, effective_date, note
      ) VALUES (
        gen_random_uuid(), gen_random_uuid(), gen_random_uuid(),
        'CORRECTION', 5000, DATE '2026-02-01', 'Spoof'
      )
    $sql$;
  EXCEPTION WHEN insufficient_privilege THEN
    v_rejected := true;
  END;
  IF NOT v_rejected THEN
    RAISE EXCEPTION 'FAIL C1d: INSERT with user_id/created_by on account_adjustments should fail (42501).';
  END IF;

  -- Create User A accounts (clean column list only)
  INSERT INTO public.accounts (name, account_type, institution_name, opening_balance, opening_balance_date)
  VALUES ('BCA Utama', 'BANK', 'BCA', 5000000, DATE '2026-01-01')
  RETURNING id INTO v_acc_bca;

  INSERT INTO public.accounts (name, account_type, institution_name, opening_balance, opening_balance_date)
  VALUES ('Bibit Reksa', 'INVESTMENT', 'Bibit', 1000000, DATE '2026-01-01')
  RETURNING id INTO v_acc_invest;

  INSERT INTO public.accounts (name, account_type, opening_balance, opening_balance_date)
  VALUES ('Dompet Tunai', 'CASH', NULL, NULL)
  RETURNING id INTO v_acc_cash;

  -- Save IDs for User B cross-user tests
  PERFORM pg_catalog.set_config('arus.test_acc_bca', v_acc_bca::text, true);
  PERFORM pg_catalog.set_config('arus.test_acc_invest', v_acc_invest::text, true);
  PERFORM pg_catalog.set_config('arus.test_cat_makan', v_cat_makan::text, true);

  -- Reject UPDATE of immutable system columns
  v_rejected := false;
  BEGIN
    EXECUTE format('UPDATE public.categories SET category_type = ''INCOME'' WHERE id = %L', v_cat_makan);
  EXCEPTION WHEN insufficient_privilege THEN
    v_rejected := true;
  END;
  IF NOT v_rejected THEN
    RAISE EXCEPTION 'FAIL C1e: UPDATE categories.category_type should fail (42501).';
  END IF;

  v_rejected := false;
  BEGIN
    EXECUTE format('UPDATE public.profiles SET base_currency = ''USD'' WHERE id = %L', v_user_a);
  EXCEPTION WHEN insufficient_privilege THEN
    v_rejected := true;
  END;
  IF NOT v_rejected THEN
    RAISE EXCEPTION 'FAIL C1f: UPDATE profiles.base_currency should fail (42501).';
  END IF;

  -- C2: Valuation RPC & direct-INSERT anti-bypass tests
  -- Transfer 2,000,000 from BCA Utama to Bibit Reksa on 2026-02-01 -> Bibit becomes 3,000,000
  INSERT INTO public.transactions (
    transaction_type, amount, transaction_date, description,
    account_id, destination_account_id, source_type
  ) VALUES (
    'TRANSFER', 2000000, DATE '2026-02-01', 'Top up reksa dana',
    v_acc_bca, v_acc_invest, 'MANUAL'
  );

  SELECT * INTO v_adj
  FROM public.record_investment_valuation(v_acc_invest, 3080000, DATE '2026-02-15', 'NAB naik');

  IF v_adj.previous_value <> 3000000 OR v_adj.new_value <> 3080000 OR v_adj.amount_delta <> 80000 THEN
    RAISE EXCEPTION 'FAIL C2a: Unexpected valuation row: prev=%, new=%, delta=%',
      v_adj.previous_value, v_adj.new_value, v_adj.amount_delta;
  END IF;

  -- account_type must now be locked on Bibit Reksa
  v_rejected := false;
  BEGIN
    UPDATE public.accounts SET account_type = 'BANK' WHERE id = v_acc_invest;
  EXCEPTION WHEN raise_exception THEN
    v_rejected := true;
  END;
  IF NOT v_rejected THEN
    RAISE EXCEPTION 'FAIL C2b: account_type change after VALUATION should be rejected.';
  END IF;

  -- Backdated valuation (< 2026-02-15) must be rejected
  v_rejected := false;
  BEGIN
    PERFORM * FROM public.record_investment_valuation(v_acc_invest, 3050000, DATE '2026-02-10', 'Backdated');
  EXCEPTION WHEN raise_exception THEN
    v_rejected := true;
  END;
  IF NOT v_rejected THEN
    RAISE EXCEPTION 'FAIL C2c: Backdated valuation via RPC should be rejected.';
  END IF;

  -- Zero-delta valuation must be rejected
  v_rejected := false;
  BEGIN
    PERFORM * FROM public.record_investment_valuation(v_acc_invest, 3080000, DATE '2026-02-20', 'Zero delta');
  EXCEPTION WHEN raise_exception THEN
    v_rejected := true;
  END;
  IF NOT v_rejected THEN
    RAISE EXCEPTION 'FAIL C2d: Zero-delta valuation should be rejected.';
  END IF;

  -- Valuation with > 2 decimal places must be rejected
  v_rejected := false;
  BEGIN
    PERFORM * FROM public.record_investment_valuation(v_acc_invest, 3090000.123, DATE '2026-02-20', 'Presisi > 2 desimal');
  EXCEPTION WHEN raise_exception THEN
    v_rejected := true;
  END;
  IF NOT v_rejected THEN
    RAISE EXCEPTION 'FAIL C2e: Valuation with > 2 decimal places should be rejected.';
  END IF;

  -- Direct forged VALUATION INSERT bypassing RPC must be rejected
  v_rejected := false;
  BEGIN
    INSERT INTO public.account_adjustments (
      account_id, adjustment_type, amount_delta, effective_date,
      previous_value, new_value, note
    ) VALUES (
      v_acc_invest, 'VALUATION', 500000, DATE '2026-02-20',
      1000000, 1500000, 'Forged direct VALUATION'
    );
  EXCEPTION WHEN raise_exception THEN
    v_rejected := true;
  END;
  IF NOT v_rejected THEN
    RAISE EXCEPTION 'FAIL C2f: Forged direct VALUATION INSERT should be rejected by BEFORE INSERT trigger.';
  END IF;

  -- C3: CORRECTION direct INSERT & append-only checks
  v_rejected := false;
  BEGIN
    INSERT INTO public.account_adjustments (
      account_id, adjustment_type, amount_delta, effective_date, note
    ) VALUES (
      v_acc_bca, 'CORRECTION', -5000, DATE '2026-02-16', '   '
    );
  EXCEPTION WHEN check_violation THEN
    v_rejected := true;
  END;
  IF NOT v_rejected THEN
    RAISE EXCEPTION 'FAIL C3a: CORRECTION with blank note should fail chk_adj_correction_note.';
  END IF;

  INSERT INTO public.account_adjustments (
    account_id, adjustment_type, amount_delta, effective_date, note
  ) VALUES (
    v_acc_bca, 'CORRECTION', -5000, DATE '2026-02-16', 'Biaya admin tertinggal'
  );

  -- Append-only: UPDATE/DELETE on account_adjustments must fail
  v_rejected := false;
  BEGIN
    EXECUTE 'UPDATE public.account_adjustments SET note = ''Edited''';
  EXCEPTION WHEN insufficient_privilege THEN
    v_rejected := true;
  END;
  IF NOT v_rejected THEN
    RAISE EXCEPTION 'FAIL C3b: UPDATE on account_adjustments should fail (append-only).';
  END IF;

  v_rejected := false;
  BEGIN
    EXECUTE 'DELETE FROM public.account_adjustments';
  EXCEPTION WHEN insufficient_privilege THEN
    v_rejected := true;
  END;
  IF NOT v_rejected THEN
    RAISE EXCEPTION 'FAIL C3c: DELETE on account_adjustments should fail (append-only).';
  END IF;

  -- Unknown-balance account cannot receive CORRECTION
  v_rejected := false;
  BEGIN
    INSERT INTO public.account_adjustments (
      account_id, adjustment_type, amount_delta, effective_date, note
    ) VALUES (
      v_acc_cash, 'CORRECTION', 10000, DATE '2026-02-16', 'Belum ada saldo awal'
    );
  EXCEPTION WHEN raise_exception THEN
    v_rejected := true;
  END;
  IF NOT v_rejected THEN
    RAISE EXCEPTION 'FAIL C3d: CORRECTION on unknown-balance account should fail.';
  END IF;

  -- C4: TR-5.1-03 Opening balance NULL -> known initialization & post-baseline lock
  INSERT INTO public.transactions (
    transaction_type, amount, transaction_date, description,
    account_id, category_id
  ) VALUES (
    'EXPENSE', 25000, DATE '2026-02-10', 'Parkir sebelum baseline',
    v_acc_cash, v_cat_makan
  )
  RETURNING id INTO v_tx_prebaseline;

  -- First-time NULL -> 0 initialization must SUCCEED
  UPDATE public.accounts
  SET opening_balance = 0, opening_balance_date = DATE '2026-02-15'
  WHERE id = v_acc_cash;

  -- Subsequent change after baseline is known & history exists must FAIL
  v_rejected := false;
  BEGIN
    UPDATE public.accounts
    SET opening_balance = 100000
    WHERE id = v_acc_cash;
  EXCEPTION WHEN raise_exception THEN
    v_rejected := true;
  END;
  IF NOT v_rejected THEN
    RAISE EXCEPTION 'FAIL C4: Subsequent opening_balance edit after history exists should fail.';
  END IF;

  -- C5: Soft delete, OD-5.1-07 per-column edit preservation, & restore guards
  INSERT INTO public.transactions (
    transaction_type, amount, transaction_date, description,
    account_id, category_id
  ) VALUES (
    'EXPENSE', 45000, DATE '2026-02-20', 'Makan siang',
    v_acc_bca, v_cat_makan
  )
  RETURNING id INTO v_tx_hist;

  INSERT INTO public.transactions (
    transaction_type, amount, transaction_date, description,
    account_id, category_id
  ) VALUES (
    'EXPENSE', 75000, DATE '2026-02-21', 'Belanja rutin',
    v_acc_bca, v_cat_belanja
  )
  RETURNING id INTO v_tx_other;

  -- Deactivate 'Makanan & Minuman'
  UPDATE public.categories SET is_active = false WHERE id = v_cat_makan;

  -- New transaction with inactive category must fail
  v_rejected := false;
  BEGIN
    INSERT INTO public.transactions (
      transaction_type, amount, transaction_date, description,
      account_id, category_id
    ) VALUES (
      'EXPENSE', 15000, DATE '2026-02-22', 'Kopi',
      v_acc_bca, v_cat_makan
    );
  EXCEPTION WHEN raise_exception THEN
    v_rejected := true;
  END;
  IF NOT v_rejected THEN
    RAISE EXCEPTION 'FAIL C5a: INSERT with inactive category should fail.';
  END IF;

  -- Editing existing historical tx while KEEPING same inactive category must SUCCEED
  UPDATE public.transactions
  SET description = 'Makan siang koreksi deskripsi', amount = 48000
  WHERE id = v_tx_hist;

  -- Switching a DIFFERENT tx onto that inactive category must FAIL
  v_rejected := false;
  BEGIN
    UPDATE public.transactions
    SET category_id = v_cat_makan
    WHERE id = v_tx_other;
  EXCEPTION WHEN raise_exception THEN
    v_rejected := true;
  END;
  IF NOT v_rejected THEN
    RAISE EXCEPTION 'FAIL C5b: Switching active transaction onto inactive category should fail.';
  END IF;

  -- Soft-delete + content mutation simultaneously must FAIL
  v_rejected := false;
  BEGIN
    UPDATE public.transactions
    SET deleted_at = pg_catalog.now(), deletion_reason = 'Test', amount = 99999
    WHERE id = v_tx_hist;
  EXCEPTION WHEN raise_exception THEN
    v_rejected := true;
  END;
  IF NOT v_rejected THEN
    RAISE EXCEPTION 'FAIL C5c: Soft-delete changing payload columns simultaneously should fail.';
  END IF;

  -- Clean soft-delete must succeed & populate deleted_by
  UPDATE public.transactions
  SET deleted_at = pg_catalog.now(), deletion_reason = 'Duplikat'
  WHERE id = v_tx_hist;

  SELECT COUNT(*) INTO v_cnt
  FROM public.transactions
  WHERE id = v_tx_hist AND deleted_at IS NOT NULL AND deleted_by = v_user_a;
  IF v_cnt <> 1 THEN
    RAISE EXCEPTION 'FAIL C5d: Soft-delete did not set deleted_by = auth.uid().';
  END IF;

  -- Restore while category is still inactive must FAIL
  v_rejected := false;
  BEGIN
    UPDATE public.transactions
    SET deleted_at = NULL
    WHERE id = v_tx_hist;
  EXCEPTION WHEN raise_exception THEN
    v_rejected := true;
  END;
  IF NOT v_rejected THEN
    RAISE EXCEPTION 'FAIL C5e: Restore while category is inactive should fail.';
  END IF;

  -- Reactivate category, then restore must SUCCEED and clear deleted_by/deletion_reason
  UPDATE public.categories SET is_active = true WHERE id = v_cat_makan;
  UPDATE public.transactions SET deleted_at = NULL WHERE id = v_tx_hist;

  SELECT COUNT(*) INTO v_cnt
  FROM public.transactions
  WHERE id = v_tx_hist AND deleted_at IS NULL AND deleted_by IS NULL AND deletion_reason IS NULL;
  IF v_cnt <> 1 THEN
    RAISE EXCEPTION 'FAIL C5f: Restore did not clear deleted_by and deletion_reason.';
  END IF;

  -- Soft-delete pre-baseline transaction first
  UPDATE public.transactions
  SET deleted_at = pg_catalog.now(), deletion_reason = 'Hapus lama'
  WHERE id = v_tx_prebaseline;

  -- Restore while simultaneously modifying transaction_date or amount must FAIL
  v_rejected := false;
  BEGIN
    UPDATE public.transactions
    SET deleted_at = NULL, transaction_date = DATE '2026-02-16', amount = 30000
    WHERE id = v_tx_prebaseline;
  EXCEPTION WHEN raise_exception THEN
    v_rejected := true;
  END;
  IF NOT v_rejected THEN
    RAISE EXCEPTION 'FAIL C5g: Restore changing transaction_date or amount simultaneously must fail.';
  END IF;

  -- Pre-baseline soft-deleted transaction cannot be restored (TR-5.1-03)
  v_rejected := false;
  BEGIN
    UPDATE public.transactions
    SET deleted_at = NULL
    WHERE id = v_tx_prebaseline;
  EXCEPTION WHEN raise_exception THEN
    v_rejected := true;
  END;
  IF NOT v_rejected THEN
    RAISE EXCEPTION 'FAIL C5h: Restoring pre-baseline transaction (< opening_balance_date) must fail.';
  END IF;

  RAISE NOTICE 'PASS Section C: Spoofing, Valuation RPC, TR-5.1-03, Soft-Delete, & Restore verified.';
END $$;

-- =============================================================================
-- SECTION D: Cross-User Isolation & Composite FK Verification (User B)
-- =============================================================================
DO $$
DECLARE
  v_user_b UUID := pg_catalog.current_setting('arus.test_user_b')::uuid;
  v_a_bca UUID := pg_catalog.current_setting('arus.test_acc_bca')::uuid;
  v_a_invest UUID := pg_catalog.current_setting('arus.test_acc_invest')::uuid;
  v_a_cat_makan UUID := pg_catalog.current_setting('arus.test_cat_makan')::uuid;
  v_b_jago UUID;
  v_b_cat_makan UUID;
  v_visible_cnt INT;
  v_rejected BOOLEAN;
BEGIN
  -- Act as User B
  PERFORM pg_catalog.set_config(
    'request.jwt.claims',
    json_build_object('sub', v_user_b::text, 'role', 'authenticated')::text,
    true
  );
  PERFORM pg_catalog.set_config('request.jwt.claim.sub', v_user_b::text, true);
  PERFORM pg_catalog.set_config('request.jwt.claim.role', 'authenticated', true);

  SELECT COUNT(*) INTO v_visible_cnt FROM public.accounts;
  IF v_visible_cnt <> 0 THEN
    RAISE EXCEPTION 'FAIL D1: User B sees % accounts belonging to another user.', v_visible_cnt;
  END IF;

  SELECT COUNT(*) INTO v_visible_cnt FROM public.transactions;
  IF v_visible_cnt <> 0 THEN
    RAISE EXCEPTION 'FAIL D2: User B sees % transactions belonging to another user.', v_visible_cnt;
  END IF;

  -- Create User B's own account & resolve User B's own category
  INSERT INTO public.accounts (name, account_type, institution_name, opening_balance, opening_balance_date)
  VALUES ('Jago B', 'BANK', 'Bank Jago', 0, DATE '2026-01-01')
  RETURNING id INTO v_b_jago;

  SELECT id INTO STRICT v_b_cat_makan
  FROM public.categories
  WHERE user_id = v_user_b AND category_type = 'EXPENSE' AND name = 'Makanan & Minuman';

  -- Cross-user account reference must fail
  v_rejected := false;
  BEGIN
    INSERT INTO public.transactions (
      transaction_type, amount, transaction_date, description,
      account_id, category_id
    ) VALUES (
      'EXPENSE', 10000, DATE '2026-02-25', 'Cross-user account attempt',
      v_a_bca, v_b_cat_makan
    );
  EXCEPTION WHEN raise_exception OR foreign_key_violation THEN
    v_rejected := true;
  END;
  IF NOT v_rejected THEN
    RAISE EXCEPTION 'FAIL D3: User B inserted transaction referencing User A account.';
  END IF;

  -- Cross-user category reference must fail
  v_rejected := false;
  BEGIN
    INSERT INTO public.transactions (
      transaction_type, amount, transaction_date, description,
      account_id, category_id
    ) VALUES (
      'EXPENSE', 10000, DATE '2026-02-25', 'Cross-user category attempt',
      v_b_jago, v_a_cat_makan
    );
  EXCEPTION WHEN raise_exception OR foreign_key_violation THEN
    v_rejected := true;
  END;
  IF NOT v_rejected THEN
    RAISE EXCEPTION 'FAIL D4: User B inserted transaction referencing User A category.';
  END IF;

  -- Cross-user valuation RPC must fail
  v_rejected := false;
  BEGIN
    PERFORM * FROM public.record_investment_valuation(v_a_invest, 9999999, DATE '2026-02-25', 'Cross-user RPC');
  EXCEPTION WHEN raise_exception THEN
    v_rejected := true;
  END;
  IF NOT v_rejected THEN
    RAISE EXCEPTION 'FAIL D5: User B executed valuation RPC on User A account.';
  END IF;

  RAISE NOTICE 'PASS Section D: Multi-user RLS isolation & composite FK ownership verified.';
END $$;

RESET ROLE;

-- Always roll back synthetic verification data cleanly
ROLLBACK;

-- =============================================================================
-- HELPER REFERENCE ONLY (COMMENTED OUT): Ordered Restricted User Deletion
-- Because domain tables & audit FKs enforce ON DELETE RESTRICT, deleting a
-- real user cleanly via admin/maintenance requires removing child ledger rows
-- in dependency order before deleting from auth.users (which cascades profiles).
-- Never execute inside production without explicit backup and user consent.
-- =============================================================================
/*
BEGIN;
  -- Replace with target UUID:
  -- \set target_user_id '00000000-0000-0000-0000-000000000000'
  DELETE FROM public.account_adjustments WHERE user_id = '<target_user_id>';
  DELETE FROM public.transactions        WHERE user_id = '<target_user_id>';
  DELETE FROM public.accounts            WHERE user_id = '<target_user_id>';
  DELETE FROM public.categories          WHERE user_id = '<target_user_id>';
  -- Cascades public.profiles(id) via ON DELETE CASCADE:
  DELETE FROM auth.users                 WHERE id      = '<target_user_id>';
COMMIT;
*/
