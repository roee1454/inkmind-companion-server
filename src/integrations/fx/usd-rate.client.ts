import { Injectable, Logger } from '@nestjs/common';
import { parseBoiCsv, parseFrankfurter, type UsdRate } from './usd-rate.parse.js';

const CACHE_TTL_MS = 6 * 60 * 60 * 1000;
const RETRY_AFTER_MS = 15 * 60 * 1000;
const REQUEST_TIMEOUT_MS = 8_000;

const BOI_USD_ILS =
  'https://edge.boi.org.il/FusionEdgeServer/sdmx/v2/data/dataflow/BOI.STATISTICS/EXR/1.0/RER_USD_ILS?c%5BDATA_TYPE%5D=OF00&lastNObservations=1&format=csv';
const frankfurter = (quote: string) => `https://api.frankfurter.dev/v2/rate/usd/${quote.toLowerCase()}`;

/**
 * Today's dollar rate from free public sources, no key: the Bank of Israel's representative rate for the shekel, and
 * the ECB's (through Frankfurter) for any currency or when the Bank of Israel does not answer. Rates change once a
 * business day, so an answer is kept for six hours; a failure is kept for fifteen minutes, so a page load does not wait
 * on a source that is down.
 */
@Injectable()
export class UsdRateClient {
  private readonly logger = new Logger(UsdRateClient.name);
  private readonly cache = new Map<string, { at: number; rate: UsdRate | null }>();

  /** The rate for one dollar in [quote], or null when no source answered. */
  async latest(quote: string, now = Date.now()): Promise<UsdRate | null> {
    const q = quote.toUpperCase();
    if (q === 'USD') return null;
    const hit = this.cache.get(q);
    if (hit && now - hit.at < (hit.rate ? CACHE_TTL_MS : RETRY_AFTER_MS)) return hit.rate;
    const rate = (q === 'ILS' ? await this.boi() : null) ?? (await this.ecb(q));
    this.cache.set(q, { at: now, rate });
    return rate;
  }

  private async boi(): Promise<UsdRate | null> {
    try {
      const res = await fetch(BOI_USD_ILS, { signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) });
      if (!res.ok) throw new Error(`status ${res.status}`);
      return parseBoiCsv(await res.text());
    } catch (e) {
      this.logger.warn(`Bank of Israel rate unavailable: ${String(e)}`);
      return null;
    }
  }

  private async ecb(quote: string): Promise<UsdRate | null> {
    try {
      const res = await fetch(frankfurter(quote), { signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) });
      if (!res.ok) throw new Error(`status ${res.status}`);
      return parseFrankfurter(await res.json(), quote);
    } catch (e) {
      this.logger.warn(`Frankfurter rate unavailable: ${String(e)}`);
      return null;
    }
  }
}
