import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { EngineTurnRunner } from '../src/flows/booking-engine/inbound/runner.service.js';
import { NOT_UNDERSTOOD } from '../src/flows/booking-engine/interpret/interpretation.rules.js';
import {
  customer,
  dm,
  engineStudio,
  type Reading,
} from './helpers/acceptance.js';
import { inDays, modelSlot, ymd } from './helpers/dates.js';
import { makeMessage } from './helpers/factories.js';
import {
  bearer,
  createTestApp,
  resetDatabase,
  type SessionBody,
  type TestApp,
} from './helpers/test-app.js';

/**
 * BC-084: what staff and the customer settled while staff answered reaches the machines when the bot answers again.
 * The two conversations of 2026-12-19: "Tuesday, what hour?" / "two-ish" asked again as "which day?", and "so Tuesday at
 * 14:00?" / "sounds great" asked again as "just checking".
 */
describe('Bot after staff wrote (BC-084, e2e)', () => {
  let t: TestApp;
  let owner: SessionBody;

  beforeAll(async () => {
    t = await createTestApp();
  });
  beforeEach(async () => {
    await resetDatabase(t);
    t.models.reset();
    owner = await engineStudio(t);
  });
  afterAll(() => t.close());

  const day = inDays(10);
  const at14 = new Date(
    day.getFullYear(),
    day.getMonth(),
    day.getDate(),
    14,
    0,
  );

  /** Staff write to the customer from the app. */
  const staffWrites = (conversationId: string, body: string) =>
    makeMessage(t, conversationId, {
      direction: 'outbound',
      senderType: 'staff',
      senderStaffId: owner.staff.id,
      body,
    });
  /** The customer writes while staff hold the conversation: no turn runs. */
  const customerWrites = (conversationId: string, body: string) =>
    makeMessage(t, conversationId, { body });
  /** The bot answers the waiting messages, with the interpreter's and the catch-up's answers scripted. */
  const botAnswers = async (
    conversationId: string,
    reads: Reading,
    caught: object,
    opts: { pickUp?: boolean; phrased?: string } = {},
  ) => {
    t.models.interpretations.push({
      ...NOT_UNDERSTOOD,
      confidence: 'high',
      ...reads,
    });
    t.models.catchUps.push(caught);
    if (opts.phrased) t.models.phrasings.push(opts.phrased);
    const outcome = await t.app
      .get(EngineTurnRunner)
      .run(conversationId, new Date(), { pickUp: opts.pickUp ?? false });
    const turn = await t.prisma.botTurn.findFirst({
      where: { conversationId },
      orderBy: { createdAt: 'desc' },
    });
    return { outcome, turn };
  };

  it('keeps the day staff named and the hour the customer answered, with the details said meanwhile', async () => {
    const c = await customer(t, 'רואי');
    // The artist is named up front, so the request goes to the estimate once the details are in (BC-083).
    await c.says('רוצה קעקוע אצל רואי', {
      intent: 'book',
      kind: 'session',
      artist: 'רואי',
    });
    expect((await c.request())!.state).toBe('collecting_details');
    await staffWrites(
      c.conversation.id,
      `היי רואי זמין ב־${dm(day)} באיזה שעה אח?`,
    );
    await customerWrites(
      c.conversation.id,
      'מצוין אני רוצה קעקוע של גוקו ברגל שלי, 10 ס"מ',
    );
    await customerWrites(c.conversation.id, 'שעה שתיים כזה');

    const { turn } = await botAnswers(
      c.conversation.id,
      // The interpreter keeps the customer's own words; the day is in the staff line.
      {
        intent: 'give_details',
        description: 'גוקו',
        size: 10,
        slotText: '14:00',
      },
      {
        description: { value: 'גוקו', quote: 'קעקוע של גוקו' },
        placement: { value: 'רגל', quote: 'ברגל שלי' },
        size: null,
        slot: {
          text: `${ymd(day)} 14:00`,
          quotes: [`זמין ב־${dm(day)}`, 'שעה שתיים כזה'],
          agreedQuote: null,
        },
      },
      { pickUp: true },
    );
    // The catch-up read the whole stretch since the bot's last turn, the staff line first.
    expect(t.models.catchUpPrompts.at(-1)).toContain('צוות (רואי): היי רואי זמין');
    expect(await c.request()).toMatchObject({
      state: 'awaiting_estimate',
      details: {
        description: 'גוקו',
        placement: 'רגל',
        size: 10,
        slotText: `${ymd(day)} 14:00`,
      },
    });
    expect(turn!.interpretation).toMatchObject({
      placement: 'רגל',
      slotText: `${ymd(day)} 14:00`,
    });
    const notice = await t.prisma.notification.findFirst({
      where: { title: 'הבוט קלט מהשיחה עם הצוות' },
    });
    expect(notice!.message).toContain('מיקום: רגל');

    // The estimate's message is worded knowing the conversation.
    const request = (await c.request())!;
    t.models.phrasings.push('מתי נוח לך?');
    await t
      .http()
      .post(`/v1/bot-cards/estimate/${request.id}`)
      .set(bearer(owner))
      .send({
        decision: {
          action: 'estimate',
          estimate: { priceMin: 1400, priceMax: 1700, durationMinutes: 240, deposit: 200 },
        },
      })
      .expect(204);
    expect(t.models.phraserPrompts.at(-1)).toContain('שעה שתיים כזה');
  });

  it('a yes to the time staff offered takes it, without "just checking"', async () => {
    const c = await customer(t);
    await c.says('רוצה ייעוץ', { intent: 'book', kind: 'consultation' });
    expect((await c.request())!.state).toBe('choosing_slot');
    await staffWrites(c.conversation.id, `יאללה אז ${dm(day)} ב14:00?`);
    await customerWrites(c.conversation.id, 'נשמע מעולה');

    const { turn } = await botAnswers(
      c.conversation.id,
      { intent: 'confirm', slotText: modelSlot(`${dm(day)} ב־14:00`) },
      {
        description: null,
        placement: null,
        size: null,
        slot: {
          text: modelSlot(`${dm(day)} ב־14:00`),
          quotes: [`אז ${dm(day)} ב14:00`],
          agreedQuote: 'נשמע מעולה',
        },
      },
    );
    expect(turn!.decision).toMatchObject({ do: 'check_slot', agreed: true });
    expect((await c.request())!.state).toBe('approved');
    expect(
      await t.prisma.appointment.findFirst({
        where: { customerId: c.customer.id },
      }),
    ).toMatchObject({ startTime: at14, status: 'pending' });
    expect((await c.question())?.kind).not.toBe('confirm_slot');
    expect(turn!.replyText ?? '').not.toContain('רק מוודא');
  });

  it('a yes the catch-up cannot quote from the customer is checked and confirmed as usual', async () => {
    const c = await customer(t);
    await c.says('רוצה ייעוץ', { intent: 'book', kind: 'consultation' });
    await staffWrites(c.conversation.id, `יאללה אז ${dm(day)} ב14:00?`);
    await customerWrites(c.conversation.id, 'נשמע מעולה');

    await botAnswers(
      c.conversation.id,
      { intent: 'confirm', slotText: modelSlot(`${dm(day)} ב־14:00`) },
      // "בטח" is not in the customer's line: no agreement, the bot asks to confirm.
      {
        description: null,
        placement: null,
        size: null,
        slot: {
          text: modelSlot(`${dm(day)} ב־14:00`),
          quotes: [`אז ${dm(day)} ב14:00`],
          agreedQuote: 'בטח',
        },
      },
    );
    expect(await c.request()).toMatchObject({
      state: 'confirming_slot',
      proposedStart: at14,
    });
    expect((await c.question())?.kind).toBe('confirm_slot');
  });

  it('without staff in between, no catch-up runs', async () => {
    const c = await customer(t);
    await c.says('רוצה ייעוץ', { intent: 'book', kind: 'consultation' });
    await c.says(`${dm(day)} ב־14:00`, {
      intent: 'propose_slot',
      slotText: modelSlot(`${dm(day)} ב־14:00`),
    });
    expect(t.models.catchUpPrompts).toHaveLength(0);
    expect((await c.request())!.state).toBe('confirming_slot');
  });

  describe('given back after staff wrote last (BC-180)', () => {
    const sent = () => t.whatsapp.sentText.map((m) => m.body);
    /** The app's "החזרה ומענה עכשיו", with the catch-up's answer scripted. */
    const giveBack = async (conversationId: string, caught: object, phrased?: string) => {
      t.models.catchUps.push(caught);
      if (phrased) t.models.phrasings.push(phrased);
      await t.prisma.conversation.update({ where: { id: conversationId }, data: { control: 'staff', whatsappWindowExpiresAt: new Date(Date.now() + 3_600_000) } });
      const before = sent().length;
      await t.http().post(`/v1/conversations/${conversationId}/resume-bot`).set(bearer(owner)).send({}).expect(200);
      return sent().slice(before);
    };
    const notices = (title: string) => t.prisma.notification.count({ where: { title } });

    it('the conversation of 2026-12-25: staff say they will book a consultation, and the bot asks for the day', async () => {
      const c = await customer(t);
      await c.says('אני רוצה משהו בינוני', { intent: 'question', question: 'מידע' }, { phrased: 'רוצה שנקבע ייעוץ לפני?' });
      expect(await c.request()).toBeNull();
      await staffWrites(c.conversation.id, 'תכתוב לי פה קצת יותר על הקעקוע נקבע לך פגישת יעוץ');
      await customerWrites(c.conversation.id, 'אני רוצה קעקוע בנוני של כדור כדורגל על היד קדמית');
      await makeMessage(t, c.conversation.id, { type: 'image', body: 'משהו כזה', mediaKey: 'media/ball.jpg' });
      await staffWrites(c.conversation.id, 'הבנתי אין בעיה אז אני אקבע לך אצלי ייעוץ פשוט');

      const quote = 'אני אקבע לך אצלי ייעוץ';
      const out = await giveBack(
        c.conversation.id,
        { kind: { value: 'consultation', quote }, artist: { value: 'רואי', quote }, description: { value: 'כדור כדורגל', quote: 'כדור כדורגל' }, placement: { value: 'יד קדמית', quote: 'היד קדמית' }, size: { value: 'בינוני', quote: 'קעקוע בנוני' } },
        'באיזה יום נוח לך לייעוץ? רואי עובד כל השבוע',
      );
      expect(out).toEqual(['באיזה יום נוח לך לייעוץ? רואי עובד כל השבוע']);
      expect(await c.request()).toMatchObject({ state: 'choosing_slot', kind: 'consultation', staffId: owner.staff.id, details: { description: 'כדור כדורגל', placement: 'יד קדמית', size: 'בינוני', references: ['media/ball.jpg'] } });
      // The catch-up knows who "אצלי" is, and the reply has the artist's days.
      expect(t.models.catchUpPrompts.at(-1)).toContain('צוות (רואי): הבנתי');
      expect(t.models.phraserPrompts.at(-1)).toContain('הימים והשעות של רואי');
      expect(await notices('הבוט קלט מהשיחה עם הצוות')).toBe(1);

      // The stretch is read once: the next message is a turn of its own.
      const reads = t.models.catchUpPrompts.length;
      await c.says(`${dm(day)} ב־14:00`, { intent: 'propose_slot', slotText: modelSlot(`${dm(day)} ב־14:00`) });
      expect(t.models.catchUpPrompts).toHaveLength(reads);
      expect(await c.request()).toMatchObject({ state: 'confirming_slot', proposedStart: at14 });
    });

    it('a time staff offered and the customer took is booked with no second question', async () => {
      const c = await customer(t);
      await staffWrites(c.conversation.id, `בוא נקבע ייעוץ אצלי, ${dm(day)} ב14:00?`);
      await customerWrites(c.conversation.id, 'נשמע מעולה');
      await staffWrites(c.conversation.id, 'סגור');
      const line = `נקבע ייעוץ אצלי, ${dm(day)} ב14:00`;
      await giveBack(c.conversation.id, {
        kind: { value: 'consultation', quote: line },
        artist: { value: 'רואי', quote: line },
        slot: { text: modelSlot(`${dm(day)} ב־14:00`), quotes: [line], agreedQuote: 'נשמע מעולה' },
      });
      expect((await c.request())!.state).toBe('approved');
      expect(await t.prisma.appointment.findFirst({ where: { customerId: c.customer.id } })).toMatchObject({ startTime: at14, kind: 'consultation' });
    });

    it('with a request open and no stored question, the bot asks for what the booking waits for', async () => {
      const c = await customer(t);
      await c.says('רוצה ייעוץ', { intent: 'book', kind: 'consultation' });
      expect(await c.question()).toBeNull();
      await staffWrites(c.conversation.id, 'היי, כאן רואי');
      expect(await giveBack(c.conversation.id, {}, 'איזה יום נוח לך?')).toEqual(['איזה יום נוח לך?']);
      expect(t.models.phraserPrompts.at(-1)).toContain('חסר: איזה יום ושעה מתאימים');
    });

    it('with nothing to go on from, the customer gets nothing and staff are told', async () => {
      const c = await customer(t);
      await c.says('היי', { intent: 'greeting' }, { phrased: 'היי!' });
      await staffWrites(c.conversation.id, 'כאן רואי, איך אפשר לעזור?');
      expect(await giveBack(c.conversation.id, {})).toEqual([]);
      expect(await c.request()).toBeNull();
      expect(await notices('הבוט לא כתב ללקוח')).toBe(1);
    });
  });
});
