import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { BarChart3 } from "lucide-react";
import type { MonthlyCashFlowPoint } from "../../types/transaction";
import { formatCompactIDR, formatIDR, formatSignedIDR } from "../../utils/currency";
import { EmptyState } from "../ui/EmptyState";

interface CashFlowChartProps {
  data: MonthlyCashFlowPoint[];
}

interface TooltipPayloadEntry {
  dataKey?: string;
  value?: number;
  payload?: MonthlyCashFlowPoint;
}

function CustomTooltip({
  active,
  payload,
  label,
}: {
  active?: boolean;
  payload?: TooltipPayloadEntry[];
  label?: string;
}) {
  if (!active || !payload || payload.length === 0) return null;

  const point = payload[0]?.payload;
  if (!point) return null;

  return (
    <div className="rounded-md border border-slate-200 bg-white px-3 py-2.5 text-xs shadow-md">
      <p className="font-semibold text-slate-900">{label}</p>
      <div className="mt-1.5 space-y-1 tabular-nums">
        <div className="flex items-center justify-between gap-4">
          <span className="flex items-center gap-1.5 text-slate-600">
            <span className="h-2 w-2 rounded-xs bg-emerald-600" />
            Pemasukan
          </span>
          <span className="font-medium text-slate-900">{formatIDR(point.income)}</span>
        </div>
        <div className="flex items-center justify-between gap-4">
          <span className="flex items-center gap-1.5 text-slate-600">
            <span className="h-2 w-2 rounded-xs bg-red-500" />
            Pengeluaran
          </span>
          <span className="font-medium text-slate-900">{formatIDR(point.expenses)}</span>
        </div>
        <div className="flex items-center justify-between gap-4 border-t border-slate-100 pt-1">
          <span className="text-slate-600">Arus kas bersih</span>
          <span
            className={`font-semibold ${
              point.cashFlow >= 0 ? "text-emerald-700" : "text-red-600"
            }`}
          >
            {formatSignedIDR(point.cashFlow)}
          </span>
        </div>
      </div>
    </div>
  );
}

export function CashFlowChart({ data }: CashFlowChartProps) {
  return (
    <section className="w-full min-w-0 overflow-hidden rounded-lg border border-slate-200 bg-white p-4 sm:p-5 shadow-xs">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-sm font-semibold text-slate-900">Pemasukan vs. pengeluaran</h2>
          <p className="mt-0.5 text-xs text-slate-500">
            Arus masuk dan keluar bulanan (tidak termasuk transfer &amp; penyesuaian valuasi)
          </p>
        </div>

        <div className="flex items-center gap-4 text-xs text-slate-600">
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-xs bg-emerald-600" aria-hidden="true" />
            Pemasukan
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-xs bg-red-500" aria-hidden="true" />
            Pengeluaran
          </span>
        </div>
      </div>

      {data.length === 0 ? (
        <EmptyState
          icon={BarChart3}
          title="Belum ada data bulanan"
          description="Catat transaksi pemasukan atau pengeluaran untuk melihat perbandingan bulanan."
        />
      ) : (
        <div className="mt-5 h-68 w-full min-w-0">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={data} margin={{ top: 8, right: 4, left: -4, bottom: 0 }} barGap={6}>
              <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
              <XAxis
                dataKey="label"
                tick={{ fontSize: 11, fill: "#64748B" }}
                minTickGap={12}
                axisLine={{ stroke: "#E2E8F0" }}
                tickLine={false}
              />
              <YAxis
                tickFormatter={(value: number) => formatCompactIDR(value)}
                tick={{ fontSize: 11, fill: "#64748B" }}
                axisLine={false}
                tickLine={false}
                width={58}
              />
              <Tooltip content={<CustomTooltip />} cursor={{ fill: "#F8FAFC" }} />
              <Bar
                dataKey="income"
                name="Pemasukan"
                fill="#059669"
                radius={[4, 4, 0, 0]}
                maxBarSize={28}
              />
              <Bar
                dataKey="expenses"
                name="Pengeluaran"
                fill="#EF4444"
                radius={[4, 4, 0, 0]}
                maxBarSize={28}
              />
            </BarChart>
          </ResponsiveContainer>
        </div>
      )}
    </section>
  );
}
