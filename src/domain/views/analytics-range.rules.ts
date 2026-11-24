export type AnalyticsTimeRange = '30d' | 'this_month' | 'last_month' | 'all';

/** Range bounds use the process zone (TZ=Asia/Jerusalem), as the old server did. */
export function getStartDateForRange(
  range: AnalyticsTimeRange,
  now: Date = new Date(),
): Date | null {
  if (range === 'all') return null;
  const d = new Date(now);
  if (range === '30d') {
    d.setDate(d.getDate() - 30);
    d.setHours(0, 0, 0, 0);
    return d;
  }
  if (range === 'this_month') {
    return new Date(d.getFullYear(), d.getMonth(), 1, 0, 0, 0, 0);
  }
  if (range === 'last_month') {
    return new Date(d.getFullYear(), d.getMonth() - 1, 1, 0, 0, 0, 0);
  }
  return null;
}

export function getEndDateForRange(
  range: AnalyticsTimeRange,
  now: Date = new Date(),
): Date | null {
  if (range === 'last_month') {
    const d = new Date(now);
    return new Date(d.getFullYear(), d.getMonth(), 0, 23, 59, 59, 999);
  }
  return null;
}
