import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { pkceMatches } from './pkce.util.js';

describe('pkceMatches', () => {
  const verifier = 'a'.repeat(50);
  const challenge = createHash('sha256').update(verifier).digest('base64url');

  it('accepts the verifier behind the challenge', () =>
    expect(pkceMatches(verifier, challenge)).toBe(true));
  it('rejects any other verifier', () =>
    expect(pkceMatches('b'.repeat(50), challenge)).toBe(false));
  it('rejects a challenge of another length', () =>
    expect(pkceMatches(verifier, 'short')).toBe(false));
});
