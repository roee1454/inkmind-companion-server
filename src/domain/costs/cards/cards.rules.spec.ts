import { monthClock } from '../costs.rules.js';
import { billedCard, groqCard, type CardContext } from './cards.rules.js';

const now = new Date('2026-12-17T12:00:00Z');
const ctx: CardContext = { month: '2026-12', clock: monthClock('2026-12', now), studioCurrency: 'ILS', usdRate: 4, now };

describe('cost cards (BC-074)', () => {
  it('says what is missing before there are figures', () => {
    expect(billedCard('claude', false, null, 100, ctx)).toMatchObject({ status: 'not_configured', amount: 0, budget: 100 });
    expect(billedCard('claude', true, null, 0, ctx)).toMatchObject({ status: 'pending', budget: null });
    expect(
      billedCard('whatsapp', true, { currency: 'EUR', lines: [], syncedAt: now, errorCode: null }, 0, ctx),
    ).toMatchObject({ status: 'failed', error: { code: 'currency' } });
  });

  it('shows Claude in the studio currency, by category and model, against its budget', () => {
    const card = billedCard(
      'claude',
      true,
      {
        currency: 'USD',
        syncedAt: now,
        errorCode: null,
        lines: [
          { day: 1, category: 'output', amount: 10, volume: 0, model: 'claude-sonnet-5-5', free: false },
          { day: 2, category: 'input', amount: 5, volume: 0, model: 'claude-haiku-5-5', free: false },
        ],
      },
      50,
      ctx,
    );
    expect(card.amount).toBe(60);
    expect(card.budgetState).toBe('over');
    expect(card.overSince).toBe('2026-12-02');
    expect(card.lines).toEqual([
      { key: 'output', label: 'טוקני פלט', detail: 'Sonnet 5.5', amount: 40 },
      { key: 'input', label: 'טוקני קלט', detail: 'Haiku 5.5', amount: 20 },
    ]);
    expect(card.daily).toHaveLength(17);
  });

  it('keeps the old figures of a failed fetch and says why', () => {
    const card = billedCard('whatsapp', true, { currency: 'ILS', lines: [], syncedAt: now, errorCode: 'unauthorized' }, 0, ctx);
    expect(card.status).toBe('failed');
    expect(card.error?.code).toBe('unauthorized');
  });

  it('counts WhatsApp messages by kind and the free service messages left', () => {
    const card = billedCard(
      'whatsapp',
      true,
      {
        currency: 'ILS',
        syncedAt: now,
        errorCode: null,
        lines: [
          { day: 3, category: 'service', amount: 0, volume: 640, model: null, free: true },
          { day: 4, category: 'utility', amount: 66, volume: 330, model: null, free: false },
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
