import { useState } from "react";
import type { FormEvent } from "react";
import { ArrowDownLeft, ArrowUpRight, Info } from "lucide-react";
import type { Category, CategoryType } from "../../types/transaction";
import { Badge } from "../ui/Badge";
import { Button } from "../ui/Button";
import { Modal } from "../ui/Modal";

interface CategoryDialogProps {
  open: boolean;
  onClose: () => void;
  existingCategories: readonly Category[];
  initialCategory?: Category | null;
  onCreate: (name: string, categoryType: CategoryType) => Promise<void>;
  onUpdate: (id: string, name: string) => Promise<void>;
}

interface FormErrors {
  name?: string;
  submit?: string;
}

function CategoryFormBody({
  existingCategories,
  initialCategory,
  onClose,
  onCreate,
  onUpdate,
}: Omit<CategoryDialogProps, "open">) {
  const isEditing = Boolean(initialCategory);
  const [name, setName] = useState(initialCategory?.name ?? "");
  const [categoryType, setCategoryType] = useState<CategoryType>(
    initialCategory?.categoryType ?? "EXPENSE"
  );
  const [errors, setErrors] = useState<FormErrors>({});
  const [isSubmitting, setIsSubmitting] = useState(false);

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    const trimmed = name.trim();

    if (!trimmed) {
      setErrors({ name: "Nama kategori wajib diisi." });
      return;
    }

    const effectiveType: CategoryType = initialCategory
      ? initialCategory.categoryType
      : categoryType;

    const duplicate = existingCategories.find(
      (cat) =>
        cat.id !== initialCategory?.id &&
        cat.categoryType === effectiveType &&
        cat.name.toLowerCase() === trimmed.toLowerCase()
    );

    if (duplicate) {
      setErrors({
        name: duplicate.isActive
          ? "Kategori dengan nama dan jenis yang sama sudah ada."
          : "Kategori nonaktif dengan nama dan jenis yang sama sudah ada. Aktifkan kembali dari daftar kategori.",
      });
      return;
    }

    setErrors({});
    setIsSubmitting(true);
    try {
      if (initialCategory) {
        await onUpdate(initialCategory.id, trimmed);
      } else {
        await onCreate(trimmed, categoryType);
      }
      onClose();
    } catch (err) {
      setErrors({
        submit:
          err instanceof Error
            ? err.message
            : "Gagal menyimpan kategori. Periksa kembali isian Anda.",
      });
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <form onSubmit={(e) => void handleSubmit(e)} noValidate className="space-y-4">
      {isEditing && initialCategory ? (
        <div className="space-y-2 rounded-md border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-xs">
          <div className="flex items-center justify-between gap-2">
            <span className="text-slate-500">Jenis kategori</span>
            <Badge tone={initialCategory.categoryType === "INCOME" ? "emerald" : "neutral"}>
              {initialCategory.categoryType === "INCOME" ? "Pemasukan (INCOME)" : "Pengeluaran (EXPENSE)"}
            </Badge>
          </div>
          <p className="text-[11px] text-slate-500 leading-relaxed">
            Mengubah nama kategori mempertahankan ID kategori ini sehingga transaksi dan laporan historis tetap utuh.
          </p>
        </div>
      ) : (
        <div>
          <span className="mb-1.5 block text-xs font-medium text-slate-700">
            Jenis kategori <span className="text-red-600">*</span>
          </span>
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => {
                setCategoryType("EXPENSE");
                setErrors({});
              }}
              aria-pressed={categoryType === "EXPENSE"}
              className={`flex items-center justify-center gap-1.5 rounded-md border px-3 py-2 text-xs sm:text-sm font-medium transition-colors ${
                categoryType === "EXPENSE"
                  ? "border-red-300 bg-red-50 text-red-700"
                  : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50"
              }`}
            >
              <ArrowUpRight className="h-4 w-4 shrink-0" strokeWidth={1.75} />
              Pengeluaran
            </button>

            <button
              type="button"
              onClick={() => {
                setCategoryType("INCOME");
                setErrors({});
              }}
              aria-pressed={categoryType === "INCOME"}
              className={`flex items-center justify-center gap-1.5 rounded-md border px-3 py-2 text-xs sm:text-sm font-medium transition-colors ${
                categoryType === "INCOME"
                  ? "border-emerald-300 bg-emerald-50 text-emerald-700"
                  : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50"
              }`}
            >
              <ArrowDownLeft className="h-4 w-4 shrink-0" strokeWidth={1.75} />
              Pemasukan
            </button>
          </div>
          <p className="mt-1.5 flex items-center gap-1.5 text-[11px] text-slate-500">
            <Info className="h-3.5 w-3.5 shrink-0 text-slate-400" strokeWidth={1.75} />
            Transaksi transfer antar rekening tidak menggunakan kategori.
          </p>
        </div>
      )}

      <div>
        <label htmlFor="cat-name" className="mb-1 block text-xs font-medium text-slate-700">
          Nama kategori <span className="text-red-600">*</span>
        </label>
        <input
          id="cat-name"
          type="text"
          value={name}
          onChange={(e) => {
            setName(e.target.value);
            if (errors.name || errors.submit) setErrors({});
          }}
          placeholder={
            (initialCategory?.categoryType ?? categoryType) === "INCOME"
              ? "mis. Bonus Tahunan, Dividen"
              : "mis. Kesehatan, Pendidikan"
          }
          className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-slate-900 focus:outline-none focus:ring-1 focus:ring-slate-900"
        />
        {errors.name ? <p className="mt-1 text-xs text-red-600">{errors.name}</p> : null}
      </div>

      {errors.submit ? (
        <div className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">
          {errors.submit}
        </div>
      ) : null}

      <div className="flex items-center justify-end gap-2 border-t border-slate-200 pt-4">
        <Button variant="secondary" onClick={onClose} disabled={isSubmitting}>
          Batal
        </Button>
        <Button type="submit" variant="primary" disabled={isSubmitting}>
          {isSubmitting
            ? "Menyimpan..."
            : isEditing
              ? "Simpan perubahan"
              : "Tambah kategori"}
        </Button>
      </div>
    </form>
  );
}

export function CategoryDialog({
  open,
  onClose,
  existingCategories,
  initialCategory,
  onCreate,
  onUpdate,
}: CategoryDialogProps) {
  const isEditing = Boolean(initialCategory);

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={isEditing ? "Ubah nama kategori" : "Tambah kategori"}
      description={
        isEditing
          ? "Perbarui nama tampilan kategori tanpa mengubah transaksi historis."
          : "Buat kategori baru untuk mengelompokkan pemasukan atau pengeluaran."
      }
      maxWidthClass="max-w-md"
    >
      {open ? (
        <CategoryFormBody
          key={initialCategory?.id ?? "new"}
          existingCategories={existingCategories}
          initialCategory={initialCategory}
          onClose={onClose}
          onCreate={onCreate}
          onUpdate={onUpdate}
        />
      ) : null}
    </Modal>
  );
}
