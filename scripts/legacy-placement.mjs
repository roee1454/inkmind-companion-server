// Where each file under today's layout ends up once the spec is applied (the "Built from" lines
// of docs/refactor/modules/*). Lets the checks judge ownership and import order before the files
// move. A file already in platform/, domain/, flows/ or integrations/ is placed by its own path.
// Deleted by the cleanup commit, together with LEGACY_PATH in layers.mjs.

const strip = (file) => file.replace(/\.spec\.ts$/, '.ts');

// Single files that go somewhere other than their folder says.
const FILES = {
  'src/modules/appointments/project-position.rules.ts': 'domain/projects',
  'src/modules/auth/password.service.ts': 'platform/crypto',
  'src/modules/bot/bot-appointments.service.ts': 'domain/appointments',
  'src/modules/bot/google-busy.port.ts': 'domain/appointments',
  'src/modules/bot/inquiry-project.service.ts': 'domain/projects',
  'src/modules/bot/model-provider.service.ts': 'integrations/anthropic',
  'src/modules/bot/turn-cancellation.ts': 'domain/conversations',
  'src/modules/conversation-actions/customer-messenger.ts': 'domain/whatsapp',
  'src/modules/devices/web-push.sender.ts': 'integrations/web-push',
  'src/modules/google-calendar/google-calendar.api.ts':
    'integrations/google-calendar',
  'src/modules/google-calendar/google-oauth-state.ts':
    'integrations/google-calendar',
  'src/modules/google-calendar/google-calendar.controller.ts': 'domain/staff',
  'src/modules/google-calendar/google-calendar.dto.ts': 'domain/staff',
  'src/modules/google-calendar/google-credentials.service.ts': 'domain/staff',
  'src/modules/health-declaration/validity.ts': 'domain/customers',
  'src/modules/payments/balance.rules.ts': 'domain/projects',
  'src/modules/whatsapp/whatsapp-webhook.module.ts': 'flows/whatsapp-webhook',
  'src/integrations/ai/engine/deterministic-templates.ts': 'domain/whatsapp',
  'src/integrations/ai/engine/staff-instruction.ts': 'domain/conversations',
};

// First match wins.
const PREFIXES = [
  ['src/modules/customers/customer-overview.', 'domain/views'],
  ['src/modules/google-calendar/google-busy.', 'domain/appointments'],
  ['src/modules/google-calendar/', 'flows/google-sync'],
  ['src/modules/whatsapp/webhook/', 'flows/whatsapp-webhook'],
  ['src/integrations/ai/model/', 'integrations/anthropic'],
  ['src/integrations/ai/', 'flows/bot'],
  ['src/modules/analytics/', 'domain/views'],
  ['src/modules/leads/', 'domain/views'],
  ['src/modules/appointments/', 'domain/appointments'],
  ['src/modules/scheduling/', 'domain/appointments'],
  ['src/modules/assistant/', 'flows/assistant'],
  ['src/modules/auth/', 'domain/auth'],
  ['src/modules/bot/', 'flows/bot'],
  ['src/modules/conversation-turns/', 'flows/bot'],
  ['src/modules/conversation-actions/', 'flows/staff-actions'],
  ['src/modules/conversation-state/', 'domain/conversations'],
  ['src/modules/conversations/', 'domain/conversations'],
  ['src/modules/closures/', 'domain/closures'],
  ['src/modules/customers/', 'domain/customers'],
  ['src/modules/database/', 'flows/data-deletion'],
  ['src/modules/devices/', 'domain/notifications'],
  ['src/modules/faq/', 'domain/faq'],
  ['src/modules/health-declaration/', 'flows/health-declaration'],
  ['src/modules/lifecycle/', 'flows/lifecycle'],
  ['src/modules/notifications/', 'domain/notifications'],
  ['src/modules/onboarding/', 'flows/onboarding'],
  ['src/modules/payments/', 'domain/payments'],
  ['src/modules/projects/', 'domain/projects'],
  ['src/modules/settings/', 'domain/settings'],
  ['src/modules/staff/', 'domain/staff'],
  ['src/modules/time-blocks/', 'domain/time-blocks'],
  ['src/modules/whatsapp/', 'domain/whatsapp'],
  ['src/modules/events/', 'platform/events'],
  ['src/modules/health/', 'platform/health'],
  ['src/modules/outbox/', 'platform/outbox'],
  ['src/modules/well-known/', 'platform/well-known'],
];

/** `domain/<m>`, `flows/<m>`, `platform/<part>`, `integrations/<m>` or `bootstrap`. */
export function placementOf(file) {
  const f = strip(file);
  if (FILES[f]) return FILES[f];
  for (const [prefix, key] of PREFIXES) if (f.startsWith(prefix)) return key;
  const [, a, b] = f.split('/');
  if (a === 'infra' || a === 'common') return `platform/${b}`;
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
