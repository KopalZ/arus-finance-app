import { useState } from "react";
import { AlertTriangle, CheckCircle2 } from "lucide-react";
import type { Category } from "../../types/transaction";
import { Badge } from "../ui/Badge";
import { Button } from "../ui/Button";
import { Modal } from "../ui/Modal";

interface ConfirmCategoryStatusDialogProps {
  category: Category | null;
  historicalTxCount: number;
  onClose: () => void;
  onConfirm: (category: Category) => Promise<void>;
}

export function ConfirmCategoryStatusDialog({
  category,
  historicalTxCount,
  onClose,
  onConfirm,
}: ConfirmCategoryStatusDialogProps) {
  const [isProcessing, setIsProcessing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const isDeactivating = Boolean(category?.isActive);

  const handleClose = () => {
    setError(null);
    onClose();
  };

  const handleConfirm = async () => {
    if (!category) return;
    setError(null);
    setIsProcessing(true);
    try {
      await onConfirm(category);
      onClose();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Gagal memperbarui status kategori."
      );
    } finally {
      setIsProcessing(false);
    }
  };

  return (
    <Modal
      open={Boolean(category)}
      onClose={handleClose}
      title={isDeactivating ? "Nonaktifkan kategori" : "Aktifkan kembali kategori"}
      maxWidthClass="max-w-md"
    >
      {category ? (
        <div className="space-y-4">
          {isDeactivating ? (
            <div className="flex items-start gap-3 rounded-md border border-amber-200 bg-amber-50/70 p-3">
              <AlertTriangle
                className="mt-0.5 h-4 w-4 shrink-0 text-amber-700"
                strokeWidth={1.75}
              />
              <div className="text-xs text-slate-700 leading-relaxed">
                <p className="font-medium text-slate-900">
                  Kategori ini akan dinonaktifkan, bukan dihapus permanen.
                </p>
                <ul className="mt-1.5 list-disc space-y-1 pl-4">
                  <li>Kategori nonaktif tidak dapat dipilih saat mencatat transaksi baru.</li>
                  <li>
                    Seluruh transaksi dan laporan historis tetap mempertahankan nama serta nilai kategori ini.
                  </li>
                  <li>Anda dapat mengaktifkan kembali kategori ini kapan saja.</li>
                </ul>
              </div>
            </div>
          ) : (
            <div className="flex items-start gap-3 rounded-md border border-emerald-200 bg-emerald-50/70 p-3">
              <CheckCircle2
                className="mt-0.5 h-4 w-4 shrink-0 text-emerald-700"
                strokeWidth={1.75}
              />
              <div className="text-xs text-slate-700 leading-relaxed">
                <p className="font-medium text-slate-900">
                  Aktifkan kembali {category.name}?
                </p>
                <p className="mt-1">
                  Kategori akan kembali muncul pada pilihan transaksi baru sesuai jenisnya.
                </p>
              </div>
            </div>
          )}

          <div className="flex items-center justify-between gap-2 rounded-md border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-xs">
            <div className="min-w-0">
              <p className="truncate font-semibold text-slate-900">{category.name}</p>
              <p className="mt-0.5 text-slate-500">
                {historicalTxCount} transaksi aktif tercatat menggunakan kategori ini
              </p>
            </div>
            <Badge tone={category.categoryType === "INCOME" ? "emerald" : "neutral"}>
              {category.categoryType === "INCOME" ? "Pemasukan" : "Pengeluaran"}
            </Badge>
          </div>

          {error ? (
            <div className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">
              {error}
            </div>
          ) : null}

          <div className="flex items-center justify-end gap-2 pt-1">
            <Button variant="secondary" onClick={handleClose} disabled={isProcessing}>
              Batal
            </Button>
            <Button
              variant={isDeactivating ? "danger" : "primary"}
              disabled={isProcessing}
              onClick={() => void handleConfirm()}
            >
              {isProcessing
                ? "Memproses..."
                : isDeactivating
                  ? "Ya, nonaktifkan"
                  : "Aktifkan kembali"}
            </Button>
          </div>
        </div>
      ) : null}
    </Modal>
  );
}
