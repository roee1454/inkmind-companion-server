# scheduling (shared write rules)

`SchedulingModule` has no endpoints. It owns the write path of an appointment: `AppointmentWriter`, `ProjectStageService` (with `project-stage.rules.ts`), `DepositLedgerService` and `appointment.rules.ts` (status transitions, stamps, `attribution`). Appointments, projects, payments and the other modules depend on it; it depends on none of them.

Rule of thumb: if you create, change or delete an appointment, a project's milestones or a deposit, go through these services inside `prisma.$transaction`. Never write `appointments.status`, `projects.stage` or deposit payments from anywhere else (see `CLAUDE.md`, Invariants).

**The writer carries what the PocketBase hooks did** (`appointment.writer.ts`, in the caller's transaction):
  - `kind` (consultation, session, touch_up) is the only appointment classification (the old `type` column is gone); it defaults to `session`.
  - Every appointment has a project of its customer. No project given: a new one is created (title from the description, the artist, a quote from the prices). A project of another customer: 400 `project_customer_mismatch`. Changing the customer moves a single-appointment project with it and splits a shared one (`appointment-project.ts`).
  - A status change stamps `statusChangedAt`, `confirmedAt` (first confirmation only), `completedAt`, `cancelledAt`/`cancelledBy` (derived from the actor, or stated; cleared on reinstatement) and appends `state_transitions` with the actor and reason (`statusStamps`).
  - A moved appointment is logged as a reschedule (`reason: rescheduled:<reason>`, `meta: {from_start, to_start}`) and keeps its status.
  - A session or touch-up cannot become completed without a final price or `chargeWaived` (400 `completion_requires_final_price`; also a DB CHECK). Consultations can.
  - The deposit is mirrored into the payments ledger (`DepositLedgerService`): `depositPaid: true` records it, `false` voids it, a changed amount follows.
  - The project stage is re-derived for the project it joins and the one it leaves.
  - The row is locked (`SELECT ... FOR UPDATE`) while it is updated.
- **Deleting** (`remove`, `prepareDelete`): waitlist entries pointing at it are released (the owner's entry cancelled, offers of the slot go back to waiting) and a `gcal_delete_event` outbox row snapshots what the Google cleanup needs, all in the delete's transaction. A customer's delete runs the same rules for each of their appointments, because the database cascade runs no service code.

**After the commit** `writer.transaction(run)` publishes one `appointment.changed` event per appointment it changed (`EventsService.appointmentChanged`, carrying the rows before and after, who changed it and `conversationHandled`). Subscribers; each failure is logged and never fails the change:
  - the SSE stream: `appointment.updated` and `customer.updated`;
  - Google (`GoogleOutboxHandler`): the writer queued a `gcal_sync_appointment` outbox row inside the transaction, and the subscriber drains it;
  - the conversation (`CalendarFollowingSubscriber`): for changes by staff the customer's conversation follows the calendar (no-show, finished consultation, closed session, reconcile). A flow that moves the conversation itself passes `conversationHandled: true`;
  - the waitlist (`WaitlistMatcherService`): a cancellation offers the freed slot. A cancellation also releases the waitlist entries that pointed at the appointment, inside the transaction.

**Availability** (`AvailabilityService`): when an artist can be booked. Their working hours, the studio closures, their active appointments, their time blocks (read as one kind of busy segment, so a block is simply busy) and their personal Google events (`GoogleBusyPort`, a failure reads as nothing busy). `checkAvailability`, `availableSlots`, `artistSchedule`, plus `rejectionOf` (past, closed, unknown artist) and `isSlotTaken` for the bot's hold. The bot's hold itself (`BotHoldService`, in the bot module) is the only place a pending hold is created: it takes the per-artist lock, replaces the customer's earlier hold through `AppointmentsService.cancel`, and attaches the inspiration photos sent in this booking session.
