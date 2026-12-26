import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { customer, engineStudio } from './helpers/acceptance.js';
import { createTestApp, resetDatabase, type TestApp } from './helpers/test-app.js';

/**
 * BC-180: "how much?" gets the customer to describe the tattoo, which is what an estimate needs. On 2026-12-25 the bot
 * said twice that it was checking with the studio, and staff had to take the conversation.
 */
describe('The price of a tattoo (BC-180, e2e)', () => {
  let t: TestApp;

  beforeAll(async () => {
    t = await createTestApp();
  });
  beforeEach(async () => {
    await resetDatabase(t);
    t.models.reset();
    await engineStudio(t);
  });
  afterAll(() => t.close());

  const control = async (id: string) => (await t.prisma.conversation.findUniqueOrThrow({ where: { id } })).control;

  it('asks for the idea, keeps what was said, and the bot stays in charge', async () => {
    const c = await customer(t);
    const first = await c.says('אני רוצה לעשות קעקוע כמה עולה', { intent: 'ask_price', kind: 'session', question: 'כמה עולה קעקוע' }, { phrased: 'תלוי בקעקוע. מה הרעיון?' });
    expect(first.reply).toBe('תלוי בקעקוע. מה הרעיון?');
    const prompt = t.models.phraserPrompts.at(-1)!;
    expect(prompt).toContain('הלקוח שאל כמה יעלה');
    expect(prompt).toContain('חסר: תיאור, מיקום בגוף, גודל משוער');
    expect(await c.request()).toMatchObject({ state: 'collecting_details', kind: 'session' });

    // Asked again with some of the details: only the rest is missing.
    await c.says('כן אבל כמה בערך? בינוני ביד קדמית', { intent: 'ask_price', question: 'כמה בערך', placement: 'יד קדמית', size: 'בינוני' }, { phrased: 'ומה הרעיון?' });
    expect(t.models.phraserPrompts.at(-1)).toContain('חסר: תיאור\\n');
    // And with nothing new.
    await c.says('נו כמה', { intent: 'ask_price', question: 'כמה' }, { phrased: 'צריך את הרעיון בשביל הערכה' });
    expect(t.models.phraserPrompts.at(-1)).toContain('חסר: תיאור\\n');
    expect(await c.request()).toMatchObject({ state: 'collecting_details', details: { placement: 'יד קדמית', size: 'בינוני' } });
    expect(await control(c.conversation.id)).toBe('bot');

    // The idea completes the details, and the artist is asked for the estimate.
    await c.says('כדור כדורגל', { intent: 'give_details', description: 'כדור כדורגל' }, { phrased: 'רואי המקעקע, מתאים?' });
    expect((await c.request())!.state).toBe('choosing_artist');
  });

  it('BC-183: "it is expensive" is explained and asks only whether to set an appointment; the yes goes on to the free times', async () => {
    const c = await customer(t);
    await c.says('רוצה ייעוץ', { intent: 'book', kind: 'consultation' }, { phrased: 'איזה יום נוח לך?' });
    const { id } = (await c.request())!;
    await t.prisma.bookingRequest.update({ where: { id }, data: { kind: 'session', estimate: { priceMin: 800, priceMax: 1200, durationMinutes: 60, deposit: 200, sessions: 1 } } });
    const day = new Date(Date.now() + 9 * 86_400_000);
    const ymd = `${day.getFullYear()}-${String(day.getMonth() + 1).padStart(2, '0')}-${String(day.getDate()).padStart(2, '0')}`;
    await c.says('מה יש ביום הזה?', { intent: 'propose_slot', slotText: ymd }, { phrased: 'יש כמה שעות' });
    const offered = await c.question();
    expect(offered).toMatchObject({ kind: 'choose_slot' });

    const said = await c.says('וואו יקר', { intent: 'haggle', question: 'יקר' }, { phrased: 'זה לפי הגודל והזמן. מעניין אותך לקבוע מועד לפגישה?' });
    // Nothing is added by code: no day and no hour.
    expect(said.reply).toBe('זה לפי הגודל והזמן. מעניין אותך לקבוע מועד לפגישה?');
    const prompt = t.models.phraserPrompts.at(-1)!;
    expect(prompt).toContain('לשאול רק אם הוא מעוניין לקבוע מועד לפגישה');
    expect(prompt).toContain('800');
    // The guide names `<include>`; the turn itself carries none.
    expect(JSON.stringify((JSON.parse(prompt) as { role: string; content: unknown }[]).filter((m) => m.role !== 'system'))).not.toContain('<include>');
    expect(await c.question()).toMatchObject({ kind: 'want_slot', slotText: ymd });

    // "לא" leaves the request open; a yes offers the day talked about before.
    await c.says('לא', null, { phrased: 'סבבה, אני פה' });
    expect(await c.request()).toMatchObject({ id, state: 'choosing_slot' });
    await c.says('כן', null, { phrased: 'יש כמה שעות' });
    expect((await c.question())!.options).toEqual(offered!.options);
  });
});
