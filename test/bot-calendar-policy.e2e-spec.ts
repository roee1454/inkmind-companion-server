import { AppointmentAvailabilityService } from '../src/domain/appointments/availability/availability.service.js';
import { AppointmentHoldsService } from '../src/domain/appointments/availability/holds.service.js';
import { ActiveAppointmentService } from '../src/domain/appointments/active-appointment.service.js';
import { BotTurnService } from '../src/flows/bot/turn/turn.service.js';
import { StudioAgentConfigService } from '../src/flows/bot/config/config.service.js';
import { SettingsService } from '../src/domain/settings/settings.service.js';
import type { ConversationState } from '../src/generated/prisma/enums.js';
import {
  makeAppointment,
  makeConversation,
  makeCustomer,
  makeMessage,
  makeProject,
} from './helpers/factories.js';
import { inDays, openAllWeek, ymd } from './helpers/dates.js';
import {
  bootstrapOwner,
  createTestApp,
  resetDatabase,
  type SessionBody,
  type TestApp,
} from './helpers/test-app.js';

const HOUR = 3_600_000;

/** cluster5-calendar-policy.test.ts: studio policy, artist list, hold replacement, multi-appointment choice, cancellation tiers, split shifts. */
describe('Bot calendar policy (e2e)', () => {
  let t: TestApp;
  let owner: SessionBody;
  let bot: BotTurnService;
  let availability: AppointmentAvailabilityService;
  let holds: AppointmentHoldsService;
  let active: ActiveAppointmentService;

  beforeAll(async () => {
    t = await createTestApp();
    bot = t.app.get(BotTurnService);
    availability = t.app.get(AppointmentAvailabilityService);
    holds = t.app.get(AppointmentHoldsService);
    active = t.app.get(ActiveAppointmentService);
  });
  beforeEach(async () => {
    await resetDatabase(t);
    owner = await bootstrapOwner(t);
    await t.app
      .get(SettingsService)
      .update({ aiEnabled: true, studioName: 'Inkmind' });
    await t.prisma.staff.update({
      where: { id: owner.staff.id },
      data: { workHours: openAllWeek() },
    });
  });
  afterAll(() => t.close());

  describe('bug 20: a cancellation cutoff of 0 hours is a real setting', () => {
    it('keeps 0 and falls back to 48 only when nothing was set', async () => {
      const config = t.app.get(StudioAgentConfigService);
      expect((await config.get()).cancellation.cutoffHours).toBe(48);
      await t.app.get(SettingsService).update({ cancellationCutoffHours: 0 });
      expect((await config.get()).cancellation.cutoffHours).toBe(0);
    });
  });

  /** A customer in `state` and a model that calls `toolName` once, then answers; returns what the model saw last. */
  const turn = async (
    state: ConversationState,
    toolName: string,
    input: Record<string, unknown> = {},
    customerId?: string,
  ) => {
    const customer = customerId
      ? await t.prisma.customer.findUniqueOrThrow({ where: { id: customerId } })
      : await makeCustomer(t, { name: 'דנה' });
    const conversation =
      (await t.prisma.conversation.findUnique({
        where: { customerId: customer.id },
      })) ??
      (await makeConversation(t, customer.id, { status: 'bot_active', state }));
    await makeMessage(t, conversation.id, {
      direction: 'inbound',
      senderType: 'customer',
      body: 'שלום',
    });
    t.models.reset();
    t.models.script({ toolCalls: [{ toolName, input }] }, { text: 'בוצע' });
    await bot.run(conversation.id, customer.id, { force: true });
    return {
      customer,
      conversation: await t.prisma.conversation.findUniqueOrThrow({
        where: { id: conversation.id },
      }),
      // Only what the tools returned: the system prompt carries the studio's policies, which say much of the same.
      seen: JSON.stringify(
        (t.models.calls.at(-1)?.prompt ?? []).filter((m) => m.role === 'tool'),
      ),
    };
  };

  it('bug 16: suggest_artists leaves out staff whose name is blank', async () => {
    await t.prisma.staff.update({
      where: { id: owner.staff.id },
      data: { name: 'דור המקעקע' },
    });
    await t.prisma.staff.createMany({
      data: [
        { email: 'a@example.com', name: '', role: 'staff' },
        {
          email: 'b@example.com',
          name: '   ',
          role: 'staff',
        },
      ],
    });
    await turn('COLLECTING_INFO', 'suggest_artists');
    // The artist list goes to the customer as a message of its own.
    const sent = t.whatsapp.sentText.map((m) => m.body).join('\n');
    expect(sent).toContain('דור המקעקע');
    expect(sent).not.toContain('מקעקע/ת');
  });

  describe('bug 9 and 10: holds and the customer with several appointments', () => {
    it('a new hold replaces the customer’s earlier pending hold, logged as hold_replaced and attributed to the system', async () => {
      const customer = await makeCustomer(t, { name: 'דנה' });
      const first = inDays(7);
      const second = inDays(8);
      const one = await holds.createPendingHold({
        customerId: customer.id,
        staffId: owner.staff.id,
        date: ymd(first),
        timeSlot: '10:00',
        durationHours: 2,
        kind: 'session',
        tattooDescription: 'א',
      });
      const two = await holds.createPendingHold({
        customerId: customer.id,
        staffId: owner.staff.id,
        date: ymd(second),
        timeSlot: '14:00',
        durationHours: 2,
        kind: 'session',
        tattooDescription: 'ב',
      });
      expect(two.status).toBe('created');
      expect(
        await t.prisma.appointment.findUniqueOrThrow({
          where: { id: one.appointmentId! },
        }),
      ).toMatchObject({ status: 'cancelled', cancelledBy: 'system' });
      expect(
        (
          await t.prisma.stateTransition.findFirstOrThrow({
            where: { entityId: one.appointmentId!, to: 'cancelled' },
          })
        ).reason,
      ).toBe('hold_replaced');
      expect(
        await t.prisma.appointment.count({
          where: { customerId: customer.id, status: 'pending' },
        }),
      ).toBe(1);
      // P5: the replaced slot is offered to the waitlist here (WaitlistMatcherService.matchFreedSlot).
    });

    it('lists every active upcoming appointment, soonest first, and finds a specific one by id', async () => {
      const customer = await makeCustomer(t);
      const later = await makeAppointment(t, customer.id, {
        status: 'confirmed',
        kind: 'session',
        startTime: inDays(9),
      });
      const sooner = await makeAppointment(t, customer.id, {
        status: 'confirmed',
        kind: 'consultation',
        startTime: inDays(3),
      });
      await makeAppointment(t, customer.id, {
        status: 'cancelled',
        startTime: inDays(4),
      });
      await makeAppointment(t, customer.id, {
        status: 'completed',
        chargeWaived: true,
        startTime: inDays(-20),
      });
      expect(
        (await active.activeAppointments(customer.id)).map((a) => a.id),
      ).toEqual([sooner.id, later.id]);
      expect((await active.forBot(customer.id, later.id))?.id).toBe(later.id);
    });

    it('request_cancel asks which appointment when the customer has several and none was named', async () => {
      const customer = await makeCustomer(t, { name: 'דנה' });
      await makeAppointment(t, customer.id, {
        status: 'confirmed',
        staffId: owner.staff.id,
        startTime: inDays(3),
      });
      await makeAppointment(t, customer.id, {
        status: 'confirmed',
        staffId: owner.staff.id,
        startTime: inDays(9),
      });
      const { seen, conversation } = await turn(
        'AWAITING_APPOINTMENT',
        'request_cancel',
        {},
        customer.id,
      );
      expect(seen).toContain('ללקוח יש מספר תורים עתידיים פעילים');
      expect(conversation.status).toBe('bot_active');
      expect(
        await t.prisma.appointment.count({ where: { status: 'cancelled' } }),
      ).toBe(0);
    });
  });

  describe('bug 11 and 12: the studio cancellation rules (cutoff 48 h, one week 168 h, a person decides when short)', () => {
    const scenario = async (
      state: ConversationState,
      hoursAhead: number,
      hold: { status: 'pending' | 'confirmed'; deposit?: number },
      { confirmed = false }: { confirmed?: boolean } = {},
    ) => {
      const customer = await makeCustomer(t, { name: 'דנה' });
      const project = await makeProject(t, customer.id);
      const appointment = await makeAppointment(t, customer.id, {
        projectId: project.id,
        staffId: owner.staff.id,
        status: hold.status,
        startTime: new Date(Date.now() + hoursAhead * HOUR),
        depositAmount: hold.deposit ?? null,
      });
      if (hold.deposit)
        await t.prisma.payment.create({
          data: {
            projectId: project.id,
            appointmentId: appointment.id,
            kind: 'deposit',
            method: 'bit',
            amount: hold.deposit,
            status: 'verified',
          },
        });
      // The conversation already exists, with what the customer told so far.
      await makeConversation(t, customer.id, {
        status: 'bot_active',
        state,
        tattooInfo: { designDescription: 'דרקון' },
      });
      if (confirmed) {
        // The customer is asked "are you sure?" first, and cancels only by answering in a later message.
        await turn(state, 'request_cancel', {}, customer.id);
        await new Promise((resolve) => setTimeout(resolve, 20));
      }
      const result = await turn(
        state,
        'request_cancel',
        confirmed ? { customerConfirmed: true } : {},
        customer.id,
      );
      return {
        ...result,
        appointment: await t.prisma.appointment.findUniqueOrThrow({
          where: { id: appointment.id },
        }),
      };
    };
    const noteOf = (title: string) =>
      t.prisma.notification.findFirst({
        where: { title: { contains: title } },
      });

    it('a pending hold is released at once, inside the cutoff, with no word about a deposit', async () => {
      const { appointment, seen, conversation } = await scenario(
        'AWAIT_PAYMENT',
        10,
        { status: 'pending' },
      );
      expect(appointment.status).toBe('cancelled');
      expect(seen).toContain('ההחזקה הזמנית שוחררה בהצלחה');
      expect(seen).not.toContain('מקדמה');
      expect(conversation.state).toBe('COLLECTING_INFO');
      // Bug 44: back to collecting, from scratch.
      expect(conversation.tattooInfo).toBeNull();
    });

    it('a confirmed appointment under the cutoff goes to a person, who rules on the deposit', async () => {
      const { appointment, seen, conversation } = await scenario(
        'AWAITING_APPOINTMENT',
        24,
        { status: 'confirmed', deposit: 200 },
      );
      expect(appointment.status).toBe('confirmed');
      expect(seen).toContain('הביטול הוא בהתראה קצרה');
      expect(seen).toContain('נציג הסטודיו יחזור אליו בנושא המקדמה');
      expect(seen).not.toContain('אינה מוחזרת');
      expect(seen).toContain('אל תגיד שהתור כבר בוטל בפועל');
      expect((await noteOf('בקשת ביטול תור'))?.message).toContain(
        'לפי המדיניות המקדמה אינה מוחזרת (לבדיקתך)',
      );
      expect(conversation).toMatchObject({
        status: 'escalated',
        isStaffCalled: true,
        staffCallReason: 'cancel_request',
      });
    });

    it('a confirmed appointment is not cancelled until the customer has answered "are you sure?"', async () => {
      const { appointment, seen } = await scenario('AWAITING_APPOINTMENT', 72, {
        status: 'confirmed',
        deposit: 200,
      });
      expect(appointment.status).toBe('confirmed');
      expect(seen).toContain('לא בוטל עדיין');
      expect(seen).toContain('לבטל את התור');
    });

    it('the bot saying the customer confirmed is not enough: the question and the answer are different messages', async () => {
      const customer = await makeCustomer(t, { name: 'דנה' });
      const project = await makeProject(t, customer.id);
      const appointment = await makeAppointment(t, customer.id, {
        projectId: project.id,
        staffId: owner.staff.id,
        status: 'confirmed',
        startTime: new Date(Date.now() + 72 * HOUR),
      });
      await makeConversation(t, customer.id, {
        status: 'bot_active',
        state: 'AWAITING_APPOINTMENT',
      });
      await turn(
        'AWAITING_APPOINTMENT',
        'request_cancel',
        { customerConfirmed: true },
        customer.id,
      );
      expect(
        (
          await t.prisma.appointment.findUniqueOrThrow({
            where: { id: appointment.id },
          })
        ).status,
      ).toBe('confirmed');
    });

    it('between the cutoff and a week the customer cancels on their own, and the bot never rules on the deposit', async () => {
      const { appointment, seen, conversation } = await scenario(
        'AWAITING_APPOINTMENT',
        72,
        { status: 'confirmed', deposit: 200 },
        { confirmed: true },
      );
      expect(appointment.status).toBe('cancelled');
      expect(seen).toContain('התור בוטל בהצלחה');
      expect(seen).toContain('אל תקבע/י בעצמך אם היא מוחזרת או מחולטת');
      expect(seen).not.toContain('אינה ניתנת להחזר');
      expect(conversation.state).toBe('COMPLETED');
    });

    it('more than a week ahead the customer cancels on their own and the deposit is left to staff', async () => {
      const { appointment, seen, conversation } = await scenario(
        'AWAITING_APPOINTMENT',
        200,
        { status: 'confirmed', deposit: 200 },
        { confirmed: true },
      );
      expect(appointment.status).toBe('cancelled');
      expect(seen).toContain('התור בוטל בהצלחה');
      expect(seen).toContain('נציג הסטודיו יחזור אליו בנושא המקדמה');
      expect(seen).not.toContain('אינה ניתנת להחזר');
      expect((await noteOf('תור בוטל עצמאית'))?.message).toContain(
        'ביטול מעל שבוע מראש: המקדמה להסדרה מול הלקוח',
      );
      expect(conversation.state).toBe('COMPLETED');
    });
  });

  describe('bugs 13, 14, 15: split shifts', () => {
    it('a slot inside the evening window is free; one bridging the gap between the windows is not', async () => {
      const sunday = inDays(10);
      while (sunday.getDay() !== 0) sunday.setDate(sunday.getDate() + 1);
      await t.prisma.staff.update({
        where: { id: owner.staff.id },
        data: {
          workHours: [
            { dayOfWeek: 0, startTime: '10:00', endTime: '14:00' },
            { dayOfWeek: 0, startTime: '16:00', endTime: '20:00' },
          ],
        },
      });
      const check = (timeSlot: string) =>
        availability.checkAvailability({
          staffId: owner.staff.id,
          date: ymd(sunday),
          timeSlot,
          durationHours: 2,
        });
      expect((await check('17:00')).available).toBe(true);
      expect(await check('13:30')).toMatchObject({
        available: false,
        reason: 'outside_working_hours',
      });
    });
  });
});
