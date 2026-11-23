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
