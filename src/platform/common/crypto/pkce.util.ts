import { createHash, timingSafeEqual } from 'node:crypto';

/** PKCE S256: the challenge is the base64url SHA-256 of the verifier the client keeps to itself. */
export function pkceMatches(verifier: string, challenge: string): boolean {
  const expected = createHash('sha256').update(verifier).digest('base64url');
  const a = Buffer.from(expected);
  const b = Buffer.from(challenge);
  return a.length === b.length && timingSafeEqual(a, b);
}
