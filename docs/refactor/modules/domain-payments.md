# payments (domain, T5)

> Deposits and session payments: the ledger and what a project owes.

**Owns:** `Payment`  
**Built from:** `modules/payments` + `scheduling/*` (the deposit ledger half)

## Today

- Files / lines / spec files: **7 / 506 / 1** (non-spec code)
- Files over 300 lines: none
- Files without a role suffix: 1 (`customer-finance-wording.ts`)
- Writes into tables it does not own: project (domain/projects) x1
- Reads of other modules' tables: 4
- Entry points using Prisma directly: none

Imports that break the order once files sit where this spec places them. Each one is fixed by an item in "Moves and deletions" (a pure rule moving down, a method on the owner, or an event):

| File | Imports | Rule broken |
|---|---|---|
| `payments/payments.dto.ts` | `appointments/appointments.dto.ts` | tier 5 -> 6 |
| `payments/payments.service.ts` | `appointments/appointment.mapper.ts` | tier 5 -> 6 |
| `payments/payments.service.ts` | `appointments/appointment.rules.ts` | tier 5 -> 6 |
| `payments/payments.service.ts` | `appointments/appointment.writer.ts` | tier 5 -> 6 |

## Proposed

- `payments.module/controller/service/dto`
- `deposit-ledger.service`
- `customer-finance-wording.rules.ts`

## Moves and deletions

| Item | Type |
|---|---|
| `closeSession` and its route `POST /appointments/:id/close-session` move to `appointments` (this is what removes the payments/appointments cycle) | BC-004 |
| `balance.rules` moves to `projects` (a project's balance is a project concept) | preserving |
| `payments.dto` stops importing a schema from `appointments` | preserving |
| The one write to `Project` goes through `ProjectsService` | BC-005 |

## Behavior changes

BC-004, BC-005
