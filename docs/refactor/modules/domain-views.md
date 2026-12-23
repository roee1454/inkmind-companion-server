# views (domain, T8)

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

## Done, and what differs from the plan above

- `views` exists since step 3 with only `project-chip.controller.ts` (calls `ProjectReadService` directly until `projects` moves). The leads, analytics and customer-overview views join it in step 5.

- Step 4 added `customer-overview.controller.ts`, `.service`, `.dto`, `.rules` (moved from `customers`). Leads and analytics join in step 5.

- Step 5 added `leads.*` and `analytics.*`. `analytics-range.ts` and `tattoo-styles.ts` became `*.rules.ts`; `analytics.types.ts` (interfaces only) moved into `analytics-summary.rules.ts`. The two old modules are deleted and `ViewsModule` registers all four views. Controller class names are unchanged, so operation ids and tags are too. The `views-never-write` check passes.
- `analytics` counted sketches with `type === 'sketch'`; it counts `kind === 'consultation'` (BC-001).

## Layout

One folder per view; the root keeps only the module.

```
views/                views.module
  analytics/          analytics.controller, analytics.dto, analytics.service, analytics.rules, range.rules, summary.rules, tattoo-styles.rules
  customer-overview/  customer-overview.controller, .dto, .service, .rules
  leads/              leads.controller, leads.dto, leads.service
  project-chip/       project-chip.controller
```

## Analytics of inquiries (BC-103)

`analytics/` is back as a new view, not the parked one: `analytics.controller`, `analytics.dto`, `analytics.service`, `analytics.rules` (the sums and the period), `inquiry.rules` (what one inquiry reached and where it stopped). It reads `customers`, `booking_requests`, `appointments`, `state_transitions` and `staff`, and asks the WhatsApp gateway for the studio's number to build the tracked links. It writes nothing.

```
views/                views.module
  analytics/          analytics.controller, analytics.dto, analytics.service, analytics.rules, inquiry.rules
  project-chip/       project-chip.controller
```
