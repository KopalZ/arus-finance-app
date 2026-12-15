import type { SupabaseClient } from "@supabase/supabase-js";
import { describe, expect, it } from "vitest";
import {
  DEFAULT_USER_ID,
  INITIAL_MOCK_ACCOUNTS,
  MOCK_ACCOUNT_IDS,
} from "../../data/mockData";
import {
  computeAccountBalance,
  computeAccountingFinancialSummary,
} from "../../domain/accounting";
import type { Account } from "../../types/account";
import { MockAccountAdjustmentService } from "../adjustmentService";
import { createServiceRegistry } from "../index";
import { SupabaseAccountService } from "../supabase/supabaseAccountService";
import { SupabaseAccountAdjustmentService } from "../supabase/supabaseAdjustmentService";
import { SupabaseCategoryService } from "../supabase/supabaseCategoryService";
import { SupabaseTransactionService } from "../supabase/supabaseTransactionService";
import {
  mapAdjustmentRowToDomain,
  parseSignedNonZeroMonetaryNumber,
} from "../supabase/mappers";
import type { AccountAdjustmentRow } from "../supabase/mappers";

interface RecordedRpcOrTableCall {
  kind: "rpc" | "insert" | "select";
  target: string;
  argsOrPayload?: Record<string, unknown>;
}

function createAdjustmentStubClient(options: {
  rpcData?: unknown;
  rpcError?: unknown;
  tableData?: unknown;
  tableError?: unknown;
}) {
  const calls: RecordedRpcOrTableCall[] = [];

  const client = {
    async rpc(fnName: string, args: Record<string, unknown>) {
      calls.push({ kind: "rpc", target: fnName, argsOrPayload: args });
      return {
        data: options.rpcError ? null : options.rpcData ?? null,
        error: options.rpcError ?? null,
      };
    },
    from(table: string) {
      const currentCall: RecordedRpcOrTableCall = { kind: "select", target: table };

      const builder = {
        select() {
          if (currentCall.kind === "select") {
            calls.push(currentCall);
          }
          return builder;
        },
        insert(payload: Record<string, unknown>) {
          currentCall.kind = "insert";
          currentCall.argsOrPayload = payload;
          calls.push(currentCall);
          return builder;
        },
        eq() {
          return builder;
        },
        order() {
          return builder;
        },
        async single() {
          return {
            data: options.tableError ? null : options.tableData ?? null,
            error: options.tableError ?? null,
          };
        },
        then<TResult1 = { data: unknown; error: unknown }>(
          onfulfilled?:
            | ((value: { data: unknown; error: unknown }) => TResult1 | PromiseLike<TResult1>)
            | null
        ) {
          return Promise.resolve({
            data: options.tableError ? null : options.tableData ?? [],
            error: options.tableError ?? null,
          }).then(onfulfilled ?? undefined);
        },
      };

      return builder;
    },
  };

  return {
    client: client as unknown as SupabaseClient,
    calls,
  };
}

describe("AccountAdjustmentRow Mapper & Append-Only Integrity (Stage 10)", () => {
  it("maps VALUATION & CORRECTION rows accurately with signed non-zero NUMERIC(20,2) and pure YYYY-MM-DD dates", () => {
    expect(parseSignedNonZeroMonetaryNumber("80000.50", "amount_delta")).toBe(80000.5);
    expect(parseSignedNonZeroMonetaryNumber("-25000.25", "amount_delta")).toBe(-25000.25);
    expect(() => parseSignedNonZeroMonetaryNumber(0, "amount_delta")).toThrow();
    expect(() => parseSignedNonZeroMonetaryNumber("0.00", "amount_delta")).toThrow();
    expect(() => parseSignedNonZeroMonetaryNumber(null, "amount_delta")).toThrow();

    const valuationRow: AccountAdjustmentRow = {
      id: "adj-val-1",
      user_id: DEFAULT_USER_ID,
      account_id: MOCK_ACCOUNT_IDS.bibit,
      adjustment_type: "VALUATION",
      amount_delta: "80000.00",
      effective_date: "2026-10-31",
      previous_value: "3000000.00",
      new_value: "3080000.00",
      note: "NAB naik",
      created_at: "2026-10-31T17:00:00Z",
      created_by: DEFAULT_USER_ID,
    };

    const mappedVal = mapAdjustmentRowToDomain(valuationRow);
    expect(mappedVal.amountDelta).toBe(80000);
    expect(mappedVal.previousValue).toBe(3000000);
    expect(mappedVal.newValue).toBe(3080000);
    expect(mappedVal.effectiveDate).toBe("2026-10-31");
    expect("deletedAt" in mappedVal).toBe(false);

    const correctionRow: AccountAdjustmentRow = {
      id: "adj-corr-1",
      user_id: DEFAULT_USER_ID,
      account_id: MOCK_ACCOUNT_IDS.bca,
      adjustment_type: "CORRECTION",
      amount_delta: "-15000.50",
      effective_date: "2026-12-10",
      previous_value: null,
      new_value: null,
      note: "Koreksi selisih biaya admin",
      created_at: "2026-12-10T09:00:00Z",
      created_by: DEFAULT_USER_ID,
    };

    const mappedCorr = mapAdjustmentRowToDomain(correctionRow);
    expect(mappedCorr.amountDelta).toBe(-15000.5);
    expect(mappedCorr.previousValue).toBeNull();
    expect(mappedCorr.newValue).toBeNull();
    expect(mappedCorr.effectiveDate).toBe("2026-12-10");
  });
});

describe("SupabaseAccountAdjustmentService RPC & Direct INSERT Payloads (Stage 10)", () => {
  const bibitAccount: Account = INITIAL_MOCK_ACCOUNTS.find(
    (acc) => acc.id === MOCK_ACCOUNT_IDS.bibit
  )!;
  const bcaAccount: Account = INITIAL_MOCK_ACCOUNTS.find(
    (acc) => acc.id === MOCK_ACCOUNT_IDS.bca
  )!;
  const cashUnknownAccount: Account = INITIAL_MOCK_ACCOUNTS.find(
    (acc) => acc.id === MOCK_ACCOUNT_IDS.cash
  )!;

  it("recordValuation calls RPC record_investment_valuation with exact arguments", async () => {
    const rpcReturnedRow: AccountAdjustmentRow = {
      id: "adj-rpc-1",
      user_id: DEFAULT_USER_ID,
      account_id: bibitAccount.id,
      adjustment_type: "VALUATION",
      amount_delta: "120000.00",
      effective_date: "2026-12-15",
      previous_value: "1000000.00",
      new_value: "1120000.00",
      note: "Kenaikan akhir tahun",
      created_at: "2026-12-15T10:00:00Z",
      created_by: DEFAULT_USER_ID,
    };

    const { client, calls } = createAdjustmentStubClient({ rpcData: rpcReturnedRow });
    const svc = new SupabaseAccountAdjustmentService(() => client);

    const res = await svc.recordValuation(
      {
        accountId: bibitAccount.id,
        newValue: 1_120_000,
        effectiveDate: "2026-12-15",
        note: "  Kenaikan akhir tahun  ",
      },
      {
        account: bibitAccount,
        transactions: [],
        adjustments: [],
      }
    );

    expect(res.adjustment.amountDelta).toBe(120_000);
    expect(calls).toHaveLength(1);
    expect(calls[0]).toEqual({
      kind: "rpc",
      target: "record_investment_valuation",
      argsOrPayload: {
        p_account_id: bibitAccount.id,
        p_new_value: 1_120_000,
        p_effective_date: "2026-12-15",
        p_note: "Kenaikan akhir tahun",
      },
    });
  });

  it("rejects zero-delta and backdated valuations before calling RPC", async () => {
    const { client, calls } = createAdjustmentStubClient({});
    const svc = new SupabaseAccountAdjustmentService(() => client);

    // Zero delta (newValue === openingBalance 1,000,000 with 0 txs)
    await expect(
      svc.recordValuation(
        {
          accountId: bibitAccount.id,
          newValue: 1_000_000,
          effectiveDate: "2026-12-15",
        },
        {
          account: bibitAccount,
          transactions: [],
          adjustments: [],
        }
      )
    ).rejects.toThrow(/perubahan nol/i);

    // Backdated before an existing adjustment
    const newerAdj = {
      id: "adj-newer",
      userId: DEFAULT_USER_ID,
      accountId: bibitAccount.id,
      adjustmentType: "VALUATION" as const,
      amountDelta: 50_000,
      effectiveDate: "2026-12-20",
      previousValue: 1_000_000,
      newValue: 1_050_000,
      note: "Terbaru",
      createdAt: "2026-12-20T00:00:00Z",
      createdBy: DEFAULT_USER_ID,
    };

    await expect(
      svc.recordValuation(
        {
          accountId: bibitAccount.id,
          newValue: 1_020_000,
          effectiveDate: "2026-12-10",
        },
        {
          account: bibitAccount,
          transactions: [],
          adjustments: [newerAdj],
        }
      )
    ).rejects.toThrow(/setelah tanggal efektif/i);

    expect(calls).toHaveLength(0);
  });

  it("recordCorrection executes direct INSERT with ONLY 7 granted columns and validates note / unknown balance", async () => {
    const corrReturnedRow: AccountAdjustmentRow = {
      id: "adj-corr-new",
      user_id: DEFAULT_USER_ID,
      account_id: bcaAccount.id,
      adjustment_type: "CORRECTION",
      amount_delta: "-25000.00",
      effective_date: "2026-12-15",
      previous_value: null,
      new_value: null,
      note: "Koreksi biaya administrasi",
      created_at: "2026-12-15T12:00:00Z",
      created_by: DEFAULT_USER_ID,
    };

    const { client, calls } = createAdjustmentStubClient({ tableData: corrReturnedRow });
    const svc = new SupabaseAccountAdjustmentService(() => client);

    const created = await svc.recordCorrection(
      {
        accountId: bcaAccount.id,
        amountDelta: -25_000,
        effectiveDate: "2026-12-15",
        note: "  Koreksi biaya administrasi  ",
      },
      { account: bcaAccount }
    );

    expect(created.amountDelta).toBe(-25_000);
    expect(calls).toHaveLength(1);
    expect(calls[0]?.kind).toBe("insert");
    expect(calls[0]?.target).toBe("account_adjustments");
    expect(Object.keys(calls[0]?.argsOrPayload ?? {})).toEqual([
      "account_id",
      "adjustment_type",
      "amount_delta",
      "effective_date",
      "previous_value",
      "new_value",
      "note",
    ]);
    expect(calls[0]?.argsOrPayload).toEqual({
      account_id: bcaAccount.id,
      adjustment_type: "CORRECTION",
      amount_delta: -25_000,
      effective_date: "2026-12-15",
      previous_value: null,
      new_value: null,
      note: "Koreksi biaya administrasi",
    });

    // Reject missing/blank note
    await expect(
      svc.recordCorrection(
        {
          accountId: bcaAccount.id,
          amountDelta: 10_000,
          effectiveDate: "2026-12-15",
          note: "   ",
        },
        { account: bcaAccount }
      )
    ).rejects.toThrow(/Catatan wajib diisi/i);

    // Reject CORRECTION on BALANCE_UNKNOWN account
    await expect(
      svc.recordCorrection(
        {
          accountId: cashUnknownAccount.id,
          amountDelta: 10_000,
          effectiveDate: "2026-12-15",
          note: "Koreksi kas",
        },
        { account: cashUnknownAccount }
      )
    ).rejects.toThrow(/saldo awal/i);

    // Reject zero amountDelta
    await expect(
      svc.recordCorrection(
        {
          accountId: bcaAccount.id,
          amountDelta: 0,
          effectiveDate: "2026-12-15",
          note: "Koreksi nol",
        },
        { account: bcaAccount }
      )
    ).rejects.toThrow(/tidak boleh nol/i);
  });
});

describe("Append-Only MockAccountAdjustmentService & Full Supabase Registry (Stage 10)", () => {
  it("keeps MockAccountAdjustmentService append-only and excludes corrections from income/expense/cashflow", async () => {
    const adjSvc = new MockAccountAdjustmentService([]);
    expect("softDelete" in adjSvc).toBe(false);

    const bca = INITIAL_MOCK_ACCOUNTS.find((a) => a.id === MOCK_ACCOUNT_IDS.bca)!;

    const corr = await adjSvc.recordCorrection(
      {
        accountId: bca.id,
        amountDelta: -50_000,
        effectiveDate: "2026-12-10",
        note: "Biaya admin bank belum tercatat",
      },
      { account: bca }
    );
    expect(corr.adjustmentType).toBe("CORRECTION");
    expect(computeAccountBalance(bca, [], [corr]).balance).toBe(bca.openingBalance! - 50_000);

    // Corrections never affect monthly income, expenses, or cash flow
    const summary = computeAccountingFinancialSummary([bca], [], [corr], "2026-12");
    expect(summary.totalKnownAssets).toBe(bca.openingBalance! - 50_000);
    expect(summary.monthlyIncome).toBe(0);
    expect(summary.monthlyExpenses).toBe(0);
    expect(summary.monthlyCashFlow).toBe(0);
  });

  it("wires all 4 core ledger services in createServiceRegistry('supabase') to Supabase*Service", () => {
    const registry = createServiceRegistry("supabase");
    expect(registry.categoryService).toBeInstanceOf(SupabaseCategoryService);
    expect(registry.accountService).toBeInstanceOf(SupabaseAccountService);
    expect(registry.transactionService).toBeInstanceOf(SupabaseTransactionService);
    expect(registry.adjustmentService).toBeInstanceOf(SupabaseAccountAdjustmentService);
  });
});
