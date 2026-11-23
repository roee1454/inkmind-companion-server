#!/usr/bin/env node
// Compares the old app's server surface with docs/parity/mapping.tsv, so nothing can be skipped silently.
//   node scripts/parity-check.mjs --old ~/Projects/InkmindHITM [--write]
// Surface checked: every `createServerFn` export, every file in src/routes/api, and the exported
// functions/consts of the files listed in HELPER_FILES (the P1 files now; add files as phases land).
// Exits 1 when an old item has no mapping row, or a row points at something that no longer exists.
import { readFileSync, readdirSync, writeFileSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const HELPER_FILES = [
  'features/analytics/server/analytics-core.server.ts',
  'features/analytics/utils/styles.ts',
  'features/mcp-assistant/server/agent.ts',
  'features/mcp-assistant/server/approval.ts',
  'features/mcp-assistant/server/prompts.ts',
  'features/mcp-assistant/server/waitlist-matcher.ts',
  'features/mcp-assistant/server/tool-servers/shared.ts',
  'features/mcp-assistant/server/tool-servers/analytics.server.ts',
  'features/mcp-assistant/server/tool-servers/calendar.server.ts',
  'features/mcp-assistant/server/tool-servers/customers.server.ts',
  'features/mcp-assistant/server/tool-servers/messaging.server.ts',
  'features/mcp-assistant/server/tool-servers/payments.server.ts',
  'features/mcp-assistant/server/tool-servers/projects.server.ts',
  'features/mcp-assistant/server/tool-servers/staff.server.ts',
  'features/mcp-assistant/server/tool-servers/waitlist.server.ts',
  'features/settings/server/helpers.server.ts',
  'features/settings/server/policy.ts',
  'features/settings/server/project-policy.ts',
  'features/settings/server/staff.ts',
  'features/settings/server/ai.ts',
  'features/settings/server/backups.ts',
  'features/settings/server/whatsapp-error-log.ts',
  'features/onboarding/server/onboarding.ts',
  'integrations/hebcal/hebcal.server.ts',
  'lib/server-urls.server.ts',
  'lib/mailer.server.ts',
  'lib/session.server.ts',
  'lib/closures.ts',
  'lib/project-policy.ts',
  // P2
  'features/customers/server/customer-lifecycle.server.ts',
  'features/customers/server/customer-overview.server.ts',
  'features/customers/server/customer-overview.ts',
  'features/customers/server/customers.ts',
  'features/leads/server/leads.ts',
  'features/notifications/server/notifications.ts',
  'features/notifications/server/web-push.ts',
  'features/conversations/server/messages.ts',
  'features/conversations/server/messages.server.ts',
  'lib/phone.ts',
  'lib/sanitization.ts',
  // P3
  'features/calendar/server/appointments.server.ts',
  'features/projects/server/project-milestones.server.ts',
  'features/projects/server/project-details.server.ts',
  'features/projects/server/pipeline.server.ts',
  'features/projects/server/customer-projects.server.ts',
  'features/projects/server/inquiry-project.server.ts',
  'features/payments/server/close-session.server.ts',
  'features/payments/server/project-finance.server.ts',
  'features/database/server/delete-entity.server.ts',
  'features/database/server/integrity-audit.server.ts',
  'features/database/server/integration-outbox.server.ts',
  'features/database/server/reset-data.server.ts',
];
const STATUSES = new Set(['done', 'merged', 'dropped']);
const PENDING = /^pending:P[1-6]$/;

const args = process.argv.slice(2);
const oldRoot = args[args.indexOf('--old') + 1];
if (!oldRoot) throw new Error('Pass --old <path to the old repo>');
const src = join(oldRoot.replace(/^~/, process.env.HOME), 'src');
const here = dirname(fileURLToPath(import.meta.url));
const mappingPath = join(here, '../docs/parity/mapping.tsv');

const walk = (dir) => readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(join(dir, e.name)) : [join(dir, e.name)]));
const rel = (p) => p.slice(src.length + 1);

const found = new Set();
for (const file of walk(src).filter((f) => /\.(ts|tsx)$/.test(f) && !/\.test\./.test(f))) {
  const text = readFileSync(file, 'utf8');
  for (const m of text.matchAll(/export const (\w+)\s*=\s*createServerFn/g)) found.add(`${rel(file)}\t${m[1]}`);
}
for (const file of readdirSync(join(src, 'routes/api'))) found.add(`routes/api/${file}\troute`);
for (const file of HELPER_FILES) {
  const text = readFileSync(join(src, file), 'utf8');
  for (const m of text.matchAll(/^export (?:async )?function (\w+)|^export const (\w+)\s*=/gm)) found.add(`${file}\t${m[1] ?? m[2]}`);
}

const rows = readFileSync(mappingPath, 'utf8').trim().split('\n').slice(1).map((l) => l.split('\t'));
const mapped = new Map(rows.map(([f, n, s, t]) => [`${f}\t${n}`, { s, t }]));

const problems = [];
for (const key of found) if (!mapped.has(key)) problems.push(`NOT MAPPED: ${key.replace('\t', ' # ')}`);
for (const key of mapped.keys()) if (!found.has(key)) problems.push(`STALE ROW (not in the old code): ${key.replace('\t', ' # ')}`);
for (const [key, { s }] of mapped) if (!STATUSES.has(s) && !PENDING.test(s)) problems.push(`BAD STATUS "${s}": ${key.replace('\t', ' # ')}`);

const count = (pred) => rows.filter(([, , s]) => pred(s)).length;
const summary = { total: rows.length, done: count((s) => s === 'done'), merged: count((s) => s === 'merged'), dropped: count((s) => s === 'dropped'), pending: count((s) => PENDING.test(s)) };

if (args.includes('--write')) {
  const byStatus = (title, pred) => {
    const list = rows.filter(([, , s]) => pred(s));
    return list.length ? `## ${title} (${list.length})\n\n| Old | Status | New / reason |\n|---|---|---|\n${list.map(([f, n, s, t]) => `| \`${f.replace(/^features\//, '')}\` ${n} | ${s} | ${t} |`).join('\n')}\n` : '';
  };
  const phases = ['P1', 'P2', 'P3', 'P4', 'P5', 'P6'];
  const md = `# Parity matrix: old server surface → new server

Generated by \`node scripts/parity-check.mjs --old <old repo> --write\` from \`docs/parity/mapping.tsv\`. The script fails when anything in the old code (server functions, API routes, exported helpers of the listed files) has no row, so nothing can be skipped silently. Edit the TSV, not this file.

Status: **done** ported (target given), **merged** folded into another endpoint or service, **dropped** removed on purpose (reason given), **pending:Pn** scheduled for phase n.

**${summary.total} items: ${summary.done} done, ${summary.merged} merged, ${summary.dropped} dropped, ${summary.pending} pending.**

${byStatus('Done', (s) => s === 'done')}
${byStatus('Merged', (s) => s === 'merged')}
${byStatus('Dropped on purpose', (s) => s === 'dropped')}
${phases.map((p) => byStatus(`Pending ${p}`, (s) => s === `pending:${p}`)).join('\n')}`;
  writeFileSync(join(here, '../docs/parity/matrix.md'), md.replace(/\n{3,}/g, '\n\n'));
}

console.log(JSON.stringify(summary));
if (problems.length) {
  console.error(problems.join('\n'));
  process.exit(1);
}
console.log('Parity mapping is complete.');
