import {
  computeAllAccountBalances,
  computeExpenseCategoryBreakdown,
  computePeriodFlowSummary,
  computeTotalKnownAssets,
  isActiveTransaction,
} from "../domain/accounting/calculations";
import { extractMonthKey } from "../domain/accounting/date";
import type { Account, AccountAdjustment } from "../types/account";
import type { Category, LedgerTransaction } from "../types/transaction";

const MAX_RECENT_TRANSACTIONS = 15;
const MAX_NOTE_LENGTH = 60;

export type AiInsightStatus = "SEHAT" | "WASPADA" | "PERLU_PERHATIAN";

export interface AiMonthlyInsight {
  status: AiInsightStatus;
  headline: string;
  highlights: string[];
  recommendations: string[];
  disclaimer: string;
}

export interface AiChatMessage {
  role: "user" | "model";
  text: string;
}

export interface AnonymizedCategoryItem {
  categoryName: string;
  totalIdr: number;
  percentage: number;
}

export interface AnonymizedRecentTransaction {
  date: string;
  type: LedgerTransaction["transactionType"];
  category: string;
  amountIdr: number;
  note: string;
}

export interface AnonymizedPreviousMonthComparison {
  periodMonth: string;
  incomeIdr: number;
  expensesIdr: number;
  netCashFlowIdr: number;
  expenseDeltaIdr: number;
}

/**
 * Strictly PII-free financial context snapshot sent to the LLM.
 * Contains zero user IDs, emails, full names, or account numbers.
 */
export interface AnonymizedFinancialSnapshot {
  periodMonth: string;
  currency: "IDR";
  totalKnownAssetsIdr: number;
  knownAccountCount: number;
  unknownAccountCount: number;
  monthlyIncomeIdr: number;
  monthlyExpensesIdr: number;
  netCashFlowIdr: number;
  savingsRatePct: number | null;
  expenseBreakdown: AnonymizedCategoryItem[];
  previousMonthComparison: AnonymizedPreviousMonthComparison | null;
  recentTransactions: AnonymizedRecentTransaction[];
}

export interface BuildSnapshotParams {
  periodMonth: string;
  accounts: readonly Account[];
  categories: readonly Category[];
  transactions: readonly LedgerTransaction[];
  adjustments?: readonly AccountAdjustment[];
}

/**
 * Masks contiguous sequences of 8 or more digits (even when separated by
 * single spaces or hyphens) so bank account/card/reference numbers never reach an LLM.
 */
export function maskSensitiveDigits(text: string): string {
  return text.replace(/(?:\d[ -]?){7,}\d/g, (match) => {
    // Preserve ISO calendar dates (YYYY-MM-DD) while masking account/card/phone numbers.
    if (/^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/.test(match)) {
      return match;
    }
    const digitsOnly = match.replace(/\D/g, "");
    return digitsOnly.length >= 8 ? "[disamarkan]" : match;
  });
}

function sanitizeShortNote(raw: string | null | undefined): string {
  if (!raw) return "";
  const compact = maskSensitiveDigits(raw.replace(/\s+/g, " ").trim());
  if (compact.length <= MAX_NOTE_LENGTH) {
    return compact;
  }
  return `${compact.slice(0, MAX_NOTE_LENGTH - 1)}…`;
}

function getPreviousMonthKey(periodMonth: string): string {
  const [yearStr = "0", monthStr = "1"] = periodMonth.split("-");
  const year = Number(yearStr);
  const month = Number(monthStr);
  if (month === 1) {
    return `${String(year - 1).padStart(4, "0")}-12`;
  }
  return `${String(year).padStart(4, "0")}-${String(month - 1).padStart(2, "0")}`;
}

/**
 * Builds a deterministic, PII-free financial snapshot directly from the canonical
 * accounting calculation engine (`src/domain/accounting/calculations.ts`).
 */
export function buildAnonymizedFinancialSnapshot(
  params: BuildSnapshotParams
): AnonymizedFinancialSnapshot {
  const adjustments = params.adjustments ?? [];
  const accountBalances = computeAllAccountBalances(
    params.accounts,
    params.transactions,
    adjustments
  );
  const assets = computeTotalKnownAssets(accountBalances);
  const currentFlow = computePeriodFlowSummary(params.transactions, params.periodMonth);
  const prevMonth = getPreviousMonthKey(params.periodMonth);
  const prevFlow = computePeriodFlowSummary(params.transactions, prevMonth);
  const hasPreviousMonth = prevFlow.income > 0 || prevFlow.expenses > 0;

  const breakdown = computeExpenseCategoryBreakdown(
    params.transactions,
    params.categories,
    params.periodMonth
  ).map((item) => ({
    categoryName: item.categoryName,
    totalIdr: item.amount,
    percentage: item.percentage,
  }));

  const categoryNameById = new Map(params.categories.map((cat) => [cat.id, cat.name]));

  const recentTransactions: AnonymizedRecentTransaction[] = params.transactions
    .filter(
      (tx) =>
        isActiveTransaction(tx) && extractMonthKey(tx.transactionDate) === params.periodMonth
    )
    .sort((a, b) => {
      if (a.transactionDate !== b.transactionDate) {
        return b.transactionDate.localeCompare(a.transactionDate);
      }
      return b.createdAt.localeCompare(a.createdAt);
    })
    .slice(0, MAX_RECENT_TRANSACTIONS)
    .map((tx) => ({
      date: tx.transactionDate,
      type: tx.transactionType,
      category:
        tx.transactionType === "TRANSFER"
          ? "Transfer"
          : tx.categoryId
            ? categoryNameById.get(tx.categoryId) ?? tx.categoryName ?? "Lainnya"
            : "Lainnya",
      amountIdr: tx.amount,
      note: sanitizeShortNote(tx.description || tx.notes),
    }));

  const expenseDeltaCents =
    BigInt(Math.round(currentFlow.expenses * 100)) -
    BigInt(Math.round(prevFlow.expenses * 100));

  return {
    periodMonth: params.periodMonth,
    currency: "IDR",
    totalKnownAssetsIdr: assets.totalKnownAssets,
    knownAccountCount: assets.knownAccountCount,
    unknownAccountCount: assets.unknownAccountCount,
    monthlyIncomeIdr: currentFlow.income,
    monthlyExpensesIdr: currentFlow.expenses,
    netCashFlowIdr: currentFlow.netCashFlow,
    savingsRatePct: currentFlow.savingsRate,
    expenseBreakdown: breakdown,
    previousMonthComparison: hasPreviousMonth
      ? {
          periodMonth: prevMonth,
          incomeIdr: prevFlow.income,
          expensesIdr: prevFlow.expenses,
          netCashFlowIdr: prevFlow.netCashFlow,
          expenseDeltaIdr: Number(expenseDeltaCents) / 100,
        }
      : null,
    recentTransactions,
  };
}
