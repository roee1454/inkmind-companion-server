import { describe, expect, it } from 'vitest';
import type { BotQuestion } from '../../../../domain/conversations/bot-question/bot-question.rules.js';
import { checkIncluded, includeOf } from './include.rules.js';

const question = (kind: BotQuestion['kind'], labels: string[], any = false): BotQuestion => ({
  kind,
  target: null,
  options: [...labels.map((label, i) => ({ label, value: `v${i}` })), ...(any ? [{ label: 'לא משנה לי', value: 'any' }] : [])],
  askedAt: '2026-12-25T10:00:00.000Z',
});
const slots = (...labels: string[]) => includeOf(question('choose_slot', labels))!;
const ok = { missing: false, wrong: null };

describe('includeOf (BC-170)', () => {
  it('gives the slots by day, a stretch of half hours by its ends', () => {
    const inc = slots(...['12:00', '12:30', '13:00', '16:00'].map((h) => `יום שלישי 22.12 ב־${h}`), 'יום רביעי 12.1.2027 ב־09:00');
    expect(inc.lines).toEqual(['יום שלישי 22.12: בין השעות 12:00-13:00, בנוסף גם 16:00', 'יום רביעי 12.1.2027: 09:00']);
    expect(inc.days[0]!.required).toEqual(['12:00', '13:00', '16:00']);
  });
  it('gives the artists by first name with their links, and leaves out whoever is free (BC-183)', () => {
    const inc = includeOf(question('choose_artist', ['מאיה כהן: https://x.co/maya', 'דור לוי'], true))!;
    expect(inc.lines).toEqual(['מאיה: https://x.co/maya', 'דור']);
    expect(inc.must).toEqual(['מאיה', 'https://x.co/maya', 'דור']);
    const same = includeOf(question('choose_artist', ['דור לוי', 'דור כהן']))!;
    expect(same.lines).toEqual(['דור לוי', 'דור כהן']);
    expect(same.must).toEqual(['דור לוי', 'דור כהן']);
  });
  it('leaves other questions and a label it cannot read to the list written by code', () => {
    expect(includeOf(question('choose_kind', ['ייעוץ']))).toBeNull();
    expect(includeOf(question('choose_slot', ['מחר בבוקר']))).toBeNull();
    expect(includeOf(null)).toBeNull();
  });
});

describe('checkIncluded', () => {
  const day = slots('יום רביעי 30.12 ב־09:00', 'יום רביעי 30.12 ב־10:00', 'יום רביעי 30.12 ב־14:00');
  it('takes every time of the day, however it is written', () => {
    expect(checkIncluded('רביעי 30.12 ב־9:00, 10:00 או 14:00', day)).toEqual(ok);
    expect(checkIncluded('ברביעי יש 9, 10 או 14', day)).toEqual(ok);
    expect(checkIncluded('9:00, 10:00 או 14:00', day, 'אפשר ברביעי?')).toEqual(ok);
  });
  it('sees a time or a day that is not there', () => {
    expect(checkIncluded('רביעי 30.12 ב־9:00 או 14:00', day).missing).toBe(true);
    expect(checkIncluded('9:00, 10:00 או 14:00', day).missing).toBe(true);
    expect(checkIncluded('איזו שעה?', day).missing).toBe(true);
    expect(checkIncluded('רביעי 10.12 ב־9:00 או 14:00', day).missing).toBe(true);
  });

  const two = slots('יום שלישי 29.12 ב־09:00', 'יום רביעי 30.12 ב־10:00');
  it('reads the hours of each day, before or after its name', () => {
    expect(checkIncluded('שלישי 29.12 ב־9:00 או רביעי ב־10:00', two)).toEqual(ok);
    expect(checkIncluded('יש ב־9:00 בשלישי או ב־10:00 ברביעי', two)).toEqual(ok);
  });
  it('reads an hour that is said to be taken as no offer (BC-184)', () => {
    expect(checkIncluded('ב־9:00 תפוס, יש בשלישי 29.12 ב־9:00 או רביעי 30.12 ב־10:00', two)).toEqual(ok);
    expect(checkIncluded('שלישי ב־10:00 תפוס, יש בשלישי ב־9:00 או רביעי ב־10:00', two)).toEqual(ok);
    expect(checkIncluded('שלישי ב־9:00 תפוס, יש רביעי ב־10:00', two)).toMatchObject({ missing: true });
  });

  it('refuses hours put on the wrong day', () => {
    expect(checkIncluded('שלישי ב־10:00 או רביעי ב־9:00', two)).toMatchObject({ wrong: 'שלישי ב־10:00' });
    expect(checkIncluded('שלישי או רביעי ב־9:00', two)).toEqual({ missing: true, wrong: 'רביעי ב־9:00' });
  });
  it('needs the date when two days share a weekday', () => {
    const weeks = slots('יום שלישי 22.12 ב־09:00', 'יום שלישי 29.12 ב־09:00');
    expect(checkIncluded('שלישי ב־9:00', weeks).missing).toBe(true);
    expect(checkIncluded('שלישי 22.12 או 29.12, שניהם ב־9:00', weeks).missing).toBe(true);
    expect(checkIncluded('שלישי 22.12 ב־9:00 או 29.12 ב־9:00', weeks)).toEqual(ok);
  });
  it('needs every name and link as written', () => {
    const inc = includeOf(question('choose_artist', ['מאיה: https://x.co/maya', 'דור: https://x.co/dor']))!;
    expect(checkIncluded('מאיה https://x.co/maya או דור https://x.co/dor', inc)).toEqual(ok);
    expect(checkIncluded('מאיה https://x.co/maya או דור', inc).missing).toBe(true);
  });
  it("needs whose appointment it is", () => {
    const inc = includeOf(question('choose_target', ['יום שלישי 29.12 ב־09:00', 'יום רביעי 30.12 ב־10:00 בשביל שירן']))!;
    expect(checkIncluded('שלישי 29.12 ב־9:00, או רביעי 30.12 ב־10:00 של שירן?', inc)).toEqual(ok);
    expect(checkIncluded('שלישי 29.12 ב־9:00, או רביעי 30.12 ב־10:00?', inc).missing).toBe(true);
  });
});
