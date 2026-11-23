import { BotTurnService } from '../src/modules/bot/bot-turn.service.js';
import { BotHoldService } from '../src/modules/bot/bot-hold.service.js';
import { SettingsService } from '../src/modules/settings/settings.service.js';
import type { ConversationState } from '../src/generated/prisma/enums.js';
import {
  makeAppointment,
  makeConversation,
  makeCustomer,
  makeMessage,
  makeProject,
} from './helpers/factories.js';
import { inDays, openAllWeek } from './helpers/assistant.js';
import {
  bootstrapOwner,
  createTestApp,
  resetDatabase,
  type SessionBody,
  type TestApp,
} from './helpers/test-app.js';

/** cluster3-security.test.ts and multi-appointment-scoping.test.ts: what the bot's tools refuse, and what a hold keeps. */
describe('Bot tool safety (e2e)', () => {
  let t: TestApp;
  let owner: SessionBody;
  let bot: BotTurnService;

  beforeAll(async () => {
    t = await createTestApp();
    bot = t.app.get(BotTurnService);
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

  /** A customer in `state` with a pending hold; the model calls `tool` once, then answers. */
  const turn = async (
    state: ConversationState,
    tool: { toolName: string; input?: Record<string, unknown> },
    hold: {
      depositAmount?: number | null;
      depositPaid?: boolean;
      status?: 'pending' | 'confirmed' | null;
    } = {},
  ) => {
    const customer = await makeCustomer(t, { name: 'דנה' });
    const conversation = await makeConversation(t, customer.id, {
      status: 'bot_active',
      state,
    });
    await makeMessage(t, conversation.id, {
      direction: 'inbound',
      senderType: 'customer',
      body: 'אישור',
    });
    let appointment = null;
    if (hold.status !== null) {
      const project = await makeProject(t, customer.id);
      appointment = await makeAppointment(t, customer.id, {
        projectId: project.id,
        staffId: owner.staff.id,
        status: hold.status ?? 'pending',
        startTime: inDays(5),
        depositAmount: hold.depositAmount ?? null,
      });
      if (hold.depositPaid)
        await t.prisma.payment.create({
          data: {
            projectId: project.id,
            appointmentId: appointment.id,
            kind: 'deposit',
            method: 'bit',
            amount: hold.depositAmount ?? 1,
            status: 'verified',
          },
        });
    }
    t.models.script(
      { toolCalls: [{ toolName: tool.toolName, input: tool.input ?? {} }] },
      { text: 'בוצע' },
    );
    await bot.run(conversation.id, customer.id);
    const after = await t.prisma.conversation.findUniqueOrThrow({
      where: { id: conversation.id },
    });
    const reloaded = appointment
      ? await t.prisma.appointment.findUniqueOrThrow({
          where: { id: appointment.id },
        })
      : null;
    const seen = JSON.stringify(t.models.calls.at(-1)?.prompt ?? '');
    return { customer, conversation: after, appointment: reloaded, seen };
  };

  it('has no save_client_name tool: a name is only ever saved after sanitising, by the tools that own it', async () => {
    await turn('COLLECTING_INFO', { toolName: 'get_current_time' });
    const offered = (t.models.calls[0]?.tools ?? []).map((tool) => tool.name);
    expect(offered.length).toBeGreaterThan(0);
    expect(offered).not.toContain('save_client_name');
  });

  describe('confirm_booking_final (bug 41: deposit enforcement)', () => {
    it('does not lock the appointment when the conversation is not at the final confirmation', async () => {
      const { appointment, conversation } = await turn(
        'COLLECTING_INFO',
        { toolName: 'confirm_booking_final' },
        { depositAmount: 200, depositPaid: true },
      );
      expect(appointment?.status).toBe('pending');
      expect(conversation.state).toBe('COLLECTING_INFO');
    });

    it('blocks confirmation while a required deposit is unpaid', async () => {
      const { appointment, conversation } = await turn(
        'AWAIT_FINAL_CONFIRMATION',
        { toolName: 'confirm_booking_final' },
        { depositAmount: 200 },
      );
      // The model is not offered the tool, and a call to it by name is refused as well (allowed-tools.spec.ts).
      expect(
        (t.models.calls[0]?.tools ?? []).map((tool) => tool.name),
      ).not.toContain('confirm_booking_final');
      expect(appointment?.status).toBe('pending');
      expect(conversation.state).toBe('AWAIT_FINAL_CONFIRMATION');
    });

    it('confirms when the deposit is in the ledger: the appointment and the conversation move together', async () => {
      const { appointment, conversation } = await turn(
        'AWAIT_FINAL_CONFIRMATION',
        { toolName: 'confirm_booking_final' },
        { depositAmount: 200, depositPaid: true },
      );
      expect(
        (t.models.calls[0]?.tools ?? []).map((tool) => tool.name),
      ).toContain('confirm_booking_final');
      expect(appointment).toMatchObject({
        status: 'confirmed',
        slotConfirmed: true,
      });
      expect(conversation.state).toBe('AWAITING_APPOINTMENT');
      expect(
        await t.prisma.stateTransition.count({
          where: { entityId: appointment!.id, reason: 'confirm_booking_final' },
        }),
      ).toBe(1);
      expect(t.whatsapp.sentText).toHaveLength(1);
    });

    it('a voided deposit does not count', async () => {
      const customer = await makeCustomer(t, { name: 'דנה' });
      const conversation = await makeConversation(t, customer.id, {
        status: 'bot_active',
        state: 'AWAIT_FINAL_CONFIRMATION',
      });
      await makeMessage(t, conversation.id, {
        direction: 'inbound',
        senderType: 'customer',
        body: 'אישור',
      });
      const project = await makeProject(t, customer.id);
      const appointment = await makeAppointment(t, customer.id, {
        projectId: project.id,
        staffId: owner.staff.id,
        status: 'pending',
        startTime: inDays(5),
        depositAmount: 200,
      });
      await t.prisma.payment.create({
        data: {
          projectId: project.id,
          appointmentId: appointment.id,
          kind: 'deposit',
          method: 'bit',
          amount: 200,
          status: 'voided',
        },
      });
      t.models.script(
        { toolCalls: [{ toolName: 'confirm_booking_final', input: {} }] },
        { text: 'x' },
      );
      await bot.run(conversation.id, customer.id);
      expect(
        (
          await t.prisma.appointment.findUniqueOrThrow({
            where: { id: appointment.id },
          })
        ).status,
      ).toBe('pending');
    });

    it('confirms when no deposit is required (amount 0)', async () => {
      const { appointment, conversation } = await turn(
        'AWAIT_FINAL_CONFIRMATION',
        { toolName: 'confirm_booking_final' },
        { depositAmount: 0 },
      );
      expect(appointment?.status).toBe('confirmed');
      expect(conversation.state).toBe('AWAITING_APPOINTMENT');
    });
  });

  describe('a tool the state does not offer', () => {
    it('does not run when the model names it anyway: a hold is not cancelled from the info-collecting state', async () => {
      const { appointment, conversation } = await turn(
        'COLLECTING_INFO',
        { toolName: 'request_cancel', input: { details: 'לבטל' } },
        { status: 'pending' },
      );
      expect(appointment?.status).toBe('pending');
      expect(conversation.state).toBe('COLLECTING_INFO');
      expect(
        await t.prisma.stateTransition.count({
          where: { entityId: conversation.id },
        }),
      ).toBe(0);
    });
  });

  describe('appointment tools re-check the facts when they run', () => {
    it('does not escalate a reschedule request when the customer has no upcoming appointment', async () => {
      const { conversation } = await turn(
        'COLLECTING_INFO',
        { toolName: 'request_reschedule', input: { details: 'יום שלישי' } },
        { status: null },
      );
      expect(conversation).toMatchObject({
        status: 'bot_active',
      });
      expect(
        await t.prisma.notification.count({
          where: { title: 'בקשת שינוי מועד' },
        }),
      ).toBe(0);
    });

    it('does not put a hold on the bring-forward list, only a confirmed appointment', async () => {
      await turn(
        'AWAITING_APPOINTMENT',
        { toolName: 'flag_earlier_preference' },
        { status: 'pending' },
      );
      expect(await t.prisma.waitlistEntry.count()).toBe(0);
    });

    it('escalates a reschedule request of a customer who does have an upcoming appointment', async () => {
      const { conversation } = await turn(
        'AWAITING_APPOINTMENT',
        { toolName: 'request_reschedule', input: { details: 'יום שלישי' } },
        { status: 'confirmed' },
      );
      expect(conversation).toMatchObject({
        status: 'escalated',
        staffCallReason: 'reschedule_request',
      });
      expect(
        await t.prisma.notification.count({
          where: { title: 'בקשת שינוי מועד' },
        }),
      ).toBe(1);
    });
  });

  describe('multi-appointment and media scoping', () => {
    it('a hold keeps only the inspiration images sent in the current booking session, inside the active project', async () => {
      const holds = t.app.get(BotHoldService);
      const customer = await makeCustomer(t, { name: 'דן' });
      const project = await makeProject(t, customer.id, { title: 'ייעוץ' });
      const sessionStart = new Date(Date.now() - 2 * 3_600_000);
      const conversation = await makeConversation(t, customer.id, {
        bookingSessionStartedAt: sessionStart,
        activeProjectId: project.id,
      });
      const old = await makeMessage(t, conversation.id, {
        body: 'ישנה',
        type: 'image',
        mediaKey: 'messages/old/old_sketch_ref.jpg',
        mediaCategory: 'inspiration',
        timestamp: new Date(sessionStart.getTime() - 4 * 3_600_000),
      });
      const fresh = await makeMessage(t, conversation.id, {
        body: 'חדשה',
        type: 'image',
        mediaKey: 'messages/new/new_tattoo_ref.jpg',
        mediaCategory: 'inspiration',
        timestamp: new Date(sessionStart.getTime() + 3_600_000),
      });
      const day = inDays(6);
      const date = `${day.getFullYear()}-${String(day.getMonth() + 1).padStart(2, '0')}-${String(day.getDate()).padStart(2, '0')}`;

      const result = await holds.createPendingHold({
        customerId: customer.id,
        staffId: owner.staff.id,
        date,
        timeSlot: '14:00',
        durationHours: 2,
        tattooDescription: 'New Dragon Tattoo',
        allowException: true,
      });
      expect(result.status).toBe('created');
      const hold = await t.prisma.appointment.findUniqueOrThrow({
        where: { id: result.appointmentId! },
      });
      const images = hold.referenceImages as string[];
      expect(images).toHaveLength(1);
      // The links are stable media paths (`/v1/messages/{id}/media`), not file names.
      expect(images[0]).toContain(fresh.id);
      expect(images.join()).not.toContain(old.id);
      expect(hold.projectId).toBe(project.id);
    });
  });
});
