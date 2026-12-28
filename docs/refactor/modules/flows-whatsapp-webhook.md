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

## Done, and what differs from the plan above

- Step 6f moved the flow to `src/flows/whatsapp-webhook`. The route is unchanged (the controller is excluded from the OpenAPI document, as before), so `openapi.json` did not change.
- BC-003's third event is done: after a message is stored, `InboundMessageService` publishes `message.received` (`conversationId`, `customerId`, `wamid`, `botShouldAnswer`) and no longer imports the turn queue, the scheduler or the runner. `botShouldAnswer` is the webhook's own decision (the conversation is the bot's and no staff action is pending); the listener, `InboundTurnService`, aborts a running turn and schedules the debounced one, as the webhook did. It lives in `modules/conversation-turns` for now and becomes part of `flows/bot` when that flow moves, which is also when `BotTurnRunner` is deleted: the queue worker there still needs it.
- The service (424 lines) is 168. The media half is `inbound-media.service.ts`; the `Customer`, `Conversation`, `Message` and `Appointment` writes are owner methods: `CustomerIntakeService.findOrCreate` and `.learnName` (new, in `customers`), `ConversationsService.findOrCreateForCustomer`, `.setWhatsappWindow`, `.handOffToStaff`, `.reactivateBot`, `.setBotTurnPhase`, `MessagesService.recordDeliveryStatus`, and `AppointmentsService.attachMedia`. The status ranking moved down to `conversations` (`message-status.rules.ts`) with its test.
- The signature check is `webhook-signature.guard.ts` (`createHmac` is not allowed in a `*.rules.ts`); it logs and answers 403 exactly as the controller did, before the body is read.
- The module imports neither `bot` nor `conversation-turns`; `app.module.ts` imports `ConversationTurnsModule` directly for now, because the webhook used to pull it in.
- Bug hunt BUG-02: a file never marks the health declaration signed. In AWAIT_HEALTH_NOTICE a photo or document (not captioned as a receipt) is filed on the appointment as the declaration and staff get a notification to check it and confirm it in the conversation; a voice note, sticker or video is filed as a reference (`mediaFilingTarget`). `CustomerHealthService.fileSignedPhoto` is gone.

## Done (BC-055)

`InboundRoutingService` and `domain/conversations/turns/inbound-routing.rules.ts` are deleted: a customer's message no longer moves `Conversation.state`, and a staff takeover is never handed back to the bot after a day (B-61). The needs-staff gate is gone; `botShouldAnswer` is `control === 'bot'`. `simulate_staff_confirm_booking` and `POST /simulation/conversations/:phone/confirm` are removed (staff cards stand for them).
- BC-071 (2026-12-16): a customer's file that failed to download is fetched again by `media/media-retry.worker.ts` (queue `inbound-media-retry`, 12 tries over about 36 hours) and filed as on arrival.
- BC-076..BC-078 (2026-12-18): events that are not a customer's message are handled in `meta-events/`: delivery statuses (`delivery.service.ts`: a failed bot reply publishes `message.delivery-failed`, other failures notify staff), phone-app echoes (`phone-app.service.ts`), number changes (`identity.service.ts`, through `CustomerIntakeService.changeAddress`) and account changes (`account.service.ts`); their texts are in `meta-events.rules.ts`. The controller skips events for another `phone_number_id`. A user known only by a BSUID is a customer reached at the BSUID. Reactions are stored (seen, no notification, no turn). The window counts from Meta's timestamp. A media download waits at most 8 seconds before the retry queue takes it.
- BC-202: the first message of someone from the past chats opens a conversation that staff hold, with that chat joined to it. Staff are told as of any message; the bot says nothing.
