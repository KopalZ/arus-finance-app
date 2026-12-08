export type {
  AccountingFinancialSummary,
  AccountingFinancialSummary as FinancialSummary,
  AccountingReportInsight,
  AccountingReportInsight as ReportInsight,
  AccountingTransactionType,
  AccountingTransactionType as TransactionType,
  Category,
  CategoryType,
  ExpenseCategoryBreakdownItem,
  LedgerSortField,
  LedgerSortField as SortField,
  LedgerTransaction,
  LedgerTransaction as Transaction,
  LedgerTransactionFilters,
  LedgerTransactionFilters as TransactionFilters,
  LedgerTransactionInput,
  LedgerTransactionInput as TransactionInput,
  MonthlySeriesPoint,
  MonthlySeriesPoint as MonthlyCashFlowPoint,
  PeriodFlowSummary,
  SortDirection,
  TotalKnownAssetsSummary,
  TransactionSourceType,
} from "../domain/accounting/types";

export interface UserProfile {
  id: string; // Future Supabase user UUID (auth.users.id)
  fullName: string;
  email: string; // Prototype auth email; stored on auth.users in Supabase
  baseCurrency: "IDR";
  createdAt: string;
  updatedAt: string;
}

export const PAYMENT_METHODS: readonly string[] = [
  "Transfer Bank",
  "Virtual Account",
  "QRIS",
  "Kartu Debit",
  "Uang Elektronik",
  "Tunai",
] as const;
