import type { BotQuestion } from '../../../domain/conversations/bot-question/bot-question.rules.js';

const HEBREW_DAYS = ['ראשון', 'שני', 'שלישי', 'רביעי', 'חמישי', 'שישי', 'שבת'];
export const KIND_LABEL = { consultation: 'פגישת ייעוץ', session: 'קעקוע', touch_up: 'טאצ\'אפ' } as const;

/**
 * Fills `{name}` placeholders of a studio text. A placeholder with no value is left out with the
 * space before it, so an edited text with an unknown name never shows braces to a customer.
 */
export function fillText(template: string, vars: Record<string, string>): string {
  return template
    .replace(/\s?\{(\w+)\}/gu, (match, name: string) => (name in vars ? match.replace(`{${name}}`, vars[name]!) : ''))
    .trim();
}

/** "12.1", with the year when it is not this year ("12.1.2027", B-42). */
export function dayMonth(d: Date, now = new Date()): string {
  return `${d.getDate()}.${d.getMonth() + 1}${d.getFullYear() === now.getFullYear() ? '' : `.${d.getFullYear()}`}`;
}

/** The date placeholders of a slot, in studio time (the process runs in the studio timezone). */
export function slotVars(start: Date): { weekday: string; date: string; time: string } {
  return {
    weekday: HEBREW_DAYS[start.getDay()]!,
    date: dayMonth(start),
    time: `${String(start.getHours()).padStart(2, '0')}:${String(start.getMinutes()).padStart(2, '0')}`,
  };
}

/** "א, ב או ג": Hebrew joins the last item with "או". */
export function orList(items: readonly string[]): string {
  if (items.length <= 1) return items[0] ?? '';
  return `${items.slice(0, -1).join(', ')} או ${items[items.length - 1]}`;
}

/**
 * The choices of an open question, said in a sentence the way a person writes them, never as a numbered
 * list (Roee, 2026-12-14). Rendered by code so every choice in `botQuestion` is named; the customer answers
 * in words (or still by number) and `quickAnswer` reads it. Choices the phrased text already names
 * (consultation or tattoo, cancel or move) are not repeated.
 */
export function renderOptions(q: BotQuestion | null): string | null {
  if (!q?.options.length) return null;
  switch (q.kind) {
    case 'choose_kind':
    case 'cancel_or_move':
      return null;
    case 'choose_artist': {
      const people = q.options.filter((o) => o.value !== 'any').map((o) => o.label);
      const any = q.options.some((o) => o.value === 'any');
      if (people.length === 1) {
        const [name, link] = people[0]!.split(/:\s+(?=https?:)/u);
        return link ? `העבודות של ${name}: ${link}` : null;
      }
      return `המקעקעים בסטודיו: ${orList(people)}${any ? '. ואם לא משנה לך, אקבע אצל מי שפנוי.' : ''}`;
    }
    case 'choose_slot':
      return slotSentence(q.options.map((o) => o.label));
    case 'choose_target':
      return `התורים שלך: ${orList(q.options.map((o) => o.label))}`;
    default:
      return orList(q.options.map((o) => o.label));
  }
}

/** A name the customer wrote is said back only when it looks like one: the text around it is sent as written. */
const NAME = /^\p{L}[\p{L}'’\-]{1,14}(?: \p{L}[\p{L}'’\-]{1,14})?$/u;

/** BC-183, the owner's words: no such artist, and who does work here with their links. */
export function unknownArtistText(asked: string | null, q: BotQuestion): string {
  const people = q.options.filter((o) => o.value !== 'any').map((o) => o.label);
  const name = asked?.trim() ?? '';
  const who = people.length > 1 ? 'הנה המקעקעים שכרגע עובדים אצלנו' : 'הנה מי שכרגע עובד אצלנו';
  return [`אין לנו ${NAME.test(name) ? name : 'מקעקע בשם הזה'} בסטודיו, ${who}:`, ...people].join('\n');
}

const toMinutes = (hhmm: string) => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3));

/** The times in order, starts half an hour apart together. */
export function timeRuns(times: readonly string[]): string[][] {
  const runs: string[][] = [];
  for (const t of [...times].sort()) {
    const run = runs.at(-1);
    if (run && toMinutes(t) - toMinutes(run.at(-1)!) === 30) run.push(t);
    else runs.push([t]);
  }
  return runs;
}

/** "בין השעות 10:00-12:00": three or more starts half an hour apart are said as a stretch. */
export const isStretch = (run: readonly string[]): boolean => run.length >= 3;

/** "בין השעות 10:00-12:00, בנוסף גם ב־16:00" (the owner's words, BC-183), or "ב־10:00 או ב־14:00" with no stretch. */
export function timesSentence(times: readonly string[]): string {
  const runs = timeRuns(times);
  const stretches = runs.filter(isStretch).map((r) => `${r[0]}-${r.at(-1)}`);
  const single = runs.filter((r) => !isStretch(r)).flat().map((t) => `ב־${t}`);
  if (!stretches.length) return orList(single);
  return `בין השעות ${stretches.join(' ו־')}${single.length ? `, בנוסף גם ${orList(single)}` : ''}`;
}

/** "יש מקום ביום שלישי 22.12 בין השעות 10:00-12:00, בנוסף גם ב־16:00": times of the same day share the day. */
function slotSentence(labels: readonly string[]): string {
  const byDay = new Map<string, string[]>();
  for (const label of labels) {
    const m = /^(.*) ב־(\d{2}:\d{2})$/u.exec(label);
    const [day, time] = m ? [m[1]!, m[2]!] : [label, ''];
    byDay.set(day, [...(byDay.get(day) ?? []), time]);
  }
  const days = [...byDay].map(([day, times]) => (times.every(Boolean) ? `${day.replace(/^יום /u, 'ביום ')} ${timesSentence(times)}` : day));
  return days.length === 1 ? `יש מקום ${days[0]}` : `יש מקום:\n${days.join('\n')}`;
}

/** B-28: the person a customer books for, as the bot says it back: "הבן שלי" becomes "הבן שלך"; a name stays. */
export function yourWords(participant: string): string {
  return participant.trim().replace(/(^|\s)שלי(?=$|\s|[.,!?])/gu, '$1שלך');
}

/** A23: the same words the old lifecycle sent at the end of a project, with the studio's links. */
export function reviewText(r: { studioName: string; googleReviewLink: string | null; easyReviewLink: string | null }): string {
  return [
    `תודה רבה שבחרת ב${r.studioName}! ✨`,
    'אשמח מאוד לשמוע איך היה, ולחוות דעת שתעזור לסטודיו להגיע ללקוחות חדשים.',
    ...(r.googleReviewLink ? [`לחוות דעת בגוגל: ${r.googleReviewLink}`] : []),
    ...(r.easyReviewLink ? [`ובאיזי: ${r.easyReviewLink}`] : []),
    '',
    'תודה על הזמן והפרגון, מחכה לראות אותך שוב 🖤',
  ].join('\n');
}

/** The placeholders of the studio texts about an appointment. */
export function appointmentVars(a: { kind: keyof typeof KIND_LABEL; start: Date; artistName: string | null; deposit: number | null }): Record<string, string> {
  return {
    ...slotVars(a.start),
    kind: KIND_LABEL[a.kind],
    artist: a.artistName ?? '',
    ...(a.deposit === null ? {} : { deposit: `${a.deposit} ₪` }),
  };
}

/** BC-188: the customer did not come, said without a reproach. */
export function noShowText(start: Date, now = new Date()): string {
  const v = slotVars(start);
  const day = start.toDateString() === now.toDateString() ? 'היום' : `ביום ${v.weekday} ${v.date}`;
  return `לא הגעת לתור שלך ${day} ב־${v.time}. רוצה לקבוע מועד חדש?`;
}
