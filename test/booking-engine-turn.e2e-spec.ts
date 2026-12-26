import { dayMonth } from '../src/flows/booking-engine/reply/text.rules.js';
import { SettingsService } from '../src/domain/settings/settings.service.js';
import { NOT_UNDERSTOOD } from '../src/flows/booking-engine/interpret/interpretation.rules.js';
import { GUARD_FALLBACK } from '../src/flows/booking-engine/reply/guard.rules.js';
import { ResponderService } from '../src/flows/booking-engine/reply/responder.service.js';
import { TurnService } from '../src/flows/booking-engine/turn/turn.service.js';
import { inDays, openAllWeek, modelSlot, ymd } from './helpers/dates.js';
import { makeAppointment, makeConversation, makeCustomer } from './helpers/factories.js';
import { bootstrapOwner, createTestApp, resetDatabase, type SessionBody, type TestApp } from './helpers/test-app.js';

/** Customer turns through the new engine, with a scripted interpreter: reading, decision, machines, the next question and the log. */
describe('Booking engine turns (e2e)', () => {
  let t: TestApp;
  let turns: TurnService;
  let owner: SessionBody;

  beforeAll(async () => {
    t = await createTestApp();
    turns = t.app.get(TurnService);
  });
  beforeEach(async () => {
    await resetDatabase(t);
    t.models.reset();
    owner = await bootstrapOwner(t);
    await t.app.get(SettingsService).update({ studioName: 'Inkmind' });
    await t.prisma.staff.update({ where: { id: owner.staff.id }, data: { workHours: openAllWeek() } });
  });
  afterAll(() => t.close());

  const read = (r: object) => t.models.interpretations.push({ ...NOT_UNDERSTOOD, confidence: 'high', ...r });
  const conversation = async () => {
    const c = await makeCustomer(t);
    return { customer: c, conversation: await makeConversation(t, c.id) };
  };
  const say = (conversationId: string, text: string) => turns.handle({ conversationId, messageId: null, text });
  /** "d.m בשעה 10:00", ten days ahead: a slot the rules accept. */
  const tenDaysAt10 = () => {
    const d = inDays(10);
    return { words: `${d.getDate()}.${d.getMonth() + 1} בשעה 10:00`, start: new Date(d.getFullYear(), d.getMonth(), d.getDate(), 10, 0) };
  };

  it('BC-103: keeps the style the customer names on the request, for the analytics', async () => {
    const { conversation: conv } = await conversation();
    read({ intent: 'book', kind: 'session', description: 'ורד', style: 'fine_line' });
    await say(conv.id, 'רוצה לעשות ורד בקו דק');
    let request = await t.prisma.bookingRequest.findFirstOrThrow({ where: { conversationId: conv.id } });
    expect(request.details).toMatchObject({ description: 'ורד', style: 'fine_line' });
    // A later message that names no style does not erase it.
    read({ intent: 'give_details', placement: 'קרסול' });
    await say(conv.id, 'על הקרסול');
    request = await t.prisma.bookingRequest.findUniqueOrThrow({ where: { id: request.id } });
    expect(request.details).toMatchObject({ placement: 'קרסול', style: 'fine_line' });
  });

  it('books a consultation: kind, slot, a bare yes, then staff approval with a soft hold', async () => {
    const { conversation: conv } = await conversation();
    read({ intent: 'book', kind: 'consultation' });
    const first = await say(conv.id, 'היי, אפשר לקבוע ייעוץ?');
    expect(first.decision).toMatchObject({ do: 'start_request', data: { kind: 'consultation' } });
    let request = await t.prisma.bookingRequest.findFirstOrThrow({ where: { conversationId: conv.id } });
    // R12: one artist is still shown and asked about; a bare yes takes him.
    expect(request).toMatchObject({ state: 'choosing_artist', kind: 'consultation' });
    await say(conv.id, 'כן');
    request = await t.prisma.bookingRequest.findUniqueOrThrow({ where: { id: request.id } });
    expect(request).toMatchObject({ state: 'choosing_slot', staffId: owner.staff.id });

    const slot = tenDaysAt10();
    read({ intent: 'propose_slot', slotText: modelSlot(slot.words) });
    const second = await say(conv.id, slot.words);
    expect(second.slot?.check).toBe('ok');
    expect(second.question).toMatchObject({ kind: 'confirm_slot' });
    request = await t.prisma.bookingRequest.findUniqueOrThrow({ where: { id: request.id } });
    expect(request.state).toBe('confirming_slot');
    expect(request.proposedStart?.getTime()).toBe(slot.start.getTime());

    const third = await say(conv.id, 'כן');
    expect(third.decision).toMatchObject({ do: 'request_event', event: 'slot_confirmed' });
    request = await t.prisma.bookingRequest.findUniqueOrThrow({ where: { id: request.id } });
    expect(request).toMatchObject({ state: 'awaiting_staff', softHold: true });

    const log = await t.prisma.botTurn.findMany({ where: { conversationId: conv.id }, orderBy: { createdAt: 'asc' } });
    expect(log).toHaveLength(4);
    // The bare yes was read against the open question, without the model.
    expect(log[3]!.interpretation).toBeNull();
    expect(log[3]!.question).toMatchObject({ kind: 'confirm_slot' });
  });

  it('a taken slot offers the nearest free ones as a numbered list, and "2" picks one', async () => {
    const { conversation: conv } = await conversation();
    const other = await makeCustomer(t);
    const slot = tenDaysAt10();
    await makeAppointment(t, other.id, { staffId: owner.staff.id, startTime: slot.start, durationMinutes: 120, status: 'confirmed' });
    read({ intent: 'book', kind: 'consultation' });
    await say(conv.id, 'ייעוץ בבקשה');
    await say(conv.id, 'כן');
    read({ intent: 'propose_slot', slotText: modelSlot(slot.words) });
    const taken = await say(conv.id, slot.words);
    expect(taken.slot?.check).toBe('taken');
    expect(taken.question?.kind).toBe('choose_slot');
    expect(taken.question!.options.length).toBeGreaterThan(1);
    const second = taken.question!.options[1]!.value;

    const pick = await say(conv.id, '2');
    expect(pick.decision).toMatchObject({ do: 'check_slot', start: second });
    const request = await t.prisma.bookingRequest.findFirstOrThrow({ where: { conversationId: conv.id } });
    expect(request.state).toBe('confirming_slot');
    expect(request.proposedStart?.toISOString()).toBe(second);
  });

  it('asks again twice when unsure, then hands the conversation to staff (X9)', async () => {
    const { conversation: conv } = await conversation();
    read({ intent: 'other', confidence: 'low' });
    expect((await say(conv.id, 'אממ')).decision).toEqual({ do: 'reply', reply: 'ask_again' });
    read({ intent: 'other', confidence: 'low' });
    expect((await say(conv.id, 'נו')).decision).toEqual({ do: 'reply', reply: 'ask_again' });
    read({ intent: 'other', confidence: 'low' });
    expect((await say(conv.id, 'טוב נו')).decision).toEqual({ do: 'handoff', reason: 'unclear' });
    expect((await t.prisma.conversation.findUniqueOrThrow({ where: { id: conv.id } })).control).toBe('staff');
    expect(await t.prisma.notification.findFirstOrThrow()).toMatchObject({ title: 'שיחה צריכה צוות', link: `/conversations/${conv.id}` });
  });

  it('asks before cancelling an appointment, and cancels on yes', async () => {
    const { customer, conversation: conv } = await conversation();
    const appt = await makeAppointment(t, customer.id, { staffId: owner.staff.id, startTime: inDays(12), status: 'confirmed' });
    read({ intent: 'cancel' });
    const ask = await say(conv.id, 'אני צריך לבטל');
    expect(ask.question).toMatchObject({ kind: 'confirm_cancel', target: { id: appt.id } });
    await say(conv.id, 'כן');
    expect((await t.prisma.appointment.findUniqueOrThrow({ where: { id: appt.id } })).status).toBe('cancelled');
  });

  describe('replies', () => {
    const reply = (turn: Awaited<ReturnType<TurnService['handle']>>) => t.app.get(ResponderService).compose(turn, null);

    it('asks for the slot with the artist hours, and confirms it with the studio text as written', async () => {
      const { conversation: conv } = await conversation();
      read({ intent: 'book', kind: 'consultation' });
      await say(conv.id, 'ייעוץ');
      t.models.phrasings.push('מעולה! רואי עובד בכל יום 09:00-20:00. מתי נוח לך?');
      const first = await reply(await say(conv.id, 'כן'));
      expect(first).toEqual({ text: 'מעולה! רואי עובד בכל יום 09:00-20:00. מתי נוח לך?', messages: ['מעולה! רואי עובד בכל יום 09:00-20:00. מתי נוח לך?'], needsStaff: false, phrased: true });

      const slot = tenDaysAt10();
      read({ intent: 'propose_slot', slotText: modelSlot(slot.words) });
      const second = await reply(await say(conv.id, slot.words));
      expect(second.text).toContain(`${dayMonth(slot.start)} בשעה 10:00`);
      expect(second.text).not.toContain('{');
    });

    it('blocks a phrased reply with a date that is not in its facts, and sends the fallback (X7)', async () => {
      const { conversation: conv } = await conversation();
      read({ intent: 'book', kind: 'consultation' });
      // Blocked twice: the second try is told what it may not say, then the fallback goes out (BC-054).
      t.models.phrasings.push('יש לנו מקום ב־12.1, מתאים?', 'אז 12.1 מתאים?');
      expect(await reply(await say(conv.id, 'ייעוץ'))).toEqual({ text: GUARD_FALLBACK, messages: [GUARD_FALLBACK], needsStaff: true });
    });

    it('a blocked text gets one more try, and the second, clean one goes out', async () => {
      const { conversation: conv } = await conversation();
      read({ intent: 'book', kind: 'consultation' });
      t.models.phrasings.push('יש מקום ב־12.1, מתאים?', 'סבבה, מתי נוח לך?');
      expect((await reply(await say(conv.id, 'ייעוץ'))).text).toContain('סבבה, מתי נוח לך?');
    });

    it('G6: "looks good, free on Tuesday?" before the estimate keeps the day and never hands the conversation to staff', async () => {
      const { conversation: conv } = await conversation();
      read({ intent: 'book', kind: 'session' });
      await say(conv.id, 'אשמח לעשות קעקוע');
      const tuesday = inDays(1);
      while (tuesday.getDay() !== 2) tuesday.setDate(tuesday.getDate() + 1);
      read({ intent: 'confirm', slotText: ymd(tuesday), question: 'האם רואי פנוי בשלישי הקרוב' });
      t.models.phrasings.push(JSON.stringify({ message: 'מעולה. את שלישי אבדוק כשנגיע לקביעה. מה הרעיון?', parked: [{ question: 'האם רואי פנוי בשלישי', topic: 'other' }] }));
      const turn = await say(conv.id, 'נראה טוב\nזמינים בשלישי הקרוב?');
      const out = await reply(turn);
      expect(out).toMatchObject({ needsStaff: false });
      expect(out.staffQuestion).toBeUndefined();
      // BC-085: the calendar answers it at once; a day with no hour asks the hour.
      expect(turn.probe).toMatchObject({ kind: 'day_open' });
      expect(t.models.phraserPrompts.at(-1)).toContain('לשאול באיזו שעה נוח לו');
      const request = await t.prisma.bookingRequest.findFirstOrThrow({ where: { conversationId: conv.id } });
      expect(request).toMatchObject({ state: 'collecting_details', details: { slotText: ymd(tuesday) } });
    });

    it('answers from the FAQ as written (X6)', async () => {
      const { conversation: conv } = await conversation();
      await t.prisma.faq.create({ data: { question: 'אפשר לשלם באשראי?', answer: 'כן, אפשר לשלם באשראי בסטודיו.' } });
      read({ intent: 'faq', question: 'תשלום באשראי', faq: 1 });
      expect(await reply(await say(conv.id, 'אפשר באשראי?'))).toEqual({ text: 'כן, אפשר לשלם באשראי בסטודיו.', messages: ['כן, אפשר לשלם באשראי בסטודיו.'], needsStaff: false });
    });
  });
});
