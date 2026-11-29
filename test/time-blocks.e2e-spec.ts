import { AppointmentAvailabilityService } from '../src/domain/appointments/availability/availability.service.js';
import { makeAppointment, makeCustomer } from './helpers/factories.js';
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

describe('Time blocks (e2e)', () => {
  let t: TestApp;
  let owner: SessionBody;
  let availability: AppointmentAvailabilityService;

  beforeAll(async () => {
    t = await createTestApp();
    availability = t.app.get(AppointmentAvailabilityService);
  });
  beforeEach(async () => {
    await resetDatabase(t);
    owner = await bootstrapOwner(t);
    await t.prisma.staff.update({
      where: { id: owner.staff.id },
      data: { workHours: openAllWeek('09:00', '20:00') },
    });
  });
  afterAll(() => t.close());

  const at = (days: number, hhmm: string) =>
    new Date(`${ymd(inDays(days))}T${hhmm}:00`);
  const block = (as: SessionBody, body: object) =>
    t.http().post('/v1/time-blocks').set(bearer(as)).send(body);
  const mine = (
    startDays: number,
    from: string,
    endDays: number,
    to: string,
  ) => ({
    staffId: owner.staff.id,
    startTime: at(startDays, from).toISOString(),
    endTime: at(endDays, to).toISOString(),
    reason: 'מילואים',
  });

  it('needs a session', async () => {
    await t.http().get('/v1/time-blocks').expect(401);
  });

  it('creates, lists by overlap and removes', async () => {
    const { body } = await block(owner, mine(5, '10:00', 5, '14:00')).expect(
      201,
    );
    expect(body).toMatchObject({
      staffId: owner.staff.id,
      reason: 'מילואים',
      createdById: owner.staff.id,
      conflictingAppointments: 0,
    });
    const inRange = await t
      .http()
      .get('/v1/time-blocks')
      .query({
        from: at(5, '13:00').toISOString(),
        to: at(5, '15:00').toISOString(),
      })
      .set(bearer(owner))
      .expect(200);
    expect(inRange.body).toHaveLength(1);
    const outside = await t
      .http()
      .get('/v1/time-blocks')
      .query({ from: at(5, '14:00').toISOString() })
      .set(bearer(owner))
      .expect(200);
    expect(outside.body).toEqual([]);
    await t
      .http()
      .delete(`/v1/time-blocks/${body.id}`)
      .set(bearer(owner))
      .expect(204);
    await t
      .http()
      .delete(`/v1/time-blocks/${body.id}`)
      .set(bearer(owner))
      .expect(404);
  });

  it('refuses an end before the start, and an unknown artist', async () => {
    await block(owner, mine(5, '14:00', 5, '10:00')).expect(400);
    await block(owner, {
      ...mine(5, '10:00', 5, '14:00'),
      staffId: 'nobody',
    }).expect(404);
  });

  it('lets an artist block and unblock only their own calendar', async () => {
    const artist = await addMember(t, owner, {
      name: 'מאיה',
      email: 'maya@example.com',
      role: 'staff',
    });
    await block(artist, mine(5, '10:00', 5, '14:00')).expect(403);
    const own = await block(artist, {
      ...mine(5, '10:00', 5, '14:00'),
      staffId: artist.staff.id,
    }).expect(201);
    const ownersBlock = await block(owner, mine(6, '10:00', 6, '14:00')).expect(
      201,
    );
    await t
      .http()
      .delete(`/v1/time-blocks/${ownersBlock.body.id}`)
      .set(bearer(artist))
      .expect(403);
    await t
      .http()
      .delete(`/v1/time-blocks/${own.body.id}`)
      .set(bearer(artist))
      .expect(204);
  });

  it('counts the appointments already inside the block without moving them', async () => {
    const customer = await makeCustomer(t);
    const appt = await makeAppointment(t, customer.id, {
      staffId: owner.staff.id,
      status: 'confirmed',
      startTime: at(5, '11:00'),
      durationMinutes: 120,
    });
    const { body } = await block(owner, mine(5, '10:00', 5, '14:00')).expect(
      201,
    );
    expect(body.conflictingAppointments).toBe(1);
    expect(
      (await t.prisma.appointment.findUniqueOrThrow({ where: { id: appt.id } }))
        .status,
    ).toBe('confirmed');
  });

  describe('availability', () => {
    const check = (days: number, timeSlot: string, durationHours = 2) =>
      availability.checkAvailability({
        staffId: owner.staff.id,
        date: ymd(inDays(days)),
        timeSlot,
        durationHours,
      });

    it('refuses a slot inside a block and offers the free ones around it', async () => {
      await block(owner, mine(5, '12:00', 5, '15:00')).expect(201);
      expect(await check(5, '13:00')).toMatchObject({
        available: false,
        reason: 'slot_taken',
      });
      expect(await check(5, '11:00')).toMatchObject({ available: false });
      const ok = await check(5, '15:00');
      expect(ok.available).toBe(true);
      const day = (
        await availability.availableSlots({
          staffId: owner.staff.id,
          fromDate: ymd(inDays(5)),
          days: 1,
          durationHours: 2,
        })
      ).availableDays[0]!;
      expect(day.availableSlots).toEqual(
        expect.arrayContaining(['09:00', '10:00', '15:00']),
      );
      for (const taken of ['11:00', '12:00', '13:00', '14:00'])
        expect(day.availableSlots).not.toContain(taken);
    });

    it('a block of several days blocks every one of them, and only those', async () => {
      await block(owner, mine(5, '00:00', 8, '00:00')).expect(201);
      for (const d of [5, 6, 7])
        expect((await check(d, '10:00')).available, `day ${d}`).toBe(false);
      expect((await check(8, '10:00')).available).toBe(true);
      const free = await availability.availableSlots({
        staffId: owner.staff.id,
        fromDate: ymd(inDays(5)),
        days: 4,
        durationHours: 2,
      });
      expect(free.availableDays.map((d) => d.date)).toEqual([ymd(inDays(8))]);
      const schedule = await availability.artistSchedule({
        staffId: owner.staff.id,
        fromDate: ymd(inDays(5)),
        days: 4,
      });
      expect(
        schedule.filter((e) => e.status === 'blocked').map((e) => e.date),
      ).toEqual([5, 6, 7].map((d) => ymd(inDays(d))));
    });

    it('only blocks the artist it is for', async () => {
      const other = await addMember(t, owner, {
        name: 'מאיה',
        email: 'maya@example.com',
        role: 'staff',
      });
      await t.prisma.staff.update({
        where: { id: other.staff.id },
        data: { workHours: openAllWeek() },
      });
      await block(owner, mine(5, '09:00', 5, '20:00')).expect(201);
      const res = await availability.checkAvailability({
        staffId: other.staff.id,
        date: ymd(inDays(5)),
        timeSlot: '12:00',
        durationHours: 2,
      });
      expect(res.available).toBe(true);
    });
  });
});
