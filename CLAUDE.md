# Inkmind Server

Single-tenant tattoo studio API: WhatsApp conversations with an AI booking bot (human in the loop), appointments and projects, payments ledger, Google Calendar sync, studio settings. Consumed by the Flutter Companion app (`../companion`). One deployment is one studio: no studio id columns.

## Where things are written down
- `docs/refactor/README.md`: the structure (`platform` → `domain` → `flows`, plus `integrations`), the domain tiers, and what each layer may import.
- `docs/refactor/rulebook.md`: the rules and the check that enforces each. Open it before adding a file: its "where does new code go" test decides the folder.
- `docs/refactor/modules/<area>-<name>.md`: one page per module, plan and "Done" notes. Read the page before changing a module.
- `docs/refactor/behavior-changes.md`: every change in behavior, schema, route or timing (`BC-xxx`). Apply only entries whose status is `approved`; `BC-007` and `BC-008` stay deferred.
- `docs/adr/`: decisions that are hard to reverse. `GLOSSARY.md`: the domain words; use them as written.
- `docs/runbooks/dokploy-deploy.md`: how the API is deployed (the `Dockerfile`, the dev and production projects, their variables and branches).
- `docs/architecture.md`, `docs/migration-plan.md`, `docs/state-machines.md`, `docs/env-mapping.md`, `docs/parity/` and `docs/runbooks/` describe the migration from the old app (`~/Projects/InkmindHITM`) and are background only. Ask the owner before relying on the old repo.

## Commands
- `pnpm db:up` starts Postgres (**5442**), Redis (**6392**) and an S3-compatible store (RustFS, **9002**, console 9003) in Docker.
- `pnpm start:dev` runs on `PORT` (3000); Swagger UI at `/docs`, API under `/v1`.
- `pnpm start:dev:tailscale` is `start:dev` with `.env.tailscale` layered over `.env` (copy `.env.tailscale.example`): `APP_URL` and the Google redirect URI become the tailnet address, so a phone, at home or away, can sign in with Google and open the links in mail. Values set in the environment win over `.env`, so the file only needs what differs.
- `pnpm verify` is the full gate and the definition of done (needs `pnpm db:up`). `pnpm verify:quick` skips e2e and the OpenAPI steps: inner loop only. `--allow-openapi-change` is for a commit with an approved BC.
- `pnpm test` unit tests (no database). `pnpm test:e2e` runs through HTTP against a separate `inkmind_test` database, created, migrated and truncated automatically (always on local Postgres: it ignores `.env`, and `TEST_DATABASE_URL` may only name a local host) (`RUN_S3_TESTS=1` adds the real S3 client test).
- `pnpm dev:flow` runs journeys through HTTP against a real server on a throwaway database (`inkmind_flow`, port 3100; WhatsApp and the model are fakes inside the runner): the check to run after a change, between `verify:quick` and `verify`, and the way to put the system in a state to look at (`--until`, `--from`, `--stop-at`, `--keep`). A new case is a file in `scripts/dev-flow/scenarios/`; read its README first.
- `pnpm check:deps` (layers, tiers, cycles, pure `*.rules.ts`) and `pnpm check:structure` (one writer per table, role suffixes, entry points, size, ticket codes) run alone; `node scripts/check-structure.mjs --measure` prints the numbers of the refactor README.
- `pnpm db:migrate` creates and applies a migration after editing `prisma/schema/` (`pnpm db:generate` if the client looks stale).
- `pnpm openapi:export` rewrites `openapi.json`; commit it with every controller or DTO change. `pnpm client:dart` generates the Dart client the Flutter app uses (needs Docker; `DART_OUT=../companion/packages/inkmind_api` copies it in and runs build_runner). `pnpm client:kotlin` is the client of the old Kotlin app.

## Conventions the code does not show
- **Zod at every boundary.** DTOs are `createZodDto(schema)`; no `class-validator`, no `any`. JSON columns are read and written only through a Zod schema.
- **Errors** are `application/problem+json` with a stable machine `code`: add the code with its status and Hebrew message to `src/platform/common/errors/error-catalogue.ts` and throw `domainError('code')` (a second argument replaces the message where a site has its own text); never hand-build a body. `check:structure` fails on a code that is unlisted or unreferenced.
- **Routes** are protected by the global `JwtAuthGuard` unless `@Public()`. Controllers carry `@ApiBearerAuth()` and `@ApiProblems(...)` so the generated client knows the errors.
- **Env** only through `ConfigService<Env, true>`; add a variable to `src/platform/config/env.schema.ts` and `.env.example` together.
- **Time and money:** timestamps are UTC `timestamptz`, the studio timezone is `Settings.timezone`; money is whole currency units (`Int`).
- **Settings have no fallbacks.** A value that always exists is `NOT NULL` with a schema default; write no `row.x ?? hardcoded`, and never overwrite settings at startup.
- **A CHECK accepts NULL.** Write constraints with `COALESCE` and test the NULL case in `test/db-invariants.e2e-spec.ts`.
- **Single writers** (rulebook 6, 8): `ConversationControlService.move` moves `Conversation.control` (through the control machine); `AppointmentWriter` owns appointment status and its stamps (the caller runs `announceChanged` after the commit); `ProjectStageService` derives `Project.stage`; a session completes only through `CloseSessionService` and needs `finalPrice` or `chargeWaived`; payments are voided, never deleted; the last active owner cannot be demoted, deactivated or deleted.
- **Customer-facing WhatsApp text is Hebrew**; keep prompts and templates verbatim.
- **Comments** hold only the non-obvious why. A refactor commit changes a test file only in imports and paths (rulebook 19).
- **Folders hold at most 10 files** (specs not counted; check:structure, rulebook 22). The root of a module keeps the module file and its own service, controller, DTO and rules; other files go in a sub-folder named after one concept, never a role.
- A change that makes old code obsolete deletes it in the same commit.

## Gotchas
- Nest DI needs decorator metadata: Vitest gets it from SWC. `tsx` does not emit it, so build first (`nest build`, then `node dist/...`); `tsx` is for scripts without DI, such as the Prisma seed.
- Vitest hides ES-module import mistakes (a default import of a package with only named exports passes under SWC and fails in Node). After adding a dependency run `pnpm build && pnpm openapi:check`, which loads the compiled app in Node.
- `prisma generate` writes to `src/generated` (git-ignored) and runs on `pnpm install`. `pnpm-workspace.yaml` allow-lists the packages whose build scripts may run.
- Node 24 LTS is the supported runtime (`.nvmrc`); Prisma does not list Node 26 yet (it works locally with a warning).
- `nestjs-zod` 5.6 declares peers for Nest 10/11 and swagger up to 11; it works with Nest 12 and swagger 12 (checked by the `openapi.json` output and the e2e test). Re-check on upgrades.
