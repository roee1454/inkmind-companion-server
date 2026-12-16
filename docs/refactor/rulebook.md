# Rulebook

One line per rule. The right column says what enforces it. `review` means a person (or the reviewing agent) checks it, because a script cannot.

## Where does new code go?

1. Is it an act across several modules (a job, a webhook, an AI tool set, a staff action)? Put it in `flows/<name>`.
2. Otherwise find the module that owns the table it changes. Put it there.
3. Does that module already have a service for it? Extend the service. Do not add a file next to it.
4. Does it need something from another module? Check the tier order. If the other module is higher, move the shared piece down to the module that owns it.

## Structure

| # | Rule | Enforced by |
|---|---|---|
| 1 | `flows` -> `domain` -> `platform`. `integrations` is usable from `domain` and `flows` and imports neither. Nothing imports a flow. | `dependency-cruiser` |
| 2 | A domain module imports only from lower tiers (table in the README). No cycles. This covers pure rules, DTOs, mappers and types too, no exemptions. | `dependency-cruiser` |
| 3 | Every domain module owns at least one table, except `views`. Anything that owns none is a flow, a platform piece, or a view. | review |
| 4 | A module is one folder with one `*.module.ts`. Sub-folders only group files, each named after one concept (`state/`, `intake/`), never after a role (`services/`, `rules/`). No nested modules. | check script |
| 5 | No `utils`, `helpers`, `common` or `shared` folders inside a module. | check script |

## Data

| # | Rule | Enforced by |
|---|---|---|
| 6 | One writer per table: only the owning module calls `create`, `update`, `upsert` or `delete` on it. Others call a method on the owner. Reads are free. A read that three modules repeat becomes a method on the owner. | check script (owner table at its top) |
| 7 | A rule that must hold inside one transaction is a direct call. A side effect (notify, sync, match) is an event emitted after commit. | review, events are typed |
| 8 | `StateTransition` is written only by `platform/history`. | check script |
| 9 | Integration results (Google sync status and similar) are written through a named method on the owner. | check script (rule 6) |

## Code

| # | Rule | Enforced by |
|---|---|---|
| 10 | Entry points (controller, AI tool, webhook, worker, scheduled job) validate input, call domain services, format output. No Prisma, no business rule. | check script: no `PrismaService` in `*.controller`, `*.tools`, `*.worker`, webhook files |
| 11 | `*.rules.ts` is pure: no Nest, Prisma, network or file imports. Business decisions live there as plain functions. | `dependency-cruiser` |
| 12 | Every file ends with a role suffix from this list: `module`, `controller`, `service`, `dto`, `rules`, `mapper`, `tools`, `worker`, `queue`, `client`, `guard`, `decorator`, `loader`, `gateway` (a WebSocket entry point, BC-067). A new suffix is added here on purpose. | check script |
| 13 | No `abstract class`, port, factory or base class unless two real implementations exist today. A cycle is fixed by moving code down, never by an indirection. | check script with an allow-list reviewed by the owner |
| 14 | Files: 300 lines warns, 500 fails. A split follows responsibilities already in the file, never `part1`, a helper per function, or a file of one export. | check script, review |
| 15 | `views` never writes. | check script |

## Comments and text

| # | Rule | Enforced by |
|---|---|---|
| 16 | Comment only the non-obvious why. No narration of the next line, no restating a name, no ticket codes from the old repo (`PERF-5`, `Bug 24`). | check script for ticket codes, review for the rest |
| 17 | A customer-facing template stays next to the single flow that sends it. One used by two or more flows lives in `domain/whatsapp`. | review |
| 22 | At most 10 files sit directly in a folder under `domain/`, `flows/`, `platform/` or `integrations/` (specs not counted): over 10 warns, over 20 fails. The root of a module keeps its `*.module.ts` and the module's own service, controller, DTO and rules; the rest goes into concept sub-folders, and a file there drops the folder name from its own (`state/state.service.ts`). | check script |

## Contract and tests

| # | Rule | Enforced by |
|---|---|---|
| 18 | The HTTP contract is frozen: a refactor commit leaves `openapi.json` byte-identical. A change needs an approved `BC-xxx`. | gate (`openapi:check` plus a diff against the base) |
| 19 | Tests move with the code. In a refactor commit a test file changes only imports and paths, never an assertion or an expected value. A commit that touches an assertion is reviewed by the owner. | review |
| 20 | A behavior change ships with its test change in the same commit and is listed in `behavior-changes.md` with a status. | review |
| 21 | "Done" means the full gate: `typecheck`, `lint`, unit, e2e, `openapi:check`, boundary checks. A `--quick` run exists for the inner loop and is never the definition of done. | `scripts/verify.mjs` |

## Adding or changing a rule

A rule with no check and no reason does not go in. Adding an entry to the allow-list in rule 13 or a suffix in rule 12 is an edit to this file, reviewed by the owner.
