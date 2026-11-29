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

| File                                   | Imports                                               | Rule broken         |
| -------------------------------------- | ----------------------------------------------------- | ------------------- |
| `assistant/assistant-agent.service.ts` | `integrations/ai/engine/history.ts`                   | flow imports a flow |
| `assistant/assistant.module.ts`        | `bot/bot.module.ts`                                   | flow imports a flow |
| `assistant/assistant.module.ts`        | `conversation-actions/conversation-actions.module.ts` | flow imports a flow |

## Proposed

- unchanged in shape: `assistant.module/controller/dto`, `assistant-agent.service`, `assistant-conversations.service`, `assistant-actions.service`, `assistant-action-store.service`
- `tools/` become thin; the tool registry and tool base get role suffixes
- `waitlist-matcher.service.ts` stays; it subscribes to the slot-freed event

## Moves and deletions

| Item                                                                                                  | Type       |
| ----------------------------------------------------------------------------------------------------- | ---------- |
| Stops importing `bot`: the model comes from `integrations/anthropic`, the sender from `whatsapp`      | preserving |
| 10 of 11 tool files stop using Prisma                                                                 | BC-005     |
| The matcher is triggered by an event instead of the relay                                             | BC-003     |
| Direct writes to `WaitlistEntry` (5), `Conversation`, `Customer`, `StateTransition` go through owners | BC-005     |
| `calendar.tools.ts` (365 lines) is split by the responsibilities already in it                        | preserving |

## Behavior changes

BC-003, BC-005

## Done, and what differs from the plan above

- The flow lives in `src/flows/assistant`. It imports no other flow: `BotModule` was already unused and is gone, and the module imports `ConversationsModule` instead. `coalesceHistory` (pure, used by the bot too) moved to `integrations/anthropic/coalesce-history.ts` with its tests, which is what the "flow imports a flow" row asked for. The matcher is no longer exported; it listens to `appointment.slot-freed` (BC-003).
- Routes, tags and operation ids are unchanged (controller class names kept), so `openapi.json` is byte-identical.
- No tool file uses Prisma. Reads go through four read services in the flow, grouped by what a tool set looks at: `AssistantCalendarReads` (appointments, staff, hours), `AssistantCustomerReads` (customer file, project), `AssistantConversationReads` (chats and messages), `AssistantMoneyReads` (ledger, business summary). Waitlist reads became methods on `WaitlistService` (`list`, `withCustomer`, `withCustomerAndOffer`, `watchingForArtist`), because the matcher read the same table. Reads are free (rule 6); these services only exist so the entry points stay free of Prisma.
- The two remaining writes outside the owner went through owners: `CustomersService.addNote` (the note goes on top, dated) and `ConversationsService.startForCustomer`, which opens the conversation and writes the transition (the sender passes `status: staff_handling`, `actor: staff`).
- The business-summary arithmetic is a rule now (`business-summary.rules.ts`), and the close-session preview is `tools/calendar-diffs.rules.ts`. That split took `calendar.tools.ts` from 363 to 290 lines.
- Files got role suffixes: `assistant-labels.rules`, `assistant-prompts.rules`, `assistant.rules` (the diff and tool-call types), `assistant-tool.rules` (tool contracts), `assistant-tool.tools` (`readTool`, `writeTool`, the fuzzy name match), `assistant.mapper`, `assistant-tool-registry.service`.

## Layout

Files are grouped by concept; the root keeps the module, the controller and the conversation's own files. Class names are unchanged.

```
assistant/            module, controller, dto, mapper, rules, assistant-conversations.service
  agent/              agent.service, tool-registry.service, tool.rules, tool.tools, prompts.rules, labels.rules
  actions/            actions.service, action-store.service, message-sender.service
  reads/              calendar-reads.service, conversation-reads.service, customer-reads.service,
                      money-reads.service, business-summary.rules
  tools/              analytics, conversation-read, customers, messaging, payments, projects, staff,
                      waitlist (.tools), waitlist-matcher.service
    calendar/         calendar.tools, calendar-read.tools, calendar-commits.service, calendar-diffs.rules
```
