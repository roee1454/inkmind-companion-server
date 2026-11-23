# google-calendar

Each artist can connect their own Google calendar. Owns table `google_credentials` (tokens encrypted with `ENCRYPTION_KEY`).

- **Connect:** `POST /staff/:staffId/google-calendar/connect` returns Google's consent URL for the app to open; Google then calls `GET /google-calendar/oauth/callback` (public, the redirect URI registered in Google Cloud Console), which verifies the signed state, stores the tokens, pushes the upcoming confirmed appointments and redirects to the app.
- **Sync** (`GoogleSyncService.push`, never throws): a confirmed appointment with an artist and a settled-or-not-required deposit is an event; anything else removes the event. Failure: `push_failed` plus a notification.
- **Busy time** (`GoogleBusyService`, the bot's `GoogleBusyPort`): the artist's personal events block slots.
- **Outbox:** `gcal_delete_event` rows (written when an appointment is deleted) are drained by `OutboxService`.
- Everything that talks to Google is `GoogleCalendarApi`: replace it in tests.
