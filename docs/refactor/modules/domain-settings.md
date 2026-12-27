# settings (domain, T2)

> The studio configuration row and its slices: studio, cancellation policy, project policy, AI.

**Owns:** `Settings`  
**Built from:** `modules/settings`

## Today

- Files / lines / spec files: **17 / 799 / 4** (non-spec code)
- Files over 300 lines: none
- Files without a role suffix: 1 (`settings.defaults.ts`)
- Writes into tables it does not own: none
- Reads of other modules' tables: 0
- Entry points using Prisma directly: none

No import breaks the order once the moves below are done.

## Proposed

- keeps its sub-folders (`studio/`, `policy/`, `project-policy/`, `ai/`): they are slices of one row, so folders for grouping only, no nested module files
- `settings.defaults.ts` becomes `settings.rules.ts`

## Moves and deletions

| Item | Type |
|---|---|
| `onboarding` stops writing `Settings` directly and calls `SettingsService` | BC-005 |
| Delete `README.md` | preserving |

## Behavior changes

BC-005

## Done, and what differs from the plan above

- `settings.defaults.ts` is `settings.rules.ts`. `onboarding` writes the setup checklist through `SettingsService.setSetupChecklist(tx, value)`; it keeps the row lock and the transaction.

## Layout

Grouped by slice of the one `Settings` row; the root keeps the module and the row's own service and rules.

```
settings/             module, service, rules
  studio/             studio.controller, studio.dto, studio-settings.service
  policy/             policy.controller, policy.dto, policy.service, cancellation-policy.rules
  project-policy/     project-policy.controller, project-policy.dto, project-policy.service, project-policy.rules
  ai/                 ai-settings.controller, ai-settings.dto, ai-settings.service
```

- BC-038: `customer-bot/` (controller, service, dto): `GET`/`PATCH /v1/settings/customer-bot`, the new engine's settings for the app's "בוט לקוחות" screen.
- BC-174, BC-176, BC-177 (2026-12-25): `depositSession` and `depositTouchUp` are gone; the review links have defaults; `botTexts` has `arrivalInfo` and `tattooPreparation`, which may be empty.
- BC-173 (2026-12-25): `Settings.address` (BC-164) is gone; the address is an FAQ entry (BC-172).
- BC-120: `Settings.botContext`, the studio's own context for the bot, is one more field of those two routes (`BOT_CONTEXT_MAX` characters at most, stored trimmed). What the bot does with it is in `flows-booking-engine.md`.
