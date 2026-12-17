/** Where a dollar rate came from: the Bank of Israel's representative rate, or the ECB's through Frankfurter. */
export type UsdRateSource = 'boi' | 'ecb';

export interface UsdRate {
  /** Units of the quote currency for one US dollar. */
  rate: number;
  /** The day the source published it, `YYYY-MM-DD`. */
  date: string;
  source: UsdRateSource;
}

/**
 * The Bank of Israel's SDMX answer in CSV (one observation of `RER_USD_ILS`): a header row naming the columns, then the
 * rows. Reads the last row's `TIME_PERIOD` and `OBS_VALUE`; null when the answer is not that shape.
 */
export function parseBoiCsv(csv: string): UsdRate | null {
  const rows = csv
    .trim()
    .split(/\r?\n/)
    .map((r) => r.split(',').map((c) => c.trim().replace(/^"|"$/g, '')));
  if (rows.length < 2) return null;
  const header = rows[0];
  const at = header.indexOf('TIME_PERIOD');
  const value = header.indexOf('OBS_VALUE');
  if (at < 0 || value < 0) return null;
  const last = rows[rows.length - 1];
  const rate = Number(last[value]);
  const date = last[at]?.slice(0, 10) ?? '';
  return valid(rate, date) ? { rate, date, source: 'boi' } : null;
}

/** Frankfurter's `/v2/rate/usd/<quote>`: `{ date, base, quote, rate }`. */
export function parseFrankfurter(body: unknown, quote: string): UsdRate | null {
  if (typeof body !== 'object' || body === null) return null;
  const b = body as Record<string, unknown>;
  if (String(b.base).toUpperCase() !== 'USD' || String(b.quote).toUpperCase() !== quote.toUpperCase()) return null;
  const rate = Number(b.rate);
  const date = typeof b.date === 'string' ? b.date.slice(0, 10) : '';
  return valid(rate, date) ? { rate, date, source: 'ecb' } : null;
}

const valid = (rate: number, date: string) => Number.isFinite(rate) && rate > 0 && /^\d{4}-\d{2}-\d{2}$/.test(date);
