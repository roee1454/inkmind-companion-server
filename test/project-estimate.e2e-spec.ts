import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { customer, dm, engineStudio } from './helpers/acceptance.js';
import { inDays, modelSlot } from './helpers/dates.js';
import { makeAppointment, makeCustomer, makeProject } from './helpers/factories.js';
import { bearer, createTestApp, resetDatabase, type SessionBody, type TestApp } from './helpers/test-app.js';

/** BC-193: from a consultation that took place to the tattoo, in one project: the estimate, a time, and the deposit already paid. */
describe('An estimate from a project (e2e)', () => {
  let t: TestApp;
  let owner: SessionBody;

  beforeAll(async () => {
    t = await createTestApp();
  });
  beforeEach(async () => {
    await resetDatabase(t);
    t.models.reset();
    owner = await engineStudio(t, { staffApprovalBeforeHold: false });
  });
  afterAll(() => t.close());

  const ESTIMATE = { priceMin: 800, priceMax: 1200, durationMinutes: 180, deposit: 300, sessions: 1 };

  /** A customer whose consultation with the owner is over, with a verified deposit when `paid`. */
  const consulted = async ({ paid = 0, hoursLeft = 3 } = {}) => {
    const c = await customer(t);
    await t.prisma.conversation.update({ where: { id: c.conversation.id }, data: { whatsappWindowExpiresAt: new Date(Date.now() + hoursLeft * 3_600_000) } });
    const project = await makeProject(t, c.customer.id, { title: 'פגישת ייעוץ', primaryStaffId: owner.staff.id, stage: 'consultation_done' });
    const consultation = await makeAppointment(t, c.customer.id, { projectId: project.id, staffId: owner.staff.id, kind: 'consultation', status: 'completed', startTime: inDays(-2) });
    await t.prisma.bookingRequest.create({
      data: { customerId: c.customer.id, conversationId: c.conversation.id, kind: 'consultation', state: 'approved', appointmentId: consultation.id, details: { description: 'דרקון', placement: 'גב', references: ['pictures/1'], slotText: '2026-01-01' } },
    });
    if (paid) {
      const deposit = await t.prisma.deposit.create({ data: { appointmentId: consultation.id, amount: paid, state: 'applied' } });
      await t.prisma.payment.create({ data: { projectId: project.id, appointmentId: consultation.id, depositId: deposit.id, amount: paid, kind: 'deposit', method: 'bit', status: 'verified' } });
    }
    return { ...c, project, consultation, stage: async () => (await t.prisma.project.findUniqueOrThrow({ where: { id: project.id } })).stage };
  };
  const send = (projectId: string, estimate: object = ESTIMATE) => t.http().post(`/v1/projects/${projectId}/estimate`).set(bearer(owner)).send(estimate);
  const open = (customerId: string) => t.prisma.bookingRequest.findMany({ where: { customerId, state: { notIn: ['approved', 'cancelled', 'abandoned'] } } });

  it('the customer is told, the project is quoted, and the bot books the session in it with the deposit that is left', async () => {
    const c = await consulted({ paid: 100 });
    await t.prisma.conversation.update({ where: { id: c.conversation.id }, data: { control: 'staff' } });
    t.models.phrasings.push('איזה יום מתאים לך?');
    await send(c.project.id).expect(204);
    expect(t.whatsapp.sentText.map((m) => m.body)).toEqual([
      'רואי העריך: 800-1200 ₪ (טווח, לא מחיר סופי), וסשן של כ־3 שעות. המקדמה היא 300 ₪, מתוכם כבר שילמת 100 ₪ בייעוץ, אז נשאר 200 ₪. היא יורדת מהמחיר הסופי.',
      'איזה יום מתאים לך?',
    ]);
    expect(await c.stage()).toBe('quoted');
    expect(await t.prisma.project.findUniqueOrThrow({ where: { id: c.project.id } })).toMatchObject({ quoteMin: 800, quoteMax: 1200, estimatedSessions: 1 });
    // Staff held the conversation: the bot takes it from here.
    expect((await t.prisma.conversation.findUniqueOrThrow({ where: { id: c.conversation.id } })).control).toBe('bot');
    expect(await c.request()).toMatchObject({ state: 'choosing_slot', kind: 'session', projectId: c.project.id, staffId: owner.staff.id, details: { description: 'דרקון', placement: 'גב', references: ['pictures/1'] } });
    expect((await c.request())!.details).not.toHaveProperty('slotText');

    const words = `${dm(inDays(10))} בשעה 10:00`;
    const said = await c.says(words, { intent: 'propose_slot', slotText: modelSlot(words) });
    expect(said.reply).toContain('200 ₪');
    await c.says('כן');
    const session = await t.prisma.appointment.findFirstOrThrow({ where: { projectId: c.project.id, kind: 'session' }, include: { deposit: true } });
    expect(session).toMatchObject({ status: 'pending', durationMinutes: 180, priceMin: 800, priceMax: 1200, tattooDescription: 'דרקון, גב', deposit: { amount: 200 } });
    expect(await t.prisma.project.count({ where: { customerId: c.customer.id } })).toBe(1);
    await send(c.project.id).expect(409);
  });

  it('a deposit the consultation already covers is not asked again', async () => {
    const c = await consulted({ paid: 300 });
    await send(c.project.id).expect(204);
    expect(t.whatsapp.sentText[0]!.body).toContain('המקדמה היא 300 ₪, וכבר שילמת אותה בייעוץ.');
    const words = `${dm(inDays(10))} בשעה 10:00`;
    await c.says(words, { intent: 'propose_slot', slotText: modelSlot(words) });
    await c.says('כן');
    const session = await t.prisma.appointment.findFirstOrThrow({ where: { projectId: c.project.id, kind: 'session' }, include: { deposit: true } });
    expect(session.deposit).toBeNull();
  });

  it('money the studio kept does not count', async () => {
    const c = await consulted({ paid: 100 });
    await t.prisma.deposit.updateMany({ data: { state: 'forfeited' } });
    await send(c.project.id).expect(204);
    expect(t.whatsapp.sentText[0]!.body).toContain('המקדמה היא 300 ₪, והיא יורדת');
  });

  it('sent again, the new estimate replaces the one before', async () => {
    const c = await consulted();
    await send(c.project.id).expect(204);
    await send(c.project.id, { ...ESTIMATE, priceMax: 1500 }).expect(204);
    const requests = await open(c.customer.id);
    expect(requests).toHaveLength(1);
    expect(requests[0]!.estimate).toMatchObject({ priceMax: 1500 });
    expect(t.whatsapp.sentText.filter((m) => m.body.includes('העריך'))).toHaveLength(2);
    expect((await t.prisma.project.findUniqueOrThrow({ where: { id: c.project.id } })).quoteMax).toBe(1500);
  });

  it('a request the bot only began takes its place, with what the customer added; one that waits for staff stands', async () => {
    const c = await consulted();
    const begun = await t.prisma.bookingRequest.create({ data: { customerId: c.customer.id, conversationId: c.conversation.id, kind: 'session', state: 'collecting_details', details: { size: 20, references: ['pictures/2'] } } });
    await send(c.project.id).expect(204);
    expect((await t.prisma.bookingRequest.findUniqueOrThrow({ where: { id: begun.id } })).state).toBe('cancelled');
    expect((await open(c.customer.id))[0]!.details).toMatchObject({ description: 'דרקון', size: 20, references: ['pictures/1', 'pictures/2'] });
    expect(t.whatsapp.sentText[0]!.body).toContain('העריך');

    const busy = await consulted();
    await t.prisma.bookingRequest.create({ data: { customerId: busy.customer.id, conversationId: busy.conversation.id, kind: 'session', state: 'awaiting_staff' } });
    const refused = await send(busy.project.id).expect(409);
    expect(refused.body.code).toBe('customer_has_open_request');
  });

  describe('after the 24 hours', () => {
    it('goes out as the approved template', async () => {
      const c = await consulted({ hoursLeft: -1 });
      t.whatsapp.templates = [{ name: 'tattoo_estimate', language: 'he', status: 'APPROVED' }];
      await send(c.project.id).expect(204);
      expect(t.whatsapp.sentText).toEqual([]);
      expect(t.whatsapp.sentTemplates).toMatchObject([{ templateName: 'tattoo_estimate', components: [{ parameters: [{ text: 'דנה' }, { text: 'רואי' }, { text: '800-1200 ₪' }, { text: '3 שעות' }] }] }]);
      expect(await c.stage()).toBe('quoted');
    });

    it('with no approved template it is refused, and nothing is saved', async () => {
      const c = await consulted({ hoursLeft: -1 });
      const refused = await send(c.project.id).expect(409);
      expect(refused.body.code).toBe('whatsapp_window_closed');
      expect(await open(c.customer.id)).toEqual([]);
      expect(await c.stage()).toBe('consultation_done');
    });
  });

  it('refused with no conversation, in a lost project, and without a deposit of its own', async () => {
    const silent = await makeCustomer(t, { name: 'נועה' });
    const project = await makeProject(t, silent.id, { primaryStaffId: owner.staff.id });
    expect((await send(project.id).expect(409)).body.code).toBe('customer_has_no_conversation');
    await t.prisma.project.update({ where: { id: project.id }, data: { lostAt: new Date(), lostReason: 'other' } });
    expect((await send(project.id).expect(409)).body.code).toBe('project_is_lost');
    const { deposit: _, ...noDeposit } = ESTIMATE;
    await send(project.id, noDeposit).expect(400);
  });

  it('a customer who asks for the tattoo themselves goes on in the same project: the artist estimates, and it counts the deposit', async () => {
    const c = await consulted({ paid: 100 });
    const asked = await c.says('אני רוצה לקבוע את הקעקוע', { intent: 'book', kind: 'session' }, { phrased: 'לקבוע את הסשן הראשון של הקעקוע מהייעוץ?' });
    expect(asked.reply).toContain('הסשן הראשון');
    expect(t.models.phraserPrompts.at(-1)).toContain('פגישת הייעוץ כבר הייתה');
    await c.says('כן', null, { phrased: 'מעולה, העברתי לרואי.' });
    const request = await c.request();
    expect(request).toMatchObject({ state: 'awaiting_estimate', projectId: c.project.id, details: { description: 'דרקון', references: ['pictures/1'] } });

    // The button of the project answers the card that already waits.
    t.models.phrasings.push('איזה יום מתאים לך?');
    await send(c.project.id).expect(204);
    expect(await c.request()).toMatchObject({ id: request!.id, state: 'choosing_slot', estimate: { deposit: 300, depositPaid: 100 } });
    expect(await c.stage()).toBe('quoted');
  });
});
