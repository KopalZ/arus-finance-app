const idrFormatter = new Intl.NumberFormat("id-ID", {
  style: "currency",
  currency: "IDR",
  maximumFractionDigits: 0,
});

/**
 * Formats a numeric value in Indonesian Rupiah (e.g., Rp8.450.000).
 */
export function formatIDR(amount: number): string {
  return idrFormatter.format(Math.round(amount));
}

/**
 * Formats a signed IDR delta (+Rp3.250.000 or -Rp1.200.000).
 */
export function formatSignedIDR(amount: number): string {
  if (amount > 0) {
    return `+${formatIDR(amount)}`;
  }
  if (amount < 0) {
    return `-${formatIDR(Math.abs(amount))}`;
  }
  return formatIDR(0);
}

/**
 * Formats IDR amounts concisely for chart axis ticks.
 */
export function formatCompactIDR(amount: number): string {
  const abs = Math.abs(amount);
  const sign = amount < 0 ? "-" : "";

  if (abs >= 1_000_000) {
    const millions = abs / 1_000_000;
    const formatted = millions % 1 === 0 ? millions.toFixed(0) : millions.toFixed(1).replace(".", ",");
    return `${sign}Rp${formatted} jt`;
  }
  if (abs >= 1_000) {
    const thousands = Math.round(abs / 1_000);
    return `${sign}Rp${thousands} rb`;
  }
  return `${sign}Rp${abs}`;
}
