import type { SupabaseClient } from "@supabase/supabase-js";
import {
  validateLedgerTransactionInput,
  validateTransactionRestore,
} from "../../domain/accounting";
import type { TransactionValidationContext } from "../../domain/accounting";
import { getSupabaseClient } from "../../lib/supabase";
import type { LedgerTransaction, LedgerTransactionInput } from "../../types/transaction";
import type { ITransactionService } from "../transactionService";
import {
  mapSupabasePostgrestError,
  mapTransactionRowToDomain,
  mapTransactionToInsertPayload,
  mapTransactionToRestorePayload,
  mapTransactionToSoftDeletePayload,
  mapTransactionToUpdatePayload,
} from "./mappers";
import type { TransactionRow } from "./mappers";

const TRANSACTION_SELECT_COLUMNS =
  "id, user_id, transaction_type, amount, transaction_date, description, account_id, destination_account_id, category_id, payment_method, notes, source_type, created_at, updated_at, deleted_at, deleted_by, deletion_reason, categories(name)";

/**
 * Supabase Cloud PostgreSQL implementation of ITransactionService (Migration Stage 9).
 * Honors column-level INSERT (10 cols) & UPDATE (9 content cols or soft-delete/restore),
 * keeps YYYY-MM-DD dates free of timezone conversion, and aligns with OD-5.1-07 / TR-5.1-03.
 */
export class SupabaseTransactionService implements ITransactionService {
  private readonly getClient: () => SupabaseClient;

  constructor(getClient: () => SupabaseClient = getSupabaseClient) {
    this.getClient = getClient;
  }

  async list(options?: { includeDeleted?: boolean }): Promise<LedgerTransaction[]> {
    const includeDeleted = options?.includeDeleted ?? false;
    const client = this.getClient();

    let query = client
      .from("transactions")
      .select(TRANSACTION_SELECT_COLUMNS)
      .order("transaction_date", { ascending: false })
      .order("created_at", { ascending: false });

    if (!includeDeleted) {
      query = query.is("deleted_at", null);
    }

    const { data, error } = await query;

    if (error) {
      throw mapSupabasePostgrestError(error, "Gagal memuat daftar transaksi.");
    }

    return ((data ?? []) as TransactionRow[]).map(mapTransactionRowToDomain);
  }

  async create(
    input: LedgerTransactionInput,
    context: TransactionValidationContext = {}
  ): Promise<LedgerTransaction> {
    const validation = validateLedgerTransactionInput(input, {
      userId: context.userId,
      accounts: context.accounts,
      categories: context.categories,
    });
    if (!validation.valid) {
      throw new Error(validation.errors.join(" "));
    }

    const client = this.getClient();
    const payload = mapTransactionToInsertPayload(input);

    const { data, error } = await client
      .from("transactions")
      .insert(payload)
      .select(TRANSACTION_SELECT_COLUMNS)
      .single();

    if (error) {
      throw mapSupabasePostgrestError(error, "Gagal menyimpan transaksi baru.");
    }

    return mapTransactionRowToDomain(data as TransactionRow);
  }

  async update(
    id: string,
    input: LedgerTransactionInput,
    context: TransactionValidationContext = {}
  ): Promise<LedgerTransaction> {
    const client = this.getClient();
    const { data: existingData, error: fetchError } = await client
      .from("transactions")
      .select(TRANSACTION_SELECT_COLUMNS)
      .eq("id", id)
      .maybeSingle();

    if (fetchError) {
      throw mapSupabasePostgrestError(fetchError, "Gagal memeriksa data transaksi.");
    }
    if (!existingData) {
      throw new Error("Transaksi tidak ditemukan atau bukan milik akun Anda.");
    }

    const existing = mapTransactionRowToDomain(existingData as TransactionRow);
    if (existing.deletedAt !== null) {
      throw new Error("Transaksi yang sudah dihapus harus dipulihkan sebelum diubah.");
    }

    const validation = validateLedgerTransactionInput(input, {
      userId: context.userId ?? existing.userId,
      accounts: context.accounts,
      categories: context.categories,
      preservedAccountId: context.preservedAccountId ?? existing.accountId,
      preservedDestinationAccountId:
        context.preservedDestinationAccountId ?? existing.destinationAccountId,
      preservedCategoryId: context.preservedCategoryId ?? existing.categoryId,
      preservedTransactionType:
        context.preservedTransactionType ?? existing.transactionType,
    });
    if (!validation.valid) {
      throw new Error(validation.errors.join(" "));
    }

    const payload = mapTransactionToUpdatePayload(input);

    const { data, error } = await client
      .from("transactions")
      .update(payload)
      .eq("id", id)
      .select(TRANSACTION_SELECT_COLUMNS)
      .maybeSingle();

    if (error) {
      throw mapSupabasePostgrestError(error, "Gagal memperbarui data transaksi.");
    }
    if (!data) {
      throw new Error("Transaksi tidak ditemukan atau bukan milik akun Anda.");
    }

    return mapTransactionRowToDomain(data as TransactionRow);
  }

  async softDelete(id: string, reason?: string): Promise<LedgerTransaction> {
    const client = this.getClient();
    const payload = mapTransactionToSoftDeletePayload(reason);

    const { data, error } = await client
      .from("transactions")
      .update(payload)
      .eq("id", id)
      .select(TRANSACTION_SELECT_COLUMNS)
      .maybeSingle();

    if (error) {
      throw mapSupabasePostgrestError(error, "Gagal menghapus transaksi.");
    }
    if (!data) {
      throw new Error("Transaksi tidak ditemukan atau bukan milik akun Anda.");
    }

    return mapTransactionRowToDomain(data as TransactionRow);
  }

  async restore(
    id: string,
    context: TransactionValidationContext = {}
  ): Promise<LedgerTransaction> {
    const client = this.getClient();

    if (context.accounts || context.categories) {
      const { data: existingData, error: fetchError } = await client
        .from("transactions")
        .select(TRANSACTION_SELECT_COLUMNS)
        .eq("id", id)
        .maybeSingle();

      if (fetchError) {
        throw mapSupabasePostgrestError(fetchError, "Gagal memeriksa transaksi yang akan dipulihkan.");
      }
      if (!existingData) {
        throw new Error("Transaksi tidak ditemukan atau bukan milik akun Anda.");
      }

      const existing = mapTransactionRowToDomain(existingData as TransactionRow);
      if (existing.deletedAt === null) {
        return existing;
      }

      const restoreCheck = validateTransactionRestore(existing, {
        userId: context.userId ?? existing.userId,
        accounts: context.accounts,
        categories: context.categories,
      });
      if (!restoreCheck.valid) {
        throw new Error(restoreCheck.errors.join(" "));
      }
    }

    const payload = mapTransactionToRestorePayload();
    const { data, error } = await client
      .from("transactions")
      .update(payload)
      .eq("id", id)
      .select(TRANSACTION_SELECT_COLUMNS)
      .maybeSingle();

    if (error) {
      throw mapSupabasePostgrestError(error, "Gagal memulihkan transaksi.");
    }
    if (!data) {
      throw new Error("Transaksi tidak ditemukan atau bukan milik akun Anda.");
    }

    return mapTransactionRowToDomain(data as TransactionRow);
  }

  /**
   * PostgreSQL rows are isolated per user via RLS; avoid querying DB on sign-out resets.
   */
  async reset(): Promise<LedgerTransaction[]> {
    return [];
  }
}
