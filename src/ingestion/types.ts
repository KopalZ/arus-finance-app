import type { TransactionSourceType } from "../domain/accounting/types";

export type BankCode = "JAGO" | "UNKNOWN";

export type EmailFlowDirection = "INFLOW" | "OUTFLOW";

export type ValidationVerdict =
  | "INFLOW"
  | "OUTFLOW"
  | "NON_TRANSACTION"
  | "NEEDS_REVIEW";

export type ProcessingClassification = ValidationVerdict | "DUPLICATE";

export type QuarantineReasonCode =
  | "UNKNOWN_TEMPLATE"
  | "MISSING_AMOUNT"
  | "INVALID_AMOUNT"
  | "MISSING_DATE"
  | "INVALID_DATE"
  | "MISSING_COUNTERPARTY"
  | "NON_SUCCESS_STATUS"
  | "UNMAPPED_ACCOUNT"
  | "MISSING_CATEGORY"
  | "AMBIGUOUS_LAYOUT"
  | "PERSISTENCE_FAILED";

export type QuarantineReviewStatus = "PENDING" | "APPROVED" | "REJECTED";

export interface RawEmailMessage {
  providerMessageId: string;
  sender: string;
  subject: string;
  receivedAt: string;
  bodyText: string;
  bodyHtml?: string;
}

export interface EmailFetchOptions {
  /** Optional Gmail search query (e.g. "from:@jago.com"). */
  query?: string;
  /** Maximum number of messages to retrieve per batch. */
  maxResults?: number;
}

export interface IEmailProviderAdapter {
  readonly providerName: string;
  listMessages(options?: EmailFetchOptions): Promise<RawEmailMessage[]>;
}

/**
 * Output of Stage 2 (Rule-Based Extraction).
 * All extracted values remain raw strings until Stage 3 normalization.
 */
export interface ParsedEmailCandidate {
  providerMessageId: string;
  sender: string;
  subject: string;
  bankCode: BankCode;
  isNonTransaction: boolean;
  nonTransactionReason?: string;
  direction: EmailFlowDirection | null;
  templateVariant?: "JAGO_INFLOW" | "JAGO_OUTFLOW_QRIS" | "JAGO_OUTFLOW_TRANSFER" | "UNKNOWN";
  rawSourceAccount: string | null;
  rawDestinationAccount: string | null;
  rawCounterparty: string | null;
  rawCounterpartyDetail: string | null;
  rawAmount: string | null;
  rawTipAmount: string | null;
  rawTransactionDate: string | null;
  rawTransactionStatus: string | null;
  rawReferenceId: string | null;
  rawAcquirerName: string | null;
  rawMerchantLocation: string | null;
  rawTerminalId: string | null;
  rawCustomerPan: string | null;
  parseWarnings: string[];
  rawExcerpt: string;
}

/**
 * Output of Stage 3 (Normalization).
 */
export interface NormalizedEmailRecord {
  providerMessageId: string;
  bankCode: BankCode;
  isNonTransaction: boolean;
  nonTransactionReason?: string;
  direction: EmailFlowDirection | null;
  transactionType: "INCOME" | "EXPENSE" | null;
  /** Positive base transaction amount in IDR (validated to max 2 decimals). */
  amount: number | null;
  /** Positive QRIS tip amount if present, otherwise 0. */
  tipAmount: number;
  /** Total outflow including tip when direction is OUTFLOW and tipAmount > 0. */
  effectiveAmount: number | null;
  /** Pure calendar date in YYYY-MM-DD (no timezone shift). */
  transactionDate: string | null;
  /** Preserved original time text (e.g. "07:41 WIB") for audit/notes. */
  transactionTimeText: string | null;
  /** Cleaned counterparty/merchant description. */
  description: string | null;
  /** Source account hint used to resolve IngestionAccountMapping. */
  sourceAccountHint: string | null;
  /** Transaction/merchant/account identifier used for secondary deduplication. */
  referenceId: string | null;
  /** Normalized status string (e.g. "BERHASIL", "GAGAL", "PENDING") or null. */
  normalizedStatus: string | null;
  paymentMethod: string | null;
  metadataNotes: string | null;
  rawAmount: string | null;
  rawTransactionDate: string | null;
  rawExcerpt: string;
  normalizationIssues: string[];
}

export interface IngestionAccountMapping {
  id: string;
  userId: string;
  bankCode: BankCode;
  /** Case-insensitive substring or exact match hint against parsed account label/number. */
  sourceHint: string;
  targetAccountId: string;
  defaultIncomeCategoryId: string | null;
  defaultExpenseCategoryId: string | null;
  isActive: boolean;
}

export interface ValidationOutcome {
  verdict: ValidationVerdict;
  quarantineReason: QuarantineReasonCode | null;
  detailMessage: string;
  matchedMapping: IngestionAccountMapping | null;
  resolvedCategoryId: string | null;
}

export interface DeduplicationDecision {
  isDuplicate: boolean;
  duplicateReason: "PROVIDER_MESSAGE_ID" | "REFERENCE_COMPOSITE_KEY" | null;
  deduplicationKey: string | null;
  matchedLogId?: string;
}

export interface QuarantineEntry {
  id: string;
  userId: string;
  processingLogId: string;
  providerMessageId: string;
  rawExcerpt: string;
  parsedPayload: NormalizedEmailRecord;
  quarantineReason: QuarantineReasonCode;
  detailMessage: string;
  reviewStatus: QuarantineReviewStatus;
  reviewedAt: string | null;
  createdAt: string;
}

export interface ProcessingLogEntry {
  id: string;
  userId: string;
  connectionId: string | null;
  providerMessageId: string;
  sender: string;
  subject: string;
  bankCode: BankCode;
  classification: ProcessingClassification;
  extractedReference: string | null;
  extractedAmount: number | null;
  extractedDate: string | null;
  /**
   * Lineage source type aligned with Core Ledger V1 (`chk_tx_source_type`:
   * MANUAL | GMAIL | CSV | IMPORT).
   */
  sourceType: TransactionSourceType;
  ledgerTransactionId: string | null;
  duplicateReason: DeduplicationDecision["duplicateReason"];
  quarantineReason: QuarantineReasonCode | null;
  processedAt: string;
}

export interface IngestionNotification {
  id: string;
  userId: string;
  transactionId: string | null;
  title: string;
  body: string;
  isRead: boolean;
  createdAt: string;
}

export interface PipelineItemResult {
  providerMessageId: string;
  classification: ProcessingClassification;
  parsed: ParsedEmailCandidate;
  normalized: NormalizedEmailRecord;
  validation: ValidationOutcome;
  deduplication: DeduplicationDecision | null;
  logEntry: ProcessingLogEntry;
  quarantineEntry: QuarantineEntry | null;
  persistedTransactionId: string | null;
  notification: IngestionNotification | null;
}

export interface PipelineBatchResult {
  totalMessages: number;
  acceptedInflow: number;
  acceptedOutflow: number;
  nonTransactions: number;
  quarantined: number;
  duplicates: number;
  items: PipelineItemResult[];
  logs: ProcessingLogEntry[];
  quarantineEntries: QuarantineEntry[];
  notifications: IngestionNotification[];
}
