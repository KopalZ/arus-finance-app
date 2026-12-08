import { describe, expect, it } from "vitest";
import {
  DEFAULT_USER_ID,
  MOCK_ACCOUNT_IDS,
  MOCK_CATEGORY_IDS,
} from "../../data/mockData";
import {
  computeExpenseCategoryBreakdown,
  computePeriodExpenses,
  generateAccountingReportInsights,
} from "../../domain/accounting";
import type { CategoryType, LedgerTransactionInput } from "../../types/transaction";
import { MockAccountService } from "../accountService";
import { MockCategoryService } from "../categoryService";
import { MockTransactionService } from "../transactionService";

describe("Step 4 — Category Management & Ledger Integration Tests", () => {
  it("1-5. creates INCOME and EXPENSE categories, trims whitespace, rejects empty/TRANSFER, rejects case-insensitive same-type duplicates, and allows cross-type same name", async () => {
    const catSvc = new MockCategoryService();

    // 1. Create INCOME category (with surrounding whitespace trimmed)
    const bonus = await catSvc.create("  Bonus Tahunan  ", "INCOME");
    expect(bonus.name).toBe("Bonus Tahunan");
    expect(bonus.categoryType).toBe("INCOME");
    expect(bonus.isActive).toBe(true);

    // 2. Create EXPENSE category
    const health = await catSvc.create("Kesehatan", "EXPENSE");
    expect(health.name).toBe("Kesehatan");
    expect(health.categoryType).toBe("EXPENSE");

    // 3. Reject empty / whitespace-only names
    await expect(catSvc.create("", "EXPENSE")).rejects.toThrow();
    await expect(catSvc.create("   ", "INCOME")).rejects.toThrow();
    await expect(catSvc.update(health.id, "   ")).rejects.toThrow();

    // Reject invalid TRANSFER categoryType even if passed via runtime cast
    await expect(
      catSvc.create("Transfer Internal", "TRANSFER" as unknown as CategoryType)
    ).rejects.toThrow();

    // 4. Reject case-insensitive duplicate within the same type (defaults & newly created)
    await expect(catSvc.create("gaji", "INCOME")).rejects.toThrow();
    await expect(catSvc.create("BONUS TAHUNAN", "INCOME")).rejects.toThrow();
    await expect(catSvc.create("kesehatan", "EXPENSE")).rejects.toThrow();

    // Reject renaming into an existing case-insensitive duplicate of the same type
    await expect(catSvc.update(health.id, "belanja")).rejects.toThrow();

    // 5. Allow identical name in the opposite category type
    const crossType = await catSvc.create("Bonus Tahunan", "EXPENSE");
    expect(crossType.name).toBe("Bonus Tahunan");
    expect(crossType.categoryType).toBe("EXPENSE");
  });

  it("6. renames a category while preserving category ID and keeping historical transactions intact", async () => {
    const catSvc = new MockCategoryService();
    const txSvc = new MockTransactionService();

    const txsBefore = await txSvc.list();
    const foodTxsBefore = txsBefore.filter((tx) => tx.categoryId === MOCK_CATEGORY_IDS.food);
    expect(foodTxsBefore.length).toBeGreaterThan(0);

    const renamed = await catSvc.update(MOCK_CATEGORY_IDS.food, "  Kuliner & Kopi  ");
    expect(renamed.id).toBe(MOCK_CATEGORY_IDS.food);
    expect(renamed.name).toBe("Kuliner & Kopi");

    // Historical transactions still carry the exact same categoryId untouched
    const txsAfter = await txSvc.list();
    const foodTxsAfter = txsAfter.filter((tx) => tx.categoryId === MOCK_CATEGORY_IDS.food);
    expect(foodTxsAfter).toHaveLength(foodTxsBefore.length);

    // Expense breakdown resolves the updated name dynamically via categoryId without mutating ledger rows
    const categories = await catSvc.list({ includeInactive: true });
    const breakdown = computeExpenseCategoryBreakdown(txsAfter, categories, "2026-12");
    const kulinerRow = breakdown.find((item) => item.categoryId === MOCK_CATEGORY_IDS.food);
    expect(kulinerRow?.categoryName).toBe("Kuliner & Kopi");
  });

  it("7-11. deactivates category non-destructively, blocks new transactions, preserves historical references/reports, and allows reactivation", async () => {
    const accSvc = new MockAccountService();
    const catSvc = new MockCategoryService();
    const txSvc = new MockTransactionService();

    const accounts = await accSvc.list({ includeInactive: true });
    const txsInitial = await txSvc.list();
    const decExpensesBefore = computePeriodExpenses(txsInitial, "2026-12");

    // Verify Shopping category has historical December expense entries
    const categoriesBefore = await catSvc.list({ includeInactive: true });
    const breakdownBefore = computeExpenseCategoryBreakdown(
      txsInitial,
      categoriesBefore,
      "2026-12"
    );
    const shoppingBefore = breakdownBefore.find(
      (item) => item.categoryId === MOCK_CATEGORY_IDS.shopping
    );
    expect(shoppingBefore).toBeDefined();
    expect((shoppingBefore?.amount ?? 0) > 0).toBe(true);

    // 7. Deactivate category (not hard deleted)
    const deactivated = await catSvc.deactivate(MOCK_CATEGORY_IDS.shopping);
    expect(deactivated.id).toBe(MOCK_CATEGORY_IDS.shopping);
    expect(deactivated.isActive).toBe(false);

    const activeCategories = await catSvc.list({ includeInactive: false });
    expect(activeCategories.some((c) => c.id === MOCK_CATEGORY_IDS.shopping)).toBe(false);

    const allCategories = await catSvc.list({ includeInactive: true });
    expect(allCategories.some((c) => c.id === MOCK_CATEGORY_IDS.shopping)).toBe(true);

    // Duplicate check also blocks creating a new shadowed category with same case-insensitive name
    await expect(catSvc.create("belanja", "EXPENSE")).rejects.toThrow();

    // 8. Inactive category cannot be used for NEW transactions
    await expect(
      txSvc.create(
        {
          transactionType: "EXPENSE",
          amount: 120_000,
          transactionDate: "2026-12-21",
          description: "Pembelian dengan kategori nonaktif",
          accountId: MOCK_ACCOUNT_IDS.bca,
          destinationAccountId: null,
          categoryId: MOCK_CATEGORY_IDS.shopping,
        },
        { userId: DEFAULT_USER_ID, accounts, categories: allCategories }
      )
    ).rejects.toThrow();

    // 9. Historical transactions preserve the inactive categoryId (and editing description preserves it)
    const historicalShoppingTx = txsInitial.find(
      (tx) => tx.categoryId === MOCK_CATEGORY_IDS.shopping && tx.deletedAt === null
    );
    expect(historicalShoppingTx).toBeDefined();
    if (
      historicalShoppingTx &&
      historicalShoppingTx.transactionType === "EXPENSE" &&
      historicalShoppingTx.categoryId !== null
    ) {
      const editedHistorical = await txSvc.update(
        historicalShoppingTx.id,
        {
          transactionType: "EXPENSE",
          amount: historicalShoppingTx.amount,
          transactionDate: historicalShoppingTx.transactionDate,
          description: `${historicalShoppingTx.description} (catatan diperbarui)`,
          accountId: historicalShoppingTx.accountId,
          destinationAccountId: null,
          categoryId: historicalShoppingTx.categoryId,
        },
        { userId: DEFAULT_USER_ID, accounts, categories: allCategories }
      );
      expect(editedHistorical.categoryId).toBe(MOCK_CATEGORY_IDS.shopping);
    }

    // 10. Historical period expenses, breakdown, and report insights still include deactivated category totals & name
    const txsAfter = await txSvc.list();
    const decExpensesAfter = computePeriodExpenses(txsAfter, "2026-12");
    expect(decExpensesAfter).toBe(decExpensesBefore);

    const breakdownAfter = computeExpenseCategoryBreakdown(txsAfter, allCategories, "2026-12");
    const shoppingAfter = breakdownAfter.find(
      (item) => item.categoryId === MOCK_CATEGORY_IDS.shopping
    );
    expect(shoppingAfter?.categoryName).toBe("Belanja");
    expect(shoppingAfter?.amount).toBe(shoppingBefore?.amount);

    const insights = generateAccountingReportInsights(txsAfter, allCategories, "2026-12", {
      formatAmount: (v) => `Rp${v}`,
      formatDate: (d) => d,
      formatPeriodLabel: (p) => p,
    });
    expect(insights.length).toBeGreaterThan(0);

    // 11. Reactivating category restores it for new transactions
    const reactivated = await catSvc.reactivate(MOCK_CATEGORY_IDS.shopping);
    expect(reactivated.isActive).toBe(true);

    const allAfterReactivate = await catSvc.list({ includeInactive: true });
    const newTx = await txSvc.create(
      {
        transactionType: "EXPENSE",
        amount: 75_000,
        transactionDate: "2026-12-22",
        description: "Belanja setelah aktif kembali",
        accountId: MOCK_ACCOUNT_IDS.bca,
        destinationAccountId: null,
        categoryId: MOCK_CATEGORY_IDS.shopping,
      },
      { userId: DEFAULT_USER_ID, accounts, categories: allAfterReactivate }
    );
    expect(newTx.categoryId).toBe(MOCK_CATEGORY_IDS.shopping);
  });

  it("12. ensures TRANSFER transactions have null categoryId and rejects assigning a category to transfers", async () => {
    const accSvc = new MockAccountService();
    const catSvc = new MockCategoryService();
    const txSvc = new MockTransactionService();

    const accounts = await accSvc.list();
    const categories = await catSvc.list();

    // Transfer with categoryId: null succeeds
    const validTransfer = await txSvc.create(
      {
        transactionType: "TRANSFER",
        amount: 250_000,
        transactionDate: "2026-12-18",
        description: "Transfer tanpa kategori",
        accountId: MOCK_ACCOUNT_IDS.bca,
        destinationAccountId: MOCK_ACCOUNT_IDS.gopay,
        categoryId: null,
      },
      { userId: DEFAULT_USER_ID, accounts, categories }
    );
    expect(validTransfer.categoryId).toBeNull();
    expect(validTransfer.categoryName).toBeNull();

    // Transfer with a non-null categoryId is rejected by validation
    await expect(
      txSvc.create(
        {
          transactionType: "TRANSFER",
          amount: 250_000,
          transactionDate: "2026-12-18",
          description: "Transfer tidak valid berkategori",
          accountId: MOCK_ACCOUNT_IDS.bca,
          destinationAccountId: MOCK_ACCOUNT_IDS.gopay,
          categoryId: MOCK_CATEGORY_IDS.food,
        } as unknown as LedgerTransactionInput,
        { userId: DEFAULT_USER_ID, accounts, categories }
      )
    ).rejects.toThrow();
  });
});
