import type { Account, AccountInput, AccountType } from "../../types/account";
import type { Category, CategoryType, UserProfile } from "../../types/transaction";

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
    return new Error("Data tidak memenuhi aturan validasi database.");
  }

  if (code === "23503") {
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
