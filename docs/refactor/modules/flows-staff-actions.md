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

BC-003, BC-005, BC-131

## Done, and what differs from the plan above

- Step 6g moved the flow to `src/flows/staff-actions` (`staff-actions.module.ts`; the controllers keep their class names, so routes, tags, operation ids and `openapi.json` are unchanged). The module imports no other flow: not `bot`, not `health-declaration`, not Google sync, and `assistant` no longer imports it (it used nothing from it).
- A new event, `bot.turn-requested` (`conversationId`, `customerId`, `force`), replaces the one remaining call into the bot: handing a conversation back with "run a turn now" used to call `BotTurnService.runLocked`. The spec did not list it. It is the same mechanism as the three events of BC-003 (the flow does not import the bot, the bot listens); `BotTurnService` subscribes and runs the turn in the background, as the request did not wait for it before.
- `quote-actions.service.ts` (317 lines) is 280: `confirmSlot` (locking a slot by hand) belongs with the other manual confirmations and moved to `BookingActionsService`; the appointment controller calls it from there.
- The writes are owner methods: `ConversationsService.handBackToBot`, `.setStatusAndTouch` and `.startForCustomer` (now with an optional status and actor), `CustomerIntakeService.findOrCreateByPhone`, `CustomerHealthService.markSigned`, `AppointmentsService.markHealthDeclarationSigned`, `MessagesService.setMediaCategory` (the 404 stays), and the media filing reuses `AppointmentsService.attachMedia`.
- A comment carried an old ticket code (`HITL-6`); removed.

- Bug hunt BUG-03/BUG-18: an action without an appointment id (the card, deposit, manual confirm, health declaration, media tagging, and a cancellation without an id) acts on `ActiveAppointmentService.forStaff`: the conversation's `currentAppointmentId` while it is active, the earliest active one only when nothing was recorded or one is left, otherwise none (the card is empty and staff use the calendar). A cancellation with an id must name an active appointment of the same customer. Confirming a cancellation keeps the conversation's step when another live booking is what it is about (`stateAfterStaffCancellation`); otherwise booking reopens as before. A price quote records the quoted appointment as the current one.

## Layout

Files are grouped by concept; the root keeps only the module. `customer-messages.rules` sits in `appointment/` because its only users are the booking and health-declaration actions; `summary.service` sits in `conversation/` because the conversation controller is its user.

```
staff-actions/        staff-actions.module
  conversation/       actions.controller, actions.dto, actions.service, draft.controller, draft.dto, draft.service, media-category.service
  templates/          template-actions.service, templates.rules, templates.tools
  voice-notes/        voice-notes.controller, voice-notes.dto, voice-notes.service (`StaffVoiceNotes`)
  artist-move/        artist-move.controller, artist-move.dto, artist-move.service, artist-move.rules, artist-move.tools
```

- BC-036: the bot's drafts at the supervised level (`conversation/draft.controller.ts`, `draft.service.ts`, `draft.dto.ts`): see, send as is or edited, drop. The turn log (`domain/conversations/turn-log`) is the draft's store.

- BC-056: the old manual steps are gone with `Conversation.state`: the appointment routes (price quote, confirm slot), the conversation routes `reset-bot`, `active-appointment`, `deposit/confirm`, `receipt/reject`, `booking/confirm`, `cancellation/confirm`, `health-declaration/confirm|resend`, and their services. Staff act through the engine's decision cards (BC-037), drafts (BC-036) and the appointment itself (`PATCH /appointments/{id}` with prices, `status` and `depositPaid`). `resume-bot` no longer takes an instruction. Tagging a file (`media-category.service.ts`) files it on the conversation's current appointment as before.
- BC-057 (B-60): `pause` (until a time), `block` and `unblock` on the conversation controller; they move control through `ConversationsService` and drop a turn waiting to run.
- BC-069: `POST /conversations/{id}/attachments` sends a file staff picked (multipart; `sendAttachment` in `actions.service.ts`, the same once-only `clientId` gate as a text). The file's type comes from its bytes and decides how it goes out (`platform/storage/media-file.rules.ts`); it is stored before WhatsApp is called and removed when the send fails. The base64 `mediaData` of the text send is gone.

- BC-070: `POST /conversations/{id}/voice-notes` (`voice-notes/`): a staff recording becomes a WhatsApp voice note (Ogg Opus, `voice: true`), takes the conversation over, repeats safely with `clientId`.
- BC-090: the MCP tools of this flow, for an assistant connected as staff: `conversation/actions.tools.ts`, `templates/templates.tools.ts`, `parked-questions/parked-questions.tools.ts` (the simulated ones moved to `parked-questions/simulation.tools.ts`). They join the endpoint through `McpToolRegistry`, because flows do not import each other.
- BC-101: the template catalog moved to `domain/whatsapp/templates/catalog.rules.ts`. `templates.rules` keeps what the chat's list needs (`sendableTemplates`: a wording in use is listed in place of its original), and `templates.tools` has the four wording tools.
- BC-131: `artist-move/` hands an appointment (`POST /appointments/{id}/artist`) or a project with its open appointments (`POST /projects/{id}/artist`) to another artist. It is a flow because it crosses modules: the appointment's own rules are the appointments module's (BC-130), and here the project follows (`ProjectsService.assignArtist`), the bot's open requests follow (`BookingRequestsService.followArtist`), the team is told once and the customer hears when staff set the switch. Its two MCP tools sit beside it.
