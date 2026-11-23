# scheduling (shared write rules)

`SchedulingCoreModule` has no endpoints. It provides `AppointmentWriter`, `ProjectStageService` and `DepositLedgerService`, the three write rules that appointments, projects, payments and the database module all depend on. They live here instead of in one of those modules because each needs the others' rules and Nest modules cannot import each other in a circle.

Rule of thumb: if you create, change or delete an appointment, a project's milestones or a deposit, go through these services inside `prisma.$transaction`. Never write `appointments.status`, `projects.stage` or deposit payments from anywhere else (see `CLAUDE.md`, Invariants).
