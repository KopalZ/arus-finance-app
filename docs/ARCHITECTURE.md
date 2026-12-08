# Arus — Architecture Decision Record

This document captures the non-negotiable architecture principles, future backend structure, and Gmail rollout strategy for **Arus**, ensuring the Phase 1 frontend evolves cleanly into a multi-user SaaS application without rewriting core workflows.

## 1. Non-Negotiable Architecture Principles

1. **Separate authentication from Google OAuth:** Supabase Application Auth manages user identity and sessions independently from Google OAuth authorization for Gmail access.
2. **No hardcoded owner-email authorization:** Never hardcode an owner email address as the sole authorization mechanism.
3. **UUID-based user identity:** Use the Supabase user UUID (`auth.users.id`) as the internal `user_id` identity across all domain records.
4. **User-owned email connections:** Every email integration record belongs to a user via `user_id`.
5. **Backend-only credential storage:** Store OAuth access tokens, refresh tokens, and client secrets securely on the backend; never expose OAuth credentials to the frontend.
6. **Provider/adapter isolation:** Keep Gmail API calls isolated behind a provider/adapter layer (`gmail.provider.ts`, `gmail.client.ts`).
7. **Decoupled transaction processing pipeline:** Keep email parsing, normalization, validation, deduplication, and transaction persistence independent of the OAuth implementation.
8. **Multi-connection data model:** Support multiple email connections per user in the database schema (`email_connections` keyed by `id` and `user_id`).
9. **Server-side feature flags & policies:** Control Gmail integration availability through server-side feature flags and authorization policies.
10. **Environment separation:** Maintain separate configurations for development/testing and production (including separate Google Cloud projects and OAuth clients).
11. **No Google OAuth Personal Mode:** Do not use Google OAuth Personal Mode because future external-user support is required.
12. **Compliance awareness:** Do not assume that changing OAuth configuration removes Google verification, privacy, or security assessment requirements.

## 2. Phase 1 Frontend Alignment

Even while Phase 1 runs purely with in-memory mock state:
- `UserProfile.id` uses a UUID (`00000000-0000-4000-8000-000000000001` in mock data) representing the future Supabase user UUID.
- `Transaction` includes `userId`, `source` (`"manual" | "email_import"`), and optional `emailConnectionId` so future email-extracted entries map cleanly without changing UI contracts.
- `EmailConnectionSummary` (`src/types/integration.ts`) models multi-connection summaries per `userId` without any token or secret fields.
- `PHASE_1_FEATURES` (`src/config/features.ts`) mirrors server-side feature flag gating for Gmail UI controls.
- `ITransactionService` (`src/services/transactionService.ts`) decouples UI state from storage so Supabase/API implementations can be swapped in later.

## 3. Target Backend Module Structure (Future Phases)

```text
src/
├── modules/
│   ├── auth/
│   ├── users/
│   ├── transactions/
│   ├── integrations/
│   │   ├── oauth/
│   │   ├── gmail/
│   │   │   ├── gmail.provider.ts
│   │   │   ├── gmail.client.ts
│   │   │   └── gmail.types.ts
│   │   └── integration.service.ts
│   └── processing/
│       ├── parser/
│       ├── normalizer/
│       ├── validator/
│       └── deduplicator/
├── repositories/
├── config/
└── shared/
```

## 4. Gmail Rollout Strategy

- **Initial:** External OAuth Testing mode with the owner account added as an authorized test user.
- **Beta:** Manual transaction recording, categorization, and reporting available to all registered users; Gmail access gated by server-side feature flags and authorization policies.
- **Future:** Separate Google Cloud production project and OAuth client for production workloads.
- **Public Gmail Integration:** Enabled for external users only after completing Google OAuth verification, privacy policy, security, and data-handling requirements.
