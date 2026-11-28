export const LOGIN_CODE_DIGITS = 6;
export const LOGIN_CODE_TTL_MS = 10 * 60 * 1000;
/** Wrong guesses a code survives. A 6-digit code has a million values, so this limit is what protects it. */
export const LOGIN_CODE_MAX_ATTEMPTS = 5;
export const LOGIN_CODE_RESEND_MS = 60 * 1000;
export const LOGIN_CODE_MAX_PER_HOUR = 5;
export const LOGIN_CODE_WINDOW_MS = 60 * 60 * 1000;

export type SendVerdict =
  { allowed: true } | { allowed: false; retryAfterSeconds: number };

/** `createdAts` are the codes issued to one address within the last hour. */
export function checkSendAllowed(createdAts: Date[], now: Date): SendVerdict {
  const times = createdAts.map((d) => d.getTime()).sort((a, b) => a - b);
  const newest = times.at(-1);
  if (newest !== undefined && now.getTime() - newest < LOGIN_CODE_RESEND_MS) {
    return {
      allowed: false,
      retryAfterSeconds: seconds(newest + LOGIN_CODE_RESEND_MS - now.getTime()),
    };
  }
  if (times.length >= LOGIN_CODE_MAX_PER_HOUR) {
    // The hour is a sliding window: a slot frees when the oldest of the last five leaves it.
    const freesAt =
      times[times.length - LOGIN_CODE_MAX_PER_HOUR]! + LOGIN_CODE_WINDOW_MS;
    return {
      allowed: false,
      retryAfterSeconds: seconds(freesAt - now.getTime()),
    };
  }
  return { allowed: true };
}

const seconds = (ms: number): number => Math.max(1, Math.ceil(ms / 1000));

/** The Hebrew wait shown with `code_rate_limited`. */
export function waitText(retryAfterSeconds: number): string {
  if (retryAfterSeconds <= 90)
    return `אפשר לבקש קוד חדש בעוד ${retryAfterSeconds} שניות.`;
  return `נשלחו יותר מדי קודים. אפשר לנסות שוב בעוד ${Math.ceil(retryAfterSeconds / 60)} דקות.`;
}

/** A member who may be sent a code: active, and past the invite (a pending invite is accepted through its link). */
export function canSignIn(staff: {
  active: boolean;
  inviteTokenHash: string | null;
  inviteAcceptedAt: Date | null;
}): boolean {
  const invitePending =
    staff.inviteTokenHash !== null && staff.inviteAcceptedAt === null;
  return staff.active && !invitePending;
}
