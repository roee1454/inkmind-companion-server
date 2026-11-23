# assistant

The staff assistant: a chat per staff member in which the model reads studio data and **proposes** changes. Nothing is written until the person approves the card. Design and intentional differences: `docs/migration-plan.md` §12.8.

- **Tool sets** (`tools/`): staff, analytics, customers, payments, calendar (read and write), conversations (read), messaging (send), projects, waitlist. Each has `build(ctx)` for the model and `commit(name, args, actor)` for the approved mutation.
- **`AssistantToolRegistry`** is the single chokepoint: `requiresApproval`, `build`, `commit`. A write tool only pushes a proposal (`writeTool` in `assistant-tool.ts`); `AssistantAgentService` stores the proposals as `pending` actions after the turn.
- **Approval** (`AssistantActionsService`): approve runs the commit as the approving person; the status flip to `executing` is the lock; a failed change returns the action to `pending` (422 `action_failed` with the tool's message); `done` has a 5-minute undo window that only marks the action cancelled.
- **Ownership:** every endpoint is scoped to the caller's own chats and actions; someone else's reads as 404.
- **`WaitlistMatcherService`** (subscribes to `appointment.changed`: every cancellation frees a slot) opens a chat with the artist when a freed slot fits a waitlisted customer, with a pending `offer_waitlist_slot` action.
- **Tests:** `test/assistant*.e2e-spec.ts` (scripted model, fake WhatsApp), `assistant-prompts.spec.ts`.
