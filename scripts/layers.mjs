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
  costs: 4,
  projects: 4,
  customers: 5,
  payments: 5,
  appointments: 6,
  'booking-requests': 7,
  views: 8,
};

/** `domain/<m>`, `flows/<m>`, `platform/<part>`, `integrations/<m>` or `bootstrap` (app.module.ts, main.ts, app.setup.ts, openapi/). */
export function placementOf(file) {
  const [, a, b] = file.replace(/\.spec\.ts$/, '.ts').split('/');
  return ['integrations', 'platform', 'domain', 'flows'].includes(a)
    ? `${a}/${b}`
    : 'bootstrap';
}

export const layerOf = (key) => key.split('/')[0];
