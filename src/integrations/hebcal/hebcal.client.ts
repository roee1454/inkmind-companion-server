import { Injectable } from '@nestjs/common';
import { domainError } from '../../platform/common/errors/domain-error.js';
import { parseHebcalResponse, type HebcalHoliday } from './hebcal.parse.js';

const CACHE_TTL_MS = 24 * 60 * 60 * 1000;
const REQUEST_TIMEOUT_MS = 10_000;

/** Hebcal's public REST API, one plain fetch per year. Holiday dates never change, so results are cached for a day. */
@Injectable()
export class HebcalClient {
  private readonly cache = new Map<
    string,
    { at: number; holidays: HebcalHoliday[] }
  >();

  /** Holidays for `count` years starting at `fromYear`, in date order. `includeMinor` adds minor holidays and fasts. */
  async fetchHolidays(
    fromYear: number,
    count: number,
    includeMinor: boolean,
  ): Promise<HebcalHoliday[]> {
    const years = Array.from({ length: count }, (_, i) => fromYear + i);
    const perYear = await Promise.all(
      years.map((year) => this.fetchYear(year, includeMinor)),
    );
    return perYear.flat();
  }

  private async fetchYear(
    year: number,
    includeMinor: boolean,
  ): Promise<HebcalHoliday[]> {
    const key = `${year}:${includeMinor}`;
    const hit = this.cache.get(key);
    if (hit && Date.now() - hit.at < CACHE_TTL_MS) return hit.holidays;

    const url = `https://www.hebcal.com/hebcal?v=1&cfg=json&maj=on${includeMinor ? '&min=on' : ''}&year=${year}`;
    let holidays: HebcalHoliday[];
    try {
      const res = await fetch(url, {
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      });
      if (!res.ok) throw new Error(`status ${res.status}`);
      holidays = parseHebcalResponse(
        (await res.json()) as Parameters<typeof parseHebcalResponse>[0],
      );
    } catch {
      throw domainError(
        502,
        'hebcal_unavailable',
        'שירות החגים אינו זמין כרגע. נסו שוב מאוחר יותר.',
      );
    }
    this.cache.set(key, { at: Date.now(), holidays });
    return holidays;
  }
}
