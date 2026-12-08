import { useMemo, useState } from "react";
import { useOutletContext } from "react-router-dom";
import {
  ArchiveRestore,
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  ChevronLeft,
  ChevronRight,
  Download,
  Pencil,
  Receipt,
  RotateCcw,
  Search,
  Trash2,
} from "lucide-react";
import type { AppOutletContext } from "../components/layout/AppLayout";
import { ConfirmDeleteDialog } from "../components/transactions/ConfirmDeleteDialog";
import { Badge, CategoryBadge, TransactionTypeBadge } from "../components/ui/Badge";
import { Button } from "../components/ui/Button";
import { EmptyState } from "../components/ui/EmptyState";
import { useAppState } from "../context/useAppState";
import { computePeriodFlowSummary } from "../domain/accounting";
import {
  exportTransactionsToCsv,
  filterAndSortTransactions,
} from "../services/transactionService";
import type {
  AccountingTransactionType,
  LedgerSortField,
  LedgerTransaction,
  LedgerTransactionFilters,
} from "../types/transaction";
import { formatIDR } from "../utils/currency";
import { formatDateID } from "../utils/date";

const PAGE_SIZE = 10;

const INITIAL_FILTERS: LedgerTransactionFilters = {
  search: "",
  transactionType: "ALL",
  accountId: "ALL",
  categoryId: "ALL",
  dateFrom: "",
  dateTo: "",
  sortField: "transactionDate",
  sortDirection: "desc",
  includeDeleted: false,
};

export function TransactionsPage() {
  const {
    accounts,
    categories,
    transactions,
    softDeleteTransaction,
    restoreTransaction,
  } = useAppState();
  const { openCreateDialog, openEditDialog } = useOutletContext<AppOutletContext>();

  const [filters, setFilters] = useState<LedgerTransactionFilters>(INITIAL_FILTERS);
  const [page, setPage] = useState(1);
  const [deletingTx, setDeletingTx] = useState<LedgerTransaction | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const filterableAccounts = useMemo(
    () => accounts.filter((acc) => acc.deletedAt === null),
    [accounts]
  );
  const filterableCategories = categories;

  const accountNameById = useMemo(
    () => new Map(accounts.map((acc) => [acc.id, acc.name])),
    [accounts]
  );
  const categoryNameById = useMemo(
    () => new Map(categories.map((cat) => [cat.id, cat.name])),
    [categories]
  );

  const filtered = useMemo(
    () => filterAndSortTransactions(transactions, filters, accounts, categories),
    [transactions, filters, accounts, categories]
  );

  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const startIndex = (safePage - 1) * PAGE_SIZE;
  const paginatedRows = filtered.slice(startIndex, startIndex + PAGE_SIZE);

  const hasInvertedDateRange =
    Boolean(filters.dateFrom) && Boolean(filters.dateTo) && filters.dateFrom > filters.dateTo;

  const hasActiveFilters =
    filters.search.trim() !== "" ||
    filters.transactionType !== "ALL" ||
    filters.accountId !== "ALL" ||
    filters.categoryId !== "ALL" ||
    filters.dateFrom !== "" ||
    filters.dateTo !== "" ||
    Boolean(filters.includeDeleted);

  const updateFilter = <K extends keyof LedgerTransactionFilters>(
    key: K,
    value: LedgerTransactionFilters[K]
  ) => {
    setFilters((prev) => ({ ...prev, [key]: value }));
    setPage(1);
  };

  const toggleSort = (field: LedgerSortField) => {
    setFilters((prev) => {
      if (prev.sortField === field) {
        return {
          ...prev,
          sortDirection: prev.sortDirection === "desc" ? "asc" : "desc",
        };
      }
      return {
        ...prev,
        sortField: field,
        sortDirection: "desc",
      };
    });
    setPage(1);
  };

  const resetFilters = () => {
    setFilters(INITIAL_FILTERS);
    setPage(1);
  };

  const renderSortIcon = (field: LedgerSortField) => {
    if (filters.sortField !== field) {
      return <ArrowUpDown className="h-3.5 w-3.5 text-slate-400" strokeWidth={1.75} />;
    }
    return filters.sortDirection === "asc" ? (
      <ArrowUp className="h-3.5 w-3.5 text-slate-900" strokeWidth={2} />
    ) : (
      <ArrowDown className="h-3.5 w-3.5 text-slate-900" strokeWidth={2} />
    );
  };

  // Pure calculation engine excludes TRANSFER and soft-deleted transactions automatically.
  const filteredTotals = useMemo(
    () => computePeriodFlowSummary(filtered, "all"),
    [filtered]
  );

  const handleRestore = async (id: string) => {
    setActionError(null);
    try {
      await restoreTransaction(id);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : "Gagal memulihkan transaksi.");
    }
  };

  const handleExportCsv = () => {
    exportTransactionsToCsv(filtered, accounts, categories, "arus-transaksi-terfilter");
  };

  return (
    <div className="w-full min-w-0 space-y-5">
      {/* Toolbar header */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <p className="text-sm text-slate-600">
          Cari, saring, dan kelola catatan pemasukan, pengeluaran, serta transfer antar rekening.
        </p>

        <div className="flex flex-wrap items-center gap-2.5 self-start sm:self-auto">
          <label className="inline-flex items-center gap-2 rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-700 cursor-pointer">
            <input
              type="checkbox"
              checked={Boolean(filters.includeDeleted)}
              onChange={(e) => updateFilter("includeDeleted", e.target.checked)}
              className="h-3.5 w-3.5 rounded border-slate-300 text-slate-900 focus:ring-slate-900"
            />
            Tampilkan terhapus
          </label>

          <Button
            variant="secondary"
            size="sm"
            onClick={handleExportCsv}
            disabled={filtered.every((tx) => tx.deletedAt !== null)}
          >
            <Download className="h-3.5 w-3.5" strokeWidth={1.75} />
            Ekspor CSV
          </Button>
        </div>
      </div>

      {actionError ? (
        <div className="rounded-md border border-red-200 bg-red-50 px-4 py-2.5 text-xs text-red-700">
          {actionError}
        </div>
      ) : null}

      {/* Unified Filter & Ledger Container */}
      <section className="w-full min-w-0 overflow-hidden rounded-lg border border-slate-200 bg-white shadow-xs">
        {/* Filter controls */}
        <div className="border-b border-slate-200 p-4 space-y-3">
          <div className="grid grid-cols-1 gap-3 md:grid-cols-12">
            <div className="relative md:col-span-4">
              <Search
                className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400"
                strokeWidth={1.75}
              />
              <input
                type="search"
                aria-label="Cari transaksi"
                value={filters.search}
                onChange={(e) => updateFilter("search", e.target.value)}
                placeholder="Cari deskripsi, rekening, atau catatan..."
                className="w-full rounded-md border border-slate-300 bg-white py-1.5 pl-9 pr-3 text-sm text-slate-900 placeholder:text-slate-400 focus:border-slate-900 focus:outline-none focus:ring-1 focus:ring-slate-900"
              />
            </div>

            <div className="md:col-span-2">
              <select
                aria-label="Filter tipe transaksi"
                value={filters.transactionType}
                onChange={(e) =>
                  updateFilter("transactionType", e.target.value as "ALL" | AccountingTransactionType)
                }
                className="w-full rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-sm text-slate-900 focus:border-slate-900 focus:outline-none focus:ring-1 focus:ring-slate-900"
              >
                <option value="ALL">Semua tipe</option>
                <option value="INCOME">Pemasukan</option>
                <option value="EXPENSE">Pengeluaran</option>
                <option value="TRANSFER">Transfer</option>
              </select>
            </div>

            <div className="md:col-span-3">
              <select
                aria-label="Filter rekening"
                value={filters.accountId}
                onChange={(e) => updateFilter("accountId", e.target.value)}
                className="w-full rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-sm text-slate-900 focus:border-slate-900 focus:outline-none focus:ring-1 focus:ring-slate-900"
              >
                <option value="ALL">Semua rekening</option>
                {filterableAccounts.map((acc) => (
                  <option key={acc.id} value={acc.id}>
                    {acc.isActive ? acc.name : `${acc.name} (Nonaktif)`}
                  </option>
                ))}
              </select>
            </div>

            <div className="md:col-span-3">
              <select
                aria-label="Filter kategori"
                value={filters.categoryId}
                onChange={(e) => updateFilter("categoryId", e.target.value)}
                className="w-full rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-sm text-slate-900 focus:border-slate-900 focus:outline-none focus:ring-1 focus:ring-slate-900"
              >
                <option value="ALL">Semua kategori</option>
                {filterableCategories.map((cat) => (
                  <option key={cat.id} value={cat.id}>
                    {cat.isActive ? cat.name : `${cat.name} (Nonaktif)`}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 md:max-w-md">
            <input
              type="date"
              aria-label="Tanggal mulai"
              value={filters.dateFrom}
              onChange={(e) => updateFilter("dateFrom", e.target.value)}
              className="w-full rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs sm:text-sm text-slate-900 tabular-nums focus:border-slate-900 focus:outline-none focus:ring-1 focus:ring-slate-900"
            />
            <input
              type="date"
              aria-label="Tanggal akhir"
              value={filters.dateTo}
              onChange={(e) => updateFilter("dateTo", e.target.value)}
              className="w-full rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs sm:text-sm text-slate-900 tabular-nums focus:border-slate-900 focus:outline-none focus:ring-1 focus:ring-slate-900"
            />
          </div>

          {hasInvertedDateRange ? (
            <p className="text-xs text-red-600">
              Tanggal mulai lebih besar dari tanggal akhir; sesuaikan rentang tanggal.
            </p>
          ) : null}

          <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500">
            <div className="flex flex-wrap items-center gap-4 tabular-nums">
              <span>
                Menampilkan <strong className="font-semibold text-slate-800">{filtered.length}</strong>{" "}
                entri
              </span>
              <span>
                Pemasukan aktif:{" "}
                <strong className="font-semibold text-emerald-700">
                  {formatIDR(filteredTotals.income)}
                </strong>
              </span>
              <span>
                Pengeluaran aktif:{" "}
                <strong className="font-semibold text-slate-900">
                  {formatIDR(filteredTotals.expenses)}
                </strong>
              </span>
            </div>

            {hasActiveFilters ? (
              <button
                type="button"
                onClick={resetFilters}
                className="inline-flex items-center gap-1 font-medium text-slate-700 hover:text-slate-900"
              >
                <RotateCcw className="h-3 w-3" strokeWidth={1.75} />
                Reset filter
              </button>
            ) : null}
          </div>
        </div>

        {/* Table */}
        {paginatedRows.length === 0 ? (
          <EmptyState
            icon={Receipt}
            title={
              transactions.length === 0
                ? "Belum ada transaksi"
                : "Tidak ada transaksi yang sesuai filter"
            }
            description={
              transactions.length === 0
                ? "Mulai catat pemasukan, pengeluaran, atau transfer pertama Anda."
                : "Coba ubah kata kunci pencarian, rekening, kategori, atau rentang tanggal."
            }
            action={
              transactions.length === 0 ? (
                <Button variant="primary" size="sm" onClick={openCreateDialog}>
                  Catat transaksi
                </Button>
              ) : (
                <Button variant="secondary" size="sm" onClick={resetFilters}>
                  Reset filter
                </Button>
              )
            }
          />
        ) : (
          <div className="w-full overflow-x-auto">
            <table className="w-full border-collapse text-left text-sm">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50/70 text-[11px] font-medium uppercase tracking-wider text-slate-500">
                  <th scope="col" className="px-4 py-2.5">
                    <button
                      type="button"
                      onClick={() => toggleSort("transactionDate")}
                      className="inline-flex items-center gap-1 font-medium uppercase tracking-wider text-slate-600 hover:text-slate-900"
                    >
                      Tanggal
                      {renderSortIcon("transactionDate")}
                    </button>
                  </th>
                  <th scope="col" className="px-4 py-2.5">Deskripsi</th>
                  <th scope="col" className="px-4 py-2.5">Kategori</th>
                  <th scope="col" className="hidden sm:table-cell px-4 py-2.5">Tipe</th>
                  <th scope="col" className="hidden lg:table-cell px-4 py-2.5">Rekening</th>
                  <th scope="col" className="px-4 py-2.5 text-right">
                    <button
                      type="button"
                      onClick={() => toggleSort("amount")}
                      className="inline-flex items-center justify-end gap-1 font-medium uppercase tracking-wider text-slate-600 hover:text-slate-900"
                    >
                      Nominal
                      {renderSortIcon("amount")}
                    </button>
                  </th>
                  <th scope="col" className="px-4 py-2.5 text-right">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {paginatedRows.map((tx) => {
                  const isDeleted = tx.deletedAt !== null;
                  const sourceName = accountNameById.get(tx.accountId) ?? tx.accountId;
                  const destName = tx.destinationAccountId
                    ? accountNameById.get(tx.destinationAccountId) ?? tx.destinationAccountId
                    : null;
                  const categoryLabel = tx.categoryId
                    ? categoryNameById.get(tx.categoryId) ?? tx.categoryName
                    : null;

                  return (
                    <tr
                      key={tx.id}
                      className={`transition-colors ${
                        isDeleted ? "bg-slate-50/60 opacity-65" : "hover:bg-slate-50/70"
                      }`}
                    >
                      <td className="px-4 py-3 text-xs text-slate-500 whitespace-nowrap tabular-nums">
                        {formatDateID(tx.transactionDate)}
                      </td>
                      <td className="px-4 py-3">
                        <div className="flex flex-wrap items-center gap-2">
                          <p
                            className={`font-medium text-xs sm:text-sm ${
                              isDeleted ? "line-through text-slate-500" : "text-slate-900"
                            }`}
                          >
                            {tx.description}
                          </p>
                          {isDeleted ? <Badge tone="red">Terhapus</Badge> : null}
                        </div>
                        {tx.notes ? (
                          <p className="mt-0.5 text-xs text-slate-500 max-w-sm truncate">
                            {tx.notes}
                          </p>
                        ) : null}
                      </td>
                      <td className="px-4 py-3 whitespace-nowrap">
                        <CategoryBadge
                          categoryName={categoryLabel}
                          transactionType={tx.transactionType}
                        />
                      </td>
                      <td className="hidden sm:table-cell px-4 py-3 text-xs whitespace-nowrap">
                        <TransactionTypeBadge type={tx.transactionType} />
                      </td>
                      <td className="hidden lg:table-cell px-4 py-3 text-xs text-slate-600 whitespace-nowrap">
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
                        {isDeleted ? (
                          <button
                            type="button"
                            onClick={() => void handleRestore(tx.id)}
                            aria-label={`Pulihkan ${tx.description}`}
                            title="Pulihkan transaksi"
                            className="inline-flex items-center gap-1 rounded px-2 py-1 text-xs font-medium text-emerald-700 hover:bg-emerald-50"
                          >
                            <ArchiveRestore className="h-3.5 w-3.5" strokeWidth={1.75} />
                            Pulihkan
                          </button>
                        ) : (
                          <div className="inline-flex items-center justify-end gap-1">
                            <button
                              type="button"
                              onClick={() => openEditDialog(tx)}
                              aria-label={`Ubah ${tx.description}`}
                              className="rounded p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-400"
                            >
                              <Pencil className="h-3.5 w-3.5" strokeWidth={1.75} />
                            </button>
                            <button
                              type="button"
                              onClick={() => setDeletingTx(tx)}
                              aria-label={`Hapus ${tx.description}`}
                              className="rounded p-1.5 text-slate-400 hover:bg-red-50 hover:text-red-600 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-400"
                            >
                              <Trash2 className="h-3.5 w-3.5" strokeWidth={1.75} />
                            </button>
                          </div>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}

        {/* Pagination */}
        {filtered.length > 0 ? (
          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 px-4 py-3 text-xs text-slate-600">
            <span className="tabular-nums">
              Menampilkan {startIndex + 1}–{Math.min(startIndex + PAGE_SIZE, filtered.length)} dari{" "}
              {filtered.length}
            </span>

            <div className="flex items-center gap-1.5">
              <Button
                variant="secondary"
                size="sm"
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                disabled={safePage <= 1}
              >
                <ChevronLeft className="h-3.5 w-3.5" strokeWidth={1.75} />
                Sebelumnya
              </Button>
              <span className="px-2 tabular-nums">
                Halaman {safePage} dari {totalPages}
              </span>
              <Button
                variant="secondary"
                size="sm"
                onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                disabled={safePage >= totalPages}
              >
                Berikutnya
                <ChevronRight className="h-3.5 w-3.5" strokeWidth={1.75} />
              </Button>
            </div>
          </div>
        ) : null}
      </section>

      <ConfirmDeleteDialog
        transaction={deletingTx}
        onClose={() => setDeletingTx(null)}
        onConfirm={async (id, reason) => {
          await softDeleteTransaction(id, reason);
        }}
      />
    </div>
  );
}
