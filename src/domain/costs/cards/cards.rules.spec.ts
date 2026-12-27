import { monthClock } from '../costs.rules.js';
import { botCard, groqCard, whatsappCard, type CardContext } from './cards.rules.js';

const now = new Date('2026-12-17T12:00:00Z');
const ctx: CardContext = { month: '2026-12', clock: monthClock('2026-12', now), studioCurrency: 'ILS', usdRate: 4, now };

describe('cost cards (BC-074)', () => {
  it('says what is missing before there are figures', () => {
    expect(whatsappCard(false, null, 100, ctx)).toMatchObject({ status: 'not_configured', amount: 0, budget: 100 });
    expect(whatsappCard(true, null, 0, ctx)).toMatchObject({ status: 'pending', budget: null });
    expect(
      whatsappCard(true, { currency: 'EUR', lines: [], syncedAt: now, errorCode: null }, 0, ctx),
    ).toMatchObject({ status: 'failed', error: { code: 'currency' } });
  });

  it('adds up the calls of the bot by who made the model, against its budget (BC-196)', () => {
    const day = (d: string, model: string, usd: number, calls = 1) => ({ day: new Date(d), model, calls, costMicroUsd: usd * 1_000_000 });
    const days = [
      day('2026-11-30', 'gemini-4-hydrogen', 99),
      day('2026-12-01', 'gemini-4-hydrogen', 10, 800),
      day('2026-12-02', 'gemini-4-hydrogen', 4.9, 400),
      day('2026-12-02', 'claude-haiku-5-5', 0.1, 900),
    ];
    const card = botCard(true, days, 50, ctx);
    expect(card).toMatchObject({ provider: 'google', status: 'ok', estimated: true, amount: 60, budgetState: 'over', overSince: '2026-12-02' });
    expect(card.lines).toEqual([
      { key: 'google', label: 'Google Gemini', detail: 'Gemini 4 Hydrogen', amount: 60 },
      { key: 'claude', label: 'Claude', detail: 'Claude Haiku 5.5', amount: 0 },
    ]);
    expect(card.daily.slice(0, 3)).toEqual([
      { day: 1, amount: 40, volume: 800 },
      { day: 2, amount: 20, volume: 1300 },
      { day: 3, amount: 0, volume: 0 },
    ]);
  });

  it('says the bot is not connected without a Gemini key, unless it has already spent this month', () => {
    expect(botCard(false, [], 0, ctx)).toMatchObject({ status: 'not_configured', amount: 0 });
    expect(botCard(true, [], 0, ctx)).toMatchObject({ status: 'ok', amount: 0, lines: [] });
    const spent = [{ day: new Date('2026-12-03'), model: 'claude', calls: 0, costMicroUsd: 2_000_000 }];
    expect(botCard(false, spent, 0, ctx)).toMatchObject({ status: 'ok', amount: 8, lines: [{ key: 'claude', label: 'Claude', detail: 'Claude', amount: 8 }] });
  });

  it('keeps the old figures of a failed fetch and says why', () => {
    const card = whatsappCard(true, { currency: 'ILS', lines: [], syncedAt: now, errorCode: 'unauthorized' }, 0, ctx);
    expect(card.status).toBe('failed');
    expect(card.error?.code).toBe('unauthorized');
  });

  it('counts WhatsApp messages by kind and the free service messages left', () => {
    const card = whatsappCard(true,
      {
        currency: 'ILS',
        syncedAt: now,
        errorCode: null,
        lines: [
          { day: 3, category: 'service', amount: 0, volume: 640, free: true },
          { day: 4, category: 'utility', amount: 66, volume: 330, free: false },
        ],
      },
      0,
      ctx,
    );
    expect(card.lines).toEqual([
      { key: 'service', label: 'הודעות שירות', detail: '640 הודעות · בחינם', amount: 0 },
      { key: 'utility', label: 'הודעות Utility', detail: '330 הודעות', amount: 66 },
      { key: 'marketing', label: 'הודעות שיווק', detail: null, amount: null },
    ]);
    expect(card.allowances).toEqual([
      expect.objectContaining({ key: 'free_service', used: 640, limit: 1000, state: 'ok', resetsAt: '2027-01-01T00:00:00.000Z' }),
    ]);
  });

  it('estimates Groq from the voice notes, with the free plan limits', () => {
    const uses = [
      { at: new Date('2026-12-17T11:30:00Z'), durationMs: 60_000 },
      { at: new Date('2026-12-17T02:00:00Z'), durationMs: 30_000 },
      { at: new Date('2026-12-01T10:00:00Z'), durationMs: 30_000 },
      { at: new Date('2026-11-30T10:00:00Z'), durationMs: 600_000 },
    ];
    const free = groqCard(true, uses, false, ctx);
    expect(free).toMatchObject({ estimated: true, amount: 0, lines: [expect.objectContaining({ detail: '3 הודעות · 2 דקות' })] });
    expect(free.allowances.map((a) => [a.key, a.used])).toEqual([
      ['audio_hour', 60],
      ['audio_day', 90],
      ['requests_day', 2],
    ]);
    expect(free.daily[16]).toEqual({ day: 17, amount: 0, volume: 90 });
    const paid = groqCard(true, uses, true, ctx);
    expect(paid.allowances).toEqual([]);
    expect(groqCard(false, uses, false, ctx).status).toBe('not_configured');
  });
});
