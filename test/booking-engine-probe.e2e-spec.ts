import { SettingsService } from '../src/domain/settings/settings.service.js';
import { NOT_UNDERSTOOD } from '../src/flows/booking-engine/interpret/interpretation.rules.js';
import { ResponderService } from '../src/flows/booking-engine/reply/responder.service.js';
import { SlotService } from '../src/flows/booking-engine/slots/slot.service.js';
import { TurnService } from '../src/flows/booking-engine/turn/turn.service.js';
import { inDays, openAllWeek } from './helpers/dates.js';
import { makeAppointment, makeConversation, makeCustomer } from './helpers/factories.js';
import { bootstrapOwner, createTestApp, resetDatabase, type SessionBody, type TestApp } from './helpers/test-app.js';

/** BC-085: a calendar question before the slot stage is answered from the calendar, and a free time is kept quietly. */
describe('Booking engine calendar probe (e2e)', () => {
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
  const say = (conversationId: string, text: string) => turns.handle({ conversationId, messageId: null, text });
  const reply = (turn: Awaited<ReturnType<TurnService['handle']>>) => t.app.get(ResponderService).compose(turn, null);
  const day = inDays(10);
  const dayWords = `${day.getDate()}.${day.getMonth() + 1}`;
  const at = (h: number) => new Date(day.getFullYear(), day.getMonth(), day.getDate(), h, 0);

  /** A tattoo request with the only artist chosen, collecting the details. */
  const collecting = async () => {
    const customer = await makeCustomer(t);
    const conv = await makeConversation(t, customer.id);
    read({ intent: 'book', kind: 'session' });
    await say(conv.id, 'אשמח לעשות קעקוע');
    // A bare yes to the only artist is read without the model.
    await say(conv.id, 'כן');
    const request = await t.prisma.bookingRequest.findFirstOrThrow({ where: { conversationId: conv.id } });
    expect(request.state).toBe('collecting_details');
    return { customer, conv, request };
  };

  it('a day without an hour: there is room, which hour; the hour then is free and kept quietly, never "reserved"', async () => {
    const { conv, request } = await collecting();
    read({ intent: 'ask_availability', slotText: dayWords, availability: 'is_free' });
    const first = await say(conv.id, `פנויים ב-${dayWords}?`);
    expect(first.probe).toMatchObject({ kind: 'day_open', date: expect.any(String) });
    t.models.phrasings.push(JSON.stringify({ message: 'יש מקום ביום הזה. באיזו שעה נוח לך?', needsStaff: false, staffQuestion: null }));
    const asked = await reply(first);
    expect(asked).toMatchObject({ needsStaff: false, text: 'יש מקום ביום הזה. באיזו שעה נוח לך?' });

    read({ intent: 'propose_slot', slotText: 'ב-14' });
    const second = await say(conv.id, 'ב-14');
    expect(second.probe).toMatchObject({ kind: 'free', start: at(14), staffId: owner.staff.id });
    const kept = await t.prisma.bookingRequest.findUniqueOrThrow({ where: { id: request.id } });
    expect(kept).toMatchObject({ state: 'collecting_details', quietHoldStart: at(14), quietHoldStaffId: owner.staff.id, details: { slotText: `${dayWords} ב-14:00` } });
    t.models.phrasings.push(JSON.stringify({ message: 'בשעה 14:00 פנוי. מה הרעיון לקעקוע?', needsStaff: false, staffQuestion: null }));
    const out = await reply(second);
    expect(out.staffQuestion).toBeUndefined();
    expect(t.models.phraserPrompts.at(-1)).toContain('לעולם לא להגיד ששמרת');
  });

  it('a time kept quietly for one customer is not offered to another until the request moves on', async () => {
    const { conv, request } = await collecting();
    read({ intent: 'ask_availability', slotText: `${dayWords} ב-14:00`, availability: 'is_free' });
    expect((await say(conv.id, `יש מקום ב-${dayWords} ב-14?`)).probe).toMatchObject({ kind: 'free' });
    const other = await makeCustomer(t);
    const slots = t.app.get(SlotService);
    expect(await slots.check({ staffId: owner.staff.id, start: at(14), durationMinutes: 120, customerId: other.id })).toMatchObject({ check: 'taken' });
    // Its own request still finds it free, at the slot stage.
    expect(await slots.check({ staffId: owner.staff.id, start: at(14), durationMinutes: 120, requestId: request.id, customerId: request.customerId })).toMatchObject({ check: 'ok' });
    // The customer drops the request: the time is free again.
    read({ intent: 'withdraw' });
    await say(conv.id, 'לא אז עזוב, תודה');
    expect(await slots.check({ staffId: owner.staff.id, start: at(14), durationMinutes: 120, customerId: other.id })).toMatchObject({ check: 'ok' });
    expect(await t.prisma.bookingRequest.findUniqueOrThrow({ where: { id: request.id } })).toMatchObject({ quietHoldStart: null, quietHoldUntil: null });
  });

  it('a taken time is said as taken with the nearest free ones, and lets go of what was kept', async () => {
    const { conv, request } = await collecting();
    read({ intent: 'ask_availability', slotText: `${dayWords} ב-11:00`, availability: 'is_free' });
    await say(conv.id, `${dayWords} ב-11?`);
    const someone = await makeCustomer(t);
    await makeAppointment(t, someone.id, { staffId: owner.staff.id, startTime: at(16), status: 'confirmed', durationMinutes: 120 });
    read({ intent: 'ask_availability', slotText: `${dayWords} ב-16:00`, availability: 'is_free' });
    const turn = await say(conv.id, `ואם ${dayWords} ב-16?`);
    expect(turn.probe).toMatchObject({ kind: 'taken', start: at(16), check: { check: 'taken', alternatives: expect.any(Array) } });
    expect(await t.prisma.bookingRequest.findUniqueOrThrow({ where: { id: request.id } })).toMatchObject({ quietHoldStart: null, details: { slotText: `${dayWords} ב-16:00` } });
  });

  it('"which hours is he free" lists the free stretches of the day', async () => {
    const { conv } = await collecting();
    const someone = await makeCustomer(t);
    await makeAppointment(t, someone.id, { staffId: owner.staff.id, startTime: at(12), status: 'confirmed', durationMinutes: 120 });
    read({ intent: 'ask_availability', slotText: dayWords, availability: 'free_hours' });
    const turn = await say(conv.id, `באילו שעות הוא פנוי ב-${dayWords}?`);
    expect(turn.probe).toMatchObject({ kind: 'hours' });
    const windows = turn.probe?.kind === 'hours' ? turn.probe.days[0]!.windows.map((w) => [w.from.getHours(), w.to.getHours()]) : [];
    expect(windows).toEqual([
      [9, 12],
      [14, 20],
    ]);
  });
});
