# Audit: core domain (appointments, scheduling, projects, payments, customers, time-blocks)

Branch refactor/untangle-codebase. Read-only audit; no code changed. Paths are relative to `server/`.

## Summary

1. The write rules are well centralised (`AppointmentWriter`, `ProjectStageService`, `DepositLedgerService`) but what must happen AFTER a write is not. Every caller of `writer.update` hand-copies a different subset of {Google push, conversation reconcile, SSE event, freed-slot relay, waitlist release, notification}. Callers disagree, so the same status change behaves differently by entry point.
2. The 4 two-way pairs in this area (appointments<->projects, appointments<->payments, projects<->payments, scheduling<->each) are not real dependencies. They come from (a) `SchedulingCoreModule` being a Nest-level workaround that keeps three services in other folders, and (b) shared types/mappers/schemas that live in the wrong module (`Tx`, `toLedger*`, `projectBalanceSchema`, `kindOf`).
3. `appointments->conversation-state/google-calendar/notifications` exist only to run post-write effects (Fix 1). `conversation-state->appointments` exists only for `kindOf`.
4. Status/stage derivations are mostly fine (stage is derived in one pure function), but the same small sets are re-typed everywhere: active statuses (12 sites), "open project" (5 sites), default duration 120 (15 sites), `kind` vs legacy `type` (a nullable `kind` forces `kindOf` fallbacks in 12 files and a re-implementation of it in a 13th).
5. `customers` and `time-blocks` are small and mostly clean; the findings there are minor (N+1, misplaced attribution code).

## Fixes (ranked by leverage)

### Fix 1. One "appointment changed" fact, emitted by the writer after commit; everyone else reacts

Why: the rule "after an appointment's status/time/customer changes, Google is pushed, the customer's conversation follows the calendar, the Companion is notified over SSE, a freed slot goes to the waitlist, dependent waitlist rows are released" is one rule with ~8 copies. It changes every time a new reaction is added (it changed in P4 and P5 already, see `git log` of appointments.service.ts: 5 touches in 3 weeks, the most-changed file in the area).

What exists today (the hidden link and its drift):
- `AppointmentsService.update` (src/modules/appointments/appointments.service.ts:163-211) does all of them: waitlist `updateMany` (:171-177), `freedSlots.freed` (:178), `advance.afterManualStatus` (:189), `reconcileCustomer` x2 (:190-192), `googleSync.push` (:193), notification (:194), SSE (:200, via `changed`).
- `PaymentsService.closeSession` (payments.service.ts:175-181) repeats advance + reconcile + SSE, but no Google push (a completed session is not re-pushed) and no freed slot.
- `BotAppointmentsService.cancel` (bot/bot-appointments.service.ts:810-841) repeats push + freedSlots + `releaseWaitlistEntries` (the cleanup version, inside the tx), but no reconcile and no SSE.
- `BookingActionsService` (conversation-actions/booking-actions.service.ts:63-71, 127-134), `QuoteActionsService` (quote-actions.service.ts:260-267, 300-307), `creation.tools.ts:299-311`, `HealthDeclarationWebhook` (:247, :333): `writer.update` then `googleSync.push`; no reconcile, no SSE.
- `HealthDeclarationActionsService` (:78-92), `LifecycleAppointmentsService` (:295-309 auto-complete): `writer.update` with nothing after it, errors swallowed (`.catch(() => null)`, logged).
- `ProjectsService.moveAppointment` (projects.service.ts:229-237): writer + SSE only.
- `appointment.updated` is emitted from only 3 places (appointments.service, payments.service, projects.service). A bot booking, a bot cancel, a lifecycle auto-complete and a Google sync status change never reach the Companion until it refetches.
- `reconcileCustomer` is called from only 2 files (appointments.service, payments.service). Elsewhere the conversation follows the calendar only when the lifecycle tick runs (the "safety net" is the real path for bot and lifecycle changes).
- Two waitlist-release implementations: `releaseWaitlistEntries` (appointments/appointment-cleanup.ts:20-45, handles watching and offered, clears offers) vs the inline `updateMany` at appointments.service.ts:171-177 (watching only, outside the transaction, no offer cleanup). The same cancel has different consequences via staff UI and via bot.
- `FreedSlotRelay` (scheduling/freed-slot.relay.ts) is a second hand-rolled listener bus next to `EventsService` (infra/events/events.service.ts, an in-process rxjs Subject), only because assistant->appointments->assistant would be circular.

The one fix: the writer returns (or records on the tx) an `AppointmentChange { before, after, attribution }`; a thin `AppointmentCommands`/unit-of-work wrapper owns `$transaction`, runs the writer, and after commit publishes one `appointment.changed` domain event on the existing `EventsService`. Reactions subscribe where they live:
- google-calendar subscribes (push),
- conversation-state subscribes (reconcile; afterManualStatus/afterClosedSession become reactions keyed on actor + reason),
- the SSE stream already is the bus,
- waitlist-matcher subscribes for `status -> cancelled` (replaces `FreedSlotRelay` entirely),
- waitlist release for cancelled/deleted becomes part of the writer's in-transaction cancel branch (reuse `releaseWaitlistEntries`), so there is one implementation.
- notifications for staff-initiated create/update stay in the staff controller path (it is request-specific), not in the writer.

Removes (problems solved): the 8 hand-copied sequences above; the inconsistent SSE/reconcile/Google behaviour by entry point; the duplicate waitlist logic; `FreedSlotRelay` + `FreedSlotModule` (scheduling/freed-slot.relay.ts, 43 lines); the module edges appointments->google-calendar, ->conversation-state, ->notifications, ->scheduling; payments->conversation-state; the swallowed-error `.catch` wrappers around calendar-writing callers (a reaction failing no longer fails or silently skips the caller). Open question for the owner: reactions run after commit and are best-effort in-process (as today); if "Google push must not be lost" matters, publish through the existing outbox (modules/outbox) instead of an in-memory Subject.

### Fix 2. Make `scheduling` the real home of the write path, and put shared read shapes where they are owned

Why: the files form a cycle (appointments<->projects<->payments) that the module system hides by parking three services in `SchedulingCoreModule`. A reader sees "scheduling" but the code lives in three other folders (scheduling/scheduling-core.module.ts:1-15 imports `../appointments/appointment.writer`, `../payments/deposit-ledger.service`, `../projects/project-stage.service`). Change reasons differ from the folder names: "how an appointment write affects stage and ledger" is one thing.

Concrete cross-imports that make the file cycles (each is a mis-placed piece, not a real dependency):
- `Tx` type is exported from `projects/project-stage.service.ts:6` and imported by appointments/appointment-project.ts:3, appointment-cleanup.ts:2, appointment.writer.ts:9, payments/deposit-ledger.service.ts:3. It is a Prisma alias: it belongs in infra/prisma.
- `LedgerAppointment`/`LedgerPayment`/`ProjectBalance` types and `computeProjectBalance` are in payments/balance.rules.ts, but the row->ledger mappers `toLedgerAppointment`, `toLedgerPayment`, `kindOf`, `buildProjectContext` are in appointments/appointment.mapper.ts:34-139, and are imported back by payments.service.ts:8-12, projects/pipeline.service.ts:5-9, project-read.service.ts:5-8, customers/customer-overview.service.ts:4. The mapper of payment rows to a payments type lives in appointments.
- `projectBalanceSchema` and `projectPositionSchema` are defined in appointments/appointments.dto.ts:14-22 and imported by payments/payments.dto.ts:11 and projects/projects.dto.ts:9. payments imports its own balance schema from appointments.
- `computeProjectPositions` (appointments/project-position.rules.ts) is used by projects/project-read.service.ts:9 and by the appointments mapper: it is a project concept stored in appointments.
- `attribution()` and `StatusActor` (appointments/appointment.rules.ts:18-30) are imported by projects, payments, lifecycle, bot, conversation-actions, health-declaration: it is the write-path vocabulary, not "appointment rules".
- `perSessionDepositNote` (payments/customer-finance-wording.ts) is imported only by appointments/price-quote-message.ts:2; that file (200 lines of quote wording with a spec) belongs with the quote/bot wording, not the calendar CRUD module (its README says the price quote is P4 and not here).

The one fix: (a) move `Tx` to infra/prisma; (b) move `AppointmentWriter`, `appointment-project.ts`, `appointment-cleanup.ts`, `appointment.rules.ts` (status/stamps/kind rules, `attribution`), `ProjectStageService` + `project-stage.rules.ts`, `DepositLedgerService` into `modules/scheduling/` (the module already exists, is a documented invariants boundary in CLAUDE.md, and has a README saying exactly this) so `scheduling` has no imports back; (c) move the ledger shapes (`Ledger*` types, `toLedger*`, `computeProjectBalance`, `projectBalanceSchema`, `computeProjectPositions`, `projectPositionSchema`) into one `project-ledger`/`payments` read-model file owned by payments; (d) move `price-quote-message.ts` out of appointments. Then appointments, projects, payments each depend on scheduling (one direction), and `appointments<->projects`, `appointments<->payments`, `projects<->payments`, and `scheduling<->all three` disappear from `dep-graph.mjs`. `SchedulingCoreModule`'s explanatory comment ("Nest modules cannot import each other in a circle") stops being needed.

### Fix 3. Make `kind` NOT NULL and drop the legacy `type` column from logic

Why: two fields say the same thing; every consumer must know the fallback.
- prisma/schema/appointments.prisma:47-48: `type` (default tattoo) and nullable `kind`.
- `kindOf` fallback is imported in 12 files (bot-turn, calendar.tools, calendar-commits, lifecycle-appointments, lifecycle-projects, conversation-advance, conversation-facts.loader, pipeline.service, project-read, payments.service, mapper, inbound-routing). It exists for "rows saved before kind existed" (appointment.mapper.ts:39-41): a migration-era fact that should be gone after the data migration (P6), not carried in every read.
- whatsapp/webhook/inbound-routing.service.ts:117 re-implements it (`row.type === 'sketch' ? 'consultation' : 'session'`), which also loses `touch_up`: a real divergence.
- `syncKindAndType` (appointment.rules.ts:98-122, ~25 lines, with the "touch-up must not silently become a session" special case) exists only to keep the two columns equal on write.
- 12 places branch on `type === 'sketch'` (health-declaration-webhook:242,376; health-declaration-actions:61; appointment-summary:38,76; customer-messages.rules:28; quote-actions:111,175 (writes `type: 'sketch'` to set kind via the sync); lifecycle-appointments:98,144; cancellation.tools:51; analytics.rules:79; google-sync:41), each a place where "is it a consultation" is spelled differently.

Fix: migration backfills `kind` (the P6 migration script already knows every row), make it NOT NULL, and derive `type` in the DTO only if the Kotlin client needs it (otherwise remove it from the API, owner decision). Then delete `kindOf`, `syncKindAndType`, the `type` reads and the inbound-routing copy. Needs an owner decision on the Companion API contract, so it is ranked below Fixes 1-2 despite touching more files.

### Fix 4. Name the repeated sets once (next to the rule that defines them)

- Active appointment statuses `['pending','confirmed']`: 12 copies (calendar.tools:143, conversation-reconciler:50, payments.tools:41, lifecycle-projects:92, project-stage.rules:40, lifecycle-appointments:215, delete-blockers:26, appointment.rules:51, active-appointment.service:33, time-blocks.service:25, project-stage.service:27, bot-appointments:35). One `ACTIVE_STATUSES` beside `MANUAL_APPOINTMENT_TRANSITIONS`.
- "Not happening" statuses: `NOT_HAPPENING` (project-position.rules.ts:21) vs the stage rule's own list of counted statuses (project-stage.rules.ts:33-40): same concept as the previous item, inverted.
- "Open project": `stage not in (completed, lost)` in active-project.rules.ts:10, project-read.service.ts:34, customer-lifecycle.rules.ts:32 (`CLOSED`), assistant/tools/customers.tools.ts:97; and `!lostAt && !completedAt` in bot/inquiry-project.service.ts:36, projects.service.ts:74. Two representations of one fact (stage is derived from lostAt/completedAt, so both are the same). One `isOpenStage` exported from project-stage.rules.ts.
- Default duration `durationMinutes || 120`: 15 copies across src (appointments.service:182, mapper:153 (`?? 120`), time-blocks:34, bot-appointments x4, calendar.tools:77, calendar-commits:57, quote-actions:94, waitlist x2, google-sync:31, health-declaration:378, customer-messages:108). The column is nullable (appointments.prisma:34). Make it `Int @default(120)` NOT NULL (backfill) and delete all fallbacks; the `||` also treats a 0 as "120", which is a latent bug.
- `ACTIVE_APPOINTMENT_GRACE_MS` (3h) in active-appointment.service.ts:5 vs the reconciler's separate 24h window (conversation-reconciler.service.ts:21-50) and lifecycle's own thresholds: not duplicates, but the three "is this appointment still current" definitions should sit together with a comment on why they differ.

### Fix 5. One owner for project milestone writes (lost, completed, quote)

Project columns are written from 6 places with the same follow-up (`stage.refresh`) copied each time:
- `ProjectsService.markLost/reopen/complete/recordQuote` (projects.service.ts:53-137).
- `LifecycleProjectsService` mark-lost on no response (lifecycle-projects.service.ts:308-318) is a second `markLost` without `assertCanBeLost` and without the already-lost check.
- `PaymentsService.closeSession` writes `completedAt` and backfills `quoteMin/quoteMax` from the final price (payments.service.ts:146-165): the payments module writing project columns inside its own transaction.
- `appointment-project.ts:55-61` backfills the project quote from the first appointment's prices; `newProjectFor` (:15-28) and `ProjectsService.moveAppointment` (:215-228) and `bot/inquiry-project.service.ts:46` each create a project with a different default title and different `stageChangedAt` handling (`'פגישת ייעוץ'`/`'קעקוע'` vs `'פרויקט חדש'` vs `INQUIRY_TITLE`).
- `bot/tools/support.tools.ts:96` writes `npsScore` directly.
Fix: `ProjectStageService` (or a `ProjectMilestones` sibling in scheduling) gets tx-level methods `markLost(tx, id, reason, actor)`, `markCompleted`, `setQuote`, `create(tx, seed)`; `ProjectsService`, lifecycle, `closeSession`, the writer and the bot call them. Removes the lifecycle duplicate, the payments->project column write, the three project-creation variants and the quote backfill rule living in two modules. The write-path invariant in CLAUDE.md ("never write `projects.stage` from elsewhere") is already followed for stage; the same should hold for the milestone columns that drive it.

### Fix 6. Customer module: move acquisition code out, stop deriving through projects

- `customers/attribution.rules.ts` (140 lines + 159-line spec) and `customer-source.ts` detect the source from a raw WhatsApp message; consumers are whatsapp/webhook, health-declaration and analytics, not customers. It belongs in integrations/whatsapp or whatsapp/webhook. `SOURCE_LABELS` is only used by analytics-summary.rules.ts; `CustomerSource` is a type for a column that is free text (`customers.source` is a `String?`), so the union is advisory.
- `CustomerLifecycleService` (customers/customer-lifecycle.service.ts) reaches into `ProjectReadService.forLifecycle`, whose only caller it is; `forLifecycle` (projects/project-read.service.ts:155-173) is a query written for another module's rule. Either the lifecycle rule moves to projects (it is "derived from projects, never stored") and customers asks for `lifecycleOf(ids)`, or customers reads the two tables itself. Today the dependency direction customers->projects->appointments exists to compute one enum.
- `customer-lifecycle.rules.ts:32` `IN_MOTION`/`CLOSED` re-state the stage grouping that project-stage.rules.ts defines (see Fix 4).

## Special cases

Each is a requirement the design never accounted for; what the system underneath must be is in the last column.

| Where | What | What the system underneath must be |
|---|---|---|
| appointments.service.ts:171-177 | cancel only releases `currentAppointmentId` + `watching`, outside the tx | Fix 1: the writer's cancel branch uses `releaseWaitlistEntries` |
| appointments.service.ts:182, 836, ... | `durationMinutes \|\| 120` x15 | Fix 4: NOT NULL default 120 |
| appointment.mapper.ts:39-41 + 11 more `kindOf` | legacy rows without `kind` | Fix 3: backfill, NOT NULL |
| appointment.rules.ts:116-118 | "sketch->tattoo on a touch-up must not become a session" | disappears with `type` (Fix 3) |
| appointments.service.ts:47-48 `update(..., reason = 'staff_edit')` | parameter added for one caller (the assistant) | attribution passed in by every caller, no default; the controller passes `attribution('staff','staff_edit')` |
| appointments.service.ts:187-189 | only `no_show`/`completed` status moves call `advance.afterManualStatus`, the rest rely on `reconcileCustomer` | reaction keyed on the change event (Fix 1) |
| appointment.writer.ts:226-231 `prepareDelete` | exists because the DB cascade on customer delete runs no service code | a delete path that goes through one function for appointments and customers (database module); a documented exception today, keep but note the cascade (appointments.prisma `onDelete: Cascade`) is the root cause |
| appointment.writer.ts:63-64 `ensureProject(..., null, null)` | positional nulls to mean "new" | split `ensureProject` into `projectForNew` / `projectForUpdate` |
| appointment-project.ts:44-49 | "customer changed and project unchanged" branch: project follows if sole appointment else splits | a real rule (ported from hooks); keep, but it is the only reason the writer needs `original` |
| health-declaration-webhook.service.ts:169 `.catch(() => null)` on `active.forBot` | swallowed lookup failure turned into "no appointment" | let it throw; a DB error is not "no active appointment" |
| health-declaration-actions.service.ts:91 `.catch(() => null)` | swallows a failed confirmation write, then continues to message the customer as if confirmed | fail the action (409) so staff retries; sending "confirmed" after a failed write is wrong |
| lifecycle-appointments.service.ts:301-307, lifecycle-projects.service.ts:312-317 | writer/project errors logged and dropped inside `effect()` | per-item failure isolation is right for a tick, but the log-and-drop is repeated; one `tick.item(label, fn)` helper |
| inbound-message.service.ts:297-325 | three direct `appointment.update` for media (receipt URL, health URL, reference images) bypass the writer, with try/catch warn | these columns are not part of any invariant, fine, but a `AppointmentMedia.attach` function would make the bypass explicit; borderline |
| google-sync.service.ts:108,156,194 | direct `appointment.update` of `googleEventId`/`googleSyncStatus` | same: non-invariant sync bookkeeping; should NOT emit the change event (Fix 1 must exclude it) |
| time-blocks.service.ts:20-39,66 | conflict count is one query per block (N+1 in `list`), `|| 120` | single query for all blocks of the window; share the interval-overlap rule with bot availability (bot-appointments.service.ts:245,334,477 reimplement it) |
| payments.service.ts:94 `kindOf(appointment) === 'consultation'` -> 400 | closeSession refuses consultations while the writer allows them to complete without a price | one rule `closesWithPrice(kind)` in appointment.rules (`completionNeedsPrice` + `BILLABLE_KINDS` already encodes half of it) |
| payments.service.ts:146-165 | `completesProject` flag, `noQuoteYet && finalPrice` backfill | Fix 5 |
| payments.service.ts:80-82 `SELECT ... FOR UPDATE` duplicated in writer.ts:117 | the same row lock written twice (closeSession locks, then writer.update locks again) | one `lockAppointment(tx,id)` in the writer module; closeSession gets it via `writer.update` or calls the shared helper |
| freed-slot.relay.ts:24-39 | listener failure logged and swallowed | event subscribers (Fix 1) have the same semantic, the relay can go |
| appointment.mapper.ts:153 `?? 120` | DTO invents a duration | Fix 4 |
| appointments.dto / mapper `finalPrice > 0 ? ... : null` repeated (:47, :164) | `0` and `null` both mean "no price" | store NULL only (CHECK already requires price>0 or waived for completed) |

## Considered and left

- `ProjectStageService.refresh` + `deriveProjectStage`: a single pure derivation with a stage log, called from every writer. This is the right shape (the old `stage_actor` columns became parameters). Left as is, only moved by Fix 2.
- `computeProjectBalance`, `computeProjectPositions`, `buildPipeline`, `pickActiveProject`: pure, tested, single callers per use. Left.
- `PipelineService.load` fetching all rows and shaping in memory: a studio-sized dataset; the customer card deliberately reuses it (documented). Left.
- `CustomerOverviewService` reusing the pipeline instead of a second copy of the visibility rule: good reuse, left.
- `CustomersService.list` with two paging modes (keyset vs offset on search/name): looks like two code paths, but the comment states the reason (phone search rules) and the list is small. Left; revisit only if search moves into SQL.
- `ActiveAppointmentService.withDeposit` joining payments for `depositPaid` (3 callers) while `buildProjectContext` computes `depositPaid` separately for the DTO (appointment.mapper.ts:116-120): two derivations of "has a verified deposit". They load different shapes; unify only together with Fix 2(c) if one query helper is cheap. Not sure it is worth it alone.
- `ProjectStageService.assertCanBeLost` using `startTime > now` while `ProjectsService.markLost` already takes `now`: consistent.
- `SchedulingCoreModule` as a Nest workaround: it is a workaround, but its README states the rule callers must follow; the fix is moving it (Fix 2), not deleting it.
- `time-blocks` having no link to appointment creation (a block does not stop staff creating an appointment): matches the old app (`conflictingAppointments` is informational); product decision, not entanglement.
- Stale sentences in appointments/README.md ("Not here yet: ... Google push, waitlist matcher"): documentation drift, now wrong; trivial to fix with Fix 1, not a design problem.
- `appointments.service.ts` notification text built inline (:128-134, :196-203) while notification wording lives in notifications rules elsewhere: one caller, left.
