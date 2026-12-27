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

BC-005, BC-006, BC-018, BC-019, BC-110

## Done, and what differs from the plan above

- Moved with `google-credentials.service`, plus `staff-google-calendar.controller.ts` and `staff-google-calendar.dto.ts` for the two routes that need no sync (`GET /google-calendar/connections`, `POST /staff/:staffId/google-calendar/connect`). The OAuth callback, the disconnect and `POST /appointments/:id/google-sync` call `GoogleSyncService`, which is a flow, so they stay in the old `google-calendar` controller until `flows/google-sync` is moved. `assertCanManage` lives on `GoogleCredentialsService` so both controllers share it.
- `GoogleCalendarApi` stays a plain class in `integrations/google-calendar`; `GoogleCalendarApiModule` provides it once for `staff` and the sync module.
- `staff` no longer imports `auth`: `staffRoleSchema` is in `staff.dto`, and the token revocation is the BC-006 events `staff.deactivated` and `staff.password-set`. The methods `auth` calls are `createOwner`, `rehashPassword`, `setPasswordHash`, `claimInvite`.
- The `DeletionLog` write goes through `recordDeletion` in `platform/history` (see BC-005), not through the data-deletion flow.
- BC-110: `notificationLevel` and `notificationsEnabled` are part of the member (`staffSchema`, `updateStaffSchema`); what they mean is decided in `notifications/audience`.
- `staff.service.ts` is 349 lines after the new owner methods: over the 300 warning, under the 500 limit. Split it by the responsibilities it already has (members, avatars, invites) when the file is next opened.

## Layout

```
staff/             module, service, controller, dto, rules
  google-calendar/ google-credentials.service, google-calendar.controller, google-calendar.dto
```
- BC-018 and BC-019: `email` is not in `UpdateStaffDto` (it is the sign-in identity); `createOwner` and `claimInvite` take no password; `setPassword`, `rehashPassword`, `setPasswordHash`, `PUT /staff/:id/password` and the `staff.password-set` event are gone.
