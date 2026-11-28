import {
  LOGIN_CODE_MAX_PER_HOUR,
  canSignIn,
  checkSendAllowed,
  waitText,
} from './login-code.rules.js';

const at = (iso: string) => new Date(iso);
const now = at('2026-11-28T12:00:00Z');
const minutesAgo = (m: number) => new Date(now.getTime() - m * 60_000);

describe('checkSendAllowed', () => {
  it('allows the first code', () => {
    expect(checkSendAllowed([], now)).toEqual({ allowed: true });
  });

  it('asks for the rest of the minute after a recent send', () => {
    const lastSent = new Date(now.getTime() - 20_000);
    expect(checkSendAllowed([lastSent], now)).toEqual({
      allowed: false,
      retryAfterSeconds: 40,
    });
  });

  it('allows another code once a minute has passed', () => {
    expect(checkSendAllowed([minutesAgo(2)], now)).toEqual({ allowed: true });
  });

  it('stops after five in an hour and frees a slot when the oldest leaves the window', () => {
    const five = [50, 40, 30, 20, 10].map(minutesAgo);
    expect(five).toHaveLength(LOGIN_CODE_MAX_PER_HOUR);
    // The oldest (50 minutes ago) leaves the hour in 10 minutes.
    expect(checkSendAllowed(five, now)).toEqual({
      allowed: false,
      retryAfterSeconds: 600,
    });
  });
});

describe('waitText', () => {
  it('speaks in seconds up to a minute and a half, then in minutes', () => {
    expect(waitText(40)).toBe('אפשר לבקש קוד חדש בעוד 40 שניות.');
    expect(waitText(600)).toContain('10 דקות');
  });
});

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
