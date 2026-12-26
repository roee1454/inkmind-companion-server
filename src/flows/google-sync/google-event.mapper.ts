import type {
  Appointment,
  Customer,
  Payment,
  Staff,
} from '../../generated/prisma/client.js';
import type { CalendarEventInput } from '../../integrations/google-calendar/google-calendar.api.js';

export type SyncedAppointmentRow = Appointment & {
  customer: Customer;
  payments: Pick<Payment, 'id'>[];
  staff: Staff | null;
};

export const FALLBACK_NAME = 'לקוח';

/**
 * What the artist sees in their calendar. The link comes first, so it shows without opening the whole description, and
 * is plain text: Google makes it tappable, and other calendar apps show HTML as it is written.
 */
export function buildEventInput(
  a: SyncedAppointmentRow,
  projectUrl: string,
): CalendarEventInput {
  const name = a.customer.name || a.customerNameOverride || FALLBACK_NAME;
  const phone = a.customer.phone || a.customerPhoneOverride;
  const durationMinutes = a.durationMinutes || 120;
  const price = a.priceMax ?? a.priceMin;
  const lines = [
    `לפרויקט באפליקציה: ${projectUrl}`,
    phone ? `טלפון: ${phone}` : null,
    a.tattooDescription ? `תיאור: ${a.tattooDescription}` : null,
    price != null ? `מחיר: ${price} ₪` : null,
    `משך: ${durationMinutes / 60} שעות`,
    a.notes ? `הערות: ${a.notes}` : null,
  ].filter((l): l is string => l !== null);
  return {
    title: `${name} — ${a.kind === 'consultation' ? 'פגישת סקיצה / ייעוץ' : 'תור קעקוע'}`,
    startsAt: a.startTime.toISOString(),
    endsAt: new Date(
      a.startTime.getTime() + durationMinutes * 60_000,
    ).toISOString(),
    description: lines.join('\n'),
  };
}
