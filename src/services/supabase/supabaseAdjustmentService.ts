import type { SupabaseClient } from "@supabase/supabase-js";
import {
  computeValuationAdjustment,
  isValidISODate,
  validateCorrectionAdjustmentInput,
  validateMonetaryAmount,
  validateValuationUpdateInput,
} from "../../domain/accounting";
import type { ValuationCalculationResult } from "../../domain/accounting";
import { getSupabaseClient } from "../../lib/supabase";
import type {
  AccountAdjustment,
  CorrectionAdjustmentInput,
  ValuationUpdateInput,
} from "../../types/account";
import type {
  AdjustmentPreviewContext,
  IAccountAdjustmentService,
  ValuationRecordResult,
} from "../adjustmentService";
import {
  mapAdjustmentRowToDomain,
  mapCorrectionToInsertPayload,
  mapSupabasePostgrestError,
} from "./mappers";
import type { AccountAdjustmentRow } from "./mappers";

const ADJUSTMENT_SELECT_COLUMNS =
  "id, user_id, account_id, adjustment_type, amount_delta, effective_date, previous_value, new_value, note, created_at, created_by";

/**
 * Supabase Cloud PostgreSQL implementation of IAccountAdjustmentService (Migration Stage 10).
 * - Append-only (OD-5.1-04): no update or delete methods exist on account_adjustments.
 * - VALUATION calls atomic PostgreSQL RPC `record_investment_valuation`.
 * - CORRECTION executes direct INSERT with ONLY the 7 permitted columns, enforced by BEFORE INSERT trigger & RLS.
 */
export class SupabaseAccountAdjustmentService implements IAccountAdjustmentService {
  private readonly getClient: () => SupabaseClient;

  constructor(getClient: () => SupabaseClient = getSupabaseClient) {
    this.getClient = getClient;
  }

  async list(options?: { accountId?: string }): Promise<AccountAdjustment[]> {
    const client = this.getClient();

    let query = client
      .from("account_adjustments")
      .select(ADJUSTMENT_SELECT_COLUMNS)
      .order("effective_date", { ascending: true })
      .order("created_at", { ascending: true });

    if (options?.accountId) {
      query = query.eq("account_id", options.accountId);
    }

    const { data, error } = await query;

    if (error) {
      throw mapSupabasePostgrestError(error, "Gagal memuat daftar penyesuaian rekening.");
    }

    return ((data ?? []) as AccountAdjustmentRow[]).map(mapAdjustmentRowToDomain);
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

    const existingAdjustments =
      context.adjustments ?? (await this.list({ accountId: context.account.id }));

    return computeValuationAdjustment(
      context.account,
      context.transactions,
      existingAdjustments,
      input
    );
  }

  async recordValuation(
    input: ValuationUpdateInput,
    context?: AdjustmentPreviewContext
  ): Promise<ValuationRecordResult> {
    if (context) {
      const preview = await this.previewValuation(input, context);
      if (!preview.ok) {
        throw new Error(preview.error);
      }
      if (preview.hasSubsequentEntries) {
        throw new Error(
          "Sudah ada transaksi atau penyesuaian setelah tanggal efektif ini. Tinjau tanggal dan riwayat terlebih dahulu sebelum melakukan penyesuaian historis."
        );
      }
      if (preview.amountDelta === 0) {
        throw new Error(
          "Nilai valuasi baru sama dengan nilai tercatat saat ini; perubahan nol tidak perlu dicatat."
        );
      }
    } else {
      const valueCheck = validateMonetaryAmount(input.newValue, {
        allowZero: true,
        maxDecimals: 2,
      });
      if (!valueCheck.valid) {
        throw new Error(`Nilai valuasi baru: ${valueCheck.error}`);
      }
      if (!isValidISODate(input.effectiveDate)) {
        throw new Error("Tanggal efektif valuasi harus menggunakan format YYYY-MM-DD yang valid.");
      }
    }

    const client = this.getClient();
    const { data, error } = await client.rpc("record_investment_valuation", {
      p_account_id: input.accountId,
      p_new_value: input.newValue,
      p_effective_date: input.effectiveDate,
      p_note: input.note?.trim() || null,
    });

    if (error) {
      throw mapSupabasePostgrestError(error, "Gagal menyimpan valuasi investasi.");
    }

    const row = Array.isArray(data) ? data[0] : data;
    if (!row) {
      throw new Error("Server tidak mengembalikan data valuasi yang tersimpan.");
    }

    return {
      adjustment: mapAdjustmentRowToDomain(row as AccountAdjustmentRow),
      hasSubsequentEntries: false,
    };
  }

  async recordCorrection(
    input: CorrectionAdjustmentInput,
    context?: { account?: AdjustmentPreviewContext["account"] }
  ): Promise<AccountAdjustment> {
    if (context?.account !== undefined) {
      const validation = validateCorrectionAdjustmentInput(input, context.account);
      if (!validation.valid) {
        throw new Error(validation.errors.join(" "));
      }
    } else {
      if (
        typeof input.amountDelta !== "number" ||
        !Number.isFinite(input.amountDelta) ||
        input.amountDelta === 0
      ) {
        throw new Error("Nominal selisih koreksi tidak boleh nol.");
      }
      const absCheck = validateMonetaryAmount(Math.abs(input.amountDelta), {
        allowZero: false,
        maxDecimals: 2,
      });
      if (!absCheck.valid) {
        throw new Error(`Selisih koreksi: ${absCheck.error}`);
      }
      if (!isValidISODate(input.effectiveDate)) {
        throw new Error("Tanggal efektif koreksi harus menggunakan format YYYY-MM-DD yang valid.");
      }
      if (!input.note || !input.note.trim()) {
        throw new Error("Catatan wajib diisi untuk penyesuaian bertipe CORRECTION.");
      }
    }

    const client = this.getClient();
    const payload = mapCorrectionToInsertPayload(input);

    const { data, error } = await client
      .from("account_adjustments")
      .insert(payload)
      .select(ADJUSTMENT_SELECT_COLUMNS)
      .single();

    if (error) {
      throw mapSupabasePostgrestError(error, "Gagal mencatat penyesuaian koreksi rekening.");
    }

    return mapAdjustmentRowToDomain(data as AccountAdjustmentRow);
  }

  /**
   * PostgreSQL rows are isolated per user via RLS; avoid querying DB on sign-out resets.
   */
  async reset(): Promise<AccountAdjustment[]> {
    return [];
  }
}
