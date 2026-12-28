import { TEMPLATE_CATALOG } from '../../whatsapp/templates/catalog.rules.js';
import { moveMessage, type MoveMessageInput, moveNews } from './move-message.rules.js';

// Local time, as the process runs in the studio timezone.
const now = new Date(2026, 11, 20, 10, 0);
const start = new Date(2026, 11, 24, 10, 0);
const later = new Date(2026, 11, 27, 16, 30);

describe('moveNews', () => {
  const row = { status: 'confirmed' as const, startTime: start, staffId: 'dor', lifecycleSent: [] };
  const news = (before: object, after: object) => moveNews({ ...row, ...before }, { ...row, ...after }, now);

  it('another time, another artist, and both at once are told; another artist is the one that asks', () => {
    expect(news({}, { startTime: later })).toBe('time');
    expect(news({}, { staffId: 'maya' })).toBe('artist');
    expect(news({}, { staffId: 'maya', startTime: later })).toBe('artist');
    expect(news({ status: 'pending' }, { status: 'pending', startTime: later })).toBe('time');
  });

  it('nothing changed for the customer: the same time and artist, and a first artist where there was none', () => {
    expect(news({}, {})).toBeNull();
    expect(news({ staffId: null }, { staffId: 'maya' })).toBeNull();
    expect(news({ staffId: null }, { staffId: 'maya', startTime: later })).toBe('time');
  });

  it('an appointment that is over or no longer stands is not told as moved', () => {
    const past = new Date(2026, 11, 19, 10, 0);
    expect(news({}, { startTime: past })).toBeNull();
    for (const status of ['cancelled', 'completed', 'no_show']) {
      expect(news({}, { status, startTime: later })).toBeNull();
      expect(news({ status }, { startTime: later })).toBeNull();
    }
  });

  it('a waiting appointment confirmed with the edit is told as booked, unless it was told before', () => {
    expect(news({ status: 'pending' }, { startTime: later })).toBeNull();
    expect(news({ status: 'pending', lifecycleSent: [{ trigger: 'booking_confirmed', sent_at: '2026-12-18T08:00:00.000Z' }] }, { startTime: later })).toBe('time');
  });
});

describe('moveMessage', () => {
  const input: MoveMessageInput = { news: 'time', language: 'he', name: 'דנה', artistName: 'מאיה', previousArtist: 'דור', start, timeChanged: true, now };

  it('a moved appointment: the new day, hour and artist, and a way to say it does not suit', () => {
    const m = moveMessage(input);
    expect(m.text).toBe('היי דנה ✨\nהתור שלך הוזז. המועד החדש: יום חמישי 24.12 בשעה 10:00 אצל מאיה.\nאם המועד הזה לא מתאים לך, אפשר לענות כאן ואמצא לך מועד אחר 🖤');
    expect(m.template).toEqual({ name: 'appointment_moved', params: ['דנה', 'חמישי 24.12', '10:00', 'מאיה'], language: 'he' });
  });

  it('another artist: who, instead of whom, and whether it is OK; a new hour is marked as new', () => {
    const m = moveMessage({ ...input, news: 'artist', timeChanged: false });
    expect(m.text).toBe('היי דנה ✨\nיש שינוי בתור שלך: הוא יהיה אצל מאיה במקום אצל דור, ביום חמישי 24.12 בשעה 10:00.\nזה בסדר מבחינתך? אפשר לענות כאן 🖤');
    expect(m.template).toEqual({ name: 'appointment_artist_changed', params: ['דנה', 'מאיה', 'דור', 'חמישי 24.12', '10:00'], language: 'he' });
    expect(moveMessage({ ...input, news: 'artist' }).template.params[4]).toBe('10:00 (מועד חדש)');
  });

  it('in English, with the year when it is another one', () => {
    const m = moveMessage({ ...input, language: 'en', name: 'Dana', artistName: 'Maya', start: new Date(2027, 0, 5, 9, 0) });
    expect(m.text).toContain('Your appointment was moved. The new time is Tuesday 5.1.2027 at 09:00 with Maya.');
    expect(m.template.language).toBe('en');
  });

  it('no parameter is ever empty, which Meta refuses, and each template has as many as the catalog says', () => {
    for (const news of ['time', 'artist'] as const)
      for (const language of ['he', 'en'] as const) {
        const { text, template } = moveMessage({ ...input, news, language, name: ' ', artistName: null, previousArtist: null });
        expect(template.params.every((p) => p.trim())).toBe(true);
        expect(template.params).toHaveLength(TEMPLATE_CATALOG[template.name]!.variables.length);
        expect(text).toMatch(/^(?:היי|Hi) ✨\n/u);
      }
  });
});
