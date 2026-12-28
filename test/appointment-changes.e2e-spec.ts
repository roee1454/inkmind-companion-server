import { addArtist, customer, engineStudio } from './helpers/acceptance.js';
import { inDays, ymd } from './helpers/dates.js';
import { makeAppointment, makeProject } from './helpers/factories.js';
import { bearer, createTestApp, resetDatabase, type SessionBody, type TestApp } from './helpers/test-app.js';

const at = (days: number, hhmm: string) => new Date(`${ymd(inDays(days))}T${hhmm}:00`);

/** BC-199: an edit of staff that changes the customer's appointment is told to them by itself. */
describe('An appointment was changed by staff (e2e)', () => {
  let t: TestApp;
  let owner: SessionBody;
  let maya: { id: string };

  beforeAll(async () => {
    t = await createTestApp();
  });
  beforeEach(async () => {
    await resetDatabase(t);
    t.models.reset();
    owner = await engineStudio(t);
    maya = await addArtist(t, 'מאיה');
  });
  afterAll(() => t.close());

  /** A customer in a conversation (closed for WhatsApp when `hoursLeft` is negative) with an appointment of the owner's. */
  const booked = async (hoursLeft = 3, conversation: object = {}, appointment: Parameters<typeof makeAppointment>[2] = {}) => {
    const c = await customer(t);
    await t.prisma.conversation.update({ where: { id: c.conversation.id }, data: { whatsappWindowExpiresAt: new Date(Date.now() + hoursLeft * 3_600_000), ...conversation } });
    const project = await makeProject(t, c.customer.id, { primaryStaffId: owner.staff.id });
    const a = await makeAppointment(t, c.customer.id, { projectId: project.id, staffId: owner.staff.id, status: 'confirmed', startTime: at(5, '14:00'), durationMinutes: 120, depositAmount: 0, ...appointment });
    return { ...c, a };
  };
  const edit = (id: string, body: object) => t.http().patch(`/v1/appointments/${id}`).set(bearer(owner)).send(body).expect(200);
  const texts = () => t.whatsapp.sentText.map((m) => m.body);
  const notices = async () => (await t.prisma.notification.findMany()).map((n) => n.title);

  describe('to another time', () => {
    it('inside the 24 hours: a regular message, once, with the new time', async () => {
      const { a, question } = await booked();
      await edit(a.id, { startTime: at(6, '11:00').toISOString() });
      expect(texts()).toEqual([expect.stringMatching(/^היי דנה ✨\nהתור שלך הוזז\. המועד החדש: יום \S+ \d+\.\d+(\.\d+)? בשעה 11:00 אצל רואי\./u)]);
      expect(t.whatsapp.sentTemplates).toEqual([]);
      expect(await question()).toBeNull();
    });

    it('after the 24 hours: the template, with the same values', async () => {
      const { a, conversation } = await booked(-1);
      await edit(a.id, { startTime: at(6, '11:00').toISOString() });
      expect(texts()).toEqual([]);
      expect(t.whatsapp.sentTemplates).toMatchObject([{ templateName: 'appointment_moved', languageCode: 'he' }]);
      const sent = JSON.stringify(t.whatsapp.sentTemplates[0]!.components);
      for (const value of ['דנה', `${at(6, '11:00').getDate()}.${at(6, '11:00').getMonth() + 1}`, '11:00', 'רואי']) expect(sent).toContain(value);
      // Staff read in the conversation what the customer got.
      expect((await t.prisma.message.findFirstOrThrow({ where: { conversationId: conversation.id } })).body).toContain('התור שלך הוזז');
    });

    it('staff hear when the message did not go out, and the appointment stays moved', async () => {
      const { a } = await booked(-1);
      t.whatsapp.failSendWith = new Error('template not approved');
      await edit(a.id, { startTime: at(6, '11:00').toISOString() });
      t.whatsapp.failSendWith = null;
      expect((await t.prisma.appointment.findUniqueOrThrow({ where: { id: a.id } })).startTime).toEqual(at(6, '11:00'));
      expect(await notices()).toContain('הודעה ללקוח לא נשלחה');
    });

    it('also while staff hold the conversation or the bot is off, never to a blocked customer', async () => {
      const held = await booked(3, { control: 'staff' });
      await edit(held.a.id, { startTime: at(6, '11:00').toISOString() });
      const off = await booked(3, { botLevelOverride: 'off' });
      await edit(off.a.id, { startTime: at(7, '11:00').toISOString() });
      expect(texts()).toHaveLength(2);
      const blocked = await booked(3, { control: 'blocked' });
      await edit(blocked.a.id, { startTime: at(8, '11:00').toISOString() });
      expect(texts()).toHaveLength(2);
    });
  });

  it('nothing goes out for an edit that is not news: notes, length, a price, a past appointment, or a switch turned off', async () => {
    const { a, customer: dana } = await booked();
    await edit(a.id, { notes: 'להביא רפרנס', durationMinutes: 180, priceMin: 500 });
    await edit(a.id, { startTime: at(5, '14:00').toISOString(), staffId: owner.staff.id });
    await edit(a.id, { startTime: at(6, '11:00').toISOString(), notifyCustomer: false });
    const past = await makeAppointment(t, dana.id, { projectId: a.projectId, staffId: owner.staff.id, status: 'confirmed', startTime: at(-2, '14:00') });
    await edit(past.id, { startTime: at(-1, '14:00').toISOString() });
    expect(texts()).toEqual([]);
    expect(t.whatsapp.sentTemplates).toEqual([]);
  });

  it('a waiting appointment moved and confirmed in one edit is told once, as booked', async () => {
    const { a } = await booked(3, {}, { status: 'pending' });
    await edit(a.id, { status: 'confirmed', startTime: at(6, '11:00').toISOString() });
    expect(texts().filter((x) => x.includes('נקבע'))).toHaveLength(1);
    expect(texts().join('\n')).not.toContain('הוזז');
  });

  it('a cancellation is the apology alone, also when the edit moved it', async () => {
    const { a } = await booked();
    await edit(a.id, { status: 'cancelled', startTime: at(6, '11:00').toISOString() });
    expect(texts().join('\n')).not.toContain('הוזז');
  });

  describe('to another artist', () => {
    it('the customer is asked, and a yes closes the question and is told to staff', async () => {
      const { a, says, question } = await booked();
      await edit(a.id, { staffId: maya.id });
      expect(texts()).toEqual([expect.stringContaining('הוא יהיה אצל מאיה במקום אצל רואי')]);
      expect(await question()).toMatchObject({ kind: 'artist_change', target: { entity: 'appointment', id: a.id } });

      const said = await says('כן');
      expect(said.reply).toBe('מעולה, תודה על האישור. נתראה בתור 🖤');
      expect(await question()).toBeNull();
      expect(await notices()).toContain('הלקוח אישר את המקעקע החדש');
    });

    it('a no goes to staff, who hold the conversation from then on; the appointment stays until they settle it', async () => {
      const { a, says, conversation } = await booked();
      await edit(a.id, { staffId: maya.id });
      await says('לא');
      const row = await t.prisma.conversation.findUniqueOrThrow({ where: { id: conversation.id } });
      expect(row.control).toBe('staff');
      expect((await t.prisma.appointment.findUniqueOrThrow({ where: { id: a.id } })).status).toBe('confirmed');
    });

    it('asking for the previous artist by name is a no too', async () => {
      const { a, says, conversation } = await booked();
      await edit(a.id, { staffId: maya.id });
      await says('אני רוצה רק את רואי', { intent: 'other_artist', artist: 'רואי' });
      expect((await t.prisma.conversation.findUniqueOrThrow({ where: { id: conversation.id } })).control).toBe('staff');
      expect(await t.prisma.bookingRequest.count()).toBe(0);
    });

    it('after the 24 hours the template asks, and the answer to it is read the same way', async () => {
      const { a, says, question, conversation } = await booked(-1);
      await edit(a.id, { staffId: maya.id, startTime: at(6, '11:00').toISOString() });
      expect(t.whatsapp.sentTemplates).toMatchObject([{ templateName: 'appointment_artist_changed' }]);
      expect(JSON.stringify(t.whatsapp.sentTemplates[0]!.components)).toContain('11:00 (מועד חדש)');
      expect((await question())?.kind).toBe('artist_change');
      // Their answer opens the 24 hours again.
      await t.prisma.conversation.update({ where: { id: conversation.id }, data: { whatsappWindowExpiresAt: new Date(Date.now() + 86_400_000) } });
      expect((await says('כן')).reply).toContain('תודה על האישור');
    });

    it('an answer that comes after the appointment was cancelled is not read as a yes to it', async () => {
      const { a, says } = await booked();
      await edit(a.id, { staffId: maya.id });
      await t.prisma.appointment.update({ where: { id: a.id }, data: { status: 'cancelled', cancelledBy: 'studio' } });
      const said = await says('כן', { intent: 'confirm' }, { phrased: 'במה אפשר לעזור?' });
      expect(said.reply).not.toContain('תודה על האישור');
    });

    it('with staff in the conversation no question is kept for the bot: they read the answer', async () => {
      const { a, question } = await booked(3, { control: 'staff' });
      await edit(a.id, { staffId: maya.id });
      expect(texts()).toHaveLength(1);
      expect(await question()).toBeNull();
    });
  });
});
