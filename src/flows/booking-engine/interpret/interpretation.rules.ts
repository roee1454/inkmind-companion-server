import { z } from 'zod';
import { TATTOO_STYLES } from '../../../domain/booking-requests/booking-requests.rules.js';
import { SAID_SOURCES } from '../../../domain/customers/intake/source.rules.js';

// What the interpreter may say about a customer's message (docs/bot-spec README: the model only
// interprets free text; the engine decides). Nothing here moves a machine by itself.

export const INTENTS = [
  'book',
  'choose_kind',
  'choose_artist',
  'give_details',
  'propose_slot',
  'choose_option',
  'confirm',
  'decline',
  'change_slot',
  'other_artist',
  'accept_consultation',
  'cancel',
  'reschedule',
  'paid',
  'signed',
  'cant_come',
  'waitlist',
  'leave_waitlist',
  'faq',
  'question',
  /** What a tattoo would cost, theirs or in general: the way to an estimate is its details (BC-180). */
  'ask_price',
  'wants_human',
  'medical',
  /** Unhappy with work or service already done, a refund, a threat (live test E1). */
  'complaint',
  /** The customer says or shows they are under 18 (E3). */
  'minor',
  /** A hateful, racist or violent design or message (E4), or abuse aimed at the studio: the bot blacklists the customer (BC-102). */
  'offensive',
  /** "Am I talking to a bot?", "who is this?" (D3). */
  'about_bot',
  /** Someone else fills the health form (B-74), or a group the bot does not book; one other person is `participant` (B-28). */
  'other_person',
  /** "When is there room?" with no time named: the earliest days are offered (B-33). */
  'ask_availability',
  /** Asks about something already in progress: approval, the estimate, the payment, their place. */
  'status',
  /** Bargains or objects to a price: answered from the facts, never a discount. */
  'haggle',
  /** "רגע אני בודקת": the open question stays open. */
  'hold_on',
  /** "לא לא טעות": takes back what they just said; nothing changes. */
  'undo',
  /** Politely drops the open booking ("לא אז עזוב, תודה"). */
  'withdraw',
  /** Thanks or closes the conversation, with nothing else. */
  'thanks',
  'greeting',
  'other',
] as const;
export type Intent = (typeof INTENTS)[number];

export const interpretationSchema = z.object({
  intent: z.enum(INTENTS),
  /** Low makes the engine ask again; three low in a row hand the conversation to staff (X9). */
  confidence: z.enum(['high', 'low']),
  kind: z.enum(['consultation', 'session']).nullable(),
  /** The artist's name as written, or null. */
  artist: z.string().nullable(),
  /** The number the customer picked from the last numbered list, or null. */
  option: z.number().int().positive().nullable(),
  description: z.string().nullable(),
  placement: z.string().nullable(),
  /** Centimetres, or the customer's own words for it ("כף יד", "3 אינץ'"). */
  size: z.union([z.number().positive(), z.string().min(1).max(60)]).nullable(),
  bigPiece: z.boolean(),
  /**
   * BC-096: the day and hour the customer means, read by the model from their words, in the fixed form
   * `readSlotWords` parses ("2026-12-31 14:00", "2027-01-11..2027-01-31 evening", "earliest").
   */
  slotText: z.string().nullable(),
  /**
   * The customer asks about the calendar, beside whatever else the message does: whether a time is free ("is_free":
   * "זמינים בשלישי?", "יש מקום ב־14?") or which hours are free ("free_hours": "באילו שעות הוא פנוי בשלישי?"). Code answers it.
   */
  availability: z.enum(['is_free', 'free_hours']).nullable(),
  /** For a question: the question in a few words. */
  question: z.string().nullable(),
  /** The number of the studio FAQ entry that answers the question, or null when none does (X6). */
  faq: z.number().int().positive().nullable(),
  /** More FAQ entries the same message asks about (a message may ask several things). */
  otherFaqs: z.array(z.number().int().positive()),
  /** Another question of the same message that no FAQ entry answers, in a few words, or null. */
  otherQuestion: z.string().nullable(),
  /** B-28: the one other person the tattoo is for, in the customer's words ("הבן שלי", "נועה"), or null. */
  participant: z.string().min(1).max(60).nullable(),
  /** B-28: the customer wants a tattoo too, besides the participant ("אני והחברה שלי"). */
  withSelf: z.boolean(),
  /** From the customer's own first-person Hebrew, never from a name; the phraser addresses them by it. */
  gender: z.enum(['female', 'male']).nullable(),
  /** BC-103: the style of the piece when the customer names or plainly describes one; never guessed from the subject. */
  style: z.enum(TATTOO_STYLES).nullable(),
  /** BC-103: how the customer says they found the studio ("ראיתי אתכם בטיקטוק", "חברה המליצה"), or null. */
  source: z.enum(SAID_SOURCES).nullable(),
});
export type Interpretation = z.infer<typeof interpretationSchema>;

/** What the interpreter gives back when the model fails: nothing understood, ask again. */
export const NOT_UNDERSTOOD: Interpretation = {
  intent: 'other',
  confidence: 'low',
  kind: null,
  artist: null,
  option: null,
  description: null,
  placement: null,
  size: null,
  bigPiece: false,
  slotText: null,
  availability: null,
  question: null,
  faq: null,
  otherFaqs: [],
  otherQuestion: null,
  participant: null,
  withSelf: false,
  gender: null,
  style: null,
  source: null,
};

/** One line of the conversation as the models read it. */
export interface ChatLine {
  from: 'customer' | 'bot' | 'staff';
  text: string;
  /** When it was sent. */
  at?: Date;
  /** Who of the staff wrote it, so "אצלי" is read as that artist (BC-180). */
  staffName?: string;
  /** BC-087: staff's answer to a question the bot parked: said beside the booking, not staff taking over. */
  aside?: boolean;
}

/** Who spoke last, not counting staff's answers to parked questions (BC-087): the line the customer answers. */
export function lastSpeaker(lines: readonly ChatLine[] | undefined): ChatLine['from'] | null {
  return lines?.findLast((l) => !l.aside)?.from ?? null;
}

/** Everything the interpreter reads besides the message (prompts/interpreter.md, "What you get"). */
export interface InterpreterContext {
  /** Today and the conversation's language (prompts/base.rules.ts): sent with the instructions of the call. */
  base: string;
  /** BC-120: the studio's own context as a block (prompts/base.rules.ts), or null when the studio wrote none. */
  studioContext: string | null;
  /** "יום שלישי 15.12.2026 23:10", studio time. */
  now: string;
  /** BC-094: today and the coming days with their weekdays, to look a date up in. */
  calendar: string[];
  /** What the bot asked last and waits for, in plain English (interpret/context.rules.ts). */
  waitingFor: string;
  /** The choices the bot offered, in order. */
  options: string[];
  /** The open booking request as it stands, one fact a line, or empty. */
  request: string[];
  /** The customer's live appointments, one a line. */
  appointments: string[];
  /** Deposit, health form and waiting list, one a line. */
  status: string[];
  artists: string[];
  /** The studio's FAQ questions, numbered from 1 in this order. */
  faqs: string[];
  /** The last messages, oldest first, without the new one. */
  conversation: ChatLine[];
  /** Files that came with the message. */
  attachments: number;
}

const WHO: Record<ChatLine['from'], string> = { customer: 'לקוח', bot: 'בוט', staff: 'צוות' };

/** "[23.12 14:05] " before a line of the conversation, so "מחר" said two days ago is read from then (BC-097). */
export function sentAt(at: Date | undefined): string {
  if (!at) return '';
  const two = (n: number) => String(n).padStart(2, '0');
  return `[${at.getDate()}.${at.getMonth() + 1} ${two(at.getHours())}:${two(at.getMinutes())}] `;
}

/** Customer text may hold tags of its own; it never closes a data block (X1). */
export function escapeText(text: string): string {
  return text.replace(/&/gu, '&amp;').replace(/</gu, '&lt;').replace(/>/gu, '&gt;');
}

const block = (tag: string, body: string) => `<${tag}>\n${body}\n</${tag}>`;
const numbered = (items: readonly string[]) => items.map((o, i) => `${i + 1}. ${escapeText(o)}`).join('\n');

/** The user message of the interpreter: the data blocks, then the new message. */
export function buildInterpreterInput(message: string, ctx: InterpreterContext): string {
  const parts = [
    block('now', ctx.now),
    block('calendar', ctx.calendar.join('\n')),
    block('waiting_for', ctx.waitingFor),
    ctx.options.length ? block('options', numbered(ctx.options)) : '',
    ctx.request.length ? block('request', ctx.request.map(escapeText).join('\n')) : '',
    ctx.appointments.length ? block('appointments', ctx.appointments.join('\n')) : '',
    ctx.status.length ? block('status', ctx.status.join('\n')) : '',
    ctx.artists.length ? block('artists', ctx.artists.map(escapeText).join('\n')) : '',
    ctx.faqs.length ? block('faq', numbered(ctx.faqs)) : '',
    ctx.conversation.length ? block('conversation', ctx.conversation.map((l) => `${sentAt(l.at)}${WHO[l.from]}: ${escapeText(l.text.slice(0, 400))}`).join('\n')) : '',
    ctx.attachments ? block('attachments', `${ctx.attachments} ${ctx.attachments === 1 ? 'file' : 'files'} (photo or document)`) : '',
    block('message', escapeText(message)),
  ];
  return parts.filter(Boolean).join('\n\n');
}
