import { ArrowLeftRight, TrendingUp } from "lucide-react";
import { useAppState } from "../../context/useAppState";
import {
  computeAccountBalance,
  isActiveAdjustment,
  isActiveTransaction,
} from "../../domain/accounting";
import type { Account } from "../../types/account";
import { formatIDR, formatSignedIDR } from "../../utils/currency";
import { formatDateID } from "../../utils/date";
import { Badge } from "../ui/Badge";
import { Button } from "../ui/Button";
import { Modal } from "../ui/Modal";

interface InvestmentHistoryModalProps {
  account: Account | null;
  onClose: () => void;
  onOpenValuation: (account: Account) => void;
}

export function InvestmentHistoryModal({
  account,
  onClose,
  onOpenValuation,
}: InvestmentHistoryModalProps) {
  const { accounts, transactions, adjustments } = useAppState();

  if (!account) {
    return (
      <Modal open={false} onClose={onClose} title="Riwayat Investasi">
        {null}
      </Modal>
    );
  }

  const accountNameById = new Map(accounts.map((acc) => [acc.id, acc.name]));
  const balanceView = computeAccountBalance(account, transactions, adjustments);

  const accountAdjustments = adjustments
    .filter((adj) => isActiveAdjustment(adj) && adj.accountId === account.id)
    .sort((a, b) => b.effectiveDate.localeCompare(a.effectiveDate));

  const accountTransfers = transactions
    .filter(
      (tx) =>
        isActiveTransaction(tx) &&
        tx.transactionType === "TRANSFER" &&
        (tx.destinationAccountId === account.id || tx.accountId === account.id)
    )
    .sort((a, b) => b.transactionDate.localeCompare(a.transactionDate));

  return (
    <Modal
      open={Boolean(account)}
      onClose={onClose}
      title={`Detail & Riwayat: ${account.name}`}
      description="Kontribusi modal (Transfer) dan penyesuaian nilai pasar (Valuation Adjustment) dipisahkan secara tegas."
      maxWidthClass="max-w-2xl"
    >
      <div className="space-y-5">
        {/* Current balance summary */}
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-slate-200 bg-slate-50 px-4 py-3">
          <div>
            <p className="text-xs text-slate-500">Saldo tercatat saat ini</p>
            <p className="mt-0.5 text-lg font-semibold text-slate-900 tabular-nums">
              {balanceView.status === "KNOWN" && balanceView.balance !== null
                ? formatIDR(balanceView.balance)
                : "Belum diatur"}
            </p>
          </div>
          {account.isActive ? (
            <Button
              variant="primary"
              size="sm"
              onClick={() => {
                onClose();
                onOpenValuation(account);
              }}
            >
              Perbarui Nilai Investasi
            </Button>
          ) : null}
        </div>

        {/* Section 1: Valuation Adjustments */}
        <div className="space-y-2">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5">
              <TrendingUp className="h-4 w-4 text-emerald-600" strokeWidth={1.75} />
              <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-700">
                Penyesuaian Valuasi ({accountAdjustments.length})
              </h3>
            </div>
            <span className="text-[11px] text-slate-500">
              Mengubah saldo aset, bukan pemasukan/pengeluaran
            </span>
          </div>

          {accountAdjustments.length === 0 ? (
            <p className="rounded-md border border-slate-200 bg-white px-3.5 py-3 text-xs text-slate-500">
              Belum ada penyesuaian valuasi tercatat.
            </p>
          ) : (
            <div className="divide-y divide-slate-100 rounded-md border border-slate-200 bg-white">
              {accountAdjustments.map((adj) => (
                <div key={adj.id} className="px-3.5 py-3 text-xs space-y-1.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <Badge tone="emerald">Penyesuaian Valuasi</Badge>
                      <span className="text-slate-500 tabular-nums">
                        {formatDateID(adj.effectiveDate)}
                      </span>
                    </div>
                    <span
                      className={`font-semibold tabular-nums ${
                        adj.amountDelta >= 0 ? "text-emerald-700" : "text-red-600"
                      }`}
                    >
                      {formatSignedIDR(adj.amountDelta)}
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-slate-600 tabular-nums">
                    <span>
                      Nilai sebelumnya:{" "}
                      <strong className="font-medium text-slate-800">
                        {adj.previousValue !== null ? formatIDR(adj.previousValue) : "—"}
                      </strong>
                    </span>
                    <span>
                      Nilai terbaru:{" "}
                      <strong className="font-medium text-slate-800">
                        {adj.newValue !== null ? formatIDR(adj.newValue) : "—"}
                      </strong>
                    </span>
                  </div>
                  {adj.note ? <p className="text-slate-500">{adj.note}</p> : null}
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Section 2: Investment Contributions / Transfers */}
        <div className="space-y-2">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5">
              <ArrowLeftRight className="h-4 w-4 text-slate-500" strokeWidth={1.75} />
              <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-700">
                Transfer Masuk / Kontribusi ({accountTransfers.length})
              </h3>
            </div>
            <span className="text-[11px] text-slate-500">
              Bukan pengeluaran maupun keuntungan investasi
            </span>
          </div>

          {accountTransfers.length === 0 ? (
            <p className="rounded-md border border-slate-200 bg-white px-3.5 py-3 text-xs text-slate-500">
              Belum ada transfer ke/dari rekening investasi ini.
            </p>
          ) : (
            <div className="divide-y divide-slate-100 rounded-md border border-slate-200 bg-white">
              {accountTransfers.map((tx) => {
                const isIncoming = tx.destinationAccountId === account.id;
                const counterpartyId = isIncoming ? tx.accountId : tx.destinationAccountId;
                const counterpartyName = counterpartyId
                  ? accountNameById.get(counterpartyId) ?? counterpartyId
                  : "-";

                return (
                  <div key={tx.id} className="px-3.5 py-3 text-xs space-y-1">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <Badge tone="neutral">
                          {isIncoming ? "Kontribusi (Transfer Masuk)" : "Transfer Keluar"}
                        </Badge>
                        <span className="text-slate-500 tabular-nums">
                          {formatDateID(tx.transactionDate)}
                        </span>
                      </div>
                      <span className="font-semibold text-slate-900 tabular-nums">
                        {isIncoming ? "+" : "-"}
                        {formatIDR(tx.amount)}
                      </span>
                    </div>
                    <p className="font-medium text-slate-800">{tx.description}</p>
                    <p className="text-slate-500">
                      {isIncoming ? `Dari: ${counterpartyName}` : `Ke: ${counterpartyName}`}
                    </p>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        <div className="flex justify-end border-t border-slate-200 pt-3">
          <Button variant="secondary" onClick={onClose}>
            Tutup
          </Button>
        </div>
      </div>
    </Modal>
  );
}
