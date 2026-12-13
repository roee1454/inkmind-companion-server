import { AppointmentAvailabilityService } from '../src/domain/appointments/availability/availability.service.js';
import { AppointmentHoldsService } from '../src/domain/appointments/availability/holds.service.js';
import { makeAppointment, makeCustomer } from './helpers/factories.js';
import { ymd } from './helpers/dates.js';
import {
  bootstrapOwner,
  createTestApp,
  resetDatabase,
  type SessionBody,
  type TestApp,
} from './helpers/test-app.js';

/** The next given weekday (0 = Sunday), at least ten days out so it is never in the past or a hold edge. */
const nextWeekday = (dayOfWeek: number): Date => {
  const d = new Date();
  d.setDate(d.getDate() + 10);
  while (d.getDay() !== dayOfWeek) d.setDate(d.getDate() + 1);
  d.setHours(12, 0, 0, 0);
  return d;
};
const at = (day: Date, hhmm: string) => new Date(`${ymd(day)}T${hhmm}:00`);

describe('Bot availability (bot-appointments.test.ts, e2e)', () => {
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
  });
  afterAll(() => t.close());

  const works = (dayOfWeek: number, startTime = '10:00', endTime = '19:00') =>
    t.prisma.staff.update({
      where: { id: owner.staff.id },
      data: {
        workHours: [{ dayOfWeek, startTime, endTime }],
        name: 'רואי חיילי',
      },
    });
  const book = async (day: Date, hhmm: string, durationMinutes = 120) =>
    makeAppointment(t, (await makeCustomer(t)).id, {
      staffId: owner.staff.id,
      status: 'confirmed',
      startTime: at(day, hhmm),
      durationMinutes,
    });
  const slots = (day: Date, durationHours: number) =>
    availability.availableSlots({
      staffId: owner.staff.id,
      fromDate: ymd(day),
      days: 1,
      durationHours,
    });

  describe('availableSlots', () => {
    it('never proposes an hour that collides with an existing appointment or runs past closing (live issue repro)', async () => {
      const monday = nextWeekday(1);
      await works(1);
      await book(monday, '13:00');
      const result = await slots(monday, 2);

      expect(result.artistName).toBe('רואי חיילי');
      expect(result.availableDays).toHaveLength(1);
      const day = result.availableDays[0]!;
      expect(day).toMatchObject({ date: ymd(monday), dayOfWeek: 'שני' });
      // Ends exactly when the 13:00 appointment starts, and starts right after it ends: both fit.
      expect(day.availableSlots).toEqual(
        expect.arrayContaining(['10:00', '11:00', '15:00']),
      );
      // 12:00-14:00 collides, 13:00 and 14:00 are inside the booking, 18:00 + 2 h passes the 19:00 closing.
      for (const taken of ['12:00', '13:00', '14:00', '18:00'])
        expect(day.availableSlots).not.toContain(taken);
      expect(day.recommendedSlots).toEqual(
        expect.arrayContaining(['10:00', '15:00']),
      );
      expect(result.readyToUseProposal).toContain('רואי חיילי');
      const [, month, dd] = ymd(monday).split('-');
      expect(result.readyToUseProposal).toContain(`בשני (${dd}.${month})`);
    });

    it('lets a 45-minute sketch meeting take 12:00 because it ends before 13:00', async () => {
      const monday = nextWeekday(1);
      await works(1);
      await book(monday, '13:00');
      const day = (await slots(monday, 0.75)).availableDays[0]!;
      expect(day.availableSlots).toContain('12:00');
      expect(day.availableSlots).not.toContain('13:00');
    });

    it('skips a studio closure day', async () => {
      const monday = nextWeekday(1);
      await works(1);
      await t.prisma.studioClosure.create({
        data: {
          date: new Date(`${ymd(monday)}T00:00:00Z`),
          reason: 'יום כיפור',
        },
      });
      const result = await slots(monday, 2);
      expect(result.availableDays).toHaveLength(0);
      expect(result.totalSlotsFound).toBe(0);
    });

    it('says an entirely open day is open, and spreads the recommendations over morning, afternoon and evening', async () => {
      const wednesday = nextWeekday(3);
      await works(3);
      const result = await slots(wednesday, 0.5);
      const day = result.availableDays[0]!;
      expect(day.isEntireDayFree).toBe(true);
      expect(day.workingHoursRange).toBe('10:00-19:00');
      expect(day.recommendedSlots).toHaveLength(3);
      expect(day.recommendedSlots[0]).toBe('10:00');
      expect(
        Number(day.recommendedSlots[1]!.split(':')[0]),
      ).toBeGreaterThanOrEqual(12);
      expect(
        Number(day.recommendedSlots[2]!.split(':')[0]),
      ).toBeGreaterThanOrEqual(15);
      expect(day.summaryHebrew).toContain('פנוי כל היום מ-10:00 עד 19:00');
      expect(result.readyToUseProposal).toContain(
        'פנוי כל היום מ-10:00 עד 19:00',
      );
    });
  });

  describe('checkAvailability with alternatives', () => {
    it('answers slot_taken with the free slots of that day when the request collides', async () => {
      const monday = nextWeekday(1);
      await works(1);
      await book(monday, '13:00');
      const result = await availability.checkAvailability({
        staffId: owner.staff.id,
        date: ymd(monday),
        timeSlot: '12:00',
        durationHours: 2,
      });
      expect(result).toMatchObject({ available: false, reason: 'slot_taken' });
      expect(result.alternativeSlots).toEqual(
        expect.arrayContaining(['10:00', '11:00', '15:00']),
      );
      expect(result.alternativeSlots).not.toContain('12:00');
      expect(result.alternativeSlots).not.toContain('13:00');
    });
  });

  describe("the bot's hold runs the same check as check_availability", () => {
    const hold = (day: Date, timeSlot: string, durationHours = 2) =>
      t.app.get(AppointmentHoldsService).createPendingHold({
        customerId: customerId!,
        staffId: owner.staff.id,
        date: ymd(day),
        timeSlot,
        durationHours,
        kind: 'session',
        tattooDescription: 'פרפר',
      });
    let customerId: string | undefined;
    beforeEach(async () => {
      customerId = (await makeCustomer(t)).id;
    });

    it('refuses a slot that runs past closing (17:00 for two hours, closing at 18:00)', async () => {
      const monday = nextWeekday(1);
      await works(1, '10:00', '18:00');
      expect(await hold(monday, '17:00')).toMatchObject({
        status: 'outside_working_hours',
        appointmentId: null,
      });
      expect(await t.prisma.appointment.count()).toBe(0);
    });

    it('refuses a day the artist does not work', async () => {
      await works(1);
      expect((await hold(nextWeekday(2), '12:00')).status).toBe(
        'outside_working_hours',
      );
    });

    it('refuses a slot that collides with another appointment, with no way around it', async () => {
      const monday = nextWeekday(1);
      await works(1);
      await book(monday, '13:00');
      expect((await hold(monday, '12:00')).status).toBe('slot_taken');
    });

    it('refuses an artist who is no longer active', async () => {
      const monday = nextWeekday(1);
      await works(1);
      await t.prisma.staff.update({
        where: { id: owner.staff.id },
        data: { active: false },
      });
      expect((await hold(monday, '12:00')).status).toBe('invalid_staff_id');
    });

    it('holds a free slot inside working hours, never marked as an exception', async () => {
      const monday = nextWeekday(1);
      await works(1);
      const result = await hold(monday, '12:00');
      expect(result.status).toBe('created');
      expect(
        await t.prisma.appointment.findUniqueOrThrow({
          where: { id: result.appointmentId! },
        }),
      ).toMatchObject({ status: 'pending', isException: false });
    });
  });
});
