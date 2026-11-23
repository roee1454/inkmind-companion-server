# auth (domain, T2)

> Login, refresh, invite acceptance and password reset. The guards stay in `platform`.

**Owns:** `RefreshToken`, `PasswordResetToken`  
**Built from:** `modules/auth`

## Today

- Files / lines / spec files: **6 / 729 / 2** (non-spec code)
- Files over 300 lines: none
- Files without a role suffix: none
- Writes into tables it does not own: staff (domain/staff) x4
- Reads of other modules' tables: 8
- Entry points using Prisma directly: none

No import breaks the order once the moves below are done.

## Proposed

- `auth.module/controller/service/dto`, `token.service`
- `password.service` leaves (hashing is a pure helper, moves to `platform/common/crypto`)

## Moves and deletions

| Item | Type |
|---|---|
| Moved from T0 to T2: it now calls `StaffService`, so it sits above `staff` (the previous plan had it below) | preserving |
| The 4 direct `Staff` writes (create on invite, set password, record login, claim invite) go through `StaffService` | BC-005 |
| Listens for the staff-deactivated event to revoke tokens | BC-006 |

## Behavior changes

BC-005, BC-006

## Done, and what differs from the plan above

- The four `Staff` writes were `bootstrap`, the login rehash, the password reset and the invite acceptance (not "create on invite, set password, record login, claim invite"); they call `StaffService.createOwner`, `rehashPassword`, `setPasswordHash`, `claimInvite`.
- `TokenService` subscribes to `staff.deactivated` and `staff.password-set` (BC-006). `PasswordService` is provided by `platform/common/crypto/crypto.module.ts`, a global module, so `auth` no longer provides it for `staff`.
