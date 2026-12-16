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

## Done, and what differs from the plan above

- Step 6d moved the flow to `src/flows/health-declaration`. The webhook route, its secret headers and its error codes are unchanged; `openapi.json` did not change.
- The webhook service (410 lines) is now 228 and uses no Prisma. Its reads and writes are owner methods: `CustomerHealthService.findForForm` and `.file` (new, in `customers`; the placeholder-source rule lives there), `ActiveAppointmentService.forHealthDeclaration`, `AppointmentsService.recordHealthDeclaration` and `.confirmFreeConsultation`, `ConversationsService.findByCustomer` and `.touchLastMessage`. The pure parts left the service: `health-filing.rules.ts` (what the customer's record takes from the form), `health-declaration-messages.rules.ts` (the customer's messages and the 24-hour window rule).
- The shared-secret check left the controller for `health-webhook-secret.guard.ts`; the controller keeps the three `@Headers` parameters unused, because dropping them would remove the three header parameters from `openapi.json`. `isValidHealthWebhookSecret` uses `node:crypto`, so it could not stay in a `*.rules.ts`; its tests moved with it.
- `health-alerts.ts` (353 lines) is `health-alerts.rules.ts` (the alert extraction) and `health-answers.rules.ts` (the answer helpers and `buildQuestionAnswerList`).
- The module no longer imports `bot` or `conversation-actions` (flows may not import flows); it never used them.
- `validity.ts` had already moved to `customers` in step 4.
- Found while moving: `extractMedicalAlerts` and `buildQuestionAnswerList` are used by nothing but their own spec. They were kept as the spec says. Deleting them is the owner's call.

## Done (BC-055)

The webhook stores the declaration on the customer and the booking, and publishes `health-form.filed`; the engine's health form (`flows/booking-engine/inbound/form-listener.service.ts`) moves the form and talks to the customer. The old flow that moved `Conversation.state`, confirmed a free sketch and sent its own texts is deleted with `health-declaration-messages.rules.ts`. A flagged declaration does not mark the customer signed (B-03). The result is `{ ok, customerId, appointmentId, conversationId, flagged }`.
