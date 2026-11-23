# closures

Days the studio is closed (`/closures`). Any member reads; admins write.

- **Kinds:** a one-time closure matches its exact date; a recurring one matches month and day every year. `source` is `manual` or `hebcal`. Dates are `YYYY-MM-DD` and must be real calendar dates.
- **Holidays:** `GET /closures/holidays?includeMinor=` returns ten years of Jewish holidays from Hebcal.com (cached for a day, 10 s timeout; an outage is a 502 `hebcal_unavailable`). Hebcal's licence asks that the UI credit Hebcal.com. `POST /closures/batch` creates the picked ones in one transaction and skips duplicates, so picking the same holiday twice adds nothing.
- **Booking gate:** `ClosuresService.isClosedOn(date)` is what the bot and manual booking call to refuse a closed day (P3/P4). Matching is the pure `matchClosureForDate`.
- **Owns table:** `studio_closures`. **Calls out to:** `HebcalClient` (`src/integrations/hebcal`).
