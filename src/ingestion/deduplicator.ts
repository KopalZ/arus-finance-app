import type {
  BankCode,
  DeduplicationDecision,
  NormalizedEmailRecord,
  ProcessingLogEntry,
} from "./types";

/**
 * Builds the secondary idempotency composite key matching PostgreSQL partial
 * unique index `uq_processing_logs_ref_dedup`.
 */
export function buildReferenceDeduplicationKey(params: {
  bankCode: BankCode;
  referenceId: string | null;
  transactionDate: string | null;
  amount: number | null;
}): string | null {
  const ref = params.referenceId?.trim().toLowerCase();
  if (!ref || !params.transactionDate || params.amount === null) {
    return null;
  }
  const amountCents = BigInt(Math.round(params.amount * 100));
  return `${params.bankCode.toUpperCase()}|${ref}|${params.transactionDate}|${amountCents.toString()}`;
}

/**
 * Stage 5: Idempotent Deduplicator.
 * Rejects duplicate emails using:
 *   1. Exact `providerMessageId` match (email retry / sync overlap).
 *   2. Composite transaction key `bankCode + referenceId + transactionDate + amount`
 *      for distinct message IDs carrying the same bank transaction.
 */
export class IngestionDeduplicator {
  private readonly seenMessageIds = new Map<string, string>();
  private readonly seenReferenceKeys = new Map<string, string>();

  constructor(existingLogs: readonly ProcessingLogEntry[] = []) {
    for (const log of existingLogs) {
      this.seenMessageIds.set(log.providerMessageId, log.id);
      if (log.classification === "INFLOW" || log.classification === "OUTFLOW") {
        const refKey = buildReferenceDeduplicationKey({
          bankCode: log.bankCode,
          referenceId: log.extractedReference,
          transactionDate: log.extractedDate,
          amount: log.extractedAmount,
        });
        if (refKey) {
          this.seenReferenceKeys.set(refKey, log.id);
        }
      }
    }
  }

  evaluate(record: NormalizedEmailRecord): DeduplicationDecision {
    const existingByMessageId = this.seenMessageIds.get(record.providerMessageId);
    if (existingByMessageId) {
      return {
        isDuplicate: true,
        duplicateReason: "PROVIDER_MESSAGE_ID",
        deduplicationKey: record.providerMessageId,
        matchedLogId: existingByMessageId,
      };
    }

    const refKey = buildReferenceDeduplicationKey({
      bankCode: record.bankCode,
      referenceId: record.referenceId,
      transactionDate: record.transactionDate,
      amount: record.effectiveAmount,
    });

    if (refKey) {
      const existingByRef = this.seenReferenceKeys.get(refKey);
      if (existingByRef) {
        return {
          isDuplicate: true,
          duplicateReason: "REFERENCE_COMPOSITE_KEY",
          deduplicationKey: refKey,
          matchedLogId: existingByRef,
        };
      }
    }

    return {
      isDuplicate: false,
      duplicateReason: null,
      deduplicationKey: refKey ?? record.providerMessageId,
    };
  }

  register(entry: {
    logId: string;
    providerMessageId: string;
    classification: ProcessingLogEntry["classification"];
    bankCode: BankCode;
    referenceId: string | null;
    transactionDate: string | null;
    amount: number | null;
  }): void {
    this.seenMessageIds.set(entry.providerMessageId, entry.logId);

    if (entry.classification === "INFLOW" || entry.classification === "OUTFLOW") {
      const refKey = buildReferenceDeduplicationKey({
        bankCode: entry.bankCode,
        referenceId: entry.referenceId,
        transactionDate: entry.transactionDate,
        amount: entry.amount,
      });
      if (refKey) {
        this.seenReferenceKeys.set(refKey, entry.logId);
      }
    }
  }
}
