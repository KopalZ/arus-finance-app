import { isValidISODate } from "../domain/accounting/date";
import type {
  IngestionAccountMapping,
  NormalizedEmailRecord,
  ValidationOutcome,
} from "./types";

const ACCEPTED_SUCCESS_STATUSES = new Set(["BERHASIL", "SUKSES", "SUCCESS", "COMPLETED"]);

function findMatchingAccountMapping(
  record: NormalizedEmailRecord,
  mappings: readonly IngestionAccountMapping[]
): IngestionAccountMapping | null {
  const activeMappings = mappings.filter(
    (mapping) => mapping.isActive && mapping.bankCode === record.bankCode
  );
  if (activeMappings.length === 0) {
    return null;
  }

  const hint = record.sourceAccountHint?.trim().toLowerCase() ?? "";
  if (hint) {
    const exactMatch = activeMappings.find(
      (mapping) => mapping.sourceHint.trim().toLowerCase() === hint
    );
    if (exactMatch) return exactMatch;

    const substringMatch = activeMappings.find((mapping) => {
      const target = mapping.sourceHint.trim().toLowerCase();
      return target !== "*" && (hint.includes(target) || target.includes(hint));
    });
    if (substringMatch) return substringMatch;
  }

  // Optional wildcard mapping ("*") for users routing all alerts from a bank to one account.
  return activeMappings.find((mapping) => mapping.sourceHint.trim() === "*") ?? null;
}

/**
 * Stage 4: Validation & Quarantine Routing.
 * Verifies template recognition, transaction status, required accounting fields,
 * and active account/category mapping before admitting records to deduplication.
 */
export function validateNormalizedEmail(
  record: NormalizedEmailRecord,
  mappings: readonly IngestionAccountMapping[]
): ValidationOutcome {
  if (record.isNonTransaction) {
    return {
      verdict: "NON_TRANSACTION",
      quarantineReason: null,
      detailMessage: record.nonTransactionReason ?? "Email diklasifikasikan sebagai non-transaksi.",
      matchedMapping: null,
      resolvedCategoryId: null,
    };
  }

  if (record.bankCode === "UNKNOWN") {
    return {
      verdict: "NEEDS_REVIEW",
      quarantineReason: "UNKNOWN_TEMPLATE",
      detailMessage: "Pengirim atau template email bank belum didukung.",
      matchedMapping: null,
      resolvedCategoryId: null,
    };
  }

  if (!record.direction || !record.transactionType) {
    return {
      verdict: "NEEDS_REVIEW",
      quarantineReason: "AMBIGUOUS_LAYOUT",
      detailMessage:
        record.normalizationIssues[0] ??
        "Arah arus kas (INFLOW/OUTFLOW) tidak dapat ditentukan secara pasti.",
      matchedMapping: null,
      resolvedCategoryId: null,
    };
  }

  // Outflow emails from Bank Jago include Status Transaksi; non-success statuses must be quarantined.
  if (
    record.normalizedStatus !== null &&
    !ACCEPTED_SUCCESS_STATUSES.has(record.normalizedStatus)
  ) {
    return {
      verdict: "NEEDS_REVIEW",
      quarantineReason: "NON_SUCCESS_STATUS",
      detailMessage: `Status transaksi bukan Berhasil (${record.normalizedStatus}).`,
      matchedMapping: null,
      resolvedCategoryId: null,
    };
  }

  if (!record.rawAmount) {
    return {
      verdict: "NEEDS_REVIEW",
      quarantineReason: "MISSING_AMOUNT",
      detailMessage: "Nominal transaksi tidak ditemukan pada ringkasan email.",
      matchedMapping: null,
      resolvedCategoryId: null,
    };
  }

  if (record.effectiveAmount === null || record.effectiveAmount <= 0) {
    return {
      verdict: "NEEDS_REVIEW",
      quarantineReason: "INVALID_AMOUNT",
      detailMessage:
        record.normalizationIssues.find((issue) =>
          issue.toLowerCase().includes("nominal")
        ) ?? `Nominal transaksi tidak valid: "${record.rawAmount}".`,
      matchedMapping: null,
      resolvedCategoryId: null,
    };
  }

  if (!record.rawTransactionDate) {
    return {
      verdict: "NEEDS_REVIEW",
      quarantineReason: "MISSING_DATE",
      detailMessage: "Tanggal transaksi tidak ditemukan pada ringkasan email.",
      matchedMapping: null,
      resolvedCategoryId: null,
    };
  }

  if (!record.transactionDate || !isValidISODate(record.transactionDate)) {
    return {
      verdict: "NEEDS_REVIEW",
      quarantineReason: "INVALID_DATE",
      detailMessage:
        record.normalizationIssues.find((issue) =>
          issue.toLowerCase().includes("tanggal") || issue.toLowerCase().includes("bulan")
        ) ?? `Tanggal transaksi tidak valid: "${record.rawTransactionDate}".`,
      matchedMapping: null,
      resolvedCategoryId: null,
    };
  }

  if (!record.description || record.description.trim().length === 0) {
    return {
      verdict: "NEEDS_REVIEW",
      quarantineReason: "MISSING_COUNTERPARTY",
      detailMessage: "Nama pengirim/merchant tidak ditemukan pada ringkasan email.",
      matchedMapping: null,
      resolvedCategoryId: null,
    };
  }

  const matchedMapping = findMatchingAccountMapping(record, mappings);
  if (!matchedMapping) {
    return {
      verdict: "NEEDS_REVIEW",
      quarantineReason: "UNMAPPED_ACCOUNT",
      detailMessage: `Tidak ditemukan pemetaan rekening aktif untuk sumber "${record.sourceAccountHint ?? "kosong"}".`,
      matchedMapping: null,
      resolvedCategoryId: null,
    };
  }

  const resolvedCategoryId =
    record.transactionType === "INCOME"
      ? matchedMapping.defaultIncomeCategoryId
      : matchedMapping.defaultExpenseCategoryId;

  if (!resolvedCategoryId) {
    return {
      verdict: "NEEDS_REVIEW",
      quarantineReason: "MISSING_CATEGORY",
      detailMessage: `Kategori default untuk ${record.transactionType} belum diatur pada pemetaan rekening.`,
      matchedMapping,
      resolvedCategoryId: null,
    };
  }

  return {
    verdict: record.direction,
    quarantineReason: null,
    detailMessage: `Validasi berhasil (${record.direction}).`,
    matchedMapping,
    resolvedCategoryId,
  };
}
