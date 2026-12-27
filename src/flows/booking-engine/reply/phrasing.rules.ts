import { sentAt } from '../interpret/interpretation.rules.js';
import { z } from 'zod';
import { escapeText, type ChatLine } from '../interpret/interpretation.rules.js';
import type { ReplyPart } from './reply.rules.js';
import { SAY_INSTRUCTIONS } from './wording/goals.rules.js';
import { PHRASER_TOPICS } from '../../../domain/conversations/parked-questions/parked-questions.rules.js';

const HEBREW_DAYS = ['ראשון', 'שני', 'שלישי', 'רביעי', 'חמישי', 'שישי', 'שבת'];

/** A question the phraser told the customer the studio will get back to them on (BC-087): what staff must answer. */
export const parkedMarkSchema = z.object({ question: z.string(), topic: z.enum(PHRASER_TOPICS) });
export type ParkedMark = z.infer<typeof parkedMarkSchema>;

/** The phraser's answer (prompts/phraser.md, "הפלט"): its messages in order, and the questions it passed to staff (at most two). */
export const phraserOutputSchema = z.object({
  messages: z.array(z.string()),
  parked: z.array(parkedMarkSchema).max(2).nullable(),
});
export type PhraserOutput = z.infer<typeof phraserOutputSchema>;

/** One line of the conversation, as the phraser reads it. */
export type PhraserTurn = ChatLine;

const WHO: Record<ChatLine['from'], string> = { customer: 'לקוח', bot: 'אתה', staff: 'צוות' };

export interface PhraserInput {
  customerName: string | null;
  /** From the customer's own Hebrew (the interpreter), never guessed from the name. */
  gender: 'female' | 'male' | null;
  firstReply: boolean;
  history: readonly ChatLine[];
  /** BC-097: the booking as it stands after this turn, one fact a line. */
  booking?: readonly string[];
  /** BC-184: conversations that show how to say what this reply has to say (`examplesFor`). */
  examples?: readonly string[];
}

/** A line the phraser copies as it is: its links keep their `&`. */
const tagSafe = (line: string) => line.replace(/</gu, '&lt;').replace(/>/gu, '&gt;');

/** The user message of the phraser: the conversation, who the customer is, the goals with their facts, and what code adds. */
export function buildPhraserInput(parts: readonly ReplyPart[], input: PhraserInput): string {
  const says = parts.flatMap((p) => (p.kind === 'say' ? [p] : []));
  const include = parts.flatMap((p) => (p.kind === 'include' ? p.include.lines : []));
  const appended = parts.flatMap((p) => (p.kind === 'fixed' ? [p.text] : []));
  const goals = says
    .map((p, i) => `<goal n="${i + 1}">\n${SAY_INSTRUCTIONS[p.what]}${p.facts.length ? `\n<facts>\n${p.facts.map(escapeText).join('\n')}\n</facts>` : ''}\n</goal>`)
    .join('\n');
  const who = input.gender === 'female' ? 'אישה' : input.gender === 'male' ? 'גבר' : 'לא ידוע אם אישה או גבר';
  const opening = input.firstReply ? 'זו התשובה הראשונה בשיחה. "ברוך הבא לINKMIND קעקועים" כבר נשלח לפניה, אז בלי שלום: ישר לעניין.' : 'השיחה כבר באמצע, בלי שלום.';
  return [
    input.examples?.length ? `<examples>\n${input.examples.join('\n')}\n</examples>` : '',
    input.history.length ? `<conversation>\n${input.history.map((h) => `${sentAt(h.at)}${WHO[h.from]}: ${escapeText(h.text.slice(0, 400))}`).join('\n')}\n</conversation>` : '',
    input.booking?.length ? `<booking>\n${input.booking.map(escapeText).join('\n')}\n</booking>` : '',
    `<customer>\nשם: ${input.customerName ? escapeText(input.customerName) : 'לא ידוע'}\n${who}\n${opening}\n</customer>`,
    `<goals>\n${goals}\n</goals>`,
    include.length ? `<include>\n${include.map(tagSafe).join('\n')}\n</include>` : '',
    appended.length ? `<appended>\n${appended.map(escapeText).join('\n\n')}\n</appended>` : '',
  ]
    .filter(Boolean)
    .join('\n\n');
}

/** "ראשון, שני 10:00-19:00; שישי 09:00-14:00", an artist's work hours for the `ask_slot` facts. */
export function formatWorkHours(windows: readonly { dayOfWeek: number; startTime: string; endTime: string }[]): string | null {
  if (!windows.length) return null;
  const byHours = new Map<string, number[]>();
  for (const w of windows) {
    const key = `${w.startTime}-${w.endTime}`;
    byHours.set(key, [...(byHours.get(key) ?? []), w.dayOfWeek]);
  }
  return [...byHours.entries()].map(([hours, days]) => `${days.map((d) => HEBREW_DAYS[d]).join(', ')} ${hours}`).join('; ');
}

type WorkWindow = { dayOfWeek: number; startTime: string; endTime: string };

/** The studio's hours from its artists': for each day, the earliest start to the latest end. */
export function mergeWorkHours(lists: readonly (readonly WorkWindow[])[]): WorkWindow[] {
  const byDay = new Map<number, WorkWindow>();
  for (const w of lists.flat()) {
    const d = byDay.get(w.dayOfWeek);
    byDay.set(w.dayOfWeek, d ? { dayOfWeek: w.dayOfWeek, startTime: d.startTime < w.startTime ? d.startTime : w.startTime, endTime: d.endTime > w.endTime ? d.endTime : w.endTime } : { ...w });
  }
  return [...byDay.values()].sort((a, b) => a.dayOfWeek - b.dayOfWeek);
}
