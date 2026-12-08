import { useMemo, useState } from "react";
import {
  ArrowDownLeft,
  ArrowUpRight,
  Info,
  Pencil,
  Plus,
  Power,
  Search,
  Tags,
} from "lucide-react";
import { CategoryDialog } from "../components/categories/CategoryDialog";
import { ConfirmCategoryStatusDialog } from "../components/categories/ConfirmCategoryStatusDialog";
import { Badge } from "../components/ui/Badge";
import { Button } from "../components/ui/Button";
import { EmptyState } from "../components/ui/EmptyState";
import { useAppState } from "../context/useAppState";
import { isActiveTransaction } from "../domain/accounting";
import type { Category, CategoryType } from "../types/transaction";

interface CategorySectionProps {
  title: string;
  subtitle: string;
  categoryType: CategoryType;
  categories: readonly Category[];
  txCountByCategoryId: ReadonlyMap<string, number>;
  onEdit: (category: Category) => void;
  onToggleStatusRequest: (category: Category) => void;
  onOpenCreate: () => void;
}

function CategorySection({
  title,
  subtitle,
  categoryType,
  categories,
  txCountByCategoryId,
  onEdit,
  onToggleStatusRequest,
  onOpenCreate,
}: CategorySectionProps) {
  const isIncome = categoryType === "INCOME";
  const activeCount = categories.filter((cat) => cat.isActive).length;

  return (
    <section
      aria-label={`Kategori ${title}`}
      className="w-full min-w-0 overflow-hidden rounded-lg border border-slate-200 bg-white shadow-xs"
    >
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 px-4 py-3.5 sm:px-5 sm:py-4">
        <div className="flex items-center gap-2.5 min-w-0">
          {isIncome ? (
            <ArrowDownLeft className="h-4 w-4 shrink-0 text-emerald-600" strokeWidth={1.75} />
          ) : (
            <ArrowUpRight className="h-4 w-4 shrink-0 text-red-600" strokeWidth={1.75} />
          )}
          <div className="min-w-0">
            <h2 className="text-sm font-semibold text-slate-900">{title}</h2>
            <p className="mt-0.5 text-xs text-slate-500">{subtitle}</p>
          </div>
        </div>
        <Badge tone={isIncome ? "emerald" : "neutral"}>
          {activeCount} aktif dari {categories.length}
        </Badge>
      </div>

      {categories.length === 0 ? (
        <EmptyState
          icon={Tags}
          title={`Tidak ada kategori ${title.toLowerCase()} pada filter ini`}
          description="Ubah kata kunci pencarian atau tambahkan kategori baru."
          action={
            <Button variant="secondary" size="sm" onClick={onOpenCreate}>
              Tambah Kategori
            </Button>
          }
        />
      ) : (
        <ul className="divide-y divide-slate-100">
          {categories.map((cat) => {
            const txCount = txCountByCategoryId.get(cat.id) ?? 0;

            return (
              <li
                key={cat.id}
                className={`flex flex-col gap-3 px-4 py-3.5 sm:flex-row sm:items-center sm:justify-between sm:px-5 ${
                  cat.isActive ? "bg-white" : "bg-slate-50/70"
                }`}
              >
                <div className="min-w-0 space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="break-words text-sm font-semibold text-slate-900">
                      {cat.name}
                    </span>
                    <Badge tone={cat.isActive ? "emerald" : "neutral"}>
                      {cat.isActive ? "Aktif" : "Nonaktif"}
                    </Badge>
                    {cat.isDefault ? (
                      <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-medium text-slate-600">
                        Bawaan
                      </span>
                    ) : null}
                  </div>
                  <p className="text-xs text-slate-500 tabular-nums">
                    {isIncome ? "Pemasukan" : "Pengeluaran"} · {txCount} transaksi aktif
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => onEdit(cat)}
                  >
                    <Pencil className="h-3.5 w-3.5" strokeWidth={1.75} />
                    Ubah
                  </Button>

                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => onToggleStatusRequest(cat)}
                    className={
                      cat.isActive
                        ? "text-red-600 hover:bg-red-50 hover:text-red-700"
                        : "text-emerald-700 hover:bg-emerald-50 hover:text-emerald-800"
                    }
                  >
                    <Power className="h-3.5 w-3.5" strokeWidth={1.75} />
                    {cat.isActive ? "Nonaktifkan" : "Aktifkan kembali"}
                  </Button>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

export function CategoriesPage() {
  const {
    categories,
    transactions,
    addCategory,
    updateCategory,
    deactivateCategory,
    reactivateCategory,
  } = useAppState();

  const [search, setSearch] = useState("");
  const [showInactive, setShowInactive] = useState(true);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editingCategory, setEditingCategory] = useState<Category | null>(null);
  const [statusTarget, setStatusTarget] = useState<Category | null>(null);

  const txCountByCategoryId = useMemo(() => {
    const counts = new Map<string, number>();
    for (const tx of transactions) {
      if (!isActiveTransaction(tx) || !tx.categoryId) continue;
      counts.set(tx.categoryId, (counts.get(tx.categoryId) ?? 0) + 1);
    }
    return counts;
  }, [transactions]);

  const summary = useMemo(() => {
    let activeIncome = 0;
    let totalIncome = 0;
    let activeExpense = 0;
    let totalExpense = 0;
    let inactiveTotal = 0;

    for (const cat of categories) {
      if (cat.categoryType === "INCOME") {
        totalIncome += 1;
        if (cat.isActive) activeIncome += 1;
      } else {
        totalExpense += 1;
        if (cat.isActive) activeExpense += 1;
      }
      if (!cat.isActive) {
        inactiveTotal += 1;
      }
    }

    return {
      activeIncome,
      totalIncome,
      activeExpense,
      totalExpense,
      inactiveTotal,
    };
  }, [categories]);

  const filteredCategories = useMemo(() => {
    const query = search.trim().toLowerCase();
    return categories.filter((cat) => {
      if (!showInactive && !cat.isActive) return false;
      if (query && !cat.name.toLowerCase().includes(query)) return false;
      return true;
    });
  }, [categories, showInactive, search]);

  const incomeCategories = useMemo(
    () => filteredCategories.filter((cat) => cat.categoryType === "INCOME"),
    [filteredCategories]
  );

  const expenseCategories = useMemo(
    () => filteredCategories.filter((cat) => cat.categoryType === "EXPENSE"),
    [filteredCategories]
  );

  const handleOpenCreate = () => {
    setEditingCategory(null);
    setDialogOpen(true);
  };

  const handleOpenEdit = (category: Category) => {
    setEditingCategory(category);
    setDialogOpen(true);
  };

  const handleConfirmStatusChange = async (category: Category) => {
    if (category.isActive) {
      await deactivateCategory(category.id);
    } else {
      await reactivateCategory(category.id);
    }
  };

  return (
    <div className="w-full min-w-0 space-y-5 sm:space-y-6">
      {/* Header bar */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <p className="text-sm text-slate-600">
          Kelola kategori pemasukan dan pengeluaran yang digunakan saat mencatat transaksi.
        </p>

        <Button
          variant="primary"
          size="md"
          onClick={handleOpenCreate}
          className="self-start sm:self-auto shrink-0"
        >
          <Plus className="h-4 w-4" strokeWidth={2} />
          Tambah Kategori
        </Button>
      </div>

      {/* Accounting rule notice */}
      <div className="flex items-start gap-2.5 rounded-md border border-slate-200 bg-white px-4 py-3 text-xs text-slate-600 shadow-xs">
        <Info className="mt-0.5 h-4 w-4 shrink-0 text-slate-500" strokeWidth={1.75} />
        <span>
          Kategori hanya berlaku untuk transaksi pemasukan dan pengeluaran (transfer antar rekening tidak memiliki kategori). Menonaktifkan kategori tidak menghapus atau mengubah riwayat transaksi serta laporan historis.
        </span>
      </div>

      {/* Summary strip */}
      <section
        aria-label="Ringkasan kategori"
        className="w-full min-w-0 overflow-hidden rounded-lg border border-slate-200 bg-white shadow-xs"
      >
        <div className="grid grid-cols-1 divide-y divide-slate-200 sm:grid-cols-3 sm:divide-y-0 sm:divide-x">
          <div className="min-w-0 p-4 sm:p-5">
            <div className="flex items-center justify-between text-xs font-medium text-slate-500">
              <span>Kategori pemasukan aktif</span>
              <ArrowDownLeft className="h-4 w-4 text-emerald-600" strokeWidth={1.75} />
            </div>
            <p className="mt-2 text-2xl font-semibold text-slate-900 tabular-nums">
              {summary.activeIncome}
            </p>
            <p className="mt-1 text-xs text-slate-500">
              dari {summary.totalIncome} kategori pemasukan terdaftar
            </p>
          </div>

          <div className="min-w-0 p-4 sm:p-5">
            <div className="flex items-center justify-between text-xs font-medium text-slate-500">
              <span>Kategori pengeluaran aktif</span>
              <ArrowUpRight className="h-4 w-4 text-red-600" strokeWidth={1.75} />
            </div>
            <p className="mt-2 text-2xl font-semibold text-slate-900 tabular-nums">
              {summary.activeExpense}
            </p>
            <p className="mt-1 text-xs text-slate-500">
              dari {summary.totalExpense} kategori pengeluaran terdaftar
            </p>
          </div>

          <div className="min-w-0 p-4 sm:p-5">
            <div className="flex items-center justify-between text-xs font-medium text-slate-500">
              <span>Kategori nonaktif</span>
              <Tags className="h-4 w-4 text-slate-400" strokeWidth={1.75} />
            </div>
            <p className="mt-2 text-2xl font-semibold text-slate-900 tabular-nums">
              {summary.inactiveTotal}
            </p>
            <p className="mt-1 text-xs text-slate-500">
              Tetap tersimpan untuk riwayat &amp; laporan lama
            </p>
          </div>
        </div>
      </section>

      {/* Filter bar */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="relative w-full sm:w-72">
          <Search
            className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400"
            strokeWidth={1.75}
          />
          <input
            type="search"
            aria-label="Cari kategori"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Cari nama kategori..."
            className="h-9 w-full rounded-md border border-slate-300 bg-white pl-9 pr-3 text-sm text-slate-900 placeholder:text-slate-400 focus:border-slate-900 focus:outline-none focus:ring-1 focus:ring-slate-900"
          />
        </div>

        <label className="inline-flex cursor-pointer items-center gap-2 self-start rounded-md border border-slate-200 bg-white px-3 py-1.5 text-xs text-slate-700 sm:self-auto">
          <input
            type="checkbox"
            checked={showInactive}
            onChange={(e) => setShowInactive(e.target.checked)}
            className="h-3.5 w-3.5 rounded border-slate-300 text-slate-900 focus:ring-slate-900"
          />
          Tampilkan kategori nonaktif
        </label>
      </div>

      {/* Category groups */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        <CategorySection
          title="Pemasukan"
          subtitle="Dipakai untuk mencatat arus dana masuk seperti gaji atau pendapatan lepas"
          categoryType="INCOME"
          categories={incomeCategories}
          txCountByCategoryId={txCountByCategoryId}
          onEdit={handleOpenEdit}
          onToggleStatusRequest={setStatusTarget}
          onOpenCreate={handleOpenCreate}
        />

        <CategorySection
          title="Pengeluaran"
          subtitle="Dipakai untuk mengklasifikasikan biaya dan rincian pengeluaran"
          categoryType="EXPENSE"
          categories={expenseCategories}
          txCountByCategoryId={txCountByCategoryId}
          onEdit={handleOpenEdit}
          onToggleStatusRequest={setStatusTarget}
          onOpenCreate={handleOpenCreate}
        />
      </div>

      <CategoryDialog
        open={dialogOpen}
        onClose={() => {
          setDialogOpen(false);
          setEditingCategory(null);
        }}
        existingCategories={categories}
        initialCategory={editingCategory}
        onCreate={async (name, categoryType) => {
          await addCategory(name, categoryType);
        }}
        onUpdate={async (id, name) => {
          await updateCategory(id, name);
        }}
      />

      <ConfirmCategoryStatusDialog
        category={statusTarget}
        historicalTxCount={statusTarget ? txCountByCategoryId.get(statusTarget.id) ?? 0 : 0}
        onClose={() => setStatusTarget(null)}
        onConfirm={handleConfirmStatusChange}
      />
    </div>
  );
}
