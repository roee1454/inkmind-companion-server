import type { BotQuestion } from '../../../../domain/conversations/bot-question/bot-question.rules.js';
import { isStretch, timeRuns } from '../text.rules.js';

// BC-170: the choices of an open question (free slots, artists with their links, the customer's appointments) are
// woven into the phrased sentence instead of glued under it. The model writes the sentence; this code checks that
// every choice is in it, and a sentence that lost one is followed by the list as code writes it.

interface OfferedDay {
  weekday: string;
  /** "22.12", without a year. */
  date: string;
  times: string[];
  /** What the sentence must name: each time, or the two ends of a stretch of half hours. */
  required: string[];
}

export interface Include {
  /** What the phraser reads in `<include>`, one choice a line. */
  lines: string[];
  days: OfferedDay[];
  /** Links and names, as they must appear. */
  must: string[];
}

const SLOT = /^(?:יום )?(\S+) (\d{1,2}\.\d{1,2})((?:\.\d{4})?) ב־(\d{2}:\d{2})(?: בשביל (.+))?$/u;
const LINK = /:\s+(?=https?:)/u;

/** The choices of the question as the phraser gets them, or null for a question whose list only code can say. */
export function includeOf(q: BotQuestion | null): Include | null {
  if (!q?.options.length) return null;
  if (q.kind === 'choose_artist') return artists(q.options);
  if (q.kind === 'choose_slot' || q.kind === 'choose_target') return slots(q.options.map((o) => o.label), q.kind === 'choose_target');
  return null;
}

function artists(options: BotQuestion['options']): Include {
  const people = options.filter((o) => o.value !== 'any').map((o) => o.label.split(LINK) as [string, string?]);
  const first = (name: string) => name.split(' ')[0]!;
  const alone = (name: string) => people.filter(([other]) => first(other) === first(name)).length === 1;
  const short = (name: string) => (people.length > 1 && alone(name) ? first(name) : name);
  // "Whoever is free" is no line (BC-183): the model reads the lines out, and a customer with no preference says so.
  return {
    lines: people.map(([name, link]) => (link ? `${short(name)}: ${link}` : short(name))),
    days: [],
    must: people.flatMap(([name, link]) => [...(people.length > 1 ? [short(name)] : []), ...(link ? [link] : [])]),
  };
}

function slots(labels: readonly string[], each: boolean): Include | null {
  const parsed = labels.map((l) => SLOT.exec(l));
  if (parsed.some((m) => !m)) return null;
  const byDay = new Map<string, { weekday: string; date: string; year: string; times: string[] }>();
  for (const [, weekday, date, year, time] of parsed as RegExpExecArray[]) {
    const day = byDay.get(date!) ?? { weekday: weekday!, date: date!, year: year!, times: [] };
    byDay.set(date!, { ...day, times: [...day.times, time!] });
  }
  const days = [...byDay.values()].map((d) => ({ ...d, runs: timeRuns(d.times) }));
  const hours = (runs: string[][]) => {
    const stretches = runs.filter(isStretch).map((r) => `${r[0]}-${r.at(-1)}`);
    const single = runs.filter((r) => !isStretch(r)).flat().join(', ');
    return stretches.length ? `בין השעות ${stretches.join(' ו־')}${single ? `, בנוסף גם ${single}` : ''}` : single;
  };
  return {
    lines: each ? [...labels] : days.map((d) => `יום ${d.weekday} ${d.date}${d.year}: ${hours(d.runs)}`),
    days: days.map(({ weekday, date, times, runs }) => ({ weekday, date, times, required: runs.flatMap((r) => (isStretch(r) ? [r[0]!, r.at(-1)!] : r)) })),
    must: parsed.flatMap((m) => (m![5] ? [m![5]] : [])),
  };
}

const says = (text: string, time: string): boolean => {
  const [h, mm] = time.split(':') as [string, string];
  return new RegExp(`(?<![\\d:.])0?${Number(h)}${mm === '00' ? '(?::00)?' : `:${mm}`}(?![\\d:%]|[./]\\d)`, 'u').test(text);
};

interface Mark {
  at: number;
  end: number;
  day: number;
}

/** Where the text names each day: by its date, or by its weekday when no other offered day shares it. */
function marksOf(text: string, days: readonly OfferedDay[]): Mark[] {
  return days
    .flatMap((d, day) => {
      const date = `(?<![\\d.:/])${d.date.replace('.', '[./]')}(?!\\d)`;
      const weekday = days.filter((o) => o.weekday === d.weekday).length === 1 ? `|(?<!\\p{L})[ולבמש]{0,2}ה?${d.weekday}(?!\\p{L})` : '';
      return [...text.matchAll(new RegExp(`${date}${weekday}`, 'gu'))].map((m) => ({ at: m.index, end: m.index + m[0].length, day }));
    })
    .sort((a, b) => a.at - b.at);
}

/** What the text says about each day: from its name to the next day's, or the other way round in "ב־10:00 ביום שלישי". */
function textByDay(text: string, days: readonly OfferedDay[]): string[] {
  const out = days.map(() => '');
  const runs: Mark[] = [];
  for (const m of marksOf(text, days)) {
    const last = runs.at(-1);
    if (last?.day === m.day) last.end = m.end;
    else runs.push({ ...m });
  }
  const firstTime = text.search(/\d{1,2}:\d{2}/u);
  const timeFirst = runs.length > 0 && firstTime >= 0 && firstTime < runs[0]!.at;
  runs.forEach((r, i) => {
    out[r.day] += ` ${timeFirst ? text.slice(runs[i - 1]?.end ?? 0, r.end) : text.slice(r.at, runs[i + 1]?.at ?? text.length)}`;
  });
  return out;
}

export interface IncludeVerdict {
  /** A choice is not in the text: the list goes out after it. */
  missing: boolean;
  /** An hour said on a day it is not free on ("רביעי ב־10:00"): the text is not sent. */
  wrong: string | null;
}

/** "ב־11:00 תפוס" says no to an hour, so it is not one offered on the day beside it (BC-184). */
const TURNED_DOWN = /(?<![\d:])(?:ב[־-]?)?\d{1,2}:\d{2}(?= (?:כבר )?(?:תפוס|לא פנוי)(?!\p{L}))/gu;

/** Whether the phrased text holds every choice. `asked` is the customer's last message: a day they named needs no repeating. */
export function checkIncluded(phrased: string, inc: Include, asked = ''): IncludeVerdict {
  const text = phrased.replace(TURNED_DOWN, '');
  const links = inc.must.some((m) => !text.includes(m));
  if (inc.days.length <= 1) {
    const [day] = inc.days;
    const lost = day && ((!marksOf(text, inc.days).length && !marksOf(asked, inc.days).length) || day.required.some((t) => !says(text, t)));
    return { missing: links || Boolean(lost), wrong: null };
  }
  const parts = textByDay(text, inc.days);
  const elsewhere = new Set(inc.days.flatMap((d) => d.times));
  let wrong: string | null = null;
  parts.forEach((part, i) => {
    for (const [time] of part.matchAll(/(?<![\d:])\d{1,2}:\d{2}/gu)) {
      const t = time.padStart(5, '0');
      if (!inc.days[i]!.times.includes(t) && elsewhere.has(t)) wrong ??= `${inc.days[i]!.weekday} ב־${time}`;
    }
  });
  return { missing: links || inc.days.some((d, i) => d.required.some((t) => !says(parts[i]!, t))), wrong };
}
