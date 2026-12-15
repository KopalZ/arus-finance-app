import { useMemo, useState } from "react";
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { BarChart3, Download, TrendingUp } from "lucide-react";
import { ExpenseBreakdownPanel } from "../components/dashboard/ExpenseBreakdownPanel";
import { Badge } from "../components/ui/Badge";
import { Button } from "../components/ui/Button";
import { EmptyState } from "../components/ui/EmptyState";
import { useAppState } from "../context/useAppState";
import { CURRENT_MONTH_KEY } from "../data/mockData";
import {
  computeExpenseCategoryBreakdown,
  computeMonthlyCashFlowSeries,
  computePeriodFlowSummary,
  generateAccountingReportInsights,
  isActiveTransaction,
  isDateInPeriod,
} from "../domain/accounting";
import {
  exportTransactionsToCsv,
  getAvailableMonths,
} from "../services/transactionService";
import type { MonthlyCashFlowPoint } from "../types/transaction";
import { formatCompactIDR, formatIDR, formatSignedIDR } from "../utils/currency";
import { formatDateID, formatMonthLongID, formatMonthShortID } from "../utils/date";

function ComparisonTooltip({
  active,
  payload,
  label,
}: {
  active?: boolean;
  payload?: Array<{ payload?: MonthlyCashFlowPoint }>;
  label?: string;
}) {
  if (!active || !payload || !payload[0]?.payload) return null;
  const item = payload[0].payload;

  return (
    <div className="rounded-md border border-slate-200 bg-white px-3 py-2.5 text-xs shadow-md tabular-nums">
      <p className="font-semibold text-slate-900">{label}</p>
      <div className="mt-1.5 space-y-1">
        <div className="flex items-center justify-between gap-4">
          <span className="text-slate-600">Pemasukan</span>
          <span className="font-medium text-emerald-700">{formatIDR(item.income)}</span>
        </div>
        <div className="flex items-center justify-between gap-4">
          <span className="text-slate-600">Pengeluaran</span>
          <span className="font-medium text-red-600">{formatIDR(item.expenses)}</span>
        </div>
      </div>
    </div>
  );
}

function TrendTooltip({
  active,
  payload,
  label,
}: {
  active?: boolean;
  payload?: Array<{ payload?: MonthlyCashFlowPoint }>;
  label?: string;
}) {
  if (!active || !payload || !payload[0]?.payload) return null;
  const item = payload[0].payload;

  return (
    <div className="rounded-md border border-slate-200 bg-white px-3 py-2 text-xs shadow-md tabular-nums">
      <p className="font-semibold text-slate-900">{label}</p>
      <p
        className={`mt-1 font-semibold ${
          item.cashFlow >= 0 ? "text-emerald-700" : "text-red-600"
        }`}
      >
        Arus kas bersih: {formatSignedIDR(item.cashFlow)}
      </p>
    </div>
  );
}

export function ReportsPage() {
  const { accounts, categories, transactions } = useAppState();
  const availableMonths = useMemo(() => getAvailableMonths(transactions), [transactions]);
  const [selectedPeriod, setSelectedPeriod] = useState<string>(CURRENT_MONTH_KEY);

  const activeScopedTransactions = useMemo(
    () =>
      transactions.filter(
        (tx) => isActiveTransaction(tx) && isDateInPeriod(tx.transactionDate, selectedPeriod)
      ),
    [transactions, selectedPeriod]
  );

  // Pure engine excludes TRANSFER, AccountAdjustment, and soft-deleted rows.
  const periodTotals = useMemo(
    () => computePeriodFlowSummary(transactions, selectedPeriod),
    [transactions, selectedPeriod]
  );

  const allMonthlySeries = useMemo(
    () => computeMonthlyCashFlowSeries(transactions, formatMonthShortID),
    [transactions]
  );

  const recentTrendSeries = useMemo(() => allMonthlySeries.slice(-6), [allMonthlySeries]);

  const displayedComparisonSeries = useMemo(() => {
    if (selectedPeriod === "all") return recentTrendSeries;
    return allMonthlySeries.filter((item) => item.monthKey === selectedPeriod);
  }, [allMonthlySeries, recentTrendSeries, selectedPeriod]);

  const categoryBreakdown = useMemo(
    () => computeExpenseCategoryBreakdown(transactions, categories, selectedPeriod),
    [transactions, categories, selectedPeriod]
  );

  const insights = useMemo(
    () =>
      generateAccountingReportInsights(transactions, categories, selectedPeriod, {
        formatAmount: formatIDR,
        formatDate: formatDateID,
        formatPeriodLabel: (period) =>
          period === "all" ? "seluruh bulan tercatat" : formatMonthLongID(period),
      }),
    [transactions, categories, selectedPeriod]
  );

  const periodLabel =
    selectedPeriod === "all" ? "Seluruh bulan tercatat" : formatMonthLongID(selectedPeriod);

  const handleExportCsv = () => {
    const suffix = selectedPeriod === "all" ? "semua-periode" : selectedPeriod;
    exportTransactionsToCsv(
      activeScopedTransactions,
      accounts,
      categories,
      `arus-laporan-${suffix}`
    );
  };

  return (
    <div className="w-full min-w-0 space-y-6">
      {/* Report controls */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <p className="text-sm text-slate-600">
          Tinjau arus kas, alokasi kategori pengeluaran, dan ekspor catatan transaksi aktif.
        </p>

        <div className="flex w-full flex-col gap-2.5 sm:w-auto sm:flex-row sm:items-center">
          <select
            aria-label="Pilih periode laporan"
            value={selectedPeriod}
            onChange={(e) => setSelectedPeriod(e.target.value)}
            className="h-9 w-full sm:w-auto rounded-md border border-slate-300 bg-white px-3 text-sm text-slate-900 focus:border-slate-900 focus:outline-none focus:ring-1 focus:ring-slate-900"
          >
            <option value="all">Seluruh bulan tercatat</option>
            {availableMonths.map((monthKey) => (
              <option key={monthKey} value={monthKey}>
                {formatMonthLongID(monthKey)}
              </option>
            ))}
          </select>

          <Button
            variant="secondary"
            size="md"
            onClick={handleExportCsv}
            disabled={activeScopedTransactions.length === 0}
            className="w-full sm:w-auto"
          >
            <Download className="h-4 w-4" strokeWidth={1.75} />
            Ekspor CSV
          </Button>
        </div>
      </div>

      {/* Period summary bar */}
      <section className="w-full min-w-0 overflow-hidden rounded-lg border border-slate-200 bg-white shadow-xs">
        <div className="grid grid-cols-1 divide-y divide-slate-200 sm:grid-cols-2 sm:divide-y-0 lg:grid-cols-4 lg:divide-x">
          <div className="min-w-0 p-4 sm:p-5 sm:border-b sm:border-r lg:border-b-0 lg:border-r-0 border-slate-200">
            <p className="text-xs font-medium text-slate-500">Pemasukan ({periodLabel})</p>
            <p className="mt-2 text-xl sm:text-2xl font-semibold text-slate-900 tabular-nums break-words">
              {formatIDR(periodTotals.income)}
            </p>
          </div>
          <div className="min-w-0 p-4 sm:p-5 sm:border-b lg:border-b-0 border-slate-200">
            <p className="text-xs font-medium text-slate-500">Pengeluaran ({periodLabel})</p>
            <p className="mt-2 text-xl sm:text-2xl font-semibold text-slate-900 tabular-nums break-words">
              {formatIDR(periodTotals.expenses)}
            </p>
          </div>
          <div className="min-w-0 p-4 sm:p-5 sm:border-r lg:border-r-0 border-slate-200">
            <p className="text-xs font-medium text-slate-500">Arus kas bersih ({periodLabel})</p>
            <p
              className={`mt-2 text-xl sm:text-2xl font-semibold tabular-nums break-words ${
                periodTotals.netCashFlow >= 0 ? "text-emerald-700" : "text-red-600"
              }`}
            >
              {formatSignedIDR(periodTotals.netCashFlow)}
            </p>
          </div>
          <div className="min-w-0 p-4 sm:p-5">
            <p className="text-xs font-medium text-slate-500">Rasio tabungan</p>
            <p className="mt-2 text-xl sm:text-2xl font-semibold text-slate-900 tabular-nums">
              {periodTotals.savingsRate !== null ? `${periodTotals.savingsRate}%` : "—"}
            </p>
            <p className="mt-1 text-[11px] text-slate-500">
              Transfer &amp; valuasi dikecualikan
            </p>
          </div>
        </div>
      </section>

      {/* Insights derived from dataset */}
      {insights.length > 0 ? (
        <section className="w-full min-w-0 overflow-hidden rounded-lg border border-slate-200 bg-white p-4 sm:p-5 shadow-xs">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-sm font-semibold text-slate-900">Ringkasan analisis</h2>
            <span className="text-xs text-slate-500">{periodLabel}</span>
          </div>
          <div className="mt-4 grid grid-cols-1 gap-4 md:grid-cols-3">
            {insights.map((insight) => {
              const translatedLabel =
                insight.id === "savings-rate"
                  ? "Rasio tabungan"
                  : insight.id === "top-category"
                    ? "Kategori pengeluaran terbesar"
                    : "Pengeluaran tunggal terbesar";

              return (
                <div
                  key={insight.id}
                  className="rounded-md border border-slate-200 bg-slate-50/70 p-3.5"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-medium text-slate-500">{translatedLabel}</span>
                    {insight.tone === "positive" ? (
                      <Badge tone="emerald">Surplus</Badge>
                    ) : insight.tone === "negative" ? (
                      <Badge tone="red">Defisit</Badge>
                    ) : null}
                  </div>
                  <p className="mt-1.5 text-base font-semibold text-slate-900 tabular-nums">
                    {insight.value}
                  </p>
                  <p className="mt-1 text-xs leading-relaxed text-slate-600">{insight.detail}</p>
                </div>
              );
            })}
          </div>
        </section>
      ) : null}

      {/* Charts grid */}
      <div className="grid grid-cols-1 gap-5 sm:gap-6 lg:grid-cols-12">
        <div className="min-w-0 space-y-5 sm:space-y-6 lg:col-span-7">
          {/* Income vs Expense Comparison */}
          <section className="w-full min-w-0 overflow-hidden rounded-lg border border-slate-200 bg-white p-4 sm:p-5 shadow-xs">
            <div className="flex items-center justify-between gap-2">
              <div>
                <h2 className="text-sm font-semibold text-slate-900">
                  Perbandingan pemasukan &amp; pengeluaran
                </h2>
                <p className="mt-0.5 text-xs text-slate-500">{periodLabel}</p>
              </div>
            </div>

            {displayedComparisonSeries.length === 0 ? (
              <EmptyState
                icon={BarChart3}
                title="Belum ada data pada periode ini"
                description="Pilih bulan lain atau catat transaksi pemasukan/pengeluaran untuk melihat perbandingan."
              />
            ) : (
              <div className="mt-5 h-60 w-full min-w-0">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart
                    data={displayedComparisonSeries}
                    margin={{ top: 8, right: 4, left: -4, bottom: 0 }}
                    barGap={8}
                  >
                    <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
                    <XAxis
                      dataKey="label"
                      tick={{ fontSize: 11, fill: "#64748B" }}
                      minTickGap={12}
                      axisLine={{ stroke: "#E2E8F0" }}
                      tickLine={false}
                    />
                    <YAxis
                      tickFormatter={(v: number) => formatCompactIDR(v)}
                      tick={{ fontSize: 11, fill: "#64748B" }}
                      axisLine={false}
                      tickLine={false}
                      width={58}
                    />
                    <Tooltip content={<ComparisonTooltip />} cursor={{ fill: "#F8FAFC" }} />
                    <Bar dataKey="income" fill="#059669" radius={[4, 4, 0, 0]} maxBarSize={36} />
                    <Bar dataKey="expenses" fill="#EF4444" radius={[4, 4, 0, 0]} maxBarSize={36} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            )}
          </section>

          {/* Monthly Cash Flow Trend */}
          <section className="w-full min-w-0 overflow-hidden rounded-lg border border-slate-200 bg-white p-4 sm:p-5 shadow-xs">
            <div>
              <h2 className="text-sm font-semibold text-slate-900">Tren arus kas bulanan</h2>
              <p className="mt-0.5 text-xs text-slate-500">
                Surplus bersih (pemasukan dikurangi pengeluaran) dalam 6 bulan terakhir
              </p>
            </div>

            {recentTrendSeries.length === 0 ? (
              <EmptyState
                icon={TrendingUp}
                title="Belum ada data tren"
                description="Catat transaksi pada beberapa bulan untuk memantau tren arus kas bersih."
              />
            ) : (
              <div className="mt-5 h-56 w-full min-w-0">
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart data={recentTrendSeries} margin={{ top: 8, right: 4, left: -4, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
                    <XAxis
                      dataKey="label"
                      tick={{ fontSize: 11, fill: "#64748B" }}
                      minTickGap={12}
                      axisLine={{ stroke: "#E2E8F0" }}
                      tickLine={false}
                    />
                    <YAxis
                      tickFormatter={(v: number) => formatCompactIDR(v)}
                      tick={{ fontSize: 11, fill: "#64748B" }}
                      axisLine={false}
                      tickLine={false}
                      width={58}
                    />
                    <Tooltip content={<TrendTooltip />} />
                    <Area
                      type="monotone"
                      dataKey="cashFlow"
                      stroke="#059669"
                      strokeWidth={2}
                      fill="#ECFDF5"
                      dot={{ r: 3.5, fill: "#059669", strokeWidth: 0 }}
                      activeDot={{ r: 5, fill: "#047857" }}
                    />
                  </AreaChart>
                </ResponsiveContainer>
              </div>
            )}
          </section>
        </div>

        <div className="min-w-0 lg:col-span-5">
          <ExpenseBreakdownPanel items={categoryBreakdown} periodLabel={periodLabel} />
        </div>
      </div>
    </div>
  );
}
