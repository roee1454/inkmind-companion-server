# Environment variables: old app to new server

Source of truth for the old side: `InkmindHITM/.env.example`, every `process.env.*` read in `src/` and `pocketbase/pb_hooks/`, and the compose files. Checked 2026-11-23.
The new side is `src/platform/config/env.schema.ts` (validated at boot). A variable moves into the schema in the phase that first reads it, because a required variable that nothing reads only blocks startup.

## Already in the schema (P0 to P3)

| Variable | Old | New | Note |
|---|---|---|---|
| `APP_URL` | public base URL of the web app | public base URL of the Companion (universal links, web target) | **Different value by design.** Same name |
| `REDIS_URL` | BullMQ/lock Redis | same | **Different instance** while both servers run, so queues and locks never collide |
| `TZ` | `Asia/Jerusalem` | `Asia/Jerusalem` | Same value on purpose: the bot's date and slot logic is copied as is and computes in the process zone (the old code's FLOW-1 rule). Moving it to the explicit `settings.timezone` is a post-migration cleanup |
| `SMTP_HOST/PORT/USERNAME/PASSWORD/FROM_ADDRESS/FROM_NAME` | same | same | Same values, copied |
| `VAPID_PUBLIC_KEY/PRIVATE_KEY/SUBJECT` | same | same | **Must stay identical.** Browser push subscriptions are bound to the public key; a new pair silently breaks every existing subscription |

## To add to the schema in the phase that reads them

| Variable | Phase | Old reader | Note |
|---|---|---|---|
| `ANTHROPIC_API_KEY` | P4 | AI engine, MCP assistant | |
| `GEMINI_API_KEY` | new (BC-182) | none | Words the customer bot's replies. From a Google project with billing on |
| `GROQ_API_KEY` | P4 | voice-note transcription | |
| `WHATSAPP_ACCESS_TOKEN`, `WHATSAPP_APP_SECRET`, `WHATSAPP_BUSINESS_ACCOUNT_ID`, `WHATSAPP_PHONE_NUMBER_ID`, `WHATSAPP_WEBHOOK_VERIFY_TOKEN` | P4 | WhatsApp client and webhook | Meta calls one webhook URL, so the switch happens at cutover (P6) |
| `GOOGLE_OAUTH_CLIENT_ID`, `GOOGLE_OAUTH_CLIENT_SECRET` | P5 | Google Calendar | Old code also accepted `GOOGLE_CLIENT_ID/SECRET` aliases: dropped, one name only |
| `GOOGLE_OAUTH_REDIRECT_URI` | P5 | Google Calendar | **Different value**: `https://<api>/v1/google-calendar/oauth/callback`. Register it in Google Cloud Console next to the old one (done in code, **still to do in the console**) |
| `HEALTH_DECLARATION_WEBHOOK_SECRET` | P5 | health-declaration webhook | |
| `HEALTH_DECLARATION_URL` | P5 | fallback form link | Empty in the old `.env`; the policy setting is the normal source. Keep optional |

The local `server/.env` already holds the old values of every row above except `APP_URL`, `REDIS_URL`, `GOOGLE_OAUTH_REDIRECT_URI` and `HEALTH_DECLARATION_URL`.

## New in the server (no old equivalent)

`DATABASE_URL`, `JWT_SECRET`, `ENCRYPTION_KEY`, `S3_*`, `PORT`, `NODE_ENV`, `APPLE_TEAM_ID`, `IOS_BUNDLE_ID`, `ANDROID_PACKAGE`, `ANDROID_CERT_SHA256`. FCM/APNs variables arrive with the push senders (deferred).

## Dropped (nothing reads them any more)

| Variable | Why |
|---|---|
| `PB_URL`, `POCKETBASE_URL`, `VITE_POCKETBASE_URL`, `PB_SUPERUSER_EMAIL`, `PB_SUPERUSER_PASSWORD`, `PB_HOOK_SECRET`, `PB_TEST_INSTANCE`, `PB_DOMAIN`, `PB_VERSION` | PocketBase is gone; hooks are services, auth is the server's own |
| `APP_INTERNAL_URL`, `VITE_APP_URL`, `APP_DOMAIN`, `WEB_IMAGE_TAG`, `CHOKIDAR_USEPOLLING` | web app and its container plumbing |
| `DISABLE_LIFECYCLE_RUNNER`, `ENABLE_LIFECYCLE_RUNNER` | the lifecycle runner becomes a BullMQ repeatable job (P5) |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GOOGLE_REDIRECT_URI` | legacy aliases of the `GOOGLE_OAUTH_*` names |

## Before cutover (P6)

Compare the production values on Dokploy, not the local files: this audit covered names and the local `.env` only.
