import { SettingsService } from '../src/domain/settings/settings.service.js';
import { BookingEngineService } from '../src/flows/booking-engine/booking-engine.service.js';
import { CustomerTeller } from '../src/flows/booking-engine/reply/teller.service.js';
import type { TimerJob } from '../src/flows/booking-engine/timers/timer.rules.js';
import { customer, dm, engineStudio } from './helpers/acceptance.js';
import { inDays } from './helpers/dates.js';
import { makeAppointment } from './helpers/factories.js';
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
    await c.says(words, { intent: 'propose_slot', slotText: words });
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

    it('A17: with two future appointments, "I need to cancel" asks which, as a numbered list, and cancels nothing', async () => {
      const c = await confirmedIn(5 * 24);
      await makeAppointment(t, c.customer.id, { staffId: owner.staff.id, startTime: inDays(12), durationMinutes: 120, status: 'confirmed' });
      const { reply } = await c.says('אני צריך לבטל', { intent: 'cancel' });
      expect((await c.question())!.kind).toBe('choose_target');
      expect(reply).toMatch(/1\..*\n2\./s);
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
      await c.says(words, { intent: 'propose_slot', slotText: words });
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
      await c.says(words, { intent: 'propose_slot', slotText: words });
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
      expect((await t.prisma.appointment.findUniqueOrThrow({ where: { id: c.appointment.id } })).status).toBe('confirmed');
      expect((await c.request())!.state).toBe('cancelled');
    });
    it.todo('A9: the confirmed text also carries the address and the instructions');
    it('A10: a confirmed appointment gets its reminder as the studio text', async () => {
      await t.app.get(SettingsService).update({ depositConsultation: null });
      const c = await customer(t);
      await t.prisma.customer.update({ where: { id: c.customer.id }, data: { healthDeclarationSigned: true, healthDeclarationDate: new Date() } });
      const d = inDays(10);
      const words = `${dm(d)} בשעה 10:00`;
      await c.says('רוצה ייעוץ', { intent: 'book', kind: 'consultation' });
      await c.says(words, { intent: 'propose_slot', slotText: words });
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
      await c.says(words, { intent: 'propose_slot', slotText: words });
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
      expect(reply).toMatch(/1\..*\n2\./s);
      await c.says('2');
      expect(await c.question()).toMatchObject({ kind: 'confirm_cancel', purpose: 'reschedule' });
      expect((await t.prisma.appointment.findUniqueOrThrow({ where: { id: c.appointment.id } })).status).toBe('confirmed');
    });
    it.todo('A19: in a joint booking only the one who cancels is cancelled');
    it.todo('A20: the studio cancels: apology and slots; asking to cancel then goes to staff');
    it.todo('A22-A25: review request and next-session offer after completion');
    it.todo('A26: cancelling the next session keeps the project open, waiting to be booked');
    it('A27: after the end, not marked: staff are told, nothing moves by itself', async () => {
      await t.app.get(SettingsService).update({ depositConsultation: null });
      const c = await customer(t);
      await t.prisma.customer.update({ where: { id: c.customer.id }, data: { healthDeclarationSigned: true, healthDeclarationDate: new Date() } });
      const d = inDays(10);
      const words = `${dm(d)} בשעה 10:00`;
      await c.says('רוצה ייעוץ', { intent: 'book', kind: 'consultation' });
      await c.says(words, { intent: 'propose_slot', slotText: words });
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

    it.todo('H1: a form still valid is not asked again, and the bot says until when');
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
    it.todo('H4-H8: form webhook outcomes (signed, flagged, staff talk, staff reject with refund)');
    it.todo('H10: a form after the hold expired is kept on the customer for the next appointment');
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

    it.todo('D8: staff mark a file "not a payment": it is kept as a reference');
    it.todo('D2: "I paid" without a photo: a card for staff and an offer to send a photo');
    it.todo('D9, D10: settling and offsetting a verified deposit');
  });

  describe('machine 5: waitlist', () => {
    it.todo('W1, W2: joining and asking tells the place in line');
    it.todo('W3-W9: a freed slot is offered in order, held for the offer time, and passed on');
    it.todo('W10: an entry with no appointment ends after 30 days with a message');
    it.todo('W11: every entry is shown to staff in the app');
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

    it.todo('C3: hours of staff silence: a push to staff, never back to the bot by itself');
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
    it('C8: at supervised, a reply of studio texts only (the slot confirmation) goes out by itself', async () => {
      await t.app.get(SettingsService).update({ botLevel: 'supervised' });
      const c = await customer(t);
      await c.says('רוצה ייעוץ', { intent: 'book', kind: 'consultation' }, { phrased: 'מתי נוח לך?' });
      expect(t.whatsapp.sentText).toEqual([]);
      const d = inDays(10);
      const words = `${dm(d)} בשעה 10:00`;
      await c.says(words, { intent: 'propose_slot', slotText: words });
      expect(sent()).toHaveLength(1);
      expect(sent()[0]).toContain('מאשר/ת?');
    });
    it.todo('C11: paused until 20.12: no messages or reminders until then');
  });
});
