# Audit: platform and settings

Area: `src/modules/{auth,staff,settings,leads,notifications,devices,events,database,onboarding,closures,faq,health,well-known}`, `src/common`, `src/infra`, `app.module.ts`, `app.setup.ts`, `main.ts`, `prisma/schema/*.prisma`.
Branch `refactor/untangle-codebase`. No code was changed. Decisions in `docs/migration-plan.md` §12 are respected (not re-opened: bearer tokens, hashed invite tokens, per-request role read, settings never overwritten at deploy, `TZ=Asia/Jerusalem` staying until after the migration, in-process locks for one instance, Settings columns NOT NULL with defaults).

## Summary

1. The biggest tangle is that **"something happened" has no single home**: SSE events, notifications and push are raised by hand from ~25 call sites, and the writers that should own them (`AppointmentWriter`, `ConversationStateService`) emit nothing, so bot, lifecycle and conversation-action changes never reach the app's live stream.
2. **"Who may do what / see what" is decided in 14 places with 5 different visibility rules** (`isAdminRole` x11, raw `role === 'owner'` x2, `@AdminOnly` x11 controllers, per-service "self or admin" with 5 different messages), and conversations are not scoped at all while customers and leads are.
3. **The settings module is four copies of get/update/toDto over one row**, and several of its knobs do nothing: `aiMaxTokens`, `aiModel`, `botScheduleMode`, `botActiveHours` have no reader, `aiTemperature` is ignored by the customer bot (hard-coded 0). Cancellation policy is worded in two files although one claims "worded once".
4. **State is stored twice** in several schema places (health declaration on customer and appointment, appointment `type`/`kind`, conversation `status`/`isStaffCalled`, staff invite acceptance, onboarding flag plus gaps), and ~12 columns and ~25 exports have no reader.
5. Staff deletion has two implementations that disagree: the delete preview promises a `self_delete` blocker that the real delete never enforces.

## Fixes (grouped, ranked by leverage)

### F1. Emit change events from the writers, not from callers (removes 11 hand-written emit sites, 1 missing-event bug class, 1 duplicate mechanism)

**The missing concept: a change event raised where the row is written.** Today each service emits its own set by hand and the one-writer services do not:

- `AppointmentWriter` (`modules/appointments/appointment.writer.ts`) is "the one place an appointment is created, changed or deleted" (15 callers) and emits nothing. Only `AppointmentsService.changed()` (`appointments.service.ts:283-286`), `ProjectsService` (`projects.service.ts:237,252`) and `PaymentsService` (`payments.service.ts:177-180`) emit. Callers that write appointments and never emit: `bot/bot-appointments.service.ts:710,821`, `bot/tools/creation.tools.ts:299`, `lifecycle/lifecycle-appointments.service.ts:295`, `conversation-actions/{quote,booking,health-declaration}-actions.service.ts`, `health-declaration-webhook.service.ts:247`. A bot-booked, auto-completed or staff-confirmed appointment therefore does not push `appointment.updated` (the app must poll or wait for something else to happen).
- `conversation.updated` is emitted only on message insert (`conversations/messages.service.ts:87`) and mark-seen (`conversations.service.ts:121`). `ConversationStateService.transition` (`conversation-state/conversation-state.service.ts`, the single writer of dialogue state), the Escalator (`bot/escalator.service.ts:28`), takeover/resume (`conversation-actions.service.ts:120,131,172`) and `botTurnPhase` changes (`inbound-message.service.ts:227`, `conversation-turn.worker.ts:81`) change what the inbox shows and emit nothing.
- The pair `appointment.updated` + `customer.updated` is a rule ("an appointment change also changes the customer card") written as two `emit` lines in `appointments.service.ts:284-285` and, in other combinations, in projects and payments. `database.service.ts:129` emits `customer.updated` for a deleted appointment/conversation target id (the id is not a customer id when the collection is not `customers`).
- The event list is spelled out three times: the `DomainEvent` union (`infra/events/domain-event.ts`), the Swagger description string (`modules/events/events.controller.ts:26-30`), and `test/events.e2e-spec.ts`. Adding an event means three edits and nothing checks them.
- A second in-process pub/sub exists for one event: `FreedSlotRelay` (`modules/scheduling/freed-slot.relay.ts`, a global module with a listener array and its own try/catch) for "appointment freed a slot". A third path is the `OutboxService` for Google deletions.

What the system underneath must be: writers return/raise a change (`appointment.changed {id, customerId, projectId}`), a single `ChangeEvents` listener maps it to SSE events (and the waitlist matcher subscribes to the same stream instead of `FreedSlotRelay`). Callers stop calling `events.emit`. The Swagger text is generated from the union (or dropped in favour of the schema). Also fold `modules/events` (controller) and `infra/events` (service) into one folder: one feature split by layer, and `AppModule` imports both `EventsModule` and `EventsApiModule`.

### F2. One catalogue of notifications, and stop swallowing a call that cannot throw (removes ~14 inline copies, ~10 redundant catches)

`NotificationsService.create` already never throws (`notifications.service.ts:171-187`, try/catch inside `createAndPush`), but callers do not know it, so they add `.catch(() => null)`: `conversation-reconciler.service.ts:152`, `conversation-state.service.ts:176`, `health-declaration-webhook.service.ts:213,223,315`, `lifecycle-message.dispatcher.ts:127`, `bot/escalator.service.ts:43`, `bot/tools/bot-tools.factory.ts:106`, `google-sync.service.ts:139`. A convention callers "just have to know" (hidden link) copied into every caller.

Titles, Hebrew bodies, `type` and `link` are written inline at each raise site, with the `link` sometimes a helper (`conversationLink`, `notifications.rules.ts:5`) and sometimes a literal (`'/calendar'` at `google-sync.service.ts:138` and `lifecycle-projects.service.ts:395`, `'/conversations'` at `lifecycle-message.dispatcher.ts:126`, `'/settings/ai'` at `ai-settings.service.ts:37,44`). Sites: `ai-settings.service.ts:31-46`, `appointments.service.ts:129,194`, `conversation-reconciler.service.ts:147`, `conversation-state.service.ts:171`, `health-declaration-webhook.service.ts:208,218,310`, `lifecycle-message.dispatcher.ts:97,116,126`, `lifecycle-projects.service.ts:391`, `bot/escalator.service.ts:40` (titles from `bot/escalation.ts:16-31`), `google-sync.service.ts:132`. There are also three local wrappers that each re-add defaults around `create`: `notifyStaff` (`bot-tools.factory.ts:93`, default type `'warning'`, default conversation link), `LifecycleMessageDispatcher.notify` (`:125`), `Escalator.escalate`.

Fix: a `notifications.catalog.ts` of typed builders (`aiToggled(on)`, `calendarSyncFailed(who, reason)`, `conversationNeedsStaff(conversationId, title, details)`, `staleStateCorrected(...)`, ...) each returning `{title, message, type, link}`; `NotificationsService.raise(builder)` is the only entry and documents "never throws". The three wrappers and every `.catch(() => null)` on notifications go. Copy changes then happen in one file, and the link/type pairing cannot drift.

### F3. Define access rules once (removes ~14 scattered checks, 5 visibility definitions, 5 near-identical 403s)

Roles are checked at three levels that must agree:
- Route: `@AdminOnly()` on 11 controllers (`settings/*`, `faq`, `closures` x5, `staff` x4, `lifecycle`, `whatsapp-diagnostics`, `agent-status`, `conversation-actions`).
- Service: `isAdminRole` in `staff.service.ts:102,251`, `time-blocks.service.ts:69,91`, `google-calendar.controller.ts:57` (private `assertCanManage`), `appointments.service.ts:149`, `payments.service.ts:87`, `database.service.ts:160`, `customers.service.ts:144`, `leads.service.ts:32`, `analytics.service.ts:67`, `projects/project-access.ts:9`.
- Raw literals bypassing `isAdminRole`: `projects/pipeline.rules.ts:112`, `bot/tools/artist.tools.ts:33`.

"Self or admin" is copied 5 times with 5 different messages (`staff.service.ts:103,251`, `time-blocks.service.ts:69,91`, `google-calendar.controller.ts:57`). "What an artist sees" has 5 definitions: customers = assigned conversation OR has an appointment with them (`customers.service.ts:144-152`); leads = assigned OR unassigned (`leads.service.ts:32-36`); projects = primary OR unassigned (`project-access.ts`); pipeline = primary, unassigned OR has an appointment (`pipeline.rules.ts:112-130`); analytics = own appointments only; **conversations: no scoping at all** (`conversations.service.ts` takes no actor) although the customer behind a conversation can be invisible to the same person. Either that last one is a decision (then document it) or a hole.

Fix: `common/auth/access.ts` with `isAdmin(actor)`, `assertSelfOrAdmin(actor, staffId, what)` and one `artistScope(actor)` that returns the Prisma where for customer/conversation/project reach. `AuthUser.isAdmin` can be set once by the guard (`jwt-auth.guard.ts:56`), so `auth.service.ts:37` (`isAdmin` in the session) and every caller read the same field.

### F4. Settings: seed the row, delete dead knobs, map each area once (removes ~10 problems)

a) **The "no row yet" special case.** `SettingsService.get` creates the row on first read, with a unique-violation race handler (`settings.service.ts:19-32`), a `findFirst`-not-`findUnique` workaround for Prisma batching (comment `:17-18`), `SETTINGS_DEFAULTS` (`settings.defaults.ts`, only studioName/timezone/currency), a pre-read in every `update` (`:36`) and again in `OnboardingService.mutate` (`onboarding.service.ts:67`). The migration already copies the real values (§12.3). If the migration inserts the row (empty studio name, `Asia/Jerusalem`, `ILS`), `get()` is `findFirstOrThrow`, and `SETTINGS_DEFAULTS`, the race branch, the pre-reads and `isUniqueViolation`'s settings use disappear. E2E helpers create the row in `beforeEach` (`test/sketch-consultation.e2e-spec.ts:32` already does).

b) **Knobs with no effect** (the admin UI shows controls that do nothing):
- `Settings.aiMaxTokens`: written by `PATCH /settings/ai` (`ai-settings.service.ts:27`), read nowhere; bot and assistant pass the constant `SYSTEM_AI_MAX_TOKENS` (`bot-turn.service.ts:299`, `assistant-agent.service.ts:108`).
- `Settings.aiTemperature`: read only by the staff assistant (`assistant-agent.service.ts:107`); the customer bot hard-codes `temperature: 0` (`bot-turn.service.ts:297-300`).
- `Settings.aiModel`: never written; read into `aiEngine.model` (`studio-agent-config.ts:81`), which nothing reads.
- `Settings.botScheduleMode`, `Settings.botActiveHours`: no reader or writer in `src` at all.
- `StudioAgentRuntimeConfig.aiEngine.maxTokens/model` (`studio-agent-config.ts:21,78-82`): only `.enabled` is read (`bot-turn.service.ts:143`).
- `TestAiConnectionDto.temperature/maxTokens` (`bot/agent-status.dto.ts:31-32`) test values that nothing saves or uses.
Decide per knob: wire it or delete column, DTO field, README row and test. (Related, check: `supportsTemperature` rejects only the exact id `'claude-sonnet-5'` (`generation-params.ts:9-13`) while the model constant is `'claude-sonnet-5-5'` (`model/defaults.ts:39`), so the "omit temperature" guard never fires. One of the two is stale.)

c) **Four copies of get/update/toDto.** `AiSettingsService`, `PolicyService`, `ProjectPolicyService`, `StudioSettingsService` each do `toDto(await settings.get())` and `settings.update(<hand-mapped columns>)`, with renames that must be kept in step in both directions: `reviewLink`<->`googleReviewLink`, `temperature`<->`aiTemperature`, `maxTokens`<->`aiMaxTokens`, `systemInstructions`<->`aiSystemInstructions` (`policy.service.ts:37-48,53-61`, `ai-settings.service.ts:24-29,52-57`). Two conventions coexist: policy maps by hand, project-policy spreads the DTO straight into `settings.update` (`project-policy.service.ts:37`, plus a local `stripUndefined` `:41`). The 11 project-policy fields are declared four times: zod `fields` (`project-policy.dto.ts:6-18`), `ProjectPolicySettings` interface (`project-policy.rules.ts:16-28`), `toDto` (`project-policy.service.ts:46-58`), Prisma columns. The three enums in the zod `fields` are re-typed string lists, while `leads.dto.ts:3` correctly uses the generated enum. Fix: derive types with `z.infer`, use generated enums, and give each area one `{toDto, toColumns}` pair (or a column-name-equal DTO) so `get/update` is written once; keep `PolicyService`'s deposit invariant and `validateProjectPolicy` as the only per-area rules.

d) **Cancellation/deposit wording lives twice.** `cancellation-policy.rules.ts:1-8` says the policy is "worded once", but the bot prompt re-words it in `integrations/ai/studio-agent-config.ts:34-47` (own "cutoffHours === 0" branch, own "פחות משבוע (168 שעות)" line). The literal "משבוע" in text and the number `DEPOSIT_NOTICE_HOURS = 168` (`cancellation-policy.rules.ts:11`) must change together. `integrations/ai` imports a constant from `modules/settings/...` (`studio-agent-config.ts:2`): stable library importing a volatile module; the policy rules belong in a neutral, pure folder. `formatValiditySummaryHebrew` (`studio-agent-config.ts:24-32`) is a third statement of the -1/0/N-months meaning (also in `policy.dto.ts:14,35` and `health-declaration/validity.ts`).

e) `StudioAgentConfigService` (`bot/studio-agent-config.service.ts`) is a pass-through: `toStudioAgentConfig(await settings.get())`; the function takes a raw Prisma `Settings` row inside `integrations/`. Make it a pure function of a narrow input and drop the service, or keep the service and move the function next to it.

f) Consumers take the whole row for one field: `const { timezone } = await this.settings.get()` at `lifecycle-appointments.service.ts:94,140`, `lifecycle-projects.service.ts:364`, `appointments.service.ts:128` (see F8).

### F5. Staff deletion: one implementation (removes 2 duplicate rules, 1 missing check)

`StaffService.remove` (`staff.service.ts:224-244`) has its own last-owner lock (`:279-293`), its own `deletionLog.create` (`:230`), and **no self-delete check**. `DatabaseService` has the same rules for the preview only: `delete-blockers.ts:47-58` returns `self_delete` and `last_owner` for `collection: 'staff'`, and `DatabaseService.delete` excludes staff by type (`database.service.ts:82-84`). So the confirm dialog's `self_delete` promise is false for the real call (`DELETE /staff/:id` deleting yourself succeeds if another owner exists), and `delete-target.finder.ts:35-45` plus the staff branch of `findBlockers` exist only to feed a preview that disagrees with the delete. The plan marks this as a known gap "until the database module brings the preview back" (§12.4); the preview is back, the delete was never switched.

Fix: `StaffController.remove` calls `DatabaseService.delete({collection:'staff'})`; the staff rules (self, last owner under lock, avatar cleanup) live in one place and `StaffService.remove` and its duplicate `deletionLog` write go. `staff.service.ts`'s `assertAnotherActiveOwner` is then used by `update` only (it is also the home of the real rule; make `delete-blockers.ts` call the same function for the preview).

### F6. Schema: stop storing the same fact twice, delete columns nothing reads

State in two places:
- **Health declaration on both `Customer` and `Appointment`** (`customers.prisma:11-14`, `appointments.prisma:79-82`), read through `a.x ?? customer.x` / `a.signed || customer.signed` fallbacks in two places (`appointments/appointment.mapper.ts:175-184`, `conversation-actions/appointment-summary.service.ts:77-103`), written on both (`health-declaration-webhook.service.ts:150`, `appointments.service.ts:231`). The other guards (`quote-actions.service.ts:134`, `bot-turn.service.ts:198`) read only the customer. Which one is truth? Pick the customer (the declaration is valid per person, `healthDeclarationValidityMonths`) and drop the four appointment columns and the fallbacks, unless a per-appointment snapshot is a requirement; if it is, store it as a snapshot reference, not a second live copy.
- **`Appointment.type` and `Appointment.kind`** (`appointments.prisma:5-14`): `type` is a function of `kind` (`TYPE_BY_KIND`), and `syncKindAndType` (`appointment.rules.ts:101-119`, with a special case for "touch_up must not turn into session") keeps them in step on every write. Decided as invariant in §6, so not "wrong", but it is one function, one writer branch and one invariant test paying for a redundant column. After the Companion moves to `kind`, derive `type` on read.
- **`Conversation.status` vs `isStaffCalled`/`staffCallReason`**: bot escalations set `status: 'escalated'` and `isStaffCalled: true` together (`escalator.service.ts:28-32`), resets clear `isStaffCalled:false, staffCallReason:null` in 8 places (`booking-actions.service.ts:85,108,149,183`, `conversation-advance.service.ts:145,173`, `inbound-routing.service.ts:72,87`). `isStaffCalled` is read once (`bot-turn.service.ts:343`). Derive from `status` (escalated or staff_handling).
- **Staff invite**: pending is `inviteTokenHash != null && inviteAcceptedAt == null`, derived in `staff.service.ts:40,42,153` and `auth.service.ts:128-129`. Accepting nulls the hash (`auth.service.ts:232`), so "pending" is just `inviteTokenHash != null`. Consequences: the `already_accepted` branch of `verifyInvite` (`auth.service.ts:187`) is unreachable, yet its enum value (`auth.dto.ts:62`) and message (`auth.service.ts:213`) exist, and the same message is repeated at `:241`. `inviteAcceptedAt` has no other reader.
- **Onboarding**: `Settings.onboardingCompleted` stored while `findOnboardingGaps` can derive it; `complete()` re-checks the gaps (`onboarding.service.ts:40-49`). Keep (the wizard must not reopen when a phone number is later cleared), listed in Considered.

Columns with no reader or writer outside the generated client (verified by grep over `src`, `test`): `Appointment.npsSentAt`, `Appointment.reminder24hSentAt`, `Appointment.npsScore` (replaced by `lifecycleSent` Json and `Project.npsScore`), `Settings.botScheduleMode`, `Settings.botActiveHours`, `Settings.aiMaxTokens` (written, never read), `Settings.aiModel` (read into a dead field), `Staff.emailVerified` (written `true` at `auth.service.ts:69,234`, never read). Enums that go with them: `BotScheduleMode`. Zod enums retyped instead of using generated ones: `auth.dto.ts:15` (`staffRoleSchema`), `project-policy.dto.ts:8-14` (3 enums).

### F7. One place for "replace a stored image" (removes 2 copies, 4 swallowed errors, 1 latent bug)

`StudioSettingsService.setLogo/removeLogo` (`studio-settings.service.ts:29-47`) and `StaffService.setAvatar/removeAvatar/remove` (`staff.service.ts:190-222,241`) repeat: validate image, put, update row, delete previous key with `.catch(() => undefined)` (4 times). The requirement hidden behind the swallow is "an orphaned object is acceptable, a failed delete must not fail the request" and it is not logged. Keys are content hashes (`image-upload.ts:45-48`, `<prefix>/<hash>.<ext>`), so two members who upload the same picture share one key and removing one member's avatar deletes the other's (and `remove` does too). Fix: `ImageSlot.replace(prefix, file, previousKey)` and `ImageSlot.clear(key)` in `infra/storage`, which logs delete failures and decides the key policy once (make the key include the owner id, or reference count).

### F8. Studio timezone: one source, enforced (removes 5 literals, 1 dead guard)

Known and intended: the bot's date logic uses the process zone (§12.7 intentional differences, `.env.example` `TZ=Asia/Jerusalem`), with the cleanup scheduled after migration. What is not intended and cheap to fix now:
- `ensureStudioTimezone` (`common/time/timezone.ts:26`) has no caller, its comment still names `superuser.server.ts` and Render, and `env.schema.ts:9` defaults `TZ` to `'UTC'`. Nothing fails if the process zone is wrong, which is the exact failure the file describes (appointments shifted 2-3 hours). Either call it from `main.ts` or make the env schema require `Asia/Jerusalem`.
- The zone is stated 5 more times: `STUDIO_TIMEZONE` (used once, `google-calendar.api.ts:165`), `'Asia/Jerusalem'` in `assistant-prompts.ts:9`, `integrations/ai/prompts/temporal.ts:3`, `lifecycle/lifecycle-rules.ts:115` (default parameter), `settings.defaults.ts:8`, and the `Settings.timezone` column read for formatting in 4 places (`appointments.service.ts:128`, `lifecycle-appointments.service.ts:94,140`, `lifecycle-projects.service.ts:364`). 74 `getHours/getDay/setHours`-style calls in 23 files use the process zone, so changing the column does not change the behaviour: the column is a promise the code does not keep. Until the cleanup, make `STUDIO_TIMEZONE` the only literal and have the formatting call sites read it; when the cleanup comes, `Settings.timezone` becomes the single source.

### F9. Delete the browser/UI leftovers in `common`, and the duplicate converters

No caller outside their own specs (grep over `src`): `common/time/clock-jump.ts` (whole file, React Query wall-clock jump detector, a client concern, plus its spec), `common/time/working-hours.ts` `DAY_LABELS`/`isValidTimeRange`/`fitsWithinWorkingHours`, `date-utils.ts` `HEBREW_DAYS_SHORT`/`addMonths`/`startOfWeek`/`buildMonthMatrix`/`isSameDay`/`isToday`/`isSameMonth`/`formatMonthTitle`/`timeToMinutes` (calendar-grid helpers from the old UI), `closeOutLock` (`keyed-lock.ts:64`; `payments/README.md:11` says it was removed), `ensureStudioTimezone` (F8). `minutesToTime`/`timeToMinutes` (`date-utils.ts:98-106`) and `minutesToTimeString`/`timeStringToMinutes` (`time-intervals.ts:61-74`) are the same pair twice, used by different modules (7 vs 9); `staff.dto.ts:6` re-states the HH:MM format in a third form. Keep one pair. Per the Superseded Logic rule, delete the specs of the removed exports in the same change.

### F10. Shared identity validators (removes 4 copies)

`auth.dto.ts:5-13` defines email, password and phone rules; `staff.dto.ts` re-types them: email twice inline (`:41`, `:50-55`), password again as `setPasswordSchema` (`:77-79`), phone again (`:57-61`). The same message strings must be edited in three places. `name.min(2)` appears twice in `staff.dto.ts`, `min(1)` in bootstrap. Staff phone is `min(9)` while customer phone goes through `toCanonicalE164Phone`; confirm that is intended. Fix: `common/validation/identity.ts` (email, password, phone, personName) imported by both DTO files.

### F11. Locks: one documented mechanism per need

Three mechanisms for "do not run at the same time" side by side: in-process `KeyedLock` singletons (`conversationLock`, `phoneLock`, `bookingLock`, plus a private `new KeyedLock()` at `assistant-agent.service.ts:42`), row locks (`appointment.writer.ts:124`, `payments.service.ts:76`, `conversation-state.service.ts:92`, `staff.service.ts:285`, `onboarding.service.ts:69`) and a Postgres advisory lock with a magic number (`auth.service.ts:21,58`). Concrete defects in the implicit globals:
- `KeyedLock.runExclusive` (`keyed-lock.ts:35-39`): after `timeoutMs` the promise rejects but `fn()` keeps running and the next waiter starts, so two bodies run at once and the caller sees an error while the work still completes. The lock is silently void after 30 s.
- `conversation-actions.service.ts:189-190` loads `conversationLock` with a dynamic `await import(...)` of a module that other files import statically (no cycle reason visible); it hides a dependency.
- Module-level singletons are not injectable or resettable, so tests share lock state across cases.
Fix: wrap the in-process locks in one injectable `Locks` service (named locks, cancellable timeout), keep row/advisory locks where the lock must survive a second instance, name `BOOTSTRAP_LOCK_ID` next to other advisory ids if more appear.

### F12. Smaller couplings worth one change each

- `OnboardingService.gaps` calls `StaffService.get(user.id)` (`onboarding.service.ts:30`), which builds the whole `StaffDto` and presigns an S3 avatar URL (`staff.service.ts:259-264`) just to read `phone`, `portfolioUrl`, `workHours`. Read the row directly (or expose `StaffService.facts(id)`).
- `/settings/ai` is served by two controllers in two modules (`settings/ai/ai-settings.controller.ts` and `bot/agent-status.controller.ts:17` with `@Controller('settings/ai')`): one resource split by layer. Same for `GET /leads` (module `leads`) versus `GET /projects/pipeline` (the "leads board" in `projects.controller.ts:41-44`, which already returns the customers with no project). `leads.service.ts` loads every customer and filters in memory (`:32-36`) and has 0 specs. Ask whether the Companion still uses `/leads`; if the pipeline replaced it, delete the module.
- `auth.module.ts:400` `skipIf: () => process.env.NODE_ENV === 'test'` reads the environment directly (bypasses the validated config) and puts a test switch in production code; use a config flag or override the guard in the test module. Throttling config also lives inside `AuthModule` though it guards every route.
- Global modules hide edges in the dep graph (`dep-graph.mjs` cannot see who uses `NotificationsService`): `NotificationsModule` (14 callers) and `AuthModule` are global feature modules on top of the 6 legitimate infra globals; `FreedSlotModule` is a global module for one callback list.

## Special cases (each is a requirement the design did not account for)

| Where | Special case | What the system underneath must be |
|---|---|---|
| `settings.service.ts:19-32` | create-on-first-read, unique-violation race, `findFirst` workaround | The row exists from the migration (F4a). |
| `onboarding.service.ts:67` | `await this.settings.get()` before a locked update only to make sure the row exists | Same. |
| `ai-settings.service.ts:30` | notification only `if (aiEnabled changed)` | Settings changes raise a typed "changed" event; notification is a subscriber (F1/F2). |
| `policy.service.ts:38-41` | `paymentInstructions`: `undefined` -> keep, `''` -> `null` (hand-coded per field) | The DTO normalises empty to null once (the `optionalUrl` transform in `policy.dto.ts:5-8` already does it for links). |
| `staff.service.ts:105` | non-admins may not send `role` or `active` | Field-level permission belongs to the access rules (F3) or two DTOs (self-edit vs admin-edit). |
| `staff.service.ts:117-124` | last-owner check only when current owner is active and changes away | Same invariant as `delete-blockers.ts:55-58` (F5). |
| `auth.service.ts:217` | `verdict.reason ?? 'not_found'` and `verdict.staff!` | `verifyInvite` returns a discriminated union (`{valid:true,staff}` or `{valid:false,reason}`). |
| `auth.service.ts:187,213,241` | `already_accepted` branch and message, unreachable after the token is cleared | Remove with `inviteAcceptedAt` (F6). |
| `auth.service.ts:128-130` | reset silently ignored for inactive accounts and pending invites | Intentional (no enumeration); keep, note it is the only reason `invitePending` is computed in auth. |
| `auth.module.ts:400` | throttling off when `NODE_ENV === 'test'` | Config flag (F12). |
| `jwt-auth.guard.ts:47` | any verify error becomes `token_invalid` | Fine for a guard; no action. |
| `delete-blockers.ts:47-58` | blockers for `staff` that `DatabaseService.delete` cannot even receive | Staff goes through `DatabaseService` (F5). |
| `database.service.ts:128` | `outbox.drain().catch(() => null)` | The outbox runner already retries (comment `:127`); the catch hides a failed drain; log it. |
| `database.service.ts:129` | emits `customer.updated` with the id of whatever was deleted | Event comes from the writer with the real customer id (F1). |
| `studio-settings.service.ts:37,45`, `staff.service.ts:205,219,242` | `.catch(() => undefined)` on object delete | "Orphan acceptable, log it" in one helper (F7). |
| `keyed-lock.ts:49` | `prev.catch(() => {})` | Correct for sequencing; keep with the lock rewrite (F11). |
| `keyed-lock.ts:35` | 30 s timeout that does not stop the work | Cancellable work or no timeout (F11). |
| `notifications.service.ts:61` | push url falls back to `'/notifications'` when `link` is missing | Catalogue makes link mandatory (F2). |
| `lifecycle-rules.ts:115` | `timeZone = 'Asia/Jerusalem'` default parameter | One zone constant (F8). |
| `closures.service.ts:61-80` | `createMany` repeats the row-building of `create` and dedupes on a string key `date|isRecurring|source` | Unique index `(date, isRecurring, source)` plus `createMany({skipDuplicates})`; `create` becomes `createMany` of one. |
| `closures.service.ts:132-140` | `isClosedOn` loads every closure row to check one date | Query by date (recurring: month/day match), or cache the small table. |
| `common/pagination/cursor.ts:10-12` | the decoded field is called `updatedAt` while `NotificationsService` uses it for `createdAt` (`notifications.service.ts:100-101`) | Name it `at`. |
| `roles.guard.ts` / `jwt-auth.guard.ts` | `request.user` typed as optional in every guard and `CurrentUser` | Fine; no action. |

## Considered and left

- **JWT guard reads the staff row on every request** (`jwt-auth.guard.ts:46-54`): decided in §12.2 (immediate role and deactivation effect), one indexed read on a single-tenant DB.
- **`Settings` as one row with `singleton Boolean @unique`:** the column is only there to forbid a second row. Not harmful; it becomes moot if the id is fixed, mentioned inside F4a only.
- **`ProjectPolicyService.resolved()` default resolution:** the one place defaults are applied (documented in the README) and used by lifecycle, bot and payments. Not a fallback copy.
- **`Settings.onboardingCompleted` plus derived gaps:** the stored flag stops the wizard from reopening when a field is later cleared. Real requirement.
- **`Conversation.lastMessageAt/lastMessagePreview/lastMessageSender`:** denormalised for the inbox sort, written in the single message writer (`messages.service.ts`). A cache with one writer.
- **Staff `userAgent` on refresh and device tokens** (`token.service.ts:44`, `devices.service.ts:34`): written, never read. Cheap audit data and a sessions list is a likely feature; left, not counted as dead.
- **`PushPlatform` apns/fcm skipped in `push.service.ts:104-107`:** known (native apps arrive later, `result.skipped` is counted and documented).
- **`DEPOSIT_NOTICE_HOURS = 168` as a constant rather than a setting** (`cancellation-policy.rules.ts:11`): the file explains the legal reason; only the duplicated wording is a problem (F4d).
- **`DatabaseService` reading `information_schema` to plan delete impact** (`relation-schema.service.ts`, `relation-graph.rules.ts`): looks heavy but it keeps the preview in step with foreign keys without a second hand-written list; leave unless it breaks.
- **Per-area controllers/services under `settings/`:** four routes are what the Companion screens need; merging the controllers would not help. Only the per-area mapping (F4c) is the problem.
- **`infra/mail` + `MailService` wrapper over `@nestjs/mail`:** a pass-through by design (library swap isolation, "never throws" policy in one place); it earns its keep.
- **`common/auth/auth-user.ts` `isAdminRole`** itself: fine; the problem is the places that do not use it (F3).
- **Throttle at 300/min global** (`auth.module.ts:399`): a single number for everything; no evidence it is wrong.
- **`well-known`, `health`, `faq`, `devices` modules:** small, one reason to change each, no findings beyond those above (`faq` and `closures` share the `updateManyAndReturn` + 404 pattern, three lines each; not worth an abstraction).
- **`cursor.ts` keyset where-clause** is written inline in notifications and customers (`notifications.service.ts:95-105`). Two copies of a four-line clause; revisit if a third list needs it.
