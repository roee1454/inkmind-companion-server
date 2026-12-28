# conversations (domain, T2)

> The inbox, the thread, the single message writer, and the whole conversation state machine (state, advance, reconciler, drift).

**Owns:** `Conversation`, `ConversationPreference`, `Message`  
**Built from:** `modules/conversations` + `modules/conversation-state` + `bot/turn-cancellation.ts` + `ai/engine/staff-instruction.ts`

## Today

- Files / lines / spec files: **19 / 1701 / 7** (non-spec code)
- Files over 300 lines: none
- Files without a role suffix: 2 (`staff-instruction.ts`, `turn-cancellation.ts`)
- Writes into tables it does not own: stateTransition (platform/history) x2
- Reads of other modules' tables: 5
- Entry points using Prisma directly: `message-media.controller.ts`

Imports that break the order once files sit where this spec places them. Each one is fixed by an item in "Moves and deletions" (a pure rule moving down, a method on the owner, or an event):

| File | Imports | Rule broken |
|---|---|---|
| `bot/turn-cancellation.ts` | `conversation-turns/bot-turn.scheduler.ts` | domain imports a flow |
| `conversation-state/conversation-advance.service.ts` | `appointments/appointment.mapper.ts` | tier 2 -> 6 |
| `conversation-state/conversation-facts.loader.ts` | `appointments/appointment.mapper.ts` | tier 2 -> 6 |
| `conversations/conversations.controller.ts` | `projects/project-read.service.ts` | tier 2 -> 4 |
| `conversations/conversations.controller.ts` | `projects/projects.dto.ts` | tier 2 -> 4 |
| `conversations/conversations.module.ts` | `projects/projects.module.ts` | tier 2 -> 4 |

## Proposed

- `conversations.module/controller/service/dto`, `messages.service`, `message-media.controller`
- state machine files (`conversation-state.service`, `conversation-advance.service`, `conversation-reconciler.service`, `conversation-facts.loader`) and the four `*.rules.ts` (state, drift, after-cancellation, inbound-routing) stay as they are, only in this module
- `turn-registry.service.ts` (from `turn-cancellation.ts`): the in-memory signal that cancels a bot turn in flight, shared by the bot, staff actions and the health flow
- `staff-instruction.rules.ts` (the tag that marks a staff message as an instruction to the bot)

About 1.7k lines in one module; the 500-line file check applies per file, and no file here is over 300 today.

## Moves and deletions

| Item | Type |
|---|---|
| `conversation-state` merged in: `Conversation.state` now has the same owner as the rest of the row | preserving |
| The project chip route `GET /conversations/:id/project` is served from `views`; `conversations` stops importing `projects` | BC-004 |
| `kindOf` is no longer imported from `appointments`; it disappears with `Appointment.type` | BC-001 |
| `message-media.controller` stops using Prisma; the query moves into `messages.service` | preserving |
| `messageMediaPath` (a pure helper defined inside the webhook service, used by `appointments` and `staff-actions`) moves here, next to the media it describes | preserving |
| `StateTransition` writes go through `platform/history` | BC-005 |
| 28 direct writes to `Conversation` and `Message` (staff-actions 7, whatsapp-webhook 7, bot 6, lifecycle 2, appointments 2, projects, assistant, data-deletion, health-declaration 1 each) become methods here | BC-005 |
| The state machine is NOT redesigned (BC-008 is out of scope) | BC-008 |

## Behavior changes

BC-001, BC-004, BC-005, BC-008

## Done, and what differs from the plan above

- `conversation-state` is merged in: one `ConversationsModule`.
- `TurnCancellation` became `TurnRegistry` in `turn-registry.service.ts`, and the debounce scheduler (`BotTurnScheduler`, 3 lines over the platform `DebounceScheduler`) moved into the same file. `cancelPending` needs the scheduler, which was the import that made a domain module import the bot; keeping both pieces of in-memory turn state together removes it, and `TurnStateModule` is deleted. The bot page said the scheduler stays with the bot; it cannot, for that reason.
- The project chip route is served by `views` (`project-chip.controller.ts`, BC-004, tag and operation id unchanged).
- `messageMediaPath` moved into `messages.service.ts`; `message-media.controller` no longer uses Prisma.
- `kindOf` now lives here (`appointment-kind.rules.ts`), so `conversations` no longer imports the appointment mapper. It is temporary: BC-001 (step 5) deletes `Appointment.type` and this file.
- The 28 writes into `Conversation` and `Message` from other modules are not converted yet. They are in files of the flows and of `appointments`, and each moves in its own step; the owner methods are added then.

- `Conversation.currentAppointmentId` (bug hunt BUG-03): the appointment the conversation is about now. Written by `escalate` (its new `appointmentId` argument), and as transition `extra` by the bot's hold and the staff price quote. `stateAfterCancellation` now also looks at the other holds left (a joint booking keeps its step) and at whether the cancelled appointment's project is under way (`PROJECT_IN_PROGRESS` instead of `COMPLETED`); `stateAfterStaffCancellation` is the staff variant.
- `Conversation.botQuestion` (BC-034): what the new engine's bot asked last and the numbered options it offered; `quickAnswer` reads a bare "2", "השנייה" or "כן" against it without the model.

## Layout

Files are grouped by concept; the root keeps the module and the conversation's own files.

```
conversations/        module, service, controller, dto, preview.rules
  messages/           messages.service, status.rules, media.controller, voice-notes.service
  turns/              registry.service (`BotTurnScheduler`, the inbound debounce)
  staff-attention/    staff-attention.rules, staff-instruction.rules
  control/            control.service (the only writer of `control`, through the control machine)
  bot-question/       bot-question.rules, bot-question.service (the only writer of `botQuestion`)
  turn-log/           turn-log.rules, turn-log.service (the only writer of `bot_turns`, BC-035)
  marks/              marks.controller, marks.service, marks.dto (unread, archive, pin, mute, BC-197)
  past-chats/         past-chats.controller, past-chats.service, past-chats.dto (chats from before the studio worked here, BC-202)
```

- BC-038: `PUT /v1/conversations/{id}/bot-level` (`control/control.controller.ts`); `ConversationControlService.setBotLevel` is the only writer of `botLevelOverride`.

- BC-056: the old state machine is gone with the old bot: `state/` (state service, advance, reconciler, drift, after-cancellation), `conversation-facts.loader`, `TurnRegistry` (the engine's turn lock replaces it), and the columns `state`, `tattooInfo`, `pendingAction`, `lastProcessedMessageId`, `bookingSessionStartedAt`. What a conversation is doing is `control` and the engine's machines. The inbox list carries `draftWaiting` (a supervised draft waits for staff, B-88). `staff-attention` keeps only the staff-call details and the staff-note prefix.

- BC-070: `messages/voice-notes.service.ts` makes a voice note's playable copy, length and waveform (ffmpeg), encodes staff recordings for WhatsApp and transcribes for the bot into `transcript`, which the API never returns. `SpeechToText` is provided here.

- BC-197: `marks/` is what staff do to an inbox row. `ConversationMarksService` writes `markedUnread`, `archivedAt` and the member's `conversation_preferences`. What brings a conversation back from the archive sits where it happens: `MessagesService.record` (the customer or staff wrote) and `escalate` (the bot called staff). A trigger of its own logs a change of the preferences as a change of the conversation.

- BC-198: a reaction is a column of the message it points at (`MessagesService.setReaction`), never a message. Rows of type `reaction` are from before it.

- BC-202: `past-chats/` holds WhatsApp chats from before the studio worked here, brought in from a file. `PastChatsService` is the one writer of `past_chats` and `past_messages`. Nothing here reads them but its own routes, so the bot, the customer list and the analytics do not see them. `join` puts one above a conversation: called where a conversation is opened (`startForCustomer`, the webhook, a message from the WhatsApp Business app) and by the import itself.
