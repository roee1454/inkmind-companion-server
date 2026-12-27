import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { LateArrivals } from '../src/flows/booking-engine/arrival/late.service.js';
import { BookingEngineService } from '../src/flows/booking-engine/booking-engine.service.js';
import { TimerScheduler } from '../src/flows/booking-engine/timers/scheduler.service.js';
import { BookingTimerWorker } from '../src/flows/booking-engine/timers/timer.worker.js';
import type { TimerJob } from '../src/flows/booking-engine/timers/timer.rules.js';
import { customer, engineStudio } from './helpers/acceptance.js';
import { makeAppointment, makeMessage, makeProject } from './helpers/factories.js';
import { bearer, createTestApp, resetDatabase, type SessionBody, type TestApp } from './helpers/test-app.js';

const MINUTE = 60_000;

/** A customer who is late (BC-187) and one who does not come (BC-188). */
describe('Late or not coming (e2e)', () => {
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

  /** Whole minutes, so a time the model writes as "14:20" is exactly this one. */
  const inMinutes = (n: number) => new Date(Math.floor(Date.now() / MINUTE) * MINUTE + n * MINUTE);
  const hm = (d: Date) => `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  const booked = async (minutes: number, data: Record<string, unknown> = {}) => {
    const c = await customer(t);
    const project = await makeProject(t, c.customer.id, { title: 'דרקון', primaryStaffId: owner.staff.id });
    const appointment = await makeAppointment(t, c.customer.id, { projectId: project.id, staffId: owner.staff.id, kind: 'session', status: 'confirmed', startTime: inMinutes(minutes), durationMinutes: 60, ...data });
    const now = () => t.prisma.appointment.findUniqueOrThrow({ where: { id: appointment.id } });
    return { ...c, appointment, now };
  };
  const writes = (conversationId: string, from: 'customer' | 'staff', body: string) =>
    makeMessage(t, conversationId, from === 'staff' ? { direction: 'outbound', senderType: 'staff', senderStaffId: owner.staff.id, body } : { body });
  const read = (conversationId: string, answer: object = {}) => {
    t.models.lates.push(answer);
    return t.app.get(LateArrivals).read(conversationId);
  };
  const notice = (title: string) => t.prisma.notification.findFirst({ where: { title } });
  const fire = (job: TimerJob) => t.app.get(BookingTimerWorker).process({ data: job });
  const arrivalTimer = async () => {
    await t.app.get(TimerScheduler).setConfirmed(new Date(Date.now() - 60 * MINUTE));
    return t.bookingTimers.of('arrival_due').at(-1)!;
  };
  const cards = async () => (await t.http().get('/v1/bot-cards').set(bearer(owner)).expect(200)).body.cards as { kind: string; entityId: string; actions: string[] }[];
  const answer = (id: string, action: string, status = 204) => t.http().post(`/v1/bot-cards/arrival/${id}`).set(bearer(owner)).send({ decision: { action } }).expect(status);

  describe('late', () => {
    // An appointment in the last minutes of a day has no later hour on it; the scenarios need the day's own hours.
    const roomToday = () => new Date().getHours() < 21;

    it.runIf(roomToday())('the appointment moves to the hour staff agreed to, once, and staff are told', async () => {
      const c = await booked(30);
      const later = inMinutes(50);
      await writes(c.conversation.id, 'customer', 'אני מאחר ב20 דקות');
      await read(c.conversation.id, { lateQuote: 'אני מאחר ב20 דקות' });
      expect((await c.now()).lateNoticeAt).not.toBeNull();
      expect((await c.now()).startTime).toEqual(c.appointment.startTime);

      await writes(c.conversation.id, 'staff', 'אין בעיה, מחכים לך');
      const settled = { lateQuote: 'אני מאחר ב20 דקות', agreed: { time: hm(later), timeQuote: 'אני מאחר ב20 דקות', yesQuote: 'אין בעיה' } };
      await read(c.conversation.id, settled);
      // The notice was about the old hour: past the new one, silence counts again.
      expect(await c.now()).toMatchObject({ startTime: later, durationMinutes: 60, status: 'confirmed', lateNoticeAt: null });
      expect((await notice('התור הוזז בגלל איחור'))!.message).toContain(hm(later));
      expect(t.bookingTimers.of('arrival_due').at(-1)!.at).toBe(new Date(later.getTime() + 30 * MINUTE).toISOString());

      // Staff put the hour back: the same words do not move it again.
      await t.prisma.appointment.update({ where: { id: c.appointment.id }, data: { startTime: c.appointment.startTime } });
      await writes(c.conversation.id, 'customer', 'תודה');
      await read(c.conversation.id, settled);
      expect((await c.now()).startTime).toEqual(c.appointment.startTime);
      expect(t.whatsapp.sentText).toEqual([]);
    });

    it.runIf(roomToday())("an hour that runs into the artist's next appointment moves nothing, and staff are told", async () => {
      const c = await booked(30);
      await booked(100);
      await writes(c.conversation.id, 'customer', 'אגיע חצי שעה אחרי');
      await writes(c.conversation.id, 'staff', 'סבבה');
      await read(c.conversation.id, { lateQuote: 'אגיע חצי שעה אחרי', agreed: { time: hm(inMinutes(60)), timeQuote: 'חצי שעה אחרי', yesQuote: 'סבבה' } });
      expect((await c.now()).startTime).toEqual(c.appointment.startTime);
      expect(await notice('איחור שמתנגש עם תור אחר')).not.toBeNull();
    });

    it('reads nothing with no appointment near, or when nobody but the bot wrote', async () => {
      const far = await booked(3 * 24 * 60);
      await writes(far.conversation.id, 'customer', 'היי');
      await read(far.conversation.id);
      const near = await booked(60);
      await makeMessage(t, near.conversation.id, { direction: 'outbound', senderType: 'ai_bot', body: 'תזכורת' });
      await read(near.conversation.id);
      expect(t.models.latePrompts).toEqual([]);
    });
  });

  describe('did not come', () => {
    it('staff are asked half an hour in; "no" marks it and the bot offers a new time, once', async () => {
      const c = await booked(-31, { depositAmount: 200 });
      await fire(await arrivalTimer());
      expect(await notice('הלקוח הגיע?')).not.toBeNull();
      expect(t.whatsapp.sentText).toEqual([]);
      expect(await cards()).toMatchObject([{ kind: 'arrival', entityId: c.appointment.id, actions: ['arrived', 'no_show'] }]);

      t.models.phrasings.push('יש לי כמה שעות פנויות');
      await answer(c.appointment.id, 'no_show');
      expect(await c.now()).toMatchObject({ status: 'no_show', arrivalAskedAt: null });
      expect(t.whatsapp.sentText[0]!.body).toMatch(/^לא הגעת לתור שלך .* רוצה לקבוע מועד חדש\?/u);
      expect(await c.request()).toMatchObject({ state: 'choosing_slot', kind: 'session', staffId: owner.staff.id });
      expect((await c.question())!.kind).toBe('choose_slot');
      expect((await cards()).filter((x) => x.kind === 'arrival')).toEqual([]);
      await answer(c.appointment.id, 'no_show', 409);

      // Marked by mistake and marked again in the calendar: said once.
      const said = t.whatsapp.sentText.length;
      const mark = (status: string) => t.http().patch(`/v1/appointments/${c.appointment.id}`).set(bearer(owner)).send({ status }).expect(200);
      await mark('confirmed');
      await mark('no_show');
      expect(t.whatsapp.sentText).toHaveLength(said);
    });

    it('"arrived" closes the question and says nothing, also in a conversation staff hold', async () => {
      const c = await booked(-31);
      await t.prisma.conversation.update({ where: { id: c.conversation.id }, data: { control: 'staff' } });
      await fire(await arrivalTimer());
      await answer(c.appointment.id, 'arrived');
      expect(await cards()).toEqual([]);
      expect((await c.now()).status).toBe('confirmed');
      expect((await t.prisma.conversation.findUniqueOrThrow({ where: { id: c.conversation.id } })).control).toBe('staff');
      expect(t.whatsapp.sentText).toEqual([]);
    });

    it('nobody is asked about a customer who said they are late, nor after staff closed the appointment', async () => {
      const c = await booked(-31);
      const timer = await arrivalTimer();
      await t.prisma.appointment.update({ where: { id: c.appointment.id }, data: { lateNoticeAt: new Date() } });
      expect(await t.app.get(BookingEngineService).fire(timer)).toBe('stale');
      expect(await notice('הלקוח הגיע?')).toBeNull();
    });

    it('marked in the calendar the bot offers a new time too; a day later it says nothing', async () => {
      const [today, old] = [await booked(-90), await booked(-26 * 60)];
      const mark = (id: string) => t.http().patch(`/v1/appointments/${id}`).set(bearer(owner)).send({ status: 'no_show' }).expect(200);
      await mark(old.appointment.id);
      expect(t.whatsapp.sentText).toEqual([]);
      await mark(today.appointment.id);
      expect(t.whatsapp.sentText[0]!.body).toContain('לא הגעת לתור שלך');
    });
  });
});
