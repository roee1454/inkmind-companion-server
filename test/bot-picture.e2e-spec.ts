import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { customer, engineStudio } from './helpers/acceptance.js';
import { inDays } from './helpers/dates.js';
import { bearer, createTestApp, resetDatabase, type SessionBody, type TestApp } from './helpers/test-app.js';

/**
 * BC-189: a picture goes on with the booking. On 2026-12-26 a customer who asked for a Goku on the arm sent a picture and
 * "כזה": the bot said the artist would see it, asked nothing more, and staff never got a card.
 */
describe('A picture in the middle of a booking (BC-189, BC-190, e2e)', () => {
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

  const said = () => t.models.phraserPrompts.at(-1)!;
  const cards = async () => (await t.http().get('/v1/bot-cards').set(bearer(owner)).expect(200)).body.cards as { kind: string; details: { references: string[] } }[];
  const like = { intent: 'other', confidence: 'low' } as const;

  async function goku() {
    const c = await customer(t);
    await c.says('מה המחירים לקעקוע ביד', { intent: 'ask_price', kind: 'session', question: 'כמה עולה', placement: 'יד' }, { phrased: 'תלוי בקעקוע. מה הרעיון?' });
    await c.says('קעקוע של גוקו ביד', { intent: 'give_details', description: 'גוקו', placement: 'יד' }, { phrased: 'באיזה גודל בערך?' });
    return c;
  }

  it('asks for what is missing, then for the artist, and the request reaches staff with the picture', async () => {
    const c = await goku();
    const { reply } = await c.says('כזה', like, { file: 'image', phrased: 'קיבלתי את התמונה, באיזה גודל בערך?' });
    expect(reply).toBe('קיבלתי את התמונה, באיזה גודל בערך?');
    // No artist is settled, so none is said to look at it.
    expect(said()).toContain('עוד לא נבחר מקעקע');
    expect(said()).toContain('חסר: גודל משוער');
    expect(await c.request()).toMatchObject({ state: 'collecting_details', details: { description: 'גוקו', followUpAsked: true } });

    await c.says('בינוני', { intent: 'give_details', size: 'בינוני' }, { phrased: 'המקעקע הוא רואי, אהבת את הסגנון?' });
    expect((await c.request())!.state).toBe('choosing_artist');
    await c.says('כן', { intent: 'confirm' }, { phrased: 'הפרטים אצל רואי' });
    expect((await c.request())!.state).toBe('awaiting_estimate');
    expect(await cards()).toEqual([expect.objectContaining({ kind: 'estimate', details: expect.objectContaining({ description: 'גוקו', references: [expect.any(String)] }) })]);
  });

  it('a second picture after the question goes on to the artist without the size', async () => {
    const c = await goku();
    await c.says('', null, { file: 'image', phrased: 'באיזה גודל בערך?' });
    await c.says('וגם זה', like, { file: 'image', phrased: 'המקעקע הוא רואי, אהבת את הסגנון?' });
    expect((await c.request())!.state).toBe('choosing_artist');
  });

  it('words that only point at the picture do not replace the idea', async () => {
    const c = await goku();
    await c.says('משהו כזה', { intent: 'give_details', description: 'לפי התמונה' }, { file: 'image', phrased: 'באיזה גודל בערך?' });
    expect(await c.request()).toMatchObject({ details: { description: 'גוקו' } });
  });

  it('while a question is open the bot goes back to it; while the artist estimates, the artist is said to see it', async () => {
    const c = await goku();
    await c.says('10 סנטימטר', { intent: 'give_details', size: 10 }, { phrased: 'המקעקע הוא רואי, אהבת את הסגנון?' });
    await c.says('', null, { file: 'image', phrased: 'קיבלתי. אהבת את הסגנון של רואי?' });
    expect(said()).toContain('השאלה הפתוחה');
    expect((await c.request())!.state).toBe('choosing_artist');

    await c.says('כן', { intent: 'confirm' }, { phrased: 'הפרטים אצל רואי' });
    await c.says('', null, { file: 'image', phrased: 'שמרתי, רואי יראה אותה' });
    expect(said()).toContain('רואי יראה אותה');
    expect((await cards())[0]!.details.references).toHaveLength(2);
  });

  it('BC-190: once the appointment is booked, the project shows the picture', async () => {
    const c = await goku();
    await c.says('כזה', like, { file: 'image', phrased: 'קיבלתי את התמונה, באיזה גודל בערך?' });
    const { id } = (await c.request())!;
    const start = inDays(10);
    const estimate = { priceMin: 900, priceMax: 1500, durationMinutes: 240, deposit: 100, sessions: 1 };
    await t.prisma.bookingRequest.update({ where: { id }, data: { kind: 'session', state: 'awaiting_staff', softHold: true, staffId: owner.staff.id, proposedStart: start, estimate } });
    await t.http().post(`/v1/bot-cards/approval/${id}`).set(bearer(owner)).send({ decision: { action: 'approve' } }).expect(204);

    const { projectId } = await t.prisma.appointment.findFirstOrThrow({ where: { customerId: c.customer.id } });
    const { files } = (await t.http().get(`/v1/projects/${projectId}`).set(bearer(owner)).expect(200)).body;
    expect(files.inspiration).toEqual([expect.objectContaining({ url: expect.stringContaining('messages/image-'), payment: null })]);
    expect(files.receipts).toEqual([]);
  });
});
