import { Cell, Pie, PieChart, ResponsiveContainer, Tooltip } from "recharts";
import { PieChart as PieChartIcon } from "lucide-react";
import type { ExpenseCategoryBreakdownItem } from "../../types/transaction";
import { formatIDR } from "../../utils/currency";
import { EmptyState } from "../ui/EmptyState";

interface ExpenseBreakdownPanelProps {
  items: ExpenseCategoryBreakdownItem[];
  periodLabel: string;
}

const CHART_COLORS = [
  "#0F172A",
  "#059669",
  "#0D9488",
  "#64748B",
  "#D97706",
  "#94A3B8",
];

function CategoryTooltip({
  active,
  payload,
}: {
  active?: boolean;
  payload?: Array<{ payload?: ExpenseCategoryBreakdownItem }>;
}) {
  if (!active || !payload || !payload[0]?.payload) return null;
  const item = payload[0].payload;

  return (
    <div className="rounded-md border border-slate-200 bg-white px-3 py-2 text-xs shadow-md">
      <p className="font-semibold text-slate-900">{item.categoryName}</p>
      <p className="mt-0.5 text-slate-600 tabular-nums">
        {formatIDR(item.amount)} ({item.percentage}%)
      </p>
    </div>
  );
}

export function ExpenseBreakdownPanel({ items, periodLabel }: ExpenseBreakdownPanelProps) {
  const totalExpenses = items.reduce((sum, item) => sum + item.amount, 0);

  return (
    <section className="w-full min-w-0 overflow-hidden rounded-lg border border-slate-200 bg-white p-4 sm:p-5 shadow-xs">
      <div className="flex items-start justify-between gap-2">
        <div>
          <h2 className="text-sm font-semibold text-slate-900">Rincian pengeluaran</h2>
          <p className="mt-0.5 text-xs text-slate-500">{periodLabel} · tanpa transfer</p>
        </div>
        {totalExpenses > 0 ? (
          <span className="text-xs font-medium text-slate-700 tabular-nums">
            {formatIDR(totalExpenses)}
          </span>
        ) : null}
      </div>

      {items.length === 0 ? (
        <EmptyState
          icon={PieChartIcon}
          title="Belum ada pengeluaran"
          description="Pengeluaran yang dicatat pada periode ini akan dikelompokkan berdasarkan kategori."
        />
      ) : (
        <div className="mt-4 space-y-4">
          <div className="h-44 w-full min-w-0">
            <ResponsiveContainer width="100%" height="100%">
              <PieChart>
                <Pie
                  data={items}
                  dataKey="amount"
                  nameKey="categoryName"
                  cx="50%"
                  cy="50%"
                  innerRadius={46}
                  outerRadius={72}
                  paddingAngle={2}
                  strokeWidth={0}
                >
                  {items.map((item, idx) => (
                    <Cell
                      key={item.categoryId}
                      fill={CHART_COLORS[idx % CHART_COLORS.length]}
                    />
                  ))}
                </Pie>
                <Tooltip content={<CategoryTooltip />} />
              </PieChart>
            </ResponsiveContainer>
          </div>

          <ul className="divide-y divide-slate-100 border-t border-slate-100">
            {items.map((item, idx) => (
              <li
                key={item.categoryId}
                className="flex items-center justify-between gap-3 py-2 text-xs"
              >
                <div className="flex items-center gap-2 min-w-0">
                  <span
                    className="h-2.5 w-2.5 shrink-0 rounded-xs"
                    style={{ backgroundColor: CHART_COLORS[idx % CHART_COLORS.length] }}
                    aria-hidden="true"
                  />
                  <span className="truncate font-medium text-slate-700">{item.categoryName}</span>
                </div>
                <div className="flex items-center gap-3 shrink-0 tabular-nums">
                  <span className="text-slate-400">{item.percentage}%</span>
                  <span className="font-semibold text-slate-900">{formatIDR(item.amount)}</span>
                </div>
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}
