#!/usr/bin/env node
// The checks of docs/refactor/rulebook.md that dependency-cruiser cannot do (rules 4, 5, 6, 8, 10,
// 12, 13, 14, 15, 16, 22). A file already in platform/, domain/ or flows/ fails the build on a
// violation.
//   node scripts/check-structure.mjs            errors in full, warnings counted
//   node scripts/check-structure.mjs --verbose  also list every warning
//   node scripts/check-structure.mjs --measure  compare today's code with the numbers in docs/refactor/README.md
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { DOMAIN_TIERS, layerOf, placementOf } from './layers.mjs';

// Rule 6 and 8: the one module that may create, update or delete each table. A new table is added here.
const OWNERS = {
  Staff: 'domain/staff',
  GoogleCredential: 'domain/staff',
  RefreshToken: 'domain/auth',
  AccessToken: 'domain/auth',
  OAuthClient: 'domain/auth',
  OAuthCode: 'domain/auth',
  LoginCode: 'domain/auth',
  AuthHandoff: 'domain/auth',
  PasskeyCredential: 'domain/auth',
  PasskeyChallenge: 'domain/auth',
  DeviceToken: 'domain/notifications',
  Notification: 'domain/notifications',
  Settings: 'domain/settings',
  StudioClosure: 'domain/closures',
  Faq: 'domain/faq',
  TimeBlock: 'domain/time-blocks',
  Conversation: 'domain/conversations',
  ConversationPreference: 'domain/conversations',
  Message: 'domain/conversations',
  BotTurn: 'domain/conversations',
  ParkedQuestion: 'domain/conversations',
  PastChat: 'domain/conversations',
  PastMessage: 'domain/conversations',
  Customer: 'domain/customers',
  Project: 'domain/projects',
  Payment: 'domain/payments',
  Appointment: 'domain/appointments',
  WaitlistEntry: 'domain/waitlist',
  BookingRequest: 'domain/booking-requests',
  HealthForm: 'domain/customers',
  Deposit: 'domain/payments',
  WhatsappErrorLog: 'domain/whatsapp',
  TemplateWording: 'domain/whatsapp',
  StateTransition: 'platform/history',
  OutboxEvent: 'platform/outbox',
  DeletionLog: 'platform/history',
  ChangeLog: 'platform/live',
  CostSnapshot: 'domain/costs',
  ModelUsage: 'domain/costs',
  SimulationRun: 'domain/costs',
};

// Rule 12. A new suffix is an edit to the rulebook first. Checked in domain/ and flows/ (the modules); platform/ and
// integrations/ hold vendor and infrastructure files that the rule does not describe.
// Rule 6 sees writes through `prisma`, `tx`, `db` and `trx`; a nested relation write or another alias is not caught.
const ROLE_SUFFIXES = [
  'module',
  'controller',
  'service',
  'dto',
  'rules',
  'mapper',
  'tools',
  'worker',
  'queue',
  'client',
  'guard',
  'decorator',
  'loader',
  'gateway',
];

// Rule 13: abstractions with two real implementations today. Reviewed by the owner.
const ABSTRACTION_ALLOW_LIST = ['ObjectStorage'];

const WRITE_OPS =
  'create|createMany|createManyAndReturn|update|updateMany|upsert|delete|deleteMany';
const READ_OPS =
  'findMany|findFirst|findFirstOrThrow|findUnique|findUniqueOrThrow|count|aggregate|groupBy';

const args = new Set(process.argv.slice(2));
const lines = (text) => text.split('\n').length - (text.endsWith('\n') ? 1 : 0);
const lineAt = (text, index) => text.slice(0, index).split('\n').length;

function walk(dir, out = []) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, e.name);
    if (e.isDirectory()) {
      if (full !== path.join('src', 'generated')) walk(full, out);
    } else if (e.name.endsWith('.ts')) out.push(full);
  }
  return out;
}

const files = walk('src').map((file) => {
  const text = fs.readFileSync(file, 'utf8');
  return {
    file,
    text,
    spec: file.endsWith('.spec.ts'),
    place: placementOf(file),
  };
});
const code = files.filter((f) => !f.spec);

const models = fs
  .readdirSync('prisma/schema')
  .flatMap((f) =>
    [
      ...fs
        .readFileSync(path.join('prisma/schema', f), 'utf8')
        .matchAll(/^model (\w+) /gm),
    ].map((m) => m[1]),
  );
const delegate = (model) => model[0].toLowerCase() + model.slice(1);
const modelOf = Object.fromEntries(models.map((m) => [delegate(m), m]));

const callRegex = (ops) =>
  new RegExp(
    `(?<![\\w$])(?:prisma|tx|db|trx)\\s*\\.\\s*(${Object.keys(modelOf).join('|')})\\s*\\.\\s*(${ops})\\s*\\(`,
    'g',
  );
const prismaCalls = (f, ops) =>
  [...f.text.matchAll(callRegex(ops))].map((m) => ({
    model: modelOf[m[1]],
    op: m[2],
    line: lineAt(f.text, m.index),
  }));

// Comments only: the old repo's ticket codes in a string or a prompt are not this rule's business.
function comments(text) {
  const out = [];
  let mode = null; // ' " ` // /*
  let start = 0;
  const flush = (end) =>
    out.push({ line: lineAt(text, start), text: text.slice(start, end) });
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    const next = text[i + 1];
    if (mode === '//') {
      if (c === '\n') (flush(i), (mode = null));
    } else if (mode === '/*') {
      if (c === '*' && next === '/') (flush(i), (mode = null), i++);
    } else if (mode === '`') {
      if (c === '\\') i++;
      else if (c === '`') mode = null;
    } else if (mode) {
      if (c === '\\') i++;
      else if (c === mode || c === '\n') mode = null;
    } else if (c === '/' && next === '/') ((mode = '//'), (start = i));
    else if (c === '/' && next === '*') ((mode = '/*'), (start = i), i++);
    else if (c === "'" || c === '"' || c === '`') mode = c;
  }
  return out;
}

const TICKET = new RegExp(
  /\b(?!(?:SHA|AES|UTF|ISO|RFC|HS|RS|ES|MD|TLS|SSL|BC)-)[A-Z]{2,6}-\d+\b|\bBug \d+\b|(?:^|[\s(])P[1-9]\)?(?=[\s.,;)]|$)/
    .source,
  'gm',
);

const checks = [];
const check = (name, rule, find) =>
  checks.push({ name, rule, findings: find() });
const at = (f, line, message) => ({
  file: f.file,
  line,
  message,
  level: f.warnOnly ? 'warn' : 'error',
});

check('one-writer-per-table', 'rules 6, 8, 9', () => {
  const missing = models
    .filter((m) => !OWNERS[m])
    .map((m) => ({
      file: 'scripts/check-structure.mjs',
      message: `model ${m} has no owner in OWNERS`,
      level: 'error',
    }));
  const writes = code.flatMap((f) =>
    prismaCalls(f, WRITE_OPS)
      .filter((c) => OWNERS[c.model] && OWNERS[c.model] !== f.place)
      .map((c) =>
        at(
          f,
          c.line,
          `${c.model}.${c.op} belongs to ${OWNERS[c.model]}, not ${f.place}`,
        ),
      ),
  );
  return [...missing, ...writes];
});

check('views-never-write', 'rule 15', () =>
  code
    .filter((f) => f.place === 'domain/views')
    .flatMap((f) =>
      [...f.text.matchAll(/\.\s*\$(executeRaw\w*)\b/g)].map((m) =>
        at(f, lineAt(f.text, m.index), `views use $${m[1]}`),
      ),
    ),
);

// The catalogue (BC-012) lists every code the API answers with. A code thrown but not listed is a type error
// already; this also catches casts, and a listed code nothing references any more.
const CATALOGUE = 'src/platform/common/errors/error-catalogue.ts';
check('error-codes', 'BC-012', () => {
  const catalogue = code.find((f) => f.file === CATALOGUE);
  if (!catalogue)
    return [
      {
        file: CATALOGUE,
        message: 'the error catalogue is missing',
        level: 'error',
      },
    ];
  const listed = new Map(
    [...catalogue.text.matchAll(/^ {2}(\w+): \{\s*status/gm)].map((m) => [
      m[1],
      lineAt(catalogue.text, m.index),
    ]),
  );
  const others = code.filter((f) => f !== catalogue);
  const thrown = others.flatMap((f) =>
    [...f.text.matchAll(/domainError\(\s*'(\w+)'/g)].map((m) => ({
      f,
      code: m[1],
      index: m.index,
    })),
  );
  const prefixes = others.flatMap((f) =>
    [...f.text.matchAll(/`(\w+_)\$\{/g)].map((m) => m[1]),
  );
  const referenced = (c) =>
    prefixes.some((p) => c.startsWith(p)) ||
    others.some((f) => f.text.includes(`'${c}'`));
  return [
    ...thrown
      .filter((t) => !listed.has(t.code))
      .map((t) =>
        at(
          t.f,
          lineAt(t.f.text, t.index),
          `code ${t.code} is not in the error catalogue`,
        ),
      ),
    ...[...listed]
      .filter(([c]) => !referenced(c))
      .map(([c, line]) => ({
        file: CATALOGUE,
        line,
        message: `code ${c} is listed but nothing references it`,
        level: 'error',
      })),
  ];
});

// Entry points: controllers, AI tools, workers and the health-declaration webhook service. The whatsapp inbound
// services also write through Prisma; the spec does not count them as entry points, so neither does this.
const ENTRY = /\.(controller|tools|worker)\.ts$|webhook[^/]*\.service\.ts$/;
// `prisma.<model>` or `prisma.$x` reaches the database; passing `prisma` on, or `Prisma.DbNull`, does not.
const usesPrisma = (f) =>
  /\b(PrismaService|PrismaClient)\b|\bprisma\s*\.\s*[$a-z]/.test(f.text);
check('no-prisma-in-entry-points', 'rule 10', () =>
  code
    .filter((f) => ENTRY.test(f.file) && usesPrisma(f))
    .map((f) => at(f, 1, 'entry point uses Prisma: call a domain service')),
);

const hasSuffix = (file) =>
  ROLE_SUFFIXES.some((s) => file.endsWith(`.${s}.ts`));
check('role-suffix', 'rule 12', () =>
  code
    .filter(
      (f) =>
        ['domain', 'flows'].includes(layerOf(f.place)) && !hasSuffix(f.file),
    )
    .map((f) => at(f, 1, `no role suffix (${ROLE_SUFFIXES.join(', ')})`)),
);

check('file-size', 'rule 14', () =>
  code.flatMap((f) => {
    const n = lines(f.text);
    if (n > 500) return [at(f, 1, `${n} lines, the limit is 500`)];
    if (n > 300)
      return [{ ...at(f, 1, `${n} lines, over 300`), level: 'warn' }];
    return [];
  }),
);

// Rule 22: files that sit directly in one folder, specs excluded. Sub-folders count on their own.
const FOLDER_WARN = 10;
const FOLDER_FAIL = 20;
check('folder-size', 'rule 22', () => {
  const perFolder = new Map();
  for (const f of code) {
    if (!/^src\/(domain|flows|platform|integrations)\//.test(f.file)) continue;
    const dir = path.dirname(f.file);
    perFolder.set(dir, (perFolder.get(dir) ?? 0) + 1);
  }
  return [...perFolder].flatMap(([dir, n]) => {
    if (n > FOLDER_FAIL)
      return [
        {
          file: dir,
          message: `${n} files directly in the folder, the limit is ${FOLDER_FAIL}; group them in sub-folders by concept`,
          level: 'error',
        },
      ];
    if (n > FOLDER_WARN)
      return [
        {
          file: dir,
          message: `${n} files directly in the folder, over ${FOLDER_WARN}`,
          level: 'warn',
        },
      ];
    return [];
  });
});

check('no-ticket-codes', 'rule 16', () =>
  [
    ...files,
    ...walk('test').map((file) => ({
      file,
      text: fs.readFileSync(file, 'utf8'),
      warnOnly: true,
    })),
  ].flatMap((f) =>
    comments(f.text).flatMap((c) =>
      [...c.text.matchAll(TICKET)].map((m) =>
        at(
          f,
          c.line + c.text.slice(0, m.index).split('\n').length - 1,
          `ticket code in a comment: ${m[0].trim()}`,
        ),
      ),
    ),
  ),
);

check('module-shape', 'rules 4, 5', () => {
  const dirs = [...new Set(files.map((f) => path.dirname(f.file)))];
  const roots = dirs.filter((d) => /^src\/(domain|flows)\/[^/]+$/.test(d));
  return roots.flatMap((root) => {
    const inRoot = files.filter((f) => f.file.startsWith(root + '/'));
    const moduleFiles = inRoot.filter((f) => f.file.endsWith('.module.ts'));
    const found = [];
    if (moduleFiles.length !== 1)
      found.push({
        file: root,
        message: `${moduleFiles.length} *.module.ts files, expected exactly one`,
        level: 'error',
      });
    for (const d of dirs.filter(
      (d) =>
        d.startsWith(root + '/') &&
        /(^|\/)(utils|helpers|common|shared)$/.test(d),
    ))
      found.push({ file: d, message: 'folder name is banned', level: 'error' });
    return found;
  });
});

check('no-needless-abstraction', 'rule 13', () =>
  code.flatMap((f) =>
    [
      ...f.text.matchAll(
        /\babstract class (\w+)|\b(?:class|interface) (\w*(?:Port|Factory|Base))\b/g,
      ),
    ]
      .filter((m) => !ABSTRACTION_ALLOW_LIST.includes(m[1] ?? m[2]))
      .map((m) =>
        at(
          f,
          lineAt(f.text, m.index),
          `${m[0]}: needs two implementations today or an entry in ABSTRACTION_ALLOW_LIST`,
        ),
      ),
  ),
);

function report() {
  let failed = false;
  for (const c of checks) {
    const errors = c.findings.filter((x) => x.level === 'error');
    const warnings = c.findings.filter((x) => x.level === 'warn');
    failed ||= errors.length > 0;
    const counts = [
      errors.length && `${errors.length} error(s)`,
      warnings.length && `${warnings.length} warning(s)`,
    ]
      .filter(Boolean)
      .join(', ');
    console.log(
      `${c.name} (${c.rule}): ${errors.length ? 'FAIL' : 'ok'}${counts ? ` - ${counts}` : ''}`,
    );
    for (const x of args.has('--verbose') ? c.findings : errors)
      console.log(
        `  ${x.level} ${x.file}${x.line ? ':' + x.line : ''} ${x.message}`,
      );
  }
  return failed;
}

// Write calls per owner in the table of BC-005. The figures are the ones in docs/refactor/README.md.
const SPEC_WRITES = {
  'domain/conversations': 28,
  'domain/waitlist': 12,
  'domain/customers': 11,
  'domain/appointments': 12,
  'domain/projects': 7,
  'platform/history': 9,
  'domain/staff': 4,
  'domain/settings': 1,
  'platform/outbox': 1,
};

function measure() {
  const found = (name) => checks.find((c) => c.name === name).findings;
  const run = [
    'pnpm',
    [
      'exec',
      'depcruise',
      'src',
      '--config',
      '.dependency-cruiser.mjs',
      '--output-type',
      'json',
    ],
  ];
  const edges = JSON.parse(
    spawnSync(...run, { maxBuffer: 1 << 28 }).stdout.toString(), // exits 1 on a violation, which is not an error here
  )
    .modules.flatMap((m) =>
      m.dependencies
        .filter(
          (d) =>
            /^src\//.test(d.resolved) &&
            !d.resolved.startsWith('src/generated/'),
        )
        .map((d) => [m.source, d.resolved]),
    )
    .filter((e) => !e.some((f) => f.endsWith('.spec.ts')));
  const breaks = ([from, to]) => {
    const [a, b] = [placementOf(from), placementOf(to)];
    const [la, lb] = [layerOf(a), layerOf(b)];
    if (a === b || la === 'bootstrap') return false;
    if (lb === 'flows') return true;
    if (la === 'platform' || la === 'integrations')
      return ['domain', 'flows'].includes(lb);
    return (
      la === 'domain' &&
      lb === 'domain' &&
      DOMAIN_TIERS[b.split('/')[1]] >= DOMAIN_TIERS[a.split('/')[1]]
    );
  };
  const folder = (f) => {
    return f.match(/^src\/domain\/([^/]+)\//)?.[1];
  };
  const pairs = new Set(
    edges
      .map(([a, b]) => [folder(a), folder(b)])
      .filter(([a, b]) => a && b && a !== b)
      .map((p) => p.join('>')),
  );
  const mutual = [...pairs].filter((p) => {
    const [a, b] = p.split('>');
    return a < b && pairs.has(`${b}>${a}`);
  });
  const writes = found('one-writer-per-table').filter((x) => x.line);
  const reads = code.flatMap((f) =>
    prismaCalls(f, READ_OPS).filter(
      (c) => OWNERS[c.model] && OWNERS[c.model] !== f.place,
    ),
  ).length;
  const noSuffix = found('role-suffix').length;
  const rows = [
    [
      'Modules in src/modules',
      31,
      fs.existsSync('src/modules') ? fs.readdirSync('src/modules').length : 0,
    ],
    ["Mutual import pairs between today's domain modules", 7, mutual.length],
    ['Write calls into a table another module owns', 85, writes.length],
    ["Reads of another module's table", 175, reads],
    [
      'Imports that break the order (before the pure-code moves)',
      53,
      edges.filter(breaks).length,
    ],
    [
      'Entry points that use Prisma',
      20,
      found('no-prisma-in-entry-points').length,
    ],
    ['Files without a role suffix in modules', 61, noSuffix],
    ['Source files over 300 lines', 12, found('file-size').length],
  ];
  const table = (rows) =>
    rows
      .map(
        ([label, spec, today]) =>
          `${label.padEnd(58)} ${String(spec).padStart(5)} ${String(today).padStart(6)}${spec === today ? '' : '  <-'}`,
      )
      .join('\n');
  console.log(
    `\n${'Measure'.padEnd(58)} ${'Spec'.padStart(5)} ${'Today'.padStart(6)}\n${table(rows)}`,
  );
  const byOwner = {};
  for (const w of writes)
    byOwner[OWNERS[w.message.split('.')[0]]] =
      (byOwner[OWNERS[w.message.split('.')[0]]] ?? 0) + 1;
  console.log(
    `\nWrite calls by table owner\n${table(Object.entries(SPEC_WRITES).map(([o, n]) => [o, n, byOwner[o] ?? 0]))}`,
  );
  console.log(`\nMutual pairs: ${mutual.join(', ')}`);
}

const failed = report();
if (args.has('--measure')) measure();
process.exit(failed ? 1 : 0);
