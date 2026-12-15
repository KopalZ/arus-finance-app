import { DEFAULT_USER_ID, INITIAL_MOCK_ADJUSTMENTS } from "../data/mockData";
import {
  computeValuationAdjustment,
  validateValuationUpdateInput,
} from "../domain/accounting";
import type { ValuationCalculationResult } from "../domain/accounting";
import type {
  Account,
  AccountAdjustment,
  ValuationUpdateInput,
} from "../types/account";
import type { LedgerTransaction } from "../types/transaction";

export interface ValuationRecordResult {
  adjustment: AccountAdjustment;
  hasSubsequentEntries: boolean;
}

export interface IAccountAdjustmentService {
  list(options?: { accountId?: string; includeDeleted?: boolean }): Promise<AccountAdjustment[]>;
  previewValuation(
    input: ValuationUpdateInput,
    context: {
      account: Account | undefined;
      transactions: readonly LedgerTransaction[];
    }
  ): Promise<ValuationCalculationResult>;
  recordValuation(
    input: ValuationUpdateInput,
    context: {
      account: Account | undefined;
      transactions: readonly LedgerTransaction[];
    }
  ): Promise<ValuationRecordResult>;
  softDelete(id: string): Promise<AccountAdjustment>;
  reset(): Promise<AccountAdjustment[]>;
}

/**
 * In-memory async mock implementation of IAccountAdjustmentService.
 * Uses pure accounting validation and delta calculation without duplicating formulas.
 */
export class MockAccountAdjustmentService implements IAccountAdjustmentService {
  private readonly seedItems: readonly AccountAdjustment[];
  private items: AccountAdjustment[];

  constructor(initialItems: readonly AccountAdjustment[] = INITIAL_MOCK_ADJUSTMENTS) {
    this.seedItems = initialItems.map((item) => ({ ...item }));
    this.items = this.seedItems.map((item) => ({ ...item }));
  }

  async list(options?: {
    accountId?: string;
    includeDeleted?: boolean;
  }): Promise<AccountAdjustment[]> {
    const includeDeleted = options?.includeDeleted ?? false;
    return this.items
      .filter((adj) => {
        if (!includeDeleted && adj.deletedAt !== null) return false;
        if (options?.accountId && adj.accountId !== options.accountId) return false;
        return true;
      })
      .map((adj) => ({ ...adj }));
  }

  async previewValuation(
    input: ValuationUpdateInput,
    context: {
      account: Account | undefined;
      transactions: readonly LedgerTransaction[];
    }
  ): Promise<ValuationCalculationResult> {
    const validation = validateValuationUpdateInput(input, context.account);
    if (!validation.valid || !context.account) {
      return {
        ok: false,
        error: validation.valid ? "Rekening tidak valid." : validation.errors.join(" "),
      };
    }

    const activeAdjustments = this.items.filter((adj) => adj.deletedAt === null);
    return computeValuationAdjustment(
      context.account,
      context.transactions,
      activeAdjustments,
      input
    );
  }

  async recordValuation(
    input: ValuationUpdateInput,
    context: {
      account: Account | undefined;
      transactions: readonly LedgerTransaction[];
    }
  ): Promise<ValuationRecordResult> {
    const calculation = await this.previewValuation(input, context);

    if (!calculation.ok || !context.account) {
      throw new Error(calculation.ok ? "Rekening tidak valid." : calculation.error);
    }

    // Safety guard: block automatic persistence when entries already exist after effectiveDate.
    if (calculation.hasSubsequentEntries) {
      throw new Error(
        "Sudah ada transaksi atau penyesuaian setelah tanggal efektif ini. Tinjau tanggal dan riwayat terlebih dahulu sebelum melakukan penyesuaian historis."
      );
    }

    const created: AccountAdjustment = {
      id: `adj-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      userId: DEFAULT_USER_ID,
      accountId: context.account.id,
      adjustmentType: "VALUATION",
      amountDelta: calculation.amountDelta,
      effectiveDate: input.effectiveDate,
      previousValue: calculation.previousValue,
      newValue: calculation.newValue,
      note: input.note?.trim() || null,
      createdAt: new Date().toISOString(),
      createdBy: DEFAULT_USER_ID,
      deletedAt: null,
    };

    this.items = [...this.items, created];

    return {
      adjustment: { ...created },
      hasSubsequentEntries: calculation.hasSubsequentEntries,
    };
  }

  async softDelete(id: string): Promise<AccountAdjustment> {
    const existing = this.items.find((adj) => adj.id === id);
    if (!existing) {
      throw new Error(`Penyesuaian rekening ${id} tidak ditemukan.`);
    }

    const deleted: AccountAdjustment = {
      ...existing,
      deletedAt: new Date().toISOString(),
    };
    this.items = this.items.map((adj) => (adj.id === id ? deleted : adj));
    return { ...deleted };
  }

  async reset(): Promise<AccountAdjustment[]> {
    this.items = this.seedItems.map((item) => ({ ...item }));
    return this.list();
  }
}

export const adjustmentService: IAccountAdjustmentService = new MockAccountAdjustmentService();
