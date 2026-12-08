import type {
  Account,
  AccountAdjustment,
  AccountBalanceView,
  ValuationUpdateInput,
} from "../../types/account";
import { compareISODates, extractMonthKey, isDateInPeriod } from "./date";
import type { PeriodFilter } from "./date";
import type {
  AccountingFinancialSummary,
  AccountingReportInsight,
  Category,
  ExpenseCategoryBreakdownItem,
  LedgerTransaction,
  MonthlySeriesPoint,
  PeriodFlowSummary,
  TotalKnownAssetsSummary,
} from "./types";

const MAX_SAFE_BIGINT_CENTS = BigInt(Number.MAX_SAFE_INTEGER);
const MIN_SAFE_BIGINT_CENTS = BigInt(-Number.MAX_SAFE_INTEGER);

/**
 * Scales monetary values to exact BigInt cents (NUMERIC(20,2)) before addition/subtraction
 * so intermediate summations never lose precision or overflow IEEE-754 doubles.
 */
function toCents(amount: number): bigint {
  if (!Number.isFinite(amount)) {
    throw new RangeError("Monetary amount must be finite.");
  }
  return BigInt(Math.round(amount * 100));
}

function fromCents(cents: bigint): number {
  if (cents > MAX_SAFE_BIGINT_CENTS || cents < MIN_SAFE_BIGINT_CENTS) {
    throw new RangeError("Aggregated monetary value exceeds JavaScript safe integer cent bounds.");
  }
  return Number(cents) / 100;
}

export function isActiveTransaction(tx: LedgerTransaction): boolean {
  return tx.deletedAt === null;
}

export function isActiveAdjustment(adj: AccountAdjustment): boolean {
  return adj.deletedAt === null;
}

export function isActiveAccount(account: Account): boolean {
  return account.isActive && account.deletedAt === null;
}

/**
 * 1. Computes the balance for a single account using:
 *    Balance = Opening Balance + Income - Expense + Transfer In - Transfer Out + Adjustments
 *
 * - Soft-deleted transactions and adjustments are excluded.
 * - Only entries effective on/after `openingBalanceDate` affect the balance.
 * - When `asOfDate` is supplied, only entries on/before `asOfDate` are included.
 * - If `openingBalance === null` (or `openingBalanceDate === null`), returns `BALANCE_UNKNOWN` with `balance: null`.
 */
export function computeAccountBalance(
  account: Account,
  transactions: readonly LedgerTransaction[],
  adjustments: readonly AccountAdjustment[] = [],
  asOfDate?: string
): AccountBalanceView {
  if (account.openingBalance === null || account.openingBalanceDate === null) {
    return {
      accountId: account.id,
      status: "BALANCE_UNKNOWN",
      balance: null,
      openingBalance: null,
      openingBalanceDate: null,
      incomeTotal: 0,
      expenseTotal: 0,
      transferInTotal: 0,
      transferOutTotal: 0,
      adjustmentsTotal: 0,
    };
  }

  const openingDate = account.openingBalanceDate;
  let incomeCents = 0n;
  let expenseCents = 0n;
  let transferInCents = 0n;
  let transferOutCents = 0n;
  let adjustmentsCents = 0n;

  for (const tx of transactions) {
    if (!isActiveTransaction(tx)) continue;
    if (compareISODates(tx.transactionDate, openingDate) < 0) continue;
    if (asOfDate && compareISODates(tx.transactionDate, asOfDate) > 0) continue;

    const amountCents = toCents(tx.amount);

    if (tx.transactionType === "INCOME" && tx.accountId === account.id) {
      incomeCents += amountCents;
    } else if (tx.transactionType === "EXPENSE" && tx.accountId === account.id) {
      expenseCents += amountCents;
    } else if (tx.transactionType === "TRANSFER") {
      if (tx.accountId === account.id) {
        transferOutCents += amountCents;
      }
      if (tx.destinationAccountId === account.id) {
        transferInCents += amountCents;
      }
    }
  }

  for (const adj of adjustments) {
    if (!isActiveAdjustment(adj)) continue;
    if (adj.accountId !== account.id) continue;
    if (compareISODates(adj.effectiveDate, openingDate) < 0) continue;
    if (asOfDate && compareISODates(adj.effectiveDate, asOfDate) > 0) continue;
    adjustmentsCents += toCents(adj.amountDelta);
  }

  const balanceCents =
    toCents(account.openingBalance) +
    incomeCents -
    expenseCents +
    transferInCents -
    transferOutCents +
    adjustmentsCents;

  return {
    accountId: account.id,
    status: "KNOWN",
    balance: fromCents(balanceCents),
    openingBalance: account.openingBalance,
    openingBalanceDate: openingDate,
    incomeTotal: fromCents(incomeCents),
    expenseTotal: fromCents(expenseCents),
    transferInTotal: fromCents(transferInCents),
    transferOutTotal: fromCents(transferOutCents),
    adjustmentsTotal: fromCents(adjustmentsCents),
  };
}

export type ValuationCalculationResult =
  | {
      ok: true;
      previousValue: number;
      newValue: number;
      amountDelta: number;
      hasSubsequentEntries: boolean;
    }
  | {
      ok: false;
      error: string;
    };

/**
 * Computes the valuation adjustment delta for an INVESTMENT account based on its
 * recorded balance as of `input.effectiveDate` (not merely `openingBalance`).
 */
export function computeValuationAdjustment(
  account: Account,
  transactions: readonly LedgerTransaction[],
  adjustments: readonly AccountAdjustment[],
  input: ValuationUpdateInput
): ValuationCalculationResult {
  if (account.accountType !== "INVESTMENT") {
    return {
      ok: false,
      error: "Pembaruan valuasi hanya diperbolehkan untuk rekening bertipe INVESTMENT.",
    };
  }

  if (account.openingBalance === null || account.openingBalanceDate === null) {
    return {
      ok: false,
      error: "Atur saldo awal sebelum melakukan penyesuaian valuasi berbasis delta.",
    };
  }

  if (compareISODates(input.effectiveDate, account.openingBalanceDate) < 0) {
    return {
      ok: false,
      error: "Tanggal efektif valuasi tidak boleh lebih awal dari tanggal saldo awal.",
    };
  }

  const balanceAsOfDate = computeAccountBalance(
    account,
    transactions,
    adjustments,
    input.effectiveDate
  );

  if (balanceAsOfDate.status !== "KNOWN" || balanceAsOfDate.balance === null) {
    return {
      ok: false,
      error: "Saldo sebelumnya tidak diketahui.",
    };
  }

  const hasSubsequentEntries =
    transactions.some(
      (tx) =>
        isActiveTransaction(tx) &&
        (tx.accountId === account.id || tx.destinationAccountId === account.id) &&
        compareISODates(tx.transactionDate, input.effectiveDate) > 0
    ) ||
    adjustments.some(
      (adj) =>
        isActiveAdjustment(adj) &&
        adj.accountId === account.id &&
        compareISODates(adj.effectiveDate, input.effectiveDate) > 0
    );

  const deltaCents = toCents(input.newValue) - toCents(balanceAsOfDate.balance);

  return {
    ok: true,
    previousValue: balanceAsOfDate.balance,
    newValue: input.newValue,
    amountDelta: fromCents(deltaCents),
    hasSubsequentEntries,
  };
}

/**
 * 2. Computes balances for all active, non-deleted accounts.
 */
export function computeAllAccountBalances(
  accounts: readonly Account[],
  transactions: readonly LedgerTransaction[],
  adjustments: readonly AccountAdjustment[] = []
): AccountBalanceView[] {
  return accounts
    .filter(isActiveAccount)
    .map((account) => computeAccountBalance(account, transactions, adjustments));
}

/**
 * 3. Computes total known assets across active account balance views.
 * Never treats `BALANCE_UNKNOWN` (`balance: null`) as zero.
 */
export function computeTotalKnownAssets(
  accountBalances: readonly AccountBalanceView[]
): TotalKnownAssetsSummary {
  let totalKnownCents = 0n;
  let knownAccountCount = 0;
  let unknownAccountCount = 0;

  for (const view of accountBalances) {
    if (view.status === "KNOWN" && view.balance !== null) {
      totalKnownCents += toCents(view.balance);
      knownAccountCount += 1;
    } else {
      unknownAccountCount += 1;
    }
  }

  return {
    totalKnownAssets: fromCents(totalKnownCents),
    hasUnknownBalances: unknownAccountCount > 0,
    knownAccountCount,
    unknownAccountCount,
  };
}

/**
 * 4. Computes active INCOME within the specified period.
 * Excludes soft-deleted transactions, TRANSFER entries, and account adjustments.
 */
export function computePeriodIncome(
  transactions: readonly LedgerTransaction[],
  period: PeriodFilter
): number {
  let cents = 0n;
  for (const tx of transactions) {
    if (!isActiveTransaction(tx)) continue;
    if (tx.transactionType !== "INCOME") continue;
    if (!isDateInPeriod(tx.transactionDate, period)) continue;
    cents += toCents(tx.amount);
  }
  return fromCents(cents);
}

/**
 * 5. Computes active EXPENSE within the specified period.
 * Excludes soft-deleted transactions, TRANSFER entries, and account adjustments.
 */
export function computePeriodExpenses(
  transactions: readonly LedgerTransaction[],
  period: PeriodFilter
): number {
  let cents = 0n;
  for (const tx of transactions) {
    if (!isActiveTransaction(tx)) continue;
    if (tx.transactionType !== "EXPENSE") continue;
    if (!isDateInPeriod(tx.transactionDate, period)) continue;
    cents += toCents(tx.amount);
  }
  return fromCents(cents);
}

/**
 * 6. Computes Net Cash Flow = Period Income - Period Expenses.
 */
export function computeNetCashFlow(
  transactions: readonly LedgerTransaction[],
  period: PeriodFilter
): number {
  const income = computePeriodIncome(transactions, period);
  const expenses = computePeriodExpenses(transactions, period);
  return fromCents(toCents(income) - toCents(expenses));
}

/**
 * 7. Computes Savings Rate = (Income - Expenses) / Income * 100.
 * Returns `null` when income is zero; negative values are valid when expenses exceed income.
 */
export function computeSavingsRate(
  periodIncome: number,
  periodExpenses: number
): number | null {
  if (periodIncome <= 0) {
    return null;
  }
  const netCents = toCents(periodIncome) - toCents(periodExpenses);
  const incomeCents = toCents(periodIncome);
  return Math.round((Number(netCents) / Number(incomeCents)) * 100);
}

/**
 * Computes period income, expenses, net cash flow, and savings rate together.
 */
export function computePeriodFlowSummary(
  transactions: readonly LedgerTransaction[],
  period: PeriodFilter
): PeriodFlowSummary {
  const income = computePeriodIncome(transactions, period);
  const expenses = computePeriodExpenses(transactions, period);
  const netCashFlow = fromCents(toCents(income) - toCents(expenses));
  const savingsRate = computeSavingsRate(income, expenses);

  return {
    income,
    expenses,
    netCashFlow,
    savingsRate,
  };
}

/**
 * 8. Computes active EXPENSE breakdown grouped by category.
 * Excludes soft-deleted transactions, TRANSFER entries, and account adjustments.
 */
export function computeExpenseCategoryBreakdown(
  transactions: readonly LedgerTransaction[],
  categories: readonly Category[],
  period: PeriodFilter
): ExpenseCategoryBreakdownItem[] {
  const categoryNameById = new Map<string, string>(
    categories.map((cat) => [cat.id, cat.name])
  );

  const grouped = new Map<string, { categoryName: string; cents: bigint; count: number }>();
  let totalExpenseCents = 0n;

  for (const tx of transactions) {
    if (!isActiveTransaction(tx)) continue;
    if (tx.transactionType !== "EXPENSE") continue;
    if (!isDateInPeriod(tx.transactionDate, period)) continue;

    const categoryKey = tx.categoryId ?? "uncategorized";
    const resolvedName =
      (tx.categoryId ? categoryNameById.get(tx.categoryId) : undefined) ??
      tx.categoryName ??
      "Lainnya";

    const amountCents = toCents(tx.amount);
    totalExpenseCents += amountCents;

    const existing = grouped.get(categoryKey) ?? {
      categoryName: resolvedName,
      cents: 0n,
      count: 0,
    };
    grouped.set(categoryKey, {
      categoryName: existing.categoryName,
      cents: existing.cents + amountCents,
      count: existing.count + 1,
    });
  }

  return Array.from(grouped.entries())
    .map(([categoryId, data]) => ({
      categoryId,
      categoryName: data.categoryName,
      amount: fromCents(data.cents),
      count: data.count,
      percentage:
        totalExpenseCents > 0n
          ? Math.round((Number(data.cents) / Number(totalExpenseCents)) * 1000) / 10
          : 0,
    }))
    .sort((a, b) => b.amount - a.amount);
}

/**
 * 9. Computes monthly income, expenses, and cash flow series for charts and reports.
 * Excludes soft-deleted transactions, TRANSFER entries, and account adjustments.
 */
export function computeMonthlyCashFlowSeries(
  transactions: readonly LedgerTransaction[],
  formatMonthLabel: (monthKey: string) => string,
  limitMonths?: number
): MonthlySeriesPoint[] {
  const byMonth = new Map<string, { incomeCents: bigint; expenseCents: bigint }>();

  for (const tx of transactions) {
    if (!isActiveTransaction(tx)) continue;
    if (tx.transactionType === "TRANSFER") continue;

    const monthKey = extractMonthKey(tx.transactionDate);
    const current = byMonth.get(monthKey) ?? { incomeCents: 0n, expenseCents: 0n };

    if (tx.transactionType === "INCOME") {
      current.incomeCents += toCents(tx.amount);
    } else {
      current.expenseCents += toCents(tx.amount);
    }
    byMonth.set(monthKey, current);
  }

  const sortedKeys = Array.from(byMonth.keys()).sort((a, b) => a.localeCompare(b));
  const selectedKeys =
    limitMonths !== undefined && limitMonths > 0
      ? sortedKeys.slice(-limitMonths)
      : sortedKeys;

  return selectedKeys.map((monthKey) => {
    const bucket = byMonth.get(monthKey) ?? { incomeCents: 0n, expenseCents: 0n };
    const cashFlowCents = bucket.incomeCents - bucket.expenseCents;
    return {
      monthKey,
      label: formatMonthLabel(monthKey),
      income: fromCents(bucket.incomeCents),
      expenses: fromCents(bucket.expenseCents),
      cashFlow: fromCents(cashFlowCents),
    };
  });
}

/**
 * Computes full Dashboard / Financial Summary combining known assets and monthly cash flow.
 */
export function computeAccountingFinancialSummary(
  accounts: readonly Account[],
  transactions: readonly LedgerTransaction[],
  adjustments: readonly AccountAdjustment[],
  monthKey: string
): AccountingFinancialSummary {
  const balances = computeAllAccountBalances(accounts, transactions, adjustments);
  const assets = computeTotalKnownAssets(balances);
  const periodFlow = computePeriodFlowSummary(transactions, monthKey);
  const activeTransactionCount = transactions.filter(isActiveTransaction).length;

  return {
    ...assets,
    monthlyIncome: periodFlow.income,
    monthlyExpenses: periodFlow.expenses,
    monthlyCashFlow: periodFlow.netCashFlow,
    savingsRate: periodFlow.savingsRate,
    transactionCount: activeTransactionCount,
  };
}

export interface InsightFormatters {
  formatAmount: (amount: number) => string;
  formatDate: (dateStr: string) => string;
  formatPeriodLabel: (period: string) => string;
}

/**
 * Generates report insights exclusively from active INCOME and EXPENSE transactions.
 */
export function generateAccountingReportInsights(
  transactions: readonly LedgerTransaction[],
  categories: readonly Category[],
  selectedMonth: string,
  formatters: InsightFormatters
): AccountingReportInsight[] {
  const activeScoped = transactions.filter(
    (tx) => isActiveTransaction(tx) && isDateInPeriod(tx.transactionDate, selectedMonth)
  );

  if (activeScoped.length === 0) {
    return [];
  }

  const flow = computePeriodFlowSummary(activeScoped, selectedMonth);
  const breakdown = computeExpenseCategoryBreakdown(activeScoped, categories, selectedMonth);
  const topCategory = breakdown[0];

  let largestExpense: LedgerTransaction | null = null;
  for (const tx of activeScoped) {
    if (tx.transactionType !== "EXPENSE") continue;
    if (!largestExpense || tx.amount > largestExpense.amount) {
      largestExpense = tx;
    }
  }

  const periodLabel = formatters.formatPeriodLabel(selectedMonth);
  const savingsValue = flow.savingsRate !== null ? `${flow.savingsRate}%` : "—";

  const insights: AccountingReportInsight[] = [
    {
      id: "savings-rate",
      label: "Savings rate",
      value: savingsValue,
      detail:
        flow.income <= 0
          ? `No income recorded in ${periodLabel} (expenses: ${formatters.formatAmount(flow.expenses)}).`
          : flow.netCashFlow >= 0
            ? `Saved ${formatters.formatAmount(flow.netCashFlow)} from ${formatters.formatAmount(flow.income)} total income in ${periodLabel}.`
            : `Expenses exceeded income by ${formatters.formatAmount(Math.abs(flow.netCashFlow))} in ${periodLabel}.`,
      tone: flow.netCashFlow >= 0 && flow.income > 0 ? "positive" : "negative",
    },
  ];

  if (topCategory) {
    insights.push({
      id: "top-category",
      label: "Highest expense category",
      value: topCategory.categoryName,
      detail: `${formatters.formatAmount(topCategory.amount)} (${topCategory.percentage}% of total expenses across ${topCategory.count} ${topCategory.count === 1 ? "entry" : "entries"}).`,
      tone: "neutral",
    });
  }

  if (largestExpense) {
    insights.push({
      id: "largest-expense",
      label: "Largest single outflow",
      value: formatters.formatAmount(largestExpense.amount),
      detail: `${largestExpense.description} on ${formatters.formatDate(largestExpense.transactionDate)}.`,
      tone: "neutral",
    });
  }

  return insights;
}
