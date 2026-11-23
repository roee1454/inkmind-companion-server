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

BC-001, BC-002, BC-003, BC-004, BC-005
