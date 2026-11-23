# Untangle: decision log

Branch `refactor/untangle-codebase`. Method: `.claude/skills/untangle-codebase/SKILL.md`. Six audits (`audits/*.md`, read them for file:line evidence) asked one question of every piece: should these change together? This log merges them into the fixes, in the order they are done.

Chosen additions: **comments** (remove those that restate code) and **tests** (remove or rewrite those that cannot catch a real bug). Goal set by the owner: simplify, as far as possible, the logic the old project tangled.

## Ground rules

- **Behavior stays the same** unless a fix removes a bug; each such bug is listed under the step that fixed it. Intentional differences from the old app (`docs/migration-plan.md` §12) stay.
- **Data is mock.** There is no production data to migrate, so schema changes need no backfill, and the API (not yet used by any app) may change where the old shape was a workaround.
- Every step ends with `tsc`, `oxlint`, unit and e2e green and one commit. Tests that pin the old structure are rewritten to the behavior, not deleted to get green.
- A fix lists what it **removes**. Dead code is deleted in the step that makes it dead.

## What the problems have in common

Four missing concepts explain most of the 100-odd findings:

1. **A change event.** When an appointment (or a conversation) changes, every caller copies a different subset of the follow-ups: Google push (9 hand calls, 4 writers never push), conversation reconcile, SSE, waitlist release, freed-slot relay. Behavior differs by entry point. `FreedSlotRelay` is a second event bus. 13 module pairs depend on each other because of it and because shared write rules sit in the wrong modules.
2. **One way to talk to a customer.** "Send, window-check, map the error, store" exists about 9 times, with 6 Hebrew "window closed" strings and 3 meanings of "window open". A conversation is created in 4 places with 4 initial states, three of them writing `state_transitions` by hand.
3. **One home for facts and wording.** `['pending','confirmed']` in 12 places, `durationMinutes || 120` 15 times, `type==='sketch'` 13 times next to `kindOf`, "open project" in 5 variants, the studio address in 5 files, weekday names in 9 arrays, "deposit settled" three times, revenue defined four ways.
4. **Honest state.** `status` + `isStaffCalled` + `staffCallReason` hold one fact in three fields (written by hand in 13 places). Health declaration is stored on customer and appointment. `kind` and `type` hold one fact. Settings carry knobs nothing reads.

## The fixes, in order

Each wave is independent of the later ones; inside a wave the steps go in order.

### Wave 1: say less (dead code, one name per fact)

1. **Delete what nothing uses.** WhatsApp `sendInteractiveList|Buttons|markRead`, `ConversationStateService.can` and the `canTransition` export, inbound `kindOf`/`loadFacts`, `clock-jump.ts`, `closeOutLock`, `normalizeMessageOrder`, the `internal_staff_` wamid check, the snake_case `toHistoryRecord` adapter, `ensureStudioTimezone` (or use it, see 12), the duplicate `ConversationState` union, unused Whisper options, the `validity.ts` `Date` overload, calendar-grid helpers, `generation-params` model-id guard (`claude-sonnet-5` never matches `claude-sonnet-5-5`: fix to a real rule), the escalated prompt blocks and `isEscalated` branch (the turn never runs for escalated), the duplicate `get_artist_schedule`/`get_available_slots`, the hard-coded `new Date(2026, 9, 11)` for "after the holidays". Dead columns: `Appointment.npsSentAt|reminder24hSentAt|npsScore`, `Staff.emailVerified`, `Settings.aiModel|aiMaxTokens|botScheduleMode|botActiveHours` (and their DTO fields). `health-alerts.ts` (354 lines, no production caller) is **deleted**; it is in git and the Companion can ask for it when the screen exists.
2. **Name the repeated sets and values.** `ACTIVE_APPOINTMENT_STATUSES`, one `isOpenProject` predicate, `Appointment.durationMinutes` NOT NULL default 120 (drop all `|| 120`), one `minutesOfDay(date)` and `ymd` helper (replaces about 20 `getHours()*60+getMinutes()`), one `weekdayName` from `date-utils`, one `isDepositSettled`, one revenue definition used by analytics, the assistant summary and the ledger, `HOLD_FLOW_STATES` once.
3. **`kind` is the only truth.** `Appointment.kind` NOT NULL, `type` removed from the schema and from logic (`kind === 'consultation'` replaces `type === 'sketch'`, 13 places and `syncKindAndType`); the API exposes `kind` only. Removes `kindOf`.
4. **One place for studio wording and facts.** The studio location line, referral phone and cancellation/health texts move to one `studio-copy` module fed by settings (location and phone become settings fields); lifecycle reminders and nudge move into `lifecycle-messages.ts`.

### Wave 2: boundaries (the cycles)

5. **Move the shared write path to where it belongs.** `AppointmentWriter`, `ProjectStageService`, `DepositLedgerService` and their rules into `scheduling/` (a real module, not a Nest workaround); ledger read shapes into payments; `Tx` into `infra/prisma`; `price-quote-message` to conversation-actions. Dependencies then run one way: payments and projects depend on scheduling; scheduling depends on nothing of them.
6. **`appointment.changed` after commit.** The writer (or its single caller, `AppointmentsFacade`) emits one event through `EventsService` after the transaction commits. Subscribers: Google sync (push or remove, through the outbox so failures retry), conversation reconcile, waitlist matcher and waitlist release (one implementation), SSE. Removes: `FreedSlotRelay`, 9 hand-called `googleSync.push`, the hand SSE emits for appointments, the two waitlist-release copies, `appointments -> google-calendar|conversation-state|notifications` edges. Fixes: lifecycle auto-complete, `closeSession`, project move and staff health confirm never pushing to Google; free sketches never syncing when the window is closed.
7. **Split `BotAppointmentsService` (865 lines).** Availability (busy intervals, slots, time blocks as one representation), holds and cancel become `scheduling/availability` and `AppointmentsService.cancel`; the bot keeps only its read model. `GoogleBusyPort` moves next to availability, which removes `bot <-> google-calendar`. Cancel is written once (the writer), including waitlist release.
8. **`integrations/ai` stops importing modules.** It moves under `modules/bot/ai` (it is the bot's engine); the few pieces other modules need (model defaults, history, staff-instruction, location text) go to `common` or `studio-copy`.
9. **Split `whatsapp` into core (gateway, config, client) and webhook**, move `messageMediaPath` next to the media controller, move `validity.ts` to `customers`. Removes `bot <-> whatsapp`, `whatsapp <-> conversation-turns`, `conversation-actions <-> health-declaration`, `bot <-> health-declaration`.

### Wave 3: talking to customers, conversation state

10. **`CustomerMessaging`**: one service for "send to the customer and store it" with one 24-hour-window function (null expiry means closed, one constant), one error mapping and one set of Hebrew strings. Used by staff send, templates, quote, deposit, health webhook and staff confirm, lifecycle, assistant, and the bot's reply, `send_message` and deterministic send. Lifecycle stops recording fake wamids as sent.
11. **One conversation-creation path through the state service** (`startConversation(customerId, {state, status, reason})`), with an initial transition row always written (so `stateEnteredAt` is never null). `MessagesService` becomes the only writer of `lastMessageAt`.
12. **`handoff` instead of the triple.** `Conversation.status` is the single field; `isStaffCalled` is removed and `staffCallReason` is only meaningful when `status = escalated`. Two writers (`handBackToBot`, `escalate`) replace the 13 hand-written triples and the bot's `updateConversation`/`mirror` machinery. The rule "AWAIT_PAYMENT is staff-driven" lives in one function.
13. **One bot-turn control object** (schedule, cancel, abort, lock) replaces scheduler + `TurnCancellation` + `BotTurnRunner.abort` + the lock; the abstract-class detour goes once the cycles are gone. `resumeBot` stops bypassing it. The tool context loses its mutable mirrored copy of state (`conversationState` captured at build time makes the second availability call retry a forbidden transition, hidden by `.catch(() => null)`).
14. **One "health declaration received" step** shared by the webhook and staff confirm (one free-sketch rule, one wording, `factsOf` once, the Google push through the event), with the denormalized copy on the appointment dropped (read the customer's).
15. **Tool gating has one owner** (`allowedTools(state, facts)`), replacing `STATE_TOOLS`, `getAllowedToolNames`, `GUARDS`, `TOOL_EXPLANATIONS` and the re-checks inside tool bodies.
16. **Webhook honesty.** A failed inbound process returns non-200 so Meta retries (idempotent by wamid); the inbound service splits into customer resolution, media, and scheduling.

### Wave 4: platform

17. **Notification catalogue**: one typed list of notification kinds (title, type, link) and one `notify(kind, params)`; drop the ~10 `.catch(() => null)` on a method that never throws and the three local wrappers.
18. **One access policy**: `can(actor, action, resource)` replacing `isAdminRole` (11), raw role checks, and 5 "self or admin" variants; conversations get the same artist scoping as the rest.
19. **Settings**: seed the row in the migration (remove create-on-read, the race handler, the pre-reads and the `findFirst` workaround); one `SettingsService` read/update path with the DTO derived from the schema; the 11 project-policy fields declared once; `/settings/ai` in one module.
20. **Staff delete through `DatabaseService.delete`** (one implementation, enforcing `self_delete`); avatar/logo replace shared in one function with content keys that cannot delete another member's file.
21. **Time**: use the studio timezone from settings or one constant; no hard-coded 'Asia/Jerusalem' in 5 places; `KeyedLock` timeout no longer lets two holders run at once.
22. **Schema**: Staff invite columns collapsed, dead columns gone (see 1), the `/leads` overlap with `/projects/pipeline` documented or removed.

### Wave 5: assistant, lifecycle, Google

23. **One definition per assistant tool** (schema, preview, commit), validated at propose and at commit; edited args re-validated; read-only sets lose their `commit` stubs; `closeSessionDiff` and `assertNotSessionCompletion` call the service rules instead of retyping them.
24. **One "already sent" ledger for lifecycle** (a `LifecycleSend` table: kind, target, sentAt) replacing appointment JSON, project JSON and `tattooInfo.stalledNudgeSent`; `dispatch()` once; the digest keyed by kind, not by a Hebrew title.
25. **Google removal through the outbox** (one retrying path); `upsert` no longer treats any patch error as "event deleted" and creates duplicates; failures never clear `googleEventId`.
26. **Analytics** derives the funnel from `projects.stage` and the shared lifecycle rules, not from conversation state; legacy source folding is deleted.

### Last: tests and comments

27. Tests: remove the ~24 that repeat the implementation (debounce constant, notification literals, Hebrew `toContain` on prompts and templates, keeping the prompt lint tests), fix the 9 that cannot fail, rewrite the Prisma-stubbing `push.service.spec`, drop the 9 duplicated unit-vs-e2e pairs, replace fixed `setTimeout` waits, and add the missing coverage (bot abort before a customer delete, refund/void in the finance view, two inbound messages in the window produce one turn, concurrent lifecycle ticks, every route needs a token, outbox backoff).
28. Comments: remove the ~67 "ported from" lines, ~25 "bug NN", ~19 `FLOW-/PERF-/LANG-/HITL-` codes, ~25 PocketBase/WAHA references, the stale `P4`/`P5` notes and ~70 comments that restate the next line; keep vendor quirks, product decisions, concurrency and security rationale.

## Done when

- A typical change lands in one place (an appointment change, a customer message, a notification).
- No module pair imports each other; nothing stable imports something more volatile.
- Special cases left are only those the system still needs; the audits' special-cases lists are each resolved or justified here.
- Behavior is the same as at the start of the branch (all e2e green), apart from the bugs listed above.

## Progress

Filled in as each step lands (commit, what was removed).
- Step 1 (delete what nothing uses): 96ecd42. Removed about 1340 lines: unused WhatsApp client methods, `can()`, clock-jump, closeOutLock, working-hours and calendar-grid helpers, ensureStudioTimezone, snake_case history adapter and the internal_staff_ wamid check, duplicate state union, Whisper options, validity Date overload, escalated prompt blocks, duplicate get_artist_schedule, health-alerts, dead columns (migration 20261125100000). Bugs fixed: hard-coded 'after the holidays' date; dead temperature guard (temperature still sent, unsure about API). Audit corrections: `normalizeMessageOrder` is used by buildHistory and `canTransition` by lifecycle, both kept.
- Step 2 (name the repeated sets): ACTIVE_APPOINTMENT_STATUSES (12 sites), isOpenProject/CLOSED_PROJECT_STAGES (4), hasDeposit/isDepositSettled (src/common/domain), Appointment.durationMinutes NOT NULL default 120 (migration 20261125110000, every `|| 120` and the 30-minute sketch fallback gone), minutesOfDay/timeOfDay/dateTimeLabel/weekdayName in date-utils (about 20 getHours()*60 sites, 6 weekday arrays, the duplicate minutesToTimeString/timeStringToMinutes pair), HOLD_FLOW_STATES once, one revenue definition in payments/revenue.rules.ts used by the ledger balance, analytics and the assistant summary. Bugs fixed: health-declaration confirmation said 'יום יום א׳'; analytics revenue counted the quoted priceMax estimate (now money collected from the ledger, net of refunds); assistant billed total ignored chargeWaived. Commit: 6d51358.
- Step 3 (kind is the only truth): Appointment.kind NOT NULL default session, `type` column and AppointmentType enum dropped (migrations 20261125120000, 20261125130000 which also drops the COALESCE from the completed-has-price check); kindOf and syncKindAndType removed, every `type === 'sketch'` is `kind === 'consultation'`, API (appointments, appointment summary, analytics) exposes kind only (openapi.json regenerated). Bot tool arguments (type/track 'sketch'|'tattoo') are model-facing prompt vocabulary and stay; creation.tools maps them to kind. Behavior note: a row created without a kind is now a billable session (a completed one needs a price), so two test fixtures got a finalPrice. Commit: 754fdf3.
- Step 4 (one home for studio wording): src/modules/settings/studio-copy.ts (address line, piercing referral rule, health-form-missing texts, health received headline, health notice texts, validity summary/phrase) fed by new Settings.locationText and Settings.piercingReferral (migration 20261125140000, defaults are the old literals, editable through PATCH /settings/studio). Replaced the 6 copies of the location line (health webhook, 2 lifecycle reminders, customer messages x4 constants, price quote, bot booking-confirmed template), 2 copies of the health-form-missing text and the duplicate validity ladder; cancellation summary for the bot moved next to the policy in cancellation-policy.rules.ts; the two temporal references share studioWeekReference (common/time/week-reference.ts); reminders (3d, 1d) and the stalled nudge moved into lifecycle-messages.ts. Not merged on purpose: the two health notice phrasings (chat vs quote) and the two staff-facing confirmation texts in the health webhook and customer-messages.rules (different wording; step 14 merges the flow). Removed the unused healthDeclarationFormUrl input of the static prompt. Commit: 5f939ec.
- Step 5 (shared write path to scheduling): `AppointmentWriter`, `appointment-project`, `appointment-cleanup`, `appointment.rules`, `ProjectStageService` + stage rules and `DepositLedgerService` moved into `modules/scheduling` (module renamed `SchedulingModule`, its "Nest cannot circle" comment gone); `Tx` is `infra/prisma/tx.ts` (also replaces five `Prisma.TransactionClient` spellings); the ledger read shapes (`toLedger*`, `buildProjectContext`, project position rules, `projectBalanceSchema`/`projectPositionSchema`) moved to payments. Deviation: `price-quote-message` went to payments (next to `customer-finance-wording`, which it uses) instead of conversation-actions, because the AI prompts import it and step 8 moves them under bot, which conversation-actions already imports. Two-way module pairs 12 -> 6. `scripts/dep-graph.mjs` now prints larger cycle groups and `scripts/code-map.mjs` regenerates `docs/code-map.md`.
