# lifecycle (flow)

> Scheduled work: reminders, follow-ups, clean-up, the reconciler tick.

**Owns:** nothing  
**Built from:** `modules/lifecycle`

## Today

- Files / lines / spec files: **12 / 1794 / 2** (non-spec code)
- Files over 300 lines: `lifecycle/lifecycle-appointments.service.ts` (393), `lifecycle/lifecycle-projects.service.ts` (401)
- Files without a role suffix: 5 (`lifecycle-message.dispatcher.ts`, `lifecycle-messages.ts`, `lifecycle-rules.ts`, `lifecycle-run.ts`, `triggers.ts`)
- Writes into tables it does not own: conversation (domain/conversations) x2; stateTransition (platform/history) x1; project (domain/projects) x2; appointment (domain/appointments) x1
- Reads of other modules' tables: 24
- Entry points using Prisma directly: `lifecycle.worker.ts`

Imports that break the order once files sit where this spec places them. Each one is fixed by an item in "Moves and deletions" (a pure rule moving down, a method on the owner, or an event):

| File | Imports | Rule broken |
|---|---|---|
| `lifecycle/lifecycle.module.ts` | `bot/bot.module.ts` | flow imports a flow |

## Proposed

- `lifecycle.module/controller/service/worker`, `lifecycle-appointments.service`, `lifecycle-projects.service`
- five files get role suffixes (`lifecycle-rules` -> `.rules`, `lifecycle-messages` -> `.rules`, `triggers`, `lifecycle-run`, `lifecycle-message.dispatcher`)

## Moves and deletions

| Item | Type |
|---|---|
| Stops importing `bot` | preserving |
| `lifecycle-appointments.service` (393) and `lifecycle-projects.service` (401) are split by the responsibilities already in them | preserving |
| Writes to `Conversation` (2), `Project` (2), `Appointment` (1), `StateTransition` go through owners; the worker stops using Prisma | BC-005 |

## Behavior changes

BC-005
