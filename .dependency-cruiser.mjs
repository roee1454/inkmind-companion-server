// Rules 1, 2 and 11 of docs/refactor/rulebook.md. The layer and tier table is scripts/layers.mjs.
import { DOMAIN_TIERS } from './scripts/layers.mjs';

const modulesAtOrAbove = (tier) =>
  Object.entries(DOMAIN_TIERS)
    .filter(([, t]) => t >= tier)
    .map(([name]) => name)
    .join('|');

const tierRules = Object.entries(DOMAIN_TIERS).map(([name, tier]) => ({
  name: `tier-${name}`,
  comment: `domain/${name} is tier ${tier}: it may import only from lower tiers (rulebook 2).`,
  severity: 'error',
  from: { path: `^src/domain/${name}/` },
  to: {
    path: `^src/domain/(${modulesAtOrAbove(tier)})/`,
    pathNot: `^src/domain/${name}/`,
  },
}));

const rule = (name, comment, from, to) => ({
  name,
  comment,
  severity: 'error',
  from,
  to,
});

export default {
  forbidden: [
    {
      name: 'platform-is-the-bottom',
      comment:
        'platform/ knows nothing of the studio: it imports no domain or flow (rulebook 1).',
      severity: 'error',
      from: { path: '^src/platform/' },
      to: { path: '^src/(domain|flows)/' },
    },
    rule(
      'integrations-know-no-studio',
      'integrations/ are vendor clients: they import no domain or flow (rulebook 1).',
      { path: '^src/integrations/' },
      { path: '^src/(domain|flows)/' },
    ),
    {
      name: 'nothing-imports-a-flow',
      comment: 'Only app.module.ts imports a flow (rulebook 1).',
      severity: 'error',
      from: { path: '^src/(?!flows/)', pathNot: '^src/app\\.module\\.ts$' },
      to: { path: '^src/flows/' },
    },
    {
      name: 'flows-do-not-import-each-other',
      comment:
        'Flows share code by moving it down into a domain module (rulebook 1).',
      severity: 'error',
      from: { path: '^src/flows/([^/]+)/' },
      to: { path: '^src/flows/([^/]+)/', pathNot: '^src/flows/$1/' },
    },
    ...tierRules,
    rule(
      'no-circular',
      'No cycles (rulebook 2). Fix by moving the shared code down, not by an indirection (rulebook 13).',
      {},
      { circular: true },
    ),
    rule(
      'rules-are-pure',
      '*.rules.ts has no Nest, Prisma, network or file imports; zod is the one package it may use (rulebook 11).',
      { path: '\\.rules\\.ts$' },
      {
        dependencyTypes: [
          'core',
          'npm',
          'npm-dev',
          'npm-optional',
          'npm-peer',
          'npm-no-pkg',
          'npm-unknown',
        ],
        dependencyTypesNot: ['type-only'],
        pathNot: '/node_modules/zod/',
      },
    ),
    rule(
      'rules-import-only-pure-code',
      '*.rules.ts imports no service, controller, client or other Nest-bound file, no Prisma client, and no error or HTTP plumbing (rulebook 11).',
      { path: '\\.rules\\.ts$' },
      {
        path: '\\.(module|controller|service|worker|queue|client|guard|loader|tools|decorator)\\.ts$|^src/generated/prisma/client|^src/(infra|common|platform)/(errors|filters|http)/',
        dependencyTypesNot: ['type-only'],
      },
    ),
  ],
  options: {
    doNotFollow: { path: 'node_modules|^src/generated/' },
    tsPreCompilationDeps: true,
    tsConfig: { fileName: 'tsconfig.json' },
    enhancedResolveOptions: {
      exportsFields: ['exports'],
      conditionNames: ['import', 'node', 'default', 'types'],
    },
    reporterOptions: { text: { highlightFocused: true } },
  },
};
