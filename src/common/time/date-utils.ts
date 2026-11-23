// Hand-rolled date helpers shared across features: no date library, local-timezone day math only.
//
// The one rule that matters: never round-trip a calendar day through toISOString(), which converts
// to UTC and can land on the previous day for anyone east of Greenwich (Asia/Jerusalem always is).
// toYmd() reads the local fields directly instead.

export const HEBREW_DAYS_LONG = [
  'יום א׳',
  'יום ב׳',
  'יום ג׳',
  'יום ד׳',
  'יום ה׳',
  'יום ו׳',
  'שבת',
];

export function toYmd(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

export function fromYmd(ymd: string): Date {
  const [year = 0, month = 1, day = 1] = ymd.split('-').map(Number);
  return new Date(year, month - 1, day);
}

export function addDays(date: Date, days: number): Date {
  const next = new Date(date);
  next.setDate(next.getDate() + days);
  return next;
}

export function minutesToTime(minutes: number): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${pad(Math.floor(minutes / 60))}:${pad(minutes % 60)}`;
}

/** Formats duration in minutes into natural Hebrew for customers and appointments.
 *  - 30 -> 'כ-30 דקות'
 *  - 45 -> 'כ-45 דקות'
 *  - 60 -> 'כשעה'
 *  - 90 -> 'כשעה וחצי'
 *  - 120 -> 'כשעתיים'
 *  - 150 -> 'כשעתיים וחצי'
 *  - 180 -> 'כ-3 שעות'
 *  - 240 -> 'כ-4 שעות'
 *  - etc. */
export function formatDurationHebrew(minutes: number): string {
  if (minutes <= 0) return 'כ-30 דקות';
  if (minutes < 60) return `כ-${minutes} דקות`;
  if (minutes === 60) return 'כשעה';
  if (minutes === 90) return 'כשעה וחצי';
  if (minutes === 120) return 'כשעתיים';
  if (minutes === 150) return 'כשעתיים וחצי';

  const hours = minutes / 60;
  if (Number.isInteger(hours)) {
    return `כ-${hours} שעות`;
  }
  const wholeHours = Math.floor(hours);
  const remainingMins = minutes % 60;
  if (remainingMins === 30) {
    return `כ-${wholeHours} שעות וחצי`;
  }
  return `כ-${wholeHours} שעות ו-${remainingMins} דקות`;
}
