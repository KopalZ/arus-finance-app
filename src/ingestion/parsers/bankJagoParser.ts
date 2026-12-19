import { stripHtmlToText } from "../adapters/emailAdapters";
import type {
  BankCode,
  EmailFlowDirection,
  ParsedEmailCandidate,
  RawEmailMessage,
} from "../types";

const INFLOW_MARKER =
  /kantong\s+jago-?mu\s+telah\s+menerima\s+sejumlah\s+uang/i;
const OUTFLOW_MARKER =
  /kamu\s+baru\s+saja\s+mengirimkan\s+uang/i;
const SUMMARY_HEADER_MARKER = /ringkasan\s+transaksi/i;

const NON_TRANSACTION_PATTERNS: ReadonlyArray<{ label: string; regex: RegExp }> = [
  { label: "OTP / Verifikasi Keamanan", regex: /\b(kode\s+otp|otp\b|one[- ]time\s+password|kode\s+verifikasi)\b/i },
  { label: "Notifikasi Login / Perangkat Baru", regex: /\b(login\s+baru|perangkat\s+baru|aktivitas\s+login|berhasil\s+masuk)\b/i },
  { label: "Perubahan Kata Sandi / PIN", regex: /\b(perubahan\s+kata\s+sandi|reset\s+password|ubah\s+pin|ganti\s+password)\b/i },
  { label: "Promo / Cashback / Pemasaran", regex: /\b(promo\b|cashback|diskon\s+\d+%|penawaran\s+spesial|kupon|voucher|undian|bunga\s+spesial)\b/i },
  { label: "Informasi Pemeliharaan Sistem", regex: /\b(pemeliharaan\s+sistem|maintenance|gangguan\s+layanan|peningkatan\s+sistem)\b/i },
  { label: "Ringkasan Bulanan / E-Statement", regex: /\b(e-?statement|laporan\s+bulanan|ringkasan\s+bulanan|rekening\s+koran)\b/i },
  { label: "Pembaruan Kebijakan / Ketentuan", regex: /\b(kebijakan\s+privasi|syarat\s+dan\s+ketentuan|terms\s+and\s+conditions)\b/i },
];

const KNOWN_FIELD_LABELS = [
  { key: "from", regex: /^dari\s*:?\s*(.*)$/i },
  { key: "to", regex: /^ke\s*:?\s*(.*)$/i },
  // More specific `Jumlah Tip` MUST appear before `Jumlah`.
  { key: "tipAmount", regex: /^jumlah\s+tip\s*:?\s*(.*)$/i },
  { key: "amount", regex: /^jumlah\s*:?\s*(.*)$/i },
  { key: "transactionDate", regex: /^tanggal\s+transaksi\s*:?\s*(.*)$/i },
  { key: "transactionStatus", regex: /^status\s+transaksi\s*:?\s*(.*)$/i },
  { key: "referenceId", regex: /^(?:id\s+transaksi|nomor\s+referensi|no\.?\s*referensi|id\s+referensi|rrn|ref(?:\s+id)?)\s*:?\s*(.*)$/i },
  { key: "acquirerName", regex: /^nama\s+acquirer\s*:?\s*(.*)$/i },
  { key: "merchantLocation", regex: /^lokasi\s+merchant\s*:?\s*(.*)$/i },
  { key: "terminalId", regex: /^id\s+terminal\s*:?\s*(.*)$/i },
  { key: "customerPan", regex: /^pan\s+nasabah\s*:?\s*(.*)$/i },
] as const;

type FieldKey = (typeof KNOWN_FIELD_LABELS)[number]["key"];

const FOOTER_STOP_PATTERNS = [
  /^jika\s+kamu\s+tidak\s+merasa/i,
  /^ada\s+pertanyaan/i,
  /^hubungi\s+(tanya\s+jago|kami)/i,
  /^email\s+ini\s+dikirim\s+secara\s+otomatis/i,
  /^terima\s+kasih\s+telah\s+menggunakan/i,
  /^copyright/i,
  /^©/,
  /^pt\s+bank\s+jago/i,
];

function matchFieldLabel(line: string): { key: FieldKey; inlineValue: string } | null {
  for (const label of KNOWN_FIELD_LABELS) {
    // Require either a colon or an exact label line (so free text starting with "Dari ..." isn't misread).
    const match = line.match(label.regex);
    if (!match) continue;
    const inlineValue = match[1]?.trim() ?? "";
    const hasColon = /^[^:]+:/.test(line);
    if (hasColon || inlineValue === "") {
      return { key: label.key, inlineValue };
    }
  }
  return null;
}

function isBankJagoEmail(sender: string, subject: string, body: string): boolean {
  const combinedHeader = `${sender} ${subject}`.toLowerCase();
  if (combinedHeader.includes("@jago.com") || combinedHeader.includes("bank jago")) {
    return true;
  }
  return INFLOW_MARKER.test(body) || OUTFLOW_MARKER.test(body);
}

function detectNonTransactionReason(subject: string, body: string): string | null {
  const hasTransactionBlock =
    SUMMARY_HEADER_MARKER.test(body) || INFLOW_MARKER.test(body) || OUTFLOW_MARKER.test(body);
  if (hasTransactionBlock) {
    return null;
  }

  const combined = `${subject}\n${body}`;
  for (const rule of NON_TRANSACTION_PATTERNS) {
    if (rule.regex.test(combined)) {
      return rule.label;
    }
  }
  return null;
}

function isFooterBoundary(line: string): boolean {
  return FOOTER_STOP_PATTERNS.some((pattern) => pattern.test(line));
}

function isUsableReferenceToken(raw: string | null): boolean {
  if (!raw) return false;
  const trimmed = raw.trim();
  if (trimmed.length < 6) return false;
  // Ignore masked account hints such as "Citibank • ######" or "MA • #####".
  const hashCount = (trimmed.match(/#/g) ?? []).length;
  if (hashCount >= 3 || trimmed.includes("•")) return false;
  // Must contain at least 4 alphanumeric characters (mostly digits/ID code).
  const alnumOnly = trimmed.replace(/[^a-zA-Z0-9]/g, "");
  return alnumOnly.length >= 6 && /\d/.test(alnumOnly);
}

function extractSummaryFields(lines: readonly string[]): {
  values: Partial<Record<FieldKey, string[]>>;
  foundSummaryHeader: boolean;
} {
  const summaryIndex = lines.findIndex((line) => SUMMARY_HEADER_MARKER.test(line));
  const startIndex = summaryIndex >= 0 ? summaryIndex + 1 : 0;
  const values: Partial<Record<FieldKey, string[]>> = {};
  let activeKey: FieldKey | null = null;

  for (let i = startIndex; i < lines.length; i += 1) {
    const rawLine = lines[i];
    if (rawLine === undefined) continue;
    const line = rawLine.trim();
    if (!line) continue;

    if (isFooterBoundary(line)) {
      break;
    }

    const labelMatch = matchFieldLabel(line);
    if (labelMatch) {
      activeKey = labelMatch.key;
      const bucket = values[activeKey] ?? [];
      if (labelMatch.inlineValue) {
        bucket.push(labelMatch.inlineValue);
      }
      values[activeKey] = bucket;
      continue;
    }

    if (activeKey) {
      const bucket = values[activeKey] ?? [];
      // Allow up to 2 value lines for multi-line `Dari`/`Ke` blocks (name + optional bank/ID line).
      const maxLines = activeKey === "from" || activeKey === "to" ? 2 : 1;
      if (bucket.length < maxLines) {
        bucket.push(line);
        values[activeKey] = bucket;
      } else {
        activeKey = null;
      }
    }
  }

  return { values, foundSummaryHeader: summaryIndex >= 0 };
}

function buildExcerpt(bodyText: string, maxLength = 320): string {
  const compact = bodyText.replace(/\s+/g, " ").trim();
  if (compact.length <= maxLength) return compact;
  return `${compact.slice(0, maxLength - 3)}...`;
}

/**
 * Stage 2: Deterministic rule-based parser for Bank Jago notification emails.
 */
export function parseBankJagoEmail(message: RawEmailMessage): ParsedEmailCandidate {
  const rawBody = message.bodyText.trim() || (message.bodyHtml ? stripHtmlToText(message.bodyHtml) : "");
  const lines = rawBody.split(/\r?\n/).map((line) => line.trim());
  const bankCode: BankCode = isBankJagoEmail(message.sender, message.subject, rawBody)
    ? "JAGO"
    : "UNKNOWN";

  const excerpt = buildExcerpt(rawBody || message.subject);

  if (bankCode === "UNKNOWN") {
    return {
      providerMessageId: message.providerMessageId,
      sender: message.sender,
      subject: message.subject,
      bankCode: "UNKNOWN",
      isNonTransaction: false,
      direction: null,
      templateVariant: "UNKNOWN",
      rawSourceAccount: null,
      rawDestinationAccount: null,
      rawCounterparty: null,
      rawCounterpartyDetail: null,
      rawAmount: null,
      rawTipAmount: null,
      rawTransactionDate: null,
      rawTransactionStatus: null,
      rawReferenceId: null,
      rawAcquirerName: null,
      rawMerchantLocation: null,
      rawTerminalId: null,
      rawCustomerPan: null,
      parseWarnings: ["Pengirim atau template bank belum dikenali."],
      rawExcerpt: excerpt,
    };
  }

  const nonTxReason = detectNonTransactionReason(message.subject, rawBody);
  if (nonTxReason) {
    return {
      providerMessageId: message.providerMessageId,
      sender: message.sender,
      subject: message.subject,
      bankCode: "JAGO",
      isNonTransaction: true,
      nonTransactionReason: nonTxReason,
      direction: null,
      templateVariant: "UNKNOWN",
      rawSourceAccount: null,
      rawDestinationAccount: null,
      rawCounterparty: null,
      rawCounterpartyDetail: null,
      rawAmount: null,
      rawTipAmount: null,
      rawTransactionDate: null,
      rawTransactionStatus: null,
      rawReferenceId: null,
      rawAcquirerName: null,
      rawMerchantLocation: null,
      rawTerminalId: null,
      rawCustomerPan: null,
      parseWarnings: [],
      rawExcerpt: excerpt,
    };
  }

  const isInflow = INFLOW_MARKER.test(rawBody);
  const isOutflow = OUTFLOW_MARKER.test(rawBody);
  const parseWarnings: string[] = [];

  let direction: EmailFlowDirection | null = null;
  if (isInflow && !isOutflow) {
    direction = "INFLOW";
  } else if (isOutflow && !isInflow) {
    direction = "OUTFLOW";
  } else {
    parseWarnings.push("Kalimat penanda arah transaksi (INFLOW/OUTFLOW) tidak ditemukan atau ambigu.");
  }

  const { values, foundSummaryHeader } = extractSummaryFields(lines);
  if (!foundSummaryHeader) {
    parseWarnings.push("Header blok 'Ringkasan transaksi' tidak ditemukan.");
  }

  const fromLines = values.from ?? [];
  const toLines = values.to ?? [];
  const rawAmount = values.amount?.[0]?.trim() || null;
  const rawTipAmount = values.tipAmount?.[0]?.trim() || null;
  const rawTransactionDate = values.transactionDate?.[0]?.trim() || null;
  const rawTransactionStatus = values.transactionStatus?.[0]?.trim() || null;
  const explicitReferenceId = values.referenceId?.[0]?.trim() || null;
  const rawAcquirerName = values.acquirerName?.[0]?.trim() || null;
  const rawMerchantLocation = values.merchantLocation?.[0]?.trim() || null;
  const rawTerminalId = values.terminalId?.[0]?.trim() || null;
  const rawCustomerPan = values.customerPan?.[0]?.trim() || null;

  // Map Dari/Ke roles according to direction:
  // - INFLOW: Dari = sender/counterparty, Ke = receiving Jago Pocket.
  // - OUTFLOW: Dari = paying Jago Pocket, Ke = merchant/recipient.
  let rawSourceAccount: string | null;
  let rawDestinationAccount: string | null = null;
  let rawCounterparty: string | null;
  let rawCounterpartyDetail: string | null;

  if (direction === "INFLOW") {
    rawCounterparty = fromLines[0]?.trim() || null;
    rawCounterpartyDetail = fromLines[1]?.trim() || null;
    rawDestinationAccount = toLines[0]?.trim() || null;
    rawSourceAccount = rawDestinationAccount;
  } else {
    rawSourceAccount = fromLines[0]?.trim() || null;
    rawCounterparty = toLines[0]?.trim() || null;
    rawCounterpartyDetail = toLines[1]?.trim() || null;
  }

  // Reference ID priority: explicit field > unmasked numeric/ID token on counterparty detail line.
  let rawReferenceId: string | null = null;
  if (explicitReferenceId) {
    rawReferenceId = explicitReferenceId;
  } else if (isUsableReferenceToken(rawCounterpartyDetail)) {
    rawReferenceId = rawCounterpartyDetail!.trim();
  }

  const isQris =
    Boolean(rawAcquirerName || rawMerchantLocation || rawTerminalId || rawCustomerPan || rawTipAmount) ||
    /qris/i.test(`${message.subject} ${rawBody}`);

  const templateVariant: ParsedEmailCandidate["templateVariant"] =
    direction === "INFLOW"
      ? "JAGO_INFLOW"
      : direction === "OUTFLOW"
        ? isQris
          ? "JAGO_OUTFLOW_QRIS"
          : "JAGO_OUTFLOW_TRANSFER"
        : "UNKNOWN";

  return {
    providerMessageId: message.providerMessageId,
    sender: message.sender,
    subject: message.subject,
    bankCode: "JAGO",
    isNonTransaction: false,
    direction,
    templateVariant,
    rawSourceAccount,
    rawDestinationAccount,
    rawCounterparty,
    rawCounterpartyDetail,
    rawAmount,
    rawTipAmount,
    rawTransactionDate,
    rawTransactionStatus,
    rawReferenceId,
    rawAcquirerName,
    rawMerchantLocation,
    rawTerminalId,
    rawCustomerPan,
    parseWarnings,
    rawExcerpt: excerpt,
  };
}
