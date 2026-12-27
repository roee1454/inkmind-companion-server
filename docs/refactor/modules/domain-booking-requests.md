# booking-requests (domain, T7)

> A customer's way to a held appointment: kind, artist, details and slot (docs/bot-spec/01-booking-request.md). New with the bot engine of docs/bot-spec (BC-032).

**Owns:** `BookingRequest`

## Layout

- `booking-requests.module.ts`
- `booking-requests.service.ts`: the only writer of `booking_requests`
- `booking-requests.rules.ts`: the Zod schemas of the JSON columns (`details`, `estimate`) and `detailsComplete`
- `machine/machine.rules.ts`: the booking request machine (states, events, guards, effects), pure
- `datetime/`: the Hebrew date resolver, moved from `flows/bot` so the old bot and the new engine share it

Placed at T7, above `appointments` (T6): an approved request creates a held appointment through `AppointmentWriter`, so it imports `appointments`, never the other way round.

## Done

- Stage 2 (BC-032): table, partial unique index (one open request per customer), the machine and its spec. Nothing writes rows yet; the machine runner of stage 3 does.
- BC-106, BC-108: `startReplacement` and `startAfterStudioCancel` carry the `participant`; the latter opens nothing beside another open request of the same person. `keepSlotWords` keeps the new time of a move.
- BC-130, BC-131: `followArtist` moves the open requests about an appointment, or of a project, from the previous artist to the new one and drops their quiet hold.
