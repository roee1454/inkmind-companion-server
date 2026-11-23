// The layer and tier table of docs/refactor/README.md. Read by .dependency-cruiser.mjs and
// scripts/check-structure.mjs; change it here, in the same commit as the README.

export const DOMAIN_TIERS = {
  closures: 0,
  faq: 0,
  'time-blocks': 0,
  waitlist: 0,
  staff: 1,
  notifications: 1,
  settings: 2,
  conversations: 2,
  auth: 2,
  whatsapp: 3,
  projects: 4,
  customers: 5,
  payments: 5,
  appointments: 6,
  views: 7,
};

// Everything outside platform/, domain/, flows/ and integrations/ (and integrations/ai, which is dissolved into
// them) is code that has not been moved yet. The checks
// report it as a warning; once a file is in the new layout the same rules fail the build. A
// refactor commit that moves a whole area (for example src/integrations) adds it to the group
// below. The last one deletes this list, scripts/legacy-placement.mjs and the legacy severities.
export const LEGACY_PATH =
  '^src/(?!(?:platform|domain|flows|integrations)/)|^src/integrations/ai/';

const legacy = new RegExp(LEGACY_PATH);
export const isLegacy = (file) => legacy.test(file);
