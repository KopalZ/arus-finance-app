import { useState } from "react";
import { Outlet, useLocation } from "react-router-dom";
import { AlertCircle, Loader2, RefreshCw } from "lucide-react";
import { useAppState } from "../../context/useAppState";
import type { LedgerTransaction, LedgerTransactionInput } from "../../types/transaction";
import { TransactionDialog } from "../transactions/TransactionDialog";
import { Button } from "../ui/Button";
import { Sidebar } from "./Sidebar";
import { TopHeader } from "./TopHeader";

export interface AppOutletContext {
  openCreateDialog: () => void;
  openEditDialog: (tx: LedgerTransaction) => void;
}

const ROUTE_TITLES: Record<string, string> = {
  "/app/dashboard": "Dasbor",
  "/app/accounts": "Rekening & Akun",
  "/app/transactions": "Transaksi",
  "/app/categories": "Kategori",
  "/app/reports": "Laporan",
  "/app/advisor": "Asisten AI",
  "/app/settings": "Pengaturan",
};

export function AppLayout() {
  const { pathname } = useLocation();
  const { addTransaction, updateTransaction, isLoading, loadError, retryLoad } = useAppState();
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editingTx, setEditingTx] = useState<LedgerTransaction | null>(null);

  const pageTitle = ROUTE_TITLES[pathname] ?? "Ringkasan";

  const openCreateDialog = () => {
    setEditingTx(null);
    setDialogOpen(true);
  };

  const openEditDialog = (tx: LedgerTransaction) => {
    setEditingTx(tx);
    setDialogOpen(true);
  };

  const handleSave = async (input: LedgerTransactionInput, existingId?: string) => {
    if (existingId) {
      await updateTransaction(existingId, input);
    } else {
      await addTransaction(input);
    }
  };

  return (
    <div className="min-h-screen w-full overflow-x-clip bg-slate-50 text-slate-900">
      <Sidebar mobileOpen={mobileNavOpen} onCloseMobile={() => setMobileNavOpen(false)} />

      <div className="flex min-h-screen w-full min-w-0 flex-col lg:pl-60">
        <TopHeader
          title={pageTitle}
          onOpenMobileNav={() => setMobileNavOpen(true)}
          onQuickAddTransaction={openCreateDialog}
        />

        <main className="w-full min-w-0 flex-1 px-4 py-5 sm:px-6 sm:py-6 lg:px-8">
          <div className="mx-auto w-full max-w-6xl min-w-0 space-y-5">
            {loadError ? (
              <div
                role="alert"
                className="flex flex-col gap-3 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800 sm:flex-row sm:items-center sm:justify-between"
              >
                <div className="flex items-start gap-2.5">
                  <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-600" strokeWidth={1.75} />
                  <div>
                    <p className="font-medium text-red-900">Gagal memuat data dari server</p>
                    <p className="mt-0.5 text-xs text-red-700">{loadError}</p>
                  </div>
                </div>
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  onClick={() => {
                    void retryLoad();
                  }}
                  disabled={isLoading}
                  className="self-start sm:self-auto shrink-0"
                >
                  <RefreshCw
                    className={`h-3.5 w-3.5 ${isLoading ? "animate-spin" : ""}`}
                    strokeWidth={1.75}
                  />
                  {isLoading ? "Memuat ulang..." : "Coba lagi"}
                </Button>
              </div>
            ) : isLoading ? (
              <div
                role="status"
                className="flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-3.5 py-2.5 text-xs text-slate-600 shadow-xs"
              >
                <Loader2 className="h-3.5 w-3.5 animate-spin text-slate-500" strokeWidth={1.75} />
                <span>Memuat data ruang kerja...</span>
              </div>
            ) : null}

            <Outlet context={{ openCreateDialog, openEditDialog } satisfies AppOutletContext} />
          </div>
        </main>
      </div>

      <TransactionDialog
        open={dialogOpen}
        onClose={() => setDialogOpen(false)}
        onSave={handleSave}
        initialTransaction={editingTx}
      />
    </div>
  );
}
