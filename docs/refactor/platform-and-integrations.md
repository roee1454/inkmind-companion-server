# Platform and integrations

Two areas that are not modules. Same idea as the module pages: today vs proposed. Status: applied. The "Today" column is the layout before the move, and every "(done)" in "Proposed" is in the code; `src/platform/` and `src/integrations/` are the current tree.

## platform/

What every module needs and that knows nothing of the studio. Merges today's `src/infra/*`, `src/common/*`, and four tiny modules (`outbox`, `events`, `health`, `well-known`). The rename is mechanical and is its own commit.

| Part | Today | Proposed |
|---|---|---|
| `prisma` | `infra/prisma` (3 files) | Gains the `Tx` type (now defined in `projects/project-stage.service.ts`, imported by 4 modules). Done: it lives in `prisma.service.ts` |
| `config` | `infra/config` (env schema) | Unchanged |
| `storage` | `infra/storage`: `ObjectStorage` abstract class with the S3 implementation and an in-memory one in `test/helpers` | Unchanged: two implementations exist, so it passes rule 13; on the allow-list |
| `mail` | `infra/mail` | Unchanged |
| `links` | `infra/links` | Unchanged |
| `events` | `infra/events` (SSE bus, ids only) + `modules/events` (the stream controller) | `events.module` (the bus) and `events-api.module` (the stream controller) stay two modules, see the note below. Step 3 added `event-bus.service.ts` (`AppEvents`, `on`, awaited `publish`, a listener's error is logged, never thrown) with its first emitter, BC-006. BC-003 adds its events to `AppEvents` |
| `attribution` | `StatusActor`, `Attribution` and `attribution()` lived in `appointments/appointment.rules.ts` and were imported by 11 files | `platform/history/attribution.ts` (step 4): they say who made a change, which is the `actor` of a history row |
| `outbox` | `modules/outbox` (3 files) | Moves here; gains `enqueueOutbox(tx, kind, payload, availableAt?)`, a function beside the service, so `appointments` stops writing `OutboxEvent` itself (done) |
| `history` | does not exist: `StateTransition` is written from 6 files (`conversation-state.service`, `appointment.writer`, `project-stage.service`, `assistant-message-sender`, `lifecycle-message.dispatcher`, `template-actions.service`) | New: `history.ts` with one function, `recordTransition(tx, entry)`, the only writer of the table (done). A function and not a service because it holds no state and a service would add a constructor argument to every class that logs a transition, which changes their unit tests. The entry carries the optional `outcome` and `meta` that two callers need. `recordDeletion` joined it in step 3: `DeletionLog` is the same kind of audit row (BC-005) |
| `live` | did not exist | BC-067: `ChangeLogService` reads `change_log` (written only by the database triggers of migration `live_change_log`) in commit order and prunes it after a week; `ChangeFeed` holds one `LISTEN change_log` connection outside Prisma's pool and wakes readers, with a 5-second poll under it. The stream itself is the flow `live-sync` |
| `health`, `well-known` | modules of 90 and 71 lines | Moved here with their module files, see the note below |
| auth guards | `common/auth` | Now `platform/common/auth`, otherwise unchanged (`JwtAuthGuard`, `RolesGuard`, decorators) |
| `crypto` module | did not exist (`PasswordService` was provided by `auth`) | `common/crypto/crypto.module.ts`, global, provides `PasswordService`, so `staff` does not depend on `auth` at runtime (step 3) |
| shared helpers | `common/{time,phone,text,crypto,pagination,errors,filters,http,concurrency}` | Moved to `platform/common/` unchanged (done). `PasswordService` joined `crypto`. `working-hours` and `studio-time` stay while they remain pure helpers |
| bootstrap | `main.ts`, `app.module.ts`, `app.setup.ts`, `openapi/export.ts` | `app.module.ts` is the only file allowed to import every module |

`openapi.json` listed paths in module registration order until BC-009 sorted it, so folding `health`, `well-known` and the events controller into `AppModule` or into one module reorders the file (tried: 81 moved lines). The contract is frozen, so they keep their module files and their place in `AppModule`. Folding them is a later change that needs an explicit sort in the OpenAPI export.

Today `platform` imports nothing from a domain or flow module except `app.module.ts`.

## integrations/

Vendor clients. They may not import `domain` or `flows`, and know nothing about the studio.

| Part | Today | Proposed |
|---|---|---|
| `whatsapp` | `integrations/whatsapp`: Meta client, types, webhook parser (776 lines, one file over 300) | Unchanged; the client file gets reviewed for a split |
| `anthropic` | The provider is in `bot/model-provider.service.ts` (23 lines); generation defaults and params in `integrations/ai/model` | New home for exactly those (done): `model-provider.client.ts` with `AnthropicModule`, `defaults.ts`, `generation-params.ts`. `BotModule` and `AssistantModule` both import `AnthropicModule`, so one provider instance serves both (each had its own before) |
| `google-calendar` | `google-calendar.api.ts` (176) and `google-oauth-state.ts` (46) inside the module of that name | Moved here as the pure API client and OAuth state (done), names unchanged |
| `hebcal` | `integrations/hebcal` | Unchanged |
| `audio` | `integrations/audio` (Groq whisper) | Unchanged |
| `web-push` | `devices/web-push.sender.ts` | Moved here as `web-push.client.ts`; the class is now `WebPushClient` (done) |
| `ai` | 2,642 lines: bot prompts, state prompts, fact guards, a Hebrew date resolver, the studio's address text, a config built from `Settings` that imports `modules/settings` | Dissolved. Studio knowledge goes to `flows/bot`; the two shared pieces go to `domain/whatsapp` (deterministic templates) and `domain/conversations` (staff-instruction tag) |

Resolved: `integrations/ai/engine/history.ts` imports the staff-instruction tag and the prompts index, so it is bot logic and moved to `flows/bot/turn/history.rules.ts`. `integrations/ai` no longer exists.
