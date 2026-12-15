import { AlertCircle, ArrowDownLeft, ArrowUpRight, TrendingDown, TrendingUp, Wallet } from "lucide-react";
import type { FinancialSummary } from "../../types/transaction";
import { formatIDR, formatSignedIDR } from "../../utils/currency";
import { formatMonthLongID } from "../../utils/date";

interface MetricStripProps {
  summary: FinancialSummary;
  monthKey: string;
}

export function MetricStrip({ summary, monthKey }: MetricStripProps) {
  const monthLabel = formatMonthLongID(monthKey);
  const cashFlowPositive = summary.monthlyCashFlow >= 0;

  return (
    <section
      aria-label="Ringkasan keuangan"
      className="w-full min-w-0 overflow-hidden rounded-lg border border-slate-200 bg-white shadow-xs"
    >
      <div className="grid grid-cols-1 divide-y divide-slate-200 sm:grid-cols-2 sm:divide-y-0 lg:grid-cols-4 lg:divide-x">
        <div className="min-w-0 p-4 sm:p-5 sm:border-b sm:border-r lg:border-b-0 lg:border-r-0 border-slate-200">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500">
            <span>{summary.hasUnknownBalances ? "Total aset diketahui" : "Total aset"}</span>
            {summary.hasUnknownBalances ? (
              <AlertCircle
                className="h-4 w-4 text-amber-600"
                strokeWidth={1.75}
                aria-label="Sebagian saldo rekening belum diatur"
              />
            ) : (
              <Wallet className="h-4 w-4 text-slate-400" strokeWidth={1.75} />
            )}
          </div>
          <p className="mt-2.5 text-xl sm:text-2xl font-semibold tracking-tight text-slate-900 tabular-nums break-words">
            {formatIDR(summary.totalKnownAssets)}
          </p>
          <p className="mt-1 text-xs text-slate-500">
            {summary.hasUnknownBalances
              ? `${summary.knownAccountCount} rekening diketahui, ${summary.unknownAccountCount} belum diatur`
              : `${summary.knownAccountCount} rekening aktif · ${summary.transactionCount} transaksi`}
          </p>
        </div>

        <div className="min-w-0 p-4 sm:p-5 sm:border-b lg:border-b-0 border-slate-200">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500">
            <span>Pemasukan bulanan</span>
            <ArrowDownLeft className="h-4 w-4 text-emerald-600" strokeWidth={1.75} />
          </div>
          <p className="mt-2.5 text-xl sm:text-2xl font-semibold tracking-tight text-slate-900 tabular-nums break-words">
            {formatIDR(summary.monthlyIncome)}
          </p>
          <p className="mt-1 text-xs text-slate-500">{monthLabel}</p>
        </div>

        <div className="min-w-0 p-4 sm:p-5 sm:border-r lg:border-r-0 border-slate-200">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500">
            <span>Pengeluaran bulanan</span>
            <ArrowUpRight className="h-4 w-4 text-red-600" strokeWidth={1.75} />
          </div>
          <p className="mt-2.5 text-xl sm:text-2xl font-semibold tracking-tight text-slate-900 tabular-nums break-words">
            {formatIDR(summary.monthlyExpenses)}
          </p>
          <p className="mt-1 text-xs text-slate-500">{monthLabel} · tanpa transfer</p>
        </div>

        <div className="min-w-0 p-4 sm:p-5">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500">
            <span>Arus kas bulanan</span>
            {cashFlowPositive ? (
              <TrendingUp className="h-4 w-4 text-emerald-600" strokeWidth={1.75} />
            ) : (
              <TrendingDown className="h-4 w-4 text-red-600" strokeWidth={1.75} />
            )}
          </div>
          <p
            className={`mt-2.5 text-xl sm:text-2xl font-semibold tracking-tight tabular-nums break-words ${
              cashFlowPositive ? "text-emerald-700" : "text-red-600"
            }`}
          >
            {formatSignedIDR(summary.monthlyCashFlow)}
          </p>
          <p className="mt-1 text-xs text-slate-500 tabular-nums">
            Rasio tabungan:{" "}
            <strong className="font-medium text-slate-700">
              {summary.savingsRate !== null ? `${summary.savingsRate}%` : "—"}
            </strong>
          </p>
        </div>
      </div>
    </section>
  );
}
