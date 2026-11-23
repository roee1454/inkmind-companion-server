# google-calendar

Each artist can connect their own Google calendar. Owns table `google_credentials` (tokens encrypted with `ENCRYPTION_KEY`).

- **Connect:** `POST /staff/:staffId/google-calendar/connect` returns Google's consent URL for the app to open; Google then calls `GET /google-calendar/oauth/callback` (public, the redirect URI registered in Google Cloud Console), which verifies the signed state, stores the tokens, pushes the upcoming confirmed appointments and redirects to the app.
- **Sync** (`GoogleSyncService.sync`): a confirmed appointment with an artist and a settled-or-not-required deposit is an event; anything else removes the event. Failure: `push_failed` plus a notification. Nobody calls it by hand: the writer queues a `gcal_sync_appointment` outbox row in the change's transaction, and `GoogleOutboxHandler` drains it when `appointment.changed` fires (a row that did not finish is retried by the outbox tick). `push` (never throws) is for the retry button and for an artist connecting.
- **Busy time** (`GoogleBusyService`, which implements scheduling's `GoogleBusyPort`; the module is global so scheduling does not import it): the artist's personal events block slots.
- **Outbox:** `gcal_delete_event` rows (written when an appointment is deleted) are drained by `OutboxService`.
- Everything that talks to Google is `GoogleCalendarApi`: replace it in tests.
