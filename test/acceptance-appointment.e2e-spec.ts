import { SettingsService } from '../src/domain/settings/settings.service.js';
import { FORM_REJECTED, PROOF_REJECTED, PROOF_REJECTED_LAST } from '../src/flows/booking-engine/reply/reply.rules.js';
import { BookingEngineService } from '../src/flows/booking-engine/booking-engine.service.js';
import { CustomerTeller } from '../src/flows/booking-engine/reply/teller.service.js';
import type { TimerJob } from '../src/flows/booking-engine/timers/timer.rules.js';
import { TimerScheduler } from '../src/flows/booking-engine/timers/scheduler.service.js';
import { BookingTimerWorker } from '../src/flows/booking-engine/timers/timer.worker.js';
import { customer, dm, engineStudio } from './helpers/acceptance.js';
import { dayMonth } from '../src/flows/booking-engine/reply/text.rules.js';
import { inDays, modelSlot, ymd } from './helpers/dates.js';
import { makeAppointment, makeProject } from './helpers/factories.js';
import { windowAround } from '../src/domain/waitlist/waitlist.rules.js';
import { bearer, createTestApp, resetDatabase, type SessionBody, type TestApp } from './helpers/test-app.js';

/**
 * docs/bot-spec/07-acceptance.md: appointment (A), health form (H), deposit (D), waitlist (W) and control (C) scenarios
 * through the whole customer turn. Engine-level cases of the same scenarios are in booking-engine.e2e-spec.ts.
 */
describe('Acceptance: appointment, health form, deposit and control (e2e)', () => {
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

  /** Fires a timer as the worker does, at `at` (just after it is due by default), and tells the customer. */
  const fire = (job: TimerJob, at = new Date(new Date(job.at).getTime() + 60_000)) =>
    t.app.get(BookingEngineService).fire(job, at, (steps) => t.app.get(CustomerTeller).tell(steps, 'timer'));
  const sent = () => t.whatsapp.sentText.map((m) => m.body);
  const conversationOf = (id: string) => t.prisma.conversation.findUniqueOrThrow({ where: { id } });

  /** A customer who booked a consultation ten days ahead through the bot: the appointment is held. */
  const held = async () => {
    const c = await customer(t);
    const d = inDays(10);
    const words = `${dm(d)} בשעה 10:00`;
    await c.says('רוצה ייעוץ', { intent: 'book', kind: 'consultation' });
    await c.says(words, { intent: 'propose_slot', slotText: modelSlot(words) });
    const said = await c.says('כן');
    const appointment = await t.prisma.appointment.findFirstOrThrow({ where: { customerId: c.customer.id } });
    return { ...c, appointment, said };
  };
  /** A customer with a confirmed appointment `hours` ahead. */
  const confirmedIn = async (hours: number) => {
    const c = await customer(t);
    const appointment = await makeAppointment(t, c.customer.id, {
      staffId: owner.staff.id,
      startTime: new Date(Date.now() + hours * 3_600_000),
      durationMinutes: 120,
      status: 'confirmed',
      kind: 'consultation',
    });
    return { ...c, appointment };
  };

  describe('machine 2: appointment', () => {
    it('A1: an approved request holds the slot, and the studio text carries the form link', async () => {
      const { appointment, said } = await held();
      expect(appointment.status).toBe('pending');
      const form = await t.prisma.healthForm.findFirstOrThrow({ where: { appointmentId: appointment.id } });
      expect(said.reply).toContain(`https://forms.example.com/health?token=${form.token}`);
      expect(t.bookingTimers.of('hold_timer_due')).toHaveLength(1);
    });

    it('A13: five days ahead, "cancel" asks first, then cancels', async () => {
      const c = await confirmedIn(5 * 24);
      await c.says('תבטל', { intent: 'cancel' });
      expect((await c.question())!.kind).toBe('confirm_cancel');
      expect((await t.prisma.appointment.findUniqueOrThrow({ where: { id: c.appointment.id } })).status).toBe('confirmed');
      await c.says('כן');
      expect((await t.prisma.appointment.findUniqueOrThrow({ where: { id: c.appointment.id } })).status).toBe('cancelled');
    });

    it('A14: twenty hours ahead, "cancel" is not done by the bot: staff get it', async () => {
      const c = await confirmedIn(20);
      await c.says('תבטל', { intent: 'cancel' });
      await c.says('כן');
      expect((await t.prisma.appointment.findUniqueOrThrow({ where: { id: c.appointment.id } })).status).toBe('confirmed');
      expect(await t.prisma.notification.count()).toBeGreaterThan(0);
    });

    it('A17: with two future appointments, "I need to cancel" asks which (named, not numbered) and cancels nothing', async () => {
      const c = await confirmedIn(5 * 24);
      await makeAppointment(t, c.customer.id, { staffId: owner.staff.id, startTime: inDays(12), durationMinutes: 120, status: 'confirmed' });
      const { reply } = await c.says('אני צריך לבטל', { intent: 'cancel' });
      expect((await c.question())!.kind).toBe('choose_target');
      expect(reply).not.toMatch(/^\d\./mu);
      expect(reply).toContain('התורים שלך');
      expect(await t.prisma.appointment.count({ where: { status: 'cancelled' } })).toBe(0);
    });

    it('A2: held with the form unsigned, a question that is not in the FAQ gets "sign the form first" with the link', async () => {
      const c = await held();
      const { reply } = await c.says('אפשר להביא חבר?', { intent: 'question', question: 'להביא חבר' }, { phrased: 'כדי להמשיך צריך קודם למלא את הצהרת הבריאות.' });
      expect(reply).toContain('הצהרת הבריאות');
      expect(reply).toContain('https://forms.example.com/health?token=');
    });

    it('A2: the FAQ is still answered while the form is unsigned', async () => {
      await t.prisma.faq.create({ data: { question: 'אפשר להביא חבר?', answer: 'כן, חבר אחד.' } });
      const c = await held();
      const { reply } = await c.says('אפשר להביא חבר?', { intent: 'faq', question: 'חבר', faq: 1 });
      expect(reply).toContain('כן, חבר אחד.');
    });
    it('A3: two hold reminders say what is missing, with the hours left', async () => {
      await held();
      const reminders = t.bookingTimers.of('hold_reminder_due');
      expect(reminders).toHaveLength(2);
      const before = sent().length;
      expect(await fire(reminders[0]!)).toBe('fired');
      const text = sent()[before]!;
      expect(text).toContain('עדיין משוריין');
      expect(text).toMatch(/בעוד \d+ שעות/);
      expect(text).toContain('https://forms.example.com/health?token=');
    });

    it('A4: an expired hold frees the slot and says so, with an offer to book again', async () => {
      const { appointment } = await held();
      const [expiry] = t.bookingTimers.of('hold_timer_due');
      expect(await fire(expiry!)).toBe('fired');
      expect((await t.prisma.appointment.findUniqueOrThrow({ where: { id: appointment.id } })).cancelledBy).toBe('hold_expired');
      expect(sent().at(-1)).toContain('שוחרר');
    });

    it('C6: a reminder goes out while staff control the conversation, and nothing is phrased', async () => {
      const c = await held();
      await t.prisma.conversation.update({ where: { id: c.conversation.id }, data: { control: 'staff' } });
      const before = sent().length;
      await fire(t.bookingTimers.of('hold_reminder_due')[0]!);
      expect(sent()).toHaveLength(before + 1);
    });

    it('R49: a quiet customer gets one nudge, and the open question still stands', async () => {
      const c = await customer(t);
      await c.says('רוצה לקבוע', { intent: 'book' });
      const [nudge] = t.bookingTimers.of('nudge_due');
      t.models.phrasings.push('רק מזכיר: נשמח להמשיך לקבוע. ייעוץ או קעקוע?');
      const before = sent().length;
      expect(await fire(nudge!, new Date(Date.now() + 30 * 3_600_000))).toBe('fired');
      expect(sent()[before]).toContain('רק מזכיר');
      expect((await c.question())!.kind).toBe('choose_kind');
    });
    it('A8: held, the customer wants another time: the hold is released and the deposit carries to the new slot', async () => {
      const c = await held();
      await c.says('', null, { file: 'image', phrased: 'תודה! הצוות יבדוק.' });
      const deposit = await t.prisma.deposit.findUniqueOrThrow({ where: { appointmentId: c.appointment.id } });
      await c.says('אפשר מועד אחר?', { intent: 'reschedule' }, { phrased: 'בטח, מתי נוח לך?' });
      expect((await t.prisma.appointment.findUniqueOrThrow({ where: { id: c.appointment.id } })).status).not.toBe('pending');
      const reopened = (await c.request())!;
      expect(reopened).toMatchObject({ state: 'choosing_slot', replacesAppointmentId: c.appointment.id, kind: 'consultation' });

      const d = inDays(12);
      const words = `${dm(d)} בשעה 12:00`;
      await c.says(words, { intent: 'propose_slot', slotText: modelSlot(words) });
      await c.says('כן');
      const next = await t.prisma.appointment.findFirstOrThrow({ where: { customerId: c.customer.id, status: 'pending' } });
      expect(next.id).not.toBe(c.appointment.id);
      const moved = await t.prisma.deposit.findUniqueOrThrow({ where: { id: deposit.id }, include: { proofs: true } });
      expect(moved).toMatchObject({ appointmentId: next.id, state: 'proof_received' });
      expect(moved.proofs.every((p) => p.appointmentId === next.id)).toBe(true);
    });

    it('A15: confirmed, moving above the cutoff: the old one stays until the new slot is held, then moves with its deposit', async () => {
      const c = await confirmedIn(10 * 24);
      await t.prisma.customer.update({ where: { id: c.customer.id }, data: { healthDeclarationSigned: true, healthDeclarationDate: new Date() } });
      const dep = await t.prisma.deposit.create({ data: { appointmentId: c.appointment.id, amount: 200, state: 'verified' } });
      await c.says('אפשר להזיז את התור?', { intent: 'reschedule' });
      await c.says('כן');
      expect((await t.prisma.appointment.findUniqueOrThrow({ where: { id: c.appointment.id } })).status).toBe('confirmed');
      expect((await c.request())!).toMatchObject({ state: 'choosing_slot', replacesAppointmentId: c.appointment.id });

      const d = inDays(14);
      const words = `${dm(d)} בשעה 12:00`;
      await c.says(words, { intent: 'propose_slot', slotText: modelSlot(words) });
      await c.says('כן');
      const old = await t.prisma.appointment.findUniqueOrThrow({ where: { id: c.appointment.id } });
      expect(old.status).not.toBe('confirmed');
      const next = await t.prisma.appointment.findFirstOrThrow({ where: { customerId: c.customer.id, id: { not: c.appointment.id } } });
      expect(next.status).toBe('confirmed');
      expect((await t.prisma.deposit.findUniqueOrThrow({ where: { id: dep.id } })).appointmentId).toBe(next.id);
    });

    it('A16: confirmed, a move under way that the customer drops leaves the old appointment confirmed', async () => {
      const c = await confirmedIn(10 * 24);
      await c.says('אפשר להזיז את התור?', { intent: 'reschedule' });
      await c.says('כן');
      await c.says('עזוב, נשאר עם המועד הקיים', { intent: 'cancel' });
      // BC-050: "cancel" during a move asks about the appointment first; no keeps it and drops the move.
      await c.says('לא');
      expect((await t.prisma.appointment.findUniqueOrThrow({ where: { id: c.appointment.id } })).status).toBe('confirmed');
      expect((await c.request())!.state).toBe('cancelled');
    });
    it('B2 (live test): moving a confirmed appointment "to that day at the same hour" keeps its hour', async () => {
      const c = await customer(t);
      const at = inDays(10);
      at.setHours(12, 0, 0, 0);
      const appointment = await makeAppointment(t, c.customer.id, { staffId: owner.staff.id, startTime: at, durationMinutes: 120, status: 'confirmed', kind: 'consultation' });
      await c.says('אפשר להזיז את התור?', { intent: 'reschedule' });
      await c.says('כן');
      expect((await c.request())!).toMatchObject({ state: 'choosing_slot', replacesAppointmentId: appointment.id });
      const d = inDays(12);
      const words = `${dm(d)} באותה שעה`;
      await c.says(words, { intent: 'propose_slot', slotText: `${ymd(d)} 12:00` });
      expect((await c.request())!.proposedStart).toEqual(new Date(d.getFullYear(), d.getMonth(), d.getDate(), 12, 0));
    });

    it('B3 (live test): "cancel my appointment" during a move cancels the appointment, after a yes, and closes the move', async () => {
      const c = await confirmedIn(10 * 24);
      await c.says('אפשר להזיז את התור?', { intent: 'reschedule' });
      await c.says('כן');
      await c.says('בעצם תבטל לי את התור', { intent: 'cancel' });
      expect((await c.question())!.kind).toBe('confirm_cancel');
      await c.says('כן');
      expect((await t.prisma.appointment.findUniqueOrThrow({ where: { id: c.appointment.id } })).status).toBe('cancelled');
      expect((await c.request())!.state).toBe('cancelled');
    });

    it('A9: once the requirements are met, one studio text with every detail, the address and the instructions', async () => {
      const settings = t.app.get(SettingsService);
      const texts = (await settings.get()).botTexts as Record<string, string>;
      const confirmed = 'התור נקבע! {kind} עם {artist}, יום {weekday} {date} בשעה {time}. הכתובת: שוהם מרקט, קומה מינוס אחת. לפני התור: לאכול טוב ולבוא בבגדים נוחים.';
      await settings.update({ depositConsultation: null, botTexts: { ...texts, bookingConfirmed: confirmed } });
      const c = await customer(t);
      await t.prisma.customer.update({ where: { id: c.customer.id }, data: { healthDeclarationSigned: true, healthDeclarationDate: new Date() } });
      const d = inDays(10);
      const words = `${dm(d)} בשעה 10:00`;
      await c.says('רוצה ייעוץ', { intent: 'book', kind: 'consultation' });
      await c.says(words, { intent: 'propose_slot', slotText: modelSlot(words) });
      const { reply } = await c.says('כן');
      expect(reply).toContain(`עם רואי, יום`);
      expect(reply).toContain(`${dayMonth(d)} בשעה 10:00. הכתובת: שוהם מרקט, קומה מינוס אחת. לפני התור: לאכול טוב`);
      expect(reply!.match(/התור נקבע/g)).toHaveLength(1);
    });
    it('A9, BC-164: the studio address is said with "התור נקבע", and is a fact for whoever asks where to come', async () => {
      await t.app.get(SettingsService).update({ depositConsultation: null, address: 'הרצל 5, תל אביב' });
      const c = await customer(t);
      await t.prisma.customer.update({ where: { id: c.customer.id }, data: { healthDeclarationSigned: true, healthDeclarationDate: new Date() } });
      const words = `${dm(inDays(10))} בשעה 10:00`;
      await c.says('רוצה ייעוץ', { intent: 'book', kind: 'consultation' });
      await c.says(words, { intent: 'propose_slot', slotText: modelSlot(words) });
      const { reply } = await c.says('כן');
      expect(reply).toContain('התור נקבע');
      expect(reply!.endsWith('\n📍 הרצל 5, תל אביב')).toBe(true);
      await c.says('איפה אתם נמצאים?', { intent: 'question', question: 'כתובת' }, { phrased: 'הסטודיו נמצא בהרצל 5, תל אביב.' });
      expect(t.models.phraserPrompts.at(-1)).toContain('כתובת הסטודיו: הרצל 5, תל אביב');
    });
    it('A10: a confirmed appointment gets its reminder as the studio text', async () => {
      await t.app.get(SettingsService).update({ depositConsultation: null });
      const c = await customer(t);
      await t.prisma.customer.update({ where: { id: c.customer.id }, data: { healthDeclarationSigned: true, healthDeclarationDate: new Date() } });
      const d = inDays(10);
      const words = `${dm(d)} בשעה 10:00`;
      await c.says('רוצה ייעוץ', { intent: 'book', kind: 'consultation' });
      await c.says(words, { intent: 'propose_slot', slotText: modelSlot(words) });
      const { reply } = await c.says('כן');
      expect(reply).toContain('התור נקבע');
      const [reminder] = t.bookingTimers.of('reminder_due');
      await fire(reminder!);
      expect(sent().at(-1)).toContain('תזכורת: נתראה');
    });

    it('A10 after 24 hours: the reminder goes out as the approved template', async () => {
      await t.app.get(SettingsService).update({ depositConsultation: null });
      const c = await customer(t);
      await t.prisma.customer.update({ where: { id: c.customer.id }, data: { healthDeclarationSigned: true, healthDeclarationDate: new Date() } });
      const d = inDays(10);
      const words = `${dm(d)} בשעה 10:00`;
      await c.says('רוצה ייעוץ', { intent: 'book', kind: 'consultation' });
      await c.says(words, { intent: 'propose_slot', slotText: modelSlot(words) });
      await c.says('כן');
      await t.prisma.conversation.update({ where: { id: c.conversation.id }, data: { whatsappWindowExpiresAt: new Date(Date.now() - 3_600_000) } });
      const reminders = t.bookingTimers.of('reminder_due');
      expect(reminders).toHaveLength(2);
      const before = sent().length;
      await fire(reminders[0]!);
      expect(sent()).toHaveLength(before);
      expect(t.whatsapp.sentTemplates).toMatchObject([{ templateName: 'appointment_reminder_3d' }]);
      const stored = await t.prisma.message.findFirstOrThrow({ where: { conversationId: c.conversation.id, type: 'template' } });
      expect(stored.body).toContain('תזכורת: נתראה');
    });

    it('B-58: an English conversation gets the reminder in English, and the English template after 24 hours', async () => {
      await t.app.get(SettingsService).update({ depositConsultation: null });
      const c = await customer(t);
      await t.prisma.customer.update({ where: { id: c.customer.id }, data: { healthDeclarationSigned: true, healthDeclarationDate: new Date() } });
      const d = inDays(10);
      const words = `${dm(d)} בשעה 10:00`;
      await c.says('Hi, I would like to book a consultation please', { intent: 'book', kind: 'consultation' }, { phrased: 'מתאים לך הסגנון שלו?', translated: 'Does his style suit you?', keepArtistStep: true });
      await c.says('yes', null, { phrased: 'מתי נוח לך?', translated: 'When suits you?' });
      expect((await t.prisma.conversation.findUniqueOrThrow({ where: { id: c.conversation.id } })).language).toBe('en');
      await c.says(`${dm(d)} at 10:00`, { intent: 'propose_slot', slotText: modelSlot(words) }, { translated: `Wednesday ${dayMonth(d)} at 10:00, does that work?` });
      await c.says('yes', null, { translated: `Booked for ${dayMonth(d)} at 10:00` });
      await t.prisma.conversation.update({ where: { id: c.conversation.id }, data: { whatsappWindowExpiresAt: new Date(Date.now() - 3_600_000) } });
      const reminders = t.bookingTimers.of('reminder_due');
      t.models.translations.push(`Reminder: see you on ${dayMonth(d)} at 10:00`);
      await fire(reminders[0]!);
      expect(t.whatsapp.sentTemplates).toMatchObject([{ templateName: 'appointment_reminder_3d', languageCode: 'en' }]);
      const stored = await t.prisma.message.findFirstOrThrow({ where: { conversationId: c.conversation.id, type: 'template' } });
      expect(stored.body).toContain('Reminder: see you');
    });

    it('B-58: staff set the conversation to English: the bot answers in English', async () => {
      const c = await customer(t);
      const { body } = await t.http().put(`/v1/conversations/${c.conversation.id}/language`).set(bearer(owner)).send({ language: 'en' }).expect(200);
      expect(body).toEqual({ language: 'en' });
      const { reply } = await c.says('ok', { intent: 'thanks' }, { phrased: 'בכיף', translated: 'Anytime 🖤' });
      expect(reply).toBe('Anytime 🖤');
      const list = await t.http().get('/v1/conversations').set(bearer(owner)).expect(200);
      expect(JSON.stringify(list.body)).toContain('"language":"en"');
    });

    it('A4 after 24 hours with no template approved: staff are told the message did not go out', async () => {
      const { conversation } = await held();
      await t.prisma.conversation.update({ where: { id: conversation.id }, data: { whatsappWindowExpiresAt: new Date(Date.now() - 3_600_000) } });
      const { WhatsAppApiError } = await import('../src/integrations/whatsapp/whatsapp.client.js');
      t.whatsapp.failSendWith = new WhatsAppApiError('template not approved', 132001, null, 400);
      await fire(t.bookingTimers.of('hold_timer_due')[0]!);
      t.whatsapp.failSendWith = null;
      expect(await t.prisma.notification.findFirst({ where: { title: 'הודעה ללקוח לא נשלחה' } })).not.toBeNull();
    });
    it('A12: "I can\'t make it" asks whether to cancel or move, and "2" asks to confirm moving', async () => {
      const c = await confirmedIn(5 * 24);
      const { reply } = await c.says('לא אוכל להגיע', { intent: 'cant_come' }, { phrased: 'מבין. לבטל או לקבוע מועד אחר?' });
      expect((await c.question())!.kind).toBe('cancel_or_move');
      expect(reply).not.toMatch(/^\d\./mu);
      await c.says('2');
      expect(await c.question()).toMatchObject({ kind: 'confirm_cancel', purpose: 'reschedule' });
      expect((await t.prisma.appointment.findUniqueOrThrow({ where: { id: c.appointment.id } })).status).toBe('confirmed');
    });
    it.todo('A19: in a joint booking only the one who cancels is cancelled');
    it('A20: the studio cancels: apology and slots; asking to cancel then goes to staff', async () => {
      const c = await confirmedIn(5 * 24);
      const day = c.appointment.startTime;
      await t.http().patch(`/v1/appointments/${c.appointment.id}`).set(bearer(owner)).send({ status: 'cancelled' }).expect(200);
      expect(sent().slice(-3).join('\n')).toContain('הסטודיו נאלץ לבטל');
      expect(await c.request()).toMatchObject({ state: 'choosing_slot', kind: 'consultation', staffId: owner.staff.id });
      const q = (await c.question())!;
      expect(q.kind).toBe('choose_slot');
      expect(q.options.length).toBeGreaterThan(0);
      for (const o of q.options) expect(new Date(o.value).getTime()).toBeGreaterThan(day.getTime());
      await c.says('לא תודה, תבטלו', { intent: 'cancel' }, { phrased: 'מעביר לצוות.' });
      expect((await conversationOf(c.conversation.id)).control).toBe('staff');
    });

    describe('after the appointment', () => {
      const session = async (opts: { completesProject: boolean }) => {
        const c = await customer(t);
        const project = await makeProject(t, c.customer.id, { title: 'דרקון', primaryStaffId: owner.staff.id, stage: 'in_progress', quoteMin: 1500, quoteMax: 2500 });
        const appointment = await makeAppointment(t, c.customer.id, { projectId: project.id, staffId: owner.staff.id, kind: 'session', status: 'confirmed', startTime: new Date(Date.now() - 4 * 3_600_000), durationMinutes: 180 });
        await t
          .http()
          .post(`/v1/appointments/${appointment.id}/close-session`)
          .set(bearer(owner))
          .send({ finalPrice: 900, chargeWaived: false, payments: [{ method: 'cash', amount: 900 }], completesProject: opts.completesProject })
          .expect(200);
        return { ...c, project, appointment };
      };

      it('A22: a consultation marked done: accepted with no price, and no review request', async () => {
        const c = await confirmedIn(-2);
        await t.http().patch(`/v1/appointments/${c.appointment.id}`).set(bearer(owner)).send({ status: 'completed' }).expect(200);
        expect(t.bookingTimers.of('review_due')).toHaveLength(0);
        expect(t.bookingTimers.of('next_session_due')).toHaveLength(0);
      });

      it('A23: three days after the session that completed the project, a review request', async () => {
        await t.app.get(SettingsService).update({ googleReviewLink: 'https://g.page/inkmind/review' });
        await session({ completesProject: true });
        const [review] = t.bookingTimers.of('review_due');
        expect(new Date(review!.at).getTime() - Date.now()).toBeGreaterThan(71 * 3_600_000);
        const before = sent().length;
        expect(await fire(review!)).toBe('fired');
        expect(sent()[before]).toContain('https://g.page/inkmind/review');
        // The next-session timer of a completed project says nothing.
        expect(await fire(t.bookingTimers.of('next_session_due')[0]!)).toBe('fired');
        expect(sent()).toHaveLength(before + 1);
      });

      it('A24: a session that did not complete the project: at the end of healing, the next session is offered', async () => {
        const c = await session({ completesProject: false });
        const [offer] = t.bookingTimers.of('next_session_due');
        t.models.phrasings.push('היי דנה! איך החלים? לקבוע את הסשן הבא של דרקון?');
        const before = sent().length;
        expect(await fire(offer!)).toBe('fired');
        expect(sent()[before]).toContain('הסשן הבא');
        expect((await c.question())!.kind).toBe('next_session');
        await c.says('כן', null, { phrased: 'מתי נוח לך?' });
        expect(await c.request()).toMatchObject({ state: 'choosing_slot', projectId: c.project.id });
      });

      it('A25: the next session already booked: no offer', async () => {
        const c = await session({ completesProject: false });
        await makeAppointment(t, c.customer.id, { projectId: c.project.id, staffId: owner.staff.id, kind: 'session', status: 'confirmed', startTime: inDays(30), durationMinutes: 180 });
        const before = sent().length;
        await fire(t.bookingTimers.of('next_session_due')[0]!);
        expect(sent()).toHaveLength(before);
      });
    });
    it('A26: cancelling the next session keeps the project open, waiting to be booked', async () => {
      const c = await customer(t);
      const project = await makeProject(t, c.customer.id, { title: 'דרקון', primaryStaffId: owner.staff.id, stage: 'in_progress', quoteMin: 1500, quoteMax: 2500 });
      await makeAppointment(t, c.customer.id, { projectId: project.id, staffId: owner.staff.id, kind: 'session', status: 'completed', finalPrice: 1000, startTime: inDays(-20), durationMinutes: 180 });
      const next = await makeAppointment(t, c.customer.id, { projectId: project.id, staffId: owner.staff.id, kind: 'session', status: 'confirmed', startTime: inDays(6), durationMinutes: 180 });
      await c.says('תבטל', { intent: 'cancel' });
      await c.says('כן');
      expect((await t.prisma.appointment.findUniqueOrThrow({ where: { id: next.id } })).status).toBe('cancelled');
      expect((await t.prisma.project.findUniqueOrThrow({ where: { id: project.id } })).stage).toBe('in_progress');
      // Waiting to be booked: the next "I want to book" offers this project's next session (R4).
      await c.says('רוצה לקבוע', { intent: 'book' });
      expect((await c.question())!.kind).toBe('next_session');
    });
    it('A27: after the end, not marked: staff are told, nothing moves by itself', async () => {
      await t.app.get(SettingsService).update({ depositConsultation: null });
      const c = await customer(t);
      await t.prisma.customer.update({ where: { id: c.customer.id }, data: { healthDeclarationSigned: true, healthDeclarationDate: new Date() } });
      const d = inDays(10);
      const words = `${dm(d)} בשעה 10:00`;
      await c.says('רוצה ייעוץ', { intent: 'book', kind: 'consultation' });
      await c.says(words, { intent: 'propose_slot', slotText: modelSlot(words) });
      await c.says('כן');
      const [end] = t.bookingTimers.of('end_passed');
      await fire(end!, new Date(new Date(end!.at).getTime() + 2 * 3_600_000));
      const a = await t.prisma.appointment.findFirstOrThrow({ where: { customerId: c.customer.id } });
      expect(a.status).toBe('confirmed');
      expect(await t.prisma.notification.count()).toBeGreaterThan(0);
    });
  });

  describe('machine 3: health form', () => {
    it('H9: a medical question is not answered by the bot: staff get it', async () => {
      const c = await held();
      await c.says('אני על אנטיביוטיקה, זה בסדר?', { intent: 'medical' });
      expect((await conversationOf(c.conversation.id)).control).toBe('staff');
    });

    it('H1: a form signed 3 months ago (valid 6) is not asked again, and the bot says until when', async () => {
      const signed = new Date();
      signed.setMonth(signed.getMonth() - 3);
      const until = new Date(signed);
      until.setMonth(until.getMonth() + 6);
      const c = await customer(t);
      await t.prisma.customer.update({ where: { id: c.customer.id }, data: { healthDeclarationSigned: true, healthDeclarationDate: signed } });
      await t.app.get(SettingsService).update({ healthDeclarationValidityMonths: 6 });
      const d = inDays(10);
      const words = `${dm(d)} בשעה 10:00`;
      await c.says('רוצה ייעוץ', { intent: 'book', kind: 'consultation' });
      await c.says(words, { intent: 'propose_slot', slotText: modelSlot(words) });
      await c.says('כן');
      const appointment = await t.prisma.appointment.findFirstOrThrow({ where: { customerId: c.customer.id } });
      expect(await t.prisma.healthForm.count({ where: { appointmentId: appointment.id } })).toBe(0);
      expect(t.models.phraserPrompts.at(-1)).toContain(`בתוקף עד ${until.getDate()}.${until.getMonth() + 1}.${until.getFullYear()}`);
    });
    it('H2: a photo or document never signs the form', async () => {
      const c = await held();
      await c.says('', null, { file: 'document', phrased: 'קיבלנו, הצוות בודק.' });
      expect((await t.prisma.healthForm.findFirstOrThrow({ where: { appointmentId: c.appointment.id } })).state).toBe('sent');
    });
    it('H3: "I signed" with no form: "not received yet" and the link again', async () => {
      const c = await held();
      const { reply } = await c.says('חתמתי', { intent: 'signed' }, { phrased: 'עוד לא קיבלנו את הטופס.' });
      expect(reply).toContain('עוד לא קיבלנו');
      expect(reply).toContain('https://forms.example.com/health?token=');
    });
    it('B-74: "the tattoo is for my daughter, I\'ll send her the link": the link again, no handoff', async () => {
      const c = await held();
      const { reply } = await c.says('הקעקוע לבת שלי, אשלח לה את הקישור', { intent: 'other_person' }, { phrased: 'בסדר גמור, את ההצהרה ממלא מי שמקעקע.' });
      expect(reply).toContain('https://forms.example.com/health?token=');
      expect((await t.prisma.conversation.findUniqueOrThrow({ where: { id: c.conversation.id } })).control).toBe('bot');
    });
    /** The studio's form webhook, with the customer's answers; `token` is the one in the link the bot sent. */
    const fileForm = (phone: string, token: string | null, answers: Record<string, unknown> = {}) =>
      t
        .http()
        .post('/v1/webhooks/health-declaration')
        .set('x-webhook-secret', 'health-secret-test')
        .send({ 'שם מלא': 'דנה כהן', 'מספר טלפון נייד': phone, 'האם את בהריון או תקופת הנקה?': 'לא', ...(token ? { token } : {}), ...answers })
        .expect(200);
    const formOf = (appointmentId: string) => t.prisma.healthForm.findFirstOrThrow({ where: { appointmentId } });
    const flaggedAnswer = { 'האם אתה סובל מאחת מהבעיות הרפואיות הבאות?': ['סוכרת', 'אסתמה'] };

    it('H4: a clean form with the link\'s token is signed, and the bot asks for the deposit', async () => {
      const c = await held();
      const form = await formOf(c.appointment.id);
      t.whatsapp.sentText.length = 0;
      await fileForm(c.customer.phone, form.token);
      expect((await formOf(c.appointment.id)).state).toBe('signed');
      expect((await t.prisma.deposit.findUniqueOrThrow({ where: { appointmentId: c.appointment.id } })).state).toBe('required');
      expect(sent().at(-1)).toContain('המקדמה היא 200');
    });

    it('H5: a daughter fills the form from her own phone: it is the form of the appointment in the link', async () => {
      const mother = await held();
      const form = await formOf(mother.appointment.id);
      await fileForm('+972509999999', form.token);
      expect((await formOf(mother.appointment.id)).state).toBe('signed');
    });

    it('H6: an answer that needs review: staff review, the hold clock stops, "the team will get back to you"', async () => {
      const c = await held();
      const form = await formOf(c.appointment.id);
      t.models.phrasings.push('תודה! הצוות יעבור על ההצהרה ויחזור אליך.');
      await fileForm(c.customer.phone, form.token, flaggedAnswer);
      expect(await formOf(c.appointment.id)).toMatchObject({ state: 'staff_review', flagged: true });
      expect(sent().at(-1)).toContain('הצוות יעבור על ההצהרה');
      const { body } = await t.http().get('/v1/bot-cards').set(bearer(owner)).expect(200);
      expect(body.cards.map((k: { kind: string }) => k.kind)).toContain('health_form');
      // Staff read what the customer answered before they approve (Roee, 2026-12-19).
      const card = body.cards.find((k: { kind: string }) => k.kind === 'health_form');
      expect(card.healthAnswers).toContainEqual({ question: 'האם אתה סובל מאחת מהבעיות הרפואיות הבאות?', answer: 'סוכרת, אסתמה', alert: true });
    });

    it('H7: staff choose to talk to the customer: the conversation is theirs, the form stays in review', async () => {
      const c = await held();
      const form = await formOf(c.appointment.id);
      await fileForm(c.customer.phone, form.token, flaggedAnswer);
      await t.http().post(`/v1/bot-cards/health_form/${form.id}`).set(bearer(owner)).send({ decision: { action: 'will_talk' } }).expect(204);
      expect((await formOf(c.appointment.id)).state).toBe('staff_review');
      expect((await conversationOf(c.conversation.id)).control).toBe('staff');
    });

    it('H8: staff reject the form: the appointment is cancelled by the studio', async () => {
      const c = await held();
      const form = await formOf(c.appointment.id);
      await fileForm(c.customer.phone, form.token, flaggedAnswer);
      await t.http().post(`/v1/bot-cards/health_form/${form.id}`).set(bearer(owner)).send({ decision: { action: 'reject', reason: 'other', text: 'לא נוכל לקעקע הפעם' } }).expect(204);
      expect((await formOf(c.appointment.id)).state).toBe('rejected');
      expect(await t.prisma.appointment.findUniqueOrThrow({ where: { id: c.appointment.id } })).toMatchObject({ status: 'cancelled', cancelledBy: 'studio' });
      // B-06: the customer is told, and staff explain from here.
      expect(sent().at(-1)).toBe(FORM_REJECTED);
      expect((await conversationOf(c.conversation.id)).control).toBe('staff');
    });

    it('H10: a form after the hold expired is kept on the customer, and the next appointment needs none', async () => {
      const c = await held();
      await fire(t.bookingTimers.of('hold_timer_due')[0]!);
      await fileForm(c.customer.phone, null);
      expect((await t.prisma.customer.findUniqueOrThrow({ where: { id: c.customer.id } })).healthDeclarationSigned).toBe(true);
      const d = inDays(12);
      const words = `${dm(d)} בשעה 10:00`;
      await c.says('רוצה ייעוץ', { intent: 'book', kind: 'consultation' });
      await c.says(words, { intent: 'propose_slot', slotText: modelSlot(words) });
      await c.says('כן');
      const next = await t.prisma.appointment.findFirstOrThrow({ where: { customerId: c.customer.id, status: 'pending' } });
      expect(await t.prisma.healthForm.count({ where: { appointmentId: next.id } })).toBe(0);
    });
  });

  describe('machine 4: deposit', () => {
    it('D1, D3: a photo before the form is signed is a possible proof for staff, and the bot reminds to sign', async () => {
      const c = await held();
      const { reply } = await c.says('', null, { file: 'image', phrased: 'תודה! הצוות יבדוק. נשאר למלא את הצהרת הבריאות.' });
      const deposit = await t.prisma.deposit.findUniqueOrThrow({ where: { appointmentId: c.appointment.id }, include: { proofs: true } });
      expect(deposit.state).toBe('proof_received');
      expect(deposit.proofs).toMatchObject([{ status: 'pending_verification', amount: 200 }]);
      expect(reply).toContain('https://forms.example.com/health?token=');
      const { body } = await t.http().get('/v1/bot-cards').set(bearer(owner)).expect(200);
      expect(body.cards).toMatchObject([{ kind: 'proof', entityId: deposit.id }]);
    });

    it('D4: after a proof, "did it go through?" is answered "being checked"', async () => {
      const c = await held();
      await c.says('', null, { file: 'image', phrased: 'תודה! הצוות יבדוק.' });
      await c.says('עבר?', { intent: 'paid' }, { phrased: 'התשלום בבדיקה אצל הצוות, נעדכן אותך.' });
      const turn = await t.prisma.botTurn.findFirstOrThrow({ orderBy: { createdAt: 'desc' } });
      expect(turn.decision).toEqual({ do: 'reply', reply: 'proof_in_review' });
    });

    it('D8: staff mark a file "not a payment" before the form is signed: the deposit waits for the form again, the payment voided, the file kept as a reference', async () => {
      const c = await held();
      await c.says('', null, { file: 'image', phrased: 'תודה! הצוות יבדוק.' });
      const deposit = await t.prisma.deposit.findUniqueOrThrow({ where: { appointmentId: c.appointment.id } });
      await t.http().post(`/v1/bot-cards/proof/${deposit.id}`).set(bearer(owner)).send({ decision: { action: 'unrelated' } }).expect(204);
      expect((await t.prisma.deposit.findUniqueOrThrow({ where: { id: deposit.id } })).state).toBe('awaiting_form');
      expect(await t.prisma.payment.findMany({ where: { depositId: deposit.id } })).toMatchObject([{ status: 'voided' }]);
      const request = await t.prisma.bookingRequest.findFirstOrThrow({ where: { appointmentId: c.appointment.id } });
      expect((request.details as { references: string[] }).references).toHaveLength(1);
    });

    it.each(['unrelated', 'reject'])('BC-099: a picture sent before the form and turned down (%s): signing the form asks for the deposit', async (action) => {
      const c = await held();
      await c.says('', null, { file: 'image', phrased: 'תודה! הצוות יבדוק.' });
      const deposit = await t.prisma.deposit.findUniqueOrThrow({ where: { appointmentId: c.appointment.id } });
      await t.http().post(`/v1/bot-cards/proof/${deposit.id}`).set(bearer(owner)).send({ decision: action === 'reject' ? { action, reason: 'other', text: 'x' } : { action } }).expect(204);
      const form = await t.prisma.healthForm.findFirstOrThrow({ where: { appointmentId: c.appointment.id } });
      await t.http().post('/v1/webhooks/health-declaration').set('x-webhook-secret', 'health-secret-test').send({ 'שם מלא': 'דנה', 'מספר טלפון נייד': c.customer.phone, token: form.token }).expect(200);
      expect((await t.prisma.deposit.findUniqueOrThrow({ where: { id: deposit.id } })).state).toBe('required');
      expect(sent().at(-1)).toContain('המקדמה היא 200 ₪');
    });

    it('BC-099: a picture that came while the form was in review and is "not a payment" after it: the deposit is asked for then', async () => {
      const c = await held();
      await c.says('', null, { file: 'image', phrased: 'תודה! הצוות יבדוק.' });
      const deposit = await t.prisma.deposit.findUniqueOrThrow({ where: { appointmentId: c.appointment.id } });
      const form = await t.prisma.healthForm.findFirstOrThrow({ where: { appointmentId: c.appointment.id } });
      await t.http().post('/v1/webhooks/health-declaration').set('x-webhook-secret', 'health-secret-test').send({ 'שם מלא': 'דנה', 'מספר טלפון נייד': c.customer.phone, token: form.token }).expect(200);
      await t.http().post(`/v1/bot-cards/proof/${deposit.id}`).set(bearer(owner)).send({ decision: { action: 'unrelated' } }).expect(204);
      expect((await t.prisma.deposit.findUniqueOrThrow({ where: { id: deposit.id } })).state).toBe('required');
      expect(sent().at(-1)).toContain('המקדמה היא 200 ₪');
    });

    it('B-05: a proof staff turn down is said to the customer; the third time staff take the conversation', async () => {
      const c = await held();
      const deposit = await t.prisma.deposit.findUniqueOrThrow({ where: { appointmentId: c.appointment.id } });
      for (let i = 1; i <= 3; i++) {
        await c.says('', null, { file: 'image', phrased: 'תודה! הצוות יבדוק.' });
        await t.http().post(`/v1/bot-cards/proof/${deposit.id}`).set(bearer(owner)).send({ decision: { action: 'reject', reason: 'other', text: 'x' } }).expect(204);
        expect(sent().at(-1)).toBe(i < 3 ? PROOF_REJECTED : PROOF_REJECTED_LAST);
      }
      expect((await conversationOf(c.conversation.id)).control).toBe('staff');
    });

    it('a verified proof is a verified payment, by the staff member who checked it', async () => {
      const c = await held();
      await c.says('', null, { file: 'image', phrased: 'תודה! הצוות יבדוק.' });
      const deposit = await t.prisma.deposit.findUniqueOrThrow({ where: { appointmentId: c.appointment.id } });
      await t.http().post(`/v1/bot-cards/proof/${deposit.id}`).set(bearer(owner)).send({ decision: { action: 'verify' } }).expect(204);
      expect(await t.prisma.payment.findMany({ where: { depositId: deposit.id } })).toMatchObject([{ status: 'verified', verifiedById: owner.staff.id }]);
    });
    it('D2, B-62: "I paid" without a photo is a proof for staff to check: the hold clock stops, and a photo is offered', async () => {
      const c = await held();
      const { reply } = await c.says('שילמתי', { intent: 'paid' }, { phrased: 'העברתי לצוות לבדוק. אם יש צילום של האישור אפשר לשלוח לכאן.' });
      expect(reply).toContain('צילום');
      const deposit = await t.prisma.deposit.findUniqueOrThrow({ where: { appointmentId: c.appointment.id }, include: { proofs: true } });
      expect(deposit.state).toBe('proof_received');
      expect(deposit.proofs).toMatchObject([{ status: 'pending_verification', receiptUrl: null }]);
      const { body } = await t.http().get('/v1/bot-cards').set(bearer(owner)).expect(200);
      expect(body.cards).toMatchObject([{ kind: 'proof', entityId: deposit.id, receiptUrl: null }]);
    });
    describe('staff end the appointment in the app', () => {
      const verified = async () => {
        const c = await held();
        await c.says('', null, { file: 'image', phrased: 'תודה! הצוות יבדוק.' });
        const deposit = await t.prisma.deposit.findUniqueOrThrow({ where: { appointmentId: c.appointment.id } });
        await t.http().post(`/v1/bot-cards/proof/${deposit.id}`).set(bearer(owner)).send({ decision: { action: 'verify' } }).expect(204);
        return { c, deposit };
      };
      const depositState = (id: string) => t.prisma.deposit.findUniqueOrThrow({ where: { id } }).then((d) => d.state);

      it('D9: staff cancel: the verified deposit waits to be settled, and the bot never says it was forfeited', async () => {
        const { c, deposit } = await verified();
        const before = sent().length;
        await t.http().patch(`/v1/appointments/${c.appointment.id}`).set(bearer(owner)).send({ status: 'cancelled' }).expect(200);
        expect(await depositState(deposit.id)).toBe('to_settle');
        expect(await t.prisma.notification.count({ where: { title: { contains: 'מקדמה' } } })).toBeGreaterThan(0);
        expect(sent().slice(before).join(' ')).not.toMatch(/חולט|לא תוחזר/);
      });

      it('D10: staff mark the consultation done: the deposit is applied, and counted once', async () => {
        const { c, deposit } = await verified();
        await t.http().patch(`/v1/appointments/${c.appointment.id}`).set(bearer(owner)).send({ status: 'completed' }).expect(200);
        expect(await depositState(deposit.id)).toBe('applied');
        expect(await t.prisma.payment.count({ where: { appointmentId: c.appointment.id, status: 'verified' } })).toBe(1);
      });
    });
  });

  describe('machine 5: waitlist', () => {
    const tenDays = (hour: number) => {
      const d = inDays(10);
      return new Date(d.getFullYear(), d.getMonth(), d.getDate(), hour, 0);
    };
    /** A customer already waiting without an appointment, for the weekday and hours around `start`. */
    const waiting = async (start: Date) => {
      const c = await customer(t, `ממתין ${Math.random()}`);
      const entry = await t.prisma.waitlistEntry.create({
        data: { customerId: c.customer.id, source: 'ai_bot', preferredStaffId: owner.staff.id, wantedStart: start, window: windowAround(start) },
      });
      return { ...c, entry };
    };
    /** Another customer's confirmed appointment on `start`, cancelled through the engine: the slot comes free. */
    const freeUp = async (start: Date) => {
      const other = await confirmedAt(start);
      await t.app.get(BookingEngineService).run((tx, steps) => t.app.get(BookingEngineService).appointment(tx, steps, other.appointment.id, 'cancel_confirmed', 'customer'));
      return other;
    };
    const confirmedAt = async (start: Date) => {
      const c = await customer(t, `תפוס ${Math.random()}`);
      const appointment = await makeAppointment(t, c.customer.id, { staffId: owner.staff.id, startTime: start, durationMinutes: 120, status: 'confirmed', kind: 'consultation' });
      return { ...c, appointment };
    };
    const entryOf = (id: string) => t.prisma.waitlistEntry.findUniqueOrThrow({ where: { id } });
    const lastPrompt = () => t.models.phraserPrompts.at(-1) ?? '';

    it('W1, R36: no alternative suits: the request closes and the customer joins the waitlist, told they are third', async () => {
      const wanted = tenDays(13);
      await waiting(wanted);
      await waiting(wanted);
      await confirmedAt(wanted);
      const c = await customer(t);
      await c.says('רוצה ייעוץ', { intent: 'book', kind: 'consultation' });
      const words = `${dm(wanted)} בשעה 13:00`;
      await c.says(words, { intent: 'propose_slot', slotText: modelSlot(words) });
      expect((await c.question())!).toMatchObject({ kind: 'choose_slot', wanted: wanted.toISOString() });
      expect(lastPrompt()).toContain('רשימת המתנה');
      await c.says('אף אחד לא מתאים, תכניס אותי לרשימת המתנה', { intent: 'waitlist' });
      const entry = await t.prisma.waitlistEntry.findFirstOrThrow({ where: { customerId: c.customer.id } });
      expect(entry).toMatchObject({ status: 'watching', currentAppointmentId: null, preferredStaffId: owner.staff.id });
      expect(entry.window).toMatchObject({ days: [wanted.getDay()], from: '11:00', to: '15:00' });
      expect((await c.request())!.state).toBe('cancelled');
      expect(lastPrompt()).toContain('מקום ברשימה: 3');
      expect(t.bookingTimers.of('expiry_due')).toHaveLength(1);
    });

    it('B-70: the hours the customer said ("בצהריים") are the window, not two hours around one start', async () => {
      const wanted = tenDays(13);
      await confirmedAt(wanted);
      const c = await customer(t);
      await c.says('רוצה ייעוץ', { intent: 'book', kind: 'consultation' });
      const words = `${dm(wanted)} בשעה 13:00`;
      await c.says(words, { intent: 'propose_slot', slotText: modelSlot(words) });
      await c.says('תכניס אותי לרשימה לאותו יום בצהריים', { intent: 'waitlist', slotText: modelSlot(`${dm(wanted)} בצהריים`) });
      const entry = await t.prisma.waitlistEntry.findFirstOrThrow({ where: { customerId: c.customer.id } });
      expect(entry.window).toMatchObject({ days: [wanted.getDay()], from: '12:00', to: '15:00' });
    });

    it('W2: asking the place in line tells the current place', async () => {
      const wanted = tenDays(13);
      const first = await waiting(wanted);
      const me = await waiting(wanted);
      await me.says('באיזה מקום אני ברשימה?', { intent: 'waitlist' });
      expect(lastPrompt()).toContain('מקום ברשימה: 2');
      await t.prisma.waitlistEntry.update({ where: { id: first.entry.id }, data: { status: 'cancelled' } });
      await me.says('ועכשיו?', { intent: 'waitlist' });
      expect(lastPrompt()).toContain('מקום ברשימה: 1');
    });

    it('R35, W4: with an appointment the entry is on the wanted slot; taking it moves the appointment there', async () => {
      const wanted = tenDays(10);
      // The appointment at 16:00 that day, whatever the time now (at 10 days + 6 hours it overlapped 10:00 at night).
      const c = await confirmedIn((tenDays(16).getTime() - Date.now()) / 3_600_000);
      await c.says('אבל הייתי מעדיף את 10:00 באותו יום', { intent: 'waitlist', slotText: modelSlot(`${dm(wanted)} בשעה 10:00`) });
      const entry = await t.prisma.waitlistEntry.findFirstOrThrow({ where: { customerId: c.customer.id } });
      expect(entry).toMatchObject({ currentAppointmentId: c.appointment.id, wantedStart: wanted, window: null });
      await freeUp(wanted);
      expect((await entryOf(entry.id)).status).toBe('offered');
      expect((await c.question())!.kind).toBe('waitlist_offer');
      await c.says('כן');
      const moved = await t.prisma.appointment.findUniqueOrThrow({ where: { id: c.appointment.id } });
      expect(moved).toMatchObject({ status: 'cancelled', cancelledBy: 'moved' });
      const now = await t.prisma.appointment.findFirstOrThrow({ where: { customerId: c.customer.id, status: { not: 'cancelled' } } });
      expect(now.startTime).toEqual(wanted);
      expect(now.projectId).toBe(moved.projectId);
      expect((await entryOf(entry.id)).status).toBe('customer_accepted');
    });

    it('C1, C2 (live test): "yes, and add me to the list for 14:00" while confirming 16:00 keeps 16:00 and waits for 14:00 that day', async () => {
      const slot = tenDays(16);
      const c = await customer(t);
      await c.says('רוצה ייעוץ', { intent: 'book', kind: 'consultation' });
      const words = `${dm(slot)} בשעה 16:00`;
      await c.says(words, { intent: 'propose_slot', slotText: modelSlot(words) });
      expect((await c.request())!.state).toBe('confirming_slot');
      await c.says('כן, ותוסיף אותי לרשימה ל־14:00', { intent: 'waitlist', slotText: '14:00' });
      expect((await c.request())!).toMatchObject({ state: 'confirming_slot', proposedStart: slot });
      const entry = await t.prisma.waitlistEntry.findFirstOrThrow({ where: { customerId: c.customer.id } });
      expect(entry).toMatchObject({ wantedStart: tenDays(14), window: null });
      expect((await c.question())!.kind).toBe('confirm_slot');
    });

    it('W3, W5: a freed slot is offered to the first in line and held for them; taking it opens a request at confirming', async () => {
      const slot = tenDays(13);
      const first = await waiting(slot);
      const second = await waiting(slot);
      t.whatsapp.sentText.length = 0;
      await freeUp(slot);
      expect((await entryOf(first.entry.id)).status).toBe('offered');
      expect((await entryOf(second.entry.id)).status).toBe('watching');
      expect(t.whatsapp.sentText.map((m) => m.to)).toEqual([first.customer.phone]);
      expect(lastPrompt()).toContain(dm(slot));
      expect(t.bookingTimers.of('offer_timer_due')).toHaveLength(1);
      // Held for the offer: another customer asking for it hears it is taken.
      const other = await customer(t, 'אחר');
      await other.says('רוצה ייעוץ', { intent: 'book', kind: 'consultation' });
      const words = `${dm(slot)} בשעה 13:00`;
      await other.says(words, { intent: 'propose_slot', slotText: modelSlot(words) });
      expect((await other.request())!.state).toBe('choosing_slot');
      await first.says('כן');
      expect(await first.request()).toMatchObject({ state: 'confirming_slot', proposedStart: slot, staffId: owner.staff.id });
      expect((await first.question())!.kind).toBe('confirm_slot');
    });

    it('W3: a slot staff free by cancelling in the app is offered too', async () => {
      const slot = tenDays(13);
      const first = await waiting(slot);
      const other = await confirmedAt(slot);
      t.whatsapp.sentText.length = 0;
      await t.http().patch(`/v1/appointments/${other.appointment.id}`).set(bearer(owner)).send({ status: 'cancelled' }).expect(200);
      expect((await entryOf(first.entry.id)).status).toBe('offered');
      // The offer to the first in line, and the studio's apology to whoever was cancelled (A20).
      expect(new Set(t.whatsapp.sentText.map((m) => m.to))).toEqual(new Set([first.customer.phone, other.customer.phone]));
    });

    it('W6: a refused offer leaves the list and passes to the next one', async () => {
      const slot = tenDays(13);
      const first = await waiting(slot);
      const second = await waiting(slot);
      await freeUp(slot);
      t.models.phraserPrompts.length = 0;
      await first.says('לא');
      expect((await entryOf(first.entry.id)).status).toBe('customer_declined');
      expect((await entryOf(second.entry.id)).status).toBe('offered');
      // BC-163: the no is answered as a no (off the list, welcome to ask again), never with "I did not understand".
      expect(t.models.phraserPrompts.some((p) => p.includes('כבר לא ברשימת ההמתנה'))).toBe(true);
      expect(t.models.phraserPrompts.some((p) => p.includes('לא בטוח שהבנת'))).toBe(false);
      expect(await first.question()).toBeNull();
    });

    it('W7, W8, W9: an unanswered offer passes on and never comes back; two unanswered offers end the entry', async () => {
      const slot = tenDays(13);
      const first = await waiting(slot);
      const second = await waiting(slot);
      await freeUp(slot);
      await fire(t.bookingTimers.of('offer_timer_due')[0]!);
      expect((await entryOf(first.entry.id))).toMatchObject({ status: 'watching', lapsedOffers: 1 });
      expect((await entryOf(second.entry.id)).status).toBe('offered');
      // The second lets it lapse too: no one is left for this slot, and it is free for everyone again (W9).
      await fire(t.bookingTimers.of('offer_timer_due')[1]!);
      expect((await entryOf(first.entry.id)).status).toBe('watching');
      expect((await entryOf(second.entry.id)).status).toBe('watching');
      const later = tenDays(14);
      await freeUp(later);
      expect((await entryOf(first.entry.id)).status).toBe('offered');
      t.whatsapp.sentText.length = 0;
      await fire(t.bookingTimers.of('offer_timer_due')[2]!);
      expect((await entryOf(first.entry.id)).status).toBe('cancelled');
      expect(t.whatsapp.sentText.map((m) => m.to)).toContain(first.customer.phone);
    });

    it('W10: an entry with no appointment ends after the expiry days, or once the time it waits for passed, with a message', async () => {
      await t.app.get(SettingsService).update({ waitlistExpiryDays: 5 });
      const wanted = tenDays(13);
      await confirmedAt(wanted);
      const c = await customer(t);
      await c.says('רוצה ייעוץ', { intent: 'book', kind: 'consultation' });
      await c.says(`${dm(wanted)} בשעה 13:00`, { intent: 'propose_slot', slotText: modelSlot(`${dm(wanted)} בשעה 13:00`) });
      await c.says('רשימת המתנה', { intent: 'waitlist' });
      const [expiry] = t.bookingTimers.of('expiry_due');
      expect(Math.round((new Date(expiry!.at).getTime() - Date.now()) / 3_600_000)).toBe(5 * 24);
      t.whatsapp.sentText.length = 0;
      await fire(expiry!);
      expect((await t.prisma.waitlistEntry.findFirstOrThrow({ where: { customerId: c.customer.id } })).status).toBe('expired');
      expect(t.whatsapp.sentText).toHaveLength(1);
    });

    it('W11: every live entry is shown to staff, in line order', async () => {
      const slot = tenDays(13);
      const a = await waiting(slot);
      await waiting(slot);
      const res = await t.http().get('/v1/waitlist').set(bearer(owner)).expect(200);
      expect(res.body.entries.map((e: { place: number }) => e.place)).toEqual([1, 2]);
      expect(res.body.entries[0]).toMatchObject({ customerId: a.customer.id, status: 'watching', artistName: 'רואי', wantedStart: slot.toISOString() });
    });

    it('BC-150: an entry carries what it links to: the conversation, the artist, the appointment it would move and the piece', async () => {
      const wanted = tenDays(10);
      const c = await confirmedIn((tenDays(16).getTime() - Date.now()) / 3_600_000);
      await t.prisma.project.update({ where: { id: c.appointment.projectId }, data: { title: 'שרוול יפני' } });
      await c.says('אבל הייתי מעדיף את 10:00 באותו יום', { intent: 'waitlist', slotText: modelSlot(`${dm(wanted)} בשעה 10:00`) });
      const alone = await waiting(tenDays(13));
      const talkedAbout = await makeProject(t, alone.customer.id, { title: 'ענף זית' });
      await t.prisma.conversation.update({ where: { id: alone.conversation.id }, data: { activeProjectId: talkedAbout.id } });
      const { body } = await t.http().get('/v1/waitlist').set(bearer(owner)).expect(200);
      expect(body.entries[0]).toMatchObject({
        conversationId: c.conversation.id,
        artistId: owner.staff.id,
        currentAppointmentId: c.appointment.id,
        projectId: c.appointment.projectId,
        projectTitle: 'שרוול יפני',
      });
      expect(body.entries[1]).toMatchObject({ conversationId: alone.conversation.id, artistId: owner.staff.id, currentAppointmentId: null, projectId: talkedAbout.id, projectTitle: 'ענף זית' });
    });

    it('BC-151: staff take an entry off the list: the customer hears nothing, and a slot it was offered passes on', async () => {
      const slot = tenDays(13);
      const first = await waiting(slot);
      const second = await waiting(slot);
      await freeUp(slot);
      expect((await entryOf(first.entry.id)).status).toBe('offered');
      t.whatsapp.sentText.length = 0;
      await t.http().delete(`/v1/waitlist/${first.entry.id}`).set(bearer(owner)).expect(204);
      expect((await entryOf(first.entry.id)).status).toBe('cancelled');
      expect((await entryOf(second.entry.id)).status).toBe('offered');
      expect(t.whatsapp.sentText.map((m) => m.to)).toEqual([second.customer.phone]);
      const left = await t.prisma.stateTransition.findFirstOrThrow({ where: { entity: 'waitlist', entityId: first.entry.id, event: 'left' } });
      expect(left.actor).toBe(`staff:${owner.staff.id}`);
      const { body } = await t.http().get('/v1/waitlist').set(bearer(owner)).expect(200);
      expect(body.entries.map((e: { id: string }) => e.id)).toEqual([second.entry.id]);
      const again = await t.http().delete(`/v1/waitlist/${first.entry.id}`).set(bearer(owner)).expect(409);
      expect(again.body.code).toBe('waitlist_entry_not_waiting');
      const unknown = await t.http().delete('/v1/waitlist/nobody').set(bearer(owner)).expect(404);
      expect(unknown.body.code).toBe('waitlist_entry_not_found');
    });
  });

  describe('machine 6: control', () => {
    it('C2: when staff control the conversation the bot does not answer', async () => {
      const c = await customer(t);
      await t.prisma.conversation.update({ where: { id: c.conversation.id }, data: { control: 'staff' } });
      const { outcome } = await c.says('היי', { intent: 'greeting' });
      expect(outcome).toEqual({ ran: false, reason: 'not_bot' });
      expect(t.whatsapp.sentText).toEqual([]);
    });

    it('C7: at level supervised a phrased reply is a draft and nothing goes out', async () => {
      await t.app.get(SettingsService).update({ botLevel: 'supervised' });
      const c = await customer(t);
      const { reply } = await c.says('היי', { intent: 'greeting' }, { phrased: 'היי! איך אפשר לעזור?' });
      expect(reply).toBe('היי! איך אפשר לעזור?');
      expect(t.whatsapp.sentText).toEqual([]);
      const { body } = await t.http().get(`/v1/conversations/${c.conversation.id}/bot-draft`).set(bearer(owner)).expect(200);
      expect(body.draft).toMatchObject({ text: 'היי! איך אפשר לעזור?' });
    });

    it('C9: at level off the bot does not answer', async () => {
      await t.app.get(SettingsService).update({ botLevel: 'off' });
      const c = await customer(t);
      const { outcome } = await c.says('היי', { intent: 'greeting' });
      expect(outcome).toEqual({ ran: false, reason: 'not_bot' });
    });

    it('C10: the conversation level wins over the studio level', async () => {
      const c = await customer(t);
      await t.http().put(`/v1/conversations/${c.conversation.id}/bot-level`).set(bearer(owner)).send({ level: 'supervised' }).expect(200);
      await c.says('היי', { intent: 'greeting' }, { phrased: 'היי!' });
      expect(t.whatsapp.sentText).toEqual([]);
    });

    it('C3, B-87: the customer waits through hours of staff silence: a push to staff, never back to the bot by itself', async () => {
      const c = await customer(t);
      await t.prisma.conversation.update({ where: { id: c.conversation.id }, data: { whatsappWindowExpiresAt: new Date(Date.now() + 3_600_000) } });
      await t.http().post(`/v1/conversations/${c.conversation.id}/messages`).set(bearer(owner)).send({ body: 'היי, כאן רואי' }).expect(201);
      // B-87: staff wrote last, so nobody is waiting: no reminder.
      const [first] = t.bookingTimers.of('staff_idle_due');
      expect(await fire(first!)).toBe('stale');
      await new Promise((r) => setTimeout(r, 1_100));
      await c.says('אז מה עם התור?', { intent: 'status' });
      await t.app.get(TimerScheduler).remindStaff(c.conversation.id);
      const idle = t.bookingTimers.of('staff_idle_due').at(-1);
      expect(await fire(idle!)).toBe('fired');
      expect((await conversationOf(c.conversation.id)).control).toBe('staff');
      expect(await t.prisma.notification.findMany({ where: { title: 'תזכורת: שיחה מחכה' } })).toMatchObject([{ link: `/conversations/${c.conversation.id}` }]);
    });
    it('C1: a staff member writing in the app takes the conversation', async () => {
      const c = await customer(t);
      await t.prisma.conversation.update({ where: { id: c.conversation.id }, data: { whatsappWindowExpiresAt: new Date(Date.now() + 3_600_000) } });
      await t.http().post(`/v1/conversations/${c.conversation.id}/messages`).set(bearer(owner)).send({ body: 'היי, כאן רואי' }).expect(201);
      expect((await conversationOf(c.conversation.id)).control).toBe('staff');
    });

    it('C4: given back with the customer unanswered, the bot answers', async () => {
      const c = await customer(t);
      await t.prisma.conversation.update({ where: { id: c.conversation.id }, data: { whatsappWindowExpiresAt: new Date(Date.now() + 3_600_000) } });
      await t.http().post(`/v1/conversations/${c.conversation.id}/take-over`).set(bearer(owner)).expect((r) => expect(r.status).toBeLessThan(300));
      const { outcome } = await c.says('רוצה ייעוץ', { intent: 'book', kind: 'consultation' });
      expect(outcome).toEqual({ ran: false, reason: 'not_bot' });
      t.models.interpretations.push({ ...(await import('../src/flows/booking-engine/interpret/interpretation.rules.js')).NOT_UNDERSTOOD, confidence: 'high', intent: 'book', kind: 'consultation' });
      t.models.phrasings.push('בשמחה! מתי נוח לך?');
      await t.http().post(`/v1/conversations/${c.conversation.id}/resume-bot`).set(bearer(owner)).send({}).expect(200);
      expect((await conversationOf(c.conversation.id)).control).toBe('bot');
      expect(sent()).toEqual(['בשמחה! מתי נוח לך?']);
    });

    it('C5: given back with everything answered, the bot stays silent', async () => {
      const c = await customer(t);
      await t.prisma.conversation.update({ where: { id: c.conversation.id }, data: { whatsappWindowExpiresAt: new Date(Date.now() + 3_600_000) } });
      await c.says('היי', { intent: 'greeting' }, { phrased: 'היי!' });
      await t.http().post(`/v1/conversations/${c.conversation.id}/messages`).set(bearer(owner)).send({ body: 'כאן רואי, איך אפשר לעזור?' }).expect(201);
      const before = sent().length;
      await t.http().post(`/v1/conversations/${c.conversation.id}/resume-bot`).set(bearer(owner)).send({}).expect(200);
      expect((await conversationOf(c.conversation.id)).control).toBe('bot');
      expect(sent()).toHaveLength(before);
    });
    it('B-30: given back with a question still open, the bot asks it again', async () => {
      const c = await customer(t);
      await t.prisma.conversation.update({ where: { id: c.conversation.id }, data: { whatsappWindowExpiresAt: new Date(Date.now() + 3_600_000) } });
      await c.says('רוצה ייעוץ', { intent: 'book', kind: 'consultation' }, { phrased: 'מתי נוח לך?' });
      const words = `${dm(inDays(10))} בשעה 10:00`;
      await c.says(words, { intent: 'propose_slot', slotText: modelSlot(words) });
      expect((await c.question())!.kind).toBe('confirm_slot');
      await t.http().post(`/v1/conversations/${c.conversation.id}/messages`).set(bearer(owner)).send({ body: 'כאן רואי, רגע בודק' }).expect(201);
      const before = sent().length;
      t.models.phrasings.push('אז נשאר רק לאשר את המועד, מתאים לך?');
      await t.http().post(`/v1/conversations/${c.conversation.id}/resume-bot`).set(bearer(owner)).send({}).expect(200);
      expect(sent().slice(before)).toEqual(['אז נשאר רק לאשר את המועד, מתאים לך?']);
    });

    it('B-31: staff writing while the turn runs: the bot does not send over them', async () => {
      const c = await customer(t);
      await t.prisma.conversation.update({ where: { id: c.conversation.id }, data: { whatsappWindowExpiresAt: new Date(Date.now() + 3_600_000) } });
      const before = sent().length;
      t.models.duringPhrase = async () => {
        await t.prisma.message.create({
          data: { conversationId: c.conversation.id, whatsappMessageId: 'wamid.staff.race', direction: 'outbound', senderType: 'staff', type: 'text', body: 'כאן רואי', status: 'sent', seen: true, timestamp: new Date() },
        });
      };
      await c.says('היי', { intent: 'greeting' }, { phrased: 'היי!' });
      expect(sent()).toHaveLength(before);
    });

    it('C8: at supervised, a reply of studio texts only (the slot confirmation) goes out by itself', async () => {
      await t.app.get(SettingsService).update({ botLevel: 'supervised' });
      const c = await customer(t);
      await c.says('רוצה ייעוץ', { intent: 'book', kind: 'consultation' }, { phrased: 'מתי נוח לך?' });
      expect(t.whatsapp.sentText).toEqual([]);
      const d = inDays(10);
      const words = `${dm(d)} בשעה 10:00`;
      await c.says(words, { intent: 'propose_slot', slotText: modelSlot(words) });
      expect(sent()).toHaveLength(1);
      expect(sent()[0]).toContain('מתאים לך?');
    });
    describe('C11, B-60: pause until a time and block', () => {
      const pause = (id: string, until: Date) =>
        t.http().post(`/v1/conversations/${id}/pause`).set(bearer(owner)).send({ until: until.toISOString() });
      const opened = async () => {
        const c = await customer(t);
        await t.prisma.conversation.update({ where: { id: c.conversation.id }, data: { whatsappWindowExpiresAt: new Date(Date.now() + 3_600_000) } });
        return c;
      };

      it('paused: the bot is silent, staff may write, and at the end the bot answers what was left', async () => {
        const c = await opened();
        const until = new Date(Date.now() + 2 * 3_600_000);
        await pause(c.conversation.id, until).expect(200);
        expect(await conversationOf(c.conversation.id)).toMatchObject({ control: 'paused', pausedUntil: until });
        const { body } = await t.http().get('/v1/conversations').set(bearer(owner)).expect(200);
        expect(body.find((x: { id: string }) => x.id === c.conversation.id)).toMatchObject({ control: 'paused', pausedUntil: until.toISOString() });
        await t.http().post(`/v1/conversations/${c.conversation.id}/messages`).set(bearer(owner)).send({ body: 'כאן רואי' }).expect(201);
        expect((await conversationOf(c.conversation.id)).control).toBe('paused');
        await new Promise((r) => setTimeout(r, 20));
        const { outcome } = await c.says('רוצה ייעוץ', { intent: 'book', kind: 'consultation' });
        expect(outcome).toEqual({ ran: false, reason: 'not_bot' });
        expect(sent()).toEqual(['כאן רואי']);

        const job = t.bookingTimers.of('pause_ended').at(-1)!;
        expect(new Date(job.at)).toEqual(until);
        t.models.interpretations.push({ ...(await import('../src/flows/booking-engine/interpret/interpretation.rules.js')).NOT_UNDERSTOOD, confidence: 'high', intent: 'book', kind: 'consultation' });
        t.models.phrasings.push('בשמחה! מתי נוח לך?');
        await t.app.get(BookingTimerWorker).process({ data: job });
        expect(await conversationOf(c.conversation.id)).toMatchObject({ control: 'bot', pausedUntil: null });
        expect(sent()).toEqual(['כאן רואי', 'בשמחה! מתי נוח לך?']);
      });

      it('paused: no timer message goes out', async () => {
        const c = await opened();
        await pause(c.conversation.id, new Date(Date.now() + 3_600_000)).expect(200);
        t.models.phrasings.push('היי, עדיין מחפשים מועד?');
        await t.app.get(CustomerTeller).tell([{ entity: 'booking_requests', id: 'r1', event: 'nudge_due', from: 'choosing_slot', to: 'choosing_slot', effects: ['send_nudge'] }], 'timer', c.customer.id);
        expect(sent()).toEqual([]);
        t.models.phrasings = [];
      });

      it('a new pause time makes the old end stale; back to the bot ends it early', async () => {
        const c = await opened();
        await pause(c.conversation.id, new Date(Date.now() + 3_600_000)).expect(200);
        const first = t.bookingTimers.of('pause_ended').at(-1)!;
        await pause(c.conversation.id, new Date(Date.now() + 5 * 3_600_000)).expect(200);
        expect(t.bookingTimers.of('pause_ended')).toHaveLength(2);
        expect(await fire(first)).toBe('stale');
        expect((await conversationOf(c.conversation.id)).control).toBe('paused');
        await t.http().post(`/v1/conversations/${c.conversation.id}/resume-bot`).set(bearer(owner)).send({ triggerTurn: false }).expect(200);
        expect(await conversationOf(c.conversation.id)).toMatchObject({ control: 'bot', pausedUntil: null });
        expect(await fire(t.bookingTimers.of('pause_ended').at(-1)!)).toBe('stale');
      });

      it('a pause must end in the future', async () => {
        const c = await opened();
        const { body } = await pause(c.conversation.id, new Date(Date.now() - 60_000)).expect(400);
        expect(body.code).toBe('pause_in_past');
      });

      it('blocked: the bot never answers, take-over and pause are refused, until unblocked', async () => {
        const c = await opened();
        const id = c.conversation.id;
        await t.http().post(`/v1/conversations/${id}/block`).set(bearer(owner)).expect(200);
        expect((await conversationOf(id)).control).toBe('blocked');
        const { outcome } = await c.says('היי', { intent: 'greeting' });
        expect(outcome).toEqual({ ran: false, reason: 'not_bot' });
        expect((await t.http().post(`/v1/conversations/${id}/take-over`).set(bearer(owner)).expect(409)).body.code).toBe('conversation_blocked');
        expect((await t.http().post(`/v1/conversations/${id}/resume-bot`).set(bearer(owner)).send({ triggerTurn: false }).expect(409)).body.code).toBe('conversation_blocked');
        expect((await pause(id, new Date(Date.now() + 3_600_000)).expect(409)).body.code).toBe('conversation_blocked');
        await t.http().post(`/v1/conversations/${id}/messages`).set(bearer(owner)).send({ body: 'כאן רואי' }).expect(201);
        expect((await conversationOf(id)).control).toBe('blocked');
        await t.http().post(`/v1/conversations/${id}/unblock`).set(bearer(owner)).expect(200);
        expect((await conversationOf(id)).control).toBe('bot');
        await c.says('היי', { intent: 'greeting' }, { phrased: 'היי!' });
        expect(sent()).toEqual(['כאן רואי', 'היי!']);
      });
    });
  });
});
