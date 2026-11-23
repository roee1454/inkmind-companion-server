# time-blocks

Time an artist is unavailable (reserve duty, vacation, a meeting). Owns table `time_blocks` (`startTime`, `endTime`, may span days; a check keeps the end after the start).

- `GET /time-blocks`, `POST /time-blocks`, `DELETE /time-blocks/:id`. Admins manage everyone's blocks, an artist their own (403 otherwise).
- **Availability:** `BotAppointmentsService` reads blocks as busy time (same-day checks clip a block to the day; range queries cut it into one segment per day), so the bot, the assistant's `find_free_slots` and manual-booking checks stop offering those slots. A block never moves or cancels an appointment: the response counts `conflictingAppointments`.
- **Replaces** the old assistant's `block_artist_time`, which stored a customer-less appointment with a made-up name.
