# ARUS --- PROJECT CONTEXT & HANDOFF DOCUMENT

**Purpose:** This document is a portable project brief for continuing
Arus with another AI assistant (including Gemini) if the current
assistant is unavailable or reaches a usage limit.

**Last updated:** 7 December 2026\
**Project name:** Arus (working name)\
**Current phase:** Phase 1 --- frontend prototype, mock data only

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

## 7. Current Phase 1 status

Phase 1 is a frontend prototype using mock data only.

No real Supabase backend, real authentication, or Gmail connection
should be assumed to exist yet.

### Reported implementation stack

-   React + TypeScript + Vite
-   Tailwind CSS
-   React Router
-   lucide-react
-   Recharts
-   Mock data and frontend service abstraction

### Reported pages

-   Login
-   Register
-   Dashboard
-   Transactions
-   Reports
-   Settings

### Latest reported architecture-alignment changes (7 December 2026)

Antigravity reported: - Created `src/types/integration.ts`. - Created
`src/config/features.ts`. - Created `docs/ARCHITECTURE.md`. - Updated
`src/types/transaction.ts`. - Updated `src/data/mockData.ts`. - Updated
`src/services/transactionService.ts`. - Updated
`src/pages/SettingsPage.tsx`. - Updated `README.md`.

Specific reported changes: - Frontend-safe `EmailConnectionSummary`,
`FeatureFlags`, and `GmailRolloutStage` types. - `PHASE_1_FEATURES` sets
`gmailIntegrationEnabled: false` and `gmailRolloutStage: "disabled"`. -
`UserProfile` has an `id` typed as UUID. - `Transaction` has `userId`
and optional `emailConnectionId`. - Mock profile uses UUID
`00000000-0000-4000-8000-000000000001`. - Mock transactions have
`userId`. - `DEFAULT_EMAIL_CONNECTIONS` is exported. - Settings
describes Gmail as disabled/planned and explains server-side feature
flags, multi-account support, External OAuth Testing, and Google
verification requirements. - README links to `docs/ARCHITECTURE.md`.

Reported verification: - `npx tsc -b --noEmit` --- passed, 0 errors. -
`npm run lint` --- passed, 0 errors and 0 warnings. - `npm run build`
--- passed.

**Important interpretation:** These changes prepare frontend contracts
and documentation. They do NOT mean multi-user authentication, RLS,
backend feature flags, encrypted tokens, or Gmail integration have
already been implemented.

------------------------------------------------------------------------

## 8. Latest visual inspection --- 7 December 2026

The user opened the app locally and shared screenshots of Login,
Register, Dashboard, Transactions, Reports, and Settings.

### General assessment

The visual foundation is good: - Consistent light finance-SaaS visual
language. - Clear typography and hierarchy. - Consistent
navigation/sidebar. - Cards, tables, and charts are reasonably
structured. - Dark navy primary actions and green/red financial
semantics are coherent. - No need for a complete redesign at this stage.

### Observations from screenshots

#### Login

-   Split-screen layout with brand/value proposition on the left and
    sign-in card on the right.
-   The email and masked password appeared prefilled in the screenshot
    (`raka.pratama@arus.id`).
-   There is a notice that authentication is not connected and
    submitting opens the demo workspace.
-   For a mock demo, explicitly documenting demo credentials is
    safer/clearer than leaving a prefilled password. For real
    authentication, never prefill a password.

#### Register

-   Registration form includes name, email, password, confirmation, and
    a prototype terms acknowledgement.
-   Notice correctly says registration validates locally and opens an
    in-memory workspace without creating a database account.
-   Verify responsive behavior and form validation.
-   Ensure copy clearly distinguishes prototype registration from real
    account creation.

#### Dashboard

-   Four summary metrics: total balance, monthly income, monthly
    expenses, monthly cash flow.
-   Income/expense comparison chart and expense breakdown donut chart.
-   Recent transactions section lower on the page.
-   The screen is visually clear and information hierarchy is good.
-   Explain the definition of total balance, including whether an
    opening balance exists or it is derived from cumulative mock
    transactions.

#### Transactions

-   Search, type/category filters, date range inputs, totals,
    transaction table, and edit/delete actions.
-   A second "Add transaction" button appears in the page body while
    another is already in the global header. Consider keeping one
    primary action to reduce duplication.
-   Verify add/edit/delete, filters, sorting, and CSV export behavior,
    not just appearance.
-   Check small-screen table behavior (responsive table, horizontal
    scroll, or card layout).

#### Reports

-   Period income, expenses, net cash flow, summary insights,
    income/expense chart, expense breakdown.
-   "Net retention rate" is potentially unclear or nonstandard in this
    personal-finance context. Consider "Savings rate" / "Persentase
    pendapatan tersisa", but only if the actual formula matches.
-   Explain calculation: if net cash flow = income minus expenses,
    savings rate may be net cash flow divided by income. Do not rename
    without checking the implementation.
-   Check whether report date range/period controls are available and
    whether export is present as intended.

#### Settings

-   Profile information, currency preference, theme preference, Gmail
    synchronization.
-   Gmail is visibly marked "Not connected"; Connect Gmail is disabled
    in Phase 1.
-   Gmail explanation mentions provider adapter, decoupled parsing
    pipeline, multiple connected accounts, server-side feature flags,
    External OAuth Testing, and Google verification.
-   This is directionally consistent with the architecture.
-   Check whether profile and preferences actually persist during the
    prototype session; UI alone does not prove persistence.

### Cross-page concerns

1.  UI is currently English. Decide whether Bahasa Indonesia should be
    the default for the target users, with English as a later language
    option if desired.
2.  Screenshots are desktop-sized. Mobile/responsive behavior has not
    yet been verified.
3.  Mock data uses a sample identity, "Raka Pratama", and a demo email.
    Replace with a neutral clearly labeled demo identity if appropriate;
    do not confuse it with the real owner.
4.  Data consistency observed in screenshots:
    -   Total income shown: Rp38,600,000.
    -   Total expenses shown: Rp30,150,000.
    -   Difference: Rp8,450,000, matching the displayed total balance.
    -   December income: Rp6,500,000.
    -   December expenses: Rp3,250,000.
    -   December net cash flow: +Rp3,250,000.
    -   December savings/retention percentage shown: 50%. These figures
        appear arithmetically consistent, but inspect the actual
        calculation logic and the meaning of "total balance".
5.  The visual inspection is not a functional QA pass. Interactions,
    edge cases, mobile layout, keyboard accessibility, and persistence
    still need testing.

### Current visual recommendation

Do not redesign from scratch. Keep the current visual system and perform
a targeted UX polish: - Decide default language (likely Indonesian for
local initial audience). - Clarify demo credentials and prototype
notices. - Remove duplicate Add transaction action if redundant. -
Verify the "Net retention rate" formula and label. - Define balance
semantics. - Inspect mobile and tablet layouts. - Test every major
interaction.

------------------------------------------------------------------------

## 9. Recommended implementation roadmap

Keep this order unless repository inspection reveals a blocking issue.

### Phase 1 --- Finish frontend prototype

-   Inspect all screens in browser.
-   Test desktop, tablet, and mobile.
-   Test login/register demo flow.
-   Test transaction CRUD, filters, sorting, and CSV export.
-   Test report calculations and settings interactions.
-   Fix UX issues.
-   Keep mock data isolated behind service abstractions.
-   Do not add real OAuth/backend prematurely.

### Phase 2 --- Supabase foundation

-   Create hosted Supabase development project.
-   Configure environment variables safely.
-   Design schema and migrations.
-   Implement Supabase Auth.
-   Add profiles and user ownership.
-   Enable and test RLS for every user-owned table.
-   Replace mock auth/data services with real services behind existing
    abstractions.
-   Test two separate users to prove data isolation.

### Phase 3 --- Real manual transaction ledger

-   Implement create/read/update/delete against PostgreSQL.
-   Implement categories and preferences as appropriate.
-   Implement robust validation.
-   Implement search/filter/sort/pagination if needed.
-   Implement CSV export.
-   Verify that one user cannot read or modify another user's records.
-   Verify calculations against known examples.

### Phase 4 --- Gmail integration for authorized owner/test accounts

-   Create Google Cloud External OAuth Testing setup.
-   Add authorized test account(s).
-   Implement OAuth adapter and secure callback flow.
-   Request only `gmail.readonly`.
-   Store credentials securely server-side.
-   Implement Gmail provider and message retrieval.
-   Implement parser/normalizer/validator/deduplicator independent of
    OAuth.
-   Add processing logs and review queue.
-   Implement scheduled sync only after manual sync and idempotency
    work.
-   Handle token expiry/revocation and user disconnect.

### Phase 5 --- Deployment and security hardening

-   Deploy frontend and backend configuration.
-   Configure production secrets and redirect URLs.
-   Add monitoring and error handling.
-   Review privacy, data retention, and user consent.
-   Complete required Google OAuth verification/security steps before
    broad public rollout.
-   Keep test and production projects separate.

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

1.  Read this handoff.
2.  Ask the user for the current repository or inspect the available
    project files before making assumptions.
3.  Confirm the current branch and working tree before broad edits.
4.  Continue with targeted Phase 1 visual/functional QA, especially
    mobile layout and transaction interactions.
5.  Do not jump straight to Gmail OAuth.
6.  If a major architecture decision is needed, explain options and
    trade-offs in Indonesian before asking the user to choose.
7.  When writing Antigravity prompts, include scope, files/areas to
    inspect, non-goals, acceptance criteria, and required verification
    commands.

------------------------------------------------------------------------

## 12. Quick project summary

**Arus is a multi-user personal finance ledger with optional Gmail-based
transaction automation.** The core app must work without Gmail. The
research contribution is a modular rule-based pipeline that extracts,
normalizes, validates, deduplicates, and stores transaction data from
bank notification emails. The current implementation is still a Phase 1
React/TypeScript/Vite frontend prototype with mock data. Architecture
documentation and frontend contracts have been aligned for future
multi-user Gmail support, but Supabase Auth, PostgreSQL persistence,
RLS, real OAuth, and Gmail processing have not yet been implemented. The
current visual design is promising and needs targeted UX polish plus
mobile and functional QA before moving to backend work.
