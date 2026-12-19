/** The handoff code the app trades for a session; short, because the app trades it at once. */
export const HANDOFF_TTL_MS = 60 * 1000;
/** How long the consent round trip may take, from the app's start to Google's callback. */
export const SIGN_IN_STATE_TTL_MS = 10 * 60 * 1000;

export type GoogleSignInRefusal =
  | 'email_not_verified'
  | 'account_inactive'
  | 'invite_expired'
  | 'google_account_mismatch'
  | 'not_set_up'
  | 'not_invited';

export type GoogleSignInVerdict =
  | { kind: 'sign-in'; staffId: string; link: boolean }
  | { kind: 'create-owner' }
  | { kind: 'refused'; code: GoogleSignInRefusal };

export interface SignInStaffRow {
  id: string;
  email: string;
  active: boolean;
  googleSub: string | null;
  inviteTokenHash: string | null;
  inviteAcceptedAt: Date | null;
  inviteTokenExpiresAt: Date | null;
}

/**
 * Who a verified Google identity signs in as. Google only proves the identity; the staff table decides. A member is
 * found by the pinned Google id first; one without it yet (an invitee, or a member who signed in with a code until
 * now) is found once by the address, and the id is pinned. An empty studio takes only `OWNER_EMAIL`.
 */
export function decideGoogleSignIn(input: {
  identity: { sub: string; email: string; emailVerified: boolean };
  bySub: SignInStaffRow | null;
  byEmail: SignInStaffRow | null;
  staffCount: number;
  ownerEmail: string | undefined;
  now: Date;
}): GoogleSignInVerdict {
  const { identity, bySub, byEmail } = input;
  const refuse = (code: GoogleSignInRefusal): GoogleSignInVerdict => ({
    kind: 'refused',
    code,
  });
  if (!identity.emailVerified) return refuse('email_not_verified');
  if (bySub)
    return bySub.active
      ? { kind: 'sign-in', staffId: bySub.id, link: false }
      : refuse('account_inactive');
  if (input.staffCount === 0)
    return input.ownerEmail !== undefined &&
      identity.email.toLowerCase() === input.ownerEmail.toLowerCase()
      ? { kind: 'create-owner' }
      : refuse('not_set_up');
  if (!byEmail) return refuse('not_invited');
  if (!byEmail.active) return refuse('account_inactive');
  if (byEmail.googleSub !== null) return refuse('google_account_mismatch');
  const invitePending =
    byEmail.inviteTokenHash !== null && byEmail.inviteAcceptedAt === null;
  if (
    invitePending &&
    (byEmail.inviteTokenExpiresAt === null ||
      byEmail.inviteTokenExpiresAt.getTime() <= input.now.getTime())
  )
    return refuse('invite_expired');
  return { kind: 'sign-in', staffId: byEmail.id, link: true };
}
