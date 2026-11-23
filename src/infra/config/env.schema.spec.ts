import { validateEnv } from './env.schema.js';

const valid = {
  APP_URL: 'http://localhost:3000',
  DATABASE_URL: 'postgresql://u:p@localhost:5442/db',
  REDIS_URL: 'redis://localhost:6392',
  JWT_SECRET: 'x'.repeat(32),
  ENCRYPTION_KEY: Buffer.alloc(32, 1).toString('base64'),
  S3_ENDPOINT: 'http://localhost:9002',
  S3_REGION: 'us-east-1',
  S3_BUCKET: 'inkmind',
  S3_ACCESS_KEY: 'a',
  S3_SECRET_KEY: 'b',
};

describe('validateEnv', () => {
  it('applies defaults and coerces numbers', () => {
    const env = validateEnv({ ...valid, PORT: '4000' });
    expect(env.PORT).toBe(4000);
    expect(env.NODE_ENV).toBe('development');
    expect(env.SMTP_PORT).toBe(587);
  });

  it('lists every invalid variable in one error', () => {
    expect(() =>
      validateEnv({ ...valid, JWT_SECRET: 'short', ENCRYPTION_KEY: 'abc' }),
    ).toThrow(/JWT_SECRET[\s\S]*ENCRYPTION_KEY/);
  });

  it('rejects a missing required variable', () => {
    const { DATABASE_URL: _omit, ...rest } = valid;
    expect(() => validateEnv(rest)).toThrow(/DATABASE_URL/);
  });
});
