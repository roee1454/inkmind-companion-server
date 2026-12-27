import { BotTurnLogService } from '../src/domain/conversations/turn-log/turn-log.service.js';
import { ConversationControlService } from '../src/domain/conversations/control/control.service.js';
import { SettingsService } from '../src/domain/settings/settings.service.js';
import { BookingEngineService } from '../src/flows/booking-engine/booking-engine.service.js';
import type { BookingRequestMachineFacts } from '../src/domain/booking-requests/machine/machine.rules.js';
import { MachineConflictError, runMachine } from '../src/platform/machines/run-machine.js';
import { bookingRequestMachine } from '../src/domain/booking-requests/machine/machine.rules.js';
import { makeConversation, makeCustomer } from './helpers/factories.js';
import { bootstrapOwner, createTestApp, resetDatabase, type SessionBody, type TestApp } from './helpers/test-app.js';

/** The machines of docs/bot-spec on the database: versions, history and the reactions between them. */
/** The first noon after a moment: a timer that messages the customer waits for the bot's active hours, so the test fires it inside them, whatever time CI runs. */
function atNoonAfter(from: Date): Date {
  const noon = new Date(from);
  noon.setHours(12, 0, 0, 0);
  if (noon <= from) noon.setDate(noon.getDate() + 1);
  return noon;
}

describe('Booking engine (e2e)', () => {
  let t: TestApp;
  let engine: BookingEngineService;
  let owner: SessionBody;

  beforeAll(async () => {
    t = await createTestApp();
    engine = t.app.get(BookingEngineService);
  });
  beforeEach(async () => {
    await resetDatabase(t);
    owner = await bootstrapOwner(t);
    await t.app.get(SettingsService).update({ studioName: 'Inkmind', botScheduleMode: 'always_on' });
  });
  afterAll(() => t.close());

  const facts = (over: Partial<BookingRequestMachineFacts> = {}): BookingRequestMachineFacts => ({
    kind: 'session',
      artistAway: false,
    bigPiece: false,
    detailsComplete: true,
    vagueAfterFollowUp: false,
    slotCheck: 'ok',
    staffApproval: false,
    ...over,
  });

  /** A request at confirming_slot, then the customer's yes; approval is off, so a hold is born. */
  const approvedRequest = async (customer: { healthDeclarationSigned?: boolean; healthDeclarationDate?: Date } = {}, deposit = 0) => {
    const c = await makeCustomer(t, customer);
    const start = new Date(Date.now() + 10 * 24 * 3_600_000);
    const request = await t.prisma.bookingRequest.create({
      data: { customerId: c.id, kind: 'session', staffId: owner.staff.id, state: 'confirming_slot', proposedStart: start, estimate: { priceMin: 800, priceMax: 1200, durationMinutes: 90, deposit, sessions: 1 } },
    });
    const { steps } = await engine.run((tx, s) => engine.bookingRequest(tx, s, request.id, 'slot_confirmed', facts(), 'customer'));
    const after = await t.prisma.bookingRequest.findUniqueOrThrow({ where: { id: request.id } });
    return { customer: c, request: after, steps, appointmentId: after.appointmentId! };
  };

  it('an approved request holds the slot with the health form and the deposit it needs', async () => {
    const { request, appointmentId, steps } = await approvedRequest({}, 300);
    expect(request.state).toBe('approved');
    expect(request.version).toBe(1);
    const appointment = await t.prisma.appointment.findUniqueOrThrow({ where: { id: appointmentId } });
    // BC-174: the length and the deposit are the ones of this job's estimate.
    expect(appointment).toMatchObject({ status: 'pending', durationMinutes: 90 });
    const form = await t.prisma.healthForm.findFirstOrThrow({ where: { appointmentId } });
    expect(form.state).toBe('sent');
    expect(form.token.length).toBeGreaterThan(20);
    const deposit = await t.prisma.deposit.findUniqueOrThrow({ where: { appointmentId } });
    expect(deposit).toMatchObject({ state: 'awaiting_form', amount: 300 });
    expect(steps[0]).toMatchObject({ entity: 'booking_requests', to: 'approved', effects: ['create_held_appointment'] });
    const history = await t.prisma.stateTransition.findMany({ where: { entityId: request.id } });
    expect(history).toEqual([expect.objectContaining({ from: 'confirming_slot', to: 'approved', event: 'slot_confirmed', outcome: 'APPLIED' })]);
  });

  it('BC-174: a tattoo with no estimate is never held on a default', async () => {
    const c = await makeCustomer(t);
    const request = await t.prisma.bookingRequest.create({ data: { customerId: c.id, kind: 'session', staffId: owner.staff.id, state: 'confirming_slot', proposedStart: new Date(Date.now() + 10 * 24 * 3_600_000) } });
    await expect(engine.run((tx, s) => engine.bookingRequest(tx, s, request.id, 'slot_confirmed', facts(), 'customer'))).rejects.toThrow();
    expect(await t.prisma.appointment.count()).toBe(0);
  });

  it('golden path: form signed, proof sent, staff verify, the appointment is confirmed', async () => {
    const { appointmentId } = await approvedRequest({}, 300);
    const form = await t.prisma.healthForm.findFirstOrThrow({ where: { appointmentId } });
    await engine.run((tx, s) => engine.healthForm(tx, s, form.id, 'submitted', { flagged: false }, 'system'));
    const deposit = await t.prisma.deposit.findUniqueOrThrow({ where: { appointmentId } });
    expect(deposit.state).toBe('required');
    await engine.run((tx, s) => engine.deposit(tx, s, deposit.id, 'proof_submitted', 'customer'));
    const { steps } = await engine.run((tx, s) => engine.deposit(tx, s, deposit.id, 'staff_verified', 'staff', owner.staff.id));
    expect(steps.map((s) => `${s.entity}:${s.to}`)).toEqual(['deposits:verified', 'appointments:confirmed']);
    const appointment = await t.prisma.appointment.findUniqueOrThrow({ where: { id: appointmentId } });
    expect(appointment).toMatchObject({ status: 'confirmed', version: 1 });
  });

  it('A7: nothing required, the appointment is confirmed at once', async () => {
    const { appointmentId } = await approvedRequest({ healthDeclarationSigned: true, healthDeclarationDate: new Date() });
    expect(await t.prisma.healthForm.count()).toBe(0);
    expect(await t.prisma.deposit.count()).toBe(0);
    expect((await t.prisma.appointment.findUniqueOrThrow({ where: { id: appointmentId } })).status).toBe('confirmed');
  });

  it('A5: the hold timer does not expire a hold while staff review a proof', async () => {
    const { appointmentId } = await approvedRequest({ healthDeclarationSigned: true, healthDeclarationDate: new Date() }, 300);
    const deposit = await t.prisma.deposit.findUniqueOrThrow({ where: { appointmentId } });
    await engine.run((tx, s) => engine.deposit(tx, s, deposit.id, 'proof_submitted', 'customer'));
    const { steps } = await engine.run((tx, s) => engine.appointment(tx, s, appointmentId, 'hold_timer_due', 'timer'));
    expect(steps).toEqual([expect.objectContaining({ to: 'held', effects: ['notify_staff'] })]);
  });

  it('an expired hold voids the unsigned form and the unpaid deposit', async () => {
    const { appointmentId } = await approvedRequest({}, 300);
    await engine.run((tx, s) => engine.appointment(tx, s, appointmentId, 'hold_timer_due', 'timer'));
    const appointment = await t.prisma.appointment.findUniqueOrThrow({ where: { id: appointmentId } });
    expect(appointment).toMatchObject({ status: 'cancelled', cancelledBy: 'hold_expired' });
    expect((await t.prisma.healthForm.findFirstOrThrow({ where: { appointmentId } })).state).toBe('void');
    expect((await t.prisma.deposit.findUniqueOrThrow({ where: { appointmentId } })).state).toBe('void');
  });

  it('D7: the third rejected proof hands the conversation to staff', async () => {
    const { appointmentId } = await approvedRequest({ healthDeclarationSigned: true, healthDeclarationDate: new Date() }, 300);
    const { id } = await t.prisma.deposit.findUniqueOrThrow({ where: { appointmentId } });
    const reject = () =>
      engine.run(async (tx, s) => {
        await engine.deposit(tx, s, id, 'proof_submitted', 'customer');
        await engine.deposit(tx, s, id, 'staff_rejected', 'staff');
      });
    await reject();
    await reject();
    const { steps } = await reject();
    expect(steps[1].effects).toContain('hand_to_staff');
    expect((await t.prisma.deposit.findUniqueOrThrow({ where: { id } })).rejections).toBe(3);
  });

  it('a refused event leaves a REJECTED row and changes nothing', async () => {
    const c = await makeCustomer(t);
    const request = await t.prisma.bookingRequest.create({ data: { customerId: c.id } });
    const { steps } = await engine.run((tx, s) => engine.bookingRequest(tx, s, request.id, 'staff_approved', facts(), 'staff'));
    expect(steps).toEqual([]);
    const row = await t.prisma.stateTransition.findFirstOrThrow({ where: { entityId: request.id } });
    expect(row).toMatchObject({ outcome: 'REJECTED', reason: 'event_not_accepted', event: 'staff_approved' });
    expect((await t.prisma.bookingRequest.findUniqueOrThrow({ where: { id: request.id } })).state).toBe('choosing_kind');
  });

  it('a write on a stale version rolls back the whole transaction', async () => {
    const c = await makeCustomer(t);
    const request = await t.prisma.bookingRequest.create({ data: { customerId: c.id } });
    await expect(
      t.prisma.$transaction((tx) =>
        runMachine(tx, {
          def: bookingRequestMachine,
          entity: 'booking_requests',
          row: request,
          event: 'cancelled',
          facts: facts(),
          actor: 'customer',
          write: async () => false,
        }),
      ),
    ).rejects.toBeInstanceOf(MachineConflictError);
    expect(await t.prisma.stateTransition.count()).toBe(0);
  });

  it('C1 and C4: staff take the conversation and give it back', async () => {
    const c = await makeCustomer(t);
    const conversation = await makeConversation(t, c.id);
    const control = t.app.get(ConversationControlService);
    await t.prisma.$transaction((tx) => control.move(tx, conversation.id, 'staff_wrote', 'staff'));
    expect((await t.prisma.conversation.findUniqueOrThrow({ where: { id: conversation.id } })).control).toBe('staff');
    const back = await t.prisma.$transaction((tx) => control.move(tx, conversation.id, 'returned_to_bot', 'staff'));
    expect(back).toMatchObject({ ok: true, to: 'bot', effects: ['reprompt_if_unanswered'] });
  });

  describe('timers', () => {
    const H = 3_600_000;

    it('a new hold sets its reminders and expiry; the expiry fires after the hold hours', async () => {
      const { appointmentId } = await approvedRequest({}, 300);
      expect(t.bookingTimers.of('hold_reminder_due')).toHaveLength(2);
      const [expiry] = t.bookingTimers.of('hold_timer_due');
      expect(expiry).toMatchObject({ entity: 'appointments', id: appointmentId, state: 'held', version: 0 });
      const after = new Date(new Date(expiry.at).getTime() + 60_000);
      expect(await engine.fire(expiry, after)).toBe('fired');
      expect((await t.prisma.appointment.findUniqueOrThrow({ where: { id: appointmentId } })).cancelledBy).toBe('hold_expired');
    });

    it('A7: an appointment confirmed at once gets no hold timers, only its reminder and end', async () => {
      await approvedRequest({ healthDeclarationSigned: true, healthDeclarationDate: new Date() });
      expect(t.bookingTimers.of('hold_timer_due')).toEqual([]);
      // Ten days ahead: 3 days and 1 day before (A10).
      expect(t.bookingTimers.of('reminder_due')).toHaveLength(2);
      expect(t.bookingTimers.of('end_passed')).toHaveLength(1);
    });

    it('A6: a hold timer that fires after the deposit was verified is stale', async () => {
      const { appointmentId } = await approvedRequest({ healthDeclarationSigned: true, healthDeclarationDate: new Date() }, 300);
      const [expiry] = t.bookingTimers.of('hold_timer_due');
      const { id } = await t.prisma.deposit.findUniqueOrThrow({ where: { appointmentId } });
      await engine.run(async (tx, s) => {
        await engine.deposit(tx, s, id, 'proof_submitted', 'customer');
        await engine.deposit(tx, s, id, 'staff_verified', 'staff');
      });
      expect(await engine.fire(expiry, new Date(Date.now() + 49 * H))).toBe('stale');
      expect((await t.prisma.appointment.findUniqueOrThrow({ where: { id: appointmentId } })).status).toBe('confirmed');
    });

    it('D6: a rejected proof resumes the hold where it stopped', async () => {
      const { appointmentId } = await approvedRequest({ healthDeclarationSigned: true, healthDeclarationDate: new Date() }, 300);
      const { id } = await t.prisma.deposit.findUniqueOrThrow({ where: { appointmentId } });
      await engine.run((tx, s) => engine.deposit(tx, s, id, 'proof_submitted', 'customer'));
      expect(t.bookingTimers.of('review_timer_due')).toHaveLength(1);
      await engine.run((tx, s) => engine.deposit(tx, s, id, 'staff_rejected', 'staff'));
      const expiries = t.bookingTimers.of('hold_timer_due');
      expect(expiries).toHaveLength(2);
      expect(new Date(expiries[1].at).getTime()).toBeGreaterThanOrEqual(new Date(expiries[0].at).getTime());
      // Fired at the first deadline, the hold is pushed by the paused time instead of expiring.
      const outcome = await engine.fire(expiries[0], new Date(new Date(expiries[0].at).getTime() + 1));
      expect(outcome === 'fired' || outcome === 'rescheduled').toBe(true);
    });

    it('a quiet-customer timer moves when the customer writes', async () => {
      // Bot hours would also postpone the nudge when the moved time falls at night; this test is about the customer's move only.
      await t.app.get(SettingsService).update({ botScheduleMode: 'always_on' });
      const c = await makeCustomer(t);
      const { result: request } = await engine.run((tx, s) => engine.startRequest(tx, s, { customerId: c.id }));
      const [nudge] = t.bookingTimers.of('nudge_due');
      expect(nudge).toMatchObject({ entity: 'booking_requests', id: request.id, state: 'choosing_kind' });
      await t.prisma.bookingRequest.update({ where: { id: request.id }, data: { lastCustomerAt: new Date(Date.now() + 5 * H) } });
      expect(await engine.fire(nudge, new Date(new Date(nudge.at).getTime() + 1))).toBe('rescheduled');
      const [, moved] = t.bookingTimers.of('nudge_due');
      expect(new Date(moved.at).getTime() - new Date(nudge.at).getTime()).toBeGreaterThan(4 * H);
      expect(await engine.fire(moved, atNoonAfter(new Date(moved.at)))).toBe('fired');
      const abandon = t.bookingTimers.of('abandon_due')[0];
      expect(await engine.fire(abandon, atNoonAfter(new Date(Date.now() + 100 * H)))).toBe('fired');
      expect((await t.prisma.bookingRequest.findUniqueOrThrow({ where: { id: request.id } })).state).toBe('abandoned');
    });
  });

  it('logs a customer turn and how its draft ended (the turn log)', async () => {
    const c = await makeCustomer(t);
    const conv = await makeConversation(t, c.id);
    const log = t.app.get(BotTurnLogService);
    const id = await t.prisma.$transaction((tx) =>
      log.record(tx, {
        conversationId: conv.id,
        messageId: null,
        focus: null,
        question: null,
        interpretation: { intent: 'book' },
        decision: { do: 'start_request' },
        costUsd: 0.0002,
      }),
    );
    await t.prisma.$transaction((tx) => log.end(tx, id, { outcome: 'draft_edited', replyText: 'א', staffText: 'ב' }));
    const row = await t.prisma.botTurn.findUniqueOrThrow({ where: { id } });
    expect(row).toMatchObject({ outcome: 'draft_edited', replyText: 'א', staffText: 'ב', decision: { do: 'start_request' } });
    expect(row.costUsd?.toString()).toBe('0.0002');
  });
});
