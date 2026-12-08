import { useState } from "react";
import { Outlet, useLocation } from "react-router-dom";
import { useAppState } from "../../context/useAppState";
import type { LedgerTransaction, LedgerTransactionInput } from "../../types/transaction";
import { TransactionDialog } from "../transactions/TransactionDialog";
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
  "/app/settings": "Pengaturan",
};

export function AppLayout() {
  const { pathname } = useLocation();
  const { addTransaction, updateTransaction } = useAppState();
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
          <div className="mx-auto w-full max-w-6xl min-w-0">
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
