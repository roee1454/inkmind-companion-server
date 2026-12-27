import { z } from 'zod';
import { plain } from '../interpret/catch-up.rules.js';
import { type ChatLine, escapeText, sentAt } from '../interpret/interpretation.rules.js';

// BC-187: a customer says they will be late and settles a new hour with staff. The model only points at the words;
// code keeps what the lines really say, and a new hour needs one side to have said it and the other to have agreed.

/** Messages are read for lateness from this long before an appointment until this long after its start. */
export const READ_BEFORE_MS = 24 * 3_600_000;
export const READ_AFTER_MS = 3 * 3_600_000;

export const lateSchema = z.object({
  /** The customer's words that they will be late. */
  lateQuote: z.string().min(1).max(200).nullable(),
  /** The later hour both sides settled, "14:30". */
  agreed: z
    .object({
      time: z.string().regex(/^([01]?\d|2[0-3]):[0-5]\d$/),
      timeQuote: z.string().min(1).max(200),
      yesQuote: z.string().min(1).max(200),
    })
    .nullable(),
});
export type LateOutput = z.infer<typeof lateSchema>;

export type TimedLine = ChatLine & { at: Date };

export interface LateReading {
  /** When the customer said they will be late; null when they did not, or it was already read. */
  noticeAt: Date | null;
  /** The new start staff and the customer settled. */
  newStart: Date | null;
}

/** Keeps only what lines after `readUntil` add: an agreement counts by its yes, so it is carried out once. */
export function checkLate(raw: LateOutput, lines: readonly TimedLine[], a: { startTime: Date; readUntil: Date | null }): LateReading {
  const isNew = (l: TimedLine) => !a.readUntil || l.at > a.readUntil;
  const says = (l: TimedLine, quote: string) => plain(quote) !== '' && plain(l.text).includes(plain(quote));
  const notice = raw.lateQuote ? lines.findLast((l) => l.from === 'customer' && says(l, raw.lateQuote!)) : undefined;
  return { noticeAt: notice && isNew(notice) ? notice.at : null, newStart: raw.agreed ? settledStart(raw.agreed) : null };

  function settledStart(agreed: NonNullable<LateOutput['agreed']>): Date | null {
    const yes = lines.findLastIndex((l) => l.from !== 'bot' && says(l, agreed.yesQuote));
    if (yes < 0 || !isNew(lines[yes]!)) return null;
    const other = lines[yes]!.from === 'staff' ? 'customer' : 'staff';
    if (!lines.slice(0, yes).some((l) => l.from === other && says(l, agreed.timeQuote))) return null;
    const [hours, minutes] = agreed.time.split(':').map(Number);
    const start = new Date(a.startTime);
    start.setHours(hours!, minutes, 0, 0);
    return start > a.startTime ? start : null;
  }
}

const WHO: Record<ChatLine['from'], string> = { customer: 'לקוח', bot: 'בוט', staff: 'צוות' };

export function buildLateInput(lines: readonly TimedLine[], appointment: string, now: string): string {
  return [
    `<now>\n${now}\n</now>`,
    `<appointment>\n${appointment}\n</appointment>`,
    `<conversation>\n${lines.map((l, i) => `${i + 1}. ${sentAt(l.at)}${WHO[l.from]}: ${escapeText(l.text.slice(0, 400))}`).join('\n')}\n</conversation>`,
  ].join('\n\n');
}
