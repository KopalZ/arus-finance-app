import { useState } from "react";
import { Link } from "react-router-dom";
import {
  AlertCircle,
  ArrowRight,
  CheckCircle2,
  Loader2,
  RefreshCw,
  Sparkles,
} from "lucide-react";
import type { AiInsightStatus } from "../../ai/advisorContext";
import { useAppState } from "../../context/useAppState";
import { useAuth } from "../../context/useAuth";
import { getServices } from "../../services";
import type { MonthlyInsightResult } from "../../services/aiAdvisorService";
import { formatMonthLongID } from "../../utils/date";
import { Button } from "../ui/Button";

const STATUS_META: Record<
  AiInsightStatus,
  { label: string; badgeClass: string; iconClass: string }
> = {
  SEHAT: {
    label: "Sehat",
    badgeClass: "border-emerald-200 bg-emerald-50 text-emerald-700",
    iconClass: "text-emerald-600",
  },
  WASPADA: {
    label: "Waspada",
    badgeClass: "border-amber-200 bg-amber-50 text-amber-800",
    iconClass: "text-amber-600",
  },
  PERLU_PERHATIAN: {
    label: "Perlu Perhatian",
    badgeClass: "border-rose-200 bg-rose-50 text-rose-700",
    iconClass: "text-rose-600",
  },
};

interface AiInsightCardProps {
  monthKey: string;
}

export function AiInsightCard({ monthKey }: AiInsightCardProps) {
  const { authMode } = useAuth();
  const { accounts, categories, transactions, adjustments } = useAppState();
  const [result, setResult] = useState<MonthlyInsightResult | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const handleAnalyze = async (forceRefresh: boolean) => {
    setIsLoading(true);
    setErrorMessage(null);
    try {
      const services = getServices(authMode);
      const response = await services.aiAdvisorService.getMonthlyInsight(monthKey, {
        forceRefresh,
        localData: { accounts, categories, transactions, adjustments },
      });
      setResult(response);
    } catch (error) {
      setErrorMessage(
        error instanceof Error
          ? error.message
          : "Gagal memuat analisis AI bulan ini. Silakan coba lagi."
      );
    } finally {
      setIsLoading(false);
    }
  };

  const statusMeta = result ? STATUS_META[result.insight.status] : null;

  return (
    <section
      aria-label="Ringkasan AI"
      className="rounded-lg border border-slate-200 bg-white p-4 sm:p-5"
    >
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md bg-emerald-50 text-emerald-700 border border-emerald-200">
              <Sparkles className="h-3.5 w-3.5" strokeWidth={1.75} />
            </span>
            <h2 className="text-sm font-semibold text-slate-900">Ringkasan AI</h2>
            <span className="text-xs text-slate-500">· {formatMonthLongID(monthKey)}</span>
            {statusMeta ? (
              <span
                className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[11px] font-medium ${statusMeta.badgeClass}`}
              >
                {statusMeta.label}
              </span>
            ) : null}
          </div>
          {!result ? (
            <p className="mt-1.5 text-xs leading-relaxed text-slate-500">
              Dapatkan evaluasi otomatis arus kas, pos pengeluaran terbesar, dan saran praktis berdasarkan data yang sudah dianonimisasi.
            </p>
          ) : null}
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <Button
            type="button"
            variant={result ? "secondary" : "primary"}
            size="sm"
            disabled={isLoading}
            onClick={() => void handleAnalyze(Boolean(result))}
          >
            {isLoading ? (
              <>
                <Loader2 className="h-3.5 w-3.5 animate-spin" strokeWidth={1.75} />
                <span>Menganalisis...</span>
              </>
            ) : result ? (
              <>
                <RefreshCw className="h-3.5 w-3.5" strokeWidth={1.75} />
                <span>Perbarui Analisis</span>
              </>
            ) : (
              <>
                <Sparkles className="h-3.5 w-3.5" strokeWidth={1.75} />
                <span>Analisis Bulan Ini</span>
              </>
            )}
          </Button>
          <Link
            to="/app/advisor"
            className="inline-flex h-8 items-center gap-1.5 rounded-md border border-slate-200 bg-white px-3 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 hover:text-slate-900"
          >
            <span>Tanya Asisten AI</span>
            <ArrowRight className="h-3.5 w-3.5" strokeWidth={1.75} />
          </Link>
        </div>
      </div>

      {errorMessage ? (
        <div
          role="alert"
          className="mt-4 flex items-start gap-2.5 rounded-md border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-800"
        >
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" strokeWidth={1.75} />
          <span>{errorMessage}</span>
        </div>
      ) : null}

      {result ? (
        <div className="mt-4 space-y-4 border-t border-slate-100 pt-4">
          <p className="text-sm font-medium text-slate-900">{result.insight.headline}</p>

          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            <div className="space-y-1.5">
              <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                Temuan Utama
              </p>
              <ul className="space-y-1.5 text-xs leading-relaxed text-slate-700">
                {result.insight.highlights.map((item, idx) => (
                  <li key={idx} className="flex items-start gap-2">
                    <CheckCircle2
                      className={`mt-0.5 h-3.5 w-3.5 shrink-0 ${statusMeta?.iconClass ?? "text-emerald-600"}`}
                      strokeWidth={1.75}
                    />
                    <span>{item}</span>
                  </li>
                ))}
              </ul>
            </div>

            <div className="space-y-1.5">
              <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                Rekomendasi Praktis
              </p>
              <ul className="list-disc space-y-1.5 pl-4 text-xs leading-relaxed text-slate-700">
                {result.insight.recommendations.map((item, idx) => (
                  <li key={idx}>{item}</li>
                ))}
              </ul>
            </div>
          </div>

          <div className="flex flex-col gap-1 border-t border-slate-100 pt-2.5 text-[11px] text-slate-500 sm:flex-row sm:items-center sm:justify-between">
            <span>{result.insight.disclaimer}</span>
            <span className="shrink-0">
              {result.cached ? "Dari cache" : "Analisis terbaru"}
              {result.remainingQuota !== null ? ` · Sisa kuota hari ini: ${result.remainingQuota}` : ""}
            </span>
          </div>
        </div>
      ) : null}
    </section>
  );
}
