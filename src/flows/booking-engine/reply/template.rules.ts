import type { BookingEstimate } from '../../../domain/booking-requests/booking-requests.rules.js';
import { durationWords } from './reply.rules.js';
import { slotVars } from './text.rules.js';

import { ENGINE_TEMPLATES } from '../../../domain/whatsapp/engine-templates.rules.js';

export { ENGINE_TEMPLATES };

export interface TemplateMessage {
  name: string;
  params: string[];
  /** The template's language on Meta: the same name is approved once in Hebrew and once in English (B-58). */
  language: 'he' | 'en';
}

const ENGLISH_DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

const DAY = 24 * 3_600_000;

/** The artist's estimate and who gave it (BC-193). */
type ToldEstimate = Pick<BookingEstimate, 'priceMin' | 'priceMax' | 'durationMinutes'> & { artistName: string | null };

/** "3 hours", "1.5 hours", "45 minutes". */
const englishLength = (minutes: number) => (minutes < 60 ? `${minutes} minutes` : minutes === 60 ? '1 hour' : `${Math.round((minutes / 60) * 100) / 100} hours`);

/** The template for what a timer or staff had to say, or null when nothing of it has one. */
export function templateFor(
  effects: ReadonlySet<string>,
  appointment: { start: Date; artistName: string | null; hoursLeft: number | null } | null,
  customerName: string | null,
  now: Date,
  review?: { googleReviewLink: string | null } | null,
  waitlist?: { start: Date | null } | null,
  language: 'he' | 'en' = 'he',
  estimate?: ToldEstimate | null,
): TemplateMessage | null {
  const found = pick(effects, appointment, customerName, now, review, waitlist, language, estimate ?? null);
  // Meta refuses a template with an empty parameter (a review link not set, a hold with no hours left): staff are told instead (BC-078).
  if (!found || found.params.some((p) => !p.trim())) return null;
  return { ...found, language };
}

function pick(
  effects: ReadonlySet<string>,
  appointment: { start: Date; artistName: string | null; hoursLeft: number | null } | null,
  customerName: string | null,
  now: Date,
  review: { googleReviewLink: string | null } | null | undefined,
  waitlist: { start: Date | null } | null | undefined,
  language: 'he' | 'en',
  estimate: ToldEstimate | null,
): Omit<TemplateMessage, 'language'> | null {
  const en = language === 'en';
  const name = customerName || (en ? 'there' : 'לך');
  const vars = (start: Date) => {
    const v = slotVars(start);
    return en ? { ...v, weekday: ENGLISH_DAYS[start.getDay()]! } : v;
  };
  if (appointment) {
    const v = vars(appointment.start);
    const day = `${v.weekday} ${v.date}`;
    const artist = appointment.artistName || (en ? 'the studio' : 'הסטודיו');
    if (effects.has('send_booking_confirmed')) return { name: ENGINE_TEMPLATES.booked, params: [name, day, v.time, artist] };
    if (effects.has('send_reminder'))
      return appointment.start.getTime() - now.getTime() > 2 * DAY
        ? { name: ENGINE_TEMPLATES.reminder3d, params: [name, day, v.time, artist] }
        : { name: ENGINE_TEMPLATES.reminder1d, params: [name, v.time, artist] };
    if (effects.has('send_hold_expired')) return { name: ENGINE_TEMPLATES.holdExpired, params: [name, day] };
    if (effects.has('send_hold_reminder')) return { name: ENGINE_TEMPLATES.holdReminder, params: [name, day, v.time, String(appointment.hoursLeft ?? '')] };
  }
  if (effects.has('send_estimate') && estimate && estimate.priceMin !== null && estimate.priceMax !== null) {
    const price = estimate.priceMin === estimate.priceMax ? `${estimate.priceMin} ₪` : `${estimate.priceMin}-${estimate.priceMax} ₪`;
    const artist = estimate.artistName || (en ? 'the artist' : 'המקעקע');
    return { name: ENGINE_TEMPLATES.estimate, params: [name, artist, price, en ? englishLength(estimate.durationMinutes) : durationWords(estimate.durationMinutes)] };
  }
  if (effects.has('send_offer') && waitlist?.start) {
    const v = vars(waitlist.start);
    return { name: ENGINE_TEMPLATES.waitlistOffer, params: [name, `${v.weekday} ${v.date}`, v.time] };
  }
  if (effects.has('send_removed')) return { name: ENGINE_TEMPLATES.waitlistRemoved, params: [name] };
  if (effects.has('send_expired')) return { name: ENGINE_TEMPLATES.waitlistExpired, params: [name] };
  if (effects.has('send_nudge')) return { name: ENGINE_TEMPLATES.nudge, params: [name] };
  if (effects.has('send_review_request')) return { name: ENGINE_TEMPLATES.review, params: [name, review?.googleReviewLink ?? ''] };
  if (effects.has('offer_next_session')) return { name: ENGINE_TEMPLATES.nextSession, params: [name] };
  return null;
}
