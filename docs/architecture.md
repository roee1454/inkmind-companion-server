# Architecture

## Request path
```
HTTP → global prefix /v1 → throttler → JwtAuthGuard → RolesGuard → ZodValidationPipe → Controller → Service → Prisma → Postgres
                                                                         ↘ domain events → SSE /v1/events (P2)
errors → ProblemDetailsFilter → application/problem+json
```

## Layers and modules
Four areas under `src/`, dependencies pointing down only (`flows` → `domain` → `platform`; `integrations` is usable from `domain` and `flows`). The structure, the domain tiers and the rules are in [refactor/README.md](refactor/README.md) and [refactor/rulebook.md](refactor/rulebook.md); `pnpm check:deps` and `pnpm check:structure` enforce them.

```
src/
  platform/       prisma, config, storage, mail, event bus, outbox, history, health, auth guards, shared helpers
  integrations/   whatsapp, anthropic, google-calendar, hebcal, audio, web-push   (vendor clients)
  domain/         15 modules in tiers; each owns its tables and is their only writer
  flows/          7 modules that act across domains (bot, staff-actions, lifecycle, ...); the staff assistant and data deletion are parked (docs/parked)
```

A domain module owns its tables, its DTOs and its rules. It exposes a service and never writes another module's tables; it calls the owner's method. Inside a module, the root keeps the `*.module.ts` and the module's own files; everything else sits in a sub-folder named after one concept, and a folder holds at most 10 files (rulebook 4 and 22):

```
src/domain/conversations/
  conversations.module.ts
  conversations.controller.ts   thin: validate, call, return
  conversations.service.ts      business rules; owns transactions
  conversations.dto.ts          Zod schemas + createZodDto classes (the API contract)
  state/                        state.service, state.rules, advance.service, reconciler.service, ...
  messages/                     messages.service, status.rules, media.controller
  turns/  staff-attention/
  *.spec.ts                     unit tests beside the file they test
```
Pure domain math (cancellation policy, working hours, project stage) lives in `*.rules.ts` files with no Nest or Prisma imports, so it is testable with plain inputs. A side effect that must follow a commit is a typed event on the platform event bus, never a call from the writer.

## Data
- Prisma is the only database access. Raw SQL appears only in migrations (constraints, indexes Prisma cannot express) and `$queryRaw` health checks.
- Multi-row rules run inside `prisma.$transaction`. A rule that must hold no matter who writes also gets a DB constraint (see `prisma/migrations/*_invariants`).
- Ids: migrated rows keep their PocketBase ids, new rows get cuid2.
- External calls that must follow a committed change (delete a Google Calendar event) go through `OutboxEvent`, written in the same transaction.

## Contract
- `openapi.json` is generated from the running controllers and Zod schemas and committed. The Companion's Kotlin client is generated from it (`pnpm client:kotlin`). Change an endpoint, regenerate, commit both.
- Lists use cursor pagination and `updatedAt`; retry-prone mutations accept `Idempotency-Key`; error `code`s are stable strings (migration plan §14).

## Testing
- Unit tests (`pnpm test`): services with a fake Prisma, pure rules, env validation. No I/O.
- E2E (`pnpm test:e2e`): the real `AppModule` through HTTP with supertest, against a separate `inkmind_test` database that the run creates, migrates and truncates. Files run serially because they share it.
- Behavior ported from the old app is ported with its test (see migration plan §12 for per-phase exit criteria).

## Later
State machine redesign (derive instead of store, events instead of destinations, one engine): parked in `docs/state-machines.md`, to be picked up after the whole server has been ported.

## Where the rest is written down
`docs/refactor/` holds the current structure, the rulebook, one page per module and every behavior change (`BC-xxx`). `docs/migration-plan.md`, `docs/parity/` and `docs/runbooks/` describe the migration from the old app and are background only.
