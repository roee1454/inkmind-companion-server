# views (domain, T7)

> Screens that read many entities and write none: the leads board, customer overview, analytics, and the project chip.

**Owns:** nothing: read-only by design  
**Built from:** `modules/leads` + `modules/analytics` + `customers/customer-overview.*` + the chip handler of `conversations`

## Today

- Files / lines / spec files: **16 / 998 / 3** (non-spec code)
- Files over 300 lines: none
- Files without a role suffix: 3 (`analytics-range.ts`, `analytics.types.ts`, `tattoo-styles.ts`)
- Writes into tables it does not own: none
- Reads of other modules' tables: 8
- Entry points using Prisma directly: none

No import breaks the order once the moves below are done.

## Proposed

- `views.module.ts`
- `leads.*`, `analytics.*`, `customer-overview.*`, `project-chip.*` (each a `controller` + `service` + `dto` + `rules` set, routes unchanged)
- `analytics-range.ts` and `tattoo-styles.ts` get role suffixes

## Moves and deletions

| Item | Type |
|---|---|
| The four views move in; each route keeps its path | BC-004 |
| A check fails the build if a file in `views` calls a write method | preserving |

## Behavior changes

BC-004
