# onboarding (flow)

> First-run setup across `settings` and `staff`.

**Owns:** nothing  
**Built from:** `modules/onboarding`

## Today

- Files / lines / spec files: **5 / 262 / 1** (non-spec code)
- Files over 300 lines: none
- Files without a role suffix: none
- Writes into tables it does not own: settings (domain/settings) x1
- Reads of other modules' tables: 1
- Entry points using Prisma directly: none

No import breaks the order once the moves below are done.

## Proposed

- unchanged

## Moves and deletions

| Item | Type |
|---|---|
| The one direct `Settings` write goes through `SettingsService` | BC-005 |

## Behavior changes

BC-005

## Done, and what differs from the plan above

- Step 6b moved the flow to `src/flows/onboarding` unchanged (controller, dto, rules, service, module); the routes, tags and operation ids are as before.
- The checklist's locked read-modify-write was the last direct `Settings` access in the flow (`$transaction`, `SELECT … FOR UPDATE`, `tx.settings`). It is now `SettingsService.changeSetupChecklist(change)`, which replaces `setSetupChecklist(tx, …)`; the flow passes a function built from its own `parseChecklist` and `dismiss*` rules. The flow no longer imports Prisma.
- BC-086 (2026-12-20): the checklist became 12 setup steps in three stages, computed here from `settings`, `staff`, the caller's Google credential, `faq`, `closures`, `whatsapp` and the caller's push devices (`GET /onboarding/setup`, skip and hide routes). The flow now imports those domain modules; it still writes only through `SettingsService.changeSetupChecklist`.
- BC-202: the step `past_chats` (stage 3) is done once a past chat was brought in (`PastChatsService.exist`).
