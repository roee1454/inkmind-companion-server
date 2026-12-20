/**
 * Deterministic Hebrew relative-date & time resolution engine.
 *
 * Resolves natural Hebrew date and time expressions spoken by Israeli tattoo studio clients
 * into concrete ISO dates (YYYY-MM-DD), timeSlots (HH:MM), and timeOfDay periods.
 * Pure deterministic algorithm — prevents LLM hallucination of appointment dates and times.
 * The `resolve_date` tool wraps it.
 */
import { toYmd, addDays } from '../../../platform/common/time/date-utils.js';
import {
  DAY_NAMES,
  HEBREW_MONTHS,
  HEBREW_WORD_NUMBERS,
} from './hebrew-lexicon.rules.js';
import { extractTimeDetails, normalize } from './time-extraction.rules.js';
import { type DateResolution, describe, noSuchDate, realDate, resolved, startOfDay } from './resolution.rules.js';
import { dayAfterTishreiHolidays, stretchOf } from './stretches.rules.js';

export type { AmbiguousDate, DateResolution, ResolvedDate, TimeOnly, UnrecognizedDate } from './resolution.rules.js';


export function resolveHebrewDateExpression(
  rawExpression: string,
  now = new Date(),
): DateResolution {
  const today = startOfDay(now);

  // 1. Extract exact timeSlot (14:00) and time-of-day period first
  const { cleanedExpr, timeSlot, timeOfDay, timeLabel, fromHour } =
    extractTimeDetails(rawExpression);
  const expr = normalize(cleanedExpr);

  const wrapResult = (res: DateResolution): DateResolution => {
    if (res.status !== 'resolved') return res;
    let note = res.note;
    if (timeSlot) {
      const slotNote = `הלקוח ביקש שעה ${timeSlot}.`;
      note = note ? `${note} ${slotNote}` : slotNote;
    } else if (timeLabel) {
      const timeNote = `הלקוח ביקש מועד ב${timeLabel}.`;
      note = note ? `${note} ${timeNote}` : timeNote;
    }
    return {
      ...res,
      ...(note ? { note } : {}),
      ...(timeOfDay ? { timeOfDay } : {}),
      ...(timeSlot ? { timeSlot } : {}),
      ...(fromHour !== undefined ? { fromHour } : {}),
    };
  };

  if (!expr) {
    // An hour with no day is not today: the caller reads it on the day being talked about, or asks (B-37).
    if (timeSlot || timeOfDay || fromHour !== undefined)
      return {
        status: 'time_only',
        ...(timeSlot ? { timeSlot } : {}),
        ...(timeOfDay ? { timeOfDay } : {}),
        ...(fromHour !== undefined ? { fromHour } : {}),
      };
    return {
      status: 'unrecognized',
      message: 'ביטוי ריק — שאל את הלקוח לאיזה יום הוא מתכוון.',
    };
  }

  // --- Fixed relative words ---
  if (/^(היום|עכשיו)$/.test(expr)) return wrapResult(resolved(today));
  // "מוצ״ש" is Saturday evening (B-36).
  if (/^(?:ב?מוצש|ב?מוצאי\s+שבת)$/.test(expr)) {
    const saturday = addDays(today, (6 - today.getDay() + 7) % 7 || 7);
    return wrapResult({ ...resolved(saturday, 'מוצאי שבת: שבת בערב.'), timeOfDay: timeOfDay ?? 'evening' });
  }
  // "מחר 16.12": a relative word with a date. When both name the same day it is that day; otherwise ask (B-36).
  const relWithDate = expr.match(/^(היום|מחר|מחרתיים)\s+(.+)$/);
  if (relWithDate?.[1] && relWithDate[2]) {
    const rel = addDays(today, relWithDate[1] === 'היום' ? 0 : relWithDate[1] === 'מחר' ? 1 : 2);
    const other = resolveHebrewDateExpression(relWithDate[2], now);
    if (other.status === 'resolved') {
      if (other.date === toYmd(rel)) return wrapResult(resolved(rel));
      return {
        status: 'ambiguous',
        message: `הלקוח כתב "${relWithDate[1]}" וגם ${other.spoken} — שאל לאיזה מהם הוא מתכוון.`,
        candidates: [describe(rel), { date: other.date, dayName: other.dayName, spoken: other.spoken }],
      };
    }
    if (other.status === 'unrecognized' && other.noSuchDate) return other;
  }
  if (/^(מחר|למחר|בּ?מחר)$/.test(expr))
    return wrapResult(resolved(addDays(today, 1)));
  if (/^מחרתיים$/.test(expr)) return wrapResult(resolved(addDays(today, 2)));

  // --- Extended relative offsets & fractions ---
  if (/^עוד\s+שבוע\s+וחצי$/.test(expr))
    return wrapResult(resolved(addDays(today, 10)));
  if (/^עוד\s+חודש\s+וחצי$/.test(expr))
    return wrapResult(resolved(addDays(today, 45)));
  if (/^עוד\s+(?:יום[- ]יומיים|יומיים[- ]שלושה)$/.test(expr)) {
    return {
      status: 'ambiguous',
      message: 'הלקוח ביקש בעוד יום-יומיים — שאל איזה יום מביניהם מועדף.',
      candidates: [describe(addDays(today, 1)), describe(addDays(today, 2))],
    };
  }
  if (/^עוד\s+שבוע[- ]שבועיים$/.test(expr)) {
    return {
      status: 'ambiguous',
      message: 'הלקוח ביקש בעוד שבוע-שבועיים — שאל איזה יום מביניהם מועדף.',
      candidates: [describe(addDays(today, 7)), describe(addDays(today, 14))],
    };
  }

  // --- "בעוד / עוד X" offsets ---
  const offset = expr.match(/^(?:ב?עוד\s+)(.+)$/);
  if (offset?.[1]) {
    const rest = offset[1];
    if (/^יום$/.test(rest)) return wrapResult(resolved(addDays(today, 1)));
    if (/^יומיים$/.test(rest)) return wrapResult(resolved(addDays(today, 2)));
    if (/^שלושה\s+ימים$/.test(rest))
      return wrapResult(resolved(addDays(today, 3)));
    if (/^ארבעה\s+ימים$/.test(rest))
      return wrapResult(resolved(addDays(today, 4)));
    if (/^חמישה\s+ימים$/.test(rest))
      return wrapResult(resolved(addDays(today, 5)));
    if (/^שבוע$/.test(rest)) return wrapResult(resolved(addDays(today, 7)));
    if (/^שבועיים$/.test(rest)) return wrapResult(resolved(addDays(today, 14)));
    if (/^שלושה\s+שבועות$/.test(rest))
      return wrapResult(resolved(addDays(today, 21)));
    if (/^חודש$/.test(rest))
      return wrapResult(
        resolved(
          addDays(today, 30),
          'חודש חושב כ-30 יום — כדאי לאשר את התאריך המדויק מול הלקוח.',
        ),
      );
    const nDays = rest.match(/^(\d{1,2})\s+ימים$/);
    if (nDays?.[1])
      return wrapResult(resolved(addDays(today, Number(nDays[1]))));
    const nWeeks = rest.match(/^(\d{1,2})\s+שבועות$/);
    if (nWeeks?.[1])
      return wrapResult(resolved(addDays(today, Number(nWeeks[1]) * 7)));
  }

  // --- Weekend ---
  if (/^(סופש|סוף השבוע|סוף שבוע|בסופש)$/.test(expr)) {
    const friday = addDays(today, (5 - today.getDay() + 7) % 7 || 7);
    const saturday = addDays(friday, 1);
    return {
      status: 'ambiguous',
      message: 'סופ"ש יכול להיות שישי או שבת — שאל את הלקוח איזה יום מתאים לו.',
      candidates: [describe(friday), describe(saturday)],
    };
  }

  // --- Week and month ranges ("שבוע הבא", "בימים הקרובים", "חודש הבא"): the earliest free days in them are offered ---
  const span = stretchOf(expr, today);
  if (span) {
    return {
      status: 'ambiguous',
      range: true,
      message: `${span.label} — הצע את הימים הפנויים הראשונים בו.`,
      candidates: span.days.map(describe),
      ...(timeOfDay ? { timeOfDay } : {}),
      ...(fromHour !== undefined ? { fromHour } : {}),
    };
  }

  // --- Part of Month / Approximations ---
  if (
    /^(?:ב?תחילת|ב?אמצע|ב?סוף)\s+(?:החודש|חודש\s+הבא|שבוע\s+הבא|השבוע)/.test(
      expr,
    )
  ) {
    if (expr.includes('תחילת חודש הבא')) {
      const nextMonth = new Date(today.getFullYear(), today.getMonth() + 1, 1);
      return {
        status: 'ambiguous',
        message: `תחילת חודש הבא (${nextMonth.getMonth() + 1}/${nextMonth.getFullYear()}) — שאל את הלקוח איזה יום בתחילת החודש מתאים לו.`,
        candidates: [
          describe(nextMonth),
          describe(addDays(nextMonth, 1)),
          describe(addDays(nextMonth, 2)),
        ],
      };
    }
    if (expr.includes('סוף חודש הבא')) {
      const lastDayNextMonth = new Date(
        today.getFullYear(),
        today.getMonth() + 2,
        0,
      );
      const target = addDays(lastDayNextMonth, -3);
      return {
        status: 'ambiguous',
        message: `סוף חודש הבא — שאל את הלקוח לאיזה תאריך בסוף החודש הוא מתכוון.`,
        candidates: [describe(target), describe(lastDayNextMonth)],
      };
    }
    if (expr.includes('תחילת השבוע') || expr.includes('תחילת שבוע הבא')) {
      const isNext = expr.includes('הבא');
      const sunday = addDays(today, -today.getDay() + (isNext ? 7 : 0));
      return {
        status: 'ambiguous',
        message: 'תחילת שבוע היא ימים ראשון או שני — שאל איזה יום מתאים ללקוח.',
        candidates: [describe(sunday), describe(addDays(sunday, 1))],
      };
    }
    if (expr.includes('אמצע השבוע') || expr.includes('אמצע שבוע הבא')) {
      const isNext = expr.includes('הבא');
      const tuesday = addDays(today, -today.getDay() + 2 + (isNext ? 7 : 0));
      return {
        status: 'ambiguous',
        message:
          'אמצע השבוע כולל ימים שלישי או רביעי — שאל איזה יום מתאים ללקוח.',
        candidates: [describe(tuesday), describe(addDays(tuesday, 1))],
      };
    }
  }

  // --- Israeli Holidays ---
  if (/^(?:אחרי\s+החגים|לאחר\s+החגים)$/.test(expr)) {
    // The day after Simchat Torah (23 Tishrei in Israel), when it is the next few months; otherwise the customer is asked.
    const after = dayAfterTishreiHolidays(today);
    if (after)
      return wrapResult(resolved(after, 'פורש כיום שאחרי שמחת תורה ("אחרי החגים"). אשר מול הלקוח.'));
    return { status: 'unrecognized', message: 'לא ברור לאילו חגים הלקוח מתכוון — שאל לאיזה יום או תאריך.' };
  }
  if (/^(?:ב?פסח|חג\s+פסח)$/.test(expr)) {
    return {
      status: 'ambiguous',
      message:
        'חג הפסח הוא טווח ימים — שאל את הלקוח לאיזה תאריך או יום בחול המועד הוא מתכוון.',
    };
  }
  if (/^(?:ב?סוכות|חג\s+סוכות)$/.test(expr)) {
    return {
      status: 'ambiguous',
      message:
        'חג הסוכות הוא טווח ימים — שאל את הלקוח לאיזה יום בסוכות או בחול המועד הוא מתכוון.',
    };
  }

  // --- Multiple options with "או" (e.g. "ראשון או שני", "שני או שלישי הבא") ---
  const orWeekdayMatch = expr.match(
    /^(?:[בל]?יום\s+)?[בל]?(ראשון|שני|שלישי|רביעי|חמישי|שישי|שבת)\s+או\s+(?:[בל]?יום\s+)?[בל]?(ראשון|שני|שלישי|רביעי|חמישי|שישי|שבת)(?:\s+(הבא|הקרוב))?$/,
  );
  if (orWeekdayMatch && orWeekdayMatch[1] && orWeekdayMatch[2]) {
    const d1Name = orWeekdayMatch[1];
    const d2Name = orWeekdayMatch[2];
    const modifier = orWeekdayMatch[3];
    const t1 = DAY_NAMES.indexOf(d1Name);
    const t2 = DAY_NAMES.indexOf(d2Name);
    let d1: Date;
    let d2: Date;

    if (modifier === 'הבא') {
      d1 = addDays(today, -today.getDay() + 7 + t1);
      d2 = addDays(today, -today.getDay() + 7 + t2);
    } else {
      d1 = addDays(today, (t1 - today.getDay() + 7) % 7 || 7);
      d2 = addDays(today, (t2 - today.getDay() + 7) % 7 || 7);
    }

    return {
      status: 'ambiguous',
      message: `הלקוח הציע שתי אפשרויות (${d1Name} או ${d2Name}) — שאל איזה יום מביניהם מועדף עליו.`,
      candidates: [describe(d1), describe(d2)],
    };
  }

  // --- Day of week + Numeric date combined: e.g. "יום שלישי ה-28.7", "שלישי 28.7", "חמישי 23.7" ---
  const weekdayWithDateMatch =
    expr.match(
      /^(?:ב?יום\s+)?(ראשון|שני|שלישי|רביעי|חמישי|שישי|שבת)\s+(?:ה-?|ב-?|ל-?)?(\d{1,2})[./](\d{1,2})(?:[./](\d{2,4}))?$/,
    ) ||
    expr.match(
      /^(?:ה-?|ב-?|ל-?)?(\d{1,2})[./](\d{1,2})(?:[./](\d{2,4}))?\s+(?:ב?יום\s+)?(ראשון|שני|שלישי|רביעי|חמישי|שישי|שבת)$/,
    );
  if (weekdayWithDateMatch) {
    const isFirstFormat = DAY_NAMES.includes(weekdayWithDateMatch[1] || '');
    const weekday = isFirstFormat
      ? weekdayWithDateMatch[1]!
      : weekdayWithDateMatch[4]!;
    const day = Number(
      isFirstFormat ? weekdayWithDateMatch[2] : weekdayWithDateMatch[1],
    );
    const month = Number(
      isFirstFormat ? weekdayWithDateMatch[3] : weekdayWithDateMatch[2],
    );
    let year =
      Number(
        isFirstFormat ? weekdayWithDateMatch[4] : weekdayWithDateMatch[3],
      ) || today.getFullYear();
    if (year < 100) year += 2000;
    if (month < 1 || month > 12 || !realDate(year, month, day)) return noSuchDate(day, month);

    let d = new Date(year, month - 1, day);
    let note: string | undefined;
    if (d < today && !weekdayWithDateMatch[4]) {
      d = new Date(year + 1, month - 1, day);
      note = 'התאריך כבר חלף השנה, אז פורש כשנה הבאה. אשר עם הלקוח.';
    }

    const expectedDay = DAY_NAMES.indexOf(weekday);
    if (expectedDay !== d.getDay()) {
      const actualDayName = DAY_NAMES[d.getDay()];
      note = `שים לב: ${day}.${month} הוא יום ${actualDayName} ולא יום ${weekday}. אשר מול הלקוח.`;
    }

    return wrapResult(resolved(d, note));
  }

  // --- "Next week" prefix with weekday: e.g. "שבוע הבא ביום שלישי", "שבוע הבא שלישי", "בשבוע הבא בחמישי" ---
  const nextWeekPrefixMatch = expr.match(
    /^(?:ב?שבוע\s+הבא)\s+(?:[בל]?יום\s+)?[בל]?(ראשון|שני|שלישי|רביעי|חמישי|שישי|שבת)$/,
  );
  if (nextWeekPrefixMatch && nextWeekPrefixMatch[1]) {
    const target = DAY_NAMES.indexOf(nextWeekPrefixMatch[1]);
    const nextWeekOccurrence = addDays(today, -today.getDay() + 7 + target);
    return wrapResult(resolved(nextWeekOccurrence));
  }

  // --- Hebrew Month Names: e.g. "15 באוגוסט", "15 לאוגוסט", "ב-15 לאוגוסט", "10 ביולי", "הראשון באוגוסט" ---
  // "יום שני 4 בינואר": the weekday is checked against the date (B-36).
  const weekdayLead = expr.match(/^(?:ב?יום\s+)?(ראשון|שני|שלישי|רביעי|חמישי|שישי|שבת)\s+(?=(?:ה-?|ב-?|ל-?)?\d)/);
  const monthExpr = weekdayLead ? expr.slice(weekdayLead[0].length) : expr;
  const hebrewMonthMatch = monthExpr.match(
    /^(?:ה-?|ב-?|ל-?)?(\d{1,2}|ראשון|הראשון|שני|השני|שלישי|השלישי|רביעי|עשירי|העשירי|עשרים|העשרים|שלושים|השלושים)\s+(?:ב|ל|ה)?(ינואר|פברואר|מרץ|אפריל|מאי|יוני|יולי|אוגוסט|ספטמבר|אוקטובר|נובמבר|דצמבר)(?:\s+(\d{4}))?$/,
  );
  if (hebrewMonthMatch && hebrewMonthMatch[1] && hebrewMonthMatch[2]) {
    const rawDay = hebrewMonthMatch[1];
    const rawMonth = hebrewMonthMatch[2];
    const day = HEBREW_WORD_NUMBERS[rawDay] || Number(rawDay);
    const month = HEBREW_MONTHS[rawMonth];

    if (month && day >= 1 && day <= 31) {
      const year = hebrewMonthMatch[3]
        ? Number(hebrewMonthMatch[3])
        : today.getFullYear();
      if (!realDate(year, month, day) && (hebrewMonthMatch[3] || !realDate(year + 1, month, day))) return noSuchDate(day, month);
      let d = realDate(year, month, day) ? new Date(year, month - 1, day) : new Date(year + 1, month - 1, day);
      let note: string | undefined;

      if (!hebrewMonthMatch[3] && d < today) {
        d = new Date(year + 1, month - 1, day);
        note = 'התאריך כבר חלף השנה, אז פורש כשנה הבאה. אשר עם הלקוח.';
      }
      if (weekdayLead?.[1] && DAY_NAMES.indexOf(weekdayLead[1]) !== d.getDay())
        note = `שים לב: ${day}.${month} הוא יום ${DAY_NAMES[d.getDay()]} ולא יום ${weekdayLead[1]}. אשר מול הלקוח.`;
      return wrapResult(resolved(d, note));
    }
  }

  // --- Part of specific month: e.g. "אמצע אוגוסט", "תחילת ספטמבר", "סוף יולי" ---
  const partOfMonthMatch = expr.match(
    /^(?:ב?תחילת|ב?אמצע|ב?סוף)\s+(ינואר|פברואר|מרץ|אפריל|מאי|יוני|יולי|אוגוסט|ספטמבר|אוקטובר|נובמבר|דצמבר)$/,
  );
  if (partOfMonthMatch && partOfMonthMatch[1]) {
    const month = HEBREW_MONTHS[partOfMonthMatch[1]];
    if (month) {
      let year = today.getFullYear();
      if (month < today.getMonth() + 1) year += 1;
      let day = 15;
      if (expr.includes('תחילת')) day = 2;
      if (expr.includes('סוף')) day = 27;
      const d = new Date(year, month - 1, day);
      return wrapResult(
        resolved(
          d,
          `פורש כסביבות ה-${day} לחודש ${partOfMonthMatch[1]}. אשר את המועד המדויק עם הלקוח.`,
        ),
      );
    }
  }

  // --- A month alone ("בינואר", "בחודש מרץ"): any of its days from tomorrow (B-36) ---
  const monthOnly = expr.match(/^(?:ב|ל)?(?:חודש\s+)?(ינואר|פברואר|מרץ|אפריל|מאי|יוני|יולי|אוגוסט|ספטמבר|אוקטובר|נובמבר|דצמבר)$/);
  if (monthOnly?.[1]) {
    const month = HEBREW_MONTHS[monthOnly[1]]!;
    const year = month < today.getMonth() + 1 ? today.getFullYear() + 1 : today.getFullYear();
    const days: Date[] = [];
    for (let d = new Date(year, month - 1, 1); d.getMonth() === month - 1; d = addDays(d, 1)) if (d > today) days.push(d);
    return {
      status: 'ambiguous',
      range: true,
      message: `חודש ${monthOnly[1]} — הצע את הימים הפנויים הראשונים בו.`,
      candidates: days.map(describe),
    };
  }

  // --- Vague expressions ---
  if (/^(בקרוב|מתישהו|בהמשך|לא יודע|נראה)$/.test(expr)) {
    return {
      status: 'unrecognized',
      message: 'ביטוי עמום מדי — שאל את הלקוח לאיזה יום או תאריך הוא מתכוון.',
    };
  }

  // --- Weekday names, with optional יום/ב prefix and הבא/הקרוב suffix ---
  const weekdayMatch = expr.match(
    /^(?:[בל]?יום\s+)?[בל]?(ראשון|שני|שלישי|רביעי|חמישי|שישי|שבת)(?:\s+(הבא|הקרוב))?$/,
  );
  if (weekdayMatch?.[1]) {
    const target = DAY_NAMES.indexOf(weekdayMatch[1]);
    const modifier = weekdayMatch[2];
    const daysUntilNearest = (target - today.getDay() + 7) % 7 || 7; // never today
    const nearest = addDays(today, daysUntilNearest);

    if (modifier === 'הבא') {
      // Next-calendar-week convention (Sunday-start week, like the temporal block).
      const nextWeekOccurrence = addDays(today, -today.getDay() + 7 + target);
      if (toYmd(nextWeekOccurrence) === toYmd(nearest))
        return wrapResult(resolved(nearest));
      return wrapResult(
        resolved(
          nextWeekOccurrence,
          `"${weekdayMatch[1]} הבא" פורש כ${DAY_NAMES[target]} של השבוע הבא. אם הלקוח התכוון ל${DAY_NAMES[target]} הקרוב (${describe(nearest).spoken}) — אשר איתו לפני שממשיכים.`,
        ),
      );
    }

    const sameDayNote =
      today.getDay() === target
        ? `היום הוא יום ${DAY_NAMES[target]} — פורש כ${DAY_NAMES[target]} הבא. אם הלקוח מתכוון להיום, אשר איתו במפורש.`
        : undefined;
    return wrapResult(resolved(nearest, sameDayNote));
  }

  // --- Explicit numeric dates: 26.7 / 26/7/2026 / 2026-07-26 ---
  const iso = expr.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (iso && iso[1] && iso[2] && iso[3]) {
    const d = new Date(Number(iso[1]), Number(iso[2]) - 1, Number(iso[3]));
    return wrapResult(resolved(d));
  }
  const numeric = expr.match(/^(\d{1,2})[./](\d{1,2})(?:[./](\d{2,4}))?$/);
  if (numeric && numeric[1] && numeric[2]) {
    const day = Number(numeric[1]);
    const month = Number(numeric[2]);
    if (month < 1 || month > 12 || day < 1 || day > 31) {
      return {
        status: 'unrecognized',
        message:
          'התאריך המספרי לא תקין (פורמט מקובל: יום.חודש, למשל 26.7) — בדוק עם הלקוח.',
      };
    }
    let year = numeric[3] ? Number(numeric[3]) : today.getFullYear();
    if (year < 100) year += 2000;
    if (!realDate(year, month, day)) {
      if (numeric[3] || !realDate(year + 1, month, day)) return noSuchDate(day, month);
      year += 1;
    }
    let d = new Date(year, month - 1, day);
    if (!numeric[3] && d < today) {
      if (!realDate(year + 1, month, day)) return noSuchDate(day, month);
      d = new Date(year + 1, month - 1, day);
      return wrapResult(
        resolved(
          d,
          'התאריך הזה כבר עבר השנה, אז פורש כשנה הבאה — כנראה לא מה שהלקוח התכוון. אשר איתו.',
        ),
      );
    }
    return wrapResult(resolved(d));
  }

  return {
    status: 'unrecognized',
    message:
      'לא זוהה ביטוי תאריך. שאל את הלקוח לאיזה יום או תאריך הוא מתכוון (למשל: "ראשון", "מחר", "26.7").',
  };
}

