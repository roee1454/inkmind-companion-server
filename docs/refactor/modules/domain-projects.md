# projects (domain, T4)

> One piece of work for a customer: stage (derived), milestones, pipeline, project reads.

**Owns:** `Project`  
**Built from:** `modules/projects` + `bot/inquiry-project.service.ts` + project parts of `appointments` and `payments`

## Today

- Files / lines / spec files: **13 / 1309 / 3** (non-spec code)
- Files over 300 lines: none
- Files without a role suffix: 2 (`project-access.ts`, `project-labels.ts`)
- Writes into tables it does not own: conversation (domain/conversations) x1; stateTransition (platform/history) x1
- Reads of other modules' tables: 14
- Entry points using Prisma directly: none

Imports that break the order once files sit where this spec places them. Each one is fixed by an item in "Moves and deletions" (a pure rule moving down, a method on the owner, or an event):

| File | Imports | Rule broken |
|---|---|---|
| `projects/pipeline.rules.ts` | `payments/balance.rules.ts` | tier 4 -> 5 |
| `projects/pipeline.service.ts` | `appointments/appointment.mapper.ts` | tier 4 -> 6 |
| `projects/project-read.service.ts` | `appointments/appointment.mapper.ts` | tier 4 -> 6 |
| `projects/project-read.service.ts` | `appointments/project-position.rules.ts` | tier 4 -> 6 |
| `projects/projects.dto.ts` | `appointments/appointments.dto.ts` | tier 4 -> 6 |
| `projects/projects.service.ts` | `appointments/appointment.rules.ts` | tier 4 -> 6 |
| `projects/projects.service.ts` | `appointments/appointment.writer.ts` | tier 4 -> 6 |

## Proposed

- `projects.module/controller/service/dto`
- `project-stage.service` + `project-stage.rules`
- `project-read.service`
- `pipeline.service` + `pipeline.rules`
- `project-position.rules.ts` (from `appointments`) and the `projectPositionSchema` / `projectBalanceSchema` DTO schemas
- `balance.rules.ts` (from `payments`)
- `ensureProject(tx, ...)` and `ensureInquiryProject(...)` (the project creation `appointments` and `bot` do themselves today)

## Moves and deletions

| Item | Type |
|---|---|
| Pure code `projects` imports from `appointments` and `payments` moves down to here: position rules, balance rules, the two DTO schemas, `attribution` | preserving |
| The `Tx` type moves to `platform/prisma` | preserving |
| `projects.service` stops calling `AppointmentWriter`: the "move appointment to another project" operation becomes `AppointmentsService.moveToProject`, same route path | BC-004 |
| Project writes from `appointments` (3), `bot` (3), `lifecycle` (2) and `payments` (1) become methods here; the one `Conversation` write (active project) and the `StateTransition` write go through `conversations` and `platform/history` | BC-005 |
| `project-labels.ts` and `project-access.ts` get role suffixes (`.rules`) | preserving |

## Behavior changes

BC-004, BC-005
