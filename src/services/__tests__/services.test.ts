import { beforeEach, describe, expect, it } from "vitest";
import {
  DEFAULT_USER_ID,
  MOCK_ACCOUNT_IDS,
  MOCK_CATEGORY_IDS,
} from "../../data/mockData";
import { computeAccountBalance, computeAccountingFinancialSummary } from "../../domain/accounting";
import { MockAccountService } from "../accountService";
import { MockAccountAdjustmentService } from "../adjustmentService";
import { MockCategoryService } from "../categoryService";
import { MockTransactionService } from "../transactionService";

describe("Async Mock Services (Step 2)", () => {
  let accSvc: MockAccountService;
  let catSvc: MockCategoryService;
  let adjSvc: MockAccountAdjustmentService;
  let txSvc: MockTransactionService;

  beforeEach(() => {
    accSvc = new MockAccountService();
    catSvc = new MockCategoryService();
    adjSvc = new MockAccountAdjustmentService();
    txSvc = new MockTransactionService();
  });

  it("MockAccountService supports async list, create with unknown balance, update, and soft archive", async () => {
    const initial = await accSvc.list();
    expect(initial).toHaveLength(7);

    const created = await accSvc.create({
      name: "SeaBank",
      accountType: "BANK",
      institutionName: "SeaBank Indonesia",
      openingBalance: null,
      openingBalanceDate: null,
    });
    expect(created.openingBalance).toBeNull();
    expect(created.deletedAt).toBeNull();

    const updated = await accSvc.update(created.id, {
      name: "SeaBank Tabungan",
      accountType: "BANK",
      institutionName: "SeaBank Indonesia",
      openingBalance: 0,
      openingBalanceDate: "2026-12-01",
    });
    expect(updated.openingBalance).toBe(0);
    expect(updated.openingBalanceDate).toBe("2026-12-01");

    const archived = await accSvc.deactivate(created.id);
    expect(archived.isActive).toBe(false);
    expect(archived.deletedAt).toBeNull();

    const activeList = await accSvc.list();
    expect(activeList.some((a) => a.id === created.id)).toBe(false);
  });

  it("MockCategoryService enforces case-insensitive uniqueness per user and type", async () => {
    const created = await catSvc.create("Kesehatan", "EXPENSE");
    expect(created.name).toBe("Kesehatan");

    await expect(catSvc.create("kesehatan", "EXPENSE")).rejects.toThrow();
    // Same name under INCOME type is allowed
    const incomeSameName = await catSvc.create("Kesehatan", "INCOME");
    expect(incomeSameName.categoryType).toBe("INCOME");
  });

  it("MockTransactionService validates writes, handles atomic transfer soft-delete & restore", async () => {
    const accounts = await accSvc.list();
    const categories = await catSvc.list();

    // Reject invalid transfer to same account
    await expect(
      txSvc.create(
        {
          transactionType: "TRANSFER",
          amount: 100_000,
          transactionDate: "2026-12-08",
          description: "Invalid self transfer",
          accountId: MOCK_ACCOUNT_IDS.bca,
          destinationAccountId: MOCK_ACCOUNT_IDS.bca,
          categoryId: null,
        },
        { userId: DEFAULT_USER_ID, accounts, categories }
      )
    ).rejects.toThrow();

    // Create valid atomic transfer BCA -> Jago Rp500.000
    const createdTransfer = await txSvc.create(
      {
        transactionType: "TRANSFER",
        amount: 500_000,
        transactionDate: "2026-12-08",
        description: "Pindah ke Jago",
        accountId: MOCK_ACCOUNT_IDS.bca,
        destinationAccountId: MOCK_ACCOUNT_IDS.jago,
        categoryId: null,
      },
      { userId: DEFAULT_USER_ID, accounts, categories }
    );

    const txsAfterCreate = await txSvc.list();
    const adjustments = await adjSvc.list();
    const bcaAcc = accounts.find((a) => a.id === MOCK_ACCOUNT_IDS.bca)!;
    const jagoAcc = accounts.find((a) => a.id === MOCK_ACCOUNT_IDS.jago)!;

    expect(computeAccountBalance(bcaAcc, txsAfterCreate, adjustments).balance).toBe(10_250_000);
    expect(computeAccountBalance(jagoAcc, txsAfterCreate, adjustments).balance).toBe(4_750_000);

    // Total assets and cash flow remain unaffected by transfer
    const summaryAfterCreate = computeAccountingFinancialSummary(
      accounts,
      txsAfterCreate,
      adjustments,
      "2026-12"
    );
    expect(summaryAfterCreate.totalKnownAssets).toBe(23_920_000);
    expect(summaryAfterCreate.monthlyIncome).toBe(6_500_000);
    expect(summaryAfterCreate.monthlyExpenses).toBe(3_000_000);

    // Soft-delete reverses both sides atomically
    const softDeleted = await txSvc.softDelete(createdTransfer.id, "Uji pembatalan transfer");
    expect(softDeleted.deletedAt).not.toBeNull();
    expect(softDeleted.deletionReason).toBe("Uji pembatalan transfer");

    const activeOnly = await txSvc.list();
    expect(computeAccountBalance(bcaAcc, activeOnly, adjustments).balance).toBe(10_750_000);
    expect(computeAccountBalance(jagoAcc, activeOnly, adjustments).balance).toBe(4_250_000);

    // Restore brings both sides back atomically
    const restored = await txSvc.restore(createdTransfer.id, {
      userId: DEFAULT_USER_ID,
      accounts,
      categories,
    });
    expect(restored.deletedAt).toBeNull();

    const activeAfterRestore = await txSvc.list();
    expect(computeAccountBalance(bcaAcc, activeAfterRestore, adjustments).balance).toBe(10_250_000);
    expect(computeAccountBalance(jagoAcc, activeAfterRestore, adjustments).balance).toBe(4_750_000);

    // Verify income/expense creation works via service
    const expense = await txSvc.create(
      {
        transactionType: "EXPENSE",
        amount: 50_000,
        transactionDate: "2026-12-08",
        description: "Kopi sore",
        accountId: MOCK_ACCOUNT_IDS.gopay,
        destinationAccountId: null,
        categoryId: MOCK_CATEGORY_IDS.food,
      },
      { userId: DEFAULT_USER_ID, accounts, categories }
    );
    expect(expense.categoryName).toBe("Makanan & Minuman");
  });

  it("MockAccountAdjustmentService records valuation and preserves hasSubsequentEntries flag", async () => {
    const accounts = await accSvc.list();
    const transactions = await txSvc.list();
    const bibitAcc = accounts.find((a) => a.id === MOCK_ACCOUNT_IDS.bibit)!;

    // Sequential update after 2026-12-05 -> no subsequent entries
    const forward = await adjSvc.recordValuation(
      {
        accountId: bibitAcc.id,
        newValue: 4_800_000,
        effectiveDate: "2026-12-08",
        note: "Valuasi Desember minggu 2",
      },
      { account: bibitAcc, transactions }
    );
    expect(forward.adjustment.previousValue).toBe(4_720_000);
    expect(forward.adjustment.amountDelta).toBe(80_000);
    expect(forward.hasSubsequentEntries).toBe(false);

    // Backdated update before 2026-12-05 -> preview flags hasSubsequentEntries = true and recordValuation blocks save
    const backdatedPreview = await adjSvc.previewValuation(
      {
        accountId: bibitAcc.id,
        newValue: 3_100_000,
        effectiveDate: "2026-11-15",
        note: "Valuasi historis",
      },
      { account: bibitAcc, transactions }
    );
    expect(backdatedPreview.ok).toBe(true);
    if (backdatedPreview.ok) {
      expect(backdatedPreview.hasSubsequentEntries).toBe(true);
      expect(backdatedPreview.previousValue).toBe(3_080_000);
      expect(backdatedPreview.amountDelta).toBe(20_000);
    }

    await expect(
      adjSvc.recordValuation(
        {
          accountId: bibitAcc.id,
          newValue: 3_100_000,
          effectiveDate: "2026-11-15",
          note: "Valuasi historis",
        },
        { account: bibitAcc, transactions }
      )
    ).rejects.toThrow();
  });
});
