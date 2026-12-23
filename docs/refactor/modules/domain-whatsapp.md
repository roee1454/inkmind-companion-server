# whatsapp (domain, T3)

> Sending to a customer: credentials config, the sending gateway, the error log, the admin diagnostics, and the Hebrew templates more than one flow uses.

**Owns:** `WhatsappErrorLog`, `TemplateWording`  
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

## Done, and what differs from the plan above

- Moved: `whatsapp.module.ts` (was `whatsapp-core.module.ts`, class `WhatsAppModule`), `whatsapp.gateway.service.ts`, `customer-messenger.service.ts` (now provided here, no longer by staff actions), `customer-text.rules.ts` (was `deterministic-templates.ts`, with its spec). The diagnostics controller moved with the module; the webhook module no longer lists it.
- The webhook folder and `whatsapp-webhook.module.ts` stay in `modules/whatsapp` until `flows/whatsapp-webhook` is moved.
- The templates were not split: the whole `deterministic-templates` file moved. Only `STUDIO_LOCATION_TEXT` is shared (by staff actions); `DETERMINISTIC_TEMPLATES` is used only by the bot tools, so it moves to `flows/bot` when the bot does.
- BC-101 added `templates/`: `catalog.rules` (the one description of every template, moved down from `flows/staff-actions` because the wordings need it too), `wording.rules` (what Meta accepts, how `{name}` becomes `{{1}}`, what a report from Meta does to a wording), `wordings.service` and `wordings.controller` (the routes of the app's template page, and `resolve`, which every template send asks) and `review.service` (Meta's answers, from the webhook, the page and the lifecycle tick). The module now imports `NotificationsModule` (T1), to tell staff what Meta decided. Meta's template management calls are `integrations/whatsapp/template-management.client.ts`.
