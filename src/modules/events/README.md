# events

`GET /v1/events`: a Server-Sent Events stream of changes, so the app refreshes what it shows without polling. Events carry **ids only** and are emitted after the change commits (`src/infra/events`): `message.created`, `conversation.updated`, `appointment.updated`, `notification.created`, `notification.changed`, `customer.updated`, `staff.updated`, plus a `heartbeat` every 25 seconds.

- Authenticate with the `Authorization: Bearer` header. A browser `EventSource` cannot send it, so use a fetch-based client (Ktor can). The token is never accepted in the URL.
- Events are not replayed: after a reconnect, refetch what is on screen. One API instance serves the studio, so an in-process subject is enough; a second instance would need Redis pub/sub inside `EventsService` and nowhere else.
- Emit from the service that owns the change, never from a controller. Not in the OpenAPI schema (SSE has no schema); the operation's description lists the event names.
