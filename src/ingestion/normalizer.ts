import { isValidISODate } from "../domain/accounting/date";
import { validateMonetaryAmount } from "../domain/accounting/validation";
import type { NormalizedEmailRecord, ParsedEmailCandidate } from "./types";

const MONTH_NAME_MAP: Readonly<Record<string, string>> = {
  // English
  january: "01",
  jan: "01",
  february: "02",
  feb: "02",
  march: "03",
  mar: "03",
  april: "04",
  apr: "04",
  may: "05",
  june: "06",
  jun: "06",
  july: "07",
  jul: "07",
  august: "08",
  aug: "08",
  september: "09",
  sep: "09",
  sept: "09",
  october: "10",
  oct: "10",
  november: "11",
  nov: "11",
  december: "12",
  dec: "12",
  // Indonesian
  januari: "01",
  februari: "02",
  pebruari: "02",
  maret: "03",
  mei: "05",
  juni: "06",
  juli: "07",
  agustus: "08",
  oktober: "10",
  desember: "12",
  des: "12",
};

/**
 * Normalizes Indonesian Rupiah formatted strings into exact numeric values
 * validated through `validateMonetaryAmount` (max 2 decimals, safe IEEE bounds).
 * Examples:
 * - "Rp105.359"       -> 105359
 * - "Rp 12.500"       -> 12500
 * - "Rp 1.250.000,50" -> 1250000.5
 * - "Rp 0"            -> 0 (only when allowZero = true)
 */
export function normalizeRupiahAmount(
  rawAmount: string | null,
  options: { allowZero?: boolean } = {}
): { ok: true; value: number } | { ok: false; error: string } {
  if (!rawAmount || !rawAmount.trim()) {
    return { ok: false, error: "Nominal tidak ditemukan pada email." };
  }

  let cleaned = rawAmount.trim();
  // Remove leading currency prefix (Rp, Rp., IDR) and whitespace.
  cleaned = cleaned.replace(/^(?:idr|rp\.?)\s*/i, "").trim();

  if (!cleaned) {
    return { ok: false, error: `Format nominal tidak valid: "${rawAmount}".` };
  }
  if (cleaned.startsWith("-")) {
    return { ok: false, error: `Nominal negatif tidak diizinkan: "${rawAmount}".` };
  }

  let canonical: string;
  if (/^\d{1,3}(?:\.\d{3})+(?:,\d{1,2})?$/.test(cleaned)) {
    // Indonesian thousand dots + optional decimal comma: "1.250.000,50" -> "1250000.50"
    canonical = cleaned.replace(/\./g, "").replace(",", ".");
  } else if (/^\d+,\d{1,2}$/.test(cleaned)) {
    // Plain integer with Indonesian decimal comma: "12500,50" -> "12500.50"
    canonical = cleaned.replace(",", ".");
  } else if (/^\d+(?:\.\d{1,2})?$/.test(cleaned)) {
    // Already canonical decimal or plain integer: "12500" or "12500.50"
    canonical = cleaned;
  } else {
    return { ok: false, error: `Format nominal Rupiah tidak dikenali: "${rawAmount}".` };
  }

  const check = validateMonetaryAmount(canonical, {
    allowZero: options.allowZero ?? false,
    maxDecimals: 2,
  });
  if (!check.valid) {
    return { ok: false, error: check.error };
  }

  return { ok: true, value: check.value };
}

/**
 * Normalizes Bank Jago English/Indonesian date strings into pure YYYY-MM-DD
 * calendar strings with zero timezone conversion drift.
 * Supported examples:
 * - "17 December 2026 07:41 WIB"
 * - "17 December 2026, 12:19 WIB"
 * - "05 Januari 2026, 09:15 WIB"
 */
export function normalizeEmailDate(rawDate: string | null): {
  transactionDate: string | null;
  transactionTimeText: string | null;
  error: string | null;
} {
  if (!rawDate || !rawDate.trim()) {
    return {
      transactionDate: null,
      transactionTimeText: null,
      error: "Tanggal transaksi tidak ditemukan pada email.",
    };
  }

  const trimmed = rawDate.trim().replace(/\s+/g, " ");
  const match = trimmed.match(
    /^(\d{1,2})\s+([A-Za-z]+)\s+(\d{4})(?:\s*,?\s*(\d{1,2}:\d{2}(?::\d{2})?(?:\s*(?:WIB|WITA|WIT))?))?$/i
  );

  if (!match) {
    return {
      transactionDate: null,
      transactionTimeText: null,
      error: `Format tanggal transaksi tidak dikenali: "${rawDate}".`,
    };
  }

  const day = Number(match[1]);
  const monthToken = (match[2] ?? "").toLowerCase();
  const year = Number(match[3]);
  const monthStr = MONTH_NAME_MAP[monthToken];
  const timeText = match[4]?.trim() || null;

  if (!monthStr) {
    return {
      transactionDate: null,
      transactionTimeText: timeText,
      error: `Nama bulan tidak dikenali: "${match[2]}".`,
    };
  }

  const isoDate = `${String(year).padStart(4, "0")}-${monthStr}-${String(day).padStart(2, "0")}`;
  if (!isValidISODate(isoDate)) {
    return {
      transactionDate: null,
      transactionTimeText: timeText,
      error: `Tanggal kalender tidak valid: "${rawDate}".`,
    };
  }

  return {
    transactionDate: isoDate,
    transactionTimeText: timeText,
    error: null,
  };
}

function addCurrencyAmounts(base: number, tip: number): number {
  const totalCents = BigInt(Math.round(base * 100)) + BigInt(Math.round(tip * 100));
  return Number(totalCents) / 100;
}

function cleanWhitespace(value: string | null): string | null {
  if (!value) return null;
  const cleaned = value.replace(/\s+/g, " ").trim();
  return cleaned.length > 0 ? cleaned : null;
}

function buildMetadataNotes(
  parsed: ParsedEmailCandidate,
  transactionTimeText: string | null,
  tipAmount: number
): string | null {
  const parts: string[] = [];
  if (parsed.rawReferenceId) parts.push(`Ref: ${parsed.rawReferenceId}`);
  if (transactionTimeText) parts.push(`Waktu: ${transactionTimeText}`);
  if (parsed.rawCounterpartyDetail && parsed.rawCounterpartyDetail !== parsed.rawReferenceId) {
    parts.push(`Info: ${parsed.rawCounterpartyDetail}`);
  }
  if (parsed.rawMerchantLocation) parts.push(`Lokasi: ${parsed.rawMerchantLocation}`);
  if (parsed.rawAcquirerName) parts.push(`Acquirer: ${parsed.rawAcquirerName}`);
  if (parsed.rawTerminalId) parts.push(`Terminal: ${parsed.rawTerminalId}`);
  if (parsed.rawCustomerPan) parts.push(`PAN: ${parsed.rawCustomerPan}`);
  if (tipAmount > 0) parts.push(`Termasuk tip QRIS: Rp${tipAmount}`);
  return parts.length > 0 ? parts.join(" | ") : null;
}

/**
 * Stage 3: Normalizes extracted Bank Jago candidate fields into canonical
 * Arus domain representations without timezone shifts or floating-point drift.
 */
export function normalizeParsedEmail(parsed: ParsedEmailCandidate): NormalizedEmailRecord {
  const normalizationIssues: string[] = [...parsed.parseWarnings];

  if (parsed.isNonTransaction) {
    return {
      providerMessageId: parsed.providerMessageId,
      bankCode: parsed.bankCode,
      isNonTransaction: true,
      nonTransactionReason: parsed.nonTransactionReason,
      direction: null,
      transactionType: null,
      amount: null,
      tipAmount: 0,
      effectiveAmount: null,
      transactionDate: null,
      transactionTimeText: null,
      description: null,
      sourceAccountHint: null,
      referenceId: null,
      normalizedStatus: null,
      paymentMethod: null,
      metadataNotes: null,
      rawAmount: null,
      rawTransactionDate: null,
      rawExcerpt: parsed.rawExcerpt,
      normalizationIssues: [],
    };
  }

  let amount: number | null = null;
  if (parsed.rawAmount) {
    const amountResult = normalizeRupiahAmount(parsed.rawAmount, { allowZero: false });
    if (amountResult.ok) {
      amount = amountResult.value;
    } else {
      normalizationIssues.push(amountResult.error);
    }
  }

  let tipAmount = 0;
  if (parsed.rawTipAmount) {
    const tipResult = normalizeRupiahAmount(parsed.rawTipAmount, { allowZero: true });
    if (tipResult.ok) {
      tipAmount = tipResult.value;
    } else {
      normalizationIssues.push(`Tip QRIS tidak valid: ${tipResult.error}`);
    }
  }

  const effectiveAmount =
    amount !== null
      ? parsed.direction === "OUTFLOW" && tipAmount > 0
        ? addCurrencyAmounts(amount, tipAmount)
        : amount
      : null;

  const dateResult = normalizeEmailDate(parsed.rawTransactionDate);
  if (parsed.rawTransactionDate && dateResult.error) {
    normalizationIssues.push(dateResult.error);
  }

  const baseCounterparty = cleanWhitespace(parsed.rawCounterparty);
  const cleanedLocation = cleanWhitespace(parsed.rawMerchantLocation);
  const description = baseCounterparty
    ? cleanedLocation && !baseCounterparty.toLowerCase().includes(cleanedLocation.toLowerCase())
      ? `${baseCounterparty} (${cleanedLocation})`
      : baseCounterparty
    : null;

  const normalizedStatus = cleanWhitespace(parsed.rawTransactionStatus)?.toUpperCase() ?? null;
  const transactionType =
    parsed.direction === "INFLOW"
      ? "INCOME"
      : parsed.direction === "OUTFLOW"
        ? "EXPENSE"
        : null;

  const paymentMethod =
    parsed.templateVariant === "JAGO_OUTFLOW_QRIS"
      ? "QRIS"
      : parsed.templateVariant === "JAGO_OUTFLOW_TRANSFER"
        ? "Transfer Bank Jago"
        : parsed.templateVariant === "JAGO_INFLOW"
          ? "Transfer Masuk Bank Jago"
          : null;

  return {
    providerMessageId: parsed.providerMessageId,
    bankCode: parsed.bankCode,
    isNonTransaction: false,
    direction: parsed.direction,
    transactionType,
    amount,
    tipAmount,
    effectiveAmount,
    transactionDate: dateResult.transactionDate,
    transactionTimeText: dateResult.transactionTimeText,
    description,
    sourceAccountHint: cleanWhitespace(parsed.rawSourceAccount),
    referenceId: cleanWhitespace(parsed.rawReferenceId),
    normalizedStatus,
    paymentMethod,
    metadataNotes: buildMetadataNotes(parsed, dateResult.transactionTimeText, tipAmount),
    rawAmount: parsed.rawAmount,
    rawTransactionDate: parsed.rawTransactionDate,
    rawExcerpt: parsed.rawExcerpt,
    normalizationIssues,
  };
}
