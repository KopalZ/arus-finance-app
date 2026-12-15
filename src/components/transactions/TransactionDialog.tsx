import { useState } from "react";
import type { FormEvent } from "react";
import { ArrowDownLeft, ArrowLeftRight, ArrowUpRight } from "lucide-react";
import { useAppState } from "../../context/useAppState";
import {
  isValidISODate,
  validateLedgerTransactionInput,
  validateMonetaryAmount,
} from "../../domain/accounting";
import { PAYMENT_METHODS } from "../../types/transaction";
import type { Account } from "../../types/account";
import type {
  AccountingTransactionType,
  LedgerTransaction,
  LedgerTransactionInput,
} from "../../types/transaction";
import { formatIDR } from "../../utils/currency";
import { toISODateString } from "../../utils/date";
import { Button } from "../ui/Button";
import { Modal } from "../ui/Modal";

interface TransactionDialogProps {
  open: boolean;
  onClose: () => void;
  onSave: (input: LedgerTransactionInput, existingId?: string) => Promise<void>;
  initialTransaction?: LedgerTransaction | null;
}

interface FormErrors {
  description?: string;
  amount?: string;
  transactionType?: string;
  transactionDate?: string;
  accountId?: string;
  destinationAccountId?: string;
  categoryId?: string;
  submit?: string;
}

interface TransactionFormBodyProps {
  initialTransaction?: LedgerTransaction | null;
  onClose: () => void;
  onSave: (input: LedgerTransactionInput, existingId?: string) => Promise<void>;
}

function TransactionFormBody({
  initialTransaction,
  onClose,
  onSave,
}: TransactionFormBodyProps) {
  const { accounts, categories, profile } = useAppState();
  const activeAccounts = accounts.filter((acc) => acc.isActive);
  const activeCategories = categories.filter((cat) => cat.isActive);

  const isEditing = Boolean(initialTransaction);

  const preservedInactiveSourceAccount =
    isEditing && initialTransaction
      ? accounts.find((acc) => acc.id === initialTransaction.accountId && !acc.isActive) ?? null
      : null;

  const preservedInactiveDestAccount =
    isEditing && initialTransaction?.destinationAccountId
      ? accounts.find(
          (acc) => acc.id === initialTransaction.destinationAccountId && !acc.isActive
        ) ?? null
      : null;

  const preservedInactiveCategory =
    isEditing && initialTransaction?.categoryId
      ? categories.find(
          (cat) => cat.id === initialTransaction.categoryId && !cat.isActive
        ) ?? null
      : null;

  const sourceAccountOptions = [
    ...activeAccounts,
    ...(preservedInactiveSourceAccount ? [preservedInactiveSourceAccount] : []),
  ];

  const destAccountOptions = [
    ...activeAccounts,
    ...(preservedInactiveDestAccount ? [preservedInactiveDestAccount] : []),
  ];

  const defaultAccountId =
    initialTransaction?.accountId ?? activeAccounts[0]?.id ?? "";

  const findDefaultDestAccountId = (sourceId: string) =>
    activeAccounts.find((acc) => acc.id !== sourceId)?.id ?? "";

  const findDefaultCategoryId = (txType: "INCOME" | "EXPENSE") =>
    activeCategories.find((cat) => cat.categoryType === txType)?.id ?? "";

  const [transactionType, setTransactionType] = useState<AccountingTransactionType>(
    initialTransaction?.transactionType ?? "EXPENSE"
  );
  const [description, setDescription] = useState(
    initialTransaction?.description ?? ""
  );
  const [amountText, setAmountText] = useState(
    initialTransaction ? String(initialTransaction.amount) : ""
  );
  const [accountId, setAccountId] = useState(defaultAccountId);
  const [destinationAccountId, setDestinationAccountId] = useState(
    initialTransaction?.destinationAccountId ?? findDefaultDestAccountId(defaultAccountId)
  );
  const [categoryId, setCategoryId] = useState(
    initialTransaction?.categoryId ??
      findDefaultCategoryId(
        initialTransaction?.transactionType === "INCOME" ? "INCOME" : "EXPENSE"
      )
  );
  const [transactionDate, setTransactionDate] = useState(
    initialTransaction?.transactionDate ?? toISODateString(new Date())
  );
  const [paymentMethod, setPaymentMethod] = useState<string>(
    initialTransaction?.paymentMethod ?? PAYMENT_METHODS[0] ?? "Transfer Bank"
  );
  const [notes, setNotes] = useState(initialTransaction?.notes ?? "");
  const [errors, setErrors] = useState<FormErrors>({});
  const [isSubmitting, setIsSubmitting] = useState(false);

  const targetCategoryType = transactionType === "INCOME" ? "INCOME" : "EXPENSE";
  const filteredCategories = [
    ...activeCategories.filter((cat) => cat.categoryType === targetCategoryType),
    ...(preservedInactiveCategory &&
    preservedInactiveCategory.categoryType === targetCategoryType
      ? [preservedInactiveCategory]
      : []),
  ];

  const handleTypeChange = (nextType: AccountingTransactionType) => {
    setTransactionType(nextType);
    setErrors((prev) => ({
      ...prev,
      transactionType: undefined,
      categoryId: undefined,
      destinationAccountId: undefined,
    }));

    if (nextType === "TRANSFER") {
      if (!destinationAccountId || destinationAccountId === accountId) {
        setDestinationAccountId(findDefaultDestAccountId(accountId));
      }
    } else {
      const stillValid = activeCategories.some(
        (cat) => cat.id === categoryId && cat.categoryType === nextType
      );
      if (!stillValid) {
        setCategoryId(findDefaultCategoryId(nextType));
      }
    }
  };

  const handleAccountChange = (nextAccountId: string) => {
    setAccountId(nextAccountId);
    if (transactionType === "TRANSFER" && destinationAccountId === nextAccountId) {
      setDestinationAccountId(findDefaultDestAccountId(nextAccountId));
    }
  };

  // Validate amount strictly without stripping `-`, `.`, or invalid characters.
  const amountCheck = validateMonetaryAmount(amountText, {
    allowZero: false,
    maxDecimals: 2,
  });

  const validate = (): LedgerTransactionInput | null => {
    const nextErrors: FormErrors = {};

    if (!description.trim()) {
      nextErrors.description = "Deskripsi transaksi wajib diisi.";
    }
    if (!amountCheck.valid) {
      nextErrors.amount = amountCheck.error;
    }
    if (!transactionDate || !isValidISODate(transactionDate)) {
      nextErrors.transactionDate = "Tanggal transaksi wajib diisi dengan format yang valid.";
    }
    if (!accountId) {
      nextErrors.accountId = "Rekening sumber wajib dipilih.";
    }

    if (transactionType === "TRANSFER") {
      if (!destinationAccountId) {
        nextErrors.destinationAccountId = "Rekening tujuan wajib dipilih.";
      } else if (destinationAccountId === accountId) {
        nextErrors.destinationAccountId =
          "Rekening sumber dan rekening tujuan transfer harus berbeda.";
      }
    } else if (!categoryId) {
      nextErrors.categoryId = "Kategori wajib dipilih.";
    }

    if (Object.keys(nextErrors).length > 0 || !amountCheck.valid) {
      setErrors(nextErrors);
      return null;
    }

    const candidateInput: LedgerTransactionInput =
      transactionType === "TRANSFER"
        ? {
            transactionType: "TRANSFER",
            amount: amountCheck.value,
            transactionDate,
            description: description.trim(),
            accountId,
            destinationAccountId,
            categoryId: null,
            paymentMethod: paymentMethod.trim() || null,
            notes: notes.trim() || null,
          }
        : {
            transactionType,
            amount: amountCheck.value,
            transactionDate,
            description: description.trim(),
            accountId,
            destinationAccountId: null,
            categoryId,
            paymentMethod: paymentMethod.trim() || null,
            notes: notes.trim() || null,
          };

    const allowedAccountsMap = new Map<string, Account>();
    for (const acc of activeAccounts) allowedAccountsMap.set(acc.id, acc);
    if (preservedInactiveSourceAccount) {
      allowedAccountsMap.set(preservedInactiveSourceAccount.id, preservedInactiveSourceAccount);
    }
    if (preservedInactiveDestAccount) {
      allowedAccountsMap.set(preservedInactiveDestAccount.id, preservedInactiveDestAccount);
    }
    const allowedAccounts = Array.from(allowedAccountsMap.values());

    const allowedCategories = preservedInactiveCategory
      ? [...activeCategories, preservedInactiveCategory]
      : activeCategories;

    const domainCheck = validateLedgerTransactionInput(candidateInput, {
      userId: activeAccounts[0]?.userId ?? allowedAccounts[0]?.userId ?? profile.id,
      accounts: allowedAccounts,
      categories: allowedCategories,
      preservedAccountId: initialTransaction?.accountId ?? null,
      preservedDestinationAccountId: initialTransaction?.destinationAccountId ?? null,
      preservedCategoryId: initialTransaction?.categoryId ?? null,
      preservedTransactionType: initialTransaction?.transactionType ?? null,
    });

    if (!domainCheck.valid) {
      setErrors({ submit: domainCheck.errors.join(" ") });
      return null;
    }

    setErrors({});
    return candidateInput;
  };

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    const payload = validate();
    if (!payload) return;

    setIsSubmitting(true);
    try {
      await onSave(payload, initialTransaction?.id);
      onClose();
    } catch (err) {
      setErrors({
        submit:
          err instanceof Error ? err.message : "Gagal menyimpan transaksi. Periksa kembali isian.",
      });
    } finally {
      setIsSubmitting(false);
    }
  };

  const paymentOptions = PAYMENT_METHODS.includes(paymentMethod)
    ? PAYMENT_METHODS
    : [paymentMethod, ...PAYMENT_METHODS];

  return (
    <form onSubmit={(e) => void handleSubmit(e)} noValidate className="space-y-4">
      <div>
        <span className="block text-xs font-medium text-slate-700 mb-1.5">
          Tipe transaksi <span className="text-red-600">*</span>
        </span>
        <div className="grid grid-cols-3 gap-2">
          <button
            type="button"
            onClick={() => handleTypeChange("EXPENSE")}
            aria-pressed={transactionType === "EXPENSE"}
            className={`flex items-center justify-center gap-1.5 rounded-md border px-2.5 py-2 text-xs sm:text-sm font-medium transition-colors ${
              transactionType === "EXPENSE"
                ? "border-red-300 bg-red-50 text-red-700"
                : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50"
            }`}
          >
            <ArrowUpRight className="h-4 w-4 shrink-0" strokeWidth={1.75} />
            Pengeluaran
          </button>
          <button
            type="button"
            onClick={() => handleTypeChange("INCOME")}
            aria-pressed={transactionType === "INCOME"}
            className={`flex items-center justify-center gap-1.5 rounded-md border px-2.5 py-2 text-xs sm:text-sm font-medium transition-colors ${
              transactionType === "INCOME"
                ? "border-emerald-300 bg-emerald-50 text-emerald-700"
                : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50"
            }`}
          >
            <ArrowDownLeft className="h-4 w-4 shrink-0" strokeWidth={1.75} />
            Pemasukan
          </button>
          <button
            type="button"
            onClick={() => handleTypeChange("TRANSFER")}
            aria-pressed={transactionType === "TRANSFER"}
            className={`flex items-center justify-center gap-1.5 rounded-md border px-2.5 py-2 text-xs sm:text-sm font-medium transition-colors ${
              transactionType === "TRANSFER"
                ? "border-slate-900 bg-slate-100 text-slate-900"
                : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50"
            }`}
          >
            <ArrowLeftRight className="h-4 w-4 shrink-0" strokeWidth={1.75} />
            Transfer
          </button>
        </div>
        {transactionType === "TRANSFER" ? (
          <p className="mt-1.5 text-[11px] text-slate-500">
            Transfer antar rekening milik sendiri tidak dihitung sebagai pemasukan maupun pengeluaran.
          </p>
        ) : null}
      </div>

      <div>
        <label htmlFor="tx-description" className="block text-xs font-medium text-slate-700 mb-1">
          Deskripsi <span className="text-red-600">*</span>
        </label>
        <input
          id="tx-description"
          type="text"
          value={description}
          onChange={(e) => setDescription(e.target.value)}
          placeholder={
            transactionType === "TRANSFER"
              ? "mis. Transfer ke Dana Darurat"
              : "mis. Belanja bulanan di Ranch Market"
          }
          className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-slate-900 focus:outline-none focus:ring-1 focus:ring-slate-900"
        />
        {errors.description ? (
          <p className="mt-1 text-xs text-red-600">{errors.description}</p>
        ) : null}
      </div>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <div>
          <label htmlFor="tx-amount" className="block text-xs font-medium text-slate-700 mb-1">
            Nominal (IDR) <span className="text-red-600">*</span>
          </label>
          <input
            id="tx-amount"
            type="text"
            inputMode="decimal"
            value={amountText}
            onChange={(e) => setAmountText(e.target.value)}
            placeholder="250000"
            className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 tabular-nums placeholder:text-slate-400 focus:border-slate-900 focus:outline-none focus:ring-1 focus:ring-slate-900"
          />
          {amountCheck.valid ? (
            <p className="mt-1 text-xs text-slate-500 tabular-nums">
              Terformat: {formatIDR(amountCheck.value)}
            </p>
          ) : null}
          {errors.amount ? <p className="mt-1 text-xs text-red-600">{errors.amount}</p> : null}
        </div>

        <div>
          <label htmlFor="tx-date" className="block text-xs font-medium text-slate-700 mb-1">
            Tanggal transaksi <span className="text-red-600">*</span>
          </label>
          <input
            id="tx-date"
            type="date"
            value={transactionDate}
            onChange={(e) => setTransactionDate(e.target.value)}
            className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 tabular-nums focus:border-slate-900 focus:outline-none focus:ring-1 focus:ring-slate-900"
          />
          {errors.transactionDate ? (
            <p className="mt-1 text-xs text-red-600">{errors.transactionDate}</p>
          ) : null}
        </div>
      </div>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <div>
          <label htmlFor="tx-account" className="block text-xs font-medium text-slate-700 mb-1">
            {transactionType === "INCOME"
              ? "Rekening penerima"
              : transactionType === "TRANSFER"
                ? "Rekening asal"
                : "Rekening sumber"}{" "}
            <span className="text-red-600">*</span>
          </label>
          <select
            id="tx-account"
            value={accountId}
            onChange={(e) => handleAccountChange(e.target.value)}
            className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-slate-900 focus:outline-none focus:ring-1 focus:ring-slate-900"
          >
            {sourceAccountOptions.map((acc) => (
              <option key={acc.id} value={acc.id}>
                {acc.isActive
                  ? `${acc.name} (${acc.accountType})`
                  : `${acc.name} (${acc.accountType} · Nonaktif · historis)`}
              </option>
            ))}
          </select>
          {errors.accountId ? (
            <p className="mt-1 text-xs text-red-600">{errors.accountId}</p>
          ) : null}
        </div>

        {transactionType === "TRANSFER" ? (
          <div>
            <label
              htmlFor="tx-dest-account"
              className="block text-xs font-medium text-slate-700 mb-1"
            >
              Rekening tujuan <span className="text-red-600">*</span>
            </label>
            <select
              id="tx-dest-account"
              value={destinationAccountId}
              onChange={(e) => setDestinationAccountId(e.target.value)}
              className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-slate-900 focus:outline-none focus:ring-1 focus:ring-slate-900"
            >
              <option value="">Pilih rekening tujuan</option>
              {destAccountOptions
                .filter((acc) => acc.id !== accountId)
                .map((acc) => (
                  <option key={acc.id} value={acc.id}>
                    {acc.isActive
                      ? `${acc.name} (${acc.accountType})`
                      : `${acc.name} (${acc.accountType} · Nonaktif · historis)`}
                  </option>
                ))}
            </select>
            {errors.destinationAccountId ? (
              <p className="mt-1 text-xs text-red-600">{errors.destinationAccountId}</p>
            ) : null}
          </div>
        ) : (
          <div>
            <label htmlFor="tx-category" className="block text-xs font-medium text-slate-700 mb-1">
              Kategori <span className="text-red-600">*</span>
            </label>
            <select
              id="tx-category"
              value={categoryId}
              onChange={(e) => setCategoryId(e.target.value)}
              className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-slate-900 focus:outline-none focus:ring-1 focus:ring-slate-900"
            >
              {filteredCategories.map((cat) => (
                <option key={cat.id} value={cat.id}>
                  {cat.isActive ? cat.name : `${cat.name} (Nonaktif · historis)`}
                </option>
              ))}
            </select>
            {errors.categoryId ? (
              <p className="mt-1 text-xs text-red-600">{errors.categoryId}</p>
            ) : null}
          </div>
        )}
      </div>

      <div>
        <label htmlFor="tx-payment" className="block text-xs font-medium text-slate-700 mb-1">
          Metode pembayaran <span className="font-normal text-slate-400">(opsional)</span>
        </label>
        <select
          id="tx-payment"
          value={paymentMethod}
          onChange={(e) => setPaymentMethod(e.target.value)}
          className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-slate-900 focus:outline-none focus:ring-1 focus:ring-slate-900"
        >
          {paymentOptions.map((method) => (
            <option key={method} value={method}>
              {method}
            </option>
          ))}
        </select>
      </div>

      <div>
        <label htmlFor="tx-notes" className="block text-xs font-medium text-slate-700 mb-1">
          Catatan <span className="font-normal text-slate-400">(opsional)</span>
        </label>
        <textarea
          id="tx-notes"
          rows={2}
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
          placeholder="Keterangan tambahan atau nomor referensi"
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
              : "Simpan transaksi"}
        </Button>
      </div>
    </form>
  );
}

export function TransactionDialog({
  open,
  onClose,
  onSave,
  initialTransaction,
}: TransactionDialogProps) {
  const isEditing = Boolean(initialTransaction);

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={isEditing ? "Ubah transaksi" : "Catat transaksi"}
      description={
        isEditing
          ? "Perbarui detail transaksi pada buku kas sesi ini."
          : "Tambahkan pemasukan, pengeluaran, atau transfer antar rekening."
      }
    >
      {open ? (
        <TransactionFormBody
          key={initialTransaction?.id ?? "new"}
          initialTransaction={initialTransaction}
          onClose={onClose}
          onSave={onSave}
        />
      ) : null}
    </Modal>
  );
}
