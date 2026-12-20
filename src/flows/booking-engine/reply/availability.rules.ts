import { asksBack, type Probe } from '../slots/probe.rules.js';
import { dayLabel } from '../turn/request.rules.js';
import type { ReplyPart } from './reply.rules.js';
import { slotVars } from './text.rules.js';

// The reply to a calendar question asked before the slot stage (BC-085): free or taken, said from the calendar,
// first in the message. Never "I reserved it", never "I'll check with the studio" (Roee, 2026-12-20).

const PROBLEM: Record<string, string> = {
  past: 'המועד כבר עבר',
  same_day: 'אי אפשר לקבוע לאותו יום, רק ממחר והלאה',
  beyond_horizon: 'המועד רחוק מדי',
  closed: 'הסטודיו סגור במועד הזה',
  outside_hours: 'זה מחוץ לשעות העבודה של המקעקע',
  artist_unknown: 'המועד לא מתאים',
  taken: 'המועד תפוס',
};

const when = (d: Date) => {
  const v = slotVars(d);
  return `יום ${v.weekday} ${v.date} ב־${v.time}`;
};
const at = (artist: string | null) => (artist ? ` אצל ${artist}` : '');
const hhmm = (d: Date) => slotVars(d).time;
const days = (dates: Date[]) => [...new Set(dates.map((d) => dayLabel(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`)))];
const LATER = 'את המועד עצמו קובעים אחרי שהמקעקע רואה את פרטי הקעקוע ונותן הערכה של משך; אז הוא יוצע שוב.';

/** The facts the phraser may say about the calendar question. */
export function availabilityFacts(p: Probe): string[] {
  switch (p.kind) {
    case 'free':
      return [`בדקתי ביומן: ${when(p.start)} פנוי${at(p.artist)}`, LATER];
    case 'taken': {
      const why = p.check.problem === 'beyond_horizon' && p.check.lastDay ? `אפשר לקבוע רק עד ${p.check.lastDay}` : PROBLEM[p.check.problem ?? 'taken']!;
      const near = p.check.alternatives.length ? [`מועדים פנויים קרובים: ${p.check.alternatives.map(when).join('; ')}`] : [];
      return [`בדקתי ביומן: ${when(p.start)} לא פנוי${at(p.artist)} (${why})`, ...near, LATER];
    }
    case 'day_open':
      return [`בדקתי ביומן: ביום ${dayLabel(p.date)} יש מקום`, ...(p.partFull ? ['בחלק היום שהלקוח ביקש אין מקום, רק בשעות אחרות של אותו יום'] : []), 'לשאול באיזו שעה נוח לו ביום הזה, בלי לפרט שעות'];
    case 'hours':
      return [...p.days.map((d) => `השעות הפנויות ביום ${dayLabel(d.date)}: ${d.windows.map((w) => `${hhmm(w.from)}-${hhmm(w.to)}`).join(', ')}`), 'לפרט את השעות כמו שהן, ולשאול איזו שעה נוחה לו'];
    case 'days': {
      const n = p.note;
      const full = n?.kind === 'day_full' ? [`ביום שהלקוח ביקש${n.day ? ` (${n.day})` : ''} אין מקום${n.note ? `: ${n.note}` : ''}`] : n?.kind === 'part_full' ? [`בחלק היום שהלקוח ביקש אין מקום (${n.day})`] : [];
      const open = p.offered.length ? [`ימים עם מקום פנוי: ${days(p.offered).join(', ')}`, 'לשאול איזה יום ובאיזו שעה נוח לו'] : ['אין מקום פנוי בימים הקרובים', 'לשאול אם יום אחר מתאים לו'];
      return [...full, ...open];
    }
    case 'which_day':
      return ['הלקוח אמר שעה בלי יום: לשאול לאיזה יום'];
    case 'unclear':
      return [p.said ? `התאריך ${p.said} לא קיים` : 'לא ברור על איזה מועד הלקוח שאל', 'לשאול בקצרה איזה יום ושעה'];
    case 'mismatch':
      return ['היומן של המקעקע לא ברור לגבי המועד הזה', 'להגיד שאתה מוודא את זה מול הסטודיו ומישהו יחזור אליו כאן. לא להגיד פנוי ולא תפוס'];
  }
}

/** What staff are asked when the calendars disagree (the explanation every handoff carries). */
export function mismatchQuestion(p: Extract<Probe, { kind: 'mismatch' }>): string {
  const time = p.start ? when(p.start) : `יום ${dayLabel(p.date)}`;
  const why = p.why === 'unreadable' ? 'היומן בגוגל לא נקרא' : 'ביומן בגוגל יש אירוע של הסטודיו בלי תור במערכת';
  return `הלקוח שאל אם ${time} פנוי${at(p.artist)}, והיומן בגוגל והמערכת לא מסכימים (${why}). צריך לבדוק ולענות לו.`;
}

/**
 * The answer goes first. When it asks back (which hour, which day) it is the one question of the message; otherwise the
 * turn's own reply follows, and a turn that found nothing else to say goes on to what the request still needs.
 */
export function withAvailability(parts: ReplyPart[], probe: Probe | null | undefined, opts: { faqAnswer: string | null; missing: string[] }): ReplyPart[] {
  if (!probe) return parts;
  const lead = { kind: 'say' as const, what: 'availability_answer' as const, facts: availabilityFacts(probe) };
  const keep = parts.filter((p) => !(p.kind === 'say' && p.what === 'ask_again'));
  if (asksBack(probe)) return [lead, ...keep.filter((p) => (p.kind === 'say' && p.what === 'answer_question') || (p.kind === 'fixed' && p.text === opts.faqAnswer))];
  if (keep.length < parts.length && opts.missing.length) lead.facts.push(`אחרי התשובה, לשאול על מה שחסר בבקשה: ${opts.missing.join(', ')}`);
  return [lead, ...keep];
}
