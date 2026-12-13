import type { Message } from '../../../generated/prisma/client.js';
import type { ConversationState } from '../../../generated/prisma/enums.js';
import { unansweredInbound } from '../rails/rails.rules.js';

export type Route = 'simple' | 'complex';

/**
 * States where the bot gathers a booking or closes one: it needs the calendar tools and careful
 * wording, so the stronger model always answers. In the other states the classifier may pick the cheap one.
 */
const ALWAYS_COMPLEX_STATES: ReadonlySet<ConversationState> = new Set([
  'WANTS_TO_BOOK',
  'COLLECTING_INFO',
  'WAITLIST',
  'AWAIT_FINAL_CONFIRMATION',
]);

const MAX_SIMPLE_CHARS = 280;

/** A reason the stronger model must answer whatever the classifier thinks, or null when the classifier decides. */
export function forcedComplexReason(input: {
  state: ConversationState;
  messages: readonly Pick<Message, 'direction' | 'type' | 'body'>[];
  hasStaffInstruction: boolean;
  escalated: boolean;
}): string | null {
  if (ALWAYS_COMPLEX_STATES.has(input.state)) return `state:${input.state}`;
  if (input.hasStaffInstruction) return 'staff_instruction';
  if (input.escalated) return 'escalated';
  const burst = unansweredInbound(input.messages);
  if (burst.length === 0) return 'no_inbound';
  if (burst.some((m) => m.type !== 'text')) return 'media';
  const chars = burst.reduce((n, m) => n + (m.body ?? '').length, 0);
  if (chars > MAX_SIMPLE_CHARS) return 'long';
  return null;
}

export const ROUTER_SYSTEM_PROMPT = `You sort one customer message sent to a tattoo studio's WhatsApp bot. Answer with exactly one word: simple or complex.

simple: a greeting, thanks, an acknowledgement ("ok", "great", an emoji), or one plain question about the studio that needs no lookup (address, parking, opening hours, how to pay, aftercare, whether the studio does a style).
complex: anything about booking, dates, times, an artist, price, cancelling, moving or confirming an appointment, a deposit or payment, health, age, a complaint, an angry or upset tone, more than one request, a message that depends on earlier context, or anything you are unsure about.

When in doubt, answer complex.`;

/** What the classifier reads: the last thing the bot said, and what the customer wrote since. */
export function buildRouterInput(
  messages: readonly Pick<Message, 'direction' | 'type' | 'body'>[],
  state: ConversationState,
): string {
  const lastOutbound = messages.findLast((m) => m.direction !== 'inbound');
  const burst = unansweredInbound(messages);
  const parts = [`State: ${state}`];
  if (lastOutbound?.body)
    parts.push(`Last studio message: ${lastOutbound.body.slice(0, 400)}`);
  parts.push(`Customer wrote:\n${burst.map((m) => m.body ?? '').join('\n')}`);
  return parts.join('\n\n');
}

/** Anything but a clear "simple" is complex: a wrong guess toward the strong model only costs money. */
export function parseRoute(text: string): Route {
  return /^\s*simple\b/i.test(text) ? 'simple' : 'complex';
}
