import {
  budgetPicture,
  claudeCategory,
  claudeLines,
  dailySeries,
  isStale,
  modelName,
  monthClock,
  previousMonth,
  rateOf,
  usageState,
  whatsappCategory,
  whatsappLines,
} from './costs.rules.js';

const at = (iso: string) => new Date(iso);

describe('costs rules (BC-074)', () => {
  it('places now in the month', () => {
    expect(monthClock('2026-12', at('2026-12-17T12:00:00Z'))).toEqual({ daysInMonth: 31, today: 17, elapsedDays: 16.5 });
    expect(monthClock('2026-11', at('2026-12-17T12:00:00Z'))).toEqual({ daysInMonth: 30, today: null, elapsedDays: 30 });
    expect(monthClock('2028-02', at('2028-03-01T00:00:00Z')).daysInMonth).toBe(29);
    expect(previousMonth('2027-01')).toBe('2026-12');
  });

  it('keeps fresh figures, refetches old ones, and stops once a month has settled', () => {
    const now = at('2026-12-17T12:00:00Z');
    expect(isStale(null, '2026-12', now)).toBe(true);
    expect(isStale({ syncedAt: at('2026-12-17T11:30:00Z'), attemptedAt: at('2026-12-17T11:30:00Z'), errorCode: null }, '2026-12', now)).toBe(false);
    expect(isStale({ syncedAt: at('2026-12-17T10:30:00Z'), attemptedAt: at('2026-12-17T10:30:00Z'), errorCode: null }, '2026-12', now)).toBe(true);
    expect(isStale({ syncedAt: null, attemptedAt: at('2026-12-17T11:50:00Z'), errorCode: 'failed' }, '2026-12', now)).toBe(false);
    expect(isStale({ syncedAt: null, attemptedAt: at('2026-12-17T11:40:00Z'), errorCode: 'failed' }, '2026-12', now)).toBe(true);
    // November settled on 2 December; a fetch after that is final.
    expect(isStale({ syncedAt: at('2026-12-03T00:00:00Z'), attemptedAt: at('2026-12-03T00:00:00Z'), errorCode: null }, '2026-11', now)).toBe(false);
    expect(isStale({ syncedAt: at('2026-12-01T05:00:00Z'), attemptedAt: at('2026-12-01T05:00:00Z'), errorCode: null }, '2026-11', now)).toBe(true);
  });

  it('sorts Anthropic costs into the card categories, merging by day and model', () => {
    expect(claudeCategory('tokens', 'output_tokens')).toBe('output');
    expect(claudeCategory('tokens', 'uncached_input_tokens')).toBe('input');
    expect(claudeCategory('tokens', 'cache_read_input_tokens')).toBe('cache_read');
    expect(claudeCategory('tokens', 'cache_creation.ephemeral_1h_input_tokens')).toBe('cache_write');
    expect(claudeCategory('web_search', null)).toBe('tools');
    const lines = claudeLines(
      [
        { day: '2026-12-01', usd: 1, costType: 'tokens', tokenType: 'output_tokens', model: 'claude-sonnet-5-5' },
        { day: '2026-12-01', usd: 2, costType: 'tokens', tokenType: 'output_tokens', model: 'claude-sonnet-5-5' },
        { day: '2026-11-30', usd: 5, costType: 'tokens', tokenType: 'output_tokens', model: 'claude-sonnet-5-5' },
      ],
      '2026-12',
    );
    expect(lines).toEqual([{ day: 1, category: 'output', amount: 3, volume: 0, model: 'claude-sonnet-5-5', free: false }]);
  });

  it('sorts Meta pricing into the card categories and marks free messages', () => {
    expect(whatsappCategory('MARKETING_LITE')).toBe('marketing');
    expect(whatsappCategory('AUTHENTICATION_INTERNATIONAL')).toBe('authentication');
    expect(whatsappCategory('REFERRAL_CONVERSION')).toBe('other');
    const lines = whatsappLines(
      [{ day: '2026-12-03', category: 'SERVICE', pricingType: 'FREE_CUSTOMER_SERVICE', volume: 12, cost: 0 }],
      '2026-12',
    );
    expect(lines).toEqual([{ day: 3, category: 'service', amount: 0, volume: 12, model: null, free: true }]);
  });

  it('converts only what it has a rate for', () => {
    expect(rateOf('ILS', 'ILS', 3.6)).toBe(1);
    expect(rateOf('USD', 'ILS', 3.6)).toBe(3.6);
    expect(rateOf('EUR', 'ILS', 3.6)).toBeNull();
  });

  it('fills every day that has begun', () => {
    const clock = monthClock('2026-12', at('2026-12-03T10:00:00Z'));
    expect(dailySeries([{ day: 2, amount: 1.234, volume: 4 }], clock)).toEqual([
      { day: 1, amount: 0, volume: 0 },
      { day: 2, amount: 1.23, volume: 4 },
      { day: 3, amount: 0, volume: 0 },
    ]);
  });

  it('forecasts the month and says when the budget was or will be passed', () => {
    const clock = monthClock('2026-12', at('2026-12-11T00:00:00Z'));
    const daily = Array.from({ length: 11 }, (_, i) => ({ day: i + 1, amount: i < 10 ? 10 : 0, volume: 0 }));
    // 100 in 10 days: 310 by the end of the month.
    expect(budgetPicture(100, 0, daily, clock, '2026-12')).toEqual({ forecast: 310, state: 'none', overSince: null, projectedOverOn: null });
    expect(budgetPicture(100, 500, daily, clock, '2026-12').state).toBe('ok');
    expect(budgetPicture(100, 250, daily, clock, '2026-12')).toEqual({
      forecast: 310,
      state: 'warn',
      overSince: null,
      projectedOverOn: '2026-12-25',
    });
    expect(budgetPicture(100, 55, daily, clock, '2026-12')).toEqual({
      forecast: 310,
      state: 'over',
      overSince: '2026-12-06',
      projectedOverOn: null,
    });
  });

  it('warns from 80% of a limit', () => {
    expect(usageState(79, 100)).toBe('ok');
    expect(usageState(80, 100)).toBe('warn');
    expect(usageState(101, 100)).toBe('over');
  });

  it('names a model the way the page shows it', () => {
    expect(modelName('claude-sonnet-5-5')).toBe('Sonnet 5.5');
    expect(modelName('claude-haiku-4-5-20251001')).toBe('Haiku 4.5');
  });
});
