import { describe, expect, it } from "vitest";
import {
  buildAnonymizedFinancialSnapshot,
  maskSensitiveDigits,
} from "../advisorContext";
import {
  AiAdvisorError,
  MockAiAdvisorService,
  mapAiAdvisorHttpError,
} from "../../services/aiAdvisorService";
import type { Account } from "../../types/account";
import type { Category, LedgerTransaction } from "../../types/transaction";

const SECRET_USER_ID = "secret-user-uuid-999999999";
const SECRET_ACCOUNT_NUMBER = "1234567890123";

const SAMPLE_ACCOUNTS: Account[] = [
  {
    id: "acc-bank-01",
    userId: SECRET_USER_ID,
    name: "Rekening Pribadi 1234567890123",
    accountType: "BANK",
    institutionName: "Bank Contoh",
    currency: "IDR",
    openingBalance: 5_000_000,
    openingBalanceDate: "2026-11-01",
    isActive: true,
    notes: "milik pribadi email rahasia@contoh.id",
    createdAt: "2026-11-01T00:00:00Z",
    updatedAt: "2026-11-01T00:00:00Z",
  },
  {
    id: "acc-unknown-01",
    userId: SECRET_USER_ID,
    name: "Dompet Tunai Lama",
    accountType: "CASH",
    institutionName: null,
    currency: "IDR",
    openingBalance: null,
    openingBalanceDate: null,
    isActive: true,
    notes: null,
    createdAt: "2026-11-01T00:00:00Z",
    updatedAt: "2026-11-01T00:00:00Z",
  },
];

const SAMPLE_CATEGORIES: Category[] = [
  {
    id: "cat-inc",
    userId: SECRET_USER_ID,
    name: "Gaji",
    categoryType: "INCOME",
    isDefault: true,
    isActive: true,
    createdAt: "2026-11-01T00:00:00Z",
    updatedAt: "2026-11-01T00:00:00Z",
  },
  {
    id: "cat-food",
    userId: SECRET_USER_ID,
    name: "Makanan & Minuman",
    categoryType: "EXPENSE",
    isDefault: true,
    isActive: true,
    createdAt: "2026-11-01T00:00:00Z",
    updatedAt: "2026-11-01T00:00:00Z",
  },
  {
    id: "cat-bill",
    userId: SECRET_USER_ID,
    name: "Tagihan",
    categoryType: "EXPENSE",
    isDefault: true,
    isActive: true,
    createdAt: "2026-11-01T00:00:00Z",
    updatedAt: "2026-11-01T00:00:00Z",
  },
];

const SAMPLE_TRANSACTIONS: LedgerTransaction[] = [
  {
    id: "tx-prev-1",
    userId: SECRET_USER_ID,
    transactionType: "EXPENSE",
    amount: 400_000,
    transactionDate: "2026-11-15",
    description: "Belanja bulan lalu",
    accountId: "acc-bank-01",
    destinationAccountId: null,
    categoryId: "cat-food",
    sourceType: "MANUAL",
    createdAt: "2026-11-15T10:00:00Z",
    updatedAt: "2026-11-15T10:00:00Z",
    deletedAt: null,
    deletedBy: null,
  },
  {
    id: "tx-curr-1",
    userId: SECRET_USER_ID,
    transactionType: "INCOME",
    amount: 6_000_000,
    transactionDate: "2026-12-01",
    description: "Gaji dari payroll ref 987654321012",
    accountId: "acc-bank-01",
    destinationAccountId: null,
    categoryId: "cat-inc",
    sourceType: "MANUAL",
    createdAt: "2026-12-01T09:00:00Z",
    updatedAt: "2026-12-01T09:00:00Z",
    deletedAt: null,
    deletedBy: null,
  },
  {
    id: "tx-curr-2",
    userId: SECRET_USER_ID,
    transactionType: "EXPENSE",
    amount: 900_000,
    transactionDate: "2026-12-05",
    description: `Transfer makan ke VA ${SECRET_ACCOUNT_NUMBER} dengan keterangan panjang sekali melebihi batas karakter normal`,
    accountId: "acc-bank-01",
    destinationAccountId: null,
    categoryId: "cat-food",
    sourceType: "MANUAL",
    createdAt: "2026-12-05T12:00:00Z",
    updatedAt: "2026-12-05T12:00:00Z",
    deletedAt: null,
    deletedBy: null,
  },
  {
    id: "tx-curr-3",
    userId: SECRET_USER_ID,
    transactionType: "EXPENSE",
    amount: 300_000,
    transactionDate: "2026-12-10",
    description: "Tagihan internet",
    accountId: "acc-bank-01",
    destinationAccountId: null,
    categoryId: "cat-bill",
    sourceType: "MANUAL",
    createdAt: "2026-12-10T08:00:00Z",
    updatedAt: "2026-12-10T08:00:00Z",
    deletedAt: null,
    deletedBy: null,
  },
  {
    id: "tx-deleted",
    userId: SECRET_USER_ID,
    transactionType: "EXPENSE",
    amount: 1_500_000,
    transactionDate: "2026-12-12",
    description: "Transaksi terhapus tidak boleh dihitung",
    accountId: "acc-bank-01",
    destinationAccountId: null,
    categoryId: "cat-bill",
    sourceType: "MANUAL",
    createdAt: "2026-12-12T08:00:00Z",
    updatedAt: "2026-12-12T08:00:00Z",
    deletedAt: "2026-12-13T08:00:00Z",
    deletedBy: SECRET_USER_ID,
  },
];

describe("AI Financial Advisor — Anonymized Context", () => {
  it("masks digit sequences >= 8 digits while keeping short amounts/dates readable", () => {
    expect(maskSensitiveDigits("Transfer VA 1234567890123 sukses")).toBe(
      "Transfer VA [disamarkan] sukses"
    );
    expect(maskSensitiveDigits("Ref 1234-5678-9012 lunas")).toBe(
      "Ref [disamarkan] lunas"
    );
    expect(maskSensitiveDigits("Tanggal 2026-12-10 nominal 12500")).toBe(
      "Tanggal 2026-12-10 nominal 12500"
    );
  });

  it("builds a PII-free snapshot with exact deterministic aggregates and truncated masked notes", () => {
    const snapshot = buildAnonymizedFinancialSnapshot({
      periodMonth: "2026-12",
      accounts: SAMPLE_ACCOUNTS,
      categories: SAMPLE_CATEGORIES,
      transactions: SAMPLE_TRANSACTIONS,
    });

    const serialized = JSON.stringify(snapshot);
    expect(serialized).not.toContain(SECRET_USER_ID);
    expect(serialized).not.toContain(SECRET_ACCOUNT_NUMBER);
    expect(serialized).not.toContain("987654321012");
    expect(serialized).not.toContain("rahasia@contoh.id");

    // Known balance = 5,000,000 - 400,000 (Nov) + 6,000,000 - 900,000 - 300,000 (Dec) = 9,400,000
    expect(snapshot.totalKnownAssetsIdr).toBe(9_400_000);
    expect(snapshot.knownAccountCount).toBe(1);
    expect(snapshot.unknownAccountCount).toBe(1);
    expect(snapshot.monthlyIncomeIdr).toBe(6_000_000);
    expect(snapshot.monthlyExpensesIdr).toBe(1_200_000);
    expect(snapshot.netCashFlowIdr).toBe(4_800_000);
    expect(snapshot.savingsRatePct).toBe(80);
    expect(snapshot.expenseBreakdown[0]).toEqual({
      categoryName: "Makanan & Minuman",
      totalIdr: 900_000,
      percentage: 75,
    });
    expect(snapshot.previousMonthComparison).toMatchObject({
      periodMonth: "2026-11",
      expensesIdr: 400_000,
      expenseDeltaIdr: 800_000,
    });
    expect(snapshot.recentTransactions.length).toBeLessThanOrEqual(15);
    expect(snapshot.recentTransactions.every((tx) => tx.note.length <= 60)).toBe(true);
  });
});

describe("AI Financial Advisor — Service & Error Mapping", () => {
  it("MockAiAdvisorService caches monthly insights and responds deterministically to chat", async () => {
    const service = new MockAiAdvisorService();
    const localData = {
      accounts: SAMPLE_ACCOUNTS,
      categories: SAMPLE_CATEGORIES,
      transactions: SAMPLE_TRANSACTIONS,
    };

    const first = await service.getMonthlyInsight("2026-12", { localData });
    expect(first.cached).toBe(false);
    expect(first.insight.status).toBe("SEHAT");
    expect(first.remainingQuota).toBe(14);

    const second = await service.getMonthlyInsight("2026-12", { localData });
    expect(second.cached).toBe(true);
    expect(second.remainingQuota).toBe(14);

    const chat = await service.sendChatMessage(
      "2026-12",
      "Pos mana yang paling bisa dihemat?",
      [],
      localData
    );
    expect(chat.reply).toContain("Makanan & Minuman");
    expect(chat.remainingQuota).toBe(13);

    await expect(service.sendChatMessage("2026-12", "   ", [], localData)).rejects.toThrow(
      AiAdvisorError
    );
  });

  it("maps HTTP 401, 429, and 503 Edge Function errors cleanly into Indonesian errors", () => {
    const err401 = mapAiAdvisorHttpError({ status: 401 });
    expect(err401.code).toBe("UNAUTHORIZED");
    expect(err401.message).toContain("masuk kembali");

    const err429 = mapAiAdvisorHttpError({ status: 429 });
    expect(err429.code).toBe("QUOTA_EXCEEDED");
    expect(err429.message).toContain("Kuota harian");

    const err503 = mapAiAdvisorHttpError({ status: 503, code: "AI_NOT_CONFIGURED" });
    expect(err503.code).toBe("AI_NOT_CONFIGURED");
    expect(err503.message).toBe("Asisten AI belum aktif. Konfigurasi server AI belum tersedia.");
  });
});
