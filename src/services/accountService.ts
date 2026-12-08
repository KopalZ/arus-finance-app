import { DEFAULT_USER_ID, INITIAL_MOCK_ACCOUNTS } from "../data/mockData";
import {
  isActiveAdjustment,
  isActiveTransaction,
  validateAccountInput,
} from "../domain/accounting";
import type { Account, AccountAdjustment, AccountInput } from "../types/account";
import type { LedgerTransaction } from "../types/transaction";

export interface AccountUpdateContext {
  transactions?: readonly LedgerTransaction[];
  adjustments?: readonly AccountAdjustment[];
}

export interface IAccountService {
  list(options?: { includeInactive?: boolean }): Promise<Account[]>;
  create(input: AccountInput): Promise<Account>;
  update(id: string, input: AccountInput, context?: AccountUpdateContext): Promise<Account>;
  deactivate(id: string): Promise<Account>;
  reactivate(id: string): Promise<Account>;
  /** @deprecated Prefer deactivate(id) for non-destructive account deactivation. */
  archive(id: string): Promise<Account>;
  reset(): Promise<Account[]>;
}

/**
 * In-memory async mock implementation of IAccountService.
 * Replaceable by a Supabase PostgreSQL repository without changing UI components.
 */
export class MockAccountService implements IAccountService {
  private items: Account[] = INITIAL_MOCK_ACCOUNTS.map((item) => ({ ...item }));

  async list(options?: { includeInactive?: boolean }): Promise<Account[]> {
    const includeInactive = options?.includeInactive ?? false;
    return this.items
      .filter((acc) => {
        if (acc.deletedAt !== null) return false;
        return includeInactive ? true : acc.isActive;
      })
      .map((acc) => ({ ...acc }));
  }

  async create(input: AccountInput): Promise<Account> {
    const validation = validateAccountInput(input);
    if (!validation.valid) {
      throw new Error(validation.errors.join(" "));
    }

    const now = new Date().toISOString();
    const created: Account = {
      id: `acc-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      userId: DEFAULT_USER_ID,
      name: input.name.trim(),
      accountType: input.accountType,
      institutionName: input.institutionName?.trim() || null,
      currency: "IDR",
      openingBalance: input.openingBalance,
      openingBalanceDate: input.openingBalanceDate,
      isActive: input.isActive ?? true,
      notes: input.notes?.trim() || null,
      createdAt: now,
      updatedAt: now,
      deletedAt: null,
      deletedBy: null,
    };
    this.items = [...this.items, created];
    return { ...created };
  }

  async update(
    id: string,
    input: AccountInput,
    context: AccountUpdateContext = {}
  ): Promise<Account> {
    const validation = validateAccountInput(input);
    if (!validation.valid) {
      throw new Error(validation.errors.join(" "));
    }

    const existing = this.items.find((acc) => acc.id === id);
    if (!existing || existing.deletedAt !== null) {
      throw new Error(`Rekening ${id} tidak ditemukan.`);
    }

    const openingChanged =
      input.openingBalance !== existing.openingBalance ||
      input.openingBalanceDate !== existing.openingBalanceDate;

    const hasActiveTx =
      context.transactions?.some(
        (tx) =>
          isActiveTransaction(tx) &&
          (tx.accountId === id || tx.destinationAccountId === id)
      ) ?? false;

    const hasActiveAdjustments =
      context.adjustments?.some(
        (adj) => isActiveAdjustment(adj) && adj.accountId === id
      ) ?? false;

    if (openingChanged && (hasActiveTx || hasActiveAdjustments)) {
      throw new Error(
        "Saldo awal dan tanggal saldo awal tidak dapat diubah langsung karena rekening sudah memiliki transaksi atau penyesuaian aktif."
      );
    }

    const hasValuationAdjustments =
      context.adjustments?.some(
        (adj) =>
          isActiveAdjustment(adj) &&
          adj.accountId === id &&
          adj.adjustmentType === "VALUATION"
      ) ?? false;

    if (input.accountType !== existing.accountType && hasValuationAdjustments) {
      throw new Error(
        "Jenis rekening tidak dapat diubah karena sudah memiliki riwayat penyesuaian valuasi investasi."
      );
    }

    const updated: Account = {
      ...existing,
      name: input.name.trim(),
      accountType: input.accountType,
      institutionName: input.institutionName?.trim() || null,
      openingBalance: input.openingBalance,
      openingBalanceDate: input.openingBalanceDate,
      isActive: input.isActive ?? existing.isActive,
      notes: input.notes?.trim() || null,
      updatedAt: new Date().toISOString(),
    };
    this.items = this.items.map((acc) => (acc.id === id ? updated : acc));
    return { ...updated };
  }

  async deactivate(id: string): Promise<Account> {
    const existing = this.items.find((acc) => acc.id === id);
    if (!existing || existing.deletedAt !== null) {
      throw new Error(`Rekening ${id} tidak ditemukan.`);
    }

    const updated: Account = {
      ...existing,
      isActive: false,
      updatedAt: new Date().toISOString(),
    };
    this.items = this.items.map((acc) => (acc.id === id ? updated : acc));
    return { ...updated };
  }

  async reactivate(id: string): Promise<Account> {
    const existing = this.items.find((acc) => acc.id === id);
    if (!existing || existing.deletedAt !== null) {
      throw new Error(`Rekening ${id} tidak ditemukan.`);
    }

    const updated: Account = {
      ...existing,
      isActive: true,
      updatedAt: new Date().toISOString(),
    };
    this.items = this.items.map((acc) => (acc.id === id ? updated : acc));
    return { ...updated };
  }

  async archive(id: string): Promise<Account> {
    return this.deactivate(id);
  }

  async reset(): Promise<Account[]> {
    this.items = INITIAL_MOCK_ACCOUNTS.map((item) => ({ ...item }));
    return this.list();
  }
}

export const accountService: IAccountService = new MockAccountService();
