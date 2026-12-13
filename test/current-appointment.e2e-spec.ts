import {
  makeAppointment,
  makeConversation,
  makeCustomer,
  makeProject,
} from './helpers/factories.js';
import { botTools } from './helpers/bot-tools.js';
import { inDays, openAllWeek, ymd } from './helpers/dates.js';
import {
  addMember,
  bearer,
  bootstrapOwner,
  createTestApp,
  resetDatabase,
  type SessionBody,
  type TestApp,
} from './helpers/test-app.js';

const HOUR = 3_600_000;
const hoursFromNow = (h: number) => new Date(Date.now() + h * HOUR);

/**
 * A customer with more than one appointment (a second piece, a friend booked along): the bot and staff
 * act on the appointment the conversation is about, never on whichever is earliest.
 */
describe('The appointment a conversation is about (e2e)', () => {
  let t: TestApp;
  let owner: SessionBody;
  const bot = () => botTools(t);

  beforeAll(async () => {
    t = await createTestApp();
  });
  beforeEach(async () => {
    await resetDatabase(t);
    owner = await bootstrapOwner(t);
    await t.prisma.staff.update({
      where: { id: owner.staff.id },
      data: { workHours: openAllWeek() },
    });
    await t.prisma.settings.create({
      data: {
        studioName: 'Inkmind',
        timezone: 'Asia/Jerusalem',
        currency: 'ILS',
        paymentInstructions: 'ביט 050',
        depositAmount: 100,
        healthDeclarationFormUrl: 'https://form.test/h',
      },
    });
  });
  afterAll(() => t.close());

  const open = async (data: Parameters<typeof makeConversation>[2] = {}) => {
    const customer = await makeCustomer(t, { name: 'דנה' });
    const conversation = await makeConversation(t, customer.id, {
      whatsappWindowExpiresAt: new Date(Date.now() + HOUR),
      status: 'bot_active',
      ...data,
    });
    return { customer, conversation };
  };
  const post = (path: string, body: object = {}) =>
    t.http().post(`/v1${path}`).set(bearer(owner)).send(body);
  const get = (path: string) => t.http().get(`/v1${path}`).set(bearer(owner));
  const reload = (id: string) =>
    t.prisma.conversation.findUniqueOrThrow({ where: { id } });
  const appointment = (id: string) =>
    t.prisma.appointment.findUniqueOrThrow({ where: { id } });

  describe('staff answer the request the bot escalated', () => {
    it('a short-notice cancel of the later appointment cancels that one, not the earliest', async () => {
      const { customer, conversation } = await open({
        state: 'AWAITING_APPOINTMENT',
      });
      const own = await makeAppointment(t, customer.id, {
        staffId: owner.staff.id,
        status: 'confirmed',
        startTime: hoursFromNow(20),
      });
      const friends = await makeAppointment(t, customer.id, {
        staffId: owner.staff.id,
        status: 'confirmed',
        startTime: hoursFromNow(26),
        tattooDescription: 'עבור נועה: פרפר בקרסול',
      });

      const result = await bot().run(
        conversation.id,
        customer.id,
        'request_cancel',
        { appointmentId: friends.id, details: 'נועה לא תוכל להגיע' },
      );
      expect(result.status).toBe('handoff');
      expect((await reload(conversation.id)).currentAppointmentId).toBe(
        friends.id,
      );

      const card = await get(
        `/conversations/${conversation.id}/active-appointment`,
      ).expect(200);
      expect(card.body.summary.id).toBe(friends.id);
      // The app sends the id of the appointment on the card.
      await post(`/conversations/${conversation.id}/cancellation/confirm`, {
        appointmentId: card.body.summary.id,
      }).expect(200);

      expect((await appointment(friends.id)).status).toBe('cancelled');
      expect((await appointment(own.id)).status).toBe('confirmed');
      // The customer's own appointment is still upcoming: the conversation keeps waiting for it.
      expect(await reload(conversation.id)).toMatchObject({
        state: 'AWAITING_APPOINTMENT',
        isStaffCalled: false,
      });
    });

    it('a reschedule request names the appointment it is about', async () => {
      const { customer, conversation } = await open({
        state: 'AWAITING_APPOINTMENT',
      });
      await makeAppointment(t, customer.id, {
        staffId: owner.staff.id,
        status: 'confirmed',
        startTime: inDays(3),
      });
      const later = await makeAppointment(t, customer.id, {
        staffId: owner.staff.id,
        status: 'confirmed',
        startTime: inDays(9),
      });
      const result = await bot().run(
        conversation.id,
        customer.id,
        'request_reschedule',
        { appointmentId: later.id, details: 'מעדיף שבוע אחרי' },
      );
      expect(result.status).toBe('success');
      expect(await reload(conversation.id)).toMatchObject({
        staffCallReason: 'reschedule_request',
        currentAppointmentId: later.id,
      });
      const card = await get(
        `/conversations/${conversation.id}/active-appointment`,
      ).expect(200);
      expect(card.body.summary.id).toBe(later.id);
    });
  });

  describe('a second piece while the first is booked', () => {
    it('quote, health declaration and deposit all act on the new hold', async () => {
      const { customer, conversation } = await open({
        state: 'AWAIT_PRICE_OFFER',
        status: 'staff_handling',
      });
      const first = await makeAppointment(t, customer.id, {
        staffId: owner.staff.id,
        status: 'confirmed',
        startTime: inDays(7),
        priceMin: 500,
        priceMax: 500,
      });
      const second = await makeAppointment(t, customer.id, {
        staffId: owner.staff.id,
        status: 'pending',
        startTime: inDays(20),
      });

      await post(`/appointments/${second.id}/price-quote`, {
        priceMinIls: 800,
        priceMaxIls: 1200,
        depositAmount: 300,
      }).expect(200);
      expect(await reload(conversation.id)).toMatchObject({
        state: 'AWAIT_HEALTH_NOTICE',
        currentAppointmentId: second.id,
      });

      await post(
        `/conversations/${conversation.id}/health-declaration/confirm`,
      ).expect(200);
      expect((await appointment(second.id)).healthDeclarationSigned).toBe(true);
      expect((await appointment(first.id)).healthDeclarationSigned).toBe(false);
      expect((await reload(conversation.id)).state).toBe('AWAIT_PAYMENT');

      t.whatsapp.sentText.length = 0;
      await post(`/conversations/${conversation.id}/deposit/confirm`).expect(
        200,
      );
      expect(await appointment(second.id)).toMatchObject({
        status: 'confirmed',
        slotConfirmed: true,
      });
      expect(
        await t.prisma.payment.findMany({
          where: { appointmentId: second.id },
        }),
      ).toMatchObject([{ kind: 'deposit', amount: 300, status: 'verified' }]);
      expect(
        await t.prisma.payment.count({ where: { appointmentId: first.id } }),
      ).toBe(0);
      expect(t.whatsapp.sentText[0].body).toContain('₪800–1200');
    });

    it('does not guess when the recorded appointment is gone and several remain', async () => {
      const { customer, conversation } = await open({
        state: 'AWAIT_PAYMENT',
        status: 'staff_handling',
      });
      const gone = await makeAppointment(t, customer.id, {
        staffId: owner.staff.id,
        status: 'cancelled',
        startTime: inDays(4),
      });
      await makeAppointment(t, customer.id, {
        staffId: owner.staff.id,
        status: 'confirmed',
        startTime: inDays(5),
      });
      await makeAppointment(t, customer.id, {
        staffId: owner.staff.id,
        status: 'pending',
        startTime: inDays(12),
        depositAmount: 200,
      });
      await t.prisma.conversation.update({
        where: { id: conversation.id },
        data: { currentAppointmentId: gone.id },
      });

      const card = await get(
        `/conversations/${conversation.id}/active-appointment`,
      ).expect(200);
      expect(card.body.summary).toBeNull();
      const res = await post(
        `/conversations/${conversation.id}/deposit/confirm`,
      ).expect(404);
      expect(res.body.code).toBe('no_active_appointment');
    });
  });

  describe('booking for two people together', () => {
    it('a friend on the same artist at the same time is not held, and the model and staff are told so', async () => {
      const { customer, conversation } = await open({
        state: 'COLLECTING_INFO',
      });
      const result = await bot().run(
        conversation.id,
        customer.id,
        'collect_tattoo_info',
        {
          type: 'tattoo',
          designDescription: 'פרפר קטן',
          placementSpot: 'פרק כף היד',
          customerDeclinedPhotos: true,
          staffId: owner.staff.id,
          date: ymd(inDays(10)),
          timeSlot: '12:00',
          additionalSessions: [
            {
              personName: 'מאיה',
              type: 'tattoo',
              designDescription: 'כוכב קטן',
              placementSpot: 'קרסול',
              staffId: owner.staff.id,
              date: ymd(inDays(10)),
              timeSlot: '12:00',
            },
          ],
        },
      );
      const holds = await t.prisma.appointment.findMany({
        where: { customerId: customer.id, status: 'pending' },
      });
      expect(holds).toHaveLength(1);
      expect(result.message).toContain('מאיה: לא נקבע');
      expect(result.message).not.toContain('מאיה: נקלט');
      expect(
        await t.prisma.notification.count({
          where: { title: { contains: 'לא נקבע תור עבור מאיה' } },
        }),
      ).toBe(1);
      expect((await reload(conversation.id)).currentAppointmentId).toBe(
        holds[0]?.id,
      );
    });

    it("a new hold for the customer never replaces the friend's", async () => {
      const roee = await addMember(t, owner, {
        name: 'רועי',
        email: 'roee@studio.test',
      });
      await t.prisma.staff.update({
        where: { id: roee.staff.id },
        data: { workHours: openAllWeek() },
      });
      const { customer, conversation } = await open({
        state: 'COLLECTING_INFO',
      });
      const booking = (timeSlot: string, friend: boolean) =>
        bot().run(conversation.id, customer.id, 'collect_tattoo_info', {
          type: 'tattoo',
          designDescription: 'פרפר',
          placementSpot: 'יד',
          customerDeclinedPhotos: true,
          staffId: owner.staff.id,
          date: ymd(inDays(10)),
          timeSlot,
          ...(friend
            ? {
                additionalSessions: [
                  {
                    personName: 'מאיה',
                    staffId: roee.staff.id,
                    date: ymd(inDays(10)),
                    timeSlot: '12:00',
                  },
                ],
              }
            : {}),
        });
      await booking('12:00', true);
      const friendHold = await t.prisma.appointment.findFirstOrThrow({
        where: { tattooDescription: { startsWith: 'עבור מאיה' } },
      });
      await t.prisma.conversation.update({
        where: { id: conversation.id },
        data: { state: 'COLLECTING_INFO' },
      });

      await booking('15:00', false);
      expect((await appointment(friendHold.id)).status).toBe('pending');
      expect(
        await t.prisma.appointment.count({
          where: { customerId: customer.id, status: 'pending' },
        }),
      ).toBe(2);
    });

    it("cancelling the friend's hold keeps the customer's own booking step", async () => {
      const { customer, conversation } = await open({
        state: 'AWAIT_HEALTH_NOTICE',
        tattooInfo: { appointmentType: 'tattoo', designDescription: 'ורד' },
      });
      const own = await makeAppointment(t, customer.id, {
        staffId: owner.staff.id,
        status: 'pending',
        startTime: inDays(5),
        depositAmount: 300,
      });
      const friend = await makeAppointment(t, customer.id, {
        staffId: owner.staff.id,
        status: 'pending',
        startTime: inDays(6),
        tattooDescription: 'עבור נועה: פרפר בקרסול',
      });
      await bot().run(conversation.id, customer.id, 'request_cancel', {
        appointmentId: friend.id,
        details: 'נועה לא מגיעה, הלקוח עדיין בא',
      });
      expect((await appointment(friend.id)).status).toBe('cancelled');
      expect((await appointment(own.id)).status).toBe('pending');
      const after = await reload(conversation.id);
      expect(after.state).toBe('AWAIT_HEALTH_NOTICE');
      expect(after.tattooInfo).toMatchObject({ designDescription: 'ורד' });
    });

    it("staff confirming the cancel of one person's hold keep the other's step", async () => {
      const { customer, conversation } = await open({
        state: 'AWAIT_HEALTH_NOTICE',
        status: 'escalated',
        isStaffCalled: true,
        staffCallReason: 'cancel_request',
        tattooInfo: { appointmentType: 'tattoo', designDescription: 'ורד' },
      });
      const own = await makeAppointment(t, customer.id, {
        staffId: owner.staff.id,
        status: 'pending',
        startTime: inDays(5),
      });
      const friend = await makeAppointment(t, customer.id, {
        staffId: owner.staff.id,
        status: 'pending',
        startTime: inDays(6),
        tattooDescription: 'עבור נועה: פרפר בקרסול',
      });
      await post(`/conversations/${conversation.id}/cancellation/confirm`, {
        appointmentId: friend.id,
      }).expect(200);
      expect((await appointment(friend.id)).status).toBe('cancelled');
      expect((await appointment(own.id)).status).toBe('pending');
      const after = await reload(conversation.id);
      expect(after).toMatchObject({
        state: 'AWAIT_HEALTH_NOTICE',
        isStaffCalled: false,
      });
      expect(after.tattooInfo).toMatchObject({ designDescription: 'ורד' });
    });

    it('refuses to cancel an appointment of another customer by id', async () => {
      const { conversation } = await open({ state: 'AWAITING_APPOINTMENT' });
      const stranger = await makeCustomer(t, { name: 'זר' });
      const theirs = await makeAppointment(t, stranger.id, {
        staffId: owner.staff.id,
        status: 'confirmed',
        startTime: inDays(3),
      });
      await post(`/conversations/${conversation.id}/cancellation/confirm`, {
        appointmentId: theirs.id,
      }).expect(404);
      expect((await appointment(theirs.id)).status).toBe('confirmed');
    });
  });

  describe('a piece under way between sessions', () => {
    it('the next session can still be booked after the conversation lost its project', async () => {
      const { customer, conversation } = await open({ state: 'COMPLETED' });
      const sleeve = await makeProject(t, customer.id, {
        title: 'שרוול',
        stage: 'in_progress',
      });
      await makeAppointment(t, customer.id, {
        projectId: sleeve.id,
        staffId: owner.staff.id,
        kind: 'session',
        status: 'completed',
        startTime: inDays(-20),
        finalPrice: 1000,
      });
      const result = await bot().run(
        conversation.id,
        customer.id,
        'start_booking',
        { scope: 'next_session' },
      );
      expect(result.status).toBe('success');
      expect((await reload(conversation.id)).activeProjectId).toBe(sleeve.id);
    });
  });
});
