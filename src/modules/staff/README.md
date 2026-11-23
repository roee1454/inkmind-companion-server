# staff

Staff accounts: list, invite, edit, deactivate, delete, working hours and public profile (portfolio link, bio).

- **Owns table:** `staff`. Writes `deletion_log` when a member is deleted. Sign-in and tokens belong to `auth`.
- **Authorization:** any signed-in member may list and read. Admins (`owner`, `admin`) create, invite, set passwords, delete and change role or status. A member may edit their own profile but not role or status.
- **Invariant:** the studio always keeps one active owner. Demoting, deactivating or deleting the last one answers 409 `last_owner`; the owner rows are locked (`FOR UPDATE`) so two simultaneous changes cannot both pass.
- **Invite:** a new member gets a random unusable password and a hashed, 7-day invite token. The link is returned once in the response (so an admin can share it by hand) and mailed. Mail failure never fails the request; `emailSent` says what happened. Resending is only possible while the invite is pending; afterwards use a password reset.
- **Deactivating or setting a password** ends all of that member's sessions.
- **Working hours:** `{ dayOfWeek 0-6, startTime, endTime }` windows, `HH:MM`, end after start; stored as JSON and read through a Zod schema.
- **Not here yet:** avatar upload (needs the storage module in P1b; the `avatarKey` column exists).
- **Used by later modules:** the bot's artist suggestions and the calendar read working hours and active members through `StaffService`.
