import { describe, expect, it } from "vitest";
import {
  DEFAULT_USER_ID,
  MOCK_ACCOUNT_IDS,
  MOCK_CATEGORY_IDS,
} from "../../data/mockData";
import {
  computeAccountBalance,
  computeAccountingFinancialSummary,
  computeTotalKnownAssets,
} from "../../domain/accounting";
import { MockAccountService } from "../accountService";
import { MockAccountAdjustmentService } from "../adjustmentService";
import { MockCategoryService } from "../categoryService";
import { MockTransactionService } from "../transactionService";

describe("Step 3 — Account Management & Valuation Service Tests", () => {
  it("1-4. handles known opening balance, null unknown balance, explicit Rp0 opening balance, and pair validation", async () => {
    const accSvc = new MockAccountService();

    // 1. Account with positive known opening balance
    const knownAcc = await accSvc.create({
      name: "Tabungan Pendidikan",
      accountType: "BANK",
      institutionName: "BCA",
      openingBalance: 5_000_000,
      openingBalanceDate: "2026-12-01",
      notes: "Rekening khusus",
    });
    const knownView = computeAccountBalance(knownAcc, [], []);
    expect(knownView.status).toBe("KNOWN");
    expect(knownView.balance).toBe(5_000_000);

    // 2. Account without opening balance (null -> BALANCE_UNKNOWN, never Rp0)
    const unknownAcc = await accSvc.create({
      name: "Dompet Tunai Cadangan",
      accountType: "CASH",
      openingBalance: null,
      openingBalanceDate: null,
    });
    const unknownView = computeAccountBalance(unknownAcc, [], []);
    expect(unknownView.status).toBe("BALANCE_UNKNOWN");
    expect(unknownView.balance).toBeNull();

    // Unknown account must not contribute 0 or inflate/alter total known assets
    const totalAssets = computeTotalKnownAssets([knownView, unknownView]);
    expect(totalAssets.totalKnownAssets).toBe(5_000_000);
    expect(totalAssets.hasUnknownBalances).toBe(true);
    expect(totalAssets.knownAccountCount).toBe(1);
    expect(totalAssets.unknownAccountCount).toBe(1);

    // 3. Account with explicit Rp0 opening balance + date -> KNOWN
    const zeroAcc = await accSvc.create({
      name: "GoPay Baru",
      accountType: "E_WALLET",
      openingBalance: 0,
      openingBalanceDate: "2026-12-01",
    });
    const zeroView = computeAccountBalance(zeroAcc, [], []);
    expect(zeroView.status).toBe("KNOWN");
    expect(zeroView.balance).toBe(0);

    // 4. Rejects unpaired openingBalance and openingBalanceDate
    await expect(
      accSvc.create({
        name: "Tidak Valid A",
        accountType: "CASH",
        openingBalance: 100_000,
        openingBalanceDate: null,
      })
    ).rejects.toThrow();

    await expect(
      accSvc.create({
        name: "Tidak Valid B",
        accountType: "CASH",
        openingBalance: null,
        openingBalanceDate: "2026-12-01",
      })
    ).rejects.toThrow();
  });

  it("5-6. updates account metadata and locks opening balance / account type when history exists", async () => {
    const accSvc = new MockAccountService();
    const txSvc = new MockTransactionService();
    const adjSvc = new MockAccountAdjustmentService();

    const accounts = await accSvc.list({ includeInactive: true });
    const transactions = await txSvc.list();
    const adjustments = await adjSvc.list();

    // Bibit (INVESTMENT) has both transactions and valuation adjustments
    const bibit = accounts.find((acc) => acc.id === MOCK_ACCOUNT_IDS.bibit);
    expect(bibit).toBeDefined();
    if (!bibit) return;

    // 5. Updating metadata (name, institutionName, notes) succeeds when opening fields stay unchanged
    const updatedMeta = await accSvc.update(
      bibit.id,
      {
        name: "Bibit Reksa Dana Utama",
        accountType: bibit.accountType,
        institutionName: "Bibit",
        openingBalance: bibit.openingBalance,
        openingBalanceDate: bibit.openingBalanceDate,
        isActive: bibit.isActive,
        notes: "Portofolio jangka panjang diperbarui",
      },
      { transactions, adjustments }
    );
    expect(updatedMeta.name).toBe("Bibit Reksa Dana Utama");
    expect(updatedMeta.notes).toBe("Portofolio jangka panjang diperbarui");

    // 6a. Changing opening balance when active transactions exist is rejected
    await expect(
      accSvc.update(
        bibit.id,
        {
          name: updatedMeta.name,
          accountType: updatedMeta.accountType,
          institutionName: updatedMeta.institutionName,
          openingBalance: 9_999_999,
          openingBalanceDate: updatedMeta.openingBalanceDate,
          isActive: updatedMeta.isActive,
          notes: updatedMeta.notes,
        },
        { transactions, adjustments }
      )
    ).rejects.toThrow();

    // 6b. Changing accountType away from INVESTMENT when VALUATION adjustments exist is rejected
    await expect(
      accSvc.update(
        bibit.id,
        {
          name: updatedMeta.name,
          accountType: "BANK",
          institutionName: updatedMeta.institutionName,
          openingBalance: updatedMeta.openingBalance,
          openingBalanceDate: updatedMeta.openingBalanceDate,
          isActive: updatedMeta.isActive,
          notes: updatedMeta.notes,
        },
        { transactions, adjustments }
      )
    ).rejects.toThrow();
  });

  it("7-8. deactivates and reactivates accounts non-destructively while blocking new transactions", async () => {
    const accSvc = new MockAccountService();
    const txSvc = new MockTransactionService();
    const catSvc = new MockCategoryService();

    const accountsBefore = await accSvc.list({ includeInactive: true });
    const categories = await catSvc.list({ includeInactive: true });
    const transactionsBefore = await txSvc.list();
    const adjustments: never[] = [];

    const bca = accountsBefore.find((acc) => acc.id === MOCK_ACCOUNT_IDS.bca);
    expect(bca).toBeDefined();
    if (!bca) return;

    const balanceBefore = computeAccountBalance(bca, transactionsBefore, adjustments);

    // 7. Deactivate without setting deletedAt
    const deactivated = await accSvc.deactivate(bca.id);
    expect(deactivated.isActive).toBe(false);
    expect(deactivated.deletedAt).toBeNull();

    const activeOnly = await accSvc.list({ includeInactive: false });
    expect(activeOnly.some((acc) => acc.id === bca.id)).toBe(false);

    const withInactive = await accSvc.list({ includeInactive: true });
    expect(withInactive.some((acc) => acc.id === bca.id)).toBe(true);

    // 8. Inactive account cannot be used in new transactions
    await expect(
      txSvc.create(
        {
          transactionType: "EXPENSE",
          amount: 50_000,
          transactionDate: "2026-12-20",
          description: "Transaksi ke rekening nonaktif",
          accountId: bca.id,
          categoryId: MOCK_CATEGORY_IDS.food,
        },
        { userId: DEFAULT_USER_ID, accounts: withInactive, categories }
      )
    ).rejects.toThrow();

    // Historical transactions & computed balance remain intact while inactive
    const balanceWhileInactive = computeAccountBalance(
      deactivated,
      transactionsBefore,
      adjustments
    );
    expect(balanceWhileInactive.balance).toBe(balanceBefore.balance);
    expect(balanceWhileInactive.status).toBe(balanceBefore.status);

    // Reactivate restores usability
    const reactivated = await accSvc.reactivate(bca.id);
    expect(reactivated.isActive).toBe(true);
    expect(reactivated.deletedAt).toBeNull();
  });

  it("9-12. computes investment valuation from historical value, preserves income/expense, treats transfer contributions properly, and blocks backdated entries", async () => {
    const accSvc = new MockAccountService();
    const txSvc = new MockTransactionService();
    const adjSvc = new MockAccountAdjustmentService();

    const accounts = await accSvc.list({ includeInactive: true });
    let transactions = await txSvc.list();
    const adjInitial = await adjSvc.list();
    const bibit = accounts.find((acc) => acc.id === MOCK_ACCOUNT_IDS.bibit);
    const bca = accounts.find((acc) => acc.id === MOCK_ACCOUNT_IDS.bca);
    expect(bibit).toBeDefined();
    expect(bca).toBeDefined();
    if (!bibit || !bca) return;

    const decSummaryBefore = computeAccountingFinancialSummary(
      accounts,
      transactions,
      adjInitial,
      "2026-12"
    );

    // 11. Transfer contribution to investment increases Bibit balance without changing expense total
    const transfer = await txSvc.create(
      {
        transactionType: "TRANSFER",
        amount: 500_000,
        transactionDate: "2026-12-20",
        description: "Setor investasi bulanan",
        accountId: bca.id,
        destinationAccountId: bibit.id,
        categoryId: null,
      },
      { userId: DEFAULT_USER_ID, accounts, categories: [] }
    );
    transactions = [transfer, ...transactions];

    const decSummaryAfterTransfer = computeAccountingFinancialSummary(
      accounts,
      transactions,
      adjInitial,
      "2026-12"
    );
    expect(decSummaryAfterTransfer.monthlyExpenses).toBe(decSummaryBefore.monthlyExpenses);
    expect(decSummaryAfterTransfer.monthlyIncome).toBe(decSummaryBefore.monthlyIncome);

    // 9. Latest valuation uses current balance as of effectiveDate (including the 500k transfer)
    const currentBibitView = computeAccountBalance(bibit, transactions, adjInitial);
    expect(currentBibitView.balance).not.toBeNull();

    const preview = await adjSvc.previewValuation(
      {
        accountId: bibit.id,
        newValue: (currentBibitView.balance ?? 0) + 150_000,
        effectiveDate: "2026-12-25",
        note: "Imbal hasil Desember",
      },
      { account: bibit, transactions }
    );
    expect(preview.ok).toBe(true);
    if (preview.ok) {
      expect(preview.hasSubsequentEntries).toBe(false);
      expect(preview.previousValue).toBe(currentBibitView.balance);
      expect(preview.amountDelta).toBe(150_000);
    }

    const recorded = await adjSvc.recordValuation(
      {
        accountId: bibit.id,
        newValue: (currentBibitView.balance ?? 0) + 150_000,
        effectiveDate: "2026-12-25",
        note: "Imbal hasil Desember",
      },
      { account: bibit, transactions }
    );
    expect(recorded.adjustment.amountDelta).toBe(150_000);

    // 10. Valuation adjustment does not affect income/expense/cashflow totals
    const adjAfter = await adjSvc.list();
    const decSummaryAfterValuation = computeAccountingFinancialSummary(
      accounts,
      transactions,
      adjAfter,
      "2026-12"
    );
    expect(decSummaryAfterValuation.monthlyIncome).toBe(decSummaryAfterTransfer.monthlyIncome);
    expect(decSummaryAfterValuation.monthlyExpenses).toBe(decSummaryAfterTransfer.monthlyExpenses);
    expect(decSummaryAfterValuation.monthlyCashFlow).toBe(decSummaryAfterTransfer.monthlyCashFlow);

    // 12. Backdated valuation triggers warning in previewValuation and is blocked by recordValuation
    const backdatedPreview = await adjSvc.previewValuation(
      {
        accountId: bibit.id,
        newValue: 3_125_000,
        effectiveDate: "2026-12-10",
        note: "Koreksi mundur",
      },
      { account: bibit, transactions }
    );
    expect(backdatedPreview.ok).toBe(true);
    if (backdatedPreview.ok) {
      expect(backdatedPreview.hasSubsequentEntries).toBe(true);
    }

    await expect(
      adjSvc.recordValuation(
        {
          accountId: bibit.id,
          newValue: 3_125_000,
          effectiveDate: "2026-12-10",
          note: "Koreksi mundur",
        },
        { account: bibit, transactions }
      )
    ).rejects.toThrow();
  });
});
