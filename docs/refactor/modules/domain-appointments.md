# appointments (domain, T6)

> Every calendar entry with a customer: the single writer, availability, holds, cancel, close-session, and the events other modules react to.

**Owns:** `Appointment`  
**Built from:** `modules/appointments` + `bot/bot-appointments.service.ts` (865 lines) + `scheduling/*` + `payments.closeSession` + `projects` move-to-project + `google-calendar/google-busy.*`

## Today

- Files / lines / spec files: **15 / 2603 / 4** (non-spec code)
- Files over 300 lines: `bot/bot-appointments.service.ts` (865)
- Files without a role suffix: 4 (`appointment-cleanup.ts`, `appointment-project.ts`, `appointment.writer.ts`, `price-quote-message.ts`)
- Writes into tables it does not own: waitlistEntry (domain/waitlist) x4; outboxEvent (platform/outbox) x1; project (domain/projects) x3; stateTransition (platform/history) x2; conversation (domain/conversations) x1; message (domain/conversations) x1
- Reads of other modules' tables: 12
- Entry points using Prisma directly: none

Imports that break the order once files sit where this spec places them. Each one is fixed by an item in "Moves and deletions" (a pure rule moving down, a method on the owner, or an event):

| File | Imports | Rule broken |
|---|---|---|
| `appointments/appointments.module.ts` | `google-calendar/google-calendar.module.ts` | domain imports a flow |
| `appointments/appointments.service.ts` | `google-calendar/google-sync.service.ts` | domain imports a flow |
| `bot/bot-appointments.service.ts` | `google-calendar/google-sync.service.ts` | domain imports a flow |
| `bot/bot-appointments.service.ts` | `whatsapp/webhook/inbound-message.service.ts` | domain imports a flow |

## Proposed

- `appointments.module/controller/service/dto`
- `appointment.writer.ts`: the one place an appointment is created, changed or deleted
- `appointment-availability.service.ts` + `slots.rules.ts` (from `checkAvailability`, `artistSchedule`, `availableSlots`: about 360 lines of the bot file, the spacing of recommended slots is pure and goes to rules)
- `appointment-holds.service.ts` (from `createPendingHold`: about 130 lines)
- `active-appointment.service.ts` (receives `activeAppointments`, `activeAppointment`, `pastCustomerInfo`, `cancel`)
- `close-session.service.ts` (from payments)
- `google-busy.service.ts` + `.rules` (busy time through `integrations/google-calendar`)
- `appointment.mapper.ts`, `appointment.rules.ts`
- the exact boundaries of the split are confirmed when the file is read in the move step; each new file must have one reason to change

## Moves and deletions

| Item | Type |
|---|---|
| The bot's booking logic moves here; the bot becomes a consumer of these services (this is the single biggest change of the refactor) | preserving |
| `scheduling-core` module deleted; `FreedSlotRelay` deleted (replaced by an event) | BC-003 |
| The 8 direct `googleSync.push` calls become one event emitted after commit | BC-003 |
| `closeSession` and `moveToProject` arrive with their routes | BC-004 |
| `appointment-cleanup.ts`: the waitlist half moves to `waitlist`; the Google outbox row stays | preserving |
| `appointment-project.ts` stops writing `Project`; it calls `ProjectsService.ensureProject` | BC-005 |
| Writes to `StateTransition` go through `platform/history`; the bot file's one write each to `Conversation` and `Message` go through `conversations` | BC-005 |
| `Appointment.type` and `kindOf` removed; `kind` and `projectId` become required | BC-001, BC-002 |
| Stops importing the webhook service: `messageMediaPath` comes from `conversations` | preserving |
| `price-quote-message.ts` stays only if `quote-actions` is its single user; otherwise it moves down to `whatsapp` rules | preserving |

## Behavior changes

BC-001, BC-002, BC-003, BC-004, BC-005, BC-130, BC-199

## Done, and what differs from the plan above

- Step 5 moved everything in: the controllers (appointments, `close-session`, the two project routes), the writer (`appointment-writer.service.ts`; the file was `appointment.writer.ts`, and `writer` is not a role suffix), the mapper, the rules, `active-appointment.service.ts`, and Google busy time (`google-busy.service.ts` and its rules; the abstract `GoogleBusyPort` is gone, nothing varies across that seam).
- `bot/bot-appointments.service.ts` (865 lines) is split by reason to change: `appointment-availability.service.ts` (check a slot, list free slots, the artist's schedule; 453 lines, over the 300 warning, the pure parts are already in `slots.rules.ts`), `appointment-holds.service.ts` (`createPendingHold`), and the rest went to `active-appointment.service.ts` (`activeAppointments`, `pastCustomerInfo`, `cancel`; the alias `activeAppointment` was deleted, callers use `forBot`). The hold's two writes into other tables are now `ConversationsService.setActiveProject` and `MessagesService.attachToAppointment`.
- `appointment-cleanup.ts` is a private method of the writer: it only held the Google outbox row, the waitlist half was already `WaitlistService.releaseFor`.
- `price-quote-message.ts` is `price-quote.rules.ts` here, not in `whatsapp`: it has two users (the bot's prompt context and the quote action) but imports the payments wording, and `whatsapp` (tier 3) may not import `payments` (tier 5). Flows may import any domain module, so it stays.
- BC-001 and BC-002 are done (`type` and `kindOf` gone, `kind` and `projectId` required). BC-003 is done for `appointment.changed` and `appointment.slot-freed`; the appointments module no longer imports Google sync or the assistant (the `GoogleCalendarModule` import is gone too). The details and the one open question (no retry sweep) are in `behavior-changes.md`.
- Still written from outside: `Appointment` by `google-sync` (`googleEventId`, sync status), the webhook, health-declaration, lifecycle and staff-actions. Each becomes an `AppointmentsService` method when its flow moves.
- `appointments.service.ts` is 332 lines (warning); `moveToProject` is the candidate to leave when the staff-actions flow moves.

- Bug hunt BUG-03/BUG-09/BUG-18: `forBot` without an id prefers the conversation's `currentAppointmentId` while it is active (else the earliest, as before); `forStaff` is the stricter read for staff actions (no guess when the recorded appointment is gone and several remain). `createPendingHold` matches and replaces only the customer's own holds of the conversation's active project, and matches a friend's hold by its description, so a friend's hold is never taken for, or replaced by, the customer's.
- Bug hunt BUG-01: `quotedAt` (nullable) records when staff last sent the appointment's price quote; the lifecycle's hold expiry counts from it. The migration fills it from `updatedAt` for pending appointments that already have a deposit amount (already priced).

## Layout

Files are grouped by concept; the root keeps the module and the appointment's own files. `price-quote.rules` stays at the root: it is built for the staff quote action and the bot prompt, not by the close-session code.

```
appointments/      module, service, controller, dto, mapper, rules, writer.service, active-appointment.service, project-appointments.controller
  availability/    availability.service, slots.rules, google-busy.service, google-busy.rules
  close-session/   close-session.service, close-session.controller
  artist-change/   artist-change.service, artist-change.rules
  move-message/    move-message.service, move-message.rules
```

- BC-056: `price-quote.rules` is gone with the staff quote route; `ActiveAppointmentService` keeps the reads (`forStaff`, `activeAppointments`, the deposit marks) and lost `pastCustomerInfo` and `cancel`. Appointments no longer move `Conversation.state` (no advance or reconcile calls). `attachMedia` files a receipt or a reference image only.
- BC-104: the mapper falls back to the customer's health fields only for the customer's own appointment.
- BC-130: `artist-change/` holds what a change of artist needs: `ArtistChangeService` (the member is active, the new artist's calendar is free at the appointment's time, the team notice) and its pure wording. The writer does the rest inside its own transaction: it queues the removal of the previous artist's Google event, clears the event id and logs the change; `announceArtistChanged` publishes `appointment.artist-changed` after the commit.
- BC-160: `vacatesSlot` (rules) says when a staff edit left the old slot free; `AppointmentWriter.announceVacated` publishes `appointment.slot-freed` for it, and `AppointmentsService.update` runs it after its commit.
- BC-199: `move-message/` tells the customer what a staff edit changed. `moveNews` (rules) compares the row before and after, `moveMessage` words it once for the free message and the template, and `MoveMessenger.afterEdit` sends it after the commit (`AppointmentsService.update`, and the artist move of staff-actions). It is a service here and not a listener, because the caller answers with what became of the message.
