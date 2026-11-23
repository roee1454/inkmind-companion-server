# Architecture

## Request path
```
HTTP → global prefix /v1 → throttler → JwtAuthGuard → RolesGuard → ZodValidationPipe → Controller → Service → Prisma → Postgres
                                                                         ↘ domain events → SSE /v1/events (P2)
errors → ProblemDetailsFilter → application/problem+json
```

## Modules
A module owns one domain: its tables, its DTOs, its events, its external calls. It exposes a service to other modules and never reaches into another module's tables with Prisma directly; it calls that module's service.

```
src/modules/<domain>/
  <domain>.module.ts
  <domain>.controller.ts      thin: validate, call, return
  <domain>.service.ts         business rules; owns transactions
  <domain>.dto.ts             Zod schemas + createZodDto classes (the API contract)
  <domain>.events.ts          typed domain events it emits
  *.spec.ts                   unit tests next to the code
  README.md                   responsibility, owned tables, events emitted, external calls
```
Pure domain math (cancellation policy, working hours, waitlist matching, project stage) lives in `*.rules.ts` files with no Nest or Prisma imports, so it is testable with plain inputs.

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
- E2E (`pnpm test:e2e`): the real `AppModule` against the compose Postgres, through HTTP with supertest. Files run serially because they share one database; each test creates its own data and cleans it up.
- Behavior ported from the old app is ported with its test (see migration plan §12 for per-phase exit criteria).

## Later
State machine redesign (derive instead of store, events instead of destinations, one engine): parked in `docs/state-machines.md`, to be picked up after the whole server has been ported.

## Not here yet (by phase)
P3 appointments, projects, payments · P4 WhatsApp webhook, bot, MCP assistant · P5 jobs, Google Calendar, health declaration · P6 data migration and cutover.
