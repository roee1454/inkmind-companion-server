import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { SettingsService } from '../src/domain/settings/settings.service.js';
import { EngineTurnRunner } from '../src/flows/booking-engine/inbound/runner.service.js';
import { NOT_UNDERSTOOD } from '../src/flows/booking-engine/interpret/interpretation.rules.js';
import { CATCH_UP_PROMPT, INTERPRETER_PROMPT, PHRASER_PROMPT, TRANSLATOR_PROMPT } from '../src/flows/booking-engine/prompts/prompts.loader.js';
import { GUARD_FALLBACK } from '../src/flows/booking-engine/reply/guard.rules.js';
import { customer, engineStudio } from './helpers/acceptance.js';
import { makeMessage } from './helpers/factories.js';
import { addMember, bearer, createTestApp, resetDatabase, type SessionBody, type TestApp } from './helpers/test-app.js';

const CONTEXT = 'הסטודיו בקומה 2, בלי מעלית. חניה בחניון ברחוב הנגר 14. מקעקעים מגיל 18 בלבד.';
const BLOCK = `<studio_context>\n${CONTEXT}\n</studio_context>`;
const HOUR = { anthropic: { cacheControl: { type: 'ephemeral', ttl: '1h' } } };

interface SystemMessage {
  role: string;
  content: string;
  providerOptions?: unknown;
}

/** The system messages of a recorded model call, in the order they were sent. */
const systemOf = (prompt: string | undefined) => (JSON.parse(prompt ?? '[]') as SystemMessage[]).filter((m) => m.role === 'system');

/** BC-120: the studio writes its own context for the bot, and every model call of the bot gets it with its instructions. */
describe("The studio's own context for the bot (BC-120, e2e)", () => {
  let t: TestApp;
  let owner: SessionBody;

  beforeAll(async () => {
    t = await createTestApp();
  });
  beforeEach(async () => {
    await resetDatabase(t);
    t.models.reset();
    t.bookingTimers.reset();
    owner = await engineStudio(t);
  });
  afterAll(() => t.close());

  const save = (botContext: string, as: SessionBody = owner) => t.http().patch('/v1/settings/customer-bot').set(bearer(as)).send({ botContext });
  const parkingAsked = { intent: 'question', question: 'יש חניה ליד הסטודיו?' } as const;

  describe('the setting', () => {
    it('starts empty, is stored trimmed and is cleared by an empty text', async () => {
      const { body } = await t.http().get('/v1/settings/customer-bot').set(bearer(owner)).expect(200);
      expect(body.botContext).toBe('');
      expect((await save(`\n  ${CONTEXT}  \n`).expect(200)).body.botContext).toBe(CONTEXT);
      // Another setting saved alone leaves it as it is.
      expect((await t.http().patch('/v1/settings/customer-bot').set(bearer(owner)).send({ holdHours: 24 }).expect(200)).body.botContext).toBe(CONTEXT);
      expect((await save('   ').expect(200)).body.botContext).toBe('');
    });

    it('holds about a page: 4,000 characters are kept, one more is refused', async () => {
      expect((await save('א'.repeat(4000)).expect(200)).body.botContext).toHaveLength(4000);
      await save('א'.repeat(4001)).expect(400);
    });

    it('is read by every member and changed by an owner or an admin only', async () => {
      const member = await addMember(t, owner, { name: 'מאיה', email: 'maya@studio.test' });
      await save(CONTEXT).expect(200);
      expect((await t.http().get('/v1/settings/customer-bot').set(bearer(member)).expect(200)).body.botContext).toBe(CONTEXT);
      await save('הנחה של 50% לכולם', member).expect(403);
    });
  });

  describe('every model call of the bot', () => {
    it('gets it after its instructions and before today, with a cache mark of its own', async () => {
      await save(CONTEXT).expect(200);
      const c = await customer(t);
      await c.says('יש חניה ליד הסטודיו?', parkingAsked, { phrased: 'יש חניון ברחוב הנגר 14, ממש ליד' });

      for (const [prompt, instructions] of [
        [t.models.interpreterPrompts.at(-1), INTERPRETER_PROMPT],
        [t.models.phraserPrompts.at(-1), PHRASER_PROMPT],
      ] as const) {
        const system = systemOf(prompt);
        expect(system.map((m) => m.content.split('\n')[0])).toEqual([instructions.split('\n')[0], '<studio_context>', '<studio>']);
        expect(system[0]).toMatchObject({ content: instructions, providerOptions: HOUR });
        expect(system[1]).toMatchObject({ content: BLOCK, providerOptions: HOUR });
        expect(system[2]!.content).toContain('היום: יום');
        // Today changes daily and the language by customer: never part of a cache entry.
        expect(system[2]).not.toHaveProperty('providerOptions');
      }
    });

    it('is the same bytes turn after turn and customer after customer, so the cache is read', async () => {
      await save(CONTEXT).expect(200);
      const [first, second] = [await customer(t, 'דנה'), await customer(t, 'יואב')];
      await first.says('יש חניה?', parkingAsked, { phrased: 'יש חניון ליד' });
      await second.says('מאיזה גיל מקעקעים?', { intent: 'question', question: 'מאיזה גיל מקעקעים?' }, { phrased: 'מגיל 18' });
      const cached = (prompts: string[]) => prompts.map((p) => JSON.stringify(systemOf(p).slice(0, 2)));
      expect(new Set(cached(t.models.phraserPrompts)).size).toBe(1);
      expect(new Set(cached(t.models.interpreterPrompts)).size).toBe(1);
    });

    it('gets no block when the studio wrote nothing: the call is as it was before', async () => {
      const c = await customer(t);
      await c.says('יש חניה ליד הסטודיו?', parkingAsked, { phrased: 'את זה אני בודק עם הסטודיו' });
      for (const prompt of [t.models.interpreterPrompts.at(-1), t.models.phraserPrompts.at(-1)]) {
        const system = systemOf(prompt);
        expect(system).toHaveLength(2);
        expect(prompt).not.toContain('<studio_context>\\n');
      }
    });

    it('reaches the translator of an English conversation', async () => {
      await save(CONTEXT).expect(200);
      const c = await customer(t);
      await c.says('Hi, is there parking near the studio?', { intent: 'question', question: 'is there parking near the studio?' }, { phrased: 'יש חניון ברחוב הנגר 14', translated: 'There is a car park at 14 HaNagar St.' });
      const system = systemOf(t.models.translatorInputs.at(-1));
      expect(system[0]).toMatchObject({ content: TRANSLATOR_PROMPT, providerOptions: HOUR });
      expect(system[1]).toMatchObject({ content: BLOCK, providerOptions: HOUR });
      expect(system[2]!.content).toContain('אנגלית');
    });

    it('reaches the catch-up reader when staff wrote since the bot last answered', async () => {
      await save(CONTEXT).expect(200);
      const c = await customer(t);
      await c.says('רוצה קעקוע אצל רואי', { intent: 'book', kind: 'session', artist: 'רואי' });
      await makeMessage(t, c.conversation.id, { direction: 'outbound', senderType: 'staff', senderStaffId: owner.staff.id, body: 'היי, מה הרעיון לקעקוע?' });
      await makeMessage(t, c.conversation.id, { body: 'ורד קטן על היד' });
      t.models.interpretations.push({ ...NOT_UNDERSTOOD, confidence: 'high', intent: 'give_details', description: 'ורד קטן', placement: 'יד' });
      t.models.catchUps.push({ description: null, placement: null, size: null, slot: null });
      await t.app.get(EngineTurnRunner).run(c.conversation.id, new Date(), { pickUp: true });
      const system = systemOf(t.models.catchUpPrompts.at(-1));
      expect(system[0]).toMatchObject({ content: CATCH_UP_PROMPT, providerOptions: HOUR });
      expect(system[1]).toMatchObject({ content: BLOCK, providerOptions: HOUR });
    });
  });

  describe('what the bot may say', () => {
    const answer = 'יש חניון ברחוב הנגר 14, ממש ליד הסטודיו';

    it('a number the studio wrote in its context may be said to the customer', async () => {
      await save(CONTEXT).expect(200);
      const c = await customer(t);
      expect((await c.says('יש חניה ליד הסטודיו?', parkingAsked, { phrased: answer })).reply).toContain('הנגר 14');
    });

    it('the same number is still refused when the studio never wrote it', async () => {
      const c = await customer(t);
      // A refused text gets one more try; the model insists.
      t.models.phrasings.push(answer);
      expect((await c.says('יש חניה ליד הסטודיו?', parkingAsked, { phrased: answer })).reply).toBe(GUARD_FALLBACK);
    });

    it('a price is said only when the studio wrote one', async () => {
      const c = await customer(t);
      const asked = { intent: 'question', question: 'מה המינימום לקעקוע?' } as const;
      t.models.phrasings.push('המינימום בסטודיו הוא 350 ₪');
      expect((await c.says('מה המינימום?', asked, { phrased: 'המינימום בסטודיו הוא 350 ₪' })).reply).toBe(GUARD_FALLBACK);
      await t.app.get(SettingsService).update({ botContext: 'מחיר מינימום לקעקוע: 350 ₪.' });
      const other = await customer(t, 'יואב');
      expect((await other.says('מה המינימום?', asked, { phrased: 'המינימום בסטודיו הוא 350 ₪, והמחיר הסופי נקבע בסטודיו' })).reply).toContain('350 ₪');
    });
  });
});
