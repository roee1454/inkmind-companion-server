# Audit: bot and AI (src/modules/bot, src/integrations/ai)

Read-only audit. Lens: should these pieces change together? Line numbers are from the tree at branch `refactor/untangle-codebase`.

## Summary

1. `BotAppointmentsService` (865 lines) is not a bot service. It is the studio's availability, hold and cancel service. Assistant, lifecycle and conversation-actions all inject it (`checkAvailability`, `cancel`, `artistSchedule`, `activeAppointment`), so "bot" is the wrong owner and the bot module is imported by 6 modules for it. It holds four independent things: slot arithmetic, hold creation, cancel, and a bot-only read model.
2. `integrations/ai` is not an integration. It is the bot's prompt domain, and it imports 7 times from `modules/*` (payments, projects, appointments, settings). The direction is upside down: volatile business modules sit below prompt text that formats their values, and four modules import "constants" out of `integrations/ai/engine/deterministic-templates.ts`.
3. Customer-facing wording and rules exist in 2 to 5 copies: studio location line (5), health-declaration notice text (4), health-validity wording (3), temporal reference (2), cancellation policy text (3), Hebrew weekday names (9), and "send WhatsApp text and store the message" (5 paths).
4. "Which tools may run" is decided in four places keyed on the same strings: `STATE_TOOLS`, `getAllowedToolNames` (escalated branch), `fact-guards` `GUARDS`, and the tool bodies, which re-check the same facts. The escalated half is unreachable at turn start.
5. 17 swallowed errors (`.catch(() => null)`, `.catch(() => [])`, bare `catch {}`) in the area. Most hide a missing requirement (see Special cases), and at least one hides a live bug (the stale `conversationState` in availability tools).

## Fixes (grouped, ranked by leverage)

### Fix 1. Split `BotAppointmentsService` along its real seams and move the studio-wide parts out of `bot` (removes problems 1a to 1h; the file already changed in 4 commits across P4 and P5: engine, time blocks, lifecycle/waitlist, Google busy time)

The file does four things with different reasons to change:

- **Availability (pure core + loader)**: `slotToRange`, `slotIsInPast`, `blockSegments`, `dayAppointments`, `overlapsExisting`, `checkAvailability`, `availableSlots`, `alternativeSlots`, `artistSchedule` (`bot-appointments.service.ts:35-602`). 
- **Hold creation**: `createPendingHold` (`:627-748`), which also does inspiration-image attachment (`:675-702`), project joining (`:704-712`) and project titling (`:735-747`).
- **Cancel**: `cancel` (`:810-846`).
- **Bot read model**: `activeAppointments`, `activeAppointment`, `pastCustomerInfo` (`:755-808`). 

Problems this removes:

- 1a. `availableSlots` and `checkAvailability` compute the same thing twice by two code paths. Both build the day window (`:300-312` vs `:456-466`), both build busy intervals from appointments + blocks + Google (`:330-345` vs `:472-496`), both call `calculateFreeIntervals`. `checkAvailability` asks `dayAppointments` (blocks clipped and faked as `Appointment` via `as unknown as Appointment`, `:183-190`) while `availableSlots` asks `blockSegments` (a second, different clipping of the same blocks, `:159-191`). A time block is therefore represented two ways. Fix: one function `busyFor(staffId, date)` returning `TimeInterval[]` (appointments + blocks + Google), used by both; delete the fake-`Appointment` cast and `blockSegments` vs `dayAppointments` split. `bookedAppointments` (a report for the model) stays a separate read.
- 1b. A pure core hides inside a service with 7 injected dependencies: `recommendedSlots` choice (`:515-541`), `readyToUseProposal` and `summaryHebrew` text (`:543-582`), day-window building. They cannot be tested without Prisma. Fix: `slots.rules.ts` (pure: windows + busy -> free slots, recommended slots) next to `common/time/time-intervals.ts`, and the Hebrew proposal text beside the tool that shows it (`availability.tools.ts`), not in the service. The service returns data, the tool words it.
- 1c. Same service holds `DAYS_HEBREW` (`:128`) for wording. See Fix 4.
- 1d. `cancel` duplicates "what happens when an appointment is cancelled". `AppointmentsService.update` (`appointments.service.ts:166-185`) does its own `waitlistEntry.updateMany` (a partial copy of `releaseWaitlistEntries`) + `freedSlots.freed` + `googleSync.push` after `writer.update`. `BotAppointmentsService.cancel` does `writer.update` + `releaseWaitlistEntries` + `googleSync.push` + `freedSlots.freed`. Two copies of one rule, in different orders, with different waitlist handling (the staff one cancels only `watching`, `releaseWaitlistEntries` handles `watching`/`offered`). Callers of the bot copy: `booking-actions.service.ts:173` (a staff action!), `lifecycle-appointments.service.ts:354`, bot tools. Fix: `AppointmentWriter.cancel(tx, id, by)` (writer already owns the transition) plus one `afterCancelled` post-commit step (sync + freed slot) in `scheduling`. Delete `BotAppointmentsService.cancel` and the staff copy.
- 1e. `createPendingHold` mixes five concerns inside a per-staff lock: overlap check, replace-previous-holds, image attachment by timestamp, project selection, title updates. The three trailing best-effort writes (`:728-748`, each `.catch(() => null)`) happen inside the lock, after `writer.create`, so a failure leaves a hold without project link or images, silently. Fix: the project/title/image linking becomes input to `writer.create` (it already takes `projectId` and `referenceImages`); `inquiry.title` belongs to the writer's project step; the message back-link (`message.updateMany ... appointmentId`) is part of the same transaction.
- 1f. Module direction. Move availability + cancel into `appointments` (or `scheduling`) as `AvailabilityService` / the writer; keep only the bot read model (`activeAppointments`, `pastCustomerInfo`) in `bot`. `BotModule.exports` loses `BotAppointmentsService`; assistant, lifecycle and conversation-actions stop importing `modules/bot` for scheduling. This breaks 3 of the 4 `bot <->` two-way pairs' reasons to exist (bot <-> health-declaration, bot <-> conversation-turns, bot <-> whatsapp remain for other reasons, see Fix 6).
- 1g. `createPendingHold`'s `allowException` and `checkAvailability`'s `allowException` (`:279-298`, `:660`) are a parameter only the bot workflow understands ("staff approved in chat"): `checkAvailability` returns `available: true` with hardcoded Hebrew `suggestedPhrasing` (`:293`) without any check. The model sets the flag itself (`creation.tools.ts` schema, "only if staff approved in history"). That is a model-controlled bypass of availability in a service shared with staff paths. See Special cases.
- 1h. `staffExists` (`:148`) + `staff.findUnique` in `checkAvailability` (`:283`) + `availableSlots` (`:394`): three staff lookups for one rule ("unknown staff").

### Fix 2. Make `integrations/ai` depend on nothing in `modules`, and decide what it is (removes 7 inverted imports, the `deterministic-templates` import from 4 modules, and the "ported" adapter shapes)

Inverted imports (`integrations/ai` -> `modules`): `studio-agent-config.ts:2` (`DEPOSIT_NOTICE_HOURS` from `settings/policy`), `project-context.ts:5-19` (payments `balance.rules`, `customer-finance-wording`, `project-labels`, `price-quote-message.healingGapLabel` from appointments, `project-policy.rules`), `booking-scope.ts:5` (`project-policy.rules`). 

Two honest options:
- (a) `integrations/ai` becomes `modules/bot/ai` (prompts, engine, tools helpers). Then `bot -> payments/settings/projects` is a normal feature->domain edge, `integrations/` keeps only true third-party clients (whatsapp, audio, hebcal), and `integrations/ai -> modules` stops being a violation. Cost: a rename, no logic change. This matches the facts: 24 imports go `bot -> integrations/ai`, the engine is 100% bot, `assistant` takes only `history.coalesceHistory`, `model/defaults`, `generation-params`.
- (b) keep it as a library: pass plain values in (`depositNoticeHours`, `healingGapLabel` already computed), and move the shared wording to `common/` (see Fix 4). `toProjectPromptContext(source)` already takes a plain `ProjectContextSource`: the imports are only for formatting helpers. 

Recommended: (a) for prompts/tools/engine, and extract the 3 shared things the assistant and conversation-actions need (`model/*`, `history.coalesceHistory`, `stampStaffInstruction`, `STUDIO_LOCATION_TEXT`) into `modules/ai-core` / `common`. Today `conversation-actions` and `assistant` import into `integrations/ai/engine` for one function each.

### Fix 3. One owner for "which tools the model may call this turn" (removes the 4-place rule, dead escalated branch, 2 sets of tool names strings)

Current spread, all keyed on the same ~20 tool-name strings:
- `STATE_TOOLS` in `state-prompts.ts:5-101` (per state).
- `getAllowedToolNames` in `tool-explanations.ts:53-82` (escalated variant by `staffCallReason`, plus `hasStaffOverride`).
- `GUARDS` in `fact-guards.ts:53-60` (per tool, by facts).
- Each tool body re-checks the fact (`creation.tools.ts:271-285`, `cancellation.tools.ts:104-112`, `waitlist.tools.ts:36-42`) and the state (`base.tools.ts:93`, `creation.tools.ts:147,289`).
- `TOOL_EXPLANATIONS` (`tool-explanations.ts:4-45`) duplicates each tool's `description` already given to `botTool(...)`; `bot-turn.service.ts:253` then also passes tool descriptions via `tools`. The model gets each description twice, and they drift (e.g. `get_artist_schedule` vs `get_available_slots` explanation text is identical copy).
- `prepareStep` (`bot-turn.service.ts:276-290`) recomputes this per step, filtered by `n in allTools`.

Also dead: `getAllowedToolNames(..., isEscalated=true)` is only reached mid-turn. `buildStaticSystemPrompt` is always called with `isEscalated: false` (`bot-turn.service.ts:190`), and `run()` returns when the conversation is not `bot_active` (`BOT_TURN_STATUSES`, `:50`, `:144`), even with `force: true`. So `HANDOFF_GENERIC/ARTIST_ASSIGNMENT/RESCHEDULE` (`base-prompt.ts:250-267`), the `isEscalated` branch in `build-system-prompt.ts:38-45` and `BuildStaticSystemPromptInput.isEscalated` are used only by specs. The only live escalated behavior is "after `call_staff`/`request_*` in this turn, restrict tools", which is 2 lines, not a mode.

Fix: one table `{ toolName: { description, allowedIn: states[], requires?: fact } }` next to the tool definitions in `modules/bot/tools`, from which `STATE_TOOLS`, `GUARDS`, `TOOL_EXPLANATIONS` are derived. Mid-turn escalation becomes "after an escalating tool ran, only tools flagged `safeWhenEscalated`". Delete the handoff prompt blocks and `isEscalated` unless the owner wants escalated conversations answered (a requirement the code half-built, see Special cases).

### Fix 4. One home for customer-facing Hebrew wording and for the studio's constants (removes 5 + 4 + 3 + 3 copies)

Copies found:

| Text / rule | Where |
|---|---|
| `📍 איפה: שוהם מרקט ...` | `deterministic-templates.ts:5` (`STUDIO_LOCATION_TEXT`, the only constant), literal copies in `health-declaration-webhook.service.ts:52`, `lifecycle-appointments.service.ts:110,153`, `appointments/price-quote-message.ts:31` (`STUDIO_LOCATION_LINE`), `conversation-actions/customer-messages.rules.ts:14` (derives from the constant) |
| "fill the health declaration at this link" | `deterministic-templates.ts:72` (`healthDeclarationNotice`), `customer-messages.rules.ts:142` (`healthLinkReminderMessage`), `price-quote-message.ts:57`; `conversation-actions/templates.rules.ts` also mentions it (not compared line by line) |
| booking confirmed ("התור שלך נקבע רשמית") | `deterministic-templates.ts:114` (`bookingConfirmed`), `customer-messages.rules.ts:55,78` (`depositConfirmedMessage`, `MANUAL_CONFIRM_MESSAGE`), plus similar "confirmed" texts in `lifecycle-appointments.service.ts` (not compared line by line) |
| health validity words | `studio-agent-config.ts:24` (`formatValiditySummaryHebrew`), `build-system-prompt.ts:109-127` (`validityText` ladder), `health-declaration/validity.ts` (the rule itself) |
| cancellation policy text | `studio-agent-config.ts:34` (`formatCancellationSummaryHebrew`), `settings/policy/cancellation-policy.rules.ts:19-30` (`selfCancellationLine`), `cancellation.tools.ts:176-204` (cutoff messages), `DEPOSIT_NOTICE_HOURS` pulled across the layer boundary |
| temporal reference block | `prompts/temporal.ts:1-31` and `assistant/assistant-prompts.ts:1-39` (an explicit copy: "Ported from the identical ... `buildTemporalReference()`"; the assistant copy differs by plural voice only) |
| Hebrew weekday names | `common/time/date-utils.ts:9` (`HEBREW_DAYS_LONG`), and local arrays in `deterministic-templates.ts:3`, `temporal.ts:20`, `hebrew-lexicon.ts:3` (`DAY_NAMES`), `bot-appointments.service.ts:128`, `tools/artist.tools.ts:7`, `assistant-prompts.ts:26`, `calendar-read.tools.ts:14` |
| piercing referral phone `055-3063884` and studio name "INKMIND" hardcoded in prompt text | `state-prompts.ts:137`, `deterministic-templates.ts:6` |

These pairs must change together (the studio moves, the policy changes) and nothing says so. Fix: `modules/settings` (or `common/wording`) exposes `studioLocationLine`, `healthNoticeText(formUrl)`, `healthValidityWords(months)`, `cancellationPolicyText(cutoff)`, plus `HEBREW_DAYS` from `date-utils`; every sender and the prompt import from it. The location and the referral phone belong in the `Settings` row (they are studio facts; single-tenant means one row, not a constant in `engine/`). Related: `STUDIO_LOCATION_TEXT` lives in `integrations/ai/engine` but is imported by `conversation-actions`, i.e. an AI module is the owner of a shared customer text.

### Fix 5. One "send a WhatsApp text and store it" path for the bot (removes 3 copies in `bot`, 2 more elsewhere)

- `bot-turn.service.ts:357-373` (final reply)
- `tools/base.tools.ts:208-228` (`send_message`)
- `tools/deterministic-send.ts:14-30` (templates)
- Elsewhere: `conversation-actions/customer-messenger.ts:76-119` (`CustomerMessenger.sendText`, "the one place staff actions do both"), `lifecycle-message.dispatcher.ts:50-168`, `assistant-message-sender.service.ts:41-48`.

`base.tools.ts send_message` and `sendDeterministicMessage` are the same function (client.sendText, set `didSendMessage`, `messages.record` with identical field list); they differ only in error handling (one throws into `botTool`'s generic error, the other swallows + `console.error`). The bot-turn path and tools build the same `{direction:'outbound', senderType:'ai_bot', type:'text', status:'sent', seen:true, timestamp:new Date()}` literal. Fix: `MessagesService.sendAndRecord(conversation, body, senderType)` (or reuse `CustomerMessenger` moved to `conversations`) that maps `WhatsAppApiError` once; `sendDeterministicMessage` becomes a 3-line adapter that sets `didSendMessage`. Related: tools use `console.error`/`console.warn` (`bot-tools.factory.ts:98`, `deterministic-send.ts:33`, `waitlist.tools.ts:111`), not the `Logger` the turn uses.

### Fix 6. Unify "hand this conversation to staff" (removes 8 writes of the same 3 fields)

`status:'escalated', isStaffCalled:true, staffCallReason:X` is written in `escalator.service.ts:30`, `base.tools.ts:84`, `cancellation.tools.ts:86,192`, `support.tools.ts:135,161` (and `NPS detractor` as a `transitionState extra`), and cleared as `status:'bot_active', isStaffCalled:false, staffCallReason:null` in ~12 places across `conversation-actions`, `conversation-state`, `whatsapp/inbound-routing`. Each escalation is followed by `notifyStaff` with its own title and urgency, and sometimes a customer text (only `call_staff` sends `staffEscalated`; `request_reschedule`, `request_cancel`, touch-up ask say it in model text). The `ToolFactoryContext.updateConversation` + `mirror` (`bot-tools.factory.ts:66-91`) exists only to keep the live copy of those three fields in sync for `prepareStep`.

Fix: `Escalator.escalate(conversationId, { reason, title, details, tell?: boolean })` as the only writer (it already exists in `bot/escalator.service.ts` but is used only by the turn's error path and writes via swallowed `.catch(() => null)`), with `escalated(conversation) / released(conversation)` helpers colocated for the "clear" side. The tools call it and set `ctx.conversationStatus` through it. That removes `updateConversation`, `mirror`, and `status`/`isStaffCalled`/`staffCallReason` from `ConversationFields`.

### Fix 7. Make tool context honest about mutable state (removes the stale-capture trap and its swallowed error)

`ToolFactoryContext` is a bag with live getters (`didSendMessage`, `conversationStatus`, `staffCallReason`) and a plain field `conversationState` that "factories that destructure this capture the turn-START value" (`tool-context.ts:41-44`). The convention is written in a comment only. Concrete bug: `availability.tools.ts:5` destructures `conversationState` once; the first `check_availability` in a turn transitions `NEW|WANTS_TO_BOOK -> COLLECTING_INFO`, the second `check_availability` or `get_available_slots` call in the same turn still sees the old value and attempts the same transition again; the state machine rejects it, and `.catch(() => null)` (`:68`, `:163`) hides it. `base.tools.ts:19,93` captures too, but is called at most once per turn so it is not hit. Fix: expose `state()` as a function (or the `ctx` object) and read it at call time; the "move to COLLECTING_INFO when the customer starts asking about times" rule becomes one `ensureCollecting(ctx, type)` helper (it is copied in both tools, plus `choose_booking_track`), without the swallow.

### Fix 8. Remove dead settings plumbing and the model/temperature special cases (removes 6 items)

- `StudioAgentRuntimeConfig.aiEngine.model` / `.maxTokens` (`studio-agent-config.ts:21,78-82`) are never read; `bot-turn.service.ts:263,297,306` and `assistant-agent.service.ts:101-108` use the `SYSTEM_AI_MODEL` constant; `maxTokens` is `const null` (`defaults.ts:45`) and flows through `buildGenerationParams` (`>0` check) and `agent-status.service.ts:68`'s `dto.maxTokens ?? SYSTEM_AI_MAX_TOKENS`. The settings column `aiModel` (`row.aiModel`) therefore does nothing; `aiTemperature` is never read either (the turn hardcodes `temperature: 0`, `bot-turn.service.ts:297-300`). Either wire the settings in, or delete `aiEngine.model/maxTokens`, the `maxTokens` parameter chain, and the settings columns.
- `supportsTemperature` special-cases the literal `'claude-sonnet-5'` (`generation-params.ts:9`), but the single model is `'claude-sonnet-5-5'` (`defaults.ts:39`), so the exclusion never matches and `temperature: 0` is sent to the model the comment says rejects it. Either the rule is stale (then delete it and the "OpenAI-era clamp") or the check must be by family (`startsWith`). `supportsTemperature` is exported only for its spec.

### Fix 9. Remove PocketBase-shaped adapters and other dead code (small, certain)

- `toHistoryRecord` (`bot-turn.service.ts:53-60`) maps a Prisma `Message` into snake_case (`sender_type`, `whatsapp_message_id`) for "the (copied) history code" (`history.ts:44-50`, `staff-instruction.ts:17-25`). The engine should read `Message` fields; delete the adapter and the `Record<string, unknown>` signature of `isVerifiedStaffInstruction`.
- `normalizeMessageOrder` (`history.ts:69`) has no production caller (spec only: `history.spec.ts`, 9 refs).
- `internal_staff_` wamid prefix check (`staff-instruction.ts:25`, `history.ts:50`) has no producer in `src` (grep over `src`), only the watermark path remains.
- `get_artist_schedule` and `get_available_slots` are the same tool registered twice (`availability.tools.ts:200-210`, same description/schema/handler, identical `TOOL_EXPLANATIONS` text, both listed together in 8 of the 12 `STATE_TOOLS` entries). `artistSchedule` on the service (`:373`) is used only by the assistant's calendar-read, with different intent. Keep one tool name; remove one from prompts and `STATE_TOOLS`.
- `ConversationState` is defined twice: string union `prompts/types.ts:4-16` and Prisma enum (`generated/prisma/enums`, used in the tool factory, `conversation-state.rules`). Use the enum; delete the union.
- Exports used nowhere outside their file (types and helpers that are file-local in practice): `formatHebrewDateDetails`, `isDepositSettled` (used only inside `fact-guards.ts`), `formatValiditySummaryHebrew`, `CallStaffReason`, the `deterministic-templates` param interfaces. Not a problem by themselves; listed so Fix 1/4 deletions can drop them.

### Fix 10. Hardcoded "after the holidays" date (removes a time bomb)

`date-resolution-engine.ts:256-264`: `אחרי החגים` resolves to `new Date(2026, 9, 11)` (2026-10-11). Today (2026-11-23) that is already past and the note tells the customer a date from a previous month; the next year it is wrong again. `integrations/hebcal` and `modules/closures` already know the holidays. Replace with "ambiguous: ask the customer for a date" (like `פסח`/`סוכות` on `:266-279`, which already take that path) or compute from Hebcal. Related, same shape: `תחילת/סוף חודש` pick day 2 / day 27 as magic numbers (`:395-396`), "approximately" is flagged in the note, fine.

## Special cases

Each is a requirement the design did not state. "Underneath" says what the system should be.

1. **Swallowed errors in `bot-appointments.service.ts`**
   - `:257`, `:343`, `:441` `google.busyIntervals/events(...).catch(() => [])`: Google down = artist's personal events treated as free (a booking overlapping a private event goes through). Underneath: the port returns `{ intervals, complete: boolean }` and the tool says "calendar partly unavailable"; or fail closed.
   - `:617` `alternativeSlots` `catch { return [] }`: an exception in `availableSlots` becomes "no alternatives". Underneath: let it throw into `botTool`'s error result.
   - `:673` `cancel(old, hold_replaced).catch(() => null)`: a failed release of the previous hold leaves two pending holds (the bug "Bug 9" this code was written to prevent). Underneath: replacing holds is part of the hold transaction.
   - `:735,740,748` project link, title, message back-link: three silent best-effort writes after the hold exists (see Fix 1e).
   - `:789` `pastCustomerInfo ... .catch(() => [])`: a DB error makes a returning customer look new, and the bot greets them as a stranger. Underneath: no catch.
2. **`bot-turn.service.ts:321`** `conversation.update(lastProcessedMessageId).catch(() => null)` right after `send_message` fired: if it fails the dedup guard (FLOW-9) does not hold and the customer can get a second reply. Underneath: record "processed" atomically with the reply (one write).
3. **`escalator.service.ts:22,35,43`** three `.catch(() => null)` in the error handler: the handler of the last-resort path swallows its own failures, so a DB outage escalation is lost, silently. Also `Escalator` is used only by `BotTurnService`; the tools do the same write inline (Fix 6).
4. **`bot-tools.factory.ts:106`** `notifyStaff(...).catch(() => null)`: staff notification failure is silent; used for exactly the "money / cancel / escalate" cases staff must see. Underneath: notifications are an outbox event, not a best-effort call.
5. **`waitlist.tools.ts:94,96-112`** `activeAppointment(customerId).catch(() => null)` and a `try { waitlistEntry.create } catch { console.warn }` followed by `transitionState('WAITLIST')` + "success" message: on a failed insert the customer is told they are on the waitlist and the state moves, but no entry exists. Underneath: the entry and the state move in one transaction; a failure is an error.
6. **`availability.tools.ts:68,163`** swallowed state transition (Fix 7).
7. **`checkAvailability(allowException)` (`:279-298`, schema in `availability.tools.ts` and `creation.tools.ts`)**: a model-set boolean that bypasses working hours and conflicts, used by `assistant/calendar-commits.service.ts:211` and `waitlist-matcher.service.ts:79` for staff flows too. Underneath: an exception is a staff decision given as a verified `activeStaffInstruction` (already parsed in `bot-turn.service.ts:158`), not a model argument.
8. **`durationHours === 2` as "unspecified"** (`availability.tools.ts:55,150`, `creation.tools.ts:108`): zod `.default(2)` then "if sketch and 2 then 0.5". A customer explicitly asking for a 2-hour sketch gets 30 minutes. Underneath: `durationHours` optional, default by type in one function `defaultDuration(type)`.
9. **`createPendingHold` `already_pending` exact-match short circuit, then replace-all-previous-pending** (`:652-690`): the model re-confirming the same slot is idempotent, anything else deletes the customer's other pending holds, even for a second project in parallel ("another tattoo next to an upcoming one" `base.tools.ts:140`). Underneath: holds are per project, not per customer.
10. **`touch_up` policy `ask_staff`** (`base.tools.ts:49-69`): a tool-level escalation with its own title/detail; and `followUpStaffNote` (`booking-scope.ts:46-71`) in `integrations/ai` writes staff-facing notification text. Underneath: staff notes are the notifications module's templates.
11. **Defaults of 120 minutes** `durationMinutes || 120` in `:253,332,477` (the column is NOT NULL in the new schema; the fallback is an old PocketBase habit) and `|| 'המקעקע'`, `'בקשת טאץ'`... fallbacks. Underneath: no fallback, the column has a value.
12. **`INQUIRY_TITLE = 'פנייה חדשה'` sentinel** (`inquiry-project.service.ts:6`, `title()` replaces only if title equals it): a project is "inquiry" by its title string. Underneath: a `stage`/flag, not a magic title; and `project.create` is done directly instead of through the projects module (`appointments/appointment-project.ts` also creates projects: two creators).
13. **`BOT_TURN_STATUSES` + `isBotEscalated` double check at send time** (`bot-turn.service.ts:50,334-351`): five conditions re-derive "may I still reply". Underneath: a `canReply(conversation, startedWith)` predicate in the state machine module.
14. **`ProjectPromptContextLoader.load` try/catch -> `null`** (`project-prompt-context.service.ts:30-62`): a project that fails to load gives the bot less context and no signal. Deliberate and logged; borderline, but the same data (balance, payments) is what the bot must not misquote.
15. **`AgentStatusService.testConnection` accepts `temperature`/`maxTokens` from the form** (`agent-status.service.ts:60-70`): tests parameters the real turn does not use (Fix 8).

## Considered and left

- **`BotTurnService` 403 lines.** It is long but linear (load, prompt, generate, deliver) and each block already delegates to a unit. Splitting by line count would add indirection; the real tangles in it are listed above (adapter, status checks, swallowed update). Revisit after Fix 2 and Fix 9 shrink it.
- **`date-resolution-engine.ts` 483 lines.** One long `if`-chain of regexes, but pure, with a 397-line spec and no outside dependencies. It is the one piece the plan explicitly ports as-is; only the hardcoded 2026 date (Fix 10) is a problem.
- **`GoogleBusyPort` abstract class** (`google-busy.port.ts`). Looks like an extension point for one implementation, but it breaks a real cycle (`bot <-> google-calendar`) and is 24 lines. Once availability moves out of `bot` (Fix 1f) the port can be deleted and `google-calendar` imported directly; not before.
- **`ModelProvider`** (`model-provider.service.ts`, 23 lines): looks like a pass-through, but it is the injection seam for the scripted model in e2e tests and the only place the API key is read. Keep.
- **`StudioAgentConfigService`** (16 lines, `settings.get()` + `toStudioAgentConfig`): a thin wrapper, but it is the single mapping from the settings row to prompt values. Becomes a plain function once `modules/bot/ai` owns `toStudioAgentConfig` (Fix 2a); small cost either way.
- **`TurnCancellation` map in `bot` used by `health-declaration`, `conversation-actions`, `conversation-turns`**: coupling is real (it is why `bot <-> conversation-turns` exists) but the abstraction (one `AbortController` per conversation) fits the need. Belongs with the turn scheduler in `conversation-turns`, which it already imports; low leverage.
- **Tool `message` strings in Hebrew returned to the model** (e.g. `'שים לב: ...'`): these are instructions to the model, not customer text; duplication between tools and `state-prompts` rules ("never call call_staff for price") is prompt tuning, not code coupling. Left; touch only with prompt tests.
- **`project-context.ts` importing payments wording** (`customer-finance-wording`): sits in Fix 2; no separate action.
- **Per-turn `BotToolsFactory.build()` closure building** (re-creates ~15 tools each turn): cheap, and needed because the tools close over the turn context; Fix 7 changes the context, not this.
- **`history.ts` `applyAnthropicCaching` + two-system-message split** (`bot-turn.service.ts:252-260`): looks like provider-specific detail in the turn, but it is the documented perf decision (PERF-1/2) and the only provider-specific code. Left.
- **Git evidence**: the area was built in 3 commits (`cfea9dc` pure port, `d6b95f9` engine + tools, `7484573`/`d6b95f9` follow-ups); no churn history yet to rank by "always changes together". Ranking above is by count of copies/callers and by what the spec of the plan says will change next (P5 consumers of `BotAppointmentsService`).
