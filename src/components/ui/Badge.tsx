import type { ReactNode } from "react";
import type { AccountingTransactionType } from "../../types/transaction";

type BadgeTone = "neutral" | "emerald" | "red" | "amber" | "slate";

interface BadgeProps {
  tone?: BadgeTone;
  children: ReactNode;
  className?: string;
}

const TONE_CLASSES: Record<BadgeTone, string> = {
  neutral: "bg-slate-100 text-slate-700 border-slate-200/80",
  emerald: "bg-emerald-50 text-emerald-700 border-emerald-200/80",
  red: "bg-red-50 text-red-700 border-red-200/80",
  amber: "bg-amber-50 text-amber-800 border-amber-200/80",
  slate: "bg-slate-900 text-white border-slate-900",
};

export function Badge({ tone = "neutral", children, className = "" }: BadgeProps) {
  return (
    <span
      className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-xs font-medium whitespace-nowrap ${TONE_CLASSES[tone]} ${className}`}
    >
      {children}
    </span>
  );
}

const TYPE_META: Record<AccountingTransactionType, { label: string; tone: BadgeTone }> = {
  INCOME: { label: "Pemasukan", tone: "emerald" },
  EXPENSE: { label: "Pengeluaran", tone: "red" },
  TRANSFER: { label: "Transfer", tone: "neutral" },
};

export function TransactionTypeBadge({ type }: { type: AccountingTransactionType }) {
  const meta = TYPE_META[type];
  return <Badge tone={meta.tone}>{meta.label}</Badge>;
}

export function CategoryBadge({
  categoryName,
  transactionType,
}: {
  categoryName?: string | null;
  transactionType: AccountingTransactionType;
}) {
  if (transactionType === "TRANSFER") {
    return <Badge tone="neutral">Transfer</Badge>;
  }
  const tone: BadgeTone =
    transactionType === "INCOME"
      ? "emerald"
      : categoryName?.toLowerCase().includes("tagihan")
        ? "amber"
        : "neutral";
  return <Badge tone={tone}>{categoryName || "Lainnya"}</Badge>;
}
