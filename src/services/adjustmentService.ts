import { DEFAULT_USER_ID, INITIAL_MOCK_ADJUSTMENTS } from "../data/mockData";
import {
  computeValuationAdjustment,
  validateCorrectionAdjustmentInput,
  validateValuationUpdateInput,
} from "../domain/accounting";
import type { ValuationCalculationResult } from "../domain/accounting";
import type {
  Account,
  AccountAdjustment,
  CorrectionAdjustmentInput,
  ValuationUpdateInput,
} from "../types/account";
import type { LedgerTransaction } from "../types/transaction";

export interface ValuationRecordResult {
  adjustment: AccountAdjustment;
  hasSubsequentEntries: boolean;
}

export interface AdjustmentPreviewContext {
  account: Account | undefined;
  transactions: readonly LedgerTransaction[];
  adjustments?: readonly AccountAdjustment[];
}

export interface IAccountAdjustmentService {
  list(options?: { accountId?: string }): Promise<AccountAdjustment[]>;
  previewValuation(
    input: ValuationUpdateInput,
    context: AdjustmentPreviewContext
  ): Promise<ValuationCalculationResult>;
  recordValuation(
    input: ValuationUpdateInput,
    context?: AdjustmentPreviewContext
  ): Promise<ValuationRecordResult>;
  recordCorrection(
    input: CorrectionAdjustmentInput,
    context?: { account?: Account }
  ): Promise<AccountAdjustment>;
  reset(): Promise<AccountAdjustment[]>;
}

/**
 * In-memory async mock implementation of IAccountAdjustmentService (append-only per OD-5.1-04).
 * Uses pure accounting validation and delta calculation without duplicating formulas.
 */
export class MockAccountAdjustmentService implements IAccountAdjustmentService {
  private readonly seedItems: readonly AccountAdjustment[];
  private items: AccountAdjustment[];

  constructor(initialItems: readonly AccountAdjustment[] = INITIAL_MOCK_ADJUSTMENTS) {
    this.seedItems = initialItems.map((item) => ({ ...item }));
    this.items = this.seedItems.map((item) => ({ ...item }));
  }

  async list(options?: { accountId?: string }): Promise<AccountAdjustment[]> {
    return this.items
      .filter((adj) => (options?.accountId ? adj.accountId === options.accountId : true))
      .map((adj) => ({ ...adj }));
  }

  async previewValuation(
    input: ValuationUpdateInput,
    context: AdjustmentPreviewContext
  ): Promise<ValuationCalculationResult> {
    const validation = validateValuationUpdateInput(input, context.account);
    if (!validation.valid || !context.account) {
      return {
        ok: false,
        error: validation.valid ? "Rekening tidak valid." : validation.errors.join(" "),
      };
    }

    return computeValuationAdjustment(
      context.account,
      context.transactions,
      context.adjustments ?? this.items,
      input
    );
  }

  async recordValuation(
    input: ValuationUpdateInput,
    context?: AdjustmentPreviewContext
  ): Promise<ValuationRecordResult> {
    if (!context?.account) {
      throw new Error("Rekening investasi tidak ditemukan.");
    }

    const calculation = await this.previewValuation(input, context);

    if (!calculation.ok) {
      throw new Error(calculation.error);
    }

    // OD-5.1-05: Block backdated valuation when subsequent entries exist.
    if (calculation.hasSubsequentEntries) {
      throw new Error(
        "Sudah ada transaksi atau penyesuaian setelah tanggal efektif ini. Tinjau tanggal dan riwayat terlebih dahulu sebelum melakukan penyesuaian historis."
      );
    }

    // TR-5.2-01 (chk_adj_amount_nonzero): Disallow zero-delta adjustments.
    if (calculation.amountDelta === 0) {
      throw new Error(
        "Nilai valuasi baru sama dengan nilai tercatat saat ini; perubahan nol tidak perlu dicatat."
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
    };

    this.items = [...this.items, created];

    return {
      adjustment: { ...created },
      hasSubsequentEntries: calculation.hasSubsequentEntries,
    };
  }

  async recordCorrection(
    input: CorrectionAdjustmentInput,
    context?: { account?: Account }
  ): Promise<AccountAdjustment> {
    const validation = validateCorrectionAdjustmentInput(input, context?.account);
    if (!validation.valid || !context?.account) {
      throw new Error(validation.valid ? "Rekening tidak valid." : validation.errors.join(" "));
    }

    const created: AccountAdjustment = {
      id: `adj-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      userId: DEFAULT_USER_ID,
      accountId: context.account.id,
      adjustmentType: "CORRECTION",
      amountDelta: input.amountDelta,
      effectiveDate: input.effectiveDate,
      previousValue: null,
      newValue: null,
      note: input.note.trim(),
      createdAt: new Date().toISOString(),
      createdBy: DEFAULT_USER_ID,
    };

    this.items = [...this.items, created];
    return { ...created };
  }

  async reset(): Promise<AccountAdjustment[]> {
    this.items = this.seedItems.map((item) => ({ ...item }));
    return this.list();
  }
}

export const adjustmentService: IAccountAdjustmentService = new MockAccountAdjustmentService();
