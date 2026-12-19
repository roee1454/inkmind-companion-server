# Staff sign in with a code sent by email, not a password

Status: superseded in part (2026-12-19): the routes were switched off by BC-081 when Google sign-in and passkeys replaced the code; the code is kept, and [restore-email-code-sign-in.md](../runbooks/restore-email-code-sign-in.md) says how to bring it back. Accepted 2026-11-28. Implemented by BC-017, BC-018 and BC-019 in [behavior-changes.md](../refactor/behavior-changes.md).

A staff member signs in by entering their email, receiving a 6-digit code and typing it into the app. The server then issues the same access token and refresh token as before. There is no password, no reset flow and no admin action that sets another member's credential.

**Why.** A password needs a hashing service, a reset flow and an admin override, and it is the thing staff forget. The studio's staff are a handful of people who all have a working mailbox, which is already what a reset needed. A code asks for that proof directly.

**Why a typed code, not a link.** A link needs universal and app links to work on every platform, and fails when the mail opens on another device than the app. A code works the same on Android, iOS and web.

**Why not keep passwords as a second way in.** Two ways in doubles what has to be secured and tested, and the weaker one sets the strength of the whole.

**Limits.** A 6-digit code has a million values, so the limits protect it, not its length: 10 minutes, 5 attempts per code, 60 seconds between sends, 5 sends an hour per email. The code is stored as an HMAC under a server key, never as a plain hash.

**Consequences.**
- Mail is the single key. A broken or filtered mail provider locks everyone out, so production refuses to boot without SMTP settings, and a runbook describes how the owner is let back in through the database.
- No fixed or development code exists in any mode, so there is no flag whose mistaken use opens the studio. Tests and the dev-flow runner read codes from a mail outbox that is refused in production.
- Dropping `passwordHash` cannot be undone; it is a separate migration after the code sign-in has run on the real studio.
- App Store and Google Play review need a way into the app. A reviewer account would need a fixed code, which this decision rules out; decide before the first public release.
