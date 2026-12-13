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

## Done, and what differs from the plan above

- Step 6g moved the flow to `src/flows/staff-actions` (`staff-actions.module.ts`; the controllers keep their class names, so routes, tags, operation ids and `openapi.json` are unchanged). The module imports no other flow: not `bot`, not `health-declaration`, not Google sync, and `assistant` no longer imports it (it used nothing from it).
- A new event, `bot.turn-requested` (`conversationId`, `customerId`, `force`), replaces the one remaining call into the bot: handing a conversation back with "run a turn now" used to call `BotTurnService.runLocked`. The spec did not list it. It is the same mechanism as the three events of BC-003 (the flow does not import the bot, the bot listens); `BotTurnService` subscribes and runs the turn in the background, as the request did not wait for it before.
- `quote-actions.service.ts` (317 lines) is 280: `confirmSlot` (locking a slot by hand) belongs with the other manual confirmations and moved to `BookingActionsService`; the appointment controller calls it from there.
- The writes are owner methods: `ConversationsService.handBackToBot`, `.setStatusAndTouch` and `.startForCustomer` (now with an optional status and actor), `CustomerIntakeService.findOrCreateByPhone`, `CustomerHealthService.markSigned`, `AppointmentsService.markHealthDeclarationSigned`, `MessagesService.setMediaCategory` (the 404 stays), and the media filing reuses `AppointmentsService.attachMedia`.
- A comment carried an old ticket code (`HITL-6`); removed.

- Bug hunt BUG-03/BUG-18: an action without an appointment id (the card, deposit, manual confirm, health declaration, media tagging, and a cancellation without an id) acts on `ActiveAppointmentService.forStaff`: the conversation's `currentAppointmentId` while it is active, the earliest active one only when nothing was recorded or one is left, otherwise none (the card is empty and staff use the calendar). A cancellation with an id must name an active appointment of the same customer. Confirming a cancellation keeps the conversation's step when another live booking is what it is about (`stateAfterStaffCancellation`); otherwise booking reopens as before. A price quote records the quoted appointment as the current one.
- Bug hunt BUG-17: no deposit means no payment step. A price quote with deposit 0 books the appointment straight away for any kind (`quoteTargetState`), and a session quoted without a deposit gets a "booked" message instead of a bare summary. Confirming the health declaration asks `depositDue` (domain `appointment.rules`): 0 confirms the booking (AWAITING_APPOINTMENT, `NO_DEPOSIT_CONFIRMED_MESSAGE` for a session), more asks for exactly that amount; the invented ₪100 is gone. With no appointment to act on, confirming the declaration answers 404 `no_active_appointment` and writes nothing.

## Layout

Files are grouped by concept; the root keeps only the module. `customer-messages.rules` sits in `appointment/` because its only users are the booking and health-declaration actions; `summary.service` sits in `conversation/` because the conversation controller is its user.

```
staff-actions/        staff-actions.module
  appointment/        actions.controller, actions.dto, booking-actions.service, health-declaration-actions.service, customer-messages.rules
  conversation/       actions.controller, actions.dto, actions.service, summary.service
  quote/              quote-actions.service, price-quote.rules
  templates/          template-actions.service, templates.rules
```
