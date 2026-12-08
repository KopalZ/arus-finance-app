# Arus --- Database Schema Design

**Status:** Finalized logical schema baseline; not yet an applied
migration\
**Target:** Supabase PostgreSQL

## 1. Conventions

-   UUID primary keys.
-   Every user-owned row has
    `user_id UUID NOT NULL REFERENCES auth.users(id)`.
-   Money uses `NUMERIC(20,2)` (confirm precision before migration),
    never float.
-   Transaction effective date uses `DATE`; audit timestamps use
    `TIMESTAMPTZ`.
-   Normal transaction deletion uses `deleted_at`, `deleted_by`.
-   V1 currency is the user's profile base currency, initially IDR.
-   Never trust frontend-supplied `user_id`; derive it from verified
    Supabase identity and enforce RLS.

## 2. Tables

### `profiles`

  Column                       Type          Rules
  ---------------------------- ------------- -------------------------
  `id`                         UUID          PK, FK `auth.users(id)`
  `full_name`                  TEXT          Nullable
  `base_currency`              CHAR(3)       NOT NULL, default `IDR`
  `created_at`, `updated_at`   TIMESTAMPTZ   NOT NULL

Create through a controlled signup trigger/backend flow.

### `accounts`

  ------------------------------------------------------------------------
  Column                   Type                    Rules
  ------------------------ ----------------------- -----------------------
  `id`                     UUID                    PK

  `user_id`                UUID                    NOT NULL

  `name`                   TEXT                    NOT NULL

  `account_type`           ENUM/TEXT               `CASH`, `BANK`,
                                                   `E_WALLET`,
                                                   `INVESTMENT`, `OTHER`

  `institution_name`       TEXT                    Nullable

  `currency`               CHAR(3)                 NOT NULL; must match
                                                   profile currency in v1

  `opening_balance`        NUMERIC(20,2)           Nullable; NULL=unknown,
                                                   0=known zero

  `opening_balance_date`   DATE                    Required iff opening
                                                   balance is not NULL

  `is_active`              BOOLEAN                 NOT NULL default true

  `notes`                  TEXT                    Nullable

  `created_at`,            TIMESTAMPTZ             NOT NULL
  `updated_at`                                     

  `deleted_at`,            TIMESTAMPTZ/UUID        Nullable
  `deleted_by`                                     
  ------------------------------------------------------------------------

Check: opening balance and date are either both NULL or both set. Do not
physically delete accounts with history; archive/deactivate them.

### `categories`

  Column                       Type          Rules
  ---------------------------- ------------- -----------------------
  `id`                         UUID          PK
  `user_id`                    UUID          NOT NULL
  `name`                       TEXT          NOT NULL
  `category_type`              ENUM/TEXT     `INCOME` or `EXPENSE`
  `is_default`, `is_active`    BOOLEAN       NOT NULL defaults
  `created_at`, `updated_at`   TIMESTAMPTZ   NOT NULL

Enforce unique active category names per user and type (case-insensitive
index recommended).

### `transactions`

  --------------------------------------------------------------------------
  Column                     Type                    Rules
  -------------------------- ----------------------- -----------------------
  `id`                       UUID                    PK

  `user_id`                  UUID                    NOT NULL

  `transaction_type`         ENUM/TEXT               `INCOME`, `EXPENSE`,
                                                     `TRANSFER`

  `amount`                   NUMERIC(20,2)           NOT NULL, CHECK \> 0

  `transaction_date`         DATE                    NOT NULL

  `description`              TEXT                    NOT NULL

  `account_id`               UUID                    NOT NULL;
                                                     source/account

  `destination_account_id`   UUID                    Nullable; required only
                                                     for transfer

  `category_id`              UUID                    Required for
                                                     income/expense; null
                                                     for transfer

  `payment_method`, `notes`  TEXT                    Nullable

  `source_type`              TEXT                    `MANUAL`, `GMAIL`,
                                                     `CSV`, `IMPORT`, etc.

  `created_at`, `updated_at` TIMESTAMPTZ             NOT NULL

  `deleted_at`               TIMESTAMPTZ             Nullable

  `deleted_by`               UUID                    Nullable

  `deletion_reason`          TEXT                    Nullable
  --------------------------------------------------------------------------

Checks: - Amount \> 0. - TRANSFER: destination non-null, differs from
source, category null. - INCOME/EXPENSE: destination null, category
non-null. - All referenced accounts/categories must belong to the same
user. Enforce with composite foreign keys such as
`(user_id, account_id)` referencing unique `(user_id, id)`, or a trusted
database function plus RLS defense in depth. - A transfer is one row;
both effects are calculated atomically.

Recommended indexes: `(user_id, transaction_date DESC)`,
`(user_id, account_id, transaction_date DESC)`,
`(user_id, category_id, transaction_date DESC)`, plus partial active-row
indexes where `deleted_at IS NULL`.

### `account_adjustments`

  -----------------------------------------------------------------------
  Column                  Type                    Rules
  ----------------------- ----------------------- -----------------------
  `id`                    UUID                    PK

  `user_id`               UUID                    NOT NULL

  `account_id`            UUID                    NOT NULL

  `adjustment_type`       ENUM/TEXT               `VALUATION`,
                                                  `CORRECTION`

  `amount_delta`          NUMERIC(20,2)           NOT NULL; may be
                                                  positive/negative

  `effective_date`        DATE                    NOT NULL

  `previous_value`,       NUMERIC(20,2)           Nullable, useful for
  `new_value`                                     valuation audit

  `note`                  TEXT                    Required for
                                                  correction; recommended
                                                  for valuation

  `created_at`            TIMESTAMPTZ             NOT NULL

  `created_by`            UUID                    NOT NULL

  `deleted_at`            TIMESTAMPTZ             Nullable; prefer
                                                  reversal adjustment
  -----------------------------------------------------------------------

A valuation delta changes balance/assets but is excluded from income,
expenses, and net cash flow. Require a known baseline before delta-based
valuation.

### `email_connections`

  ----------------------------------------------------------------------------
  Column                       Type                    Rules
  ---------------------------- ----------------------- -----------------------
  `id`                         UUID                    PK

  `user_id`                    UUID                    NOT NULL

  `provider`                   TEXT                    e.g. `GMAIL`

  `provider_account_email`     TEXT                    NOT NULL

  `provider_subject`           TEXT                    Nullable stable
                                                       provider ID

  `scopes`                     TEXT\[\]                Granted scopes

  `access_token_ciphertext`,   TEXT                    Backend-only encrypted
  `refresh_token_ciphertext`                           values

  `token_expires_at`           TIMESTAMPTZ             Nullable

  `connection_status`          TEXT                    `ACTIVE`,
                                                       `REAUTH_REQUIRED`,
                                                       `REVOKED`, `ERROR`

  `connected_at`,              TIMESTAMPTZ             Nullable
  `last_synced_at`                                     

  `created_at`, `updated_at`   TIMESTAMPTZ             NOT NULL
  ----------------------------------------------------------------------------

Never expose token columns to frontend. Prefer a backend-only
schema/table or narrowly controlled Edge Function access. Encryption
keys belong in server secrets. Frontend receives only a safe summary
DTO.

### `transaction_sources`

Tracks external source identity and idempotency.

  Column                  Type          Rules
  ----------------------- ------------- ----------------------
  `id`                    UUID          PK
  `user_id`               UUID          NOT NULL
  `transaction_id`        UUID          NOT NULL
  `provider`              TEXT          `GMAIL`, `CSV`, etc.
  `connection_id`         UUID          Nullable
  `external_message_id`   TEXT          Nullable
  `external_record_key`   TEXT          Nullable
  `source_fingerprint`    TEXT          Nullable
  `received_at`           TIMESTAMPTZ   Nullable
  `created_at`            TIMESTAMPTZ   NOT NULL

Add a suitable unique key scoped by user/provider/connection and
external message or record key. Message-ID deduplication does not catch
semantically duplicate notifications sent as different messages; a
fingerprint may supplement it.

### `processing_logs`

  -----------------------------------------------------------------------
  Column                  Type                    Rules
  ----------------------- ----------------------- -----------------------
  `id`                    UUID                    PK

  `user_id`               UUID                    NOT NULL

  `connection_id`         UUID                    Nullable

  `source_reference`      TEXT                    Nullable

  `processing_stage`      TEXT                    `FETCH`, `CLASSIFY`,
                                                  `PARSE`, `VALIDATE`,
                                                  `PERSIST`, etc.

  `status`                TEXT                    `SUCCESS`, `IGNORED`,
                                                  `NEEDS_REVIEW`,
                                                  `FAILED`

  `error_code`            TEXT                    Nullable

  `message`               TEXT                    Sanitized summary; no
                                                  full email
                                                  bodies/tokens

  `created_at`            TIMESTAMPTZ             NOT NULL
  -----------------------------------------------------------------------

## 3. Integrity and RLS

-   Enable RLS on every user-owned table.
-   Policies enforce `auth.uid() = user_id` for reads/writes.
-   Ensure all referenced accounts, categories, and connections belong
    to the same user.
-   Use composite unique keys `(user_id,id)` and composite foreign keys
    where practical.
-   Do not rely on frontend filtering or a user_id supplied in request
    JSON.
-   Service-role keys, OAuth tokens, and encryption secrets never ship
    to the browser.
-   Database constraints enforce amount and transaction-shape rules, not
    just frontend validation.

## 4. Derived balance logic

For a configured account:

`balance = opening_balance + active income - active expense + active transfer in - active transfer out + active adjustments`

Only rows effective on/after `opening_balance_date` count. Unknown
opening balance returns an explicit status such as `BALANCE_UNKNOWN`,
not a misleading known zero. Use a database view or trusted query/RPC.
Any cache must be rebuildable from ledger data.

## 5. Deletion and recovery

Normal transaction delete is soft delete. All standard financial views
filter `deleted_at IS NULL`. Restoring a transaction restores its
effects after validation. Accounts with history are archived, not
physically deleted. Prefer reversal adjustments for correcting
historical investment valuations.

## 6. Implementation sequence

1.  Confirm enum/check constraints and ownership strategy.
2.  Create profiles, accounts, categories.
3.  Create transactions and transfer integrity constraints.
4.  Create account adjustments and balance view/RPC.
5.  Add RLS and cross-user isolation tests.
6.  Add transaction sources and processing logs.
7.  Add backend-only email connection storage and safe frontend DTO.
8.  Integrate Supabase Auth and migrate frontend services.

## 7. Deferred decisions

Multi-currency/FX, liabilities, recurring transactions, split/shared
expenses, bank reconciliation, automatic investment prices, and
permanent-deletion workflow.
