# health-declaration

- **Rules:** `validity.ts` (how long a declaration holds: `-1` never expires, `0` every appointment), `health-alerts.ts` (what to flag in the answers).
- **Webhook** (`POST /webhooks/health-declaration`, public, shared secret): the Google Form posts any shape of answers; `health-submission.ts` finds name and phone by their labels and turns the rest into medical notes. `HealthDeclarationWebhookService` finds or creates the customer, signs the declaration on the customer and the active appointment, and, only when the conversation waits for it (`AWAIT_HEALTH_NOTICE`), moves the booking on and tells the customer on WhatsApp. In every other case the customer gets nothing and staff are told.
