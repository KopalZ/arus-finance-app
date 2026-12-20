import {
  buildAnonymizedFinancialSnapshot,
  type AiChatMessage,
  type AiMonthlyInsight,
} from "../ai/advisorContext";
import { getSupabaseClient } from "../lib/supabase";
import type { Account, AccountAdjustment } from "../types/account";
import type { Category, LedgerTransaction } from "../types/transaction";

export type AiAdvisorErrorCode =
  | "UNAUTHORIZED"
  | "QUOTA_EXCEEDED"
  | "AI_NOT_CONFIGURED"
  | "EDGE_UNREACHABLE"
  | "BAD_REQUEST"
  | "UNKNOWN";

export class AiAdvisorError extends Error {
  readonly code: AiAdvisorErrorCode;
  readonly status?: number;

  constructor(code: AiAdvisorErrorCode, message: string, status?: number) {
    super(message);
    this.name = "AiAdvisorError";
    this.code = code;
    this.status = status;
  }
}

export interface MonthlyInsightOptions {
  forceRefresh?: boolean;
  /** Used only by MockAiAdvisorService for deterministic offline computation. */
  localData?: {
    accounts: readonly Account[];
    categories: readonly Category[];
    transactions: readonly LedgerTransaction[];
    adjustments?: readonly AccountAdjustment[];
  };
}

export interface MonthlyInsightResult {
  insight: AiMonthlyInsight;
  cached: boolean;
  updatedAt: string | null;
  remainingQuota: number | null;
}

export interface AdvisorChatResult {
  reply: string;
  remainingQuota: number | null;
}

export interface IAiAdvisorService {
  getMonthlyInsight(
    periodMonth: string,
    options?: MonthlyInsightOptions
  ): Promise<MonthlyInsightResult>;
  sendChatMessage(
    periodMonth: string,
    message: string,
    history?: readonly AiChatMessage[],
    localData?: MonthlyInsightOptions["localData"]
  ): Promise<AdvisorChatResult>;
}

/**
 * Pure mapper translating Supabase Edge Function HTTP/network errors into
 * consistent Indonesian user-facing errors.
 */
export function mapAiAdvisorHttpError(params: {
  status?: number;
  code?: string;
  message?: string;
}): AiAdvisorError {
  const { status, code, message } = params;

  if (status === 401 || code === "UNAUTHORIZED") {
    return new AiAdvisorError(
      "UNAUTHORIZED",
      message?.trim() || "Sesi Anda telah berakhir. Silakan masuk kembali untuk menggunakan Asisten AI.",
      401
    );
  }

  if (status === 429 || code === "QUOTA_EXCEEDED") {
    return new AiAdvisorError(
      "QUOTA_EXCEEDED",
      message?.trim() ||
        "Kuota harian Asisten AI sudah tercapai. Silakan coba kembali besok.",
      429
    );
  }

  if (status === 503 || code === "AI_NOT_CONFIGURED") {
    return new AiAdvisorError(
      "AI_NOT_CONFIGURED",
      message?.trim() || "Asisten AI belum aktif. Konfigurasi server AI belum tersedia.",
      503
    );
  }

  if (status === 400 || code === "BAD_REQUEST") {
    return new AiAdvisorError(
      "BAD_REQUEST",
      message?.trim() || "Permintaan ke Asisten AI tidak valid.",
      400
    );
  }

  if (
    code === "EDGE_UNREACHABLE" ||
    (message &&
      /failed to fetch|network|fetcherror|failed to send a request to the edge function/i.test(
        message
      ))
  ) {
    return new AiAdvisorError(
      "EDGE_UNREACHABLE",
      "Layanan Asisten AI belum dapat dijangkau. Pastikan koneksi internet aktif dan Edge Function `ai-advisor` sudah dideploy.",
      status
    );
  }

  return new AiAdvisorError(
    "UNKNOWN",
    message?.trim() || "Terjadi kesalahan saat menghubungi Asisten AI. Silakan coba lagi.",
    status
  );
}

async function parseInvokeError(error: unknown): Promise<AiAdvisorError> {
  if (error instanceof AiAdvisorError) return error;

  const maybeErr = error as {
    message?: string;
    context?: Response;
  };

  if (maybeErr?.context && typeof maybeErr.context.status === "number") {
    const status = maybeErr.context.status;
    try {
      const payload = (await maybeErr.context.clone().json()) as {
        error?: string;
        code?: string;
      };
      return mapAiAdvisorHttpError({
        status,
        code: payload?.code,
        message: payload?.error ?? maybeErr.message,
      });
    } catch {
      return mapAiAdvisorHttpError({ status, message: maybeErr.message });
    }
  }

  return mapAiAdvisorHttpError({
    message: error instanceof Error ? error.message : String(error),
  });
}

function formatIdr(amount: number): string {
  return `Rp${Math.round(amount).toLocaleString("id-ID")}`;
}

export class SupabaseAiAdvisorService implements IAiAdvisorService {
  async getMonthlyInsight(
    periodMonth: string,
    options: MonthlyInsightOptions = {}
  ): Promise<MonthlyInsightResult> {
    const supabase = getSupabaseClient();
    const { data, error } = await supabase.functions.invoke("ai-advisor", {
      body: {
        mode: "insight",
        periodMonth,
        forceRefresh: options.forceRefresh ?? false,
      },
    });

    if (error) {
      throw await parseInvokeError(error);
    }

    const payload = data as {
      insight?: AiMonthlyInsight;
      cached?: boolean;
      updatedAt?: string | null;
      remainingQuota?: number | null;
      error?: string;
      code?: string;
    };

    if (!payload?.insight) {
      throw mapAiAdvisorHttpError({
        code: payload?.code,
        message: payload?.error ?? "Respons analisis AI tidak lengkap.",
      });
    }

    return {
      insight: payload.insight,
      cached: Boolean(payload.cached),
      updatedAt: payload.updatedAt ?? null,
      remainingQuota:
        typeof payload.remainingQuota === "number" ? payload.remainingQuota : null,
    };
  }

  async sendChatMessage(
    periodMonth: string,
    message: string,
    history: readonly AiChatMessage[] = []
  ): Promise<AdvisorChatResult> {
    const supabase = getSupabaseClient();
    const { data, error } = await supabase.functions.invoke("ai-advisor", {
      body: {
        mode: "chat",
        periodMonth,
        message,
        history: history.slice(-6),
      },
    });

    if (error) {
      throw await parseInvokeError(error);
    }

    const payload = data as {
      reply?: string;
      remainingQuota?: number | null;
      error?: string;
      code?: string;
    };

    if (typeof payload?.reply !== "string" || !payload.reply.trim()) {
      throw mapAiAdvisorHttpError({
        code: payload?.code,
        message: payload?.error ?? "Jawaban Asisten AI kosong.",
      });
    }

    return {
      reply: payload.reply.trim(),
      remainingQuota:
        typeof payload.remainingQuota === "number" ? payload.remainingQuota : null,
    };
  }
}

/**
 * Deterministic offline AI advisor implementation for `mock` provider mode and Vitest.
 * Uses only canonical local aggregates via `buildAnonymizedFinancialSnapshot`.
 */
export class MockAiAdvisorService implements IAiAdvisorService {
  private readonly cache = new Map<string, MonthlyInsightResult>();
  private remainingQuota = 15;

  async getMonthlyInsight(
    periodMonth: string,
    options: MonthlyInsightOptions = {}
  ): Promise<MonthlyInsightResult> {
    if (!options.forceRefresh) {
      const cached = this.cache.get(periodMonth);
      if (cached) {
        return { ...cached, cached: true, remainingQuota: this.remainingQuota };
      }
    }

    const snapshot = buildAnonymizedFinancialSnapshot({
      periodMonth,
      accounts: options.localData?.accounts ?? [],
      categories: options.localData?.categories ?? [],
      transactions: options.localData?.transactions ?? [],
      adjustments: options.localData?.adjustments ?? [],
    });

    const topCategory = snapshot.expenseBreakdown[0];
    const savingsRate = snapshot.savingsRatePct;
    const status =
      snapshot.monthlyExpensesIdr > snapshot.monthlyIncomeIdr && snapshot.monthlyIncomeIdr > 0
        ? "PERLU_PERHATIAN"
        : savingsRate !== null && savingsRate < 20
          ? "WASPADA"
          : snapshot.monthlyIncomeIdr === 0 && snapshot.monthlyExpensesIdr > 0
            ? "PERLU_PERHATIAN"
            : "SEHAT";

    const headline =
      status === "SEHAT"
        ? `Arus kas ${periodMonth} berada di posisi sehat dengan sisa positif ${formatIdr(snapshot.netCashFlowIdr)}.`
        : status === "WASPADA"
          ? `Rasio tabungan ${periodMonth} (${savingsRate ?? 0}%) masih di bawah target nyaman 20%.`
          : `Pengeluaran ${periodMonth} melampaui pemasukan sebesar ${formatIdr(Math.abs(snapshot.netCashFlowIdr))}.`;

    const highlights = [
      `Pemasukan tercatat ${formatIdr(snapshot.monthlyIncomeIdr)} dan pengeluaran ${formatIdr(snapshot.monthlyExpensesIdr)}.`,
      topCategory
        ? `Pos pengeluaran terbesar adalah ${topCategory.categoryName} (${formatIdr(topCategory.totalIdr)} atau ${topCategory.percentage}%).`
        : `Belum ada pengeluaran tercatat pada periode ${periodMonth}.`,
      `Total aset diketahui saat ini ${formatIdr(snapshot.totalKnownAssetsIdr)} dari ${snapshot.knownAccountCount} rekening aktif${snapshot.unknownAccountCount > 0 ? ` (${snapshot.unknownAccountCount} rekening belum diatur saldo awal)` : ""}.`,
    ];

    const recommendations = [
      topCategory
        ? `Tinjau kembali pos ${topCategory.categoryName}; penghematan 10% saja menambah ruang arus kas sebesar ${formatIdr(topCategory.totalIdr * 0.1)}.`
        : "Mulai catat transaksi rutin harian agar evaluasi pola pengeluaran bulan berikutnya lebih tajam.",
      savingsRate !== null && savingsRate < 20
        ? "Sisihkan dana tabungan di awal bulan saat pemasukan masuk agar rasio tabungan mendekati 20%."
        : "Pertahankan disiplin arus kas positif dan alokasikan sebagian surplus ke dana darurat.",
    ];

    this.remainingQuota = Math.max(0, this.remainingQuota - 1);
    const result: MonthlyInsightResult = {
      insight: {
        status,
        headline,
        highlights,
        recommendations,
        disclaimer:
          "Mode simulasi lokal — analisis bersifat edukatif dan bukan nasihat keuangan berlisensi.",
      },
      cached: false,
      updatedAt: new Date().toISOString(),
      remainingQuota: this.remainingQuota,
    };

    this.cache.set(periodMonth, result);
    return result;
  }

  async sendChatMessage(
    periodMonth: string,
    message: string,
    history: readonly AiChatMessage[] = [],
    localData?: MonthlyInsightOptions["localData"]
  ): Promise<AdvisorChatResult> {
    const trimmed = message.trim();
    if (!trimmed) {
      throw new AiAdvisorError("BAD_REQUEST", "Pertanyaan tidak boleh kosong.", 400);
    }

    const snapshot = buildAnonymizedFinancialSnapshot({
      periodMonth,
      accounts: localData?.accounts ?? [],
      categories: localData?.categories ?? [],
      transactions: localData?.transactions ?? [],
      adjustments: localData?.adjustments ?? [],
    });

    const topCategory = snapshot.expenseBreakdown[0];
    const lower = trimmed.toLowerCase();
    const followUpNote =
      history.length > 0 ? "\n\nCatatan: melanjutkan konteks percakapan sebelumnya." : "";

    let reply: string;
    if (lower.includes("hemat") || lower.includes("pangkas")) {
      reply = topCategory
        ? `Berdasarkan data **${periodMonth}**, pos paling potensial untuk dihemat adalah **${topCategory.categoryName}** sebesar **${formatIdr(topCategory.totalIdr)}** (${topCategory.percentage}% dari total pengeluaran ${formatIdr(snapshot.monthlyExpensesIdr)}).\n- Coba tetapkan batas mingguan agar turun 10–15% (~${formatIdr(topCategory.totalIdr * 0.1)}).\n- Cek transaksi kecil berulang pada kategori tersebut di halaman Transaksi.${followUpNote}`
        : `Belum ada transaksi pengeluaran di periode **${periodMonth}** untuk dibandingkan. Catat beberapa transaksi dulu agar saya bisa menunjuk pos yang bisa dihemat.${followUpNote}`;
    } else if (lower.includes("tabungan") || lower.includes("target")) {
      const target20 = snapshot.monthlyIncomeIdr * 0.2;
      reply = `Untuk periode **${periodMonth}** (pemasukan **${formatIdr(snapshot.monthlyIncomeIdr)}**, pengeluaran **${formatIdr(snapshot.monthlyExpensesIdr)}**):\n- Rasio tabungan saat ini: **${snapshot.savingsRatePct ?? 0}%** (arus kas bersih **${formatIdr(snapshot.netCashFlowIdr)}**).\n- Target 20% dari pemasukan: **${formatIdr(target20)}** per bulan.\n- Sisihkan otomatis saat pemasukan diterima agar anggaran belanja menyesuaikan sisa dana.${followUpNote}`;
    } else {
      reply = `Ringkasan periode **${periodMonth}** (mode simulasi lokal):\n- Pemasukan: **${formatIdr(snapshot.monthlyIncomeIdr)}**\n- Pengeluaran: **${formatIdr(snapshot.monthlyExpensesIdr)}**\n- Arus kas bersih: **${formatIdr(snapshot.netCashFlowIdr)}**${topCategory ? `\n- Pos terbesar: **${topCategory.categoryName}** (${formatIdr(topCategory.totalIdr)}, ${topCategory.percentage}%)` : ""}\n\nLangkah praktis: prioritaskan pengendalian pos terbesar dan tinjau rasio tabungan menjelang akhir bulan.${followUpNote}`;
    }

    this.remainingQuota = Math.max(0, this.remainingQuota - 1);
    return {
      reply,
      remainingQuota: this.remainingQuota,
    };
  }
}
