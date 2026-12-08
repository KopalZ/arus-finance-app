import { useMemo, useState } from "react";
import {
  AlertCircle,
  History,
  Info,
  Landmark,
  Pencil,
  Plus,
  Power,
  TrendingUp,
  Wallet,
} from "lucide-react";
import { AccountDialog } from "../components/accounts/AccountDialog";
import { ConfirmAccountStatusDialog } from "../components/accounts/ConfirmAccountStatusDialog";
import { InvestmentHistoryModal } from "../components/accounts/InvestmentHistoryModal";
import { ValuationDialog } from "../components/accounts/ValuationDialog";
import { Badge } from "../components/ui/Badge";
import { Button } from "../components/ui/Button";
import { EmptyState } from "../components/ui/EmptyState";
import { useAppState } from "../context/useAppState";
import {
  computeAccountBalance,
  computeAllAccountBalances,
  computeTotalKnownAssets,
} from "../domain/accounting";
import type { Account, AccountInput, AccountType } from "../types/account";
import { formatIDR } from "../utils/currency";
import { formatDateID } from "../utils/date";

const ACCOUNT_TYPE_LABELS: Record<AccountType, string> = {
  CASH: "Uang Tunai",
  BANK: "Rekening Bank",
  E_WALLET: "Dompet Digital",
  INVESTMENT: "Investasi",
  OTHER: "Aset Lainnya",
};

const ACCOUNT_TYPE_FILTER_OPTIONS: Array<{ value: "ALL" | AccountType; label: string }> = [
  { value: "ALL", label: "Semua jenis akun" },
  { value: "BANK", label: "Rekening Bank (BANK)" },
  { value: "E_WALLET", label: "Dompet Digital (E_WALLET)" },
  { value: "CASH", label: "Uang Tunai (CASH)" },
  { value: "INVESTMENT", label: "Investasi (INVESTMENT)" },
  { value: "OTHER", label: "Aset Lainnya (OTHER)" },
];

export function AccountsPage() {
  const {
    accounts,
    transactions,
    adjustments,
    addAccount,
    updateAccount,
    deactivateAccount,
    reactivateAccount,
  } = useAppState();

  const [typeFilter, setTypeFilter] = useState<"ALL" | AccountType>("ALL");
  const [showInactive, setShowInactive] = useState(false);

  const [accountDialogOpen, setAccountDialogOpen] = useState(false);
  const [editingAccount, setEditingAccount] = useState<Account | null>(null);
  const [statusTargetAccount, setStatusTargetAccount] = useState<Account | null>(null);
  const [valuationAccount, setValuationAccount] = useState<Account | null>(null);
  const [historyAccount, setHistoryAccount] = useState<Account | null>(null);

  const activeBalances = useMemo(
    () => computeAllAccountBalances(accounts, transactions, adjustments),
    [accounts, transactions, adjustments]
  );

  const assetSummary = useMemo(
    () => computeTotalKnownAssets(activeBalances),
    [activeBalances]
  );

  const activeAccountCount = useMemo(
    () => accounts.filter((acc) => acc.isActive && acc.deletedAt === null).length,
    [accounts]
  );

  const visibleAccounts = useMemo(() => {
    return accounts.filter((acc) => {
      if (acc.deletedAt !== null) return false;
      if (!showInactive && !acc.isActive) return false;
      if (typeFilter !== "ALL" && acc.accountType !== typeFilter) return false;
      return true;
    });
  }, [accounts, showInactive, typeFilter]);

  const handleOpenCreate = () => {
    setEditingAccount(null);
    setAccountDialogOpen(true);
  };

  const handleOpenEdit = (account: Account) => {
    setEditingAccount(account);
    setAccountDialogOpen(true);
  };

  const handleSaveAccount = async (input: AccountInput, existingId?: string) => {
    if (existingId) {
      await updateAccount(existingId, input);
    } else {
      await addAccount(input);
    }
  };

  const handleToggleStatus = async (account: Account) => {
    if (account.isActive) {
      await deactivateAccount(account.id);
    } else {
      await reactivateAccount(account.id);
    }
  };

  return (
    <div className="w-full min-w-0 space-y-5 sm:space-y-6">
      {/* Header action bar */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <p className="text-sm text-slate-600">
          Kelola rekening kas, bank, dompet digital, dan portofolio investasi aset Anda.
        </p>

        <Button
          variant="primary"
          size="md"
          onClick={handleOpenCreate}
          className="self-start sm:self-auto shrink-0"
        >
          <Plus className="h-4 w-4" strokeWidth={2} />
          Tambah Rekening
        </Button>
      </div>

      {/* Prototype / local ledger disclosure */}
      <div className="flex items-start gap-2.5 rounded-md border border-slate-200 bg-white px-4 py-3 text-xs text-slate-600 shadow-xs">
        <Info className="mt-0.5 h-4 w-4 shrink-0 text-slate-500" strokeWidth={1.75} />
        <span>
          Saldo dihitung langsung dari data transaksi dan penyesuaian yang dicatat secara manual atau simulasi. Rekening belum tersinkronisasi secara langsung dengan bank atau e-wallet.
        </span>
      </div>

      {/* Summary strip */}
      <section
        aria-label="Ringkasan rekening dan aset"
        className="w-full min-w-0 overflow-hidden rounded-lg border border-slate-200 bg-white shadow-xs"
      >
        <div className="grid grid-cols-1 divide-y divide-slate-200 sm:grid-cols-2 sm:divide-y-0 lg:grid-cols-4 lg:divide-x">
          <div className="min-w-0 p-4 sm:p-5 sm:border-b sm:border-r lg:border-b-0 lg:border-r-0 border-slate-200">
            <div className="flex items-center justify-between text-xs font-medium text-slate-500">
              <span>{assetSummary.hasUnknownBalances ? "Total aset diketahui" : "Total aset"}</span>
              {assetSummary.hasUnknownBalances ? (
                <AlertCircle className="h-4 w-4 text-amber-600" strokeWidth={1.75} />
              ) : (
                <Wallet className="h-4 w-4 text-slate-400" strokeWidth={1.75} />
              )}
            </div>
            <p className="mt-2 text-2xl font-semibold text-slate-900 tabular-nums">
              {formatIDR(assetSummary.totalKnownAssets)}
            </p>
            <p className="mt-1 text-xs text-slate-500">
              {assetSummary.hasUnknownBalances
                ? "Tidak termasuk akun dengan saldo belum diatur"
                : "Seluruh akun aktif memiliki saldo diketahui"}
            </p>
          </div>

          <div className="min-w-0 p-4 sm:p-5 sm:border-b lg:border-b-0 border-slate-200">
            <p className="text-xs font-medium text-slate-500">Akun aktif</p>
            <p className="mt-2 text-2xl font-semibold text-slate-900 tabular-nums">
              {activeAccountCount}
            </p>
            <p className="mt-1 text-xs text-slate-500">Dapat dipilih untuk transaksi baru</p>
          </div>

          <div className="min-w-0 p-4 sm:p-5 sm:border-r lg:border-r-0 border-slate-200">
            <p className="text-xs font-medium text-slate-500">Saldo diketahui</p>
            <p className="mt-2 text-2xl font-semibold text-emerald-700 tabular-nums">
              {assetSummary.knownAccountCount}
            </p>
            <p className="mt-1 text-xs text-slate-500">Akun aktif dengan saldo awal teratur</p>
          </div>

          <div className="min-w-0 p-4 sm:p-5">
            <p className="text-xs font-medium text-slate-500">Saldo belum diatur</p>
            <p className="mt-2 text-2xl font-semibold text-amber-700 tabular-nums">
              {assetSummary.unknownAccountCount}
            </p>
            <p className="mt-1 text-xs text-slate-500">Tidak diasumsikan sebagai Rp0</p>
          </div>
        </div>
      </section>

      {/* Filter bar */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="w-full sm:w-72">
          <select
            aria-label="Filter jenis akun"
            value={typeFilter}
            onChange={(e) => setTypeFilter(e.target.value as "ALL" | AccountType)}
            className="h-9 w-full rounded-md border border-slate-300 bg-white px-3 text-sm text-slate-900 focus:border-slate-900 focus:outline-none focus:ring-1 focus:ring-slate-900"
          >
            {ACCOUNT_TYPE_FILTER_OPTIONS.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>
        </div>

        <label className="inline-flex items-center gap-2 rounded-md border border-slate-200 bg-white px-3 py-1.5 text-xs text-slate-700 cursor-pointer self-start sm:self-auto">
          <input
            type="checkbox"
            checked={showInactive}
            onChange={(e) => setShowInactive(e.target.checked)}
            className="h-3.5 w-3.5 rounded border-slate-300 text-slate-900 focus:ring-slate-900"
          />
          Tampilkan akun nonaktif
        </label>
      </div>

      {/* Account cards list */}
      {visibleAccounts.length === 0 ? (
        <section className="w-full min-w-0 overflow-hidden rounded-lg border border-slate-200 bg-white shadow-xs">
          <EmptyState
            icon={Landmark}
            title="Tidak ada rekening pada filter ini"
            description="Ubah filter jenis akun atau tambahkan rekening aset baru."
            action={
              <Button variant="primary" size="sm" onClick={handleOpenCreate}>
                Tambah Rekening
              </Button>
            }
          />
        </section>
      ) : (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          {visibleAccounts.map((acc) => {
            const balanceView = computeAccountBalance(acc, transactions, adjustments);
            const isUnknown =
              balanceView.status === "BALANCE_UNKNOWN" || balanceView.balance === null;
            const isInvestment = acc.accountType === "INVESTMENT";

            return (
              <article
                key={acc.id}
                className={`flex min-w-0 flex-col justify-between rounded-lg border bg-white p-4 sm:p-5 shadow-xs ${
                  acc.isActive ? "border-slate-200" : "border-slate-200 bg-slate-50/60"
                }`}
              >
                <div className="space-y-3">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <h2 className="truncate text-sm sm:text-base font-semibold text-slate-900">
                          {acc.name}
                        </h2>
                        <Badge tone={acc.isActive ? "emerald" : "neutral"}>
                          {acc.isActive ? "Aktif" : "Nonaktif"}
                        </Badge>
                      </div>
                      <p className="mt-1 text-xs text-slate-500">
                        {ACCOUNT_TYPE_LABELS[acc.accountType]} ({acc.accountType})
                        {acc.institutionName ? ` · ${acc.institutionName}` : ""}
                      </p>
                    </div>

                    <div className="shrink-0 text-right">
                      {isUnknown ? (
                        <Badge tone="amber">Belum diatur</Badge>
                      ) : (
                        <Badge tone="neutral">Diketahui</Badge>
                      )}
                    </div>
                  </div>

                  {/* Balance display */}
                  <div className="rounded-md border border-slate-200/80 bg-slate-50/70 px-3.5 py-2.5">
                    <div className="flex items-baseline justify-between gap-2">
                      <span className="text-xs text-slate-500">Saldo saat ini</span>
                      {isUnknown ? (
                        <span className="text-sm font-semibold text-amber-800">
                          Belum diatur
                        </span>
                      ) : (
                        <span className="text-base sm:text-lg font-semibold text-slate-900 tabular-nums">
                          {formatIDR(balanceView.balance!)}
                        </span>
                      )}
                    </div>
                    <p className="mt-1 text-[11px] text-slate-500 tabular-nums">
                      {isUnknown
                        ? "Saldo awal belum diketahui; transaksi baru tidak mengasumsikan saldo awal Rp0."
                        : `Saldo awal ${formatIDR(acc.openingBalance!)} sejak ${formatDateID(acc.openingBalanceDate ?? "")}`}
                    </p>
                  </div>

                  {acc.notes ? (
                    <p className="text-xs text-slate-600 leading-relaxed">{acc.notes}</p>
                  ) : null}
                </div>

                {/* Actions */}
                <div className="mt-4 flex flex-wrap items-center justify-end gap-2 border-t border-slate-100 pt-3">
                  {isInvestment ? (
                    <>
                      <Button
                        variant="secondary"
                        size="sm"
                        onClick={() => setHistoryAccount(acc)}
                      >
                        <History className="h-3.5 w-3.5" strokeWidth={1.75} />
                        Riwayat
                      </Button>
                      {acc.isActive ? (
                        <Button
                          variant="primary"
                          size="sm"
                          onClick={() => setValuationAccount(acc)}
                        >
                          <TrendingUp className="h-3.5 w-3.5" strokeWidth={1.75} />
                          Perbarui Nilai Investasi
                        </Button>
                      ) : null}
                    </>
                  ) : null}

                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => handleOpenEdit(acc)}
                  >
                    <Pencil className="h-3.5 w-3.5" strokeWidth={1.75} />
                    Ubah
                  </Button>

                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => setStatusTargetAccount(acc)}
                    className={
                      acc.isActive
                        ? "text-red-600 hover:bg-red-50 hover:text-red-700"
                        : "text-emerald-700 hover:bg-emerald-50 hover:text-emerald-800"
                    }
                  >
                    <Power className="h-3.5 w-3.5" strokeWidth={1.75} />
                    {acc.isActive ? "Nonaktifkan" : "Aktifkan kembali"}
                  </Button>
                </div>
              </article>
            );
          })}
        </div>
      )}

      <AccountDialog
        open={accountDialogOpen}
        onClose={() => setAccountDialogOpen(false)}
        onSave={handleSaveAccount}
        initialAccount={editingAccount}
      />

      <ConfirmAccountStatusDialog
        account={statusTargetAccount}
        onClose={() => setStatusTargetAccount(null)}
        onConfirm={handleToggleStatus}
      />

      <ValuationDialog
        account={valuationAccount}
        onClose={() => setValuationAccount(null)}
      />

      <InvestmentHistoryModal
        account={historyAccount}
        onClose={() => setHistoryAccount(null)}
        onOpenValuation={(acc) => setValuationAccount(acc)}
      />
    </div>
  );
}
