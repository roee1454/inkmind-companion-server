// How a customer's messages reach the new engine (docs/bot-spec 06-control and README: bot levels).

/**
 * The customer's messages still waiting for an answer, read as one (X3); the files among them (photos,
 * documents) are passed on by id. `messages` are in the order they reached the server.
 *
 * B-15, B-59: a message is answered once a bot turn read it (`lastReadId`, the turn log's message) or staff
 * wrote after it. A bot message alone does not answer what came in while that turn was running, nor what
 * came in the same second (Meta's timestamps are whole seconds). Without a turn in view (old conversations),
 * any outbound message answers what is before it.
 */
export function pendingCustomerText(
  messages: readonly PendingInput[],
  lastReadId: string | null = null,
): { text: string; lastId: string; ids: string[]; mediaIds: string[]; unheard: number; unreadable: string[] } | null {
  const read = lastReadId ? messages.findIndex((m) => m.id === lastReadId) : -1;
  let answered = -1;
  messages.forEach((m, i) => {
    if (m.direction !== 'outbound') return;
    if (read === -1 || m.senderType === 'staff') answered = i;
  });
  answered = Math.max(answered, read);
  // B-94: a reaction (👍 on a bot message) is not an answer to anything; it is never read as a yes.
  const pending = messages.slice(answered + 1).filter((m) => m.direction === 'inbound' && m.type !== 'reaction');
  // BC-077: what WhatsApp does not let us read (an edit, a poll, an audio file) is never read as the customer's words.
  const unreadable = pending.filter(isUnreadable).map((m) => m.platformKind!);
  const readable = pending.filter((m) => !isUnreadable(m));
  const texts = readable.map(pendingLine).filter(Boolean);
  const mediaIds = readable.filter((m) => MEDIA_TYPES.has(m.type)).map((m) => m.id);
  // A voice note that could not be transcribed is still a message that waits for an answer (B-01).
  const unheard = readable.filter((m) => m.type === 'audio' && !m.body?.trim()).length;
  if (!texts.length && !mediaIds.length && !unheard && !unreadable.length) return null;
  return { text: texts.join('\n'), lastId: pending[pending.length - 1]!.id, ids: pending.map((m) => m.id), mediaIds, unheard, unreadable };
}

/**
 * BC-180: what there is to read when staff give the conversation back and nothing is unanswered: the stretch since the
 * last message a turn read, when staff wrote in it. The turn is logged on its last message, so it is read once.
 */
export function staffStretch(messages: readonly (PendingInput & { answered?: unknown })[], lastReadId: string | null): ReturnType<typeof pendingCustomerText> {
  const stretch = messages.slice(messages.findIndex((m) => m.id === lastReadId) + 1);
  if (!stretch.some((m) => m.senderType === 'staff' && !m.answered)) return null;
  const mediaIds = stretch.filter((m) => m.direction === 'inbound' && MEDIA_TYPES.has(m.type)).map((m) => m.id);
  return { text: '', lastId: stretch.at(-1)!.id, ids: [], mediaIds, unheard: 0, unreadable: [] };
}

/** Words whose day depends on when they were written. */
const DAY_WORDS = /היום|מחר|שבוע|חודש|ראשון|שני|שלישי|רביעי|חמישי|שישי|שבת|today|tomorrow|week|month|(?:mon|tues|wednes|thurs|fri|satur|sun)day/iu;

/**
 * B-18: the time day words are read from, when several messages wait: that of the last one that names a day ("מחר"
 * written on Saturday, after a "היי" from Friday, is Sunday), else of the first.
 */
export function saidAtOf(messages: readonly { id: string; body: string | null; timestamp: Date }[], pendingIds: readonly string[]): Date | null {
  const pending = messages.filter((m) => pendingIds.includes(m.id));
  return (pending.findLast((m) => DAY_WORDS.test(m.body ?? '')) ?? pending[0])?.timestamp ?? null;
}

export interface PendingInput {
  id: string;
  direction: 'inbound' | 'outbound';
  type: string;
  body: string | null;
  senderType?: string;
  /** What WhatsApp called a message our type does not cover (BC-077). */
  platformKind?: string | null;
  forwarded?: boolean;
}

/** A message WhatsApp does not let us read: its stored body is a label for staff, not the customer's words. */
export function isUnreadable(m: { type: string; platformKind?: string | null }): boolean {
  return Boolean(m.platformKind) && (m.type === 'text' || m.platformKind === 'audio_file');
}

/** The customer's words as the turn reads them; a sticker says only that one was sent, a forward that it is not theirs. */
function pendingLine(m: PendingInput): string {
  const body = m.body?.trim() ?? '';
  const text = m.type === 'audio' ? (body ? `[הודעה קולית] ${body}` : '') : m.type === 'sticker' ? `[מדבקה] ${body}`.trim() : body;
  return text && m.forwarded ? `${FORWARDED} ${text}` : text;
}

const FORWARDED = '[הודעה מועברת]';
const MEDIA_TYPES = new Set(['image', 'document', 'video']);

/** What the bot answers when the customer's only new messages are ones WhatsApp does not let it read (BC-077). */
export const EDIT_UNSEEN = 'ראיתי שערכת הודעה, אבל אצלי מופיע רק הנוסח הקודם. אפשר לכתוב לי שוב מה רצית לשנות?';
export const UNREADABLE_MESSAGE = 'קיבלתי הודעה שאני לא יכול לפתוח כאן. אפשר לכתוב לי במילים?';

export function unreadableReply(kinds: readonly string[]): string {
  return kinds.includes('edit') ? EDIT_UNSEEN : UNREADABLE_MESSAGE;
}

/** Marks the older message a new one quotes, as the line the interpreter reads the new message against. */
export const QUOTED_MARK = '[הלקוח ענה בציטוט להודעה הזו]';

/**
 * What the bot reads as a message's text: a voice note's transcript, since its body is empty (BC-070); the body for
 * everything else. Null for a voice note not yet heard.
 */
export function readableBody(m: { type: string; body: string | null; transcript: string | null }): string | null {
  return m.type === 'audio' ? m.transcript : m.body;
}

const MEDIA_MARK: Record<string, string> = { image: '[תמונה]', video: '[סרטון]', document: '[קובץ]', sticker: '[מדבקה]' };

/**
 * One line of the conversation as the interpreter and the phraser read it. A picture or file is a line of its own
 * ("[תמונה]", with its caption), so the bot knows what was sent and does not ask for it again; the file itself is never read.
 * A reaction and a message WhatsApp does not let us read are no line at all (B-94, BC-077); a forward is marked.
 */
export function lineText(m: { type: string; body: string | null; platformKind?: string | null; forwarded?: boolean }): string {
  if (m.type === 'reaction' || isUnreadable(m)) return '';
  const text = m.body?.trim() ?? '';
  const mark = MEDIA_MARK[m.type];
  const line = mark ? `${mark} ${text}`.trim() : text;
  return line && m.forwarded ? `${FORWARDED} ${line}` : line;
}

export type Delivery = 'send' | 'draft' | 'none';

/** Who answers: only a conversation the bot controls gets a reply, sent at level free and drafted for staff at supervised. */
export function deliveryFor(control: 'bot' | 'staff' | 'paused' | 'blocked', level: 'off' | 'supervised' | 'free'): Delivery {
  if (control !== 'bot' || level === 'off') return 'none';
  return level === 'free' ? 'send' : 'draft';
}

/** A new message that never changes what the bot would answer: a reaction, emoji only, or a plain thank-you. */
const THANKS = new Set(['תודה', 'תודה רבה', 'תודה לך', 'תודה רבה לך', 'thanks', 'thank you', 'thx']);

export function isAcknowledgement(m: { type: string; body: string | null }): boolean {
  if (m.type === 'reaction' || m.type === 'sticker') return true;
  if (m.type !== 'text') return false;
  const bare = (m.body ?? '').toLowerCase().replace(/[\p{Extended_Pictographic}\p{P}\p{S}\s]+/gu, ' ').trim();
  return !bare || THANKS.has(bare);
}

/** How many times one burst of messages may restart the turn: after that the bot answers what it has (the next turn reads the rest). */
export const MAX_TURN_RESTARTS = 2;

/** More bot turns than this in an hour is not a person writing (an auto-reply loop, a flood): staff take over (BC-078). */
export const FLOOD_TURNS = 20;
export const FLOOD_WINDOW_MS = 60 * 60 * 1000;

/**
 * WhatsApp lets the bot write freely only within 24 hours of the customer's last message. When the bot's hours return
 * after that (a message on Friday afternoon, answered on Sunday), the bot cannot answer at all: staff are told now,
 * while they still can, instead of a reply that Meta refuses (BC-078).
 */
export function windowClosesFirst(input: { now: Date; botBack: Date; window: Date | null }): boolean {
  if (!input.window) return false;
  return input.botBack > input.now ? input.botBack >= input.window : input.now >= input.window;
}

/** The handoff's explanation, in the studio's time. */
export function windowHandoff(input: { window: Date; botBack: Date | null; timeZone: string }): string {
  const at = (d: Date) => new Intl.DateTimeFormat('he-IL', { timeZone: input.timeZone, weekday: 'long', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(d);
  if (!input.botBack) return `חלון 24 השעות של וואטסאפ נסגר (${at(input.window)}) לפני שהבוט ענה ללקוח. אפשר לענות לו עכשיו רק בתבנית מאושרת.`;
  return `הלקוח כתב מחוץ לשעות הבוט. הבוט חוזר לענות רק ב${at(input.botBack)}, אחרי שחלון 24 השעות של וואטסאפ נסגר (${at(input.window)}). עד אז אפשר לענות ללקוח רגיל, ואחר כך רק בתבנית מאושרת.`;
}

type Line = { id: string; from: 'customer' | 'bot' | 'staff'; text: string; at?: Date };

/**
 * BC-078: the customer answered by quoting an older message ("swipe to reply"). The quoted message joins the history as
 * its last line, so the new message is read against it and not against whatever the bot said last. Nothing when the
 * quote is the last line anyway, or is older than the messages the turn reads.
 */
export function quotedLine(
  recent: readonly { id: string; direction: string; senderType: string; type: string; body: string | null; whatsappMessageId: string; replyToWamid: string | null; platformKind?: string | null; timestamp?: Date }[],
  pendingIds: readonly string[],
  earlier: readonly Line[],
): Line | null {
  const quoting = recent.filter((m) => pendingIds.includes(m.id) && m.type !== 'reaction' && m.replyToWamid).at(-1);
  const target = quoting && recent.find((m) => m.whatsappMessageId === quoting.replyToWamid && !pendingIds.includes(m.id));
  if (!target || earlier.at(-1)?.id === target.id) return null;
  const text = lineText(target);
  if (!text) return null;
  const from = target.direction === 'inbound' ? 'customer' : target.senderType === 'ai_bot' ? 'bot' : 'staff';
  return { id: target.id, from, text: `${QUOTED_MARK} ${text}`, ...(target.timestamp ? { at: target.timestamp } : {}) };
}

/** BC-088: the "staff have your message" line is said again at most this often while the customer keeps writing. */
export const HOLD_ACK_EVERY_MS = 60 * 60_000;

/**
 * BC-088 (Roee, 2026-12-20): the customer writes after the bot handed the conversation to staff and before anyone from
 * staff wrote: they hear the fixed line, so they are not left wondering. Never when staff took the conversation
 * themselves (they are on it), when the studio does not use the bot, or outside the bot's hours.
 */
export function holdAckDue(i: { control: string; level: string; inBotHours: boolean; handedBy: string | null; staffWroteSince: boolean; lastAckAt: Date | null; now: Date }): boolean {
  if (i.control !== 'staff' || i.level === 'off' || !i.inBotHours) return false;
  if (i.handedBy !== 'bot_escalated' || i.staffWroteSince) return false;
  return !i.lastAckAt || i.now.getTime() - i.lastAckAt.getTime() >= HOLD_ACK_EVERY_MS;
}
