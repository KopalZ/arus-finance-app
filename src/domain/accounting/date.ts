const ISO_DATE_REGEX = /^\d{4}-\d{2}-\d{2}$/;
const ISO_MONTH_REGEX = /^\d{4}-\d{2}$/;

export type PeriodFilter =
  | "all"
  | string
  | {
      dateFrom?: string;
      dateTo?: string;
    };

/**
 * Validates that a string is a real calendar date in YYYY-MM-DD format
 * without timezone conversion drift.
 */
export function isValidISODate(dateStr: string): boolean {
  if (!ISO_DATE_REGEX.test(dateStr)) return false;

  const [yearStr, monthStr, dayStr] = dateStr.split("-");
  const year = Number(yearStr);
  const month = Number(monthStr);
  const day = Number(dayStr);

  if (!Number.isInteger(year) || !Number.isInteger(month) || !Number.isInteger(day)) {
    return false;
  }
  if (month < 1 || month > 12 || day < 1 || day > 31) {
    return false;
  }

  const probe = new Date(year, month - 1, day);
  return (
    probe.getFullYear() === year &&
    probe.getMonth() === month - 1 &&
    probe.getDate() === day
  );
}

/**
 * Validates YYYY-MM month key format.
 */
export function isValidMonthKey(monthKey: string): boolean {
  if (!ISO_MONTH_REGEX.test(monthKey)) return false;
  const month = Number(monthKey.slice(5, 7));
  return month >= 1 && month <= 12;
}

/**
 * Extracts YYYY-MM from a YYYY-MM-DD calendar date string.
 */
export function extractMonthKey(dateStr: string): string {
  return dateStr.slice(0, 7);
}

/**
 * Lexicographical comparison safe for validated YYYY-MM-DD calendar strings.
 */
export function compareISODates(a: string, b: string): number {
  if (a === b) return 0;
  return a < b ? -1 : 1;
}

/**
 * Checks whether a transaction/adjustment calendar date (YYYY-MM-DD) falls within a period filter
 * using pure string comparisons to avoid UTC timezone date shifts.
 */
export function isDateInPeriod(dateStr: string, period: PeriodFilter): boolean {
  if (!isValidISODate(dateStr)) return false;

  if (period === "all") {
    return true;
  }

  if (typeof period === "string") {
    if (!isValidMonthKey(period)) return false;
    return extractMonthKey(dateStr) === period;
  }

  if (period.dateFrom && isValidISODate(period.dateFrom) && dateStr < period.dateFrom) {
    return false;
  }
  if (period.dateTo && isValidISODate(period.dateTo) && dateStr > period.dateTo) {
    return false;
  }
  return true;
}
