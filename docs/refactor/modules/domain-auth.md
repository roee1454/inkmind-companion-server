# auth (domain, T2)

> Login, refresh, invite acceptance and password reset. The guards stay in `platform`.

**Owns:** `RefreshToken`, `LoginCode`, `AuthHandoff`  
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

BC-005, BC-006, BC-017, BC-018, BC-019, BC-065, BC-079, BC-080

## Done, and what differs from the plan above

- The four `Staff` writes were `bootstrap`, the login rehash, the password reset and the invite acceptance (not "create on invite, set password, record login, claim invite"); they call `StaffService.createOwner`, `rehashPassword`, `setPasswordHash`, `claimInvite`.
- `TokenService` subscribes to `staff.deactivated` and `staff.password-set` (BC-006). `PasswordService` is provided by `platform/common/crypto/crypto.module.ts`, a global module, so `auth` no longer provides it for `staff`.

### Sign-in by emailed code (BC-017 to BC-019, [ADR 0003](../../adr/0003-sign-in-by-emailed-code.md)); switched off by BC-081

The routes are gone and `AuthService` no longer uses the code service; the pieces below are kept. How to bring them back: [restore-email-code-sign-in.md](../../runbooks/restore-email-code-sign-in.md).

- `login-code/login-code.service.ts` issues and verifies codes (HMAC under a key derived from `JWT_SECRET`, 5 attempts, 60 s between sends, 5 an hour, all counted from `login_codes`); `login-code.rules.ts` holds the limits as pure functions; `canSignIn` lives in `can-sign-in.rules.ts`.
- (Removed by BC-081.) `AuthService` had `requestCode`, `verifyCode`, `requestBootstrapCode` and a `bootstrap` that took the code; `acceptInvite` takes a phone only. Every address that asks for a code gets a row, whether or not it has an account, so limits and answers do not reveal accounts; the mail is sent only to a member who can sign in.
- Removed: `login`, the password-reset flow and its table, `PasswordService` (`platform/common/crypto` keeps `secret-box` and `token.util`), the `staff.password-set` listener, `@node-rs/argon2` and `bcryptjs`. `Staff.passwordHash` is dropped by migration `drop_passwords`.

### Rate limit per staff member (BC-065)

- The throttler's tracker is `throttle.rules.ts`: a valid access token counts against `staff:<id>`, anything else against the address. `app.setup.ts` trusts loopback and private proxy hops, so the address is the client's behind Traefik.

### Passkeys (`passkeys/`)

- Biometric sign-in through WebAuthn (`@simplewebauthn/server`). Registration needs a signed-in member (`POST /auth/passkeys/register/options|verify`); sign-in (`POST /auth/passkeys/login/options|verify`, public, throttled) ends in the same `SessionDto` through `AuthService.signInStaff`, which keeps `canSignIn`. `WebSessionDelivery` (shared with `AuthController`) puts the refresh token in the cookie for web clients.
- Tables `passkey_credentials` (public key, counter, revoked never deleted) and `passkey_challenges` (one-time, 5 minutes, deleted when spent).
- `WEBAUTHN_RP_ID` and `WEBAUTHN_ORIGINS` (web origin plus `android:apk-key-hash:<hash>`) turn it on; unset, the routes answer 503. The RP ID is the host that serves `/.well-known`; the AASA gains `webcredentials` and `assetlinks.json` gains `get_login_creds`.
- Tests use a software authenticator (`test/helpers/software-authenticator.ts`).

### OAuth for AI apps (`oauth/`, BC-073)

- `OAuthController` serves the discovery documents (host root), registration, the authorize page, approve and token. `OAuthService` owns `oauth_clients` and `oauth_codes` (hashed, single-use, 60 s) and mints the access token through `AccessTokensService.create`; `oauth.rules.ts` holds the redirect-address rule, `authorize-page.service.ts` puts the page together from `page/`.
- Needs `MCP_ENABLED` and `PUBLIC_API_URL`; otherwise 404. The page signs in with Google (`returnTo: oauth`, back to `GET /oauth/authorize/return`, BC-081); only admins can approve.
- BC-090: the member picks the access (`read` or `staff`) on the page; it goes with the code onto the token, and `McpTokenGuard` hands it to the tools. `page/ink.js` is a port of the app's ink (`lib/ui/motion/`, `lib/ui/brand/living_curtain.dart`): change the numbers there and here together.

### Sign-in with Google (`google-signin/`, BC-079)

- `GoogleSignInService` runs start, callback and exchange; `google-signin.rules.ts` holds the decision (who a verified Google identity signs in as) as a pure function. Google calls go through `GoogleCalendarApi.signInUrl` and `exchangeSignInCode` (one OAuth client, its own callback `GOOGLE_AUTH_REDIRECT_URI`).
- Writes to `staff` go through `StaffService.linkGoogleAccount`, `unlinkGoogleAccount` and `createOwner`; the calendar through `GoogleCredentialsService.save`; the first sync runs in `flows/google-sync` on `staff.google-calendar-connected`.
- Owns `auth_handoffs` (hashed one-time codes, 60 s, PKCE challenge). The page that approves an AI app signs in through it too (BC-081).
- A calendar granted before comes back without a refresh token: the callback asks Google once more with the consent screen (state marked `consent`, never a third time) before issuing the code (BC-080).
