import { DEFAULT_USER_ID, INITIAL_MOCK_ACCOUNTS } from "../data/mockData";
import { validateAccountInput } from "../domain/accounting";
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
  reset(): Promise<Account[]>;
}

/**
 * Shared TR-5.1-03 & VALUATION guard helper for account updates across mock and Supabase services.
 */
export function assertAccountUpdateAllowed(
  existing: Account,
  input: AccountInput,
  context: AccountUpdateContext = {}
): void {
  const openingChanged =
    input.openingBalance !== existing.openingBalance ||
    input.openingBalanceDate !== existing.openingBalanceDate;

  const hasAnyTx =
    context.transactions?.some(
      (tx) => tx.accountId === existing.id || tx.destinationAccountId === existing.id
    ) ?? false;

  const hasAnyAdjustments =
    context.adjustments?.some((adj) => adj.accountId === existing.id) ?? false;

  // TR-5.1-03: Allow first-time baseline initialization (null -> known >= 0).
  // Once openingBalance is known, disallow subsequent changes if any transaction
  // (active or soft-deleted) or adjustment references this account.
  if (
    existing.openingBalance !== null &&
    openingChanged &&
    (hasAnyTx || hasAnyAdjustments)
  ) {
    throw new Error(
      "Saldo awal dan tanggal saldo awal terkunci karena rekening sudah memiliki riwayat transaksi atau penyesuaian."
    );
  }

  const hasValuationAdjustments =
    context.adjustments?.some(
      (adj) => adj.accountId === existing.id && adj.adjustmentType === "VALUATION"
    ) ?? false;

  if (input.accountType !== existing.accountType && hasValuationAdjustments) {
    throw new Error(
      "Jenis rekening tidak dapat diubah karena sudah memiliki riwayat penyesuaian valuasi investasi."
    );
  }
}

/**
 * In-memory async mock implementation of IAccountService.
 * Uses single lifecycle status `isActive` (OD-5.1-02) and TR-5.1-03 opening-balance guard.
 */
export class MockAccountService implements IAccountService {
  private readonly seedItems: readonly Account[];
  private items: Account[];

  constructor(initialItems: readonly Account[] = INITIAL_MOCK_ACCOUNTS) {
    this.seedItems = initialItems.map((item) => ({ ...item }));
    this.items = this.seedItems.map((item) => ({ ...item }));
  }

  async list(options?: { includeInactive?: boolean }): Promise<Account[]> {
    const includeInactive = options?.includeInactive ?? false;
    return this.items
      .filter((acc) => (includeInactive ? true : acc.isActive))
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
    if (!existing) {
      throw new Error(`Rekening ${id} tidak ditemukan.`);
    }

    assertAccountUpdateAllowed(existing, input, context);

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
    if (!existing) {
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
    if (!existing) {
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

  async reset(): Promise<Account[]> {
    this.items = this.seedItems.map((item) => ({ ...item }));
    return this.list();
  }
}

export const accountService: IAccountService = new MockAccountService();
