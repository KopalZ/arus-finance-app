import { useState } from "react";
import { AlertTriangle, CheckCircle2 } from "lucide-react";
import type { Account } from "../../types/account";
import { Button } from "../ui/Button";
import { Modal } from "../ui/Modal";

interface ConfirmAccountStatusDialogProps {
  account: Account | null;
  onClose: () => void;
  onConfirm: (account: Account) => Promise<void>;
}

export function ConfirmAccountStatusDialog({
  account,
  onClose,
  onConfirm,
}: ConfirmAccountStatusDialogProps) {
  const [isProcessing, setIsProcessing] = useState(false);

  const isDeactivating = Boolean(account?.isActive);

  const handleConfirm = async () => {
    if (!account) return;
    setIsProcessing(true);
    try {
      await onConfirm(account);
      onClose();
    } finally {
      setIsProcessing(false);
    }
  };

  return (
    <Modal
      open={Boolean(account)}
      onClose={onClose}
      title={isDeactivating ? "Nonaktifkan rekening" : "Aktifkan kembali rekening"}
      maxWidthClass="max-w-md"
    >
      {account ? (
        <div className="space-y-4">
          {isDeactivating ? (
            <div className="flex items-start gap-3 rounded-md border border-amber-200 bg-amber-50/70 p-3">
              <AlertTriangle
                className="mt-0.5 h-4 w-4 shrink-0 text-amber-700"
                strokeWidth={1.75}
              />
              <div className="text-xs text-slate-700 leading-relaxed">
                <p className="font-medium text-slate-900">
                  Rekening ini akan dinonaktifkan, bukan dihapus permanen.
                </p>
                <ul className="mt-1.5 list-disc space-y-1 pl-4">
                  <li>Rekening nonaktif tidak dapat dipilih untuk transaksi baru.</li>
                  <li>Seluruh riwayat transaksi dan penyesuaian historis tetap dipertahankan.</li>
                  <li>Anda dapat mengaktifkan kembali rekening ini kapan saja.</li>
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
                  Aktifkan kembali {account.name}?
                </p>
                <p className="mt-1">
                  Rekening akan kembali muncul pada daftar rekening aktif dan dapat dipilih saat mencatat transaksi baru.
                </p>
              </div>
            </div>
          )}

          <div className="rounded-md border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-xs">
            <p className="font-semibold text-slate-900">{account.name}</p>
            <p className="mt-0.5 text-slate-500">
              {account.accountType}
              {account.institutionName ? ` · ${account.institutionName}` : ""}
            </p>
          </div>

          <div className="flex items-center justify-end gap-2 pt-1">
            <Button variant="secondary" onClick={onClose} disabled={isProcessing}>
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
