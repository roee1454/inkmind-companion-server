// The HTTP client every scenario uses. Each call is appended to http.log as a request IntelliJ's HTTP
// Client can replay, so a failing run can be re-entered by hand (`### scenario / step` headings).
import assert from 'node:assert/strict';
import { appendFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { users } from '../fixtures.mjs';

const TOKEN_TTL_MS = 10 * 60 * 1000; // access tokens live 15 minutes
const varOf = (role) => (role === 'owner' ? 'token' : `token_${role}`);
const strip = (s) => String(s).replace(/\u001b\[[0-9;]*m/g, '');

export function createHttp({ base, logFile }) {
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

    async token(role) {
      const cached = tokens.get(role);
      if (cached && Date.now() - cached.at < TOKEN_TTL_MS) return cached.token;
      const user = users[role];
      assert.ok(user, `no fixture user "${role}"`);
      const r = await http.api('POST', '/auth/login', { as: null, body: { email: user.email, password: user.password } });
      assert.equal(r.status, 200, `login as ${role} -> ${r.status} ${JSON.stringify(r.body)}`);
      http.setToken(role, r.body.accessToken);
      return r.body.accessToken;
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
      if (/\/auth\/(login|bootstrap)$/.test(path) && res.ok) {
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
