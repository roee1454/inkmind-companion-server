import { createHmac, timingSafeEqual } from 'node:crypto';

const MAX_AGE_MS = 15 * 60_000;

/**
 * The `state` of the consent round trip: who is connecting, signed, so nobody can start a flow that
 * links their Google account to another artist (the old state was unsigned) and a link cannot be
 * replayed after fifteen minutes.
 */
export function signOAuthState(
  staffId: string,
  secret: string,
  now = Date.now(),
): string {
  const payload = Buffer.from(JSON.stringify({ staffId, ts: now })).toString(
    'base64url',
  );
  return `${payload}.${mac(payload, secret)}`;
}

export function verifyOAuthState(
  state: string,
  secret: string,
  now = Date.now(),
): { staffId: string } | null {
  const [payload, signature] = state.split('.');
  if (!payload || !signature) return null;
  const expected = Buffer.from(mac(payload, secret));
  const actual = Buffer.from(signature);
  if (expected.length !== actual.length || !timingSafeEqual(expected, actual))
    return null;
  try {
    const parsed = JSON.parse(
      Buffer.from(payload, 'base64url').toString('utf8'),
    ) as { staffId?: unknown; ts?: unknown };
    if (typeof parsed.staffId !== 'string' || typeof parsed.ts !== 'number')
      return null;
    if (now - parsed.ts > MAX_AGE_MS || parsed.ts > now + 60_000) return null;
    return { staffId: parsed.staffId };
  } catch {
    return null;
  }
}

const mac = (payload: string, secret: string) =>
  createHmac('sha256', secret).update(payload).digest('base64url');
