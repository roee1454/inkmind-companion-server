// The throwaway environment: a database, snapshots of it, and the server process on top of it.
import 'dotenv/config';
import { execFileSync, spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { createWriteStream, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { setTimeout as sleep } from 'node:timers/promises';
import { Redis } from 'ioredis';
import pg from 'pg';

export const ROOT = fileURLToPath(new URL('../../../', import.meta.url));
export const FLOW_DIR = fileURLToPath(new URL('../', import.meta.url));
export const WORK_DIR = '/tmp/dev-flow';

const baseDb = () => new URL(process.env.DATABASE_URL ?? 'postgresql://inkmind:inkmind@localhost:5442/inkmind');
export const dbUrl = (name) => {
  const u = baseDb();
  u.pathname = `/${name}`;
  u.search = '?schema=public';
  return u.toString();
};
const redisUrl = () => {
  const u = new URL(process.env.REDIS_URL ?? 'redis://localhost:6392');
  u.pathname = '/9'; // not the dev server's database index
  return u.toString();
};
/** The ids of the booking engine's timer jobs waiting in the flow's Redis (to check a timer was set). */
export async function timerJobIds() {
  const redis = new Redis(redisUrl(), { lazyConnect: true, maxRetriesPerRequest: 1 });
  try {
    await redis.connect();
    return await redis.zrange('bull:booking-timer:delayed', 0, -1);
  } finally {
    redis.disconnect();
  }
}

/** The flow's own Redis database (index 9): queues are not part of a snapshot, and a job left by a killed server would stall the worker. */
export async function flushFlowRedis() {
  const redis = new Redis(redisUrl(), { lazyConnect: true, maxRetriesPerRequest: 1 });
  try {
    await redis.connect();
    await redis.flushdb();
  } catch (e) {
    throw new Error(`Redis is not reachable (${e.message}). Run \`pnpm db:up\` first.`);
  } finally {
    redis.disconnect();
  }
}
const quote = (name) => `"${name.replace(/"/g, '')}"`;

/** The flow only ever drops databases it could have made. */
export function assertFlowDatabase(name) {
  const own = baseDb().pathname.slice(1);
  if (!/^inkmind_(flow|demo)[a-z0-9_]*$/.test(name) || name === own)
    throw new Error(`"${name}" is not a flow database: use a name like inkmind_flow or inkmind_demo (never your dev database "${own}").`);
}

async function admin(fn) {
  const client = new pg.Client({ connectionString: dbUrl('postgres') });
  try {
    await client.connect();
  } catch (e) {
    throw new Error(`Postgres is not reachable (${e.message}). Run \`pnpm db:up\` first.`);
  }
  try {
    return await fn(client);
  } finally {
    await client.end();
  }
}

export const dropDatabase = (name) => admin((c) => c.query(`DROP DATABASE IF EXISTS ${quote(name)} WITH (FORCE)`));

export async function createMigratedDatabase(name) {
  await admin(async (c) => {
    await c.query(`DROP DATABASE IF EXISTS ${quote(name)} WITH (FORCE)`);
    await c.query(`CREATE DATABASE ${quote(name)}`);
  });
  execFileSync('pnpm', ['prisma', 'migrate', 'deploy'], { cwd: ROOT, stdio: 'pipe', env: { ...process.env, DATABASE_URL: dbUrl(name) } });
}

/** Copies `source` to `copy`. The source must have no open connections: stop the server first. */
export const copyDatabase = (source, copy) =>
  admin(async (c) => {
    await c.query(`DROP DATABASE IF EXISTS ${quote(copy)} WITH (FORCE)`);
    await c.query(`CREATE DATABASE ${quote(copy)} TEMPLATE ${quote(source)}`);
  });

/** Every database the flow may have made: the working one, demo ones and the snapshots. */
export const listFlowDatabases = () =>
  admin(async (c) => (await c.query("SELECT datname FROM pg_database WHERE datname ~ '^inkmind_(flow|demo)'")).rows.map((r) => r.datname).filter((n) => n !== baseDb().pathname.slice(1)));

export const databaseExists = (name) => admin(async (c) => (await c.query('SELECT 1 FROM pg_database WHERE datname = $1', [name])).rowCount > 0);

// ---------------------------------------------------------------- snapshots

const snapshotIndex = join(WORK_DIR, 'snapshots.json');
export const snapshotDbName = (scenario) => `inkmind_flow_snap_${scenario.replace(/[^a-z0-9]/gi, '_')}`;
const readIndex = () => (existsSync(snapshotIndex) ? JSON.parse(readFileSync(snapshotIndex, 'utf8')) : {});

/** A snapshot is valid while the migrations, the runner and the scenarios that ran before it are unchanged. */
export function fingerprint(done) {
  const h = createHash('sha1');
  const files = [
    ...readdirSync(join(ROOT, 'prisma/migrations')).sort().map((d) => join(ROOT, 'prisma/migrations', d, 'migration.sql')),
    join(FLOW_DIR, 'fixtures.mjs'),
    ...readdirSync(join(FLOW_DIR, 'lib')).sort().map((f) => join(FLOW_DIR, 'lib', f)),
    ...done.map((n) => join(FLOW_DIR, 'scenarios', `${n}.mjs`)),
  ];
  for (const f of files) if (existsSync(f)) h.update(readFileSync(f));
  return h.digest('hex');
}

export function saveSnapshotIndex(scenario, entry) {
  mkdirSync(WORK_DIR, { recursive: true });
  writeFileSync(snapshotIndex, JSON.stringify({ ...readIndex(), [scenario]: entry }, null, 2));
}
export const loadSnapshotEntry = (scenario) => readIndex()[scenario] ?? null;

// ---------------------------------------------------------------- the server

const STRIPPED = ['GROQ_API_KEY', 'SMTP_HOST', 'SMTP_USERNAME', 'SMTP_PASSWORD', 'SMTP_FROM_ADDRESS', 'GOOGLE_OAUTH_CLIENT_ID', 'GOOGLE_OAUTH_CLIENT_SECRET', 'GOOGLE_OAUTH_REDIRECT_URI', 'VAPID_PUBLIC_KEY', 'VAPID_PRIVATE_KEY'];

export const SECRETS = { appSecret: 'flow-app-secret', verifyToken: 'flow-verify', healthSecret: 'flow-health-secret', phoneNumberId: 'flow-phone-id' };

export function serverEnv({ db, port, graphUrl, modelUrl, mailDir }) {
  const env = { ...process.env };
  for (const k of STRIPPED) delete env[k];
  return Object.assign(env, {
    PORT: String(port),
    APP_URL: `http://localhost:${port}`,
    DATABASE_URL: dbUrl(db),
    REDIS_URL: redisUrl(),
    // Vendors point at the local fakes; the credentials are placeholders that mean nothing anywhere else.
    WHATSAPP_GRAPH_URL: graphUrl,
    WHATSAPP_PHONE_NUMBER_ID: SECRETS.phoneNumberId,
    WHATSAPP_ACCESS_TOKEN: 'flow-access-token',
    WHATSAPP_BUSINESS_ACCOUNT_ID: 'flow-waba',
    WHATSAPP_APP_SECRET: SECRETS.appSecret,
    WHATSAPP_WEBHOOK_VERIFY_TOKEN: SECRETS.verifyToken,
    HEALTH_DECLARATION_WEBHOOK_SECRET: SECRETS.healthSecret,
    ANTHROPIC_API_KEY: 'flow-model-key',
    ANTHROPIC_BASE_URL: modelUrl,
    GEMINI_API_KEY: 'flow-model-key',
    GEMINI_BASE_URL: modelUrl,
    // Mail the server sends (invites) is written here as JSON files instead of going out.
    MAIL_OUTBOX_DIR: mailDir,
  });
}

export function createServer({ db, port, graphUrl, modelUrl, logFile, mailDir }) {
  const base = `http://localhost:${port}/v1`;
  let child = null;
  const server = {
    base,
    logFile,
    /** Bytes of log so far: the failure printout shows what the server logged after this point. */
    logOffset: () => (existsSync(logFile) ? readFileSync(logFile).length : 0),
    logSince: (offset) => readFileSync(logFile).subarray(offset).toString('utf8').replace(/\u001b\[[0-9;]*m/g, ''),

    async start() {
      const taken = await fetch(`${base}/health`).then(() => true, () => false);
      if (taken) throw new Error(`something already answers on ${base}: a flow server from an earlier run? Stop it, or set FLOW_PORT.`);
      const out = createWriteStream(logFile, { flags: 'a' });
      // A directory without `.env`: the app loads it from its working directory and would refill what was stripped.
      child = spawn('node', [join(ROOT, 'dist/main.js')], {
        env: serverEnv({ db, port, graphUrl, modelUrl, mailDir }),
        cwd: mkdtempSync(join(tmpdir(), 'inkmind-flow-')),
        stdio: ['ignore', 'pipe', 'pipe'],
      });
      child.stdout.pipe(out, { end: false });
      child.stderr.pipe(out, { end: false });
      // Say how the server ended: a crash otherwise leaves a log that just stops.
      child.once('exit', (code, signal) => out.write(`\n[dev-flow] server process exited (code ${code}, signal ${signal})\n`));
      for (let i = 0; i < 80; i++) {
        if (child.exitCode !== null) throw new Error(`the server exited (${child.exitCode}); see ${logFile}`);
        try {
          if ((await fetch(`${base}/health`)).ok) return;
        } catch {}
        await sleep(250);
      }
      child.kill();
      throw new Error(`the server did not answer on ${base}; see ${logFile}`);
    },

    async stop() {
      const proc = child;
      if (!proc || proc.exitCode !== null || proc.signalCode !== null) return;
      const exited = new Promise((r) => proc.once('exit', r));
      proc.kill('SIGTERM');
      // Escalate only if this very process is still up after the grace period; a timer left running would
      // kill the server that replaces it.
      const timer = setTimeout(() => proc.kill('SIGKILL'), 8000);
      await exited;
      clearTimeout(timer);
    },

    get pid() {
      return child?.pid;
    },
  };
  return server;
}

export const build = () => execFileSync('pnpm', ['build'], { cwd: ROOT, stdio: 'pipe' });
