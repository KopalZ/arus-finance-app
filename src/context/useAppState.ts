import { createContext, useContext } from "react";
import type { ValuationCalculationResult } from "../domain/accounting";
import type { ValuationRecordResult } from "../services/adjustmentService";
import type {
  Account,
  AccountAdjustment,
  AccountInput,
  CorrectionAdjustmentInput,
  ValuationUpdateInput,
} from "../types/account";
import type { EmailConnectionSummary } from "../types/integration";
import type {
  Category,
  CategoryType,
  LedgerTransaction,
  LedgerTransactionInput,
  UserProfile,
} from "../types/transaction";

export interface AppStateContextValue {
  accounts: Account[];
  categories: Category[];
  transactions: LedgerTransaction[];
  adjustments: AccountAdjustment[];
  emailConnections: EmailConnectionSummary[];
  profile: UserProfile;
  isLoading: boolean;
  loadError: string | null;
  retryLoad: () => Promise<void>;
  addTransaction: (input: LedgerTransactionInput) => Promise<LedgerTransaction>;
  updateTransaction: (id: string, input: LedgerTransactionInput) => Promise<LedgerTransaction>;
  softDeleteTransaction: (id: string, reason?: string) => Promise<LedgerTransaction>;
  restoreTransaction: (id: string) => Promise<LedgerTransaction>;
  addAccount: (input: AccountInput) => Promise<Account>;
  updateAccount: (id: string, input: AccountInput) => Promise<Account>;
  deactivateAccount: (id: string) => Promise<Account>;
  reactivateAccount: (id: string) => Promise<Account>;
  previewValuation: (input: ValuationUpdateInput) => Promise<ValuationCalculationResult>;
  recordValuation: (input: ValuationUpdateInput) => Promise<ValuationRecordResult>;
  recordCorrection: (input: CorrectionAdjustmentInput) => Promise<AccountAdjustment>;
  addCategory: (name: string, categoryType: CategoryType) => Promise<Category>;
  updateCategory: (id: string, name: string) => Promise<Category>;
  deactivateCategory: (id: string) => Promise<Category>;
  reactivateCategory: (id: string) => Promise<Category>;
}

export const AppStateContext = createContext<AppStateContextValue | null>(null);

export function useAppState(): AppStateContextValue {
  const ctx = useContext(AppStateContext);
  if (!ctx) {
    throw new Error("useAppState must be used within AppStateProvider");
  }
  return ctx;
}
