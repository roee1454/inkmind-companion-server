# bot (flow)

> The customer-facing AI: turn queue and debounce, prompts, tools, fact guards, escalation, status.

**Owns:** nothing (the turn phase of a conversation is written through `conversations`)  
**Built from:** `modules/bot` + `modules/conversation-turns` + everything with studio knowledge in `integrations/ai`

## Today

- Files / lines / spec files: **45 / 5316 / 7** (non-spec code)
- Files over 300 lines: `integrations/ai/tools/datetime/date-resolution-engine.ts` (483), `bot/bot-turn.service.ts` (403), `bot/tools/creation.tools.ts` (328)
- Files without a role suffix: 24 (`history.ts`, `text-cleanup.ts`, `base-prompt.ts`, `build-system-prompt.ts`, `index.ts`, `project-context.ts`, `state-prompts.ts`, `temporal.ts`, `tool-explanations.ts`, `types.ts`, `studio-agent-config.ts`, `booking-scope.ts`, ...)
- Writes into tables it does not own: conversation (domain/conversations) x5; project (domain/projects) x1; waitlistEntry (domain/waitlist) x2; message (domain/conversations) x1
- Reads of other modules' tables: 20
- Entry points using Prisma directly: `artist.tools.ts`, `creation.tools.ts`, `health-declaration.tools.ts`, `support.tools.ts`, `waitlist.tools.ts`, `conversation-turn.worker.ts`

Imports that break the order once files sit where this spec places them. Each one is fixed by an item in "Moves and deletions" (a pure rule moving down, a method on the owner, or an event):

| File | Imports | Rule broken |
|---|---|---|
| `bot/bot.module.ts` | `google-calendar/google-calendar.module.ts` | flow imports a flow |
| `bot/tools/bot-tools.factory.ts` | `google-calendar/google-sync.service.ts` | flow imports a flow |
| `bot/tools/tool-context.ts` | `google-calendar/google-sync.service.ts` | flow imports a flow |

## Proposed

- `bot.module.ts`
- `turn/`: `bot-turn.service` (403 lines: split by responsibility), queue, scheduler, worker, timing
- `prompts/` (state prompts, base prompt, system prompt, project context, temporal, tool explanations; pure)
- `datetime/` (Hebrew date resolver, lexicon, time extraction; about 750 lines, pure `.rules`)
- `tools/` (thin `*.tools.ts`: validate, call a domain service, format)
- `fact-guards.rules.ts`, `booking-scope.rules.ts`
- `bot-config.service.ts` (from `studio-agent-config`)
- `escalator.service.ts`
- `bot-status.*` (from `agent-status.*`, named for who it serves)

## Moves and deletions

| Item | Type |
|---|---|
| `bot-appointments.service` leaves for `appointments`; `inquiry-project.service` for `projects`; `ModelProvider` for `integrations/anthropic` | preserving |
| `google-busy.port.ts` and `BotTurnRunner` deleted: the webhook no longer calls the bot; it emits an event and the bot listens | BC-003 |
| `platform/common/concurrency/debounce-scheduler.spec.ts` imports the bot's `INBOUND_MESSAGE_DEBOUNCE_MS`; when the turn files move it must use a constant of its own, or `platform-is-the-bottom` fails | preserving |
| `TurnStateModule` deleted (done in step 3): the debounce scheduler and the turn registry both live in `conversations`, see its page | preserving |
| The 5 `*.tools.ts` files and the turn worker that use Prisma call domain services instead (the assistant has 10 more, see its page) | BC-005 |
| Studio knowledge leaves `integrations/ai` (state prompts, fact guards, address text, settings config) and lands here | preserving |
| All other `bot` writes to `Conversation` (5), `Project`, `WaitlistEntry`, `Message` go through the owners | BC-005 |

## Behavior changes

BC-003, BC-005
