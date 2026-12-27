import { type BookingRequestDetails, bookingRequestDetailsSchema } from '../../../domain/booking-requests/booking-requests.rules.js';

/** What the customer told the bot since the consultation wins, and the pictures add up. */
export function withNewer(before: BookingRequestDetails, now: BookingRequestDetails): BookingRequestDetails {
  return { ...before, ...aboutTattoo(now), references: [...new Set([...before.references, ...now.references])] };
}

/** Names a project gets when nobody described the tattoo: they say nothing about it. */
const NAMELESS: readonly string[] = ['פגישת ייעוץ', 'קעקוע'];

/** The project's name, when it tells what the tattoo is. */
export function describedBy(title: string | null): string | null {
  return title && !NAMELESS.includes(title.trim()) ? title : null;
}

/** The tattoo itself out of a request's details, without what belonged to that conversation (a day named, a question asked). */
export function aboutTattoo(details: unknown, described?: string | null): BookingRequestDetails {
  const { description, placement, size, style, references } = bookingRequestDetailsSchema.parse(details ?? {});
  const said = description ?? (described?.trim() || undefined);
  return bookingRequestDetailsSchema.parse({ ...(said ? { description: said } : {}), ...(placement ? { placement } : {}), ...(size === undefined ? {} : { size }), ...(style ? { style } : {}), references });
}
