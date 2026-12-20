-- =============================================================================
-- Arus — AI Financial Advisor Usage Quota & Monthly Insight Cache (Stage 6)
-- Execution: Supabase Cloud SQL Editor (PostgreSQL 15+) after 03_rls_and_privileges.sql
-- Notes:
--   - Does NOT modify 01_core_schema.sql .. 05_ingestion_lineage.sql.
--   - Tracks daily per-user Gemini API usage for rate limiting (default 15/day).
--   - Caches structured monthly insights per (user_id, period_month) to avoid
--     unnecessary API consumption on dashboard reloads.
--   - Enables and FORCEs Row Level Security scoped strictly to auth.uid().
-- =============================================================================

BEGIN;

-- -----------------------------------------------------------------------------
-- 1. public.ai_advisor_usage
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.ai_advisor_usage (
  id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id    UUID NOT NULL DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE CASCADE,
  usage_date DATE NOT NULL,
  mode       TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),

  CONSTRAINT chk_ai_usage_mode
    CHECK (mode IN ('insight', 'chat'))
);

CREATE INDEX IF NOT EXISTS idx_ai_advisor_usage_user_date
  ON public.ai_advisor_usage (user_id, usage_date);

-- -----------------------------------------------------------------------------
-- 2. public.ai_monthly_insights
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.ai_monthly_insights (
  user_id      UUID NOT NULL DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE CASCADE,
  period_month TEXT NOT NULL,
  payload      JSONB NOT NULL,
  updated_at   TIMESTAMPTZ NOT NULL DEFAULT now(),

  CONSTRAINT pk_ai_monthly_insights
    PRIMARY KEY (user_id, period_month),
  CONSTRAINT chk_ai_insights_period_month
    CHECK (period_month ~ '^\d{4}-(0[1-9]|1[0-2])$')
);

DROP TRIGGER IF EXISTS trg_ai_monthly_insights_updated_at ON public.ai_monthly_insights;
CREATE TRIGGER trg_ai_monthly_insights_updated_at
  BEFORE UPDATE ON public.ai_monthly_insights
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at();

-- -----------------------------------------------------------------------------
-- 3. Enable & FORCE Row Level Security
-- -----------------------------------------------------------------------------
ALTER TABLE public.ai_advisor_usage    ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ai_advisor_usage    FORCE ROW LEVEL SECURITY;

ALTER TABLE public.ai_monthly_insights ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ai_monthly_insights FORCE ROW LEVEL SECURITY;

-- -----------------------------------------------------------------------------
-- 4. Revoke broad defaults & grant least-privilege column access
-- -----------------------------------------------------------------------------
REVOKE ALL ON TABLE
  public.ai_advisor_usage,
  public.ai_monthly_insights
FROM PUBLIC, anon, authenticated;

GRANT SELECT,
  INSERT (usage_date, mode)
ON public.ai_advisor_usage TO authenticated;

GRANT SELECT,
  INSERT (period_month, payload),
  UPDATE (payload)
ON public.ai_monthly_insights TO authenticated;

-- -----------------------------------------------------------------------------
-- 5. RLS Policies (Tenant Isolation via auth.uid())
-- -----------------------------------------------------------------------------
DROP POLICY IF EXISTS ai_advisor_usage_select_own ON public.ai_advisor_usage;
CREATE POLICY ai_advisor_usage_select_own
  ON public.ai_advisor_usage
  FOR SELECT
  TO authenticated
  USING (auth.uid() = user_id);

DROP POLICY IF EXISTS ai_advisor_usage_insert_own ON public.ai_advisor_usage;
CREATE POLICY ai_advisor_usage_insert_own
  ON public.ai_advisor_usage
  FOR INSERT
  TO authenticated
  WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS ai_monthly_insights_select_own ON public.ai_monthly_insights;
CREATE POLICY ai_monthly_insights_select_own
  ON public.ai_monthly_insights
  FOR SELECT
  TO authenticated
  USING (auth.uid() = user_id);

DROP POLICY IF EXISTS ai_monthly_insights_insert_own ON public.ai_monthly_insights;
CREATE POLICY ai_monthly_insights_insert_own
  ON public.ai_monthly_insights
  FOR INSERT
  TO authenticated
  WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS ai_monthly_insights_update_own ON public.ai_monthly_insights;
CREATE POLICY ai_monthly_insights_update_own
  ON public.ai_monthly_insights
  FOR UPDATE
  TO authenticated
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

COMMIT;
