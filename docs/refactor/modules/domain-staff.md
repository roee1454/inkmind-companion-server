# staff (domain, T1)

> Team members, roles, avatars, and the stored Google credential of each artist.

**Owns:** `Staff`, `GoogleCredential`  
**Built from:** `modules/staff` + the credential part of `modules/google-calendar`

## Today

- Files / lines / spec files: **8 / 922 / 2** (non-spec code)
- Files over 300 lines: none
- Files without a role suffix: none
- Writes into tables it does not own: deletionLog (flows/data-deletion) x1
- Reads of other modules' tables: 2
- Entry points using Prisma directly: `google-calendar.controller.ts`

Imports that break the order once files sit where this spec places them. Each one is fixed by an item in "Moves and deletions" (a pure rule moving down, a method on the owner, or an event):

| File | Imports | Rule broken |
|---|---|---|
| `google-calendar/google-calendar.controller.ts` | `google-calendar/google-sync.service.ts` | domain imports a flow |
| `staff/staff.dto.ts` | `auth/auth.dto.ts` | tier 1 -> 2 |
| `staff/staff.service.ts` | `auth/password.service.ts` | tier 1 -> 2 |
| `staff/staff.service.ts` | `auth/token.service.ts` | tier 1 -> 2 |

## Proposed

- `staff.module/controller/service/dto/rules`
- `google-credentials.service.ts` and `staff-google-calendar.controller.ts` (the OAuth connect and status routes, same paths)
- the `staffRoleSchema` (now in `auth.dto.ts`) lives in `staff.dto.ts`

## Moves and deletions

| Item | Type |
|---|---|
| `google-credentials.service`, `google-calendar.controller`, `google-calendar.dto` move in; the controller loses its direct Prisma use | preserving |
| `PasswordService` (hashing) moves to `platform/common/crypto`; `staff` stops importing `auth` | preserving |
| `staffRoleSchema` moves from `auth.dto` to `staff.dto` | preserving |
| `auth` stops writing `Staff` directly; it calls `StaffService` (`createFromInvite`, `setPassword`, `recordLogin`) | BC-005 |
| Deactivating or deleting a staff member revokes their tokens through an event `auth` listens to | BC-006 |
| The `deletionLog` write in `staff.service` goes through the `data-deletion` flow | BC-005 |

## Behavior changes

BC-005, BC-006
