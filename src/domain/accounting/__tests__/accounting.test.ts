import { describe, expect, it } from "vitest";
import {
  CURRENT_MONTH_KEY,
  DEFAULT_USER_ID,
  INITIAL_MOCK_ACCOUNTS,
  INITIAL_MOCK_ADJUSTMENTS,
  INITIAL_MOCK_CATEGORIES,
  INITIAL_MOCK_TRANSACTIONS,
  MOCK_ACCOUNT_IDS,
} from "../../../data/mockData";
import type { Account, AccountAdjustment } from "../../../types/account";
import {
  MAX_SAFE_MONETARY_AMOUNT,
  computeAccountBalance,
  computeAccountingFinancialSummary,
  computeAllAccountBalances,
  computeExpenseCategoryBreakdown,
  computeMonthlyCashFlowSeries,
  computeNetCashFlow,
  computePeriodExpenses,
  computePeriodIncome,
  computeSavingsRate,
  computeTotalKnownAssets,
  computeValuationAdjustment,
  isDateInPeriod,
  isValidISODate,
  validateAccountInput,
  validateLedgerTransactionInput,
  validateMonetaryAmount,
  validateValuationUpdateInput,
} from "../index";
import type { Category, LedgerTransaction } from "../types";

const USER_ID = DEFAULT_USER_ID;
const OTHER_USER_ID = "00000000-0000-4000-8000-000000000099";

function makeAccount(overrides: Partial<Account> = {}): Account {
  return {
    id: "acc-bca",
    userId: USER_ID,
    name: "BCA",
    accountType: "BANK",
    institutionName: "Bank Central Asia",
    currency: "IDR",
    openingBalance: 5_000_000,
    openingBalanceDate: "2026-12-01",
    isActive: true,
    notes: null,
    createdAt: "2026-12-01T00:00:00Z",
    updatedAt: "2026-12-01T00:00:00Z",
    deletedAt: null,
    deletedBy: null,
    ...overrides,
  };
}

function makeCategories(): Category[] {
  return [
    {
      id: "cat-salary",
      userId: USER_ID,
      name: "Gaji",
      categoryType: "INCOME",
      isDefault: true,
      isActive: true,
      createdAt: "2026-12-01T00:00:00Z",
      updatedAt: "2026-12-01T00:00:00Z",
    },
    {
      id: "cat-food",
      userId: USER_ID,
      name: "Makanan & Minuman",
      categoryType: "EXPENSE",
      isDefault: true,
      isActive: true,
      createdAt: "2026-12-01T00:00:00Z",
      updatedAt: "2026-12-01T00:00:00Z",
    },
    {
      id: "cat-transport",
      userId: USER_ID,
      name: "Transportasi",
      categoryType: "EXPENSE",
      isDefault: true,
      isActive: true,
      createdAt: "2026-12-01T00:00:00Z",
      updatedAt: "2026-12-01T00:00:00Z",
    },
  ];
}

function makeTx(overrides: Partial<LedgerTransaction> = {}): LedgerTransaction {
  return {
    id: "tx-1",
    userId: USER_ID,
    transactionType: "EXPENSE",
    amount: 100_000,
    transactionDate: "2026-12-02",
    description: "Sample transaction",
    accountId: "acc-bca",
    destinationAccountId: null,
    categoryId: "cat-food",
    sourceType: "MANUAL",
    createdAt: "2026-12-02T08:00:00Z",
    updatedAt: "2026-12-02T08:00:00Z",
    deletedAt: null,
    deletedBy: null,
    ...overrides,
  };
}

describe("Accounting Acceptance Tests", () => {
  const bca = makeAccount({
    id: "acc-bca",
    name: "BCA",
    openingBalance: 5_000_000,
    openingBalanceDate: "2026-12-01",
  });
  const jago = makeAccount({
    id: "acc-jago",
    name: "Jago",
    institutionName: "Bank Jago",
    openingBalance: 2_000_000,
    openingBalanceDate: "2026-12-01",
  });
  const categories = makeCategories();

  const txIncome = makeTx({
    id: "tx-income",
    transactionType: "INCOME",
    amount: 6_000_000,
    transactionDate: "2026-12-01",
    description: "Gaji Desember",
    accountId: "acc-bca",
    destinationAccountId: null,
    categoryId: "cat-salary",
  });

  const txExpense1 = makeTx({
    id: "tx-exp-1",
    transactionType: "EXPENSE",
    amount: 100_000,
    transactionDate: "2026-12-02",
    description: "Makan siang",
    accountId: "acc-bca",
    destinationAccountId: null,
    categoryId: "cat-food",
  });

  const txTransfer = makeTx({
    id: "tx-transfer",
    transactionType: "TRANSFER",
    amount: 1_000_000,
    transactionDate: "2026-12-03",
    description: "Pindah dana BCA -> Jago",
    accountId: "acc-bca",
    destinationAccountId: "acc-jago",
    categoryId: null,
  });

  const txExpense2 = makeTx({
    id: "tx-exp-2",
    transactionType: "EXPENSE",
    amount: 200_000,
    transactionDate: "2026-12-04",
    description: "Transport mingguan",
    accountId: "acc-jago",
    destinationAccountId: null,
    categoryId: "cat-transport",
  });

  it("A. Opening balance + Income increases account balance and total assets", () => {
    const txs = [txIncome];
    const balances = computeAllAccountBalances([bca, jago], txs);
    const assets = computeTotalKnownAssets(balances);

    expect(balances.find((b) => b.accountId === "acc-bca")?.balance).toBe(11_000_000);
    expect(balances.find((b) => b.accountId === "acc-jago")?.balance).toBe(2_000_000);
    expect(assets.totalKnownAssets).toBe(13_000_000);
    expect(assets.hasUnknownBalances).toBe(false);
  });

  it("B. Expense reduces source account balance and total assets", () => {
    const txs = [txIncome, txExpense1];
    const balances = computeAllAccountBalances([bca, jago], txs);
    const assets = computeTotalKnownAssets(balances);

    expect(balances.find((b) => b.accountId === "acc-bca")?.balance).toBe(10_900_000);
    expect(assets.totalKnownAssets).toBe(12_900_000);
  });

  it("C. Transfer moves funds between accounts without changing total assets", () => {
    const txs = [txIncome, txExpense1, txTransfer];
    const balances = computeAllAccountBalances([bca, jago], txs);
    const assets = computeTotalKnownAssets(balances);

    expect(balances.find((b) => b.accountId === "acc-bca")?.balance).toBe(9_900_000);
    expect(balances.find((b) => b.accountId === "acc-jago")?.balance).toBe(3_000_000);
    expect(assets.totalKnownAssets).toBe(12_900_000);
  });

  it("D. Second expense and period summary exclude transfers from income/expenses/cashflow/savings rate", () => {
    const txs = [txIncome, txExpense1, txTransfer, txExpense2];
    const summary = computeAccountingFinancialSummary([bca, jago], txs, [], "2026-12");
    const breakdown = computeExpenseCategoryBreakdown(txs, categories, "2026-12");
    const series = computeMonthlyCashFlowSeries(txs, (m) => m);

    expect(computeAccountBalance(jago, txs).balance).toBe(2_800_000);
    expect(summary.totalKnownAssets).toBe(12_700_000);
    expect(summary.monthlyIncome).toBe(6_000_000);
    expect(summary.monthlyExpenses).toBe(300_000);
    expect(summary.monthlyCashFlow).toBe(5_700_000);
    expect(summary.savingsRate).toBe(95);

    expect(breakdown).toHaveLength(2);
    expect(breakdown.reduce((sum, item) => sum + item.amount, 0)).toBe(300_000);
    expect(series[0]).toMatchObject({
      monthKey: "2026-12",
      income: 6_000_000,
      expenses: 300_000,
      cashFlow: 5_700_000,
    });
  });

  it("E. Investment valuation increases assets without altering income, expense, or cash flow", () => {
    const bibit = makeAccount({
      id: "acc-bibit",
      name: "Bibit",
      accountType: "INVESTMENT",
      institutionName: "Bibit",
      openingBalance: 3_000_000,
      openingBalanceDate: "2026-12-01",
    });

    const txs = [txIncome, txExpense1, txTransfer, txExpense2];

    const calc1 = computeValuationAdjustment(bibit, txs, [], {
      accountId: bibit.id,
      newValue: 3_150_000,
      effectiveDate: "2026-12-05",
      note: "Kenaikan NAV minggu 1",
    });
    expect(calc1).toEqual({
      ok: true,
      previousValue: 3_000_000,
      newValue: 3_150_000,
      amountDelta: 150_000,
      hasSubsequentEntries: false,
    });

    const adj1: AccountAdjustment = {
      id: "adj-1",
      userId: USER_ID,
      accountId: bibit.id,
      adjustmentType: "VALUATION",
      amountDelta: 150_000,
      effectiveDate: "2026-12-05",
      previousValue: 3_000_000,
      newValue: 3_150_000,
      note: "Kenaikan NAV minggu 1",
      createdAt: "2026-12-05T10:00:00Z",
      createdBy: USER_ID,
      deletedAt: null,
    };

    const summaryAfter1 = computeAccountingFinancialSummary(
      [bca, jago, bibit],
      txs,
      [adj1],
      "2026-12"
    );
    expect(computeAccountBalance(bibit, txs, [adj1]).balance).toBe(3_150_000);
    expect(summaryAfter1.totalKnownAssets).toBe(15_850_000);
    expect(summaryAfter1.monthlyIncome).toBe(6_000_000);
    expect(summaryAfter1.monthlyExpenses).toBe(300_000);
    expect(summaryAfter1.monthlyCashFlow).toBe(5_700_000);

    const calc2 = computeValuationAdjustment(bibit, txs, [adj1], {
      accountId: bibit.id,
      newValue: 3_200_000,
      effectiveDate: "2026-12-08",
      note: "Kenaikan NAV minggu 2",
    });
    expect(calc2).toEqual({
      ok: true,
      previousValue: 3_150_000,
      newValue: 3_200_000,
      amountDelta: 50_000,
      hasSubsequentEntries: false,
    });

    const adj2: AccountAdjustment = {
      ...adj1,
      id: "adj-2",
      amountDelta: 50_000,
      effectiveDate: "2026-12-08",
      previousValue: 3_150_000,
      newValue: 3_200_000,
    };

    expect(computeAccountBalance(bibit, txs, [adj1, adj2]).balance).toBe(3_200_000);
  });

  it("E2. Investment valuation handles negative delta and flags backdated entries", () => {
    const bibit = makeAccount({
      id: "acc-bibit",
      accountType: "INVESTMENT",
      openingBalance: 3_000_000,
      openingBalanceDate: "2026-12-01",
    });

    const adjGain: AccountAdjustment = {
      id: "adj-gain",
      userId: USER_ID,
      accountId: bibit.id,
      adjustmentType: "VALUATION",
      amountDelta: 150_000,
      effectiveDate: "2026-12-05",
      previousValue: 3_000_000,
      newValue: 3_150_000,
      note: null,
      createdAt: "2026-12-05T10:00:00Z",
      createdBy: USER_ID,
      deletedAt: null,
    };

    const dropCalc = computeValuationAdjustment(bibit, [], [adjGain], {
      accountId: bibit.id,
      newValue: 2_950_000,
      effectiveDate: "2026-12-08",
    });
    expect(dropCalc).toEqual({
      ok: true,
      previousValue: 3_150_000,
      newValue: 2_950_000,
      amountDelta: -200_000,
      hasSubsequentEntries: false,
    });

    const adjDrop: AccountAdjustment = {
      ...adjGain,
      id: "adj-drop",
      amountDelta: -200_000,
      effectiveDate: "2026-12-08",
      previousValue: 3_150_000,
      newValue: 2_950_000,
    };
    expect(computeAccountBalance(bibit, [], [adjGain, adjDrop]).balance).toBe(2_950_000);

    const backdated = computeValuationAdjustment(bibit, [], [adjGain], {
      accountId: bibit.id,
      newValue: 3_050_000,
      effectiveDate: "2026-12-03",
    });
    expect(backdated).toEqual({
      ok: true,
      previousValue: 3_000_000,
      newValue: 3_050_000,
      amountDelta: 50_000,
      hasSubsequentEntries: true,
    });
  });

  it("F. Soft deletion excludes expense & both sides of transfer, and restore brings them back", () => {
    const deletedExpense: LedgerTransaction = {
      ...txExpense1,
      deletedAt: "2026-12-05T12:00:00Z",
      deletedBy: USER_ID,
      deletionReason: "Duplikat",
    };
    const deletedTransfer: LedgerTransaction = {
      ...txTransfer,
      deletedAt: "2026-12-05T12:05:00Z",
      deletedBy: USER_ID,
    };

    const txsWithDeletes = [txIncome, deletedExpense, deletedTransfer, txExpense2];
    const balances = computeAllAccountBalances([bca, jago], txsWithDeletes);
    const summary = computeAccountingFinancialSummary([bca, jago], txsWithDeletes, [], "2026-12");

    expect(balances.find((b) => b.accountId === "acc-bca")?.balance).toBe(11_000_000);
    expect(balances.find((b) => b.accountId === "acc-jago")?.balance).toBe(1_800_000);
    expect(summary.totalKnownAssets).toBe(12_800_000);
    expect(summary.monthlyExpenses).toBe(200_000);
    expect(summary.transactionCount).toBe(2);

    const restored = [txIncome, txExpense1, txTransfer, txExpense2];
    const restoredSummary = computeAccountingFinancialSummary([bca, jago], restored, [], "2026-12");
    expect(computeAccountBalance(bca, restored).balance).toBe(9_900_000);
    expect(computeAccountBalance(jago, restored).balance).toBe(2_800_000);
    expect(restoredSummary.totalKnownAssets).toBe(12_700_000);
  });

  it("G. Unknown opening balance vs explicit zero and openingBalanceDate cutoff", () => {
    const unknownAcc = makeAccount({
      id: "acc-unknown",
      name: "Cash Dompet",
      accountType: "CASH",
      openingBalance: null,
      openingBalanceDate: null,
    });
    const zeroAcc = makeAccount({
      id: "acc-zero",
      name: "OVO",
      accountType: "E_WALLET",
      openingBalance: 0,
      openingBalanceDate: "2026-12-01",
    });

    const preOpeningTx = makeTx({
      id: "tx-old",
      transactionType: "INCOME",
      amount: 999_000,
      transactionDate: "2026-11-30",
      accountId: "acc-zero",
      categoryId: "cat-salary",
    });
    const onOpeningTx = makeTx({
      id: "tx-on-date",
      transactionType: "INCOME",
      amount: 50_000,
      transactionDate: "2026-12-01",
      accountId: "acc-zero",
      categoryId: "cat-salary",
    });
    const unknownAccTx = makeTx({
      id: "tx-unknown-acc",
      transactionType: "INCOME",
      amount: 250_000,
      transactionDate: "2026-12-02",
      accountId: "acc-unknown",
      categoryId: "cat-salary",
    });

    const unknownView = computeAccountBalance(unknownAcc, [unknownAccTx]);
    const zeroView = computeAccountBalance(zeroAcc, [preOpeningTx, onOpeningTx]);
    const assets = computeTotalKnownAssets([unknownView, zeroView]);

    expect(unknownView.status).toBe("BALANCE_UNKNOWN");
    expect(unknownView.balance).toBeNull();

    expect(zeroView.status).toBe("KNOWN");
    expect(zeroView.balance).toBe(50_000);

    expect(assets).toEqual({
      totalKnownAssets: 50_000,
      hasUnknownBalances: true,
      knownAccountCount: 1,
      unknownAccountCount: 1,
    });
  });

  it("H. Validation rejects invalid amounts, same-account transfers, and mismatched category rules", () => {
    expect(validateMonetaryAmount("")).toMatchObject({ valid: false });
    expect(validateMonetaryAmount("   ")).toMatchObject({ valid: false });
    expect(validateMonetaryAmount(0)).toMatchObject({ valid: false });
    expect(validateMonetaryAmount("0")).toMatchObject({ valid: false });
    expect(validateMonetaryAmount(-50_000)).toMatchObject({ valid: false });
    expect(validateMonetaryAmount("-50000")).toMatchObject({ valid: false });
    expect(validateMonetaryAmount(Number.NaN)).toMatchObject({ valid: false });
    expect(validateMonetaryAmount(Number.POSITIVE_INFINITY)).toMatchObject({ valid: false });
    expect(validateMonetaryAmount("100.000.000")).toMatchObject({ valid: false });
    expect(validateMonetaryAmount("100,50")).toMatchObject({ valid: false });
    expect(validateMonetaryAmount("1e5")).toMatchObject({ valid: false });
    expect(validateMonetaryAmount(100.000000001)).toMatchObject({ valid: false });
    expect(validateMonetaryAmount(MAX_SAFE_MONETARY_AMOUNT + 1)).toMatchObject({ valid: false });

    expect(validateMonetaryAmount("100.50")).toEqual({ valid: true, value: 100.5 });
    expect(validateMonetaryAmount(MAX_SAFE_MONETARY_AMOUNT)).toEqual({
      valid: true,
      value: MAX_SAFE_MONETARY_AMOUNT,
    });

    expect(
      validateAccountInput({
        name: "BCA",
        accountType: "BANK",
        openingBalance: 0,
        openingBalanceDate: null,
      }).valid
    ).toBe(false);
    expect(
      validateAccountInput({
        name: "BCA",
        accountType: "BANK",
        openingBalance: null,
        openingBalanceDate: "2026-12-01",
      }).valid
    ).toBe(false);

    expect(
      validateLedgerTransactionInput(
        {
          transactionType: "TRANSFER",
          amount: 100_000,
          transactionDate: "2026-12-03",
          description: "Self transfer",
          accountId: "acc-bca",
          destinationAccountId: "acc-bca",
          categoryId: null,
        },
        { userId: USER_ID, accounts: [bca, jago], categories }
      ).valid
    ).toBe(false);

    expect(
      validateLedgerTransactionInput(
        {
          transactionType: "TRANSFER",
          amount: 100_000,
          transactionDate: "2026-12-03",
          description: "Invalid categorized transfer",
          accountId: "acc-bca",
          destinationAccountId: "acc-jago",
          categoryId: "cat-food" as unknown as null,
        },
        { userId: USER_ID, accounts: [bca, jago], categories }
      ).valid
    ).toBe(false);

    expect(
      validateLedgerTransactionInput(
        {
          transactionType: "EXPENSE",
          amount: 100_000,
          transactionDate: "2026-12-03",
          description: "Uncategorized expense",
          accountId: "acc-bca",
          destinationAccountId: null,
          categoryId: "",
        },
        { userId: USER_ID, accounts: [bca, jago], categories }
      ).valid
    ).toBe(false);

    expect(
      validateLedgerTransactionInput(
        {
          transactionType: "EXPENSE",
          amount: 100_000,
          transactionDate: "2026-12-03",
          description: "Cross-user attempt",
          accountId: "acc-bca",
          destinationAccountId: null,
          categoryId: "cat-food",
        },
        { userId: OTHER_USER_ID, accounts: [bca, jago], categories }
      ).valid
    ).toBe(false);

    const unknownInvestment = makeAccount({
      id: "acc-inv-unknown",
      accountType: "INVESTMENT",
      openingBalance: null,
      openingBalanceDate: null,
    });
    expect(
      validateValuationUpdateInput(
        {
          accountId: unknownInvestment.id,
          newValue: 1_000_000,
          effectiveDate: "2026-12-05",
        },
        unknownInvestment
      ).valid
    ).toBe(false);
  });
});

describe("Integer-cent arithmetic, savings rate & date helpers", () => {
  it("eliminates IEEE-754 float drift across multi-decimal summations", () => {
    const acc = makeAccount({ openingBalance: 0, openingBalanceDate: "2026-12-01" });
    const txs = [
      makeTx({ id: "t1", transactionType: "INCOME", amount: 0.1, categoryId: "cat-salary" }),
      makeTx({ id: "t2", transactionType: "INCOME", amount: 0.2, categoryId: "cat-salary" }),
      makeTx({ id: "t3", transactionType: "EXPENSE", amount: 0.05, categoryId: "cat-food" }),
    ];

    expect(computePeriodIncome(txs, "2026-12")).toBe(0.3);
    expect(computePeriodExpenses(txs, "2026-12")).toBe(0.05);
    expect(computeNetCashFlow(txs, "2026-12")).toBe(0.25);
    expect(computeAccountBalance(acc, txs).balance).toBe(0.25);
  });

  it("handles zero-income and negative savings rate accurately", () => {
    expect(computeSavingsRate(0, 500_000)).toBeNull();
    expect(computeSavingsRate(0, 0)).toBeNull();
    expect(computeSavingsRate(1_000_000, 1_250_000)).toBe(-25);
  });

  it("validates calendar dates strictly without UTC boundary drift", () => {
    expect(isValidISODate("2026-02-28")).toBe(true);
    expect(isValidISODate("2026-02-29")).toBe(false);
    expect(isValidISODate("2024-02-29")).toBe(true);
    expect(isValidISODate("2026-02-30")).toBe(false);
    expect(isDateInPeriod("2026-12-01", "2026-12")).toBe(true);
    expect(isDateInPeriod("2026-11-30", "2026-12")).toBe(false);
  });
});

describe("Migrated Step 2 Mock Data Integrity & Mathematical Consistency", () => {
  it("has no duplicate IDs and all references point to active owned accounts/categories", () => {
    const accountIds = INITIAL_MOCK_ACCOUNTS.map((a) => a.id);
    const categoryIds = INITIAL_MOCK_CATEGORIES.map((c) => c.id);
    const txIds = INITIAL_MOCK_TRANSACTIONS.map((t) => t.id);
    const adjIds = INITIAL_MOCK_ADJUSTMENTS.map((a) => a.id);

    expect(new Set(accountIds).size).toBe(accountIds.length);
    expect(new Set(categoryIds).size).toBe(categoryIds.length);
    expect(new Set(txIds).size).toBe(txIds.length);
    expect(new Set(adjIds).size).toBe(adjIds.length);

    expect(INITIAL_MOCK_ACCOUNTS.every((a) => a.isActive && a.deletedAt === null)).toBe(true);
    expect(INITIAL_MOCK_CATEGORIES.every((c) => c.isActive)).toBe(true);
  });

  it("reconciles Bibit Reksa Dana chronologically across transfers and valuations", () => {
    const bibit = INITIAL_MOCK_ACCOUNTS.find((a) => a.id === MOCK_ACCOUNT_IDS.bibit)!;

    expect(computeAccountBalance(bibit, INITIAL_MOCK_TRANSACTIONS, [], "2026-07-01").balance).toBe(
      1_000_000
    );
    expect(computeAccountBalance(bibit, INITIAL_MOCK_TRANSACTIONS, [], "2026-07-26").balance).toBe(
      2_000_000
    );
    expect(computeAccountBalance(bibit, INITIAL_MOCK_TRANSACTIONS, [], "2026-09-26").balance).toBe(
      3_000_000
    );
    expect(
      computeAccountBalance(bibit, INITIAL_MOCK_TRANSACTIONS, INITIAL_MOCK_ADJUSTMENTS, "2026-10-31")
        .balance
    ).toBe(3_080_000);
    expect(
      computeAccountBalance(bibit, INITIAL_MOCK_TRANSACTIONS, INITIAL_MOCK_ADJUSTMENTS, "2026-11-28")
        .balance
    ).toBe(4_580_000);
    expect(
      computeAccountBalance(bibit, INITIAL_MOCK_TRANSACTIONS, INITIAL_MOCK_ADJUSTMENTS, "2026-12-05")
        .balance
    ).toBe(4_720_000);
  });

  it("all accounts, categories, adjustments, and transactions share consistent userId and valid references", () => {
    expect(INITIAL_MOCK_ACCOUNTS.length).toBeGreaterThanOrEqual(6);
    expect(INITIAL_MOCK_CATEGORIES.length).toBe(6);

    for (const acc of INITIAL_MOCK_ACCOUNTS) {
      expect(acc.userId).toBe(DEFAULT_USER_ID);
      expect(
        validateAccountInput({
          name: acc.name,
          accountType: acc.accountType,
          institutionName: acc.institutionName,
          openingBalance: acc.openingBalance,
          openingBalanceDate: acc.openingBalanceDate,
          isActive: acc.isActive,
          notes: acc.notes,
        }).valid
      ).toBe(true);
    }

    for (const cat of INITIAL_MOCK_CATEGORIES) {
      expect(cat.userId).toBe(DEFAULT_USER_ID);
      expect(cat.name.toLowerCase()).not.toBe("transfer");
    }

    for (const tx of INITIAL_MOCK_TRANSACTIONS) {
      expect(tx.userId).toBe(DEFAULT_USER_ID);
      expect(tx.paymentMethod?.toLowerCase() ?? "").not.toContain("credit card");
      expect(tx.paymentMethod?.toLowerCase() ?? "").not.toContain("kartu kredit");

      const check = validateLedgerTransactionInput(
        tx.transactionType === "TRANSFER"
          ? {
              transactionType: "TRANSFER",
              amount: tx.amount,
              transactionDate: tx.transactionDate,
              description: tx.description,
              accountId: tx.accountId,
              destinationAccountId: tx.destinationAccountId ?? "",
              categoryId: null,
              paymentMethod: tx.paymentMethod,
              notes: tx.notes,
            }
          : {
              transactionType: tx.transactionType,
              amount: tx.amount,
              transactionDate: tx.transactionDate,
              description: tx.description,
              accountId: tx.accountId,
              destinationAccountId: null,
              categoryId: tx.categoryId ?? "",
              paymentMethod: tx.paymentMethod,
              notes: tx.notes,
            },
        {
          userId: DEFAULT_USER_ID,
          accounts: INITIAL_MOCK_ACCOUNTS,
          categories: INITIAL_MOCK_CATEGORIES,
        }
      );
      expect(check).toEqual({ valid: true });
    }
  });

  it("computes consistent balances, unknown cash status, and December 2026 summaries excluding transfers & valuations", () => {
    const balances = computeAllAccountBalances(
      INITIAL_MOCK_ACCOUNTS,
      INITIAL_MOCK_TRANSACTIONS,
      INITIAL_MOCK_ADJUSTMENTS
    );
    const summary = computeAccountingFinancialSummary(
      INITIAL_MOCK_ACCOUNTS,
      INITIAL_MOCK_TRANSACTIONS,
      INITIAL_MOCK_ADJUSTMENTS,
      CURRENT_MONTH_KEY
    );

    const byId = new Map(balances.map((b) => [b.accountId, b]));

    expect(byId.get(MOCK_ACCOUNT_IDS.bca)?.balance).toBe(10_750_000);
    expect(byId.get(MOCK_ACCOUNT_IDS.mandiri)?.balance).toBe(3_550_000);
    expect(byId.get(MOCK_ACCOUNT_IDS.jago)?.balance).toBe(4_250_000);
    expect(byId.get(MOCK_ACCOUNT_IDS.gopay)?.balance).toBe(370_000);
    expect(byId.get(MOCK_ACCOUNT_IDS.ovo)?.balance).toBe(280_000);
    expect(byId.get(MOCK_ACCOUNT_IDS.bibit)?.balance).toBe(4_720_000);
    expect(byId.get(MOCK_ACCOUNT_IDS.cash)).toMatchObject({
      status: "BALANCE_UNKNOWN",
      balance: null,
    });

    expect(summary).toEqual({
      totalKnownAssets: 23_920_000,
      hasUnknownBalances: true,
      knownAccountCount: 6,
      unknownAccountCount: 1,
      monthlyIncome: 6_500_000,
      monthlyExpenses: 3_000_000,
      monthlyCashFlow: 3_500_000,
      savingsRate: 54,
      transactionCount: 43,
    });
  });
});
