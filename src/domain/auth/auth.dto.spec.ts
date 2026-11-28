import {
  bootstrapSchema,
  codeVerifySchema,
  inviteAcceptSchema,
} from './auth.dto.js';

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

describe('bootstrapSchema', () => {
  const valid = {
    name: 'דנה כהן',
    email: 'dana@studio.test',
    phone: '0501234567',
    code: '042917',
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
    [{ code: '12345' }, 'הקוד מורכב מ-6 ספרות'],
  ])('rejects %j with its message', (change, message) => {
    const result = bootstrapSchema.safeParse({ ...valid, ...change });
    expect(!result.success && result.error.issues[0]?.message).toBe(message);
  });
});

describe('codeVerifySchema', () => {
  it('takes exactly six digits, with surrounding spaces trimmed', () => {
    const ok = codeVerifySchema.safeParse({
      email: 'a@b.co',
      code: ' 042917 ',
    });
    expect(ok.success && ok.data.code).toBe('042917');
    for (const code of ['', '12345', '1234567', '12ab56', '٠٤٢٩١٧'])
      expect(
        codeVerifySchema.safeParse({ email: 'a@b.co', code }).success,
      ).toBe(false);
  });
});
