# waitlist (domain, T0)

> Who is waiting for an earlier slot, and the status each entry moves through. A new module: today the table has no owner and is written from four places.

**Owns:** `WaitlistEntry`  
**Built from:** nothing yet (code lives in `appointments/appointment-cleanup.ts`, `assistant/tools/waitlist.tools.ts`, `bot/tools/waitlist.tools.ts` and `assistant/waitlist-matcher.service.ts`)

## Today

This module does not exist today; see "Built from".

## Proposed

- `waitlist.module.ts`
- `waitlist.service.ts`: create, cancel, offer, accept, decline, expire, and `releaseFor(tx, appointmentId)`
- `waitlist.rules.ts`: which status may follow which (from `WaitlistStatus`), pure
- no controller today; add one only when the app needs an endpoint

Placed at T0: it needs no other domain module, and `appointments` (T6) must be able to import it to release entries when an appointment is deleted.

## Moves and deletions

| Item | Type |
|---|---|
| `releaseWaitlistEntries` (appointments/appointment-cleanup.ts) becomes `WaitlistService.releaseFor`, still called inside the appointment delete transaction | preserving |
| 12 direct `waitlistEntry` writes (assistant 6 with the matcher, bot 2, and the 4 in appointment delete) become service methods | BC-005 |
| The matcher stays in `flows/assistant` (it creates assistant approvals); only its trigger changes | BC-003 |

## Behavior changes

BC-003, BC-005

## Done, and what differs from the plan above

- `waitlist.service.ts` has the methods the 12 writes needed: `add`, `cancel`, `attachOffer`, `markOffered`, `accept`, `decline`, `cancelWatchingFor`, `releaseFor`. `expire` and "booked" have no writer today and were not added.
- No `waitlist.rules.ts`: nothing decides which status may follow which today, and enforcing a table would change behavior. Add it with the first rule.
- New engine (BC-042): `waitlist.rules.ts` holds the window of an entry without an appointment (`waitlistWindowSchema`, `windowAround`), which freed slot fits which entry (`offerStart`), the offered start (`offeredAt`) and the place in line (`placeInLine`). The service adds `join`, `activeFor`, `active`, `waiting`, `offeredBlocks` and `forStaff`; `GET /v1/waitlist` (`waitlist.controller.ts`) lists live entries for staff (W11). The offer flow itself is in `flows/booking-engine/waitlist`.
- BC-105: `offerStart` and `placeInLine` compare the calendar day, and `attachCurrent` puts an entry on the appointment being moved.
- BC-150: `forStaff` also returns what an entry links to: the conversation, the artist, the appointment it would move and the piece (that appointment's, else the conversation's active one).
- BC-151: `move` takes the id of the staff member who ran the event; the route that removes an entry is in `flows/booking-engine/waitlist` (it needs the engine).
- BC-160: an entry keeps the freed slot it is offered (`offeredStaffId`, `offeredMinutes`, written by `rememberOffered`), since staff may move the appointment that freed it; `offeredBlocks` reads them.
