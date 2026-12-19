#!/usr/bin/env node
// pnpm dev:flow: journeys through HTTP against a real server on a throwaway database. See README.md here.
import assert from 'node:assert/strict';
import { mkdirSync, rmSync, symlinkSync } from 'node:fs';
import { join } from 'node:path';
import * as fixtures from './fixtures.mjs';
import { startFakes } from './lib/fakes.mjs';
import {
  FLOW_DIR, WORK_DIR, SECRETS, assertFlowDatabase, build, copyDatabase, createMigratedDatabase, createServer,
  databaseExists, dropDatabase, fingerprint, flushFlowRedis, listFlowDatabases, loadSnapshotEntry, saveSnapshotIndex, snapshotDbName,
} from './lib/env.mjs';
import { helpers } from './lib/helpers.mjs';
import { createHttp, writeHttpEnv } from './lib/http.mjs';
import { loadScenarios, selectScenarios } from './lib/scenario.mjs';

const args = process.argv.slice(2);
const flag = (n) => args.includes(`--${n}`);
const value = (n) => {
  const i = args.findIndex((a) => a === `--${n}` || a.startsWith(`--${n}=`));
  if (i < 0) return undefined;
  return args[i].includes('=') ? args[i].split('=').slice(1).join('=') : args[i + 1];
};
const list = (v) => v?.split(',').map((s) => s.trim()).filter(Boolean);

const PORT = Number(process.env.FLOW_PORT ?? 3100);
const FAKE_PORT = Number(process.env.FLOW_FAKE_PORT ?? 3101);
const until = list(value('until') ?? value('only'));
const from = value('from');
const stopAt = value('stop-at');
const db = value('db') ?? 'inkmind_flow';
const keep = flag('keep') || Boolean(stopAt);
const snapshots = !flag('no-snapshots');

if (flag('help')) {
  console.log(`pnpm dev:flow [--until a,b] [--from scenario] [--stop-at "step text"] [--keep] [--db inkmind_demo] [--no-snapshots] [--no-build] [--list]
  --until     run these scenarios and what they need (default: all)
  --from      restore the database as it was after this scenario (a snapshot of an earlier run) and continue
  --stop-at   pause before the first step whose name contains this text and leave everything running
  --keep      leave the server and fakes running afterwards (Ctrl+C stops them)
  --db        database name, inkmind_flow or inkmind_demo...: a demo database survives later default runs
  --list      name the scenarios
  --clean     drop every database the flow made (inkmind_flow*, inkmind_demo*) and exit`);
  process.exit(0);
}

if (flag('clean')) {
  const names = await listFlowDatabases();
  for (const n of names) (assertFlowDatabase(n), await dropDatabase(n), console.log(`dropped ${n}`));
  console.log(names.length ? `${names.length} databases dropped` : 'nothing to drop');
  process.exit(0);
}

const all = await loadScenarios();
if (flag('list')) {
  for (const s of all) console.log(`${s.name.padEnd(16)} ${String(Object.keys(s.steps).length).padStart(2)} steps  needs: ${s.needs.join(', ') || '-'}\n${' '.repeat(17)}${s.describe ?? ''}`);
  process.exit(0);
}

assertFlowDatabase(db);
const runId = new Date().toISOString().replace(/[:.]/g, '-');
const runDir = join(WORK_DIR, 'runs', runId);
mkdirSync(runDir, { recursive: true });
rmSync(join(WORK_DIR, 'latest'), { force: true });
symlinkSync(runDir, join(WORK_DIR, 'latest'));
const logFile = join(runDir, 'server.log');
const httpLog = join(runDir, 'http.log');
const mailDir = join(runDir, 'mail');

const strip = (s) => String(s).replace(/\u001b\[[0-9;]*m/g, '');
const clip = (v, n = 600) => {
  const s = typeof v === 'string' ? v : JSON.stringify(v);
  return s && s.length > n ? `${s.slice(0, n)}…` : s;
};

let fakes;
let server;
const results = new Map(); // scenario -> 'passed' | 'failed' | 'skipped'
let passed = 0;
let failed = 0;
let skipped = 0;
let known = 0;
let paused = false;
const started = Date.now();

const shutdown = async (code) => {
  const within = (p, ms) => Promise.race([p, new Promise((r) => setTimeout(r, ms))]);
  await within(server?.stop(), 10_000);
  await within(fakes?.close(), 3_000);
  process.exit(code);
};
for (const sig of ['SIGINT', 'SIGTERM']) process.on(sig, () => shutdown(130));

try {
  if (!flag('no-build')) {
    console.log('Building…');
    build();
  }
  fakes = await startFakes({ graphPort: FAKE_PORT, modelPort: FAKE_PORT + 1 });
  server = createServer({ db, port: PORT, graphUrl: fakes.graphUrl, modelUrl: fakes.modelUrl, logFile, mailDir });

  // ---------------------------------------------------------------- database: fresh, or restored from a snapshot
  let state = {};
  const done = new Set();
  if (from) {
    const entry = loadSnapshotEntry(from);
    if (!entry) throw new Error(`no snapshot after "${from}". Run the chain up to it first (it is saved after every passing scenario).`);
    if (entry.fingerprint !== fingerprint(entry.done)) throw new Error(`the snapshot after "${from}" is stale (migrations, the runner or a scenario changed). Run again without --from.`);
    if (!(await databaseExists(snapshotDbName(from)))) throw new Error(`the snapshot database for "${from}" is gone. Run again without --from.`);
    await copyDatabase(snapshotDbName(from), db);
    state = entry.state;
    entry.done.forEach((n) => (done.add(n), results.set(n, 'restored')));
    console.log(`Restored the database after "${from}" (already done: ${entry.done.join(', ')})`);
  } else {
    await createMigratedDatabase(db);
  }
  await flushFlowRedis();
  await server.start();
  writeHttpEnv(join(runDir, 'http-client.env.json'), server.base);

  const http = createHttp({ base: server.base, logFile: httpLog, db });
  const ctx = {
    ...http,
    ...helpers(http),
    assert,
    fixtures,
    state,
    secrets: SECRETS,
    whatsapp: fakes.whatsapp,
    model: fakes.model,
    inDays: fixtures.inDays,
    api: http.api,
    ok: http.ok,
    fails: http.fails,
  };
  console.log(`Server ${server.base} · database ${db} · fake WhatsApp ${fakes.graphUrl} · fake model ${fakes.modelUrl}`);
  console.log(`Replayable log: ${httpLog}\n`);

  const selected = selectScenarios(all, until).filter((s) => !done.has(s.name));
  const ran = [...done];

  scenarios: for (const s of selected) {
    const blocked = s.needs.find((n) => !['passed', 'restored'].includes(results.get(n)));
    console.log(`${s.name}${s.describe ? `  (${s.describe})` : ''}`);
    if (blocked) {
      results.set(s.name, 'skipped');
      skipped++;
      console.log(`  SKIPPED: "${blocked}" did not pass\n`);
      continue;
    }
    for (const [step, def] of Object.entries(s.steps)) {
      const { run, knownBug } = typeof def === 'function' ? { run: def } : def;
      if (stopAt && step.includes(stopAt)) {
        console.log(`  PAUSED before "${step}"\n`);
        paused = true;
        break scenarios;
      }
      http.where.scenario = s.name;
      http.where.step = step;
      const offset = server.logOffset();
      const t0 = Date.now();
      try {
        await run(ctx);
        if (knownBug) throw new Error(`this step is marked as a known bug (${knownBug}) but passed: the bug is fixed, remove the marker`);
        passed++;
        console.log(`  PASS ${step} (${Date.now() - t0} ms)`);
      } catch (e) {
        if (knownBug && !e.message.includes('but passed')) {
          known++;
          console.log(`  KNOWN BUG ${step}\n       ${knownBug}\n       (${strip(e.message).split('\n')[0]})`);
          continue;
        }
        failed++;
        results.set(s.name, 'failed');
        console.log(`  FAIL ${step}\n       ${strip(e.message).split('\n').join('\n       ')}`);
        if (http.last) console.log(`       last call: ${http.last.method} ${http.last.path} -> ${http.last.status}\n       request:  ${clip(http.last.request)}\n       response: ${clip(http.last.response)}`);
        const logged = strip(server.logSince(offset)).split('\n').filter((l) => /error|warn|exception|fail/i.test(l)).slice(-8);
        if (logged.length) console.log(`       server log:\n${logged.map((l) => `         ${l.slice(0, 220)}`).join('\n')}`);
        console.log(`       replay: ${httpLog} (search "### ${s.name} / ${step}")\n`);
        continue scenarios;
      }
    }
    results.set(s.name, 'passed');
    ran.push(s.name);
    console.log('');
    if (snapshots) {
      // CREATE DATABASE ... TEMPLATE needs the source idle, so the server stops for the copy.
      await server.stop();
      await copyDatabase(db, snapshotDbName(s.name));
      saveSnapshotIndex(s.name, { done: [...ran], state: JSON.parse(JSON.stringify(state)), fingerprint: fingerprint(ran) });
      await server.start();
    }
  }

  if (keep) {
    console.log(`${failed ? 'FAILED' : 'Done'}: ${passed} passed, ${failed} failed. Left running${paused ? ` (paused before "${stopAt}")` : ''}:`);
    console.log(`  API       ${server.base}   (Swagger: http://localhost:${PORT}/docs)`);
    console.log(`  sign in   there is no emailed code: sign in with Google (OWNER_EMAIL) or a passkey, or let the harness mint a session (ctx.signIn)`);
    console.log(`  requests  ${httpLog} (+ http-client.env.json beside it): open in IntelliJ and run from the step you want`);
    console.log('  WhatsApp  messages the server sends are kept by the fake in this process, so they appear nowhere else');
    console.log('  Ctrl+C to stop.');
    await new Promise(() => {}); // the signal handler stops the server and exits
  }
} catch (e) {
  failed++;
  console.error(`\nSetup failed: ${e.message}`);
  if (server) console.error(`Server log: ${logFile}`);
} finally {
  const within = (p, ms = 10_000) => Promise.race([p, new Promise((r) => setTimeout(r, ms))]);
  await within(server?.stop());
  await within(fakes?.close(), 3_000);
}

const total = `${passed} passed, ${failed} failed${known ? `, ${known} known bugs` : ''}${skipped ? `, ${skipped} scenarios skipped` : ''}`;
console.log(`\n${failed ? 'FAILED' : 'All passed'}: ${total} in ${((Date.now() - started) / 1000).toFixed(1)}s`);
if (failed) console.log(`Server log: ${logFile}\nReplay:     ${httpLog}`);
process.exit(failed ? 1 : 0);
