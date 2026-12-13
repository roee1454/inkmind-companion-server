import { z } from 'zod';
import { sanitizePromptText } from '../../../../platform/common/text/sanitization.js';
import { conversationLink } from '../../../../domain/notifications/notifications.rules.js';
import {
  holdDescription,
  holdDurationHours,
  holdKind,
  resolveBookingType,
} from './booking-scope.rules.js';
import {
  BIG_PIECE_LABELS,
  detectBigPiece,
} from '../../rails/big-piece.rules.js';
import { resolveArtistId } from '../../prompts/artist-roster.rules.js';
import {
  sendDeterministicMessage,
  type ToolFactoryContext,
} from '../bot-tool.tools.js';
import {
  companionToolLine,
  companionsMessage,
  type CompanionMiss,
  type CompanionOutcome,
} from './companions.rules.js';

/** One more person's session in a booking made for two or three people together. */
export const ADDITIONAL_SESSION = z.object({
  personName: z
    .string()
    .min(1)
    .describe('שם האדם הנוסף, כפי שהלקוח אמר (למשל שם החבר/ה)'),
  type: z.enum(['tattoo', 'sketch']).optional(),
  designDescription: z.string().default('ייקבע בפגישה'),
  placementSpot: z.string().default('טרם נקבע'),
  staffId: z.string().describe('מזהה האמן של האדם הנוסף (staffId)'),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  timeSlot: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/),
  durationHours: z.number().min(0.5).max(24).default(2),
});

type AdditionalSession = z.infer<typeof ADDITIONAL_SESSION>;

/**
 * Holds a session for each person who comes along, next to the customer's own. The customer gets one
 * message saying what was held for whom and what was not, and staff are told about everyone not held, so
 * the outcome never depends on the model reading the tool result. Returns the tool-result lines.
 */
export async function holdCompanions(
  ctx: ToolFactoryContext,
  sessions: AdditionalSession[],
): Promise<string[]> {
  const { conversationId, customerId, notifyStaff, services } = ctx;
  const { studio, holds } = services;
  const outcomes: CompanionOutcome[] = [];
  for (const person of sessions) {
    const name = sanitizePromptText(person.personName, 60);
    const staffId =
      resolveArtistId(await studio.activeArtists(), person.staffId) ??
      person.staffId;
    const type = resolveBookingType(person.type, undefined);
    const design = sanitizePromptText(
      person.designDescription || 'ייקבע בפגישה',
      300,
    );
    const placement = sanitizePromptText(
      person.placementSpot || 'טרם נקבע',
      100,
    );
    const when = `${person.date} בשעה ${person.timeSlot}`;
    const missed = async (miss: CompanionMiss, why: string) => {
      outcomes.push({ name, held: false, miss });
      await notifyStaff(
        `לא נקבע תור עבור ${name} (הזמנה זוגית)`,
        `${design} (${placement}) ב-${when}: ${why}. ללקוח נמסר שהצוות יחזור אליו לגבי מועד ל${name}.`,
        'warning',
        conversationLink(conversationId),
      );
    };

    const big =
      type !== 'sketch' ? detectBigPiece(`${design} ${placement}`) : null;
    if (big) {
      await missed('consultation', `${BIG_PIECE_LABELS[big]} דורש פגישת ייעוץ`);
      continue;
    }
    const held = await holds.createPendingHold({
      customerId,
      staffId,
      date: person.date,
      timeSlot: person.timeSlot,
      durationHours: holdDurationHours(type, person.durationHours),
      kind: holdKind(undefined, type),
      additional: true,
      tattooDescription: `עבור ${name}: ${holdDescription(type, design, placement)}`,
    });
    if (held.status !== 'created' && held.status !== 'already_pending') {
      await missed(held.status, `ההחזקה לא נוצרה (${held.status})`);
      continue;
    }
    const artist = await studio.staff(staffId);
    outcomes.push({
      name,
      held: true,
      isNew: held.status === 'created',
      type,
      artistName: artist?.name || 'אמן הסטודיו',
      dateYmd: person.date,
      timeSlot: person.timeSlot,
    });
    if (held.status === 'created')
      await notifyStaff(
        `בקשה נוספת באותה שיחה, עבור ${name} — ממתינה להצעת מחיר`,
        `${design} (${placement}) בתאריך ${when}. הלקוח קבע גם לעצמו, זה תור נפרד של ${name}.`,
        'info',
        conversationLink(conversationId),
      );
  }
  const text = companionsMessage(outcomes);
  const told = text ? (await sendDeterministicMessage(ctx, text)).sent : false;
  return outcomes.map((o) => companionToolLine(o, told));
}
