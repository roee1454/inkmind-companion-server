import { describe, expect, it } from 'vitest';
import { signOAuthState, verifyOAuthState } from './google-oauth-state.js';

const secret = 'a-long-enough-secret-for-the-test-0123456789';

describe('the OAuth state', () => {
  it('carries who is connecting, and nothing else can be put in it', () => {
    expect(verifyOAuthState(signOAuthState('staff1', secret), secret)).toEqual({
      staffId: 'staff1',
    });
  });

  it('rejects another secret, a forged staff id and garbage', () => {
    const state = signOAuthState('staff1', secret);
    expect(
      verifyOAuthState(state, 'another-secret-another-secret-another'),
    ).toBeNull();
    const [, signature] = state.split('.');
    const forged = Buffer.from(
      JSON.stringify({ staffId: 'owner', ts: Date.now() }),
    ).toString('base64url');
    expect(verifyOAuthState(`${forged}.${signature}`, secret)).toBeNull();
    expect(verifyOAuthState('nonsense', secret)).toBeNull();
    expect(verifyOAuthState('', secret)).toBeNull();
  });

  it('expires after fifteen minutes and refuses one from the future', () => {
    const now = Date.now();
    const state = signOAuthState('staff1', secret, now);
    expect(verifyOAuthState(state, secret, now + 14 * 60_000)).toEqual({
      staffId: 'staff1',
    });
    expect(verifyOAuthState(state, secret, now + 16 * 60_000)).toBeNull();
    expect(
      verifyOAuthState(
        signOAuthState('staff1', secret, now + 10 * 60_000),
        secret,
        now,
      ),
    ).toBeNull();
  });
});
