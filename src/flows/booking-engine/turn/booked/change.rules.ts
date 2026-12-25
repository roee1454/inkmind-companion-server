import type { RequestData } from '../decision/decision.rules.js';
import { slotLabel } from '../question.rules.js';

/** The longest description an appointment keeps (`updateAppointmentSchema`). */
const MAX_DESCRIPTION = 2000;

/** What the customer changed, part by part; null when they only said that something changes. */
export function changedParts(details: RequestData['details'], bigPiece = false): string | null {
  const parts = [
    ...(details?.description ? [`הקעקוע: ${details.description}`] : []),
    ...(details?.placement ? [`מיקום: ${details.placement}`] : []),
    ...(details?.size === undefined ? [] : [`גודל: ${typeof details.size === 'number' ? `${details.size} ס"מ` : details.size}`]),
    ...(bigPiece ? ['עבודה גדולה או כיסוי'] : []),
  ];
  return parts.length ? parts.join(', ') : null;
}

/**
 * BC-175: the appointment's description after a change. One still as the customer gave it becomes the new one; one the
 * artist wrote is kept, with the change under it.
 */
export function descriptionAfter(current: string | null, asBooked: string | null, asChanged: string | null, change: string | null): string | null {
  if (!change) return current;
  if (asChanged && asChanged !== asBooked && (!current || current === asBooked)) return asChanged.slice(0, MAX_DESCRIPTION);
  return [current, `עדכון מהלקוח: ${change}`].filter(Boolean).join('\n').slice(-MAX_DESCRIPTION);
}

/** What the artist is told: what changes, on which appointment, and what it was. */
export function changeNotice(a: { customer: string | null; participant: string | null; start: Date; before: string | null; change: string | null; pictures: number }): string {
  const who = `${a.customer || 'לקוח'}${a.participant ? ` (בשביל ${a.participant})` : ''}`;
  const pictures = a.pictures === 1 ? 'תמונה חדשה' : a.pictures > 1 ? `${a.pictures} תמונות חדשות` : null;
  return [
    `התור של ${who}, ${slotLabel(a.start)}.`,
    `השינוי: ${[a.change, pictures].filter(Boolean).join(', ')}.`,
    ...(a.before ? [`לפני כן: ${a.before}.`] : []),
    'התור לא זז. אם צריך זמן או מחיר אחר, מעדכנים אותו בתור.',
  ].join(' ');
}
