import { createHmac } from 'node:crypto';
import { isValidSignature } from './webhook-signature.guard.js';

const APP_SECRET = 'test-app-secret';

function sign(rawBody: string, secret: string): string {
  return `sha256=${createHmac('sha256', secret).update(rawBody).digest('hex')}`;
}

describe('isValidSignature', () => {
  it('accepts a correctly-signed body', () => {
    const body = '{"hello":"world"}';
    expect(isValidSignature(body, sign(body, APP_SECRET), APP_SECRET)).toBe(
      true,
    );
  });

  it('rejects a body signed with the wrong secret', () => {
    const body = '{"hello":"world"}';
    expect(isValidSignature(body, sign(body, 'wrong-secret'), APP_SECRET)).toBe(
      false,
    );
  });

  it('rejects a tampered body (signature no longer matches)', () => {
    const signature = sign('{"hello":"world"}', APP_SECRET);
    expect(
      isValidSignature('{"hello":"tampered"}', signature, APP_SECRET),
    ).toBe(false);
  });

  it('rejects a missing signature header', () => {
    expect(isValidSignature('{}', null, APP_SECRET)).toBe(false);
  });

  it('rejects when no app secret is configured', () => {
    const body = '{}';
    expect(isValidSignature(body, sign(body, APP_SECRET), '')).toBe(false);
  });

  it('rejects a malformed header (wrong scheme or non-hex)', () => {
    expect(isValidSignature('{}', 'sha1=deadbeef', APP_SECRET)).toBe(false);
    expect(isValidSignature('{}', 'sha256=not-hex-zz', APP_SECRET)).toBe(false);
  });
});
