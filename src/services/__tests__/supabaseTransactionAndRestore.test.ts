import type { SupabaseClient } from "@supabase/supabase-js";
import { describe, expect, it } from "vitest";
import {
  DEFAULT_USER_ID,
  INITIAL_MOCK_ACCOUNTS,
  INITIAL_MOCK_CATEGORIES,
  MOCK_ACCOUNT_IDS,
  MOCK_CATEGORY_IDS,
} from "../../data/mockData";
import { validateLedgerTransactionInput } from "../../domain/accounting";
import type { Account } from "../../types/account";
import type { Category } from "../../types/transaction";
import { mapTransactionRowToDomain, parseRequiredMonetaryNumber } from "../supabase/mappers";
import type { TransactionRow } from "../supabase/mappers";
import { SupabaseTransactionService } from "../supabase/supabaseTransactionService";
import { MockTransactionService } from "../transactionService";

interface RecordedTxCall {
  table: string;
  operation: "select" | "insert" | "update";
  payload?: Record<string, unknown>;
}

function createTxStubClient(steps: Array<{ data?: unknown; error?: unknown }>) {
  const calls: RecordedTxCall[] = [];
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
      const call: RecordedTxCall = { table, operation: "select" };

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
        is() {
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

describe("TransactionRow Mapper & YYYY-MM-DD Date Integrity (Stage 9)", () => {
  it("maps INCOME, EXPENSE, TRANSFER, and soft-deleted rows with NUMERIC(20,2) and pure YYYY-MM-DD dates", () => {
    expect(parseRequiredMonetaryNumber("125000.50", "amount")).toBe(125000.5);
    expect(() => parseRequiredMonetaryNumber(null, "amount")).toThrow();
    expect(() => parseRequiredMonetaryNumber("0.00", "amount")).toThrow();

    const expenseRow: TransactionRow = {
      id: "tx-uuid-1",
      user_id: DEFAULT_USER_ID,
      transaction_type: "EXPENSE",
      amount: "125000.50",
      transaction_date: "2026-12-15",
      description: "Belanja Harian",
      account_id: MOCK_ACCOUNT_IDS.bca,
      destination_account_id: null,
      category_id: MOCK_CATEGORY_IDS.food,
      payment_method: "QRIS",
      notes: "Pasar modern",
      source_type: "MANUAL",
      created_at: "2026-12-15T10:00:00Z",
      updated_at: "2026-12-15T10:00:00Z",
      deleted_at: null,
      deleted_by: null,
      deletion_reason: null,
      categories: { name: "Makanan & Minuman" },
    };

    const mappedExpense = mapTransactionRowToDomain(expenseRow);
    expect(mappedExpense.amount).toBe(125000.5);
    expect(mappedExpense.transactionDate).toBe("2026-12-15");
    expect(mappedExpense.categoryName).toBe("Makanan & Minuman");
    expect(mappedExpense.deletedAt).toBeNull();

    const transferRow: TransactionRow = {
      ...expenseRow,
      id: "tx-uuid-2",
      transaction_type: "TRANSFER",
      amount: "500000.00",
      transaction_date: "2026-01-01",
      description: "Transfer Tabungan",
      destination_account_id: MOCK_ACCOUNT_IDS.jago,
      category_id: null,
      categories: null,
      deleted_at: "2026-12-15T12:00:00Z",
      deleted_by: DEFAULT_USER_ID,
      deletion_reason: "Salah input",
    };

    const mappedTransfer = mapTransactionRowToDomain(transferRow);
    expect(mappedTransfer.transactionType).toBe("TRANSFER");
    expect(mappedTransfer.amount).toBe(500000);
    expect(mappedTransfer.transactionDate).toBe("2026-01-01");
    expect(mappedTransfer.destinationAccountId).toBe(MOCK_ACCOUNT_IDS.jago);
    expect(mappedTransfer.categoryId).toBeNull();
    expect(mappedTransfer.categoryName).toBeNull();
    expect(mappedTransfer.deletedAt).toBe("2026-12-15T12:00:00Z");
    expect(mappedTransfer.deletionReason).toBe("Salah input");
  });
});

describe("SupabaseTransactionService Column-Level Payloads (Stage 9)", () => {
  const activeExpenseRow: TransactionRow = {
    id: "tx-uuid-10",
    user_id: DEFAULT_USER_ID,
    transaction_type: "EXPENSE",
    amount: "75000.00",
    transaction_date: "2026-12-15",
    description: "Makan siang",
    account_id: MOCK_ACCOUNT_IDS.bca,
    destination_account_id: null,
    category_id: MOCK_CATEGORY_IDS.food,
    payment_method: "QRIS",
    notes: null,
    source_type: "MANUAL",
    created_at: "2026-12-15T05:00:00Z",
    updated_at: "2026-12-15T05:00:00Z",
    deleted_at: null,
    deleted_by: null,
    deletion_reason: null,
    categories: { name: "Makanan & Minuman" },
  };

  it("create() sends ONLY the 10 granted columns; update() sends ONLY 9 content columns", async () => {
    const { client, calls } = createTxStubClient([
      { data: activeExpenseRow }, // create()
      { data: activeExpenseRow }, // SELECT inside update()
      { data: { ...activeExpenseRow, description: "Makan malam", amount: "85000.00" } }, // UPDATE inside update()
    ]);
    const svc = new SupabaseTransactionService(() => client);

    await svc.create({
      transactionType: "EXPENSE",
      amount: 75000,
      transactionDate: "2026-12-15",
      description: "  Makan siang  ",
      accountId: MOCK_ACCOUNT_IDS.bca,
      destinationAccountId: null,
      categoryId: MOCK_CATEGORY_IDS.food,
      paymentMethod: "QRIS",
      notes: "",
    });

    expect(calls[0]?.operation).toBe("insert");
    expect(Object.keys(calls[0]?.payload ?? {})).toEqual([
      "transaction_type",
      "amount",
      "transaction_date",
      "description",
      "account_id",
      "destination_account_id",
      "category_id",
      "payment_method",
      "notes",
      "source_type",
    ]);
    expect(calls[0]?.payload?.source_type).toBe("MANUAL");
    expect("id" in (calls[0]?.payload ?? {})).toBe(false);
    expect("user_id" in (calls[0]?.payload ?? {})).toBe(false);
    expect("deleted_at" in (calls[0]?.payload ?? {})).toBe(false);

    await svc.update("tx-uuid-10", {
      transactionType: "EXPENSE",
      amount: 85000,
      transactionDate: "2026-12-15",
      description: "Makan malam",
      accountId: MOCK_ACCOUNT_IDS.bca,
      destinationAccountId: null,
      categoryId: MOCK_CATEGORY_IDS.food,
      paymentMethod: "QRIS",
      notes: "Update catatan",
    });

    // calls[1] = SELECT existing, calls[2] = UPDATE payload
    expect(calls[2]?.operation).toBe("update");
    expect(Object.keys(calls[2]?.payload ?? {})).toEqual([
      "transaction_type",
      "amount",
      "transaction_date",
      "description",
      "account_id",
      "destination_account_id",
      "category_id",
      "payment_method",
      "notes",
    ]);
    expect("source_type" in (calls[2]?.payload ?? {})).toBe(false);
    expect("deleted_at" in (calls[2]?.payload ?? {})).toBe(false);
    expect("deleted_by" in (calls[2]?.payload ?? {})).toBe(false);
    expect("user_id" in (calls[2]?.payload ?? {})).toBe(false);
  });

  it("softDelete() sends ONLY deleted_at & deletion_reason; restore() sends ONLY { deleted_at: null }; reset() makes 0 DB calls", async () => {
    const deletedRow: TransactionRow = {
      ...activeExpenseRow,
      deleted_at: "2026-12-15T12:00:00Z",
      deleted_by: DEFAULT_USER_ID,
      deletion_reason: "Duplikat",
    };

    const { client, calls } = createTxStubClient([
      { data: deletedRow }, // softDelete()
      { data: activeExpenseRow }, // restore() direct path
    ]);
    const svc = new SupabaseTransactionService(() => client);

    await svc.softDelete("tx-uuid-10", "  Duplikat  ");
    expect(Object.keys(calls[0]?.payload ?? {})).toEqual([
      "deleted_at",
      "deletion_reason",
    ]);
    expect(calls[0]?.payload?.deletion_reason).toBe("Duplikat");
    expect("deleted_by" in (calls[0]?.payload ?? {})).toBe(false);
    expect("amount" in (calls[0]?.payload ?? {})).toBe(false);

    await svc.restore("tx-uuid-10");
    expect(calls[1]?.payload).toEqual({ deleted_at: null });
    expect(Object.keys(calls[1]?.payload ?? {})).toEqual(["deleted_at"]);

    const resetResult = await svc.reset();
    expect(resetResult).toEqual([]);
    expect(calls).toHaveLength(2);
  });
});

describe("OD-5.1-07 Per-Column Preservation & Restore Guards (TR-5.1-03)", () => {
  const accounts: Account[] = INITIAL_MOCK_ACCOUNTS.map((acc) =>
    acc.id === MOCK_ACCOUNT_IDS.ovo ? { ...acc, isActive: false } : { ...acc }
  );
  const categories: Category[] = INITIAL_MOCK_CATEGORIES.map((cat) =>
    cat.id === MOCK_CATEGORY_IDS.transport ? { ...cat, isActive: false } : { ...cat }
  );

  it("allows keeping preserved inactive source/destination account on edit while rejecting switching or swapping onto inactive account", () => {
    // 1. Keeping inactive OVO as preserved source account succeeds
    expect(
      validateLedgerTransactionInput(
        {
          transactionType: "EXPENSE",
          amount: 45000,
          transactionDate: "2026-12-05",
          description: "Parkir OVO (edit deskripsi)",
          accountId: MOCK_ACCOUNT_IDS.ovo,
          destinationAccountId: null,
          categoryId: MOCK_CATEGORY_IDS.food,
        },
        {
          userId: DEFAULT_USER_ID,
          accounts,
          categories,
          preservedAccountId: MOCK_ACCOUNT_IDS.ovo,
        }
      ).valid
    ).toBe(true);

    // 2. Switching a DIFFERENT active tx onto inactive OVO fails
    expect(
      validateLedgerTransactionInput(
        {
          transactionType: "EXPENSE",
          amount: 45000,
          transactionDate: "2026-12-05",
          description: "Coba pindah ke rekening nonaktif",
          accountId: MOCK_ACCOUNT_IDS.ovo,
          destinationAccountId: null,
          categoryId: MOCK_CATEGORY_IDS.food,
        },
        {
          userId: DEFAULT_USER_ID,
          accounts,
          categories,
          preservedAccountId: MOCK_ACCOUNT_IDS.bca,
        }
      ).valid
    ).toBe(false);

    // 3. Cross-swapping preserved inactive source (OVO) into destination on TRANSFER fails
    expect(
      validateLedgerTransactionInput(
        {
          transactionType: "TRANSFER",
          amount: 100000,
          transactionDate: "2026-12-05",
          description: "Coba tukar silang rekening nonaktif",
          accountId: MOCK_ACCOUNT_IDS.bca,
          destinationAccountId: MOCK_ACCOUNT_IDS.ovo,
          categoryId: null,
        },
        {
          userId: DEFAULT_USER_ID,
          accounts,
          categories,
          preservedAccountId: MOCK_ACCOUNT_IDS.ovo,
          preservedDestinationAccountId: MOCK_ACCOUNT_IDS.jago,
        }
      ).valid
    ).toBe(false);

    // 4. Keeping preserved inactive destination on TRANSFER succeeds
    expect(
      validateLedgerTransactionInput(
        {
          transactionType: "TRANSFER",
          amount: 100000,
          transactionDate: "2026-12-05",
          description: "Edit nominal transfer lama",
          accountId: MOCK_ACCOUNT_IDS.bca,
          destinationAccountId: MOCK_ACCOUNT_IDS.ovo,
          categoryId: null,
        },
        {
          userId: DEFAULT_USER_ID,
          accounts,
          categories,
          preservedAccountId: MOCK_ACCOUNT_IDS.bca,
          preservedDestinationAccountId: MOCK_ACCOUNT_IDS.ovo,
        }
      ).valid
    ).toBe(true);
  });

  it("rejects restore when source/dest account or category is inactive OR transactionDate < openingBalanceDate (TR-5.1-03)", async () => {
    const txSvc = new MockTransactionService();

    // Create two transactions on active entities, then soft-delete them
    const txWithInactiveAcc = await txSvc.create(
      {
        transactionType: "EXPENSE",
        amount: 35000,
        transactionDate: "2026-12-10",
        description: "Tol OVO",
        accountId: MOCK_ACCOUNT_IDS.bca,
        destinationAccountId: null,
        categoryId: MOCK_CATEGORY_IDS.food,
      },
      { userId: DEFAULT_USER_ID, accounts: INITIAL_MOCK_ACCOUNTS, categories: INITIAL_MOCK_CATEGORIES }
    );
    await txSvc.softDelete(txWithInactiveAcc.id, "Hapus sementara");

    // 1. Deactivate BCA -> restore must fail
    const bcaInactiveAccounts = INITIAL_MOCK_ACCOUNTS.map((acc) =>
      acc.id === MOCK_ACCOUNT_IDS.bca ? { ...acc, isActive: false } : { ...acc }
    );
    await expect(
      txSvc.restore(txWithInactiveAcc.id, {
        userId: DEFAULT_USER_ID,
        accounts: bcaInactiveAccounts,
        categories: INITIAL_MOCK_CATEGORIES,
      })
    ).rejects.toThrow(/nonaktif/i);

    // 2. Deactivate Food category -> restore must fail
    const foodInactiveCategories = INITIAL_MOCK_CATEGORIES.map((cat) =>
      cat.id === MOCK_CATEGORY_IDS.food ? { ...cat, isActive: false } : { ...cat }
    );
    await expect(
      txSvc.restore(txWithInactiveAcc.id, {
        userId: DEFAULT_USER_ID,
        accounts: INITIAL_MOCK_ACCOUNTS,
        categories: foodInactiveCategories,
      })
    ).rejects.toThrow(/nonaktif/i);

    // 3. Pre-baseline transaction (< openingBalanceDate) -> restore must fail per TR-5.1-03
    const bcaLaterBaseline = INITIAL_MOCK_ACCOUNTS.map((acc) =>
      acc.id === MOCK_ACCOUNT_IDS.bca
        ? { ...acc, openingBalance: 1_000_000, openingBalanceDate: "2026-12-15" }
        : { ...acc }
    );
    await expect(
      txSvc.restore(txWithInactiveAcc.id, {
        userId: DEFAULT_USER_ID,
        accounts: bcaLaterBaseline,
        categories: INITIAL_MOCK_CATEGORIES,
      })
    ).rejects.toThrow(/tanggal saldo awal/i);

    // 4. Editing a soft-deleted transaction before restoring is rejected
    await expect(
      txSvc.update(
        txWithInactiveAcc.id,
        {
          transactionType: "EXPENSE",
          amount: 40000,
          transactionDate: "2026-12-16",
          description: "Ubah sebelum restore",
          accountId: MOCK_ACCOUNT_IDS.bca,
          destinationAccountId: null,
          categoryId: MOCK_CATEGORY_IDS.food,
        },
        {
          userId: DEFAULT_USER_ID,
          accounts: INITIAL_MOCK_ACCOUNTS,
          categories: INITIAL_MOCK_CATEGORIES,
        }
      )
    ).rejects.toThrow(/dipulihkan/i);
  });
});
