#!/usr/bin/env node
// The gate of docs/refactor/rulebook.md rule 21.
//   pnpm verify                          the full gate: what "done" means
//   pnpm verify --quick                  without e2e and the OpenAPI steps: the inner loop, never "done"
//   pnpm verify --allow-openapi-change   for a commit that carries an approved BC-xxx
// e2e needs `pnpm db:up`.
import { spawnSync } from 'node:child_process';
import net from 'node:net';

const args = new Set(process.argv.slice(2));
const quick = args.has('--quick');
const allowOpenapiChange = args.has('--allow-openapi-change');

const pnpm = (label, script, extra = {}) => ({
  label,
  cmd: 'pnpm',
  args: [script],
  ...extra,
});
const steps = [
  pnpm('TypeScript', 'typecheck'),
  pnpm('Lint (oxlint)', 'lint'),
  pnpm('Boundaries: layers, tiers, cycles, rules purity', 'check:deps'),
  pnpm(
    'Boundaries: writers, suffixes, entry points, size, comments',
    'check:structure',
  ),
  pnpm('Unit tests', 'test'),
];
if (!quick) {
  steps.push(pnpm('End-to-end tests', 'test:e2e', { needsPostgres: true }));
  steps.push(pnpm('OpenAPI in sync with the code', 'openapi:check'));
  steps.push({
    label: 'OpenAPI unchanged since the last commit',
    cmd: 'git',
    args: ['diff', '--exit-code', '--stat', 'HEAD', '--', 'openapi.json'],
    skip: allowOpenapiChange && '--allow-openapi-change',
  });
}

function run({ label, cmd, args: cmdArgs }) {
  process.stdout.write(`  [..] ${label}... `);
  const started = Date.now();
  const r = spawnSync(cmd, cmdArgs, { encoding: 'utf8', maxBuffer: 1 << 28 });
  const seconds = ((Date.now() - started) / 1000).toFixed(1);
  const output = `${r.stdout ?? ''}${r.stderr ?? ''}`;
  if (r.status === 0) {
    const warnings = [...output.matchAll(/(\d+) warning/g)].reduce(
      (sum, m) => sum + Number(m[1]),
      0,
    );
    console.log(
      `PASS (${seconds}s${warnings ? `, ${warnings} warnings` : ''})`,
    );
    return true;
  }
  console.log(`FAILED (${seconds}s)`);
  console.error(`\n${output.trim().split('\n').slice(0, 100).join('\n')}\n`);
  return false;
}

const postgresUp = () =>
  new Promise((resolve) => {
    const socket = net.connect({
      host: 'localhost',
      port: 5442,
      timeout: 1000,
    });
    socket.on('connect', () => (socket.destroy(), resolve(true)));
    socket.on('error', () => resolve(false));
    socket.on('timeout', () => (socket.destroy(), resolve(false)));
  });

console.log(
  `Verification (${quick ? 'quick: not the definition of done' : 'full gate'})`,
);
for (const step of steps) {
  if (step.skip) {
    console.log(`  [..] ${step.label}... skipped (${step.skip})`);
    continue;
  }
  if (step.needsPostgres && !(await postgresUp())) {
    console.error(
      `  [..] ${step.label}... FAILED: Postgres is not running on localhost:5442. Run \`pnpm db:up\`.`,
    );
    process.exit(1);
  }
  if (!run(step)) process.exit(1);
}
console.log(
  quick
    ? '\nQuick checks passed. Run `pnpm verify` before committing.'
    : '\nAll checks passed.',
);
