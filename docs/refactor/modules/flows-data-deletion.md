# data-deletion (flow)

> Delete a customer, appointment or conversation with its rules, and preview what the delete would take with it.

**Owns:** `DeletionLog`  
**Built from:** `modules/database`

## Today

- Files / lines / spec files: **8 / 670 / 1** (non-spec code)
- Files over 300 lines: none
- Files without a role suffix: 2 (`delete-blockers.ts`, `delete-target.finder.ts`)
- Writes into tables it does not own: customer (domain/customers) x1; conversation (domain/conversations) x1
- Reads of other modules' tables: 7
- Entry points using Prisma directly: none

No import breaks the order once the moves below are done.

## Proposed

- `data-deletion.module/controller/service/dto`
- `delete-blockers.rules.ts`, `relation-graph.rules.ts`, `relation-schema.service.ts`, `delete-target.finder.ts` (becomes `.service`)

## Moves and deletions

| Item | Type |
|---|---|
| Each owner exposes its delete method (appointment rules, waitlist release, Google outbox row); the flow calls them in one transaction | BC-005 |
| Generic preview kept as is (decision (A)); explicit per-entity counts are a later candidate | BC-007 |
| Routes unchanged: `GET /database/delete-impact`, `POST /database/delete` | preserving |

## Behavior changes

BC-005, BC-007

## Done, and what differs from the plan above

- `DeletionLog` is owned by `platform/history` (`recordDeletion`), because `staff` writes it too and `DatabaseService` does not delete staff. This flow calls `recordDeletion` and owns no table.
