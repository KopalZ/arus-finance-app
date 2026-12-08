import { AlertTriangle, Landmark } from "lucide-react";
import { Link } from "react-router-dom";
import type { Account, AccountBalanceView, AccountType } from "../../types/account";
import { formatIDR } from "../../utils/currency";
import { Badge } from "../ui/Badge";

interface AccountsSummarySectionProps {
  accounts: readonly Account[];
  balances: readonly AccountBalanceView[];
  hasUnknownBalances: boolean;
}

const ACCOUNT_TYPE_LABELS: Record<AccountType, string> = {
  CASH: "Tunai",
  BANK: "Bank",
  E_WALLET: "Dompet Digital",
  INVESTMENT: "Investasi",
  OTHER: "Lainnya",
};

export function AccountsSummarySection({
  accounts,
  balances,
  hasUnknownBalances,
}: AccountsSummarySectionProps) {
  const balanceByAccountId = new Map(balances.map((view) => [view.accountId, view]));
  const activeAccounts = accounts.filter((acc) => acc.isActive && acc.deletedAt === null);

  return (
    <section className="w-full min-w-0 overflow-hidden rounded-lg border border-slate-200 bg-white shadow-xs">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 px-4 py-3.5 sm:px-5 sm:py-4">
        <div className="flex items-center gap-2">
          <Landmark className="h-4 w-4 text-slate-500" strokeWidth={1.75} />
          <div>
            <h2 className="text-sm font-semibold text-slate-900">Ringkasan rekening</h2>
            <p className="mt-0.5 text-xs text-slate-500">
              Saldo dihitung dari saldo awal, transaksi aktif, transfer, dan penyesuaian valuasi
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          {hasUnknownBalances ? (
            <Badge tone="amber">Data saldo belum lengkap</Badge>
          ) : null}
          <Link
            to="/app/accounts"
            className="text-xs font-medium text-slate-700 underline-offset-4 hover:text-slate-900 hover:underline"
          >
            Kelola rekening
          </Link>
        </div>
      </div>

      {hasUnknownBalances ? (
        <div className="flex items-start gap-2.5 border-b border-slate-200 bg-amber-50/60 px-4 py-2.5 sm:px-5 text-xs text-amber-900">
          <AlertCircleIcon />
          <span>
            Sebagian rekening belum memiliki saldo awal, sehingga total di atas hanya menampilkan{" "}
            <strong>Total aset diketahui</strong>. Rekening tanpa saldo awal ditandai{" "}
            <strong>Belum diatur</strong> dan tidak dianggap Rp0.
          </span>
        </div>
      ) : null}

      <div className="grid grid-cols-1 divide-y divide-slate-100 sm:grid-cols-2 sm:divide-y-0 lg:grid-cols-3">
        {activeAccounts.map((acc) => {
          const view = balanceByAccountId.get(acc.id);
          const isUnknown = !view || view.status === "BALANCE_UNKNOWN" || view.balance === null;

          return (
            <div
              key={acc.id}
              className="flex min-w-0 items-center justify-between gap-3 border-b border-slate-100 px-4 py-3 sm:px-5 sm:py-3.5 sm:odd:border-r lg:odd:border-r-0 lg:[&:not(:nth-child(3n))]:border-r last:border-b-0"
            >
              <div className="min-w-0">
                <p className="truncate text-xs sm:text-sm font-medium text-slate-900">{acc.name}</p>
                <p className="mt-0.5 text-[11px] text-slate-500">
                  {ACCOUNT_TYPE_LABELS[acc.accountType]}
                  {acc.institutionName ? ` · ${acc.institutionName}` : ""}
                </p>
              </div>
              <div className="shrink-0 text-right">
                {isUnknown ? (
                  <Badge tone="amber">Belum diatur</Badge>
                ) : (
                  <span className="text-xs sm:text-sm font-semibold text-slate-900 tabular-nums">
                    {formatIDR(view.balance!)}
                  </span>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
}

function AlertCircleIcon() {
  return <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-700" strokeWidth={1.75} />;
}
