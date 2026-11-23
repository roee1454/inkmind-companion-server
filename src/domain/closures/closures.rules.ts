/** Pure date logic for studio closures. No Nest or Prisma imports. */

export interface ClosureDate {
  /** `YYYY-MM-DD`. */
  date: string;
  reason: string | null;
  isRecurring: boolean;
}

/** A real calendar date in `YYYY-MM-DD`, as a UTC midnight `Date`; null for anything else (`2026-02-30`, `x`). */
export function parseDateOnly(value: string): Date | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const date = new Date(`${value}T00:00:00Z`);
  return Number.isNaN(date.getTime()) ||
    date.toISOString().slice(0, 10) !== value
    ? null
    : date;
}

export function formatDateOnly(date: Date): string {
  return date.toISOString().slice(0, 10);
}

/**
 * Whether the studio is closed on `dateStr`. A recurring closure matches month and day in every
 * year; a one-time closure matches the exact date. Shared by the booking gate (bot and staff).
 */
export function matchClosureForDate(
  closures: readonly ClosureDate[],
  dateStr: string,
): { closed: boolean; reason: string | null } {
  const monthDay = dateStr.slice(5, 10);
  for (const closure of closures) {
    const matches = closure.isRecurring
      ? closure.date.slice(5, 10) === monthDay
      : closure.date === dateStr;
    if (matches) return { closed: true, reason: closure.reason };
  }
  return { closed: false, reason: null };
}
