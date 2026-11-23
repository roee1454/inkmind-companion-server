// Where each file under today's layout ends up once the spec is applied (the "Built from" lines
// of docs/refactor/modules/*). Lets the checks judge ownership and import order before the files
// move. A file already in platform/, domain/, flows/ or integrations/ is placed by its own path.
// Deleted by the cleanup commit, together with LEGACY_PATH in layers.mjs.

const strip = (file) => file.replace(/\.spec\.ts$/, '.ts');

// Single files that go somewhere other than their folder says.
const FILES = {
  'src/modules/bot/bot-appointments.service.ts': 'domain/appointments',
  'src/modules/bot/google-busy.port.ts': 'domain/appointments',
  'src/modules/whatsapp/whatsapp-webhook.module.ts': 'flows/whatsapp-webhook',
};

// First match wins.
const PREFIXES = [
  ['src/modules/google-calendar/google-busy.', 'domain/appointments'],
  ['src/modules/google-calendar/', 'flows/google-sync'],
  ['src/modules/whatsapp/webhook/', 'flows/whatsapp-webhook'],
  ['src/integrations/ai/', 'flows/bot'],
  ['src/modules/analytics/', 'domain/views'],
  ['src/modules/leads/', 'domain/views'],
  ['src/modules/appointments/', 'domain/appointments'],
  ['src/modules/scheduling/', 'domain/appointments'],
  ['src/modules/assistant/', 'flows/assistant'],
  ['src/modules/bot/', 'flows/bot'],
  ['src/modules/conversation-turns/', 'flows/bot'],
  ['src/modules/conversation-actions/', 'flows/staff-actions'],
  ['src/modules/database/', 'flows/data-deletion'],
  ['src/modules/health-declaration/', 'flows/health-declaration'],
  ['src/modules/lifecycle/', 'flows/lifecycle'],
  ['src/modules/onboarding/', 'flows/onboarding'],
];

/** `domain/<m>`, `flows/<m>`, `platform/<part>`, `integrations/<m>` or `bootstrap`. */
export function placementOf(file) {
  const f = strip(file);
  if (FILES[f]) return FILES[f];
  for (const [prefix, key] of PREFIXES) if (f.startsWith(prefix)) return key;
  const [, a, b] = f.split('/');
  if (
    a === 'integrations' ||
    a === 'platform' ||
    a === 'domain' ||
    a === 'flows'
  )
    return `${a}/${b}`;
  return 'bootstrap'; // app.module.ts, main.ts, app.setup.ts, openapi/
}

export const layerOf = (key) => key.split('/')[0];
