# Live stream (BC-067)

One WebSocket at `wss://<api host>/v1/stream`. JSON text frames. It replaces the SSE stream at `/v1/events`, which stays until the app has moved.

## Connecting

1. Open the socket and send `{"type":"hello","token":"<access token>","cursor":"<cursor>"}`. Leave `cursor` out the first time. Without a `hello` within 10 seconds the server closes the socket.
2. The server answers with one of:
   - `{"type":"reset","cursor":"…"}`: load every screen from REST, then keep `cursor`. Sent for a first connection, a cursor the log cannot serve (pruned after a week, or from another database), or more than 2,000 missed rows.
   - `{"type":"changes",…}`: what happened since the cursor, each entity once, as it is now.
3. Then `{"type":"live","cursor":"…"}`. Every change from now on arrives as it commits.

Keep the cursor of the last frame you applied (`changes`, `reset` or `live`) and send it on the next `hello`. A reconnect then costs one frame instead of reloading every screen.

## Frames from the server

```json
{"type":"changes","cursor":"812:4410","sentAt":"2026-12-16T13:05:00.120Z","changes":[
  {"entity":"message","id":"m1","op":"upsert","conversationId":"c1","data":{ /* MessageDto */ }},
  {"entity":"conversation","id":"c1","op":"upsert","data":{ /* ConversationDto, the inbox row */ }},
  {"entity":"appointment","id":"a7","op":"upsert"},
  {"entity":"customer","id":"k2","op":"delete"}
]}
```

- `data`, when present, is the same JSON as the REST route that reads the entity. Today: `message` (`MessageDto`, with `conversationId` beside it) and `conversation` (`ConversationDto`). A new message, a delivery tick, a read mark, a waiting bot draft or a staff member's pin or mute also sends its conversation's inbox row.
- Without `data`, load that entity (or the screens that show it) from REST.
- Entities: `conversation`, `message`, `bot_turn`, `customer`, `health_form`, `appointment`, `waitlist_entry`, `booking_request`, `project`, `payment`, `deposit`, `staff`, `google_credential`, `notification`, `settings`, `closure`, `faq`, `time_block`, `template_wording`.
- Applying a frame twice does no harm: it always describes the entity as it is.
- `{"type":"ping","at":"…"}` every 20 seconds. Treat 45 seconds without any frame as a dead connection: close it and reconnect.

## Frames from the app

- `hello` (above), once.
- `{"type":"auth","token":"…"}` after refreshing the access token. An expired token without a refresh closes the socket (after a minute's grace).
- `{"type":"pong"}` is accepted but not needed; the server also uses WebSocket pings.

## Close codes

- `4401`: no valid token, token expired, or the staff member was deactivated. Refresh or sign in, then reconnect.
- `4400`: a frame the server cannot read.
- Anything else (network, deploy): reconnect with backoff (0.5 s doubling to 15 s, with jitter) and the last cursor.
