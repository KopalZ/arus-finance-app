# ARUS --- PROJECT CONTEXT & HANDOFF DOCUMENT

**Purpose:** This document is a portable project brief for continuing
Arus with another AI assistant (including Gemini) if the current
assistant is unavailable or reaches a usage limit.

**Last updated:** 9 December 2026\
**Project name:** Arus\
**Current phase:** Step 5.2.1 --- Frontend Step 1--4 complete (Indonesian UI, pure accounting engine, async mock services); Step 5.1 database/RLS design finalized; Supabase client initialized (`src/lib/supabase.ts`), live Auth/SQL/Gmail not yet connected at runtime

------------------------------------------------------------------------

## 1. How to use this document

Read this document before proposing changes or writing code. Treat it as
the current project handoff, but verify the actual repository before
modifying anything.

The user works with Antigravity. The preferred workflow is:

1.  Discuss and agree on architecture or product decisions first.
2.  Provide a precise, self-contained Antigravity prompt when
    implementation is ready.
3.  The user runs the prompt in Antigravity.
4.  The user shares the execution summary, relevant files, errors, and
    screenshots.
5.  Review the result critically before moving to the next phase.

Do not assume Antigravity actually changed a file just because a prompt
requested it. Verify its report and, where possible, inspect the
repository.

### Communication preferences

-   Communicate in Indonesian by default.
-   Explain technical concepts in beginner-friendly language without
    being condescending.
-   Be practical, structured, and direct.
-   Avoid unnecessary complexity and avoid rushing into implementation
    before decisions are settled.
-   When supplying code, explain where it goes and what it does.
-   When supplying an Antigravity prompt, make it detailed, copy-ready,
    and explicit about constraints.
-   Do not address the user by their account name.
-   Do not claim something is production-ready merely because
    TypeScript, lint, and build pass.

------------------------------------------------------------------------

## 2. Product vision

Arus is intended to become a real, deployable, multi-user personal
finance transaction recorder --- not merely a research demo.

Users should eventually be able to: - Register and sign in. - Record
income and expenses manually. - Manage transaction categories. - View
balances, cash flow, dashboards, and reports. - Search, filter, sort,
edit, and delete transactions. - Export transaction records to CSV. -
Manage profile and preferences. - Optionally connect supported email
accounts for automatic transaction extraction.

A person should be able to use the core application without connecting
Gmail. Gmail automation is an optional integration, not a prerequisite
for using Arus.

The application is also intended to be usable by friends, lecturers, and
other invited or public beta users in the future. Avoid architecture
that assumes only one hardcoded owner account.

### Core product distinction

-   **Core application:** manual finance ledger and reporting.
-   **Research contribution:** extraction, normalization, validation,
    deduplication, and structured storage of bank transaction data from
    notification emails.
-   The dashboard is an application feature; it is not the central
    research contribution.

------------------------------------------------------------------------

## 3. Research context

Temporary research title:

**Perancangan dan Evaluasi Pipeline Ekstraksi, Normalisasi, dan Validasi
Data Transaksi Berbasis Aturan pada Email Notifikasi Perbankan Menuju
Basis Data Terstruktur**

English:

**Design and Evaluation of a Rule-Based Pipeline for Extracting,
Normalizing, and Validating Banking Transaction Data from Notification
Emails into a Structured Database**

The research focuses on: - Rule-based parsing of multiple bank
notification email templates. - Extracting transaction fields. -
Normalizing dates, amounts, transaction types, descriptions, and related
fields. - Validating extracted records. - Quarantining incomplete or
ambiguous records for review. - Deduplicating/rejecting repeated
messages or transactions. - Persisting structured transaction records.

Possible evaluation dimensions: - Field-level precision, recall, and
F1. - Normalization consistency. - Data completeness and quarantine
rate. - Duplicate detection/rejection performance. - Aggregation error
after processing.

Do not claim research novelty without a literature review.

### Transaction classifications

The pipeline should distinguish: - `INFLOW` - `OUTFLOW` -
`NON_TRANSACTION` - `NEEDS_REVIEW`

Important: - A bank not sending an email notification is not an
extraction failure. - The system cannot ingest a message that the bank
never sends. - Do not assume every bank or e-wallet sends notifications
for every transaction. - Some notifications may be push notifications
only. - Do not silently classify every bank email as a transaction.

Gmail API polling is the initial planned source. `.eml` import, CSV
import, and Android notification capture may be considered as separate
providers/supplementary sources later. If Android notifications become a
core research source, the research scope must be revised accordingly.

------------------------------------------------------------------------

## 4. Technology decisions

### Frontend

-   React
-   TypeScript with strict mode
-   Vite
-   Tailwind CSS
-   React Router
-   lucide-react for icons
-   Recharts for charts

Visual direction: - Professional, clean finance SaaS. - Light theme
initially. - Clear visual hierarchy and consistent spacing. - Responsive
desktop and mobile layouts. - Use lucide-react icons consistently; do
not use emoji as interface icons. - Avoid generic AI-generated dashboard
aesthetics, excessive gradients, and unnecessary decoration. - Keep the
existing design direction unless inspection reveals a real usability
problem.

### Backend/platform target

-   Supabase Auth
-   Supabase PostgreSQL
-   Supabase Edge Functions
-   Supabase Cron for scheduled Gmail synchronization
-   GitHub for source control

Supabase is a managed cloud platform using PostgreSQL. The database
engine is PostgreSQL; Supabase adds managed hosting and related services
such as authentication, APIs, and functions.

Because the user's laptop has limited RAM (8 GB), prefer a hosted
Supabase development project initially rather than requiring a heavy
local Docker-based Supabase stack.

### Deployment direction

-   Cloudflare Pages or Netlify are suitable options for a Vite static
    frontend.
-   Netlify is familiar from the user's earlier project.
-   Vercel is more naturally suited to Next.js; do not assume it is the
    only or best choice for this Vite application.
-   Select hosting after the project structure and backend integration
    are ready.

------------------------------------------------------------------------

## 5. Architecture decisions --- preserve these

The user explicitly wants the system to be flexible enough that future
external Gmail automation can be enabled without rewriting the
application.

### Authentication separation

There are two distinct OAuth/authentication concerns:

1.  **Supabase Auth** identifies the person who has an Arus account.
2.  **Google OAuth** grants Arus permission to access a user's Gmail
    account.

Do not conflate these identities or flows.

Use the internal Supabase user UUID as the canonical application
identity. Do not use a Gmail address as the primary user ID.

### Gmail integration isolation

Keep Gmail-specific concerns isolated behind provider/adapter modules.

The processing pipeline must not depend directly on OAuth implementation
details. Separate: - OAuth authorization/callback/token lifecycle. -
Gmail API client/provider. - Message retrieval. - Parsing. -
Normalization. - Validation. - Deduplication/idempotency. -
Persistence/repository logic.

This should make it possible to add other input providers later without
rewriting the core processing pipeline.

### Credentials and security

-   Gmail access and refresh tokens must remain server-side.
-   Never expose OAuth tokens to the frontend.
-   Encrypt stored credentials at rest using a backend-managed
    encryption key stored in secret environment configuration.
-   Use Gmail API read-only scope (`gmail.readonly`) for the planned
    initial integration.
-   Never trust a `user_id` supplied by the frontend.
-   Derive the authenticated user from a verified Supabase JWT on the
    backend.
-   Enforce Row Level Security (RLS) for user-owned data.
-   Feature flags and authorization policies must be checked
    server-side. Hiding a button in React is not security.

### Multi-user data model direction

Potential tables (subject to schema design and review): - `profiles` -
`email_connections` - `transactions` - `email_sync_logs` -
`processing_logs` - `review_queue` - `bank_templates`

Every user-owned record should have a `user_id` linked to the Supabase
Auth user UUID, with appropriate RLS policies.

`email_connections` should support multiple connections per user and
include fields such as: - `id` - `user_id` - `provider` -
`provider_account_email` - encrypted access/refresh tokens (server-side
only) - granted scopes - connection status - connected timestamp

Transactions may include an optional `email_connection_id` when they
originate from a connected email account.

Design idempotency/deduplication deliberately. A Gmail message ID can be
a useful source identifier, but decide and enforce the correct
uniqueness constraints in the database. Avoid duplicate processing when
scheduled sync retries.

### Suggested backend module structure

This is a target direction, not a claim that these folders already
exist:

``` text
modules/
  auth/
  users/
  transactions/
  integrations/
    oauth/
    gmail/
      gmail.provider.ts
      gmail.client.ts
      gmail.types.ts
      integration.service.ts
  processing/
    parser/
    normalizer/
    validator/
    deduplicator/
repositories/
config/
shared/
```

Keep the architecture proportionate. Do not create unnecessary
abstractions before they solve a real need, but preserve the boundaries
above.

------------------------------------------------------------------------

## 6. Google OAuth rollout and policy constraints

The user wants future external Gmail connections to be possible.
Therefore:

-   Do not use Google OAuth **Personal** user type/mode if it would
    permanently bind the app to one user and prevent transition to
    External.
-   The planned initial approach is Google OAuth **External** in
    Testing, with the owner's Google account added as an authorized test
    user.
-   Gmail `gmail.readonly` is a restricted scope.
-   In External Testing, refresh tokens for non-basic scopes can expire
    after seven days. The user may need to reauthorize during this
    testing stage.
-   Google recommends separate Google Cloud projects for testing and
    production.
-   Production/public access may require OAuth verification and,
    depending on the restricted-scope use and server-side handling, a
    security assessment.
-   Do not tell the user that changing a config flag bypasses Google's
    verification or security requirements.
-   Keep test and production credentials, redirect URIs, and
    configuration separate.

A future rollout may be: 1. External OAuth Testing with authorized test
accounts. 2. Limited beta, with server-side feature flags and
authorization policies. 3. Separate production Google Cloud
project/client. 4. Complete required Google verification/security steps
before broad public rollout.

These requirements can change. Verify current Google documentation
before implementation or launch decisions.

------------------------------------------------------------------------

## 7. Current Implementation Status (Updated through Step 5.2.1)

The frontend ledger (`Step 1` through `Step 4`) and Supabase client configuration (`Step 5.2.1`) are complete, while database/Auth/service runtime wiring remains backed by in-memory mock services (`AppStateContext`) until subsequent Step 5.2 stages are executed.

No live Supabase Auth session, live PostgreSQL persistence, live RLS enforcement, or Gmail extraction pipeline exists at runtime yet.

### Implemented Stack

-   React 19 + TypeScript strict (`tsconfig.app.json`) + Vite 8
-   Tailwind CSS v4 + `@fontsource/inter`
-   React Router v7 (`src/app/router.tsx`)
-   `lucide-react` + Recharts
-   `@supabase/supabase-js` (`^2.120.0`, added in Step 5.2.1)
-   Vitest (`^5.1.2`) for accounting domain and async service unit tests

### Implemented Pages & Core Modules

-   **Auth UI Prototypes (Client-only):** `LoginPage` (`/login`), `RegisterPage` (`/register`) --- still demo/mock flows without Supabase Auth.
-   **Ledger & Reporting:** `DashboardPage` (`/app/dashboard`), `TransactionsPage` (`/app/transactions`), `ReportsPage` (`/app/reports`), `SettingsPage` (`/app/settings`).
-   **Step 1 & 1.5 --- Pure Accounting Engine (`src/domain/accounting/`):**
    -   `calculations.ts`, `validation.ts`, `date.ts`, `types.ts`.
    -   BigInt integer-cent arithmetic (`toCents` / `fromCents`, scale 100) compatible with PostgreSQL `NUMERIC(20,2)` up to `MAX_SAFE_MONETARY_AMOUNT = 90_071_992_547_409.91`.
-   **Step 2 & 2.1 --- Async Mock Service Layer & Data Migration:**
    -   Promise-based interfaces and mock services in `src/services/`: `accountService.ts`, `categoryService.ts`, `transactionService.ts`, `adjustmentService.ts`, consuming `src/data/mockData.ts`.
-   **Step 3 --- Account Management UI:**
    -   `src/pages/AccountsPage.tsx` (`/app/accounts`), `AccountDialog.tsx`, `ConfirmAccountStatusDialog.tsx`, `ValuationDialog.tsx`, `InvestmentHistoryModal.tsx`.
    -   Supports 5 asset types (`CASH`, `BANK`, `E_WALLET`, `INVESTMENT`, `OTHER`), distinguishes `openingBalance: null` (`BALANCE_UNKNOWN` / `"Belum diatur"`) vs `0` (`KNOWN`), non-destructive `deactivate`/`reactivate`, `VALUATION` adjustment recording with live `previewValuation()`, and blocks backdated valuation when `hasSubsequentEntries = true`.
-   **Step 4 --- Category Management UI:**
    -   `src/pages/CategoriesPage.tsx` (`/app/categories`), `CategoryDialog.tsx`, `ConfirmCategoryStatusDialog.tsx`.
    -   Supports `INCOME` and `EXPENSE` categories, rejects `TRANSFER` as a category type, enforces case-insensitive uniqueness per `(userId, categoryType)`, implements `reactivate(id)`, preserves historical category references & report breakdowns when deactivated, and implements `preservedCategoryId` in `validation.ts` / `TransactionDialog.tsx` (`preservedAccountId` for historical edits on deactivated accounts is designed/scheduled for Step 5.2 Tahap 9).
-   **Step 5.1 --- Finalized Database & Security Architecture (Docs Only, No SQL Executed Yet):**
    -   `docs/ARUS_DATABASE_SCHEMA.md`, `docs/ARUS_RLS_SECURITY_DESIGN.md`, `docs/ARUS_SUPABASE_MIGRATION_PLAN.md`.
    -   Separates 5 Core Ledger V1 tables (`profiles`, `accounts`, `categories`, `transactions`, `account_adjustments`) from Gmail tables/columns (`email_connections`, `transaction_sources`, `processing_logs`, `email_connection_id`), which are deferred to the Gmail integration phase.
    -   Enforces cross-table ownership and type integrity via composite foreign keys (`accounts(user_id, id)` and `categories(user_id, id, category_type)` with `MATCH SIMPLE`), column-level `GRANT INSERT` & `GRANT UPDATE` privileges, shared `SELECT ... FOR UPDATE` account locking triggers with `TG_OP` branching and deterministic `ORDER BY id ASC` ordering, `record_investment_valuation` RPC (`SECURITY INVOKER`) paired with anti-bypass `BEFORE INSERT` trigger on `account_adjustments`, `handle_new_user()` provisioning trigger (`AFTER INSERT ON auth.users`, `SECURITY DEFINER`, `SET search_path = ''`, schema-qualified names, restricted `EXECUTE`), opening balance transition rule `TR-5.1-03` (`NULL -> known` allowed with pre-baseline exclusion and pre-baseline restore rejection; subsequent edits locked once baseline is known if history exists), append-only `account_adjustments` (no `deleted_at` or `updated_at`), and finalized `Restricted User Deletion` for V1 (`profiles.id -> auth.users.id` `ON DELETE CASCADE`; child domain/financial/audit FKs `ON DELETE RESTRICT`).
-   **Step 5.2.1 --- Supabase Client Setup:**
    -   Installed `@supabase/supabase-js` (`^2.120.0`).
    -   Created centralized client in `src/lib/supabase.ts` (`getSupabaseClient()`, `validateSupabaseEnv()`, `isSupabaseConfigured()`) using `VITE_SUPABASE_URL` and `VITE_SUPABASE_PUBLISHABLE_KEY` (explicitly rejecting `sb_secret_` / `service_role` keys) and typed env declarations in `src/vite-env.d.ts`.

### Latest Verification Metrics

-   **Vitest (`npm test` / `vitest run`):** **4 test files / 28 test cases passing** (0 failed, 0 skipped), running against pure domain logic and in-memory mock services:
    -   `src/domain/accounting/__tests__/accounting.test.ts`: **16 tests**
    -   `src/services/__tests__/services.test.ts`: **4 tests**
    -   `src/services/__tests__/accountManagement.test.ts`: **4 tests** (covering 12 Step 3 scenarios)
    -   `src/services/__tests__/categoryManagement.test.ts`: **4 tests** (covering 12 Step 4 scenarios)
-   **Static Checks (verified after Step 5.2.1):**
    -   `npx tsc -b --noEmit` --- passed, 0 errors.
    -   `npm run lint` (`eslint .`) --- passed, 0 errors and 0 warnings.
    -   `npm run build` (`tsc -b && vite build`) --- passed.

### Explicit Current Runtime Boundaries

-   **Supabase Auth (`LoginPage` / `RegisterPage` / `ProtectedRoute`):** Not yet implemented at runtime; login/registration are still local client prototypes.
-   **Live PostgreSQL Schema, RLS, & `Supabase*Service`:** Not yet deployed to Supabase Cloud; `AppStateContext` still reads from `Mock*Service` + `mockData.ts`.
-   **5-Stage Gmail Email Pipeline & Token Encryption:** Not yet implemented (`PHASE_1_FEATURES.gmailIntegrationEnabled = false`, `gmailRolloutStage = "disabled"`). No real bank notification email dataset or parser benchmark metrics exist in the repository yet.

------------------------------------------------------------------------

## 8. Visual Inspection & Responsive Status

### Historical Phase 1 Baseline (7 December 2026)

Earlier desktop screenshots were captured during Phase 1 (before Step 2--4 localization, accounting migration, and mobile polish). Several findings from that initial review have since been addressed in code:
-   UI copy across dashboard, transactions, reports, accounts, categories, and settings has been localized to Bahasa Indonesia.
-   Duplicate transaction-add triggers, savings-rate labeling (`Rasio tabungan`), opening-balance semantics (`BALANCE_UNKNOWN` vs `0`), and mobile layout padding/overflow fixes were addressed in Steps 2--4.
-   **Pending Browser Verification:** Live Chrome DevTools visual inspection on Steps 3--4 (`1440x900`, `768x1024`, `390x844`, `360x800`) could not run on the local host due to missing Chrome `DevToolsActivePort`; manual browser QA should still confirm live responsive rendering when remote debugging or manual browser review is available.

------------------------------------------------------------------------

## 9. Recommended Implementation Roadmap (Current Position)

Follow `docs/ARUS_SUPABASE_MIGRATION_PLAN.md` (no Docker, no local database):

### Completed
-   **Steps 1--4:** Domain engine, mock data & async services, Indonesian UI, Accounts & Valuation UI, Categories UI.
-   **Step 5.0--5.1:** Backend readiness audit, finalized schema/RLS/security architecture docs, and GitHub private checkpoint (`KopalZ/arus-finance-app`, branch `main`).
-   **Step 5.2.1:** `@supabase/supabase-js` installation and `src/lib/supabase.ts` client setup.

### Next Up --- Step 5.2 (Supabase Cloud Core Ledger & Auth)
-   Apply 5-table schema, constraints, triggers, RPC (`record_investment_valuation`), and RLS policies via Supabase Cloud SQL Editor (Stages 1--3 of migration plan).
-   Implement `AuthContext` + `ProtectedRoute`, service registry (`src/services/index.ts`), and `Supabase*Service` migrations for `CategoryService`, `AccountService`, `TransactionService`, and `AdjustmentService`, including `preservedAccountId`, retiring `archive()`, and locking `account_adjustments` against deletion.
-   Verify multi-user RLS isolation, `INSERT` system-column spoofing rejection (`42501`), concurrency/anti-deadlock tests, and full Auth flows (including Email Confirmation before external testing/production).

### Future --- Gmail Integration & Production Hardening
-   Add `email_connections`, `transaction_sources`, `processing_logs`, `email_connection_id`, and Google OAuth External Testing (`gmail.readonly`) with server-side encrypted token storage.
-   Build the decoupled 5-stage pipeline (retrieval, rule-based parser, normalizer, validator, deduplicator, and quarantine/review queue) and evaluate against real bank email datasets.
-   Deploy frontend SPA to Cloudflare Pages connected to a separate Supabase Cloud production project.

------------------------------------------------------------------------

## 10. Important implementation guardrails

-   Do not start Gmail integration before manual transactions and user
    isolation work.
-   Do not put Gmail API calls or secrets in frontend code.
-   Do not use localStorage/session state as the final source of truth
    for real user financial data.
-   Do not rely on frontend-only feature flags for security.
-   Do not trust user IDs supplied by clients.
-   Do not assume that TypeScript/lint/build passing means business
    logic is correct.
-   Do not silently discard malformed or ambiguous email records; route
    them to review where appropriate.
-   Do not treat absent bank emails as parser failures.
-   Do not claim all banks support email notifications.
-   Do not hardcode one owner's email throughout business logic.
-   Do not use Google OAuth Personal mode if the goal is future external
    users.
-   Do not overengineer the initial version or add abstractions without
    a concrete purpose.
-   Preserve working behavior when refactoring; run typecheck, lint,
    tests, and build after changes.

------------------------------------------------------------------------

## 11. What the next assistant should do first

1.  Read this handoff along with `docs/ARUS_DATABASE_SCHEMA.md`, `docs/ARUS_RLS_SECURITY_DESIGN.md`, and `docs/ARUS_SUPABASE_MIGRATION_PLAN.md`.
2.  Inspect `git status` and the current workspace before making assumptions.
3.  Proceed sequentially through `ARUS_SUPABASE_MIGRATION_PLAN.md` (next: Supabase Cloud SQL schema, RLS/privileges, `AuthContext` + `ProtectedRoute`, service registry, and `Supabase*Service` migrations).
4.  Never use Docker or local Supabase database stacks, and never place `service_role` / `sb_secret_` keys in frontend code.
5.  Do not jump straight to Gmail OAuth until the Supabase Core Ledger V1 and multi-user RLS isolation tests pass.
6.  If a major architecture decision is needed, explain options and trade-offs in Indonesian before asking the user to choose.
7.  When writing Antigravity prompts, include scope, files/areas to inspect, non-goals, acceptance criteria, and required verification commands.

------------------------------------------------------------------------

## 12. Quick project summary

**Arus is a multi-user personal finance ledger with optional Gmail-based transaction automation.** The core app must work without Gmail. The research contribution is a modular rule-based pipeline that extracts, normalizes, validates, deduplicates, and stores transaction data from bank notification emails. As of **Step 5.2.1**, the frontend accounting engine (`src/domain/accounting/`), UI for Dasbor/Transaksi/Rekening & Akun/Kategori/Laporan/Pengaturan, and async mock services (`src/services/`) are complete and passing **28/28 Vitest tests** (`tsc`, `eslint`, and `vite build` also pass). The Step 5.1 Supabase PostgreSQL schema and RLS security architecture are finalized in `docs/`, and `@supabase/supabase-js` (`src/lib/supabase.ts`) is installed and configured, while live Supabase Auth, SQL/RLS execution, real PostgreSQL services, and the Gmail extraction pipeline are not yet implemented at runtime.
