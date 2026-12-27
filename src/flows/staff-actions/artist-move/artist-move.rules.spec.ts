import { appointmentMovedText, conflictsText, projectMovedNotice, projectMovedText, slotText } from './artist-move.rules.js';

// Local time, as the process runs in the studio timezone.
const now = new Date(2026, 11, 23, 10, 0);
const start = new Date(2026, 11, 29, 14, 30);

describe('slotText', () => {
  it('says the day, the date and the hour in each language', () => {
    expect(slotText(start, 'he', now)).toBe('יום שלישי, 29.12 בשעה 14:30');
    expect(slotText(start, 'en', now)).toBe('Tuesday, 29.12 at 14:30');
  });

  it('adds the year only when it is not this one', () => {
    expect(slotText(new Date(2027, 0, 5, 9, 0), 'he', now)).toBe('יום שלישי, 5.1.2027 בשעה 09:00');
  });
});

describe('appointmentMovedText', () => {
  const base = { name: 'דנה', artistName: 'מאיה', start, now };

  it('tells the customer who the appointment is with, at the time they already know', () => {
    expect(appointmentMovedText({ ...base, language: 'he', timeChanged: false })).toBe(
      'היי דנה, עדכון קטן לגבי התור שלך ביום שלישי, 29.12 בשעה 14:30: הוא יהיה עם מאיה. כל שאר הפרטים נשארים כמו שהם 🖤',
    );
    expect(appointmentMovedText({ ...base, language: 'en', name: 'Dana', artistName: 'Maya', timeChanged: false })).toBe(
      'Hi Dana, a small update about your appointment on Tuesday, 29.12 at 14:30: it will be with Maya. Everything else stays the same 🖤',
    );
  });

  it('says the new time when the appointment moved in the same step', () => {
    expect(appointmentMovedText({ ...base, language: 'he', timeChanged: true })).toBe(
      'היי דנה, עדכון לגבי התור שלך: הוא עבר ליום שלישי, 29.12 בשעה 14:30, עם מאיה. כל שאר הפרטים נשארים כמו שהם 🖤',
    );
    expect(appointmentMovedText({ ...base, language: 'en', timeChanged: true })).toContain('it moved to Tuesday, 29.12 at 14:30, with מאיה');
  });

  it('greets a customer with no name without a gap', () => {
    expect(appointmentMovedText({ ...base, name: null, language: 'he', timeChanged: false })).toMatch(/^היי, עדכון קטן/u);
    expect(appointmentMovedText({ ...base, name: '  ', language: 'en', timeChanged: false })).toMatch(/^Hi, a small update/u);
  });
});

describe('projectMovedText', () => {
  it('names the artist and the nearest appointment that went with the project', () => {
    expect(projectMovedText({ language: 'he', name: 'דנה', artistName: 'מאיה', next: start, now })).toBe(
      'היי דנה, עדכון קטן: מעכשיו מאיה מלווה את הקעקוע שלך, כולל התור ביום שלישי, 29.12 בשעה 14:30. כל שאר הפרטים נשארים כמו שהם 🖤',
    );
    expect(projectMovedText({ language: 'en', name: 'Dana', artistName: 'Maya', next: null, now })).toBe(
      'Hi Dana, a small update: from now on Maya is the artist for your tattoo. Everything else stays the same 🖤',
    );
  });
});

describe('projectMovedNotice', () => {
  const base = { title: 'שרוול', customerName: 'דנה', from: 'רועי', to: 'מאיה' };

  it('counts the appointments that went along', () => {
    expect(projectMovedNotice({ ...base, appointments: 0 }).message).toBe('הפרויקט "שרוול" של דנה עבר מרועי למאיה.');
    expect(projectMovedNotice({ ...base, appointments: 1 }).message).toBe('הפרויקט "שרוול" של דנה עבר מרועי למאיה, יחד עם התור הפתוח שלו.');
    expect(projectMovedNotice({ ...base, appointments: 3 }).message).toBe('הפרויקט "שרוול" של דנה עבר מרועי למאיה, יחד עם 3 התורים הפתוחים שלו.');
  });

  it('reads right for a project with no name and no artist before', () => {
    expect(projectMovedNotice({ title: '', customerName: 'דנה', from: null, to: 'מאיה', appointments: 0 })).toEqual({
      title: 'פרויקט עבר למקעקע אחר',
      message: 'הפרויקט של דנה שויך למאיה.',
    });
  });
});

describe('conflictsText', () => {
  it('lists each appointment the artist cannot take with its reason', () => {
    expect(conflictsText([{ start, reason: 'השעה מחוץ לשעות העבודה של מאיה.' }], now)).toBe('יום שלישי, 29.12 בשעה 14:30: השעה מחוץ לשעות העבודה של מאיה.');
  });
});
