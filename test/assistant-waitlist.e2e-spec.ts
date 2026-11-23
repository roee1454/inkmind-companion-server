import { attribution } from '../src/common/domain/attribution.js';
import { AppointmentsService } from '../src/modules/appointments/appointments.service.js';
import { WhatsAppApiError } from '../src/integrations/whatsapp/whatsapp.client.js';
import {
  makeAppointment,
  makeConversation,
  makeCustomer,
} from './helpers/factories.js';
import { assistantFor, inDays, openAllWeek, ymd } from './helpers/assistant.js';
import {
  bearer,
  bootstrapOwner,
  createTestApp,
  resetDatabase,
  type SessionBody,
  type TestApp,
} from './helpers/test-app.js';

describe('Assistant waitlist (e2e)', () => {
  let t: TestApp;
  let owner: SessionBody;

  beforeAll(async () => {
    t = await createTestApp();
  });
  beforeEach(async () => {
    await resetDatabase(t);
    owner = await bootstrapOwner(t);
    await t.prisma.staff.update({
      where: { id: owner.staff.id },
      data: { workHours: openAllWeek('08:00', '21:00') },
    });
  });
  afterAll(() => t.close());

  const at = (days: number, hhmm: string) =>
    new Date(`${ymd(inDays(days))}T${hhmm}:00`);

  /** A freed (cancelled) slot, and a watching customer holding a later appointment. */
  const scenario = async (
    entry: {
      notBeforeDays?: number;
      preferredStaffId?: string | null;
      status?: 'watching' | 'offered';
      offered?: boolean;
    } = {},
    current: { days?: number; durationMinutes?: number } = {},
  ) => {
    const freed = await makeAppointment(
      t,
      (await makeCustomer(t, { name: 'מבטל' })).id,
      {
        staffId: owner.staff.id,
        status: 'cancelled',
        startTime: at(2, '10:00'),
        durationMinutes: 120,
      },
    );
    const customer = await makeCustomer(t, { name: 'דנה' });
    const currentAppt = await makeAppointment(t, customer.id, {
      staffId: owner.staff.id,
      status: 'confirmed',
      startTime: at(current.days ?? 5, '12:00'),
      durationMinutes: current.durationMinutes,
    });
    const waitlist = await t.prisma.waitlistEntry.create({
      data: {
        customerId: customer.id,
        currentAppointmentId: currentAppt.id,
        preferredStaffId: entry.preferredStaffId ?? null,
        notBefore: entry.notBeforeDays ? inDays(entry.notBeforeDays) : null,
        status: entry.status ?? 'watching',
        offeredAppointmentId: entry.offered ? freed.id : null,
        source: 'staff_manual',
      },
    });
    return { freed, customer, currentAppt, waitlist };
  };

  const freedOf = (a: {
    id: string;
    staffId: string | null;
    startTime: Date;
    durationMinutes: number;
  }) => ({
    id: a.id,
    staffId: a.staffId,
    startTime: a.startTime,
    durationMinutes: a.durationMinutes,
  });

  describe('WaitlistMatcherService (waitlist-matcher.test.ts)', () => {
    const noProposal = async () => {
      expect(await t.prisma.mcpConversation.count()).toBe(0);
      expect(await t.prisma.mcpAction.count()).toBe(0);
    };

    it('no-ops when nobody is watching', async () => {
      const { freed } = await scenario({ status: 'offered' });
      await assistantFor(t, owner).matcher.matchFreedSlot(freedOf(freed));
      await noProposal();
    });

    it('no-ops for an unassigned freed appointment (v1 simplification)', async () => {
      const { freed } = await scenario();
      await assistantFor(t, owner).matcher.matchFreedSlot({
        ...freedOf(freed),
        staffId: null,
      });
      await noProposal();
    });

    it('opens a chat with the artist, a pending offer action and marks the entry as offered for the freed slot', async () => {
      const { freed, waitlist, currentAppt } = await scenario();
      await assistantFor(t, owner).matcher.matchFreedSlot(freedOf(freed));
      const conversation = await t.prisma.mcpConversation.findFirstOrThrow({
        include: { messages: true, actions: true },
      });
      expect(conversation).toMatchObject({
        staffId: owner.staff.id,
        channel: 'web',
        title: 'הצעת מילוי תור — דנה',
      });
      expect(conversation.messages).toHaveLength(1);
      expect(conversation.messages[0]).toMatchObject({ role: 'assistant' });
      expect(conversation.messages[0]?.body).toContain('דנה');
      expect(conversation.actions).toHaveLength(1);
      expect(conversation.actions[0]).toMatchObject({
        toolName: 'offer_waitlist_slot',
        status: 'pending',
        args: { waitlistEntryId: waitlist.id, freedAppointmentId: freed.id },
      });
      expect(
        (
          conversation.actions[0]!.diff as {
            rows: { before: string; after: string }[];
          }
        ).rows[0],
      ).toMatchObject({
        before: `${ymd(currentAppt.startTime)} 12:00`,
        after: `${ymd(freed.startTime)} 10:00`,
      });
      expect(
        (
          await t.prisma.waitlistEntry.findUniqueOrThrow({
            where: { id: waitlist.id },
          })
        ).offeredAppointmentId,
      ).toBe(freed.id);
    });

    it.each([
      [
        'a candidate whose appointment is not later than the freed slot',
        {},
        { days: 1 },
      ],
      [
        'a candidate whose not-before is after the freed slot',
        { notBeforeDays: 4 },
        {},
      ],
      [
        'a candidate whose session is longer than the freed window',
        {},
        { durationMinutes: 300 },
      ],
      ['a candidate with an offer already in flight', { offered: true }, {}],
    ] as const)('skips %s', async (_label, entry, current) => {
      const { freed } = await scenario({ ...entry }, { ...current });
      await assistantFor(t, owner).matcher.matchFreedSlot(freedOf(freed));
      await noProposal();
    });

    it('skips a candidate who prefers a different artist', async () => {
      const other = await t.prisma.staff.create({
        data: {
          email: 'other@example.com',
          passwordHash: 'x',
          name: 'אחר',
          role: 'staff',
        },
      });
      const { freed } = await scenario({ preferredStaffId: other.id });
      await assistantFor(t, owner).matcher.matchFreedSlot(freedOf(freed));
      await noProposal();
    });

    it('does not offer a slot somebody took again in the meantime', async () => {
      const { freed } = await scenario();
      await makeAppointment(t, (await makeCustomer(t)).id, {
        staffId: owner.staff.id,
        status: 'confirmed',
        startTime: freed.startTime,
        durationMinutes: 120,
      });
      await assistantFor(t, owner).matcher.matchFreedSlot(freedOf(freed));
      await noProposal();
    });

    it('picks the candidate whose own appointment is soonest', async () => {
      const { freed } = await scenario({}, { days: 9 });
      const sooner = await makeCustomer(t, { name: 'מוקדמת' });
      const soonerAppt = await makeAppointment(t, sooner.id, {
        staffId: owner.staff.id,
        status: 'confirmed',
        startTime: at(4, '12:00'),
        durationMinutes: 120,
      });
      await t.prisma.waitlistEntry.create({
        data: {
          customerId: sooner.id,
          currentAppointmentId: soonerAppt.id,
          status: 'watching',
          source: 'staff_manual',
        },
      });
      await assistantFor(t, owner).matcher.matchFreedSlot(freedOf(freed));
      expect((await t.prisma.mcpConversation.findFirstOrThrow()).title).toBe(
        'הצעת מילוי תור — מוקדמת',
      );
    });
  });

  describe('waitlist tools (waitlist.server.test.ts)', () => {
    it('add_to_waitlist needs an active appointment, then creates a watching entry', async () => {
      const customer = await makeCustomer(t, { name: 'דנה' });
      const tools = assistantFor(t, owner);
      expect(
        (await tools.call('add_to_waitlist', { customerId: customer.id }))
          .message,
      ).toContain('אין תור פעיל');
      await expect(
        tools.registry.commit(
          'add_to_waitlist',
          { customerId: customer.id },
          tools.actor,
        ),
      ).rejects.toThrow('אין תור פעיל');

      const appt = await makeAppointment(t, customer.id, {
        staffId: owner.staff.id,
        status: 'confirmed',
        startTime: at(6, '12:00'),
      });
      expect(
        (
          await tools.call('add_to_waitlist', {
            customerId: customer.id,
            notBefore: ymd(inDays(2)),
          })
        ).status,
      ).toBe('pending_approval');
      await tools.registry.commit(
        'add_to_waitlist',
        {
          customerId: customer.id,
          preferredStaffId: owner.staff.id,
          notBefore: ymd(inDays(2)),
        },
        tools.actor,
      );
      const entry = await t.prisma.waitlistEntry.findFirstOrThrow();
      expect(entry).toMatchObject({
        status: 'watching',
        currentAppointmentId: appt.id,
        preferredStaffId: owner.staff.id,
        source: 'staff_manual',
      });
      expect(entry.notBefore).toBeTruthy();
    });

    it('remove_from_waitlist cancels the entry and clears an in-flight offer', async () => {
      const { waitlist } = await scenario({ offered: true, status: 'offered' });
      const tools = assistantFor(t, owner);
      await tools.registry.commit(
        'remove_from_waitlist',
        { waitlistEntryId: waitlist.id },
        tools.actor,
      );
      expect(
        await t.prisma.waitlistEntry.findUniqueOrThrow({
          where: { id: waitlist.id },
        }),
      ).toMatchObject({ status: 'cancelled', offeredAppointmentId: null });
    });

    it('list_waitlist filters by status', async () => {
      await scenario();
      const tools = assistantFor(t, owner);
      expect((await tools.call('list_waitlist', {})).data).toHaveLength(1);
      expect(
        (await tools.call('list_waitlist', { status: 'booked' })).data,
      ).toEqual([]);
      expect((await tools.call('list_waitlist', {})).data[0]).toMatchObject({
        customerName: 'דנה',
        statusLabel: 'ממתין/ה למשבצת מוקדמת',
      });
    });

    it('record_waitlist_response: a yes points at create_appointment with the offered slot', async () => {
      const { waitlist, freed, customer } = await scenario({
        status: 'offered',
        offered: true,
      });
      const out = await assistantFor(t, owner).call(
        'record_waitlist_response',
        { waitlistEntryId: waitlist.id, customerAccepted: true },
      );
      expect(out.data).toMatchObject({
        customerId: customer.id,
        staffId: owner.staff.id,
        date: ymd(freed.startTime),
        timeSlot: '10:00',
        durationMinutes: 120,
      });
      expect(out.message).toContain('create_appointment');
      expect(
        (
          await t.prisma.waitlistEntry.findUniqueOrThrow({
            where: { id: waitlist.id },
          })
        ).status,
      ).toBe('customer_accepted');
    });

    it('record_waitlist_response: a no frees the slot and offers it to the next candidate', async () => {
      const { waitlist, freed } = await scenario({
        status: 'offered',
        offered: true,
      });
      const next = await makeCustomer(t, { name: 'הבאה' });
      const nextAppt = await makeAppointment(t, next.id, {
        staffId: owner.staff.id,
        status: 'confirmed',
        startTime: at(8, '12:00'),
        durationMinutes: 120,
      });
      await t.prisma.waitlistEntry.create({
        data: {
          customerId: next.id,
          currentAppointmentId: nextAppt.id,
          status: 'watching',
          source: 'staff_manual',
        },
      });
      await assistantFor(t, owner).call('record_waitlist_response', {
        waitlistEntryId: waitlist.id,
        customerAccepted: false,
      });
      expect(
        await t.prisma.waitlistEntry.findUniqueOrThrow({
          where: { id: waitlist.id },
        }),
      ).toMatchObject({
        status: 'customer_declined',
        offeredAppointmentId: null,
      });
      const entries = await t.prisma.waitlistEntry.findMany({
        where: { status: 'watching' },
      });
      expect(entries.map((e) => e.offeredAppointmentId)).toEqual([freed.id]);
      expect((await t.prisma.mcpConversation.findFirstOrThrow()).title).toBe(
        'הצעת מילוי תור — הבאה',
      );
    });
  });

  describe('offer_waitlist_slot commit', () => {
    const offered = () => scenario({ status: 'watching', offered: true });

    it('sends the question on WhatsApp, stores it and marks the entry offered', async () => {
      const { waitlist, freed, customer } = await offered();
      await makeConversation(t, customer.id, { status: 'bot_active' });
      const tools = assistantFor(t, owner);
      await tools.registry.commit(
        'offer_waitlist_slot',
        { waitlistEntryId: waitlist.id, freedAppointmentId: freed.id },
        tools.actor,
      );
      expect(t.whatsapp.sentText).toHaveLength(1);
      expect(t.whatsapp.sentText[0]?.body).toContain(
        `${ymd(freed.startTime)} בשעה 10:00`,
      );
      expect(
        (
          await t.prisma.waitlistEntry.findUniqueOrThrow({
            where: { id: waitlist.id },
          })
        ).status,
      ).toBe('offered');
      expect(
        await t.prisma.message.count({
          where: { direction: 'outbound', senderType: 'staff' },
        }),
      ).toBe(1);
    });

    it('says in Hebrew that the customer is outside the 24 h window, and re-throws other failures', async () => {
      const { waitlist, freed, customer } = await offered();
      await makeConversation(t, customer.id, { status: 'bot_active' });
      const tools = assistantFor(t, owner);
      t.whatsapp.failSendWith = new WhatsAppApiError(
        'Re-engagement message',
        131047,
        'x',
        400,
      );
      await expect(
        tools.registry.commit(
          'offer_waitlist_slot',
          { waitlistEntryId: waitlist.id, freedAppointmentId: freed.id },
          tools.actor,
        ),
      ).rejects.toThrow('מחוץ לחלון 24 השעות');
      t.whatsapp.failSendWith = new WhatsAppApiError('Boom', 131000, 'x', 500);
      await expect(
        tools.registry.commit(
          'offer_waitlist_slot',
          { waitlistEntryId: waitlist.id, freedAppointmentId: freed.id },
          tools.actor,
        ),
      ).rejects.toThrow('שליחת ההודעה נכשלה');
      expect(
        (
          await t.prisma.waitlistEntry.findUniqueOrThrow({
            where: { id: waitlist.id },
          })
        ).status,
      ).toBe('watching');
    });

    it('refuses when the offered slot is gone', async () => {
      const { waitlist } = await scenario();
      const tools = assistantFor(t, owner);
      await expect(
        tools.registry.commit(
          'offer_waitlist_slot',
          { waitlistEntryId: waitlist.id },
          tools.actor,
        ),
      ).rejects.toThrow('כבר אינה זמינה');
    });
  });

  describe('wired to the calendar', () => {
    it('cancelling an appointment in the calendar offers the freed slot to the waitlist, and drops entries watching it', async () => {
      const { freed, waitlist } = await scenario();
      await t.prisma.appointment.update({
        where: { id: freed.id },
        data: { status: 'confirmed' },
      });
      const watcher = await makeCustomer(t, { name: 'עוקבת' });
      await t.prisma.waitlistEntry.create({
        data: {
          customerId: watcher.id,
          currentAppointmentId: freed.id,
          status: 'watching',
          source: 'staff_manual',
        },
      });
      await t
        .http()
        .patch(`/v1/appointments/${freed.id}`)
        .set(bearer(owner))
        .send({ status: 'cancelled' })
        .expect(200);
      expect((await t.prisma.mcpConversation.findFirstOrThrow()).title).toBe(
        'הצעת מילוי תור — דנה',
      );
      expect(
        (
          await t.prisma.waitlistEntry.findUniqueOrThrow({
            where: { id: waitlist.id },
          })
        ).offeredAppointmentId,
      ).toBe(freed.id);
      expect(
        (
          await t.prisma.waitlistEntry.findFirstOrThrow({
            where: { customerId: watcher.id },
          })
        ).status,
      ).toBe('cancelled');
    });

    it('a failing listener never fails the cancellation', async () => {
      const { freed } = await scenario();
      await t.prisma.appointment.update({
        where: { id: freed.id },
        data: { status: 'confirmed' },
      });
      const spy = vi
        .spyOn(assistantFor(t, owner).matcher, 'matchFreedSlot')
        .mockRejectedValueOnce(new Error('boom'));
      await t
        .http()
        .patch(`/v1/appointments/${freed.id}`)
        .set(bearer(owner))
        .send({ status: 'cancelled' })
        .expect(200);
      spy.mockRestore();
      expect(
        (
          await t.prisma.appointment.findUniqueOrThrow({
            where: { id: freed.id },
          })
        ).status,
      ).toBe('cancelled');
    });

    it('the bot replacing a hold, or cancelling one, frees it for the waitlist too', async () => {
      const { customer: waiting } = await scenario();
      const holder = await makeCustomer(t, { name: 'מחזיק' });
      const hold = await makeAppointment(t, holder.id, {
        staffId: owner.staff.id,
        status: 'pending',
        startTime: at(2, '10:00'),
        durationMinutes: 120,
      });
      await t.prisma.appointment.updateMany({
        where: { customerId: { not: holder.id }, status: 'cancelled' },
        data: { status: 'confirmed', startTime: at(1, '10:00') },
      });
      await t.app
        .get(AppointmentsService)
        .cancel(hold.id, attribution('bot', 'request_cancel'));
      expect(await t.prisma.mcpConversation.count()).toBe(1);
      expect(waiting.id).toBeTruthy();
    });
  });
});
