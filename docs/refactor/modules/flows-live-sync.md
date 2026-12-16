# live-sync (flow)

> The live stream to the apps: the change log, relayed over one WebSocket (BC-066).

**Owns:** nothing (reads `change_log` through `platform/live`)

## Files

- `stream.gateway.ts`: `/v1/stream`, the entry point. Waits for `hello`, checks the token (`stream-auth.service.ts`, the same check as the HTTP guard), pings every 20 s, closes an expired or deactivated session with 4401.
- `relay.service.ts`: one queue for everything, so an app never gets a change twice or misses one: a pass reads the rows after the relay's head and broadcasts them to live clients; a `hello` catches a client up from its cursor (or sends `reset`) and makes it live.
- `entity.loader.ts`: rows to frames. Messages and inbox rows go whole (the REST JSON: `toMessageDto`, `ConversationsService.summaries`); a message or a bot turn brings its conversation's inbox row; every other entity goes as an id.
- `protocol.rules.ts`: the frames, the close codes, `latestPerEntity`.

The protocol, for the apps: [docs/live-stream.md](../../live-stream.md).

## Done

- BC-066 (2026-12-16). The SSE stream (`platform/events`, `TableChangesService`) stays beside it until the app has moved to the new stream (plan phase 4), then it is deleted.
- Not yet: `clientId` on a staff send (idempotent retries, the app's bubble matched by it) comes with the app's switch (phase 3), as it needs the Dart client regenerated.
