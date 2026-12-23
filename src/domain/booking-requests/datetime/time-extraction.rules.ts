import { HEBREW_MONTHS, SPOKEN_HOURS } from './hebrew-lexicon.rules.js';

export type TimeOfDay = 'morning' | 'noon' | 'afternoon' | 'evening' | 'night';

/**
 * Extracts exact clock hours (HH:MM or 14:00 / שתיים בצהריים) and coarse time-of-day
 * periods from the raw Hebrew string, returning the cleaned date-only string.
 */
export function extractTimeDetails(raw: string): {
  cleanedExpr: string;
  timeSlot?: string;
  timeOfDay?: TimeOfDay;
  timeLabel?: string;
  /** "אחרי חמש": the earliest hour wanted, with no exact time. */
  fromHour?: number;
} {
  // The Hebrew maqaf (ב־10) is written as a hyphen by most keyboards; read both the same. A phone types
  // אחה"צ and מוצ"ש with plain quotes (B-20), and a question mark or "!" is not part of a time (B-36).
  let expr = raw
    .replace(/\u05BE/g, '-')
    .replace(/אחה["'׳״]{1,2}צ/g, 'אחה״צ')
    .replace(/מוצ["'׳״]{1,2}ש/g, 'מוצש')
    .replace(/[?!]/g, ' ')
    .trim();
  let timeSlot: string | undefined;
  let timeOfDay: TimeOfDay | undefined;
  let timeLabel: string | undefined;
  let fromHour: number | undefined;

  // 0. "רבע לשבע" is 18:45 (a studio works by day: 1 to 7 are afternoon hours), "רבע ל-10 בבוקר" 09:45.
  const quarterTo = expr.match(
    /(?:^|\s+)(?:(?:ב|ל)-?\s*|בשעה\s+)?רבע\s+ל-?\s*([1-9]|1[0-2]|אחת|שתיים|שתים|שלוש|ארבע|חמש|שש|שבע|שמונה|תשע|עשר)(?:\s+(בבוקר|בערב|אחה״צ|אחהצ|בצהריים))?(?=\s|$)/,
  );
  if (quarterTo?.[1]) {
    let hh = SPOKEN_HOURS[quarterTo[1]] ?? Number(quarterTo[1]);
    if (quarterTo[2] !== 'בבוקר' && hh >= 1 && hh <= 7) hh += 12;
    hh -= 1;
    timeSlot = `${String(hh).padStart(2, '0')}:45`;
    timeOfDay = partOf(hh);
    expr = expr.replace(quarterTo[0], ' ');
  }

  // 0b. "אחרי חמש", "אחרי 17:00", "מ-16 והלאה": from an hour on, no exact start.
  const after = expr.match(
    /(?:^|\s+)(?:אחרי|מ-?)\s*(?:השעה\s+|ה-?)?([1-9]|1\d|2[0-3]|אחת|שתיים|שתים|שלוש|ארבע|חמש|שש|שבע|שמונה|תשע|עשר)(?::00)?(?:\s+והלאה)?(?=\s|$)(?!\s+[בל]?(?:ינואר|פברואר|מרץ|אפריל|מאי|יוני|יולי|אוגוסט|ספטמבר|אוקטובר|נובמבר|דצמבר))/,
  );
  if (!timeSlot && after?.[1] && (/אחרי/.test(after[0]) || /והלאה/.test(after[0]))) {
    let hh = SPOKEN_HOURS[after[1]] ?? Number(after[1]);
    if (hh >= 1 && hh <= 7) hh += 12;
    fromHour = hh;
    timeOfDay = partOf(hh);
    timeLabel = `אחרי ${String(hh).padStart(2, '0')}:00`;
    expr = expr.replace(after[0], ' ');
  }

  // 1. Exact numeric HH:MM time: e.g. "14:00", "14.30", "ב-14:00", "בשעה 16:30", "ב 11:15"
  // "20.12" is a date (the studio writes dates that way), not 20:12: a dot reads as a time only when what
  // follows it cannot be a month ("14.30", "11.00"); a colon always does. Colon times are looked for first.
  const colonTimeRegex = /(?:^|\s+)(?:(?:ב|ל)-?\s*|בשעה\s+)?([01]?\d|2[0-3]):([0-5]\d)(?:\s+|$)/;
  const dotTimeRegex = /(?:^|\s+)(?:(?:ב|ל)-?\s*|בשעה\s+)?([01]?\d|2[0-3])\.([0-5]\d)(?=\s+|$)/g;
  const dotMatch = [...expr.matchAll(dotTimeRegex)].find((m) => Number(m[2]) === 0 || Number(m[2]) > 12) ?? null;
  const numMatch = timeSlot || fromHour !== undefined ? null : (expr.match(colonTimeRegex) ?? dotMatch);
  if (numMatch && numMatch[1] !== undefined && numMatch[2] !== undefined) {
    let hh = Number(numMatch[1]);
    const mm = Number(numMatch[2]);
    expr = expr.replace(numMatch[0], ' ');
    // "6:30" is half past six in the evening at a studio, unless the morning is said (B-36).
    const morning = /(?:^|\s)(?:ב?בוקר|על\s+הבוקר|לפני\s+הצהריים)(?:\s|$)/.test(expr);
    if (!numMatch[1].startsWith('0') && hh >= 1 && hh <= 7 && !morning) hh += 12;
    timeSlot = `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`;
    timeOfDay = partOf(hh);
  }

  // 2. Numeric hour with period / word: e.g. "ב-2 בצהריים", "ב-4 אחה״צ", "ב-10 בבוקר", "בשמונה בערב"
  if (!timeSlot && fromHour === undefined) {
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
  if (!timeSlot && fromHour === undefined) {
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

  // 2b. A bare hour after ב or בשעה next to a day ("מחר ב10", "ראשון ב־5", "מחר בעשר"). A studio works by
  // day, so 1 to 7 are afternoon hours. Alone ("ב12") or with a month ("ב5 באוגוסט") it stays a date.
  if (!timeSlot && fromHour === undefined) {
    const bareHourRegex =
      /(?:^|\s+)(?:ב|בשעה\s*)-?\s*([1-9]|1\d|2[0-3]|אחת|שתיים|שתים|שלוש|ארבע|חמש|שש|שבע|שמונה|תשע|עשר)(?:\s+(וחצי|ורבע))?(?=\s|$)/;
    const bare = expr.match(bareHourRegex);
    const rest = bare ? expr.replace(bare[0], ' ').trim() : '';
    const hasMonth = Object.keys(HEBREW_MONTHS).some((m) => expr.includes(m));
    if (bare && bare[1] && rest && !hasMonth) {
      const spoken = SPOKEN_HOURS[bare[1]];
      let hh = spoken ?? Number(bare[1]);
      if (hh >= 1 && hh <= 7) hh += 12;
      const mm = bare[2] === 'וחצי' ? 30 : bare[2] === 'ורבע' ? 15 : 0;
      timeSlot = `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`;
      timeOfDay = hh < 12 ? 'morning' : hh < 15 ? 'noon' : hh < 18 ? 'afternoon' : hh < 22 ? 'evening' : 'night';
      expr = rest;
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
    ...(fromHour !== undefined ? { fromHour } : {}),
  };
}

function partOf(hh: number): TimeOfDay {
  return hh < 12 ? 'morning' : hh < 15 ? 'noon' : hh < 18 ? 'afternoon' : hh < 22 ? 'evening' : 'night';
}

/** Words around a date that are not part of it ("אפשר מחר?", "ראשון בבקשה"): left out before reading (B-36). */
const FILLER = new Set(['אפשר', 'בבקשה', 'אולי', 'נגיד', 'בערך', 'יאללה', 'טוב', 'אז', 'יש', 'מקום', 'פנוי', 'תור', 'לי', 'מתאים', 'זה', 'גם', 'רק', 'אני', 'יכול', 'יכולה', 'מעדיף', 'מעדיפה', 'רוצה', 'עדיף', 'נוח', 'הכי', 'ok', 'אוקיי', 'סבבה', 'כן', 'תודה']);
const SAME_DAY_WORDS = /(?:^|\s)ב?אותו\s+(?:יום|היום)(?=\s|$)/;

/** Whether the words name "the same day" as the slot talked about ("באותו יום ב־10"). */
export const saysSameDay = (raw: string): boolean => SAME_DAY_WORDS.test(raw);

/** Strips niqqud-less prefixes ("ב", "ל") and punctuation from tokens. */
export function normalize(raw: string): string {
  let cleaned = raw
    .replace(/["'׳״]/g, '') // סופ"ש → סופש
    .replace(/[?!,]/g, ' ') // NOT '.' — dots are date separators (26.7)
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/\.+$/, ''); // a sentence-final dot ("מחר.") isn't part of the expression

  cleaned = cleaned.replace(SAME_DAY_WORDS, ' ');
  cleaned = cleaned
    .split(' ')
    .filter((w) => !FILLER.has(w))
    .join(' ')
    .trim();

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
