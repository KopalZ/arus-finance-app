export type AccountingTransactionType = "INCOME" | "EXPENSE" | "TRANSFER";

export type CategoryType = "INCOME" | "EXPENSE";

export type TransactionSourceType = "MANUAL" | "GMAIL" | "CSV" | "IMPORT";

export interface Category {
  id: string;
  userId: string;
  name: string;
  categoryType: CategoryType;
  isDefault: boolean;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

/**
 * Canonical multi-user, multi-account ledger transaction aligned with ARUS_DATABASE_SCHEMA.md.
 */
export interface LedgerTransaction {
  id: string;
  userId: string;
  transactionType: AccountingTransactionType;
  /** Positive monetary amount; transactionType determines balance effect. */
  amount: number;
  /** Effective calendar date in YYYY-MM-DD (separate from audit createdAt). */
  transactionDate: string;
  description: string;
  /**
   * Source/primary account:
   * - INCOME: receiving account
   * - EXPENSE: paying account
   * - TRANSFER: source account
   */
  accountId: string;
  /** Required only for TRANSFER (must differ from accountId); null for INCOME/EXPENSE. */
  destinationAccountId: string | null;
  /** Required for INCOME/EXPENSE; null for TRANSFER. */
  categoryId: string | null;
  /** Optional resolved display label for UI convenience. */
  categoryName?: string | null;
  paymentMethod?: string | null;
  notes?: string | null;
  sourceType: TransactionSourceType;
  emailConnectionId?: string | null;
  createdAt: string;
  updatedAt: string;
  deletedAt: string | null;
  deletedBy: string | null;
  deletionReason?: string | null;
}

export type LedgerTransactionInput =
  | {
      transactionType: "INCOME" | "EXPENSE";
      amount: number;
      transactionDate: string;
      description: string;
      accountId: string;
      destinationAccountId?: null;
      categoryId: string;
      paymentMethod?: string | null;
      notes?: string | null;
    }
  | {
      transactionType: "TRANSFER";
      amount: number;
      transactionDate: string;
      description: string;
      accountId: string;
      destinationAccountId: string;
      categoryId?: null;
      paymentMethod?: string | null;
      notes?: string | null;
    };

export type LedgerSortField = "transactionDate" | "amount";
export type SortDirection = "asc" | "desc";

export interface LedgerTransactionFilters {
  search: string;
  transactionType: "ALL" | AccountingTransactionType;
  accountId: "ALL" | string;
  categoryId: "ALL" | string;
  dateFrom: string;
  dateTo: string;
  sortField: LedgerSortField;
  sortDirection: SortDirection;
  includeDeleted?: boolean;
}

export interface TotalKnownAssetsSummary {
  totalKnownAssets: number;
  hasUnknownBalances: boolean;
  knownAccountCount: number;
  unknownAccountCount: number;
}

export interface PeriodFlowSummary {
  income: number;
  expenses: number;
  netCashFlow: number;
  /** Null when period income is zero; negative values are valid. */
  savingsRate: number | null;
}

export interface AccountingFinancialSummary extends TotalKnownAssetsSummary {
  monthlyIncome: number;
  monthlyExpenses: number;
  monthlyCashFlow: number;
  /** Null when monthlyIncome is zero; negative values are valid. */
  savingsRate: number | null;
  transactionCount: number;
}

export interface MonthlySeriesPoint {
  monthKey: string; // YYYY-MM
  label: string;
  income: number;
  expenses: number;
  cashFlow: number;
}

export interface ExpenseCategoryBreakdownItem {
  categoryId: string;
  categoryName: string;
  amount: number;
  percentage: number;
  count: number;
}

export interface AccountingReportInsight {
  id: string;
  label: string;
  value: string;
  detail: string;
  tone: "positive" | "negative" | "neutral";
}
