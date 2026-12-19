import { describe, expect, it } from 'vitest';
import {
  decideGoogleSignIn,
  type SignInStaffRow,
} from './google-signin.rules.js';

const now = new Date('2026-12-19T10:00:00Z');
const identity = { sub: 'g-1', email: 'dana@studio.test', emailVerified: true };
const member = (over: Partial<SignInStaffRow> = {}): SignInStaffRow => ({
  id: 's-1',
  email: 'dana@studio.test',
  active: true,
  googleSub: null,
  inviteTokenHash: null,
  inviteAcceptedAt: null,
  inviteTokenExpiresAt: null,
  ...over,
});
const decide = (over: Partial<Parameters<typeof decideGoogleSignIn>[0]>) =>
  decideGoogleSignIn({
    identity,
    bySub: null,
    byEmail: null,
    staffCount: 3,
    ownerEmail: undefined,
    now,
    ...over,
  });

describe('decideGoogleSignIn', () => {
  it('refuses an address Google has not verified', () => {
    expect(
      decide({
        identity: { ...identity, emailVerified: false },
        bySub: member(),
      }),
    ).toEqual({ kind: 'refused', code: 'email_not_verified' });
  });

  it('signs in the member pinned to the Google account, without linking again', () => {
    expect(decide({ bySub: member({ googleSub: 'g-1' }) })).toEqual({
      kind: 'sign-in',
      staffId: 's-1',
      link: false,
    });
  });

  it('refuses a pinned member who was deactivated', () => {
    expect(
      decide({ bySub: member({ googleSub: 'g-1', active: false }) }),
    ).toEqual({ kind: 'refused', code: 'account_inactive' });
  });

  it('links a member found by address who has no Google account yet', () => {
    expect(decide({ byEmail: member() })).toEqual({
      kind: 'sign-in',
      staffId: 's-1',
      link: true,
    });
  });

  it('accepts an invite that is still valid', () => {
    const invited = member({
      inviteTokenHash: 'h',
      inviteTokenExpiresAt: new Date('2026-12-20T00:00:00Z'),
    });
    expect(decide({ byEmail: invited })).toMatchObject({
      kind: 'sign-in',
      link: true,
    });
  });

  it('refuses an expired invite', () => {
    const invited = member({
      inviteTokenHash: 'h',
      inviteTokenExpiresAt: new Date('2026-12-19T09:00:00Z'),
    });
    expect(decide({ byEmail: invited })).toEqual({
      kind: 'refused',
      code: 'invite_expired',
    });
  });

  it('refuses another Google account with the address of a pinned member', () => {
    expect(decide({ byEmail: member({ googleSub: 'g-other' }) })).toEqual({
      kind: 'refused',
      code: 'google_account_mismatch',
    });
  });

  it('refuses an inactive member found by address', () => {
    expect(decide({ byEmail: member({ active: false }) })).toEqual({
      kind: 'refused',
      code: 'account_inactive',
    });
  });

  it('refuses an address that is not on the team', () => {
    expect(decide({})).toEqual({ kind: 'refused', code: 'not_invited' });
  });

  it('creates the owner of an empty studio from OWNER_EMAIL, ignoring case', () => {
    expect(decide({ staffCount: 0, ownerEmail: 'Dana@Studio.test' })).toEqual({
      kind: 'create-owner',
    });
  });

  it('refuses anyone else while the studio is empty, and everyone without OWNER_EMAIL', () => {
    expect(decide({ staffCount: 0, ownerEmail: 'boss@studio.test' })).toEqual({
      kind: 'refused',
      code: 'not_set_up',
    });
    expect(decide({ staffCount: 0 })).toEqual({
      kind: 'refused',
      code: 'not_set_up',
    });
  });
});
