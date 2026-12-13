import type { ModelMessage } from 'ai';
import {
  STAFF_MESSAGE_TAG,
  STAFF_TAG_LOOKALIKE,
} from '../prompts/prompts.rules.js';
import { isVerifiedStaffInstruction } from '../../../domain/conversations/staff-attention/staff-instruction.rules.js';
import { normalizeCustomerText } from '../rails/burst.rules.js';

const MEDIA_TYPE_LABELS: Partial<Record<string, string>> = {
  image: 'תמונה',
  video: 'סרטון',
  audio: 'הודעה קולית',
  document: 'מסמך',
  sticker: 'סטיקר',
  location: 'מיקום',
  interactive: 'הודעה אינטראקטיבית',
  contacts: 'איש קשר',
  template: 'תבנית',
};

const QUOTED_STAFF_TAG = '[ציטוט]';

/** Replaces the staff tag, however it is spelled, so only the history builder ever writes it. */
function quoteStaffTags(normalized: string): string {
  return normalized.replace(
    new RegExp(STAFF_TAG_LOOKALIKE.source, 'g'),
    QUOTED_STAFF_TAG,
  );
}

const BRACKET_STAND_INS: Record<string, string> = {
  '<': '‹',
  '>': '›',
  '[': '(',
  ']': ')',
};

/**
 * The customer's words as the model reads them. Brackets and angle brackets are what the system's own
 * markers are made of (the turn context, the staff tag, media labels), so the customer's become look-alikes
 * that mark nothing; the text is normalized first, so a full-width or zero-width spelling cannot slip by.
 */
function defuseCustomerText(text: string): string {
  return quoteStaffTags(
    normalizeCustomerText(text).replace(
      /[<>[\]]/g,
      (c) => BRACKET_STAND_INS[c] ?? c,
    ),
  );
}

/** A non-text message's `body` is only its (often empty) caption — without this, the model has
 *  no signal at all that a message contains media, which matters most for a receipt screenshot
 *  during AWAIT_PAYMENT (the prompt tells it to call `call_staff` on "a photo of a receipt", but
 *  it can't recognize one it never sees). */
function describeInboundBody(r: Record<string, unknown>): string {
  const body = defuseCustomerText((r.body as string) || '');
  const type = r.type as string;
  if (!type || type === 'text') return body || '[הודעה ללא טקסט]';
  const label = MEDIA_TYPE_LABELS[type] ?? 'קובץ מצורף';
  return body ? `[הלקוח שלח ${label}] ${body}` : `[הלקוח שלח ${label}]`;
}

/** A bot message stored with the staff tag (the model was talked into echoing it) is replayed without it. */
function botBody(body: string): string {
  const normalized = normalizeCustomerText(body);
  return STAFF_TAG_LOOKALIKE.test(normalized)
    ? quoteStaffTags(normalized)
    : body;
}

interface HistoryLine {
  role: 'user' | 'assistant';
  speaker: 'customer' | 'bot' | 'staff';
  text: string;
}

/** Bounded-recency history line. Staff-authored outbound messages are narrated with `STAFF_MESSAGE_TAG`;
 *  internal operator instructions are left out (the turn context carries the one still pending). Outbound
 *  messages sent to the customer are `assistant` lines. */
function toHistoryLine(r: Record<string, unknown>): HistoryLine | null {
  const body = (r.body as string) || '';
  if (r.direction === 'inbound')
    return { role: 'user', speaker: 'customer', text: describeInboundBody(r) };
  if (r.sender_type === 'ai_bot')
    return { role: 'assistant', speaker: 'bot', text: botBody(body) };
  if (r.sender_type === 'staff' && body && !isVerifiedStaffInstruction(r))
    return {
      role: 'assistant',
      speaker: 'staff',
      text: `${STAFF_MESSAGE_TAG} ${body}`,
    };
  return null;
}

/**
 * One message per run of the same role (the API wants them alternating). Lines of one speaker are joined;
 * a staff line and a bot line stay separate text blocks, so the staff tag never reaches over the bot's
 * words that follow it.
 */
function mergeLines(lines: HistoryLine[]): ModelMessage[] {
  const merged: Array<{
    role: HistoryLine['role'];
    blocks: Array<{ speaker: HistoryLine['speaker']; texts: string[] }>;
  }> = [];
  for (const line of lines) {
    const last = merged.at(-1);
    if (last?.role !== line.role) {
      merged.push({
        role: line.role,
        blocks: [{ speaker: line.speaker, texts: [line.text] }],
      });
      continue;
    }
    const block = last.blocks.at(-1)!;
    if (block.speaker === line.speaker) block.texts.push(line.text);
    else last.blocks.push({ speaker: line.speaker, texts: [line.text] });
  }
  return merged.map(({ role, blocks }) => {
    const content = blocks.map((b) => ({
      type: 'text' as const,
      text: b.texts.join('\n'),
    }));
    return role === 'user' ? { role, content } : { role, content };
  });
}

const isBotReply = (r: Record<string, unknown>) =>
  r.direction !== 'inbound' && r.sender_type === 'ai_bot';
const isInstruction = (r: Record<string, unknown>) =>
  r.direction !== 'inbound' && isVerifiedStaffInstruction(r);

/**
 * The one reorder history needs: a message the customer sent while the bot was answering `lastProcessedId`
 * can be stamped by WhatsApp before the reply it never saw. Only such messages, between the answered one and
 * the bot's reply to it, move behind that reply. Everything else stays in time order: after a stretch staff
 * handled, their answers come after the questions they answered.
 *
 *  Example: [msg1, msg2, bot1] with lastProcessedId="msg1" → [msg1, bot1, msg2]
 */
export function normalizeMessageOrder(
  records: Array<Record<string, unknown>>,
  lastProcessedId?: string | null,
): Array<Record<string, unknown>> {
  if (!lastProcessedId || records.length === 0) return records;
  const answered = records.findIndex((r) => r.id === lastProcessedId);
  if (answered === -1) return records;
  const reply = records.findIndex(
    (r, i) => i > answered && r.direction !== 'inbound' && !isInstruction(r),
  );
  if (reply === -1 || !isBotReply(records[reply]!)) return records;
  const between = records.slice(answered + 1, reply);
  const early = between.filter((r) => r.direction === 'inbound');
  if (early.length === 0) return records;
  let replyEnd = reply + 1;
  while (replyEnd < records.length && isBotReply(records[replyEnd]!))
    replyEnd += 1;
  return [
    ...records.slice(0, answered + 1),
    ...between.filter((r) => r.direction !== 'inbound'),
    ...records.slice(reply, replyEnd),
    ...early,
    ...records.slice(replyEnd),
  ];
}

/** Chronological history mapped to AI SDK roles. Accepts an optional `lastProcessedId`
 *  to move a message sent while the bot was answering behind that answer, then merges consecutive same-role lines so the
 *  Anthropic API never sees adjacent messages with identical roles. */
export function buildHistory(
  records: Array<Record<string, unknown>>,
  lastProcessedId?: string | null,
): ModelMessage[] {
  const lines = normalizeMessageOrder(records, lastProcessedId)
    .map(toHistoryLine)
    .filter((l): l is HistoryLine => l !== null);
  return mergeLines(lines);
}

/** Enforces the LLM chat completion invariant: the messages array sent to generateText
 *  MUST end with a 'user' turn. If history ends with an 'assistant' message (e.g. after a
 *  staff outbound reply or a hand-back), Anthropic rejects the call with "This model does not
 *  support assistant message prefill". A neutral system line satisfies the API contract; a
 *  pending staff instruction travels in the turn context, never as text a customer could type. */
export function ensureTrailingUserMessage(
  history: ModelMessage[],
): ModelMessage[] {
  if (history.length === 0) {
    history.push({
      role: 'user',
      content: [{ type: 'text', text: '[הוראת מערכת: התחל שיחה מול הלקוח]' }],
    });
  } else if (history[history.length - 1]?.role === 'assistant') {
    history.push({
      role: 'user',
      content: [
        {
          type: 'text',
          text: '[הוראת מערכת: המשך שיחה ומענה מול הלקוח בהתאם להקשר האחרון ולשלב הנוכחי]',
        },
      ],
    });
  }
  return history;
}

/** Cache breakpoints on the two newest odd-offset history messages, so next turn's
 *  longest shared prefix is re-read from cache instead of re-priced. Breakpoint budget:
 *  Anthropic allows 4 per request — 1 is spent on the static system prompt (see
 *  `BotGeneration`), these use 2 more, leaving 1 spare. */
export function applyAnthropicCaching(history: ModelMessage[]) {
  const indices = [history.length - 1, history.length - 3];
  for (const idx of indices) {
    if (idx >= 0 && history[idx]) {
      history[idx].providerOptions = {
        anthropic: { cacheControl: { type: 'ephemeral' as const } },
      };
    }
  }
}
