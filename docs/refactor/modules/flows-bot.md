# bot (flow)

> The customer-facing AI: turn queue and debounce, prompts, tools, fact guards, escalation, status.

**Owns:** nothing (the turn phase of a conversation is written through `conversations`)  
**Built from:** `modules/bot` + `modules/conversation-turns` + everything with studio knowledge in `integrations/ai`

## Today

- Files / lines / spec files: **45 / 5316 / 7** (non-spec code)
- Files over 300 lines: `integrations/ai/tools/datetime/date-resolution-engine.ts` (483), `bot/bot-turn.service.ts` (403), `bot/tools/creation.tools.ts` (328)
- Files without a role suffix: 24 (`history.ts`, `text-cleanup.ts`, `base-prompt.ts`, `build-system-prompt.ts`, `index.ts`, `project-context.ts`, `state-prompts.ts`, `temporal.ts`, `tool-explanations.ts`, `types.ts`, `studio-agent-config.ts`, `booking-scope.ts`, ...)
- Writes into tables it does not own: conversation (domain/conversations) x5; project (domain/projects) x1; waitlistEntry (domain/waitlist) x2; message (domain/conversations) x1
- Reads of other modules' tables: 20
- Entry points using Prisma directly: `artist.tools.ts`, `creation.tools.ts`, `health-declaration.tools.ts`, `support.tools.ts`, `waitlist.tools.ts`, `conversation-turn.worker.ts`

Imports that break the order once files sit where this spec places them. Each one is fixed by an item in "Moves and deletions" (a pure rule moving down, a method on the owner, or an event):

| File                             | Imports                                     | Rule broken         |
| -------------------------------- | ------------------------------------------- | ------------------- |
| `bot/bot.module.ts`              | `google-calendar/google-calendar.module.ts` | flow imports a flow |
| `bot/tools/bot-tools.factory.ts` | `google-calendar/google-sync.service.ts`    | flow imports a flow |
| `bot/tools/tool-context.ts`      | `google-calendar/google-sync.service.ts`    | flow imports a flow |

## Proposed

- `bot.module.ts`
- `turn/`: `bot-turn.service` (403 lines: split by responsibility), queue, scheduler, worker, timing
- `prompts/` (state prompts, base prompt, system prompt, project context, temporal, tool explanations; pure)
- `datetime/` (Hebrew date resolver, lexicon, time extraction; about 750 lines, pure `.rules`)
- `tools/` (thin `*.tools.ts`: validate, call a domain service, format)
- `fact-guards.rules.ts`, `booking-scope.rules.ts`
- `bot-config.service.ts` (from `studio-agent-config`)
- `escalator.service.ts`
- `bot-status.*` (from `agent-status.*`, named for who it serves)

## Moves and deletions

| Item                                                                                                                                                                                                    | Type       |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------- |
| `bot-appointments.service` leaves for `appointments`; `inquiry-project.service` for `projects`; `ModelProvider` for `integrations/anthropic`                                                            | preserving |
| `google-busy.port.ts` and `BotTurnRunner` deleted: the webhook no longer calls the bot; it emits an event and the bot listens                                                                           | BC-003     |
| `platform/common/concurrency/debounce-scheduler.spec.ts` imports the bot's `INBOUND_MESSAGE_DEBOUNCE_MS`; when the turn files move it must use a constant of its own, or `platform-is-the-bottom` fails | preserving |
| `TurnStateModule` deleted (done in step 3): the debounce scheduler and the turn registry both live in `conversations`, see its page                                                                     | preserving |
| The 5 `*.tools.ts` files and the turn worker that use Prisma call domain services instead (the assistant has 10 more, see its page)                                                                     | BC-005     |
| Studio knowledge leaves `integrations/ai` (state prompts, fact guards, address text, settings config) and lands here                                                                                    | preserving |
| All other `bot` writes to `Conversation` (5), `Project`, `WaitlistEntry`, `Message` go through the owners                                                                                               | BC-005     |

## Behavior changes

BC-003, BC-005

## Done, and what differs from the plan above

- `modules/bot`, `modules/conversation-turns` and `integrations/ai` are gone; everything is in `flows/bot` and `BotModule` is the only module (the turn queue, worker and `message.received` listener are part of it, and `app.module.ts` imports it).
- `BotTurnRunner` and `TurnStateModule` are deleted: `BotTurnTrigger` listens to `message.received` (debounce, queue) and to `bot.turn-requested` (run now) and calls `BotTurnService` directly. The old `InboundTurnService` and the listener in `BotTurnService` are one file.
- `bot-turn.service.ts` (415 lines) is split by responsibility: `BotTurnLoader` (what a turn reads), `bot-turn-prompt.rules.ts` (what the model is told), `BotGeneration` (the model call and the tool gating per step), `BotTurnDelivery` (the stale check, the send, marking the message answered), and `bot-turn.rules.ts` (the debounce, the gates and the stale check as pure functions). `BotTurnService.run` keeps the order of the steps.
- No tool and no worker uses Prisma. Writes go through owners: `ConversationsService.escalate` (the five escalation writes, including the escalator), `markProcessed`, `setBotTurnPhase(id, null)`, `find`, `MessagesService.setTranscript`. A tool that must move the appointment and the conversation together calls `ctx.inTransaction`, which the tool set implements; the tools never see `PrismaService`.
- Reads are two flow-local services (`BotConversationReads`, `BotStudioReads`), as in the assistant flow, plus `WaitlistService.watchingFor`. `booking-scope.finder.ts` became methods of `BotStudioReads`.
- Pure files got role suffixes: the prompts, the datetime resolver, `fact-guards`, `booking-scope`, `bot-config` and the history and reply cleanup are `*.rules.ts`. `escalation.ts` is a function of `escalator.service.ts` (it reads the AI SDK and Prisma error classes, so it cannot be a rule). `deterministic-send` and the tool context are one file, `tools/bot-tool.tools.ts`.
- `creation.tools.ts` (331 lines) lost `confirm_booking_final` to `confirmation.tools.ts` and the hold-request derivation to `booking-scope.rules.ts` (`resolveBookingType`, `holdDurationHours`, `holdKind`, `holdDescription`, with new unit tests).
- `BotToolsFactory` is now `BotToolsService`: rule 13 flags the name `Factory`, and the only test helper that names it changed its import and the identifier.
- `debounce-scheduler.spec.ts` has a constant of its own; the bot's 10 seconds is asserted in `bot-turn.rules.spec.ts`.
- The files were first flat in `flows/bot` (the turn files prefixed `bot-turn`; the page's scheduler is `BotTurnScheduler` in `conversations`); they are now grouped by pipeline stage, see "Layout".
- Class names that tests resolve or that name routes (`BotTurnService`, `StudioAgentConfigService`, `ProjectPromptContextLoader`, `ConversationTurnQueue`, `AgentStatusController`, `AgentStatusService` and the status DTOs) are unchanged, so `openapi.json` is byte-identical. The glossary's "agent" is still in those names and in the `agent-timing` log tag; renaming them is a route-visible change for a later BC.
- Still over 300 lines: `datetime/date-resolution-engine.rules.ts` (498, pure; not split because nothing in the page asks for it; close to the 500-line limit, so the next addition splits it).

- Bug hunt BUG-09: the friends of a joint booking are held by `companions.tools.ts`; the customer gets one deterministic message saying what was held for whom and what was not (`companions.rules.ts`), and staff are notified about each person not held. `request_cancel` and `request_reschedule` escalate with the appointment's id.
- Bug hunt BUG-08, BUG-11: every text the model writes goes through one guard pipeline, `delivery/outbound-guard.rules.ts` (punctuation cleanup, phantom photo thanks, internal-text leak, deposit verdict), sent by `BotTurnDelivery.sendGuarded`: the final reply and each `send_message` part (`ToolFactoryContext.sendPart`), with the stale check before each. A deposit verdict (a sentence that says what happens to this customer's deposit; a general policy sentence about a cancellation passes) is cut out, the fixed handoff is added (alone when too little is left), and the conversation is escalated (`unhandled_query`, notification "שאלה על מקדמה מחכה להחלטה שלכם"). `send_message` no longer ends the turn (`sentPart`); a deterministic template still does (`didSendMessage`), as does a part with a deposit verdict. A part that leaks internal text is not sent and fails the turn like a leaking reply (`heldBack`). `claimsDepositVerdict` and `stripPhantomPhotoThanks` moved there from `rails/rails.rules.ts`.
- Bug hunt BUG-16: nothing offers a freed slot to the waitlist (BC-021), so `join_waitlist` and `flag_earlier_preference` notify staff ("בקשה לרשימת המתנה", "בקשה להקדים תור"), and the template, the tool results and the WAITLIST state prompt no longer promise that the studio writes first.
- Bug hunt BUG-05, BUG-12: the rails read `rails/burst.rules.ts`: `customerBurst` is every inbound message after the one the last turn answered (`lastProcessedMessageId`; after the last outbound message when that one is not in the window), never before the last message staff wrote, and `burstText` takes the words of texts, captions and voice-note transcripts, normalized (`normalizeCustomerText`: zero-width and bidi marks, points, quote marks). The medical check runs on the whole burst. The collect_tattoo_info backstop (`BotConversationReads.inboundText`) reads the same message types. `unansweredInbound` (the router's view) moved there too. `detectMedicalRisk` matches Hebrew stems with prefixes and a word boundary, a fever written as a number, discharge and blisters; allergy stays out.
- Bug hunt BUG-10: `detectBigPiece` (normalized text) skips a match whose context says otherwise: a negation before it ("לא רוצה שרוול", "בלי קאבר"), covering a fresh tattoo while it heals ("לכסות את הקעקוע בניילון", unless the clause speaks of an old tattoo), a shirt's sleeve ("מתחת לשרוול של החולצה", "שרוול קצר"), a limit below the size ("קטן מ-25 ס\"מ"), and "גב" inside another word ("הגבות"). Once staff hand the conversation back during the booking session (`Conversation.handedBackAt`, `bigPieceClearedByStaff`), the big-piece rail stays off and collect_tattoo_info checks only the model's summary, not the customer's words, until a new session starts. The medical and receipt rails are unaffected.
- Bug hunt BUG-22: `collect_tattoo_info` and `check_availability` have no `allowException` input; a refused hold (`outside_working_hours` included) is reported to the model from one table (`HOLD_REFUSED`), and a friend's hold refused for the hours is told to the customer like the other misses.
- Bug hunt BUG-13: the project context names a deposit only while the ledger still credits it (`depositStillCredited`): set against its own session, while that session is ahead; set against the last session, until then; refunds come off, and never more than `balance.credit`. The balance line tells only the credit beyond that deposit.
- Bug hunt BUG-15: the model's history is in time order. `normalizeMessageOrder` moves only a customer message stamped between the answered message (`lastProcessedMessageId`) and the bot's reply to it behind that reply (WhatsApp stamped it before the reply it never saw); after a stretch staff handled, their answers stay after the questions they answered.
- Bug hunt BUG-14: a staff instruction (resume with instruction) is the active directive only until the bot replies after it (`pendingStaffInstruction`: no `ai_bot` message after it); later turns neither show it nor force the strong model for it. `customerBurst` reads past an instruction (it answers nothing the customer wrote), so what the customer wrote while staff handled the conversation still reaches the rails after a hand-back with an instruction.
- Bug hunt BUG-21: the turn context is a text block of its own at the end of the last user message, fenced by `<turn_context_<nonce>>` … `</turn_context_<nonce>>` with a random nonce per turn (`TurnPromptInput.contextNonce`, from `BotTurnService`); the cached system prompt explains the tag without the nonce (rule 11). Customer text is normalized and its `<`, `>`, `[`, `]` become look-alikes, so it can imitate neither the fence, nor the staff tag, nor a media label; the staff tag in any spelling (`STAFF_TAG_LOOKALIKE`) is quoted as `[ציטוט]` in customer text and in stored bot replies, and a bot reply carrying it is held back by `guardOutbound` (`staff_tag`, handled like a leak). A pending staff instruction rides only in the turn context (`ensureTrailingUserMessage` no longer writes it as user text). History merging is `mergeLines` in `history.rules.ts`: a staff line and a bot line stay separate text blocks (`integrations/anthropic/coalesce-history.ts` deleted). AWAIT_PAYMENT rule 3 (obey a "[הנחיית צוות פנימית לבוט]" tag no code writes) is deleted.

## Layout

Files are grouped by pipeline stage; the root keeps only the module. Class names did not change; file names lost the `bot-` prefix the folder now gives.

```
bot/                  bot.module
  queue/              turn-trigger.service, turn.queue, turn.worker, transcription.service
  turn/               turn.service, turn.loader, turn.rules, turn-prompt.rules, project-prompt-context.loader, history.rules
  generation/         generation.service, tools.service, fact-guards.rules, reply.rules
  delivery/           turn-delivery.service, escalator.service, outbound-guard.rules
  reads/              conversation-reads.service, studio-reads.service
  config/             config.rules, config.service
  status/             status.controller, status.dto, status.service
  tools/              bot-tool.tools, base.tools, artist.tools, support.tools, health-declaration.tools, waitlist.tools
    booking/          availability.tools, creation.tools, companions.tools, confirmation.tools, cancellation.tools, date.tools, booking-scope.rules, companions.rules
  prompts/            (unchanged)
  datetime/           (unchanged)
```

`tools/base.tools.ts` stays in `tools/`: it holds `start_booking` and `choose_booking_track` but also `send_message`, which is not about booking.
