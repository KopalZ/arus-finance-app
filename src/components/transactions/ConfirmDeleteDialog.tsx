import { useState } from "react";
import { AlertTriangle } from "lucide-react";
import type { LedgerTransaction } from "../../types/transaction";
import { formatIDR } from "../../utils/currency";
import { formatDateID } from "../../utils/date";
import { Button } from "../ui/Button";
import { Modal } from "../ui/Modal";

interface ConfirmDeleteDialogProps {
  transaction: LedgerTransaction | null;
  onClose: () => void;
  onConfirm: (id: string, reason?: string) => Promise<void>;
}

export function ConfirmDeleteDialog({
  transaction,
  onClose,
  onConfirm,
}: ConfirmDeleteDialogProps) {
  const [reason, setReason] = useState("");
  const [isDeleting, setIsDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  const handleClose = () => {
    setDeleteError(null);
    onClose();
  };

  const handleConfirm = async () => {
    if (!transaction) return;
    setDeleteError(null);
    setIsDeleting(true);
    try {
      await onConfirm(transaction.id, reason.trim() || undefined);
      setReason("");
      onClose();
    } catch (err) {
      setDeleteError(
        err instanceof Error ? err.message : "Gagal menghapus transaksi."
      );
    } finally {
      setIsDeleting(false);
    }
  };

  return (
    <Modal
      open={Boolean(transaction)}
      onClose={handleClose}
      title="Hapus transaksi (Soft delete)"
      maxWidthClass="max-w-md"
    >
      {transaction ? (
        <div className="space-y-4">
          <div className="flex items-start gap-3 rounded-md border border-red-200 bg-red-50/70 p-3">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-red-600" strokeWidth={1.75} />
            <div className="text-xs text-slate-700 leading-relaxed">
              <p className="font-medium text-slate-900">
                Yakin ingin menghapus transaksi ini dari perhitungan?
              </p>
              <p className="mt-1">
                {transaction.transactionType === "TRANSFER"
                  ? "Karena ini transaksi transfer, penghapusan akan membalik efek saldo pada rekening asal maupun tujuan secara bersamaan. Entri tetap disimpan untuk audit dan dapat dipulihkan."
                  : "Transaksi akan dikeluarkan dari saldo rekening, dasbor, laporan, dan ekspor CSV, namun tetap dapat dipulihkan."}
              </p>
            </div>
          </div>

          <div className="rounded-md border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-xs">
            <div className="flex items-center justify-between gap-2">
              <span className="font-medium text-slate-900 truncate">{transaction.description}</span>
              <span className="font-semibold text-slate-900 tabular-nums shrink-0">
                {formatIDR(transaction.amount)}
              </span>
            </div>
            <div className="mt-1 flex items-center justify-between text-slate-500">
              <span>
                {transaction.transactionType === "TRANSFER"
                  ? "Transfer"
                  : transaction.categoryName ?? "Lainnya"}
              </span>
              <span className="tabular-nums">{formatDateID(transaction.transactionDate)}</span>
            </div>
          </div>

          <div>
            <label htmlFor="delete-reason" className="block text-xs font-medium text-slate-700 mb-1">
              Alasan penghapusan <span className="font-normal text-slate-400">(opsional)</span>
            </label>
            <input
              id="delete-reason"
              type="text"
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="mis. Entri duplikat atau salah catat"
              className="w-full rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs text-slate-900 placeholder:text-slate-400 focus:border-slate-900 focus:outline-none focus:ring-1 focus:ring-slate-900"
            />
          </div>

          {deleteError ? (
            <div className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">
              {deleteError}
            </div>
          ) : null}

          <div className="flex items-center justify-end gap-2 pt-1">
            <Button variant="secondary" onClick={handleClose} disabled={isDeleting}>
              Batal
            </Button>
            <Button
              variant="danger"
              disabled={isDeleting}
              onClick={() => void handleConfirm()}
            >
              {isDeleting ? "Menghapus..." : "Hapus transaksi"}
            </Button>
          </div>
        </div>
      ) : null}
    </Modal>
  );
}
