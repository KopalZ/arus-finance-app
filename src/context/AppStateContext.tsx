import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { ReactNode } from "react";
import { DEFAULT_EMAIL_CONNECTIONS } from "../data/mockData";
import type { ValuationCalculationResult } from "../domain/accounting";
import { getServices } from "../services";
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
import {
  EMPTY_LEDGER_SLICE,
  buildActiveOwnerKey,
  buildUserProfileFromAuth,
  selectAlignedLedgerSlice,
} from "./sessionHelpers";
import type { LedgerSessionSlice } from "./sessionHelpers";
import { AppStateContext } from "./useAppState";
import type { AppStateContextValue } from "./useAppState";
import { useAuth } from "./useAuth";

/**
 * Holds session ledger state resolved through the service registry (src/services/index.ts).
 * Financial data is NEVER persisted to localStorage and is strictly isolated by
 * authenticated user identity: any sign-out or user change immediately clears memory state.
 */
export function AppStateProvider({ children }: { children: ReactNode }) {
  const { user, profileName, authMode, isLoading: authLoading } = useAuth();
  const services = useMemo(() => getServices(authMode), [authMode]);

  const [sessionSlice, setSessionSlice] = useState<LedgerSessionSlice>(EMPTY_LEDGER_SLICE);
  const previousOwnerKeyRef = useRef<string | null>(null);
  const latestOwnerKeyRef = useRef<string | null>(null);

  const activeOwnerKey = buildActiveOwnerKey({
    authMode,
    authLoading,
    userId: user?.id,
  });

  useEffect(() => {
    latestOwnerKeyRef.current = activeOwnerKey;
  }, [activeOwnerKey]);

  useEffect(() => {
    let active = true;
    const prevOwnerKey = previousOwnerKeyRef.current;

    if (!activeOwnerKey) {
      previousOwnerKeyRef.current = null;
      void Promise.all([
        services.accountService.reset(),
        services.categoryService.reset(),
        services.transactionService.reset(),
        services.adjustmentService.reset(),
      ])
        .then(() => {
          if (!active) return;
          setSessionSlice(EMPTY_LEDGER_SLICE);
        })
        .catch(() => {
          if (!active) return;
          setSessionSlice(EMPTY_LEDGER_SLICE);
        });

      return () => {
        active = false;
      };
    }

    const shouldResetBeforeHydrate =
      prevOwnerKey !== null && prevOwnerKey !== activeOwnerKey;
    previousOwnerKeyRef.current = activeOwnerKey;

    async function hydrateForActiveUser(ownerKey: string, resetFirst: boolean) {
      try {
        if (resetFirst) {
          await Promise.all([
            services.accountService.reset(),
            services.categoryService.reset(),
            services.transactionService.reset(),
            services.adjustmentService.reset(),
          ]);
        }

        const [accList, catList, txList, adjList] = await Promise.all([
          services.accountService.list({ includeInactive: true }),
          services.categoryService.list({ includeInactive: true }),
          services.transactionService.list({ includeDeleted: true }),
          services.adjustmentService.list(),
        ]);

        if (!active) return;
        setSessionSlice({
          ownerKey,
          accounts: accList,
          categories: catList,
          transactions: txList,
          adjustments: adjList,
          isLoading: false,
          loadError: null,
        });
      } catch (err) {
        if (!active) return;
        setSessionSlice({
          ownerKey,
          accounts: [],
          categories: [],
          transactions: [],
          adjustments: [],
          isLoading: false,
          loadError:
            err instanceof Error
              ? err.message
              : "Gagal memuat data ruang kerja. Silakan coba lagi.",
        });
      }
    }

    void hydrateForActiveUser(activeOwnerKey, shouldResetBeforeHydrate);
    return () => {
      active = false;
    };
  }, [activeOwnerKey, services]);

  const retryLoad = useCallback(async (): Promise<void> => {
    if (!activeOwnerKey) return;

    const ownerKeyAtCall = activeOwnerKey;
    setSessionSlice((prev) => ({
      ...prev,
      ownerKey: ownerKeyAtCall,
      isLoading: true,
      loadError: null,
    }));

    try {
      const [accList, catList, txList, adjList] = await Promise.all([
        services.accountService.list({ includeInactive: true }),
        services.categoryService.list({ includeInactive: true }),
        services.transactionService.list({ includeDeleted: true }),
        services.adjustmentService.list(),
      ]);

      if (latestOwnerKeyRef.current !== ownerKeyAtCall) return;
      setSessionSlice({
        ownerKey: ownerKeyAtCall,
        accounts: accList,
        categories: catList,
        transactions: txList,
        adjustments: adjList,
        isLoading: false,
        loadError: null,
      });
    } catch (err) {
      if (latestOwnerKeyRef.current !== ownerKeyAtCall) return;
      setSessionSlice({
        ownerKey: ownerKeyAtCall,
        accounts: [],
        categories: [],
        transactions: [],
        adjustments: [],
        isLoading: false,
        loadError:
          err instanceof Error
            ? err.message
            : "Gagal memuat data ruang kerja. Silakan coba lagi.",
      });
    }
  }, [activeOwnerKey, services]);

  const alignedSlice = useMemo(
    () => selectAlignedLedgerSlice(sessionSlice, activeOwnerKey, authLoading),
    [sessionSlice, activeOwnerKey, authLoading]
  );

  const { accounts, categories, transactions, adjustments, isLoading, loadError } = alignedSlice;

  const emailConnections = useMemo<EmailConnectionSummary[]>(
    () => (authMode === "supabase" ? [] : DEFAULT_EMAIL_CONNECTIONS),
    [authMode]
  );

  const profile = useMemo<UserProfile>(
    () => buildUserProfileFromAuth({ user, profileName }),
    [user, profileName]
  );

  const validationOwnerId = accounts[0]?.userId ?? profile.id;

  const patchActiveSlice = useCallback(
    (expectedOwnerKey: string | null, patch: Partial<LedgerSessionSlice>) => {
      if (!expectedOwnerKey) return;
      setSessionSlice((prev) =>
        prev.ownerKey === expectedOwnerKey ? { ...prev, ...patch } : prev
      );
    },
    []
  );

  const addTransaction = useCallback(
    async (input: LedgerTransactionInput): Promise<LedgerTransaction> => {
      const ownerKeyAtCall = activeOwnerKey;
      const created = await services.transactionService.create(input, {
        userId: validationOwnerId,
        accounts,
        categories,
      });
      patchActiveSlice(ownerKeyAtCall, {
        transactions: await services.transactionService.list({ includeDeleted: true }),
      });
      return created;
    },
    [activeOwnerKey, services, validationOwnerId, accounts, categories, patchActiveSlice]
  );

  const updateTransaction = useCallback(
    async (id: string, input: LedgerTransactionInput): Promise<LedgerTransaction> => {
      const ownerKeyAtCall = activeOwnerKey;
      const existingTx = transactions.find((tx) => tx.id === id);
      const updated = await services.transactionService.update(id, input, {
        userId: validationOwnerId,
        accounts,
        categories,
        preservedAccountId: existingTx?.accountId ?? null,
        preservedDestinationAccountId: existingTx?.destinationAccountId ?? null,
        preservedCategoryId: existingTx?.categoryId ?? null,
        preservedTransactionType: existingTx?.transactionType ?? null,
      });
      patchActiveSlice(ownerKeyAtCall, {
        transactions: await services.transactionService.list({ includeDeleted: true }),
      });
      return updated;
    },
    [activeOwnerKey, services, transactions, validationOwnerId, accounts, categories, patchActiveSlice]
  );

  const softDeleteTransaction = useCallback(
    async (id: string, reason?: string): Promise<LedgerTransaction> => {
      const ownerKeyAtCall = activeOwnerKey;
      const deleted = await services.transactionService.softDelete(id, reason);
      patchActiveSlice(ownerKeyAtCall, {
        transactions: await services.transactionService.list({ includeDeleted: true }),
      });
      return deleted;
    },
    [activeOwnerKey, services, patchActiveSlice]
  );

  const restoreTransaction = useCallback(
    async (id: string): Promise<LedgerTransaction> => {
      const ownerKeyAtCall = activeOwnerKey;
      const restored = await services.transactionService.restore(id, {
        userId: validationOwnerId,
        accounts,
        categories,
      });
      patchActiveSlice(ownerKeyAtCall, {
        transactions: await services.transactionService.list({ includeDeleted: true }),
      });
      return restored;
    },
    [activeOwnerKey, services, validationOwnerId, accounts, categories, patchActiveSlice]
  );

  const addAccount = useCallback(
    async (input: AccountInput): Promise<Account> => {
      const ownerKeyAtCall = activeOwnerKey;
      const created = await services.accountService.create(input);
      patchActiveSlice(ownerKeyAtCall, {
        accounts: await services.accountService.list({ includeInactive: true }),
      });
      return created;
    },
    [activeOwnerKey, services, patchActiveSlice]
  );

  const updateAccount = useCallback(
    async (id: string, input: AccountInput): Promise<Account> => {
      const ownerKeyAtCall = activeOwnerKey;
      const updated = await services.accountService.update(id, input, {
        transactions,
        adjustments,
      });
      patchActiveSlice(ownerKeyAtCall, {
        accounts: await services.accountService.list({ includeInactive: true }),
      });
      return updated;
    },
    [activeOwnerKey, services, transactions, adjustments, patchActiveSlice]
  );

  const deactivateAccount = useCallback(
    async (id: string): Promise<Account> => {
      const ownerKeyAtCall = activeOwnerKey;
      const updated = await services.accountService.deactivate(id);
      patchActiveSlice(ownerKeyAtCall, {
        accounts: await services.accountService.list({ includeInactive: true }),
      });
      return updated;
    },
    [activeOwnerKey, services, patchActiveSlice]
  );

  const reactivateAccount = useCallback(
    async (id: string): Promise<Account> => {
      const ownerKeyAtCall = activeOwnerKey;
      const updated = await services.accountService.reactivate(id);
      patchActiveSlice(ownerKeyAtCall, {
        accounts: await services.accountService.list({ includeInactive: true }),
      });
      return updated;
    },
    [activeOwnerKey, services, patchActiveSlice]
  );

  const previewValuation = useCallback(
    async (input: ValuationUpdateInput): Promise<ValuationCalculationResult> => {
      const targetAccount = accounts.find((acc) => acc.id === input.accountId);
      return services.adjustmentService.previewValuation(input, {
        account: targetAccount,
        transactions,
        adjustments,
      });
    },
    [services, accounts, transactions, adjustments]
  );

  const recordValuation = useCallback(
    async (input: ValuationUpdateInput): Promise<ValuationRecordResult> => {
      const ownerKeyAtCall = activeOwnerKey;
      const targetAccount = accounts.find((acc) => acc.id === input.accountId);
      const result = await services.adjustmentService.recordValuation(input, {
        account: targetAccount,
        transactions,
        adjustments,
      });
      patchActiveSlice(ownerKeyAtCall, {
        adjustments: await services.adjustmentService.list(),
      });
      return result;
    },
    [activeOwnerKey, services, accounts, transactions, adjustments, patchActiveSlice]
  );

  const recordCorrection = useCallback(
    async (input: CorrectionAdjustmentInput): Promise<AccountAdjustment> => {
      const ownerKeyAtCall = activeOwnerKey;
      const targetAccount = accounts.find((acc) => acc.id === input.accountId);
      const created = await services.adjustmentService.recordCorrection(input, {
        account: targetAccount,
      });
      patchActiveSlice(ownerKeyAtCall, {
        adjustments: await services.adjustmentService.list(),
      });
      return created;
    },
    [activeOwnerKey, services, accounts, patchActiveSlice]
  );

  const addCategory = useCallback(
    async (name: string, categoryType: CategoryType): Promise<Category> => {
      const ownerKeyAtCall = activeOwnerKey;
      const created = await services.categoryService.create(name, categoryType);
      patchActiveSlice(ownerKeyAtCall, {
        categories: await services.categoryService.list({ includeInactive: true }),
      });
      return created;
    },
    [activeOwnerKey, services, patchActiveSlice]
  );

  const updateCategory = useCallback(
    async (id: string, name: string): Promise<Category> => {
      const ownerKeyAtCall = activeOwnerKey;
      const updated = await services.categoryService.update(id, name);
      patchActiveSlice(ownerKeyAtCall, {
        categories: await services.categoryService.list({ includeInactive: true }),
      });
      return updated;
    },
    [activeOwnerKey, services, patchActiveSlice]
  );

  const deactivateCategory = useCallback(
    async (id: string): Promise<Category> => {
      const ownerKeyAtCall = activeOwnerKey;
      const deactivated = await services.categoryService.deactivate(id);
      patchActiveSlice(ownerKeyAtCall, {
        categories: await services.categoryService.list({ includeInactive: true }),
      });
      return deactivated;
    },
    [activeOwnerKey, services, patchActiveSlice]
  );

  const reactivateCategory = useCallback(
    async (id: string): Promise<Category> => {
      const ownerKeyAtCall = activeOwnerKey;
      const reactivated = await services.categoryService.reactivate(id);
      patchActiveSlice(ownerKeyAtCall, {
        categories: await services.categoryService.list({ includeInactive: true }),
      });
      return reactivated;
    },
    [activeOwnerKey, services, patchActiveSlice]
  );

  const value = useMemo<AppStateContextValue>(
    () => ({
      accounts,
      categories,
      transactions,
      adjustments,
      emailConnections,
      profile,
      isLoading,
      loadError,
      retryLoad,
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
      recordCorrection,
      addCategory,
      updateCategory,
      deactivateCategory,
      reactivateCategory,
    }),
    [
      accounts,
      categories,
      transactions,
      adjustments,
      emailConnections,
      profile,
      isLoading,
      loadError,
      retryLoad,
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
      recordCorrection,
      addCategory,
      updateCategory,
      deactivateCategory,
      reactivateCategory,
    ]
  );

  return <AppStateContext.Provider value={value}>{children}</AppStateContext.Provider>;
}
