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
