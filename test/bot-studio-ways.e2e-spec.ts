import { addArtist, customer, engineStudio } from './helpers/acceptance.js';
import { inDays } from './helpers/dates.js';
import { makeAppointment } from './helpers/factories.js';
import { createTestApp, resetDatabase, type SessionBody, type TestApp } from './helpers/test-app.js';

/** What the studio did by hand and the bot now does: a change to a booked tattoo, the pin and the artists' cards (BC-175, 178, 179). */
describe('The ways of the studio (e2e)', () => {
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

  const sent = () => t.whatsapp.sentText.map((m) => m.body);

  describe('a change to a booked tattoo (BC-175)', () => {
    const booked = async (over: Record<string, unknown> = {}) => {
      const c = await customer(t);
      const appointment = await makeAppointment(t, c.customer.id, { staffId: owner.staff.id, kind: 'session', status: 'confirmed', startTime: inDays(9), durationMinutes: 120, tattooDescription: 'ורד, אמה, 8 ס"מ', ...over });
      return { ...c, appointment };
    };

    it('goes on the appointment and to the artist, with no new request and the time unchanged', async () => {
      const c = await booked();
      const { reply } = await c.says('בעצם אני רוצה אותו בגודל 15 ס"מ', { intent: 'give_details', size: 15 }, { phrased: 'העברתי את השינוי לרואי.' });
      expect(reply).toBe('העברתי את השינוי לרואי');
      expect(await t.prisma.bookingRequest.count()).toBe(0);
      expect(await t.prisma.appointment.count()).toBe(1);
      const after = await t.prisma.appointment.findUniqueOrThrow({ where: { id: c.appointment.id } });
      expect(after).toMatchObject({ status: 'confirmed', startTime: c.appointment.startTime, durationMinutes: 120, projectId: c.appointment.projectId });
      expect(after.tattooDescription).toBe('ורד, אמה, 8 ס"מ\nעדכון מהלקוח: גודל: 15 ס"מ');
      const notice = await t.prisma.notification.findFirstOrThrow({ where: { title: 'הלקוח ביקש שינוי בקעקוע' } });
      expect(notice.message).toContain('השינוי: גודל: 15 ס"מ');
      expect(notice.message).toContain('לפני כן: ורד, אמה, 8 ס"מ');
    });

    it('with two booked the bot asks which, and the answer applies the change that was said', async () => {
      const c = await booked();
      const other = await makeAppointment(t, c.customer.id, { staffId: owner.staff.id, kind: 'session', status: 'confirmed', startTime: inDays(20), durationMinutes: 120, tattooDescription: 'ירח' });
      await c.says('אפשר לשנות את המיקום לכתף?', { intent: 'give_details', placement: 'כתף' }, { phrased: 'על איזה תור מדובר?' });
      const question = (await c.question())!;
      expect(question.kind).toBe('choose_target');
      await c.says('2', null, { phrased: 'העברתי את השינוי לרואי.' });
      expect((await t.prisma.appointment.findUniqueOrThrow({ where: { id: other.id } })).tattooDescription).toBe('ירח\nעדכון מהלקוח: מיקום: כתף');
      expect((await t.prisma.appointment.findUniqueOrThrow({ where: { id: c.appointment.id } })).tattooDescription).toBe('ורד, אמה, 8 ס"מ');
    });

    it('"I want another one" still opens a request', async () => {
      const c = await booked();
      await c.says('אני רוצה עוד קעקוע', { intent: 'book', kind: 'session' }, { phrased: 'מה בא לך לקעקע?' });
      expect(await c.request()).toMatchObject({ kind: 'session', projectId: null });
      expect((await t.prisma.appointment.findUniqueOrThrow({ where: { id: c.appointment.id } })).tattooDescription).toBe('ורד, אמה, 8 ס"מ');
    });
  });

  describe('the location pin (BC-178)', () => {
    const location = { latitude: 32.006199, longitude: 34.951401, name: 'Ink Mind', address: 'הדקל 30, שוהם' };

    it('follows the answer of an entry that has a place, and staff see it in the conversation', async () => {
      const c = await customer(t);
      await t.prisma.faq.create({ data: { question: 'מה הכתובת של הסטודיו?', answer: 'הדקל 30, שוהם.', location } });
      await c.says('איפה אתם?', { intent: 'faq', question: 'כתובת', faq: 1 }, { phrased: 'רוצה לקבוע?' });
      expect(sent()[1]).toContain('הדקל 30');
      expect(t.whatsapp.sentLocations).toEqual([{ to: c.customer.phone, ...location }]);
      expect(await t.prisma.message.findFirstOrThrow({ where: { type: 'location' } })).toMatchObject({ direction: 'outbound', senderType: 'ai_bot', body: 'Ink Mind — הדקל 30, שוהם' });
    });

    it('is not sent with another answer', async () => {
      const c = await customer(t);
      await t.prisma.faq.create({ data: { question: 'כואב?', answer: 'קצת.' } });
      await c.says('זה כואב?', { intent: 'faq', question: 'כאב', faq: 1 }, { phrased: 'רוצה לקבוע?' });
      expect(t.whatsapp.sentLocations).toEqual([]);
    });
  });

  describe('the artists to swipe through (BC-179)', () => {
    const portfolios = async () => {
      await t.prisma.staff.update({ where: { id: owner.staff.id }, data: { avatarKey: 'avatars/roee.jpg', portfolioUrl: 'https://instagram.com/roee' } });
      return addArtist(t, 'מיה', { avatarKey: 'avatars/mia.png', portfolioUrl: 'https://instagram.com/mia' });
    };
    const ask = (c: Awaited<ReturnType<typeof customer>>) => c.says('רוצה ייעוץ', { intent: 'book', kind: 'consultation' }, { phrased: 'אצל מי נוח לך, מיה או רואי?' });

    it('a card for each, with a picture and a link, and the text without the links', async () => {
      const mia = await portfolios();
      const c = await customer(t);
      const { reply } = await ask(c);
      expect(reply).not.toContain('instagram');
      expect(t.whatsapp.sentCarousels).toHaveLength(1);
      expect(t.whatsapp.sentCarousels[0]!.cards).toEqual([
        { picture: expect.stringContaining('mia.png'), text: 'מיה', button: 'לעבודות', url: 'https://instagram.com/mia' },
        { picture: expect.stringContaining('roee.jpg'), text: 'רואי', button: 'לעבודות', url: 'https://instagram.com/roee' },
      ]);
      // The choice itself is still in words.
      await c.says('מיה', { intent: 'choose_artist', artist: 'מיה' }, { phrased: 'מתי נוח לך?' });
      expect(await c.request()).toMatchObject({ staffId: mia.id });
      expect(t.whatsapp.sentCarousels).toHaveLength(1);
    });

    it('refused by WhatsApp, the list with the links goes out instead', async () => {
      await portfolios();
      t.whatsapp.refuseCarouselWith = new Error('refused');
      await ask(await customer(t));
      expect(t.whatsapp.sentCarousels).toEqual([]);
      expect(sent().at(-1)).toContain('מיה: https://instagram.com/mia');
    });

    it('an artist with no picture: the list as before', async () => {
      const mia = await portfolios();
      await t.prisma.staff.update({ where: { id: mia.id }, data: { avatarKey: null } });
      await ask(await customer(t));
      expect(t.whatsapp.sentCarousels).toEqual([]);
      expect(sent().join('\n')).toContain('https://instagram.com/mia');
    });
  });
});
