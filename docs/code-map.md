# Server code map

Generated from the tree. Modules under `src/modules`, with non-test files, lines and unit specs.

| Module | Files | Lines | Specs | What it is |
|---|---|---|---|---|
| `analytics` | 9 | 729 | 2 |GET /analytics/studio?timeRange=30d / this_month / last_month / all (default 30d): leads, sources, funnel, artists, popular styles and studio heal |
| `appointments` | 12 | 1620 | 3 |The calendar (/appointments): consultations, sessions and touch-ups. Owns table appointments; AppointmentWriter is the only code that create |
| `assistant` | 26 | 3461 | 1 |The staff assistant: a chat per staff member in which the model reads studio data and proposes changes. Nothing is written until the person |
| `auth` | 6 | 723 | 2 |Sign-in, sessions, invites and password reset. Also registers the app-wide default-deny guards. |
| `bot` | 27 | 3657 | 1 | |
| `closures` | 5 | 379 | 1 |Days the studio is closed (/closures). Any member reads; admins write. |
| `conversation-actions` | 15 | 2282 | 3 | |
| `conversation-state` | 9 | 1027 | 4 | |
| `conversation-turns` | 7 | 237 | 0 | |
| `conversations` | 8 | 582 | 2 |The inbox and the thread (/conversations), and the single writer of messages. Owns tables conversations and messages. |
| `customers` | 12 | 888 | 4 |Customers (/customers): contact details, VIP flag, source, and the health declaration kept on the customer. Owns table customers. |
| `database` | 8 | 662 | 1 |Integrity-aware deletes (/database). Owns no table (it writes deletion_log). |
| `devices` | 6 | 368 | 2 |Push notification devices (/devices) and delivery. Owns table device_tokens (was push_subscriptions). |
| `events` | 2 | 46 | 0 |GET /v1/events: a Server-Sent Events stream of changes, so the app refreshes what it shows without polling. Events carry ids only and are em |
| `faq` | 4 | 123 | 0 |The studio's frequently asked questions (/faq). Any member lists (newest first); admins create, replace (PUT) and delete. Owns table faq. Th |
| `google-calendar` | 10 | 928 | 2 |Each artist can connect their own Google calendar. Owns table google_credentials (tokens encrypted with ENCRYPTION_KEY). |
| `health` | 4 | 58 | 1 |GET /v1/health (public): liveness plus a SELECT 1 database check. Answers 200 with database: "down" instead of failing, so a load balancer c |
| `health-declaration` | 6 | 1143 | 3 |- Rules: validity.ts (how long a declaration holds: -1 never expires, 0 every appointment), health-alerts.ts (what to flag in the answers). |
| `leads` | 4 | 92 | 0 |The leads board (GET /leads): every customer with the dialogue state of their conversation (NEW when there is none), source and assignee. Re |
| `lifecycle` | 12 | 1782 | 2 | |
| `notifications` | 5 | 366 | 1 |In-app notifications for the whole team (/notifications). Owns table notifications. As before, a notification is read for everyone, not per |
| `onboarding` | 5 | 257 | 1 |The first-run wizard for the signed-in member and the dashboard's setup checklist. |
| `outbox` | 3 | 145 | 0 | |
| `payments` | 7 | 499 | 1 |The money of a project: the ledger, the balance and closing a session. Owns table payments. Rows are never deleted, only voided; a project w |
| `projects` | 12 | 1222 | 3 |Projects and the leads board (/projects): one piece of work for a customer, from inquiry to completed. Owns table projects; ProjectStageServ |
| `scheduling` | 2 | 58 | 0 |SchedulingCoreModule has no endpoints. It provides AppointmentWriter, ProjectStageService and DepositLedgerService, the three write rules th |
| `settings` | 17 | 782 | 4 |The studio's configuration: one Settings row (singleton, created on first read with neutral defaults) exposed as four areas. Any signed-in m |
| `staff` | 5 | 586 | 2 |Staff accounts: list, invite, edit, deactivate, delete, working hours and public profile (portfolio link, bio). |
| `time-blocks` | 4 | 213 | 0 |Time an artist is unavailable (reserve duty, vacation, a meeting). Owns table time_blocks (startTime, endTime, may span days; a check keeps |
| `well-known` | 2 | 69 | 0 | |
| `whatsapp` | 12 | 999 | 2 | |

## Other folders

- `src/common`: auth guards, errors, time and phone helpers, locks, crypto.
- `src/infra`: config, Prisma, mail, storage (S3), events (SSE), links.
- `src/integrations`: WhatsApp client, AI engine (prompts, tools, model), Groq audio, Hebcal.
- `prisma/schema`: tables by area; `prisma/migrations`.
- `test/`: end-to-end specs against Postgres, with fakes for WhatsApp, Redis queues, the model and Google.
- `docs/`: `migration-plan.md` (decisions per phase), `parity/` (old-to-new ledger), `env-mapping.md`.
- `openapi.json`: the API contract.
