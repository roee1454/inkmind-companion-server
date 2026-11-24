# Inkmind Server

Single-tenant tattoo studio API: WhatsApp conversations with an AI booking bot (human in the loop), appointments and projects, payments ledger, Google Calendar sync, studio settings. Consumed by the Kotlin Multiplatform Companion app (`../shared`, `../androidApp`, `../iosApp`, `../webApp`). It replaces the old TanStack Start + PocketBase app in `~/Projects/InkmindHITM`, which stays live until cutover.

## Primary documentation
Read these first. They are the source of truth for structure and rules; where anything below or in an older doc disagrees, they win. For what exists today, the code wins.
- `docs/refactor/README.md`: the target structure (layers, module tiers), what is wrong today, and the order of work.
- `docs/refactor/rulebook.md`: the rules for new code and the check that enforces each one, plus the "where does new code go" test.
- `docs/refactor/modules/<area>-<name>.md`: one page per module, today vs proposed. Read the page before changing a module.
- `docs/refactor/behavior-changes.md`: every change in behavior, schema, route or timing (`BC-xxx`). Never apply one whose status is not `approved`.
- `docs/adr/`: decisions that are hard to reverse and surprising without context.
- `GLOSSARY.md`: the domain words (bot, assistant, lead, hold, appointment kinds). Use them exactly and do not invent synonyms.

**Status: the spec was approved on 2026-11-24 and is being implemented** in the order given in `docs/refactor/README.md`: one commit per group, the full gate green before each, and a stop for the owner's review after each. `BC-001` to `BC-006` are approved; `BC-007` and `BC-008` are deferred and must not be implemented. Do not restructure a module before its turn in that order. When writing new code, follow the rulebook where it can be followed without moving existing code.

**Not authoritative:** `docs/architecture.md`, `docs/migration-plan.md`, `docs/state-machines.md`, `docs/env-mapping.md`, `docs/parity/`, `docs/runbooks/` and the per-module `README.md` files describe the migration from the old app. Use them only as background. The `pragmatic-refactor` skill is superseded by the spec above and is to be deleted; do not use it.

## Stack
NestJS 12 (ESM, `nodenext`, relative imports end in `.js`) · PostgreSQL 17 · Prisma 7 (driver adapter `pg`) · Zod 4 + `nestjs-zod` · `@nestjs/swagger` · Redis/BullMQ (jobs, from P2) · S3-compatible storage (RustFS, self-hosted) · Vitest + SWC.

## Commands
- `pnpm db:up` start Postgres, Redis and an S3-compatible store (RustFS, same as production) in Docker. Postgres **5442**, Redis **6392**, S3 **9002** (console 9003).
- `pnpm start:dev` run with watch on `PORT` (3000). Swagger UI at `/docs`, API under `/v1`.
- `pnpm test` unit tests (no database). `pnpm test:e2e` end to end (add `RUN_S3_TESTS=1` to include the real S3 client test) through HTTP against a separate `inkmind_test` database on the compose Postgres (created and migrated automatically, truncated before each test), with mail captured in memory.
- `pnpm typecheck` · `pnpm lint` (oxlint) · `pnpm format` (prettier).
- `pnpm verify` the full gate, the definition of done (needs `pnpm db:up` for e2e). `pnpm verify:quick` skips e2e and the OpenAPI steps: inner loop only. `--allow-openapi-change` is for a commit with an approved BC.
- `pnpm check:deps` (dependency-cruiser: layers, tiers, cycles, pure `*.rules.ts`) and `pnpm check:structure` (one writer per table, role suffixes, entry points, size, ticket codes) run alone. `node scripts/check-structure.mjs --measure` compares the code with `docs/refactor/README.md`. Code outside `platform/`, `domain/` and `flows/` gets warnings until it is moved.
- `pnpm db:migrate` create and apply a migration after editing a file in `prisma/schema/` (also run `pnpm db:generate` if the client looks stale). `pnpm db:studio` to browse data.
- `pnpm openapi:export` rebuild and rewrite `openapi.json`. **Commit it with any controller or DTO change**; CI fails on a stale file (`pnpm openapi:check`).
- `pnpm client:kotlin` generate the Kotlin client from `openapi.json` into `build/kotlin-client` (needs Docker).

## Layout
```
prisma/schema/            database schema, one file per domain (see map below); snake_case tables, camelCase columns
prisma/migrations/        generated SQL + hand-written invariants migration
openapi.json              generated contract, committed
src/domain/              moved so far: closures, faq, time-blocks, waitlist, staff, notifications (with devices), settings, conversations (with the state machine), auth, whatsapp, projects, customers, payments, appointments, views (project chip, customer overview, leads, analytics); tier table in docs/refactor/README.md
src/platform/            prisma (and the `Tx` type), config (Zod env), storage, mail, links, events (SSE bus and the typed event bus), outbox, history (the only writer of state transitions and the deletion log), health, well-known, and `common/` (auth guards, problem+json filter, errors, time, crypto, phone, text, pagination)
src/flows/               moved so far: google-sync, onboarding, data-deletion, health-declaration, lifecycle, whatsapp-webhook; the rest still in src/modules/ below
src/integrations/        vendor clients: whatsapp, anthropic, google-calendar, hebcal, audio (Groq), web-push; `ai/` is bot logic still to be dissolved into flows/bot
src/modules/<domain>/     controller, service, dto (Zod), events, *.spec.ts, README.md (legacy, to be deleted)
test/                     e2e tests (*.e2e-spec.ts)
docs/refactor/, docs/adr/ the primary documentation (see above); other files in docs/ are legacy
```
This is today's layout. The target layout (`platform/`, `integrations/`, `domain/`, `flows/`) is in `docs/refactor/README.md`. Before adding a module or a file, apply the "where does new code go" test in `docs/refactor/rulebook.md`.

### Still in `src/modules/` (today's layout)
`bot`, `assistant`, `conversation-actions` and `conversation-turns` (its worker, queue and the message.received listener). Their READMEs describe today's behavior and are scheduled for deletion; the page for each module in `docs/refactor/modules/` is the one to read before changing it.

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
- **Entry points are thin** (controllers, AI tools, webhooks, workers, jobs): validate, call domain services, format the output. No Prisma, no business rules (rulebook 10). Files: 300 lines warns, 500 fails; split by responsibility (rulebook 14).
- **Errors** are `application/problem+json` with a stable machine `code` (see `src/platform/common/filters/problem-details.filter.ts`). Throw `domainError(status, code, hebrewMessage)` from `src/platform/common/errors`; do not hand-build error bodies.
- **Every route is protected** by the global `JwtAuthGuard` unless marked `@Public()`. Use `@AdminOnly()` / `@Roles()` for role limits and `@CurrentUser()` for the caller. Add `@ApiBearerAuth()` on protected controllers and `@ApiProblems(...)` for the error responses a route can return, so the generated client knows them.
- **Env access only through `ConfigService<Env, true>`**; add new variables to `src/platform/config/env.schema.ts` and `.env.example` together.
- **Timestamps are UTC** `timestamptz`; the studio timezone lives in `Settings.timezone`. Money is whole currency units (`Int`).
- **JSON columns** are read and written only through a Zod schema.
- **No fallbacks for settings.** A value that always exists is `NOT NULL` with a schema default; do not write `row.x ?? hardcoded`. Settings are never overwritten at startup.
- **A CHECK accepts NULL.** Write constraints with `COALESCE` and test the NULL case (`test/db-invariants.e2e-spec.ts`).

## Invariants (single writer each)
The rulebook makes this universal: every table has one owning module and only it writes the table (rule 6). The list below is today's set, with today's class names; owners and names change as `docs/refactor/modules/` is applied. Each lives in one service, runs inside `prisma.$transaction`, and is covered by a test. Never write these columns from anywhere else.
- `Conversation.state` → `ConversationStateMachine.transition()` only; writes `StateTransition` (APPLIED, or REJECTED outside the transaction).
- `Appointment.status`, its stamps (`confirmedAt`, `completedAt`, `cancelledAt`, `cancelledBy`), the reschedule log, the project of an appointment and the deposit ledger mirror → `AppointmentWriter` (appointments are created, changed and deleted only through it; after the commit the caller runs `announceChanged`, and `announceFreed` for a cancel).
- `Project.stage` is derived by `ProjectStageService`; nobody sets it directly.
- A completed session or touch-up needs `finalPrice` or `chargeWaived` (also a DB CHECK; consultations are exempt). Payments are voided, never deleted. A session completes only through `PaymentsService.closeSession`.
- Deleting a customer with active appointments is rejected (`DatabaseService`, checked again inside the transaction); a delete runs the appointment rules (waitlist release, Google outbox row) for every appointment it removes. Demoting, deactivating or deleting the last active owner is rejected (`StaffService`, row-locked; implemented and tested).
## Parity with the old app (legacy migration process)
This was the process for porting from the old app (`../../InkmindHITM`, read only, `docs/parity/`, `pnpm parity`). The refactor spec does not depend on it, and the code is the source of truth for what exists. Ask the owner before relying on the old repo or on parity status. Intentional differences are now recorded as `BC-xxx` entries in `docs/refactor/behavior-changes.md`, not in module READMEs.

## Working agreements
- **Superseded Logic:** a change that makes old code obsolete deletes it in the same commit (find callers with `grep -rw`). Plan items list what they remove.
- **Single tenant:** one deployment is one studio. No studio id columns.
- **Direct disk writes:** apply changes to files directly. "Done" means the full gate (rulebook 21): `pnpm verify`.
- **Tests:** in a refactor commit a test file changes only imports and paths, never an assertion (rulebook 19). A behavior change ships with its test change and a `BC-xxx` entry (rulebook 20).
- **Comments:** only the non-obvious why; no narration, no ticket codes from the old repo (rulebook 16).
- Customer-facing WhatsApp text is Hebrew; keep prompts and templates verbatim when porting.
- Node 24 LTS is the supported runtime (`.nvmrc`); Prisma does not list Node 26 yet (it works locally with a warning).

## Gotchas
- Nest dependency injection needs decorator metadata. Vitest uses SWC for that (`vitest.config.ts`). `tsx` does **not** emit it, so never start the app or an Nest script with `tsx`; build first (`nest build`, then `node dist/...`). `tsx` is only for scripts without DI, such as the Prisma seed.
- **Vitest hides ES-module import mistakes.** Its SWC transform accepts a default import of a package that only has named exports (it happened with `web-push` 4); plain Node rejects it at startup. `pnpm openapi:check` loads the compiled app in Node, so CI catches it; run `pnpm build && pnpm openapi:check` after adding a dependency.
- `prisma generate` writes to `src/generated` (git-ignored) and runs on `pnpm install`.
- `pnpm-workspace.yaml` allow-lists packages whose build scripts may run (`prisma`, `@prisma/engines`, `@swc/core`, `esbuild`).
- `nestjs-zod` 5.6 declares peers for Nest 10/11 and swagger up to 11; it works with Nest 12 / swagger 12 (verified by `openapi.json` output and the e2e test). Re-check on upgrades.
