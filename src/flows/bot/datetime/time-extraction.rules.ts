import { SPOKEN_HOURS } from './hebrew-lexicon.rules.js';

export type TimeOfDay = 'morning' | 'noon' | 'afternoon' | 'evening' | 'night';

export interface TimeDetails {
  cleanedExpr: string;
  timeSlot?: string;
  timeOfDay?: TimeOfDay;
  timeLabel?: string;
  /** "HH:MM" of a dotted token like "10.11" that was left in place as a date. */
  dottedTimeCandidate?: string;
}

const NUMERIC_TIME =
  /(?<=^|\s)(?:(?:ב|ל)-?\s*|בשעה\s+)?([01]?\d|2[0-3])([:.])([0-5]\d)(?=\s|$)/g;

/**
 * Extracts exact clock hours (HH:MM or 14:00 / שתיים בצהריים) and coarse time-of-day
 * periods from the raw Hebrew string, returning the cleaned date-only string.
 * With `dottedAsTime`, a dotted token that could also be a date ("10.11") is read as a time.
 */
export function extractTimeDetails(
  raw: string,
  { dottedAsTime = false }: { dottedAsTime?: boolean } = {},
): TimeDetails {
  let expr = raw.trim();
  let timeSlot: string | undefined;
  let timeOfDay: TimeOfDay | undefined;
  let timeLabel: string | undefined;
  let dottedTimeCandidate: string | undefined;

  // 1. Exact numeric time: "14:00", "ב-14:00", "בשעה 16:30", "14.30". "15.12" is also how a
  // date is written, so a dot whose minutes could be a month needs "בשעה" or `dottedAsTime`.
  for (const m of expr.matchAll(NUMERIC_TIME)) {
    const hh = Number(m[1]);
    const mm = Number(m[3]);
    const slot = `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`;
    const couldBeDate =
      m[2] === '.' && hh >= 1 && mm >= 1 && mm <= 12 && !m[0].includes('בשעה');
    if (couldBeDate && !dottedAsTime) {
      dottedTimeCandidate ??= slot;
      continue;
    }
    timeSlot = slot;
    expr = `${expr.slice(0, m.index)} ${expr.slice(m.index + m[0].length)}`;

    if (hh < 12) timeOfDay = 'morning';
    else if (hh < 15) timeOfDay = 'noon';
    else if (hh < 18) timeOfDay = 'afternoon';
    else if (hh < 22) timeOfDay = 'evening';
    else timeOfDay = 'night';
    break;
  }

  // 2. Numeric hour with period / word: e.g. "ב-2 בצהריים", "ב-4 אחה״צ", "ב-10 בבוקר", "בשמונה בערב"
  if (!timeSlot) {
    const hourWithModifierRegex =
      /(?:^|\s+)(?:(?:ב|ל)-?\s*|בשעה\s+)?([1-9]|1[0-2])(?::00)?\s*(בבוקר|לפני\s+הצהריים|בצהריים|אחה״צ|אחהצ|אחר\s+הצהריים|בערב|בלילה)(?:\s+|$)/;
    const hourModMatch = expr.match(hourWithModifierRegex);
    if (hourModMatch && hourModMatch[1] && hourModMatch[2]) {
      let hh = Number(hourModMatch[1]);
      const mod = hourModMatch[2];
      if (
        mod.includes('צהריים') &&
        !mod.includes('לפני') &&
        !mod.includes('אחר')
      ) {
        hh = hh === 12 ? 12 : hh + 12;
        timeOfDay = 'noon';
      } else if (mod.includes('אחה') || mod.includes('אחר')) {
        hh = hh < 12 ? hh + 12 : hh;
        timeOfDay = 'afternoon';
      } else if (mod.includes('ערב')) {
        hh = hh < 12 ? hh + 12 : hh;
        timeOfDay = 'evening';
      } else if (mod.includes('לילה')) {
        hh = hh < 12 ? hh + 12 : hh;
        timeOfDay = 'night';
      } else {
        timeOfDay = 'morning';
      }
      timeSlot = `${String(hh).padStart(2, '0')}:00`;
      expr = expr.replace(hourModMatch[0], ' ');
    }
  }

  // 3. Spoken Hebrew hour with period: e.g. "בשתיים בצהריים", "בארבע אחה״צ", "בעשר בבוקר"
  if (!timeSlot) {
    const spokenHourRegex =
      /(?:^|\s+)(?:(?:ב|ל)-?\s*|בשעה\s+)?(אחת|שתיים|שתים|שלוש|ארבע|חמש|שש|שבע|שמונה|תשע|עשר|אחת\s+עשרה|שתים\s+עשרה|שתיים\s+עשרה)(?:\s+(וחצי|ורבע))?\s*(בבוקר|לפני\s+הצהריים|בצהריים|אחה״צ|אחהצ|אחר\s+הצהריים|בערב|בלילה)?(?:\s+|$)/;
    const spokenMatch = expr.match(spokenHourRegex);
    if (spokenMatch && spokenMatch[1]) {
      const baseHour = SPOKEN_HOURS[spokenMatch[1].replace(/\s+/g, ' ')];
      if (baseHour) {
        let hh = baseHour;
        let mm = 0;
        if (spokenMatch[2] === 'וחצי') mm = 30;
        if (spokenMatch[2] === 'ורבע') mm = 15;

        const mod = spokenMatch[3];
        if (mod) {
          if (
            mod.includes('צהריים') &&
            !mod.includes('לפני') &&
            !mod.includes('אחר')
          ) {
            hh = hh === 12 ? 12 : hh + 12;
            timeOfDay = 'noon';
          } else if (mod.includes('אחה') || mod.includes('אחר')) {
            hh = hh < 12 ? hh + 12 : hh;
            timeOfDay = 'afternoon';
          } else if (mod.includes('ערב')) {
            hh = hh < 12 ? hh + 12 : hh;
            timeOfDay = 'evening';
          } else if (mod.includes('לילה')) {
            hh = hh < 12 ? hh + 12 : hh;
            timeOfDay = 'night';
          } else {
            timeOfDay = 'morning';
          }
          timeSlot = `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`;
          expr = expr.replace(spokenMatch[0], ' ');
        }
      }
    }
  }

  // 4. Coarse time-of-day periods (if no exact timeSlot extracted)
  const COARSE_PATTERNS: Array<{
    regex: RegExp;
    label: string;
    timeOfDay: TimeOfDay;
  }> = [
    {
      regex:
        /(?:^|\s+)(?:על\s+הבוקר|מוקדם\s+בבוקר|ב?בוקר|לפני\s+הצהריים)(?:\s+|$)/,
      label: 'בוקר',
      timeOfDay: 'morning',
    },
    {
      regex: /(?:^|\s+)(?:ב?צהריים)(?:\s+|$)/,
      label: 'צהריים',
      timeOfDay: 'noon',
    },
    {
      regex:
        /(?:^|\s+)(?:אחר\s+הצהריים|אחה״צ|אחהצ|אחר\s*צהריים|צהריים\s+מאוחרות)(?:\s+|$)/,
      label: 'אחר הצהריים',
      timeOfDay: 'afternoon',
    },
    {
      regex: /(?:^|\s+)(?:בשעות\s+הערב|ערב\s+מאוחר|ב?ערב)(?:\s+|$)/,
      label: 'ערב',
      timeOfDay: 'evening',
    },
    {
      regex: /(?:^|\s+)(?:ב?לילה)(?:\s+|$)/,
      label: 'לילה',
      timeOfDay: 'night',
    },
  ];

  for (const p of COARSE_PATTERNS) {
    if (p.regex.test(expr)) {
      if (!timeOfDay) timeOfDay = p.timeOfDay;
      timeLabel = p.label;
      expr = expr.replace(p.regex, ' ');
      break;
    }
  }

  return {
    cleanedExpr: expr.replace(/\s+/g, ' ').trim(),
    timeSlot,
    timeOfDay,
    timeLabel,
    ...(dottedTimeCandidate ? { dottedTimeCandidate } : {}),
  };
}

/** Strips niqqud-less prefixes ("ב", "ל") and punctuation from tokens. */
export function normalize(raw: string): string {
  let cleaned = raw
    .replace(/["'׳״]/g, '') // סופ"ש → סופש
    .replace(/[?!,]/g, ' ') // NOT '.' — dots are date separators (26.7)
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/\.+$/, ''); // a sentence-final dot ("מחר.") isn't part of the expression

  // Common typo fixes
  cleaned = cleaned.replace(/^שבועהבא$/, 'שבוע הבא');
  cleaned = cleaned.replace(/^סופשבוע$/, 'סוף שבוע');

  // Strip Hebrew preposition prefixes before digits: ב-26.7, ב 26.7, ב26.7, ל-26.7 -> 26.7
  cleaned = cleaned.replace(/^[בל]-?\s*(?=\d)/, '');

  // Strip trailing or dangling prepositions like "מחר ב" -> "מחר"
  cleaned = cleaned.replace(/\s+[בל]$/, '');
  cleaned = cleaned.replace(/^[בל]\s+/, '');
  return cleaned;
}
