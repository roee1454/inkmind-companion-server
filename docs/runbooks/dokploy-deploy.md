# Deploying the API on Dokploy

Two environments, each its own Dokploy project, built from the same `Dockerfile`:

|                                   | Development                              | Production                      |
| --------------------------------- | ---------------------------------------- | ------------------------------- |
| Dokploy project                   | `INKMIND Server Dev`                     | `INKMIND Server Prod`           |
| Git branch (auto-deploys on push) | `dev`                                    | `main`                          |
| Domain                            | `api-dev.roee.fyi`                       | `api.roee.fyi`                  |
| Postgres 17                       | its own service                          | its own service                 |
| Redis                             | its own service                          | its own service                 |
| Object storage                    | its own bucket (`inkmind-dev`)           | its own bucket (`inkmind-prod`) |
| Mail                              | the shared mail server (`mail.roee.fyi`) | the same one                    |

Flow: work on a branch, merge it into `dev`, test on `api-dev.roee.fyi`, merge `dev` into `main`.

## What the image does

`Dockerfile` builds the API and starts it with `prisma migrate deploy && node dist/main`. A migration that fails stops the container with
its error in the Dokploy log, instead of starting a server on the wrong schema. Run **one** instance per environment: two would race on
the migration. The container listens on `PORT` (3000 unless set) and answers `GET /v1/health` (`database: up`), which is its health check.

Migrations only go forward. Some are destructive (`drop_passwords` deletes every stored hash), so take a Postgres backup before a
production deploy that contains a migration, and do not count on rolling back the schema.

## Create an environment (the same steps for both)

1. **Project**: create it in Dokploy.
2. **Postgres 17** and **Redis** as Dokploy database services, on the project's internal network. Note their internal host names.
3. **Bucket**: create it at the storage provider with a key scoped to that bucket. The API tries to create a missing bucket and only
   logs a warning if the key is not allowed to, so creating it by hand is fine.
4. **Application**: source GitHub (the Dokploy GitHub app is already installed), repository `roee1454/inkmind-companion-server`,
   the branch from the table, build type **Dockerfile** (`./Dockerfile`), auto-deploy on. Container port 3000.
5. **Domain**: the one from the table, HTTPS with Let's Encrypt. Add the `A` record in Cloudflare first (`91.98.130.93`, not proxied).
6. **Variables** (below), then deploy.

## Variables

Generate secrets per environment and never copy them between environments (`openssl rand -base64 48` for `JWT_SECRET`,
`openssl rand -base64 32` for `ENCRYPTION_KEY`). Changing `ENCRYPTION_KEY` makes stored Google tokens unreadable.

| Variable                                                                            | Value                                                                                                                                                                                                                    |
| ----------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `NODE_ENV`                                                                          | `production` in both (the dev environment runs the production image)                                                                                                                                                     |
| `DEV_TOOLS_ENABLED`                                                                 | `true` in dev only: shows the app's reset buttons (wipe conversations, customers, appointments, projects, payments). Leave unset in production.                                                                    |
| `TZ`                                                                                | `Asia/Jerusalem` (the default). The server forces it at boot anyway: slots, reminders and message times are computed in the process timezone                                                                             |
| `APP_URL`                                                                           | the Companion web origin of that environment; links in mail and the Google return page use it                                                                                                                            |
| `DATABASE_URL`                                                                      | `postgresql://<user>:<password>@<postgres-host>:5432/<db>?schema=public`                                                                                                                                                 |
| `REDIS_URL`                                                                         | `redis://<redis-host>:6379`                                                                                                                                                                                              |
| `JWT_SECRET`, `ENCRYPTION_KEY`                                                      | generated for this environment                                                                                                                                                                                           |
| `S3_ENDPOINT`, `S3_REGION`, `S3_BUCKET`, `S3_ACCESS_KEY`, `S3_SECRET_KEY`           | from the storage provider; `S3_FORCE_PATH_STYLE=true` unless the provider needs otherwise; no `S3_PUBLIC_ENDPOINT`                                                                                                       |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_USERNAME`, `SMTP_PASSWORD`, `SMTP_FROM_ADDRESS`     | the shared mail server; password with **no quotes**                                                                                                                                                                      |
| `GOOGLE_OAUTH_CLIENT_ID`, `GOOGLE_OAUTH_CLIENT_SECRET`, `GOOGLE_OAUTH_REDIRECT_URI` | redirect URI `https://<domain>/v1/google-calendar/oauth/callback`, registered in Google Cloud Console for each environment                                                                                               |
| `STUDIO_PAYMENT_INSTRUCTIONS`                                                       | how customers pay the deposit (Bit, PayBox, bank transfer), one line with no period at the end. Read once, when a new studio's settings are created: set it before the first start. Later changes are made in the app |
| `WHATSAPP_*`, `ANTHROPIC_API_KEY`, `GEMINI_API_KEY`, `GROQ_API_KEY`                 | **production only.** A WhatsApp webhook points at one URL, and a development server with the real credentials would answer real customers. Leave them unset in development (the bot is off until the studio turns it on) |

`NODE_ENV=production` requires the SMTP variables and refuses `MAIL_OUTBOX_DIR`; sign-in codes are mailed, so without mail nobody can sign in.

## Backups

Dokploy has no backup destination yet. Create one (an S3 bucket, ideally at the storage provider, separate from the file buckets) and
schedule a daily Postgres backup for production. It is a snapshot per schedule, not point-in-time: changes since the last dump are lost
on a restore. Files in the bucket are already off the VPS; turn on the provider's versioning if deletions need to be recoverable.

## First production start

Production starts empty. The first sign-in is the setup screen: the owner signs in with the Google account named in `OWNER_EMAIL`
(`/v1/auth/google/*`), so the Google OAuth client and `GOOGLE_AUTH_REDIRECT_URI` must be set before anything else works. Set `STUDIO_PAYMENT_INSTRUCTIONS` before it too: the studio starts with it. `scripts/migrate-from-pocketbase` (migration plan §10) does not exist
yet; existing studio data cannot be moved until it does.
