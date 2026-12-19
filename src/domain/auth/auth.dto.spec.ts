import { inviteAcceptSchema } from './auth.dto.js';

describe('inviteAcceptSchema', () => {
  const valid = { token: 'valid_crypto_token_123', phone: '0521234567' };

  it('accepts a token and a valid phone', () => {
    expect(inviteAcceptSchema.safeParse(valid).success).toBe(true);
  });

  it('rejects a phone number under 9 characters', () => {
    const result = inviteAcceptSchema.safeParse({ ...valid, phone: '12345' });
    expect(!result.success && result.error.issues[0]?.message).toBe(
      'נא להזין מספר טלפון תקין',
    );
  });

  it('needs a token', () => {
    expect(inviteAcceptSchema.safeParse({ ...valid, token: '' }).success).toBe(
      false,
    );
  });
});
