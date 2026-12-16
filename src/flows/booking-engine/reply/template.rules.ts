import { slotVars } from './text.rules.js';

// Outside WhatsApp's 24-hour window only an approved Meta template reaches the customer (Roee,
// 2026-12-14: utility templates for the engine's timer messages). The two appointment reminders reuse
// the templates the lifecycle reminders already send; the others are new and need Meta approval
// (texts in docs/runbooks/whatsapp-templates.md). Each one also has an English version under the same name (B-58).

export const ENGINE_TEMPLATES = {
  /** {{1}} name, {{2}} day and date, {{3}} time, {{4}} artist. */
  reminder3d: 'appointment_reminder_3d',
  /** {{1}} name, {{2}} time, {{3}} artist. */
  reminder1d: 'appointment_reminder_1d',
  /** {{1}} name, {{2}} day and date, {{3}} time, {{4}} hours left. */
  holdReminder: 'hold_reminder',
  /** {{1}} name, {{2}} day and date. */
  holdExpired: 'hold_released',
  /** {{1}} name. */
  nudge: 'booking_nudge',
  /** {{1}} name, {{2}} Google review link (the lifecycle's template, A23). */
  review: 'review_request',
  /** {{1}} name (the lifecycle's healing check that invites the next session, A24). */
  nextSession: 'healing_check_next_session',
  /** {{1}} name, {{2}} day and date, {{3}} time (B-34: a freed slot offered from the waitlist). */
  waitlistOffer: 'waitlist_slot_held',
  /** {{1}} name (two offers lapsed: off the list). */
  waitlistRemoved: 'waitlist_request_closed',
  /** {{1}} name (the wait ended with no slot). */
  waitlistExpired: 'waitlist_request_ended',
} as const;

export interface TemplateMessage {
  name: string;
  params: string[];
  /** The template's language on Meta: the same name is approved once in Hebrew and once in English (B-58). */
  language: 'he' | 'en';
}

const ENGLISH_DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

const DAY = 24 * 3_600_000;

/** The template for what a timer had to say, or null when nothing it said has one. */
export function templateFor(
  effects: ReadonlySet<string>,
  appointment: { start: Date; artistName: string | null; hoursLeft: number | null } | null,
  customerName: string | null,
  now: Date,
  review?: { googleReviewLink: string | null } | null,
  waitlist?: { start: Date | null } | null,
  language: 'he' | 'en' = 'he',
): TemplateMessage | null {
  const found = pick(effects, appointment, customerName, now, review, waitlist, language);
  return found && { ...found, language };
}

function pick(
  effects: ReadonlySet<string>,
  appointment: { start: Date; artistName: string | null; hoursLeft: number | null } | null,
  customerName: string | null,
  now: Date,
  review: { googleReviewLink: string | null } | null | undefined,
  waitlist: { start: Date | null } | null | undefined,
  language: 'he' | 'en',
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
    if (effects.has('send_reminder'))
      return appointment.start.getTime() - now.getTime() > 2 * DAY
        ? { name: ENGINE_TEMPLATES.reminder3d, params: [name, day, v.time, artist] }
        : { name: ENGINE_TEMPLATES.reminder1d, params: [name, v.time, artist] };
    if (effects.has('send_hold_expired')) return { name: ENGINE_TEMPLATES.holdExpired, params: [name, day] };
    if (effects.has('send_hold_reminder')) return { name: ENGINE_TEMPLATES.holdReminder, params: [name, day, v.time, String(appointment.hoursLeft ?? '')] };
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
