import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { customer, engineStudio } from './helpers/acceptance.js';
import { inDays } from './helpers/dates.js';
import { makeAppointment, makeCustomer, makeProject } from './helpers/factories.js';
import { bearer, createTestApp, resetDatabase, type SessionBody, type TestApp } from './helpers/test-app.js';

/** BC-192: whoever books an appointment, the customer hears that it is booked, also after WhatsApp's 24 hours. */
describe('An appointment was booked (e2e)', () => {
  let t: TestApp;
  let owner: SessionBody;

  beforeAll(async () => {
    t = await createTestApp();
  });
  beforeEach(async () => {
    await resetDatabase(t);
    t.models.reset();
    owner = await engineStudio(t);
  });
  afterAll(() => t.close());

  const talking = async (hoursLeft: number, data: Record<string, unknown> = {}) => {
    const c = await customer(t);
    await t.prisma.conversation.update({ where: { id: c.conversation.id }, data: { whatsappWindowExpiresAt: new Date(Date.now() + hoursLeft * 3_600_000), ...data } });
    return c;
  };
  const book = async (customerId: string, data: Record<string, unknown> = {}) =>
    (await t.http().post('/v1/appointments').set(bearer(owner)).send({ customerId, staffId: owner.staff.id, startTime: inDays(5).toISOString(), durationMinutes: 120, status: 'confirmed', ...data }).expect(201)).body as { id: string };
  const mark = (id: string, status: string) => t.http().patch(`/v1/appointments/${id}`).set(bearer(owner)).send({ status }).expect(200);
  const told = () => t.whatsapp.sentText.filter((m) => m.body.includes('נקבע')).length;
  const place = { latitude: 32.006199, longitude: 34.951401, name: 'Ink Mind', address: 'הדקל 30, שוהם' };
  const address = () => t.prisma.faq.create({ data: { question: 'מה הכתובת של הסטודיו?', answer: 'הדקל 30, שוהם.', location: place } });
  /** An appointment that waits only for staff to verify its payment. */
  const paid = async (customerId: string, kind: 'consultation' | 'session' = 'session') => {
    const project = await makeProject(t, customerId, { primaryStaffId: owner.staff.id });
    const a = await makeAppointment(t, customerId, { projectId: project.id, staffId: owner.staff.id, kind, status: 'pending', startTime: inDays(5), depositAmount: 200, healthDeclarationSigned: true });
    const deposit = await t.prisma.deposit.create({ data: { appointmentId: a.id, amount: 200, state: 'proof_received' } });
    await t.prisma.payment.create({ data: { projectId: project.id, appointmentId: a.id, depositId: deposit.id, amount: 200, kind: 'deposit', method: 'bit', status: 'pending_verification' } });
    return { a, verify: () => t.http().post(`/v1/bot-cards/proof/${deposit.id}`).set(bearer(owner)).send({ decision: { action: 'verify' } }).expect(204) };
  };
  const notReached = () => t.prisma.notification.findFirst({ where: { title: 'הודעה ללקוח לא נשלחה' } });

  it('by staff inside the 24 hours: the studio text, also while staff hold the conversation', async () => {
    const c = await talking(3, { control: 'staff' });
    await book(c.customer.id);
    expect(told()).toBe(1);
    expect(t.whatsapp.sentText[0]!.body).toContain('רואי');
    expect(t.whatsapp.sentTemplates).toEqual([]);
    expect((await t.prisma.conversation.findUniqueOrThrow({ where: { id: c.conversation.id } })).control).toBe('staff');
  });

  it('by staff after the 24 hours: the template with the day, the hour and the artist', async () => {
    const c = await talking(-1);
    const { id } = await book(c.customer.id);
    const start = (await t.prisma.appointment.findUniqueOrThrow({ where: { id } })).startTime;
    expect(t.whatsapp.sentText).toEqual([]);
    expect(t.whatsapp.sentTemplates).toMatchObject([{ templateName: 'appointment_booked', languageCode: 'he' }]);
    const sent = JSON.stringify(t.whatsapp.sentTemplates[0]!.components);
    for (const value of ['דנה', `${start.getDate()}.${start.getMonth() + 1}`, 'רואי']) expect(sent).toContain(value);
  });

  it('the template that does not go out is told to staff, and the appointment stands', async () => {
    const c = await talking(-1);
    t.whatsapp.failSendWith = new Error('template not approved');
    const { id } = await book(c.customer.id);
    t.whatsapp.failSendWith = null;
    expect((await t.prisma.appointment.findUniqueOrThrow({ where: { id } })).status).toBe('confirmed');
    expect(await notReached()).not.toBeNull();
  });

  it('a waiting appointment is told when it is confirmed, once; one brought back from a cancellation is told again', async () => {
    const c = await talking(3);
    const { id } = await book(c.customer.id, { status: 'pending' });
    expect(told()).toBe(0);
    await mark(id, 'confirmed');
    await mark(id, 'pending');
    await mark(id, 'confirmed');
    expect(told()).toBe(1);
    await mark(id, 'cancelled');
    await mark(id, 'confirmed');
    expect(told()).toBe(2);
  });

  it('nothing is said about an appointment in the past, to a customer with no conversation, or with the bot off', async () => {
    const past = await talking(3);
    await book(past.customer.id, { startTime: inDays(-1).toISOString() });
    await book((await makeCustomer(t, { name: 'נועה' })).id);
    const off = await talking(3, { botLevelOverride: 'off' });
    await book(off.customer.id);
    expect(t.whatsapp.sentText).toEqual([]);
    expect(t.whatsapp.sentTemplates).toEqual([]);
    expect(await notReached()).toBeNull();
  });

  it('the question the bot asked about another request stays open', async () => {
    const c = await talking(3);
    const question = { kind: 'want_slot', target: null, options: [], askedAt: new Date().toISOString() };
    await t.prisma.conversation.update({ where: { id: c.conversation.id }, data: { botQuestion: question } });
    await book(c.customer.id);
    expect((await c.question())?.kind).toBe('want_slot');
  });

  it('by the bot, when staff verify the last thing missing after the 24 hours: the template', async () => {
    const c = await talking(-1);
    const { a, verify } = await paid(c.customer.id);
    await verify();
    expect((await t.prisma.appointment.findUniqueOrThrow({ where: { id: a.id } })).status).toBe('confirmed');
    expect(t.whatsapp.sentTemplates).toMatchObject([{ templateName: 'appointment_booked' }]);
  });

  describe('the map (BC-194)', () => {
    it('comes with the confirmation of the bot, last, without the customer asking', async () => {
      const c = await talking(3);
      await address();
      await (await paid(c.customer.id, 'consultation')).verify();
      expect(told()).toBe(1);
      expect(t.whatsapp.sentLocations).toEqual([{ to: c.customer.phone, ...place }]);
      const said = await t.prisma.message.findMany({ where: { conversationId: c.conversation.id, direction: 'outbound' }, orderBy: { createdAt: 'asc' } });
      expect(said.at(-1)).toMatchObject({ type: 'location', senderType: 'ai_bot' });
    });

    it('comes also when staff booked, and never with a waiting appointment', async () => {
      const c = await talking(3);
      await address();
      const { id } = await book(c.customer.id, { status: 'pending' });
      expect(t.whatsapp.sentLocations).toEqual([]);
      await mark(id, 'confirmed');
      expect(t.whatsapp.sentLocations).toHaveLength(1);
    });

    it('is left out after the 24 hours, and when the FAQ has no place', async () => {
      const none = await talking(3);
      await book(none.customer.id);
      expect(told()).toBe(1);
      await address();
      const late = await talking(-1);
      await book(late.customer.id, { startTime: inDays(6).toISOString() });
      expect(t.whatsapp.sentTemplates).toHaveLength(1);
      expect(t.whatsapp.sentLocations).toEqual([]);
    });
  });
});
