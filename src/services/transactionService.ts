import {
  CURRENT_MONTH_KEY,
  DEFAULT_USER_ID,
  INITIAL_MOCK_TRANSACTIONS,
} from "../data/mockData";
import {
  extractMonthKey,
  isActiveTransaction,
  validateLedgerTransactionInput,
} from "../domain/accounting";
import type { TransactionValidationContext } from "../domain/accounting";
import type { Account } from "../types/account";
import type {
  Category,
  LedgerTransaction,
  LedgerTransactionFilters,
  LedgerTransactionInput,
} from "../types/transaction";

/**
 * Service abstraction separating UI components from data storage.
 * Phase 2 uses an async in-memory mock implementation; later phases can swap in
 * Supabase PostgreSQL repositories and RPCs behind these exact Promise contracts.
 */
export interface ITransactionService {
  list(options?: { includeDeleted?: boolean }): Promise<LedgerTransaction[]>;
  create(
    input: LedgerTransactionInput,
    context?: TransactionValidationContext
  ): Promise<LedgerTransaction>;
  update(
    id: string,
    input: LedgerTransactionInput,
    context?: TransactionValidationContext
  ): Promise<LedgerTransaction>;
  softDelete(id: string, reason?: string): Promise<LedgerTransaction>;
  restore(id: string, context?: TransactionValidationContext): Promise<LedgerTransaction>;
  reset(): Promise<LedgerTransaction[]>;
}

export class MockTransactionService implements ITransactionService {
  private readonly seedItems: readonly LedgerTransaction[];
  private items: LedgerTransaction[];

  constructor(initialItems: readonly LedgerTransaction[] = INITIAL_MOCK_TRANSACTIONS) {
    this.seedItems = initialItems.map((item) => ({ ...item }));
    this.items = this.seedItems.map((item) => ({ ...item }));
  }

  async list(options?: { includeDeleted?: boolean }): Promise<LedgerTransaction[]> {
    const includeDeleted = options?.includeDeleted ?? false;
    return this.items
      .filter((item) => (includeDeleted ? true : item.deletedAt === null))
      .sort((a, b) => {
        if (a.transactionDate !== b.transactionDate) {
          return b.transactionDate.localeCompare(a.transactionDate);
        }
        return b.createdAt.localeCompare(a.createdAt);
      })
      .map((item) => ({ ...item }));
  }

  async create(
    input: LedgerTransactionInput,
    context: TransactionValidationContext = {}
  ): Promise<LedgerTransaction> {
    const validation = validateLedgerTransactionInput(input, {
      userId: context.userId ?? DEFAULT_USER_ID,
      accounts: context.accounts,
      categories: context.categories,
    });
    if (!validation.valid) {
      throw new Error(validation.errors.join(" "));
    }

    const resolvedCategoryName =
      input.transactionType === "TRANSFER"
        ? null
        : context.categories?.find((cat) => cat.id === input.categoryId)?.name ?? null;

    const now = new Date().toISOString();
    const created: LedgerTransaction = {
      id: `tx-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      userId: DEFAULT_USER_ID,
      transactionType: input.transactionType,
      amount: input.amount,
      transactionDate: input.transactionDate,
      description: input.description.trim(),
      accountId: input.accountId,
      destinationAccountId:
        input.transactionType === "TRANSFER" ? input.destinationAccountId : null,
      categoryId: input.transactionType === "TRANSFER" ? null : input.categoryId,
      categoryName: resolvedCategoryName,
      paymentMethod: input.paymentMethod?.trim() || null,
      notes: input.notes?.trim() || null,
      sourceType: "MANUAL",
      emailConnectionId: null,
      createdAt: now,
      updatedAt: now,
      deletedAt: null,
      deletedBy: null,
      deletionReason: null,
    };

    this.items = [created, ...this.items];
    return { ...created };
  }

  async update(
    id: string,
    input: LedgerTransactionInput,
    context: TransactionValidationContext = {}
  ): Promise<LedgerTransaction> {
    const existing = this.items.find((item) => item.id === id);
    if (!existing) {
      throw new Error(`Transaksi ${id} tidak ditemukan.`);
    }
    if (existing.deletedAt !== null) {
      throw new Error("Transaksi yang sudah dihapus harus dipulihkan sebelum diubah.");
    }

    const validation = validateLedgerTransactionInput(input, {
      userId: context.userId ?? existing.userId,
      accounts: context.accounts,
      categories: context.categories,
      preservedCategoryId: context.preservedCategoryId ?? existing.categoryId,
    });
    if (!validation.valid) {
      throw new Error(validation.errors.join(" "));
    }

    const resolvedCategoryName =
      input.transactionType === "TRANSFER"
        ? null
        : context.categories?.find((cat) => cat.id === input.categoryId)?.name ??
          existing.categoryName ??
          null;

    const updated: LedgerTransaction = {
      ...existing,
      transactionType: input.transactionType,
      amount: input.amount,
      transactionDate: input.transactionDate,
      description: input.description.trim(),
      accountId: input.accountId,
      destinationAccountId:
        input.transactionType === "TRANSFER" ? input.destinationAccountId : null,
      categoryId: input.transactionType === "TRANSFER" ? null : input.categoryId,
      categoryName: resolvedCategoryName,
      paymentMethod: input.paymentMethod?.trim() || null,
      notes: input.notes?.trim() || null,
      updatedAt: new Date().toISOString(),
    };

    this.items = this.items.map((item) => (item.id === id ? updated : item));
    return { ...updated };
  }

  async softDelete(id: string, reason?: string): Promise<LedgerTransaction> {
    const existing = this.items.find((item) => item.id === id);
    if (!existing) {
      throw new Error(`Transaksi ${id} tidak ditemukan.`);
    }
    if (existing.deletedAt !== null) {
      return { ...existing };
    }

    const now = new Date().toISOString();
    const deleted: LedgerTransaction = {
      ...existing,
      deletedAt: now,
      deletedBy: DEFAULT_USER_ID,
      deletionReason: reason?.trim() || null,
      updatedAt: now,
    };

    this.items = this.items.map((item) => (item.id === id ? deleted : item));
    return { ...deleted };
  }

  async restore(
    id: string,
    context: TransactionValidationContext = {}
  ): Promise<LedgerTransaction> {
    const existing = this.items.find((item) => item.id === id);
    if (!existing) {
      throw new Error(`Transaksi ${id} tidak ditemukan.`);
    }
    if (existing.deletedAt === null) {
      return { ...existing };
    }

    const inputToValidate: LedgerTransactionInput =
      existing.transactionType === "TRANSFER"
        ? {
            transactionType: "TRANSFER",
            amount: existing.amount,
            transactionDate: existing.transactionDate,
            description: existing.description,
            accountId: existing.accountId,
            destinationAccountId: existing.destinationAccountId ?? "",
            categoryId: null,
            paymentMethod: existing.paymentMethod,
            notes: existing.notes,
          }
        : {
            transactionType: existing.transactionType,
            amount: existing.amount,
            transactionDate: existing.transactionDate,
            description: existing.description,
            accountId: existing.accountId,
            destinationAccountId: null,
            categoryId: existing.categoryId ?? "",
            paymentMethod: existing.paymentMethod,
            notes: existing.notes,
          };

    const validation = validateLedgerTransactionInput(inputToValidate, {
      userId: context.userId ?? existing.userId,
      accounts: context.accounts,
      categories: context.categories,
    });
    if (!validation.valid) {
      throw new Error(`Tidak dapat memulihkan transaksi: ${validation.errors.join(" ")}`);
    }

    const restored: LedgerTransaction = {
      ...existing,
      deletedAt: null,
      deletedBy: null,
      deletionReason: null,
      updatedAt: new Date().toISOString(),
    };

    this.items = this.items.map((item) => (item.id === id ? restored : item));
    return { ...restored };
  }

  async reset(): Promise<LedgerTransaction[]> {
    this.items = this.seedItems.map((item) => ({ ...item }));
    return this.list();
  }
}

export const transactionService: ITransactionService = new MockTransactionService();

export function filterAndSortTransactions(
  transactions: readonly LedgerTransaction[],
  filters: LedgerTransactionFilters,
  accounts: readonly Account[] = [],
  categories: readonly Category[] = []
): LedgerTransaction[] {
  const query = filters.search.trim().toLowerCase();
  const accountNameById = new Map(accounts.map((acc) => [acc.id, acc.name]));
  const categoryNameById = new Map(categories.map((cat) => [cat.id, cat.name]));

  const filtered = transactions.filter((tx) => {
    if (!filters.includeDeleted && tx.deletedAt !== null) {
      return false;
    }
    if (filters.transactionType !== "ALL" && tx.transactionType !== filters.transactionType) {
      return false;
    }
    if (
      filters.accountId !== "ALL" &&
      tx.accountId !== filters.accountId &&
      tx.destinationAccountId !== filters.accountId
    ) {
      return false;
    }
    if (filters.categoryId !== "ALL" && tx.categoryId !== filters.categoryId) {
      return false;
    }
    if (filters.dateFrom && tx.transactionDate < filters.dateFrom) {
      return false;
    }
    if (filters.dateTo && tx.transactionDate > filters.dateTo) {
      return false;
    }
    if (query) {
      const accountName = accountNameById.get(tx.accountId) ?? "";
      const destName = tx.destinationAccountId
        ? accountNameById.get(tx.destinationAccountId) ?? ""
        : "";
      const catName = tx.categoryId
        ? categoryNameById.get(tx.categoryId) ?? tx.categoryName ?? ""
        : "transfer";
      const haystack = `${tx.description} ${catName} ${accountName} ${destName} ${tx.paymentMethod ?? ""} ${tx.notes ?? ""}`.toLowerCase();
      if (!haystack.includes(query)) {
        return false;
      }
    }
    return true;
  });

  return [...filtered].sort((a, b) => {
    const direction = filters.sortDirection === "asc" ? 1 : -1;
    if (filters.sortField === "amount") {
      if (a.amount !== b.amount) {
        return (a.amount - b.amount) * direction;
      }
      return b.transactionDate.localeCompare(a.transactionDate);
    }
    if (a.transactionDate !== b.transactionDate) {
      return a.transactionDate.localeCompare(b.transactionDate) * direction;
    }
    return a.createdAt.localeCompare(b.createdAt) * direction;
  });
}

export function getAvailableMonths(transactions: readonly LedgerTransaction[]): string[] {
  const set = new Set<string>([CURRENT_MONTH_KEY]);
  for (const tx of transactions) {
    if (!isActiveTransaction(tx)) continue;
    set.add(extractMonthKey(tx.transactionDate));
  }
  return Array.from(set).sort((a, b) => b.localeCompare(a));
}

function escapeCsvCell(value: string): string {
  const neutralized = /^[=+\-@]/.test(value) ? `'${value}` : value;
  const needsQuotes =
    neutralized.includes(",") || neutralized.includes('"') || neutralized.includes("\n");
  const escaped = neutralized.replace(/"/g, '""');
  return needsQuotes ? `"${escaped}"` : escaped;
}

export function exportTransactionsToCsv(
  transactions: readonly LedgerTransaction[],
  accounts: readonly Account[],
  categories: readonly Category[],
  filenamePrefix = "arus-transaksi"
): void {
  const accountNameById = new Map(accounts.map((acc) => [acc.id, acc.name]));
  const categoryNameById = new Map(categories.map((cat) => [cat.id, cat.name]));

  const headers = [
    "Tanggal",
    "Deskripsi",
    "Tipe",
    "Rekening",
    "Rekening Tujuan",
    "Kategori",
    "Nominal (IDR)",
    "Metode Pembayaran",
    "Catatan",
  ];

  // Ordinary exports strictly exclude soft-deleted transactions.
  const activeTransactions = transactions.filter(isActiveTransaction);

  const rows = activeTransactions.map((tx) => {
    const accountName = accountNameById.get(tx.accountId) ?? tx.accountId;
    const destName = tx.destinationAccountId
      ? accountNameById.get(tx.destinationAccountId) ?? tx.destinationAccountId
      : "";
    const categoryLabel =
      tx.transactionType === "TRANSFER"
        ? "-"
        : (tx.categoryId ? categoryNameById.get(tx.categoryId) : undefined) ??
          tx.categoryName ??
          "";

    return [
      tx.transactionDate,
      escapeCsvCell(tx.description),
      tx.transactionType,
      escapeCsvCell(accountName),
      escapeCsvCell(destName),
      escapeCsvCell(categoryLabel),
      String(tx.amount),
      escapeCsvCell(tx.paymentMethod ?? ""),
      escapeCsvCell(tx.notes ?? ""),
    ];
  });

  const csvContent =
    "\uFEFF" + [headers.join(","), ...rows.map((r) => r.join(","))].join("\n");
  const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);

  const link = document.createElement("a");
  link.href = url;
  link.download = `${filenamePrefix}.csv`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}
