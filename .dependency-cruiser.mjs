// Rules 1, 2 and 11 of docs/refactor/rulebook.md. The layer and tier table is scripts/layers.mjs.
// Code still in the old folders (LEGACY_PATH) is reported as a warning; once a file is in
// platform/, domain/ or flows/ the same rules fail the build.
import { DOMAIN_TIERS, LEGACY_PATH } from './scripts/layers.mjs';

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

// A rule that is an error for moved code and a warning for code still in the old folders.
const enforced = (name, comment, from, to) => {
  const inLegacy = from.path
    ? `^(?=(?:${LEGACY_PATH})).*(?:${from.path})`
    : LEGACY_PATH;
  return [
    {
      name,
      comment,
      severity: 'error',
      from: { ...from, pathNot: LEGACY_PATH },
      to,
    },
    {
      name: `${name}-legacy`,
      comment,
      severity: 'warn',
      from: { path: inLegacy },
      to,
    },
  ];
};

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
    ...enforced(
      'integrations-know-no-studio',
      'integrations/ are vendor clients: they import no domain or flow (rulebook 1). integrations/ai is bot logic until it is dissolved.',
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
    ...enforced(
      'no-circular',
      'No cycles (rulebook 2). Fix by moving the shared code down, not by an indirection (rulebook 13).',
      {},
      { circular: true },
    ),
    ...enforced(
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
    ...enforced(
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
