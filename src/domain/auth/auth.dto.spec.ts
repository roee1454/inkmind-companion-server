import {
  bootstrapSchema,
  inviteAcceptSchema,
  passwordResetConfirmSchema,
} from './auth.dto.js';

// Ported from the old app's team-tab.test.ts (acceptStaffInviteSchema) and the auth server functions' schemas.
// One deliberate difference: there is no `passwordConfirm` field. The app checks that the two entries match.
describe('inviteAcceptSchema (was acceptStaffInviteSchema)', () => {
  const valid = {
    token: 'valid_crypto_token_123',
    password: 'securePassword123',
    phone: '0521234567',
  };

  it('accepts a password of 8 or more characters and a valid phone', () => {
    expect(inviteAcceptSchema.safeParse(valid).success).toBe(true);
  });

  it('rejects a password under 8 characters, with the same message', () => {
    const result = inviteAcceptSchema.safeParse({
      ...valid,
      password: '12345',
    });
    expect(!result.success && result.error.issues[0]?.message).toBe(
      'הסיסמה חייבת להכיל לפחות 8 תווים',
    );
  });

  it('rejects a phone number under 9 characters, with the same message', () => {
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

describe('bootstrapSchema (was bootstrapAdmin)', () => {
  const valid = {
    name: 'דנה כהן',
    email: 'dana@studio.test',
    phone: '0501234567',
    password: 'longenough1',
  };

  it('accepts a complete owner and normalizes the email', () => {
    const result = bootstrapSchema.safeParse({
      ...valid,
      email: ' Dana@Studio.TEST ',
      name: '  דנה כהן  ',
    });
    expect(result.success && result.data).toMatchObject({
      email: 'dana@studio.test',
      name: 'דנה כהן',
    });
  });

  it.each([
    [{ name: '' }, 'שם מלא הוא שדה חובה'],
    [{ email: 'nope' }, 'נא להזין אימייל תקין'],
    [{ phone: '123' }, 'נא להזין מספר טלפון תקין'],
    [{ password: 'short' }, 'הסיסמה חייבת להכיל לפחות 8 תווים'],
  ])('rejects %j with the same message as before', (change, message) => {
    const result = bootstrapSchema.safeParse({ ...valid, ...change });
    expect(!result.success && result.error.issues[0]?.message).toBe(message);
  });
});

describe('passwordResetConfirmSchema', () => {
  it('needs a token and a password of 8 or more characters', () => {
    expect(
      passwordResetConfirmSchema.safeParse({ token: 't', password: '12345678' })
        .success,
    ).toBe(true);
    expect(
      passwordResetConfirmSchema.safeParse({ token: 't', password: '1234567' })
        .success,
    ).toBe(false);
    expect(
      passwordResetConfirmSchema.safeParse({ token: '', password: '12345678' })
        .success,
    ).toBe(false);
  });
});
