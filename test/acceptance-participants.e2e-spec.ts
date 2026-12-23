import { addArtist, customer, engineStudio } from './helpers/acceptance.js';
import { inDays } from './helpers/dates.js';
import { bearer, createTestApp, resetDatabase, type SessionBody, type TestApp } from './helpers/test-app.js';

/** B-28 (Roee, 2026-12-16): a request for each person the customer books for, taken one after the other. */
describe('Acceptance: booking for someone else (e2e)', () => {
  let t: TestApp;
  let owner: SessionBody;

  beforeAll(async () => {
    t = await createTestApp();
  });
  beforeEach(async () => {
    await resetDatabase(t);
    t.models.reset();
    owner = await engineStudio(t, { healthDeclarationFormUrl: 'https://forms.example.com/health' });
    await addArtist(t, 'מאיה לוי');
  });
  afterAll(() => t.close());

  const requests = (customerId: string) => t.prisma.bookingRequest.findMany({ where: { customerId }, orderBy: { createdAt: 'asc' } });

  it('"for my son" opens a request for him, not for the customer', async () => {
    const c = await customer(t, 'דנה');
    await c.says('רוצה לקבוע קעקוע בשביל הבן שלי, הוא בן 25', { intent: 'book', kind: 'session', participant: 'הבן שלי' }, { phrased: 'מה הקעקוע, ואיפה על הגוף?' });
    const [r] = await requests(c.customer.id);
    // BC-083: the details come before the artist.
    expect(r).toMatchObject({ participant: 'הבן שלי', kind: 'session', state: 'collecting_details' });
  });

  it('"me and my friend": the customer\'s request first, then the friend\'s, with the same piece', async () => {
    const c = await customer(t, 'רוני');
    await c.says('אני והחברה שלי רוצות קעקוע תואם', { intent: 'book', kind: 'session', participant: 'החברה שלי', withSelf: true }, { phrased: 'מה הקעקוע?' });
    const [own, friend] = await requests(c.customer.id);
    expect(own).toMatchObject({ participant: null, state: 'collecting_details' });
    expect(friend).toMatchObject({ participant: 'החברה שלי', kind: 'session', state: 'choosing_artist' });

    // Her own request goes to the artist: the bot moves on to the friend's, asking the artist for it.
    await c.says('מאיה. גל קטן על הקרסול, 5 ס"מ', { intent: 'choose_artist', artist: 'מאיה', description: 'גל קטן', placement: 'קרסול', size: 5 }, { phrased: 'שלחתי למאיה. ועכשיו לחברה שלך, אצל מי?' });
    expect((await t.prisma.bookingRequest.findUniqueOrThrow({ where: { id: own!.id } })).state).toBe('awaiting_estimate');
    const q = await c.question();
    expect(q).toMatchObject({ kind: 'choose_artist', target: { entity: 'booking_request', id: friend!.id } });
    const turn = await t.prisma.botTurn.findFirstOrThrow({ where: { conversationId: c.conversation.id }, orderBy: { createdAt: 'desc' } });
    expect(turn.replyText).toContain('לחברה שלך');
    // Its turn came: it gets the nudge and abandon timers a request gets when it opens.
    expect(t.bookingTimers.of('nudge_due').some((j) => j.id === friend!.id)).toBe(true);
    expect(t.bookingTimers.of('abandon_due').some((j) => j.id === friend!.id)).toBe(true);

    // The friend's request now has the conversation's focus.
    await c.says('גם אצל מאיה', { intent: 'choose_artist', artist: 'מאיה' }, { phrased: 'מה הקעקוע שלה?' });
    expect((await t.prisma.bookingRequest.findUniqueOrThrow({ where: { id: friend!.id } })).state).toBe('collecting_details');
    await c.says('אותו דבר, גל קטן על הקרסול 5 ס"מ', { intent: 'give_details', description: 'גל קטן', placement: 'קרסול', size: 5 }, { phrased: 'שלחתי גם את שלה' });
    expect((await t.prisma.bookingRequest.findUniqueOrThrow({ where: { id: friend!.id } })).state).toBe('awaiting_estimate');
  });

  it('"also for my friend" while a request is open: his waits its turn, and the open question still stands', async () => {
    const c = await customer(t, 'דנה');
    await c.says('רוצה קעקוע', { intent: 'book', kind: 'session' }, { phrased: 'איזה מקעקע?' });
    const before = await c.question();
    const { reply } = await c.says('אה וגם לחבר שלי', { intent: 'book', participant: 'החבר שלי' }, { phrased: 'רשמתי גם את החבר שלך. קודם נסיים את שלך: איזה מקעקע?' });
    expect(reply).toContain('החבר שלך');
    expect((await requests(c.customer.id)).map((r) => r.participant)).toEqual([null, 'החבר שלי']);
    expect(await c.question()).toEqual(before);
    // Said again, the same person is not opened twice.
    await c.says('והחבר שלי רוצה גם', { intent: 'book', participant: 'החבר שלי' }, { phrased: 'רשום' });
    expect(await requests(c.customer.id)).toHaveLength(2);
  });

  it('a held appointment for someone else needs their own form, and the link says whose it is', async () => {
    const c = await customer(t, 'דנה');
    await c.says('היי', { intent: 'greeting' }, { phrased: 'היי' });
    await t.prisma.customer.update({ where: { id: c.customer.id }, data: { healthDeclarationSigned: true, healthDeclarationDate: new Date() } });
    const r = await t.prisma.bookingRequest.create({
      data: { customerId: c.customer.id, conversationId: c.conversation.id, participant: 'הבן שלי', kind: 'consultation', state: 'awaiting_staff', staffId: owner.staff.id, proposedStart: inDays(10), softHold: true },
    });
    await t.http().post(`/v1/bot-cards/approval/${r.id}`).set(bearer(owner)).send({ decision: { action: 'approve' } }).expect(204);
    const appointment = await t.prisma.appointment.findFirstOrThrow({ where: { customerId: c.customer.id } });
    expect(appointment.participant).toBe('הבן שלי');
    expect(await t.prisma.healthForm.count({ where: { appointmentId: appointment.id } })).toBe(1);
    expect(t.whatsapp.sentText.at(-1)!.body).toContain('להצהרת הבריאות של הבן שלך');
  });

  describe('the form of someone the customer booked for (BC-064)', () => {
    /** The customer, already signed, with a held appointment for their son and the form it waits for. */
    const heldForSon = async () => {
      const c = await customer(t, 'דנה');
      await c.says('היי', { intent: 'greeting' }, { phrased: 'היי' });
      await t.prisma.customer.update({ where: { id: c.customer.id }, data: { healthDeclarationSigned: false, medicalNotes: null } });
      return { c, form: await heldFor(c, 'הבן שלי', 10) };
    };
    const heldFor = async (c: Awaited<ReturnType<typeof customer>>, participant: string, days: number) => {
      const r = await t.prisma.bookingRequest.create({
        data: { customerId: c.customer.id, conversationId: c.conversation.id, participant, kind: 'consultation', state: 'awaiting_staff', staffId: owner.staff.id, proposedStart: inDays(days), softHold: true },
      });
      await t.http().post(`/v1/bot-cards/approval/${r.id}`).set(bearer(owner)).send({ decision: { action: 'approve' } }).expect(204);
      const appointment = await t.prisma.appointment.findFirstOrThrow({ where: { customerId: c.customer.id, participant } });
      return t.prisma.healthForm.findFirstOrThrow({ where: { appointmentId: appointment.id } });
    };
    const fileForm = (phone: string, token: string | null) =>
      t
        .http()
        .post('/v1/webhooks/health-declaration')
        .set('x-webhook-secret', 'health-secret-test')
        .send({ 'שם מלא': 'יואב כהן', 'מספר טלפון נייד': phone, 'האם את בהריון או תקופת הנקה?': 'לא', ...(token ? { token } : {}) })
        .expect(200);
    const notices = () => t.prisma.notification.findMany({ where: { title: 'הצהרת בריאות לא שויכה לתור' } });

    it("with the link's token, the son's form is signed and the customer is neither signed nor given his answers", async () => {
      const { c, form } = await heldForSon();
      await fileForm(c.customer.phone, form.token);
      expect((await t.prisma.healthForm.findUniqueOrThrow({ where: { id: form.id } })).state).toBe('signed');
      expect(await t.prisma.customer.findUniqueOrThrow({ where: { id: c.customer.id } })).toMatchObject({ healthDeclarationSigned: false, healthDeclarationAnswers: null, medicalNotes: null });
    });

    it("BC-104: his appointment shows his declaration only, never the customer's or their medical notes", async () => {
      const { c, form } = await heldForSon();
      await t.prisma.customer.update({
        where: { id: c.customer.id },
        data: { healthDeclarationSigned: true, healthDeclarationDate: new Date(), healthDeclarationUrl: 'https://forms.example.com/hers', healthDeclarationAnswers: { a: 'b' }, medicalNotes: 'אסטמה', allergies: 'לטקס' },
      });
      const his = async () => (await t.http().get(`/v1/appointments/${form.appointmentId}`).set(bearer(owner)).expect(200)).body;
      expect(await his()).toMatchObject({ participant: 'הבן שלי', healthDeclarationSigned: false, healthDeclarationDate: null, healthDeclarationFileUrl: null, healthDeclarationAnswers: null, medicalNotes: null, allergies: null });
      await fileForm(c.customer.phone, form.token);
      expect(await his()).toMatchObject({ healthDeclarationSigned: true, healthDeclarationAnswers: expect.objectContaining({ 'שם מלא': 'יואב כהן' }), medicalNotes: null });
    });

    it('filled from his own phone without a token: staff are told, nothing is signed in his name', async () => {
      const { form } = await heldForSon();
      await fileForm('+972508887777', null);
      expect((await t.prisma.healthForm.findUniqueOrThrow({ where: { id: form.id } })).state).toBe('sent');
      const [notice] = await notices();
      expect(notice?.message).toContain('ייתכן שהיא של מלווה');
    });

    it('without a token from the customer\'s phone, with two forms waiting: staff are told which customer it came from', async () => {
      const { c, form } = await heldForSon();
      await heldFor(c, 'החבר שלי', 11);
      await fileForm(c.customer.phone, null);
      expect(await t.prisma.healthForm.count({ where: { state: 'signed' } })).toBe(0);
      expect((await t.prisma.healthForm.findUniqueOrThrow({ where: { id: form.id } })).state).toBe('sent');
      const [notice] = await notices();
      expect(notice).toMatchObject({ link: `/conversations/${c.conversation.id}` });
      expect(notice?.message).toContain('כמה תורים מחכים להצהרה');
    });

    it('a declaration with no form waiting anywhere (filled at the studio) tells no one', async () => {
      await customer(t, 'רון');
      await fileForm('+972508887777', null);
      expect(await notices()).toHaveLength(0);
    });
  });
});
