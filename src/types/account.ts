/**
 * Asset account types supported in Arus v1.
 * Credit cards, loans, and liabilities are deferred until a dedicated liability model is designed.
 */
export type AccountType = "CASH" | "BANK" | "E_WALLET" | "INVESTMENT" | "OTHER";

export type AccountBalanceStatus = "KNOWN" | "BALANCE_UNKNOWN";

export interface Account {
  id: string;
  userId: string;
  name: string;
  accountType: AccountType;
  institutionName: string | null;
  currency: "IDR";
  /**
   * NULL means opening balance is unknown / not yet configured.
   * 0 means the user explicitly confirmed a zero opening balance.
   */
  openingBalance: number | null;
  /**
   * Calendar date (YYYY-MM-DD) required whenever openingBalance is non-null.
   */
  openingBalanceDate: string | null;
  isActive: boolean;
  notes?: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface AccountInput {
  name: string;
  accountType: AccountType;
  institutionName?: string | null;
  openingBalance: number | null;
  openingBalanceDate: string | null;
  isActive?: boolean;
  notes?: string | null;
}

export interface AccountBalanceView {
  accountId: string;
  status: AccountBalanceStatus;
  balance: number | null;
  openingBalance: number | null;
  openingBalanceDate: string | null;
  incomeTotal: number;
  expenseTotal: number;
  transferInTotal: number;
  transferOutTotal: number;
  adjustmentsTotal: number;
}

export type AdjustmentType = "VALUATION" | "CORRECTION";

/**
 * Represents investment valuation changes or balance corrections.
 * Adjustments affect account balance and total assets, never income, expenses, or net cash flow.
 */
export interface AccountAdjustment {
  id: string;
  userId: string;
  accountId: string;
  adjustmentType: AdjustmentType;
  amountDelta: number;
  effectiveDate: string; // YYYY-MM-DD
  previousValue: number | null;
  newValue: number | null;
  note: string | null;
  createdAt: string;
  createdBy: string;
}

export interface ValuationUpdateInput {
  accountId: string;
  newValue: number;
  effectiveDate: string; // YYYY-MM-DD
  note?: string | null;
}

export interface CorrectionAdjustmentInput {
  accountId: string;
  amountDelta: number;
  effectiveDate: string; // YYYY-MM-DD
  note: string;
}
