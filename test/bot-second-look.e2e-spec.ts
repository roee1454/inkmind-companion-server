import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { SettingsService } from '../src/domain/settings/settings.service.js';
import { customer, engineStudio } from './helpers/acceptance.js';
import { createTestApp, resetDatabase, type TestApp } from './helpers/test-app.js';

const reply = (message: string, ...parked: { question: string; topic: string }[]) => JSON.stringify({ message, parked });
const LOOK_AGAIN = 'לפני שמטריחים את הצוות';

/** BC-181: a question goes to staff only after the model looked again and still has no answer. */
describe('The bot looks again before it asks staff (BC-181, e2e)', () => {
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

  const control = async (id: string) => (await t.prisma.conversation.findUniqueOrThrow({ where: { id } })).control;
  /** A customer's question, and what the model writes: first, and when it looks again. */
  const asks = async (question: string, first: string, second?: string, reading: object = { intent: 'question' }) => {
    const c = await customer(t);
    t.models.phrasings.push(first);
    const said = await c.says(question, { question, ...reading }, second === undefined ? {} : { phrased: second });
    return { ...said, id: c.conversation.id };
  };

  it.each([true, false])('sends the answer it found, and staff hear nothing (parking %s)', async (parkUnknownQuestions) => {
    await t.app.get(SettingsService).update({ parkUnknownQuestions });
    const said = await asks('יש חניה?', reply('שואל בסטודיו ויכתבו לך פה', { question: 'חניה', topic: 'parking' }), reply('כן, יש חניה בשפע'));
    expect(said.reply).toBe('כן, יש חניה בשפע');
    expect(t.models.phraserPrompts.at(-1)).toContain(LOOK_AGAIN);
    expect(await t.prisma.parkedQuestion.count()).toBe(0);
    expect(await t.prisma.notification.count()).toBe(0);
    expect(await control(said.id)).toBe('bot');
  });

  it('passes the question on when it still has no answer, and looks again only once', async () => {
    const said = await asks('אפשר להביא כלב?', reply('שואל בסטודיו ויכתבו לך פה', { question: 'כלב', topic: 'studio_policy' }));
    expect(said.reply).toBe('שואל בסטודיו ויכתבו לך פה');
    expect(t.models.phraserPrompts).toHaveLength(2);
    expect(await t.prisma.parkedQuestion.count()).toBe(1);
  });

  it('keeps the first reply when the second states something it was not given', async () => {
    const said = await asks('כמה אנשים אפשר להביא?', reply('שואל בסטודיו ויכתבו לך פה', { question: 'מלווים', topic: 'studio_policy' }), reply('עד 7 אנשים'));
    expect(said.reply).toBe('שואל בסטודיו ויכתבו לך פה');
    expect(await t.prisma.parkedQuestion.count()).toBe(1);
  });

  it('a medical question goes to a person at once', async () => {
    const said = await asks('אני בהריון, זה בסדר?', reply('אבדוק עם הצוות', { question: 'הריון', topic: 'health' }));
    expect(t.models.phraserPrompts).toHaveLength(1);
    expect(await control(said.id)).toBe('staff');
  });

  it.each([true, false])('a price never goes to staff, however often the model promises to check (parking %s)', async (parkUnknownQuestions) => {
    await t.app.get(SettingsService).update({ parkUnknownQuestions });
    const said = await asks('כמה עולה קעקוע?', reply('בודק את זה מול הסטודיו, שיכתבו לך פה', { question: 'כמה עולה', topic: 'other' }), reply('שואל בסטודיו כמה יוצא'), { intent: 'ask_price', kind: 'session' });
    expect(said.reply).toBe('המחיר תלוי בקעקוע, והמקעקע נותן הערכה אחרי שהוא רואה מה, איפה ובאיזה גודל. מה הרעיון?');
    expect(await t.prisma.parkedQuestion.count()).toBe(0);
    expect(await control(said.id)).toBe('bot');
  });
});
