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

BC-004, BC-005, BC-131

## Done, and what differs from the plan above

- Pure code moved down: `project-position.rules`, `balance.rules`, the two DTO schemas, and `project-ledger.mapper.ts` (`toLedgerAppointment`, `toLedgerPayment`, `SiblingAppointment`, out of the appointment mapper). `attribution` did not come here: it is `platform/history/attribution.ts`, because it names who did a change (the `actor` of a history row) and projects, payments and every flow use it.
- `kindOf` is in `domain/conversations/appointment-kind.rules.ts`, the lowest module that reads it (conversations, projects, payments and the flows all do). It is a temporary home: BC-001 deletes `Appointment.type` and with it this file.
- The projects module owns every project write (`InquiryProjectService` creates the inquiry project itself; the rest are `ProjectsService`): `create`, `ensureForAppointment` (was `appointment-project.ts`, deleted), `applySessionClosed` (the project half of closing a session), `markLostForNoResponse`, `recordLifecycleSent`, `recordNps`. `InquiryProjectService` moved in and sets the conversation's active project through `ConversationsService.setActiveProject`. `loadManaged` is public so the appointment side can guard a move.
- `moveAppointment` became `AppointmentsService.moveToProject`; both routes that used it (`PUT /projects/:id/appointments/:appointmentId` and `POST /projects/from-appointment/:appointmentId`) are served by `project-appointments.controller.ts` in the appointments module with their tag and operation ids unchanged (BC-004).
- `ProjectStageService` is provided by `ProjectsModule`; `scheduling-core.module.ts` is deleted (see the payments page).

## Layout

Files are grouped by concept; the root keeps the module and the project's own files.

```
projects/      module, service, controller, dto, read.service, access.rules, lifecycle-trigger.rules
  stage/       stage.service, stage.rules, labels.rules, position.rules
  pipeline/    pipeline.service, pipeline.rules
  ledger/      balance.rules, ledger.mapper
  inquiry/     inquiry-project.service, active-project.rules
```
- BC-072 (2026-12-16): `files/` gathers the customer's files of a project (inspiration pictures of its requests and appointments, receipts of its ledger) for `GET /projects/{id}`.
- BC-131: `ProjectsService.assignArtist` is the one write of `primaryStaffId` after the project opened; the staff-actions flow calls it when a project, or an appointment with its project, goes to another artist.
- BC-190 (2026-12-26): a booking request is found through its appointment; `BookingRequest.projectId` is set only for a move or a next session, so never look a project's requests up by it alone.
