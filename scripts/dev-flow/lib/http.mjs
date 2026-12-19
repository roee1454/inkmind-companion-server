// The HTTP client every scenario uses. Each call is appended to http.log as a request IntelliJ's HTTP
// Client can replay, so a failing run can be re-entered by hand (`### scenario / step` headings).
import assert from 'node:assert/strict';
import { appendFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { createHash, createHmac, randomBytes, randomUUID } from 'node:crypto';
import { dirname } from 'node:path';
import pg from 'pg';
import { dbUrl } from './env.mjs';
import { users } from '../fixtures.mjs';

const TOKEN_TTL_MS = 10 * 60 * 1000; // access tokens live 15 minutes
const varOf = (role) => (role === 'owner' ? 'token' : `token_${role}`);
const strip = (s) => String(s).replace(/\u001b\[[0-9;]*m/g, '');

const b64url = (x) => Buffer.from(x).toString('base64url');

/**
 * What a completed sign-in leaves behind, made straight in the database: sign-in is by Google (and passkeys), which the
 * harness cannot run, so it writes the member's row (the owner's, when the studio is empty: the same row the first
 * Google sign-in with OWNER_EMAIL makes) and a session as the server would issue it (an access JWT under JWT_SECRET,
 * and a refresh token stored by its hash).
 */
async function mintSession(db, role) {
  const user = users[role];
  assert.ok(user, `no fixture user "${role}"`);
  const secret = process.env.JWT_SECRET;
  assert.ok(secret, 'JWT_SECRET is not set (the harness reads it from .env, like the server)');
  const client = new pg.Client({ connectionString: dbUrl(db) });
  await client.connect();
  try {
    let { rows } = await client.query('SELECT id, name, email, phone, role FROM staff WHERE email = $1', [user.email]);
    if (!rows[0]) {
      assert.equal(role, 'owner', `${role} is not on the team yet: join through the invite first`);
      const id = randomUUID();
      await client.query(
        "INSERT INTO staff (id, email, \"emailVerified\", role, name, phone, active, \"updatedAt\") VALUES ($1, $2, true, 'owner', $3, $4, true, now())",
        [id, user.email, user.name, user.phone],
      );
      rows = (await client.query('SELECT id, name, email, phone, role FROM staff WHERE id = $1', [id])).rows;
    }
    const staff = rows[0];
    const now = Math.floor(Date.now() / 1000);
    const head = b64url(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
    const body = b64url(JSON.stringify({ sub: staff.id, iat: now, exp: now + 15 * 60 }));
    const accessToken = `${head}.${body}.${createHmac('sha256', secret).update(`${head}.${body}`).digest('base64url')}`;
    const refreshToken = randomBytes(32).toString('base64url');
    await client.query(
      "INSERT INTO refresh_tokens (id, \"staffId\", \"familyId\", \"tokenHash\", \"expiresAt\") VALUES ($1, $2, $3, $4, now() + interval '30 days')",
      [randomUUID(), staff.id, randomUUID(), createHash('sha256').update(refreshToken).digest('hex')],
    );
    return { accessToken, refreshToken, expiresIn: 900, staff: { ...staff, isAdmin: staff.role !== 'staff' } };
  } finally {
    await client.end();
  }
}

export function createHttp({ base, logFile, db }) {
  mkdirSync(dirname(logFile), { recursive: true });
  writeFileSync(logFile, `### dev-flow run ${new Date().toISOString()}\n# host: ${base}\n\n`);
  const tokens = new Map(); // role -> { token, at }
  const http = {
    base,
    where: { scenario: '', step: '' },
    /** The last call, kept for the failure printout. */
    last: null,

    setToken(role, token) {
      tokens.set(role, { token, at: Date.now() });
    },

    /** Signs a fixture user in (see `mintSession`) and remembers the access token. */
    async signIn(role) {
      const session = await mintSession(db, role);
      http.setToken(role, session.accessToken);
      return session;
    },

    async token(role) {
      const cached = tokens.get(role);
      if (cached && Date.now() - cached.at < TOKEN_TTL_MS) return cached.token;
      return (await http.signIn(role)).accessToken;
    },

    /** `as`: a fixture role ('owner' by default), or null for no token. */
    async api(method, path, { body, as = 'owner', headers = {}, raw } = {}) {
      const token = as ? await http.token(as) : null;
      const reqHeaders = { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}), ...headers };
      const reqBody = raw ?? (body === undefined ? undefined : JSON.stringify(body));
      const res = await fetch(base + path, { method, headers: reqHeaders, body: reqBody }).catch((e) => {
        throw new Error(`${method} ${path}: the request failed (${e.cause?.code ?? e.cause?.message ?? e.message}); is the server still up?`);
      });
      const text = await res.text();
      let json = text;
      try {
        json = JSON.parse(text);
      } catch {}
      http.last = { method, path, status: res.status, request: raw ?? body, response: json };

      const lines = [`### ${http.where.scenario} / ${http.where.step}`, `${method} {{host}}${path}`];
      if (as) lines.push(`Authorization: Bearer {{${varOf(as)}}}`);
      for (const [k, v] of Object.entries(headers)) lines.push(`${k}: ${v}`);
      if (reqBody !== undefined) lines.push('Content-Type: application/json', '', typeof reqBody === 'string' ? reqBody : '');
      if (/\/auth\/invite\/accept$/.test(path) && res.ok) {
        const v = varOf(Object.keys(users).find((r) => users[r].email === body?.email) ?? 'owner');
        lines.push('', `> {% client.global.set("${v}", response.body.accessToken); %}`);
      }
      lines.push(`# -> ${res.status}`, ...strip(typeof json === 'string' ? json : JSON.stringify(json)).slice(0, 2000).split('\n').map((l) => `# ${l}`), '', '');
      appendFileSync(logFile, lines.join('\n'));
      return { status: res.status, body: json };
    },

    /** Expects one of `status` (any 2xx by default) and returns the body. */
    async ok(method, path, opts, status) {
      const r = await http.api(method, path, opts);
      const accepted = status ? [].concat(status) : null;
      const good = accepted ? accepted.includes(r.status) : r.status >= 200 && r.status < 300;
      assert.ok(good, `${method} ${path} -> ${r.status} ${strip(JSON.stringify(r.body)).slice(0, 400)}`);
      return r.body;
    },

    /** Expects exactly `status` (a refusal); returns the problem body. */
    async fails(method, path, opts, status) {
      const r = await http.api(method, path, opts);
      assert.equal(r.status, status, `${method} ${path} -> ${r.status} ${strip(JSON.stringify(r.body)).slice(0, 400)}`);
      return r.body;
    },
  };
  return http;
}

/** The environment file that goes with http.log. */
export function writeHttpEnv(file, base) {
  writeFileSync(file, JSON.stringify({ local: { host: base } }, null, 2) + '\n');
}
