const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]']);

/**
 * e2e tests run against their own database (`inkmind_test`) so they can truncate tables freely. They never read
 * `DATABASE_URL` or `.env`: that is the developer's own database, and it may point at a server that is not local.
 * Set `TEST_DATABASE_URL` to use another local Postgres.
 */
export function testDatabaseUrl(): string {
  const url = new URL(
    process.env.TEST_DATABASE_URL ??
      'postgresql://inkmind:inkmind@localhost:5442/inkmind_test',
  );
  if (!LOCAL_HOSTS.has(url.hostname))
    throw new Error(
      `The e2e tests create and wipe their database; refusing the non-local host "${url.hostname}".`,
    );
  return url.toString();
}
