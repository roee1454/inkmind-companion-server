# whatsapp-webhook (flow)

> Meta's inbound webhook: signature, parsing, media, routing a message to the conversation.

**Owns:** nothing  
**Built from:** `modules/whatsapp/webhook/*` + `whatsapp-webhook.module.ts`

## Today

- Files / lines / spec files: **6 / 775 / 2** (non-spec code)
- Files over 300 lines: `whatsapp/webhook/inbound-message.service.ts` (426)
- Files without a role suffix: 1 (`webhook-signature.ts`)
- Writes into tables it does not own: conversation (domain/conversations) x5; message (domain/conversations) x2; appointment (domain/appointments) x3; customer (domain/customers) x4
- Reads of other modules' tables: 5
- Entry points using Prisma directly: none

Imports that break the order once files sit where this spec places them. Each one is fixed by an item in "Moves and deletions" (a pure rule moving down, a method on the owner, or an event):

| File | Imports | Rule broken |
|---|---|---|
| `whatsapp/webhook/inbound-message.service.ts` | `conversation-turns/bot-turn-runner.ts` | flow imports a flow |
| `whatsapp/webhook/inbound-message.service.ts` | `conversation-turns/bot-turn.scheduler.ts` | flow imports a flow |
| `whatsapp/webhook/inbound-message.service.ts` | `conversation-turns/conversation-turn.queue.ts` | flow imports a flow |
| `whatsapp/webhook/inbound-message.service.ts` | `conversation-turns/turn-timing.ts` | flow imports a flow |
| `whatsapp/whatsapp-webhook.module.ts` | `bot/bot.module.ts` | flow imports a flow |
| `whatsapp/whatsapp-webhook.module.ts` | `conversation-turns/conversation-turns.module.ts` | flow imports a flow |

## Proposed

- `whatsapp-webhook.module`, `.controller`, `inbound-message.service` (426 lines: split), `inbound-routing.service`, `inbound-media.rules`, `webhook-signature.rules`

## Moves and deletions

| Item | Type |
|---|---|
| Stops importing the bot's turn queue: after recording a message it emits an event and the bot schedules the turn | BC-003 |
| Writes to `Conversation` (5), `Message` (2), `Appointment` (3), `Customer` (4) go through owners | BC-005 |

## Behavior changes

BC-003, BC-005
