import { SettingsService } from '../src/domain/settings/settings.service.js';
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

    it.todo('A2: held, form not signed, a question that is not in the FAQ: "sign the form to go on" with the link (the gate)');
    it.todo('A3, A4: hold reminders at 12 and 20 hours, and the expiry message (timer messages to the customer are not sent yet)');
    it.todo('A8, A15, A16: moving a held or confirmed appointment carries the form and the deposit to the new request');
    it.todo('A9: one fixed text with all the details, the address and the instructions when confirmed');
    it.todo('A10, A11: reminders 3 days and one day before at 10:00');
    it.todo('A12: "I can\'t make it" asks: cancel or move?');
    it.todo('A19: in a joint booking only the one who cancels is cancelled');
    it.todo('A20: the studio cancels: apology and slots; asking to cancel then goes to staff');
    it.todo('A22-A25: review request and next-session offer after completion');
    it.todo('A26: cancelling the next session keeps the project open, waiting to be booked');
    it.todo('A27: two hours after the end, not marked: staff are told');
  });

  describe('machine 3: health form', () => {
    it('H9: a medical question is not answered by the bot: staff get it', async () => {
      const c = await held();
      await c.says('אני על אנטיביוטיקה, זה בסדר?', { intent: 'medical' });
      expect((await conversationOf(c.conversation.id)).control).toBe('staff');
    });

    it.todo('H1: a form still valid is not asked again, and the bot says until when');
    it.todo('H2: a photo or document never signs the form');
    it.todo('H3: "I signed" with no form: "not received yet" and the link again');
    it.todo('H4-H8: form webhook outcomes (signed, flagged, staff talk, staff reject with refund)');
    it.todo('H10: a form after the hold expired is kept on the customer for the next appointment');
  });

  describe('machine 4: deposit', () => {
    it.todo('D1, D3, D8: any photo or file is a possible proof: a card for staff and "the team is checking"');
    it.todo('D2: "I paid" without a photo: a card for staff and an offer to send a photo');
    it.todo('D4: after a proof, "did it go through?" is answered "being checked", never "yes"');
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
    it.todo('C5: given back with everything answered, the bot stays silent');
    it.todo('C6: reminders go out while staff control the conversation');
    it.todo('C8: at supervised, a fixed studio text (booking confirmed) goes out by itself');
    it.todo('C11: paused until 20.12: no messages or reminders until then');
  });
});
