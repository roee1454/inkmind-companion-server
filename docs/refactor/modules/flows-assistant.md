# assistant (flow)

> The staff-facing AI: agent loop, tool registry, approvals, waitlist matching.

**Owns:** `McpConversation`, `McpMessage`, `McpAction`  
**Built from:** `modules/assistant`

## Today

- Files / lines / spec files: **26 / 3487 / 1** (non-spec code)
- Files over 300 lines: `assistant/tools/calendar.tools.ts` (365)
- Files without a role suffix: 6 (`assistant-labels.ts`, `assistant-mappers.ts`, `assistant-prompts.ts`, `assistant-tool.registry.ts`, `assistant-tool.ts`, `assistant.types.ts`)
- Writes into tables it does not own: conversation (domain/conversations) x1; stateTransition (platform/history) x1; customer (domain/customers) x1; waitlistEntry (domain/waitlist) x6
- Reads of other modules' tables: 40
- Entry points using Prisma directly: `analytics.tools.ts`, `calendar-read.tools.ts`, `calendar.tools.ts`, `conversation-read.tools.ts`, `customers.tools.ts`, `messaging.tools.ts`, `payments.tools.ts`, `projects.tools.ts`, `staff.tools.ts`, `waitlist.tools.ts`

Imports that break the order once files sit where this spec places them. Each one is fixed by an item in "Moves and deletions" (a pure rule moving down, a method on the owner, or an event):

| File | Imports | Rule broken |
|---|---|---|
| `assistant/assistant-agent.service.ts` | `integrations/ai/engine/history.ts` | flow imports a flow |
| `assistant/assistant.module.ts` | `bot/bot.module.ts` | flow imports a flow |
| `assistant/assistant.module.ts` | `conversation-actions/conversation-actions.module.ts` | flow imports a flow |

## Proposed

- unchanged in shape: `assistant.module/controller/dto`, `assistant-agent.service`, `assistant-conversations.service`, `assistant-actions.service`, `assistant-action-store.service`
- `tools/` become thin; the tool registry and tool base get role suffixes
- `waitlist-matcher.service.ts` stays; it subscribes to the slot-freed event

## Moves and deletions

| Item | Type |
|---|---|
| Stops importing `bot`: the model comes from `integrations/anthropic`, the sender from `whatsapp` | preserving |
| 10 of 11 tool files stop using Prisma | BC-005 |
| The matcher is triggered by an event instead of the relay | BC-003 |
| Direct writes to `WaitlistEntry` (5), `Conversation`, `Customer`, `StateTransition` go through owners | BC-005 |
| `calendar.tools.ts` (365 lines) is split by the responsibilities already in it | preserving |

## Behavior changes

BC-003, BC-005
