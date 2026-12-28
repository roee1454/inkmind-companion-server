import { windowAround } from '../src/domain/waitlist/waitlist.rules.js';
import { DEPOSIT_MOVES } from '../src/flows/booking-engine/reply/reply.rules.js';
import { GUARD_FALLBACK } from '../src/flows/booking-engine/reply/guard.rules.js';
import { addArtist, customer, engineStudio } from './helpers/acceptance.js';
import { inDays, ymd } from './helpers/dates.js';
import { makeAppointment, makeProject } from './helpers/factories.js';
import { bearer, createTestApp, resetDatabase, type SessionBody, type TestApp } from './helpers/test-app.js';

/** What the live round of 2026-12-23 found about appointments that already exist (BC-105 to BC-108): moving, cancelling, waiting for another time. */
describe('Acceptance: an appointment that already exists (e2e)', () => {
  let t: TestApp;
  let owner: SessionBody;

  beforeAll(async () => {
    t = await createTestApp();
  });
  beforeEach(async () => {
    await resetDatabase(t);
    t.models.reset();
    owner = await engineStudio(t, { staffApprovalBeforeHold: false, depositConsultation: 200, healthDeclarationFormUrl: 'https://forms.example.com/health' });
  });
  afterAll(() => t.close());

  const at = (days: number, hour: number) => {
    const d = inDays(days);
    d.setHours(hour, 0, 0, 0);
    return d;
  };
  const slot = (d: Date) => `${ymd(d)} ${String(d.getHours()).padStart(2, '0')}:00`;
  type Talker = Awaited<ReturnType<typeof customer>>;
  const book = (c: Talker, start: Date, data: object = {}) =>
    makeAppointment(t, c.customer.id, { staffId: owner.staff.id, startTime: start, durationMinutes: 120, status: 'confirmed', kind: 'consultation', ...data });
  const signed = (c: Talker) => t.prisma.customer.update({ where: { id: c.customer.id }, data: { healthDeclarationSigned: true, healthDeclarationDate: new Date() } });
  const statusOf = async (id: string) => (await t.prisma.appointment.findUniqueOrThrow({ where: { id } })).status;
  const requests = (c: Talker) => t.prisma.bookingRequest.findMany({ where: { customerId: c.customer.id }, orderBy: { createdAt: 'asc' } });
  const cancelInApp = (id: string) => t.http().patch(`/v1/appointments/${id}`).set(bearer(owner)).send({ status: 'cancelled' }).expect(200);
  const lastPrompt = () => t.models.phraserPrompts.at(-1) ?? '';
  const sentTo = (c: Talker) => t.whatsapp.sentText.filter((m) => m.to === c.customer.phone).map((m) => m.body);
  const taken = async (start: Date, data: object = {}) => book(await customer(t, `תפוס ${Math.random()}`), start, data);

  describe('moving it', () => {
    it('with the new time said, that time is checked at once and its confirmation is the only yes asked', async () => {
      const c = await customer(t);
      await signed(c);
      const a = await book(c, at(5, 12));
      const deposit = await t.prisma.deposit.create({ data: { appointmentId: a.id, amount: 200, state: 'verified' } });
      const wanted = at(8, 14);
      const { reply } = await c.says('אפשר להזיז את התור לשם ב־14:00?', { intent: 'reschedule', slotText: slot(wanted), question: 'אפשר להזיז את התור' });
      expect(await c.request()).toMatchObject({ state: 'confirming_slot', proposedStart: wanted, replacesAppointmentId: a.id });
      expect((await c.question())!.kind).toBe('confirm_slot');
      // The deposit was paid: it is not asked for again, and the appointment stands meanwhile.
      expect(reply).toContain(DEPOSIT_MOVES);
      expect(reply).not.toContain('יש מקדמה');
      expect(reply).toContain('נשאר');
      expect(await statusOf(a.id)).toBe('confirmed');
      await c.says('כן');
      const next = await t.prisma.appointment.findFirstOrThrow({ where: { customerId: c.customer.id, id: { not: a.id } } });
      expect(next).toMatchObject({ status: 'confirmed', startTime: wanted });
      expect((await t.prisma.deposit.findUniqueOrThrow({ where: { id: deposit.id } })).appointmentId).toBe(next.id);
    });

    it('an hour with no day is on the appointment\'s own day', async () => {
      const c = await customer(t);
      await book(c, at(5, 12));
      await c.says('אפשר להזיז ל־16:00?', { intent: 'reschedule', slotText: '16:00' });
      expect((await c.request())!.proposedStart).toEqual(at(5, 16));
    });

    it('a day with no hour offers its free hours, and the old appointment stands', async () => {
      const c = await customer(t);
      const a = await book(c, at(5, 12));
      await c.says('להזיז ליום אחר', { intent: 'reschedule', slotText: ymd(at(8, 0)) });
      const q = (await c.question())!;
      expect(q.kind).toBe('choose_slot');
      for (const o of q.options) expect(ymd(new Date(o.value))).toBe(ymd(at(8, 0)));
      expect(lastPrompt()).toContain('נשאר עד שהמועד החדש נסגר');
      expect(await statusOf(a.id)).toBe('confirmed');
    });

    it('with no new time, or only the day of the appointment itself, it asks first', async () => {
      const c = await customer(t);
      const a = await book(c, at(5, 12));
      await c.says('להזיז את של אותו יום', { intent: 'reschedule', slotText: ymd(a.startTime) });
      expect((await c.question())!).toMatchObject({ kind: 'confirm_cancel', purpose: 'reschedule' });
      expect(lastPrompt()).toContain('התור: פגישת ייעוץ ביום');
      expect(await c.request()).toBeNull();
    });

    it('of two appointments: which one is asked, and the new time is kept until the answer', async () => {
      const c = await customer(t);
      await book(c, at(5, 12));
      const second = await book(c, at(8, 12));
      const wanted = at(8, 16);
      await c.says('להזיז את התור ל־16:00 באותו יום', { intent: 'reschedule', slotText: slot(wanted) });
      expect((await c.question())!).toMatchObject({ kind: 'choose_target', slotText: slot(wanted) });
      await c.says('2');
      expect(await c.request()).toMatchObject({ state: 'confirming_slot', proposedStart: wanted, replacesAppointmentId: second.id });
    });

    it('a move the bot handles is never also left with staff as an unanswered question', async () => {
      const c = await customer(t);
      await book(c, at(5, 12));
      const phrased = JSON.stringify({ message: 'להזיז את התור?', parked: [{ question: 'אפשר להזיז את התור', topic: 'studio_policy' }] });
      expect((await c.says('אפשר להזיז את התור?', { intent: 'reschedule', question: 'אפשר להזיז את התור' }, { phrased })).reply).toBe('להזיז את התור?');
      expect(await t.prisma.parkedQuestion.count()).toBe(0);
    });

    it('a held appointment whose payment is being checked moves with it: told the new time, asked for nothing', async () => {
      const c = await customer(t);
      await signed(c);
      const a = await book(c, at(5, 12), { status: 'pending' });
      await t.prisma.deposit.create({ data: { appointmentId: a.id, amount: 200, state: 'proof_received' } });
      const wanted = at(8, 14);
      expect((await c.says('להזיז ל־14:00 בתאריך אחר', { intent: 'reschedule', slotText: slot(wanted) })).reply).toContain(DEPOSIT_MOVES);
      const { reply } = await c.says('כן');
      expect(reply).toContain('המועד החדש שמור לך');
      expect(reply).toContain('התשלום ששלחת עדיין בבדיקה');
      expect(t.models.phraserPrompts.join('\n')).not.toContain('הצהרת הבריאות שלו עוד בתוקף');
    });

    it("someone else's appointment stays theirs, with the declaration they signed", async () => {
      const c = await customer(t);
      const a = await book(c, at(5, 12), { participant: 'שירן', healthDeclarationSigned: true, healthDeclarationDate: new Date(), healthDeclarationAnswers: { allergy: 'לטקס' } });
      await t.prisma.healthForm.create({ data: { customerId: c.customer.id, appointmentId: a.id, token: 'shiran', state: 'signed' } });
      const wanted = at(8, 14);
      await c.says('להזיז לשירן', { intent: 'reschedule', participant: 'שירן', slotText: slot(wanted) });
      await c.says('כן');
      const next = await t.prisma.appointment.findFirstOrThrow({ where: { customerId: c.customer.id, id: { not: a.id } } });
      expect(next).toMatchObject({ participant: 'שירן', startTime: wanted, healthDeclarationSigned: true, healthDeclarationAnswers: { allergy: 'לטקס' } });
      expect(await t.prisma.healthForm.findMany()).toMatchObject([{ appointmentId: next.id, state: 'signed' }]);
    });
  });

  describe("cancelling one person's", () => {
    it('"cancel only Shiran\'s" asks about her appointment by name and cancels it alone; no request opens for her', async () => {
      const c = await customer(t);
      const mine = await book(c, at(5, 12));
      const hers = await book(c, at(5, 14), { participant: 'חברה שלי שירן' });
      await c.says('שירן לא יכולה, תבטל רק את שלה', { intent: 'cancel', participant: 'שירן' });
      expect((await c.question())!).toMatchObject({ kind: 'confirm_cancel', target: { entity: 'appointment', id: hers.id } });
      expect(lastPrompt()).toContain('בשביל חברה שלך שירן');
      expect(await requests(c)).toHaveLength(0);
      await c.says('כן', null, { phrased: 'ביטלתי את התור של שירן.' });
      expect(await statusOf(hers.id)).toBe('cancelled');
      expect(await statusOf(mine.id)).toBe('confirmed');
      expect(sentTo(c).at(-1)).toBe('ביטלתי את התור של שירן');
    });

    it('a yes in more words, read by the model with her name, still cancels hers and opens nothing for her (live round 2)', async () => {
      const c = await customer(t);
      const mine = await book(c, at(5, 12));
      const hers = await book(c, at(5, 14), { participant: 'שירן' });
      await c.says('תבטל רק את של שירן', { intent: 'cancel', participant: 'שירן' });
      await c.says('כן, את של שירן', { intent: 'confirm', participant: 'שירן' });
      expect(await statusOf(hers.id)).toBe('cancelled');
      expect(await requests(c)).toHaveLength(0);
      // Hers is gone: asking again never turns to the customer's own appointment.
      await c.says('תבטל רק את של שירן', { intent: 'cancel', participant: 'שירן' });
      expect((await c.question())!.kind).toBe('choose_target');
      expect(await statusOf(mine.id)).toBe('confirmed');
    });

    it('with two appointments the list names whose each is', async () => {
      const c = await customer(t);
      await book(c, at(5, 12));
      const hers = await book(c, at(5, 14), { participant: 'שירן' });
      expect((await c.says('אני צריך לבטל', { intent: 'cancel' })).reply).toContain('בשביל שירן');
      await c.says('את של שירן', { intent: 'cancel', participant: 'שירן' });
      expect((await c.question())!).toMatchObject({ kind: 'confirm_cancel', target: { entity: 'appointment', id: hers.id } });
    });

    it('closing an open request never says an appointment was cancelled: such a text is blocked', async () => {
      const c = await customer(t);
      const a = await book(c, at(5, 12), { participant: 'שירן' });
      await c.says('רוצה גם ייעוץ', { intent: 'book', kind: 'consultation' });
      const [request] = await requests(c);
      t.models.phrasings.push('ביטלתי את התור של שירן.', 'סגור, התור שלה בוטל.');
      const { reply } = await c.says('עזוב, לא צריך', { intent: 'withdraw' });
      expect((await t.prisma.bookingRequest.findUniqueOrThrow({ where: { id: request!.id } })).state).toBe('cancelled');
      expect(lastPrompt()).toContain('נשאר כמו שהוא, לא בוטל: תור של הלקוח: פגישת ייעוץ ביום');
      expect(reply).toBe(GUARD_FALLBACK);
      expect(await statusOf(a.id)).toBe('confirmed');
    });

    it("another person's open request closes alone, and the one being talked about goes on", async () => {
      const c = await customer(t);
      await c.says('רוצה ייעוץ', { intent: 'book', kind: 'consultation' });
      await c.says('וגם לשירן', { intent: 'book', participant: 'שירן' });
      const before = await c.question();
      await c.says('בעצם שירן לא צריכה', { intent: 'cancel', participant: 'שירן' });
      expect((await requests(c)).map((r) => [r.participant, r.state])).toEqual([
        [null, 'choosing_slot'],
        ['שירן', 'cancelled'],
      ]);
      expect(await c.question()).toEqual(before);
    });
  });

  describe('the studio cancels it while another request is open', () => {
    it('for something else: the customer still hears it, the open request goes on, and staff are told to offer a time', async () => {
      const c = await customer(t);
      const a = await book(c, at(5, 12));
      await c.says('רוצה גם ייעוץ', { intent: 'book', kind: 'consultation' }, { phrased: 'מתי נוח לך?' });
      const [open] = await requests(c);
      await cancelInApp(a.id);
      expect(sentTo(c).at(-1)).toContain('הסטודיו נאלץ לבטל');
      expect(await requests(c)).toMatchObject([{ id: open!.id, state: 'choosing_slot' }]);
      expect(await t.prisma.notification.count({ where: { title: 'תור בוטל, בלי הצעה למועד חדש' } })).toBe(1);
    });

    it('for moving this very appointment: the same request goes on as a new booking, with times offered', async () => {
      const c = await customer(t);
      const a = await book(c, at(5, 12));
      await c.says('להזיז', { intent: 'reschedule' });
      await c.says('כן');
      const [move] = await requests(c);
      expect(move).toMatchObject({ replacesAppointmentId: a.id });
      await cancelInApp(a.id);
      expect(sentTo(c).slice(-3).join('\n')).toContain('הסטודיו נאלץ לבטל');
      expect(await requests(c)).toMatchObject([{ id: move!.id, state: 'choosing_slot', replacesAppointmentId: null }]);
      expect((await c.question())!.kind).toBe('choose_slot');
    });

    it('the apology comes before the bot\'s own words', async () => {
      const c = await customer(t);
      const a = await book(c, at(5, 12));
      t.models.phrasings.push('אלה הזמנים הקרובים.');
      await cancelInApp(a.id);
      const text = sentTo(c).join('\n');
      expect(text.indexOf('נאלץ לבטל')).toBeLessThan(text.indexOf('אלה הזמנים'));
      expect(text).toContain('נאלץ לבטל');
    });
  });

  describe('waiting for another time', () => {
    it('while moving a confirmed appointment: the entry moves that appointment, so the customer never ends with two', async () => {
      const c = await customer(t);
      await signed(c);
      const a = await book(c, at(5, 12));
      await t.prisma.deposit.create({ data: { appointmentId: a.id, amount: 200, state: 'verified' } });
      const wanted = at(8, 14);
      const other = await taken(wanted);
      await c.says('להזיז', { intent: 'reschedule', slotText: slot(wanted) });
      expect((await c.question())!).toMatchObject({ kind: 'choose_slot', wanted: wanted.toISOString() });
      await c.says('אז תכניס אותי לרשימת המתנה', { intent: 'waitlist' });
      const entry = await t.prisma.waitlistEntry.findFirstOrThrow({ where: { customerId: c.customer.id } });
      expect(entry).toMatchObject({ currentAppointmentId: a.id, wantedStart: wanted, window: null });
      expect(lastPrompt()).toContain('נשאר בינתיים');
      expect((await c.request())!.state).toBe('cancelled');
      expect(await statusOf(a.id)).toBe('confirmed');
      await cancelInApp(other.id);
      expect((await c.question())!.kind).toBe('waitlist_offer');
      await c.says('כן');
      const live = await t.prisma.appointment.findMany({ where: { customerId: c.customer.id, status: { in: ['pending', 'confirmed'] } } });
      expect(live).toMatchObject([{ startTime: wanted, status: 'confirmed' }]);
    });

    it('while confirming another time for the move: the entry follows the appointment it becomes', async () => {
      const c = await customer(t);
      await signed(c);
      await book(c, at(5, 12));
      await c.says('להזיז', { intent: 'reschedule', slotText: slot(at(8, 14)) });
      await c.says('כן, ותוסיף אותי לרשימה ל־10:00', { intent: 'waitlist', slotText: slot(at(8, 10)) });
      expect((await c.request())!.state).toBe('confirming_slot');
      await c.says('כן');
      const next = await t.prisma.appointment.findFirstOrThrow({ where: { customerId: c.customer.id, status: 'pending' } });
      expect(await t.prisma.waitlistEntry.findFirstOrThrow({ where: { customerId: c.customer.id } })).toMatchObject({ currentAppointmentId: next.id, status: 'watching' });
    });

    it('with no appointment: only the day asked for is offered, only with the artist they named, and the wait ends with that day', async () => {
      const maya = await addArtist(t, 'מאיה');
      const wanted = at(5, 13);
      const weekLater = await taken(at(12, 13), { staffId: maya.id });
      const otherArtist = await taken(at(5, 13));
      const right = await taken(wanted, { staffId: maya.id });
      const c = await customer(t);
      await c.says('ייעוץ, לא משנה אצל מי', { intent: 'book', kind: 'consultation', artist: 'any' });
      await c.says('ב־13:00', { intent: 'propose_slot', slotText: slot(wanted) });
      await c.says('תכניס אותי לרשימה, רק אצל מאיה', { intent: 'waitlist', artist: 'מאיה' });
      const entry = await t.prisma.waitlistEntry.findFirstOrThrow({ where: { customerId: c.customer.id } });
      expect(entry).toMatchObject({ wantedStart: wanted, preferredStaffId: maya.id });
      expect(new Date(t.bookingTimers.of('expiry_due')[0]!.at)).toEqual(wanted);
      const status = async () => (await t.prisma.waitlistEntry.findUniqueOrThrow({ where: { id: entry.id } })).status;
      await cancelInApp(weekLater.id);
      expect(await status()).toBe('watching');
      await cancelInApp(otherArtist.id);
      expect(await status()).toBe('watching');
      await cancelInApp(right.id);
      expect(await status()).toBe('offered');
    });
  });

  describe('staff move it in the app: the time it leaves goes to the waitlist (BC-160)', () => {
    /** A customer waiting, with no appointment, for the day and hours around `start` with the owner. */
    const waitingFor = async (start: Date) => {
      const c = await customer(t, `ממתין ${Math.random()}`);
      const entry = await t.prisma.waitlistEntry.create({
        data: { customerId: c.customer.id, source: 'ai_bot', preferredStaffId: owner.staff.id, wantedStart: start, window: windowAround(start) },
      });
      return { ...c, entry };
    };
    const entryOf = (id: string) => t.prisma.waitlistEntry.findUniqueOrThrow({ where: { id } });
    const moveInApp = (id: string, body: object) => t.http().patch(`/v1/appointments/${id}`).set(bearer(owner)).send(body).expect(200);

    it('to another time: the first in line is offered the old time, and the customer who was moved hears no apology', async () => {
      const old = at(5, 13);
      const first = await waitingFor(old);
      const moved = await taken(old);
      t.whatsapp.sentText.length = 0;
      await moveInApp(moved.id, { startTime: at(6, 13).toISOString() });
      expect(await entryOf(first.entry.id)).toMatchObject({ status: 'offered', offeredSlots: [old], offeredStaffId: owner.staff.id, offeredMinutes: 120 });
      expect(t.whatsapp.sentText.filter((m) => m.to === first.customer.phone)).toHaveLength(1);
      // BC-199: they hear the new time, and that is all.
      expect(t.whatsapp.sentText.filter((m) => m.to !== first.customer.phone).map((m) => m.body)).toEqual([expect.stringContaining('התור שלך הוזז')]);
      expect(await statusOf(moved.id)).toBe('confirmed');
      await first.says('כן');
      expect(await first.request()).toMatchObject({ state: 'confirming_slot', proposedStart: old, staffId: owner.staff.id });
    });

    it('to another artist: the time is offered with the artist who had it, and is kept from everyone else meanwhile', async () => {
      const maya = await addArtist(t, 'מאיה');
      const old = at(5, 13);
      const first = await waitingFor(old);
      const moved = await taken(old);
      await moveInApp(moved.id, { staffId: maya.id });
      expect(await entryOf(first.entry.id)).toMatchObject({ status: 'offered', offeredSlots: [old], offeredStaffId: owner.staff.id });
      expect(lastPrompt()).toContain('המקעקע: רואי');
      const other = await customer(t, 'אחר');
      await other.says('ייעוץ אצל רואי', { intent: 'book', kind: 'consultation', artist: 'רואי' });
      await other.says('ב־13:00', { intent: 'propose_slot', slotText: slot(old) });
      expect((await other.request())!.state).toBe('choosing_slot');
      await first.says('כן');
      expect(await first.request()).toMatchObject({ state: 'confirming_slot', proposedStart: old, staffId: owner.staff.id });
    });

    it('a project handed to another artist: the time of each appointment that goes with it is offered', async () => {
      const maya = await addArtist(t, 'מאיה');
      const old = at(5, 13);
      const first = await waitingFor(old);
      const c = await customer(t, 'בעל הפרויקט');
      const project = await makeProject(t, c.customer.id, { primaryStaffId: owner.staff.id });
      const moved = await book(c, old, { projectId: project.id });
      await t.http().post(`/v1/projects/${project.id}/artist`).set(bearer(owner)).send({ staffId: maya.id }).expect(200);
      expect((await t.prisma.appointment.findUniqueOrThrow({ where: { id: moved.id } })).staffId).toBe(maya.id);
      expect(await entryOf(first.entry.id)).toMatchObject({ status: 'offered', offeredSlots: [old], offeredStaffId: owner.staff.id });
    });

    it('a refused offer passes on the time that came free, not the one the appointment moved to', async () => {
      const old = at(5, 13);
      const first = await waitingFor(old);
      const second = await waitingFor(old);
      const moved = await taken(old);
      await moveInApp(moved.id, { startTime: at(6, 13).toISOString() });
      await first.says('לא');
      expect((await entryOf(first.entry.id)).status).toBe('customer_declined');
      expect(await entryOf(second.entry.id)).toMatchObject({ status: 'offered', offeredSlots: [old], offeredStaffId: owner.staff.id, offeredMinutes: 120 });
    });

    it('a shift that still covers part of the old time frees nothing', async () => {
      const old = at(5, 13);
      const first = await waitingFor(old);
      const moved = await taken(old);
      await moveInApp(moved.id, { startTime: at(5, 14).toISOString() });
      await moveInApp(moved.id, { notes: 'מביאה סקיצה' });
      expect((await entryOf(first.entry.id)).status).toBe('watching');
    });
  });
});
