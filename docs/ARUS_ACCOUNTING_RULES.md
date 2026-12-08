# Arus --- Accounting Rules

**Status:** Finalized design baseline\
**Date:** 7 December 2026

## 1. Core principles

1.  Every transaction belongs to one user and is associated with an
    account.
2.  Store amounts as positive `NUMERIC` values; type determines the
    balance effect.
3.  Transfers between a user's own accounts are neither income nor
    expense.
4.  Opening balances are optional. `NULL` means unknown; `0` means
    explicitly known zero.
5.  Investment market-value changes are account adjustments, not
    ordinary income or expense.
6.  Normal deletion is soft deletion; deleted transactions are excluded
    from calculations.
7.  Use decimal-safe database types, never floating-point types for
    money.

## 2. Account types

  Type           Examples                Treatment
  -------------- ----------------------- --------------------------------
  `CASH`         Physical cash           Ledger
  `BANK`         BCA, BRI, Jago          Ledger
  `E_WALLET`     GoPay, DANA, OVO        Ledger
  `INVESTMENT`   Bibit, securities       Ledger + valuation adjustments
  `OTHER`        Other recorded assets   Ledger

Initial scope covers assets. Credit cards, loans, and liabilities are
deferred until a dedicated liability model is designed.

## 3. Transaction types

### `INCOME`

Requires a source account, positive amount, and income category.
Increases account balance, period income, and net cash flow.

### `EXPENSE`

Requires a source account, positive amount, and expense category.
Decreases account balance and increases period expenses.

### `TRANSFER`

Requires source and destination accounts owned by the same user; they
must differ. Amount is positive. Category is null. One transaction row
represents both effects and must be processed atomically. Source
decreases and destination increases by the same amount. Transfer does
not affect income, expenses, savings rate, or net cash flow. Any bank
fee is a separate `EXPENSE`.

## 4. Opening balance

-   `opening_balance = NULL` means unknown/not configured.
-   `opening_balance = 0` means the user explicitly confirmed zero.
-   `opening_balance_date` is required when an opening balance is set.
-   Only transactions on/after the opening-balance date affect the
    calculated balance.
-   Older transactions require changing the opening date or importing a
    consistent historical ledger.
-   If opening balance is unknown, users may record transactions, but
    absolute balance is shown as "Belum diatur".
-   Do not silently count unknown accounts as zero in a figure called
    "Total aset". Show "Total aset diketahui" and an incomplete-balance
    warning.
-   Setting or correcting opening balance is not income and should be
    auditable.

## 5. Account balance formula

`Balance = Opening Balance + Income - Expense + Transfer In - Transfer Out + Adjustments`

Only non-deleted transactions and eligible adjustments count.
Adjustments must be effective on/after the opening date.

## 6. Investment valuation

Investment accounts accept transfers/contributions and manual valuation
updates. A valuation update creates an `account_adjustments` row with
the delta between the new and previous recorded value, effective date,
previous value, new value, note, and creator. It changes account balance
and total assets, but not income, expenses, or net cash flow. If the
opening balance is unknown, configure a baseline before applying
delta-based valuation updates. A transfer into an investment account is
not an expense; do not count the contribution twice.

## 7. Financial summaries

-   **Total assets:** Sum computable balances of active asset accounts
    with configured opening balances. If any active account is unknown,
    label the figure "Total aset diketahui" and disclose incompleteness.
-   **Period income:** Active `INCOME` transactions in the selected date
    range.
-   **Period expenses:** Active `EXPENSE` transactions in the selected
    date range.
-   **Net cash flow:** `Period Income - Period Expenses`.
-   **Savings rate:**
    `(Period Income - Period Expenses) / Period Income * 100`. If income
    is zero, show `—`. Negative savings rates are valid.
-   **Expense breakdown:** Active `EXPENSE` transactions grouped by
    category. Exclude transfers and adjustments.

## 8. Soft deletion and audit

On delete, set `deleted_at`, `deleted_by`, and optionally
`deletion_reason`. Exclude the row from balances, dashboard, reports,
and ordinary exports. Preserve it for audit/recovery. Restoring clears
deletion metadata and restores effects. A transfer is one row, so both
account effects are restored/deleted together.

## 9. Validation and consistency

-   Amount must be greater than zero; reject NaN, infinity, malformed
    localized input, and negative amounts.
-   Transfer source and destination must differ and belong to the same
    user.
-   Editing validates ownership of every referenced account/category.
-   Store transaction effective date separately from `created_at`.
-   Keep date-only transaction semantics consistent to avoid timezone
    date shifts.
-   V1 accounts use the profile base currency (initially IDR).
    Multi-currency requires explicit FX design.
-   Account balances are derived from opening balance, active ledger
    entries, and adjustments; a cache, if added, must be rebuildable.

## 10. Acceptance tests

Initial balances: BCA Rp5,000,000; Jago Rp2,000,000. 1. Salary
Rp6,000,000 to BCA → BCA Rp11,000,000; total Rp13,000,000. 2. Expense
Rp100,000 from BCA → BCA Rp10,900,000; total Rp12,900,000. 3. Transfer
Rp1,000,000 BCA→Jago → BCA Rp9,900,000; Jago Rp3,000,000; total
unchanged Rp12,900,000. 4. Expense Rp200,000 from Jago → Jago
Rp2,800,000; total Rp12,700,000. 5. Income Rp6,000,000; expenses
Rp300,000; net cash flow Rp5,700,000; transfer excluded. 6. Investment
value Rp3,000,000→Rp3,150,000 → assets +Rp150,000; income and cash flow
unchanged. 7. Soft-delete Rp100,000 expense → excluded from
balance/report/export, audit metadata retained. 8. Unknown opening
balance is shown as unknown, not known zero; explicit zero is a known
zero. 9. Reject same-account transfer and cross-user account references.

## 11. Deferred

Multi-currency/FX, liabilities, recurring transactions, split/shared
expenses, bank reconciliation, automatic investment prices, and
permanent-deletion policy.
