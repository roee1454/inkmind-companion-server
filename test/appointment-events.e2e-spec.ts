import { EventBus } from '../src/platform/events/event-bus.service.js';
import { makeCustomer } from './helpers/factories.js';
import {
  bearer,
  bootstrapOwner,
  createTestApp,
  resetDatabase,
  type SessionBody,
  type TestApp,
} from './helpers/test-app.js';

const hoursFromNow = (h: number) =>
  new Date(Date.now() + h * 3_600_000).toISOString();

/** What other modules hear about an appointment (BC-003), seen through the bus. */
describe('Appointment events (e2e)', () => {
  let t: TestApp;
  let owner: SessionBody;
  let freed: Array<Record<string, unknown>> = [];
  let changed: Array<{ appointmentId: string; statusInDb: string }> = [];
  let failingListener = false;

  beforeAll(async () => {
    t = await createTestApp();
    const bus = t.app.get(EventBus);
    bus.on('appointment.slot-freed', (slot) => {
      freed.push(slot);
    });
    bus.on('appointment.changed', async ({ appointmentId }) => {
      const row = await t.prisma.appointment.findUnique({
        where: { id: appointmentId },
      });
      changed.push({ appointmentId, statusInDb: row?.status ?? 'missing' });
      if (failingListener) throw new Error('listener failed');
    });
  });
  beforeEach(async () => {
    await resetDatabase(t);
    owner = await bootstrapOwner(t);
    freed = [];
    changed = [];
    failingListener = false;
  });
  afterAll(() => t.close());

  const book = async () => {
    const customer = await makeCustomer(t);
    return (
      await t
        .http()
        .post('/v1/appointments')
        .set(bearer(owner))
        .send({
          customerId: customer.id,
          staffId: owner.staff.id,
          startTime: hoursFromNow(30),
          durationMinutes: 90,
        })
        .expect(201)
    ).body;
  };
  const cancel = (id: string) =>
    t
      .http()
      .patch(`/v1/appointments/${id}`)
      .set(bearer(owner))
      .send({ status: 'cancelled' });

  it('announces a booking and a change once the transaction has committed', async () => {
    const appointment = await book();
    expect(changed).toEqual([
      { appointmentId: appointment.id, statusInDb: 'pending' },
    ]);
    await cancel(appointment.id).expect(200);
    expect(changed.at(-1)).toEqual({
      appointmentId: appointment.id,
      statusInDb: 'cancelled',
    });
  });

  it('announces the freed slot when an appointment is cancelled, with the time it held', async () => {
    const appointment = await book();
    await cancel(appointment.id).expect(200);
    expect(freed).toEqual([
      {
        appointmentId: appointment.id,
        staffId: owner.staff.id,
        startTime: new Date(appointment.startTime),
        durationMinutes: 90,
      },
    ]);
  });

  it('announces no freed slot for a change that frees nothing', async () => {
    const appointment = await book();
    await t
      .http()
      .patch(`/v1/appointments/${appointment.id}`)
      .set(bearer(owner))
      .send({ notes: 'x' })
      .expect(200);
    expect(freed).toEqual([]);
  });

  it('does not fail the request when a listener throws', async () => {
    failingListener = true;
    const appointment = await book();
    await cancel(appointment.id).expect(200);
    const row = await t.prisma.appointment.findUnique({
      where: { id: appointment.id },
    });
    expect(row?.status).toBe('cancelled');
  });
});
