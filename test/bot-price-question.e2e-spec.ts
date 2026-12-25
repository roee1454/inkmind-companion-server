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
});
