import { describe, expect, it } from 'vitest';
import { resolveHebrewDateExpression as r } from './date-resolution-engine.rules.js';

// Sunday 2026-12-13 10:00, the day the bug hunt found these.
const SUN = new Date(2026, 11, 13, 10, 0);
const TUE = new Date(2026, 11, 15, 12, 0);
const WED = new Date(2026, 11, 16, 12, 0);
const THU = new Date(2026, 11, 17, 12, 0);
const FRI = new Date(2026, 11, 18, 12, 0);
const SAT = new Date(2026, 11, 19, 12, 0);

const dates = (res: unknown) =>
  ((res as { candidates?: Array<{ date: string }> }).candidates ?? []).map(
    (c) => c.date,
  );
const note = (res: unknown) => (res as { note?: string }).note ?? '';

describe('BUG-06: DD.MM is a date, not a clock time', () => {
  it('"15.12" is 15 December, not today at 15:12', () => {
    const res = r('15.12', SUN);
    expect(res).toMatchObject({ status: 'resolved', date: '2026-12-15' });
    expect(res).not.toHaveProperty('timeSlot');
  });

  it('"שלישי 22.12" is Tuesday 22 December with no time and no warning', () => {
    const res = r('שלישי 22.12', SUN);
    expect(res).toMatchObject({ status: 'resolved', date: '2026-12-22' });
    expect(res).not.toHaveProperty('timeSlot');
    expect(note(res)).toBe('');
  });

  it('"ב-20.12 בערב" is 20 December in the evening', () => {
    const res = r('ב-20.12 בערב', SUN);
    expect(res).toMatchObject({
      status: 'resolved',
      date: '2026-12-20',
      timeOfDay: 'evening',
    });
    expect(res).not.toHaveProperty('timeSlot');
  });

  it('zero-padded "ב-10.01" and "05.01" are January dates', () => {
    expect(r('ב-10.01', SUN)).toMatchObject({
      status: 'resolved',
      date: '2027-01-10',
    });
    expect(r('05.01', SUN)).toMatchObject({
      status: 'resolved',
      date: '2027-01-05',
    });
  });

  it('a date followed by a clock time keeps both', () => {
    expect(r('15.12 ב-14:00', SUN)).toMatchObject({
      status: 'resolved',
      date: '2026-12-15',
      timeSlot: '14:00',
    });
    expect(r('22.12 בשעה 15.30', SUN)).toMatchObject({
      status: 'resolved',
      date: '2026-12-22',
      timeSlot: '15:30',
    });
    expect(r('שלישי 22.12 ב-11.45', SUN)).toMatchObject({
      status: 'resolved',
      date: '2026-12-22',
      timeSlot: '11:45',
    });
  });

  it('"10.11.2027" with a year is a date', () => {
    expect(r('10.11.2027', SUN)).toMatchObject({
      status: 'resolved',
      date: '2027-11-10',
    });
  });

  it('a bare ambiguous "ב-10.11" resolves as a date and asks about the hour', () => {
    const res = r('ב-10.11', SUN);
    expect(res).toMatchObject({ status: 'resolved', date: '2027-11-10' });
    expect(res).not.toHaveProperty('timeSlot');
    expect(note(res)).toContain('10:11');
  });
});

describe('BUG-06: a dotted clock time still reads as a time', () => {
  it('"ב-15.30" (minutes are not a month) is 15:30 today', () => {
    expect(r('ב-15.30', SUN)).toMatchObject({
      status: 'resolved',
      date: '2026-12-13',
      timeSlot: '15:30',
    });
  });

  it('"מחר ב-14.30" and "14.00" are clock times', () => {
    expect(r('מחר ב-14.30', SUN)).toMatchObject({
      date: '2026-12-14',
      timeSlot: '14:30',
    });
    expect(r('מחר 14.00', SUN)).toMatchObject({
      date: '2026-12-14',
      timeSlot: '14:00',
    });
  });

  it('"בשעה 10.10" is a time even though 10 is a month', () => {
    expect(r('מחר בשעה 10.10', SUN)).toMatchObject({
      date: '2026-12-14',
      timeSlot: '10:10',
    });
  });

  it('"מחר ב-10.10" cannot be a date next to מחר, so it is 10:10', () => {
    expect(r('מחר ב-10.10', SUN)).toMatchObject({
      status: 'resolved',
      date: '2026-12-14',
      timeSlot: '10:10',
    });
  });

  it('"שלישי ב-15.30" is Tuesday at 15:30', () => {
    expect(r('שלישי ב-15.30', SUN)).toMatchObject({
      date: '2026-12-15',
      timeSlot: '15:30',
    });
  });
});

describe('BUG-20: part-of-week ranges', () => {
  it('"באמצע השבוע הבא" said on Sunday gives next week Tue/Wed', () => {
    expect(dates(r('באמצע השבוע הבא', SUN))).toEqual([
      '2026-12-22',
      '2026-12-23',
    ]);
    expect(dates(r('אמצע שבוע הבא', SUN))).toEqual([
      '2026-12-22',
      '2026-12-23',
    ]);
  });

  it('"אמצע השבוע" said on Sunday gives this week Tue/Wed', () => {
    expect(dates(r('אמצע השבוע', SUN))).toEqual(['2026-12-15', '2026-12-16']);
  });

  it('"אמצע השבוע" late in the week never offers a past day', () => {
    expect(dates(r('אמצע השבוע', TUE))).toEqual(['2026-12-15', '2026-12-16']);
    expect(dates(r('אמצע השבוע', WED))).toEqual(['2026-12-16']);
    expect(dates(r('אמצע השבוע', FRI))).toEqual(['2026-12-22', '2026-12-23']);
  });

  it('"תחילת השבוע" late in the week rolls to next week', () => {
    expect(dates(r('תחילת השבוע', THU))).toEqual(['2026-12-20', '2026-12-21']);
    expect(dates(r('תחילת השבוע', SAT))).toEqual(['2026-12-20', '2026-12-21']);
  });

  it('"תחילת השבוע הבא" is next week Sun/Mon', () => {
    expect(dates(r('תחילת השבוע הבא', SUN))).toEqual([
      '2026-12-20',
      '2026-12-21',
    ]);
  });
});
