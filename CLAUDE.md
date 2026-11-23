# Inkmind Server

Single-tenant tattoo studio API: WhatsApp conversations with an AI booking bot (human in the loop), appointments and projects, payments ledger, Google Calendar sync, studio settings. Consumed by the Kotlin Multiplatform Companion app (`../shared`, `../androidApp`, `../iosApp`, `../webApp`). It replaces the old TanStack Start + PocketBase app in `~/Projects/InkmindHITM`, which stays live until cutover.

Read `docs/migration-plan.md` first: it maps every old collection, server function and PocketBase hook to its place here, and lists what is deliberately not ported.

## Stack
NestJS 12 (ESM, `nodenext`, relative imports end in `.js`) · PostgreSQL 17 · Prisma 7 (driver adapter `pg`) · Zod 4 + `nestjs-zod` · `@nestjs/swagger` · Redis/BullMQ (jobs, from P2) · S3-compatible storage (RustFS, self-hosted) · Vitest + SWC.

## Commands
- `pnpm db:up` start Postgres, Redis and an S3-compatible store (RustFS, same as production) in Docker. Postgres **5442**, Redis **6392**, S3 **9002** (console 9003).
- `pnpm start:dev` run with watch on `PORT` (3000). Swagger UI at `/docs`, API under `/v1`.
- `pnpm test` unit tests (no database). `pnpm test:e2e` end to end (add `RUN_S3_TESTS=1` to include the real S3 client test) through HTTP against a separate `inkmind_test` database on the compose Postgres (created and migrated automatically, truncated before each test), with mail captured in memory.
- `pnpm typecheck` · `pnpm lint` (oxlint) · `pnpm format` (prettier).
- `pnpm db:migrate` create and apply a migration after editing a file in `prisma/schema/` (also run `pnpm db:generate` if the client looks stale). `pnpm db:studio` to browse data.
- `pnpm openapi:export` rebuild and rewrite `openapi.json`. **Commit it with any controller or DTO change**; CI fails on a stale file (`pnpm openapi:check`).
- `pnpm client:kotlin` generate the Kotlin client from `openapi.json` into `build/kotlin-client` (needs Docker).

## Layout
```
prisma/schema/            database schema, one file per domain (see map below); snake_case tables, camelCase columns
prisma/migrations/        generated SQL + hand-written invariants migration
openapi.json              generated contract, committed
src/common/               guards, filters (problem+json), decorators, time, locks, shared AI helpers (history, model defaults)
src/infra/                config (Zod env), prisma, later redis, storage, mail
src/integrations/         third-party clients (whatsapp, groq, hebcal); the bot's AI engine is src/modules/bot/ai
src/modules/<domain>/     controller, service, dto (Zod), events, *.spec.ts, README.md (read it first)
test/                     e2e tests (*.e2e-spec.ts)
docs/                     architecture.md, migration-plan.md
```
Read `docs/architecture.md` before adding a module.

### Modules built so far
`health`, `auth` (sessions, invite, reset, default-deny guards), `staff` (incl. avatars), `settings` (studio, AI, policy, project policy), `onboarding`, `faq`, `closures` (with Hebcal), `customers`, `leads`, `conversations` (inbox, thread, the single message writer), `notifications`, `devices` (push), `events` (SSE), `well-known` (universal/app link files), `appointments`, `projects`, `payments`, `database` (integrity-aware delete) and `scheduling` (the shared write rules of the three). Infrastructure: `infra/storage` (S3). Each has a README with its rules; read it before changing the module.

### Schema map (`prisma/schema/`)
Prisma merges every `*.prisma` file in the folder; models and enums reference each other across files. Enums live next to the model that owns them. A new model goes in the file of its domain (or a new file named after the module).

| File | Models |
|---|---|
| `base.prisma` | generator, datasource, conventions |
| `identity.prisma` | Staff, RefreshToken, PasswordResetToken, GoogleCredential, DeviceToken |
| `customers.prisma` | Customer |
| `conversations.prisma` | Conversation, Message |
| `appointments.prisma` | Appointment, WaitlistEntry |
| `projects.prisma` | Project |
| `payments.prisma` | Payment |
| `history.prisma` | StateTransition |
| `studio.prisma` | Settings, StudioClosure, Faq |
| `notifications.prisma` | Notification |
| `operations.prisma` | OutboxEvent, DeletionLog, WhatsappErrorLog |
| `assistant.prisma` | McpConversation, McpMessage, McpAction |

## Rules
- **Zod at every boundary.** DTOs are `createZodDto(schema)`; the same schema validates input, types the code and produces OpenAPI. No `class-validator`. Zero `any`.
- **Controllers are thin:** validate, call one service method, return. No Prisma in controllers. Files stay near 250 lines; split by responsibility.
- **Errors** are `application/problem+json` with a stable machine `code` (see `src/common/filters/problem-details.filter.ts`). Throw `domainError(status, code, hebrewMessage)` from `src/common/errors`; do not hand-build error bodies.
- **Every route is protected** by the global `JwtAuthGuard` unless marked `@Public()`. Use `@AdminOnly()` / `@Roles()` for role limits and `@CurrentUser()` for the caller. Add `@ApiBearerAuth()` on protected controllers and `@ApiProblems(...)` for the error responses a route can return, so the generated client knows them.
- **Env access only through `ConfigService<Env, true>`**; add new variables to `src/infra/config/env.schema.ts` and `.env.example` together.
- **Timestamps are UTC** `timestamptz`; the studio timezone lives in `Settings.timezone`. Money is whole currency units (`Int`).
- **JSON columns** are read and written only through a Zod schema.
- **No fallbacks for settings.** A value that always exists is `NOT NULL` with a schema default; do not write `row.x ?? hardcoded`. Settings are never overwritten at startup.
- **A CHECK accepts NULL.** Write constraints with `COALESCE` and test the NULL case (`test/db-invariants.e2e-spec.ts`).

## Invariants (single writer each)
These were PocketBase hooks. Each now lives in one service, runs inside `prisma.$transaction`, and is covered by a test. Never write these columns from anywhere else.
- `Conversation.state` → `ConversationStateMachine.transition()` only; writes `StateTransition` (APPLIED, or REJECTED outside the transaction).
- `Appointment.status`, its stamps (`confirmedAt`, `completedAt`, `cancelledAt`, `cancelledBy`), the reschedule log, the project of an appointment and the deposit ledger mirror → `AppointmentWriter` (appointments are created, changed and deleted only through it, inside `writer.transaction`, which publishes one `appointment.changed` event after the commit for Google, the conversation, the waitlist and the SSE stream).
- `Project.stage` is derived by `ProjectStageService`; nobody sets it directly.
- A completed session or touch-up needs `finalPrice` or `chargeWaived` (also a DB CHECK; consultations are exempt). Payments are voided, never deleted. A session completes only through `PaymentsService.closeSession`.
- Deleting a customer with active appointments is rejected (`DatabaseService`, checked again inside the transaction); a delete runs the appointment rules (waitlist release, Google outbox row) for every appointment it removes. Demoting, deactivating or deleting the last active owner is rejected (`StaffService`, row-locked; implemented and tested).
See `docs/migration-plan.md` §6.

## Parity with the old app (read `docs/parity/README.md`)
The old repo (`../../InkmindHITM`, read only) is the specification. Before a phase: `pnpm parity` must pass (nothing in the old server surface without a status). While porting: port the old tests with the code (`docs/parity/tests.tsv`), copy pure logic instead of rewriting it, and record every intentional difference in the module README and `docs/migration-plan.md`.

## Working agreements
- **Superseded Logic:** a change that makes old code obsolete deletes it in the same commit (find callers with `grep -rw`). Plan items list what they remove.
- **Single tenant:** one deployment is one studio. No studio id columns.
- **Direct disk writes:** apply changes to files directly, verify with `pnpm typecheck && pnpm test && pnpm test:e2e`.
- Customer-facing WhatsApp text is Hebrew; keep prompts and templates verbatim when porting.
- Node 24 LTS is the supported runtime (`.nvmrc`); Prisma does not list Node 26 yet (it works locally with a warning).

## Gotchas
- Nest dependency injection needs decorator metadata. Vitest uses SWC for that (`vitest.config.ts`). `tsx` does **not** emit it, so never start the app or an Nest script with `tsx`; build first (`nest build`, then `node dist/...`). `tsx` is only for scripts without DI, such as the Prisma seed.
- **Vitest hides ES-module import mistakes.** Its SWC transform accepts a default import of a package that only has named exports (it happened with `web-push` 4); plain Node rejects it at startup. `pnpm openapi:check` loads the compiled app in Node, so CI catches it; run `pnpm build && pnpm openapi:check` after adding a dependency.
- `prisma generate` writes to `src/generated` (git-ignored) and runs on `pnpm install`.
- `pnpm-workspace.yaml` allow-lists packages whose build scripts may run (`prisma`, `@prisma/engines`, `@swc/core`, `esbuild`).
- `nestjs-zod` 5.6 declares peers for Nest 10/11 and swagger up to 11; it works with Nest 12 / swagger 12 (verified by `openapi.json` output and the e2e test). Re-check on upgrades.
