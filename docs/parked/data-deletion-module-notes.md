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
- Step 6c moved the flow to `src/flows/data-deletion` (`data-deletion.module/controller/service/dto`). The controller class is `DataDeletionController`; it pins the old operation ids (`DatabaseController_impact`, `DatabaseController_delete`) and keeps the `database` tag and the two routes, so `openapi.json` did not change. The e2e test only changed the service it fetches.
- `delete-blockers.ts` held the pure `restrictedBlockers` and two queries. The pure part is `delete-blockers.rules.ts` (with the target types); the queries are `DeleteBlockersService`, since a `*.rules.ts` may not read the database. `delete-target.finder.ts` became `DeleteTargetService`.
- The two direct deletes are `CustomersService.remove(tx, id)` and `ConversationsService.remove(tx, id)`; the flow still runs `AppointmentWriter.prepareDelete` before a customer's delete, in the same transaction. The flow writes no table of its own (`recordDeletion` is `platform/history`).
