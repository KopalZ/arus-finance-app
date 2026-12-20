# Arus — Governed Multi-User Personal Finance Ledger & Rule-Based Banking Email Pipeline

![React](https://img.shields.io/badge/React-19-149ECA?logo=react&logoColor=white)
![TypeScript](https://img.shields.io/badge/TypeScript-5.9_(strict)-3178C6?logo=typescript&logoColor=white)
![Vite](https://img.shields.io/badge/Vite-8.4-646CFF?logo=vite&logoColor=white)
![Supabase](https://img.shields.io/badge/Supabase-PostgreSQL_15+_RLS-3FCF8E?logo=supabase&logoColor=white)
![Cloudflare Pages](https://img.shields.io/badge/Deploy-Cloudflare_Pages-F38020?logo=cloudflarepages&logoColor=white)
![Vitest](https://img.shields.io/badge/Vitest-73%2F73_Passed-6E9F18?logo=vitest&logoColor=white)

**Arus** is a multi-user personal finance ledger and accounting-integrity web application built around strict PostgreSQL Row Level Security, deterministic pure-TypeScript balance computation, and a governed 5-stage rule-based email ingestion pipeline for Indonesian banking notifications (Bank Jago & QRIS).

> **Note:** The product name **Arus** is centralized in `src/config/brand.ts` for easy rebranding.

---

## Live Demo & Preview

- **Live Demo:** https://arus-finance-app.pages.dev/
- **Access:** Register a free personal account directly at `/register` (email verification supported).

![Arus Dashboard](docs/assets/arus-dashboard.png)

---

## Architecture & Data Governance Highlights

### 1. Three-Layer Multi-User Architecture
1. **Application & Identity Layer (React 19 + Supabase Auth):**
   - Multi-user authentication (`AuthContext`, `ProtectedRoute`, `GuestRoute`), session isolation across account switches, and full password recovery flow (`/reset-password`).
   - Application identity is strictly decoupled from future Google OAuth authorization (`gmail.readonly`).
2. **Ingestion & Validation Layer (`src/ingestion/`):**
   - Provider-agnostic adapter pattern (`IEmailProviderAdapter`: `GmailReadOnlyAdapter` for trusted server/Edge runtimes and `FixtureEmailAdapter` for deterministic offline evaluation).
   - 5-stage pipeline: **Retrieve → Rule-Based Parse → Normalize → Validate / Quarantine → Idempotent Deduplicate & Persist**.
3. **Governed Persistence Layer (Supabase PostgreSQL 15+):**
   - Pure accounting rules enforce exact `BigInt` cent-level arithmetic (`NUMERIC(20,2)`) and prevent timezone drift using pure `YYYY-MM-DD` calendar strings.
   - Multi-account balance formula: `Balance = Opening Balance + Income − Expense + Transfer In − Transfer Out + Adjustments` (`BALANCE_UNKNOWN` is never coerced to zero).

### 2. DAMA-DMBOK2 Metadata Management Alignment
| Metadata Type | Implementation in Arus |
| :--- | :--- |
| **Business Metadata** | Canonical accounting rules (`docs/ARUS_ACCOUNTING_RULES.md`), account types (`CASH`, `BANK`, `E_WALLET`, `INVESTMENT`, `OTHER`), category types (`INCOME`, `EXPENSE`), and structured quarantine reason codes. |
| **Technical Metadata** | Declarative PostgreSQL schemas (`supabase/sql/01_core_schema.sql`, `05_ingestion_lineage.sql`), `TEXT + CHECK` constraints, composite unique keys, and strict TypeScript domain types. |
| **Operational Metadata** | Audit columns (`created_at`, `updated_at`, `deleted_at`, `deleted_by`, `deletion_reason`), append-only `account_adjustments`, and `processing_logs` execution status. |
| **Data Lineage** | End-to-end traceability linking `email_connections` → `processing_logs` (`provider_message_id`, `extracted_reference`) → `quarantine_queue` (exceptions) or `transactions` (`source_type = 'GMAIL'`) → `notifications`. |

### 3. PostgreSQL Security & Integrity Engineering
- **`ENABLE` + `FORCE ROW LEVEL SECURITY`** on all core and lineage tables using `auth.uid()` tenant isolation.
- **Composite tenant-safe foreign keys (`MATCH SIMPLE`)** referencing `(user_id, id)` and `(user_id, id, category_type)` to prevent cross-tenant linking and transaction/category type mismatches.
- **Least-privilege column-level `GRANT`s** to `authenticated` (all table/RPC privileges revoked from `PUBLIC` and `anon`; `encrypted_token_ref` on `email_connections` excluded from client grants).
- **Deterministic row locking** (`SELECT ... FROM public.accounts ... ORDER BY id ASC FOR UPDATE`) across transaction triggers, adjustments, and RPC calls to avoid deadlocks.
- **`SECURITY INVOKER` RPC `record_investment_valuation`** for atomic, append-only investment valuation deltas (`VALUATION` / `CORRECTION`) with zero direct balance mutation.
- **Idempotency constraints:** `UNIQUE (user_id, provider_message_id)` and partial unique index `uq_processing_logs_ref_dedup` for secondary reference-key deduplication.

---

## Implementation Status

### Live in Production — Core Ledger V1
- Supabase Cloud PostgreSQL schema, triggers, RPC, and RLS (`supabase/sql/01`–`04`).
- Multi-user authentication with session isolation, signup/login, profile updates, and `/reset-password` recovery flow.
- Full Account, Category, Transaction (`INCOME`, `EXPENSE`, `TRANSFER` + soft delete/restore), and Investment Valuation / Correction (`account_adjustments` append-only) management via dual-mode Service Registry (`mock` / `supabase`).
- Dashboard KPI strip, cash flow charts (Recharts), Reports with period filter & CSV export, and mobile-responsive layouts.
- Deployed configuration for Cloudflare Pages (`public/_redirects`, `.env.example`).

### Implemented & Benchmarked Offline — Ingestion Pipeline V1
- DAMA-DMBOK2 lineage & operational metadata SQL script (`supabase/sql/05_ingestion_lineage.sql`, not yet executed in production database).
- Complete 5-stage Bank Jago & QRIS rule-based email ingestion module (`src/ingestion/`), including EN/ID date parsing, Rupiah normalization (`Rp105.359`, `Rp 12.500`, `Rp 1.250.000,50`, QRIS tip handling), structured quarantine routing, and dual-key deduplication.
- Reproducible 42-email ground-truth evaluation corpus and automated benchmark suite.

### Implemented & Ready for Edge Deployment — AI Financial Advisor (Gemini API)
- Daily per-user quota tracking and monthly insight cache schema (`supabase/sql/06_ai_advisor_usage.sql`, `FORCE ROW LEVEL SECURITY`).
- Pure PII-free context anonymizer (`src/ai/advisorContext.ts`) with `maskSensitiveDigits()` stripping account/reference numbers (`>= 8` digits) while preserving ISO dates and deterministic `BigInt`-cent aggregates.
- Supabase Edge Function (`supabase/functions/ai-advisor/index.ts`) supporting cached `mode: "insight"` and interactive `mode: "chat"` via Gemini REST API (`gemini-2.5-flash`), JWT auth verification, and strict CORS.
- Dual-mode frontend service (`src/services/aiAdvisorService.ts`), Dashboard **Ringkasan AI** card, and **Asisten AI** page (`/app/advisor`) with XSS-safe markdown-lite rendering and offline mock support.

### Roadmap
- **Gmail OAuth 2.0 Edge Function:** Server-side `gmail.readonly` token vaulting, scheduled sync, and live write path into `processing_logs` / `quarantine_queue` / `transactions` (`source_type = 'GMAIL'`).
- **Supabase Realtime Notifications:** Live in-app alerts for newly ingested transactions and pending quarantine reviews.
- **Production Deployment of `ai-advisor` Edge Function:** Set `GEMINI_API_KEY` server secret and execute `supabase/sql/06_ai_advisor_usage.sql` on Supabase Cloud.

---

## Verification & Benchmark Results

### Automated Checks
- **Unit & Integration Tests (`npm test -- --run`):** **73 / 73 passed** (11 Vitest test suites)
- **TypeScript Strict Check (`npx tsc -b --noEmit`):** **0 errors**
- **ESLint (`npm run lint`):** **0 errors, 0 warnings**
- **Production Build (`npm run build`):** Passed (`tsc -b && vite build`, `dist/_redirects` verified, zero secret keys in bundle)
- **Database Security Verification:** SQL invariant & RLS verification suite provided in `supabase/sql/04_verify_security_and_invariants.sql`

### 42-Email Bank Jago Corpus Benchmark (`src/ingestion/__tests__/ingestionPipeline.test.ts`)

Corpus composition: `12 INFLOW`, `12 OUTFLOW` (including QRIS, positive tips, and 2 honest layout edge cases), `6 NON_TRANSACTION`, `7 NEEDS_REVIEW`, and `5 DUPLICATE` (3 `providerMessageId` retries + 2 cross-message reference collisions).

| Field (24 Real Transaction Emails) | Precision | Recall | F1-Score |
| :--- | :---: | :---: | :---: |
| `Transaction Amount` | 100.00% | 95.83% | **97.87%** |
| `Transaction Date` | 100.00% | 95.83% | **97.87%** |
| `Transaction Type` | 100.00% | 100.00% | **100.00%** |
| `Counterparty / Description` | 91.30% | 87.50% | **89.36%** |
| `Reference Identifier` | 100.00% | 94.44% | **97.14%** |

| Pipeline Quality & Integrity Metric | Result |
| :--- | :---: |
| Normalization Formatting Consistency Rate | **100.00%** |
| Non-Transaction Filter Accuracy | **100.00%** (6/6) |
| Duplicate Rejection Rate | **100.00%** (5/5) |
| Quarantine Rate | **19.05%** (8/42) |
| Post-Ingestion Ledger Aggregation Error | **Rp0** (`computeAccountBalance`) |

*Quarantine breakdown (error taxonomy):* `MISSING_AMOUNT: 2` (includes 1 drifted narrative layout), `NON_SUCCESS_STATUS: 2`, `INVALID_DATE: 1`, `UNKNOWN_TEMPLATE: 1`, `INVALID_AMOUNT: 1`, `AMBIGUOUS_LAYOUT: 1`. One inline merchant ID case (`jago-out-11-inline-ref`) was preserved as an honest limitation of rule-based key-value parsing.

---

## Project Structure

```text
├── public/
│   └── _redirects                # Cloudflare Pages SPA fallback (/* /index.html 200)
├── supabase/sql/
│   ├── 01_core_schema.sql        # Core Ledger V1 tables, CHECKs, and composite FKs
│   ├── 02_triggers_and_rpc.sql   # Guards, deterministic row locking, record_investment_valuation RPC
│   ├── 03_rls_and_privileges.sql # FORCE RLS, column-level GRANTs, least-privilege policies
│   ├── 04_verify_security_and_invariants.sql # RLS & accounting invariant verification queries
│   ├── 05_ingestion_lineage.sql  # DAMA-DMBOK2 email metadata, lineage, quarantine, notifications
│   └── 06_ai_advisor_usage.sql   # AI daily quota tracking & monthly insight cache (FORCE RLS)
├── supabase/functions/
│   └── ai-advisor/               # Gemini REST Edge Function (insight cache + interactive chat)
├── src/
│   ├── ai/                       # PII-free anonymized financial snapshot builder & unit tests
│   ├── app/                      # Router & top-level shell
│   ├── components/               # UI primitives, auth guards, accounts, transactions, charts
│   ├── config/                   # Brand config, data provider mode, feature flags
│   ├── context/                  # AuthContext & AppStateContext with multi-user isolation
│   ├── domain/accounting/        # Pure BigInt-cent calculations, date helpers, strict validation
│   ├── ingestion/                # 5-stage email ingestion pipeline + 42-email benchmark suite
│   ├── lib/                      # Centralized Supabase client with secret-key runtime guard
│   ├── pages/                    # Dashboard, Accounts, Transactions, Reports, Settings, Auth
│   ├── services/                 # Dual-mode Service Registry (Mock & Supabase repositories)
│   └── types/                    # Domain & database row type definitions
├── docs/                         # Architecture, accounting rules, schema, RLS & migration docs
└── .env.example                  # Public-safe environment variable template
```

---

## Local Development

### Prerequisites
- Node.js 20+
- npm 10+

### Setup
1. Clone the repository and install dependencies:
   ```bash
   npm install
   ```
2. Copy the environment template:
   ```bash
   cp .env.example .env.local
   ```
   - Set `VITE_DATA_PROVIDER=mock` to run immediately offline with in-memory data (no Supabase project required).
   - Set `VITE_DATA_PROVIDER=supabase` with your own `VITE_SUPABASE_URL` and `VITE_SUPABASE_PUBLISHABLE_KEY` (**never** use a `service_role` or `sb_secret_` key in frontend variables).
3. Start the dev server:
   ```bash
   npm run dev
   ```

### Verification Commands
```bash
npm test -- --run      # Run all 73 Vitest tests, AI advisor tests & Bank Jago 42-email benchmark
npx tsc -b --noEmit    # Strict TypeScript check
npm run lint           # ESLint
npm run build          # TypeScript + Vite production build
```

---

## Documentation

- [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) — Multi-user architecture & OAuth separation principles
- [docs/ARUS_ACCOUNTING_RULES.md](docs/ARUS_ACCOUNTING_RULES.md) — Canonical accounting formulas & invariants
- [docs/ARUS_DATABASE_SCHEMA.md](docs/ARUS_DATABASE_SCHEMA.md) — Core Ledger V1 database schema specification
- [docs/ARUS_RLS_SECURITY_DESIGN.md](docs/ARUS_RLS_SECURITY_DESIGN.md) — Row Level Security & privilege model
- [docs/ARUS_SUPABASE_MIGRATION_PLAN.md](docs/ARUS_SUPABASE_MIGRATION_PLAN.md) — Backend migration roadmap
