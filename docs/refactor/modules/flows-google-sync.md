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

## Done, and what differs from the plan above

- Step 6a moved the flow to `src/flows/google-sync`: `google-sync.module/controller/service/dto`, `google-outbox.worker.ts` (the file was `google-outbox.handler.ts`; `handler` is not a role suffix, so the class is `GoogleOutboxWorker`) and `google-event.mapper.ts` (the pure `buildEventInput`, out of the service).
- The controller keeps its class name `GoogleCalendarController` and its tag, so operation ids and `openapi.json` did not change. It serves the OAuth callback, the disconnect and the retry route; they belong to this flow, not to `staff`, which only starts the connection.
- The retry route's two reads of `Appointment` moved from the controller (rule 10) to `GoogleSyncService.retry`.
- The four writes into `Appointment` are `AppointmentsService.recordGoogleSync(id, { googleSyncStatus, googleEventId? })`.
- The module exports nothing: `bot`, `conversation-actions` and `health-declaration` imported it only for the push that is now an event. The service subscribes to `appointment.changed` in `onModuleInit`.
- BC-090: `google-sync.tools.ts` (`retry_google_sync`).
- BC-130: a change of artist needs nothing new here: the writer queues `gcal_delete_event` for the previous artist's calendar and clears the event id, so the push that follows makes the event in the new artist's calendar.
- BC-191: `buildEventInput` takes the project's link (`AppLinksService.project`) and writes it as the first line of the description.
