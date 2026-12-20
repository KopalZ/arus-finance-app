import { useMemo } from "react";
import { useOutletContext } from "react-router-dom";
import { AccountsSummarySection } from "../components/dashboard/AccountsSummarySection";
import { AiInsightCard } from "../components/dashboard/AiInsightCard";
import { CashFlowChart } from "../components/dashboard/CashFlowChart";
import { ExpenseBreakdownPanel } from "../components/dashboard/ExpenseBreakdownPanel";
import { MetricStrip } from "../components/dashboard/MetricStrip";
import { RecentTransactionsSection } from "../components/dashboard/RecentTransactionsSection";
import type { AppOutletContext } from "../components/layout/AppLayout";
import { useAppState } from "../context/useAppState";
import {
  computeAccountingFinancialSummary,
  computeAllAccountBalances,
  computeExpenseCategoryBreakdown,
  computeMonthlyCashFlowSeries,
} from "../domain/accounting";
import { formatMonthLongID, formatMonthShortID, toISODateString } from "../utils/date";

export function DashboardPage() {
  const { accounts, categories, transactions, adjustments } = useAppState();
  const { openCreateDialog, openEditDialog } = useOutletContext<AppOutletContext>();

  const activeMonthKey = toISODateString(new Date()).slice(0, 7);

  const accountBalances = useMemo(
    () => computeAllAccountBalances(accounts, transactions, adjustments),
    [accounts, transactions, adjustments]
  );

  const summary = useMemo(
    () => computeAccountingFinancialSummary(accounts, transactions, adjustments, activeMonthKey),
    [accounts, transactions, adjustments, activeMonthKey]
  );

  const monthlySeries = useMemo(
    () => computeMonthlyCashFlowSeries(transactions, formatMonthShortID, 6),
    [transactions]
  );

  const categoryBreakdown = useMemo(
    () => computeExpenseCategoryBreakdown(transactions, categories, activeMonthKey),
    [transactions, categories, activeMonthKey]
  );

  return (
    <div className="w-full min-w-0 space-y-5 sm:space-y-6">
      <MetricStrip summary={summary} monthKey={activeMonthKey} />

      <AiInsightCard monthKey={activeMonthKey} />

      <div className="grid grid-cols-1 gap-5 sm:gap-6 lg:grid-cols-12">
        <div className="min-w-0 lg:col-span-7 xl:col-span-8">
          <CashFlowChart data={monthlySeries} />
        </div>
        <div className="min-w-0 lg:col-span-5 xl:col-span-4">
          <ExpenseBreakdownPanel
            items={categoryBreakdown}
            periodLabel={formatMonthLongID(activeMonthKey)}
          />
        </div>
      </div>

      <AccountsSummarySection
        accounts={accounts}
        balances={accountBalances}
        hasUnknownBalances={summary.hasUnknownBalances}
      />

      <RecentTransactionsSection
        transactions={transactions}
        accounts={accounts}
        categories={categories}
        onEdit={openEditDialog}
        onAddFirst={openCreateDialog}
      />
    </div>
  );
}
