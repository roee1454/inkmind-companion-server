# whatsapp (domain, T3)

> Sending to a customer: credentials config, the sending gateway, the error log, the admin diagnostics, and the Hebrew templates more than one flow uses.

**Owns:** `WhatsappErrorLog`  
**Built from:** `modules/whatsapp` (without `webhook/`) + `conversation-actions/customer-messenger.ts` + `ai/engine/deterministic-templates.ts`

## Today

- Files / lines / spec files: **8 / 501 / 1** (non-spec code)
- Files over 300 lines: none
- Files without a role suffix: 3 (`deterministic-templates.ts`, `customer-messenger.ts`, `whatsapp.gateway.ts`)
- Writes into tables it does not own: none
- Reads of other modules' tables: 1
- Entry points using Prisma directly: none

No import breaks the order once the moves below are done.

## Proposed

- `whatsapp.module.ts`, `whatsapp.gateway.service.ts`, `whatsapp-config.service.ts`, `whatsapp-error-log.service.ts`, `whatsapp-diagnostics.controller.ts`, `whatsapp.dto.ts`
- `customer-messenger.service.ts` (send and record in one place)
- `customer-text.rules.ts` (templates used by two or more flows)

## Moves and deletions

| Item | Type |
|---|---|
| `customer-messenger` moves down so the assistant, the health flow and staff actions stop importing each other | preserving |
| `deterministic-templates` moves down because the bot and staff actions both use it; templates with a single user stay with that user | preserving |

## Behavior changes

None.
