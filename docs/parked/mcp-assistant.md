# The staff assistant (MCP), parked

Removed from the build on 2026-11-30 (BC-021) to keep the first release small. Nothing was lost: the git tag **`parked/mcp-assistant`** points at the last commit that contains all of it.

## What it was

A staff-facing AI that answered questions about the studio and proposed actions (change an appointment, message a customer, work the waitlist) for a person to approve. 33 source files in `src/flows/assistant`, about 3,600 lines: an agent loop, a tool registry, approvals, read services, and the waitlist matcher. Notes from the refactor: `mcp-assistant-module-notes.md` in this folder.

It owned three tables (`mcp_conversations`, `mcp_messages`, `mcp_actions`) and the enums `McpChannel`, `McpRole`, `McpActionStatus`, and seven error codes (`assistant_conversation_not_found`, `assistant_model_failed`, `action_already_handled`, `action_failed`, `action_not_found`, `action_not_undoable`, `undo_window_closed`).

## What stopped working

- Staff conversations with the assistant, and approving its proposed actions.
- **Waitlist matching.** The matcher listened to `appointment.slot-freed`; the event is still published, and nothing reacts to it.

## Bring it back

1. Restore the files from the tag, without moving the branch:
   ```bash
   git checkout parked/mcp-assistant -- src/flows/assistant test/helpers/assistant.ts \
     test/assistant.e2e-spec.ts test/assistant-calendar.e2e-spec.ts test/assistant-tools.e2e-spec.ts \
     test/assistant-waitlist.e2e-spec.ts test/assistant-writes.e2e-spec.ts prisma/schema/assistant.prisma
   ```
2. Put back `mcpConversations McpConversation[]` on `Staff` in `prisma/schema/identity.prisma`, import `AssistantModule` in `src/app.module.ts`, and re-add the seven error codes to `src/platform/common/errors/error-catalogue.ts` and the three table owners to `scripts/check-structure.mjs`.
3. Create a **new** migration with `pnpm db:migrate` (never edit `park_mcp_assistant`); it recreates the tables.
4. The domain modules and the bot have moved on since the tag: expect to fix imports and run `pnpm verify`. Run `pnpm openapi:export` and `pnpm client:dart`.
5. Record it in `docs/refactor/behavior-changes.md` as a new BC.
