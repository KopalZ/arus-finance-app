const shortDateFormatter = new Intl.DateTimeFormat("id-ID", {
  day: "2-digit",
  month: "short",
  year: "numeric",
});

const fullDateFormatter = new Intl.DateTimeFormat("id-ID", {
  weekday: "long",
  day: "numeric",
  month: "long",
  year: "numeric",
});

const monthShortFormatter = new Intl.DateTimeFormat("id-ID", {
  month: "short",
  year: "numeric",
});

const monthLongFormatter = new Intl.DateTimeFormat("id-ID", {
  month: "long",
  year: "numeric",
});

/**
 * Parses a YYYY-MM-DD calendar date in local time without UTC offset drift.
 */
export function parseLocalDate(dateStr: string): Date {
  const parts = dateStr.split("-");
  const year = Number(parts[0] ?? 2026);
  const month = Number(parts[1] ?? 1) - 1;
  const day = Number(parts[2] ?? 1);
  return new Date(year, month, day);
}

/**
 * Formats a YYYY-MM-DD string into Indonesian short date (e.g., 07 Des 2026).
 */
export function formatDateID(dateStr: string): string {
  if (!dateStr) return "-";
  return shortDateFormatter.format(parseLocalDate(dateStr));
}

/**
 * Formats a Date object into Indonesian full date (e.g., Senin, 7 Desember 2026).
 */
export function formatFullDateID(date: Date): string {
  return fullDateFormatter.format(date);
}

/**
 * Returns the YYYY-MM month key for a YYYY-MM-DD date string.
 */
export function getMonthKey(dateStr: string): string {
  return dateStr.slice(0, 7);
}

/**
 * Formats a YYYY-MM month key into Indonesian short month-year (e.g., Des 2026).
 */
export function formatMonthShortID(monthKey: string): string {
  return monthShortFormatter.format(parseLocalDate(`${monthKey}-01`));
}

/**
 * Formats a YYYY-MM month key into Indonesian long month-year (e.g., Desember 2026).
 */
export function formatMonthLongID(monthKey: string): string {
  return monthLongFormatter.format(parseLocalDate(`${monthKey}-01`));
}

/**
 * Formats a Date as YYYY-MM-DD in local time.
 */
export function toISODateString(date: Date): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}
