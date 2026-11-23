# Platform and integrations

Two areas that are not modules. Same idea as the module pages: today vs proposed.

## platform/

What every module needs and that knows nothing of the studio. Merges today's `src/infra/*`, `src/common/*`, and four tiny modules (`outbox`, `events`, `health`, `well-known`). The rename is mechanical and is its own commit.

| Part | Today | Proposed |
|---|---|---|
| `prisma` | `infra/prisma` (3 files) | Gains the `Tx` type (now defined in `projects/project-stage.service.ts`, imported by 4 modules) |
| `config` | `infra/config` (env schema) | Unchanged |
| `storage` | `infra/storage`: `ObjectStorage` abstract class with the S3 implementation and an in-memory one in `test/helpers` | Unchanged: two implementations exist, so it passes rule 13; on the allow-list |
| `mail` | `infra/mail` | Unchanged |
| `links` | `infra/links` | Unchanged |
| `events` | `infra/events` (SSE bus, ids only) + `modules/events` (the stream controller) | One module. Gains typed async listeners for BC-003 |
| `outbox` | `modules/outbox` (3 files) | Moves here; gains `enqueue(tx, kind, payload)` so `appointments` stops writing `OutboxEvent` itself |
| `history` | does not exist: `StateTransition` is written from 6 files (`conversation-state.service`, `appointment.writer`, `project-stage.service`, `assistant-message-sender`, `lifecycle-message.dispatcher`, `template-actions.service`) | New, one service: `record(tx, entity, id, from, to, actor, reason)`. The only writer of the table |
| `health`, `well-known` | modules of 90 and 71 lines | Folded in as plain controllers |
| auth guards | `common/auth` | Unchanged (`JwtAuthGuard`, `RolesGuard`, decorators) |
| shared helpers | `common/{time,phone,text,crypto,pagination,errors,filters,http,concurrency}` | Unchanged. `PasswordService` joins `crypto`. `working-hours` and `studio-time` stay while they remain pure helpers |
| bootstrap | `main.ts`, `app.module.ts`, `app.setup.ts`, `openapi/export.ts` | `app.module.ts` is the only file allowed to import every module |

Today `platform` imports nothing from a domain or flow module except `app.module.ts`.

## integrations/

Vendor clients. They may not import `domain` or `flows`, and know nothing about the studio.

| Part | Today | Proposed |
|---|---|---|
| `whatsapp` | `integrations/whatsapp`: Meta client, types, webhook parser (776 lines, one file over 300) | Unchanged; the client file gets reviewed for a split |
| `anthropic` | The provider is in `bot/model-provider.service.ts` (23 lines); generation defaults and params in `integrations/ai/model` | New home for exactly those: the provider, defaults, generation params |
| `google-calendar` | `google-calendar.api.ts` (176) and `google-oauth-state.ts` (46) inside the module of that name | Moves here as the pure API client and OAuth state |
| `hebcal` | `integrations/hebcal` | Unchanged |
| `audio` | `integrations/audio` (Groq whisper) | Unchanged |
| `web-push` | `devices/web-push.sender.ts` | Moves here as a client |
| `ai` | 2,642 lines: bot prompts, state prompts, fact guards, a Hebrew date resolver, the studio's address text, a config built from `Settings` that imports `modules/settings` | Dissolved. Studio knowledge goes to `flows/bot`; the two shared pieces go to `domain/whatsapp` (deterministic templates) and `domain/conversations` (staff-instruction tag) |

Open item: `integrations/ai/engine/history.ts` (217 lines) imports the staff-instruction tag and the prompts index, so it is bot logic and moves to `flows/bot`. The assistant imports one file from `engine`; the move step checks whether that part is vendor-neutral and, if so, moves it to `integrations/anthropic` instead.
