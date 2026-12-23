import {
  artistCalendarMatters,
  artistChangeNotice,
  artistConflictText,
} from './artist-change.rules.js';

const now = new Date('2026-12-23T10:00:00Z');
const ahead = new Date('2026-12-30T10:00:00Z');
const behind = new Date('2026-12-20T10:00:00Z');

describe('artistCalendarMatters', () => {
  it('asks about the calendar only for an open appointment that is still ahead', () => {
    const open = { startTime: ahead, isException: false };
    expect(artistCalendarMatters({ ...open, status: 'pending' }, now)).toBe(true);
    expect(artistCalendarMatters({ ...open, status: 'confirmed' }, now)).toBe(true);
    for (const status of ['completed', 'cancelled', 'no_show'] as const)
      expect(artistCalendarMatters({ ...open, status }, now)).toBe(false);
    expect(artistCalendarMatters({ ...open, status: 'confirmed', startTime: behind }, now)).toBe(false);
  });

  it('takes an appointment staff marked as an exception as it is', () => {
    expect(artistCalendarMatters({ status: 'confirmed', startTime: ahead, isException: true }, now)).toBe(false);
  });
});

describe('artistConflictText', () => {
  it('names the artist in every reason that is about them', () => {
    expect(artistConflictText('slot_taken', 'מאיה')).toBe('למאיה יש כבר תור, חסימה או אירוע ביומן בשעה הזאת.');
    expect(artistConflictText('outside_working_hours', 'מאיה')).toBe('השעה מחוץ לשעות העבודה של מאיה.');
    expect(artistConflictText('no_working_hours_configured', 'מאיה')).toBe('למאיה לא הוגדרו שעות עבודה.');
    expect(artistConflictText('studio_closed', 'מאיה')).toBe('הסטודיו סגור ביום הזה.');
  });
});

describe('artistChangeNotice', () => {
  const base = { customerName: 'דנה', date: '30/12/2026', time: '14:00' };

  it('says who had the appointment and who has it now', () => {
    expect(artistChangeNotice({ ...base, from: 'רועי', to: 'מאיה' })).toEqual({
      title: 'תור עבר למקעקע אחר',
      message: 'התור של דנה ב-30/12/2026 בשעה 14:00 עבר מרועי למאיה.',
    });
  });

  it('reads right for an appointment that had no artist, and for one left without', () => {
    expect(artistChangeNotice({ ...base, from: null, to: 'מאיה' }).message).toBe('התור של דנה ב-30/12/2026 בשעה 14:00 שויך למאיה.');
    expect(artistChangeNotice({ ...base, from: 'רועי', to: null })).toEqual({
      title: 'תור נשאר בלי מקעקע',
      message: 'התור של דנה ב-30/12/2026 בשעה 14:00 כבר לא משויך לרועי.',
    });
  });
});
