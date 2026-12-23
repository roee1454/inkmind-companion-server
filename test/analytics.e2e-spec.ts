import { makeAppointment, makeCustomer } from './helpers/factories.js';
import { addMember, bearer, bootstrapOwner, createTestApp, resetDatabase, type SessionBody, type TestApp } from './helpers/test-app.js';

const DAY_MS = 24 * 60 * 60 * 1000;
const daysAgo = (n: number) => new Date(Date.now() - n * DAY_MS);

/** BC-103: the analytics screen's numbers, counted from the customers, booking requests and appointments. */
describe('Analytics (BC-103, e2e)', () => {
  let t: TestApp;
  let owner: SessionBody;

  beforeAll(async () => {
    t = await createTestApp();
  });
  beforeEach(async () => {
    await resetDatabase(t);
    t.whatsapp.reset();
    owner = await bootstrapOwner(t);
  });
  afterAll(() => t.close());

  const analytics = (query = '') => t.http().get(`/v1/analytics${query}`).set(bearer(owner));
  const customer = (data: Parameters<typeof makeCustomer>[1] = {}) => makeCustomer(t, { createdAt: daysAgo(10), ...data });
  const request = (customerId: string, data: object = {}) => t.prisma.bookingRequest.create({ data: { customerId, createdAt: daysAgo(9), ...data } });

  it('is empty, not an error, when nobody wrote', async () => {
    const res = await analytics().expect(200);
    expect(res.body).toMatchObject({ inquiries: 0, simulatedExcluded: 0, journey: { asked: 0, quoted: 0, reserved: 0, booked: 0 }, sources: [], bestSource: null, stops: [], artists: [], styles: [] });
    expect(res.body.period.days).toBe(30);
  });

  it('follows each new customer of the period to where they stand', async () => {
    // Booked through the bot: an estimate, then a confirmed appointment with the owner as the artist.
    const dana = await customer({ source: 'instagram' });
    const appointment = await makeAppointment(t, dana.id, { status: 'confirmed', confirmedAt: daysAgo(5), staffId: owner.staff.id, priceMin: 400, priceMax: 600 });
    await request(dana.id, { state: 'approved', staffId: owner.staff.id, details: { description: 'ורד', style: 'fine_line' }, estimate: { priceMin: 400, priceMax: 600, durationMinutes: 60 }, appointmentId: appointment.id });

    // Dropped while describing the tattoo: the log says where from.
    const yossi = await customer({ source: 'instagram' });
    const dropped = await request(yossi.id, { state: 'abandoned', anyArtist: true, details: { description: 'כיתוב' } });
    await t.prisma.stateTransition.create({ data: { entity: 'booking_requests', entityId: dropped.id, from: 'collecting_details', to: 'abandoned', event: 'abandon_due' } });

    // Waits for the artist's estimate.
    const noa = await customer({ source: 'referral' });
    await request(noa.id, { state: 'awaiting_estimate', staffId: owner.staff.id, details: { description: 'פורטרט', style: 'realism' } });

    // Wrote and never asked to book; no source.
    await customer({ source: 'whatsapp' });
    // An older customer is not an inquiry of this period, whatever happens to them now.
    const old = await customer({ createdAt: daysAgo(45), source: 'tiktok' });
    await request(old.id, { state: 'choosing_kind', createdAt: daysAgo(1) });

    const res = await analytics().expect(200);
    expect(res.body).toMatchObject({
      inquiries: 4,
      simulatedExcluded: 0,
      journey: { asked: 3, quoted: 1, reserved: 1, booked: 1 },
      sources: [
        { source: 'instagram', inquiries: 2, booked: 1 },
        { source: 'referral', inquiries: 1, booked: 0 },
        { source: 'unknown', inquiries: 1, booked: 0 },
      ],
      // Two inquiries are too few to call a source the best.
      bestSource: null,
      stops: [
        { stop: 'no_request', count: 1 },
        { stop: 'details', count: 1 },
        { stop: 'waiting_studio', count: 1 },
      ],
      artists: [
        { staffId: owner.staff.id, name: owner.staff.name, inquiries: 2, booked: 1 },
        { staffId: null, name: null, inquiries: 1, booked: 0 },
      ],
    });
    expect(res.body.styles).toEqual(expect.arrayContaining([{ style: 'fine_line', inquiries: 1 }, { style: 'realism', inquiries: 1 }, { style: 'unspecified', inquiries: 1 }]));

    // A longer period takes the older customer in.
    const wide = await analytics('?period=90d').expect(200);
    expect(wide.body.inquiries).toBe(5);
    expect(wide.body.period.days).toBe(90);
  });

  it('names the best source once one has enough inquiries', async () => {
    for (let i = 0; i < 5; i++) {
      const c = await customer({ source: 'referral' });
      if (i < 3) await makeAppointment(t, c.id, { status: 'confirmed', confirmedAt: daysAgo(2) });
    }
    for (let i = 0; i < 6; i++) await customer({ source: 'instagram' });
    const res = await analytics().expect(200);
    expect(res.body.bestSource).toEqual({ source: 'referral', inquiries: 5, booked: 3 });
  });

  it('leaves the test customers of the simulation out, and says how many', async () => {
    await customer({ source: 'instagram' });
    await customer({ phone: '+999000000001' });
    await customer({ phone: '+999000000002' });
    const res = await analytics().expect(200);
    expect(res.body).toMatchObject({ inquiries: 1, simulatedExcluded: 2 });
    const all = await analytics('?includeSimulated=true').expect(200);
    expect(all.body).toMatchObject({ inquiries: 3, simulatedExcluded: 0 });
  });

  it('is for owners and admins only, and refuses a period it does not know', async () => {
    const artist = await addMember(t, owner, { name: 'מאיה', email: 'maya@example.com' });
    await t.http().get('/v1/analytics').set(bearer(artist)).expect(403);
    await t.http().get('/v1/analytics/source-links').set(bearer(artist)).expect(403);
    await t.http().get('/v1/analytics').expect(401);
    await analytics('?period=7d').expect(400);
  });

  describe('source links', () => {
    const links = () => t.http().get('/v1/analytics/source-links').set(bearer(owner));

    it("builds a link to the studio's WhatsApp per place, opening with words the source is read back from", async () => {
      const res = await links().expect(200);
      expect(res.body.phone).toBe('972501234567');
      const instagram = res.body.links.find((l: { source: string }) => l.source === 'instagram');
      expect(instagram).toEqual({ source: 'instagram', text: 'היי, הגעתי מהאינסטגרם', url: `https://wa.me/972501234567?text=${encodeURIComponent('היי, הגעתי מהאינסטגרם')}` });
      expect(res.body.links.map((l: { source: string }) => l.source)).toEqual(['instagram', 'tiktok', 'facebook', 'google', 'website']);
    });

    it('still lists the texts when the number cannot be read', async () => {
      t.whatsapp.phoneInfo = null;
      const res = await links().expect(200);
      expect(res.body.phone).toBeNull();
      expect(res.body.links.every((l: { url: string | null; text: string }) => l.url === null && l.text.length > 0)).toBe(true);
    });
  });
});
