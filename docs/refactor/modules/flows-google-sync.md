# google-sync (flow)

> Push appointment changes to Google Calendar after they commit, and run the outbox handler that deletes Google events.

**Owns:** nothing  
**Built from:** `google-calendar/google-sync.service`, `google-outbox.handler`

## Today

- Files / lines / spec files: **3 / 277 / 0** (non-spec code)
- Files over 300 lines: none
- Files without a role suffix: 1 (`google-outbox.handler.ts`)
- Writes into tables it does not own: appointment (domain/appointments) x4
- Reads of other modules' tables: 3
- Entry points using Prisma directly: none

No import breaks the order once the moves below are done.

## Proposed

- `google-sync.module.ts`, `google-sync.service.ts` (listens to the appointment events), `google-outbox.handler.ts`

## Moves and deletions

| Item | Type |
|---|---|
| Appointments no longer import it; it listens instead | BC-003 |
| Records the result through `AppointmentsService.recordGoogleSync` (4 direct writes today) | BC-005 |

## Behavior changes

BC-003, BC-005
