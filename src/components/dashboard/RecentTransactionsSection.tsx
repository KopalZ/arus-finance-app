import { Link } from "react-router-dom";
import { ArrowRight, Pencil, Receipt } from "lucide-react";
import type { Account } from "../../types/account";
import type { Category, LedgerTransaction } from "../../types/transaction";
import { formatIDR } from "../../utils/currency";
import { formatDateID } from "../../utils/date";
import { CategoryBadge, TransactionTypeBadge } from "../ui/Badge";
import { Button } from "../ui/Button";
import { EmptyState } from "../ui/EmptyState";

interface RecentTransactionsSectionProps {
  transactions: readonly LedgerTransaction[];
  accounts: readonly Account[];
  categories: readonly Category[];
  onEdit: (tx: LedgerTransaction) => void;
  onAddFirst: () => void;
}

export function RecentTransactionsSection({
  transactions,
  accounts,
  categories,
  onEdit,
  onAddFirst,
}: RecentTransactionsSectionProps) {
  const accountNameById = new Map(accounts.map((acc) => [acc.id, acc.name]));
  const categoryNameById = new Map(categories.map((cat) => [cat.id, cat.name]));

  const recent = transactions.filter((tx) => tx.deletedAt === null).slice(0, 6);

  return (
    <section className="w-full min-w-0 overflow-hidden rounded-lg border border-slate-200 bg-white shadow-xs">
      <div className="flex items-center justify-between gap-4 border-b border-slate-200 px-4 py-3.5 sm:px-5 sm:py-4">
        <div>
          <h2 className="text-sm font-semibold text-slate-900">Transaksi terbaru</h2>
          <p className="mt-0.5 text-xs text-slate-500">
            Catatan terbaru di seluruh rekening aktif
          </p>
        </div>

        <Link
          to="/app/transactions"
          className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-700 hover:text-slate-900"
        >
          <span>Lihat semua</span>
          <ArrowRight className="h-3.5 w-3.5" strokeWidth={1.75} />
        </Link>
      </div>

      {recent.length === 0 ? (
        <EmptyState
          icon={Receipt}
          title="Belum ada transaksi"
          description="Catat pemasukan, pengeluaran, atau transfer pertama Anda untuk mulai melacak arus kas."
          action={
            <Button variant="primary" size="sm" onClick={onAddFirst}>
              Catat transaksi
            </Button>
          }
        />
      ) : (
        <div className="w-full overflow-x-auto">
          <table className="w-full border-collapse text-left text-sm">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50/70 text-[11px] font-medium uppercase tracking-wider text-slate-500">
                <th scope="col" className="px-4 py-2.5 sm:px-5">Tanggal</th>
                <th scope="col" className="px-4 py-2.5">Deskripsi</th>
                <th scope="col" className="px-4 py-2.5">Kategori / Tipe</th>
                <th scope="col" className="hidden md:table-cell px-4 py-2.5">Rekening</th>
                <th scope="col" className="px-4 py-2.5 text-right">Nominal</th>
                <th scope="col" className="px-4 py-2.5 text-right">
                  <span className="sr-only">Aksi</span>
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {recent.map((tx) => {
                const sourceName = accountNameById.get(tx.accountId) ?? tx.accountId;
                const destName = tx.destinationAccountId
                  ? accountNameById.get(tx.destinationAccountId) ?? tx.destinationAccountId
                  : null;
                const categoryLabel = tx.categoryId
                  ? categoryNameById.get(tx.categoryId) ?? tx.categoryName
                  : null;

                return (
                  <tr key={tx.id} className="hover:bg-slate-50/70 transition-colors">
                    <td className="px-4 py-3 sm:px-5 text-xs text-slate-500 whitespace-nowrap tabular-nums">
                      {formatDateID(tx.transactionDate)}
                    </td>
                    <td className="px-4 py-3">
                      <p className="font-medium text-slate-900 text-xs sm:text-sm">
                        {tx.description}
                      </p>
                      {tx.notes ? (
                        <p className="mt-0.5 text-xs text-slate-500 truncate max-w-xs">
                          {tx.notes}
                        </p>
                      ) : null}
                    </td>
                    <td className="px-4 py-3 whitespace-nowrap">
                      {tx.transactionType === "TRANSFER" ? (
                        <TransactionTypeBadge type="TRANSFER" />
                      ) : (
                        <CategoryBadge
                          categoryName={categoryLabel}
                          transactionType={tx.transactionType}
                        />
                      )}
                    </td>
                    <td className="hidden md:table-cell px-4 py-3 text-xs text-slate-600 whitespace-nowrap">
                      {tx.transactionType === "TRANSFER" && destName
                        ? `${sourceName} → ${destName}`
                        : sourceName}
                    </td>
                    <td
                      className={`px-4 py-3 text-right text-xs sm:text-sm font-semibold whitespace-nowrap tabular-nums ${
                        tx.transactionType === "INCOME"
                          ? "text-emerald-700"
                          : tx.transactionType === "TRANSFER"
                            ? "text-slate-600"
                            : "text-slate-900"
                      }`}
                    >
                      {tx.transactionType === "INCOME"
                        ? "+"
                        : tx.transactionType === "EXPENSE"
                          ? "-"
                          : ""}
                      {formatIDR(tx.amount)}
                    </td>
                    <td className="px-4 py-3 text-right whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => onEdit(tx)}
                        aria-label={`Ubah ${tx.description}`}
                        className="rounded p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-400"
                      >
                        <Pencil className="h-3.5 w-3.5" strokeWidth={1.75} />
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
