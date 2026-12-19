import { canSignIn } from './can-sign-in.rules.js';

const now = new Date('2026-11-28T12:00:00Z');

describe('canSignIn', () => {
  const base = { active: true, inviteTokenHash: null, inviteAcceptedAt: null };
  it('is true for an active member and false for an inactive one', () => {
    expect(canSignIn(base)).toBe(true);
    expect(canSignIn({ ...base, active: false })).toBe(false);
  });
  it('is false while an invite is pending and true once it is accepted', () => {
    expect(canSignIn({ ...base, inviteTokenHash: 'h' })).toBe(false);
    expect(
      canSignIn({ ...base, inviteTokenHash: 'h', inviteAcceptedAt: now }),
    ).toBe(true);
  });
});
