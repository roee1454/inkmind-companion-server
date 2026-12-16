/**
 * When each project-level lifecycle step is due (track-b B5). Pure, with an injected "now", so the
 * timing is tested at any moment without touching the clock. The day counts come from the studio's
 * project policy (src/lib/project-policy.ts).
 */
const DAY_MS = 24 * 60 * 60 * 1000;

function ageMs(iso: string | null, now: Date): number {
  return iso ? now.getTime() - new Date(iso).getTime() : Number.NaN;
}

/**
 * The follow-up after a consultation: the project has sat in consultation_done for the configured
 * days, nothing is booked, and the customer isn't already booking with the bot. Stops after the
 * project would be marked lost.
 */
export function consultationFollowupDue(input: {
  stageChangedAt: string | null;
  followupDays: number;
  lostAfterDays: number;
  /** The customer is in the middle of a booking request with the bot: a follow-up would talk over it. */
  midBooking: boolean;
  hasUpcoming: boolean;
  now: Date;
}): boolean {
  if (input.hasUpcoming || input.midBooking) return false;
  const age = ageMs(input.stageChangedAt, input.now);
  return (
    age >= input.followupDays * DAY_MS && age < input.lostAfterDays * DAY_MS
  );
}

/**
 * Whether a project that stopped moving is lost for lack of response: an inquiry or a quote after
 * inquiryLostAfterDays, a finished consultation after consultationLostAfterDays. Measured from the
 * later of the last stage change and the last message, and never while something is booked or the
 * customer waits on the waitlist.
 */
export function staleProjectLost(input: {
  stage: string;
  stageChangedAt: string | null;
  lastMessageAt: string | null;
  inquiryLostAfterDays: number;
  consultationLostAfterDays: number;
  hasUpcoming: boolean;
  onWaitlist: boolean;
  now: Date;
}): boolean {
  if (input.hasUpcoming || input.onWaitlist) return false;
  const limitDays =
    input.stage === 'inquiry' || input.stage === 'quoted'
      ? input.inquiryLostAfterDays
      : input.stage === 'consultation_done'
        ? input.consultationLostAfterDays
        : null;
  if (limitDays === null) return false;
  const lastActivity = Math.max(
    ...[input.stageChangedAt, input.lastMessageAt].map((iso) =>
      iso ? new Date(iso).getTime() : 0,
    ),
  );
  return (
    lastActivity > 0 && input.now.getTime() - lastActivity >= limitDays * DAY_MS
  );
}

/** The daily staff digest: once a day, from this hour (studio time) on. */
export const STAFF_DIGEST_HOUR = 9;

export function staffDigestDue(
  now: Date,
  lastSentAt: string | null,
  timeZone = 'Asia/Jerusalem',
): boolean {
  const day = (d: Date) =>
    new Intl.DateTimeFormat('en-CA', {
      timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(d);
  const hour = Number(
    new Intl.DateTimeFormat('en-GB', {
      timeZone,
      hour: '2-digit',
      hour12: false,
    }).format(now),
  );
  if (hour < STAFF_DIGEST_HOUR) return false;
  return !lastSentAt || day(new Date(lastSentAt)) !== day(now);
}
