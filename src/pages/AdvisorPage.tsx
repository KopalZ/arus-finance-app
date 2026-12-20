import { useMemo, useState } from "react";
import type { FormEvent } from "react";
import {
  AlertCircle,
  CheckCircle2,
  Loader2,
  RefreshCw,
  Send,
  ShieldCheck,
  Sparkles,
} from "lucide-react";
import type { AiChatMessage, AiInsightStatus } from "../ai/advisorContext";
import { AiMessageContent } from "../components/advisor/AiMessageContent";
import { Button } from "../components/ui/Button";
import { useAppState } from "../context/useAppState";
import { useAuth } from "../context/useAuth";
import { extractMonthKey, isActiveTransaction } from "../domain/accounting";
import { getServices } from "../services";
import type { MonthlyInsightResult } from "../services/aiAdvisorService";
import { formatMonthLongID, toISODateString } from "../utils/date";

const MAX_MESSAGE_LENGTH = 600;

const PROMPT_CHIPS = [
  "Evaluasi pengeluaranku bulan ini",
  "Pos mana yang paling bisa dihemat?",
  "Bantu buat target tabungan bulan depan",
  "Bandingkan kondisi bulan ini dengan bulan lalu",
] as const;

const STATUS_BADGE: Record<AiInsightStatus, { label: string; className: string }> = {
  SEHAT: {
    label: "Sehat",
    className: "border-emerald-200 bg-emerald-50 text-emerald-700",
  },
  WASPADA: {
    label: "Waspada",
    className: "border-amber-200 bg-amber-50 text-amber-800",
  },
  PERLU_PERHATIAN: {
    label: "Perlu Perhatian",
    className: "border-rose-200 bg-rose-50 text-rose-700",
  },
};

export function AdvisorPage() {
  const { authMode } = useAuth();
  const { accounts, categories, transactions, adjustments } = useAppState();
  const currentMonthKey = toISODateString(new Date()).slice(0, 7);

  const availableMonths = useMemo(() => {
    const months = new Set<string>([currentMonthKey]);
    for (const tx of transactions) {
      if (isActiveTransaction(tx)) {
        months.add(extractMonthKey(tx.transactionDate));
      }
    }
    return Array.from(months).sort((a, b) => b.localeCompare(a));
  }, [transactions, currentMonthKey]);

  const [selectedMonth, setSelectedMonth] = useState(currentMonthKey);
  const [insightResult, setInsightResult] = useState<MonthlyInsightResult | null>(null);
  const [insightLoading, setInsightLoading] = useState(false);
  const [insightError, setInsightError] = useState<string | null>(null);

  const [messages, setMessages] = useState<AiChatMessage[]>([]);
  const [draft, setDraft] = useState("");
  const [chatLoading, setChatLoading] = useState(false);
  const [chatError, setChatError] = useState<string | null>(null);
  const [remainingQuota, setRemainingQuota] = useState<number | null>(null);

  const localData = useMemo(
    () => ({ accounts, categories, transactions, adjustments }),
    [accounts, categories, transactions, adjustments]
  );

  const handleLoadInsight = async (forceRefresh: boolean) => {
    setInsightLoading(true);
    setInsightError(null);
    try {
      const services = getServices(authMode);
      const res = await services.aiAdvisorService.getMonthlyInsight(selectedMonth, {
        forceRefresh,
        localData,
      });
      setInsightResult(res);
      if (res.remainingQuota !== null) {
        setRemainingQuota(res.remainingQuota);
      }
    } catch (error) {
      setInsightError(
        error instanceof Error
          ? error.message
          : "Gagal memuat analisis AI bulanan. Silakan coba lagi."
      );
    } finally {
      setInsightLoading(false);
    }
  };

  const handleSendMessage = async (rawText: string) => {
    const text = rawText.trim();
    if (!text || chatLoading) return;
    if (text.length > MAX_MESSAGE_LENGTH) {
      setChatError(`Pertanyaan maksimal ${MAX_MESSAGE_LENGTH} karakter.`);
      return;
    }

    const nextUserMessage: AiChatMessage = { role: "user", text };
    const previousHistory = messages.slice(-6);
    setMessages((prev) => [...prev, nextUserMessage]);
    setDraft("");
    setChatError(null);
    setChatLoading(true);

    try {
      const services = getServices(authMode);
      const response = await services.aiAdvisorService.sendChatMessage(
        selectedMonth,
        text,
        previousHistory,
        localData
      );
      setMessages((prev) => [...prev, { role: "model", text: response.reply }]);
      if (response.remainingQuota !== null) {
        setRemainingQuota(response.remainingQuota);
      }
    } catch (error) {
      setChatError(
        error instanceof Error
          ? error.message
          : "Tidak dapat menerima jawaban Asisten AI saat ini."
      );
    } finally {
      setChatLoading(false);
    }
  };

  const handleSubmit = (event: FormEvent) => {
    event.preventDefault();
    void handleSendMessage(draft);
  };

  const activeBadge = insightResult ? STATUS_BADGE[insightResult.insight.status] : null;

  return (
    <div className="w-full min-w-0 space-y-5 sm:space-y-6">
      {/* Header Toolbar */}
      <div className="flex flex-col gap-3 rounded-lg border border-slate-200 bg-white p-4 sm:flex-row sm:items-center sm:justify-between sm:p-5">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-md border border-emerald-200 bg-emerald-50 text-emerald-700">
              <Sparkles className="h-4 w-4" strokeWidth={1.75} />
            </span>
            <h2 className="text-base font-semibold text-slate-900">Asisten Keuangan AI</h2>
            {remainingQuota !== null ? (
              <span className="inline-flex items-center rounded-full border border-slate-200 bg-slate-50 px-2.5 py-0.5 text-[11px] font-medium text-slate-600">
                Sisa kuota hari ini: {remainingQuota}
              </span>
            ) : null}
          </div>
          <p className="mt-1 flex items-center gap-1.5 text-xs text-slate-500">
            <ShieldCheck className="h-3.5 w-3.5 shrink-0 text-emerald-600" strokeWidth={1.75} />
            <span>
              Hanya ringkasan angka teranonimisasi yang diproses — tanpa email, nama, atau nomor rekening.
            </span>
          </p>
        </div>

        <div className="flex w-full flex-col gap-2.5 sm:w-auto sm:flex-row sm:items-center">
          <label className="sr-only" htmlFor="advisor-month">
            Periode Analisis
          </label>
          <select
            id="advisor-month"
            value={selectedMonth}
            onChange={(event) => {
              setSelectedMonth(event.target.value);
              setInsightResult(null);
              setInsightError(null);
            }}
            className="h-9 rounded-md border border-slate-300 bg-white px-3 text-sm text-slate-800 focus:border-slate-900 focus:outline-none focus:ring-1 focus:ring-slate-900"
          >
            {availableMonths.map((month) => (
              <option key={month} value={month}>
                {formatMonthLongID(month)}
              </option>
            ))}
          </select>

          <Button
            type="button"
            variant={insightResult ? "secondary" : "primary"}
            size="md"
            disabled={insightLoading}
            onClick={() => void handleLoadInsight(Boolean(insightResult))}
          >
            {insightLoading ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" strokeWidth={1.75} />
                <span>Menganalisis...</span>
              </>
            ) : insightResult ? (
              <>
                <RefreshCw className="h-4 w-4" strokeWidth={1.75} />
                <span>Perbarui Analisis</span>
              </>
            ) : (
              <>
                <Sparkles className="h-4 w-4" strokeWidth={1.75} />
                <span>Analisis Bulan Ini</span>
              </>
            )}
          </Button>
        </div>
      </div>

      {/* Insight Summary Panel */}
      {insightError ? (
        <div
          role="alert"
          className="flex items-start gap-2.5 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-xs text-amber-800"
        >
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" strokeWidth={1.75} />
          <span>{insightError}</span>
        </div>
      ) : null}

      {insightResult ? (
        <section className="rounded-lg border border-slate-200 bg-white p-4 sm:p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="text-sm font-semibold text-slate-900">
                Ringkasan {formatMonthLongID(selectedMonth)}
              </h3>
              {activeBadge ? (
                <span
                  className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[11px] font-medium ${activeBadge.className}`}
                >
                  {activeBadge.label}
                </span>
              ) : null}
            </div>
            <span className="text-[11px] text-slate-500">
              {insightResult.cached ? "Dimuat dari cache" : "Baru dianalisis"}
            </span>
          </div>

          <p className="text-sm font-medium text-slate-900">{insightResult.insight.headline}</p>

          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            <div className="rounded-md border border-slate-100 bg-slate-50 p-3.5">
              <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 mb-2">
                Temuan Utama
              </p>
              <ul className="space-y-1.5 text-xs leading-relaxed text-slate-700">
                {insightResult.insight.highlights.map((item, idx) => (
                  <li key={idx} className="flex items-start gap-2">
                    <CheckCircle2
                      className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-600"
                      strokeWidth={1.75}
                    />
                    <span>{item}</span>
                  </li>
                ))}
              </ul>
            </div>

            <div className="rounded-md border border-slate-100 bg-slate-50 p-3.5">
              <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 mb-2">
                Rekomendasi Praktis
              </p>
              <ul className="list-disc space-y-1.5 pl-4 text-xs leading-relaxed text-slate-700">
                {insightResult.insight.recommendations.map((item, idx) => (
                  <li key={idx}>{item}</li>
                ))}
              </ul>
            </div>
          </div>

          <p className="text-[11px] text-slate-500">{insightResult.insight.disclaimer}</p>
        </section>
      ) : null}

      {/* Interactive Chat Panel */}
      <section className="flex min-h-[420px] flex-col rounded-lg border border-slate-200 bg-white">
        <div className="border-b border-slate-200 px-4 py-3 sm:px-5">
          <h3 className="text-sm font-semibold text-slate-900">Tanya Jawab Interaktif</h3>
          <p className="mt-0.5 text-xs text-slate-500">
            Ajukan pertanyaan seputar pemasukan, pos pengeluaran, atau target tabungan periode{" "}
            {formatMonthLongID(selectedMonth)}.
          </p>
        </div>

        <div className="flex-1 space-y-4 overflow-y-auto p-4 sm:p-5">
          {messages.length === 0 ? (
            <div className="flex h-full flex-col items-center justify-center py-6 text-center">
              <div className="mb-3 inline-flex h-10 w-10 items-center justify-center rounded-full border border-emerald-200 bg-emerald-50 text-emerald-700">
                <Sparkles className="h-5 w-5" strokeWidth={1.75} />
              </div>
              <p className="text-sm font-medium text-slate-800">
                Pilih pertanyaan cepat atau tulis pertanyaanmu sendiri
              </p>
              <p className="mt-1 max-w-md text-xs text-slate-500">
                Jawaban selalu mengacu pada angka deterministik ledger milikmu dan tidak memberikan nasihat investasi berlisensi.
              </p>
              <div className="mt-5 flex max-w-2xl flex-wrap justify-center gap-2">
                {PROMPT_CHIPS.map((prompt) => (
                  <button
                    key={prompt}
                    type="button"
                    disabled={chatLoading}
                    onClick={() => void handleSendMessage(prompt)}
                    className="rounded-full border border-slate-200 bg-slate-50 px-3.5 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:border-emerald-300 hover:bg-emerald-50 hover:text-emerald-800 disabled:opacity-60"
                  >
                    {prompt}
                  </button>
                ))}
              </div>
            </div>
          ) : (
            messages.map((msg, idx) => (
              <div
                key={idx}
                className={`flex ${msg.role === "user" ? "justify-end" : "justify-start"}`}
              >
                <div
                  className={`max-w-[90%] sm:max-w-[78%] rounded-lg px-3.5 py-2.5 ${
                    msg.role === "user"
                      ? "bg-slate-900 text-white"
                      : "border border-slate-200 bg-slate-50 text-slate-800"
                  }`}
                >
                  {msg.role === "user" ? (
                    <p className="whitespace-pre-wrap text-sm leading-relaxed">{msg.text}</p>
                  ) : (
                    <AiMessageContent text={msg.text} />
                  )}
                </div>
              </div>
            ))
          )}

          {chatLoading ? (
            <div className="flex justify-start">
              <div className="inline-flex items-center gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-xs text-slate-600">
                <Loader2 className="h-3.5 w-3.5 animate-spin text-emerald-600" strokeWidth={1.75} />
                <span>Menyusun analisis berdasarkan data keuanganmu...</span>
              </div>
            </div>
          ) : null}
        </div>

        {chatError ? (
          <div
            role="alert"
            className="mx-4 mb-3 flex items-start gap-2 rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800 sm:mx-5"
          >
            <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-600" strokeWidth={1.75} />
            <span>{chatError}</span>
          </div>
        ) : null}

        <div className="border-t border-slate-200 p-3 sm:p-4">
          {messages.length > 0 ? (
            <div className="mb-2.5 flex flex-wrap gap-1.5">
              {PROMPT_CHIPS.map((prompt) => (
                <button
                  key={prompt}
                  type="button"
                  disabled={chatLoading}
                  onClick={() => void handleSendMessage(prompt)}
                  className="rounded-full border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-medium text-slate-600 transition-colors hover:border-emerald-300 hover:bg-emerald-50 hover:text-emerald-800 disabled:opacity-60"
                >
                  {prompt}
                </button>
              ))}
            </div>
          ) : null}

          <form onSubmit={handleSubmit} className="flex items-end gap-2">
            <div className="relative flex-1">
              <label className="sr-only" htmlFor="advisor-chat-input">
                Tulis pertanyaan keuangan
              </label>
              <textarea
                id="advisor-chat-input"
                rows={1}
                maxLength={MAX_MESSAGE_LENGTH}
                value={draft}
                onChange={(event) => setDraft(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === "Enter" && !event.shiftKey) {
                    event.preventDefault();
                    void handleSendMessage(draft);
                  }
                }}
                placeholder="Contoh: Pos pengeluaran mana yang paling bisa dihemat bulan ini?"
                className="w-full resize-none rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-slate-900 focus:outline-none focus:ring-1 focus:ring-slate-900"
              />
              <span className="mt-1 block text-right text-[10px] text-slate-400">
                {draft.length}/{MAX_MESSAGE_LENGTH}
              </span>
            </div>
            <Button
              type="submit"
              variant="primary"
              size="md"
              className="mb-5 shrink-0"
              disabled={chatLoading || !draft.trim()}
            >
              <Send className="h-4 w-4" strokeWidth={1.75} />
              <span className="hidden sm:inline">Kirim</span>
            </Button>
          </form>
        </div>
      </section>
    </div>
  );
}
