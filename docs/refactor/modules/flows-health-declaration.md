# health-declaration (flow)

> The health-declaration form webhook: submission, alerts, and what it triggers.

**Owns:** nothing  
**Built from:** `modules/health-declaration`

## Today

- Files / lines / spec files: **5 / 1115 / 2** (non-spec code)
- Files over 300 lines: `health-declaration/health-alerts.ts` (354), `health-declaration/health-declaration-webhook.service.ts` (410)
- Files without a role suffix: 2 (`health-alerts.ts`, `health-submission.ts`)
- Writes into tables it does not own: customer (domain/customers) x2; appointment (domain/appointments) x1; conversation (domain/conversations) x1
- Reads of other modules' tables: 5
- Entry points using Prisma directly: `health-declaration-webhook.service.ts`

Imports that break the order once files sit where this spec places them. Each one is fixed by an item in "Moves and deletions" (a pure rule moving down, a method on the owner, or an event):

| File | Imports | Rule broken |
|---|---|---|
| `health-declaration/health-declaration-webhook.service.ts` | `google-calendar/google-sync.service.ts` | flow imports a flow |
| `health-declaration/health-declaration.module.ts` | `bot/bot.module.ts` | flow imports a flow |
| `health-declaration/health-declaration.module.ts` | `conversation-actions/conversation-actions.module.ts` | flow imports a flow |
| `health-declaration/health-declaration.module.ts` | `google-calendar/google-calendar.module.ts` | flow imports a flow |

## Proposed

- `health-declaration.module`, `-webhook.controller`, `-webhook.service` (410 lines: split), `health-alerts.rules` (354 lines: split), `health-submission.rules`

## Moves and deletions

| Item | Type |
|---|---|
| `validity.ts` moves down to `customers` (the bot and staff actions use it too) | preserving |
| Stops importing `bot`, `conversation-actions` and `google-calendar` | BC-003 |
| The webhook service stops using Prisma; writes to `Customer` (2), `Appointment` (1), `Conversation` (1) go through owners | BC-005 |

## Behavior changes

BC-003, BC-005
