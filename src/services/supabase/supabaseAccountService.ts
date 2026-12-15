import type { SupabaseClient } from "@supabase/supabase-js";
import { validateAccountInput } from "../../domain/accounting";
import { getSupabaseClient } from "../../lib/supabase";
import type { Account, AccountInput } from "../../types/account";
import { assertAccountUpdateAllowed } from "../accountService";
import type { AccountUpdateContext, IAccountService } from "../accountService";
import {
  mapAccountRowToDomain,
  mapAccountToActivePayload,
  mapAccountToInsertPayload,
  mapAccountToUpdatePayload,
  mapSupabasePostgrestError,
} from "./mappers";
import type { AccountRow } from "./mappers";

const ACCOUNT_SELECT_COLUMNS =
  "id, user_id, name, account_type, institution_name, currency, opening_balance, opening_balance_date, is_active, notes, created_at, updated_at";

/**
 * Supabase Cloud PostgreSQL implementation of IAccountService (Migration Stage 8).
 * Strictly enforces single-status `is_active` lifecycle (OD-5.1-02),
 * TR-5.1-03 first-time baseline rules, and column-level INSERT/UPDATE grants.
 */
export class SupabaseAccountService implements IAccountService {
  private readonly getClient: () => SupabaseClient;

  constructor(getClient: () => SupabaseClient = getSupabaseClient) {
    this.getClient = getClient;
  }

  async list(options?: { includeInactive?: boolean }): Promise<Account[]> {
    const includeInactive = options?.includeInactive ?? false;
    const client = this.getClient();

    let query = client
      .from("accounts")
      .select(ACCOUNT_SELECT_COLUMNS)
      .order("created_at", { ascending: true });

    if (!includeInactive) {
      query = query.eq("is_active", true);
    }

    const { data, error } = await query;

    if (error) {
      throw mapSupabasePostgrestError(error, "Gagal memuat daftar rekening.");
    }

    return ((data ?? []) as AccountRow[]).map(mapAccountRowToDomain);
  }

  async create(input: AccountInput): Promise<Account> {
    const validation = validateAccountInput(input);
    if (!validation.valid) {
      throw new Error(validation.errors.join(" "));
    }

    const client = this.getClient();
    const payload = mapAccountToInsertPayload(input);

    const { data, error } = await client
      .from("accounts")
      .insert(payload)
      .select(ACCOUNT_SELECT_COLUMNS)
      .single();

    if (error) {
      throw mapSupabasePostgrestError(error, "Gagal menambahkan rekening baru.");
    }

    return mapAccountRowToDomain(data as AccountRow);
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

    const client = this.getClient();
    const { data: existingData, error: fetchError } = await client
      .from("accounts")
      .select(ACCOUNT_SELECT_COLUMNS)
      .eq("id", id)
      .maybeSingle();

    if (fetchError) {
      throw mapSupabasePostgrestError(fetchError, "Gagal memeriksa data rekening.");
    }

    if (!existingData) {
      throw new Error("Rekening tidak ditemukan atau bukan milik akun Anda.");
    }

    const existing = mapAccountRowToDomain(existingData as AccountRow);
    assertAccountUpdateAllowed(existing, input, context);

    const payload = mapAccountToUpdatePayload(existing, input);

    const { data, error } = await client
      .from("accounts")
      .update(payload)
      .eq("id", id)
      .select(ACCOUNT_SELECT_COLUMNS)
      .maybeSingle();

    if (error) {
      throw mapSupabasePostgrestError(error, "Gagal memperbarui data rekening.");
    }

    if (!data) {
      throw new Error("Rekening tidak ditemukan atau bukan milik akun Anda.");
    }

    return mapAccountRowToDomain(data as AccountRow);
  }

  async deactivate(id: string): Promise<Account> {
    return this.setActiveStatus(id, false);
  }

  async reactivate(id: string): Promise<Account> {
    return this.setActiveStatus(id, true);
  }

  private async setActiveStatus(id: string, isActive: boolean): Promise<Account> {
    const client = this.getClient();
    const payload = mapAccountToActivePayload(isActive);

    const { data, error } = await client
      .from("accounts")
      .update(payload)
      .eq("id", id)
      .select(ACCOUNT_SELECT_COLUMNS)
      .maybeSingle();

    if (error) {
      throw mapSupabasePostgrestError(
        error,
        isActive ? "Gagal mengaktifkan kembali rekening." : "Gagal menonaktifkan rekening."
      );
    }

    if (!data) {
      throw new Error("Rekening tidak ditemukan atau bukan milik akun Anda.");
    }

    return mapAccountRowToDomain(data as AccountRow);
  }

  /**
   * PostgreSQL rows are already isolated per user by RLS; avoid querying DB on sign-out resets.
   */
  async reset(): Promise<Account[]> {
    return [];
  }
}
