# Audit: tests and comments

Scope: 121 spec files (`src/**/*.spec.ts`: 72 files, 520 `it`; `test/*.e2e-spec.ts`: 45 files, 490 `it`) and the comments of 338 non-generated, non-test `.ts` files. Branch `refactor/untangle-codebase`. Nothing was changed. Generated Prisma code (`src/generated`) is excluded from every count.

Method: pattern greps (`vi.mock`, `vi.spyOn`, `toHaveBeenCalled`, `.skip`, `toBeDefined`, `toBeTruthy`, `as never`, `catch`, conditional expects, `P[0-9]`, `Bug NN`, `.test.ts`, `PocketBase`, ...), then reading the hits and a sample of each spec family. Line numbers are as of commit `de55005`.

## Summary

The suite is in better shape than the "ported from an old app" origin suggests. Most e2e tests drive the HTTP API against a real Postgres and assert behavior. The weak spots are concentrated.

| Finding | Count |
|---|---|
| `.skip` / `.only` / `.todo` / `xit` | 0 |
| Tests with no assertion | 0 found |
| `vi.mock` of own code | 0 (one `vi.mock('web-push')`, a third party: fine) |
| `vi.spyOn` on own code | 2 (e2e), both listed below |
| Prisma/own-service stubs in unit specs (`as unknown as PrismaService`) | 4 files |
| Weak assertions that can hide a regression (`toBeDefined`, bare `toBeTruthy`, conditional `expect`, swallowed catch) | 9 places, all listed |
| Unit tests that repeat a constant or a string copy of the code | about 24 tests (listed) |
| Unit/e2e duplicate pairs | 9 (listed) |
| Comments naming an old test file, an old bug number or an old finding code | 17 unit-spec + about 50 e2e lines, 11 `Bug NN` + 19 `FLOW/PERF/LANG/HITL` in source |
| Comments with a stale `P4`/`P5` phase reference | 7 (P4 and P5 are done; one is a promise the code does not keep) |
| Comments that restate the next line | about 70 (sanitization, health-alerts, date-resolution-engine, time-extraction, history, time-intervals, bot-appointments, conversation-state.rules) |
| `TODO` / `FIXME` / `INTERIM` / commented-out code | 0 |

Biggest wins, in order:
1. Delete about 24 tests that only restate code (section 1), and rewrite the Hebrew-copy tests (section 2.B) to assert data instead of wording.
2. Remove the unit tests that duplicate an e2e test (section 3).
3. Strip the "ported from X.test.ts / bug NN" provenance from about 67 lines. It helps nobody now.
4. Remove or fix the one stale comment that promises behavior the code lacks (`database.service.ts:126`).

## 1. Tests to remove

Verdict **remove** unless noted. "Repeats" = restates the code; "Can't fail" = passes whatever the code does.

### 1.1 Repeats the implementation (constant or copy)

| File:line | Test | Why |
|---|---|---|
| `src/common/concurrency/debounce-scheduler.spec.ts:17` | "verifies the configured debounce wait period is exactly 10 seconds" | `expect(INBOUND_MESSAGE_DEBOUNCE_MS).toBe(10_000)` is the constant checked against its own value. The next tests already run the scheduler with that constant, so a behavior change still fails them. |
| `src/modules/notifications/notifications.rules.spec.ts:8-15` (both tests in the first `describe`) | link `'/conversations/abc'`, title `'הודעה חדשה: נועה'` | One-line string builders asserted against the same literal. The "as before" in the title is stale. The e2e `notifications.e2e-spec.ts` already asserts the push title and link through the API. |
| `src/integrations/ai/prompts/prompts.spec.ts:301-339` (4 tests under "Understanding input & artist selection guardrails") | `toContain('דור נבחר')`, `toContain('איסור מוחלט על שפה רובוטית')`, ... | Copies of Hebrew prompt sentences. They fail when someone rewrites the prompt text, not when the bot misbehaves. See 2.B for what to keep. |
| `src/integrations/ai/prompts/prompts.spec.ts:141-172` ("pricing inquiry policy", "zero inference guardrail") | `toContain("לעולם אל תקרא ל-'call_staff'")`, `'<pricing_guidance>'` | Same reason. |
| `src/integrations/ai/prompts/prompts.spec.ts:175-253` ("5 core architectural test scenarios") | Scenarios 3 to 5 check wording; scenarios 1 and 2 are covered by `bot-scenarios.spec.ts` and `fact-guards.spec.ts` | Keep only the tool-availability assertions (scenario 1 and 5 `getAllowedToolNames`). |
| `src/integrations/ai/engine/deterministic-templates.spec.ts` (all 5 tests, 88 lines) | Each calls a template and `toContain`s the sentences the template contains | Pure snapshot of Hebrew strings. Keep only: artist list has no bios; sketch-held text has no location line; booking-confirmed has the location line (these are product rules, rewrite as 3 assertions of presence/absence of the one rule each, not of the sentences). |
| `src/modules/assistant/assistant-prompts.spec.ts:13-43` (4 of the 6 in the first describe: waitlist, projects, close-out, WhatsApp tools) | `toContain` of prompt sentences | Snapshot of prompt copy. Keep lines 9-12 (name, never-say-it-happened rule) and the temporal block tests (45-66), which check a computed value (the weekday name). |

### 1.2 Can't fail or weaker than they look

| File:line | Problem | Verdict |
|---|---|---|
| `test/conversation-state.e2e-spec.ts:138` | `rejects.toBeDefined()`: passes for any rejection, including a typo or a DB error. The previous test (66) asserts the REJECTED log row properly. | rewrite: `rejects.toMatchObject({ code: ... })` or drop (the staff-allowed/bot-refused pair is the point) |
| `test/conversation-state.e2e-spec.ts:178` | `.catch(() => null)` around the throwing transaction. Safe only because the next assertion checks the state is still `NEW`. If the transaction never threw, the test still passes. | rewrite: assert the rejection is the `'abort'` error |
| `test/assistant-writes.e2e-spec.ts:337-344` ("routes every registered write tool to a commit handler") | Calls `commit(name, {}, actor)` for every tool, swallows the error and asserts only that it is not `'No commit handler'`. A tool with a handler that throws for another reason passes; a tool list that becomes empty also passes. | rewrite: assert `registry.writeToolNames.length > 0` and that each name resolves a handler via a lookup, without invoking it |
| `src/modules/conversation-state/after-cancellation.rules.spec.ts:97` | `if (to) expect(...)`: when `stateAfterCancellation` returns undefined for every case the test passes. | rewrite: assert the cases that must propose a move, then the invariant on each |
| `src/modules/conversation-state/state-drift.rules.spec.ts:251` | `expect(to).toBeTruthy()` then `canTransition`. Fine as an invariant loop but the "to" is never compared to an expected state; the specific cases above already do. | keep (document as invariant) |
| `test/assistant-waitlist.e2e-spec.ts:269, 526`, `test/assistant-tools.e2e-spec.ts:42`, `test/assistant-calendar.e2e-spec.ts:72`, `test/analytics.e2e-spec.ts:90` | `expect(x.id/staffId/projectId).toBeTruthy()` on a value returned by a Prisma create or the API: cannot be falsy unless the call itself threw. | remove the line, keep the test (the test's real assertions follow) |
| `test/s3-storage.e2e-spec.ts:52` | `toBeTruthy()` on a presign signature param | keep, but the assertion before it matters more |
| `src/integrations/ai/tools/datetime/date-resolution-engine.spec.ts:88, 258` | `note` `toBeTruthy()` without saying what the note must convey | rewrite with the specific condition (sameday/past), or accept as a presence check |
| `test/assistant-waitlist.e2e-spec.ts:492` | `vi.spyOn(matcher,'matchFreedSlot').mockRejectedValueOnce(...)` then asserts the cancellation still returns 200 | **keep with reason**: failure injection into a listener is the only way to test "a failing listener never fails the cancellation". Tied to the method name; acceptable. |
| `test/lifecycle.e2e-spec.ts:619` | `vi.spyOn(t.whatsapp,'client').mockReturnValue({...})` to throw 131047 once | **keep with reason**: injecting a Meta error is the point. Better to give the fake WhatsApp a `failNextWith(...)` hook in `test/helpers` so the spec does not rebuild the client by spreading. |

### 1.3 Tests not worth their weight

| File | Why | Verdict |
|---|---|---|
| `src/common/crypto/token.util.spec.ts:9-14` ("hashes deterministically without leaking the token") | `hashToken('abc')` equal to itself and does not contain `'abc'` | remove the determinism line and the `not.toContain`; keep the hex-length check. A real hash change (algorithm) is not caught either way. |
| `src/modules/health/health.service.spec.ts:8-16` | The "up" case is `test/health.e2e-spec.ts:11` | remove (keep the "down, not throws" case: the e2e cannot take Postgres down) |

## 2. Tests to rewrite

### A. Tied to internals (mocks of own services or Prisma)

| File:line | Problem | Rewrite against |
|---|---|---|
| `src/modules/devices/push.service.spec.ts` (6 `toHaveBeenCalled*`, 3 `as unknown as`, 127 lines) | Stubs `PrismaService`, asserts `findMany` was called with `{ where: { staffId } }` and `deleteMany` with `{ where: { id: 'gone' } }`. These are query shapes, not behavior. | Behavior is already in `test/devices.e2e-spec.ts` (153 "sends a test push to the caller's devices only", 175 "forgets a subscription once the push service says it is gone") and `test/notifications.e2e-spec.ts:222-270`. Remove the spec, except "never throws, even when the database does" (move to an e2e with a throwing sender). |
| `src/modules/devices/web-push.sender.spec.ts:37-48, 50-66` | `setVapidDetails` called once with args. | keep the `send` tests (24h TTL, high urgency, default URL: payload on the wire is a vendor contract); drop the call-count line at 41. |
| `test/assistant-writes.e2e-spec.ts:335-380` | Calls `registry.commit/build` directly. | keep one test that goes through the approval HTTP route. |
| `test/lifecycle.e2e-spec.ts` (4 `t.app.get`, calls `lifecycle.tick(...)`, `worker.process(...)`) | Drives services directly because the tick route is admin-only and dry-run. | keep (time travel is needed); but 688 "needs an admin, and a dry run returns the plan" is the only HTTP test of the route. |
| `test/conversation-state.e2e-spec.ts:35-198` | Calls `machine.transition(...)` directly and reads `stateTransition` rows. | The row shape (`meta: { override: true }`, REJECTED log) is not exposed by the API. Rewrite 66 and 117 to go through the HTTP actions that cause them, or keep as a service-level contract test and say so in the `describe`. |
| `test/*.e2e-spec.ts`: 388 direct `t.prisma.*` calls across 37 files | Mostly arrange and read-back. Top: `whatsapp-webhook` 28, `assistant-waitlist` 28, `conversation-actions` 23, `google-calendar` 20, `lifecycle` 19, `bot-projects` 19. | Read-back of `stateTransition`, `outboxEvent`, `deletionLog` rows is legitimate (not exposed by the API). Reads of `appointment.status` etc. that have a GET route could use it. Low priority, do not mass-edit. |

### B. Hebrew copy pinned by the test (breaks when wording changes, not behavior)

54 `toContain(<Hebrew>)` in `prompts.spec.ts`, 38 in `price-quote-message.spec.ts`, 21 in `deterministic-templates.spec.ts`, 18 in `customer-messages.rules.spec.ts`, 18 in `assistant-prompts.spec.ts`, 7 in `lifecycle-messages.spec.ts`, plus `bot-scenarios.spec.ts` (9 tests) and `project-context.spec.ts` (9 tests).

What to keep from each, and how to rewrite:
- Keep, unchanged: the **lint-style** tests (`prompts.spec.ts:73-95`: no plural imperatives, no slash forms, exactly one word budget). These catch a real regression class and are written against rules, not strings.
- Keep, unchanged: the prompt-injection test (`prompts.spec.ts:122`) and the temporal-date tests.
- Rewrite as data assertions: `price-quote-message.spec.ts`, `customer-messages.rules.spec.ts`, `lifecycle-messages.spec.ts` should assert the **values and branches** (the amount, the date, the staff name, the deposit line present only when a deposit applies, the health link only when needed, `templateName` and `templateComponents`) and not the connecting sentences. Keep the `templateName` and `templateComponents` assertions: they must match Meta-approved templates (outside-the-code contract).
- Rewrite `bot-scenarios.spec.ts` and `project-context.spec.ts` to assert tool availability (`toContain('start_booking')`, `not.toContain('request_cancel')`), which is the contract, and a few numeric/date facts in the prompt (`1 מתוך כ-3`, `2026-10-22 בשעה 11:00`). Drop the sentences like `'אין לך מידע על מחיר סופי: אל תנקוב בסכום'`, which only change when the prompt does.
- If the owner wants one guard for prompt wording, use a single prompt snapshot per state in one file instead of 100 `toContain`.

### C. Other rewrites

| File:line | Problem | Fix |
|---|---|---|
| `test/*e2e*` clock | 53 uses of `new Date()` in e2e specs, no fake time. Tests that depend on "72 hours from now" or "20 to 23.5 hours ago" are stable only because they compute relative offsets. Any that hard-code a weekday or a clock hour can fail around midnight or DST. | review `lifecycle.e2e-spec.ts` and `bot-appointments.e2e-spec.ts` for hard-coded hours; pass `now` explicitly where the API allows (`tick(now)` already does) |
| `test/faq.e2e-spec.ts:34`, `test/notifications.e2e-spec.ts:236`, `test/whatsapp-webhook.e2e-spec.ts:73`, `test/helpers/fake-google.ts:46` | Fixed `setTimeout` waits (5 ms, 30 ms, 50 ms) to order events or let async work finish. Flaky under load. | wait on a condition (poll the row or the fake's call list with a timeout) instead of a delay |
| `src/integrations/ai/tools/datetime/date-resolution-engine.spec.ts` (397 lines) casts results with `(res as { note?: string })` 10 times | Test types hide an API whose result is a union. | give the engine a discriminated result type and narrow once per test (also fixes the engine's API) |
| `test/appointment-actions.e2e-spec.ts:59` | `as never` cast of the state string in a helper. | type the helper parameter as `ConversationState` |

## 3. Duplicated tests (keep the one nearer the behavior)

| Remove | Keep | Note |
|---|---|---|
| `src/modules/conversation-actions/price-quote.rules.spec.ts` (all 3, 50 lines) | `test/appointment-actions.e2e-spec.ts:87, 121, 136` | `quoteTargetState` truth table is exercised by the three quote scenarios (priced, no valid declaration, free consultation). The sketch+deposit combination is the only one not in e2e: add it there when removing. |
| `src/modules/onboarding/onboarding.rules.spec.ts:9-36` (`findOnboardingGaps`) and `38-68` (checklist) | `test/onboarding.e2e-spec.ts:29-123` | The e2e covers gaps in wizard order, dismissals, concurrency and damaged stored data. Keep the whitespace-only rule if the e2e does not send it. |
| `src/modules/closures/closures.rules.spec.ts:30-64` (`matchClosureForDate`) | `test/closures.e2e-spec.ts:140` | Keep `parseDateOnly` (leap day, invalid dates) at lines 7-29: the e2e 47 only checks a rejection. |
| `src/modules/customers/customer-overview.rules.spec.ts` (3 tests) | `test/customer-overview.e2e-spec.ts:70, 98` | Same rules through the API, including the artist-cannot-see-colleague's-money rule. |
| `src/modules/health/health.service.spec.ts:8` | `test/health.e2e-spec.ts:11` | see 1.3 |
| `src/modules/auth/auth.dto.spec.ts:44-75` (`bootstrapSchema`, reset confirm) | `test/auth.e2e-spec.ts:56` (field-level errors) | The e2e checks the error paths for all four fields. The unit spec re-checks the same minimums ("same message as before"). Keep the `inviteAcceptSchema` and `it.each` edge cases only if they are not in `test/staff.e2e-spec.ts:30`. |
| `src/modules/staff/staff.dto.spec.ts:35-66, 93-104` | `test/staff.e2e-spec.ts:164, 256, 290` | Duplicate email case, portfolio link required, working hours validation are in the e2e. Keep the email normalization (66) and the "defaults the role to staff" cases. |
| `src/modules/settings/policy/policy.dto.spec.ts:20` ("permits 0 cutoff hours (old Bug 20)") | `test/bot-calendar-policy.e2e-spec.ts:49`, `test/settings.e2e-spec.ts:250` | Three tests of the same rule. Keep the e2e pair (the bot behavior and the settings round trip). |
| `test/bot-turn.e2e-spec.ts:176, 257` (hold creation, slot taken) | `test/bot-calendar-policy.e2e-spec.ts:117` and `test/bot-appointments.e2e-spec.ts:131-150` | Hold creation and "slot taken" are asserted in three files. `bot-turn` should keep only the turn plumbing (model text becomes reply, tool call runs, escalation). |
| `test/whatsapp-webhook.e2e-spec.ts:308-405` (state routing by webhook) | `src/modules/conversation-state/inbound-routing.rules.spec.ts` (10 tests) | Rules matrix is in the unit spec; keep one webhook test per branch that has side effects (start over detaches the project; nothing moves while an appointment is upcoming). Remove the rest. |

Possible overlap not verified (check before the pass): `test/assistant-calendar.e2e-spec.ts` vs `test/conversation-calendar-sync.e2e-spec.ts` on cancellations; `test/appointments.e2e-spec.ts:387` (deposit follows the paid flag) vs `test/payments.e2e-spec.ts`.

## 4. Missing coverage

Brief; each is behavior with no test that would fail if it broke.

1. **Customer delete while a bot turn runs.** `database.service.ts:126` says the turn is aborted before the delete; no code does it and no test exists. Decide: implement (call the turn cancellation) with an e2e, or delete the comment.
2. **Outbox backoff curve.** `nextAttemptDelayMs` (1, 2, 4 ... capped 60 min) is only covered indirectly by `google-calendar.e2e-spec.ts:467`. A one-line unit test of the doubling and the cap would catch a regression in the schedule. Low value; the e2e covers the max-attempts give-up.
3. **Payments: only `close-session` and `finance` have routes**, and refund/void paths are covered only in `balance.rules.spec.ts` (netting) and `appointments.e2e-spec.ts:387` (void by the paid flag). There is no e2e of a refund recorded against a project and the resulting finance view. Money: add one.
4. **Conversation-turn queue and worker** (`conversation-turns`, 0 specs): the debounce, the "newer inbound cancels the running turn" (`turn-cancellation.spec.ts` covers the controller map), and a failed job retry are exercised only through `bot-turn.e2e-spec.ts:325`. Add one: two inbound messages in the window produce one turn.
5. **`leads` (3 e2e), `faq` (3), `events` (3)**: thin but the code is 46 to 123 lines. Acceptable. `faq` has no test that a non-admin cannot write.
6. **Time zone.** `src/common/time/timezone.spec.ts` guards the process zone (FLOW-1). The e2e `global-setup` should set `TZ=Asia/Jerusalem` explicitly; confirm it does, because the whole suite assumes it.
7. **Idempotency of lifecycle sends under two concurrent ticks.** `lifecycle.e2e-spec.ts:82` checks "once" in sequence. A parallel `tick` x2 test would prove the per-trigger dedupe, which is what prevents a customer getting two reminders in production.
8. **Staff permissions matrix.** Admin-vs-member is tested per module (closures, staff, settings, database, lifecycle tick, assistant). No single test iterates the OpenAPI routes and asserts that every route needs a token (`auth.e2e-spec.ts:104` tests only a few). A loop over `openapi.json` would turn "default-deny" from a convention into a test.

## 5. Comments to remove

Counts are comment lines, not blocks.

### 5.1 Provenance from the old app ("Ported from X.test.ts", "was saveStudioPolicySchema", "as before", "same message as before", "(old Bug NN)"): 67 lines, remove

Unit specs (17):
`src/modules/devices/web-push.sender.spec.ts:15`; `src/modules/settings/policy/policy.dto.spec.ts:3,4,5,20`; `src/modules/settings/ai/ai-settings.dto.spec.ts:3`; `src/modules/conversations/conversation-preview.rules.spec.ts:3`; `src/modules/auth/auth.dto.spec.ts:7,9,44,69`; `src/modules/customers/customers.rules.spec.ts:3`; `src/modules/staff/staff.dto.spec.ts:3,4,35,46,93`; `src/modules/google-calendar/google-busy.rules.spec.ts:4,5`; `src/integrations/whatsapp/whatsapp.spec.ts:257`; `src/modules/health-declaration/health-submission.spec.ts:11`; `src/modules/health-declaration/validity.spec.ts:12`; `src/modules/conversations/staff-attention.rules.spec.ts:9`; `src/common/phone/phone.spec.ts:10`; `src/modules/analytics/analytics.rules.spec.ts:6`; `src/modules/assistant/assistant-prompts.spec.ts:4`; `src/integrations/ai/bot-scenarios.spec.ts:21-25` (also names `tests/integration/*.test.ts` and "a real PocketBase"); `src/modules/notifications/notifications.rules.spec.ts:9`; `src/modules/appointments/price-quote-message.spec.ts:30`.

E2E specs (header and `describe` titles naming a file that no longer exists, ~50):
`test/google-calendar.e2e-spec.ts:25,95,194`; `test/sketch-consultation.e2e-spec.ts:17`; `test/conversations.e2e-spec.ts:308`; `test/bot-security.e2e-spec.ts:21`; `test/conversation-calendar-sync.e2e-spec.ts:24,169,376`; `test/assistant-waitlist.e2e-spec.ts:91,224`; `test/lifecycle.e2e-spec.ts:28,285`; `test/assistant-calendar.e2e-spec.ts:51`; `test/assistant-tools.e2e-spec.ts:31,72,157,240,347`; `test/bot-projects.e2e-spec.ts:29,93,221,265`; `test/health-declaration-webhook.e2e-spec.ts:18`; `test/bot-state-tools.e2e-spec.ts:17`; `test/bot-calendar-policy.e2e-spec.ts:24`; `test/bot-appointments.e2e-spec.ts:22`; `test/assistant-writes.e2e-spec.ts:31,209,335`; `test/devices.e2e-spec.ts:11`.
Where the file reference is the only content of a header, delete the header; where it sits in a `describe` title, keep the behavior half and drop the parenthesis.

### 5.2 Old bug numbers in titles and comments: 25 lines, remove the number, keep the behavior

Titles: `test/bot-calendar-policy.e2e-spec.ts:49,93,116,212,267,322`; `test/bot-security.e2e-spec.ts:110`; `test/google-calendar.e2e-spec.ts:359,388`; `test/time-blocks.e2e-spec.ts:220`; `test/assistant-writes.e2e-spec.ts:209`; `src/integrations/whatsapp/whatsapp.spec.ts:262,303,326,402,417`; `src/integrations/ai/prompts/prompts.spec.ts:122`.
Source: `src/integrations/audio/groq-whisper.ts:61,66`; `src/modules/bot/bot-appointments.service.ts:488,625`; `src/modules/bot/tools/cancellation.tools.ts:120,140`; `src/modules/conversation-state/conversation-state.rules.ts:31,45`; `src/modules/google-calendar/google-busy.service.ts:8`; `google-sync.service.ts:117`; `google-credentials.service.ts:23`.
(Two of these, `groq-whisper.ts:61` and `google-credentials.service.ts:23`, also carry a why worth keeping: omit language so Whisper detects it; one refresh per artist at a time. Rewrite without the number.)

### 5.3 Old finding codes (`FLOW-n`, `PERF-n`, `LANG-n`, `HITL-n`): 19 lines, remove the code

`src/integrations/ai/prompts/index.ts:14,20`; `src/integrations/ai/prompts/prompts.spec.ts:2,73,86,116`; `src/integrations/ai/tools/datetime/date-resolution-engine.ts:2,27`; `src/common/time/timezone.spec.ts:2`; `src/modules/conversation-state/conversation-state.service.ts:24`; `src/modules/conversation-actions/conversation-actions.service.ts:125`; `src/modules/conversation-actions/customer-messenger.ts:51`; `src/modules/bot/escalation.ts:6`; `src/modules/bot/bot-turn.service.ts:130,156,264,303,309,312`; `src/modules/bot/tools/bot-tools.factory.ts:59`; `src/modules/bot/tools/tool-context.ts:41`; `src/modules/bot/tools/creation.tools.ts:223`.
These point to a document nobody opens. The sentence after the code is what matters.

### 5.4 Stale phase references (`P4`, `P5`), 7 lines. P4 and P5 are done (`docs/migration-plan.md` §12.7 to §12.8 and commits `d6d2ac2`, `7484573`)

| File:line | Text | Action |
|---|---|---|
| `src/modules/conversation-turns/conversation-turn.queue.ts:16` | "Lifecycle messages ... join the same queue in P5." | check: lifecycle uses its own dispatcher (`lifecycle-message.dispatcher.ts`); if so, delete the sentence |
| `src/modules/conversation-state/conversation-reconciler.service.ts:30` | "the lifecycle tick (P5) plans and applies the rest" | drop "(P5)" |
| `src/modules/database/database.service.ts:126` | "P4 (bot): a bot turn still generating ... is aborted before the delete." | the code does not abort; delete the line and decide on missing coverage item 1 |
| `src/modules/assistant/assistant.module.ts:64` | "The matcher is called from the appointment flows ... (P5)" | drop "(P5)" |
| `src/modules/faq/faq.service.ts:13` | "The bot answers from these (P4)." | drop "(P4)" |
| `src/modules/conversations/conversations.service.ts:19` | "Staff actions ... arrive with the bot (P4)." | delete the sentence (they exist in `conversation-actions`) |
| `test/bot-calendar-policy.e2e-spec.ts:155` | "P5: the replaced slot is offered to the waitlist here" | drop "P5:" |

### 5.5 References to PocketBase/WAHA/old server that no longer help the reader: 12 lines

`src/integrations/whatsapp/whatsapp.types.ts:12` ("must match the Pocketbase `messages` collection": Prisma enum is the source now); `prisma/schema/conversations.prisma:69` ("as in PocketBase"); `prisma/schema/base.prisma:3,7` (keep: they explain the 15-char legacy ids and the mapping doc, a fact about stored data); `src/integrations/ai/tools/datetime/date-resolution-engine.ts:7` ("Zero dependency on AI/PocketBase/WhatsApp"); `src/common/time/date-utils.ts:2` ("Ported from WAHA/..."); `src/integrations/whatsapp/webhook-parser.ts:4` ("far simpler than WAHA's `chat-id.ts`"); `src/modules/appointments/appointment.rules.ts:10-11`, `appointment-cleanup.ts:6`, `appointment.writer.ts:49-50`, `appointment-project.ts:34`, `projects/project-stage.service.ts:16`, `project-stage.rules.ts:10`, `conversations/conversation-preview.rules.ts:2`, `conversations/messages.service.ts:34`, `payments/deposit-ledger.service.ts:7`, `conversation-state/conversation-state.service.ts:27` (all "Ported from `pb_hooks/lib/...js`": the files are gone; keep the half that says what rule the code carries, drop the path); `customers/customer-lifecycle.rules.ts:3-4`, `customers.rules.ts:11`, `customers.service.ts:46` ("the old app accepted"), `assistant/waitlist-matcher.service.ts:73` ("kept from the old server": keep the rule, drop the history), `analytics/analytics-range.ts:3`, `analytics.rules.ts:86`, `appointments/appointment.mapper.ts:37` and `appointment.rules.ts:97` ("legacy `type`": keep if `type` is still a column, otherwise it goes with the redesign).

### 5.6 Comments that restate the next line: about 70, remove

Numbered-step comments that label the code below them (`// 1. Strip script tags`, `// 2. Strip any remaining HTML tags`):
- `src/common/text/sanitization.ts:22,32,35,39,42,47,75,85,88,91,94,97,100` (13) and the two "Regex to strip ..." comments at 55 and 59.
- `src/integrations/ai/tools/datetime/time-extraction.ts:20,37,69,110,171,175,178` (7).
- `src/integrations/ai/tools/datetime/date-resolution-engine.ts:126,132,152,183,194,204,255,281,309,350,360,385,407,415,445` (15) section banners; keep the ones with a rule (`:257` "after the holidays" meaning, `:426` Sunday-start week convention, `:112`).
- `src/modules/health-declaration/health-alerts.ts:67,77,84,100,117,133,149,167,226,239,265,299` (12) and `health-submission.ts:111,121`.
- `src/modules/bot/bot-appointments.service.ts:499,515,520-522,650,657,664,676,705` (the bullets `1.`, `2.`, `3.`, `3.5`, `4.` in the hold flow restate each `if`); keep `:286`, `:251` (policy facts).
- `src/common/time/time-intervals.ts:24,30,35`, `src/common/time/working-hours.ts:48`, `src/integrations/ai/engine/history.ts:77-78,84,100,113`.
- `src/modules/conversation-state/conversation-state.rules.ts:10-82`: per-state comments listing the targets that the transition table on the next lines already lists. Replace with one sentence per state only where the intent is not obvious (the hand-off states).
- `src/modules/appointments/appointment.rules.spec.ts` and the e2e specs: inline comments such as `// the same move by the bot is refused` that repeat the next `expect`: about 10 across `conversation-state.e2e-spec.ts`, `appointments.e2e-spec.ts`, `bot-security.e2e-spec.ts`.
- `src/integrations/whatsapp/whatsapp.types.ts:29,123,174` section banners (`// --- raw webhook wire format ---`): keep; they navigate a 200-line file and do not restate code.

### 5.7 JSDoc that duplicates the signature

Only 5 `@param/@returns` lines in the whole source, all in `src/modules/health-declaration/validity.ts:6-8` and `deposit-ledger.service.ts:14`. The `validity.ts` block describes an overload ("Date for legacy calls", "the legacy call passes only `now`" in `validity.spec.ts:18`) that is a design problem: the function takes `validityMonthsOrNow` and `maybeNow`. That belongs with the redesign (see 5.8).

### 5.8 Comments that explain a workaround the design should remove (go with the redesign)

| File:line | Workaround |
|---|---|
| `src/modules/health-declaration/validity.ts:6-12` | an argument that is a number or a Date depending on the caller; split into two functions, delete the JSDoc |
| `src/modules/appointments/appointment.rules.ts:97`, `appointment.mapper.ts:37`, `appointment.writer.ts:50` | `kind` and the legacy `type` kept in sync by the writer: remove `type` once the app stops reading it |
| `src/modules/bot/tools/bot-tools.factory.ts:58-59,131`, `tool-context.ts:28-41` | mutable context fields mirrored by getters and setters so `prepareStep` sees them mid-turn; state is only moved by `transitionState`. A turn state object with explicit reads would remove the comment |
| `src/modules/settings/settings.service.ts:17-18` | `findFirst` instead of `findUnique` because Prisma batches `findUnique` into an `in` query that a boolean unique column cannot take. Vendor quirk (keep) but it exists because `Settings` is a singleton with a boolean key: a fixed id would remove it |
| `src/modules/devices/web-push.sender.ts:3` | "web-push 4 is an ES module with named exports only: a default import fails under Node (not under Vitest)". Vendor quirk, keep |
| `src/modules/database/database.service.ts:143-144` | the database cascades the customer's appointments without service code, so each deletion's rules run first. A consequence of cascades bypassing `AppointmentWriter`; keep until the cascade is replaced by an explicit delete |
| `src/common/concurrency/keyed-lock.ts:71` | "In-process, like the old server" lock for bookings. Wrong with two server instances; move to a database advisory lock (see also `appointment.writer.ts:123`, `conversation-state.service.ts:91`) and delete the comments |

## 6. Comments to keep (patterns)

- **Outside-world facts**: Meta (24-hour window, `131047`, template quick-reply taps arrive as `button`, media link is short-lived, reactions, `en_US` sample templates), Google (all-day end date is exclusive), Prisma (`findUnique` batching), `web-push` ESM import, Anthropic ranges (`generation-params.ts:26-29`), Hebcal. Examples: `webhook-parser.ts:120-136`, `google-busy.rules.ts:25`, `lifecycle-message.dispatcher.ts:57,66`, `templates.rules.ts:92`, `inbound-message.service.ts:110`.
- **Product decisions that cannot be read from the code**: "a notification is read for everyone", "one lucky lead does not win" (`analytics-summary.rules.ts:36`), "touch-up policy not promised while undecided", "a development number not on Meta's list counts as handled", "Deliberately a read tool" (`waitlist.tools.ts:140-143`), "only a confirmed appointment can be brought forward".
- **Why, for concurrency and idempotency**: "the status flip is the lock" (`assistant-actions.service.ts:31`), "matching on the hash again makes a concurrent second accept fail" (`auth.service.ts:225`), "the update only matches while the token is unspent" (`token.service.ts:71`), "the unique WhatsApp id is the dedup guard" (`inbound-message.service.ts:128`), "only the owner removes it" (`turn-cancellation.ts:22`), "Swallow the previous run's rejection ... only for sequencing" (`keyed-lock.ts:47`).
- **Security**: "Always verify something, so an unknown email costs the same time" (`auth.service.ts:82`), "end every session on reset", prompt-injection sanitizer purpose.
- **Domain-rule explanations in `*.rules.ts`** (module-level JSDoc one-liners that say what the rule is for): most of the 760 JSDoc blocks are these. They are short and do not restate types.
- **Section banners in long type files** (`whatsapp.types.ts`) and the module headers in `docs/code-map.md`.

## 7. Considered and left

- `src/generated/prisma/**`: tens of thousands of generated comment lines. Not source; excluded.
- Test files with many `it.each` tables (`project-stage.rules.spec.ts`, `staff.rules.spec.ts`, `closures.rules.spec.ts`, `time-intervals.spec.ts`): expected values are literals, not computed. Fine.
- `google-busy.rules.spec.ts:18`: `14 * 60` as the expected minute-of-day. Readable arithmetic on literals, not the formula under test.
- Date-dependent unit specs (`date-resolution-engine.spec.ts`, `assistant-prompts.spec.ts:47-50`): use a fixed `now` or fake timers. Fine.
- `bot-scenarios.spec.ts` is a unit test of tool availability and prompt contents rather than the model behavior; in section 2.B it is a rewrite, not a removal, because it is the only guard on what the bot is offered in each project situation.
- `test/helpers/*` fakes (WhatsApp, Google, Redis queues, model): out of scope; they are test infrastructure, not tests.
- `web-push.sender.spec.ts`'s `vi.mock('web-push')`: third-party boundary, fine.
- No `.skip`, no `.only`, no commented-out code, no `TODO`/`FIXME`/`INTERIM`, no empty tests. The "can't fail" category is small (section 1.2).
- 760 JSDoc blocks in source: sampled 60 across modules. None duplicated a type signature; most state a rule or an invariant. Not flagged individually.
