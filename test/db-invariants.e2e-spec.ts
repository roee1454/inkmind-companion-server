import { botTextsSchema, SETTINGS_DEFAULTS } from '../src/domain/settings/settings.rules.js';
import {
  createTestApp,
  resetDatabase,
  type TestApp,
} from './helpers/test-app.js';

/**
 * The rules the database enforces by itself, tried with direct writes that bypass every service.
 * (A CHECK accepts NULL, so each constraint is tested with the NULL case too.)
 */
describe('Database invariants (e2e)', () => {
  let t: TestApp;

  beforeAll(async () => {
    t = await createTestApp();
  });
  beforeEach(() => resetDatabase(t));
  afterAll(() => t.close());

  const customer = () =>
    t.prisma.customer.create({ data: { phone: '0501234567' } });
  const projectOf = async (customerId: string) =>
    (await t.prisma.project.create({ data: { customerId } })).id;

  it('an appointment always has a kind and a project, and has no second type field', async () => {
    const c = await customer();
    const project = await t.prisma.project.create({
      data: { customerId: c.id },
    });
    const insert = (kind: string | null, projectId: string | null) =>
      t.prisma
        .$executeRaw`INSERT INTO appointments (id, "customerId", "projectId", kind, "startTime", "updatedAt")
        VALUES (${`a-${Math.random()}`}, ${c.id}, ${projectId}, ${kind}::"AppointmentKind", now(), now())`;
    await expect(insert(null, project.id)).rejects.toThrow();
    await expect(insert('session', null)).rejects.toThrow();
    await insert('session', project.id);
    const columns = await t.prisma.$queryRaw<
      { column_name: string }[]
    >`SELECT column_name FROM information_schema.columns WHERE table_name = 'appointments'`;
    expect(columns.map((x) => x.column_name)).not.toContain('type');
  });

  it('a completed session or touch-up needs a final price or an explicit waiver', async () => {
    const c = await customer();
    const base = {
      customerId: c.id,
      projectId: await projectOf(c.id),
      startTime: new Date(),
    };
    for (const kind of ['session', 'touch_up'] as const) {
      await expect(
        t.prisma.appointment.create({
          data: { ...base, kind, status: 'completed' },
        }),
      ).rejects.toThrow();
      await expect(
        t.prisma.appointment.create({
          data: {
            ...base,
            kind,
            status: 'completed',
            finalPrice: null,
            chargeWaived: false,
          },
        }),
      ).rejects.toThrow();
    }
    await t.prisma.appointment.create({
      data: { ...base, kind: 'session', status: 'completed', finalPrice: 800 },
    });
    await t.prisma.appointment.create({
      data: {
        ...base,
        kind: 'touch_up',
        status: 'completed',
        chargeWaived: true,
      },
    });
    await t.prisma.appointment.create({
      data: { ...base, kind: 'session', status: 'pending' },
    });
  });

  it('a consultation completes without a price', async () => {
    const c = await customer();
    await t.prisma.appointment.create({
      data: {
        customerId: c.id,
        projectId: await projectOf(c.id),
        startTime: new Date(),
        kind: 'consultation',
        status: 'completed',
      },
    });
  });

  it('a project quote range is ordered', async () => {
    const c = await customer();
    await expect(
      t.prisma.project.create({
        data: { customerId: c.id, quoteMin: 900, quoteMax: 500 },
      }),
    ).rejects.toThrow();
    await t.prisma.project.create({
      data: { customerId: c.id, quoteMin: 500, quoteMax: 900 },
    });
    await t.prisma.project.create({
      data: { customerId: c.id, quoteMin: 500 },
    });
  });

  it('a required deposit has an amount above zero, also when the amount is missing', async () => {
    const row = await t.prisma.settings.create({ data: SETTINGS_DEFAULTS });
    const set = (data: object) =>
      t.prisma.settings.update({ where: { id: row.id }, data });
    await expect(set({ depositRequired: true })).rejects.toThrow();
    await expect(
      set({ depositRequired: true, depositAmount: 0 }),
    ).rejects.toThrow();
    await set({ depositRequired: true, depositAmount: 200 });
  });

  it('there is only ever one settings row', async () => {
    await t.prisma.settings.create({ data: SETTINGS_DEFAULTS });
    await expect(
      t.prisma.settings.create({ data: SETTINGS_DEFAULTS }),
    ).rejects.toThrow();
  });

  it('a customer with payment history cannot be deleted (payments are never cascaded away)', async () => {
    const c = await customer();
    const project = await t.prisma.project.create({
      data: { customerId: c.id },
    });
    await t.prisma.payment.create({
      data: {
        projectId: project.id,
        kind: 'deposit',
        method: 'bit',
        amount: 200,
        status: 'verified',
      },
    });
    await expect(
      t.prisma.customer.delete({ where: { id: c.id } }),
    ).rejects.toThrow();
  });

  it('the consultation deposit is none or above zero, and the default bot texts are complete', async () => {
    const row = await t.prisma.settings.create({ data: SETTINGS_DEFAULTS });
    expect(botTextsSchema.safeParse(row.botTexts).success).toBe(true);
    const set = (data: object) => t.prisma.settings.update({ where: { id: row.id }, data });
    // BC-176: every installation starts with the studio's review links.
    expect(row).toMatchObject({ googleReviewLink: expect.stringContaining('share.google'), easyReviewLink: expect.stringContaining('easy.co.il') });
    await expect(set({ depositConsultation: 0 })).rejects.toThrow();
    await set({ depositConsultation: 300 });
    await set({ depositConsultation: null });
  });

  it('a customer has at most one open booking request', async () => {
    const c = await customer();
    const open = () => t.prisma.bookingRequest.create({ data: { customerId: c.id } });
    const first = await open();
    await expect(open()).rejects.toThrow();
    await t.prisma.bookingRequest.update({ where: { id: first.id }, data: { state: 'abandoned' } });
    await open();
  });

  it('BC-085: a quiet hold is a start, an artist and an end, or none of them', async () => {
    const c = await customer();
    const request = await t.prisma.bookingRequest.create({ data: { customerId: c.id } });
    const set = (data: object) => t.prisma.bookingRequest.update({ where: { id: request.id }, data });
    const start = new Date('2027-01-12T12:00:00Z');
    await expect(set({ quietHoldStart: start })).rejects.toThrow();
    await expect(set({ quietHoldStart: start, quietHoldStaffId: 'staff' })).rejects.toThrow();
    await set({ quietHoldStart: start, quietHoldStaffId: 'staff', quietHoldUntil: start });
    await set({ quietHoldStart: null, quietHoldStaffId: null, quietHoldUntil: null });
  });

  it('B-28: one open request per participant as well: the customer\'s own (NULL) and one per person they book for', async () => {
    const c = await customer();
    const forSon = () => t.prisma.bookingRequest.create({ data: { customerId: c.id, participant: 'הבן שלי' } });
    await t.prisma.bookingRequest.create({ data: { customerId: c.id } });
    await forSon();
    await t.prisma.bookingRequest.create({ data: { customerId: c.id, participant: 'החברה שלי' } });
    await expect(forSon()).rejects.toThrow();
    await expect(t.prisma.bookingRequest.create({ data: { customerId: c.id, participant: null } })).rejects.toThrow();
  });

  it('BC-091: one open simulation run, no budget above $5, an ended run has its time', async () => {
    const start = (budgetMicroUsd: number) => t.prisma.simulationRun.create({ data: { budgetMicroUsd } });
    await expect(start(5_000_001)).rejects.toThrow();
    await expect(start(0)).rejects.toThrow();
    const run = await start(5_000_000);
    await expect(start(1_000_000)).rejects.toThrow();
    const set = (data: object) => t.prisma.simulationRun.update({ where: { id: run.id }, data });
    // NULL end: refused.
    await expect(set({ state: 'stopped' })).rejects.toThrow();
    await expect(set({ endedAt: new Date() })).rejects.toThrow();
    await set({ state: 'spent', endedAt: new Date() });
    await start(1_000_000);
  });

  it('BC-087: one open parked question per topic in a conversation; an answered one has its answer; reminder before escalation', async () => {
    const c = await customer();
    const conversation = await t.prisma.conversation.create({ data: { customerId: c.id } });
    const now = new Date();
    const park = (topicKey: string) =>
      t.prisma.parkedQuestion.create({ data: { conversationId: conversation.id, customerId: c.id, topic: 'parking', topicKey, question: 'חניה?', lastAskedAt: now, lastNoticeAt: now } });
    const first = await park('parking');
    await expect(park('parking')).rejects.toThrow();
    await park('other:כלב');
    const set = (data: object) => t.prisma.parkedQuestion.update({ where: { id: first.id }, data });
    // NULL answer, NULL time: refused.
    await expect(set({ state: 'answered' })).rejects.toThrow();
    await expect(set({ state: 'answered', answeredAt: now })).rejects.toThrow();
    await expect(set({ state: 'answered', answerText: 'יש' })).rejects.toThrow();
    await expect(set({ askCount: 0 })).rejects.toThrow();
    await set({ state: 'answered', answeredAt: now, answerText: 'יש חניון' });
    // Answered, the topic is free for a new question.
    await park('parking');
    const row = await t.prisma.settings.create({ data: SETTINGS_DEFAULTS });
    const hours = (data: object) => t.prisma.settings.update({ where: { id: row.id }, data });
    await expect(hours({ parkedQuestionReminderHours: 6, parkedQuestionEscalateHours: 6 })).rejects.toThrow();
    await expect(hours({ parkedQuestionReminderHours: 0 })).rejects.toThrow();
    await hours({ parkedQuestionReminderHours: 1, parkedQuestionEscalateHours: 3 });
  });

  it('BC-102: the blacklist fields of a customer are set together and cleared together', async () => {
    const c = await customer();
    const staff = await t.prisma.staff.create({ data: { email: 'a@studio.test', role: 'staff', name: 'מאיה' } });
    const set = (data: object) => t.prisma.customer.update({ where: { id: c.id }, data });
    const now = new Date();
    // Not on the list: every field is NULL, and a lone field is refused.
    await expect(set({ blacklistReason: 'no_show' })).rejects.toThrow();
    await expect(set({ blacklistNote: 'לא הגיע' })).rejects.toThrow();
    await expect(set({ blacklistSource: 'staff' })).rejects.toThrow();
    await expect(set({ blacklistedByStaffId: staff.id })).rejects.toThrow();
    await expect(set({ blacklistedAt: now })).rejects.toThrow();
    await expect(set({ blacklistedAt: now, blacklistReason: 'no_show' })).rejects.toThrow();
    await expect(set({ blacklistedAt: now, blacklistSource: 'staff' })).rejects.toThrow();
    // "Another reason" needs its note, and an empty one is no note.
    await expect(set({ blacklistedAt: now, blacklistReason: 'other', blacklistSource: 'staff' })).rejects.toThrow();
    await expect(set({ blacklistedAt: now, blacklistReason: 'other', blacklistSource: 'staff', blacklistNote: '  ' })).rejects.toThrow();
    // The bot's mark names no staff member.
    await expect(set({ blacklistedAt: now, blacklistReason: 'abusive', blacklistSource: 'bot', blacklistedByStaffId: staff.id })).rejects.toThrow();

    await set({ blacklistedAt: now, blacklistReason: 'abusive', blacklistSource: 'bot', blacklistNote: null });
    await set({ blacklistReason: 'other', blacklistSource: 'staff', blacklistNote: 'לא שילם', blacklistedByStaffId: staff.id });
    // Half cleared is refused; all of it is not.
    await expect(set({ blacklistedAt: null })).rejects.toThrow();
    await expect(set({ blacklistedAt: null, blacklistReason: null, blacklistSource: null })).rejects.toThrow();
    // A staff member who is deleted leaves the mark standing.
    await t.prisma.staff.delete({ where: { id: staff.id } });
    expect(await t.prisma.customer.findUniqueOrThrow({ where: { id: c.id } })).toMatchObject({ blacklistReason: 'other', blacklistSource: 'staff', blacklistedByStaffId: null });
    await set({ blacklistedAt: null, blacklistReason: null, blacklistSource: null, blacklistNote: null, blacklistedByStaffId: null });
  });

  it('a deposit has an amount above zero and never negative rejections', async () => {
    const c = await customer();
    const projectId = await projectOf(c.id);
    const a = await t.prisma.appointment.create({
      data: { customerId: c.id, projectId, kind: 'session', startTime: new Date() },
    });
    const deposit = (amount: number, rejections = 0) =>
      t.prisma.deposit.create({ data: { appointmentId: a.id, state: 'required', amount, rejections } });
    await expect(deposit(0)).rejects.toThrow();
    await expect(deposit(200, -1)).rejects.toThrow();
    await deposit(200);
  });

  it('BC-101: one wording of a template and language is in use, one waits, and only an approved service wording is ever in use', async () => {
    let n = 0;
    const wording = (data: object = {}) =>
      t.prisma.templateWording.create({
        data: { templateKey: 'hold_reminder', language: 'he', body: 'x', variables: [], metaName: `hold_reminder_w${++n}`, metaStatus: 'APPROVED', category: 'UTILITY', ...data },
      });
    await wording({ inUse: true });
    await expect(wording({ inUse: true })).rejects.toThrow();
    await wording({ inUse: true, language: 'en' });
    await wording();

    await wording({ metaStatus: 'PENDING' });
    await expect(wording({ metaStatus: 'PENDING' })).rejects.toThrow();
    await expect(wording({ metaStatus: 'IN_APPEAL' })).rejects.toThrow();
    await wording({ metaStatus: 'PENDING', templateKey: 'booking_nudge' });

    const other = { templateKey: 'review_request', inUse: true };
    await expect(wording({ ...other, metaStatus: 'PENDING' })).rejects.toThrow();
    await expect(wording({ ...other, metaStatus: 'REJECTED' })).rejects.toThrow();
    await expect(wording({ ...other, category: 'MARKETING' })).rejects.toThrow();
    const used = await wording(other);
    await expect(t.prisma.templateWording.update({ where: { id: used.id }, data: { category: 'MARKETING' } })).rejects.toThrow();
    await t.prisma.templateWording.update({ where: { id: used.id }, data: { category: 'MARKETING', inUse: false } });
  });
});
