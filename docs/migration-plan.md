# Server Migration Plan: TanStack Start + PocketBase → NestJS + PostgreSQL

Status: **draft for review** · written 2026-11-22 · source repo: `~/Projects/InkmindHITM` (read-only reference, stays live until cutover)

## 1. Goal and decisions already made

Replace the existing Inkmind CRM backend with a standalone API server that the Kotlin Multiplatform Companion app (Android, iOS, Web) consumes. The old web UI is retired once the Companion reaches parity.

| Decision     | Choice                                                                                                                                                                             | Why                                                                                            |
| ------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------- |
| Framework    | NestJS 12 (scaffold already in `server/`, ESM, Vitest, oxlint)                                                                                                                     | Typed modules an agent can navigate                                                            |
| Database     | Plain PostgreSQL on Dokploy                                                                                                                                                        | Neon is a managed service; self-hosting it adds nothing here                                   |
| ORM          | **Prisma**                                                                                                                                                                         | User's strongest tool; typed schema + migrations in git                                        |
| Contract     | OpenAPI 3.1 generated from Zod (`nestjs-zod`), Swagger UI at `/docs`, `openapi.json` committed                                                                                     | Single source of truth for server, agents and the Kotlin client                                |
| Queue / jobs | Redis + BullMQ (already used by the old server) via `@nestjs/bullmq`                                                                                                               | Nothing to reinvent                                                                            |
| Realtime     | One SSE endpoint                                                                                                                                                                   | Simple for Ktor, replaces PocketBase subscriptions                                             |
| Files        | Any S3-compatible storage. Development: RustFS in docker-compose. Development and production: RustFS (decision Q8, self-hosted on Dokploy; see `docs/runbooks/dokploy-storage.md`) | Replaces PocketBase file fields. MinIO no longer publishes container images, so it is not used |
| Tenancy      | Single-tenant, unchanged                                                                                                                                                           | One deployment = one studio, `settings` is a singleton                                         |
| Mail         | `@nestjs/mail` (official, v0.0.2, SMTP transport)                                                                                                                                  | Decided by the user. Pre-1.0, so wrap it in our own `MailService` so a swap is local           |
| Backups      | Dokploy scheduled `pg_dump` to S3; **no in-app backup UI**                                                                                                                         | Decided by the user. Limits in §3                                                              |
| Repo layout  | `server/` stays its own git repo                                                                                                                                                   | Decided by the user                                                                            |
| Ids          | Keep PocketBase ids on migrated rows                                                                                                                                               | Decided by the user                                                                            |

Migration style: **new repo, strangler order.** The old server keeps running the bot and webhooks until the final cutover. There is no dual-write. The new server runs against a snapshot copy of production data during development.

## 2. Inventory of what exists today

- ~29.5k LOC of TypeScript under `src/` (UI included). Server-side logic lives in `src/features/*/server`, `src/integrations/*` and `src/lib`.
- **~134 `createServerFn` functions in 30 files** (UI RPC, not callable from outside) plus **10 raw HTTP routes** in `src/routes/api/`.
- **22 application collections** in PocketBase, 6 JS hooks with shared logic in `pb_hooks/lib/`, 61 migrations.
- 69 test files / 619 unit tests (PocketBase mocked), plus integration tests against a throwaway PocketBase.
- Redis/BullMQ for the WhatsApp conversation-turn queue. Deployed with Dokploy docker-compose (`web`, `pocketbase`, `studio-sync`, `redis`).

## 3. What PocketBase gave us for free (must be rebuilt)

| PocketBase feature                                                                                       | Replacement in the new server                                                                                                                                                                                                                                 |
| -------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `staff` auth collection (bcrypt hashes, password reset, verified flag)                                   | `AuthModule`: JWT access (15 min) + rotating refresh tokens, bearer tokens for mobile. Existing bcrypt hashes are reusable: verify with bcrypt on first login, rehash to argon2                                                                               |
| API rules (`@request.auth.id != ''`, own-record rules on `mcp_*`)                                        | Global default-deny JWT guard, `@Public()` for webhooks/login, `@Roles()` guard, ownership checks in services                                                                                                                                                 |
| Superuser-only collections (`settings`, `credentials`, `push_subscriptions`, `integration_outbox`, logs) | Never exposed raw. Only reachable through dedicated, role-guarded endpoints                                                                                                                                                                                   |
| Realtime subscriptions (messages, conversations, appointments, notifications, customers, staff)          | Domain events published by services, fanned out on `GET /v1/events` (SSE)                                                                                                                                                                                     |
| File fields (`messages.media`, `staff.avatar`, `settings.logo`)                                          | `StorageModule` over S3 API; DB stores the object key; short-lived signed URLs                                                                                                                                                                                |
| `pb_hooks` invariants                                                                                    | Domain services inside `prisma.$transaction` (see §6)                                                                                                                                                                                                         |
| `_superusers` + `getSuperuserClient()`                                                                   | Not needed. The server owns the database                                                                                                                                                                                                                      |
| Built-in backups                                                                                         | Dokploy scheduled `pg_dump` to S3 (cron, count-based retention). **It is a snapshot per schedule, not a copy of every change**: data written since the last dump is lost on a restore. Dokploy documents no WAL archiving or point-in-time recovery. See §3.1 |
| Invite mail (`mailer.pb.js`, Hebrew RTL HTML + text) and SMTP boot hook (`smtp-settings.pb.js`)          | `MailModule` on `@nestjs/mail`. SMTP comes from env (`SMTP_HOST/PORT/USERNAME/PASSWORD/FROM_ADDRESS/FROM_NAME`), same variables as today. Port the invite template as is                                                                                      |
| Password-reset mail (PocketBase's built-in `requestPasswordReset`, default template)                     | New Hebrew reset template + `AuthModule` reset-token flow (hashed token, 1 h expiry, single use). Keep today's "never reveal whether the email exists" behavior                                                                                               |
| Admin UI                                                                                                 | `prisma studio` for development only                                                                                                                                                                                                                          |

## 3.1 Backups: what Dokploy covers and what it does not

Dokploy runs `pg_dump` on a cron schedule and uploads it to an S3-compatible destination, keeping the last N dumps. That protects against losing the server or the volume. It does **not** capture every change: a restore returns the database to the last dump, so anything written since is lost (recovery point = the schedule interval). Dokploy documents no WAL archiving or point-in-time recovery.

Recommendation: schedule the dump hourly during the first weeks after cutover (the DB is small), then every 4 to 6 hours, with at least 14 to 30 kept, and keep the backup bucket in a different place than the Postgres volume. If "restore to any minute" is a real requirement, add WAL archiving (pgBackRest or WAL-G to S3) as a separate step outside Dokploy's UI. That is a larger operational job, so it is not in scope unless you ask for it (Q7).

## 4. Data model (PocketBase → Prisma)

General rules:

- **Keep PocketBase ids as primary keys** (`String @id`) for migrated rows. JSON columns, notification links and `state_transitions.entity_id` reference ids by value, so keeping them avoids a remap. New rows use cuid2.
- PocketBase dates (`YYYY-MM-DD HH:MM:SS.mmmZ`) → `DateTime @db.Timestamptz`.
- `select` fields → Prisma `enum` (the state machine enums are shared with Zod via one source file).
- `json` fields → `Json` columns, **validated by a Zod schema at the service boundary** (`lifecycle_sent`, `tattoo_info`, `work_hours`, `bot_active_hours`, `reference_images`, `health_declaration_answers`, `setup_checklist`, `tool_calls`, `args`, `diff`).
- Relations: `cascadeDelete: true` → `onDelete: Cascade`, otherwise `SetNull`. Mirror exactly, then review (the old `1786830040_data_integrity_cascade` migration documents intent).
- `created`/`updated` → `createdAt @default(now())` / `updatedAt @updatedAt`.
- `settings`: singleton enforced by a constant-key unique column (`singleton Boolean @default(true) @unique`).

| PocketBase collection                              | Prisma model                                 | Notes                                                                                                                                                                                 |
| -------------------------------------------------- | -------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `staff` (auth)                                     | `Staff`                                      | + `passwordHash`, `role` enum, invite fields, `calendarFeedToken`; avatar → storage key                                                                                               |
| `customers`                                        | `Customer`                                   | **No `leadStage`**: nothing reads or writes it since commit `e968054`; the lifecycle is derived (`customers/utils/lifecycle.ts`). Health-declaration fields stay on the customer      |
| `conversations`                                    | `Conversation`                               | `state`, `botTurnPhase`, `status` enums; `lastMessagePreview/Sender` now written by `MessagesService`, not a hook                                                                     |
| `messages`                                         | `Message`                                    | Unique `whatsappMessageId`; media → storage key; index `(conversationId, timestamp)`                                                                                                  |
| `appointments`                                     | `Appointment`                                | Index `(startTime)`, `(customerId)`, `(projectId)`. Legacy `deposit_paid` dropped (see §9)                                                                                            |
| `projects`                                         | `Project`                                    | `stage` is derived (§6)                                                                                                                                                               |
| `payments`                                         | `Payment`                                    | Ledger rows are never deleted, only `voided`                                                                                                                                          |
| `waitlist_entries`                                 | `WaitlistEntry`                              |                                                                                                                                                                                       |
| `state_transitions` + `audit_log`                  | `StateTransition` (merged)                   | Polymorphic (`entity` enum + `entityId` text), no FK by design. Gains `outcome` (`APPLIED` \| `REJECTED`); a staff override is an `APPLIED` row with `meta.override = true`. See §4.1 |
| `notifications`                                    | `Notification`                               |                                                                                                                                                                                       |
| `push_subscriptions`                               | `PushSubscription` → `DeviceToken`           | Add `platform` (`web_push`, `apns`, `fcm`) for the Companion app                                                                                                                      |
| `settings`                                         | `Settings`                                   | Singleton; logo → storage key                                                                                                                                                         |
| `studio_closures`                                  | `StudioClosure`                              |                                                                                                                                                                                       |
| `faq`                                              | `Faq`                                        |                                                                                                                                                                                       |
| `credentials`                                      | `GoogleCredential`                           | Encrypt `accessToken`/`refreshToken` at rest (app-level AES-GCM key in env)                                                                                                           |
| `integration_outbox`                               | `OutboxEvent`                                | Transactional outbox, same pattern                                                                                                                                                    |
| `deletion_log`                                     | `DeletionLog`                                |                                                                                                                                                                                       |
| `whatsapp_error_log`                               | `WhatsappErrorLog`                           |                                                                                                                                                                                       |
| `mcp_conversations`, `mcp_messages`, `mcp_actions` | `McpConversation`, `McpMessage`, `McpAction` | Owner-only access enforced in service                                                                                                                                                 |

### 4.1 Merging `audit_log` into `state_transitions`

Facts verified in the old repo: `audit_log` is written only by `transition()` (rejected moves and staff overrides, best effort) and never read by any code. `state_transitions` is read by project details (reschedules), inbound routing and the state-drift check. Every _applied_ conversation move, overrides included, is already logged by the `conversation-state` hook, so an override is currently recorded twice.

New behavior, one table and one writer:

- Applied move: one `APPLIED` row. If it was a staff override, `meta.override = true` (no second row).
- Rejected move: one `REJECTED` row (`from`, `to`, `actor`, `reason`), written before the error is thrown.
- Readers that look for "when did this conversation enter its state" filter on `outcome = APPLIED`, so a rejected row can never be mistaken for a real move. Add an index `(entity, entityId, createdAt)`.

Migrating existing rows (inside `migrate-from-pocketbase`):

1. `audit_log` rows whose reason starts with `REJECTED:` become `REJECTED` rows.
2. `STAFF_OVERRIDE:` rows: look for the matching applied `state_transitions` row (same conversation, same `from`/`to`, created within 5 s). If found, set `meta.override = true` on it and discard the audit row. If not found, insert it as an `APPLIED` row with `meta = { override: true, legacy: "audit_log" }`.
3. Report counts per bucket. Nothing is dropped silently.
4. The conversation delete rule is unchanged: transition rows have no FK, so they survive a conversation delete, which matches the old "nullify" behavior of `audit_log.conversation`.

## 5. API surface

Not a 1:1 port. Group server functions into resources, collapse the bulk variants (e.g. 8 notification mutations become 4), drop dev-only functions. Everything under `/v1`, resource-oriented, cursor pagination, RFC 9457 `application/problem+json` errors, Zod DTOs everywhere.

| Nest module          | Old files                                                                                           | Server fns | Target resources                                                                                                                                                  |
| -------------------- | --------------------------------------------------------------------------------------------------- | ---------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `auth`               | `auth/server/auth.ts`, `invite/server/invite.ts`                                                    | 9          | `POST /auth/login`, `/auth/refresh`, `/auth/logout`, `/auth/bootstrap`, password reset, invite verify/accept                                                      |
| `staff`              | `settings/server/staff.ts`                                                                          | 11         | `/staff`, `/staff/:id`, working hours, invites                                                                                                                    |
| `settings`           | `ai`, `policy`, `project-policy`, `faq`, `closures`, `whatsapp`, `whatsapp-error-log`, `onboarding` | 31         | `/settings`, `/settings/ai`, `/settings/policy`, `/faq`, `/closures`, `/onboarding/*`                                                                             |
| `customers`          | `customers/server/*`                                                                                | 4          | `/customers`, `/customers/:id`, `/customers/:id/overview`                                                                                                         |
| `leads`              | `leads/server/leads.ts`                                                                             | 1          | `/leads` (derived view over customers/conversations)                                                                                                              |
| `conversations`      | `conversations/server/messages.ts`, `bot-reset.ts`                                                  | 22         | `/conversations`, `/conversations/:id/messages`, takeover/resume/cancel-turn actions, templates, health-declaration and deposit actions                           |
| `appointments`       | `calendar/server/appointments.ts`                                                                   | 9          | `/appointments`, slot confirm, price quote, Google sync retry                                                                                                     |
| `projects`           | `projects/server/*`                                                                                 | 9          | `/projects`, `/projects/:id`, pipeline, lost/reopen/complete                                                                                                      |
| `payments`           | `payments/server/payments.ts`                                                                       | 2          | `/projects/:id/finance`, close-session                                                                                                                            |
| `notifications`      | `notifications/server/*`                                                                            | 12         | `/notifications`, `/devices` (push registration), VAPID key                                                                                                       |
| `analytics`          | `analytics/server/analytics.ts`                                                                     | 1          | `/analytics/studio`                                                                                                                                               |
| `mcp-assistant`      | `mcp-assistant/server/*`                                                                            | 11         | `/assistant/conversations`, actions approve/cancel/undo/edit                                                                                                      |
| `google-calendar`    | `routes/api/google-calendar.*`, `staff.$staffId.*`                                                  | 2 routes   | OAuth connect + callback, disconnect                                                                                                                              |
| `whatsapp`           | `routes/api/whatsapp-webhook.ts`                                                                    | 1 route    | `GET/POST /webhooks/whatsapp` (signature-verified, `@Public()`)                                                                                                   |
| `health-declaration` | `routes/api/health-declaration.webhook.ts`                                                          | 1 route    | `POST /webhooks/health-declaration`                                                                                                                               |
| `database`           | `database/server/delete-entity.ts`                                                                  | 2          | `/entities/:type/:id/delete-impact` and delete. Reset and debug do not port. The 6 backup functions and 2 backup routes are **dropped** (Dokploy handles backups) |

Not ported: `simulateLifecycleTick`, `resetConversations`, `resetAppData` become dev-only seed/CLI commands. The `internal.*` routes were PocketBase hook callbacks and are replaced by in-process services (verify no remaining callers, §9).

## 6. PocketBase hooks → explicit domain services

Agents and humans should find these rules in code, not in a database engine. Each rule becomes a method on the owning service, runs inside `prisma.$transaction`, and has a test copied from the matching `tests/integration/*.test.ts`.

| Hook                      | Invariant                                                                                                                                                                                               | New home                                                                                                                                                                                                                                                                                                        |
| ------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `appointment-lifecycle`   | Status change stamps `confirmedAt/completedAt/cancelledAt/cancelledBy`, appends `state_transitions`, logs reschedules, nudges project stage                                                             | `AppointmentWriter.update()` (built in P3)                                                                                                                                                                                                                                                                      |
| `conversation-state`      | State changes must carry `stateActor` + `stateReason`; otherwise rejected                                                                                                                               | Single `ConversationStateMachine.transition()` (already exists as `state-machine.ts`). Prisma access to `state` only from there. A **rejected** move is logged and the notification is sent _outside_ the failing transaction (a rolled-back transaction would erase its own log row), then the error is thrown |
| `conversation-preview`    | Last message line and sender written to conversation                                                                                                                                                    | `MessagesService.record()`                                                                                                                                                                                                                                                                                      |
| `data-integrity`          | Customer with active appointments cannot be deleted; last owner cannot be deleted/demoted; deleting an appointment releases waitlist entries and enqueues Google event deletion, all in one transaction | `CustomersService.remove()`, `StaffService.remove()`, `AppointmentsService.remove()`                                                                                                                                                                                                                            |
| `payments-ledger`         | Completing a session requires a final price or explicit waiver; deposit mirrored into ledger                                                                                                            | `PaymentsService.closeSession()`                                                                                                                                                                                                                                                                                |
| `project-stage`           | `stage` is derived from appointments and milestones, never set directly                                                                                                                                 | `ProjectStageService.recompute()` called by the above, plus a pure function with unit tests                                                                                                                                                                                                                     |
| `mailer`, `smtp-settings` | Invite/reset mails                                                                                                                                                                                      | `MailModule`                                                                                                                                                                                                                                                                                                    |

Where a rule can be a database constraint (e.g. `CHECK (status <> 'completed' OR final_price IS NOT NULL OR charge_waived)`), add it as a raw-SQL migration **in addition** to the service check.

## 7. Cross-cutting design

- **Auth:** Access JWT in `Authorization: Bearer`, refresh token rotation with reuse detection, `staff.active=false` revokes. Roles `owner | admin | staff`.
- **Realtime:** Services emit typed domain events (`message.created`, `conversation.updated`, `appointment.updated`, `notification.created`). An in-process RxJS subject feeds `GET /v1/events` (SSE, per-user filtering, heartbeat). One instance today. Move to Redis pub/sub only if a second instance is ever added.
- **Push:** The old server already ships Web Push with VAPID and native iOS via APNs. The new `DeviceToken` model adds FCM for Android and native APNs for the Companion. Delivery goes through one `PushService` with per-platform senders.
- **Jobs:** `@nestjs/bullmq` for the conversation-turn queue. The lifecycle runner becomes a BullMQ repeatable job (replaces `ENABLE/DISABLE_LIFECYCLE_RUNNER` env switches). The outbox poller drains `OutboxEvent`.
- **WhatsApp / Google / Groq / Hebcal / AI:** Ported as `integrations/*` providers behind interfaces so tests inject fakes. The Hebrew prompts are copied verbatim, no rewording during the port.
- **Time:** All timestamps UTC in the API (ISO 8601). Studio timezone from `settings.timezone`; reuse `lib/timezone.ts`, `working-hours.ts`, `clock-jump.ts`.
- **Config:** One Zod-validated env schema in `ConfigModule`. Process fails at boot on a missing variable.

## 8. Target server layout

```
server/
  CLAUDE.md                 # agent entrypoint (stack, commands, rules)
  docs/                     # architecture.md, migration-plan.md, runbooks/
  prisma/schema/*.prisma (one file per domain), prisma/migrations/, prisma/seed.ts
  openapi.json              # generated, committed, checked in CI
  src/
    main.ts, app.module.ts
    common/                 # guards, filters (problem+json), zod pipe, pagination
    infra/                  # prisma, redis, storage, config, mail
    integrations/           # whatsapp, google-calendar, ai, groq, hebcal, push
    modules/<domain>/       # controller, service, dto (zod), events, *.spec.ts, README.md
  scripts/                  # export-openapi, migrate-from-pocketbase, audit
  test/                     # e2e (supertest) against Testcontainers Postgres
```

Rules carried over from the old repo: zero `any`, Zod at every boundary, controllers thin (validate, call service, map), no file over about 250 LOC, pure deterministic functions for domain math (`cancellation-policy`, `project-policy`, `working-hours`, waitlist matching), and a **Removes** entry on every plan item (Superseded Logic Rule). Each module README states responsibility, owned tables, emitted events and external calls.

Tooling gotcha: Nest dependency injection needs decorator metadata, which Vitest's default esbuild transform does not emit. Add an SWC plugin (`unplugin-swc`) to `vitest.config.ts` and verify the scaffold's existing e2e test actually resolves providers.

## 9. What gets removed (Superseded Logic)

Nothing is copied that the new design makes obsolete. Confirm each by `grep -rw` in the old repo before dropping.

| Dropped                                                                                                            | Superseded by                                      | Condition                                                                                                                                    |
| ------------------------------------------------------------------------------------------------------------------ | -------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------- |
| All of `pocketbase/` (hooks, migrations, schema scripts, Dockerfile)                                               | Prisma schema + services                           | After cutover + retention window                                                                                                             |
| `integrations/pocketbase/*`, `lib/pocketbase-error.ts`, `lib/session.server.ts`                                    | `PrismaService`, `AuthModule`                      | n/a                                                                                                                                          |
| `appointments.deposit_paid` legacy flag and its ledger mirror hook                                                 | `payments` ledger as sole truth                    | Migrate: backfill any appointment with `deposit_paid` and no payment row                                                                     |
| `routes/api/internal.appointment-freed`, `internal.appointment-sync`, `PB_HOOK_SECRET`                             | Direct service calls                               | Confirm no PocketBase hook still calls them (`appointments.pb.js` says deprecated)                                                           |
| `studio-sync` provisioning job and `src/config/studio.config.ts` upsert                                            | `prisma db seed`                                   |                                                                                                                                              |
| In-app backup routes + settings fields                                                                             | Dokploy DB backups                                 | Only if Q1 = Dokploy                                                                                                                         |
| `conversations/server/debug.ts`, `database/server/reset-data.ts`, `lifecycle-simulation.ts`                        | Seed/CLI scripts                                   |                                                                                                                                              |
| `audit_log` collection, its delete-impact label, `audit_log` writes in `state-machine.ts`                          | `StateTransition.outcome` (§4.1)                   | Verified: the only writer is `transition()`; nothing reads it. Already planned as B9.5 in `docs/projects-payments/track-b-infrastructure.md` |
| `customers.lead_stage`                                                                                             | Derived lifecycle (`customers/utils/lifecycle.ts`) | Verified: no reader or writer in `src/`; only stale test titles mention it. Not migrated                                                     |
| `settings/server/backups.ts`, `/api/settings/backups/*`, backup fields on `settings` (`backup_*`, `last_backup_*`) | Dokploy backups                                    | Decided                                                                                                                                      |
| `lib/mailer.server.ts`, `pb_hooks/mailer.pb.js`, `pb_hooks/smtp-settings.pb.js`                                    | `MailService`                                      | n/a                                                                                                                                          |
| Whole TanStack UI (`src/routes`, `components`, `features/*/components`)                                            | Companion app                                      | After parity, not at cutover                                                                                                                 |

## 10. Data migration

`scripts/migrate-from-pocketbase.ts`, idempotent and re-runnable:

1. Read PocketBase through the REST API with superuser credentials (or the SQLite file read-only), page by page.
2. Insert in dependency order: staff, settings, customers, projects, conversations, appointments, messages, payments, waitlist, then logs and MCP tables.
3. Keep ids, convert dates, validate every JSON column with its Zod schema, report (do not silently fix) rows that fail.
4. Copy `pb_data/storage` files to S3, rewrite file fields to keys.
5. Verify: row counts per table, FK integrity, and a Postgres port of `db:audit`. The script must exit non-zero on any mismatch.
6. Rehearse on a copy at least twice before the real run.

## 11. Cutover and rollback

1. Deploy new stack on Dokploy (`api` service, Postgres, Redis, RustFS; runbook in `docs/runbooks/dokploy-storage.md`) next to the old one. New API on its own subdomain.
2. Register the new Google OAuth redirect URI **in addition to** the old one (Google Cloud Console).
3. Maintenance window: stop old bot (`ai_enabled = false` on old settings), run the final migration, run verification.
4. Switch the Meta WhatsApp webhook URL and verify token to the new server. Smoke test with a real message.
5. Start new lifecycle jobs. Point the Companion at the production API.
6. Keep old PocketBase running read-only for 30 days.

Rollback: set the Meta webhook URL back to the old server and re-enable the old bot. Messages received by the new server in the meantime must be exported back, so the rollback window is short and the first hours after cutover are watched.

## 12. Phases and exit criteria

| Phase                                                                                                                                                    | Scope                                                                                                                                                         | Exit criteria                                                                                                            |
| -------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------ |
| **P0 Foundation** (done 2026-11-22, see §12.1)                                                                                                           | Prisma schema for all 23 tables, docker-compose (Postgres, Redis, S3), config, problem+json, Swagger, CI, `CLAUDE.md`, `docs/architecture.md`, SWC test setup | `pnpm test` and `pnpm build` green, `openapi.json` generated in CI, Kotlin client generated from it                      |
| **P1 Identity and settings** (done 2026-11-22: P1a auth, staff, mail, link files; P1b settings, onboarding, faq, closures, storage, see §12.2 and §12.3) | `auth`, `staff`, `settings`, `onboarding`, `faq`, `closures`                                                                                                  | Login works from the Companion against a migrated snapshot                                                               |
| **P2 CRM core** (done 2026-11-23, see §12.5)                                                                                                             | `customers`, `leads`, `conversations` (read + staff actions), `notifications`, SSE, `DeviceToken` + push                                                      | Companion shows inbox with live updates                                                                                  |
| **P3 Scheduling and money** (done 2026-11-23, see §12.6)                                                                                                 | `appointments`, `projects`, `payments`, hook invariants with ported integration tests                                                                         | Every invariant in §6 has a failing-then-passing test                                                                    |
| **P4 Bot**                                                                                                                                               | WhatsApp webhook, turn queue, AI engine and tools, MCP assistant, state machine port                                                                          | The 619 existing behaviors are covered by ported tests; replay `docs/customer-agent-redesign/reference-conversations.md` |
| **P5 Background and Google**                                                                                                                             | Lifecycle jobs, Google Calendar sync and OAuth, health declaration, waitlist matcher, outbox                                                                  | Jobs run on schedule with idempotency tests                                                                              |
| **P6 Migration and cutover**                                                                                                                             | Migration script, rehearsals, runbook, cutover                                                                                                                | Two clean rehearsals, then production cutover                                                                            |

P1 to P3 give the Companion everything it needs for development. P4 is the largest risk and the last thing that touches live customers.

### 12.1 P0 result and schema deviations from §4

Built: Prisma schema (init + invariants migrations applied on Postgres 17), docker-compose (Postgres 5442, Redis 6392, S3 9002; built with MinIO first, replaced in P1b by RustFS because MinIO images are no longer pullable), Zod-validated env, `PrismaService` (pg adapter), problem+json filter, `nestjs-zod` pipe, Swagger at `/docs`, committed `openapi.json`, `health` module, Vitest + SWC, unit and e2e tests, CI workflow, `CLAUDE.md`, `docs/architecture.md`.

Deviations from the §4 table, decided while writing the schema:

- **Table count:** 22 PocketBase collections, minus the merged `audit_log`, plus new `refresh_tokens` and `password_reset_tokens` (auth, P1), gives 23 tables. (Earlier drafts of this plan said 23 collections; the correct count is 22.)
- **Transient attribution columns are gone:** `status_actor`/`status_reason` (appointments), `state_actor`/`state_reason` (conversations) and `stage_actor`/`stage_reason` (projects) were written by callers and cleared by the PocketBase hooks. They become method parameters and land in `StateTransition.actor/reason`.
- `staff.calendar_feed_token` dropped (unique index existed, no reader in `src/`). `emailVisibility`, `verified` token fields and `tokenKey` (PocketBase auth internals) are not carried; `emailVerified` stays.
- `staff.invite_token` becomes `inviteTokenHash` (hashed at rest).
- `state_transitions.entity` loses the unused `invoices` value.
- Money and quote fields are `Int` (whole currency units); `Payment.projectId` is `onDelete: Restrict`, mirroring the old "customer with payment history cannot be deleted".
- `conversations.customer` is unique (one conversation per customer), `customers.phone` is unique, as in PocketBase.
- Two CHECK constraints are `NOT VALID` until the data migration reports offenders (completed appointment needs a price, ordered quote range).
- Not verified yet: `pnpm client:kotlin` (needs a one-time Docker image pull of `openapitools/openapi-generator-cli`).

### 12.2 P1a result

Built and tested (35 e2e + 29 unit): `auth` (bootstrap, login, rotating refresh tokens with reuse detection, logout, password reset, invite verify/accept), `staff` (list, get, invite, resend, edit, set password, delete, last-owner invariant), `MailService` on `@nestjs/mail` with Hebrew RTL invite and reset templates (SMTP when `SMTP_*` is set, log transport otherwise), `AppLinksService`, `/.well-known` files for universal and app links (404 until configured), rate limiting on credential routes, `ApiProblems` documentation of error responses in `openapi.json`.

Decisions taken while porting (differences from the old behavior):

- Invite and reset tokens are hashed at rest. The old list endpoint returned the plain invite token; the new one returns `invitePending` and the link only once, at creation or resend.
- Access tokens carry only the staff id. Role and active flag are read per request, so a demotion or deactivation applies immediately.
- `JWT_REFRESH_SECRET` is not needed (refresh tokens are opaque rows) and was dropped.
- Resending an invite is refused once accepted (409); use a password reset. The old code silently reset `invite_accepted_at`.
- Demoting or deactivating the last owner is now refused, not only deleting.
- A bare invite token no longer reveals "already accepted": the token is cleared on acceptance, so it reads as not found.

Not ported, on purpose (Superseded Logic): `getArtistProfiles`, `saveArtistProfile`, `deleteArtistProfile` (backward-compatible shims over `staff`; profile fields are plain `PATCH /staff/:id`), `inviteStaffMember` (alias of `addStaffMember`), the `hasPassword` heuristic in `getStaffList`, the separate `getWorkingHours`/`saveWorkingHours` (working hours are part of the staff resource), `lib/session.server.ts` and the session cookie (bearer tokens replace it), `suggestArtistsForBot` (returns in P4 as a `StaffService` method).

Verify by hand when the Companion exists: a real SMTP delivery (only the in-memory and log transports were exercised) and a real universal link open on a device.

### 12.3 P1b result

Built and tested (72 e2e including a real S3 round trip, 60 unit): `settings` (studio with logo, AI, policy, project policy), `onboarding` (gaps, complete, checklist), `faq`, `closures` with Hebcal holidays and the booking-gate query, `ObjectStorage` (S3 client, signed links, content-sniffed image uploads), staff avatars, a minimal `NotificationsService`, and `test/db-invariants.e2e-spec.ts`, which tries every database CHECK with writes that bypass the services.

Findings and decisions:

- **The old app overwrote the settings row from `studio.config.ts` on every deploy** (`syncStudioConfigToDb`), so a setting edited in the UI could silently revert at the next deploy. The new server never overwrites settings. Defaults live in the schema and apply only when the row is first created; the migration copies the real values.
- **Fallbacks removed:** the old code read `record.x ?? studioConfig.x` in many places. Columns that always have a value are now `NOT NULL` with a default (`cancellationCutoffHours` 48, `healthDeclarationValidityMonths` 6, `aiTemperature` 0.4, `aiEnabled` false), so consumers never fall back.
- **A bug found by testing the constraints:** the deposit CHECK passed when the amount was NULL (a CHECK accepts NULL). Fixed in migration `fix_deposit_check` with `COALESCE`; the earlier two CHECKs were verified free of the same problem.
- **MinIO is no longer an option:** its container images can no longer be pulled (Docker Hub and Quay both refuse). The code only speaks S3; development and production use RustFS 1.0.6 (Q8, decided).
- Policy merged: the old `saveOnboardingPayments`, `getStudioPolicySettings` and `saveStudioPolicySettings` are one `/settings/policy` resource that also carries the deposit fields.
- `toggleAiEnabled`, `saveAiConfig`, `saveAiInstructions` are one `PATCH /settings/ai`. `ensureSettings` and `syncStudioConfigToDb` are gone (the row is created on first read). The `My Studio` placeholder check is gone (the default name is empty).
- Closures: `PATCH /closures` sets one reason on a group; `POST /closures/batch` replaces the client looping over single creates.

Deferred on purpose:

- To P4 (they depend on the AI and WhatsApp integrations): `getActiveAgentPolicies`, `testAiConnection`, `getWhatsAppSettingsForm`, `testWhatsAppConnection`, `getWhatsAppErrorLog` and the `logWhatsAppError` writer, the model name in AI settings.
- Studio facts that are static code in the old app and not in `Settings` (address, contact email and phone, tagline, `staffNotificationPhone`, `depositNoticeHours`): P4 decides whether they become `Settings` columns (editable) or stay configuration, since the bot prompts use them.
- Backups: dropped (Dokploy).

### 12.4 Parity audit of P1 (2026-11-23)

After P1b the old tests and the old server surface were checked against the new code. Tooling and rules: `docs/parity/README.md` (`pnpm parity`, `mapping.tsv`, `matrix.md`, `tests.tsv`). 178 items of the old server surface are accounted for (54 done, 17 merged, 22 dropped on purpose, 85 pending later phases); the 165 old test files are classified (8 ported, 20 UI tests that belong to the Companion, 2 dropped, 135 pending their phase).

Regressions the old tests revealed, fixed:

- **Health declaration validity is a three-way setting:** `-1` never expires, `0` renew for every appointment, above 0 months. The new API only accepted 1 to 120. Now -1 to 120, with the meaning documented in the DTO and tested.
- **The portfolio link is required:** the old `updateStaffMember` rejected an empty link (the invite and onboarding wizards depend on it). The new API had allowed clearing it, which would reopen an onboarding gap. It can be replaced but not cleared.

Tests ported (99 unit, 78 e2e now): staff, auth, policy, AI and project-policy schemas with their exact messages; project policy resolution and round trip; the validity values; the portfolio rule.

Differences found and accepted (also in `docs/parity/README.md`): no `passwordConfirm` field on the server; `APP_URL` is required with no request-header or localhost fallback; `deleteArtistProfile` is gone (see the row).

Known gap, scheduled: the old staff delete went through the integrity-aware `deleteEntity` with an impact preview; the new one deletes directly with a log row until the `database` module (P3) brings the impact preview back.

### 12.5 P2 result (2026-11-23)

Built and tested (176 unit, 129 e2e): `customers`, `leads`, `conversations` (inbox, thread, seen, the single message writer), `notifications` (full), `devices` (push registration, Web Push delivery), the SSE stream (`/v1/events`) and the in-process `EventsService`. Done with the parity discipline: `pnpm parity` first, old tests ported with the code (phone, sanitization, customer lifecycle, customer search and sort, web push, conversation preview), pure libraries copied unchanged (`common/phone`, `common/text/sanitization`, `customer-lifecycle.rules.ts`).

Re-scheduled to P3 (they depend on the calendar or the pipeline): `getCustomerOverview` (done in P3), `getActiveAppointmentSummary` and `setMessageMediaCategory` (moved on to P4, see §12.6).

Intentional differences (also in the module READMEs and the parity rows):

- **Lists are paged:** customers and notifications use keyset cursors (`limit`, `cursor`), plus `updatedSince` for customers. The old API returned every row. Leads, conversations, staff, FAQ and closures stay unpaged (board or small lists).
- **Notification links are app routes** (`/conversations/:id`) instead of web URLs. Reading, deleting and clearing take an explicit selector; an empty body is refused.
- **`MessagesService.record()` replaces the PocketBase preview hook** and also sets `lastMessageAt`, which each old writer did by hand. It is idempotent on the WhatsApp message id.
- **Device registration is flat** (`platform`, `token`, keys) and covers APNs and FCM tokens; unregistering is by id and only for your own devices (the old one deleted by endpoint for anyone). A device registered again moves to the new owner.
- `botTurnPhase` is `null` when idle (was `''`); conversations carry `customerId`; an unknown conversation id is a 404 (the old API returned an empty list); the thread pages with `before` (a message id) instead of a growing `limit`.
- The old test-environment guards inside `addSystemNotification` and `broadcastWebPushToStaff` are gone: tests fake the push sender.
- Push: Web Push only. APNs and FCM need an Apple developer account and a Firebase project; their devices are stored and counted as skipped.

Data migration additions: canonicalize every customer phone to E.164 and report collisions (the unique index now applies to the canonical form); rewrite notification links (`/dashboard/conversations?chatId=X` to `/conversations/X`, other `/dashboard/...` routes to their app route); `push_subscriptions` become `device_tokens` with platform `web_push` (keep the VAPID keys or every browser must resubscribe); empty `bot_turn_phase` becomes null; `messages.media` files move to storage and become `mediaKey`.

Interim code: none left. (`CustomerLifecycleService` now reads through `ProjectReadService`, P3.)

### 12.6 P3 result (2026-11-23)

Built and tested (232 unit, 195 e2e; lint, typecheck, build, `openapi:check`, parity and the Prisma drift check are green): `appointments`, `projects`, `payments`, `database`, the customer overview, the conversation project chip, and `scheduling` (the shared write rules). Done with the parity discipline: `pnpm parity` first, the P3 helper files added to the script (238 rows now), old tests ported with the code (`docs/parity/tests.tsv`), pure rules copied (`project-stage.rules`, `balance.rules`, `pipeline.rules`, `active-project.rules`, `customer-overview.rules`, `project-position.rules`), data access rewritten.

**Every §6 invariant has a failing-then-passing test:** appointment lifecycle (stamps, log, reschedule, cancelled-by), project assignment (kind/type sync, new project, mismatch, move/split with the customer), project stage (the full funnel and its log, back-moves, re-derive on move and delete), completion price (service check and DB CHECK), deposit ledger mirror, data integrity (customer with active appointments, payment history blocks, waitlist release, Google outbox snapshot, full rollback when the delete fails midway), close-session atomicity and concurrency. Rollback tests use a temporary CHECK constraint as the failpoint instead of the old PocketBase failpoint hook.

**Four dimensions (Full-Spectrum rule):**

- _Client and UX:_ the API is shaped for the Companion: ISO instants (the app formats in the studio timezone), problem+json codes it can switch on (`project_customer_mismatch`, `completion_requires_final_price`, `status_change_not_allowed`, `session_already_closed`, `project_has_active_appointments`, ...), a delete preview with typed blockers for the confirm dialog, `canManage` on the project panel. Customer-facing WhatsApp text is untouched (the price quote is P4). Board columns, card facts, form drafts, status badges, label helpers and the close-session dialog's previews (balance after closing, suggested collection, last-session guess) from the old UI tests are Companion work (`tests.tsv` rows marked `companion`).
- _Business logic and server:_ every write rule runs in one `prisma.$transaction`; appointment rows and the close-session path take `SELECT ... FOR UPDATE` (a row lock replaces the in-process `closeOutLock`, which would not survive a second instance).
- _Database:_ one migration, `completion_price_billable_only` (below). No new tables or columns.
- _External actions:_ none for this phase.

**A P0 mistake found and fixed:** the CHECK `appointments_completed_has_price` (P0) applied to every appointment, but the old rule covers sessions and touch-ups only, so a consultation could not be completed. The corrective migration restricts it to billable kinds (with `COALESCE` for the NULL kind); `test/db-invariants.e2e-spec.ts` covers consultations and both billable kinds.

**Intentional differences** (also in the module READMEs):

- Appointments use `startTime` (ISO) instead of `date` + `timeSlot` interpreted in server-local time. Time-of-day logic (availability, working hours) comes with the bot in P4 and then reads `Settings.timezone`.
- The legacy `deposit_paid` flag is gone: the ledger is the only truth. `depositPaid` is input; `hasDeposit` is read from the ledger. The data migration must backfill a verified deposit for every appointment that had `deposit_paid` and no payment row.
- `healthDeclarationFileUrl` now writes the column that is read (the old update wrote a field that did not exist).
- Creating an appointment as already `completed` needs the price too; the old hook let history "entered after the fact" through. If history must be imported without a price, the migration script writes it with `chargeWaived` or reports it (the CHECK is `NOT VALID`, so existing rows are not re-checked).
- `PATCH /appointments/:id` and the project milestones return the changed resource (the old calls returned `{ ok }` or the id).
- `POST /database/delete` covers customers, appointments and conversations; staff stay on `DELETE /staff/:id` (admin only, last owner kept, P1), and the impact preview covers all four.
- The delete impact is read from the foreign keys at runtime instead of a PocketBase schema reader. `deletion_log` is written in the delete's transaction (the old code wrote it afterwards and ignored failures).
- Project milestone and detail routes return the project panel (`ProjectDetailsDto`).

**Moved on, with the reason:** `sendPriceQuoteToCustomer`, `confirmSlot` (they send WhatsApp messages and move the conversation: P4; the project side, `ProjectsService.recordQuote`, is done and tested), `getActiveAppointmentSummary` and `setMessageMediaCategory` (built on `getActiveAppointmentForBot`: P4), `getStudioAnalytics` (reads the conversation funnel and `tattoo_info`: ported with the state machine, P4), `ensureInquiryProject`/`titleInquiryProject` (bot, P4), Google connections list, disconnect, retry sync and the outbox drain (P5), `auditIntegrity` (a Postgres port of `db:audit`, run by the migration script, P6), `lib/cancellation-policy`, `time-intervals`, `timezone`, `working-hours` (availability math, P4). `lib/stale-reference` is dropped: a missing record is a 404 with a stable code.

**Data migration additions:** backfill verified deposit payments from `deposit_paid` (above); derive `kind` from `type` where it is empty (the old code did the same on read); report completed sessions with no final price and no waiver (the CHECK is `NOT VALID` until they are fixed); set `projects.stageChangedAt` from `stage_changed_at`; migrate `state_transitions` rows for appointments and projects with their `meta` (reschedules) and keep `actor` empty as null.

**Removes (Superseded Logic):** `AppointmentWriter` replaces the PocketBase hooks `appointment-lifecycle`, `projects`, `payments-ledger`, `project-stage` and the appointment part of `data-integrity`, and the transient `status_actor`, `status_reason`, `stage_actor`, `stage_reason` fields; `DatabaseService` replaces `delete-entity`, `relation-schema`, `relation-graph`, `integrity-codes` and `reset-data`; `PaymentsService.closeSession` replaces `closeOutLock`. Nothing in the new server is a compatibility shim.

Verify by hand when the Companion exists: the whole calendar, project panel and close-session flow against a migrated snapshot, and a real delete of a customer with Google-synced appointments once P5 drains the outbox.

### 12.7 P4 progress (started 2026-11-23, in sub-steps; a step is done when its old tests are ported and green)

Done:
- **P4a state machine:** `modules/conversation-state` (`TRANSITIONS` copied as is, `ConversationStateService.transition` in one transaction with row lock, REJECTED rows and staff notification outside the failing transaction, staff overrides marked `meta.override`), inbound routing, state drift and after-cancellation rules with their old tests. **Removes:** `state-machine.ts`, the PocketBase hook `conversation-state`, `audit_log` (merged into `state_transitions`).
- **P4b WhatsApp:** `integrations/whatsapp` (client, parser, types: copied), `modules/whatsapp` (env credentials, gateway, error log, admin diagnostics `GET /whatsapp/settings|error-log`, `POST /whatsapp/test-connection`), the Meta webhook `GET/POST /v1/webhooks/whatsapp` (handshake, signature on the raw body, ingest with per-phone lock, dedup on the WhatsApp id, statuses only move forward, media stored in object storage, receipt / health declaration / reference images linked to the active appointment), BullMQ turn queue with debounce and worker (Redis), Groq transcription, `GET /messages/:id/media` stable link. Test env uses fixed fake credentials (`vitest.config.e2e.ts`).
- **P4c AI engine (done 2026-11-23):** `modules/bot`: `BotTurnService` (ported `runBotTurnInner`: history window, session isolation, double-processing guard, static + dynamic prompt split with cache breakpoint, tool re-gating per step, fact guards, send-time recheck of status and state, classified escalation on failure), `BotToolsFactory` with all bot tools (start_booking, choose_booking_track, send_message, suggest_artists, check_availability, get_available_slots, collect_tattoo_info, confirm_booking_final, request_cancel, request_reschedule, flag_earlier_preference, join_waitlist, answer_faq, record_nps_score, call_staff, resolve_date, send_health_declaration_notice), `BotAppointmentsService` (availability, slots, hold with per-staff lock, cancel), studio runtime config, project prompt context, inquiry project service, turn cancellation. Verified with a scripted model (`test/bot-turn.e2e-spec.ts`: answer, dedup, silence rules, tools, hold, slot taken, takeover during generation, model failure). Intentional differences: the fact guards read `depositPaid` derived from the payments ledger (the `deposit_paid` column is gone); the health-declaration notice no longer falls back to the `HEALTH_DECLARATION_URL` env var (the policy setting is the source; the old `.env` value was empty); Google busy intervals come from `GoogleBusyPort`, a no-op until P5. **Removes:** `runBotTurnInner`, `tools.server.ts` and the PocketBase-bound tool files, `studio-config.server.ts`, `escalation.server.ts`, `turn-cancellation.server.ts`.
- **P4c-1 pure bot logic:** prompts, history, Hebrew date resolution, fact guards, booking scope, time/timezone/working-hours/cancellation/clock libs, price-quote message and finance wording, with the old tests (498 unit tests green).

Intentional differences (P4):
- Media links on appointments (`paymentReceiptUrl`, `referenceImages`, `healthDeclarationUrl`) hold `/v1/messages/{id}/media`, a stable authenticated redirect, instead of a PocketBase file URL.
- The webhook URL gains the `/v1` prefix: Meta must be pointed at the new URL at cutover (P6).
- `TZ=Asia/Jerusalem` stays: copied date logic computes in the process zone (old FLOW-1). Cleanup after the migration: pass the studio zone explicitly.

- **P4d staff conversation actions (done 2026-11-23):** `modules/conversation-actions` (five services of at most 250 lines: messages and takeover, booking actions, health declaration, summary and media tagging, templates; plus `QuoteActionsService` for the price quote and `confirmSlot`). 34 e2e tests. Intentional differences: the deposit is recorded through the payments ledger (`depositPaid` option of `AppointmentWriter.update`, no flag column); the quote and every staff send map WhatsApp failures to `whatsapp_window_closed` (409) or `whatsapp_send_failed` (502); a deposit confirmation on a closed window changes nothing (the old code confirmed the appointment first); the day name in the health-confirmation text no longer reads "יום יום ג׳".

- **P4e analytics (done 2026-11-24):** `modules/analytics`, `GET /analytics/studio?timeRange=` (an artist sees only their own appointments). The maths is `buildStudioAnalytics`, a pure function copied from `analytics-core.server.ts` and split over two files; `AnalyticsService` only loads rows. Deposits come from the verified ledger payments, not a flag. **Removes:** `analytics-core.server.ts`, `getStudioAnalytics`, the style detector moved to `tattoo-styles.ts`.
- **P4f staff assistant (done 2026-11-24):** `modules/assistant`, see §12.8.

- **P4g (done 2026-11-24):** `GET /settings/ai/active-policies` and `POST /settings/ai/test-connection` (admin, a real model call, 502 `ai_connection_failed`), in the bot module because they need the agent config and the model. The old bot calendar tests are ported as e2e against Postgres: `bot-appointments`, `bot-calendar-policy` (cutoff 0, blank artist names, hold replacement, multi-appointment choice, the 48 h and 168 h cancellation tiers, split shifts), `bot-security` (deposit enforcement from the ledger, tools re-checking facts, media scoping), `sketch-consultation`.
- **Dropped on purpose:** the heuristic that healed an appointment with no `type` (description says "סקיצה" or a short duration) into a sketch. `type` is never empty now. **P6 must infer `type` for old rows with an empty one** using the old rule (`detectSketch` in the old `appointments.server`), or they migrate as tattoos.

- **P4h calendar and conversation in step (done 2026-11-24):** the three TODOs where the calendar wrote without the funnel following are done. `ConversationAdvanceService` (what happens once an appointment is over: a finished consultation hands the conversation back to the bot, a finished session waits for the next one or ends the funnel with its project, a no-show closes only the conversation waiting for exactly that appointment) and `ConversationReconciler` (`plan` for the lifecycle tick, `reconcileCustomer` right after staff change the calendar: no grace period, no notification, never throws, `apply` with the "מצב השיחה תוקן אוטומטית" notification) live in `conversation-state`. `AppointmentsService.create|update` and `PaymentsService.closeSession` call them; `ConversationFactsLoader` is shared with the inbound routing. 17 e2e tests, through the real endpoints.
- **Bug found by the port and fixed:** `SettingsService.get` used `findUnique` on a boolean unique column. Prisma batches `findUnique` calls of one tick into a query with `in`, which a boolean cannot take, so two parallel settings reads (`Promise.all`) failed. The bot's project context (a parallel read) silently came back empty in production-like conditions. Now `findFirst`, with a regression test.

- **P5a waitlist wiring and lifecycle (done 2026-11-24).** `FreedSlotRelay` (global, `scheduling/`): a cancelled appointment (calendar or bot, a replaced hold included) tells whoever listens; `WaitlistMatcherService` registers on start, so the matcher is connected without a module cycle, and a listener failing never fails the cancellation. `modules/lifecycle`: reminders (3 days, 1 day), healing check, stalled-conversation nudge, project feedback (NPS or review links), consultation follow-up, stalled projects lost, the daily staff digest, auto-complete of past consultations, release of holds older than 48 h, and the reconciler last. Messages are queued (`LifecycleQueue`, BullMQ, one job per trigger and target) and sent by `LifecycleWorker` under the conversation lock; the trigger is marked only after the send, so a failed job is picked up by the next tick. A closed 24 h window falls back to the approved template (and tells staff when there is none). The tick repeats every 15 minutes (a BullMQ job scheduler), plus `POST /lifecycle/tick?dryRun=true&now=` for admins, which returns the plan. 27 e2e tests. **Removes:** `lifecycle-runner.ts` (setInterval and the `DISABLE_LIFECYCLE_RUNNER` flags), `lifecycle-service.ts`, `project-lifecycle.server.ts`, `lifecycle-simulation.ts` (the dry-run endpoint replaces it), the `internal.lifecycle-tick` route and `PB_HOOK_SECRET`, the lifecycle branch of the old turn worker. Differences: the queue is its own (`lifecycle-message`), job ids use `-` (BullMQ forbids `:`), a Meta test-number error (131030) counts as handled as before.
- **P5b Google Calendar, outbox, health-declaration webhook (done 2026-11-24).**
  - `modules/google-calendar`: per-artist OAuth with tokens **encrypted at rest** (AES-256-GCM, `ENCRYPTION_KEY`, `common/crypto/secret-box.ts`). `POST /staff/:id/google-calendar/connect` returns the consent URL (a browser redirect cannot carry a bearer token); `GET /google-calendar/oauth/callback` (public) checks a **signed, 15-minute state** (the old state was unsigned: anyone could link their Google to another artist), stores the tokens, pushes everything confirmed, and redirects to `APP_URL/settings/google-calendar?status=connected|error`. `GET /google-calendar/connections`, `DELETE /staff/:id/google-calendar` (events leave the calendar, the grant is revoked), `POST /appointments/:id/google-sync` (retry). All network calls are in `GoogleCalendarApi`, replaced by a fake in tests; the access token refresh is single-flight per artist.
  - **Sync rule:** a confirmed appointment with an artist whose deposit is settled **or not required** becomes an event; anything else removes it. Called after create, update, cancel, deposit confirmation, manual confirm, quote and confirm-slot, the bot's confirmation and a free sketch's declaration. A failure marks `push_failed` and tells staff, never fails the change. `GoogleBusyService` implements `GoogleBusyPort` (the artist's personal events block slots; own events and free or cancelled ones do not; any failure reads as "nothing busy").
  - `modules/outbox`: `OutboxService` (handlers by kind, backoff 1 min to 1 h, 8 attempts, one drain at a time), `OutboxRunner` every minute, and a drain right after a delete; Google registers `gcal_delete_event`.
  - `modules/health-declaration`: `GET|POST /webhooks/health-declaration` (secret in `x-webhook-secret`, `x-health-webhook-secret` or Bearer; **required in production**, the old code let everything in when unset). Same flow and wording as before: a conversation waiting for the declaration moves on (free sketch booked, else deposit) with the messages on WhatsApp, a closed window alerts staff, any other state sends the customer nothing.
  - 32 e2e tests; the whole suite 612 unit and 494 e2e.
  - Differences: free consultations (no deposit) are pushed to Google (the old `deposit_paid` flag kept them out); **time blocks are not pushed to Google** (the old customer-less appointments were; decide with the Companion whether artists want them there); the popup-and-`postMessage` result page is a redirect. **Setup (user):** register `https://<api>/v1/google-calendar/oauth/callback` as a redirect URI in Google Cloud Console and set `GOOGLE_OAUTH_REDIRECT_URI` to it; until then connect answers 503 `google_not_configured`. Set `HEALTH_DECLARATION_WEBHOOK_SECRET` in Dokploy and in the form script.
  - **Removes:** `google-auth.server.ts`, `google-sync.server.ts`, the two Google routes, `useGoogleCalendarOAuth` hooks (Companion), `integration-outbox.server.ts`, `health-service.ts` and its route, the `credentials` PocketBase collection (data moves in P6, tokens re-encrypted), the legacy `GOOGLE_CLIENT_*` aliases.

P5 is done. What is left is P6, the migration script and the cutover.

### 12.8 The staff assistant (P4f, 2026-11-24)

What it is: a chat per staff member where the model reads studio data and **proposes** changes; nothing is written until the person approves the card. Endpoints under `/v1/assistant`: `GET|POST /conversations`, `GET /conversations/pending-actions-count`, `GET|DELETE /conversations/:id`, `POST /conversations/:id/messages|read`, `POST /actions/:id/approve|cancel|undo`, `PATCH /actions/:id`.

Structure: ten tool sets (`tools/*`), each a class with `build(ctx)` (the tools the model sees) and `commit(name, args, actor)` (the only place a write tool mutates). `AssistantToolRegistry` is the single chokepoint: it merges the tools, answers `requiresApproval` and dispatches `commit`. Write tools only push a proposal; `AssistantAgentService` turns the proposals into `pending` actions after the model finishes. Approval commits go through the same services the Companion uses (`AppointmentsService`, `PaymentsService.closeSession`, `ProjectsService`, `CustomerMessaging`), **as the person who approved**, so the assistant can never do what that role could not. 80 e2e tests, 553 unit tests green overall.

Intentional differences from the old server:
- **Actor.** The old commits ran as a fake `mcp_assistant` admin; now they run as the approving staff member (an artist cannot complete somebody else's project through the chat).
- **Ownership.** Approve, cancel, undo and edit check that the action belongs to one of the caller's own chats (old: any session could act on any action id). Someone else's action reads as 404.
- **Locking.** Approval flips `pending|editing` to `executing` with a conditional update, so a double tap or two tabs run the change once; two sends into one chat queue instead of interleaving. A failed change puts the action back to `pending` and the problem (422 `action_failed`) carries the tool's Hebrew message. A model failure is a 502 `assistant_model_failed`.
- **Ledger only.** `deposit_paid` is gone, so "deposit paid" means a verified deposit payment; the old fall-backs to the appointments table when the ledger is empty are dropped (no legacy data to fall back to).
- **`list_conversations` status filter** now uses the real statuses (`bot_active|escalated|staff_handling|closed`); the old enum named values that never existed, so filtering by them found nothing.
- **Phone search** in `search_projects` matches however the number is written (`050…`, `+972 50…`), because phones are canonical E.164 now.
- **Pruning** keeps the latest 30 chats and never drops a chat nobody wrote in yet (old sort put it last, so the newest empty chat could be the one deleted).
- **Undo** is unchanged: it marks the action cancelled, there is no inverse mutation.
- **`block_artist_time` through a new table (decided 2026-11-24).** The old tool stored a customer-less appointment, which the schema (`appointments.customerId` required) cannot hold. Blocks now live in `time_blocks` (`modules/time-blocks`: `GET|POST /time-blocks`, `DELETE /time-blocks/:id`; admins manage all, an artist their own), may span days, and availability reads them (bot, `find_free_slots`, manual-booking checks). A block never moves appointments; the response and the tool message say how many are inside. **P6:** the old studio blocks (appointments with `customer_name_override` 'סטודיו Inkmind (חסימת זמן)' and a '[חסימת זמן]' description) migrate into `time_blocks`, not into appointments.
- **P5:** the call from the cancel and delete flows to `WaitlistMatcherService.matchFreedSlot` (and cancelling the entries of a cancelled appointment's customer) is wired in P5 with the Google sync, in the spots `AppointmentsService` marks. The matcher itself, its tools and the `offer_waitlist_slot` commit are done and tested.
- **Left to the Companion:** the labels for action and tool-call cards (`McpActionCard`, `McpToolCallCard`); the old test that checked them is replaced by "every write tool has a commit handler".

**Removes:** `features/mcp-assistant/server/*` (agent, approval, conversations, prompts, tool servers, matcher), the PocketBase collections `mcp_conversations`, `mcp_messages`, `mcp_actions` (data moves in P6), the fake `mcp_assistant` actor.

## 13. Work outside the code (user actions)

| Where                      | Action                                                                                                                                                                                                                                                                                                                                                                           |
| -------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Dokploy                    | Create Postgres and Redis (or use existing Redis), and the RustFS storage service (runbook in `docs/runbooks/dokploy-storage.md`), plus an off-box backup target for both Postgres dumps and the file bucket, `api` service, domain. Add an S3 destination and a scheduled backup for the Postgres service (cron + backups-to-keep), and **run one test restore** before cutover |
| Meta WhatsApp Cloud API    | Change webhook callback URL and verify token at cutover. `WHATSAPP_APP_SECRET` unchanged                                                                                                                                                                                                                                                                                         |
| Google Cloud Console       | Add new OAuth redirect URI for the new API host                                                                                                                                                                                                                                                                                                                                  |
| Apple / Firebase           | APNs key for the native iOS Companion bundle id, FCM project and service account for Android                                                                                                                                                                                                                                                                                     |
| `.env`                     | Full old-to-new mapping in `docs/env-mapping.md`. New: `DATABASE_URL`, `JWT_SECRET`, `S3_*`, `ENCRYPTION_KEY`, `FCM_*`, `APNS_*`. Existing: `ANTHROPIC_API_KEY`, `GROQ_API_KEY`, `WHATSAPP_*`, `GOOGLE_*`, `VAPID_*`, `REDIS_URL`, `TZ`, `SMTP_*`, `APP_URL`                                                                                                                                                 |
| DNS                        | `api.<domain>` to the VPS; one Companion host for app links and the web target                                                                                                                                                                                                                                                                                                   |
| Apple / Android link files | Bundle id + Apple team id for `apple-app-site-association`, package name + signing SHA-256 for `assetlinks.json` (needed before P1)                                                                                                                                                                                                                                              |

## 14. Companion-facing UX requirements for the API

- Every list endpoint returns cursor pagination and an `updatedAt` so the app can cache offline and refetch deltas (`?updatedSince=`).
- Mutations are idempotent where a mobile retry is likely (message send, appointment confirm) via an `Idempotency-Key` header.
- Error `code` values are stable machine strings, with Hebrew `title` strings only where the app shows them directly.
- WhatsApp customer-facing text (bot phrasing, templates, artist-privacy rules) is unchanged by this migration.

## 15. Decisions and open questions

Decided:

- **Backups:** Dokploy scheduled dumps, no in-app UI (see §3.1 for the limits).
- **Repo layout:** `server/` stays its own git repo.
- **Ids:** PocketBase ids are kept for migrated rows; new rows use cuid2.
- **`audit_log`:** verified and merged into `state_transitions` (§4.1).
- **Mail:** `@nestjs/mail` behind our own `MailService`.

- **Q6 Invite and reset links:** they open **inside the Companion app** (the app is the product). Links are HTTPS universal links (iOS) and app links (Android) on one Companion host, e.g. `https://<companion-host>/invite?token=...` and `/reset-password?token=...`. If the app is not installed, the same URL opens the Companion web target (Wasm), which handles the same routes. The server only builds the URL from `APP_URL`; it never serves a UI. Requirements:
  - Server: `GET /.well-known/apple-app-site-association` and `/.well-known/assetlinks.json` served by the Companion web host (or the API host, if that is the link host), with the exact bundle id, team id and signing certificate SHA-256.
  - Invite and reset tokens are opaque, single use, hashed at rest, and the API exposes `POST /auth/invite/verify`, `/auth/invite/accept`, `/auth/password-reset/confirm` for the app to call after it parses the link.
  - Companion: route table for `/invite` and `/reset-password`, handled on cold start and while running.
  - Mail templates keep a plain-text fallback with the full URL.
- **Q7 Point-in-time recovery:** a restore point per dump interval is acceptable. No WAL archiving in scope. Revisit if the studio's data volume or risk changes.

Still open: nothing blocking P0. The Companion host name, bundle ids and Android signing key are needed before P1 (they feed the link files).

- **Q8 Production object storage: decided, self-hosted RustFS on Dokploy** (the user's choice, 2026-11-22). Consequences recorded in the runbook: always set credentials (RustFS has a built-in default), two endpoints (`S3_ENDPOINT` private, `S3_PUBLIC_ENDPOINT` public, because signed links are bound to the address they were signed for), expose only the S3 port, and the file bucket needs an off-box backup, since Dokploy's database backups do not cover it.
