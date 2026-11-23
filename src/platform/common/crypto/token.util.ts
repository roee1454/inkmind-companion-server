import { createHash, randomBytes } from 'node:crypto';

/** An opaque, URL-safe secret with 256 bits of entropy. Only its hash is ever stored. */
export function generateToken(): string {
  return randomBytes(32).toString('base64url');
}

/** SHA-256 is enough for tokens this random; no salt or slow hash is needed. */
export function hashToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}
