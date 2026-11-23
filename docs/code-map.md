# Server code map

Generated from the tree. Modules under `src/modules`, with non-test files, lines and unit specs.

| Module | Files | Lines | Specs | What it is |
|---|---|---|---|---|
| `analytics` | 9 | 734 | 2 |GET /analytics/studio?timeRange=30d|this_month|last_month|all (default 30d): leads, sources, funnel, artists, popular styles and studio health for the |
| `appointments` | 6 | 636 | 0 |The calendar (/appointments): consultations, sessions and touch-ups. Owns table appointments; AppointmentWriter (scheduling) is the only code that cre |
| `assistant` | 26 | 3376 | 1 |The staff assistant: a chat per staff member in which the model reads studio data and **proposes** changes. Nothing is written until the person approv |
| `auth` | 6 | 721 | 2 |Sign-in, sessions, invites and password reset. Also registers the app-wide default-deny guards. |
| `bot` | 44 | 5111 | 8 | |
| `closures` | 5 | 379 | 1 |Days the studio is closed (/closures). Any member reads; admins write. |
| `conversation-actions` | 14 | 2008 | 3 | |
| `conversation-state` | 10 | 1050 | 4 | |
| `conversation-turns` | 4 | 205 | 0 | |
| `conversations` | 8 | 595 | 2 |The inbox and the thread (/conversations), and the single writer of messages. Owns tables conversations and messages. |
| `customer-messaging` | 3 | 289 | 1 | |
| `customers` | 13 | 912 | 5 |Customers (/customers): contact details, VIP flag, source, and the health declaration kept on the customer. Owns table customers. |
| `database` | 8 | 662 | 1 |Integrity-aware deletes (/database). Owns no table (it writes deletion_log). |
| `devices` | 6 | 368 | 2 |Push notification devices (/devices) and delivery. Owns table device_tokens (was push_subscriptions). |
| `events` | 2 | 46 | 0 |GET /v1/events: a Server-Sent Events stream of changes, so the app refreshes what it shows without polling. Events carry **ids only** and are emitted  |
| `faq` | 4 | 123 | 0 |The studio's frequently asked questions (/faq). Any member lists (newest first); admins create, replace (PUT) and delete. Owns table faq. The bot answ |
| `google-calendar` | 10 | 970 | 2 |Each artist can connect their own Google calendar. Owns table google_credentials (tokens encrypted with ENCRYPTION_KEY). |
| `health` | 4 | 58 | 1 |GET /v1/health (public): liveness plus a SELECT 1 database check. Answers 200 with database: "down" instead of failing, so a load balancer can disting |
| `health-declaration` | 4 | 741 | 1 |- **Validity** (how long a declaration holds: -1 never expires, 0 every appointment) is customers/health-declaration-validity.ts. - **Webhook** (POST  |
| `leads` | 4 | 92 | 0 |The leads board (GET /leads): every customer with the dialogue state of their conversation (NEW when there is none), source and assignee. Read only; i |
| `lifecycle` | 12 | 1786 | 2 | |
| `notifications` | 5 | 366 | 1 |In-app notifications for the whole team (/notifications). Owns table notifications. As before, a notification is read for everyone, not per person. |
| `onboarding` | 5 | 257 | 1 |The first-run wizard for the signed-in member and the dashboard's setup checklist. |
| `outbox` | 3 | 163 | 0 | |
| `payments` | 10 | 848 | 4 |The money of a project: the ledger, the balance and closing a session. Owns table payments. Rows are never deleted, only voided; a project with paymen |
| `projects` | 10 | 1089 | 2 |Projects and the leads board (/projects): one piece of work for a customer, from inquiry to completed. Owns table projects; ProjectStageService derive |
| `scheduling` | 12 | 1434 | 3 |SchedulingModule has no endpoints. It owns the write path of an appointment: AppointmentWriter, ProjectStageService (with project-stage.rules.ts), Dep |
| `settings` | 18 | 878 | 4 |The studio's configuration: one Settings row (singleton, created on first read with neutral defaults) exposed as four areas. Any signed-in member read |
| `staff` | 5 | 587 | 2 |Staff accounts: list, invite, edit, deactivate, delete, working hours and public profile (portfolio link, bio). |
| `time-blocks` | 4 | 214 | 0 |Time an artist is unavailable (reserve duty, vacation, a meeting). Owns table time_blocks (startTime, endTime, may span days; a check keeps the end af |
| `well-known` | 2 | 69 | 0 | |
| `whatsapp` | 6 | 232 | 0 | |
| `whatsapp-webhook` | 6 | 742 | 2 | |

## Other folders

- `src/common`: auth guards, errors, time and phone helpers, locks, crypto.
- `src/infra`: config, Prisma, mail, storage (S3), events (SSE), links.
- `src/integrations`: WhatsApp client, Groq audio, Hebcal. The bot's AI engine (prompts, tools, history) is `src/modules/bot/ai`; what the assistant shares with it (model defaults, generation params, history, staff-instruction stamp) is `src/common/ai`.
- `prisma/schema`: tables by area; `prisma/migrations`.
- `test/`: end-to-end specs against Postgres, with fakes for WhatsApp, Redis queues, the model and Google.
- `docs/`: `migration-plan.md` (decisions per phase), `parity/` (old-to-new ledger), `env-mapping.md`.
- `openapi.json`: the API contract.
