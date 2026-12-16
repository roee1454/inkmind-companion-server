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

## Done, and what differs from the plan above

- Step 6e moved the flow to `src/flows/lifecycle`. The controller, its routes and the tick are unchanged; `openapi.json` did not change. The module no longer imports `bot` (it never used it).
- The two 390-line services are split by the responsibilities already in them: `lifecycle-reminders.service.ts` (the two reminders and the healing check), `lifecycle-cleanup.service.ts` (lost projects and the staff digest), and what stayed in `lifecycle-appointments.service.ts` and `lifecycle-projects.service.ts` is under 190 lines each. The message-sending part of the worker is `lifecycle-delivery.service.ts`; the worker keeps the BullMQ plumbing and delegates `process` to it, so the e2e tests call it as before.
- The five files without a suffix: `lifecycle-rules` is `lifecycle.rules`, `lifecycle-messages` is `lifecycle-messages.rules` (it also took `whenOf`), `lifecycle-run` is `lifecycle-run.rules` (it also took `dispatchMessage`, the three copies of the queue-or-plan helper), `lifecycle-message.dispatcher` is `lifecycle-message-dispatcher.service`, and `triggers.ts` moved down to `domain/projects/lifecycle-trigger.rules.ts`, because `projects` and `appointments` both record what was sent. The job types left the queue file for `lifecycle-job.rules.ts` to break a cycle (the queue imported the run rules that import its types).
- The writes: `ProjectsService.recordLifecycleSent(id, trigger, at)` (now reads and builds the JSON itself, which removes the caller's cast noted in step 4), `AppointmentsService.recordLifecycleSent`, `ConversationsService.markStalledNudgeSent` and `.startForCustomer` (the conversation and its first transition, for a customer who has none), and the `hasBooked` read that three places repeated is `ActiveAppointmentService.hasBooked`. The worker no longer imports Prisma.
- Bug hunt BUG-01: the hold expiry counts 48 hours from `Appointment.quotedAt` (written by the staff price quote once it went out), not from the hold's creation, so the time staff take to price never counts and an unpriced hold never expires by itself. A hold with a deposit in the ledger (pending or verified) or a receipt filed on it (`paymentReceiptUrl`, or the conversation about it waiting on `receipt_verification`) never expires by itself either (`holdExpired`, `lifecycle.rules`). Every expiry notifies staff (`holdExpiredNotice`; plan action `notify_hold_expired`); the customer is not messaged. The conversation goes back to COLLECTING_INFO only when it is about that hold (`currentAppointmentId` is it or unset) and no other hold of the customer is pending.

## Layout

Files are grouped by concept; the root keeps the module, the HTTP surface, the tick and the worker.

```
lifecycle/            module, controller, service, worker, lifecycle.rules, lifecycle-run.rules
  checks/             projects.service, cleanup.service
  messages/           delivery.service, message-dispatcher.service, message.queue, messages.rules, job.rules
```

## Done (BC-055)

The old bot is gone, so the jobs that stood down under the engine are deleted: reminders, the stalled-conversation nudge, the healing check, end-of-project feedback and NPS, past appointments, stale holds and the drift reconciler (`checks/reminders.service.ts`, `checks/appointments.service.ts`). What is left: the consultation follow-up (bot voice, quiet while a booking request is open), losing a stalled project (the conversation is left alone; an open request or a waitlist entry keeps it) and the staff digest. The tick result is `{ consultationFollowups, projectsLost, staffDigest, total, plan }`.
