import { useState } from "react";
import type { FormEvent } from "react";
import { AlertTriangle, Lock } from "lucide-react";
import { useAppState } from "../../context/useAppState";
import {
  compareISODates,
  isActiveTransaction,
  isValidISODate,
  validateAccountInput,
  validateMonetaryAmount,
} from "../../domain/accounting";
import type { Account, AccountInput, AccountType } from "../../types/account";
import { formatIDR } from "../../utils/currency";
import { formatDateID, toISODateString } from "../../utils/date";
import { Button } from "../ui/Button";
import { Modal } from "../ui/Modal";

const ACCOUNT_TYPE_OPTIONS: Array<{ value: AccountType; label: string }> = [
  { value: "BANK", label: "BANK — Rekening Bank" },
  { value: "E_WALLET", label: "E_WALLET — Dompet Digital" },
  { value: "CASH", label: "CASH — Uang Tunai" },
  { value: "INVESTMENT", label: "INVESTMENT — Investasi" },
  { value: "OTHER", label: "OTHER — Aset Lainnya" },
];

interface AccountDialogProps {
  open: boolean;
  onClose: () => void;
  onSave: (input: AccountInput, existingId?: string) => Promise<void>;
  initialAccount?: Account | null;
}

interface FormErrors {
  name?: string;
  openingBalance?: string;
  openingBalanceDate?: string;
  submit?: string;
}

function AccountFormBody({
  initialAccount,
  onClose,
  onSave,
}: {
  initialAccount?: Account | null;
  onClose: () => void;
  onSave: (input: AccountInput, existingId?: string) => Promise<void>;
}) {
  const { transactions, adjustments } = useAppState();
  const isEditing = Boolean(initialAccount);

  const hasAnyLedgerHistory = initialAccount
    ? transactions.some(
        (tx) => tx.accountId === initialAccount.id || tx.destinationAccountId === initialAccount.id
      ) || adjustments.some((adj) => adj.accountId === initialAccount.id)
    : false;

  const isOpeningBalanceLocked = Boolean(
    initialAccount && initialAccount.openingBalance !== null && hasAnyLedgerHistory
  );

  const hasValuationAdjustments = initialAccount
    ? adjustments.some(
        (adj) => adj.accountId === initialAccount.id && adj.adjustmentType === "VALUATION"
      )
    : false;

  const [name, setName] = useState(initialAccount?.name ?? "");
  const [accountType, setAccountType] = useState<AccountType>(
    initialAccount?.accountType ?? "BANK"
  );
  const [institutionName, setInstitutionName] = useState(
    initialAccount?.institutionName ?? ""
  );
  const [openingMode, setOpeningMode] = useState<"unknown" | "known">(
    initialAccount
      ? initialAccount.openingBalance !== null
        ? "known"
        : "unknown"
      : "known"
  );
  const [openingBalanceText, setOpeningBalanceText] = useState(
    initialAccount && initialAccount.openingBalance !== null
      ? String(initialAccount.openingBalance)
      : ""
  );
  const [openingBalanceDate, setOpeningBalanceDate] = useState(
    initialAccount?.openingBalanceDate ?? toISODateString(new Date())
  );
  const [notes, setNotes] = useState(initialAccount?.notes ?? "");
  const [errors, setErrors] = useState<FormErrors>({});
  const [isSubmitting, setIsSubmitting] = useState(false);

  const isFirstBaselineInit = Boolean(
    initialAccount &&
      initialAccount.openingBalance === null &&
      openingMode === "known" &&
      isValidISODate(openingBalanceDate)
  );

  const preBaselineActiveTxCount =
    initialAccount && isFirstBaselineInit
      ? transactions.filter(
          (tx) =>
            isActiveTransaction(tx) &&
            (tx.accountId === initialAccount.id || tx.destinationAccountId === initialAccount.id) &&
            compareISODates(tx.transactionDate, openingBalanceDate) < 0
        ).length
      : 0;

  const amountCheck =
    openingMode === "known"
      ? validateMonetaryAmount(openingBalanceText, { allowZero: true, maxDecimals: 2 })
      : null;

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    const nextErrors: FormErrors = {};

    if (!name.trim()) {
      nextErrors.name = "Nama rekening wajib diisi.";
    }

    let resolvedOpeningBalance: number | null = null;
    let resolvedOpeningDate: string | null = null;

    if (isOpeningBalanceLocked && initialAccount) {
      resolvedOpeningBalance = initialAccount.openingBalance;
      resolvedOpeningDate = initialAccount.openingBalanceDate;
    } else if (openingMode === "known") {
      if (!amountCheck || !amountCheck.valid) {
        nextErrors.openingBalance =
          amountCheck && !amountCheck.valid
            ? amountCheck.error
            : "Nominal saldo awal wajib diisi.";
      } else {
        resolvedOpeningBalance = amountCheck.value;
      }

      if (!openingBalanceDate || !isValidISODate(openingBalanceDate)) {
        nextErrors.openingBalanceDate = "Tanggal saldo awal wajib diisi dengan format valid.";
      } else {
        resolvedOpeningDate = openingBalanceDate;
      }
    }

    if (Object.keys(nextErrors).length > 0) {
      setErrors(nextErrors);
      return;
    }

    const payload: AccountInput = {
      name: name.trim(),
      accountType,
      institutionName: institutionName.trim() || null,
      openingBalance:
        isOpeningBalanceLocked && initialAccount
          ? initialAccount.openingBalance
          : resolvedOpeningBalance,
      openingBalanceDate:
        isOpeningBalanceLocked && initialAccount
          ? initialAccount.openingBalanceDate
          : resolvedOpeningDate,
      isActive: initialAccount?.isActive ?? true,
      notes: notes.trim() || null,
    };

    const domainCheck = validateAccountInput(payload);
    if (!domainCheck.valid) {
      setErrors({ submit: domainCheck.errors.join(" ") });
      return;
    }

    setErrors({});
    setIsSubmitting(true);
    try {
      await onSave(payload, initialAccount?.id);
      onClose();
    } catch (err) {
      setErrors({
        submit: err instanceof Error ? err.message : "Gagal menyimpan data rekening.",
      });
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <form onSubmit={(e) => void handleSubmit(e)} noValidate className="space-y-4">
      <div>
        <label htmlFor="acc-name" className="block text-xs font-medium text-slate-700 mb-1">
          Nama rekening <span className="text-red-600">*</span>
        </label>
        <input
          id="acc-name"
          type="text"
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="mis. BCA Tabungan, GoPay, Bibit"
          className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-slate-900 focus:outline-none focus:ring-1 focus:ring-slate-900"
        />
        {errors.name ? <p className="mt-1 text-xs text-red-600">{errors.name}</p> : null}
      </div>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <div>
          <label htmlFor="acc-type" className="block text-xs font-medium text-slate-700 mb-1">
            Jenis akun <span className="text-red-600">*</span>
          </label>
          <select
            id="acc-type"
            value={accountType}
            disabled={hasValuationAdjustments}
            onChange={(e) => setAccountType(e.target.value as AccountType)}
            className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 disabled:bg-slate-100 disabled:text-slate-500 focus:border-slate-900 focus:outline-none focus:ring-1 focus:ring-slate-900"
          >
            {ACCOUNT_TYPE_OPTIONS.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>
          {hasValuationAdjustments ? (
            <p className="mt-1 text-[11px] text-slate-500">
              Jenis akun dikunci karena sudah memiliki riwayat valuasi investasi.
            </p>
          ) : null}
        </div>

        <div>
          <label htmlFor="acc-inst" className="block text-xs font-medium text-slate-700 mb-1">
            Nama bank / institusi <span className="font-normal text-slate-400">(opsional)</span>
          </label>
          <input
            id="acc-inst"
            type="text"
            value={institutionName}
            onChange={(e) => setInstitutionName(e.target.value)}
            placeholder="mis. Bank Central Asia"
            className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-slate-900 focus:outline-none focus:ring-1 focus:ring-slate-900"
          />
        </div>
      </div>

      {/* Opening balance section */}
      <div className="rounded-md border border-slate-200 bg-slate-50/70 p-3.5 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <span className="text-xs font-semibold text-slate-800">Pengaturan saldo awal</span>
          {isOpeningBalanceLocked ? (
            <span className="inline-flex items-center gap-1 text-[11px] font-medium text-amber-800">
              <Lock className="h-3 w-3" strokeWidth={1.75} />
              Terkunci
            </span>
          ) : null}
        </div>

        {isOpeningBalanceLocked ? (
          <div className="space-y-1.5 text-xs text-slate-600">
            <p>
              Rekening ini sudah memiliki saldo awal dan riwayat transaksi (aktif maupun terhapus) atau penyesuaian, sehingga saldo awal tidak dapat diubah secara langsung karena akan memengaruhi seluruh saldo historis.
            </p>
            <p className="font-medium text-slate-800 tabular-nums">
              Saldo awal saat ini:{" "}
              {initialAccount?.openingBalance !== null && initialAccount?.openingBalance !== undefined
                ? `${formatIDR(initialAccount.openingBalance)} (sejak ${formatDateID(initialAccount.openingBalanceDate ?? "")})`
                : "Belum diatur"}
            </p>
          </div>
        ) : (
          <>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              <button
                type="button"
                onClick={() => {
                  setOpeningMode("known");
                  setErrors((prev) => ({
                    ...prev,
                    openingBalance: undefined,
                    openingBalanceDate: undefined,
                  }));
                }}
                aria-pressed={openingMode === "known"}
                className={`rounded-md border px-3 py-2 text-left text-xs font-medium transition-colors ${
                  openingMode === "known"
                    ? "border-slate-900 bg-white text-slate-900 shadow-xs"
                    : "border-slate-200 bg-slate-50 text-slate-600 hover:bg-white"
                }`}
              >
                <span className="block font-semibold">Atur saldo awal</span>
                <span className="mt-0.5 block text-[11px] font-normal text-slate-500">
                  Termasuk Rp0 jika saldo awal memang nol
                </span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setOpeningMode("unknown");
                  setErrors((prev) => ({
                    ...prev,
                    openingBalance: undefined,
                    openingBalanceDate: undefined,
                  }));
                }}
                aria-pressed={openingMode === "unknown"}
                className={`rounded-md border px-3 py-2 text-left text-xs font-medium transition-colors ${
                  openingMode === "unknown"
                    ? "border-amber-400 bg-amber-50 text-amber-900 shadow-xs"
                    : "border-slate-200 bg-slate-50 text-slate-600 hover:bg-white"
                }`}
              >
                <span className="block font-semibold">Saldo awal belum diatur</span>
                <span className="mt-0.5 block text-[11px] font-normal text-slate-600">
                  Disimpan sebagai belum diketahui (bukan Rp0)
                </span>
              </button>
            </div>

            {openingMode === "known" ? (
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 pt-1">
                <div>
                  <label
                    htmlFor="acc-opening-balance"
                    className="block text-xs font-medium text-slate-700 mb-1"
                  >
                    Nominal saldo awal (IDR) <span className="text-red-600">*</span>
                  </label>
                  <input
                    id="acc-opening-balance"
                    type="text"
                    inputMode="decimal"
                    value={openingBalanceText}
                    onChange={(e) => setOpeningBalanceText(e.target.value)}
                    placeholder="0"
                    className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 tabular-nums placeholder:text-slate-400 focus:border-slate-900 focus:outline-none focus:ring-1 focus:ring-slate-900"
                  />
                  {amountCheck && amountCheck.valid ? (
                    <p className="mt-1 text-xs text-slate-500 tabular-nums">
                      Terformat: {formatIDR(amountCheck.value)}
                    </p>
                  ) : null}
                  {errors.openingBalance ? (
                    <p className="mt-1 text-xs text-red-600">{errors.openingBalance}</p>
                  ) : null}
                </div>

                <div>
                  <label
                    htmlFor="acc-opening-date"
                    className="block text-xs font-medium text-slate-700 mb-1"
                  >
                    Tanggal saldo awal <span className="text-red-600">*</span>
                  </label>
                  <input
                    id="acc-opening-date"
                    type="date"
                    value={openingBalanceDate}
                    onChange={(e) => setOpeningBalanceDate(e.target.value)}
                    className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 tabular-nums focus:border-slate-900 focus:outline-none focus:ring-1 focus:ring-slate-900"
                  />
                  {errors.openingBalanceDate ? (
                    <p className="mt-1 text-xs text-red-600">{errors.openingBalanceDate}</p>
                  ) : null}
                </div>
              </div>
            ) : (
              <p className="text-[11px] text-amber-900">
                Saldo awal dan tanggal saldo awal akan disimpan sebagai <strong>Belum diatur</strong>. Anda tetap dapat mencatat transaksi, namun saldo absolut rekening ini tidak akan dihitung sebagai Rp0.
              </p>
            )}

            {isFirstBaselineInit && preBaselineActiveTxCount > 0 ? (
              <div className="flex items-start gap-2 rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" strokeWidth={1.75} />
                <span>
                  Terdapat <strong>{preBaselineActiveTxCount} transaksi aktif</strong> pada rekening ini sebelum tanggal saldo awal ({formatDateID(openingBalanceDate)}). Transaksi sebelum tanggal saldo awal tidak akan dihitung ke saldo rekening pasca-baseline.
                </span>
              </div>
            ) : null}
          </>
        )}
      </div>

      <div>
        <label htmlFor="acc-notes" className="block text-xs font-medium text-slate-700 mb-1">
          Catatan <span className="font-normal text-slate-400">(opsional)</span>
        </label>
        <textarea
          id="acc-notes"
          rows={2}
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
          placeholder="Catatan fungsi rekening atau keterangan tambahan"
          className="w-full resize-none rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-slate-900 focus:outline-none focus:ring-1 focus:ring-slate-900"
        />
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
              : "Simpan rekening"}
        </Button>
      </div>
    </form>
  );
}

export function AccountDialog({
  open,
  onClose,
  onSave,
  initialAccount,
}: AccountDialogProps) {
  const isEditing = Boolean(initialAccount);

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={isEditing ? "Ubah rekening" : "Tambah rekening"}
      description={
        isEditing
          ? "Perbarui informasi rekening pada buku kas sesi ini."
          : "Tambahkan rekening aset baru untuk mencatat transaksi dan saldo."
      }
    >
      {open ? (
        <AccountFormBody
          key={initialAccount?.id ?? "new-account"}
          initialAccount={initialAccount}
          onClose={onClose}
          onSave={onSave}
        />
      ) : null}
    </Modal>
  );
}
