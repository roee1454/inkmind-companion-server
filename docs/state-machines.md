# State machines: redesign proposal

Status: **parked design, written 2026-11-22. Not scheduled.** Revisit once the whole server has been ported to Nest (after P6 cutover). During the migration the state machine is ported as it is, so a failure in the new server can never be blamed on a changed model.

Everything below was derived from reading the old repo (`src/features/conversations/server/state-machine.ts`, `utils/state-drift.ts`, `server/reconciler.server.ts`, `src/features/calendar/utils/appointment-transitions.ts`, `pocketbase/pb_hooks/lib/*`). The event names are proposals, to be reconciled against the 619 existing tests when this is picked up.

## 1. What is awkward today

1. **The same fact is stored in several places.** `AWAITING_APPOINTMENT` is "there is a confirmed appointment". `PROJECT_IN_PROGRESS` is "the project is in progress and nothing is booked". The lifecycle reconciler and `state-drift.ts` (about 180 lines) exist only to repair contradictions between a conversation's stored state and these facts. `customers.lead_stage` was the same problem and was deleted after it drifted.
2. **Transitions are destination-driven.** Callers say "go to X" with a free-text `reason`. The 30-odd reasons in the code mix events (`deposit_received_confirmed`), function names (`staffConfirmCancellation`) and prose-like codes (`staff_confirmed_cancel_request`), so the log cannot be queried reliably. The 12-state table has about 50 edges, and `STAFF_OVERRIDE_TARGETS` bypasses part of it from any state.
3. **Three machines, three implementations:** the conversation table in code, appointment status in a util plus a hook, project stage derived in a hook. Payments and the waitlist have statuses but no machine.
4. **Cross-axis combinations are unchecked.** `Conversation.status` (who drives: `bot_active`, `escalated`, `staff_handling`, `closed`) is rightly a separate axis from `state` (the funnel), but nothing says `closed` with `AWAIT_PAYMENT` is illegal.

## 2. Target model

### 2.1 Derive instead of store
Project stage already works this way (`deriveProjectStage`: a pure function of milestones and appointments). Extend the idea to the conversation funnel.

Facts are the truth: appointments, payments, project, health declaration, NPS. The conversation stores only what is genuinely dialogue: `NEW`, `WANTS_TO_BOOK`, `COLLECTING_INFO`, `WAITLIST` (what the customer has said and where the bot is in gathering info). A pure function `deriveFunnelState(conversation, facts)` returns one of the **same 12 names**, so prompts (`state-prompts.ts`) and tests keep working unchanged.

Draft derivation (first match wins, to be validated):

| Facts | Derived state |
|---|---|
| Stored dialogue state is `NEW`, `WANTS_TO_BOOK`, `COLLECTING_INFO` or `WAITLIST`, and no open appointment | the stored state |
| Open `pending` appointment, no price yet | `AWAIT_PRICE_OFFER` |
| Pending, priced, health declaration required and not valid | `AWAIT_HEALTH_NOTICE` |
| Pending, priced, deposit required and not verified | `AWAIT_PAYMENT` |
| Pending, deposit verified (or not required), slot not confirmed | `AWAIT_FINAL_CONFIRMATION` |
| Appointment `confirmed` in the future | `AWAITING_APPOINTMENT` |
| Session `completed`, project not closed, nothing booked | `PROJECT_IN_PROGRESS` |
| Feedback asked (`npsSentAt`) and `npsScore` empty | `AWAIT_NPS_SCORE` |
| Project completed or lost, nothing open | `COMPLETED` |

These rules already exist in reverse inside `state-drift.ts` (HOLD_FLOW_STATES, BOOKING_STATES, `afterNothingBooked`), which is the strongest evidence that the derivation is expressible. Open question: states such as the stored "customer explicitly stopped" need a stored marker, so some columns remain.

### 2.2 Events instead of destinations
Callers send an event; the machine chooses the target using guards over facts, checks the actor is allowed to send it, applies it, and logs it.

```ts
// Declarative definition, one per machine (src/common/state-machine/)
export const conversationMachine = defineMachine({
  name: 'conversations',
  states: ConversationState,                    // the Prisma enum, single source of truth
  events: {
    price_quoted: {
      from: ['AWAIT_PRICE_OFFER'],
      actors: ['staff', 'bot'],
      to: (f) => (f.healthDeclarationRequired ? 'AWAIT_HEALTH_NOTICE' : 'AWAIT_PAYMENT'),
    },
    deposit_verified: { from: ['AWAIT_PAYMENT'], actors: ['staff', 'system'], to: 'AWAIT_FINAL_CONFIRMATION' },
    staff_reopen_payment: { from: '*', actors: ['staff'], to: 'AWAIT_PAYMENT', override: true },
  },
});
```

Effects: `reason` stops being prose (it becomes the event name, plus an optional free note), the "who may do what" matrix lives in one table, and the staff override becomes a set of explicit `staff_*` events instead of a special case.

### 2.3 One generic engine
`StateMachineEngine` provides validate, guard evaluation, `$transaction`, `StateTransition` logging (APPLIED, or REJECTED written outside the failing transaction), notification on rejection, and outbox hooks. Machines are plain data:

| Machine | Entity column | Events (draft) |
|---|---|---|
| Conversation funnel | `Conversation.state` | `intent_to_book`, `route_chosen`, `hold_created`, `waitlist_joined`, `slot_offered`, `price_quoted`, `health_declaration_submitted`, `deposit_verified`, `customer_confirmed`, `staff_confirmed_booking`, `hold_released`, `appointment_completed`, `feedback_requested`, `feedback_answered`, `feedback_timeout`, `customer_returned`, `lead_expired`, `staff_reset`, `staff_reopen_price/health/payment/scheduling` |
| Appointment status | `Appointment.status` | `hold_created`, `slot_confirmed`, `staff_confirmed`, `customer_cancelled`, `studio_cancelled`, `session_completed`, `no_show_marked`, `reinstated` (and `rescheduled`, a non-status event that logs old and new time) |
| Payment status | `Payment.status` | `receipt_submitted`, `payment_verified`, `payment_rejected`, `payment_voided` |
| Waitlist status | `WaitlistEntry.status` | `slot_matched` (offered), `offer_accepted`, `offer_declined`, `booking_completed`, `entry_cancelled`, `entry_expired` |
| Project stage | `Project.stage` | none: stays derived (`deriveProjectStage`) |

Tests come from the definition: every (from, event) pair is exercised, the state set must equal the Prisma enum, and every event must be reachable.

### 2.4 Cross-axis rules
Declared next to the conversation machine and checked by the engine, for example: `status = closed` allows only `customer_returned` and staff events; `status = staff_handling` blocks bot-actor events; a rejected combination is logged as `REJECTED` like an illegal move.

### 2.5 Explicitly not doing
Event sourcing (the append-only `StateTransition` log is enough), an XState dependency (the machines are small and declarative data is easier for an agent to read), and Postgres triggers or transition tables (rules stay in code, one place, with tests).

## 3. Rollout plan (after the Nest port is finished)

1. **Port as is (P4, already planned).** Same states, same table, same tests. Only the container changes (Nest service, Prisma). No behavior change.
2. **Add `StateTransition.event` (done in the schema now).** From the first day the new server logs the event name next to the free-text reason, so real usage data accumulates before any redesign.
3. **Introduce the generic engine and events** for the conversation first, behind the same `transition()` entry point, mapping each existing call site to an event. Convert appointment, payment and waitlist afterwards. Behavior identical, verified by the ported tests.
4. **Shadow-run the derivation.** `deriveFunnelState` runs on each tick and on each transition, compares with the stored state, logs disagreements (conversation id, stored, derived, facts). No effect on behavior. This replaces the reconciler's guesswork with measured data.
5. **Decide with data.** If disagreements are explained by real bugs or by stored-only dialogue facts, fix those and keep going. After a clean period (suggested: two weeks with zero unexplained disagreements), stop storing the derivable states.
6. **Remove what is superseded** in the same change: the `TRANSITIONS` table, `STAFF_OVERRIDE_TARGETS`, `canTransition`, `state-drift` and the reconciler (or reduce the reconciler to an alert on shadow disagreements), `appointment-transitions.ts` transition tables, and free-text `reason` values that duplicate an event.

## 4. Schema decisions already taken
- `StateTransition.event String?` added now (nullable: ported rows and old data have none).
- `Conversation.state` stays a stored enum until step 5. No other schema change is needed for steps 1 to 4.

## 5. Risks and open questions
- Some derivation rules depend on conversational intent (customer said "never mind") that no fact records. Those need a small stored marker; find them in the shadow run.
- The bot's tools call `transition()` with a destination and a prose reason. Moving them to events touches every tool in `src/integrations/ai/tools`, and the model sees tool results, so wording changes must be tested against `docs/customer-agent-redesign/reference-conversations.md`.
- `AWAIT_PAYMENT` after a staff re-quote and similar "go back" edges are the least regular part of the table; they will need explicit events, not a generic "back".
- Decide whether a rejected event should also notify staff in every case (today it does for conversations only).
