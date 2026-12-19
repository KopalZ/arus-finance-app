import type { TransactionValidationContext } from "../domain/accounting/validation";
import type {
  LedgerTransaction,
  LedgerTransactionInput,
  TransactionSourceType,
} from "../domain/accounting/types";
import type { Account } from "../types/account";
import type { Category } from "../types/transaction";
import { IngestionDeduplicator } from "./deduplicator";
import { normalizeParsedEmail } from "./normalizer";
import { parseBankJagoEmail } from "./parsers/bankJagoParser";
import type {
  DeduplicationDecision,
  EmailFetchOptions,
  IEmailProviderAdapter,
  IngestionAccountMapping,
  IngestionNotification,
  PipelineBatchResult,
  PipelineItemResult,
  ProcessingLogEntry,
  QuarantineEntry,
} from "./types";
import { validateNormalizedEmail } from "./validator";

/**
 * Canonical sourceType aligned with Core Ledger V1 (`01_core_schema.sql`
 * `chk_tx_source_type`: MANUAL | GMAIL | CSV | IMPORT).
 */
export const EMAIL_INGESTION_SOURCE_TYPE: TransactionSourceType = "GMAIL";

/**
 * Minimal persistence port structurally satisfied by `ITransactionService`.
 * Allows orchestrating email ingestion without modifying Core Ledger V1 services.
 */
export interface IngestionTransactionSink {
  create(
    input: LedgerTransactionInput,
    context?: TransactionValidationContext
  ): Promise<LedgerTransaction>;
}

export interface RunIngestionPipelineOptions {
  userId: string;
  connectionId?: string | null;
  adapter: IEmailProviderAdapter;
  fetchOptions?: EmailFetchOptions;
  mappings: readonly IngestionAccountMapping[];
  accounts: Account[];
  categories: Category[];
  transactionService: IngestionTransactionSink;
  existingLogs?: readonly ProcessingLogEntry[];
  /** Optional clock injector for deterministic unit tests and benchmark logs. */
  now?: () => string;
}

function makeId(prefix: string, index: number): string {
  return `${prefix}-${index}-${Math.random().toString(36).slice(2, 7)}`;
}

function formatIdrPlain(amount: number): string {
  return `Rp${Math.round(amount).toLocaleString("id-ID")}`;
}

/**
 * 5-stage deterministic email ingestion orchestrator:
 *   1. Retrieve (IEmailProviderAdapter)
 *   2. Rule-Based Parse (parseBankJagoEmail)
 *   3. Normalize (normalizeParsedEmail)
 *   4. Validate & Quarantine Routing (validateNormalizedEmail)
 *   5. Idempotent Deduplicate & Persist (IngestionDeduplicator -> ITransactionService)
 */
export async function runIngestionPipeline(
  options: RunIngestionPipelineOptions
): Promise<PipelineBatchResult> {
  const now = options.now ?? (() => new Date().toISOString());
  const rawMessages = await options.adapter.listMessages(options.fetchOptions);
  const deduplicator = new IngestionDeduplicator(options.existingLogs);

  const items: PipelineItemResult[] = [];
  const logs: ProcessingLogEntry[] = [];
  const quarantineEntries: QuarantineEntry[] = [];
  const notifications: IngestionNotification[] = [];

  let acceptedInflow = 0;
  let acceptedOutflow = 0;
  let nonTransactions = 0;
  let quarantined = 0;
  let duplicates = 0;

  for (let idx = 0; idx < rawMessages.length; idx += 1) {
    const raw = rawMessages[idx];
    if (!raw) continue;
    const processedAt = now();

    // Stage 2: Rule-based extraction
    const parsed = parseBankJagoEmail(raw);
    // Stage 3: Normalization
    const normalized = normalizeParsedEmail(parsed);
    // Stage 4: Validation
    const validation = validateNormalizedEmail(normalized, options.mappings);

    const logId = makeId("plog", idx + 1);

    // Check duplicate message IDs first so retries never re-quarantine or re-process.
    const preDedup: DeduplicationDecision = deduplicator.evaluate(normalized);
    if (preDedup.isDuplicate) {
      const logEntry: ProcessingLogEntry = {
        id: logId,
        userId: options.userId,
        connectionId: options.connectionId ?? null,
        providerMessageId: raw.providerMessageId,
        sender: raw.sender,
        subject: raw.subject,
        bankCode: normalized.bankCode,
        classification: "DUPLICATE",
        extractedReference: normalized.referenceId,
        extractedAmount: normalized.effectiveAmount,
        extractedDate: normalized.transactionDate,
        sourceType: EMAIL_INGESTION_SOURCE_TYPE,
        ledgerTransactionId: null,
        duplicateReason: preDedup.duplicateReason,
        quarantineReason: null,
        processedAt,
      };
      logs.push(logEntry);
      duplicates += 1;
      items.push({
        providerMessageId: raw.providerMessageId,
        classification: "DUPLICATE",
        parsed,
        normalized,
        validation,
        deduplication: preDedup,
        logEntry,
        quarantineEntry: null,
        persistedTransactionId: null,
        notification: null,
      });
      continue;
    }

    // Non-transaction filtering
    if (validation.verdict === "NON_TRANSACTION") {
      const logEntry: ProcessingLogEntry = {
        id: logId,
        userId: options.userId,
        connectionId: options.connectionId ?? null,
        providerMessageId: raw.providerMessageId,
        sender: raw.sender,
        subject: raw.subject,
        bankCode: normalized.bankCode,
        classification: "NON_TRANSACTION",
        extractedReference: null,
        extractedAmount: null,
        extractedDate: null,
        sourceType: EMAIL_INGESTION_SOURCE_TYPE,
        ledgerTransactionId: null,
        duplicateReason: null,
        quarantineReason: null,
        processedAt,
      };
      deduplicator.register({
        logId,
        providerMessageId: raw.providerMessageId,
        classification: "NON_TRANSACTION",
        bankCode: normalized.bankCode,
        referenceId: null,
        transactionDate: null,
        amount: null,
      });
      logs.push(logEntry);
      nonTransactions += 1;
      items.push({
        providerMessageId: raw.providerMessageId,
        classification: "NON_TRANSACTION",
        parsed,
        normalized,
        validation,
        deduplication: preDedup,
        logEntry,
        quarantineEntry: null,
        persistedTransactionId: null,
        notification: null,
      });
      continue;
    }

    // Quarantine routing for ambiguous/incomplete/failed records
    if (validation.verdict === "NEEDS_REVIEW") {
      const quarantineReason = validation.quarantineReason ?? "AMBIGUOUS_LAYOUT";
      const logEntry: ProcessingLogEntry = {
        id: logId,
        userId: options.userId,
        connectionId: options.connectionId ?? null,
        providerMessageId: raw.providerMessageId,
        sender: raw.sender,
        subject: raw.subject,
        bankCode: normalized.bankCode,
        classification: "NEEDS_REVIEW",
        extractedReference: normalized.referenceId,
        extractedAmount: normalized.effectiveAmount,
        extractedDate: normalized.transactionDate,
        sourceType: EMAIL_INGESTION_SOURCE_TYPE,
        ledgerTransactionId: null,
        duplicateReason: null,
        quarantineReason,
        processedAt,
      };
      const quarantineEntry: QuarantineEntry = {
        id: makeId("quar", idx + 1),
        userId: options.userId,
        processingLogId: logId,
        providerMessageId: raw.providerMessageId,
        rawExcerpt: normalized.rawExcerpt,
        parsedPayload: normalized,
        quarantineReason,
        detailMessage: validation.detailMessage,
        reviewStatus: "PENDING",
        reviewedAt: null,
        createdAt: processedAt,
      };
      deduplicator.register({
        logId,
        providerMessageId: raw.providerMessageId,
        classification: "NEEDS_REVIEW",
        bankCode: normalized.bankCode,
        referenceId: normalized.referenceId,
        transactionDate: normalized.transactionDate,
        amount: normalized.effectiveAmount,
      });
      logs.push(logEntry);
      quarantineEntries.push(quarantineEntry);
      quarantined += 1;
      items.push({
        providerMessageId: raw.providerMessageId,
        classification: "NEEDS_REVIEW",
        parsed,
        normalized,
        validation,
        deduplication: preDedup,
        logEntry,
        quarantineEntry,
        persistedTransactionId: null,
        notification: null,
      });
      continue;
    }

    // Stage 5: Persist valid INFLOW / OUTFLOW transaction
    const mapping = validation.matchedMapping!;
    const categoryId = validation.resolvedCategoryId!;
    const txInput: LedgerTransactionInput = {
      transactionType: normalized.transactionType!,
      amount: normalized.effectiveAmount!,
      transactionDate: normalized.transactionDate!,
      description: normalized.description!,
      accountId: mapping.targetAccountId,
      destinationAccountId: null,
      categoryId,
      paymentMethod: normalized.paymentMethod,
      notes: normalized.metadataNotes,
    };

    try {
      const persisted = await options.transactionService.create(txInput, {
        userId: options.userId,
        accounts: options.accounts,
        categories: options.categories,
      });

      const logEntry: ProcessingLogEntry = {
        id: logId,
        userId: options.userId,
        connectionId: options.connectionId ?? null,
        providerMessageId: raw.providerMessageId,
        sender: raw.sender,
        subject: raw.subject,
        bankCode: normalized.bankCode,
        classification: validation.verdict,
        extractedReference: normalized.referenceId,
        extractedAmount: normalized.effectiveAmount,
        extractedDate: normalized.transactionDate,
        sourceType: EMAIL_INGESTION_SOURCE_TYPE,
        ledgerTransactionId: persisted.id,
        duplicateReason: null,
        quarantineReason: null,
        processedAt,
      };
      const notification: IngestionNotification = {
        id: makeId("notif", idx + 1),
        userId: options.userId,
        transactionId: persisted.id,
        title:
          validation.verdict === "INFLOW"
            ? "Pemasukan baru tercatat otomatis"
            : "Pengeluaran baru tercatat otomatis",
        body: `${normalized.description} — ${formatIdrPlain(normalized.effectiveAmount!)} (${normalized.transactionDate})`,
        isRead: false,
        createdAt: processedAt,
      };

      deduplicator.register({
        logId,
        providerMessageId: raw.providerMessageId,
        classification: validation.verdict,
        bankCode: normalized.bankCode,
        referenceId: normalized.referenceId,
        transactionDate: normalized.transactionDate,
        amount: normalized.effectiveAmount,
      });

      logs.push(logEntry);
      notifications.push(notification);
      if (validation.verdict === "INFLOW") {
        acceptedInflow += 1;
      } else {
        acceptedOutflow += 1;
      }

      items.push({
        providerMessageId: raw.providerMessageId,
        classification: validation.verdict,
        parsed,
        normalized,
        validation,
        deduplication: preDedup,
        logEntry,
        quarantineEntry: null,
        persistedTransactionId: persisted.id,
        notification,
      });
    } catch (error) {
      const message =
        error instanceof Error ? error.message : "Gagal menyimpan transaksi ke ledger.";
      const logEntry: ProcessingLogEntry = {
        id: logId,
        userId: options.userId,
        connectionId: options.connectionId ?? null,
        providerMessageId: raw.providerMessageId,
        sender: raw.sender,
        subject: raw.subject,
        bankCode: normalized.bankCode,
        classification: "NEEDS_REVIEW",
        extractedReference: normalized.referenceId,
        extractedAmount: normalized.effectiveAmount,
        extractedDate: normalized.transactionDate,
        sourceType: EMAIL_INGESTION_SOURCE_TYPE,
        ledgerTransactionId: null,
        duplicateReason: null,
        quarantineReason: "PERSISTENCE_FAILED",
        processedAt,
      };
      const quarantineEntry: QuarantineEntry = {
        id: makeId("quar", idx + 1),
        userId: options.userId,
        processingLogId: logId,
        providerMessageId: raw.providerMessageId,
        rawExcerpt: normalized.rawExcerpt,
        parsedPayload: normalized,
        quarantineReason: "PERSISTENCE_FAILED",
        detailMessage: message,
        reviewStatus: "PENDING",
        reviewedAt: null,
        createdAt: processedAt,
      };
      logs.push(logEntry);
      quarantineEntries.push(quarantineEntry);
      quarantined += 1;
      items.push({
        providerMessageId: raw.providerMessageId,
        classification: "NEEDS_REVIEW",
        parsed,
        normalized,
        validation: {
          ...validation,
          verdict: "NEEDS_REVIEW",
          quarantineReason: "PERSISTENCE_FAILED",
          detailMessage: message,
        },
        deduplication: preDedup,
        logEntry,
        quarantineEntry,
        persistedTransactionId: null,
        notification: null,
      });
    }
  }

  return {
    totalMessages: rawMessages.length,
    acceptedInflow,
    acceptedOutflow,
    nonTransactions,
    quarantined,
    duplicates,
    items,
    logs,
    quarantineEntries,
    notifications,
  };
}
