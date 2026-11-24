import { describe, expect, it } from 'vitest';
import { isValidHealthWebhookSecret } from './health-webhook-secret.guard.js';

describe('Secret Verification (Constant-Time)', () => {
  it('accepts exact match', () => {
    expect(
      isValidHealthWebhookSecret('test-secret-123', 'test-secret-123'),
    ).toBe(true);
  });

  it('rejects wrong secret', () => {
    expect(isValidHealthWebhookSecret('wrong-secret', 'test-secret-123')).toBe(
      false,
    );
  });

  it('rejects null or empty secret', () => {
    expect(isValidHealthWebhookSecret(null, 'test-secret-123')).toBe(false);
    expect(isValidHealthWebhookSecret('', 'test-secret-123')).toBe(false);
  });

  it('allows any request if no webhook secret is configured in env', () => {
    expect(isValidHealthWebhookSecret(null, '')).toBe(true);
    expect(isValidHealthWebhookSecret('', '')).toBe(true);
    expect(isValidHealthWebhookSecret('anything', '')).toBe(true);
    // Production never runs open.
    expect(isValidHealthWebhookSecret(null, '', true)).toBe(false);
  });
});
