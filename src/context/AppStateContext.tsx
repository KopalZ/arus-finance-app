import { useCallback, useEffect, useMemo, useState } from "react";
import type { ReactNode } from "react";
import {
  DEFAULT_EMAIL_CONNECTIONS,
  DEFAULT_USER_PROFILE,
  INITIAL_MOCK_ACCOUNTS,
  INITIAL_MOCK_ADJUSTMENTS,
  INITIAL_MOCK_CATEGORIES,
  INITIAL_MOCK_TRANSACTIONS,
} from "../data/mockData";
import type { ValuationCalculationResult } from "../domain/accounting";
import { accountService } from "../services/accountService";
import { adjustmentService } from "../services/adjustmentService";
import type { ValuationRecordResult } from "../services/adjustmentService";
import { categoryService } from "../services/categoryService";
import { transactionService } from "../services/transactionService";
import type {
  Account,
  AccountAdjustment,
  AccountInput,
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
import { AppStateContext } from "./useAppState";
import type { AppStateContextValue } from "./useAppState";

/**
 * Holds session state backed by async mock services.
 * Financial data is intentionally NOT persisted to localStorage.
 */
export function AppStateProvider({ children }: { children: ReactNode }) {
  const [accounts, setAccounts] = useState<Account[]>(() =>
    INITIAL_MOCK_ACCOUNTS.map((a) => ({ ...a }))
  );
  const [categories, setCategories] = useState<Category[]>(() =>
    INITIAL_MOCK_CATEGORIES.map((c) => ({ ...c }))
  );
  const [transactions, setTransactions] = useState<LedgerTransaction[]>(() =>
    INITIAL_MOCK_TRANSACTIONS.map((t) => ({ ...t }))
  );
  const [adjustments, setAdjustments] = useState<AccountAdjustment[]>(() =>
    INITIAL_MOCK_ADJUSTMENTS.map((a) => ({ ...a }))
  );
  const [emailConnections] = useState<EmailConnectionSummary[]>(DEFAULT_EMAIL_CONNECTIONS);
  const [profile, setProfile] = useState<UserProfile>(DEFAULT_USER_PROFILE);
  const [isLoading, setIsLoading] = useState<boolean>(true);

  useEffect(() => {
    let active = true;
    async function hydrateFromServices() {
      try {
        const [accList, catList, txList, adjList] = await Promise.all([
          accountService.list({ includeInactive: true }),
          categoryService.list({ includeInactive: true }),
          transactionService.list({ includeDeleted: true }),
          adjustmentService.list({ includeDeleted: false }),
        ]);
        if (!active) return;
        setAccounts(accList);
        setCategories(catList);
        setTransactions(txList);
        setAdjustments(adjList);
      } finally {
        if (active) {
          setIsLoading(false);
        }
      }
    }
    void hydrateFromServices();
    return () => {
      active = false;
    };
  }, []);

  const addTransaction = useCallback(
    async (input: LedgerTransactionInput): Promise<LedgerTransaction> => {
      const created = await transactionService.create(input, {
        userId: profile.id,
        accounts,
        categories,
      });
      setTransactions(await transactionService.list({ includeDeleted: true }));
      return created;
    },
    [profile.id, accounts, categories]
  );

  const updateTransaction = useCallback(
    async (id: string, input: LedgerTransactionInput): Promise<LedgerTransaction> => {
      const updated = await transactionService.update(id, input, {
        userId: profile.id,
        accounts,
        categories,
      });
      setTransactions(await transactionService.list({ includeDeleted: true }));
      return updated;
    },
    [profile.id, accounts, categories]
  );

  const softDeleteTransaction = useCallback(
    async (id: string, reason?: string): Promise<LedgerTransaction> => {
      const deleted = await transactionService.softDelete(id, reason);
      setTransactions(await transactionService.list({ includeDeleted: true }));
      return deleted;
    },
    []
  );

  const restoreTransaction = useCallback(
    async (id: string): Promise<LedgerTransaction> => {
      const restored = await transactionService.restore(id, {
        userId: profile.id,
        accounts,
        categories,
      });
      setTransactions(await transactionService.list({ includeDeleted: true }));
      return restored;
    },
    [profile.id, accounts, categories]
  );

  const addAccount = useCallback(async (input: AccountInput): Promise<Account> => {
    const created = await accountService.create(input);
    setAccounts(await accountService.list({ includeInactive: true }));
    return created;
  }, []);

  const updateAccount = useCallback(
    async (id: string, input: AccountInput): Promise<Account> => {
      const updated = await accountService.update(id, input, {
        transactions,
        adjustments,
      });
      setAccounts(await accountService.list({ includeInactive: true }));
      return updated;
    },
    [transactions, adjustments]
  );

  const deactivateAccount = useCallback(async (id: string): Promise<Account> => {
    const updated = await accountService.deactivate(id);
    setAccounts(await accountService.list({ includeInactive: true }));
    return updated;
  }, []);

  const reactivateAccount = useCallback(async (id: string): Promise<Account> => {
    const updated = await accountService.reactivate(id);
    setAccounts(await accountService.list({ includeInactive: true }));
    return updated;
  }, []);

  const previewValuation = useCallback(
    async (input: ValuationUpdateInput): Promise<ValuationCalculationResult> => {
      const targetAccount = accounts.find((acc) => acc.id === input.accountId);
      return adjustmentService.previewValuation(input, {
        account: targetAccount,
        transactions,
      });
    },
    [accounts, transactions]
  );

  const recordValuation = useCallback(
    async (input: ValuationUpdateInput): Promise<ValuationRecordResult> => {
      const targetAccount = accounts.find((acc) => acc.id === input.accountId);
      const result = await adjustmentService.recordValuation(input, {
        account: targetAccount,
        transactions,
      });
      setAdjustments(await adjustmentService.list({ includeDeleted: false }));
      return result;
    },
    [accounts, transactions]
  );

  const addCategory = useCallback(
    async (name: string, categoryType: CategoryType): Promise<Category> => {
      const created = await categoryService.create(name, categoryType);
      setCategories(await categoryService.list({ includeInactive: true }));
      return created;
    },
    []
  );

  const updateCategory = useCallback(async (id: string, name: string): Promise<Category> => {
    const updated = await categoryService.update(id, name);
    setCategories(await categoryService.list({ includeInactive: true }));
    return updated;
  }, []);

  const deactivateCategory = useCallback(async (id: string): Promise<Category> => {
    const deactivated = await categoryService.deactivate(id);
    setCategories(await categoryService.list({ includeInactive: true }));
    return deactivated;
  }, []);

  const reactivateCategory = useCallback(async (id: string): Promise<Category> => {
    const reactivated = await categoryService.reactivate(id);
    setCategories(await categoryService.list({ includeInactive: true }));
    return reactivated;
  }, []);

  const updateProfile = useCallback((next: Pick<UserProfile, "fullName" | "email">): void => {
    setProfile((prev) => ({
      ...prev,
      fullName: next.fullName.trim(),
      email: next.email.trim(),
      updatedAt: new Date().toISOString(),
    }));
  }, []);

  const value = useMemo<AppStateContextValue>(
    () => ({
      accounts,
      categories,
      transactions,
      adjustments,
      emailConnections,
      profile,
      isLoading,
      addTransaction,
      updateTransaction,
      softDeleteTransaction,
      restoreTransaction,
      addAccount,
      updateAccount,
      deactivateAccount,
      reactivateAccount,
      previewValuation,
      recordValuation,
      addCategory,
      updateCategory,
      deactivateCategory,
      reactivateCategory,
      updateProfile,
    }),
    [
      accounts,
      categories,
      transactions,
      adjustments,
      emailConnections,
      profile,
      isLoading,
      addTransaction,
      updateTransaction,
      softDeleteTransaction,
      restoreTransaction,
      addAccount,
      updateAccount,
      deactivateAccount,
      reactivateAccount,
      previewValuation,
      recordValuation,
      addCategory,
      updateCategory,
      deactivateCategory,
      reactivateCategory,
      updateProfile,
    ]
  );

  return <AppStateContext.Provider value={value}>{children}</AppStateContext.Provider>;
}
