# staff-actions (flow)

> What staff do to a conversation: send a template, price quote, confirm a slot, deposit, health declaration, summary.

**Owns:** nothing  
**Built from:** `modules/conversation-actions`

## Today

- Files / lines / spec files: **14 / 2161 / 3** (non-spec code)
- Files over 300 lines: `conversation-actions/quote-actions.service.ts` (321)
- Files without a role suffix: none
- Writes into tables it does not own: conversation (domain/conversations) x6; message (domain/conversations) x1; appointment (domain/appointments) x3; customer (domain/customers) x3; stateTransition (platform/history) x1
- Reads of other modules' tables: 10
- Entry points using Prisma directly: none

Imports that break the order once files sit where this spec places them. Each one is fixed by an item in "Moves and deletions" (a pure rule moving down, a method on the owner, or an event):

| File | Imports | Rule broken |
|---|---|---|
| `conversation-actions/appointment-summary.service.ts` | `whatsapp/webhook/inbound-message.service.ts` | flow imports a flow |
| `conversation-actions/booking-actions.service.ts` | `google-calendar/google-sync.service.ts` | flow imports a flow |
| `conversation-actions/conversation-actions.module.ts` | `bot/bot.module.ts` | flow imports a flow |
| `conversation-actions/conversation-actions.module.ts` | `google-calendar/google-calendar.module.ts` | flow imports a flow |
| `conversation-actions/conversation-actions.service.ts` | `bot/bot-turn.service.ts` | flow imports a flow |
| `conversation-actions/quote-actions.service.ts` | `google-calendar/google-sync.service.ts` | flow imports a flow |

## Proposed

- unchanged in shape (3 controllers, `*.service`, `*.rules`)
- one name change: `customer-messenger` leaves for `whatsapp`

## Moves and deletions

| Item | Type |
|---|---|
| Stops importing `bot`, `health-declaration`, `google-calendar` and the webhook: turn cancellation from `conversations`, validity from `customers`, Google through the event, templates from `whatsapp` | preserving |
| `quote-actions.service` (321 lines) is split by the responsibilities already in it | preserving |
| Writes to `Conversation` (6), `Message` (1), `Appointment` (3), `Customer` (3), `StateTransition` go through owners | BC-005 |

## Behavior changes

BC-003, BC-005
