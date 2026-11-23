import { execSync } from 'node:child_process';
import pg from 'pg';
import { testDatabaseUrl } from './helpers/test-database-url.js';

/** Creates the test database if needed and applies every migration to it, once per run. */
export default async function setup(): Promise<void> {
  const url = testDatabaseUrl();
  const target = new URL(url);
  const name = target.pathname.slice(1);

  const admin = new pg.Client({
    connectionString: Object.assign(new URL(url), {
      pathname: '/postgres',
    }).toString(),
  });
  await admin.connect();
  const exists = await admin.query(
    'SELECT 1 FROM pg_database WHERE datname = $1',
    [name],
  );
  if (exists.rowCount === 0) await admin.query(`CREATE DATABASE "${name}"`);
  await admin.end();

  execSync('pnpm prisma migrate deploy', {
    stdio: 'pipe',
    env: { ...process.env, DATABASE_URL: url },
  });
}
