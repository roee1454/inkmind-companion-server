# customers (domain, T5)

> The customer record, its attribution, its health-declaration validity, and the lifecycle derived from projects.

**Owns:** `Customer`  
**Built from:** `modules/customers` (without `customer-overview.*`) + `health-declaration/validity.ts`

## Today

- Files / lines / spec files: **10 / 770 / 4** (non-spec code)
- Files over 300 lines: none
- Files without a role suffix: 2 (`customer-source.ts`, `validity.ts`)
- Writes into tables it does not own: none
- Reads of other modules' tables: 0
- Entry points using Prisma directly: none

Imports that break the order once files sit where this spec places them. Each one is fixed by an item in "Moves and deletions" (a pure rule moving down, a method on the owner, or an event):

| File | Imports | Rule broken |
|---|---|---|
| `customers/customers.controller.ts` | `customers/customer-overview.dto.ts` | tier 5 -> 7 |
| `customers/customers.controller.ts` | `customers/customer-overview.service.ts` | tier 5 -> 7 |
| `customers/customers.module.ts` | `customers/customer-overview.service.ts` | tier 5 -> 7 |

## Proposed

- `customers.module/controller/service/dto/rules`
- `customer-lifecycle.service` + `.rules`
- `attribution.rules.ts`
- `customer-source.rules.ts`
- `health-declaration.rules.ts` (validity, from the health flow, because the bot and staff actions use it too)

## Moves and deletions

| Item | Type |
|---|---|
| Placed at T5, above `projects`: the list and detail routes include the lifecycle, which reads projects | preserving |
| `customer-overview.*` (4 files) moves to `views`; its route `GET /customers/:id/overview` keeps its path | BC-004 |
| Customer writes from `staff-actions` (3), `health` (2), `whatsapp` (4), `assistant` (1) and `data-deletion` (1) become methods here | BC-005 |
| `customer-source.ts` gets the `.rules` suffix | preserving |

## Behavior changes

BC-004, BC-005

## Done, and what differs from the plan above

- `customer-overview.*` moved to `views` with `customer-overview.controller.ts` (`GET /customers/:id/overview`, tag `customers`, operation id pinned; BC-004). `validity.ts` is `health-declaration.rules.ts`, `customer-source.ts` is `customer-source.rules.ts`.
- The 11 writes into `Customer` from the flows are not converted yet; each moves with its flow (step 6), as for `Conversation`.
- BC-102: `blacklist/` holds the studio's blacklist: `CustomerBlacklist` is the one writer of the five blacklist fields (staff mark and clear through the customer routes, the bot marks after an abusive message), and tells staff when a marked customer returns.

## Layout

Files are grouped by concept; the root keeps the module and the customer's own files.

```
customers/       module, service, controller, dto, customers.rules
  intake/        intake.service, source.rules, attribution.rules
  lifecycle/     lifecycle.service, lifecycle.rules
  health/        health.service, health-declaration.rules
  blacklist/     blacklist.service, blacklist.rules
```
