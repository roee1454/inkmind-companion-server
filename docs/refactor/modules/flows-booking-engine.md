# booking-engine (flow)

> The new bot engine of docs/bot-spec: runs machine events and the reactions between machines in one transaction. Runs only where `Settings.botEngine` is `machines` (nothing calls it before the cutover).

## Layout

- `booking-engine.module.ts`
- `booking-engine.service.ts`: `run` opens the transaction; `bookingRequest`, `appointment`, `deposit`, `healthForm` dispatch one event each and follow its reactions; an approved request becomes a held appointment with the health form and the deposit it needs
- `interpret/`: `interpretation.rules.ts` (the JSON a customer's message becomes, the prompt) and `interpreter.service.ts` (Haiku through `generateText` with `Output.object`; a failure or a bad answer is "not understood")
- `slots/`: `slot.rules.ts` (what the customer's words about a time mean: one start, a day, a choice of starts; the studio's rules on a slot: past, same day, beyond the horizon; the nearest free starts) and `slot.service.ts` (checks one slot against the calendar and the soft holds of other open requests)
- `turn/`: `turn.rules.ts` (what the conversation is about now, and what the engine does with a reading of the customer's message: an event on one entity, a slot check, a question, a reply, or staff), `request.rules.ts` (the request's facts from its stored and new details), `question.rules.ts` (what the bot waits for after the turn, with its numbered options), `turn.service.ts` (one customer turn: bare answers read without the model, the slot checked before the transaction, the machines, the next question and the turn log in one transaction)
- `timers/`: `timer.rules.ts` (which timers a move starts, the hold deadline with its pauses, the quiet-customer delay), `scheduler.service.ts` (sets them after commit), `timer.queue.ts` and `timer.worker.ts` (BullMQ `booking-timer`)
- `booking-engine.rules.ts`: which event each move causes elsewhere, the appointment facts (requirements met, staff review pending, cutoff, closable), the deposit per kind

Each entity is written by its own module through a `move` method built on `platform/machines/run-machine.ts` (compare-and-set on `version`, a `state_transitions` row with the event and the effects, a REJECTED row for a refused event). A reaction its target does not accept is skipped, not recorded.

## Done

- Stage 3: the runner, the owners' `move` methods (`BookingRequestsService`, `AppointmentWriter`, `HealthFormService`, `DepositService`, `WaitlistService`, `ConversationControlService`), the reactions, `test/booking-engine.e2e-spec.ts`. The effects come back as `EngineStep[]`; sending messages and cards from them (through the outbox) is stage 5, timers are stage 4.
- Stage 4: timers. A timer carries the state and version it was set for and does nothing when it fires on anything else, so none is ever cancelled. The hold runs in real hours plus the time a proof or a flagged form waited for staff (from `state_transitions`); the quiet-customer timers count from `lastCustomerAt`; waits for staff and waitlist offers count in bot hours (`domain/settings/bot/bot-hours.rules.ts`, `Settings.botActiveHours` read through `botActiveHoursSchema`); timers that write to the customer wait for the bot's hours. The worker does not start under test; `FakeBookingTimerQueue` keeps the jobs.
- Stage 5, first part: the interpreter (`ModelProvider.interpreter()`, scripted in tests by `ScriptedModels.interpretations`). The date resolver moved to `domain/booking-requests/datetime` and was fixed (BC-033). Slot checks (`slots/`) against availability and the soft holds of open requests. The turn (`turn/`): `TurnService.handle`, tested in `test/booking-engine-turn.e2e-spec.ts`. Artists' time off is not read yet (`artistAway` is false). The soft hold is the `awaiting_staff` state itself (`BookingRequestsService.move` writes it).
