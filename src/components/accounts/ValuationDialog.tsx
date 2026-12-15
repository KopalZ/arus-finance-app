import { useEffect, useState } from "react";
import type { FormEvent } from "react";
import { AlertTriangle, Info } from "lucide-react";
import { useAppState } from "../../context/useAppState";
import { isValidISODate, validateMonetaryAmount } from "../../domain/accounting";
import type { ValuationCalculationResult } from "../../domain/accounting";
import type { Account } from "../../types/account";
import { formatIDR, formatSignedIDR } from "../../utils/currency";
import { toISODateString } from "../../utils/date";
import { Button } from "../ui/Button";
import { Modal } from "../ui/Modal";

interface ValuationDialogProps {
  account: Account | null;
  onClose: () => void;
}

function ValuationFormBody({
  account,
  onClose,
}: {
  account: Account;
  onClose: () => void;
}) {
  const { previewValuation, recordValuation } = useAppState();

  const [newValueText, setNewValueText] = useState("");
  const [effectiveDate, setEffectiveDate] = useState(() => toISODateString(new Date()));
  const [note, setNote] = useState("");
  const [preview, setPreview] = useState<ValuationCalculationResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const hasUnknownOpening =
    account.openingBalance === null || account.openingBalanceDate === null;

  const amountCheck = validateMonetaryAmount(newValueText, {
    allowZero: true,
    maxDecimals: 2,
  });
  const parsedAmountValid = amountCheck.valid;
  const parsedAmountValue = amountCheck.valid ? amountCheck.value : null;

  useEffect(() => {
    let active = true;
    async function computePreview() {
      if (hasUnknownOpening || !parsedAmountValid || parsedAmountValue === null || !isValidISODate(effectiveDate)) {
        if (active) setPreview(null);
        return;
      }
      const result = await previewValuation({
        accountId: account.id,
        newValue: parsedAmountValue,
        effectiveDate,
        note,
      });
      if (active) {
        setPreview(result);
      }
    }
    void computePreview();
    return () => {
      active = false;
    };
  }, [
    account.id,
    hasUnknownOpening,
    parsedAmountValid,
    parsedAmountValue,
    effectiveDate,
    note,
    previewValuation,
  ]);

  if (hasUnknownOpening) {
    return (
      <div className="space-y-4">
        <div className="flex items-start gap-2.5 rounded-md border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" strokeWidth={1.75} />
          <div>
            <p className="font-semibold">Saldo awal rekening belum diatur</p>
            <p className="mt-1 leading-relaxed">
              Pembaruan nilai investasi berbasis delta membutuhkan saldo awal yang diketahui terlebih dahulu. Atur saldo awal rekening ini sebelum mencatat valuasi.
            </p>
          </div>
        </div>
        <div className="flex justify-end">
          <Button variant="secondary" onClick={onClose}>
            Tutup
          </Button>
        </div>
      </div>
    );
  }

  const blockedByBackdate = Boolean(preview && preview.ok && preview.hasSubsequentEntries);
  const isZeroDelta = Boolean(preview && preview.ok && preview.amountDelta === 0);

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    setError(null);

    if (!amountCheck.valid) {
      setError(amountCheck.error);
      return;
    }
    if (!isValidISODate(effectiveDate)) {
      setError("Tanggal efektif valuasi wajib valid.");
      return;
    }
    if (blockedByBackdate) {
      setError(
        "Penyimpanan diblokir karena terdapat transaksi atau penyesuaian setelah tanggal efektif ini."
      );
      return;
    }
    if (isZeroDelta) {
      setError(
        "Nilai valuasi baru sama dengan nilai tercatat saat ini; perubahan nol tidak dapat dicatat."
      );
      return;
    }

    setIsSubmitting(true);
    try {
      await recordValuation({
        accountId: account.id,
        newValue: amountCheck.value,
        effectiveDate,
        note: note.trim() || null,
      });
      onClose();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Gagal menyimpan penyesuaian nilai investasi."
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <form onSubmit={(e) => void handleSubmit(e)} noValidate className="space-y-4">
      <div className="flex items-start gap-2.5 rounded-md border border-slate-200 bg-slate-50 px-3 py-2.5 text-xs text-slate-600">
        <Info className="mt-0.5 h-4 w-4 shrink-0 text-slate-500" strokeWidth={1.75} />
        <span>
          Pembaruan nilai pasar menciptakan <strong>AccountAdjustment (VALUATION)</strong> yang mengubah saldo investasi dan total aset, <strong>tanpa</strong> dihitung sebagai pemasukan, pengeluaran, atau arus kas.
        </span>
      </div>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <div>
          <label htmlFor="val-new-value" className="block text-xs font-medium text-slate-700 mb-1">
            Nilai investasi terbaru (IDR) <span className="text-red-600">*</span>
          </label>
          <input
            id="val-new-value"
            type="text"
            inputMode="decimal"
            value={newValueText}
            onChange={(e) => {
              setNewValueText(e.target.value);
              setError(null);
            }}
            placeholder="4720000"
            className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 tabular-nums placeholder:text-slate-400 focus:border-slate-900 focus:outline-none focus:ring-1 focus:ring-slate-900"
          />
          {amountCheck.valid ? (
            <p className="mt-1 text-xs text-slate-500 tabular-nums">
              Terformat: {formatIDR(amountCheck.value)}
            </p>
          ) : null}
        </div>

        <div>
          <label htmlFor="val-date" className="block text-xs font-medium text-slate-700 mb-1">
            Tanggal efektif <span className="text-red-600">*</span>
          </label>
          <input
            id="val-date"
            type="date"
            value={effectiveDate}
            onChange={(e) => {
              setEffectiveDate(e.target.value);
              setError(null);
            }}
            className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 tabular-nums focus:border-slate-900 focus:outline-none focus:ring-1 focus:ring-slate-900"
          />
        </div>
      </div>

      {preview && preview.ok ? (
        <div className="rounded-md border border-slate-200 bg-slate-50/70 p-3.5 text-xs space-y-1.5 tabular-nums">
          <div className="flex items-center justify-between text-slate-600">
            <span>Nilai tercatat pada tanggal efektif</span>
            <span className="font-medium text-slate-900">{formatIDR(preview.previousValue)}</span>
          </div>
          <div className="flex items-center justify-between text-slate-600">
            <span>Nilai investasi terbaru</span>
            <span className="font-medium text-slate-900">{formatIDR(preview.newValue)}</span>
          </div>
          <div className="flex items-center justify-between border-t border-slate-200 pt-1.5">
            <span className="font-medium text-slate-700">Selisih penyesuaian valuasi</span>
            <span
              className={`font-semibold ${
                preview.amountDelta > 0
                  ? "text-emerald-700"
                  : preview.amountDelta < 0
                    ? "text-red-600"
                    : "text-slate-700"
              }`}
            >
              {formatSignedIDR(preview.amountDelta)}
            </span>
          </div>
        </div>
      ) : null}

      {preview && !preview.ok ? (
        <div className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">
          {preview.error}
        </div>
      ) : null}

      {blockedByBackdate ? (
        <div className="flex items-start gap-2.5 rounded-md border border-amber-300 bg-amber-50 p-3 text-xs text-amber-900">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" strokeWidth={1.75} />
          <div className="space-y-1 leading-relaxed">
            <p className="font-semibold">
              Sudah ada transaksi atau adjustment setelah tanggal efektif ini
            </p>
            <p>
              Menyimpan valuasi historis mundur dapat memengaruhi perhitungan saldo dan delta valuasi berikutnya. Silakan tinjau tanggal efektif dan riwayat investasi terlebih dahulu; penyimpanan otomatis diblokir demi keamanan data.
            </p>
          </div>
        </div>
      ) : null}

      {isZeroDelta && !blockedByBackdate ? (
        <div className="flex items-start gap-2.5 rounded-md border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" strokeWidth={1.75} />
          <div className="space-y-1 leading-relaxed">
            <p className="font-semibold">Selisih penyesuaian valuasi bernilai nol</p>
            <p>
              Nilai investasi baru sama dengan nilai tercatat saat ini. Penyesuaian dengan perubahan Rp0 tidak dapat disimpan.
            </p>
          </div>
        </div>
      ) : null}

      <div>
        <label htmlFor="val-note" className="block text-xs font-medium text-slate-700 mb-1">
          Catatan <span className="font-normal text-slate-400">(opsional)</span>
        </label>
        <textarea
          id="val-note"
          rows={2}
          value={note}
          onChange={(e) => setNote(e.target.value)}
          placeholder="mis. Pembaruan nilai pasar mingguan reksa dana"
          className="w-full resize-none rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-slate-900 focus:outline-none focus:ring-1 focus:ring-slate-900"
        />
      </div>

      {error ? (
        <div className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">
          {error}
        </div>
      ) : null}

      <div className="flex items-center justify-end gap-2 border-t border-slate-200 pt-4">
        <Button variant="secondary" onClick={onClose} disabled={isSubmitting}>
          Batal
        </Button>
        <Button
          type="submit"
          variant="primary"
          disabled={
            isSubmitting ||
            !amountCheck.valid ||
            blockedByBackdate ||
            isZeroDelta ||
            (preview !== null && !preview.ok)
          }
        >
          {isSubmitting ? "Menyimpan..." : "Simpan penyesuaian"}
        </Button>
      </div>
    </form>
  );
}

export function ValuationDialog({ account, onClose }: ValuationDialogProps) {
  return (
    <Modal
      open={Boolean(account)}
      onClose={onClose}
      title="Perbarui Nilai Investasi"
      description={account ? `Rekening: ${account.name}` : undefined}
    >
      {account ? (
        <ValuationFormBody key={account.id} account={account} onClose={onClose} />
      ) : null}
    </Modal>
  );
}
