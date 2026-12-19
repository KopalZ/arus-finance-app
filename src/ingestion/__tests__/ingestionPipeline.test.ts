import { describe, expect, it, vi } from "vitest";
import { computeAccountBalance } from "../../domain/accounting/calculations";
import { isValidISODate } from "../../domain/accounting/date";
import { MockTransactionService } from "../../services/transactionService";
import type { Account } from "../../types/account";
import type { Category } from "../../types/transaction";
import {
  EMAIL_INGESTION_SOURCE_TYPE,
  FixtureEmailAdapter,
  GmailReadOnlyAdapter,
  IngestionDeduplicator,
  normalizeEmailDate,
  normalizeParsedEmail,
  normalizeRupiahAmount,
  parseBankJagoEmail,
  runIngestionPipeline,
  stripHtmlToText,
  validateNormalizedEmail,
} from "../index";
import type { IngestionAccountMapping, QuarantineReasonCode } from "../types";
import { BANK_JAGO_CORPUS } from "./fixtures/bankJagoCorpus";

const TEST_USER_ID = "user-jago-bench-001";

const TEST_ACCOUNT: Account = {
  id: "acc-jago-001",
  userId: TEST_USER_ID,
  name: "Bank Jago Utama",
  accountType: "BANK",
  institutionName: "PT Bank Jago Tbk",
  currency: "IDR",
  openingBalance: 1_000_000,
  openingBalanceDate: "2026-12-01",
  isActive: true,
  notes: "Rekening uji ingesti Bank Jago",
  createdAt: "2026-12-01T00:00:00Z",
  updatedAt: "2026-12-01T00:00:00Z",
};

const TEST_CATEGORIES: Category[] = [
  {
    id: "cat-inc-001",
    userId: TEST_USER_ID,
    name: "Pemasukan Otomatis",
    categoryType: "INCOME",
    isDefault: true,
    isActive: true,
    createdAt: "2026-12-01T00:00:00Z",
    updatedAt: "2026-12-01T00:00:00Z",
  },
  {
    id: "cat-exp-001",
    userId: TEST_USER_ID,
    name: "Pengeluaran Otomatis",
    categoryType: "EXPENSE",
    isDefault: true,
    isActive: true,
    createdAt: "2026-12-01T00:00:00Z",
    updatedAt: "2026-12-01T00:00:00Z",
  },
];

const TEST_MAPPINGS: IngestionAccountMapping[] = [
  {
    id: "map-jago-in",
    userId: TEST_USER_ID,
    bankCode: "JAGO",
    sourceHint: "MA • #####",
    targetAccountId: TEST_ACCOUNT.id,
    defaultIncomeCategoryId: "cat-inc-001",
    defaultExpenseCategoryId: "cat-exp-001",
    isActive: true,
  },
  {
    id: "map-jago-out",
    userId: TEST_USER_ID,
    bankCode: "JAGO",
    sourceHint: "1111111",
    targetAccountId: TEST_ACCOUNT.id,
    defaultIncomeCategoryId: "cat-inc-001",
    defaultExpenseCategoryId: "cat-exp-001",
    isActive: true,
  },
];

interface FieldCounts {
  tp: number;
  fp: number;
  fn: number;
}

function scoreField(
  counts: FieldCounts,
  expected: string | number | null,
  actual: string | number | null
): void {
  if (expected !== null && actual !== null) {
    if (expected === actual) {
      counts.tp += 1;
    } else {
      counts.fp += 1;
      counts.fn += 1;
    }
  } else if (expected === null && actual !== null) {
    counts.fp += 1;
  } else if (expected !== null && actual === null) {
    counts.fn += 1;
  }
}

function computePrf(counts: FieldCounts): {
  precision: number;
  recall: number;
  f1: number;
} {
  const precision =
    counts.tp + counts.fp === 0 ? 100 : (counts.tp / (counts.tp + counts.fp)) * 100;
  const recall =
    counts.tp + counts.fn === 0 ? 100 : (counts.tp / (counts.tp + counts.fn)) * 100;
  const f1 =
    precision + recall === 0 ? 0 : (2 * precision * recall) / (precision + recall);
  return {
    precision: Number(precision.toFixed(2)),
    recall: Number(recall.toFixed(2)),
    f1: Number(f1.toFixed(2)),
  };
}

function encodeBase64Url(text: string): string {
  const bytes = new TextEncoder().encode(text);
  let binary = "";
  for (const byte of bytes) {
    binary += String.fromCharCode(byte);
  }
  return btoa(binary)
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/g, "");
}

describe("Stage 1: Email Provider Adapters", () => {
  it("GmailReadOnlyAdapter retrieves MIME text/plain and strips HTML fallback", async () => {
    const plainBody =
      "Kantong Jago-mu telah menerima sejumlah uang dan berikut rinciannya:\nRingkasan transaksi\nDari:\nPT CONTOH\nKe:\nMA • #####\nJumlah:\nRp105.359\nTanggal transaksi:\n17 December 2026 07:41 WIB";
    const htmlBody =
      "<p>Terima kasih sudah bertransaksi dengan Jago! Kamu baru saja mengirimkan uang, berikut rinciannya:</p><p>Ringkasan transaksi</p><p>Dari:<br/>1111111</p><p>Ke:<br/>KOPI A</p><p>Jumlah:<br/>Rp 12.500</p><p>Tanggal Transaksi:<br/>17 December 2026, 12:19 WIB</p><p>Status Transaksi:<br/>Berhasil</p>";

    const mockFetch = vi.fn(async (input: string | URL | Request) => {
      const url = input.toString();
      if (url.includes("/messages?")) {
        return new Response(
          JSON.stringify({ messages: [{ id: "gm-1" }, { id: "gm-2" }] }),
          { status: 200 }
        );
      }
      if (url.includes("/messages/gm-1")) {
        return new Response(
          JSON.stringify({
            id: "gm-1",
            internalDate: String(Date.parse("2026-12-17T00:41:00Z")),
            payload: {
              headers: [
                { name: "From", value: "Bank Jago <no-reply@jago.com>" },
                { name: "Subject", value: "Uang masuk ke Kantong Jago-mu" },
              ],
              parts: [
                { mimeType: "text/plain", body: { data: encodeBase64Url(plainBody) } },
              ],
            },
          }),
          { status: 200 }
        );
      }
      return new Response(
        JSON.stringify({
          id: "gm-2",
          internalDate: String(Date.parse("2026-12-17T05:19:00Z")),
          payload: {
            headers: [
              { name: "From", value: "Bank Jago <no-reply@jago.com>" },
              { name: "Subject", value: "Transaksi QRIS Berhasil" },
            ],
            parts: [{ mimeType: "text/html", body: { data: encodeBase64Url(htmlBody) } }],
          },
        }),
        { status: 200 }
      );
    }) as unknown as typeof fetch;

    const adapter = new GmailReadOnlyAdapter({
      accessToken: "fake-readonly-token",
      fetchImpl: mockFetch,
    });
    const messages = await adapter.listMessages({ maxResults: 10 });
    expect(messages).toHaveLength(2);
    expect(messages[0]?.bodyText).toContain("Rp105.359");
    expect(messages[1]?.bodyText).toContain("Rp 12.500");
    expect(stripHtmlToText("<div>A &amp; B<br/>C</div>")).toBe("A & B\nC");
  });

  it("FixtureEmailAdapter filters deterministically by query and maxResults", async () => {
    const adapter = new FixtureEmailAdapter(BANK_JAGO_CORPUS.map((entry) => entry.message));
    const subset = await adapter.listMessages({ query: "klikbca", maxResults: 5 });
    expect(subset).toHaveLength(1);
    expect(subset[0]?.providerMessageId).toBe("other-q-05-unknown-bank");
  });
});

describe("Stage 2 & 3: Bank Jago Parser & Normalizer", () => {
  it("parses both exact real Bank Jago INFLOW and QRIS OUTFLOW templates", () => {
    const inflow = parseBankJagoEmail(BANK_JAGO_CORPUS[0]!.message);
    expect(inflow.bankCode).toBe("JAGO");
    expect(inflow.direction).toBe("INFLOW");
    expect(inflow.rawAmount).toBe("Rp105.359");
    expect(inflow.rawTransactionDate).toBe("17 December 2026 07:41 WIB");
    expect(inflow.rawTransactionStatus).toBeNull();
    expect(inflow.rawReferenceId).toBeNull();

    const inflowNorm = normalizeParsedEmail(inflow);
    expect(inflowNorm.effectiveAmount).toBe(105359);
    expect(inflowNorm.transactionDate).toBe("2026-12-17");
    expect(inflowNorm.transactionType).toBe("INCOME");

    const qrisEntry = BANK_JAGO_CORPUS.find((e) => e.message.providerMessageId === "jago-out-01")!;
    const outflow = parseBankJagoEmail(qrisEntry.message);
    expect(outflow.direction).toBe("OUTFLOW");
    expect(outflow.rawAmount).toBe("Rp 12.500");
    expect(outflow.rawTransactionDate).toBe("17 December 2026, 12:19 WIB");
    expect(outflow.rawTransactionStatus).toBe("Berhasil");
    expect(outflow.rawAcquirerName).toBe("PT Bank Mandiri (Persero) Tbk");
    expect(outflow.rawMerchantLocation).toBe("Bandung");
    expect(outflow.rawTerminalId).toBe("A01");
    expect(outflow.rawTipAmount).toBe("Rp 0");
    expect(outflow.rawReferenceId).toBe("9360000200430291026");

    const outflowNorm = normalizeParsedEmail(outflow);
    expect(outflowNorm.effectiveAmount).toBe(12500);
    expect(outflowNorm.transactionDate).toBe("2026-12-17");
    expect(outflowNorm.description).toBe("GEGERKALONG AYAM D OKEH (Bandung)");
  });

  it("normalizes Indonesian/English Rupiah and calendar dates without timezone drift", () => {
    expect(normalizeRupiahAmount("Rp105.359")).toEqual({ ok: true, value: 105359 });
    expect(normalizeRupiahAmount("Rp 12.500")).toEqual({ ok: true, value: 12500 });
    expect(normalizeRupiahAmount("Rp 1.250.000,50")).toEqual({ ok: true, value: 1250000.5 });
    expect(normalizeRupiahAmount("Rp 0")).toMatchObject({ ok: false });
    expect(normalizeRupiahAmount("Rp 0", { allowZero: true })).toEqual({ ok: true, value: 0 });

    expect(normalizeEmailDate("17 December 2026 07:41 WIB")).toEqual({
      transactionDate: "2026-12-17",
      transactionTimeText: "07:41 WIB",
      error: null,
    });
    expect(normalizeEmailDate("17 December 2026, 12:19 WIB")).toEqual({
      transactionDate: "2026-12-17",
      transactionTimeText: "12:19 WIB",
      error: null,
    });
    expect(normalizeEmailDate("05 Januari 2026, 09:15 WIB")).toEqual({
      transactionDate: "2026-01-05",
      transactionTimeText: "09:15 WIB",
      error: null,
    });
    expect(normalizeEmailDate("31 Februari 2026, 12:00 WIB").transactionDate).toBeNull();
  });
});

describe("Stage 4 & 5: Validation, Quarantine Routing, and Deduplication", () => {
  it("quarantines unmapped accounts cleanly and allows distinct same-merchant purchases", () => {
    const qrisEntry = BANK_JAGO_CORPUS.find((e) => e.message.providerMessageId === "jago-out-01")!;
    const norm = normalizeParsedEmail(parseBankJagoEmail(qrisEntry.message));
    const unmapped = validateNormalizedEmail(norm, []);
    expect(unmapped.verdict).toBe("NEEDS_REVIEW");
    expect(unmapped.quarantineReason).toBe("UNMAPPED_ACCOUNT");

    const dedup = new IngestionDeduplicator();
    dedup.register({
      logId: "log-1",
      providerMessageId: "msg-a",
      classification: "OUTFLOW",
      bankCode: "JAGO",
      referenceId: "9360000200430291026",
      transactionDate: "2026-12-17",
      amount: 12500,
    });

    // Same merchant ID on a different amount must NOT be flagged as duplicate.
    const differentPurchase = { ...norm, providerMessageId: "msg-b", effectiveAmount: 18000 };
    expect(dedup.evaluate(differentPurchase).isDuplicate).toBe(false);

    // Same message ID MUST be flagged as duplicate.
    expect(dedup.evaluate({ ...norm, providerMessageId: "msg-a" })).toMatchObject({
      isDuplicate: true,
      duplicateReason: "PROVIDER_MESSAGE_ID",
    });

    // Different message ID with identical bankCode + ref + date + amount MUST be flagged.
    expect(dedup.evaluate({ ...norm, providerMessageId: "msg-c" })).toMatchObject({
      isDuplicate: true,
      duplicateReason: "REFERENCE_COMPOSITE_KEY",
    });
  });
});

describe("End-to-End 42-Email Bank Jago Corpus Benchmark", () => {
  it("runs the full 5-stage pipeline, verifies Rp 0 aggregation error, and logs benchmark metrics", async () => {
    const txService = new MockTransactionService([]);
    const adapter = new FixtureEmailAdapter(BANK_JAGO_CORPUS.map((entry) => entry.message));

    const result = await runIngestionPipeline({
      userId: TEST_USER_ID,
      connectionId: "conn-jago-001",
      adapter,
      mappings: TEST_MAPPINGS,
      accounts: [TEST_ACCOUNT],
      categories: TEST_CATEGORIES,
      transactionService: txService,
      now: () => "2026-12-19T12:00:00.000Z",
    });

    expect(result.totalMessages).toBe(BANK_JAGO_CORPUS.length);
    expect(result.logs.every((log) => log.sourceType === EMAIL_INGESTION_SOURCE_TYPE)).toBe(true);

    // Calculate field-level Precision / Recall / F1 on the 24 real transaction emails (INFLOW + OUTFLOW).
    const fieldCounts: Record<
      "amount" | "date" | "type" | "counterparty" | "referenceId",
      FieldCounts
    > = {
      amount: { tp: 0, fp: 0, fn: 0 },
      date: { tp: 0, fp: 0, fn: 0 },
      type: { tp: 0, fp: 0, fn: 0 },
      counterparty: { tp: 0, fp: 0, fn: 0 },
      referenceId: { tp: 0, fp: 0, fn: 0 },
    };

    const quarantineBreakdown: Partial<Record<QuarantineReasonCode, number>> = {};
    let nonTxExpected = 0;
    let nonTxCorrect = 0;
    let dupExpected = 0;
    let dupRejected = 0;
    let formatEligible = 0;
    let formatConsistent = 0;

    let expectedPersistedNetCents = 0n;

    for (let i = 0; i < BANK_JAGO_CORPUS.length; i += 1) {
      const truth = BANK_JAGO_CORPUS[i];
      const item = result.items[i];
      if (!truth || !item) continue;

      if (item.quarantineEntry) {
        const code = item.quarantineEntry.quarantineReason;
        quarantineBreakdown[code] = (quarantineBreakdown[code] ?? 0) + 1;
      }

      if (truth.expectedClassification === "NON_TRANSACTION") {
        nonTxExpected += 1;
        if (item.classification === "NON_TRANSACTION") nonTxCorrect += 1;
      } else if (truth.expectedClassification === "DUPLICATE") {
        dupExpected += 1;
        if (item.classification === "DUPLICATE") dupRejected += 1;
      } else if (
        truth.expectedClassification === "INFLOW" ||
        truth.expectedClassification === "OUTFLOW"
      ) {
        scoreField(fieldCounts.amount, truth.groundTruth.amount, item.normalized.effectiveAmount);
        scoreField(
          fieldCounts.date,
          truth.groundTruth.transactionDate,
          item.normalized.transactionDate
        );
        scoreField(
          fieldCounts.type,
          truth.groundTruth.transactionType,
          item.normalized.transactionType
        );
        scoreField(
          fieldCounts.counterparty,
          truth.groundTruth.counterparty,
          item.normalized.description
        );
        scoreField(
          fieldCounts.referenceId,
          truth.groundTruth.referenceId,
          item.normalized.referenceId
        );

        if (item.classification === "INFLOW" || item.classification === "OUTFLOW") {
          formatEligible += 1;
          const validAmt =
            item.normalized.effectiveAmount !== null &&
            Number.isFinite(item.normalized.effectiveAmount) &&
            item.normalized.effectiveAmount > 0 &&
            Math.round(item.normalized.effectiveAmount * 100) / 100 ===
              item.normalized.effectiveAmount;
          const validDate =
            item.normalized.transactionDate !== null &&
            isValidISODate(item.normalized.transactionDate);
          if (validAmt && validDate) formatConsistent += 1;

          const cents = BigInt(Math.round(item.normalized.effectiveAmount! * 100));
          expectedPersistedNetCents +=
            item.classification === "INFLOW" ? cents : -cents;
        }
      }
    }

    // Verify post-ingestion ledger balance using the canonical accounting engine.
    const persistedTxs = await txService.list();
    const balanceView = computeAccountBalance(TEST_ACCOUNT, persistedTxs);
    const expectedBalance =
      TEST_ACCOUNT.openingBalance! + Number(expectedPersistedNetCents) / 100;
    const aggregationErrorIdr = Math.abs((balanceView.balance ?? 0) - expectedBalance);

    expect(balanceView.status).toBe("KNOWN");
    expect(aggregationErrorIdr).toBe(0);
    expect(nonTxCorrect).toBe(nonTxExpected);
    expect(dupRejected).toBe(dupExpected);
    expect(persistedTxs.length).toBe(result.acceptedInflow + result.acceptedOutflow);

    const metrics = {
      corpusTotal: BANK_JAGO_CORPUS.length,
      acceptedInflow: result.acceptedInflow,
      acceptedOutflow: result.acceptedOutflow,
      nonTransactions: result.nonTransactions,
      quarantined: result.quarantined,
      duplicates: result.duplicates,
      fieldMetrics: {
        "Transaction Amount": computePrf(fieldCounts.amount),
        "Transaction Date": computePrf(fieldCounts.date),
        "Transaction Type": computePrf(fieldCounts.type),
        "Counterparty / Description": computePrf(fieldCounts.counterparty),
        "Reference Identifier": computePrf(fieldCounts.referenceId),
      },
      fieldCounts,
      normalizationFormattingConsistencyPct: Number(
        ((formatConsistent / Math.max(formatEligible, 1)) * 100).toFixed(2)
      ),
      nonTransactionFilterAccuracyPct: Number(
        ((nonTxCorrect / Math.max(nonTxExpected, 1)) * 100).toFixed(2)
      ),
      quarantineRatePct: Number(
        ((result.quarantined / result.totalMessages) * 100).toFixed(2)
      ),
      quarantineBreakdown,
      duplicateRejectionRatePct: Number(
        ((dupRejected / Math.max(dupExpected, 1)) * 100).toFixed(2)
      ),
      expectedFinalBalanceIdr: expectedBalance,
      computedFinalBalanceIdr: balanceView.balance,
      postIngestionLedgerAggregationErrorIdr: aggregationErrorIdr,
      hardCaseOutcomes: BANK_JAGO_CORPUS.map((truth, idx) => {
        const item = result.items[idx];
        return truth.note?.includes("hard case") && item
          ? {
              id: truth.message.providerMessageId,
              expected: truth.expectedClassification,
              actual: item.classification,
              quarantineReason: item.quarantineEntry?.quarantineReason ?? null,
              extractedCounterparty: item.normalized.description,
              extractedRef: item.normalized.referenceId,
            }
          : null;
      }).filter(Boolean),
    };

    console.log("BENCHMARK_SUMMARY_JSON:", JSON.stringify(metrics, null, 2));
  });
});
