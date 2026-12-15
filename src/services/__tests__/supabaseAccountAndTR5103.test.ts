import type { SupabaseClient } from "@supabase/supabase-js";
import { describe, expect, it } from "vitest";
import { DEFAULT_USER_ID, MOCK_CATEGORY_IDS } from "../../data/mockData";
import type { LedgerTransaction } from "../../types/transaction";
import { MockAccountService } from "../accountService";
import {
  mapAccountRowToDomain,
  parseNullableMonetaryNumber,
} from "../supabase/mappers";
import type { AccountRow } from "../supabase/mappers";
import { SupabaseAccountService } from "../supabase/supabaseAccountService";

interface RecordedCall {
  table: string;
  operation: "select" | "insert" | "update";
  payload?: Record<string, unknown>;
}

function createAccountStubClient(steps: Array<{ data?: unknown; error?: unknown }>) {
  const calls: RecordedCall[] = [];
  let stepIndex = 0;

  const nextResponse = () => {
    const res = steps[stepIndex] ?? {};
    stepIndex += 1;
    return {
      data: res.error ? null : res.data ?? null,
      error: res.error ?? null,
    };
  };

  const client = {
    from(table: string) {
      const call: RecordedCall = { table, operation: "select" };

      const builder = {
        select() {
          if (call.operation === "select") {
            calls.push(call);
          }
          return builder;
        },
        insert(payload: Record<string, unknown>) {
          call.operation = "insert";
          call.payload = payload;
          calls.push(call);
          return builder;
        },
        update(payload: Record<string, unknown>) {
          call.operation = "update";
          call.payload = payload;
          calls.push(call);
          return builder;
        },
        eq() {
          return builder;
        },
        order() {
          return builder;
        },
        async single() {
          return nextResponse();
        },
        async maybeSingle() {
          return nextResponse();
        },
        then<TResult1 = { data: unknown; error: unknown }>(
          onfulfilled?:
            | ((value: { data: unknown; error: unknown }) => TResult1 | PromiseLike<TResult1>)
            | null
        ) {
          return Promise.resolve(nextResponse()).then(onfulfilled ?? undefined);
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

function makeSoftDeletedTx(accountId: string, transactionDate = "2026-12-01"): LedgerTransaction {
  return {
    id: "tx-deleted-1",
    userId: DEFAULT_USER_ID,
    transactionType: "EXPENSE",
    amount: 50_000,
    transactionDate,
    description: "Transaksi terhapus",
    accountId,
    destinationAccountId: null,
    categoryId: MOCK_CATEGORY_IDS.food,
    categoryName: "Makanan & Minuman",
    paymentMethod: null,
    notes: null,
    sourceType: "MANUAL",
    createdAt: "2026-12-01T00:00:00Z",
    updatedAt: "2026-12-02T00:00:00Z",
    deletedAt: "2026-12-02T00:00:00Z",
    deletedBy: DEFAULT_USER_ID,
    deletionReason: "Dihapus untuk uji coba",
  };
}

describe("AccountRow Mapper & NUMERIC(20,2) Parsing (Stage 8)", () => {
  it("distinguishes opening_balance null (BALANCE_UNKNOWN) from 0 / '0.00' and parses decimals", () => {
    expect(parseNullableMonetaryNumber(null, "opening_balance")).toBeNull();
    expect(parseNullableMonetaryNumber(undefined, "opening_balance")).toBeNull();
    expect(parseNullableMonetaryNumber(0, "opening_balance")).toBe(0);
    expect(parseNullableMonetaryNumber("0.00", "opening_balance")).toBe(0);
    expect(parseNullableMonetaryNumber("1500000.50", "opening_balance")).toBe(1500000.5);
    expect(() => parseNullableMonetaryNumber("abc", "opening_balance")).toThrow();

    const unknownRow: AccountRow = {
      id: "acc-unknown",
      user_id: "user-1",
      name: "Dompet Tunai",
      account_type: "CASH",
      institution_name: null,
      currency: "IDR",
      opening_balance: null,
      opening_balance_date: null,
      is_active: true,
      notes: null,
      created_at: "2026-12-01T00:00:00Z",
      updated_at: "2026-12-01T00:00:00Z",
    };

    const mappedUnknown = mapAccountRowToDomain(unknownRow);
    expect(mappedUnknown.openingBalance).toBeNull();
    expect(mappedUnknown.openingBalanceDate).toBeNull();
    expect("deletedAt" in mappedUnknown).toBe(false);
    expect("deletedBy" in mappedUnknown).toBe(false);

    const zeroRow: AccountRow = {
      ...unknownRow,
      id: "acc-zero",
      opening_balance: "0.00",
      opening_balance_date: "2026-12-01",
    };
    const mappedZero = mapAccountRowToDomain(zeroRow);
    expect(mappedZero.openingBalance).toBe(0);

    const decimalRow: AccountRow = {
      ...unknownRow,
      id: "acc-decimal",
      opening_balance: "1500000.50",
      opening_balance_date: "2026-12-01",
    };
    const mappedDecimal = mapAccountRowToDomain(decimalRow);
    expect(mappedDecimal.openingBalance).toBe(1500000.5);
  });
});

describe("SupabaseAccountService Column-Level Payloads (Stage 8)", () => {
  const unknownRow: AccountRow = {
    id: "acc-1",
    user_id: "user-1",
    name: "Kas Tunai",
    account_type: "CASH",
    institution_name: null,
    currency: "IDR",
    opening_balance: null,
    opening_balance_date: null,
    is_active: true,
    notes: null,
    created_at: "2026-12-01T00:00:00Z",
    updated_at: "2026-12-01T00:00:00Z",
  };

  it("create() sends ONLY the 6 granted columns and preserves null vs 0", async () => {
    const { client, calls } = createAccountStubClient([
      { data: unknownRow },
      { data: { ...unknownRow, id: "acc-2", opening_balance: "0.00", opening_balance_date: "2026-12-01" } },
    ]);
    const svc = new SupabaseAccountService(() => client);

    const createdUnknown = await svc.create({
      name: "  Kas Tunai  ",
      accountType: "CASH",
      institutionName: null,
      openingBalance: null,
      openingBalanceDate: null,
      isActive: false, // Must not leak to INSERT payload (column is not granted on INSERT)
      notes: "  Dompet harian  ",
    });
    expect(createdUnknown.openingBalance).toBeNull();
    expect(calls[0]?.operation).toBe("insert");
    expect(Object.keys(calls[0]?.payload ?? {})).toEqual([
      "name",
      "account_type",
      "institution_name",
      "opening_balance",
      "opening_balance_date",
      "notes",
    ]);
    expect(calls[0]?.payload).toEqual({
      name: "Kas Tunai",
      account_type: "CASH",
      institution_name: null,
      opening_balance: null,
      opening_balance_date: null,
      notes: "Dompet harian",
    });

    const createdZero = await svc.create({
      name: "GoPay Baru",
      accountType: "E_WALLET",
      openingBalance: 0,
      openingBalanceDate: "2026-12-01",
    });
    expect(createdZero.openingBalance).toBe(0);
    expect(calls[1]?.payload?.opening_balance).toBe(0);
    expect(calls[1]?.payload?.opening_balance_date).toBe("2026-12-01");
  });

  it("update() omits locked/unchanged opening_balance & account_type, and deactivate/reactivate send ONLY { is_active }", async () => {
    const knownRow: AccountRow = {
      ...unknownRow,
      id: "acc-bca",
      name: "BCA Utama",
      account_type: "BANK",
      institution_name: "BCA",
      opening_balance: "5000000.00",
      opening_balance_date: "2026-12-01",
    };

    const { client, calls } = createAccountStubClient([
      { data: knownRow }, // SELECT existing in update()
      { data: { ...knownRow, name: "BCA Operasional", notes: "Catatan baru" } }, // UPDATE return
      { data: { ...knownRow, is_active: false } }, // deactivate
      { data: { ...knownRow, is_active: true } }, // reactivate
    ]);
    const svc = new SupabaseAccountService(() => client);

    await svc.update("acc-bca", {
      name: "BCA Operasional",
      accountType: "BANK",
      institutionName: "BCA",
      openingBalance: 5_000_000,
      openingBalanceDate: "2026-12-01",
      isActive: true,
      notes: "Catatan baru",
    });

    // calls[0] = SELECT existing, calls[1] = UPDATE payload
    expect(calls[1]?.operation).toBe("update");
    expect(calls[1]?.payload).toEqual({
      name: "BCA Operasional",
      institution_name: "BCA",
      notes: "Catatan baru",
    });
    expect("opening_balance" in (calls[1]?.payload ?? {})).toBe(false);
    expect("opening_balance_date" in (calls[1]?.payload ?? {})).toBe(false);
    expect("account_type" in (calls[1]?.payload ?? {})).toBe(false);
    expect("user_id" in (calls[1]?.payload ?? {})).toBe(false);
    expect("id" in (calls[1]?.payload ?? {})).toBe(false);

    await svc.deactivate("acc-bca");
    expect(calls[2]?.payload).toEqual({ is_active: false });
    expect(Object.keys(calls[2]?.payload ?? {})).toEqual(["is_active"]);

    await svc.reactivate("acc-bca");
    expect(calls[3]?.payload).toEqual({ is_active: true });
    expect(Object.keys(calls[3]?.payload ?? {})).toEqual(["is_active"]);

    const resetResult = await svc.reset();
    expect(resetResult).toEqual([]);
    expect(calls).toHaveLength(4);
  });
});

describe("TR-5.1-03 First-Time Baseline Initialization & Post-Baseline Locking", () => {
  it("allows null -> 0 and null -> positive initialization even with historical transactions, then locks edits when active OR soft-deleted tx exist", async () => {
    const accSvc = new MockAccountService([]);

    const cashUnknownZero = await accSvc.create({
      name: "Dompet Tunai A",
      accountType: "CASH",
      openingBalance: null,
      openingBalanceDate: null,
    });
    const cashUnknownPos = await accSvc.create({
      name: "Dompet Tunai B",
      accountType: "CASH",
      openingBalance: null,
      openingBalanceDate: null,
    });

    const softDeletedTxA = makeSoftDeletedTx(cashUnknownZero.id, "2026-12-01");
    const activeTxB: LedgerTransaction = {
      ...makeSoftDeletedTx(cashUnknownPos.id, "2026-12-01"),
      id: "tx-active-b",
      deletedAt: null,
      deletedBy: null,
      deletionReason: null,
    };

    // 1. First-time initialization null -> 0 SUCCEEDS even with a soft-deleted historical tx
    const initializedZero = await accSvc.update(
      cashUnknownZero.id,
      {
        name: cashUnknownZero.name,
        accountType: "CASH",
        openingBalance: 0,
        openingBalanceDate: "2026-12-05",
      },
      { transactions: [softDeletedTxA], adjustments: [] }
    );
    expect(initializedZero.openingBalance).toBe(0);
    expect(initializedZero.openingBalanceDate).toBe("2026-12-05");

    // 2. First-time initialization null -> positive SUCCEEDS even with an active historical tx
    const initializedPos = await accSvc.update(
      cashUnknownPos.id,
      {
        name: cashUnknownPos.name,
        accountType: "CASH",
        openingBalance: 2_500_000,
        openingBalanceDate: "2026-12-05",
      },
      { transactions: [activeTxB], adjustments: [] }
    );
    expect(initializedPos.openingBalance).toBe(2_500_000);

    // 3. Subsequent edit AFTER baseline is known MUST fail when a soft-deleted tx exists
    await expect(
      accSvc.update(
        cashUnknownZero.id,
        {
          name: cashUnknownZero.name,
          accountType: "CASH",
          openingBalance: 100_000,
          openingBalanceDate: "2026-12-05",
        },
        { transactions: [softDeletedTxA], adjustments: [] }
      )
    ).rejects.toThrow();

    // 4. Subsequent edit AFTER baseline is known MUST fail when an active tx exists
    await expect(
      accSvc.update(
        cashUnknownPos.id,
        {
          name: cashUnknownPos.name,
          accountType: "CASH",
          openingBalance: 2_500_000,
          openingBalanceDate: "2026-12-06",
        },
        { transactions: [activeTxB], adjustments: [] }
      )
    ).rejects.toThrow();
  });

  it("allows SupabaseAccountService null -> 0 first-time initialization via UPDATE and enforces TR-5.1-03 locks", async () => {
    const unknownRow: AccountRow = {
      id: "acc-sb-cash",
      user_id: "user-1",
      name: "Kas Tunai",
      account_type: "CASH",
      institution_name: null,
      currency: "IDR",
      opening_balance: null,
      opening_balance_date: null,
      is_active: true,
      notes: null,
      created_at: "2026-12-01T00:00:00Z",
      updated_at: "2026-12-01T00:00:00Z",
    };

    const knownRow: AccountRow = {
      ...unknownRow,
      opening_balance: "0.00",
      opening_balance_date: "2026-12-05",
    };

    const { client, calls } = createAccountStubClient([
      { data: unknownRow }, // SELECT for null -> 0 init
      { data: knownRow }, // UPDATE return
      { data: knownRow }, // SELECT for rejected subsequent edit
    ]);
    const svc = new SupabaseAccountService(() => client);
    const softDeletedTx = makeSoftDeletedTx("acc-sb-cash", "2026-12-01");

    // null -> 0 succeeds & sends opening_balance + opening_balance_date
    const initialized = await svc.update(
      "acc-sb-cash",
      {
        name: "Kas Tunai",
        accountType: "CASH",
        openingBalance: 0,
        openingBalanceDate: "2026-12-05",
      },
      { transactions: [softDeletedTx], adjustments: [] }
    );
    expect(initialized.openingBalance).toBe(0);
    expect(calls[1]?.payload).toEqual({
      name: "Kas Tunai",
      institution_name: null,
      notes: null,
      opening_balance: 0,
      opening_balance_date: "2026-12-05",
    });

    // Subsequent edit with soft-deleted tx rejects BEFORE hitting UPDATE
    await expect(
      svc.update(
        "acc-sb-cash",
        {
          name: "Kas Tunai",
          accountType: "CASH",
          openingBalance: 500_000,
          openingBalanceDate: "2026-12-05",
        },
        { transactions: [softDeletedTx], adjustments: [] }
      )
    ).rejects.toThrow();
    expect(calls).toHaveLength(3); // 2 from first update + 1 SELECT from rejected update (no second UPDATE issued)
  });
});
