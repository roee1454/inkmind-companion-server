import { z } from 'zod';

/** What the bot can be waiting for an answer to. A `choose_*` question has numbered options; the others are yes or no. */
export const BOT_QUESTION_KINDS = [
  'choose_kind',
  'choose_artist',
  'choose_slot',
  /** After "it is expensive": would they like to set an appointment? No day is named (BC-183). */
  'want_slot',
  'choose_target',
  'confirm_slot',
  'confirm_cancel',
  'artist_return',
  /** "I can't make it": cancel or move? (A12) */
  'cancel_or_move',
  /** A customer with an open project: book its next session? (R4) */
  'next_session',
  /** A freed slot offered from the waitlist: take it? (W3) */
  'waitlist_offer',
  /** A customer back after their request was abandoned: continue from the earlier choices? (R50) */
  'resume_request',
  /** Staff gave the appointment to another artist: does it suit the customer? (BC-199) */
  'artist_change',
] as const;

export const botQuestionSchema = z.object({
  kind: z.enum(BOT_QUESTION_KINDS),
  /** The entity the question is about (the request whose slot, the appointment to cancel). Null for a `choose_target` list, whose options are the targets. */
  target: z
    .object({ entity: z.enum(['booking_request', 'appointment', 'waitlist_entry', 'project']), id: z.string().min(1) })
    .nullable(),
  /** In the order shown to the customer: option 1 first. `value` is what choosing it means (a kind, a staff id, an ISO start, `entity:id`). */
  options: z.array(z.object({ label: z.string().min(1), value: z.string().min(1) })).max(9),
  /** For `choose_target`: what the customer asked to do to the one they pick. */
  purpose: z.enum(['cancel', 'reschedule']).optional(),
  /** BC-175, for `choose_target`: the change to the tattoo that waits for which appointment it is about. */
  change: z
    .object({
      details: z.object({ description: z.string(), placement: z.string(), size: z.union([z.number(), z.string()]) }).partial(),
      bigPiece: z.boolean(),
      said: z.string().nullable(),
    })
    .optional(),
  /** For a `choose_slot` list after a taken slot, and a `want_slot` that came after it: the slot the customer asked for, for the waitlist (R35, R36). */
  wanted: z.iso.datetime().optional(),
  /** The time already talked about, checked once they answer: the new one of a move, or the day offered before a `want_slot`. */
  slotText: z.string().optional(),
  askedAt: z.iso.datetime(),
});

export type BotQuestion = z.infer<typeof botQuestionSchema>;
export type BotQuestionKind = BotQuestion['kind'];

/** A stored question that no longer parses is treated as no question, never as an error in the customer's turn. */
export function readBotQuestion(json: unknown): BotQuestion | null {
  const parsed = botQuestionSchema.safeParse(json);
  return parsed.success ? parsed.data : null;
}

export type QuickAnswer = { kind: 'option'; value: string; index: number } | { kind: 'yes' } | { kind: 'no' };

const YES = new Set(['כן', 'כן כן', 'כן בטח', 'בטח', 'סבבה', 'מעולה', 'אוקיי', 'אוקי', 'ok', 'okay', 'yes', 'yeah', 'yep', 'sure', 'יאללה', 'מאשר', 'מאשרת', 'נכון', '👍']);
/** Words that go with a yes ("כן, מתאים", "כן תודה") and are not a yes alone. */
const WITH_YES = new Set(['מתאים', 'סגור', 'בסדר', 'בבקשה', 'תודה']);
const NO = new Set(['לא', 'לא תודה', 'לא כרגע', 'ממש לא', 'אל', 'no', 'nope', 'no thanks', '👎']);
const WEEKDAYS = new Set(['ראשון', 'שני', 'שלישי', 'רביעי', 'חמישי']);
const ORDINALS: Record<string, number> = {
  ראשון: 1, ראשונה: 1, הראשון: 1, הראשונה: 1,
  שני: 2, שנייה: 2, שניה: 2, השני: 2, השנייה: 2, השניה: 2,
  שלישי: 3, שלישית: 3, השלישי: 3, השלישית: 3,
  רביעי: 4, רביעית: 4, הרביעי: 4, הרביעית: 4,
  חמישי: 5, חמישית: 5, החמישי: 5, החמישית: 5,
};

/**
 * A reply that is only an answer to the open question ("2", "אפשרות 2", "השנייה", "כן") is read here without the
 * model. Only a whole message that cannot mean anything else: anything longer or less certain goes to the
 * interpreter, which sees the same options and the conversation (research 2026-12-15, root cause 1).
 */
/** A yes in one word or a few ("כן נכון", "כן, מתאים"), with nothing else said. */
function isYes(t: string): boolean {
  if (YES.has(t)) return true;
  const words = t.split(/[\s,]+/u).filter(Boolean);
  return words.length <= 3 && words.some((w) => YES.has(w)) && words.every((w) => YES.has(w) || WITH_YES.has(w));
}

export function quickAnswer(question: BotQuestion | null, text: string): QuickAnswer | null {
  if (!question) return null;
  const t = text
    .trim()
    .toLowerCase()
    .replace(/[.!,?]+$/u, '')
    .replace(/^(?:אפשרות|מספר)\s*(?=\d$)/u, '')
    .trim();
  if (question.options.length === 1 && isYes(t)) return { kind: 'option', value: question.options[0]!.value, index: 1 };
  if (question.options.length) {
    // B-17: in a list of times "ראשון" and "שני" are weekdays, not "the first" and "the second" ("השנייה" still is).
    const ordinal = question.kind === 'choose_slot' && WEEKDAYS.has(t) ? undefined : ORDINALS[t];
    const n = /^\d$/u.test(t) ? Number(t) : (ordinal ?? byLabel(question, t));
    if (n === undefined || n < 1 || n > question.options.length) return null;
    return { kind: 'option', value: question.options[n - 1]!.value, index: n };
  }
  if (isYes(t)) return { kind: 'yes' };
  if (NO.has(t)) return { kind: 'no' };
  return null;
}

/**
 * The choice an answer names in words ("ישר לקעקוע", "רואי"): the one option whose label is the answer, or starts
 * with it as whole words. Never a few characters inside a label ("1.1" is not "21.12", B-16), and never for a list
 * of times, whose words the interpreter reads against the dates.
 */
function byLabel(question: BotQuestion, t: string): number | undefined {
  const norm = (s: string) => s.toLowerCase().replace(/[־-]/gu, ' ').replace(/\s+/gu, ' ').trim();
  const answer = norm(t);
  if (question.kind === 'choose_slot') {
    // A bare hour that only one offered time has ("12:30").
    const hour = /^(\d{1,2}):(\d{2})$/u.exec(answer);
    if (!hour) return undefined;
    const hhmm = `${hour[1]!.padStart(2, '0')}:${hour[2]}`;
    const hits = question.options.flatMap((o, i) => (o.label.endsWith(hhmm) ? [i + 1] : []));
    return hits.length === 1 ? hits[0] : undefined;
  }
  if (answer.length < 3) return undefined;
  const words = (s: string) => ` ${s} `;
  const hits = question.options.flatMap((o, i) => {
    const label = norm(o.label.replace(/:\s+https?:\/\/\S+$/u, ''));
    return words(label).includes(words(answer)) ? [i + 1] : [];
  });
  return hits.length === 1 ? hits[0] : undefined;
}
