import 'dotenv/config';

/** e2e tests run against their own database (`inkmind_test`) so they can truncate tables freely. */
export function testDatabaseUrl(): string {
  const url = new URL(
    process.env.DATABASE_URL ??
      'postgresql://inkmind:inkmind@localhost:5442/inkmind',
  );
  url.pathname = '/inkmind_test';
  return url.toString();
}
