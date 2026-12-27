import { AppointmentAvailabilityService } from '../src/domain/appointments/availability/availability.service.js';
import { BookingEngineService } from '../src/flows/booking-engine/booking-engine.service.js';
import { OutboxService } from '../src/platform/outbox/outbox.service.js';
import { signOAuthState } from '../src/integrations/google-calendar/google-oauth-state.js';
import { GoogleOutboxWorker } from '../src/flows/google-sync/google-outbox.worker.js';
import {
  makeAppointment,
  makeCustomer,
  makeProject,
} from './helpers/factories.js';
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
const at = (days: number, hhmm: string) =>
  new Date(`${ymd(inDays(days))}T${hhmm}:00`);

/** google-sync.test.ts, calendar-disconnect.test.ts, staff-google-calendar-connect.test.ts and the outbox of the old server. */
describe('Google Calendar (e2e)', () => {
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
  });
  afterAll(() => t.close());

  const secret = () => process.env.JWT_SECRET ?? '';
  const connect = (as: SessionBody, staffId: string) =>
    t
      .http()
      .post(`/v1/staff/${staffId}/google-calendar/connect`)
      .set(bearer(as));
  const callback = (query: string) =>
    t.http().get(`/v1/google-calendar/oauth/callback?${query}`);
  const connected = async (staff = artist) => {
    await callback(
      `code=ok&state=${encodeURIComponent(signOAuthState(staff.staff.id, secret()))}`,
    ).expect(302);
  };
  const booked = async (
    extra: Parameters<typeof makeAppointment>[2] = {},
    staffId = artist.staff.id,
  ) => {
    const customer = await makeCustomer(t, {
      name: 'דנה',
    });
    const project = await makeProject(t, customer.id);
    return makeAppointment(t, customer.id, {
      projectId: project.id,
      staffId,
      status: 'confirmed',
      startTime: at(5, '14:00'),
      durationMinutes: 180,
      tattooDescription: 'ורד',
      depositAmount: 200,
      priceMax: 1200,
      ...extra,
    });
  };
  const deposit = (a: { id: string; projectId: string | null }) =>
    t.prisma.payment.create({
      data: {
        projectId: a.projectId!,
        appointmentId: a.id,
        kind: 'deposit',
        method: 'bit',
        amount: 200,
        status: 'verified',
      },
    });
  const push = (id: string) =>
    t.http().post(`/v1/appointments/${id}/google-sync`).set(bearer(owner));
  const reload = (id: string) =>
    t.prisma.appointment.findUniqueOrThrow({ where: { id } });

  describe('connecting (staff-google-calendar-connect.test.ts)', () => {
    it('needs a session', async () => {
      await t
        .http()
        .post(`/v1/staff/${artist.staff.id}/google-calendar/connect`)
        .expect(401);
    });
    it('lets an artist connect only their own calendar, and an admin anyone’s', async () => {
      await connect(artist, owner.staff.id).expect(403);
      const own = await connect(artist, artist.staff.id).expect(200);
      expect(own.body.authUrl).toContain('accounts.google.com');
      await connect(owner, artist.staff.id).expect(200);
    });
    it('says so while Google is not configured on the server', async () => {
      t.google.configured = false;
      const res = await connect(artist, artist.staff.id).expect(503);
      expect(res.body.code).toBe('google_not_configured');
    });
  });

  describe('the callback', () => {
    it('stores the tokens encrypted, sends the person back to the app, and pushes what is already confirmed', async () => {
      const existing = await booked({}, artist.staff.id);
      await deposit(existing);
      const state = signOAuthState(artist.staff.id, secret());
      const res = await callback(
        `code=ok&state=${encodeURIComponent(state)}`,
      ).expect(302);
      expect(res.headers.location).toBe(
        'http://localhost:3000/settings/google-calendar?status=connected',
      );
      const row = await t.prisma.googleCredential.findUniqueOrThrow({
        where: { staffId: artist.staff.id },
      });
      expect(row.accessToken).not.toContain('access-ok');
      expect(row.refreshToken).not.toContain('refresh-ok');
      expect(row).toMatchObject({
        googleAccountEmail: 'artist@example.com',
        googleCalendarId: 'artist@example.com',
      });
      expect((await reload(existing.id)).googleSyncStatus).toBe('synced');
      expect(t.google.events.size).toBe(1);
    });

    it('refuses a forged, expired or missing state, and a refused or failed consent, without storing anything', async () => {
      const bad = async (query: string, error: string) => {
        const res = await callback(query).expect(302);
        expect(res.headers.location).toContain(`status=error&error=${error}`);
      };
      await bad('code=ok&state=garbage', 'invalid_state');
      await bad(
        `code=ok&state=${encodeURIComponent(signOAuthState(artist.staff.id, secret(), Date.now() - 16 * 60_000))}`,
        'invalid_state',
      );
      await bad('error=access_denied', 'access_denied');
      await bad('', 'missing_code');
      await bad(
        `code=bad&state=${encodeURIComponent(signOAuthState(artist.staff.id, secret()))}`,
        'invalid_grant',
      );
      expect(await t.prisma.googleCredential.count()).toBe(0);
    });

    it('shows the Google account picture as the member’s avatar while connected, and none after', async () => {
      const avatar = async () =>
        (
          await t
            .http()
            .get(`/v1/staff/${artist.staff.id}`)
            .set(bearer(owner))
            .expect(200)
        ).body.avatarUrl;
      expect(await avatar()).toBeNull();
      await connected();
      expect(await avatar()).toBe('https://pics.example/a.png');
      const list = await t
        .http()
        .get('/v1/staff')
        .set(bearer(owner))
        .expect(200);
      expect(
        list.body.find((s: { id: string }) => s.id === artist.staff.id)
          .avatarUrl,
      ).toBe('https://pics.example/a.png');
      await t
        .http()
        .delete(`/v1/staff/${artist.staff.id}/google-calendar`)
        .set(bearer(artist))
        .expect(204);
      expect(await avatar()).toBeNull();
    });

    it('lists who connected, and an artist can disconnect only themselves', async () => {
      await connected();
      const { body } = await t
        .http()
        .get('/v1/google-calendar/connections')
        .set(bearer(owner))
        .expect(200);
      expect(body).toMatchObject([
        {
          staffId: artist.staff.id,
          staffName: 'מאיה',
          email: 'artist@example.com',
        },
      ]);
      await t
        .http()
        .delete(`/v1/staff/${artist.staff.id}/google-calendar`)
        .set(
          bearer(
            await addMember(t, owner, {
              name: 'אחר',
              email: 'o@example.com',
              role: 'staff',
            }),
          ),
        )
        .expect(403);
      await t
        .http()
        .delete(`/v1/staff/${artist.staff.id}/google-calendar`)
        .set(bearer(artist))
        .expect(204);
      expect(await t.prisma.googleCredential.count()).toBe(0);
    });
  });

  describe('pushing appointments (google-sync.test.ts)', () => {
    it('a confirmed appointment with its deposit becomes an event the artist can read, and a change updates it', async () => {
      await connected();
      const a = await booked();
      await deposit(a);
      await push(a.id).expect(200);
      const row = await reload(a.id);
      expect(row.googleSyncStatus).toBe('synced');
      const event = t.google.events.get(row.googleEventId!)!;
      expect(event.input.title).toBe('דנה — תור קעקוע');
      expect(event.input.description?.split('\n')[0]).toBe(
        `לפרויקט באפליקציה: http://localhost:3000/projects/${a.projectId}`,
      );
      expect(event.input.description).toMatch(/טלפון: \+972/);
      expect(event.input.description).toContain('תיאור: ורד');
      expect(event.input.description).toContain('מחיר: 1200 ₪');
      expect(event.input.description).toContain('משך: 3 שעות');
      expect(
        new Date(event.input.endsAt).getTime() -
          new Date(event.input.startsAt).getTime(),
      ).toBe(3 * HOUR);
      expect(event.calendarId).toBe('artist@example.com');

      await t
        .http()
        .patch(`/v1/appointments/${a.id}`)
        .set(bearer(owner))
        .send({ durationMinutes: 240 })
        .expect(200);
      expect(t.google.events.size).toBe(1);
      expect(
        t.google.events.get(row.googleEventId!)!.input.description,
      ).toContain('משך: 4 שעות');
    });

    it('does not push one whose deposit is unpaid, or that is not confirmed, or has no artist; a free one is pushed', async () => {
      await connected();
      const unpaid = await booked();
      const pending = await booked({ status: 'pending', depositAmount: 0 });
      const noStaff = await booked({ staffId: null, depositAmount: 0 });
      const free = await booked({ depositAmount: 0, kind: 'consultation' });
      for (const x of [unpaid, pending, noStaff, free]) await push(x.id);
      expect((await reload(unpaid.id)).googleEventId).toBeNull();
      expect((await reload(pending.id)).googleEventId).toBeNull();
      expect((await reload(noStaff.id)).googleEventId).toBeNull();
      const sent = t.google.events.get((await reload(free.id)).googleEventId!)!;
      expect(sent.input.title).toContain('פגישת סקיצה / ייעוץ');
      expect(sent.input.description).toContain(`/projects/${free.projectId}`);
      expect(t.google.events.size).toBe(1);
    });

    it('takes the event down when the appointment is cancelled', async () => {
      await connected();
      const a = await booked({ depositAmount: 0 });
      await push(a.id);
      expect(t.google.events.size).toBe(1);
      await t
        .http()
        .patch(`/v1/appointments/${a.id}`)
        .set(bearer(owner))
        .send({ status: 'cancelled' })
        .expect(200);
      expect(t.google.events.size).toBe(0);
      expect(await reload(a.id)).toMatchObject({
        googleEventId: null,
        googleSyncStatus: null,
      });
    });

    it('syncs on create through the calendar API as well', async () => {
      await connected();
      const customer = await makeCustomer(t, { name: 'דנה' });
      await t.prisma.staff.update({
        where: { id: artist.staff.id },
        data: { workHours: openAllWeek() },
      });
      await t
        .http()
        .post('/v1/appointments')
        .set(bearer(owner))
        .send({
          customerId: customer.id,
          staffId: artist.staff.id,
          startTime: at(6, '11:00').toISOString(),
          status: 'confirmed',
          allowException: true,
        })
        .expect(201);
      expect(t.google.events.size).toBe(1);
    });

    it('recreates an event that was deleted in Google', async () => {
      await connected();
      const a = await booked({ depositAmount: 0 });
      await push(a.id);
      t.google.events.clear();
      await push(a.id).expect(200);
      expect(t.google.events.size).toBe(1);
      expect((await reload(a.id)).googleSyncStatus).toBe('synced');
    });

    it('follows what the booking engine does: a studio cancel by the engine removes the event', async () => {
      await connected();
      const a = await booked({ depositAmount: 0 });
      await push(a.id).expect(200);
      expect(t.google.events.size).toBe(1);
      await t.app
        .get(BookingEngineService)
        .run((tx, steps) =>
          t.app
            .get(BookingEngineService)
            .appointment(tx, steps, a.id, 'studio_cancelled', 'staff'),
        );
      expect(t.google.events.size).toBe(0);
      expect((await reload(a.id)).googleEventId).toBeNull();
    });

    it('does not make a second event when Google only fails to patch the first', async () => {
      await connected();
      const a = await booked({ depositAmount: 0 });
      await push(a.id);
      t.google.fail.patch = new Error('quota');
      await push(a.id);
      expect(t.google.events.size).toBe(1);
      expect((await reload(a.id)).googleSyncStatus).toBe('push_failed');
    });

    it('marks push_failed and tells staff when the artist never connected, or Google fails; retry succeeds later', async () => {
      const a = await booked({ depositAmount: 0 });
      const first = await push(a.id).expect(200);
      expect(first.body).toEqual({ ok: false, syncStatus: 'push_failed' });
      expect(
        (
          await t.prisma.notification.findFirstOrThrow({
            where: { title: 'שגיאת סנכרון ליומן גוגל' },
          })
        ).message,
      ).toContain('טרם חיבר');

      t.google.fail.insert = new Error('quota');
      await connected(); // connecting pushes what is confirmed, and Google refuses
      expect((await reload(a.id)).googleSyncStatus).toBe('push_failed');
      expect(
        (
          await t.prisma.notification.findMany({
            where: { title: 'שגיאת סנכרון ליומן גוגל' },
            orderBy: { createdAt: 'desc' },
          })
        )[0]!.message,
      ).toContain('נכשל');
      t.google.fail = {};
      expect((await push(a.id)).body).toEqual({
        ok: true,
        syncStatus: 'synced',
      });
      await t
        .http()
        .post('/v1/appointments/nope/google-sync')
        .set(bearer(owner))
        .expect(404);
    });

    it('syncs every upcoming confirmed appointment when the artist connects, whether or not it had an event', async () => {
      const a = await booked({ depositAmount: 0 });
      const b = await booked({ depositAmount: 0, startTime: at(7, '10:00') });
      await t.prisma.appointment.update({
        where: { id: a.id },
        data: { googleEventId: 'stale', googleSyncStatus: 'push_failed' },
      });
      await connected();
      expect((await reload(a.id)).googleSyncStatus).toBe('synced');
      expect((await reload(b.id)).googleSyncStatus).toBe('synced');
      expect(t.google.events.size).toBe(2);
    });

    it('disconnecting removes the events the studio made, revokes the grant, and forgets the tokens', async () => {
      await connected();
      const a = await booked({ depositAmount: 0 });
      await push(a.id);
      await t
        .http()
        .delete(`/v1/staff/${artist.staff.id}/google-calendar`)
        .set(bearer(owner))
        .expect(204);
      expect(t.google.events.size).toBe(0);
      expect(t.google.revoked).toEqual(['refresh-ok']);
      expect(await reload(a.id)).toMatchObject({
        googleEventId: null,
        googleSyncStatus: null,
      });
      expect(await t.prisma.googleCredential.count()).toBe(0);
    });
  });

  describe('tokens', () => {
    it('renews an expired access token once for parallel calls (bug 28)', async () => {
      await connected();
      await t.prisma.googleCredential.update({
        where: { staffId: artist.staff.id },
        data: { tokenExpiresAt: new Date(Date.now() - HOUR) },
      });
      const a = await booked({ depositAmount: 0 });
      const b = await booked({ depositAmount: 0, startTime: at(6, '10:00') });
      await Promise.all([push(a.id), push(b.id)]);
      expect(t.google.refreshes).toBe(1);
      expect(
        [...t.google.events.values()].every((e) =>
          e.accessToken.startsWith('renewed-'),
        ),
      ).toBe(true);
    });

    it('a refresh Google refuses is a failed sync, not a crash', async () => {
      await connected();
      await t.prisma.googleCredential.update({
        where: { staffId: artist.staff.id },
        data: { tokenExpiresAt: new Date(Date.now() - HOUR) },
      });
      t.google.fail.refresh = new Error('invalid_grant');
      const a = await booked({ depositAmount: 0 });
      expect((await push(a.id)).body.syncStatus).toBe('push_failed');
    });
  });

  describe('the artist’s own Google events block the slot (bug 24)', () => {
    const check = (timeSlot: string) =>
      t.app.get(AppointmentAvailabilityService).checkAvailability({
        staffId: artist.staff.id,
        date: ymd(inDays(5)),
        timeSlot,
        durationHours: 1,
      });
    const event = (start: string, end: string, extra: object = {}) => ({
      id: `p-${start}`,
      start: { dateTime: at(5, start).toISOString() },
      end: { dateTime: at(5, end).toISOString() },
      ...extra,
    });
    beforeEach(async () => {
      await t.prisma.staff.update({
        where: { id: artist.staff.id },
        data: { workHours: openAllWeek() },
      });
      await connected();
    });

    it('refuses a slot inside a personal event, ignores free and cancelled ones', async () => {
      t.google.personal = [
        event('12:00', '14:00'),
        event('15:00', '16:00', { transparency: 'transparent' }),
        event('16:00', '17:00', { status: 'cancelled' }),
      ];
      expect(await check('12:30')).toMatchObject({
        available: false,
        reason: 'slot_taken',
      });
      expect((await check('15:00')).available).toBe(true);
      expect((await check('16:00')).available).toBe(true);
    });

    it('does not block itself with the events it made', async () => {
      const a = await booked({ depositAmount: 0, startTime: at(5, '10:00') });
      await push(a.id);
      const eventId = (await reload(a.id)).googleEventId!;
      t.google.personal = [{ ...event('10:00', '13:00'), id: eventId }];
      await t.prisma.appointment.update({
        where: { id: a.id },
        data: { status: 'cancelled' },
      });
      await t.prisma.appointment.update({
        where: { id: a.id },
        data: { status: 'confirmed' },
      });
      // The appointment itself still occupies 10:00-13:00; 14:00 is free, and the event with its id adds nothing extra.
      expect((await check('13:00')).available).toBe(true);
    });

    it('a Google outage never makes availability fail', async () => {
      t.google.fail.list = new Error('503');
      expect((await check('12:30')).available).toBe(true);
    });
  });

  describe('the outbox: the delete-event handler', () => {
    it('treats a disconnected artist, a bad payload and an unknown kind as settled', async () => {
      const handler = t.app.get(GoogleOutboxWorker);
      expect(
        await handler.deleteEvent({
          appointmentId: 'x',
          staffId: artist.staff.id,
          googleEventId: 'ev',
        }),
      ).toEqual({ status: 'done' });
      expect(await handler.deleteEvent({ nope: 1 })).toMatchObject({
        status: 'failed',
      });
      await t.prisma.outboxEvent.create({
        data: {
          kind: 'gcal_delete_event',
          payload: {},
          availableAt: new Date(Date.now() - 1000),
        },
      });
      await t.app.get(OutboxService).drain();
      expect((await t.prisma.outboxEvent.findFirstOrThrow()).status).toBe(
        'failed',
      );
    });
  });
});
