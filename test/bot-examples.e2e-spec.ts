import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { customer, engineStudio } from './helpers/acceptance.js';
import { createTestApp, resetDatabase, type TestApp } from './helpers/test-app.js';

/** BC-184: a reply reads the examples of its own situation, and a customer who is late is passed on for real. */
describe("The bot's examples (BC-184, e2e)", () => {
  let t: TestApp;

  beforeAll(async () => {
    t = await createTestApp();
  });
  beforeEach(async () => {
    await resetDatabase(t);
    t.models.reset();
    await engineStudio(t, { parkUnknownQuestions: true });
  });
  afterAll(() => t.close());

  it('gives the model the examples of the opening and no others', async () => {
    const c = await customer(t);
    await c.says('היי', { intent: 'greeting' }, { phrased: 'היי, מה בא לך לעשות?' });
    const prompt = t.models.phraserPrompts[0]!;
    expect(prompt).toContain('ישר תור לקעקוע או להתייעץ קודם לגבי הסקיצה?');
    expect(prompt).not.toContain('שרוול צריך לתכנן');
  });

  it('"I am late" reaches staff, and the customer hears it once', async () => {
    const c = await customer(t);
    t.models.phrasings.push(JSON.stringify({ message: 'סבבה, אומר למאיה', parked: [{ question: 'הלקוחה מאחרת ב־20 דקות', topic: 'other' }] }));
    const said = await c.says('איחרתי את האוטובוס, מגיעה ב־20 דקות איחור', { intent: 'other' });
    expect(said.reply).toBe('סבבה, אומר למאיה');
    expect(await t.prisma.parkedQuestion.findMany({ select: { question: true } })).toEqual([{ question: 'הלקוחה מאחרת ב־20 דקות' }]);
  });
});
