import { validateMonetaryAmount } from "../../domain/accounting/validation";
import type {
  Account,
  AccountAdjustment,
  AccountInput,
  AccountType,
  AdjustmentType,
  CorrectionAdjustmentInput,
} from "../../types/account";
import type {
  AccountingTransactionType,
  Category,
  CategoryType,
  LedgerTransaction,
  LedgerTransactionInput,
  TransactionSourceType,
  UserProfile,
} from "../../types/transaction";

export interface ProfileRow {
  id: string;
  full_name: string | null;
  base_currency: string;
  created_at: string;
  updated_at: string;
}

export interface CategoryRow {
  id: string;
  user_id: string;
  name: string;
  category_type: CategoryType;
  is_default: boolean;
  is_active: boolean;
  created_at: string;
  updated_at: string;
}

export interface AccountRow {
  id: string;
  user_id: string;
  name: string;
  account_type: AccountType;
  institution_name: string | null;
  currency: string;
  opening_balance: number | string | null;
  opening_balance_date: string | null;
  is_active: boolean;
  notes: string | null;
  created_at: string;
  updated_at: string;
}

export interface AccountInsertPayload {
  name: string;
  account_type: AccountType;
  institution_name: string | null;
  opening_balance: number | null;
  opening_balance_date: string | null;
  notes: string | null;
}

export interface AccountUpdatePayload {
  name: string;
  account_type?: AccountType;
  institution_name: string | null;
  opening_balance?: number | null;
  opening_balance_date?: string | null;
  is_active?: boolean;
  notes: string | null;
}

export interface TransactionRow {
  id: string;
  user_id: string;
  transaction_type: AccountingTransactionType;
  amount: number | string;
  transaction_date: string;
  description: string;
  account_id: string;
  destination_account_id: string | null;
  category_id: string | null;
  payment_method: string | null;
  notes: string | null;
  source_type: TransactionSourceType;
  created_at: string;
  updated_at: string;
  deleted_at: string | null;
  deleted_by: string | null;
  deletion_reason: string | null;
  categories?: { name: string } | Array<{ name: string }> | null;
}

export interface TransactionInsertPayload {
  transaction_type: AccountingTransactionType;
  amount: number;
  transaction_date: string;
  description: string;
  account_id: string;
  destination_account_id: string | null;
  category_id: string | null;
  payment_method: string | null;
  notes: string | null;
  source_type: "MANUAL";
}

export interface TransactionUpdatePayload {
  transaction_type: AccountingTransactionType;
  amount: number;
  transaction_date: string;
  description: string;
  account_id: string;
  destination_account_id: string | null;
  category_id: string | null;
  payment_method: string | null;
  notes: string | null;
}

export interface TransactionSoftDeletePayload {
  deleted_at: string;
  deletion_reason: string | null;
}

export interface TransactionRestorePayload {
  deleted_at: null;
}

export interface AccountAdjustmentRow {
  id: string;
  user_id: string;
  account_id: string;
  adjustment_type: AdjustmentType;
  amount_delta: number | string;
  effective_date: string;
  previous_value: number | string | null;
  new_value: number | string | null;
  note: string | null;
  created_at: string;
  created_by: string;
}

export interface CorrectionInsertPayload {
  account_id: string;
  adjustment_type: "CORRECTION";
  amount_delta: number;
  effective_date: string;
  previous_value: null;
  new_value: null;
  note: string;
}

export interface PostgrestErrorLike {
  code?: string;
  message?: string;
  details?: string | null;
  hint?: string | null;
  status?: number;
}

/**
 * Strictly converts PostgreSQL NUMERIC(20,2) values while preserving
 * `null` (BALANCE_UNKNOWN) vs `0` / `"0.00"` (KNOWN zero balance).
 */
export function parseNullableMonetaryNumber(
  raw: number | string | null | undefined,
  fieldName = "nominal"
): number | null {
  if (raw === null || raw === undefined) {
    return null;
  }

  if (typeof raw === "number") {
    if (!Number.isFinite(raw)) {
      throw new Error(`Nilai ${fieldName} dari database tidak valid.`);
    }
    return raw;
  }

  if (typeof raw === "string") {
    const trimmed = raw.trim();
    if (!trimmed) {
      throw new Error(`Nilai ${fieldName} dari database kosong secara tidak valid.`);
    }
    const parsed = Number(trimmed);
    if (!Number.isFinite(parsed)) {
      throw new Error(`Format angka ${fieldName} dari database tidak valid ("${raw}").`);
    }
    return parsed;
  }

  throw new Error(`Tipe data ${fieldName} dari database tidak dikenali.`);
}

/**
 * Strictly parses non-null NUMERIC(20,2) values with 2-decimal precision validation.
 */
export function parseRequiredMonetaryNumber(
  raw: number | string | null | undefined,
  fieldName = "nominal"
): number {
  const parsed = parseNullableMonetaryNumber(raw, fieldName);
  if (parsed === null) {
    throw new Error(`Nilai ${fieldName} dari database tidak boleh kosong.`);
  }
  const check = validateMonetaryAmount(parsed, { allowZero: false, maxDecimals: 2 });
  if (!check.valid) {
    throw new Error(`Nilai ${fieldName} dari database tidak valid: ${check.error}`);
  }
  return check.value;
}

/**
 * Strictly parses signed non-zero NUMERIC(20,2) values (e.g. account_adjustments.amount_delta).
 */
export function parseSignedNonZeroMonetaryNumber(
  raw: number | string | null | undefined,
  fieldName = "amount_delta"
): number {
  const parsed = parseNullableMonetaryNumber(raw, fieldName);
  if (parsed === null || parsed === 0) {
    throw new Error(`Nilai ${fieldName} dari database tidak boleh kosong atau nol.`);
  }
  const absCheck = validateMonetaryAmount(Math.abs(parsed), {
    allowZero: false,
    maxDecimals: 2,
  });
  if (!absCheck.valid) {
    throw new Error(`Nilai ${fieldName} dari database tidak valid: ${absCheck.error}`);
  }
  return parsed < 0 ? -absCheck.value : absCheck.value;
}

export function mapAdjustmentRowToDomain(row: AccountAdjustmentRow): AccountAdjustment {
  return {
    id: row.id,
    userId: row.user_id,
    accountId: row.account_id,
    adjustmentType: row.adjustment_type,
    amountDelta: parseSignedNonZeroMonetaryNumber(row.amount_delta, "amount_delta"),
    // Keep calendar YYYY-MM-DD purely as string; never pass through new Date().toISOString().
    effectiveDate: row.effective_date,
    previousValue: parseNullableMonetaryNumber(row.previous_value, "previous_value"),
    newValue: parseNullableMonetaryNumber(row.new_value, "new_value"),
    note: row.note,
    createdAt: row.created_at,
    createdBy: row.created_by,
  };
}

/**
 * Column-level direct INSERT payload for CORRECTION on public.account_adjustments:
 * ONLY the 7 granted columns (never id, user_id, created_at, created_by).
 */
export function mapCorrectionToInsertPayload(
  input: CorrectionAdjustmentInput
): CorrectionInsertPayload {
  return {
    account_id: input.accountId,
    adjustment_type: "CORRECTION",
    amount_delta: input.amountDelta,
    effective_date: input.effectiveDate,
    previous_value: null,
    new_value: null,
    note: input.note.trim(),
  };
}

function extractJoinedCategoryName(
  categories: TransactionRow["categories"]
): string | null {
  if (!categories) return null;
  if (Array.isArray(categories)) {
    return categories[0]?.name ?? null;
  }
  return categories.name ?? null;
}

export function mapTransactionRowToDomain(row: TransactionRow): LedgerTransaction {
  return {
    id: row.id,
    userId: row.user_id,
    transactionType: row.transaction_type,
    amount: parseRequiredMonetaryNumber(row.amount, "amount"),
    // Keep calendar YYYY-MM-DD purely as string; never pass through new Date().toISOString().
    transactionDate: row.transaction_date,
    description: row.description,
    accountId: row.account_id,
    destinationAccountId: row.destination_account_id,
    categoryId: row.category_id,
    categoryName:
      row.transaction_type === "TRANSFER"
        ? null
        : extractJoinedCategoryName(row.categories),
    paymentMethod: row.payment_method,
    notes: row.notes,
    sourceType: row.source_type,
    emailConnectionId: null,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    deletedAt: row.deleted_at,
    deletedBy: row.deleted_by,
    deletionReason: row.deletion_reason,
  };
}

/**
 * Column-level INSERT payload for public.transactions:
 * ONLY the 10 columns granted to authenticated are included.
 */
export function mapTransactionToInsertPayload(
  input: LedgerTransactionInput
): TransactionInsertPayload {
  return {
    transaction_type: input.transactionType,
    amount: input.amount,
    transaction_date: input.transactionDate,
    description: input.description.trim(),
    account_id: input.accountId,
    destination_account_id:
      input.transactionType === "TRANSFER" ? input.destinationAccountId : null,
    category_id: input.transactionType === "TRANSFER" ? null : input.categoryId,
    payment_method: input.paymentMethod?.trim() || null,
    notes: input.notes?.trim() || null,
    source_type: "MANUAL",
  };
}

/**
 * Column-level UPDATE payload for active transaction content edits:
 * ONLY the 9 content columns (never source_type or audit/system columns).
 */
export function mapTransactionToUpdatePayload(
  input: LedgerTransactionInput
): TransactionUpdatePayload {
  return {
    transaction_type: input.transactionType,
    amount: input.amount,
    transaction_date: input.transactionDate,
    description: input.description.trim(),
    account_id: input.accountId,
    destination_account_id:
      input.transactionType === "TRANSFER" ? input.destinationAccountId : null,
    category_id: input.transactionType === "TRANSFER" ? null : input.categoryId,
    payment_method: input.paymentMethod?.trim() || null,
    notes: input.notes?.trim() || null,
  };
}

/**
 * Column-level UPDATE payload for soft-deleting a transaction.
 * Server trigger overwrites deleted_at := now() and deleted_by := auth.uid().
 */
export function mapTransactionToSoftDeletePayload(
  reason?: string
): TransactionSoftDeletePayload {
  return {
    deleted_at: new Date().toISOString(),
    deletion_reason: reason?.trim() || null,
  };
}

/**
 * Column-level UPDATE payload for restoring a soft-deleted transaction.
 * Server trigger clears deleted_by/deletion_reason and verifies active status + baseline.
 */
export function mapTransactionToRestorePayload(): TransactionRestorePayload {
  return {
    deleted_at: null,
  };
}

export function mapAccountRowToDomain(row: AccountRow): Account {
  return {
    id: row.id,
    userId: row.user_id,
    name: row.name,
    accountType: row.account_type,
    institutionName: row.institution_name,
    currency: row.currency === "IDR" ? "IDR" : "IDR",
    openingBalance: parseNullableMonetaryNumber(row.opening_balance, "opening_balance"),
    openingBalanceDate: row.opening_balance_date,
    isActive: Boolean(row.is_active),
    notes: row.notes,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

/**
 * Column-level INSERT payload for public.accounts:
 * ONLY the 6 columns granted to authenticated are included.
 */
export function mapAccountToInsertPayload(input: AccountInput): AccountInsertPayload {
  return {
    name: input.name.trim(),
    account_type: input.accountType,
    institution_name: input.institutionName?.trim() || null,
    opening_balance: input.openingBalance,
    opening_balance_date: input.openingBalance !== null ? input.openingBalanceDate : null,
    notes: input.notes?.trim() || null,
  };
}

/**
 * Column-level UPDATE payload for public.accounts:
 * Includes only editable permitted columns and omits unchanged/locked
 * opening_balance, opening_balance_date, or account_type fields.
 */
export function mapAccountToUpdatePayload(
  existing: Account,
  input: AccountInput
): AccountUpdatePayload {
  const payload: AccountUpdatePayload = {
    name: input.name.trim(),
    institution_name: input.institutionName?.trim() || null,
    notes: input.notes?.trim() || null,
  };

  if (input.accountType !== existing.accountType) {
    payload.account_type = input.accountType;
  }

  const normalizedOpeningDate =
    input.openingBalance !== null ? input.openingBalanceDate : null;
  const openingChanged =
    input.openingBalance !== existing.openingBalance ||
    normalizedOpeningDate !== existing.openingBalanceDate;

  if (openingChanged) {
    payload.opening_balance = input.openingBalance;
    payload.opening_balance_date = normalizedOpeningDate;
  }

  if (input.isActive !== undefined && input.isActive !== existing.isActive) {
    payload.is_active = input.isActive;
  }

  return payload;
}

/**
 * Column-level UPDATE payload for toggling account active status: ONLY (is_active).
 */
export function mapAccountToActivePayload(isActive: boolean): { is_active: boolean } {
  return {
    is_active: isActive,
  };
}

export function mapCategoryRowToDomain(row: CategoryRow): Category {
  return {
    id: row.id,
    userId: row.user_id,
    name: row.name,
    categoryType: row.category_type,
    isDefault: Boolean(row.is_default),
    isActive: Boolean(row.is_active),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

/**
 * Column-level INSERT payload for public.categories: ONLY (name, category_type) are granted.
 */
export function mapCategoryToInsertPayload(
  name: string,
  categoryType: CategoryType
): { name: string; category_type: CategoryType } {
  return {
    name: name.trim(),
    category_type: categoryType,
  };
}

/**
 * Column-level UPDATE payload for renaming a category: ONLY (name).
 */
export function mapCategoryToRenamePayload(name: string): { name: string } {
  return {
    name: name.trim(),
  };
}

/**
 * Column-level UPDATE payload for toggling category active status: ONLY (is_active).
 */
export function mapCategoryToActivePayload(isActive: boolean): { is_active: boolean } {
  return {
    is_active: isActive,
  };
}

export function mapProfileRowToDomain(row: ProfileRow, authEmail: string): UserProfile {
  return {
    id: row.id,
    fullName: row.full_name ?? "",
    email: authEmail,
    baseCurrency: row.base_currency === "IDR" ? "IDR" : "IDR",
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

/**
 * Column-level UPDATE payload for public.profiles: ONLY (full_name) is granted.
 */
export function mapProfileToUpdateNamePayload(fullName: string): { full_name: string } {
  return {
    full_name: fullName.trim(),
  };
}

/**
 * Maps PostgreSQL, PostgREST, and network errors into clear Indonesian error instances.
 */
export function mapSupabasePostgrestError(
  error: unknown,
  fallbackMessage = "Terjadi kesalahan saat berkomunikasi dengan database."
): Error {
  if (!error || typeof error !== "object") {
    return new Error(fallbackMessage);
  }

  const errObj = error as PostgrestErrorLike & { name?: string };
  const code = errObj.code?.trim() ?? "";
  const rawMessage = errObj.message?.trim() ?? "";
  const combinedText = `${rawMessage} ${errObj.details ?? ""} ${errObj.hint ?? ""}`.toLowerCase();

  if (code === "23505") {
    if (
      combinedText.includes("uq_categories_unique_name_ci") ||
      combinedText.includes("categories")
    ) {
      return new Error(
        "Nama kategori sudah digunakan pada jenis yang sama (termasuk kategori nonaktif). Aktifkan kembali kategori tersebut atau gunakan nama lain."
      );
    }
    return new Error("Data dengan nama atau identitas yang sama sudah terdaftar.");
  }

  if (code === "42501") {
    return new Error(
      "Akses ditolak oleh kebijakan keamanan database (RLS). Pastikan Anda masuk dengan akun yang sesuai."
    );
  }

  if (code === "23514") {
    if (combinedText.includes("chk_profiles_full_name")) {
      return new Error("Nama lengkap minimal 2 karakter.");
    }
    if (combinedText.includes("chk_categories_name_nonempty")) {
      return new Error("Nama kategori tidak boleh kosong.");
    }
    if (combinedText.includes("chk_accounts_name_nonempty")) {
      return new Error("Nama rekening tidak boleh kosong.");
    }
    if (combinedText.includes("chk_accounts_opening_non_negative")) {
      return new Error("Saldo awal rekening tidak boleh bernilai negatif.");
    }
    if (combinedText.includes("chk_accounts_opening_pair")) {
      return new Error(
        "Saldo awal dan tanggal saldo awal harus sama-sama diisi atau sama-sama dikosongkan."
      );
    }
    if (combinedText.includes("chk_accounts_type")) {
      return new Error("Jenis rekening tidak valid.");
    }
    if (combinedText.includes("chk_tx_amount_positive")) {
      return new Error("Nominal transaksi harus lebih besar dari nol.");
    }
    if (combinedText.includes("chk_tx_description_nonempty")) {
      return new Error("Deskripsi transaksi tidak boleh kosong.");
    }
    if (combinedText.includes("chk_tx_shape")) {
      return new Error(
        "Kombinasi rekening, rekening tujuan, dan kategori tidak sesuai dengan tipe transaksi."
      );
    }
    if (combinedText.includes("chk_tx_deleted_metadata")) {
      return new Error("Metadata penghapusan transaksi tidak konsisten.");
    }
    if (combinedText.includes("chk_tx_type")) {
      return new Error("Tipe transaksi tidak valid.");
    }
    if (combinedText.includes("chk_tx_source_type")) {
      return new Error("Sumber transaksi tidak valid.");
    }
    if (combinedText.includes("chk_adj_amount_nonzero")) {
      return new Error("Nilai penyesuaian (amount_delta) tidak boleh nol.");
    }
    if (combinedText.includes("chk_adj_correction_note")) {
      return new Error("Catatan wajib diisi untuk penyesuaian bertipe CORRECTION.");
    }
    if (combinedText.includes("chk_adj_valuation_values")) {
      return new Error("Nilai valuasi sebelumnya dan baru wajib diisi serta tidak boleh negatif.");
    }
    if (combinedText.includes("chk_adj_type")) {
      return new Error("Tipe penyesuaian rekening tidak valid.");
    }
    return new Error("Data tidak memenuhi aturan validasi database.");
  }

  if (code === "23503") {
    if (combinedText.includes("fk_transactions_category")) {
      return new Error(
        "Kategori tidak ditemukan, tidak sesuai tipe transaksi, atau bukan milik akun Anda."
      );
    }
    if (
      combinedText.includes("fk_transactions_account") ||
      combinedText.includes("fk_transactions_dest_account") ||
      combinedText.includes("fk_adj_account")
    ) {
      return new Error("Rekening tidak ditemukan atau bukan milik akun Anda.");
    }
    return new Error("Data referensi terkait tidak ditemukan atau bukan milik akun Anda.");
  }

  if (code === "PGRST116") {
    return new Error("Data tidak ditemukan atau tidak dapat diakses.");
  }

  if (
    errObj.status === 401 ||
    combinedText.includes("jwt expired") ||
    combinedText.includes("invalid jwt") ||
    combinedText.includes("not authenticated") ||
    combinedText.includes("auth session missing")
  ) {
    return new Error("Sesi login Anda telah berakhir. Silakan masuk kembali.");
  }

  if (
    combinedText.includes("failed to fetch") ||
    combinedText.includes("networkerror") ||
    combinedText.includes("network request failed") ||
    combinedText.includes("load failed") ||
    combinedText.includes("timeout")
  ) {
    return new Error(
      "Gagal terhubung ke server Supabase. Periksa koneksi internet Anda lalu coba lagi."
    );
  }

  if (rawMessage) {
    return new Error(rawMessage);
  }

  return new Error(fallbackMessage);
}
