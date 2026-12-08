# Arus — Personal Finance Ledger (Phase 1)

Arus is a personal finance transaction recording and cash flow reporting web application. This repository currently contains **Phase 1**: the frontend foundation, design system, interactive navigation, charts, and local transaction CRUD workflows powered by in-memory mock data.

> Note: The temporary product name **Arus** is centralized in `src/config/brand.ts` so it can be changed easily in later phases.

## Tech Stack

- **Framework:** React 19 + TypeScript (strict mode)
- **Build Tool:** Vite
- **Styling:** Tailwind CSS v4 + `@fontsource/inter`
- **Routing:** React Router v7
- **Icons:** `lucide-react`
- **Charts:** Recharts

## Implemented Pages & Capabilities

- **Login (`/login`) & Registration (`/register`):** Visual UI prototypes with client-side form validation, password visibility toggles, and navigation into `/app/dashboard`.
- **Dashboard (`/app/dashboard`):** Overview KPI strip (total balance, monthly income, monthly expenses, monthly cash flow), 6-month income vs. expenses bar chart, current-month expense breakdown donut chart, recent transactions table, and quick transaction creation.
- **Transactions (`/app/transactions`):** Searchable, filterable (type, category, date range), sortable (date, amount), paginated ledger with Add, Edit, and Delete confirmation dialogs.
- **Reports (`/app/reports`):** Period selector, income vs. expense comparison, monthly net cash flow trend, category breakdown, dynamic summary insights, and local CSV export.
- **Settings (`/app/settings`):** Session-only profile editor, IDR currency default, light theme indicator, and informational Gmail integration section.

## Getting Started

### Prerequisites

- Node.js 20+ (verified with Node v22.16.0)
- npm 10+

### Installation & Development

```bash
npm install
npm run dev
```

### Verification Commands

```bash
# TypeScript strict check
npx tsc --noEmit

# Linting
npm run lint

# Production build
npm run build
```

## Architecture & Roadmap

See [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) for the non-negotiable multi-user architecture principles, planned backend module layout, and Gmail OAuth rollout strategy.

## Current Phase 1 Limitations

- **No backend or persistence:** Financial data lives in React state backed by an in-memory mock service (`src/services/transactionService.ts`) and resets on browser reload. `localStorage` is intentionally not used for financial records.
- **No real authentication:** `/login` and `/register` are frontend prototypes only.
- **No Gmail OAuth or email parsing:** Gmail synchronization is shown as `Not connected` and gated off via `PHASE_1_FEATURES` (`src/config/features.ts`); future rollout starts in External OAuth Testing with server-side feature flags and policy checks before public Google OAuth verification.
- **Planned stack not yet integrated:** Supabase Auth, Supabase PostgreSQL, Edge Functions, Gmail API, and Cloudflare Pages deployment configuration are deferred to subsequent phases.
