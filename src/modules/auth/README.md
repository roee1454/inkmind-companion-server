# auth

Sign-in, sessions, invites and password reset. Also registers the app-wide default-deny guards.

- **Owns tables:** `refresh_tokens`, `password_reset_tokens`; reads and updates `staff` (password hash, invite fields).
- **Guards (global, in order):** throttler → `JwtAuthGuard` (Bearer access token, then loads the staff row so deactivation is immediate) → `RolesGuard` (`@Roles`/`@AdminOnly`). `@Public()` opts a route out of the token requirement.
- **Tokens:** access JWT, 15 minutes, payload `{ sub }` only. Refresh token is opaque, 30 days, stored as SHA-256, **single use**: each refresh returns a new one in the same family. A spent token replayed after 10 seconds revokes the family; within 10 seconds it is treated as a retry.
- **Passwords:** argon2id. Hashes migrated from PocketBase (bcrypt) verify and are upgraded on the next successful login.
- **Bootstrap:** `POST /auth/bootstrap` creates the first owner while no staff exists; a Postgres advisory lock makes two simultaneous requests safe.
- **Reset:** single-use hashed token, one hour; confirming ends every session of that member. Requesting never reveals whether an email has an account.
- **Invite:** created by `staff` (7 days, hashed). `verify` and `accept` are public; accepting sets password and phone and signs the member in.
- **Calls out to:** `MailService` (reset mail), `AppLinksService` (link URLs).
- **Events emitted:** none yet.
- Credential endpoints are rate limited (10 per minute per client); the limiter is off when `NODE_ENV=test`.
