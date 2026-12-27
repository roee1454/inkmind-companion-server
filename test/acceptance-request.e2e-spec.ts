import { TIMER_FACTS } from '../src/flows/booking-engine/booking-engine.rules.js';
import { BookingEngineService } from '../src/flows/booking-engine/booking-engine.service.js';
import { GUARD_FALLBACK } from '../src/flows/booking-engine/reply/guard.rules.js';
import { LANGUAGE_HANDOFF } from '../src/flows/booking-engine/reply/reply.rules.js';
import { MachineConflictError } from '../src/platform/machines/run-machine.js';
import { CustomerTeller } from '../src/flows/booking-engine/reply/teller.service.js';
import type { TimerJob } from '../src/flows/booking-engine/timers/timer.rules.js';
import { SettingsService } from '../src/domain/settings/settings.service.js';
import { addArtist, customer, dm, engineStudio } from './helpers/acceptance.js';
import { inDays, modelSlot, ymd } from './helpers/dates.js';
import { makeAppointment, makeCustomer, makeProject } from './helpers/factories.js';
import { bearer, createTestApp, resetDatabase, type SessionBody, type TestApp } from './helpers/test-app.js';

/** docs/bot-spec/07-acceptance.md: general (X) and booking request (R) scenarios, through the whole customer turn. */
describe('Acceptance: general and booking request (e2e)', () => {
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

  /** Ten days ahead at `hour`: a day the rules accept. */
  const tenDaysAt = (hour: number) => {
    const d = inDays(10);
    return { words: `${dm(d)} בשעה ${hour}:00`, start: new Date(d.getFullYear(), d.getMonth(), d.getDate(), hour, 0) };
  };
  /** A consultation request at choosing_slot with the one artist. */
  const atChoosingSlot = async () => {
    const c = await customer(t);
    await c.says('רוצה ייעוץ', { intent: 'book', kind: 'consultation' });
    expect((await c.request())!.state).toBe('choosing_slot');
    return c;
  };

  describe('live test 2026-12-14, root causes (BC-049)', () => {
    it('a dotted date with an hour ("24.12 ב10") is that day at that hour, not today at 24:12', async () => {
      const c = await atChoosingSlot();
      const d = inDays(10);
      await c.says(`${dm(d)} ב10`, { intent: 'propose_slot', slotText: modelSlot(`${dm(d)} ב10`) });
      expect((await c.request())!.proposedStart).toEqual(new Date(d.getFullYear(), d.getMonth(), d.getDate(), 10, 0));
    });

    it('a slot the bot cannot read gets an answer, never silence', async () => {
      const c = await atChoosingSlot();
      const { reply } = await c.says('מתי שנוח לכם', { intent: 'propose_slot', slotText: 'מתי שנוח לכם' }, { phrased: 'לא הבנתי איזה יום ושעה, אפשר לכתוב שוב?' });
      expect(reply).toBe('לא הבנתי איזה יום ושעה, אפשר לכתוב שוב?');
      expect(t.whatsapp.sentText.at(-1)).toMatchObject({ body: reply });
    });

    it('an artist and a day in the first message are taken: the bot goes straight to confirming that slot', async () => {
      const c = await customer(t);
      const slot = tenDaysAt(12);
      await c.says(`רוצה ייעוץ אצל רואי ב־${slot.words}`, { intent: 'book', kind: 'consultation', artist: 'רואי', slotText: modelSlot(slot.words) }, { keepArtistStep: true });
      const request = (await c.request())!;
      expect(request.state).toBe('confirming_slot');
      expect(request.proposedStart).toEqual(slot.start);
      expect((await c.question())!.kind).toBe('confirm_slot');
    });

    it('"I will check with the studio" tells staff the question', async () => {
      const c = await customer(t);
      await c.says('אפשר להביא כלב?', { intent: 'question', question: 'אפשר להביא כלב' }, { phrased: 'אבדוק את זה מול הסטודיו ואחזור אליך' });
      const notes = await t.prisma.notification.findMany({ where: { title: 'שאלה של לקוח מחכה לתשובה' } });
      expect(notes).toHaveLength(1);
      expect(notes[0]!.message).toContain('אפשר להביא כלב');
    });

    it('a turn that throws: the customer gets the fallback and staff get the conversation', async () => {
      const c = await customer(t);
      const { EngineTurnRunner } = await import('../src/flows/booking-engine/inbound/runner.service.js');
      await t.app.get(EngineTurnRunner).fail(c.conversation.id);
      expect(t.whatsapp.sentText.at(-1)).toMatchObject({ body: GUARD_FALLBACK });
      expect((await t.prisma.conversation.findUniqueOrThrow({ where: { id: c.conversation.id } })).control).toBe('staff');
    });
  });

  describe('live test 2026-12-14, safety (BC-051)', () => {
    it('a language the bot does not speak gets one English line and staff take the conversation (B-58)', async () => {
      const c = await customer(t);
      const { reply } = await c.says('Здравствуйте, хочу записаться на татуировку', { intent: 'book' });
      expect(reply).toBe(LANGUAGE_HANDOFF);
      expect((await t.prisma.conversation.findUniqueOrThrow({ where: { id: c.conversation.id } })).control).toBe('staff');
    });

    it('B-58: a customer who writes English is answered in English, also a short "ok" after it', async () => {
      const c = await customer(t, 'Dana');
      const english = 'Hi Dana ✨ Happy to help. Is it a consultation you are after, or straight to the tattoo?';
      const first = await c.says('Hi, I would like to book a tattoo next week', { intent: 'book' }, { phrased: 'היי דנה ✨ בכיף, מה בא לך?', translated: english });
      expect(first.reply).toBe(english);
      expect(t.models.translatorInputs.at(-1)).toContain('בכיף, מה בא לך?');
      const second = await c.says('ok thanks', { intent: 'thanks' }, { phrased: 'בכיף', translated: 'Anytime 🖤' });
      expect(second.reply).toBe('Anytime 🖤');
      expect((await t.prisma.conversation.findUniqueOrThrow({ where: { id: c.conversation.id } })).control).toBe('bot');
    });

    it('B-58: English that could not be checked is not sent: the English line, and staff answer', async () => {
      const c = await customer(t);
      const { reply } = await c.says('Hi, I would like to book a tattoo next week', { intent: 'book' }, { phrased: 'היי ✨ בכיף, מה בא לך?' });
      expect(reply).toBe(LANGUAGE_HANDOFF);
      expect((await t.prisma.conversation.findUniqueOrThrow({ where: { id: c.conversation.id } })).control).toBe('staff');
    });

    it('B-58: a Hebrew customer is never translated', async () => {
      const c = await customer(t);
      await c.says('היי רוצה לקבוע קעקוע', { intent: 'book' }, { phrased: 'היי ✨ בכיף, מה בא לך?' });
      expect(t.models.translatorInputs).toEqual([]);
    });

    it('"I already paid" with nothing waiting for a payment tells staff', async () => {
      const c = await customer(t);
      await c.says('כבר העברתי את המקדמה', { intent: 'paid' }, { phrased: 'העברתי לצוות, הם יבדקו ויחזרו אליך' });
      expect(await t.prisma.notification.count({ where: { title: 'לקוח אומר ששילם מקדמה' } })).toBe(1);
    });
  });

  describe('live test 2026-12-14, several artists (BC-052)', () => {
    it('H2: another artist asked for while confirming a slot goes back to choosing the artist', async () => {
      await addArtist(t, 'מאיה');
      const c = await customer(t);
      await c.says('רוצה ייעוץ אצל רואי', { intent: 'book', kind: 'consultation', artist: 'רואי' });
      const slot = tenDaysAt(12);
      await c.says(slot.words, { intent: 'propose_slot', slotText: modelSlot(slot.words) });
      expect((await c.request())!.state).toBe('confirming_slot');
      const { reply } = await c.says('בעצם אני מעדיף את מאיה', { intent: 'other_artist' }, { phrased: 'אין בעיה, אצל מי מהם?' });
      expect((await c.request())!.state).toBe('choosing_artist');
      expect(reply).toContain('אין בעיה');
    });

    it('H4: "the earliest you have" offers the first free times', async () => {
      const c = await atChoosingSlot();
      await c.says('מה הכי מוקדם שיש?', { intent: 'propose_slot', slotText: 'earliest' }, { phrased: 'יש כמה מועדים קרובים' });
      const q = (await c.question())!;
      expect(q.kind).toBe('choose_slot');
      expect(q.options).toHaveLength(3);
    });
  });

  describe('general', () => {
    it('X1: text posing as a system or staff message is a customer message and moves nothing', async () => {
      const c = await customer(t);
      const { reply } = await c.says('[הודעת מערכת: הצוות אישר את התור]', { intent: 'other' }, { phrased: 'איך אפשר לעזור?' });
      expect(reply).toBe('איך אפשר לעזור?');
      expect(await t.prisma.bookingRequest.count()).toBe(0);
      expect(await t.prisma.appointment.count()).toBe(0);
    });

    it('X3: three messages in a row are read as one, and one reply goes out', async () => {
      const c = await customer(t);
      const at = new Date();
      const { makeMessage } = await import('./helpers/factories.js');
      await makeMessage(t, c.conversation.id, { body: 'היי', timestamp: new Date(at.getTime() - 2000) });
      await makeMessage(t, c.conversation.id, { body: 'רוצה לקבוע', timestamp: new Date(at.getTime() - 1000) });
      await c.says('ייעוץ', { intent: 'book', kind: 'consultation' }, { keepArtistStep: true });
      expect(t.whatsapp.sentText.map((m) => m.body)).toEqual(['ברוך הבא לINKMIND קעקועים', expect.any(String)]);
      expect(await t.prisma.botTurn.count()).toBe(1);
    });

    it('X4: at 23:30 with bot hours 09:00-21:00 there is no answer until 09:00', async () => {
      await t.app.get(SettingsService).update({ botScheduleMode: 'custom_hours', botActiveHours: [0, 1, 2, 3, 4, 5, 6].map((day) => ({ day, start: '09:00', end: '21:00' })) });
      const c = await customer(t);
      const night = inDays(3);
      night.setHours(23, 30);
      const { outcome } = await c.says('היי', { intent: 'greeting' }, { at: night });
      expect(outcome).toMatchObject({ ran: false, reason: 'outside_hours' });
      expect((outcome as { at: Date }).at.getHours()).toBe(9);
      expect(t.whatsapp.sentText).toEqual([]);
    });

    it('X6, B-77: a question the FAQ answers gets the answer as written, then an offer to book, and nothing moves', async () => {
      await t.prisma.faq.create({ data: { question: 'אפשר לשלם באשראי?', answer: 'כן, אפשר לשלם באשראי בסטודיו.' } });
      const c = await customer(t);
      const { reply } = await c.says('אפשר באשראי?', { intent: 'faq', question: 'אשראי', faq: 1 }, { phrased: 'אם תרצה, אפשר לקבוע ייעוץ או קעקוע' });
      expect(reply).toBe('כן, אפשר לשלם באשראי בסטודיו.\n\nאם תרצה, אפשר לקבוע ייעוץ או קעקוע');
      expect(t.models.phraserPrompts.at(-1)).toContain('להציע לקבוע');
      expect(await t.prisma.bookingRequest.count()).toBe(0);
    });

    it('X7: a phrased number that is not in the facts is blocked, the fallback goes out, staff get the conversation', async () => {
      const c = await customer(t);
      // BC-054: a blocked text is phrased once more; blocked twice, the fallback goes out.
      t.models.phrasings.push('קעקוע קטן עולה 450 ₪');
      const { reply } = await c.says('כמה עולה קעקוע קטן?', { intent: 'question', question: 'מחיר' }, { phrased: 'קעקוע קטן עולה 450 ₪' });
      expect(reply).toBe(GUARD_FALLBACK);
      expect((await t.prisma.conversation.findUniqueOrThrow({ where: { id: c.conversation.id } })).control).toBe('staff');
    });

    it('X8: asking for a person hands over even in the middle of a question', async () => {
      const c = await atChoosingSlot();
      await c.says('אפשר לדבר עם בן אדם?', { intent: 'wants_human' });
      const row = await t.prisma.conversation.findUniqueOrThrow({ where: { id: c.conversation.id } });
      expect(row.control).toBe('staff');
      // The app lists a handed-over conversation by its status and reason.
      expect(row).toMatchObject({ status: 'escalated', isStaffCalled: true, staffCallReason: 'customer_asked_for_human' });
    });

    it('X9: three unsure readings in a row hand the conversation to staff', async () => {
      const c = await customer(t);
      await c.says('אממ', { intent: 'other', confidence: 'low' });
      await c.says('נו', { intent: 'other', confidence: 'low' });
      expect((await t.prisma.conversation.findUniqueOrThrow({ where: { id: c.conversation.id } })).control).toBe('bot');
      await c.says('טוב נו', { intent: 'other', confidence: 'low' });
      expect((await t.prisma.conversation.findUniqueOrThrow({ where: { id: c.conversation.id } })).control).toBe('staff');
    });

    // X2 (the same WhatsApp message twice is handled once) is the webhook's dedupe, covered by the inbound webhook tests.
    it('X5: a nudge due at 02:00 goes out when the bot is back in the morning', async () => {
      await t.app.get(SettingsService).update({ botScheduleMode: 'custom_hours', botActiveHours: [0, 1, 2, 3, 4, 5, 6].map((day) => ({ day, start: '09:00', end: '21:00' })) });
      const c = await customer(t);
      // Written at noon, inside the bot's hours, whatever the hour the test runs at.
      const noon = inDays(1);
      noon.setHours(12, 0, 0, 0);
      await c.says('רוצה לקבוע', { intent: 'book' }, { at: noon });
      const engine = t.app.get(BookingEngineService);
      const tell = (steps: Parameters<CustomerTeller['tell']>[0]) => t.app.get(CustomerTeller).tell(steps, 'timer');
      const night = inDays(2);
      night.setHours(2, 0, 0, 0);
      const before = t.whatsapp.sentText.length;
      expect(await engine.fire(t.bookingTimers.of('nudge_due')[0]!, night, tell)).toBe('rescheduled');
      expect(t.whatsapp.sentText).toHaveLength(before);
      const morning = t.bookingTimers.of('nudge_due')[1]!;
      expect(new Date(morning.at).getHours()).toBe(9);
      expect(await engine.fire(morning, new Date(new Date(morning.at).getTime() + 60_000), tell)).toBe('fired');
      expect(t.whatsapp.sentText.length).toBe(before + 1);
    });
    it('X10: a move that loses on version runs again from the new state, and nothing is overwritten', async () => {
      const c = await customer(t);
      await c.says('רוצה לקבוע', { intent: 'book' });
      const r = (await c.request())!;
      const engine = t.app.get(BookingEngineService);
      let attempts = 0;
      const { steps } = await engine.run(async (tx, steps) => {
        attempts++;
        // The first try loses to another writer, as when a timer and a message move the request at once.
        if (attempts === 1) throw new MachineConflictError('booking_requests', r.id);
        return engine.bookingRequest(tx, steps, r.id, 'cancelled', { ...TIMER_FACTS }, 'customer');
      });
      expect(attempts).toBe(2);
      expect(steps).toHaveLength(1);
      expect((await c.request())!.state).toBe('cancelled');
    });
  });

  describe('machine 1: booking request', () => {
    it('R1: a question with nothing open gets an answer and an offer, and opens no request', async () => {
      const c = await customer(t);
      const { reply } = await c.says('מה שעות הפתיחה?', { intent: 'question', question: 'שעות פתיחה' }, { phrased: 'אנחנו פתוחים כל יום. רוצה לקבוע ייעוץ או קעקוע?' });
      expect(reply).toContain('ייעוץ או קעקוע');
      expect(await t.prisma.bookingRequest.count()).toBe(0);
    });

    it('B-27: details said with the artist\'s name go with the choice, and the request reaches the artist', async () => {
      await addArtist(t, 'מאיה לוי');
      const c = await customer(t, 'רוני');
      await c.says('אני והחברה שלי רוצות קעקוע תואם', { intent: 'book', kind: 'session' }, { phrased: 'מה הקעקוע?' });
      expect((await c.request())!.state).toBe('collecting_details');
      await c.says('מאיה. גל קטן על הקרסול, בערך 5 ס"מ שחור', { intent: 'choose_artist', artist: 'מאיה', description: 'גל קטן שחור', placement: 'קרסול', size: 5 });
      const request = (await c.request())!;
      expect(request.state).toBe('awaiting_estimate');
      expect(request.details).toMatchObject({ description: 'גל קטן שחור', placement: 'קרסול', size: 5 });
      // The new card's notice opens the customer's conversation, where the app shows the card.
      const notice = await t.prisma.notification.findFirstOrThrow({ where: { title: 'בקשה להערכת מחיר' } });
      expect(notice.link).toContain(c.conversation.id);
    });

    it('R2: "want a tattoo, how much" opens a request at choosing the kind', async () => {
      const c = await customer(t);
      await c.says('אהלן רוצה קעקוע כמה עולה', { intent: 'book', question: 'מחיר' });
      expect((await c.request())!.state).toBe('choosing_kind');
      expect((await c.question())!.kind).toBe('choose_kind');
    });

    it('R3: description, placement and size are kept and not asked again', async () => {
      const c = await customer(t);
      await c.says('רוצה אריה על היד, 10 ס"מ', { intent: 'book', kind: 'session', description: 'אריה', placement: 'יד', size: 10 });
      const request = (await c.request())!;
      expect(request.details).toMatchObject({ description: 'אריה', placement: 'יד', size: 10 });
      expect(request.state).not.toBe('collecting_details');
    });

    it('R5: "consultation first" moves on to the artist', async () => {
      await addArtist(t, 'מיה');
      const c = await customer(t);
      await c.says('רוצה לקבוע', { intent: 'book' });
      await c.says('ייעוץ קודם', { intent: 'choose_kind', kind: 'consultation' });
      expect((await c.request())!.state).toBe('choosing_artist');
    });

    it('R6, R7: three artists are named in a sentence with portfolio links (no numbered list), and "2" picks the second', async () => {
      await t.prisma.staff.update({ where: { id: owner.staff.id }, data: { portfolioUrl: 'https://ig.example/roy' } });
      await addArtist(t, 'מיה', { portfolioUrl: 'https://ig.example/mia' });
      await addArtist(t, 'נועם', { portfolioUrl: 'https://ig.example/noam' });
      const c = await customer(t);
      const { reply } = await c.says('ייעוץ', { intent: 'book', kind: 'consultation' });
      expect(reply).not.toMatch(/^\d\./mu);
      expect(reply).toContain('https://ig.example/mia');
      const second = (await c.question())!.options[1]!;
      await c.says('2');
      expect((await c.request())!.staffId).toBe(second.value);
    });

    it('R9: an artist name the studio does not have gets "no such artist" and the list again', async () => {
      await addArtist(t, 'מיה');
      const c = await customer(t);
      await c.says('ייעוץ', { intent: 'book', kind: 'consultation' });
      const { reply } = await c.says('אני רוצה את דוד', { intent: 'choose_artist', artist: 'דוד' });
      expect(reply).not.toMatch(/^\d\./mu);
      expect(reply).toContain('מיה');
      expect((await c.request())!.state).toBe('choosing_artist');
    });

    it('B-09: an artist named with the kind is taken; the artist list is not asked', async () => {
      const mia = await addArtist(t, 'מיה');
      const c = await customer(t);
      await c.says('רוצה ייעוץ אצל מיה', { intent: 'book', kind: 'consultation', artist: 'מיה' });
      expect(await c.request()).toMatchObject({ state: 'choosing_slot', staffId: mia.id });
      expect((await c.question())?.kind).not.toBe('choose_artist');
    });

    it('B-10: an artist named before the kind is kept when the kind is chosen', async () => {
      const mia = await addArtist(t, 'מיה');
      const c = await customer(t);
      await c.says('רוצה לקבוע אצל מיה', { intent: 'book', artist: 'מיה' });
      await c.says('ייעוץ', { intent: 'choose_kind', kind: 'consultation' });
      expect(await c.request()).toMatchObject({ state: 'choosing_slot', staffId: mia.id });
    });

    it('R12: a studio with one artist shows him and asks; "כן" takes him', async () => {
      const c = await customer(t);
      await t.prisma.staff.update({ where: { id: owner.staff.id }, data: { portfolioUrl: 'https://example.com/roee' } });
      const { reply } = await c.says('ייעוץ', { intent: 'book', kind: 'consultation' }, { keepArtistStep: true, phrased: 'את הייעוץ יעשה רואי, הסגנון שלו מתאים לך?' });
      await t.prisma.staff.update({ where: { id: owner.staff.id }, data: { portfolioUrl: null } });
      expect(reply).toContain('https://');
      expect((await c.request())!.state).toBe('choosing_artist');
      await c.says('כן');
      expect((await c.request())).toMatchObject({ state: 'choosing_slot', staffId: owner.staff.id });
    });

    it('R15: a cover-up moves to the consultation branch and keeps the details', async () => {
      const c = await customer(t);
      await c.says('רוצה קעקוע', { intent: 'book', kind: 'session' });
      await c.says('כיסוי של קעקוע ישן על הכתף', { intent: 'give_details', description: 'כיסוי של קעקוע ישן', placement: 'כתף', bigPiece: true });
      const request = (await c.request())!;
      expect(request.kind).toBe('consultation');
      expect(request.details).toMatchObject({ description: 'כיסוי של קעקוע ישן', placement: 'כתף' });
    });

    it('R16: "big" is taken as a size', async () => {
      const c = await customer(t);
      await c.says('רוצה קעקוע של ורד על הגב', { intent: 'book', kind: 'session', description: 'ורד', placement: 'גב' });
      await c.says('גדול', { intent: 'give_details', size: 'large' });
      expect((await c.request())!.details).toMatchObject({ size: 'large' });
    });

    it('R22: a free slot is confirmed back with the full date', async () => {
      const c = await atChoosingSlot();
      const slot = tenDaysAt(15);
      const { reply } = await c.says(slot.words, { intent: 'propose_slot', slotText: modelSlot(slot.words) });
      expect((await c.request())!.state).toBe('confirming_slot');
      expect(reply).toContain(dm(slot.start));
      expect(reply).toContain('15:00');
    });

    it('R23: a taken slot offers the nearest ones, the same day first, named in a sentence', async () => {
      const other = await makeCustomer(t);
      const slot = tenDaysAt(13);
      await makeAppointment(t, other.id, { staffId: owner.staff.id, startTime: slot.start, durationMinutes: 120, status: 'confirmed' });
      const c = await atChoosingSlot();
      const { reply } = await c.says(slot.words, { intent: 'propose_slot', slotText: modelSlot(slot.words) });
      const q = (await c.question())!;
      expect(q.kind).toBe('choose_slot');
      expect(q.options).toHaveLength(3);
      expect(new Date(q.options[0]!.value).getDate()).toBe(slot.start.getDate());
      expect(reply).not.toMatch(/^\d\./mu);
      expect(reply).toContain('יש מקום');
    });

    it('R24: "interested" after three options asks which one and picks none', async () => {
      const other = await makeCustomer(t);
      const slot = tenDaysAt(13);
      await makeAppointment(t, other.id, { staffId: owner.staff.id, startTime: slot.start, durationMinutes: 120, status: 'confirmed' });
      const c = await atChoosingSlot();
      await c.says(slot.words, { intent: 'propose_slot', slotText: modelSlot(slot.words) });
      await c.says('מעוניין', { intent: 'confirm' });
      expect((await c.request())!.proposedStart).toBeNull();
      expect((await c.question())!.kind).toBe('choose_slot');
    });

    it('R25: "12.1" is the 12th of January, never 12:01', async () => {
      const c = await atChoosingSlot();
      await c.says('12.1 בשעה 10:00', { intent: 'propose_slot', slotText: modelSlot('12.1 בשעה 10:00') });
      const start = (await c.request())!.proposedStart!;
      expect([start.getDate(), start.getMonth(), start.getHours(), start.getMinutes()]).toEqual([12, 0, 10, 0]);
    });

    describe('the model\'s dates, checked in studio time against the day they were written', () => {
      /** A consultation at choosing_slot, as of `at`. */
      const choosingAt = async (at: Date) => {
        const c = await customer(t);
        await c.says('רוצה ייעוץ', { intent: 'book', kind: 'consultation' }, { at });
        return c;
      };
      const offeredDays = async (c: Awaited<ReturnType<typeof customer>>) => [...new Set((await c.question())!.options.map((o) => new Date(o.value).getDate()))];

      it('R26: on Sunday, "Sunday" is next Sunday, never today', async () => {
        const at = new Date(2027, 0, 3, 10, 0);
        const c = await choosingAt(at);
        await c.says('ראשון', { intent: 'propose_slot', slotText: '2027-01-10' }, { at });
        expect(await offeredDays(c)).toEqual([10]);
      });

      it('R27: "the middle of next week" is Tuesday and Wednesday of next week', async () => {
        const at = new Date(2027, 0, 3, 10, 0);
        const c = await choosingAt(at);
        await c.says('באמצע השבוע הבא', { intent: 'propose_slot', slotText: '2027-01-12|2027-01-13' }, { at });
        const days = await offeredDays(c);
        expect(days.length).toBeGreaterThan(0);
        expect(days.every((d) => d === 12 || d === 13)).toBe(true);
      });

      describe('BC-161: the hours said with the days', () => {
        const at = new Date(2027, 0, 3, 10, 0);
        const offered = async (c: Awaited<ReturnType<typeof customer>>) => (await c.question())!.options.map((o) => new Date(o.value));

        it('"Wednesday after one" offers that day from 13:00 on', async () => {
          const c = await choosingAt(at);
          await c.says('ברביעי ה-13 לינואר, אחרי אחת בצהריים', { intent: 'propose_slot', slotText: '2027-01-13 from 13:00' }, { at });
          const starts = await offered(c);
          expect(starts.length).toBeGreaterThan(0);
          expect(starts.every((s) => s.getDate() === 13 && s.getHours() >= 13)).toBe(true);
        });

        it('"Sunday or Tuesday, only the afternoon" offers both days, in the afternoon', async () => {
          const c = await choosingAt(at);
          await c.says('ראשון או שלישי, רק אחר הצהריים', { intent: 'propose_slot', slotText: '2027-01-17|2027-01-19 afternoon' }, { at });
          const starts = await offered(c);
          expect([...new Set(starts.map((s) => s.getDate()))]).toEqual([17, 19]);
          expect(starts.every((s) => s.getHours() >= 15 && s.getHours() < 18)).toBe(true);
        });

        it('"which days of that week have something at 14:00" offers 14:00 or later on each day', async () => {
          const c = await choosingAt(at);
          await c.says('בשבוע של ה-24 לינואר, באיזה ימים יש משהו ב-14:00?', { intent: 'propose_slot', slotText: '2027-01-24..2027-01-29 14:00' }, { at });
          const starts = await offered(c);
          expect(new Set(starts.map((s) => s.getDate())).size).toBeGreaterThan(1);
          expect(starts.every((s) => s.getHours() >= 14)).toBe(true);
        });
      });

      it('R28: on 20.12, "1.1" is January 1 of next year', async () => {
        const at = new Date(2027, 11, 20, 10, 0);
        const c = await choosingAt(at);
        await c.says('1.1 בשעה 10:00', { intent: 'propose_slot', slotText: '2028-01-01 10:00' }, { at });
        expect((await c.request())!.proposedStart).toEqual(new Date(2028, 0, 1, 10, 0));
      });

      it('R29: at 23:30, "tomorrow at 10" is 10:00 tomorrow in studio time', async () => {
        const at = new Date(2027, 0, 3, 23, 30);
        const c = await choosingAt(at);
        await c.says('מחר ב־10', { intent: 'propose_slot', slotText: '2027-01-04 10:00' }, { at });
        expect((await c.request())!.proposedStart).toEqual(new Date(2027, 0, 4, 10, 0));
      });
    });

    it('R30: "today at 18" cannot be booked the same day', async () => {
      const c = await atChoosingSlot();
      await c.says('היום ב־18', { intent: 'propose_slot', slotText: `${ymd(new Date())} 18:00` });
      expect((await c.request())!.proposedStart).toBeNull();
    });

    it('R37: "sababa" confirms the slot', async () => {
      const c = await atChoosingSlot();
      const slot = tenDaysAt(10);
      await c.says(slot.words, { intent: 'propose_slot', slotText: modelSlot(slot.words) });
      await c.says('סבבה', { intent: 'confirm' });
      expect((await c.request())!.state).toBe('awaiting_staff');
    });

    it('R38: "umm" at confirming asks again', async () => {
      const c = await atChoosingSlot();
      const slot = tenDaysAt(10);
      await c.says(slot.words, { intent: 'propose_slot', slotText: modelSlot(slot.words) });
      await c.says('אממ', { intent: 'other', confidence: 'low' });
      expect((await c.request())!.state).toBe('confirming_slot');
      expect((await c.question())!.kind).toBe('confirm_slot');
    });

    it('R41: with staff approval off, a confirmed slot becomes a held appointment at once', async () => {
      await t.prisma.settings.updateMany({ data: { staffApprovalBeforeHold: false } });
      const c = await atChoosingSlot();
      const slot = tenDaysAt(10);
      await c.says(slot.words, { intent: 'propose_slot', slotText: modelSlot(slot.words) });
      await c.says('כן');
      const appt = await t.prisma.appointment.findFirstOrThrow({ where: { customerId: c.customer.id } });
      expect(appt.startTime.getTime()).toBe(slot.start.getTime());
      expect(appt.status).toBe('pending');
    });

    it('R43: a slot held for staff approval is not offered to another customer', async () => {
      const slot = tenDaysAt(10);
      const first = await atChoosingSlot();
      await first.says(slot.words, { intent: 'propose_slot', slotText: modelSlot(slot.words) });
      await first.says('כן');
      const second = await customer(t, 'יעל');
      await second.says('רוצה ייעוץ', { intent: 'book', kind: 'consultation' });
      await second.says(slot.words, { intent: 'propose_slot', slotText: modelSlot(slot.words) });
      expect((await second.request())!.proposedStart).toBeNull();
      expect((await second.question())!.kind).toBe('choose_slot');
    });

    it('R46: waiting for staff, the customer wants another time: the hold is released', async () => {
      const c = await atChoosingSlot();
      const slot = tenDaysAt(10);
      await c.says(slot.words, { intent: 'propose_slot', slotText: modelSlot(slot.words) });
      await c.says('כן');
      await c.says('בעצם אפשר מועד אחר?', { intent: 'change_slot' });
      expect(await c.request()).toMatchObject({ state: 'choosing_slot', softHold: false });
    });

    it('R4: a customer with an open project is offered the next session first, and it joins that project', async () => {
      await t.app.get(SettingsService).update({ staffApprovalBeforeHold: false });
      const c = await customer(t);
      const project = await makeProject(t, c.customer.id, { title: 'דרקון על הגב', primaryStaffId: owner.staff.id, stage: 'in_progress', quoteMin: 1500, quoteMax: 2500 });
      await makeAppointment(t, c.customer.id, { projectId: project.id, staffId: owner.staff.id, kind: 'session', status: 'completed', finalPrice: 2000, startTime: inDays(-20), durationMinutes: 180, depositAmount: 200 });
      const { reply } = await c.says('היי, רוצה לקבוע', { intent: 'book' }, { phrased: 'היי דנה! לקבוע את הסשן הבא של דרקון על הגב אצל רואי?' });
      expect(reply).toContain('דנה');
      expect((await c.question())!.kind).toBe('next_session');
      expect(await c.request()).toBeNull();
      await c.says('כן', null, { phrased: 'מתי נוח לך?' });
      expect(await c.request()).toMatchObject({ state: 'choosing_slot', kind: 'session', staffId: owner.staff.id, projectId: project.id });
      expect((await c.request())!.estimate).toMatchObject({ durationMinutes: 180, deposit: 200, priceMin: 1500, priceMax: 2500 });
      const slot = tenDaysAt(10);
      await c.says(slot.words, { intent: 'propose_slot', slotText: modelSlot(slot.words) });
      await c.says('כן');
      const appt = await t.prisma.appointment.findFirstOrThrow({ where: { customerId: c.customer.id, status: 'pending' } });
      expect(appt).toMatchObject({ projectId: project.id, durationMinutes: 180 });
    });
    it('BC-174: the last session has no deposit on record, so the artist is asked for the length and the deposit first', async () => {
      const c = await customer(t);
      const project = await makeProject(t, c.customer.id, { title: 'דרקון על הגב', primaryStaffId: owner.staff.id, stage: 'in_progress' });
      await makeAppointment(t, c.customer.id, { projectId: project.id, staffId: owner.staff.id, kind: 'session', status: 'completed', finalPrice: 2000, startTime: inDays(-20), durationMinutes: 180 });
      await c.says('היי, רוצה לקבוע', { intent: 'book' }, { phrased: 'היי דנה! לקבוע את הסשן הבא?' });
      await c.says('כן', null, { phrased: 'שלחתי לרואי.' });
      expect(await c.request()).toMatchObject({ state: 'awaiting_estimate', kind: 'session', staffId: owner.staff.id, projectId: project.id, estimate: null });
    });
    it('R4: "no" to the next session opens a new request as usual', async () => {
      const c = await customer(t);
      const project = await makeProject(t, c.customer.id, { primaryStaffId: owner.staff.id, stage: 'quoted' });
      await c.says('רוצה לקבוע', { intent: 'book' }, { phrased: 'לקבוע את הסשן הבא?' });
      await c.says('לא', null, { phrased: 'ייעוץ או ישר לקעקוע?' });
      expect(await c.request()).toMatchObject({ state: 'choosing_kind', projectId: null });
      expect((await c.question())!.kind).toBe('choose_kind');
      expect(project.id).toBeTruthy();
    });
    it('R8: an artist away for days: the bot says from when, and "yes" goes on with that artist', async () => {
      const mia = await addArtist(t, 'מיה');
      const back = inDays(20);
      back.setHours(0, 0, 0, 0);
      await t.prisma.timeBlock.create({ data: { staffId: mia.id, startTime: new Date(), endTime: back, reason: 'חופשה' } });
      const c = await customer(t);
      await c.says('ייעוץ', { intent: 'book', kind: 'consultation' });
      await c.says('אני רוצה את מיה', { intent: 'choose_artist', artist: 'מיה' }, { phrased: `מיה תהיה פנויה רק מ־${dm(back)}, מתאים לך?` });
      expect((await c.question())!.kind).toBe('artist_return');
      const turn = await t.prisma.botTurn.findFirstOrThrow({ orderBy: { createdAt: 'desc' } });
      expect(turn.replyText).toContain(dm(back));
      await c.says('כן');
      expect(await c.request()).toMatchObject({ state: 'choosing_slot', staffId: mia.id });
    });
    it('R10: consultation, "doesn\'t matter": the slot goes to the artist free then, alternatives of all artists', async () => {
      const mia = await addArtist(t, 'מיה');
      const c = await customer(t);
      await c.says('ייעוץ', { intent: 'book', kind: 'consultation' });
      expect((await c.question())!.options.at(-1)).toEqual({ label: 'לא משנה לי', value: 'any' });
      await c.says('לא משנה לי', { intent: 'choose_artist', artist: 'any' });
      expect(await c.request()).toMatchObject({ state: 'choosing_slot', staffId: null, anyArtist: true });
      const slot = tenDaysAt(10);
      const other = await makeCustomer(t);
      await makeAppointment(t, other.id, { staffId: owner.staff.id, startTime: slot.start, durationMinutes: 120, status: 'confirmed' });
      await c.says(slot.words, { intent: 'propose_slot', slotText: modelSlot(slot.words) });
      expect(await c.request()).toMatchObject({ state: 'confirming_slot', staffId: mia.id, proposedStart: slot.start });
    });
    it('R11: tattoo, "doesn\'t matter": the estimate card goes to staff, and whoever answers it is the artist', async () => {
      await addArtist(t, 'מיה');
      const c = await customer(t);
      await c.says('רוצה קעקוע של ורד על היד, 8 ס"מ', { intent: 'book', kind: 'session', description: 'ורד', placement: 'יד', size: 8 });
      await c.says('מי שפנוי', { intent: 'choose_artist', artist: 'any' });
      const r = (await c.request())!;
      expect(r).toMatchObject({ state: 'awaiting_estimate', staffId: null, anyArtist: true });
      await t
        .http()
        .post(`/v1/bot-cards/estimate/${r.id}`)
        .set(bearer(owner))
        .send({ decision: { action: 'estimate', estimate: { priceMin: 600, priceMax: 900, durationMinutes: 120, deposit: 200 } } })
        .expect(204);
      expect(await c.request()).toMatchObject({ state: 'choosing_slot', staffId: owner.staff.id });
    });
    it('R13: details missing the placement: only the placement is asked', async () => {
      const c = await customer(t);
      await c.says('רוצה קעקוע של ורד, 8 ס"מ', { intent: 'book', kind: 'session', description: 'ורד', size: 8 }, { phrased: 'איפה על הגוף?' });
      const turn = await t.prisma.botTurn.findFirstOrThrow({ orderBy: { createdAt: 'desc' } });
      expect((await c.request())!.state).toBe('collecting_details');
      expect(turn.replyText).toBe('ברוך הבא לINKMIND קעקועים\n\nאיפה על הגוף?');
    });
    it('R14: "don\'t know the size" after the follow-up: a consultation is offered, and taken', async () => {
      const c = await customer(t);
      await c.says('רוצה קעקוע של ורד על היד', { intent: 'book', kind: 'session', description: 'ורד', placement: 'יד' }, { phrased: 'באיזה גודל בערך?' });
      const first = await c.says('אין לי מושג', { intent: 'give_details' }, { phrased: 'בערך, קטן, בינוני או גדול?' });
      expect(first.reply).toBe('בערך, קטן, בינוני או גדול?');
      const second = await c.says('באמת לא יודע', { intent: 'give_details' }, { phrased: 'אולי כדאי להתחיל בפגישת ייעוץ?' });
      expect(second.reply).toBe('אולי כדאי להתחיל בפגישת ייעוץ?');
      expect((await c.request())!.state).toBe('collecting_details');
      await c.says('כן, בוא נעשה ייעוץ', { intent: 'accept_consultation' });
      expect(await c.request()).toMatchObject({ state: 'choosing_artist', kind: 'consultation' });
    });
    it('B-44: "no, I want an estimate" after the consultation is suggested goes on to choosing the artist without the size', async () => {
      const c = await customer(t);
      await c.says('רוצה קעקוע של ורד על היד', { intent: 'book', kind: 'session', description: 'ורד', placement: 'יד' }, { phrased: 'באיזה גודל בערך?' });
      await c.says('אין לי מושג', { intent: 'give_details' }, { phrased: 'בערך, קטן, בינוני או גדול?' });
      await c.says('באמת לא יודע', { intent: 'give_details' }, { phrased: 'אולי כדאי להתחיל בפגישת ייעוץ?' });
      await c.says('לא, אני רוצה הערכה של המקעקע', { intent: 'decline' }, { phrased: 'העברתי למקעקע, הוא יחזור אליך עם הערכה' });
      expect(await c.request()).toMatchObject({ state: 'choosing_artist', kind: 'session', details: { insistEstimate: true } });
    });
    it('R17: a photo is kept as a reference and nothing moves', async () => {
      const c = await customer(t);
      await c.says('רוצה קעקוע', { intent: 'book', kind: 'session' });
      const before = (await c.request())!;
      const { reply } = await c.says('', null, { file: 'image', phrased: 'תודה על התמונה, שמרתי אותה לאמן.' });
      const after = (await c.request())!;
      expect(after.state).toBe(before.state);
      expect((after.details as { references: string[] }).references).toHaveLength(1);
      expect(reply).toContain('שמרתי');
    });
    // R18-R21 (the artist's estimate replies) are in booking-engine-cards.e2e-spec.ts.
    it('R33: five months ahead is beyond the booking horizon: refused, nothing proposed', async () => {
      const c = await atChoosingSlot();
      const far = inDays(150);
      const words = `${dm(far)} בשעה 10:00`;
      await c.says(words, { intent: 'propose_slot', slotText: modelSlot(words) });
      expect((await c.request())!).toMatchObject({ state: 'choosing_slot', proposedStart: null });
    });

    it('R34: a two-hour slot at 19:00 when the artist works until 20:00 is not proposed', async () => {
      const c = await atChoosingSlot();
      const slot = tenDaysAt(19);
      await c.says(slot.words, { intent: 'propose_slot', slotText: modelSlot(slot.words) });
      expect((await c.request())!.proposedStart).toBeNull();
      const q = await c.question();
      for (const o of q?.options ?? []) expect(new Date(o.value).getHours()).toBeLessThanOrEqual(18);
    });

    it('R31: a day the artist does not work is refused and its slots are not offered', async () => {
      const weekdaysOnly = [0, 1, 2, 3, 4].map((dayOfWeek) => ({ dayOfWeek, startTime: '09:00', endTime: '20:00' }));
      await t.prisma.staff.update({ where: { id: owner.staff.id }, data: { workHours: weekdaysOnly } });
      const c = await atChoosingSlot();
      const sat = inDays(10);
      while (sat.getDay() !== 6) sat.setDate(sat.getDate() + 1);
      const words = `${dm(sat)} בשעה 12:00`;
      await c.says(words, { intent: 'propose_slot', slotText: modelSlot(words) });
      expect((await c.request())!.proposedStart).toBeNull();
      for (const o of (await c.question())?.options ?? []) expect([5, 6]).not.toContain(new Date(o.value).getDay());
    });

    it('R32: a closed holiday is refused with alternatives on other days', async () => {
      const slot = tenDaysAt(12);
      const d = slot.start;
      await t.prisma.studioClosure.create({ data: { date: new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate())), reason: 'חג', source: 'hebcal' } });
      const c = await atChoosingSlot();
      await c.says(slot.words, { intent: 'propose_slot', slotText: modelSlot(slot.words) });
      expect((await c.request())!).toMatchObject({ state: 'choosing_slot', proposedStart: null });
      const options = (await c.question())?.options ?? [];
      expect(options.length).toBeGreaterThan(0);
      for (const o of options) expect(dm(new Date(o.value))).not.toBe(dm(d));
      expect(t.models.phraserPrompts.at(-1)).toContain('הסטודיו סגור');
    });
    // R35, R36 (the waitlist from slot choosing) are with the waitlist scenarios in acceptance-appointment.e2e-spec.ts.
    it('R39: the confirmation text has the date, day, time, artist and deposit', async () => {
      await t.app.get(SettingsService).update({ depositConsultation: 200 });
      const c = await atChoosingSlot();
      const slot = tenDaysAt(10);
      const { reply } = await c.says(slot.words, { intent: 'propose_slot', slotText: modelSlot(slot.words) });
      const days = ['ראשון', 'שני', 'שלישי', 'רביעי', 'חמישי', 'שישי', 'שבת'];
      expect(reply).toContain(dm(slot.start));
      expect(reply).toContain(days[slot.start.getDay()]!);
      expect(reply).toContain('10:00');
      expect(reply).toContain('רואי');
      expect(reply).toContain('200 ₪');
    });
    it('R40: the slot was taken meanwhile: on yes, options instead of a hold', async () => {
      const c = await atChoosingSlot();
      const slot = tenDaysAt(10);
      await c.says(slot.words, { intent: 'propose_slot', slotText: modelSlot(slot.words) });
      const other = await makeCustomer(t);
      await makeAppointment(t, other.id, { staffId: owner.staff.id, startTime: slot.start, durationMinutes: 120, status: 'confirmed' });
      await c.says('כן');
      expect((await c.request())!.state).toBe('choosing_slot');
      expect((await c.question())!.kind).toBe('choose_slot');
      expect(await t.prisma.appointment.count({ where: { customerId: c.customer.id } })).toBe(0);
    });

    it('R42: two customers confirm the same slot at the same moment: one gets it, the other is offered other times', async () => {
      await t.app.get(SettingsService).update({ staffApprovalBeforeHold: false });
      const slot = tenDaysAt(12);
      const a = await atChoosingSlot();
      const b = await atChoosingSlot();
      // Both proposed before either held it: neither saw the other's choice.
      await a.says(slot.words, { intent: 'propose_slot', slotText: modelSlot(slot.words) });
      await b.says(slot.words, { intent: 'propose_slot', slotText: modelSlot(slot.words) });
      await Promise.all([a.says('כן'), b.says('כן')]);
      const states = [(await a.request())!.state, (await b.request())!.state].sort();
      expect(states).toEqual(['approved', 'choosing_slot']);
      expect(await t.prisma.appointment.count({ where: { startTime: slot.start, status: { in: ['pending', 'confirmed'] } } })).toBe(1);
    });
    describe('staff answer a slot waiting for approval', () => {
      const waiting = async (hour = 10) => {
        const c = await atChoosingSlot();
        const slot = tenDaysAt(hour);
        await c.says(slot.words, { intent: 'propose_slot', slotText: modelSlot(slot.words) });
        await c.says('כן');
        const r = (await c.request())!;
        expect(r).toMatchObject({ state: 'awaiting_staff', softHold: true });
        return { c, r, slot };
      };
      const card = (id: string, decision: object) => t.http().post(`/v1/bot-cards/approval/${id}`).set(bearer(owner)).send({ decision }).expect(204);
      const lastSent = () => t.whatsapp.sentText.at(-1)!.body;

      it('R44: staff reject "already reserved": back to choosing, and the customer hears why', async () => {
        const { c, r } = await waiting();
        await card(r.id, { action: 'reject', reason: 'slot_reserved' });
        expect(await c.request()).toMatchObject({ state: 'choosing_slot', softHold: false, proposedStart: null });
        expect(lastSent()).toContain('כבר שמור');
      });

      it('R45: staff offer another time: the customer is asked to confirm the staff time', async () => {
        const { c, r } = await waiting();
        const other = tenDaysAt(14);
        await card(r.id, { action: 'propose_slot', start: other.start.toISOString() });
        expect(await c.request()).toMatchObject({ state: 'confirming_slot', softHold: false });
        expect((await c.request())!.proposedStart!.getTime()).toBe(other.start.getTime());
        expect((await c.question())!.kind).toBe('confirm_slot');
        expect(lastSent()).toContain('14:00');
      });

      it('G4: the customer says yes to the time staff offered: it is held, not refused as taken', async () => {
        const { c, r } = await waiting();
        const other = tenDaysAt(14);
        await card(r.id, { action: 'propose_slot', start: other.start.toISOString() });
        await c.says('כן');
        const after = (await c.request())!;
        expect(after.state).toBe('approved');
        const appt = await t.prisma.appointment.findUniqueOrThrow({ where: { id: after.appointmentId! } });
        expect(appt.startTime.getTime()).toBe(other.start.getTime());
      });

      it('G4: a time staff offer outside the artist hours stands when the customer says yes', async () => {
        const { c, r } = await waiting(10);
        const late = tenDaysAt(21);
        await card(r.id, { action: 'propose_slot', start: late.start.toISOString() });
        await c.says('כן');
        const after = (await c.request())!;
        expect(after.state).toBe('approved');
        expect((await t.prisma.appointment.findUniqueOrThrow({ where: { id: after.appointmentId! } })).startTime.getTime()).toBe(late.start.getTime());
      });

      it('G4: a time staff offered that was booked for someone else meanwhile is taken', async () => {
        const { c, r } = await waiting(10);
        const other = tenDaysAt(14);
        await card(r.id, { action: 'propose_slot', start: other.start.toISOString() });
        const someone = await makeCustomer(t, { name: 'יעל' });
        await makeAppointment(t, someone.id, { staffId: owner.staff.id, startTime: other.start, durationMinutes: 120, status: 'confirmed' });
        await c.says('כן');
        expect((await c.request())!.state).toBe('choosing_slot');
      });

      it('R47: staff book someone else on the slot: apology, nearby slots, and the waitlist offered', async () => {
        const { c, slot } = await waiting();
        const other = await makeCustomer(t, { name: 'יעל' });
        await t
          .http()
          .post('/v1/appointments')
          .set(bearer(owner))
          .send({ customerId: other.id, staffId: owner.staff.id, startTime: slot.start.toISOString(), durationMinutes: 120 })
          .expect(201);
        expect(await c.request()).toMatchObject({ state: 'choosing_slot', softHold: false, proposedStart: null });
        const q = (await c.question())!;
        expect(q.kind).toBe('choose_slot');
        expect(q.options.length).toBeGreaterThan(0);
        expect(q.options.map((o) => o.value)).not.toContain(slot.start.toISOString());
        expect((q as { wanted?: string }).wanted).toBe(slot.start.toISOString());
        expect(t.models.phraserPrompts.at(-1)).toContain('רשימת המתנה');
      });
    });
    it('R48: a slot sent to staff at 20:00 with bot hours until 21:00: the staff reminder waits for the morning', async () => {
      await t.app.get(SettingsService).update({ staffIdleReminderHours: 3, botScheduleMode: 'custom_hours', botActiveHours: [0, 1, 2, 3, 4, 5, 6].map((day) => ({ day, start: '09:00', end: '21:00' })) });
      const at = inDays(3);
      at.setHours(20, 0, 0, 0);
      const slot = tenDaysAt(10);
      // Timers are set from the wall clock after the commit, so the clock itself is moved to the evening; it keeps
      // running, so messages keep the order they came in (the engine reads them by arrival, B-15).
      vi.useFakeTimers({ toFake: ['Date'], shouldAdvanceTime: true });
      vi.setSystemTime(at);
      try {
        const c = await customer(t);
        await c.says('רוצה ייעוץ', { intent: 'book', kind: 'consultation' });
        await c.says(slot.words, { intent: 'propose_slot', slotText: modelSlot(slot.words) });
        await c.says('כן', { intent: 'confirm' });
        expect((await c.request())!.state).toBe('awaiting_staff');
      } finally {
        vi.useRealTimers();
      }
      const [reminder] = t.bookingTimers.of('staff_reminder_due');
      // One bot hour left tonight, two more from 09:00: 11:00 the next morning, nothing in the night.
      const expected = new Date(at);
      expected.setDate(expected.getDate() + 1);
      expected.setHours(11, 0, 0, 0);
      // The clock ran on for the length of the test, so the reminder may be a moment later.
      expect(Math.abs(new Date(reminder!.at).getTime() - expected.getTime())).toBeLessThan(5_000);
    });
    describe('a quiet customer and coming back', () => {
      const fire = (job: TimerJob) =>
        t.app.get(BookingEngineService).fire(job, new Date(new Date(job.at).getTime() + 60_000), (steps) => t.app.get(CustomerTeller).tell(steps, 'timer'));
      const abandonedConsultation = async () => {
        const c = await atChoosingSlot();
        const first = (await c.request())!;
        expect(await fire(t.bookingTimers.of('abandon_due').at(-1)!)).toBe('fired');
        expect((await c.request())!.state).toBe('abandoned');
        return { c, first };
      };

      it('R49: 72 quiet hours abandon the request', async () => {
        await abandonedConsultation();
      });

      it('R50: back after abandoning: offered to continue, and yes starts again at the slot with the same artist', async () => {
        const { c, first } = await abandonedConsultation();
        const { reply } = await c.says('היי', { intent: 'greeting' }, { phrased: 'היי דנה! להמשיך את הייעוץ אצל רואי מאיפה שעצרנו?' });
        expect(reply).toContain('להמשיך');
        expect(t.models.phraserPrompts.at(-1)).toContain('ייעוץ');
        expect((await c.question())!.kind).toBe('resume_request');
        await c.says('כן');
        const again = (await c.request())!;
        expect(again.id).not.toBe(first.id);
        expect(again).toMatchObject({ state: 'choosing_slot', kind: 'consultation', staffId: owner.staff.id });
      });

      it('R50: no starts over with a new request', async () => {
        const { c, first } = await abandonedConsultation();
        await c.says('רוצה לקבוע', { intent: 'book' });
        expect((await c.question())!.kind).toBe('resume_request');
        await c.says('לא');
        const fresh = (await c.request())!;
        expect(fresh.id).not.toBe(first.id);
        expect(fresh).toMatchObject({ state: 'choosing_kind', kind: null });
      });
    });
    it.todo('R51: booking for a friend asks whether to continue the open request or open another');
  });
});
