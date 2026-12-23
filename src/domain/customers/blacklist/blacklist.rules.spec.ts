import { blacklistWarning, botNote, cleanNote, noteMissing, returnedAfterSilence } from './blacklist.rules.js';

describe('blacklist rules', () => {
  it('reads empty text as no note', () => {
    expect(cleanNote('  ')).toBeNull();
    expect(cleanNote(undefined)).toBeNull();
    expect(cleanNote('  לא הגיע פעמיים ')).toBe('לא הגיע פעמיים');
  });

  it('asks for a note only when the reason is "another reason"', () => {
    expect(noteMissing('other', null)).toBe(true);
    expect(noteMissing('other', 'ביטל ברגע האחרון שלוש פעמים')).toBe(false);
    expect(noteMissing('no_show', null)).toBe(false);
  });

  it('says the mark in one line, with the note when there is one', () => {
    expect(blacklistWarning({ reason: 'no_show', note: null })).toBe('לקוח מושחר (הברזה מתור)');
    expect(blacklistWarning({ reason: 'abusive', note: 'קילל את דנה בטלפון' })).toBe('לקוח מושחר (קללות או פגיעה: קילל את דנה בטלפון)');
    expect(blacklistWarning({ reason: 'other', note: 'לא שילם על סשן' })).toBe('לקוח מושחר (לא שילם על סשן)');
  });

  it("quotes the customer's words in the bot's note, cut to a readable length", () => {
    expect(botNote('  לך\nתזדיין  ')).toBe('הבוט סימן אחרי ההודעה: "לך תזדיין"');
    expect(botNote('')).toBe('הבוט סימן אחרי הודעה פוגענית.');
    const long = botNote('א'.repeat(400));
    expect(long.length).toBeLessThan(240);
    expect(long.endsWith('…"')).toBe(true);
  });

  it('counts a customer as back after a day of silence, or on their first message', () => {
    const at = new Date('2026-12-23T12:00:00Z');
    expect(returnedAfterSilence(null, at)).toBe(true);
    expect(returnedAfterSilence(new Date('2026-12-22T12:00:00Z'), at)).toBe(true);
    expect(returnedAfterSilence(new Date('2026-12-22T12:00:01Z'), at)).toBe(false);
    expect(returnedAfterSilence(new Date('2026-12-23T11:59:00Z'), at)).toBe(false);
  });
});
