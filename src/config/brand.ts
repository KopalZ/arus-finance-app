/**
 * Centralized brand configuration so the temporary product name ("Arus")
 * can be updated in a single location later.
 */
export const BRAND = {
  name: "Arus",
  tagline: "Catatan Keuangan Pribadi",
  description:
    "Catat pemasukan harian, kelompokkan pengeluaran, dan pantau arus kas bulanan secara presisi.",
  defaultCurrency: "IDR" as const,
  phaseLabel: "Prototipe Lokal",
} as const;
