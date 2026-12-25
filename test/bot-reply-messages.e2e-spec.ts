import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { slotVars } from '../src/flows/booking-engine/reply/text.rules.js';
import { addArtist, customer, engineStudio } from './helpers/acceptance.js';
import { createTestApp, resetDatabase, type TestApp } from './helpers/test-app.js';

const written = (...messages: string[]) => JSON.stringify({ messages, parked: null });

/** BC-170: a reply is written like a person's: in one to three short messages, with the choices inside its sentence. */
describe('The bot writes in short messages (BC-170, e2e)', () => {
  let t: TestApp;
  const sent = () => t.whatsapp.sentText.map((m) => m.body);

  beforeAll(async () => {
    t = await createTestApp();
  });
  beforeEach(async () => {
    await resetDatabase(t);
    await engineStudio(t);
  });
  afterAll(async () => {
    await t.app.close();
  });

  it('sends each message on its own, and keeps the whole reply in the turn', async () => {
    const c = await customer(t);
    const { reply } = await c.says('היי, רוצה קעקוע', { intent: 'book' }, { phrased: written('היי ✨', 'ישר קעקוע או ייעוץ קודם?') });
    expect(sent()).toEqual(['היי ✨', 'ישר קעקוע או ייעוץ קודם?']);
    expect(reply).toBe('היי ✨\n\nישר קעקוע או ייעוץ קודם?');
    expect(await t.prisma.message.count({ where: { conversationId: c.conversation.id, senderType: 'ai_bot' } })).toBe(2);
  });

  it('waits as one draft at the supervised level', async () => {
    await resetDatabase(t);
    await engineStudio(t, { botLevel: 'supervised' });
    const c = await customer(t);
    const { reply } = await c.says('היי, רוצה קעקוע', { intent: 'book' }, { phrased: written('היי', 'ישר קעקוע או ייעוץ קודם?') });
    expect(sent()).toEqual([]);
    expect(reply).toBe('היי\n\nישר קעקוע או ייעוץ קודם?');
  });

  it('answers in English in the same messages, or in one when the English is split otherwise', async () => {
    const c = await customer(t, 'Dana');
    await c.says('Hi, I would like to book a tattoo', { intent: 'book' }, { phrased: written('היי', 'ישר קעקוע או ייעוץ קודם?'), translated: 'Hey\n\nTattoo right away, or a consultation first?' });
    expect(sent()).toEqual(['Hey', 'Tattoo right away, or a consultation first?']);
    await c.says('thanks', { intent: 'thanks' }, { phrased: 'בכיף', translated: 'Sure\n\nAnytime' });
    expect(sent().at(-1)).toBe('Sure\n\nAnytime');
  });

  it('does not list the artists again when the sentence names them all; a name left out brings the list', async () => {
    await addArtist(t, 'מאיה');
    const c = await customer(t);
    const full = await c.says('רוצה ייעוץ', { intent: 'book', kind: 'consultation' }, { phrased: 'אצל רואי או אצל מאיה?' });
    expect(full.reply).toBe('אצל רואי או אצל מאיה?');
    const other = await customer(t, 'יוסי');
    const short = await other.says('רוצה ייעוץ', { intent: 'book', kind: 'consultation' }, { phrased: 'אצל מאיה או מישהו אחר?' });
    expect(short.reply).toMatch(/^אצל מאיה או מישהו אחר\?\n\nהמקעקעים בסטודיו: /u);
  });

  it('says the free hours inside the sentence, and never an hour on a day it is not free on', async () => {
    const c = await customer(t);
    await c.says('ייעוץ', { intent: 'book', kind: 'consultation' });
    const day = new Date();
    day.setDate(day.getDate() + 10);
    const words = `${day.getDate()}.${day.getMonth() + 1}`;
    const date = `${day.getFullYear()}-${String(day.getMonth() + 1).padStart(2, '0')}-${String(day.getDate()).padStart(2, '0')}`;
    const listed = await c.says(words, { intent: 'propose_slot', slotText: date }, { phrased: 'באיזו שעה?' });
    const options = (await c.question())!.options.map((o) => slotVars(new Date(o.value)));
    expect(options.length).toBeGreaterThan(0);
    expect(listed.reply).toContain(`באיזו שעה?\n\nיש מקום ביום ${options[0]!.weekday} ${options[0]!.date}`);

    const sentence = `${options[0]!.weekday} ${options[0]!.date} ב־${options.map((o) => o.time).join(', ')}`;
    const said = await c.says(words, { intent: 'propose_slot', slotText: date }, { phrased: sentence });
    expect(said.reply).toBe(sentence);
  });
});
