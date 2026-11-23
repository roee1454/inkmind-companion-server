import { EventsService } from '../src/infra/events/events.service.js';
import type { DomainEvent } from '../src/infra/events/domain-event.js';
import { attribution } from '../src/common/domain/attribution.js';
import { AppointmentsService } from '../src/modules/appointments/appointments.service.js';
import { signOAuthState } from '../src/modules/google-calendar/google-oauth-state.js';
import { LifecycleService } from '../src/modules/lifecycle/lifecycle.service.js';
import { OutboxService } from '../src/modules/outbox/outbox.service.js';
import { SettingsService } from '../src/modules/settings/settings.service.js';
import {
  makeAppointment,
  makeConversation,
  makeCustomer,
  makeProject,
} from './helpers/factories.js';
import { inDays } from './helpers/assistant.js';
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

/**
 * One `appointment.changed` after every committed write: whoever writes an appointment, Google, the
 * Companion and the waitlist hear about it. Each test pins a writer that used to skip one of them.
 */
describe('Appointment changes reach every subscriber (e2e)', () => {
  let t: TestApp;
  let owner: SessionBody;
  let artist: SessionBody;

  beforeAll(async () => {
    t = await createTestApp();
  });
  beforeEach(async () => {
    await resetDatabase(t);
    t.google.reset();
    owner = await bootstrapOwner(t);
    artist = await addMember(t, owner, {
      name: 'מאיה',
      email: 'maya@example.com',
      role: 'staff',
    });
    await t.app.get(SettingsService).update({
      paymentInstructions: 'ביט 050-1234567',
      depositAmount: 200,
      healthDeclarationFormUrl: 'https://form.test/h',
    });
    await t
      .http()
      .get(
        `/v1/google-calendar/oauth/callback?code=ok&state=${encodeURIComponent(signOAuthState(artist.staff.id, process.env.JWT_SECRET ?? ''))}`,
      )
      .expect(302);
  });
  afterAll(() => t.close());

  const booked = async (
    extra: Parameters<typeof makeAppointment>[2] = {},
    customerData: Parameters<typeof makeCustomer>[1] = {},
  ) => {
    const customer = await makeCustomer(t, { name: 'דנה', ...customerData });
    const project = await makeProject(t, customer.id);
    const appointment = await makeAppointment(t, customer.id, {
      projectId: project.id,
      staffId: artist.staff.id,
      status: 'confirmed',
      startTime: inDays(5),
      durationMinutes: 120,
      depositAmount: 0,
      ...extra,
    });
    return { customer, project, appointment };
  };
  /** The state of an appointment as Google has it: pushed once, the way the retry button does. */
  const inGoogle = async (id: string) => {
    await t
      .http()
      .post(`/v1/appointments/${id}/google-sync`)
      .set(bearer(owner))
      .expect(200);
    expect(t.google.events.size).toBe(1);
    return (await reload(id)).googleEventId!;
  };
  const reload = (id: string) =>
    t.prisma.appointment.findUniqueOrThrow({ where: { id } });

  describe('Google follows every writer', () => {
    it('a consultation the lifecycle completes leaves the artist calendar', async () => {
      const { appointment } = await booked({
        kind: 'consultation',
        startTime: new Date(Date.now() - 48 * HOUR),
      });
      await inGoogle(appointment.id);

      await t.app.get(LifecycleService).tick(new Date());

      expect((await reload(appointment.id)).status).toBe('completed');
      expect(t.google.events.size).toBe(0);
      expect((await reload(appointment.id)).googleEventId).toBeNull();
    });

    it('a session staff close leaves the artist calendar', async () => {
      const { appointment } = await booked({
        kind: 'session',
        startTime: new Date(Date.now() - 3 * HOUR),
      });
      await inGoogle(appointment.id);

      await t
        .http()
        .post(`/v1/appointments/${appointment.id}/close-session`)
        .set(bearer(owner))
        .send({
          finalPrice: 900,
          chargeWaived: false,
          payments: [],
          completesProject: false,
        })
        .expect(200);

      expect(t.google.events.size).toBe(0);
    });

    it('moving an appointment to another project brings its event up to date', async () => {
      const { customer, appointment } = await booked();
      const eventId = await inGoogle(appointment.id);
      const target = await makeProject(t, customer.id);
      const event = t.google.events.get(eventId)!;
      event.input = { ...event.input, description: 'out of date' };

      await t
        .http()
        .put(`/v1/projects/${target.id}/appointments/${appointment.id}`)
        .set(bearer(owner))
        .expect(200);

      expect(t.google.events.get(eventId)!.input.description).toContain(
        'משך: 2 שעות',
      );
    });

    it('a free sketch staff confirm after the health declaration is put in Google', async () => {
      const { customer, appointment } = await booked({
        status: 'pending',
        kind: 'consultation',
        durationMinutes: 30,
      });
      const conversation = await makeConversation(t, customer.id, {
        state: 'AWAIT_HEALTH_NOTICE',
        whatsappWindowExpiresAt: new Date(Date.now() + HOUR),
      });

      await t
        .http()
        .post(`/v1/conversations/${conversation.id}/health-declaration/confirm`)
        .set(bearer(owner))
        .expect(200);

      expect((await reload(appointment.id)).status).toBe('confirmed');
      expect(t.google.events.size).toBe(1);
    });

    it('a free sketch confirmed by the health form is put in Google even when the 24-hour window is closed', async () => {
      const { customer, appointment } = await booked(
        { status: 'pending', kind: 'consultation', durationMinutes: 45 },
        { phone: '+972501234567' },
      );
      await makeConversation(t, customer.id, {
        state: 'AWAIT_HEALTH_NOTICE',
        whatsappWindowExpiresAt: new Date(Date.now() - 1000),
      });

      await t
        .http()
        .post('/v1/webhooks/health-declaration')
        .set('x-webhook-secret', 'health-secret-test')
        .send({
          'שם מלא': 'דנה כהן',
          'מספר טלפון נייד': '0501234567',
          'האם את בהריון או תקופת הנקה?': 'לא',
        })
        .expect(200);

      expect((await reload(appointment.id)).status).toBe('confirmed');
      expect(t.whatsapp.sentText).toEqual([]);
      expect(t.google.events.size).toBe(1);
    });

    it('a change whose reaction never ran is picked up from the outbox', async () => {
      const { appointment } = await booked();
      await t.prisma.outboxEvent.create({
        data: {
          kind: 'gcal_sync_appointment',
          payload: { appointmentId: appointment.id },
          availableAt: new Date(),
        },
      });

      await t.app.get(OutboxService).drain();

      expect(t.google.events.size).toBe(1);
      expect((await reload(appointment.id)).googleSyncStatus).toBe('synced');
    });
  });

  describe('the Companion hears about every writer', () => {
    it('a booking the bot cancels is announced like a staff edit', async () => {
      const { customer, appointment } = await booked({ status: 'pending' });
      const heard: DomainEvent[] = [];
      const subscription = t.app
        .get(EventsService)
        .stream.subscribe((event) => heard.push(event));

      await t.app
        .get(AppointmentsService)
        .cancel(appointment.id, attribution('bot', 'request_cancel'));
      subscription.unsubscribe();

      expect(heard).toEqual(
        expect.arrayContaining([
          { type: 'appointment.updated', appointmentId: appointment.id },
          { type: 'customer.updated', customerId: customer.id },
        ]),
      );
    });
  });

  describe('a cancellation has one waitlist rule', () => {
    it('a staff cancel sends offers of the slot back to waiting, as a bot cancel does', async () => {
      const { appointment } = await booked();
      const other = await makeCustomer(t, { name: 'עוקבת' });
      const otherAppointment = await makeAppointment(t, other.id, {
        staffId: artist.staff.id,
        status: 'confirmed',
        startTime: inDays(9),
      });
      const entry = await t.prisma.waitlistEntry.create({
        data: {
          customerId: other.id,
          currentAppointmentId: otherAppointment.id,
          offeredAppointmentId: appointment.id,
          status: 'offered',
          source: 'staff_manual',
        },
      });

      await t
        .http()
        .patch(`/v1/appointments/${appointment.id}`)
        .set(bearer(owner))
        .send({ status: 'cancelled' })
        .expect(200);

      expect(
        await t.prisma.waitlistEntry.findUniqueOrThrow({
          where: { id: entry.id },
        }),
      ).toMatchObject({ status: 'watching', offeredAppointmentId: null });
    });
  });
});
