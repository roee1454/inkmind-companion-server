# booking-engine (flow)

> The new bot engine of docs/bot-spec: runs machine events and the reactions between machines in one transaction. Runs only where `Settings.botEngine` is `machines` (nothing calls it before the cutover).

## Layout

- `booking-engine.module.ts`
- `booking-engine.service.ts`: `run` opens the transaction; `bookingRequest`, `appointment`, `deposit`, `healthForm` dispatch one event each and follow its reactions; an approved request becomes a held appointment with the health form and the deposit it needs
- `booking-engine.rules.ts`: which event each move causes elsewhere, the appointment facts (requirements met, staff review pending, cutoff, closable), the deposit per kind

Each entity is written by its own module through a `move` method built on `platform/machines/run-machine.ts` (compare-and-set on `version`, a `state_transitions` row with the event and the effects, a REJECTED row for a refused event). A reaction its target does not accept is skipped, not recorded.

## Done

- Stage 3: the runner, the owners' `move` methods (`BookingRequestsService`, `AppointmentWriter`, `HealthFormService`, `DepositService`, `WaitlistService`, `ConversationControlService`), the reactions, `test/booking-engine.e2e-spec.ts`. The effects come back as `EngineStep[]`; sending messages and cards from them (through the outbox) is stage 5, timers are stage 4.
