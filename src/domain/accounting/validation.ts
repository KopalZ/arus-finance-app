import type {
  Account,
  AccountInput,
  CorrectionAdjustmentInput,
  ValuationUpdateInput,
} from "../../types/account";
import { compareISODates, isValidISODate } from "./date";
import type {
  AccountingTransactionType,
  Category,
  LedgerTransaction,
  LedgerTransactionInput,
} from "./types";

/**
 * Maximum monetary value representable with exact 2-decimal-place arithmetic
 * inside JavaScript IEEE-754 safe integers (Math.floor(Number.MAX_SAFE_INTEGER / 100) / 100).
 *
 * Note: PostgreSQL NUMERIC(20,2) supports larger values (up to 10^18 - 0.01),
 * whereas JavaScript Number cannot guarantee exact cent-level precision beyond this limit.
 */
export const MAX_SAFE_MONETARY_AMOUNT = 90_071_992_547_409.91;

const CANONICAL_DECIMAL_REGEX = /^\d+(?:\.\d+)?$/;

export interface AmountValidationOptions {
  allowZero?: boolean;
  maxDecimals?: number;
}

export type AmountValidationResult =
  | { valid: true; value: number }
  | { valid: false; error: string };

/**
 * Strictly parses and validates a monetary input without silently stripping `-` or `.`.
 * Accepts only canonical positive numbers/strings (e.g., "50000", "100.50", 250000).
 */
export function validateMonetaryAmount(
  rawInput: string | number | null | undefined,
  options: AmountValidationOptions = {}
): AmountValidationResult {
  const { allowZero = false, maxDecimals = 2 } = options;

  if (rawInput === null || rawInput === undefined) {
    return { valid: false, error: "Nominal wajib diisi." };
  }

  let numericValue: number;

  if (typeof rawInput === "number") {
    if (Number.isNaN(rawInput) || !Number.isFinite(rawInput)) {
      return { valid: false, error: "Nominal tidak valid." };
    }
    if (rawInput < 0) {
      return { valid: false, error: "Nominal tidak boleh bernilai negatif." };
    }
    numericValue = rawInput;
  } else {
    const trimmed = rawInput.trim();
    if (trimmed === "") {
      return { valid: false, error: "Nominal wajib diisi." };
    }
    if (trimmed.startsWith("-")) {
      return { valid: false, error: "Nominal tidak boleh bernilai negatif." };
    }
    if (!CANONICAL_DECIMAL_REGEX.test(trimmed)) {
      return {
        valid: false,
        error: "Format nominal tidak valid. Gunakan angka standar tanpa pemisah ribuan atau huruf.",
      };
    }

    const parts = trimmed.split(".");
    const fractionalPart = parts[1];
    if (fractionalPart && fractionalPart.length > maxDecimals) {
      return {
        valid: false,
        error: `Nominal maksimal memiliki ${maxDecimals} angka di belakang koma.`,
      };
    }

    numericValue = Number(trimmed);
    if (Number.isNaN(numericValue) || !Number.isFinite(numericValue)) {
      return { valid: false, error: "Nominal tidak valid." };
    }
  }

  if (!allowZero && numericValue <= 0) {
    return { valid: false, error: "Nominal harus lebih besar dari nol." };
  }
  if (allowZero && numericValue < 0) {
    return { valid: false, error: "Nominal tidak boleh bernilai negatif." };
  }

  if (numericValue > MAX_SAFE_MONETARY_AMOUNT) {
    return {
      valid: false,
      error: "Nominal melebihi batas presisi aman JavaScript untuk perhitungan uang.",
    };
  }

  const fixedNumeric = Number(numericValue.toFixed(maxDecimals));
  if (fixedNumeric !== numericValue) {
    return {
      valid: false,
      error: `Nominal maksimal memiliki ${maxDecimals} angka di belakang koma.`,
    };
  }

  return {
    valid: true,
    value: fixedNumeric,
  };
}

export type ValidationSummary =
  | { valid: true }
  | { valid: false; errors: string[] };

export function validateAccountInput(input: AccountInput): ValidationSummary {
  const errors: string[] = [];

  if (!input.name.trim()) {
    errors.push("Nama rekening wajib diisi.");
  }

  const hasBalance = input.openingBalance !== null;
  const hasDate = input.openingBalanceDate !== null && input.openingBalanceDate.trim() !== "";

  if (hasBalance !== hasDate) {
    errors.push(
      "Saldo awal dan tanggal saldo awal harus sama-sama diisi atau sama-sama dikosongkan."
    );
  }

  if (hasBalance && input.openingBalance !== null) {
    const balanceCheck = validateMonetaryAmount(input.openingBalance, { allowZero: true });
    if (!balanceCheck.valid) {
      errors.push(`Saldo awal: ${balanceCheck.error}`);
    }
  }

  if (hasDate && input.openingBalanceDate !== null) {
    if (!isValidISODate(input.openingBalanceDate)) {
      errors.push("Tanggal saldo awal harus menggunakan format YYYY-MM-DD yang valid.");
    }
  }

  return errors.length === 0 ? { valid: true } : { valid: false, errors };
}

export interface TransactionValidationContext {
  userId?: string;
  accounts?: Account[];
  categories?: Category[];
  /** Existing accountId on an active edit flow so historical references to inactive accounts stay intact (OD-5.1-07). */
  preservedAccountId?: string | null;
  /** Existing destinationAccountId on an active edit flow so historical transfer destinations stay intact (OD-5.1-07). */
  preservedDestinationAccountId?: string | null;
  /** Existing categoryId on an edit flow so historical references to inactive categories stay intact. */
  preservedCategoryId?: string | null;
  /** Existing transactionType paired with preservedCategoryId so type changes re-check active category rules. */
  preservedTransactionType?: AccountingTransactionType | null;
}

export function validateLedgerTransactionInput(
  input: LedgerTransactionInput,
  context: TransactionValidationContext = {}
): ValidationSummary {
  const errors: string[] = [];

  const amountCheck = validateMonetaryAmount(input.amount, { allowZero: false });
  if (!amountCheck.valid) {
    errors.push(amountCheck.error);
  }

  if (!isValidISODate(input.transactionDate)) {
    errors.push("Tanggal transaksi harus menggunakan format YYYY-MM-DD yang valid.");
  }

  if (!input.description.trim()) {
    errors.push("Deskripsi transaksi wajib diisi.");
  }

  if (!input.accountId.trim()) {
    errors.push("Rekening sumber wajib dipilih.");
  }

  const accountMap = context.accounts
    ? new Map(context.accounts.map((acc) => [acc.id, acc]))
    : null;
  const categoryMap = context.categories
    ? new Map(context.categories.map((cat) => [cat.id, cat]))
    : null;

  if (accountMap && input.accountId) {
    const sourceAccount = accountMap.get(input.accountId);
    const isPreservedSourceAccount =
      Boolean(sourceAccount) &&
      context.preservedAccountId !== undefined &&
      context.preservedAccountId !== null &&
      sourceAccount?.id === context.preservedAccountId;

    if (!sourceAccount || (!sourceAccount.isActive && !isPreservedSourceAccount)) {
      errors.push("Rekening sumber tidak ditemukan atau sudah tidak aktif.");
    } else if (context.userId && sourceAccount.userId !== context.userId) {
      errors.push("Rekening sumber tidak dimiliki oleh pengguna ini.");
    }
  }

  if (input.transactionType === "TRANSFER") {
    if (!input.destinationAccountId || !input.destinationAccountId.trim()) {
      errors.push("Rekening tujuan wajib dipilih untuk transfer.");
    } else if (input.destinationAccountId === input.accountId) {
      errors.push("Rekening sumber dan rekening tujuan transfer harus berbeda.");
    } else if (accountMap) {
      const destAccount = accountMap.get(input.destinationAccountId);
      const isPreservedDestAccount =
        Boolean(destAccount) &&
        context.preservedDestinationAccountId !== undefined &&
        context.preservedDestinationAccountId !== null &&
        destAccount?.id === context.preservedDestinationAccountId;

      if (!destAccount || (!destAccount.isActive && !isPreservedDestAccount)) {
        errors.push("Rekening tujuan tidak ditemukan atau sudah tidak aktif.");
      } else if (context.userId && destAccount.userId !== context.userId) {
        errors.push("Rekening tujuan tidak dimiliki oleh pengguna ini.");
      }
    }

    if (input.categoryId !== null && input.categoryId !== undefined) {
      errors.push("Transaksi transfer tidak boleh memiliki kategori.");
    }
  } else {
    if (input.destinationAccountId !== null && input.destinationAccountId !== undefined) {
      errors.push("Transaksi pemasukan atau pengeluaran tidak boleh memiliki rekening tujuan.");
    }

    if (!input.categoryId || !input.categoryId.trim()) {
      errors.push("Kategori wajib dipilih untuk transaksi pemasukan atau pengeluaran.");
    } else if (categoryMap) {
      const category = categoryMap.get(input.categoryId);
      const isSameTransactionType =
        !context.preservedTransactionType ||
        context.preservedTransactionType === input.transactionType;
      const isPreservedHistoricalCategory =
        Boolean(category) &&
        isSameTransactionType &&
        context.preservedCategoryId !== undefined &&
        context.preservedCategoryId !== null &&
        category?.id === context.preservedCategoryId;

      if (!category || (!category.isActive && !isPreservedHistoricalCategory)) {
        errors.push("Kategori tidak ditemukan atau tidak aktif.");
      } else {
        if (context.userId && category.userId !== context.userId) {
          errors.push("Kategori tidak dimiliki oleh pengguna ini.");
        }
        if (category.categoryType !== input.transactionType) {
          errors.push("Tipe kategori tidak sesuai dengan tipe transaksi.");
        }
      }
    }
  }

  return errors.length === 0 ? { valid: true } : { valid: false, errors };
}

/**
 * Validates restore invariants matching Branch 3 of `transactions_before_insert_or_update()`:
 * - Source account, destination account (TRANSFER), and category (INCOME/EXPENSE) must be active.
 * - transactionDate must not precede openingBalanceDate for any involved account with a known baseline (TR-5.1-03).
 */
export function validateTransactionRestore(
  tx: LedgerTransaction,
  context: {
    userId?: string;
    accounts?: readonly Account[];
    categories?: readonly Category[];
  } = {}
): ValidationSummary {
  const errors: string[] = [];

  if (context.accounts) {
    const accountMap = new Map(context.accounts.map((acc) => [acc.id, acc]));
    const sourceAccount = accountMap.get(tx.accountId);

    if (!sourceAccount) {
      errors.push("Rekening tidak ditemukan.");
    } else {
      if (context.userId && sourceAccount.userId !== context.userId) {
        errors.push("Rekening tidak dimiliki oleh pengguna ini.");
      }
      if (!sourceAccount.isActive) {
        errors.push("Transaksi tidak dapat dipulihkan karena rekening masih nonaktif.");
      }
      if (
        sourceAccount.openingBalance !== null &&
        sourceAccount.openingBalanceDate !== null &&
        compareISODates(tx.transactionDate, sourceAccount.openingBalanceDate) < 0
      ) {
        errors.push(
          "Transaksi sebelum tanggal saldo awal rekening tidak dapat dipulihkan ke ledger aktif."
        );
      }
    }

    if (tx.transactionType === "TRANSFER" && tx.destinationAccountId) {
      const destAccount = accountMap.get(tx.destinationAccountId);
      if (!destAccount) {
        errors.push("Rekening tujuan tidak ditemukan.");
      } else {
        if (context.userId && destAccount.userId !== context.userId) {
          errors.push("Rekening tujuan tidak dimiliki oleh pengguna ini.");
        }
        if (!destAccount.isActive) {
          errors.push(
            "Transaksi tidak dapat dipulihkan karena rekening tujuan masih nonaktif."
          );
        }
        if (
          destAccount.openingBalance !== null &&
          destAccount.openingBalanceDate !== null &&
          compareISODates(tx.transactionDate, destAccount.openingBalanceDate) < 0
        ) {
          errors.push(
            "Transaksi sebelum tanggal saldo awal rekening tujuan tidak dapat dipulihkan ke ledger aktif."
          );
        }
      }
    }
  }

  if (tx.transactionType !== "TRANSFER" && context.categories && tx.categoryId) {
    const categoryMap = new Map(context.categories.map((cat) => [cat.id, cat]));
    const category = categoryMap.get(tx.categoryId);

    if (!category) {
      errors.push("Kategori tidak ditemukan.");
    } else {
      if (context.userId && category.userId !== context.userId) {
        errors.push("Kategori tidak dimiliki oleh pengguna ini.");
      }
      if (category.categoryType !== tx.transactionType) {
        errors.push("Kategori tidak sesuai jenis transaksi.");
      }
      if (!category.isActive) {
        errors.push("Transaksi tidak dapat dipulihkan karena kategori masih nonaktif.");
      }
    }
  }

  return errors.length === 0 ? { valid: true } : { valid: false, errors };
}

export function validateValuationUpdateInput(
  input: ValuationUpdateInput,
  account: Account | undefined
): ValidationSummary {
  const errors: string[] = [];

  if (!account || !account.isActive) {
    errors.push("Rekening investasi tidak ditemukan atau tidak aktif.");
    return { valid: false, errors };
  }

  if (account.accountType !== "INVESTMENT") {
    errors.push("Pembaruan valuasi hanya diperbolehkan untuk rekening bertipe INVESTMENT.");
  }

  if (account.openingBalance === null || account.openingBalanceDate === null) {
    errors.push(
      "Atur saldo awal dan tanggal saldo awal terlebih dahulu sebelum melakukan penyesuaian valuasi berbasis delta."
    );
  }

  const valueCheck = validateMonetaryAmount(input.newValue, { allowZero: true });
  if (!valueCheck.valid) {
    errors.push(`Nilai valuasi baru: ${valueCheck.error}`);
  }

  if (!isValidISODate(input.effectiveDate)) {
    errors.push("Tanggal efektif valuasi harus menggunakan format YYYY-MM-DD yang valid.");
  } else if (
    account.openingBalanceDate &&
    compareISODates(input.effectiveDate, account.openingBalanceDate) < 0
  ) {
    errors.push("Tanggal efektif valuasi tidak boleh lebih awal dari tanggal saldo awal rekening.");
  }

  return errors.length === 0 ? { valid: true } : { valid: false, errors };
}

/**
 * Validates CORRECTION adjustment rules (OD-5.1-03 & TR-5.2-01):
 * - Allowed across all active V1 asset account types when opening balance is known.
 * - amountDelta must be non-zero with at most 2 decimals (positive or negative).
 * - effectiveDate >= openingBalanceDate.
 * - note is required and non-blank.
 */
export function validateCorrectionAdjustmentInput(
  input: CorrectionAdjustmentInput,
  account: Account | undefined
): ValidationSummary {
  const errors: string[] = [];

  if (!account || !account.isActive) {
    errors.push("Rekening tidak ditemukan atau tidak aktif.");
    return { valid: false, errors };
  }

  if (account.openingBalance === null || account.openingBalanceDate === null) {
    errors.push(
      "Koreksi saldo hanya dapat dicatat pada rekening yang sudah memiliki saldo awal diketahui."
    );
  }

  if (
    typeof input.amountDelta !== "number" ||
    !Number.isFinite(input.amountDelta) ||
    input.amountDelta === 0
  ) {
    errors.push("Nominal selisih koreksi tidak boleh nol.");
  } else {
    const absCheck = validateMonetaryAmount(Math.abs(input.amountDelta), {
      allowZero: false,
      maxDecimals: 2,
    });
    if (!absCheck.valid) {
      errors.push(`Selisih koreksi: ${absCheck.error}`);
    }
  }

  if (!isValidISODate(input.effectiveDate)) {
    errors.push("Tanggal efektif koreksi harus menggunakan format YYYY-MM-DD yang valid.");
  } else if (
    account.openingBalanceDate &&
    compareISODates(input.effectiveDate, account.openingBalanceDate) < 0
  ) {
    errors.push("Tanggal efektif koreksi tidak boleh lebih awal dari tanggal saldo awal rekening.");
  }

  if (!input.note || !input.note.trim()) {
    errors.push("Catatan wajib diisi untuk penyesuaian bertipe CORRECTION.");
  }

  return errors.length === 0 ? { valid: true } : { valid: false, errors };
}
