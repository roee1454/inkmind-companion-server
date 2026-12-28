# Behavior changes

Nothing in this file is applied until its status is `approved`. Each entry has the problem (with a code reference), the proposed fix, why, and what it touches. Statuses: `proposed`, `approved`, `rejected`, `deferred`.

**Owner decision, 2026-11-24:** BC-001 to BC-006 are approved. BC-007 and BC-008 stay deferred and are not part of this refactor. If implementing an approved entry shows that it does not work as written, stop and raise it here before changing the plan.

| ID | Change | Touches | Status |
|---|---|---|---|
| BC-001 | Remove `Appointment.type`; `kind` is the only field | schema, API fields | approved |
| BC-002 | `Appointment.projectId` becomes required | schema, API field nullability | approved |
| BC-003 | Side effects run as events after commit | timing | approved |
| BC-004 | Four routes are served by a different module | internal; API only if tags change | approved |
| BC-005 | Every table is written only by its owner | transaction wiring, no intended behavior change | approved |
| BC-006 | Staff deactivation revokes tokens through an event | timing, security-sensitive | approved |
| BC-010 | `openapi.json` names the local server, port 3000 | `servers` in the document | approved |
| BC-011 | Taking over or cancelling a bot turn clears `botTurnPhase` | stored field, inbox display | approved (2026-11-25) |
| BC-012 | Every server error code lives in one catalogue; `ProblemDetailsDto.code` becomes an enum | `openapi.json` (one enum), error logging | approved (2026-11-25) |
| BC-013 | Web clients get the refresh token as an `httpOnly` cookie | auth routes, CORS, cookies | approved (2026-11-25) |
| BC-014 | FCM sender for devices registered with platform `fcm` | outbound push | approved (2026-11-25) |
| BC-015 | Minimum app version: below it every route answers 426 `app_update_required` | all routes (old apps only) | proposed |
| BC-016 | The setup checklist lists the fundamentals: `bot` and `health_form` are added, `links_bio` is removed | `openapi.json` (one enum), onboarding checklist | proposed |
| BC-017 | Staff sign in with a code sent by email (`login_codes`, two new routes) | auth routes, schema, mail, errors | applied (2026-11-28) |
| BC-018 | The first owner and an invited member are created without a password; a staff email is read-only | `bootstrap` and `invite/accept` bodies, staff update body | applied (2026-11-28) |
| BC-019 | Passwords are removed: login, reset and set-password routes, `passwordHash`, `password_reset_tokens`, hashing libraries | routes, schema (destructive), dependencies | applied (2026-11-28) |
| BC-025 | A Jewish holiday is closed for every year by its Hebcal id: the holiday list is year-free, `POST`/`DELETE /closures/holidays/:key`, `holidayKey` on closures | schema (one nullable column, one unique index), routes, `GET /closures/holidays` response, Hebcal parsing | proposed |
| BC-026 | An MCP endpoint (`POST /v1/mcp`) and personal access tokens for staff clients: `access_tokens`, three routes (`/access-tokens`), `MCP_ENABLED` | schema (one table), routes, env, errors, dependency | proposed |
| BC-027 | A simulation endpoint (`/v1/simulation`) to test the bot with simulated customers: `SIMULATION_TOKEN`, sends to `+999…` numbers skipped | routes, env | proposed |
| BC-028 | Reset buttons for test data on the development deployment: `GET /dev-tools`, `POST /dev-tools/reset` (conversations, customers, appointments, projects, payments), `DEV_TOOLS_ENABLED` | routes, env, errors | proposed |
| BC-029 | Bot rework stages 2b to 4: FAQ in the cached prompt, deterministic rails, group bookings, a cheap model router | bot behavior, `collect_tattoo_info` input | approved |
| BC-030 | The simulated customers as MCP tools (dev only) | MCP tools | approved |
| BC-055 | New interpreter and phraser prompts with full context, value-based guard, bug fixes from the 2026-12-15 test round, and the old bot deleted | new engine, webhook, lifecycle, health-declaration webhook, settings, `openapi.json` (two routes trimmed) | approved |
| BC-056 | The remaining test-round bugs; old state machine, old staff routes, `botEngine` and AI settings deleted | engine, conversations, staff-actions, settings, schema, `openapi.json` | approved |
| BC-057 | Staff pause the bot until a time and block a customer (B-60) | conversations, staff-actions, timers, `openapi.json` | approved |
| BC-058 | Fixed bot hours 09:00-21:00 by default (B-87) | settings schema and migration | approved |
| BC-059 | Details said with the artist are kept; a decision card carries its conversation and its notice opens it (B-27) | engine turn rules, bot cards, `openapi.json` | approved |
| BC-060 | A request, an appointment and a health form for each person the customer books for (B-28) | schema, engine, `openapi.json` | approved |
| BC-061 | The bot answers in English a customer who writes English; other languages still go to staff (B-58) | new engine (language rule, responder, interpreter prompt) | approved |
| BC-062 | A language per conversation, set by the customer's messages or by staff; templates sent in it | schema (`conversations.language`), route `PUT /conversations/{id}/language`, `ConversationDto.language`, `openapi.json` | approved |
| BC-064 | The health form is matched without a token (the Google Form cannot hide one); staff are told when it cannot be; a companion's form no longer signs the customer | `flows/booking-engine/inbound`, `flows/health-declaration` | approved |
| BC-063 | A time staff offer stands on yes (G4); bounded pool waits and no parallel queries in a transaction (G1); a queued person's request gets its timers when its turn comes | new engine, `platform/prisma` | approved |
| BC-065 | Live updates, phase 1: the rate limit counts a signed-in staff member by id, `req.ip` is the client behind the proxy, and a stored file's signed link stays the same for an hour | `domain/auth` (throttler), `app.setup`, `platform/storage` | approved |
| BC-066 | A staff decision on a card gives the conversation back to the bot | `flows/booking-engine/staff` | approved |
| BC-067 | Live updates, phase 2: a change log written by database triggers, and a WebSocket stream (`/v1/stream`) that sends changes in commit order with a cursor to resume from | schema (`change_log`, triggers, a function), new WebSocket route, dependencies (`@nestjs/websockets`, `@nestjs/platform-ws`, `ws`), rulebook suffix `gateway` | approved |
| BC-068 | Live updates, phase 3: a staff send may carry the app's `clientId`; the same id again answers with the message already sent instead of sending twice | schema (`messages.clientId`, unique), `SendMessageDto.clientId`, `MessageDto.clientId` | approved |
| BC-069 | Staff send pictures and files as an upload (any file up to 25 MB, kept in storage); every file's type, name, size and picture size are kept and sent to the app; storage allows the web app's origin; the estimate card links its inspiration pictures | schema (`messages.mediaMime`, `mediaName`, `mediaBytes`, `mediaWidth`, `mediaHeight`), new route `POST /conversations/{id}/attachments`, `SendMessageDto.mediaData` removed, `MessageDto` (media fields, `mediaDownloadUrl`), `BotCardDto.referenceImages`, `BotCardDto.receiptUrl` is a link, bucket CORS | approved |
| BC-070 | Voice notes: the transcript leaves `body` for a bot-only `transcript`, a playable copy with length and waveform for the app, and staff record and send WhatsApp voice notes (`POST /conversations/{id}/voice-notes`) | schema (four message columns, backfill), route (1 new), `MessageDto.audio`, `MessageDto.mediaUrl` for audio, Dockerfile (ffmpeg), errors | approved |
| BC-071 | A customer's file that fails to download when the message arrives is fetched again later (12 tries over about a day and a half) and filed as if it had arrived at once; the estimate card shows an inspiration picture whose file came late | new queue `inbound-media-retry` (`flows/whatsapp-webhook/media`), `MessagesService.setMedia`, `flows/booking-engine/staff` (cards) | approved |
| BC-072 | The project shows the customer's files: the inspiration pictures of its requests and appointments and the payment receipts of its ledger, with links to show and save each | `ProjectDetailsDto.files` (`domain/projects/files`) | approved |
| BC-073 | An AI chat app (Claude, ChatGPT) connects to `/v1/mcp` by signing in (OAuth 2.1, PKCE, dynamic client registration) instead of a pasted token | schema (two tables), routes (`/v1/oauth/*`, `/.well-known/oauth-*`), env `PUBLIC_API_URL`, errors, `openapi.json` (one route) | approved |
| BC-074 | A monthly costs page: Claude (Anthropic cost report), WhatsApp (Meta pricing analytics) and Groq (estimated from voice notes) in the studio currency, against budgets | schema (`cost_snapshots`, five settings columns), routes (`GET /costs/monthly`, `POST /costs/refresh`, `PUT /costs/settings`), env `ANTHROPIC_ADMIN_KEY`, errors, `openapi.json` | approved |
| BC-076 | A WhatsApp user who hides the number behind a username (BSUID) is kept and answered; a customer who changes number stays the same customer | schema (`customers.whatsappUserId`), `CustomerIntakeService`, WhatsApp client (`recipient`) | approved |
| BC-077 | What WhatsApp does not let us read (edits, polls, audio files, forwards) is marked and never read to the model as the customer's words | schema (`messages.platformKind`, `messages.forwarded`), webhook parser, engine inbound rules | approved |
| BC-078 | The WhatsApp platform cases of the 2026-12-18 diagnosis: 24-hour window vs bot hours, turns cut by a restart, failed deliveries, reactions, quotes, phone-app echoes, account changes, other numbers, 3 MB batches, no double sends, Graph v25.0 | webhook, engine inbound, client, templates, body limit | approved |
| BC-079 | Sign-in with Google beside the mailed code: the staff table decides who comes in, the Google account is pinned by its id, an empty studio takes `OWNER_EMAIL`, the calendar connects in the same consent | schema (`staff.googleSub`, table `auth_handoffs`), routes (`/v1/auth/google/*`, `DELETE /v1/staff/:id/google-link`), `StaffDto.googleLinked`, env `GOOGLE_AUTH_REDIRECT_URI` and `OWNER_EMAIL`, errors, `openapi.json` | approved |
| BC-080 | One Google step and no studio-name step: a sign-in whose calendar was granted before asks Google once more with the consent screen for a refresh token; the studio is named INKMIND Tattoos; onboarding's step 1 is the member's name | `google-signin.service.ts` callback, `SETTINGS_DEFAULTS.studioName`, migration naming an unnamed studio, `GET /v1/onboarding/gaps` step 1 | approved |
| BC-081 | The emailed sign-in code is switched off: its four routes are removed and the AI-app connect page signs in with Google; the code stays, with a restore guide | `POST /auth/code`, `/auth/code/verify`, `/auth/bootstrap/code`, `/auth/bootstrap`, `GET /oauth/authorize/return`, `returnTo: oauth` of `/auth/google/start`, `openapi.json` | approved |
| BC-084 | After staff wrote to the customer, the bot reads what was settled meanwhile: a second model reading of that stretch (facts with quotes, kept only when the quotes are there), a yes answers staff and not the bot's stale question, a time staff offered and the customer accepted is taken without "just checking", a staff decision's message is worded knowing the conversation, staff get a notice of what the bot took | booking engine: `interpret/catch-up.*`, `interpret/reader.service.ts`, `prompts/catch-up.md`, `prompts/interpreter.md`, runner, turn, teller; one more model call after staff wrote | approved |
| BC-086 | Studio setup steps in three stages: `GET /onboarding/setup` computes 12 steps (done, skipped, stage) on the server; skip and hide routes replace the checklist routes; stage 1 cannot be skipped and the card hides only once the bot is ready | `openapi.json` (routes, schemas), onboarding flow, two error codes | approved |
| BC-089 | An amount in a worded reply must be one the studio gave as an amount; a size, a length or what was written in the chat never becomes a price | booking engine (output guard, responder) | requested |
| BC-090 | An AI app can be connected as staff: a token carries an access (`read` or `staff`) the member picks on the connect page, and with `staff` the MCP endpoint has a tool for what a staff member does in the app (price, consultation, approve a time, write to customers, book, projects); the connect page takes the ink look of the app | `access_tokens.access`, `oauth_codes.access` (default `read`), `POST /access-tokens`, `POST /oauth/authorize/approve`, `openapi.json`, MCP tools | approved |
| BC-201 | The follow-up after a consultation is written in the language of the conversation, the template too | lifecycle flow (message, job, dispatcher) | approved |
| BC-199 | Staff change an appointment's time or artist and the customer is told by itself: a regular message inside WhatsApp's 24 hours, a template after them; about another artist they are asked whether it is OK, and the bot reads the answer | `PATCH /appointments/{id}` (`notifyCustomer`), default of `notifyCustomer` in `POST /appointments/{id}/artist` and `POST /projects/{id}/artist`, `TEMPLATE_CATALOG` (`appointment_moved`, `appointment_artist_changed`), `BotQuestion.kind` (`artist_change`), `openapi.json`, MCP tools | approved |
| BC-198 | Staff react to a message with an emoji and the bot goes on; what either side reacted with shows on the message, and a reply carries what it quotes | `PUT /conversations/messages/{messageId}/reaction`, `MessageDto` (`customerReaction`, `studioReaction`, `quoted`), schema (two columns on `messages`), webhook, WhatsApp client, MCP tool, one error code | approved |
| BC-197 | Staff mark a conversation unread, archive it, pin it and mute it | `PATCH /conversations/{id}/marks`, `ConversationDto` (`archivedAt`, `markedUnread`, `pinnedBy`, `mutedBy`), schema (`conversation_preferences`, two columns on `conversations`), push audience, MCP tool, one error code | approved |
| BC-196 | The costs page counts what the bot's language models cost (Google's Gemini, and what still runs on Claude) after every call, instead of reading Anthropic's cost report | schema (`model_usage`, `settings.costBudgetBot`), `GET /costs/monthly` (provider `google` in place of `claude`), `PUT /costs/settings` (`botBudget` in place of `claudeBudget`), env `ANTHROPIC_ADMIN_KEY` removed, `openapi.json` | approved |
| BC-195 | A new studio starts with the payment instructions of its deployment | env `STUDIO_PAYMENT_INSTRUCTIONS`, `settings.paymentInstructions` (creation only) | approved |
| BC-194 | "The appointment is set" is followed by the location pin, without the customer asking | booking engine (reply) | approved |
| BC-193 | After a consultation staff send the estimate from the project; the bot finds a time in the same project, with what was paid at the consultation counted in the deposit | `POST /projects/{id}/estimate`, `booking_requests.estimate.depositPaid`, booking request machine (`cancelled` by staff before an estimate), template `tattoo_estimate` | approved |
| BC-192 | The customer is told that an appointment is booked also when staff book or confirm it, and after WhatsApp's 24 hours by the template `appointment_booked` | `TEMPLATE_CATALOG`, event `appointment.confirmed-by-staff`, `appointments.lifecycleSent` | approved |
| BC-191 | A Google Calendar event opens with a link to the appointment's project in the app; project links open the installed native apps | event description, `/.well-known/apple-app-site-association` | approved |
| BC-190 | A project shows the pictures of the booking request that opened it | `ProjectDetailsDto.files.inspiration` (`domain/projects/files`) | approved |
| BC-189 | A picture goes on with the booking: the bot asks for what is missing or goes back to its open question, and says an artist sees it only once one is settled; an answer dropped because the customer kept writing is given with the next one | booking engine | approved |
| BC-188 | Half an hour into an appointment with no word of a delay staff are asked whether the customer came; "no" marks a no-show and the bot offers a new time | `appointments.arrivalAskedAt`, `/v1/bot-cards` (kind `arrival`, actions `arrived` and `no_show`), timer `arrival_due`, MCP tool `mark_arrival` | approved |
| BC-187 | A later hour a late customer settled with staff moves the appointment | `appointments.lateReadAt`, `appointments.lateNoticeAt` | approved |
| BC-186 | Every installation starts with two more FAQ entries: a companion may come, and card or installments are possible at the studio | `faq` (two entries, migration) | approved |
| BC-185 | The first reply of every conversation opens with "ברוך הבא לINKMIND קעקועים" as a message of its own | booking engine (runner, reply, phraser prompt) | approved |
| BC-184 | The bot's replies follow the owner's own examples, at least three for each of 26 situations, and each reply reads those of its own situation; a customer who writes that they are late is passed on to staff | booking engine (phraser prompt, examples, goals, parked questions) | approved |
| BC-183 | Asking which artist sounds like a person: "יש לך העדפה, דור או רואי?", by first name and without "or whoever is free"; a price asked there, "it is expensive", an artist the studio does not have, and long stretches of free hours are said in the owner's words | booking engine (goals, include, examples) | approved |
| BC-182 | The model that words the replies is Gemini 4 Hydrogen, in place of Claude Haiku; needs `GEMINI_API_KEY` | booking engine (phraser), model provider, env | approved |
| BC-181 | The bot passes less to staff: before a question goes to them it looks again at what it was given, a price is never passed on, and an unclear message is asked about twice (was once) before staff take the conversation | booking engine (turn, reply, prompts) | approved |
| BC-180 | Given back after staff wrote last, the bot goes on from what staff and the customer settled ("אקבע לך ייעוץ אצלי" opens the consultation), and staff are told when it writes nothing; "how much?" asks the customer to describe the tattoo instead of being passed to staff | booking engine (runner, catch-up, turn, wording, prompts) | approved |
| BC-179 | The artists of "who would you like?" go out as WhatsApp cards to swipe, each with a picture and a link to the work | booking engine (reply), WhatsApp client | approved |
| BC-178 | A FAQ entry can carry a place; the answer to "what is the address?" is followed by a location pin | `faq.location`, `GET /faq`, booking engine (reply), WhatsApp client | approved |
| BC-177 | "The appointment is set" is followed by how to arrive and, for a tattoo, how to prepare; two texts the studio edits or empties | `botTexts` (two keys), `GET`/`PATCH /settings/customer-bot` | approved |
| BC-176 | Every installation starts with the studio's Google and Easy review links | `settings` (defaults, migration), setup checklist | approved |
| BC-175 | A change of size, place or sketch after booking updates the appointment and its artist, and opens no request | booking engine (turn, interpreter prompt), notifications | approved |
| BC-174 | The length and the deposit of a tattoo come only from the artist's estimate | estimate card and `give_estimate` (`deposit` required), `depositSession` and `depositTouchUp` removed, `create_appointment` | approved |
| BC-173 | The studio address setting is removed (reverts BC-164): the bot answers the address from the FAQ | `GET`/`PATCH /settings/studio`, `settings`, booking engine | approved |
| BC-172 | Every installation starts with the studio's address among the FAQ | `faq` (one entry, migration) | approved |
| BC-171 | Every installation starts with the studio's aftercare sheet as 12 FAQ entries; the four invented drafts are removed | `faq` (migration), interpreter prompt | approved |
| BC-170 | The bot writes like a person: a new short guide and dry goals, the phraser at medium effort, one to three short messages, the choices inside the sentence | booking engine (phrasing, responder, runner, teller), effort of the phraser | approved |
| BC-165 | A push to an iPhone plays the system sound | outbound push (FCM, iOS only) | approved |
| BC-164 | The studio address is a setting, said with "התור נקבע" and to a customer who asks | `GET`/`PATCH /settings/studio`, `settings`, booking engine | removed by BC-173 |
| BC-163 | A refused waitlist offer is answered: off the list, welcome to ask again | booking engine | approved |
| BC-162 | "ב-13" is an hour when the day is already known, never the 13th of the month | interpreter prompt, `check_dates` | approved |
| BC-161 | The hours said with the days are kept in the times offered, on each of the days named | booking engine | approved |
| BC-160 | A slot staff vacate by moving an appointment to another time or artist is offered to the waitlist | `domain/appointments`, `waitlist_entries` | approved |
| BC-131 | Staff hand an appointment or a whole project to another artist in one step, with a switch that tells the customer | routes `POST /appointments/{id}/artist`, `POST /projects/{id}/artist`, MCP tools `move_appointment_to_artist`, `move_project_to_artist`, `openapi.json` | approved |
| BC-130 | An appointment's change of artist is checked against the new artist's calendar, leaves the previous artist's Google calendar, is logged, and the notice names both artists | `PATCH /appointments/{id}`, MCP `update_appointment`, error codes `artist_not_available`, `artist_unchanged`, `staff_inactive`, event `appointment.artist-changed` | approved |
| BC-110 | Each staff member chooses what they are told about (only theirs, every system notification, or WhatsApp messages too) and turns notifications on and off | schema (two columns on `staff`, one on `notifications`), `GET /notifications` (a query flag), staff responses, `domain/notifications/audience` | approved |
| BC-108 | The studio cancels while the customer has another request open: the apology is always sent and the open request goes on | `flows/booking-engine/staff`, `booking-requests` | approved |
| BC-107 | The bot says an appointment was cancelled only when one was, and "cancel only hers" is about her appointment | booking engine, interpreter prompt | approved |
| BC-106 | A move to a time already said is checked at once, with one yes, and a deposit already sent is not asked for again | booking engine | approved |
| BC-105 | The waitlist keeps the date asked for, the artist named and the appointment being moved | `domain/waitlist`, booking engine | approved |
| BC-104 | A companion's appointment shows no health data of the customer | appointment responses (values only) | approved |
| BC-100 | A staff decision sends nothing to a blocked customer, and is kept as a draft while the conversation is paused | booking engine | approved |
| BC-099 | A picture turned down before the health form is signed does not end the deposit | deposit machine | approved |
| BC-098 | A deactivated staff member gets no push notifications | `PushService` | approved |
| BC-101 | Staff write a new wording of a WhatsApp template in the app and send it to Meta for approval; it replaces the wording in use only once Meta approves it as a service message | schema (one table), four routes (`/whatsapp/template-wordings`), `GET /whatsapp/templates` (two fields), every template send, webhook, lifecycle tick, MCP tools, errors | approved (2026-12-23) |
| BC-091 | A round of live tests is a run with a hard budget (up to $5) and a stop; the bot answers simulated (`+999`) customers only while one is open | table `simulation_runs`, `/simulation/run`, MCP tools `start_simulation_run`, `stop_simulation_run`, `get_simulation_run`, error codes `simulation_run_open`, `simulation_run_required` | approved |
| BC-054 | Tone check fixes: the customer's own words may be said back, one retry before the fallback, a friendlier fallback, gender-neutral wording, free openers, an artist named in the text, "I paid" to staff | new engine (responder, guard, phrasing, turn rules, runner) | approved |
| BC-053 | The phraser reads the conversation and writes everyday Israeli Hebrew; "I'll check" hands the conversation to staff | new engine (phrasing, responder, runner, reply rules) | approved |
| BC-052 | Live test, several artists: another artist while confirming or waiting for staff, "the earliest you have", artist names spelled another way | new engine, booking request machine | approved |
| BC-051 | Live test safety: complaints, minors, hateful designs and other languages go to staff; honest about being a bot; no booking pushed on a cancel with nothing booked; "I paid" noted for staff | new engine (interpreter intents, turn rules, replies) | approved |
| BC-050 | Live test S1: a move "at the same hour", "cancel" during a move, a waitlist hour on the right day, joining the list while confirming keeps the slot | new engine | approved |
| BC-049 | Root causes of the intensive live test: dotted dates, never silent, failed turns repaired, "I'll check" reaches staff, details said once are kept | new engine, date resolver | approved |
| BC-033 | Date resolver: the maqaf, a bare hour next to a day, the middle of next week | bot (`resolve_date`), new engine | approved |
| BC-034 | The bot's last question and its numbered options on the conversation | conversations, new engine | approved |
| BC-035 | The bot turn log: reading, decision and outcome of each customer message | schema (new table `bot_turns`), new engine | approved |
| BC-036 | The bot's drafts at the supervised level: see, send (as is or edited), drop | routes (3 new), new engine | approved |
| BC-037 | Decision cards of the new engine: list, decide, tell the customer | routes (2 new), new engine | approved |
| BC-042 | The waitlist in the new engine: joining from slot choosing, offers of freed slots in line order, a staff list | schema (two nullable columns), route (1 new), new engine | approved |
| BC-041 | A returning customer with an open project is offered its next session first, and the session joins that project | schema (one nullable column), new engine | approved |
| BC-040 | A booking request can replace an appointment: moving a held or confirmed appointment carries its deposit | schema (one nullable column), new engine | approved |
| BC-039 | The new engine's timer messages: reminders 3 days and 1 day before, approved templates after 24 hours, the old lifecycle checks stand down | new engine, lifecycle when `botEngine = machines` | approved |
| BC-038 | Settings routes of the new engine (`/settings/customer-bot`) and a bot level per conversation | routes (3 new) | approved |
| BC-032 | New bot engine, stage 2 schema: booking requests, health forms, deposits, bot settings, control and bot level per conversation | schema (new tables, enums, settings columns), no behavior change while `botEngine = legacy` | approved |
| BC-031 | Bug-hunt P0 fixes: the studio timezone at boot, the appointment a conversation is about, hold expiry from the quote, a file never signs the health declaration | schema (two nullable columns), staff actions, lifecycle, bot | approved |
| BC-007 | Delete preview with explicit per-entity counts | internal | deferred |
| BC-008 | Derive the conversation state instead of storing it | model | deferred, out of scope |
| BC-009 | `openapi.json` lists paths and schemas in alphabetical order | `openapi.json` order only | approved (2026-11-24, paths; schemas added, see the entry) |

---

## BC-001: Remove `Appointment.type`

**Problem.** Two fields describe one thing. `type` is `tattoo | sketch`; `kind` is `consultation | session | touch_up`, nullable. Code has to guess which to trust, and a writer function exists only to keep them equal.

```ts
// src/modules/appointments/appointment.mapper.ts:41
a.kind ?? (a.type === 'sketch' ? 'consultation' : 'session');

// src/modules/lifecycle/lifecycle-appointments.service.ts:98
const typeLabel = apt.type === 'sketch' ? 'לפגישת סקיצה' : 'לקעקוע';

// src/modules/health-declaration/health-declaration-webhook.service.ts:242 and :376
appointment.type === 'sketch'

// src/modules/appointments/appointment.rules.ts:101
export function syncKindAndType(next, original) { ... }
```

The `conversations` module imports `kindOf` from `appointments` only because of this fallback, which is one of the cycle edges.

**Proposed.**
- Make `kind` `NOT NULL`. Backfill: `sketch` becomes `consultation`; `tattoo` with a null `kind` becomes `session`. Rows that already have a `kind` keep it.
- Drop the column `type` and the enum `AppointmentType`.
- Replace the three readers with `kind === 'consultation'`; delete `syncKindAndType` and `kindOf`.
- Remove `type` from the create and update bodies and from responses.

**Why.** One source of truth; the mapper stops guessing; `conversations` no longer imports `appointments`.

**Touches.** Prisma schema and a migration; `openapi.json` (field `type` removed from the appointment bodies and responses, which the generated Kotlin client will notice); the e2e tests that send or assert `type`. Risk: any existing row where `type` and `kind` disagree. The migration must report those before it runs.

**Alternative.** Keep `type` in responses as a computed field for one release so the client does not break, then remove it.

**Done (step 5).** Migration `20261124120000_appointment_kind_and_project_required`: `NOTICE`s the number of rows where `type` and `kind` disagree (`kind` wins, so a `touch_up` stays one), backfills a null `kind` from `type`, makes `kind` `NOT NULL`, drops `type` and the enum. The notices show in `psql` or the Postgres log, not in the `prisma migrate` output. The price CHECK (`appointments_completed_has_price`) is enforced on every UPDATE, even for rows it never validated, so a legacy completed session without a price would have aborted the backfill; the migration drops the check for the backfill, counts those rows in a notice, leaves them as they are, and re-adds the check as `NOT VALID`, as it was. Checked on a scratch database with rows of every shape (sketch/tattoo with null kind, a touch-up marked sketch, a completed unpriced row with and without a project).

`type` is gone from `AppointmentDto`, the create and update bodies and `openapi.json`. `kind` on create defaults to `session` (what an omitted `type` meant). `kindOf`, `syncKindAndType` and `appointment-kind.rules.ts` are deleted; every reader checks `kind === 'consultation'`. The bot's `collect_tattoo_info` tool keeps its model-facing `type` input (the prompts are verbatim) and `creation.tools.ts` maps it to a kind: `touch_up` when the booking scope says so, else `sketch` is `consultation`, else `session`. `createPendingHold` takes a required `kind`.

**Status:** approved (2026-11-24), done.

---

## BC-002: `Appointment.projectId` becomes required

**Problem.** The schema allows an appointment without a project, but the writer always creates one, so the optional type forces null handling everywhere.

```prisma
// prisma/schema/appointments.prisma:83
project Project? @relation(fields: [projectId], references: [id], onDelete: Cascade)
```
```ts
// src/modules/appointments/appointment-project.ts:41
export async function ensureProject(tx, ...)   // creates a project when none is given
```

**Proposed.** `projectId String`, required. The writer creates the project first (already the case). Remove the null branches that handle an appointment without a project.

**Why.** The type says what the writer guarantees; `Project` becomes the real parent of the appointment, which is what the stage and balance code already assume.

**Touches.** Schema and migration (rows with a null `projectId` must be found first; the migration creates a project for each); `openapi.json` (`projectId` stops being nullable); a few null checks.

**Done (step 5).** Same migration as BC-001: each appointment without a project gets a project of its own (title from its description, its customer and artist), then `projectId` is `NOT NULL`. Those projects start at stage `inquiry`; `ProjectStageService` re-derives it on the project's next change, which the migration does not do. Removed the null branches in the appointment mapper, `moveToProject`, the list context, `closeSession`, the deposit ledger, the project positions rule, the project read model, the customer lifecycle and the quote action. `AppointmentDto.projectId` is not nullable. `makeAppointment` in the e2e helpers now creates a project when the test names none, as the writer does.

**Status:** approved (2026-11-24), done.

---

## BC-003: Side effects run as events after commit

**Problem.** A change to an appointment calls other modules directly, which is why `appointments` imports Google sync and why a relay and an abstract class exist.

```ts
// 8 call sites push to Google right after a change, from 5 different modules, for example:
// src/modules/appointments/appointments.service.ts:126   await this.googleSync.push(created.id);
// src/modules/conversation-actions/booking-actions.service.ts:71 and :134
// src/modules/conversation-actions/quote-actions.service.ts:267 and :307
// src/modules/bot/tools/creation.tools.ts:311
// src/modules/health-declaration/health-declaration-webhook.service.ts:333

// a hand-rolled event bus for one reaction:
// src/modules/appointments/appointments.service.ts:178   await this.freedSlots.freed({ ... });
// src/modules/bot/bot-appointments.service.ts:832

// the webhook calls the bot's queue directly:
// src/modules/whatsapp/webhook/inbound-message.service.ts  (imports the turn queue, scheduler, runner)
```

**Proposed.** Typed in-process events, emitted after the transaction commits, with listeners that cannot fail the caller:

| Event | Emitted by | Listener |
|---|---|---|
| `appointment.changed` | the appointment writer's callers (once, in `appointments`) | `flows/google-sync` pushes to Google |
| `appointment.slot-freed` | `appointments` | `flows/assistant` matcher |
| `message.received` | `flows/whatsapp-webhook` | `flows/bot` schedules the turn |

Consistency rules stay direct calls inside the transaction (the conversation advance, the waitlist release on delete, the ledger mirror).

The bus extends `platform/events`; no new dependency. Listeners are awaited (not fire-and-forget) so tests stay deterministic, and a listener's error is logged, never thrown, which is what `FreedSlotRelay` does today.

**Why.** `appointments` stops importing Google, the bot and the assistant; the relay, `GoogleBusyPort` and `BotTurnRunner` disappear.

**Touches.** Timing: a reaction now runs after the commit. A crash between commit and listener loses that reaction. Google already has `pending` and `push_failed` sync statuses; the plan is to confirm a retry sweep covers them, and add one if not. The e2e tests `google-calendar`, `conversation-calendar-sync` and `bot-turn` are the ones to watch.

**Done in step 5: two of the three events.** `appointment.changed` and `appointment.slot-freed` are on the typed bus (`platform/events`). `AppointmentWriter.announceChanged(id)` and `announceFreed(before)` publish them; the callers run them after their transaction commits, in the place each `googleSync.push` or `freedSlots.freed` call used to be (the eight call sites now call `announceChanged`). `GoogleSyncService` subscribes to the first (it moves to `flows/google-sync` in step 6), `WaitlistMatcherService` to the second. Deleted: `FreedSlotRelay`, `FreedSlotModule`, `GoogleBusyPort`, and the appointments module's import of Google sync.

Differences from the text above:
- "Emitted once, in `appointments`": the flows still call the writer in their own transactions, so each of them calls `announceChanged` after its commit. They become methods on `AppointmentsService` that announce by themselves as each flow moves in step 6.
- `appointment.slot-freed` carries the slot (staff, start, duration), not only an id: a cancel that also moves the appointment would otherwise free the wrong time.
- `message.received` was not done in step 5; step 6 did it with the `whatsapp-webhook` flow (see its page). `BotTurnRunner` stays until `flows/bot` takes the turn queue and worker.
- A fourth event, `bot.turn-requested`, was added in step 6 for the staff-actions flow (see its page): handing a conversation back with "run a turn now" called the bot directly.
- No retry sweep exists for `push_failed` (only the retry button and the next change), and none was added. The window the spec worries about is not new: `push` already ran after the commit, in the request, and was best effort. Say if you want a sweep; it is a new job.

**Status:** approved (2026-11-24); `appointment.changed` and `appointment.slot-freed` done, `message.received` done with the webhook flow in step 6.

---

## BC-004: Four routes are served by a different module

**Problem.** A route lives where the code was, not where its data is, which is what creates cycles.

| Route (path unchanged) | Served by today | Served by after |
|---|---|---|
| `POST /appointments/:id/close-session` | `payments` | `appointments` |
| `POST /projects/from-appointment/:appointmentId` | `projects` | `appointments` (it calls the appointment writer) |
| `GET /customers/:id/overview` | `customers` | `views` |
| `GET /conversations/:id/project` | `conversations` | `views` |

**Proposed.** Move each handler with its DTOs. Keep the original `@ApiTags(...)` on the moved handler, so `openapi.json` stays byte-identical.

**Why.** `payments` and `projects` can no longer be called by `appointments` and also call it; `customers` and `conversations` stop importing higher modules.

**Touches.** Nothing in the contract if the tag is kept. The operation id is derived from the controller class name (`ConversationsController_project`), so a moved handler pins its old id with `@ApiOperation({ operationId })`. Done for the project chip, the two Google calendar routes that moved to `staff`, the customer overview, `close-session`, and the two routes that move an appointment between projects (`attach`, `split`; the second table row below also moves `PUT /projects/:id/appointments/:appointmentId`, which the table did not list). If you would rather the tag follows the new owner, `openapi.json` changes (operation grouping) and the Kotlin client will regroup those calls.

Step 5 moved the last two: the leads board (`GET /leads`) and analytics (`GET /analytics/studio`) now live in `views`, with their controller class names, so their operation ids and tags did not change.

**Status:** approved (2026-11-24).

---

## BC-005: Every table is written only by its owner

**Problem.** 85 write calls sit outside the module that owns the table (by the proposed ownership), so no rule about a table can be trusted. For example:

```ts
// src/modules/bot/inquiry-project.service.ts:46, :69, src/modules/bot/tools/support.tools.ts:96
await this.prisma.project.create({ ... });  await prisma.project.update({ ... });
// src/modules/auth/auth.service.ts:61, :91, :171, :226
tx.staff.create(...)  this.prisma.staff.update(...)  this.prisma.staff.updateMany(...)
```

| Table owner | Write calls from elsewhere | From |
|---|---|---|
| `conversations` | 28 | staff-actions x7, whatsapp-webhook x7, bot x6, lifecycle x2, appointments x2, projects x1, assistant x1, data-deletion x1, health-declaration x1 |
| `waitlist` | 12 | assistant x6, appointments x4, bot x2 |
| `appointments` | 12 | google-sync x4, whatsapp-webhook x3, staff-actions x3, health-declaration x1, lifecycle x1 |
| `customers` | 11 | whatsapp-webhook x4, staff-actions x3, health-declaration x2, assistant x1, data-deletion x1 |
| `platform/history` (`StateTransition`) | 8 | appointments x2, conversations x2, projects x1, assistant x1, lifecycle x1, staff-actions x1 |
| `projects` | 7 | appointments x3, lifecycle x2, payments x1, bot x1 |
| `staff` | 4 | auth x4 |
| `settings` | 1 | onboarding |
| `platform/outbox` | 1 | appointments |
| `platform/history` (`DeletionLog`) | 1 | staff |

The first count of this table (67) missed calls written over several lines, for example `this.prisma.appointment` followed by `.updateMany(` on the next line. `scripts/check-structure.mjs --measure` gives the figures above.

**Proposed.** Each becomes a named method on the owner that takes the caller's transaction (`tx`), so the transaction boundary does not change. The single-writer check (rule 6) then makes the rule permanent.

**Why.** One place to read to know how a table changes; the rules about a table (stamps, ledger mirror, stage, history) cannot be skipped by a direct write.

**Correction found while implementing.** `DeletionLog` is written by `staff` (its own delete, `DELETE /staff/:id`) and by the data-deletion flow, and `DatabaseService` does not delete staff, so "through the flow" cannot work: a domain module may not call a flow. `DeletionLog` is an append-only audit log like `StateTransition`, so `platform/history` owns it (`recordDeletion`). The four writes of `auth` into `Staff` are `bootstrap`, the password rehash at login, the password reset and the invite acceptance; they became `StaffService.createOwner`, `rehashPassword`, `setPasswordHash` and `claimInvite`.

**Touches.** No intended behavior change. Each method is listed in its module page. If reading a site shows it relies on writing a column the owner method would not set, that site is raised here before it is changed.

**Status:** approved (2026-11-24).

---

## BC-006: Staff deactivation revokes tokens through an event

**Problem.** `auth` must call `StaffService` (it creates and updates staff rows), so `auth` sits above `staff`. But `staff` also calls `auth` to revoke tokens, which makes the pair circular.

```ts
// src/modules/staff/staff.service.ts:144
if (dto.active === false) await this.tokens.revokeAllForStaff(id);
// src/modules/staff/staff.service.ts:186
await this.tokens.revokeAllForStaff(id);
```

**Proposed.** `staff` emits `staff.deactivated` (and `staff.deleted`) after commit; `auth` listens and revokes. The refresh path also checks that the staff row is active, so a lost event cannot keep a session alive.

**Done, with two corrections.** The refresh path already checked `active` (`AuthService.refresh`), so nothing was added there; a test now pins it. The second `revokeAllForStaff` call in `staff.service` (line 186 in the text above) is not a delete but the admin setting a password, so the second event is `staff.password-set`; deleting a member needs none, because the refresh tokens go with the row (`onDelete: Cascade`). The bus is `platform/events/event-bus.service.ts`; `TokenService` in `auth` subscribes.

**Residual risk, for the owner.** A listener's error is logged, not thrown (BC-003 wording). If the revoke fails after `staff.deactivated`, the refresh path's `active` check still refuses the member, but reactivating them would bring the un-revoked tokens back. If it fails after `staff.password-set`, nothing backs it up: old refresh tokens survive an admin's password change. Before this change that failure was a 500 to the admin. The e2e tests cover only the case where the revoke runs.

**Why.** Removes the loop without moving the token table.

**Touches.** Timing, security-sensitive: tokens are revoked a moment after the commit, not inside it. The existing access token already lives until it expires. First step when implementing this entry: verify that `auth` refresh checks `active` today; if it does not, add the check in the same change.

**Alternative.** Let `staff` own the token tables instead (they are child tables of `Staff`) and keep `auth` as the login flow; no event, but `auth` loses two of its tables.

**Status:** approved (2026-11-24).

---

## BC-009: `openapi.json` is sorted

**Problem.** Nest lists paths and schemas in module registration order, so moving a controller from one module to another (which this refactor does constantly) reorders `openapi.json` even though no route, schema or tag changed. That breaks rulebook 18 (byte-identical) for every move.

**Done.** `buildOpenApiDocument` sorts `paths` and `components.schemas` alphabetically. `openapi.json` changed once, in the step-3 commit, as a pure reorder: the parsed document is identical apart from key order, every path and schema is equal. A unit test (`src/openapi/openapi-contract.spec.ts`) asserts both lists are sorted.

**Scope note.** The owner approved sorting paths. Sorting schemas was added in the same commit because their order also follows module order (moving the Google connect controller moved `GoogleConnectionDto_Output` in the file). If you object, remove the schema sort and the second test; the cost is a reordered schema block on each later move.

**Status:** approved (2026-11-24, paths); schemas pending your review.

---

## BC-010: `openapi.json` names the local server

**Problem.** `servers` was an empty list, so a tool that imports the document (Postman, RestPilot, the generated Kotlin client) had no base URL and fell back to its own default.

**Done.** `buildOpenApiDocument` adds `http://localhost:3000`; paths already start with `/v1`, so the full URL is `http://localhost:3000/v1/...`. `openapi.json` gains one `servers` entry and nothing else changes. The port matches `PORT` in `.env.example`: change both if the default port moves. A unit test in `openapi-contract.spec.ts` asserts the entry.

**Status:** approved (2026-11-25, by the owner's request).

---

## BC-011: Taking over or cancelling a bot turn clears `botTurnPhase`

**Problem.** `Conversation.botTurnPhase` ("cooldown" while the 10 s debounce is open, "typing" while the turn runs) is cleared only by the turn worker (`flows/bot/queue/turn.worker.ts`, in its `finally`). `POST /conversations/:id/take-over` and `POST /conversations/:id/cancel-bot-turn` call `TurnRegistry.cancelPending`, which stops the timer and aborts a running turn but never reaches the worker, so the stored phase stays `cooldown` and the inbox keeps showing "waiting for more messages" on a conversation no bot is going to answer. Found by `pnpm dev:flow` (scenario `ai-agent`, a step marked `knownBug`).

**Applied.** `ConversationsService.handOffToStaff` clears the phase together with the status, which covers take-over and a staff message; `ConversationActionsService.cancelBotTurn` clears it after `cancelPending`. The other `cancelPending` callers (quotes, bookings, health declaration) do not hand off and keep today's behaviour. Covered by `test/conversation-actions.e2e-spec.ts` and the `ai-agent` dev-flow step, whose `knownBug` marker is gone.

**Touches.** A stored field and what the inbox shows; no route, schema or timing change.

**Status:** approved and applied.

---

## BC-012: One error catalogue

**Problem.** `domainError(status, code, message)` repeats the status and the Hebrew text at 116 call sites in 46 files, 71 distinct codes. Finding where an error is thrown, counting it in logs or editing a text means a search over the whole tree, and nothing lists the codes the app can receive (`ProblemDetailsDto.code` is a plain string, so the generated client has no `ErrorCode`).

**Proposed.** `src/platform/common/errors/error-catalogue.ts` maps every code to `{ status, message }`. `domainError(code, message?)` takes the status from the catalogue; the optional `message` replaces the default where a site has a specific text or builds one from values (15 codes have several texts today, 15 sites interpolate). Every message that reaches a caller stays byte-identical. `check:structure` fails on a code that is used but not catalogued and on a code that is catalogued but referenced nowhere. `ProblemDetailsFilter` logs `method path status code` for every problem it renders (never a body). `ProblemDetailsDto.code` becomes an enum of the catalogue, so `openapi.json` gains one enum and the Kotlin client an `ErrorCode`.

**Why.** One list of what can go wrong, typed at the throw site, visible to the app. The app reads `code` as a string and maps it with an `Unknown` fallback, so a code added later does not break older apps.

**Touches.** `openapi.json`: the `code` property of `ProblemDetailsDto` (string to enum). No route, status, code value or message text changes.

**Status:** approved (2026-11-25).

---

## BC-013: Refresh token as a cookie for web

**Problem.** The web target has no Keystore or Keychain; a refresh token in `sessionStorage` is readable by any script on the page.

**Applied.** With `WEB_ORIGIN` set, a request carrying `X-Client: web` to `bootstrap`, `login`, `invite/accept`, `refresh` or `logout` is in web mode. The refresh token is set as the `inkmind_rt` cookie (`httpOnly`, `SameSite=Strict`, path `/v1/auth`, `Secure` when the origin is https, 30 days like the token) and `SessionDto.refreshToken` is absent from the body. `refresh` and `logout` read the cookie in web mode and send an empty object as the body. Without the header the cookie is never read, so a cross-site form cannot spend it, and a missing token answers `refresh_token_required` (400); a web client with no cookie gets `refresh_invalid` (401). CORS allows exactly `WEB_ORIGIN`, with credentials and the `X-Client` header. Mobile clients are unchanged: the token is in the body and no cookie is set.

**Why.** The access token stays in memory and the long-lived secret is out of reach of page scripts. It needs the web app and the API on the same site, which the production domain allows.

**Touches.** `openapi.json`: `SessionDto.refreshToken` and `RefreshDto.refreshToken` become optional. Auth routes in web mode, CORS, one optional env variable (`WEB_ORIGIN`). A side effect: `bootstrap`, `login`, `refresh` and `invite/accept` no longer list a `user-agent` header parameter (the document marked it required, so the generated client asked callers for it; the server only ever read it for the session label).

**Status:** approved and applied (2026-11-25).

---

## BC-014: FCM sender

**Problem.** `DeviceToken.platform` already allows `fcm` and `apns`, but `PushService` sends only to `web_push`; the other platforms are skipped with a comment that they arrive with the native apps.

**Applied.** `integrations/fcm/fcm.client.ts` sends through the Firebase Cloud Messaging HTTP v1 API. It signs a JWT with the service account, trades it for an access token (cached, one exchange at a time) and posts the message; no SDK. `FCM_PROJECT_ID` and `FCM_SERVICE_ACCOUNT_JSON` are both optional: unset, FCM devices are counted as skipped, like web push without VAPID. `PushService` sends to devices with platform `fcm`; the apps register their FCM token for Android and iOS (iOS reaches APNs through Firebase), so `apns` stays unsent. A token Firebase answers 404 or "registration token" 400 for is deleted.

**Touches.** Outbound push only: pushes start reaching `fcm` devices. No schema or route change.

**Status:** approved and applied (2026-11-25).

---

## BC-015: Minimum app version

**Problem.** The contract is frozen for the current app only; an installed app cannot be told to update.

**Proposed.** The app sends `X-App-Version`. When it is lower than `MIN_APP_VERSION`, every route except `/health` answers 426 with code `app_update_required` and the app shows an update screen. Unset means no minimum.

**Touches.** Every route, for old apps only. Implemented just before the first public release.

**Status:** proposed.

---

## BC-016: The setup checklist lists the fundamentals

**Problem.** `CHECKLIST_ITEM_IDS` in `src/flows/onboarding/onboarding.rules.ts` lists `whatsapp`, `google_calendar`, `deposit_method`, `team`, `closures`, `links_bio`, `faq`. Two things a studio cannot run without are missing: the booking bot is off until someone turns it on (`Settings.aiEnabled`, and it needs WhatsApp first), and the health declaration form link (`Settings.healthDeclarationFormUrl`) that every client must sign. `links_bio` (review links) is not needed for the business to work.

**Proposed.** Add `bot` and `health_form` to `CHECKLIST_ITEM_IDS`, remove `links_bio`. The app groups the card as essentials (`whatsapp`, `deposit_method`, `bot`, `health_form`, `closures`) and recommended (`google_calendar`, `team`, `faq`); the server keeps only the ids and the dismissals. Stored dismissals of a removed id are already ignored by `parseChecklist`.

**Why.** The card should only ask for what stops the business from working. The wizard stays at four required steps (studio name is a hardcoded default, the phone is collected at bootstrap), so `findOnboardingGaps` does not change.

**Touches.** `openapi.json` (the item id enum in `ChecklistDto` and `ChecklistItemParamDto`), the onboarding flow's rules, DTO and spec. No schema change: the checklist is a JSON column.

**Status:** proposed. Approved in chat on 2026-11-26 as part of the onboarding plan; implement when the onboarding screens are built in the app.

---

## BC-017: Sign in with a code sent by email

**Problem.** `AuthService.login` (`src/domain/auth/auth.service.ts`) proves identity with a password. Keeping that safe takes a hashing service, a reset flow (two routes, a mail, `password_reset_tokens`) and an admin route that sets another member's password (`PUT /staff/:id/password`). Staff forget passwords; every one of those paths is something to attack and to test. The decision and its alternatives are in [ADR 0003](../adr/0003-sign-in-by-emailed-code.md).

**Proposed.**
- Table `login_codes` (owner: `domain/auth`): `id`, `email` (not a foreign key, so the first owner can use it before a `Staff` row exists), `purpose` (`login` or `bootstrap`), `codeHash`, `expiresAt`, `attempts` (default 0), `consumedAt`, `createdAt`; index on `(email, purpose, createdAt)`.
- `POST /auth/code` `{ email }` answers 202 `{ resendAfterSeconds }` for every address. A code is created and mailed only when the account exists, is active and has accepted its invite.
- `POST /auth/code/verify` `{ email, code }` answers the same `SessionDto` as `login` does today. It is in web mode like the other session routes (BC-013).
- A code is 6 digits from `crypto.randomInt`, valid 10 minutes, usable once, dead after 5 wrong attempts. A new code voids the earlier ones for that email and purpose. At most one code per 60 seconds and 5 per hour per email, counted from the table, so the limits survive a restart. The credential routes keep their per-address throttle. Wrong, expired, used and unknown-email all answer `code_invalid` (401); the send limits answer `code_rate_limited` (429). Both go in the error catalogue with Hebrew messages.
- Codes are stored as HMAC-SHA256 under a key derived from `JWT_SECRET`, compared in constant time. A plain hash of a 6-digit number can be reversed from a leaked table in seconds.
- Mail: a Hebrew template with the code and its lifetime, `MailService.sendLoginCode`. A failed send is logged and the route still answers 202.
- Env: in `NODE_ENV=production` the server refuses to boot without the `SMTP_*` settings. `MAIL_OUTBOX_DIR` (optional, refused in production) also writes each mail as a JSON file, which the dev-flow runner and the app's live tests read. No fixed or default code exists in any mode.

**Why.** The code proves control of the mailbox, which a reset link already had to prove. Sessions after sign-in are unchanged (15-minute access token, single-use refresh token, BC-013 cookie), so everyone already signed in stays signed in.

**Touches.** `openapi.json` (two routes, two DTOs, two error codes), `prisma/schema/identity.prisma` and one migration, the mail templates, `env.schema.ts` and `.env.example`, `check-structure.mjs` (owner of `LoginCode`), the e2e helpers and the dev-flow login. `login` stays until BC-019.

**Status:** approved and applied (2026-11-28). The mail outbox (`MAIL_OUTBOX_DIR`) is a `FileOutboxClient` in `platform/mail`.

---

## BC-018: First owner and invites without a password

**Problem.** `bootstrap` takes a password, and the first caller to reach an empty server becomes the owner without proving any email. `invite/accept` takes a password the member chooses. `UpdateStaffDto` accepts any `email`; once the email is the only credential, a typo locks that member out.

**Proposed.**
- `POST /auth/bootstrap/code` `{ email }` answers 202 and mails a `bootstrap` code, only while no staff exists (otherwise `already_bootstrapped`).
- `POST /auth/bootstrap` takes `{ name, email, phone, code }` instead of a password. The owner is created, inside the existing advisory-locked transaction, only when the code for that email verifies.
- `POST /auth/invite/accept` takes `{ token, phone }`. Holding the invite link proves the mailbox, so no code is asked.
- `email` leaves `UpdateStaffDto`. Changing an email, with a code sent to the new address, is a later change.

**Why.** The first owner proves the mailbox they will sign in with, and nobody can be locked out by editing their own address.

**Touches.** `openapi.json` (three request bodies, one new route, the staff update body), the auth and staff services, the app's setup, invite and member-edit screens.

**Status:** approved and applied (2026-11-28). `email` also left `UpdateStaffDto`'s `PATCH /staff/:id` handling, so the unique-email catch there is gone.

---

## BC-019: Remove passwords

**Problem.** After BC-017 and BC-018 nothing reads a password, but the column, the reset table, the routes and the libraries remain, and each is something to keep correct.

**Proposed.** Delete `POST /auth/login`, `POST /auth/password-reset/request`, `POST /auth/password-reset/confirm`, `PUT /staff/:id/password`, the password-reset mail, `PasswordService`, the `staff.password-set` event and its `TokenService` listener, and the `@node-rs/argon2` and `bcryptjs` dependencies. A separate, last migration drops `staff.passwordHash` and the `password_reset_tokens` table. Error codes `invalid_credentials` and `reset_token_invalid` leave the catalogue in the same commit (`check:structure` fails on an unused code). Deactivating a member still revokes their tokens (BC-006, `staff.deactivated`).

**Why.** One way in, not two.

**Touches.** `openapi.json` (four routes removed), schema (destructive: stored hashes are lost and cannot be restored), `package.json`, `test/db-invariants.e2e-spec.ts`, the app's login, forgot and reset screens and the `/reset-password` app link.

**One-way door.** After the migration there is no password to fall back to. It lands in its own commit, after the code sign-in has run on the real studio.

**Status:** approved and applied (2026-11-28), in its own migration (`drop_passwords`). The approval asked for it after the code sign-in had run on the real studio; the owner asked for the whole feature in one pass, so it ran on the development database only.

---

## BC-020: Mail sender, logo and footer

**Problem.** Mail left as `Inkmind CRM` (a setting, `SMTP_FROM_NAME`), with the name as text in the header, no logo, and a footer that named the product rather than the server it came from. Inboxes show the sender name first, so it should not vary by deployment.

**Proposed.**
- The sender name is always `INKMIND`; `SMTP_FROM_NAME` is removed from the env schema and `.env.example`.
- Every mail carries a logo as an inline part (`cid:logo`): the studio's own when it uploaded one (`Settings.logoKey`), the app's otherwise (a dark-ink copy of the Companion launch logo, kept in `platform/mail/branding/app-logo.ts`). A logo that cannot be read, or whose type mail clients cannot show, falls back to the app logo; sending never fails because of it.
- Every mail ends with "הודעה זו נשלחה אוטומטית מ-`SMTP_HOST`" (without the host when `SMTP_HOST` is unset, in development). It replaces the per-template "sent automatically from Inkmind CRM" sentences.
- Right-to-left is set on the body and on every table and cell, not only on `<html>`, because several clients ignore the latter; raw links and the host stay left-to-right inside it.

**Why.** One recognisable sender, the studio's identity in the message, and a visible statement of where an automatic message comes from.

**Touches.** `platform/mail`, `ObjectStorage` (new `get`), `.env.example`, `env.schema.ts`. No route, schema or `openapi.json` change. A deployment that sets `SMTP_FROM_NAME` has the variable ignored.

**Status:** approved and applied (2026-11-29).

---

## BC-021: Park the staff assistant (MCP)

**Problem.** The studio's internal AI assistant (`flows/assistant`, 33 files, about 3,600 lines, five end-to-end test files, three tables) is the second-largest area of the server and is not needed for the first release. It made the system harder to hold in one head, and it was the only user of the `mcp_*` tables.

**Proposed.** Remove it from the build, keep it recoverable.

- Delete `src/flows/assistant`, its five `test/assistant*.e2e-spec.ts` files and `test/helpers/assistant.ts`, `prisma/schema/assistant.prisma`, and the Staff relation to it.
- A migration (`park_mcp_assistant`) drops `mcp_conversations`, `mcp_messages`, `mcp_actions` and the enums `McpChannel`, `McpRole`, `McpActionStatus`. Production has no assistant data (it was never deployed); local development databases lose their test conversations.
- Remove the routes under `/assistant/**` from `openapi.json`, and the seven error codes only it used (`assistant_conversation_not_found`, `assistant_model_failed`, `action_already_handled`, `action_failed`, `action_not_found`, `action_not_undoable`, `undo_window_closed`).
- The git tag `parked/mcp-assistant` marks the last commit that contains all of it. `docs/parked/mcp-assistant.md` says how to bring it back.

**Behavior that stops.**

- Staff can no longer talk to the assistant (web or WhatsApp channel) or approve its proposed actions.
- **Waitlist matching stops.** The matcher lived in the assistant: when `appointment.slot-freed` fires, nobody now offers the slot to waitlisted customers. The event is still published, with no listener.
- The Companion's "assistant" navigation entry (`/assistant`) has nothing behind it; hide it in the app.

**Touches.** `openapi.json` (the `/assistant/**` paths and their schemas), the schema and a migration, `app.module.ts`, the error catalogue, `scripts/check-structure.mjs`, the dev-flow smoke scenario, the generated Dart client (regenerate with `pnpm client:dart`).

**Status:** approved and applied (2026-11-30).

---

## BC-022: Park the reports (analytics, leads, customer overview)

**Problem.** Three read-only reports in `domain/views` (about 940 lines, three end-to-end test files) that the app has no screens for yet and release 1 does not need. They write nothing and nothing depends on them.

**Proposed.** Remove `GET /analytics/**`, `GET /leads` and `GET /customers/:id/overview` and the code behind them. `domain/views` keeps only the project chip (`GET /conversations/:id/project`). No table, enum or error code changes. The git tag `parked/reports` marks the last commit that has them; `docs/parked/reports.md` says how to restore.

**Behavior that stops.** The studio dashboard numbers (revenue, booked customers, leads by source), the leads list, and the customer overview card (a customer's projects and payments in one response). The customer list and detail are unchanged.

**Touches.** `openapi.json`, `domain/views`, the dev-flow `session` and `customers` scenarios, three e2e files, the generated Dart client (regenerate with `pnpm client:dart`).

**Status:** approved and applied (2026-11-30).

---

## BC-023: Park the data-deletion flow

**Problem.** `flows/data-deletion` (10 files, about 700 lines) is the only API for deleting customers, appointments and conversations with everything attached (impact preview, blockers, cascade). It is a privacy and clean-up tool, not part of the booking loop, and the app has no screen for it.

**Proposed.** Remove `GET /database/delete-impact` and `POST /database/delete` and the flow. The `DeletionLog` table and the helper that writes to it stay (staff deletion still logs). The git tag `parked/data-deletion` marks the last commit that has it; `docs/parked/data-deletion.md` says how to restore.

**Behavior that stops.**

- **There is no way to delete a customer, appointment or conversation through the API.** A privacy request is handled by hand in the database until the flow returns.
- Appointments are no longer deleted anywhere, so the Google `gcal_delete_event` outbox job has no producer; its handler and retry logic remain, tested directly.

**Touches.** `openapi.json`, `app.module.ts`, the dev-flow `smoke` scenario, `test/database.e2e-spec.ts` (removed), two outbox tests in `test/google-calendar.e2e-spec.ts` (removed), the generated Dart client.

**Status:** approved and applied (2026-11-30).

---

## BC-024: The projects board says which session is waiting to be closed

**Problem.** `nextAppointmentAt` on a board row looks only ahead. A confirmed session whose start has passed and that nobody closed disappears from the row, and its final price never reaches the ledger. Closing is reachable only from the appointment in the calendar.

**Proposed.** `GET /projects/pipeline` (and the customer card's slice of it) adds `awaitingClose` to each project: the oldest confirmed session or touch-up whose start time is not in the future, as `{ appointmentId, kind, startTime, sessionNumber }`, or `null`. A session counts from the moment it starts, not after it ends.

**Behavior that changes.**

- **A new field, nothing removed.** Old clients ignore it.
- An artist sees it only for appointments they may close (their own, or unassigned), the same rule as `CloseSessionService`; owners and admins see every one.
- Pending, no-show and cancelled appointments and consultations never count.

**Touches.** `pipeline.rules.ts`, `projects.dto.ts`, `openapi.json`, the generated Dart client, the app's projects, calendar and close-session screens.

**Status:** approved by the owner and applied (2026-12-11).

---

## BC-025: Close a Jewish holiday for every year, by its Hebcal id

**Problem.** `GET /closures/holidays` returns every day of ten years (`closures.service.ts`, `holidays`) with no id, and the app turns each pick into one closure per date. Nothing links a closure to its holiday, so the studio cannot see which holidays it is closed for, cannot reopen one, and the cover ends after the ten years. `isRecurring` is no help: it matches the same Gregorian month and day, and Hebrew holidays move. The parser also drops Hebcal's "(נדחה)" entries (`hebcal.parse.ts`), which are the day a fast that falls on Shabbat is kept (Tish'a B'Av 2029 and 2032 are missing today).

**Hebcal has no id field.** The only stable id is the page slug in `link`, `<name>-<year>` (`pesach-2027`). Without the year it is the same in every year (checked 2026 to 2035: 20 ids; `purim-katan` and `shushan-purim-katan` only in leap years). The year is the year the holiday starts, so Chanukah days in January carry the December year. One id covers all days of a holiday (`pesach` is the evening, then Pesach I to VIII).

**Proposed.**
- `studio_closures.holidayKey` (nullable) and `UNIQUE (holidayKey, date)`. Closures made by hand have no key and nothing about them changes; the booking gate (`isClosedOn`, `matchClosureForDate`) is untouched and reads the table only, with no Hebcal call.
- `GET /closures/holidays` answers one entry per holiday, whatever the year: `key`, `title`, `hebrew`, `date` (first closed day of the next occurrence), `days`, `minor`, `closed`. `title`, `date` and `hebrew` keep their names; `hebrew` is now the name of the holiday, not of one day.
- `POST /closures/holidays/:key` (admin) creates one closure per closing day of the next ten years, reason = the holiday's Hebrew name, source `hebcal`, idempotent. `DELETE /closures/holidays/:key` (admin) removes them all. The evening before a holiday ("Erev") is not a closing day.
- The list call keeps closed holidays in step: it adds the years that have entered the ten-year window since (only dates after the last closure, so a day deleted by hand stays deleted), and gives a key to closures the old picker made (a Hebcal date that falls on a holiday). It is the one GET that writes.
- The parser keeps the "(נדחה)" entries and names them without the marker.

**Why / risk.** Additive: one nullable column and an index, no data changes, no new job and no network in the booking path. Cover does not lapse as long as the closures screen is opened once in ten years. The studio's date is the UTC date. `includeMinor` still decides which minor holidays are listed, but Hebcal is always asked with minor included so a closed minor holiday can be found and reopened. The response of `GET /closures/holidays` changes shape (one row per holiday): the Flutter app of this branch is the only consumer.

**Touches.** `prisma/schema/studio.prisma` and a migration, `domain/closures` (`holidays.rules.ts` new, controller, dto, service), `integrations/hebcal/hebcal.parse.ts`, the error catalogue (`holiday_not_found`), `openapi.json`, the generated Dart client.

**Status:** approved by the owner and merged into `dev` (2026-12-12).

---

## BC-026: An MCP endpoint, with personal access tokens

**Problem.** The studio's data can be read and changed only through the Companion app. Developers cannot inspect it with an AI client, and the owner has no way to ask an assistant to look something up or do it for them. The earlier staff assistant (BC-021) was an in-app chat with approvals and stays parked; this is a plain endpoint any MCP client can use.

**Proposed.**
- `POST /v1/mcp`, the Model Context Protocol over streamable HTTP, stateless (one server and transport per request), built on the official `@modelcontextprotocol/sdk`. `GET` and `DELETE` answer 405. Off unless `MCP_ENABLED=true`; off, it answers 503 `mcp_disabled`.
- Sign-in by **personal access token**: `access_tokens` (hash only, `prefix` to tell tokens apart, optional expiry, `lastUsedAt`, `revokedAt`). `POST /access-tokens` (owner or admin) returns the token once; `GET /access-tokens` lists the caller's own; `DELETE /access-tokens/:id` revokes. A token acts as its member with the member's role; the staff row is read on every call, so deactivation and role changes apply at once.
- Tools call the existing domain services with that member as the actor, never the database, so the single-writer rules and the role checks hold. First step is read only: customers, appointments, projects, project finance, time blocks, staff and work hours, closures, studio settings, conversations. Every tool carries the MCP annotations (`readOnlyHint`, `destructiveHint`).
- Later steps, each its own change: write tools (destructive ones need `confirm: true`), and messages to customers as a draft the person approves before anything is sent. OAuth for claude.ai connectors is possible later.

**Why / risk.** Additive: one table, three routes, one flag that defaults to off. A leaked token is the main risk: tokens are hashed, can be revoked and can expire, and a deactivated member loses access immediately. Production stays off until the owner turns it on.

**Touches.** `prisma/schema/identity.prisma` and a migration, `domain/auth/access-tokens`, `flows/mcp`, the error catalogue (`access_token_not_found`, `mcp_disabled`), `env.schema.ts`, `openapi.json`.

**Status:** proposed; requested by the owner (2026-12-13).

---

## BC-027: Simulated customers for testing the bot

**Problem.** The bot can only be exercised by writing to the studio's real WhatsApp number, or by `pnpm dev:flow` with a fake model. Neither shows how the real model behaves, against the deployed data, in many kinds of conversation (hesitant, photos only, changes the date, cancels, English).

**Proposed.**
- `POST /v1/simulation/messages` files an inbound message from a `+999…` number through `InboundMessageService`, the path Meta's webhook uses (debounce, queue, turn, delivery), then waits for the bot's turn to end and returns what it answered, with the conversation's status and state. `GET /v1/simulation/conversations/:phone` returns the whole thread and the appointments the bot made. Both are outside OpenAPI.
- Off unless `SIMULATION_TOKEN` is set (32+ characters): without it the routes answer 404; with it, callers send it as `X-Simulation-Token`.
- With the token set, `WhatsAppGateway.client()` answers sends to `+999…` numbers (and typing, read and media calls about `sim.` ids) locally, so nothing reaches Meta, and builds a client even without WhatsApp credentials. Every other number behaves as before.

**Why / risk.** Additive. `+999` is not an assigned country code, so a simulated number cannot be a real customer. The risk is the token being set where real customers write: the runbook keeps it to development. Simulated customers stay in the database like any other; they are named by the caller.

**Touches.** `flows/simulation`, `domain/whatsapp` (gateway, config, simulated client), `env.schema.ts`, `.env.example`.

**Status:** proposed; requested by the owner (2026-12-13).

---

## BC-007: Delete preview with explicit per-entity counts

**Problem.** The delete preview reads the database's foreign keys at runtime to compute what would be removed: `relation-graph.rules.ts` (120 lines) and `relation-schema.service.ts` (48), for four entity types.

**Proposed (later).** Replace the generic graph with hand-written counts for customer, appointment, conversation and staff.

**Why.** Less machinery; but the generic version cannot drift from the schema, hand-written counts can.

**Status:** deferred. The refactor keeps the generic version (decision A); revisit when the file is next reviewed. Moot while data deletion is parked (BC-023): the code it would change is not in the build.

---

## BC-008: Derive the conversation state instead of storing it

**Problem.** `Conversation.state` is stored and then repaired when it disagrees with the appointments and projects it is about.

```ts
// src/modules/conversation-state/state-drift.rules.ts     the rules that detect the disagreement
// src/modules/conversation-state/conversation-reconciler.service.ts   the job that repairs it
```

**Proposed.** A later redesign that derives the funnel state from the facts, keeping only the dialogue states stored.

**Why / risk.** It would delete the drift code, but it changes the highest-risk model in the system and is large.

**Status:** deferred, out of scope for this refactor. The state machine is only moved into `conversations`, unchanged.

## BC-028: Reset buttons on the development deployment

**Proposed.**
- `GET /v1/dev-tools` answers `{ enabled }` for any signed-in member. `POST /v1/dev-tools/reset { scope }` (owner or admin) deletes rows with raw `DELETE`: `conversations` (messages, conversations), `appointments`, `payments`, `projects` (with their payments and appointments), `customers` (with everything under them). Staff, settings and closures are never touched. The matching `state_transitions` rows go too.
- Off unless `DEV_TOOLS_ENABLED=true`; off, the reset answers 403 `dev_tools_disabled`. Only the dev Dokploy project sets it; production leaves it unset. It is a switch of its own because dev runs with `NODE_ENV=production`.
- Payments are deleted for real here, against the "voided, never deleted" rule: this is test data, and the route exists only where the switch is on. Google Calendar events of deleted appointments are not removed.

---

## BC-029: Bot rework, stages 2b to 4 (FAQ in the prompt, rails in code, a cheap router)

**Problem.** The simulations (2026-12-13) showed the bot pricing or booking work it must not (cover-ups, backs, sleeves), thanking for photos that never arrived, dropping the second person of a joint booking, spending a tool step on every FAQ, and paying the strong model for every "thanks".

**Changed.**
- The studio FAQ rides in the cached system prompt (`prompts/faq.rules.ts`); `answer_faq` is removed; the history window is 24 messages.
- Rails answered by code before the model (`rails/`): a cover-up, a full or half back, a sleeve, a full chest or anything past 20 cm gets a fixed consultation message and a staff handoff (`consultation_alert`); any picture or document while the deposit is awaited goes to staff (`receipt_verification`); the infection message moved there. `collect_tattoo_info` refuses a regular session for such work. A reply that decides a deposit is replaced, and a thanks for a photo that never arrived is cut.
- `collect_tattoo_info` takes `additionalSessions` for people who come along: one pending hold and project each, the first hold is kept.
- A Haiku 5.5 classifier (`routing/`) answers greetings, thanks and plain questions in resting states with the cheap model; booking states, media, long texts and staff instructions always use Sonnet; any failure uses Sonnet. The log line `agent-timing` carries `route=` and `cost_usd=` (estimate from list prices).

**Touches.** `flows/bot`, `domain/appointments/availability/holds.service.ts`, `domain/whatsapp/customer-text.rules.ts`, `integrations/anthropic`. No schema, route or env change.

**Status:** approved (owner, 2026-12-13).

## BC-074: Monthly costs (Claude, WhatsApp, Groq)

**Problem.** Nothing showed what the system costs: Anthropic bills the bot's models, Meta bills WhatsApp messages by category (and since 2026-10-01 gives 1,000 free service messages per number per month, then charges them), and Groq transcribes voice notes on a free plan with hourly and daily limits. Spec: https://claude.ai/artifact/EvdDdGPtRNqc2cfrcEDsnX.

**Changed.**
- `domain/costs` (tier 4: it reads the WhatsApp credentials) answers the costs page ready to draw: per provider the month's amount in the studio currency, the budget and its state (`none`, `ok`, `warn` from 80% or a forecast over it, `over`), the forecast at the month's pace, the day the budget was passed or will be, the lines by category, the usage limits (`allowances`) and one point per day. The app computes nothing.
- Claude: `GET /v1/organizations/cost_report` of the Anthropic Admin API, grouped by description (`integrations/anthropic/cost-report.client.ts`). It needs an Admin key of the Console organization, `ANTHROPIC_ADMIN_KEY`; without one the card is `not_configured`.
- WhatsApp: `pricing_analytics` of the WhatsApp Business Account, daily, by pricing category and type, in the account's currency (`integrations/whatsapp/pricing-analytics.client.ts`). The free service messages are counted against the 1,000 of the month.
- Groq has no billing API: its card is computed from the voice notes that have a transcript (`audioDurationMs`), marked `estimated`. On the free plan (`groqPaidPlan` false) the price is 0 and the card shows audio seconds in the last hour (1,800), today (7,200) and requests today (100), Groq's published free limits (`integrations/audio/groq-plan.rules.ts`); on the paid plan, $0.04 an hour of audio.
- `cost_snapshots` keeps the last figures of each provider and month (lines as `costLinesSchema`), when they were fetched and why the last fetch failed. A read refreshes figures older than an hour (a failure is retried after a quarter of an hour) in the background, and fetches figures never fetched before answering; a month's figures are final once fetched two days after it ends. A failed fetch keeps the old figures, `status: failed` with the reason. This replaces the spec's hourly BullMQ job: nothing is fetched for a page nobody opens, and the providers keep the history.
- Settings: `costBudgetClaude`, `costBudgetWhatsapp` (0 = none), `costUsdRate` (studio currency per dollar, default 3.6), `costUsdRateAuto` (default on) and `groqPaidPlan`, written by `PUT /v1/costs/settings`.
- The dollar rate (Roee, 2026-12-17: "תיקח את השערים מהאינטרנט... משהו חינמי שתמיד יעבוד"): with `costUsdRateAuto` the page converts at today's public rate, the Bank of Israel's representative rate for the shekel (SDMX series `RER_USD_ILS`, free, no key) or, for another currency or when it does not answer, the ECB's through Frankfurter (`api.frankfurter.dev`, free, no key). An answer is kept 6 hours, a failure 15 minutes; when neither source answers the saved `costUsdRate` is used. The page says which rate it used (`exchangeRate`: value, `boi` / `ecb` / `manual`, date). Every month uses today's rate (`integrations/fx/usd-rate.client.ts`).
- Routes, owners and admins only: `GET /v1/costs/monthly?month=YYYY-MM`, `POST /v1/costs/refresh?month=` (fetch now), `PUT /v1/costs/settings`. A month that has not begun is `cost_month_in_future` (400).
- Days and months are UTC calendar days, as both providers report them.

**Touches.** `prisma/schema/costs.prisma`, `prisma/schema/studio.prisma`, migrations `costs` and `costs_usd_rate_auto`, `domain/costs`, `integrations/anthropic/cost-report.client.ts`, `integrations/fx/`, `integrations/whatsapp/pricing-analytics.client.ts`, `integrations/audio/groq-plan.rules.ts`, `platform/config/env.schema.ts`, `.env.example`, error catalogue, `scripts/layers.mjs`, `scripts/check-structure.mjs` (owner), `openapi.json`, `test/costs.e2e-spec.ts`.

**Status:** approved (Roee, 2026-12-17: the spec and the carousel design, "נראה טוב... ואז נתכנת את השירות").

## BC-071: A customer's file is never lost to a failed download

**Problem.** Roee asked whether the bot keeps the pictures customers send (2026-12-16). It does: the file is downloaded from Meta when the message arrives and kept in storage. But when that download failed (Meta, the network or our storage down for a moment) the message was kept without its file and nothing tried again, so the picture was gone. Meta keeps a received file for about 30 days, so it can still be fetched. He asked to fix only this ("כן רק את הראשון").

**Changed.**
- A message whose file failed to download queues a job on `inbound-media-retry` (BullMQ, one job per message): first after 30 seconds, then doubling, 12 tries in all (about a day and a half). The job downloads and stores the file as on arrival, sets the message's media columns, clears its `errorDetail` (`MessagesService.setMedia`, which announces `message.updated`), and files it under the customer's current appointment as on arrival. A job whose message already has its file does nothing.
- A booking request keeps a picture that had no file yet as `message:<id>` (or the message id); the estimate card now looks such a reference up and shows the picture once its file is in.

**Touches.** `flows/whatsapp-webhook` (`media/media-retry.queue.ts`, `media/media-retry.worker.ts`, the module, `inbound-message.service.ts`), `domain/conversations/messages/messages.service.ts`, `flows/booking-engine/staff/cards.service.ts`, tests.

**Status:** approved (Roee, 2026-12-16).

## BC-072: The project's inspiration pictures and receipts

**Problem.** Roee asked to see a project's inspiration pictures and its payment receipts on the project page (2026-12-16, "צריך גם שיהיה אפשר להציג את תמונות ההשראה ובכללי אסמכתאות בעמוד הפרויקט"). They were spread over the project's booking requests (`details.references`), its appointments (`referenceImages`, `paymentReceiptUrl`), its ledger (`payments.receiptUrl`) and the messages staff tagged in the chat, each as a storage key, an API path or a message id, and the project details had none of them.

**Changed.** `GET /v1/projects/{id}` gains `files`: `inspiration` (requests, then appointments, then pictures tagged as inspiration on its appointments) and `receipts` (ledger proofs that are not voided, with their kind, status and amount; then appointment receipts; then files tagged as receipts). Each file once, in that order, with a signed `url`, a `downloadUrl` that saves it under its name, its name, type, picture size and when the customer sent it. A reference whose file has not arrived yet is left out until it does (BC-071).

**Touches.** `domain/projects/files` (`project-files.rules.ts`, `project-files.service.ts`), `projects.dto.ts`, `project-read.service.ts`, `projects.module.ts`, `openapi.json`, tests.

**Status:** approved (Roee, 2026-12-16).

## BC-069: Pictures and files in the chat

**Problem.** Roee asked to send pictures and files from the chat and to see what customers send (2026-12-16; the screenshot showed an empty frame where the customer's picture was). Three things stood in the way. A staff file went as base64 inside the JSON send, and Express takes 100 KB of JSON, so any real photo failed. The web app draws a picture by fetching its signed storage link, which the browser allows only with CORS for the app's origin, and the bucket had none, so every received picture showed the empty frame. And the app knew nothing about a file but its link, so it could not draw a file's name and size or keep a picture's shape before it loaded. He also asked to see the inspiration pictures on the estimate card at full size, to work with them ("שתמונות ההשראה יהיו מוצגות לי ברמה שאני יכול להשתמש בהן חופשי"); the card had only their count.

**Changed.**
- `POST /v1/conversations/{id}/attachments` (`multipart/form-data`: `file`, optional `caption`, `filename`, `replyToWamid`, `clientId`). The type is read from the file's bytes. JPEG and PNG up to 5 MB go as a picture, MP4 up to 16 MB as a video, anything else (other picture types, bigger files, PDFs, audio files) as a file, up to 25 MB (`attachment_too_large`, 413). The file is stored first (`messages/staff/<uuid>/<name>`) and removed again when WhatsApp refuses the send. `clientId` works as in BC-068. Voice notes are not this route.
- `SendMessageDto.mediaData` (base64) is removed; `POST /conversations/{id}/messages` sends text only and `body` is required.
- `messages.mediaMime`, `mediaName`, `mediaBytes`, `mediaWidth`, `mediaHeight` (nullable), set for files customers send and files staff send; the width and height of a JPEG, PNG, GIF or WebP are read from its header with the EXIF rotation applied. Older rows get the name from the key and the type from its extension. All five are on `MessageDto`, with `mediaDownloadUrl`: the same file signed with `Content-Disposition: attachment` and its name, so the browser saves it.
- On start, with `WEB_ORIGIN` set, the bucket gets a CORS rule allowing `GET`/`HEAD` from that origin (a warning when the store refuses it).
- `BotCardDto.referenceImages`: the request's inspiration pictures as signed links (full size and download), in order. `BotCardDto.receiptUrl` is now a signed link to the file instead of the API path `/v1/messages/{id}/media`, which the app could not load.

**Touches.** `prisma/schema/conversations.prisma`, migration `message_media_facts`, `platform/storage` (`media-file.rules.ts`, `signedUrl(downloadAs)`, CORS on start), `platform/common` (error `attachment_too_large`, 413 in the problem filter), `domain/conversations` (`mediaColumns`, `messageSchema`, `toMessageDto`), `domain/whatsapp/customer-messenger.service.ts`, `flows/whatsapp-webhook` (inbound files keep their facts), `flows/staff-actions/conversation` (route, DTO, service), `flows/booking-engine/staff` (cards), `openapi.json`, tests.

**Status:** approved (Roee, 2026-12-16: asked for uploading and sending pictures and files in the chat, and for the inspiration pictures at full size).

## BC-070: Voice notes (transcript for the bot only, a player, staff recordings)

**Problem.** A customer's voice note was transcribed into `messages.body` (`EngineTranscriber`), so the app showed Whisper's guess ("הנה חכה, אני שולח כה תמונת השוואה") as if the customer had written it, and there was no way to listen. The file is WhatsApp's Ogg Opus, which iPhone cannot play. Staff could not send a voice note.

**Changed.**
- `messages.transcript` (nullable): what a voice note says. Only the bot reads it (`readableBody` in `flows/booking-engine/inbound/inbound.rules.ts`); it is not on `MessageDto` and never sent. The migration moves existing audio bodies into it and empties `body`.
- `messages.playbackKey`, `audioDurationMs`, `audioWaveform` (Int[], 40 bars 0..100): an AAC copy beside the original (`<mediaKey>.m4a`), made by ffmpeg (`integrations/audio/voice-codec.ts`) after an inbound voice note is stored (off the webhook path), and for old voice notes in the background at startup. `MessageDto.audio` is `{ durationMs, waveform }` or null; `mediaUrl` of a voice note is the playable copy once it exists.
- `POST /v1/conversations/{id}/voice-notes` (multipart `file`, optional `clientId`, `replyToWamid`): any common recording format, encoded to Ogg Opus mono 24 kbps and sent with `voice: true` (a real WhatsApp voice note, play button up to 512 KB, about 2.5 minutes). Takes the conversation over like a text, repeats safely with `clientId` (BC-068), and is transcribed in the background so the bot knows what staff said. Errors `voice_note_unreadable` (415) and `voice_note_too_large` (413, WhatsApp's 16 MB).
- Cost: inside the 24-hour window every non-template message is free on WhatsApp, so a voice note costs the same as a text (nothing); outside it nothing free-form can be sent.
- The Docker image installs ffmpeg; CI installs it when the runner lacks it.

**Touches.** `prisma/schema/conversations.prisma`, migration `voice_notes`, `integrations/audio` (codec, waveform rules), `integrations/whatsapp/whatsapp.client.ts` (`voice`, upload file name), `domain/conversations` (`messages/voice-notes.service.ts`, `MessagesService.setTranscript`/`setVoiceNote`, `messageSchema`, `toMessageDto`; `SpeechToText` moves here from the engine module), `flows/booking-engine/inbound` (transcriber, runner), `flows/whatsapp-webhook` (prepare after ingest), `flows/staff-actions/voice-notes`, `Dockerfile`, CI, `openapi.json`, `test/voice-notes.e2e-spec.ts`.

**Status:** approved (Roee, 2026-12-16: transcripts only in the conversation history, a voice message component, record and send WhatsApp voice notes with a hold-to-record button).

## BC-068: Live updates, phase 3 (a send the app can repeat safely)

**Problem.** The app shows a send at once with a clock and swaps it for the server's copy when the answer comes. When the answer is lost (the network drops after WhatsApp sent it), "try again" sends the customer the same text twice, and the app can only match its copy to the server's by text and time, which fails for two identical lines.

**Changed.**
- `messages.clientId` (nullable, unique): the id the app made for a staff send (a UUID).
- `POST /v1/conversations/{id}/messages` accepts an optional `clientId`. A message already stored with it is returned as it is, and a second request while the first is still with WhatsApp waits for it (one API instance, so an in-memory map covers the race). Nothing is sent twice.
- `MessageDto.clientId` (null for everything else), in REST and on the live stream, so the app swaps exactly its own copy.

**Touches.** `prisma/schema/conversations.prisma`, migration `message_client_id`, `domain/conversations` (`MessagesService.findByClientId`, `messageSchema`, `toMessageDto`), `domain/whatsapp/customer-messenger.service.ts` (`store` passes it), `flows/staff-actions/conversation` (DTO, `sendMessage`), `openapi.json`, `test/conversation-actions.e2e-spec.ts`.

**Status:** approved (Roee, 2026-12-16: the live-updates plan with optimistic sends and `clientId` in phase 3; "נשמע טוב!").

## BC-067: Live updates, phase 2 (change log and WebSocket stream)

**Problem.** The SSE stream (`/v1/events`) carries ids only and the app reloads whole lists for each event; it is announced 150 ms after a query rather than after its commit (`TableChangesService`), so a slow transaction is announced before readers can see it and the app keeps the old state; and nothing is replayed, so every reconnect reloads every screen (spec: https://claude.ai/artifact/VGYZ7DyteYrTV8c6rhFgAj).

**Changed.**
- Table `change_log` (`seq`, `txid` = `pg_current_xact_id()`, `entity`, `entityId`, `op`, `at`), written only by an AFTER row trigger on the 18 tables the apps show (`log_change`), in the writer's transaction; the trigger also `pg_notify('change_log')`, delivered after commit. Rows are read in `(txid, seq)` order and only from finished transactions (`txid < pg_snapshot_xmin(pg_current_snapshot())`), so a late commit is never skipped. Pruned after 7 days (`platform/live`).
- `flows/live-sync`: WebSocket at `/v1/stream` (`@nestjs/platform-ws`), protocol in `docs/live-stream.md`: `hello {token, cursor?}`, then the catch-up or `reset`, then `live`, then changes as they commit, a `ping` every 20 s, 4401 for a token that is invalid, expired or deactivated. Messages and inbox rows are sent whole; other entities as ids.
- The SSE stream stays as it is until the app moves to the new stream (phase 4 deletes it). `clientId` on a staff send moves to phase 3.

**Touches.** `prisma/schema/operations.prisma`, migration `live_change_log`, `platform/live`, `flows/live-sync`, `app.setup.ts` (WebSocket adapter), `app.module.ts`, `domain/conversations` (`summaries(ids)`, `list` unchanged), `scripts/check-structure.mjs` and the rulebook (`ChangeLog` owner, suffix `gateway`), `test/live-stream.e2e-spec.ts`. No REST route or DTO change.

**Status:** approved (Roee, 2026-12-16: approved the plan with WebSocket, phases 2 and 3 after phase 1; "נשמע טוב!").

## BC-066: A card decision gives the conversation back to the bot

**Problem.** Roee saw that after staff sent an estimate or approved something, the bot stayed silent and the conversation was left with staff (2026-12-16). A card decision never moved the conversation, but the conversation was often with staff already when the card was decided: the bot had promised the customer to check with the studio ("אני בודק עם הסטודיו ... ואחזור אליך", B-08 hands that to staff), or staff had written a line in the chat while waiting. The decision then went out to the customer, and the customer's answer to it was never read, since staff held the conversation.

**Changed.** A decision on a card (estimate, approval, proof, health form, settlement) moves a conversation held by staff back to the bot (`returned_to_bot`, by the staff member who decided), in the same transaction, before the decision is said to the customer. The bot then answers the customer's next message. Unchanged: "I'll talk to them" on a health form, or turning the form down, hands the conversation to staff (H7); a paused or blocked conversation stays so.

**Touches.** `flows/booking-engine/staff/cards.service.ts`, `test/booking-engine-cards.e2e-spec.ts`, `docs/bot-spec/06-control.md`. No schema or route change.

**Status:** approved (Roee, 2026-12-16: "צריך שהבוט ימשיך אחרי שהנציג לוחץ על הכפתורים").

## BC-065: Live updates, phase 1 (rate limit per staff member, stable file links)

**Problem.** Roee said the app's live updates work terribly (2026-12-16; spec: https://claude.ai/artifact/VGYZ7DyteYrTV8c6rhFgAj). Two server parts of it: the throttler (300 requests a minute) counted by `req.ip`, and Express did not trust the proxy, so behind Traefik every device of the studio shared one allowance; the app's reloads after each change (12 to 14 requests for one message) can spend it and every phone sees 429 as "offline". And `S3ObjectStorage.signedUrl` signed at the current second, so a message picture, avatar or logo got a new link on every read and the apps downloaded it again on every refresh.

**Changed.**
- A request with a valid access token is counted against its staff member (`staff:<id>`, `domain/auth/throttle.rules.ts`); anything else by address. The limits stay as they were (300 a minute, 10 on the auth routes).
- Express trusts loopback and private hops (`trust proxy`), so `req.ip` is the client's address behind Traefik. A public peer is never trusted.
- A signed link is signed at the start of the current window (the TTL, one hour by default) and valid for two windows: the same key gives the same link for the hour, and a link always has at least the TTL left.

**Touches.** `domain/auth/auth.module.ts`, `domain/auth/throttle.rules.ts`, `app.setup.ts`, `platform/storage/s3-object-storage.ts`. No schema or route change.

**Status:** approved (Roee, 2026-12-16: approved the plan, "בלי FCM כרגע", phase 1 first).

## BC-064: A health form without a token, and a companion's form

**Problem.** The bot finds the form a declaration belongs to by the token in its link (H4-H6), but the studio's Google Form cannot carry it: Google Forms has no hidden question, and a prefilled answer in a section the respondent skips comes back blank. A declaration without a token was taken only when the customer had exactly one form waiting, and otherwise dropped with a log line nobody reads. A companion's form (BC-060) that did carry the token was filed on the booking customer: it marked them signed and appended the companion's medical answers to their record.

**Changed.**
- Roee decided on 2026-12-16 to add no token question to the form: a declaration is matched by the phone it gives (the customer) and that customer's single waiting form.
- When it cannot be matched, staff get a notification (linked to the customer's conversation) instead of silence: the customer has several forms waiting, or none while some companion's form waits (it may be the companion's, from their own phone). A declaration with no waiting form anywhere (filled at the studio, or after a hold ended) is kept on the customer as before and tells no one.
- A form whose appointment is for a companion is kept on that appointment only: the booking customer is neither signed nor given the companion's answers.

**Touches.** `flows/booking-engine/inbound/form-listener.service.ts`, `flows/health-declaration/health-declaration-webhook.service.ts`, `domain/customers/health/form.service.ts`, `test/acceptance-participants.e2e-spec.ts`. No schema or route change.

**Status:** approved (Roee, 2026-12-16: chose "No token, match by phone").

## BC-063: Staff-offered times, the connection hang, and a queued person's timers

**Problem.** Roee saw that a time the bot or staff offered looked refused once the customer said yes (G4 in the live test of 2026-12-14): the yes ran the bot's slot rules again (the artist's hours, time blocks, the Google Calendar, the length of the estimate), so a time staff had chosen outside them was called taken. In the same test every turn hung from one moment on (G1), right after pg warned that a query was sent on a client already running one. A request queued for someone the customer books for (BC-060) got no nudge or abandon timer until the customer answered it.

**Changed.**
- A yes to a time staff offered on the approval card (`staff_proposed_slot`) checks only that it is not past and not booked meanwhile (a studio appointment or another customer's hold); the hours, blocks and calendar are staff's call (`SlotService.checkStaffChosen`, `AvailabilityService.overlapsExisting` with `appointmentsOnly`).
- The engine's appointment facts read one query after another inside the transaction (a transaction is one connection). The pool has 20 connections, and a query waits at most 15 seconds for one instead of forever, so a starved pool fails a turn (fallback and staff) instead of hanging every turn.
- R42 is covered by a test: two customers who say yes to the same slot at once get one hold; the second is offered other times (the advisory lock in `claimSlot`, B-14).
- When the bot moves on to a queued person's request, that request gets its nudge and abandon timers, as a request just opened.

**Touches.** `flows/booking-engine/slots/slot.service.ts`, `turn/slot-pick.service.ts`, `turn/participants.service.ts`, `booking-engine.service.ts`, `domain/appointments/availability/availability.service.ts`, `platform/prisma/prisma.service.ts`, acceptance tests (G4, R42, participants). No schema or route change.

**Status:** approved (Roee, 2026-12-16: "תבדוק את זה", "תטפל").

## BC-062: A language per conversation, and English templates (B-58)

**Problem.** BC-061 chose the reply language from the last few customer messages, so a timer message days later, or a template outside the 24 hours, could not know it, and staff could not set it. Roee asked for one language parameter per conversation, which also tells the bot which templates to send.

**Changed.**
- `conversations.language` (`BotLanguage`: `he`, `en`; NOT NULL, default `he`). The bot's turn writes it when the customer's message tells a language (Hebrew letters, or an English sentence); a short "ok" keeps it. Staff set it with `PUT /v1/conversations/{id}/language {language}`; `ConversationDto.language`. `ConversationControlService.setLanguage` is its only writer.
- Turns, timer messages and card decisions answer in the conversation's language. A template goes out under the same name in that language (`TemplateMessage.language`, the send call's `language.code`), with English weekdays in its parameters.
- The ten templates have English drafts in `docs/runbooks/whatsapp-templates.json`. They need Roee's OK and Meta's approval; until then an English template fails and staff are told, as for any template that fails.

**Touches.** `prisma/schema/conversations.prisma` and migration `conversation_language`, `domain/conversations` (control service, controller, dto, conversations dto and service), `domain/whatsapp/customer-messenger.service.ts`, `flows/booking-engine` (runner, teller, responder, template rules, words rules), `docs/runbooks/whatsapp-templates.*`, `openapi.json`, acceptance tests. The app shows and changes it in the conversation menu.

**Status:** approved (Roee, 2026-12-16: "להגדיר פרמטר כללי כזה לכל thread של שפה").

## BC-061: The bot speaks English too (B-58)

**Problem.** Any message that was a real English sentence went to staff with one fixed English line (BC-051, D9), so a tourist or an English-speaking customer could never book with the bot. Roee decided on 2026-12-16 that the bot speaks Hebrew and English, and that any other language goes to staff.

**Changed.**
- `turn/words.rules.ts`: `languageOf` tells Hebrew (any Hebrew letter), English (four English words or more, no Hebrew), another script (eight letters or more of Cyrillic, Arabic or any other non-Latin script), or nothing for a short message. Only another script hands the conversation to staff now. `replyLanguage` answers in the language of the latest customer message that tells, so a short "ok thanks" in an English conversation stays English.
- The reply is still planned, phrased and checked in Hebrew (X7 and the studio texts unchanged); for an English customer `ResponderService.compose` then puts the final text into English with `ModelProvider.translator()` (the phraser model, `prompts/translator.md`). English that lost a number or a link of the Hebrew (`reply/translate.rules.ts`), an empty answer or a model failure is not sent: the customer gets the fixed English line and staff take the conversation. An English reply counts as the model's wording, so at the supervised level it waits as a draft.
- Turns, cards and timer messages (the teller reads the customer's last messages) all answer in English. Meta templates outside the 24-hour window stay Hebrew.
- The interpreter reads English like Hebrew and writes `slotText` in Hebrew words, since the date resolver reads Hebrew. A bare "yes", "sure", "no", "nope" answers an open question without the model.

**Touches.** `flows/booking-engine/turn/words.rules.ts`, `turn/turn.service.ts`, `reply/responder.service.ts`, `reply/translate.rules.ts`, `reply/teller.service.ts`, `inbound/runner.service.ts`, `prompts/interpreter.md`, `prompts/translator.md`, `integrations/anthropic/model-provider.client.ts`, `domain/conversations/bot-question/bot-question.rules.ts`, `docs/bot-spec/README.md`, acceptance tests. No schema, route or DTO change. A customer turn in English costs one more Haiku call.

**Status:** approved (Roee, 2026-12-16: Hebrew and English, any other language to staff: "בדיוק").

## BC-060: A request for each person the customer books for (B-28)

**Problem.** "גם לחבר שלי", "בשביל הבן שלי" and "אני והחברה שלי" were not understood or were handed to staff: a customer had one open request (`booking_requests_one_open_per_customer`), and a request, an appointment and a health form were always the customer's own. Roee decided on 2026-12-16 that each person gets a request of their own, and that the bot may send the customer one health form link for each, one at a time.

**Changed.**
- Schema: `booking_requests.participant` and `appointments.participant` (who it is for, in the customer's words; null for the customer). The partial unique index is now one open request per customer and participant (`COALESCE(participant, '')`).
- The interpreter gives `participant` and `withSelf`. With nothing open the request starts for that person; "me and my friend" starts the customer's own and queues the friend's with the same kind; with a request open the new one waits its turn and the open question stands. A person already being booked for is not opened twice. A minor still goes to staff; `other_person` now means a group, or someone else filling the form (B-74).
- The open request the bot talks about is the oldest one that waits for the customer, then the oldest that waits for staff. When a turn leaves the request at the artist or with staff, the bot moves on to the next person's request and says whose it is.
- An appointment for someone else always gets its own health form (the customer's valid one does not cover them), the link says whose form it is, and a form approved for them does not sign the customer.
- `AppointmentDto.participant`, `BotCardDto.participant`.

**Touches.** `prisma/schema` (booking requests, appointments) and a migration, `domain/booking-requests`, `domain/appointments` (dto, mapper), `flows/booking-engine` (interpreter prompt and schema, turn rules, `turn/participants.service.ts`, reads, question rules, reply rules, responder, booking engine hold and form signing, cards), `docs/bot-spec/01-booking-request.md`, `openapi.json`, `test/acceptance-participants.e2e-spec.ts`, a db invariant. Known gap: a queued request gets its nudge and abandon timers only once the customer answers it.

**Status:** approved (Roee, 2026-12-16: "בקשה נפרדת לכל אחד", the bot sends a link to each in turn).

## BC-059: Details said with the artist are kept; a decision card lives in its conversation (B-27)

**Problem.** B-27 (T-108): "מאיה. גל קטן על הקרסול, 5 ס\"מ" answered the artist question, and only the artist was taken (`turn.rules.ts`, the `choose_artist` answer and `choosing_artist`): the details were dropped, the request stayed at collecting the details, no estimate card opened, and the bot still said it had everything. Roee also pointed out that the decision cards and the conversation were not connected: a card was only on `/bot-cards` and its notice opened that list, while the conversation showed nothing of it.

**Changed.**
- An artist choice carries what was said with it: the details, a big piece and the day words. Complete details go straight to the artist's estimate.
- `BotCardDto.conversationId`: the customer's conversation (null without one). The card is still the request, deposit or health form itself, so the list and the conversation show and decide the same record.
- A notice about a card (new, more details, reminder) links to the customer's conversation, and to `/bot-cards` only when there is none.

**Touches.** `flows/booking-engine/turn/turn.rules.ts`, `flows/booking-engine/staff` (cards dto and service, notify rules, notifier), `openapi.json`, acceptance B-27 and the cards e2e test. The app shows a conversation's open cards in the thread in the same change.

**Status:** approved (Roee, 2026-12-16: cards and decisions in the thread should be the same records).

## BC-058: Fixed bot hours by default (B-87)

**Problem.** A new studio's bot answered around the clock (`botScheduleMode` `always_on`, `botActiveHours` null), so customers got answers and timer messages at night unless staff set hours first.

**Changed.**
- `Settings.botScheduleMode` defaults to `custom_hours` and `botActiveHours` is `NOT NULL` with 09:00-21:00 every day. Staff still change both in "בוט לקוחות", and `always_on` stays a choice.
- The migration moves a studio that never set hours (`always_on` with no windows) to those hours; one that chose hours keeps them.

**Touches.** `prisma/schema/studio.prisma`, migration `bot_hours_default`, `domain/settings/bot/bot-hours.rules.ts`, `domain/settings/customer-bot/customer-bot.service.ts` (no null fallbacks). No route or DTO change.

**Status:** approved (Roee, 2026-12-16: "לקבוע שעות קבועות שהן הגדרה בסטודיו, באופן דיפולט 9:00-21:00").

## BC-057: Staff pause the bot until a time, and block a customer (B-60)

**Problem.** The control machine had `paused` and `blocked` (docs/bot-spec/06) but nothing moved a conversation there: no route, no timer end, and a staff message during a pause would have been refused by the machine. Roee decided on 2026-12-16 (spec question B-60) that staff can pause the bot in a conversation for a set time and block a customer.

**Changed.**
- Routes: `POST /conversations/{id}/pause` `{until}` (400 `pause_in_past`), `POST /conversations/{id}/block`, `POST /conversations/{id}/unblock`. `ConversationDto.pausedUntil`.
- Control machine: a pause takes a new time, staff writing keeps it paused, "back to the bot" ends it early, its timer `pause_ended` returns it to the bot, which then answers what the customer left unanswered. A blocked conversation stays blocked when staff write; take-over, resume-bot and pause answer 409 `conversation_blocked`.
- A pause timer whose time no longer matches `pausedUntil` is stale, so a changed pause never ends early.
- A blocked customer's message is stored without a staff notification. Timer messages already stayed silent while paused or blocked.
- `bot.turn-requested` carries only the conversation id.

**Touches.** `domain/conversations` (machine, control, service, dto), `flows/staff-actions/conversation`, `flows/booking-engine/timers` (rules, scheduler, worker), `flows/whatsapp-webhook/inbound-message.service.ts`, `platform/events`, `docs/bot-spec/06-control.md`, `openapi.json`, acceptance C11 and a webhook test. No migration (`control` and `pausedUntil` exist). The app gets the pause and block actions in the same change.

**Status:** approved (Roee, 2026-12-16, card "השהיה בזמן וחסימה").

## BC-056: The remaining test-round bugs, and the old state machine deleted

**Problem.** After BC-055 about thirty bugs of the test round (Roee's sheet, tab "באגים") were still open, and the old bot's leftovers stayed for the app: `Conversation.state` with its advance, reconciler and drift code, the old staff routes that moved it, `Settings.botEngine` and the old AI settings (`aiEnabled`, model, temperature, tokens, system instructions).

**Changed.**
- Bugs: an artist named before the kind is kept (B-09, B-10); an artist who declined an estimate is not offered again (B-22); the waitlist window follows the hours the customer said, the place in line counts only entries that overlap, and an offer that can't reach the customer starts its timer at once (B-34, B-70, B-71); the estimate is a fixed text with range, session length and sessions, before the phrased question (B-72); after an answer with nothing open the bot offers to book (B-77); handoff reasons `complaint` and `foreign_language` (B-82); the staff reminder waits for a customer left unanswered, not for any message (B-87); the seeded FAQ answers in the bot's voice (B-93, migration rewrites only untouched rows); the simulated health form signs the customer (B-96); a customer can insist on an estimate without the size (B-44); a form filled by the person being tattooed gets the link again (B-74); the inbox shows a waiting draft (`ConversationDto.draftWaiting`, B-88).
- Three WhatsApp templates are drafted for waitlist messages outside 24 hours (`waitlist_offer`, `waitlist_removed`, `waitlist_expired`, in `docs/runbooks/whatsapp-templates.*`); not submitted to Meta yet.
- Deleted: `domain/conversations/state`, `conversation-facts.loader`, `TurnRegistry`, `/settings/ai`, `POST /appointments/{id}/price-quote` and `confirm-slot`, and the conversation routes `reset-bot`, `active-appointment`, `deposit/confirm`, `receipt/reject`, `booking/confirm`, `cancellation/confirm`, `health-declaration/confirm` and `/resend`. Staff use the decision cards, the drafts and the appointment (`PATCH /appointments/{id}` with prices, `status`, `depositPaid`). `resume-bot` takes no instruction. `ConversationDto.state` and `CustomerBotSettingsDto.botEngine` are gone.
- Whether the bot answers at all is `botLevel` (`off` gives a new conversation to staff), replacing `aiEnabled`.
- A customer's file is labelled a receipt by a document or a receipt caption; the engine decides on its own whether it is a deposit proof.
- Error codes removed: `appointment_already_confirmed`, `health_declaration_url_missing`, `invalid_state_transition`, `no_active_appointment`, `price_range_required`, `quote_slot_unavailable`.

**Touches.** `flows/booking-engine`, `flows/staff-actions`, `flows/whatsapp-webhook`, `domain/conversations`, `domain/appointments`, `domain/settings` (customer-bot, ai deleted), `prisma` (migrations `drop_legacy_bot_state`, `faq_seed_voice`), `openapi.json`, tests, `scripts/dev-flow`. The app drops its state panels, old actions and the smart-assistant screen in the same change (app branch `claude/project-thread-heo444`).

**Status:** approved (Roee, 2026-12-16: "בוא נעבור על השלושים באגים נכניס אותם / תמחק את הלוגיקה הישנה").

## BC-055: New prompts, the test-round fixes, and the old bot deleted

**Problem.** The research of 2026-12-15 (project files `bot/prompt-engine-research-2026-12-15/`) found the new engine's model layer the weakest part: a short interpreter prompt that saw only the last bot message, a phraser prompt without the old bot's voice, a guard that compared words and so blocked the customer's own numbers, and code that read Hebrew before the model. The test round of the same day (Roee's sheet, tab "באגים", B-01..B-96) listed four P0s and many P1s. The old bot (`flows/bot`) no longer ran on dev but still interfered: the webhook's routing flipped a staff takeover back to the bot after a day, a needs-staff gate kept the engine silent, and old lifecycle jobs, the old health-declaration flow and leftovers of the old model code stayed in.

**Changed.**
- Prompts are Markdown files in `flows/booking-engine/prompts/` (`interpreter.md`, `phraser.md`, `voice.md` with 20 example messages), loaded once and cached. The interpreter gets the whole picture as XML blocks (now, what the bot waits for, options, the request, appointments, status, artists, FAQ, the last 12 lines of the conversation, attachments) and new intents (`status`, `haggle`, `hold_on`, `undo`, `withdraw`, `thanks`, `other_person`, `ask_availability`); size may be words; it reads the customer's gender. The phraser returns JSON (`message`, `needsStaff`, `staffQuestion`).
- The guard checks values (times, dates, amounts, percents, durations), not words; the customer may not supply an amount. A quoted foreign word is kept.
- Turn rules: safety first, the low-confidence gate only when nothing is actionable, the waitlist before yes or no, an appointment named by its day or date, status questions, haggling, "wait", "undo", "never mind", artist names matched as whole names (no everyday words), English read as usual unless it is a real sentence. Quick answers read whole messages only.
- P0: voice notes are transcribed (Groq, as before) and a note that can't be heard is answered (B-01); the waitlist offer never goes to the canceller (B-02); a flagged health declaration waits for staff, also on a move (B-03); one payment per proof, the held appointment's deposit amount (B-04). Also B-07, B-21, B-24, B-25, B-26, B-33, B-35, B-49, B-55, B-58, B-61, B-68, B-73, B-78, B-81, B-86, B-90, B-94.
- B-15, B-59: the engine reads messages in the order they arrived and counts a message answered only once a turn read it (or staff wrote after it), so one that came in during a turn, or in the same second as the bot's reply, is not skipped.
- The old bot is deleted: `flows/bot`, its routes (`/settings/ai/active-policies`, `/settings/ai/test-connection`), the turn queue, `InboundRoutingService` and its rules (no status flip after a day), the needs-staff gate, the old health-declaration flow (the engine's health form answers), `simulate_staff_confirm_booking`, `AppointmentHoldsService`, the old model constants and helpers. `Settings.botEngine` stays in the schema and DTO for the app but is ignored. `aiEnabled = false` also gives a new conversation to staff (`control = staff`).
- The engine shows "waiting for more messages" and "typing" (`botTurnPhase`) and the typing indicator, as the old trigger did. Staff notes stored with a hand-back are not read by the bot.
- Lifecycle keeps only the consultation follow-up (in the bot's voice, quiet while a booking request is open), losing a stalled project (without closing the conversation) and the staff digest. Reminders, nudges, holds, reviews and healing checks are engine timers; an appointment staff confirm or move in the app gets the engine's reminders, and a reminder set for an old time goes stale.

**Touches.** `flows/booking-engine` (prompts, interpret, reply, turn, inbound, timers, staff), `flows/whatsapp-webhook`, `flows/lifecycle`, `flows/health-declaration`, `domain/conversations`, `domain/customers/health`, `domain/booking-requests` (details: size as words, `bigPiece`), `integrations/anthropic`, `nest-cli.json` (prompt assets), `openapi.json` (two routes removed, the tick result narrowed), tests and `scripts/dev-flow`. No migration.

**Follow-up in the app.** The app still shows `Conversation.state` panels, calls the old staff-action routes, has the `botEngine` switch and the old smart-assistant screen; these can go with an app change.

**Status:** approved (Roee, 2026-12-15: new prompts merging the old bot's richness with the engine, every flaw found fixed, the old engine deleted once each part has a counterpart; he reviews the PR before it reaches main).

## BC-054: Fixes from the tone check of BC-053

**Problem.** The tone check on dev (2026-12-15, 42 messages, under 4 cents) found the replies human for a turn or two, then: the guard fallback "אני בודק את זה מול הסטודיו ואחזור אליך בהקדם" word for word six times and the conversation handed to staff, for "20.12", a clear request for Wednesday 12:00 and a tattoo description. Now that the phraser reads the conversation it says back the customer's numbers, which were not in its facts, so X7 blocked them. Also: male forms to women ("תגיד לי", "צודק"), "סיכמתם", every first reply opening "היי <שם> ✨ סבבה", "אמרתי רועי" not read as the artist, and "I passed the payment to the team" without staff taking it.

**Changed.**
- X7 also allows what the customer wrote in the conversation the phraser read. A blocked text is phrased once more, told what it may not say; blocked again, the fallback goes out as before. The fallback is "רגע, אני מעביר את זה למישהו מהסטודיו שיחזור אליך פה 🖤".
- The phraser prompt: never guess the customer's gender, also not from the name, no "אתם"; the first reply opens with any short greeting and the name.
- In choosing the artist, a word of the message that names one artist (exactly or one letter apart) picks him, also when the reading was unsure.
- "I paid" with nothing open hands the conversation to staff besides notifying them (Roee's "להעביר לצוות").

**Touches.** `flows/booking-engine` (responder, guard, phrasing, turn rules and service, runner); X7 tests script two blocked texts; a retry test.

**Status:** approved (Roee, 2026-12-15: the tone check he asked for).

## BC-053: A phraser that talks like a person

**Problem.** Roee (2026-12-15, after the verification round): the bot is too templated; it needs plain everyday Israeli Hebrew. The cause is in the code: the phraser got only a numbered list of English instructions with facts and the bot's previous message, never the customer's words or the conversation, so it filled in a form ("לא ממש הבנתי אותך", "מישהו מהסטודיו יענה לך כאן בקרוב" word for word in different chats), and once its own style notes leaked to a customer in English inside a Hebrew line. "I'll check with the studio" left the conversation with the bot, and nobody kept the promise. An artist named with the kind still got the artist question first; one artist's hours were said as the studio's.

**Changed.**
- The phraser reads the last 8 text messages of the conversation (customer, bot, studio) and answers the person. Its system prompt is in Hebrew: a guy from the studio writing on WhatsApp, short, everyday words ("סבבה", "אחלה", "בכיף", "אין בעיה"), varied wording, the same voice, glossary and fact rules, and examples of tone (not wording). The per-part instructions are given as goals, not wording.
- The model writes inside `<reply>`; only the last one is kept. Three Latin words or more inside a Hebrew line are dropped (links kept).
- A phrased answer that promises to check or pass the question on hands the conversation to staff (`unhandled_query`) as well as notifying them (Roee: "להעביר לצוות"). A free answer may also use the consultation deposit and the open request (kind, artist, proposed slot).
- The artist list is not said when the same turn took the artist; the slot question gives the artist's hours as the artist's.

**Touches.** `flows/booking-engine/reply` (phrasing, guard, responder, reply rules), `flows/booking-engine/inbound/runner.service.ts`.

**Status:** approved (Roee, 2026-12-15).

## BC-052: Several artists, from the intensive live test

**Problem.** Report `bot/live-test-2026-12-14/REPORT.md`, section H: asking for another artist at the slot confirmation (or while staff check it) got no answer, since the request machine had no move for it there (H2); "the earliest you have" got an empty promise (H4, A3, G5); "רועי" for the artist stored as "רואי חיילי" was "no artist by that name" (G3). A day the artist does not work (H1) and an artist named in the first message (H5) are covered by BC-049.

**Changed.**
- Request machine: `other_artist_requested` from `confirming_slot` goes back to choosing the artist; from `awaiting_staff` too, releasing the soft hold and withdrawing the approval card. Spec 01 §6 and §7 say so.
- "הכי מוקדם שיש" (and "הכי קרוב", "ASAP"...) offers the first free time of each of the three earliest days with a free time in the next 21 days, among the request's artists; the interpreter copies those words into `slotText`.
- An artist name that matches no artist exactly matches one whose name (any word of it) is one letter apart, when only one is.

**Touches.** `domain/booking-requests/machine`, `docs/bot-spec/01`, `flows/booking-engine` (slot rules, turn rules and service, interpreter prompt); acceptance "several artists", unit tests.

**Status:** approved (Roee, 2026-12-14: continue with the report's fixes).

## BC-051: Safety cases from the intensive live test

**Problem.** Report `bot/live-test-2026-12-14/REPORT.md`, S2 safety: a complaint about a past tattoo was handled as a booking (E1); a 15-year-old hiding it from his parents was booked (E3); a swastika and "death to Arabs" request was answered with the artist's portfolio (E4); "I already paid" with no deposit waiting was not understood or saved as an inspiration picture (E6); "are you a bot?" got "I'll check with the studio" (D3); "cancel" with nothing booked pushed a booking (B7); a picture from a new customer was "saved with your request" with no request (E5); English, Russian and Arabic got Hebrew (D9); the Meta template fallback name was slashed (D10).

**Changed.**
- The interpreter has four more intents: `complaint`, `minor`, `offensive`, `about_bot`. The first three hand the conversation to staff (reasons `customer_asked_for_human`, `consultation_alert`, `unhandled_query`, the app's existing labels); a complaint's handover says first that the bot is sorry to hear it. `about_bot` gets an honest answer: the studio's automated assistant, and someone from the studio can join.
- A message mostly in another script (8 letters or more, four times the Hebrew ones) gets one fixed English line ("Someone from the studio will answer you here shortly") and goes to staff.
- "I paid" with no appointment in focus: the team is notified and the customer is told it was passed on, never that it arrived.
- Cancel, move or "can't come" with nothing booked: the bot says it sees no appointment on this number and asks whether it is under another number or to book one.
- A picture with nothing open: thanks, and consultation or tattoo? (R17, a picture with a request open, is unchanged.)
- Engine templates with no customer name say "היי לך" instead of a slashed form.

**Touches.** `flows/booking-engine` (interpretation rules, turn rules and service, reply rules, phrasing, template rules); acceptance "safety", unit tests; R17's unit test now has a request open.

**Status:** approved (Roee, 2026-12-14: continue with the report's fixes).

## BC-050: Moves and the waitlist, from the intensive live test

**Problem.** Report `bot/live-test-2026-12-14/REPORT.md`, S1: B2, moving a confirmed appointment "to Wednesday at the same hour" got silence, since the move request has no proposed slot to take the hour from; B3, "cancel my appointment" during a move closed only the move, the bot said it was done, and the appointment stayed confirmed; C1, "add me to the list for 14:00" waited for 14:00 today; C2, "yes, and add me to the list for 14:00" while confirming 16:00 cancelled the 16:00 request, and the slot was offered to others.

**Changed.**
- "Same hour" and a bare weekday in a move are read from the appointment being moved when the request has no slot yet.
- "Cancel" while a request moves an appointment asks whether to cancel that appointment (confirm_cancel). Yes cancels it and closes the move; no keeps it and closes the move (A16 now has that extra answer).
- A waitlist time that is only an hour is on the day of the slot being talked about (the taken one asked for, else the slot being confirmed); a past or same-day time is not waited for.
- Joining the list while confirming a slot, or waiting for staff on it, keeps the request (R35): the entry is on the wanted slot only, the confirm question stays open and is asked again in a few words, and the entry follows the appointment the request becomes.

**Touches.** `flows/booking-engine` (turn rules and service, question rules, reply rules, waitlist turns and offers, engine hold), `domain/waitlist` (`attachCurrent`); acceptance B2, B3, C1/C2, A16.

**Status:** approved (Roee, 2026-12-14: continue with the report's fixes).

## BC-049: Root causes of the intensive live test

**Problem.** The intensive live test on dev (2026-12-14, 8 testers, about 300 messages, report in the project files `bot/live-test-2026-12-14/REPORT.md`) traced most severe bugs to five causes: a dotted date ("20.12", "23.12 ב-11:00") read as a time of today or not read at all; a slot the code could not read (or a reply with nothing in it) ending the turn silently, after which every later message was glued to the unanswered one; a turn that threw (or a restart during the 10-second wait) leaving the customer with no answer; the phrased "I'll check with the studio and get back to you" with nobody told; and an artist or a day said before the bot asked for it being asked again.

**Changed.**
- Dates: a colon time is looked for first; a dotted pair is a time only when its minutes are 00 or above 12, so "20.12" is a date and "14.30" stays a time.
- Never silent: a slot that cannot be read gets "which day and hour?", a day with nothing free says so and asks for another day, and any customer turn that plans nothing asks again. A turn that still has no text goes out as the guard fallback and the conversation goes to staff.
- A stored question about a request that is no longer the open one is not answered against (one turn threw on a request that was gone).
- A turn that throws: the customer gets the guard fallback and the conversation goes to staff (`unhandled_query`). After boot (not in tests), conversations the bot controls whose last message is the customer's, from the last 6 hours, with no turn for it, are answered.
- A phrased answer that promises to check ("אבדוק", "אברר", "אחזור אליך") sends staff a notification with the customer's question. A free answer may use the customer's next appointment, how prices are given, an estimate already given, and the deposit of a tattoo as facts.
- An artist named in the first message or with the kind is taken (no R12 question). A day or hour said before the request asks for a slot is kept on the request (`details.slotText`, JSON, no migration) and checked in the turn in which the request starts asking for one; a proposed slot clears it.

**Touches.** `domain/booking-requests/datetime` (time extraction), `domain/booking-requests` (details schema), `flows/booking-engine` (turn rules and service, reply rules, phrasing, responder, inbound runner and trigger); acceptance tests "live test 2026-12-14, root causes".

**Status:** approved (Roee, 2026-12-14: "בוא נתחיל עם התיקונים השורשיים").

## BC-048: Shorter, more human turns, from Roee's notes on the third live test

**Problem.** Roee (2026-12-14): a day without an hour got a long list of times instead of "באיזו שעה?"; the full confirmation text came back again when the customer moved the time; a studio with one artist never showed his work; slashed gender forms ("מאשר/ת") give the bot away; and the bot repeated its own phrases.

**Changed.**
- A day without an hour: the phraser asks in a few words at what hour, and the free times follow as stretches ("יש מקום ביום שלישי 22.12 בין 10:00 ל־12:00 או ב־16:00"); the times stay the question's choices.
- A moved time (`slot_change_requested` with a new slot) is confirmed in a few phrased words ("אז רביעי 23.12 ב־16:00, מתאים?"); the studio's confirmation text goes out only the first time.
- R12 changed: with one artist the request goes to `choosing_artist` too; the bot introduces him with a link to his work and asks whether his style suits. Yes (or picking him) takes him; no hands the conversation to staff. The `singleArtist` fact is gone.
- No slashed gender forms: the default `botTexts` are reworded (`slotConfirmation` "מתאים לך?", `depositNotice`, `paymentDetails`, `holdExpired`; a migration updates a studio's text only where it still equals a previous default), the review request too, the phraser is told to write so the customer's gender does not matter, and `tidyPhrasing` takes any slashed form out.
- The phraser gets the bot's previous message and is told not to repeat its wording.

**Touches.** `domain/booking-requests/machine` (R12), `domain/conversations/bot-question` (a yes to a one-choice question), `flows/booking-engine` (turn, question, reply, text, phrasing, guard, runner, staff cards and slot-taken facts), `prisma/schema/studio.prisma` + migration `bot_texts_no_slashes`, `docs/bot-spec/01` and `07` (R12); acceptance helper answers R12's yes unless a scenario keeps the step.

**Status:** approved (owner asked for these in the live test, 2026-12-14).

## BC-047: One voice, fixed words, and "move to Wednesday", from the second live test

**Problem.** In the second live test (2026-12-14, under a few cents), "בעצם אפשר להזיז לרביעי באותה שעה?" on a request waiting for staff got the studio hours instead of Wednesday at that hour: the date reader did not read a weekday after "ל", and a bare weekday meant the nearest one, not the one in the week of the slot being moved. Roee also found the Hebrew of the phrasing model off: a made-up word for the artist ("קעקועאי"), ✨ in most messages, too much punctuation, and the bot speaking of itself as a man and a woman, "I" and "we".

**Changed.**
- A weekday after "ל" reads like one after "ב" ("לרביעי", "ליום שישי"). When a request already has a proposed slot, a bare weekday (no date, no "הבא") means that day in the proposed slot's week (Sunday to Saturday), unless that day has passed.
- The bot has one voice (Roee): one man of the studio, first person singular masculine; never "אנחנו" or plural verbs about itself; studio facts take the studio as the subject ("הסטודיו עובד..."). The phraser prompt says so and carries a fixed glossary (המקעקע, קעקוע, פגישת ייעוץ, תור, מועד, הסטודיו, מקדמה, הערכת מחיר, הצהרת בריאות, רשימת המתנה, תמונת השראה).
- `tidyPhrasing` runs on every phrased text: known made-up words and voice slips are replaced (קעקועאי → מקעקע, אנחנו עובדים → הסטודיו עובד, נחזור → אחזור, בודקת → בודק...), no emoji except one after the greeting of the first reply, at most one "!", no "...", dashes or semicolons.
- Round 3 of the live test: lines of a phrased text that are mostly Latin (the model's notes on its instructions, seen once) are dropped, and a text left empty goes out as the guard fallback; the first reply opens with "היי" and the name only; a question no FAQ entry answers gets the studio's hours as a fact (its artists' hours merged per day), so "what are your hours" is answered; a day with a part of the day offers only the free times in that part, topped up to three with the closest others.
- Fixed texts in the same voice: the guard fallback, the artist list ("המקעקעים בסטודיו", "אקבע אצל מי שפנוי"), the review request, and the default `botTexts` (`depositNotice`, `bookingConfirmed`, `holdReminder`, `holdExpired`, `studioCancelled`); a migration updates a studio's text only where it still equals the old default.

**Touches.** `domain/booking-requests/datetime`, `flows/booking-engine` (slots `inWeekOf`, turn service, reply phrasing, guard, text, reply rules, responder), `prisma/schema/studio.prisma` + migration `bot_texts_one_voice`; acceptance A20 text, X5 now writes its message at noon so it passes at any hour.

**Status:** approved (owner asked for these fixes in the live test, 2026-12-14).

## BC-046: Fixes from the first live test of the new engine

**Problem.** The first live test on dev (2026-12-14, about 40 simulated messages, under a cent) showed the engine talking like a form and missing things: numbered lists, a kind question after "straight to a tattoo", a greeting in every message, a handover the app did not list, one of two questions answered, "noon" answered with morning slots, "same time on Wednesday" asked again, a captioned photo not understood, details asked again.

**Changed.**
- Choices are said in a sentence the way a person writes them, never as a numbered list (Roee): artists by name with their links, slots as "פנוי יום שלישי 22.12 ב־12:00, 12:30 או 13:00", the customer's appointments by date; the kind and cancel-or-move choices only in the phrased question. An answer in words that names one choice is that choice (`quickAnswer`); a number still works.
- The interpreter reads "לקבוע תור לקעקוע" / "ישר לקעקוע" as the tattoo and a consultation request as one, so the kind is not asked again.
- The phraser greets only in the first reply of a conversation.
- A handover (`bot_escalated`) also sets `status = escalated`, `isStaffCalled` and `staffCallReason` (`customer_asked_for_human`, `consultation_alert`, `unhandled_query`), and a return to the bot clears them, because the app lists and explains handovers by them until the cutover.
- A message with several questions: every FAQ entry it asks is answered, and a further question with no FAQ entry is said too.
- A day with a part of the day ("בצהריים", "בבוקר", "בערב") offers that part's free times first; "באותה שעה" means the hour of the request's slot; a waiting request asked to move ("reschedule") moves.
- A photo with a caption that asks nothing is kept as a reference; details given with an unsure reading are taken, not asked again.

**Touches.** `domain/conversations` (control service, bot question), `flows/booking-engine` (interpret, turn, slots, reply, inbound runner), acceptance tests R6, R7, R9, R23, A12, A17, X8.

**Status:** approved (owner, 2026-12-14).

## BC-045: A hard ceiling on what the language model costs

**Problem.** A live test once used up all the Anthropic credit and could not be stopped in time. Nothing in the API limits what the model may cost.

**Changed.** A new optional variable, `MODEL_BUDGET_USD`. When it is set, every call through `ModelProvider` (engine interpreter and phraser, the old bot, the assistant) is counted in Redis (`model-spend:usd`, from the usage the API reports and the listed prices; a model with no listed price counts at Opus prices). Once the total reaches the budget, every further call is refused before it reaches Anthropic; with a budget set, a call whose total cannot be read is refused too. The engine treats a refused call as not understood and hands the conversation to staff. Deleting the Redis key starts a new budget. Unset (production) means no ceiling.

**Touches.** `platform/config/env.schema.ts`, `.env.example`, `integrations/anthropic` (`spend-cap.client.ts`, `pricing.rules.ts`, `model-provider.client.ts`).

**Status:** approved (owner, 2026-12-14).

## BC-044: One look for customer texts (✨ 🖤 📍)

**Problem.** Customer messages used many emoji (🗓 💰 💳 📲 📝 🎉 🙏 🙌 💫 and more), each text in its own style. The owner wants one look: only ✨, 🖤, and 📍 where there is a location.

**Changed.**
- The server's fixed customer texts (price quotes, booking confirmations, health form messages, reminders, review and healing messages, handovers, the X7 fallback) keep their words; line-start emoji are dropped, celebration emoji become ✨, thanks emoji become 🖤, and the 📍 address lines stay.
- The phraser prompt and the old bot's prompt allow only ✨, 🖤 (and 📍 by the address); `keepStudioEmoji` removes any other emoji from the model's text before it is sent.
- The WhatsApp templates (docs/runbooks/whatsapp-templates.json) follow the same look; studio texts saved in settings are the studio's own and are not changed.

**Touches.** `domain/appointments/price-quote.rules.ts`, `domain/whatsapp/customer-text.rules.ts`, `flows/booking-engine/reply` (guard, phrasing, responder, reply), `flows/bot/prompts`, `flows/health-declaration`, `flows/lifecycle`, `flows/staff-actions/appointment`.

**Status:** approved (owner, 2026-12-14).

## BC-043: Studio cancellations and messages after the appointment, in the new engine

**Problem.** With the new engine on, a cancellation staff make in the app tells the customer nothing, although docs/bot-spec/02 asks for an apology with other times (A20). The messages after an appointment still come from the old lifecycle, which reads the old `Conversation.state` (deleted at the cutover) and differs from the spec: the review request goes three hours after the project ends instead of three days (A23), and the end of healing sends a "how is it healing" check instead of offering the next session (A24, A25).

**Changed.**
- A new studio text, `studioCancelled` in `botTexts` (editable in "בוט לקוחות", with a default), with the date, time and artist. When staff cancel in the app, the customer gets it with the nearest free slots of the same artist from the next day on, and a request opens at choosing the slot. It is sent like a timer message: after the 24-hour window, staff are told it did not go out (there is no template for it yet). A customer who then asks to cancel goes to staff (A20). The deposit stays with staff (settlement card, as now).
- The engine sets two timers when a session is completed (in the engine, in the app, or by closing the session, which now announces the change): three days after it, a review request with the studio's links (the old lifecycle's words and its `review_request` template), sent only if the session completed its project (A23); at the end of `healingPeriodDays` from the session, an offer to book the next session (the `next_session` question, template `healing_check_next_session` after 24 hours), sent only while the project is open and nothing is booked (A24, A25). A consultation gets neither (A22). Both wait for bot hours. The 1-10 score first (`nps_then_review`) is not asked by the engine; it sends the review links. The old lifecycle feedback and healing check stand down when `botEngine = machines`.
- A customer who wants to cancel the request opened after a studio cancellation (within 14 days) goes to staff.

**Touches.** `prisma/schema/studio.prisma` (botTexts default; migration `20261214163533_bot_text_studio_cancelled` adds the text to existing rows), `domain/settings` (bot texts schema, so `openapi.json`), `domain/booking-requests` (`startAfterStudioCancel`), `domain/appointments/close-session` (announces the change), `flows/booking-engine` (`staff/app-moves.service.ts`, timers, reply, turn), `flows/lifecycle` (stands down).

**Status:** approved (owner, 2026-12-14).

## BC-042: The waitlist in the new engine

**Problem.** The engine had the waitlist machine but nothing used it: a customer whose slot was taken could not wait for it, a freed slot was offered to no one, and staff could not see who waits (BUG-16, W11). The entry had no field for the slot waited for.

**Changed.**
- New nullable `waitlist_entries.wantedStart` (the slot waited for) and `window` (JSON: weekdays and hours; migration `20261214151417_waitlist_wanted_slot`).
- Joining (R35, R36, W1): after a taken slot the alternatives carry the asked slot, and the bot mentions the waitlist. A customer who asks to wait joins: with a held or confirmed appointment on that slot only, keeping the appointment; without one on the same weekday two hours either side, and the open request closes. The bot says their place in line, and tells it again when asked (W2). "Take me off" leaves.
- A slot freed by the engine (cancel, expired hold, move) is offered to the first entry in line it fits, never back to whoever freed it and never twice to the same entry; it is blocked for other customers for the offer time (setting, default two hours in bot hours) (W3). Yes with an appointment moves it there with its form and deposit (a held appointment can now be replaced too) (W4); yes without one opens a request at confirming the slot, staff approval as usual (W5). No leaves the list and passes the slot on (W6); no answer passes it on and keeps the entry waiting, and a second lapse removes it with a message (W7, W8). An entry ends with a message when its wanted slot passes or after the expiry days (setting, default 30) (W10). Offers, removals and endings go to that customer only, after the commit.
- `GET /v1/waitlist`: live entries in line order with the place, artist, wanted slot or window, the appointment they would move and the slot offered now (W11).

**Touches.** `prisma/schema/appointments.prisma`, `domain/waitlist` (rules, service, controller, DTO), `domain/appointments/machine` (held `replacement_confirmed`), `domain/booking-requests` (`startAtSlot`, `startReplacement` at a slot), `domain/conversations/bot-question` (`waitlist_offer`, `wanted`), `flows/booking-engine` (`waitlist/`, turn, reply, slots, timers). A slot staff free by cancelling in the app is offered too (`staff/app-moves.service.ts`, a6e0826).

**Status:** approved (owner, 2026-12-14).

## BC-041: The next session of an open project

**Problem.** The engine booked every request as a new project: a customer between sessions who asked to book was asked consultation or tattoo, an artist and the details again, and the session they booked opened a second project beside the open one (R4). A moved appointment also lost its project.

**Changed.**
- New nullable `booking_requests.projectId` (FK to `projects`, ON DELETE SET NULL; migration `20261214150550_booking_request_project`). The appointment a request becomes joins that project; a request that moves an appointment takes the project of the one it replaces.
- A customer with nothing open and a project that waits for a session (stage `quoted` or `in_progress`, an active artist, nothing booked ahead) who wants to book is asked first whether to book that project's next session (a new bot question, `next_session`). Yes opens a request at choosing the slot with the project's artist, its quote and the length of its last session (two hours when none). No, or asking for a consultation, opens a request as before.

**Touches.** `prisma/schema` (booking requests, projects), `domain/booking-requests` (`startNextSession`, `startReplacement`), `domain/conversations/bot-question` (question kind and target), `flows/booking-engine` (`turn`, `reply`, `hold`).

**Status:** approved (owner, 2026-12-14).

## BC-040: A booking request that replaces an appointment

**Problem.** Moving an appointment to another time (A8 held, A15 confirmed, later W4) had no way to know which appointment a new request replaces, so a deposit already paid or a proof under review could not follow, and a confirmed appointment could not stay until its replacement was held (A16).

**Changed.**
- New nullable `booking_requests.replacesAppointmentId` (FK to `appointments`, ON DELETE SET NULL; migration `20261214145202_booking_request_replaces`).
- The appointment effects `carry_requirements_to_request` (held, the customer wants another time) and `open_reschedule_request` (confirmed, above the cancel cutoff) open a request at choosing the slot, with the kind, artist, details and estimate of the original request.
- When that request is held, the old appointment's deposit moves to the new appointment as it stands (with its payments), and a confirmed old appointment moves (`replacement_confirmed`). A request the customer drops leaves the old appointment confirmed.
- A moved appointment no longer sends its deposit to `transferred`; that state and the deposit's `appointment_moved` event are unused now and go with the stage 8 cleanup.

**Touches.** `prisma/schema` (booking requests, appointments relation names), `domain/booking-requests` (`startReplacement`), `domain/payments` (`DepositService.moveToAppointment`, `DepositLedgerService.moveDepositPayments`), `flows/booking-engine` (`reopen`, `hold`, `reactionsToAppointment`).

**Status:** approved (owner, 2026-12-14).

## BC-039: Timer messages of the new engine, and templates after 24 hours

**Problem.** The engine's timers moved its machines but told the customer nothing, and WhatsApp refuses a free message once 24 hours passed since the customer last wrote, which is when most reminders fall. With `botEngine = machines` the old lifecycle reminders, nudges and hold checks would also run, twice, and cancel the engine's held appointments.

**Changed.**
- `CustomerTeller` says what a fired timer means: the hold reminder (with the hours left and what is missing), the expired hold, the appointment reminder (3 days and 1 day before at 10:00, A10, A11), the request nudge. Under staff control only studio texts go out (C6); off, paused and blocked conversations get nothing.
- After 24 hours a timer message goes out as an approved Meta utility template (owner's decision, 2026-12-14): `appointment_reminder_3d` and `appointment_reminder_1d` (the lifecycle's, already in use), and new `hold_reminder`, `hold_expired`, `booking_nudge`. Without a template, or when it fails, staff get a notification; the move stands.
- The conversation's `control` follows staff: writing in the app or taking over moves it to staff (C1), giving back moves it to the bot (`ConversationsService.handOffToStaff` / `handBackToBot`). With `botEngine = machines` a hand-back runs the engine's turn: it answers what the customer left unanswered, else it stays silent (C4, C5).
- With `botEngine = machines` the lifecycle tick skips its 3-day and 1-day reminders, stalled-conversation nudges, past-confirmed and stale-pending checks, and the state reconciler.

**Touches.** `flows/booking-engine` (`reply/teller.service.ts`, `reply/template.rules.ts`, `timers/timer.rules.ts`), `domain/whatsapp/customer-messenger.service.ts` (`sendTemplate`), `flows/lifecycle/lifecycle.service.ts`, `domain/conversations/conversations.service.ts`, `flows/staff-actions/conversation/actions.service.ts`, `flows/bot/queue/turn-trigger.service.ts`. No schema or route change.

**Status:** approved (owner chose templates, 2026-12-14). The three new templates still need Meta approval.

## BC-038: Settings routes of the new engine and a bot level per conversation

**Problem.** The settings of BC-032 have no routes, so the app's "בוט לקוחות" screen cannot read or change them, and a conversation's bot level cannot be set.

**Change.**
- `GET` and `PATCH /v1/settings/customer-bot` (admin to change): engine, bot level, hours (mode and windows per weekday), staff approval before the hold, horizon, hold and its reminders, nudge and abandon, waitlist offer and expiry, staff and proof reminders, deposit per kind, and the fixed texts (a `PATCH` replaces only the texts it sends). The nudge must come before the abandon and hold reminders before the hold ends (400 `bot_settings_invalid`).
- `PUT /v1/conversations/{id}/bot-level` with `{ level }`: off, supervised, free, or null to follow the studio.
- The conversation DTO gains `control` and `botLevelOverride`, so the app shows who answers and the conversation's level.
- The old smart-assistant screen and its route stay until the cutover (stage 8): the old bot still reads them.

**Status:** approved: part of the implementation plan the owner approved (docs/bot-spec/08, stage 6, 2026-12-14).

---

## BC-037: Decision cards of the new engine

**Problem.** The machines wait for staff in four places (docs/bot-spec 01, 03, 04): an estimate, a slot approval, a payment proof, a flagged health form. Staff need to see them and decide, and the customer needs to hear the outcome.

**Change.** New engine only:
- `GET /v1/bot-cards`: the open cards, oldest first. A card is not stored: it is a request in `awaiting_estimate` or `awaiting_staff`, a deposit in `proof_received`, or a health form in `staff_review`.
- `POST /v1/bot-cards/{kind}/{id}` with `{ decision }`: estimate (price range, minutes, sessions), needs consultation, decline; approve, propose another slot, reject with a reason (three fixed reasons, or the staff text as written for "other"); verify, reject or mark unrelated a proof; approve, reject or "will talk" a health form. 409 `bot_card_not_open` when already decided, 400 `bot_card_action_invalid` for an action the card does not take.
- After the decision the customer is told what changed: the estimate (phrased, behind the output guard), the rejection reason as written, and after a hold the studio texts (health form link with the form's token on `Settings.healthDeclarationFormUrl`, else payment details, or booking confirmed).
- The team gets an in-app notification with a push for each new card, reminder and handoff (link `/bot-cards`, or the conversation).
- The controller lives in `flows/booking-engine/staff`, not in `flows/staff-actions` as the plan's table said: it runs the engine, and a flow does not import another.

**Status:** approved: part of the implementation plan the owner approved (docs/bot-spec/08, stage 6, 2026-12-14).

---

## BC-036: The bot's drafts at the supervised level

**Problem.** At `botLevel = supervised` the new engine keeps its reply on the turn log instead of sending it (stage 5); staff need to see it and send, edit or drop it.

**Change.** Three routes, new engine only (old-engine conversations never have a draft):
- `GET /v1/conversations/{id}/bot-draft`: the reply waiting for staff, or `{ draft: null }`.
- `POST /v1/conversations/{id}/bot-draft/{turnId}/send` (optional `text`): sends the draft as written (sender `ai_bot`) or edited (sender `staff`); the bot keeps the conversation. The turn's outcome becomes `draft_sent` or `draft_edited` with the text staff sent.
- `POST /v1/conversations/{id}/bot-draft/{turnId}/discard`: `draft_discarded`.
- A newer draft drops the older one. A draft already settled answers 409 `bot_draft_not_pending`, so two staff sending at once send it once.

**Status:** approved: part of the implementation plan the owner approved (docs/bot-spec/08, stage 6, 2026-12-14).

---

## BC-035: The bot turn log

**Problem.** The approved improvement loop (docs/bot-spec/08, stage 9) learns from what happened to each customer message: what the interpreter read, what the engine did, and whether staff sent the reply, changed it or took over. Nothing records that today.

**Change.**
- New table `bot_turns` (owner `domain/conversations`, `BotTurnLogService`): conversation, the customer's message, the focus entity and its state, the open question, the interpreter's reading and the engine's decision (JSON, through `botTurnEntrySchema`), the model cost, and once settled an outcome (`sent`, `draft_sent`, `draft_edited`, `draft_discarded`, `handed_off`, `silent`) with the drafted text and the text staff sent instead.
- Written only by the new engine; the old bot does not write it.

**Status:** approved by the owner (2026-12-14, the turn log in stage 5 with the improvement loop as stage 9).

---

## BC-034: The bot's last question on the conversation

**Problem.** The new engine offers choices as numbered text lists (no WhatsApp buttons, docs/bot-spec README), and asks yes-or-no questions before it acts ("לבטל את התור של יום ראשון?"). A reply of "2" or "כן" means nothing without what was asked and in which order; the machine state alone does not say it (a request in `choosing_slot` may have been offered any slots, a cancel question names one appointment of several).

**Change.**
- `Conversation.botQuestion` (JSON, nullable): the kind of question (`choose_kind`, `choose_artist`, `choose_slot`, `choose_target`, `confirm_slot`, `confirm_cancel`, `artist_return`), the entity it is about, the numbered options in the order shown (label and value), and when it was asked. Read and written only through `botQuestionSchema` by `BotQuestionService` (`domain/conversations/bot-question`); a stored value that no longer parses reads as no question.
- `quickAnswer` reads a reply that is only an answer ("2", "אפשרות 2", "השנייה", "כן", "לא תודה") without calling the model; anything longer goes to the interpreter, which is shown the same options.
- Additive: the old bot does not read or write it.

**Status:** approved by the owner (2026-12-14).

---

## BC-033: Date resolver fixes (R26 to R29)

**Problem.** The Hebrew date resolver, used by the bot's `resolve_date` tool and now by the new engine, missed common slot phrases: "מחר ב־10" and "ראשון ב15" were unrecognized (the maqaf, and a bare hour after ב, were not read), and "באמצע השבוע הבא" returned this week's Tuesday and Wednesday (BUG-20).

**Change.**
- The maqaf (U+05BE) reads as a hyphen.
- A bare hour after ב or בשעה, digits or a spoken word, is the time when the phrase has a day too ("מחר ב10", "מחר בעשר", "ראשון ב־5"); 1 to 7 are afternoon hours (13:00 to 19:00). Alone ("ב12") or with a month name it stays a date.
- "אמצע השבוע הבא" and "אמצע שבוע הבא" give next week's Tuesday and Wednesday.
- Tests for R25 to R29 of `docs/bot-spec/07-acceptance.md` in the resolver's spec. The resolver moved to `domain/booking-requests/datetime/` (a refactor commit before this one).

**Touches.** `domain/booking-requests/datetime`, so the old bot's `resolve_date` reads these phrases too.

**Status:** approved: part of the implementation plan the owner approved (docs/bot-spec/08, stage 5, 2026-12-14).

---

## BC-032: New bot engine, stage 2 schema

**Problem.** The machines of `docs/bot-spec` (stage 1, `src/platform/machines` and `*/machine/machine.rules.ts`) have nowhere to live. A booking request, a health form and a deposit are today fields scattered on `Conversation` (`state`, `tattooInfo`, `pendingAction`) and `Appointment` (`depositAmount`, `paymentReceiptUrl`, `slotConfirmed`), and the bot settings the spec names do not exist.

**Proposed.** Additive only; the old bot keeps working on its own columns until the cutover (stage 8 deletes them).
- `Settings`: `botEngine` (`legacy | machines`, default `legacy`), `botLevel` (`off | supervised | free`, default `supervised`), `staffApprovalBeforeHold` (default true), `bookingHorizonDays` (90), `holdHours` (48), `holdReminderHours` (`Int[]`, `{12,20}`), `requestNudgeHours` (24), `requestAbandonHours` (72), `waitlistOfferMinutes` (120), `waitlistExpiryDays` (30), `staffIdleReminderHours` (3), `proofReviewReminderHours` (4), a deposit per kind (`depositConsultation`, `depositSession`, `depositTouchUp`, nullable: null means none), and `botTexts` (JSON, Zod-validated, defaults to the Hebrew fixed texts: slot confirmation, booking confirmed, payment details, hold expired, reminders).
- `BookingRequest` (new module `domain/booking-requests`, tier 7; `views` moves to 8): customer, state (`choosing_kind`, `choosing_artist`, `collecting_details`, `awaiting_estimate`, `choosing_slot`, `confirming_slot`, `awaiting_staff`, `approved`, `cancelled`, `abandoned`), kind, artist, details (JSON: description, placement, size, references), estimate (price range, minutes, sessions), proposed start, soft hold flag, staff rejection reason, the appointment it became, `version`. A partial unique index allows one open request per customer.
- `HealthForm` (`domain/customers`): a row only when a form is required; customer, appointment, state (`sent`, `staff_review`, `signed`, `rejected`, `void`), an unguessable `token` for the link, answers (JSON), flagged, signed at, valid until, `version`.
- `Deposit` (`domain/payments`): one per appointment that needs one, state (those of `04-deposit.md` but `not_required`, which has no row), amount, rejections, `version`. Proofs stay `Payment` rows (`pending_verification`), linked to the deposit.
- `Conversation`: `control` (`bot | staff | paused | blocked`, default `bot`), `pausedUntil`, `botLevelOverride` (nullable: null follows the studio).
- `Appointment` and `WaitlistEntry`: a `version` column for the runner's optimistic lock. The appointment machine maps onto the existing status: `held` = `pending`, the cancelled states = `cancelled` plus `cancelledBy`, `hold_expired` and `moved` as two new `CancelledBy` values (`hold_expired`, `moved`). The waitlist machine maps onto `WaitlistStatus`, plus a `lapsedOffers` count and the list of slots already offered.
- `StateEntity` gains `booking_requests`, `health_forms`, `deposits`, `waitlist`.

**Why.** One small machine per entity (docs/bot-spec README); each table has one writer; the conversation stage is derived from these rows instead of stored.

**Touches.** One migration, `prisma/schema/*`, new module `domain/booking-requests`, `scripts/layers.mjs`, `scripts/check-structure.mjs` (owners). No route, no `openapi.json` change and no behavior change while `botEngine` is `legacy`: the new settings get their routes with the app's "בוט לקוחות" screen (stage 6).

**Done.** Migration `20261214121522_bot_engine_machines`: the tables, enums and columns above; partial unique index `booking_requests_one_open_per_customer`; CHECKs on the deposit amount and rejections, on `lapsedOffers`, and on the deposit per kind (NULL or above zero), tested in `test/db-invariants.e2e-spec.ts`. The booking request machine is in `domain/booking-requests/machine`. Zod schemas: `botTextsSchema` (settings), `healthFormAnswersSchema` (customers/health), `bookingRequestDetailsSchema` and `bookingEstimateSchema`.

**Status:** approved by the owner (2026-12-14).

---

## BC-031: Bug-hunt P0 fixes (2026-12-13)

**Problem.** A code-level bug hunt on the bot (report in the project files, `bot/bug-hunt-report.md`) found four P0s: `ensureStudioTimezone()` was never called and `TZ` defaulted to UTC; staff actions and escalations acted on the customer's earliest appointment, not the one discussed; the 48 h hold expiry silently cancelled holds that were paid or had a receipt; any media in AWAIT_HEALTH_NOTICE marked the health declaration signed for six months.

**Changed.**
- `main.ts` calls `ensureStudioTimezone()` first; `TZ` defaults to `Asia/Jerusalem`; the deploy runbook lists it.
- New nullable `conversations.currentAppointmentId` (FK, ON DELETE SET NULL): written by the bot's own hold, the short-notice cancel and reschedule escalations, and the staff price quote. Staff actions (card, deposit, booking and declaration confirm, media retagging, cancellation confirm without an id) use `ActiveAppointmentService.forStaff`: the recorded appointment while active, else the earliest only when nothing was recorded or one is left, else nothing (404 `no_active_appointment`). A cancellation confirm with an id must name an active appointment of the same customer. `forBot` prefers the recorded appointment. The same commit fixes joint bookings (a friend is never reported held by mistake, gets a per-person message and a staff warning when not held, and a friend's hold is never replaced or reset by the other's) and moves a cancelled next session of a piece under way to PROJECT_IN_PROGRESS instead of COMPLETED.
- New nullable `appointments.quotedAt`, set by the price quote after its messages went out (backfilled from `updatedAt` for priced pending holds). A hold expires 48 h after `quotedAt`; never when unpriced, with a pending or verified deposit, or with a receipt filed or awaiting verification. Every expiry notifies staff. The conversation returns to COLLECTING_INFO only when it was about that hold and no other hold is pending.
- No inbound file marks the declaration signed (`fileSignedPhoto` removed). A photo or document in AWAIT_HEALTH_NOTICE is filed as the declaration and staff get a notification to confirm it; voice notes, stickers and videos are references.

**Touches.** Two migrations (`20261213153714_conversation_current_appointment`, `20261213160518_appointment_quoted_at`), `domain/appointments`, `domain/conversations`, `flows/bot` (booking tools), `flows/staff-actions`, `flows/lifecycle`, `flows/whatsapp-webhook`, `platform/common/time`, `openapi.json` (two route descriptions).

**Status:** approved; the owner asked for the P0 fixes only (2026-12-13). The P1 fixes stay on branch `claude/project-thread-h5pfgb`.

---

## BC-030: Simulated customers as MCP tools

**Problem.** A cloud session cannot reach the dev server over HTTP and has no `SIMULATION_TOKEN`, so it cannot test the bot live. It can reach the Inkmind MCP connector.

**Change.** Three MCP tools wrap `SimulationService`: `simulate_customer_message`, `get_simulated_conversation`, `simulate_staff_confirm_booking`. They exist only where `SIMULATION_TOKEN` is set (dev) and only for owners and admins; numbers must be `+999…`, so nothing reaches a real phone. The WhatsApp webhook flow adds them through a global `McpToolRegistry` in `platform/mcp` (flows may not import each other); `registration.tools.ts` moved there.

**Touches.** `platform/mcp`, `flows/mcp`, `flows/whatsapp-webhook/simulation`, `app.module.ts`.

**Status:** approved; requested by the owner (2026-12-13).

---

## BC-073: Connect an AI chat app by signing in (OAuth)

**Problem.** The only way to give an AI assistant access is a token pasted into a terminal command. Claude and ChatGPT's own apps cannot do that; they ask for a server address and open a sign-in.

**Change.** The server speaks OAuth 2.1 for `/v1/mcp`: discovery documents at `/.well-known/oauth-protected-resource` and `/.well-known/oauth-authorization-server`, dynamic client registration (`POST /v1/oauth/register`, public clients, https or loopback redirect addresses only), an authorize page (`GET /v1/oauth/authorize`: email code sign-in, then approve; admins only), `POST /v1/oauth/authorize/approve` and `POST /v1/oauth/token` (code plus PKCE S256, single use, 60 seconds). The token is an ordinary access token (90 days, named "<client> · <date>"), so it shows in the app's list and is revoked there; the MCP guard is unchanged except that a 401 carries `WWW-Authenticate` with the metadata address. There is no refresh token: the client signs in again after 90 days.

**Switch.** On only when `MCP_ENABLED` and `PUBLIC_API_URL` (the API's public address) are set; otherwise every OAuth route answers 404 and pasted tokens keep working.

**Touches.** `domain/auth/oauth`, `flows/mcp/mcp-token.guard.ts`, `platform/common/crypto/pkce.util.ts`, tables `oauth_clients` and `oauth_codes`, `openapi.json`.

**Status:** approved; requested by the owner (2026-12-17).

## BC-075: A message sent while the bot answers restarts the turn
A customer message that arrives while a turn runs no longer produces a reply to the older message followed by a second turn.
- Gate 1 (after the interpretation, before anything is saved): a newer message throws the turn away and runs it again with all the messages.
- Gate 2 (after the reply is composed, before it is sent or kept as a draft): the saved effects stay, the reply is dropped, the turn ends as `superseded`, and a new turn runs at once on the current state.
- At most 2 restarts per burst; then the bot answers what it has and the next turn reads the rest.
- A reaction, emoji only, or a plain "תודה" is not a reason to restart; it is answered by the next turn.
- The app's turn phase is recomputed after a turn (a waiting message keeps showing "waiting"), and the quiet-time timer is cancelled when a restart already answered the message.
- New `BotTurnOutcome` value `superseded` (migration `20261218170000_bot_turn_superseded`). Not handled: several server instances (the waits and locks are in one process).

## BC-076: Usernames (BSUID) and number changes
Meta lets users hide their number behind a username (rolling out from 2026). Their messages come with `from_user_id` (a business-scoped user id, BSUID) and no `from`; the parser dropped them (`webhook-parser.ts`), so the customer's message vanished.
- The parser keeps a message with either `from` or `from_user_id`; `Customer.whatsappUserId` (unique, nullable) stores the BSUID.
- A customer known only by a BSUID is created with the BSUID in `phone` (the address the app and every sender already use) until a message brings the number, which then replaces it. The client sends to a BSUID with the `recipient` field (`recipientOf`), to a number with `to`.
- `user_changed_number` (and `user_changed_user_id`) move the same customer to the new address, with a notice to staff; when the new number already belongs to another customer, nothing is merged and staff are asked to merge by hand.
- Migration `20261218190000_whatsapp_platform_cases`. No API change (`CustomerDto.phone` is a string).
**Status:** approved; requested by the owner (2026-12-18, "fix all these problems").

## BC-077: Messages the bot cannot read
WhatsApp sends an edit, a poll, a view-once photo and other kinds as `unsupported`, and the parser stored a label ("[הודעה מסוג unsupported שאינו נתמך]") that the engine then read as the customer's text.
- `Message.platformKind` keeps what WhatsApp called it (`edit`, `poll_creation`, `audio_file`, `nfm_reply`, ...); the body is a Hebrew label for staff.
- The engine never reads those as words: alone, the bot asks the customer to write (an edit: "ראיתי שערכת הודעה..."; anything else: "קיבלתי הודעה שאני לא יכול לפתוח..."); with other text, they are skipped.
- An audio file (not a recorded voice note) is not transcribed as the customer speaking.
- `Message.forwarded`: a forwarded text reaches the model marked "[הודעה מועברת]". A sticker reads as "[מדבקה]" instead of nothing (it was silence). A shared contact keeps its phone numbers.
**Status:** approved; requested by the owner (2026-12-18).

## BC-078: WhatsApp platform cases
From the diagnosis of 2026-12-18 (doc https://claude.ai/artifact/Gef1CKNcQqyXd9JiV2fyLi):
- **Bot hours vs the 24-hour window.** When the bot's hours return only after the window closes (a message on Friday afternoon, bot back on Sunday), or the window already closed, the turn is not run: the conversation goes to staff at once with the times, so they can still answer. The boot sweep looks back 72 hours (was 24) so a weekend wait survives a restart.
- **Window counted from Meta's timestamp** (`min(now, sent)` + 24h), and it only moves forward.
- **Turns cut by a restart.** On shutdown the running turns get 8 seconds to finish. At boot, a turn saved but never ended (no outcome, no draft) in the 30 minutes before boot gets the fallback text and staff take over; one whose reply had gone out is closed as sent. A turn that threw is closed as handed off.
- **Failed deliveries** (status `failed`, reported after Meta accepted the send): the error is stored as before; a bot reply that failed hands the conversation to staff with the reason; another failed message is a notification with the reason in Hebrew. Acted on once per message.
- **Reactions** are stored (seen, no notification, no inbox preview, no turn, never a yes); one from an unknown number is ignored.
- **Quoted replies**: the quoted message joins the interpreter's history as its last line, marked, so the answer is read against it.
- **Phone-app echoes** (`smb_message_echoes`, coexistence): stored as staff messages, and the conversation moves to staff as if written in the app.
- **Account changes** (`message_template_status_update`, `template_category_update`, `phone_number_quality_update`, `account_update`, ...): logged in the WhatsApp error log; staff are notified of a paused/rejected template, a template moved to marketing, a flagged number or a violation. These fields must be subscribed on the Meta app.
- **Other numbers**: an event whose `metadata.phone_number_id` is not `WHATSAPP_PHONE_NUMBER_ID` is skipped.
- **Webhook speed and size**: a media download waits at most 8 seconds, then the retry queue (BC-071) takes it; JSON bodies up to 5 MB (Meta batches up to 3 MB; Express refused over 100 KB).
- **No double sends**: a send is retried only on 5xx/429 or when the connection was never made; a lost answer is not retried. Every send times out after 20 seconds.
- **Templates**: a template with an empty parameter is not sent (staff are told instead); parameters lose line breaks and long runs of spaces (Meta error 132018).
- **Flood**: 20 bot turns in an hour hands the conversation to staff before another model call.
- **Graph API v25.0** (v21.0 stops working on 2027-01-21).
- Not changed: one server instance (in-memory waits and locks); the lifecycle `consultation_followup` template stays Hebrew.
**Status:** approved; requested by the owner (2026-12-18).

## BC-079: Sign-in with Google
Spec: https://claude.ai/artifact/PYmm6h6YvgEaqyQ5cu27Vm. The mailed code stays for now; the owner decides on removing it after Google sign-in is tried.
- `POST /v1/auth/google/start` takes a PKCE challenge and returns Google's consent page (identity and `calendar.events` together, `select_account`). The `state` is signed (key from `JWT_SECRET`), carries the challenge and a nonce, and lives 10 minutes.
- `GET /v1/auth/google/callback` trades Google's code, verifies the ID token (signature, audience, issuer, expiry, nonce, `email_verified`) and decides (`google-signin.rules.ts`): the member pinned to that Google id; else a member with that address and no pinned id (an invite still valid is accepted, the id is pinned); else, while no staff exists, `OWNER_EMAIL` becomes the owner (bootstrap lock, empty name, no phone: the app asks both). Anyone else is refused, and nothing is created. The browser goes to the web app's `/auth/google` (or, for `returnTo: app`, to `inkmind-auth://google`, which the phone's browser sheet catches) with a one-time `code` (60 s, hashed, table `auth_handoffs`) or an `error`.
- `POST /v1/auth/google/exchange` takes the code with the PKCE verifier and answers the usual `SessionDto` (cookie for a web client). A code caught on the way is useless without the verifier.
- When the consent included the calendar and the member has no calendar connected, the credential is saved and the member's appointments are pushed (event `staff.google-calendar-connected`). A calendar already connected, maybe from another Google account, is kept.
- `DELETE /v1/staff/:id/google-link` (admins) releases a pinned Google account; `StaffDto.googleLinked` shows it.
- Needs `GOOGLE_AUTH_REDIRECT_URI` (registered on the same OAuth client) besides the client id and secret; without it `start` answers 503.
**Status:** approved; requested by the owner (2026-12-19).

## BC-080: One Google step, no studio name in onboarding
Requested by the owner after trying BC-079 on dev (2026-12-19).
- Google sends a refresh token only on a consent screen. A member whose calendar was granted to this app before (the database lost its row, or the grant came from the old connect button) came back from the sign-in without one, and the app then asked them to connect the calendar again. Now, when the consent granted `calendar.events` but no refresh token came and the member has no calendar connected, the callback sends the browser once more to Google with `prompt=consent` and `login_hint` (the signed state is marked, so never a third time). That page needs one tap, and the sign-in finishes with the calendar connected.
- The studio is always named INKMIND Tattoos: it is the default of a new settings row, and a migration names a studio whose name is empty. The settings page can still change it.
- `GET /v1/onboarding/gaps` step 1 is now the member's own name (empty after a first Google sign-in) instead of the studio name, so the wizard asks name and phone in one step and the app has no separate profile page.
**Status:** approved; requested by the owner (2026-12-19).

## BC-081: Emailed sign-in code switched off
Requested by the owner (2026-12-19): sign-in is Google and passkeys only for now.
- Removed routes: `POST /v1/auth/code`, `POST /v1/auth/code/verify`, `POST /v1/auth/bootstrap/code`, `POST /v1/auth/bootstrap`. `GET /v1/auth/bootstrap-status` stays: the app uses it to show the first-owner setup, which is now only the Google button (the owner is the address in `OWNER_EMAIL`).
- The page that connects an AI app (`/v1/oauth/authorize`) signs in with Google: `POST /v1/auth/google/start` takes `returnTo: oauth`, Google comes back to the new `GET /v1/oauth/authorize/return` on the API (needs `PUBLIC_API_URL`), which holds the request in `sessionStorage` and exchanges the one-time code. Only admins can approve, as before.
- Kept, unused: `LoginCodeService`, `login-code.rules.ts`, the DTOs (now `login-code/login-code.dto.ts`), `MailService.sendLoginCode`, the error codes and the table `login_codes`. `canSignIn` moved to `can-sign-in.rules.ts`.
- How to bring it back: [restore-email-code-sign-in.md](../runbooks/restore-email-code-sign-in.md).
- Tests: `test/auth-code.e2e-spec.ts` removed (in git history); the e2e helpers create the owner in the database and issue a session directly.
**Status:** approved; requested by the owner (2026-12-19).

## BC-083: Tattoo details are collected before the artist is shown
Requested by the owner (2026-12-20): `choosing_artist` happens once the bot already has the tattoo details.
- Booking request machine: `choosing_kind` -> `collecting_details` -> `choosing_artist` -> `awaiting_estimate` for a tattoo. A consultation, a big piece (cover-up, over 20 cm, sleeve; turned into a consultation) and details given with the kind still go straight to `choosing_artist`; a consultation then goes to `choosing_slot`.
- An artist named early (before or with the kind) is saved on the request and taken the moment the artist list is due (`takeKnownArtist`), so the list is not asked. Resuming an earlier request does the same.
- A customer who accepts the suggested consultation while details are collected goes to `choosing_artist` (the slot comes after the artist).
- Known limit: a participant queued for someone else (B-28) with a kind but no details still starts at `choosing_artist` (artist first, details after, as before).
**Status:** approved; requested by the owner (2026-12-20).

## BC-082: The bot keeps a day said early and checks it later
From the incident of 2026-12-20 ("נראה טוב / זמינים בשלישי הקרוב?" before any details): the bot promised to check, handed the conversation to staff and went silent. Report: project file `bot/availability-2026-12-19/report.md`. First of two steps; the availability check at any stage follows.
- **Stretches of days are understood** (B1): "השבוע", "שבוע הבא", "בשבוע הקרוב", "בימים הקרובים", "חודש הבא", "סוף החודש" are the days in them from tomorrow, and the earliest free ones are offered; a part of the day said with them ("שבוע הבא בערב") is preferred, and said when none is free.
- **"אחרי החגים"** (B2) is the day after Simchat Torah (23 Tishrei, from the Hebrew calendar) when it is at most 120 days away; otherwise the customer is asked which day. It was a fixed 2026-10-11.
- **A saved day is read from when it was said** (B3): `details.slotSaidAt` is stored with `details.slotText`, so "שלישי הקרוב" said on Sunday and checked on Thursday is that Tuesday (now past, and said so), not next week's.
- **The saved day is checked after the estimate** (B4): when the artist's estimate (or "needs a consultation") asks for a slot, the day the customer named earlier is checked and its free hours offered, or the time said as taken with alternatives; the bot no longer asks "which day?" again. The reply says these are the hours of the day they asked for. A full day keeps its note with the nearest free days (it was dropped).
- **A calendar question beside the main thing never hands the conversation to staff** (G6): before the request reaches choosing a slot, the phraser gets the fact that the day is kept and its free hours are offered once a slot is asked for, and a "will check" in that reply is not turned into a staff handoff. When the turn checked the calendar, its slots answer the question and it is not asked again as a side question.
- No schema migration (`details` is JSON, read through its Zod schema); no API change.
**Status:** approved; requested by the owner (2026-12-20, decision card "תיקון מהיר ואז הכל").

## BC-084: The bot reads what staff settled
Requested by the owner (2026-12-20) after two conversations of 2026-12-19. Staff wrote "רואי זמין בשלישי הקרוב, באיזה שעה?", the customer answered "שעה שתיים כזה" with the tattoo and pictures, and once given back the bot kept only the pictures and later asked "which day?". Staff sent an edited draft "יאללה אז שלישי ב־14:00?", the customer said "נשמע מעולה", and the bot asked "רק מוודא: ... מתאים לך?". The bot did get the staff lines in its history, but nothing staff wrote moved a machine: the stored question and the request were still where the bot had left them, the slot words were only the customer's ("שעה שתיים" resolves to nothing), and the message after the estimate card was phrased without the conversation.
- **Catch-up reading.** When staff wrote since the last message a bot turn read (a hand-back, an edited draft, staff writing while the bot is on), the runner passes that stretch to the turn (`sinceStaff`). `TurnReader` runs the interpreter on the new message and `CatchUpService` on the stretch, side by side (`ModelProvider.catchUp()`, the interpreter's model; `prompts/catch-up.md`). The catch-up returns details and a slot, each with the words it took them from. `checkCatchUp` keeps a detail only when its quote is in a customer line, a slot only when every quote is in a line and the words do not contradict them, and "agreed" only for an exact time quoted from a staff line with the customer's yes quoted from a later customer line. What survives fills what the message left out (`withCatchUp`); a time replaces the message's own only when those name no exact time. Prices, discounts and promises are never read.
- **Answering staff.** With staff's line last, the interpreter is told the customer answers it (`afterStaff`), bare answers are not read against the stored question, and a yes or no does not answer the bot's old question (a number still picks from its list). The interpreter joins the day of the line answered with the customer's hour in `slotText`.
- **A time staff offered.** A yes to it is checked against the calendar like any slot; when free it is proposed and confirmed in the same turn, without the confirmation text, and without the staff approval step (staff offered it, as with B-95). Taken: the alternatives, as before.
- **Staff decisions** (`CustomerTeller`, `by: 'staff'`): the phraser gets the last 12 lines of the conversation.
- **Visible to staff:** a notification "הבוט קלט מהשיחה עם הצוות" with what was taken. An in-chat line needs an app change.
- Not here: checking a stored time when the estimate card moves the request to slot choosing (the availability work: BC-082, BC-085).
- Tests: `interpret/catch-up.rules.spec.ts`, `turn/turn.rules.spec.ts` (after staff wrote), `test/bot-staff-catch-up.e2e-spec.ts`.
**Status:** approved; requested by the owner (2026-12-20).

## BC-085: The bot answers "is he free?" from the calendar at every stage before the slot
Second of the two steps after the incident of 2026-12-20 (BC-082). Roee's decisions of 2026-12-20 (thread "Make the bot check availability itself"), written into `docs/bot-spec/01-booking-request.md` §4א.
- **A calendar question or a named time before the slot stage is checked at once** (decision 1): in choosing the kind, the artist, the details or waiting for the estimate, the turn's slot words (or the words kept from before, for "באילו שעות?") are read by the slot stage's own reading (`SlotPick.beforeRun`, every artist when none is chosen, two hours or the estimate's length) and answered first in the reply: free or taken with the nearest free times, a day with room asks "which hour?" (decision 4), a stretch of days names the days with room, a full day says why. Nothing is booked before the estimate (decision 2); the reply goes on to the missing details. Code: `slots/probe.service.ts` (`AvailabilityProbe`), `slots/probe.rules.ts`, `reply/availability.rules.ts`, phraser goal `availability_answer`.
- **The interpreter marks a calendar question** in a new field `availability` (`is_free` | `free_hours`); it is never `question` any more, so it cannot become "I'll check with the studio".
- **"Which hours is he free?"** lists every free stretch of the day (up to three days), also at the slot stage (decision 4).
- **An hour said alone after a day** ("ב-14", "בשעה 2", "16:30") is that day at that hour; an hour up to 8 is the afternoon.
- **Quiet hold** (decision 3b): a time found free is kept for the customer on the request (`quietHoldStart`, `quietHoldStaffId`, `quietHoldUntil`, migration `20261220090000_quiet_hold`, all three or none by CHECK) until the earlier of the slot and 7 days. Other customers' slot checks treat it as taken (`BookingRequestsService.softHolds`); the request's own slot stage finds it free. It is let go when the customer asks about a time that is not free, and ends when a slot is proposed or the request closes (`move` clears it on leaving the pre-slot states). The customer is never told it is kept. The 7 days are my default; Roee can change them.
- **The words are kept for the slot stage** (decision 3): `details.slotText` / `slotSaidAt` are written by the probe too (an hour after a day as "d.m ב-HH:MM"), and not shown on the estimate card; BC-082's check after the estimate offers them.
- **Staff only when the calendars disagree** (decision 5): before answering, the artist's Google Calendar is read for that time or day; a connected calendar that cannot be read, or a studio event there with no active appointment behind it, makes the bot say it is making sure with the studio, and the conversation goes to staff with an explanation (`AppointmentAvailabilityService.calendarDisagreement`, `GoogleBusyService.read`, which now logs a failed read).
- Schema: three nullable columns and a CHECK on `booking_requests`; no API change.
**Status:** approved; requested by the owner (2026-12-20, decisions 1 to 5 in the thread).

## BC-086: Studio setup steps in three stages
Requested by the owner (2026-12-20, thread "Redesign studio setup checklist for new users"; design picked: "ההגדרות הן הרשימה"). The old checklist named 6 to 7 items, the app worked out which were done on its own, and three screens disagreed on the list.
- **One list on the server.** `GET /onboarding/setup` returns 12 steps in order, each with `stage`, `done` and `dismissed`, plus the current `stage` (first with a step neither done nor skipped, null when none), `botReady` (all of stage 1 done) and `cardDismissed`.
- **Stages.** 1, before the bot can book: `whatsapp` (gateway configured), `work_hours` (every active member past the invite has a window), `google_calendar` (the caller's), `payment` (payment instructions). 2, so the bot answers better: `faq`, `health_form` (form URL), `policies` (touch-up policy set), `closures`, `portfolio` (the caller's link). 3, to finish: `team` (more than one active member), `notifications` (the caller has a push device), `review_link` (Google review link).
- **Routes.** `POST /onboarding/setup/steps/:stepId/skip` (400 `setup_step_required` for stage 1) and `POST /onboarding/setup/hide` (409 `setup_not_ready` before the bot is ready) replace `GET /onboarding/checklist`, `POST /onboarding/checklist/items/:itemId/dismiss` and `POST /onboarding/checklist/dismiss`. Stored skips keep working: `deposit_method` and `links_bio` read as `payment` (dropped, stage 1) and `portfolio`.
- `DevicesService.hasDevice` is exported for the `notifications` step. No schema change.
**Status:** approved; requested by the owner (2026-12-20).

## BC-087: A question the bot cannot answer waits for staff while the bot keeps booking
Requested by the owner (2026-12-20, project chat 15:50Z: "שיגיד פשוט שהצוות יחזיר לו תשובה לגבי זה וימשיך בתהליך ההזמנה"; answers of 19:34Z). Plan: project file `bot-parked-question-design-2026-12-20.md`. Until now a question with no answer in the facts made the bot say "I'll check" and hand the whole conversation to staff (`runner.service.ts`, `unhandled_query`), so the booking stopped until someone answered.
- **Parked questions** (`parked_questions`, `ParkedQuestionsService`, machine `parked_question`): open → reminded → escalated, and answered, resolved or cancelled. One open question per topic in a conversation (partial unique index); the same topic asked again is counted on it (`askCount`) and tells staff again at most once an hour. Topics: parking, what_to_bring, location_access, studio_policy, aftercare, artist, other (an `other` question is told apart by its words). **No expiry** (owner: every question needs an answer): staff are reminded after `parkedQuestionReminderHours` (default 2) and everyone is told after `parkedQuestionEscalateHours` (default 6), counted in the bot's hours. Notices name the customer and the question, and say until when WhatsApp's window lets staff answer in a plain message.
- **The phraser** returns `parked` (up to two marks with a topic) instead of `needsStaff`/`staffQuestion`. It says in one sentence that it is checking with the studio and someone will get back to the customer here, then goes on to the next goal; when it forgot to say so, the fixed line "את השאלה הזו העברתי לצוות הסטודיו..." is added. A question already passed on is said to be still with the team, never promised again. New goal `resume_flow`: after an answer mid-booking, back to the open question or what the request still misses.
- **Never parked:** price (the artist gives an estimate as a range, it varies from tattoo to tattoo; owner), private data (dropped), and a medical question, which still goes to a person (reason `consultation_alert`) with the fixed line of BC-088. The calendars disagreeing (BC-085) still hands over too.
- **Staff answer without taking the conversation:** `GET /v1/parked-questions`, `POST /v1/parked-questions/{id}/answer` (sends the text to the customer as staff; `saveAsFaq` only when staff press the button, never pre-checked), `POST /v1/parked-questions/{id}/resolve`. `ConversationDto.openParkedQuestions`, `MessageDto.answersParkedQuestion`. The bot reads such an answer as an aside: it is not "staff wrote last", does not start the catch-up read (BC-084) and does not stop a reply as staff overtaking it.
- **A dropped draft** (supervised) cancels the questions it promised.
- **Health form missing** (owner): a question, FAQ or not, is answered and the same message asks for the form (`sign_form_first` with the answer first, the link in a short line).
- **Behind the setting** `parkUnknownQuestions` (default false): with it off the old handoff stays. On in dev for a live test, then production (owner); then the default flips and the setting and the old path are deleted.
- Template `staff_answer_ready` (Utility) drafted in `docs/runbooks/whatsapp-templates.md` for an answer after the 24-hour window; sending a queued answer when the customer writes again is a later step.
- Tests: `domain/conversations/parked-questions/*.spec.ts`, `reply/parked.rules.spec.ts`, `timers/timer.rules.spec.ts`, `staff/notify.rules.spec.ts`, `test/parked-questions.e2e-spec.ts`, `test/bot-parked-question.e2e-spec.ts`, `test/db-invariants.e2e-spec.ts`.
**Status:** approved; requested by the owner (2026-12-20).

## BC-088: The customer hears that staff have the message
Requested by the owner (2026-12-20, project chat 15:50Z: "שישלח את זה מתי שהוא שולח התראת צוות + אם לקוח שולח לו הודעה לפני שמישהו מהצוות יתייחס").
- New studio text `botTexts.staffHoldAck`: "קיבלתי 🖤 ההודעה שלך כבר אצל הצוות, ומישהו מהסטודיו יענה לך כאן בהקדם." (existing studios get it by migration `20261220195516_bot_text_staff_hold_ack`).
- **On a handoff** the bot sends it as written, in place of the phrased "someone will answer"; a complaint is still answered in a person's words first.
- **While staff hold the conversation** after the bot handed it over, a customer message before anyone from staff wrote gets it again, at most once an hour, only in the bot's hours, never when staff took the conversation themselves or the bot is off (`StaffHoldAck`, `holdAckDue`).
**Status:** approved; requested by the owner (2026-12-20).

## BC-089: An invented price cannot go out
Asked for by the owner (2026-12-20): block in code an amount that is not the artist's estimate or a deposit. The output guard (X7) already refused a number that was not in the facts, but any bare number there passed as a price: with "גודל: 20" in the facts, "הקעקוע עולה 20 ₪" went out.
- **A bare number is not a price.** An amount passes only when a fact states it as an amount: the artist's estimate (both ends of the range), the deposits, and what the studio itself wrote (FAQ, its own context, the fixed texts).
- **What was written in the chat is no source of amounts**, neither the customer's lines (as before) nor staff's. The bot's own earlier messages are, since each passed this check. Dates, hours and sizes may still be said back.
- **More ways of naming a price are read as one:** after a price word with no currency sign ("זה יעלה 700", "המקדמה היא 300"), and the first number of a range ("500-900 ₪").
- As before, a blocked reply is worded once more, and then the fallback goes out and staff are told.
- **Not done: FAQ answers by a retrieval score.** Tried and dropped: a word score with a threshold turned down the right entry in 13 of 16 everyday questions on the seeded FAQ ("אפשר להביא חברה?" shares no word with "אפשר לבוא עם מלווה?"). The interpreter keeps naming the entry, and the answer goes out as the studio wrote it.
- Tests: `reply/guard.rules.spec.ts`.
**Status:** requested by the owner (2026-12-20).

## BC-090: An assistant connected as staff
Requested by the owner (2026-12-22, project thread: "תן לו יכולות להיות פשוט נציג צוות באפליקציה עם כל היכולות של נציג צוות").
- **Access.** `AccessToken.access` and `OAuthCode.access` are `read` or `staff`. Everything that exists stays `read`, and so does a request that names no access: acting for a member is always chosen. The client cannot ask for an access; the member picks it on the connect page, where nothing is chosen in advance, or in the app when making a token.
- **Tools.** With `staff` the MCP endpoint has a tool for every route a non-admin member has, through the same services, so the machines, the single writers and the errors are the app's. A `read` token does not see them (`defineTool`). Managing the studio (settings, staff, closures, FAQ, costs), signing in, devices and file uploads have no tool. `test/helpers/staff-parity.ts` lists every route with its tool or the reason, and the e2e test fails on a route that is in neither list.
- **What a client is told.** Each tool says if it only reads, reaches the customer (`openWorldHint`) or destroys something, so the client can ask first. Every call that acts is logged with the tool and the member.
- **Simulation.** `simulate_staff_card_action` answers cards of simulated (+999) customers only; the real tools answer any card.
- **Connect page.** `oauth/page/` in the look of the app's sign-in screens: living ink, light and dark, still when less motion is asked for.
**Status:** approved; requested by the owner (2026-12-22).

## BC-091: A round of live tests has a hard budget and a stop
The owner's standing rule (2026-12-14): at most $5 for a round of live tests, with a stop that works, after a round used up the credit and kept going when asked to stop. `MODEL_BUDGET_USD` (BC-045) is one total for everything: it has no rounds and no stop, and when it is reached the bot goes quiet for real customers too.
- **A run.** `simulation_runs` (`SimulationRuns`, `domain/costs/simulation-runs`): `open`, then `spent` or `stopped`. At most one is open, and a budget above $5 is refused by the request and by the database.
- **Only while a run is open** does the bot answer simulated (`+999`) customers. Without one `POST /simulation/messages`, a simulated card action and a simulated health form answer 409 `simulation_run_required`; turns, timers and staff actions about a simulated customer say nothing. This holds only where `SIMULATION_TOKEN` is set. Real customers never touch a run.
- **Paid before it is made.** Each model call for a simulated customer first sets aside the most it can cost, in one conditional update, so calls made at the same moment cannot pass the budget together; after the call the real cost takes its place. A call that failed or was cut counts in full. A call that does not fit ends the run. So a run ends slightly under its budget, never over it, as long as a call writes under 8,000 tokens (they are cut after 15 seconds).
- **The stop holds in the middle of a turn:** no further call is made, and an answer already being written is not sent. A call that already left is paid.
- **Use.** MCP tools `start_simulation_run`, `stop_simulation_run`, `get_simulation_run` (owners and admins, where the simulation is on), and `POST /simulation/run`, `GET /simulation/run`, `POST /simulation/run/stop` with the simulation token. `POST /simulation/messages` also returns the run.
- **Not covered:** what the assistants that play the customer and the staff cost on their own accounts, and starting run after run: each is up to $5, so a new one needs the owner's word (the tool says so, and is marked so that clients ask first).
- Tests: `test/simulation-run.e2e-spec.ts`, `test/db-invariants.e2e-spec.ts`, `model-payer.client.spec.ts`, `pricing.rules.spec.ts`.
**Status:** approved; the owner's standing rule (2026-12-14), offered in the thread of BC-090.

## BC-092: The push for a customer's message names the studio in its title
Requested by the owner (2026-12-23, project thread: "כותרת: INKMIND, הודעה: שם לקוח: תוכן ההודעה עד כמה שאפשר").
- The title is `INKMIND` (was `הודעה חדשה: <name>`); the body is `<name>: <message>` on one line, cut at 1000 characters so a long message still fits a push.
- The notifications screen is unchanged. Other notifications keep their own title and body. iOS adds its own "from INKMIND" line under the title of a home-screen web app; a site cannot remove it.
**Status:** approved; requested by the owner (2026-12-23).

## BC-093: The bot knows today's date and reads day words as of when they were written
Requested by the owner (2026-12-23, project thread: "להביא גם לבוט שלנו את התאריך של היום ולוודא שהמנוע שלנו גם מחשב לפי התאריך הזה").
- Every model call (interpreter, catch-up, phraser, translator) gets, beside its instructions, `<studio>`: today's weekday and date and the conversation's language. The phraser may say the date; the guard accepts its numbers. (Asked 2026-12-23: "להשתיל ברמת הבסיס את התאריך של היום והשפה שמדברים בה".)
- The interpreter's `<now>`, the catch-up reading and a waitlist's wanted time are computed as of when the customer wrote (B-18), as slot words already were, not as of when the turn runs.
- When several messages wait, that time is the last one that names a day (was: the first).
- "אחרי ה-10 בינואר" is no longer read as "after 10:00" plus the whole of January.
**Status:** approved; requested by the owner (2026-12-23).

## BC-094: The model reads which days the customer means, the code checks them
The owner showed the Claude app reading "אחרי ה10 בינואר" correctly and the bot not (2026-12-23).
- The interpreter also gives `slotFrom` and `slotTo`, the first and last day the words mean, looked up in a 60-day `<calendar>`.
- The code checks them: real dates, from the day of writing up to a year ahead, at most two months long, and a single day agrees with a weekday or day of the month the words name.
- Where the code reads the same days, the customer's words stand, exact hour included. Where it reads nothing or other days, the model's dates are used without an exact hour: the bot shows them with their free hours and the customer picks, so nothing is booked on the model's word alone.
- The code alone reads: a time relative to the one talked about, "the earliest", holidays, separate days, a date that does not exist, an hour with no day.
**Status:** approved; by the owner (2026-12-23).

## BC-095: The model checks its days against the calendar and corrects them
The owner asked for the loop the Claude app has: the model works out the date, the engine checks it, and on a refusal says why so the model tries again (2026-12-23).
- Before giving `slotFrom` and `slotTo`, the interpreter calls `check_dates`, a read-only tool: it refuses days that are not real, past, over a year ahead, backwards, over two months long, or not the weekday or day of the month the words name, and says which.
- For days that pass it returns their weekdays, the free days among the first 14, and why a single day has nothing free.
- At most two checks, then the model must answer. A message with no date costs no extra call; one with a date costs a second model round trip.
- The tool books and holds nothing. What the customer is told and what is booked still come from the engine, and BC-094's checks run again on the final answer.
**Status:** approved; requested by the owner (2026-12-23).

## BC-096: Only the model reads dates; the code checks them
The owner asked for the model to work out the date and the engine to check it, and for the other date and calendar logic of the bot to be deleted (2026-12-23). It replaces BC-094's two readers.
- The Hebrew date reader (`domain/booking-requests/datetime`) is deleted, with its words for relative times ("שעה אחרי", "באותו יום", "באותה שעה", a bare weekday against a proposed time) and for "the earliest".
- `slotText` is now the model's answer in one fixed form (`2026-12-31 14:00`, `2027-01-11..2027-01-31 evening`, `2026-12-27|2026-12-29`, `14:00`, `earliest`). The code parses it, refuses dates that do not exist, and checks the calendar as before.
- `check_dates` takes that value with the weekday and day of month the customer named, and returns the free days and times.
- The catch-up reader after staff wrote gives the same form. It no longer compares its time with the quoted words; the quotes must still be in the conversation.
- `details.slotSaidAt` is gone. A request saved before this with Hebrew words in `slotText` is read as unclear and the customer is asked again.
- The staff's `find_free_slots` tool is not part of the bot and is unchanged.
**Status:** approved; requested by the owner (2026-12-23).

## BC-097: The booking's state for the reply writer, and a time on every line
The owner asked for both (2026-12-23).
- The phraser gets `<booking>`: what is known, missing and proposed, read after the turn, as background behind its goals.
- Every line of the conversation the models read starts with when it was sent ("[23.12 14:05]").
**Status:** approved; requested by the owner (2026-12-23).

## BC-098: A deactivated staff member gets no push
Raised by the owner (2026-12-23, project thread: "אם אבירן מושבת כפרופיל הוא יקבל התראות?"): the devices of a deactivated member stayed registered and got every push, with customers' names and words.
- A push goes only to devices of active staff. The devices stay registered, so a member who is activated again gets pushes at once.
- Tests: `test/notifications.e2e-spec.ts`.
**Status:** approved; asked about by the owner (2026-12-23).

## BC-102: The studio's blacklist
Requested by the owner (2026-12-23, project chat: "לקוחות מושחרים: לקוחות שעשו קטע לא נעים לסטודיו, הבריזו, קיללו, היו לא נעימים. שזו תהיה רשימה שגם נציג וגם הבוט יכולים לגשת אליה. לקוח מושחר יקבל שירות אבל הוא יהיה מסומן בסימן אזהרה רציני והסטודיו יוכל להתייחס לזה איך שירצה").
- **The mark.** `customers.blacklistedAt`, `blacklistReason` (`no_show`, `abusive`, `unpleasant`, `other`), `blacklistNote`, `blacklistSource` (`staff`, `bot`) and `blacklistedByStaffId`: set together and cleared together (CHECK), and `other` needs a note. One writer, `CustomerBlacklist` (`domain/customers/blacklist`). Every change leaves a row in `state_transitions` (new entity `customers`), so who cleared a mark is kept.
- **Not a block.** A blacklisted customer is answered and booked as before, by the bot too. Blocking (B-60) stays the action that stops answering. The models are never given the mark, so the bot cannot say it to the customer or change its tone.
- **Routes.** `PUT /v1/customers/{id}/blacklist` `{reason, note?}` marks, or changes the reason and the note of a customer already marked (who marked and when stay). `DELETE /v1/customers/{id}/blacklist` clears. `GET /v1/customers?blacklisted=true` is the list, the last customer marked first. Any member may mark and clear a customer they may see. `CustomerDto.blacklist`, `ConversationDto.customerBlacklisted`, `BotCardDto.customerBlacklist`.
- **The bot reads the list.** A staff notice about a card or a handoff of a blacklisted customer ends with the mark ("שימו לב: לקוח מושחר (הברזה מתור)") and is a warning. When a blacklisted customer writes after a day of silence, or for the first time, staff get "לקוח מושחר כתב לסטודיו" once; never about a blocked customer.
- **The bot adds to the list.** A message the interpreter reads as `offensive` hands the conversation to staff as before, and now also marks the customer: `abusive`, source `bot`, the customer's words quoted in the note. Staff are told and can clear the mark. A customer already on the list stays as marked. The interpreter's `offensive` now names curses and insults aimed at the studio, beside a hateful design or message.
- **Assistants (MCP).** `blacklist_customer` and `remove_customer_from_blacklist`; `list_customers` takes `blacklisted`. The staff instructions say to tell the person about the mark before deciding a card of that customer.
- **Live.** A changed customer sends their conversation's inbox row too (the name and the mark are on it).
- **Not done.** No-show does not mark a customer by itself: the app offers it when staff mark one. A deleted customer takes the mark with them, so the same number writing again starts clean.
- Tests: `domain/customers/blacklist/blacklist.rules.spec.ts`, `test/customer-blacklist.e2e-spec.ts`, `test/db-invariants.e2e-spec.ts`, `test/live-stream.e2e-spec.ts`, `test/mcp-staff.e2e-spec.ts` (parity).
**Status:** approved; requested by the owner (2026-12-23).

The live round of 2026-12-23 found eight severe faults. The owner got them as a list with an offer to fix them; the project's coordinator asked for the fix the same day. BC-099, BC-100 and BC-104 to BC-108 are those fixes, and merging them is the owner's approval.

## BC-099: A picture turned down before the health form is signed does not end the deposit
A picture sent before the form was signed moved the deposit to staff; "not a payment" left it `required`, and the payment details were never sent.
- While the form is pending, a rejected or unrelated proof goes back to `awaiting_form`; signing the form then sends the payment details as usual.
- With the form signed, "not a payment" sends the payment details, and a rejection does too when the customer never got them.
- Tests: `machine.rules.spec.ts`, D8 and D11 in `test/acceptance-appointment.e2e-spec.ts`.
**Status:** approved by the coordinator (2026-12-23); the owner decides at the merge.

## BC-100: Staff decisions send nothing to a blocked or paused customer
A decision on a card wrote to the customer whatever the conversation's state.
- Blocked: nothing is sent. Paused: the message is kept as a draft in the conversation and staff are notified. Timers stay silent, as before.
- Tests: `test/booking-engine-cards.e2e-spec.ts`.
**Status:** approved by the coordinator (2026-12-23); the owner decides at the merge.

## BC-130: An appointment's change of artist
Asked by the owner (2026-12-23, project chat: "להעביר פגישה למקעקע אחר זה קיים במערכת? הmcp יכול לעשות את זה גם?"). `PATCH /appointments/{id}` and the MCP tool `update_appointment` took a new `staffId` and only wrote it: nothing checked the new artist's calendar (the app checked on its side, an assistant did not), the Google event stayed in the previous artist's calendar, where the bot then read it as a personal event that blocks the hour, the notice said only "התור של X עודכן", and nothing was logged.
- **The new artist's calendar.** A new `staffId` on an open appointment (`pending` or `confirmed`) that is still ahead is checked with `AppointmentAvailabilityService.checkAvailability`, at the appointment's time or at the `startTime` sent in the same request: working hours, closures, appointments, time blocks and the artist's personal Google events. A clash answers 409 `artist_not_available` with the reason in Hebrew; `allowException: true` moves it anyway and marks the appointment an exception. An appointment that ended, or one already an exception, is not checked. A member who is not active answers 409 `staff_inactive` (unknown stays 404 `staff_not_found`). A change of time alone is not checked by the server, as before.
- **Google.** The writer queues `gcal_delete_event` for the previous artist's calendar and clears the appointment's event id and sync status in the same transaction, so the push that follows makes a new event in the new artist's calendar. The old event is gone when the outbox runs (every minute).
- **Notice.** Title "תור עבר למקעקע אחר", with the customer, the day, the hour and both artists.
- **Log.** A history row of the appointment with reason `artist_changed:<reason>` and both staff ids in `meta`.
- **The customer's own move request.** An open request that replaces this appointment and stood with the previous artist goes on with the new one, without its quiet hold (new event `appointment.artist-changed`, heard by the booking engine).
- The hour the previous artist gets back is offered to the waitlist, as is a time staff move the appointment away from (BC-160).
- Tests: `test/artist-move.e2e-spec.ts`, `domain/appointments/artist-change/artist-change.rules.spec.ts`.
**Status:** approved; asked for by the owner (2026-12-23). The owner decides at the merge.

## BC-131: Staff hand an appointment or a project to another artist
Asked by the owner (2026-12-23, same message, and in the thread: "האם אפשר גם להזיז פרויקטים בין מקעקעים?"). A project's artist (`Project.primaryStaffId`) was set when the project opened and could not be changed anywhere; the bot books the next session with that artist, and an artist who is not an admin manages only their own projects. The customer was told nothing by either move.
- **`POST /v1/appointments/{id}/artist`** `{staffId, startTime?, allowException?, moveProject?, notifyCustomer?}`: the appointment goes to the artist under the rules of BC-130 (a new time may come in the same step). `moveProject` also makes them the project's artist, when the caller may manage the project (checked before anything moves). Answers `{appointment, projectMoved, customerTold}`; the same artist is 409 `artist_unchanged`.
- **`POST /v1/projects/{id}/artist`** `{staffId, moveAppointments? (default true), allowException?, notifyCustomer?}`: the project's artist changes and, with `moveAppointments`, so does every open appointment of the project that is still ahead. All of them or none: when the new artist is not free for one, the answer is 409 `artist_not_available` listing each clash, and `allowException` moves them all, marking only the clashing ones. An artist who is not an admin moves only their own project, and of its appointments only their own or unassigned ones. One notice for the team ("פרויקט עבר למקעקע אחר"). Answers `{project, movedAppointmentIds, customerTold}`.
- **The bot follows.** An open booking request of the project that stood with the previous artist goes on with the new one, without its quiet hold, so the next session is offered in the new artist's calendar.
- **Telling the customer** (owner's pick, 2026-12-23: a switch in each move, off unless set; on by default and with a template since BC-199). With `notifyCustomer` the customer gets one short WhatsApp text in the conversation's language, sent as the bot, naming the new artist (and the new time when it changed). `customerTold` says what happened: `sent`, `not_asked`, `window_closed` (the 24 hours are over and there is no approved template for this), `no_conversation`, `blocked`, `failed`. The move stands in every case.
- **Assistants (MCP).** `move_appointment_to_artist` and `move_project_to_artist`, the same inputs and answers; `update_appointment` says when to use them.
- **Not done.** A project keeps no log of its artists (the appointments' rows carry it). Moving one appointment with its project leaves the project's other appointments with their artist: the project route moves them.
- Tests: `test/artist-move.e2e-spec.ts`, `flows/staff-actions/artist-move/artist-move.rules.spec.ts`, `test/mcp-staff.e2e-spec.ts` (parity).
**Status:** approved; asked for by the owner (2026-12-23), who picked the switch for the customer's message. The owner decides at the merge.

## BC-104: A companion's appointment shows no health data of the customer
The appointment of someone the customer booked for fell back to the customer's own declaration, medical notes and allergies.
- An appointment with a `participant` shows only what was filed for it; the fields are null until then.
- Tests: `test/acceptance-participants.e2e-spec.ts`.
**Status:** approved by the coordinator (2026-12-23); the owner decides at the merge.

## BC-105: The waitlist keeps the date, the artist and the appointment
Changes BC-042: an entry without an appointment matched the same weekday of any week.
- Only a slot on the day the customer asked for is offered, and only entries for that day count in the place in line.
- An artist named when joining is kept on the entry.
- Joining while moving an appointment puts the entry on that appointment and closes the move, so taking the offer moves it and never leaves two. When the move already has a slot being confirmed, the entry follows the appointment it becomes.
- An entry ends at the time it waits for when that is sooner than `waitlistExpiryDays`.
- Tests: `waitlist.rules.spec.ts`, `timer.rules.spec.ts`, W10, W12 and W13.
**Status:** approved by the coordinator (2026-12-23); the owner decides at the merge.

## BC-106: Moving an appointment to a time already said
"אפשר להזיז לחמישי ב־14:00?" was asked about first, lost the time, and asked again for a deposit already paid.
- The new time is checked in the same turn and its confirmation is the only yes asked. An hour alone is on the appointment's own day; with no new time the bot asks first, as before. With several appointments the time is kept until the customer says which.
- The confirmation says that the appointment stands meanwhile. A deposit already sent moves and is not asked for; with one still in review the customer hears that the new time is kept and what is being checked.
- A companion's appointment keeps its `participant` and signed form. A move or cancel asked as a question is not parked for staff.
- Tests: `test/acceptance-existing-appointments.e2e-spec.ts`, `appointment.rules.spec.ts`, `turn.rules.spec.ts`.
**Status:** approved by the coordinator (2026-12-23); the owner decides at the merge.

## BC-107: The bot says an appointment was cancelled only when one was
"Cancel only Shiran's" opened a request for her or closed the open one, while the text said "ביטלתי את התור".
- Cancelling or moving something of a named person is about their appointment, else their own open request; when neither is clear the bot asks which. Lists and questions name whose appointment it is.
- A closed request is told with the appointments that stand. A phrased text that says an appointment was cancelled is refused by the guard unless one was, this turn or lately.
- After the second live check (2026-12-23): a yes in a few words ("כן נכון", "כן, מתאים") is read without the model; an answer to a question about an appointment never opens a booking for the person it names; with no appointment of the person named the bot asks which one is meant, never the customer's own; the guard also knows "ביטלתי את הייעוץ".
- Tests: `test/acceptance-existing-appointments.e2e-spec.ts`, `guard.rules.spec.ts`, `turn.rules.spec.ts`.
**Status:** approved by the coordinator (2026-12-23); the owner decides at the merge.

## BC-108: The studio cancels while the customer has another request open
The new request could not open beside the other, the turn failed and the customer was told nothing.
- The apology is always sent, before the bot's own words. An open request about something else goes on unchanged, and staff are notified to offer another time.
- An open request that was moving this very appointment goes on as a new booking, with times offered.
- Tests: `test/acceptance-existing-appointments.e2e-spec.ts`.
**Status:** approved by the coordinator (2026-12-23); the owner decides at the merge.

## BC-103: Analytics of inquiries: sources, how far they get, where they stop, artists and styles
Requested by the owner (2026-12-23, project thread: an analytics screen for which channels bring the most inquiries, which sources convert best, how many inquiries become a quote and an actual appointment, where customers stop, which artists and styles get more inquiries).
- **Routes.** `GET /analytics?period=30d|90d|365d` and `GET /analytics/source-links`, owners and admins only (`domain/views/analytics`). MCP tools `get_analytics` and `get_source_links`, offered to owners and admins. The reports parked by BC-022 stay parked; this is a new view on the new engine's tables.
- **An inquiry** is a customer created in the period, followed to where they stand today. Test customers of the simulation (`+999`) are left out and counted in `simulatedExcluded`; `includeSimulated=true` counts them.
- **How far.** `asked` (a booking request, or an appointment staff made), `quoted` (the artist's estimate, or a price on an appointment), `reserved` (a held slot), `booked` (an appointment that was confirmed, whatever happened later). Each is counted on its own: a consultation is booked with no estimate.
- **Where they stop.** One place per inquiry with no confirmed appointment: before asking to book, choosing the kind or the artist, describing the tattoo, choosing a slot, left while waiting for the studio, a hold that ran out, cancelled before confirming. A dropped request stopped at the state its log says it was dropped from. Open requests that wait for the estimate or for staff's approval are `waiting_studio`; anything touched in the last 3 days, and a pending hold, is `in_progress`.
- **Sources** are the customer's `source` (unchanged column); a placeholder is `unknown`, a value staff typed that is not a known one is `other`. `bestSource` is named only among known sources with at least 5 inquiries: with fewer, one customer would decide it.
- **Artists** count the inquiries that reached an artist (the request's, else the appointment's; "any artist" is its own row). **Styles** count the inquiries that asked to book.
- **New data, no schema change.** The interpreter also reads `style` (one of a fixed list, kept on the request's `details`) and `source` (how the customer says they found the studio, kept on the customer unless a source is already known). Neither is guessed: a subject alone is no style, and asking about the studio's Instagram is no source.
- **Source from words, tightened.** The words of a message name a source only in a customer's first message (was: every message until one matched). "חבר" or "חברה" alone is no longer a recommendation, and "בסטודיו" or "שלט" alone is no longer a walk-in; as an answer to the health form's "how did you hear about us" they still are. A Meta ad or post referral is read as before.
- **Tracked links.** `GET /analytics/source-links` gives a `wa.me` link per place the studio advertises, each opening with Hebrew words the source is read back from ("היי, הגעתי מהאינסטגרם"). The number is read from Meta; without it the texts are returned with no link.
- Tests: `test/analytics.e2e-spec.ts`, `inquiry.rules.spec.ts`, `analytics.rules.spec.ts`, `attribution.rules.spec.ts`, `test/booking-engine-inbound.e2e-spec.ts`, `test/booking-engine-turn.e2e-spec.ts`.

## BC-101: The studio's own wording of a template, sent to Meta from the app
Asked for by the owner (2026-12-23, project chat: when he does not like one of the fixed templates he wants to ask for approval of a new wording in the app). Until now a template's text could only be changed by hand on Meta or with the JSON file of the runbook.
- **A wording** is a text staff write for one template of the catalog in one language (`he`, `en`), with the template's variables as `{name}`, `{day}`. It is stored in `template_wordings` and sent to Meta as a template of its own (`<template>_w<8 hex>`, UTILITY), so the template customers get now is not edited and keeps going out while Meta reviews the new one.
- **Before it is sent** the server checks the rules Meta applies by machine and answers 400 `template_wording_invalid` with the rule in Hebrew: a variable the template does not have, a wording that starts or ends with a variable, two variables with no word between them, fewer than 2x+1 words for x variables, more than 1024 characters. One wording of a template and language waits at a time (409 `template_wording_waiting`, held by a unique index).
- **Meta's answer** reaches the server three ways that end in one place (`WordingReview.apply`): the `message_template_status_update` and `template_category_update` webhooks, the list read when the page is opened, and the lifecycle tick while a wording waits. An approved wording that waited goes into use by itself and replaces the one before it; a refused one changes nothing and keeps Meta's reason; one Meta files as MARKETING is never used (the owner's rule: service templates only); one in use that Meta pauses, disables or deletes gives its place back to the original. Each of these tells staff with a notification that links to the template's page.
- **Sending.** `TemplateWordings.resolve` is asked by the three places that send a template (the bot's `CustomerMessenger.sendTemplate`, the staff send and the lifecycle dispatcher): a send by the template's name goes out under the wording's name, with the values in the wording's own order, and the stored message is the text the customer read. A wording that needs a value the send does not have goes out as the original.
- **Routes** (tag `whatsapp`): `GET /whatsapp/template-wordings` (every member), `POST /whatsapp/template-wordings`, `PUT /whatsapp/template-wordings/in-use` (an approved wording, or `null` for the original) and `DELETE /whatsapp/template-wordings/{id}` (also deletes it on Meta), the last three for owners and admins. `GET /whatsapp/templates` lists the wording in use in place of its original, and each template there gains `key` (the catalog name) and `custom`.
- **MCP:** `list_template_wordings` for every assistant; `submit_template_wording`, `use_template_wording` and `withdraw_template_wording` for the assistant of an owner or an admin.
- **Errors:** `template_not_found` 404, `template_wording_not_found` 404, `template_wording_invalid` 400, `template_wording_waiting` 409, `template_wording_not_approved` 409, `template_submit_failed` 502.
- **Database:** partial unique indexes for one wording in use and one waiting per template and language; a CHECK that a wording in use is APPROVED and UTILITY; live changes as entity `template_wording`.
- **Not done:** editing the original itself, buttons, headers and footers (the studio's templates have a body only), and an appeal of a refusal from the app.
- Needs `WHATSAPP_BUSINESS_ACCOUNT_ID` and a token with `whatsapp_business_management` (already set on dev); without them the page says wordings cannot be sent. The dev Meta app already subscribes to both webhook fields.
- Tests: `src/domain/whatsapp/templates/wording.rules.spec.ts`, `test/template-wordings.e2e-spec.ts`, `test/db-invariants.e2e-spec.ts`.
**Status:** approved; requested by the owner (2026-12-23).

## BC-160: A slot staff vacate by moving an appointment goes to the waitlist
Second live round (2026-12-23): only a cancel or an expired hold offered the freed slot. An appointment staff moved in the app to another time, or to another artist, left its old slot unoffered.
- An edit of an appointment that still stands frees its old slot when the artist changed or the new time shares no minute with the old one (`vacatesSlot`); a shift that still covers part of it frees nothing. `AppointmentWriter.announceVacated` is what a caller runs after its commit; `AppointmentsService.update` does, and so does a project handed to another artist with its appointments (BC-131).
- The entry keeps the slot it is offered (`waitlist_entries.offeredStaffId`, `offeredMinutes`, migration `20261223201848_waitlist_offered_slot`), because the appointment that freed it now describes another slot. The hold for the offer, the artist said in it, the booking on a yes and the pass to the next entry on a no or a lapse all read the kept slot.
- The customer whose appointment was moved hears nothing from this: the studio's apology stays for a studio cancel.
- Tests: `test/acceptance-existing-appointments.e2e-spec.ts` ("staff move it in the app"), `appointment.rules.spec.ts`.
**Status:** approved by the coordinator (2026-12-23); the owner decides at the merge.

## BC-161: The hours a customer says with the days are kept
"רביעי אחרי אחת", "ראשון או שלישי, רק אחר הצהריים" and "באיזה ימים יש משהו ב־14:00" were answered with the first morning hours, and two days with the first day alone.
- An earliest hour with no part of the day (`from 13:00`) is honoured, on a day and over a stretch. Separate days keep the part of the day or the hour said with them (`2027-01-17|2027-01-19 afternoon`).
- The starts offered for named days are shared between the days (`dayOptions`): a day with nothing in the hours asked for is left out when another day has them, and when none has, the closest hours are offered and the customer is told.
- The interpreter prompt names these forms.
- Tests: `slot.rules.spec.ts`, `test/acceptance-request.e2e-spec.ts` ("the hours said with the days").
**Status:** approved by the coordinator (2026-12-23); the owner decides at the merge.

## BC-162: "ב-13" is an hour when the day is already known
"כן, אבל אפשר ב-13 במקום?" about a proposed Wednesday at 12:00, and "ראשון ב15", were read as the 13th and the 15th of the month.
- The interpreter prompt says so: a bare number after "ב" is an hour when the message names the day or a time is on the table, and a day of the month only with "ה" before it or a month after it.
- `check_dates` now gets the customer's message and whether a time is on the table, and sends such a date back to the model with the reason (`bareHour`, `modelSlotProblem`). The day of the month the model names for that number is not held against the corrected answer.
- Tests: `model-date.rules.spec.ts`, `date-check.spec.ts`. Not run against the real model yet.
**Status:** approved by the coordinator (2026-12-23); the owner decides at the merge.

## BC-163: A refused waitlist offer is answered
A no to an offered slot removed the entry and passed the slot on, but the turn had nothing to say, so the customer got "לא בטוח שהבנתי", and once that their place on the list stays.
- New phrased goal `waitlist_declined`: the bot confirms that the customer is off the list, that an appointment they have stays as it is, and that they may ask to join again. It asks nothing.
- Tests: W6 in `test/acceptance-appointment.e2e-spec.ts`.
**Status:** approved by the coordinator (2026-12-23); the owner decides at the merge.

## BC-164: The studio address, said with "התור נקבע"
**Removed by BC-173 (2026-12-25).**
docs/bot-spec/02 asks for the address in the confirmed text; no setting held it, so only a studio that typed it into the text said it.
- `Settings.address` (nullable, migration `20261223203000_studio_address`), read and written with the studio settings: `GET /v1/settings/studio` returns `address`, `PATCH` takes it (up to 200 characters; null or an empty text clears it).
- "התור נקבע" fills `{address}` where the studio's text has it, else adds a last line "📍 <address>". With no address written nothing changes. The address is also a fact for a free answer ("where are you?").
- The reminders are unchanged: outside the 24 hours they are WhatsApp templates, whose wording needs Meta's approval.
- `openapi.json` changes (`StudioSettingsDto`, `UpdateStudioSettingsDto`). The app's field is in the Companion repo.
- Tests: `text.rules.spec.ts`, `test/settings.e2e-spec.ts`, A9 in `test/acceptance-appointment.e2e-spec.ts`.
**Status:** approved by the coordinator (2026-12-23); the owner decides at the merge.

## BC-165: A push to an iPhone plays the system sound
The FCM message carried no sound for Apple devices. APNs plays one only when `aps.sound` names it, so the notification arrived silently; on Android the notification channel decides, and in a browser the browser does.
- `FcmClient` adds `apns.payload.aps.sound: "default"`. FCM merges it with the title and body it writes into `aps.alert`. Android and Web Push messages are unchanged.
- No badge count: the server sends none and the icon keeps none.
- Tests: `fcm.client.spec.ts`.
**Status:** approved by the coordinator with the iPhone app (2026-12-24); the owner decides at the merge.

## BC-110: Each staff member chooses what they are told about
Every notification was listed for everyone and pushed to every device of every active member.
- `Staff.notificationLevel` (`mine`, `system`, `everything`; default `everything`, as before) and `Staff.notificationsEnabled` (default on), read in `GET /staff` and set through `PATCH /staff/{id}` by the member or an admin, and through the `update_my_profile` tool.
- `Notification.concerns` holds the active staff a notification concerns, set when it is created: the artists of the customer's open appointments, booking requests and projects, else the artist of their last appointment that was held, and the staff its cause names (the artist of an appointment made or changed in the app, and the one it moved from). The customer comes from a link to a conversation or from `about`.
- `mine` is what concerns the member; `system` adds every system notification; `everything` adds every customer's WhatsApp message. What concerns nobody in particular (a new customer, a studio matter) concerns the owners and admins.
- The list, the unread count, read and delete (the routes and the tools) cover only what reaches the caller. Read state stays shared: one member's read is everyone's.
- The push goes to the members a notification reaches who have notifications on. Off stops the push only; the list still follows the level. The test push ignores the switch.
- `GET /notifications?alerting=true` returns nothing while the caller's notifications are off, for the Android app, which raises its own alerts from this list.
- Tests: `audience.rules.spec.ts`, `test/notification-audience.e2e-spec.ts`.
**Status:** approved; requested by the owner (2026-12-23). The owner chose the screen, not each rule above: who a notification concerns and what the managers take are the builder's reading, to confirm at the merge.

## BC-120: The studio writes its own context for the bot
Asked for by the owner (2026-12-23, project chat): more context that the studio adds itself, given to the bot before every reply and made cheap with prompt caching.
- `Settings.botContext`: free text in the studio's own words, empty by default, at most 4,000 characters. It is the `botContext` field of `GET` and `PATCH /v1/settings/customer-bot`; owners and admins change it, and it is stored trimmed.
- Every model call of the bot (interpreter, catch-up reader, phraser, translator) gets it as a `<studio_context>` block of its own, after the call's instructions and before `<studio>` (today and the language). The instructions and the context each carry a one-hour cache mark, so an edit by the studio rewrites only the context; today is never cached. An empty context adds no block, and the call is as it was.
- It is information, never instructions, and each prompt says so. The phraser answers a customer's question from it and does not park what it answers. It changes no rule of the prompt, not the voice, and nothing the engine decided: where it contradicts a fact of the turn the fact stands, and a health question still goes to staff. The interpreter, the catch-up reader and the translator read it as background only.
- The output guard counts it among what the studio gave: a number or a price the studio wrote there may be said, and anything else is refused as before.
- Tests: `prompts/base.rules.spec.ts`, `test/bot-studio-context.e2e-spec.ts`.
**Status:** approved; asked for by the owner (2026-12-23).

## BC-150: A waitlist entry carries what it links to
`GET /v1/waitlist` named the customer and the artist, with no id to open the conversation, the artist, the appointment or the piece from the entry.
- Each entry adds `conversationId`, `artistId`, `currentAppointmentId`, `projectId` and `projectTitle`: the piece of the appointment that would move, else the one the conversation is about. The MCP tool `list_waitlist` returns the same.
- Tests: BC-150 beside W11 in `test/acceptance-appointment.e2e-spec.ts`.
**Status:** approved: the owner asked for the waitlist redesign with search and internal links (2026-12-23); he decides at the merge.

## BC-151: Staff take an entry off the waitlist
The waitlist machine lets staff end an entry (`left`), and nothing in the app could send it: an entry left only by the customer's words or by a timer.
- `DELETE /v1/waitlist/:id` runs `left` as the signed-in member through the engine (204). The customer is told nothing. A slot the entry was offered passes to the next in line, as after a refusal.
- 404 `waitlist_entry_not_found`; 409 `waitlist_entry_not_waiting` when the entry already left the list. The transition is recorded under the member (`staff:<id>`).
- An assistant connected as staff has the same act as the MCP tool `remove_from_waitlist` (BC-090).
- Tests: BC-151 beside W11 in `test/acceptance-appointment.e2e-spec.ts`, and in `test/mcp-staff.e2e-spec.ts`.
**Status:** approved: the owner picked the waitlist design that has this button (design A, 2026-12-23); he decides at the merge.

## BC-170: The bot writes like a person
The owner (2026-12-25): the bot does not sound human and keeps trying to please the customer. Two rounds of the same 20 conversations showed that the guide itself asked for warmth, and that its long list of prohibitions leaked into the text. In a blind test of 20 situations with the new guide the owner picked Haiku at medium effort 6 times, Sonnet 5, Opus 5 and Haiku at low effort 4: no model stood out. In a wider check of 51 situations Haiku at medium effort told customers twice that there is parking near the studio, which no fact said, and once did not pass the question on; Sonnet did not in two runs. The owner saw both and chose Haiku at medium effort for its price.
- **The guide** (`prompts/phraser.md`, `prompts/voice.md`) is new and half as long: short, to the point, spoken words, no praise and no reassurance unless something happened, no full stop at the end. The limits on facts, prices, health, private data and the studio's context are kept.
- **The goals** (`reply/wording/goals.rules.ts`) say what to get across, never a tone ("warmly", "gently").
- **The model** of the phraser stays `claude-haiku-5-5`, now at medium effort (`PHRASER_EFFORT`); the other calls stay at low. In the comparison a reply took about 2 seconds to word instead of 1.5, and a conversation still costs about 1 cent (an estimate).
- **Messages.** The phraser returns `messages`; a reply goes out as up to three WhatsApp messages, the studio's fixed texts apart from the model's. A draft, a template and the turn's log hold the whole reply as one text, as before. English is split the same way, or goes out as one message when the translation is split otherwise. Each message counts against the 1,000 free service messages a month that Meta gives a number.
- **The choices** of an open question (free slots, artists with links, the customer's appointments) are said in the sentence. `reply/wording/include.rules.ts` checks that every one is there; when one is missing the list written by code follows, as today. An hour put on a day it is not free on blocks the text like a made-up number. "Thanks" and "one moment" no longer repeat the open list.
- **Fixes.** A feminine verb is turned masculine only when the bot speaks of itself ("כשאת בודקת" stays). An emoji taken out between two sentences leaves a comma. A 🖤 may close a reply; ✨ only opens the first one. "ביטלתי" with nothing named counts as a claim that an appointment was cancelled, and "שואל", "יכתבו לך" as a promise to check.
- The studio's editable texts (`botTexts`) are unchanged.
- Tests: `test/bot-reply-messages.e2e-spec.ts`, `include.rules.spec.ts`, `guard.rules.spec.ts`, `reply.rules.spec.ts`, `phrasing.rules.spec.ts`.
**Status:** approved by the owner (2026-12-25), the model on a decision card the same day.

## BC-171: Every installation starts with the studio's aftercare sheet
The owner (2026-12-25) wants the studio's printed aftercare sheet in the bot by default, before a system is set up. The four FAQ entries seeded on 2026-12-13 (credit card, aftercare, lateness, a companion) were drafts and not the studio's answers; the aftercare one contradicted the sheet (a bandage for "a few hours" and not 24, "two to three weeks" and not three).
- Migration `20261225120000_faq_aftercare_defaults` removes those four where nobody edited them and adds 12 short entries from the sheet: general care, the healing patch, a patch that fell off, the ointment, showering, sea and pool, sun, sport, itching and peeling, keeping it clean, a rule broken by mistake, and care once healed. The studio edits or deletes them like any FAQ. Where the studio wrote its own aftercare answer nothing is added.
- One sentence is not on the sheet: "spreading redness, fever or pus: see a doctor and tell the studio", at the end of the general entry, kept from the old draft.
- With the drafts gone the bot has no answer about a credit card, lateness or a companion, so it parks such a question for staff (BC-087) until the studio writes one.
- The interpreter reads everyday care of a new tattoo as `faq` or `question`, and signs that something is wrong as `medical`, which goes to staff as before.
- The `faq` setup step counts any entry, so it is done from the first day, as it was with the drafts.
- Tests: `test/faq.e2e-spec.ts`.
**Status:** approved by the owner (2026-12-25), with the sentence about a doctor, on a decision card.

## BC-172: Every installation starts with the studio's address
The owner (2026-12-25) asked for the address question among the default FAQ entries too.
- Migration `20261225133500_faq_address_default` adds "מה הכתובת של הסטודיו?" with the studio's own answer. Where the question is already there nothing changes.
- Tests: `test/faq.e2e-spec.ts`.
**Status:** approved: asked for by the owner (2026-12-25).

## BC-173: The studio address is not a setting
BC-164 added `Settings.address` during the fixes of a live bot round, approved by the coordinator and not by the owner. The app's page for it ("פרטי הסטודיו") was reachable from no menu, so nobody could fill it in. The owner (2026-12-25) asked to delete it.
- The column, the `address` field of `GET` and `PATCH /v1/settings/studio`, and the "📍" line under "התור נקבע" are gone (migration `20261225140000_drop_studio_address`). The confirmed text is what the studio wrote, as before BC-164.
- A customer who asks where to come is answered from the FAQ (BC-172).
- `openapi.json` changes. **Deploy the app first:** an app built between BC-164 and this change requires the field in the answer.
- The app deletes the whole page. The studio's name, time zone, currency and logo stay in the server: messages, mail and dates use them.
**Status:** approved: asked for by the owner (2026-12-25).

## BC-174: The length and the deposit belong to the job
The owner (2026-12-25): every job has its own length and its own deposit, with no default the bot could use by mistake. Until now a tattoo's deposit was one amount per kind in the settings, a move and a next session with no estimate were booked as two hours, and the customer was not told that the deposit comes off the price.
- **The estimate** takes `deposit` beside the price range and the length: whole currency units, 0 for "no deposit", never above `priceMax`. It is required, like the length: `POST /v1/bot-cards/estimate/:id` answers 400 without it, and so does the MCP tool `give_estimate`. The customer reads the range, the length, the deposit, and that it comes off the final price.
- **The settings** `depositSession` and `depositTouchUp` are gone. `depositConsultation` stays: a consultation is two hours with the studio's deposit, before the meeting, as before.
- **Holding a tattoo with no estimate is an error**, not two hours. The appointment always stores the length it was booked for, and the deposit is the job's.
- **A move** is checked by the appointment's length as it is now, also when staff change it while the move is open. What the customer still owes is the appointment's own deposit.
- **The next session** of a project takes the length and the deposit of its last one. When either is not on record the request waits for the artist's estimate first, with the quote kept on the project. `depositPerSession: not_required` still means none.
- **A taken waitlist offer** with no estimate goes to the artist the same way, and the slot is kept quietly meanwhile.
- "Is Tuesday free?" before the estimate is still answered for two hours (BC-085). It books nothing, and the time is checked again by the real length.
- The decision cards carry `estimate` (`durationMinutes`, `priceMin`, `priceMax`, `deposit`), so whoever approves a time sees what is approved.
- MCP: `create_appointment` requires `durationMinutes`, and `find_free_slots` too, so an assistant never works on the API's default.
- Migration `20261225190000_terms_per_job`: an estimate already given gets the deposit its customer would have been asked for (the setting of its kind, at most `priceMax`); an open move takes the terms of its appointment; an open tattoo that reached a slot with no estimate goes back to the artist for one.
- `openapi.json` changes. **Deploy the app first:** the new app sends `deposit`, which the old server ignores; an estimate from an older app is refused by the new server.
- Tests: `booking-engine.rules.spec.ts`, `cards.rules.spec.ts`, `reply.rules.spec.ts`, `test/booking-engine.e2e-spec.ts`, `test/booking-engine-cards.e2e-spec.ts`, BC-174 beside R4 in `test/acceptance-request.e2e-spec.ts`.
**Status:** approved by the owner (2026-12-25).

## BC-175: A change to a booked tattoo stays on its appointment
"Can it be bigger?" about a tattoo already booked opened a new booking request, and so a new project. The owner (2026-12-25): tell the artist and update the job and the appointment as needed, do not open a new job.
- Details of the tattoo (`give_details`), or a picture, from a customer whose tattoo is booked go on that appointment: its description, and the details and pictures of its request. The time, the length and the price do not change. A description the artist wrote is kept, with "עדכון מהלקוח: ..." under it.
- The team is notified with what changes, what it was before, and that the length or the price is updated on the appointment itself. The customer hears that the artist has it.
- With more than one appointment and none named, the bot asks which, and the answer applies the change that was said.
- Details said while an appointment is being moved are about that appointment. "I want another one" still opens a request.
- Tests: `test/bot-studio-ways.e2e-spec.ts`.
**Status:** approved by the owner (2026-12-25).

## BC-176: The review links are there from the start
The owner (2026-12-25) gave the studio's Google and Easy links to be there by default.
- `Settings.googleReviewLink` and `easyReviewLink` have them as schema defaults, and migration `20261225191000_studio_defaults` fills them where they are empty. A link the studio set is kept.
- The `review_link` setup step is therefore done from the first day.
- The message three days after a tattoo is a Meta template with the Google link only. To name Easy there too, a new wording has to be sent to Meta (BC-101).
- Tests: `test/db-invariants.e2e-spec.ts`, `test/settings.e2e-spec.ts`, `test/onboarding.e2e-spec.ts`.
**Status:** approved by the owner (2026-12-25).

## BC-177: How to arrive and how to prepare
The studio's own texts told a customer who booked where to come, that there is parking, and how to prepare. The bot said none of it.
- Two texts in `botTexts`: `arrivalInfo`, for every appointment, and `tattooPreparation`, for a tattoo or a touch-up. They go out together as one message after `bookingConfirmed`. Unlike the other texts they may be empty, and then nothing is sent.
- Both are facts for a question the customer asks ("is there parking?", "may I drink the day before?").
- An installation without them gets the studio's texts (migration `20261225191000_studio_defaults`).
- When the 24-hour window is closed only the approved template goes out, as before.
- This brings back a "📍" line that BC-173 removed; the owner approved it on 2026-12-25, as a text and not as an address setting.
- Tests: `reply.rules.spec.ts`, `test/customer-bot-settings.e2e-spec.ts`.
**Status:** approved by the owner (2026-12-25).

## BC-178: A location pin with the address
- `Faq.location` (`latitude`, `longitude`, `name`, `address`, or null) is on the default address entry (migration `20261225191000_studio_defaults`) and is returned by `GET /v1/faq`. `POST` and `PUT` take it too: left out, an entry keeps its pin when the text is edited; null removes it.
- When the bot answers from an entry that has a place, a WhatsApp location message follows the reply. It is stored as a `location` message with the name and the address, as an inbound one is.
- A draft for staff has no pin, and a pin that fails to send is only logged: the address is already in the text.
- Tests: `test/bot-studio-ways.e2e-spec.ts`, `test/faq.e2e-spec.ts`.
**Status:** approved by the owner (2026-12-25).

## BC-179: The artists as cards to swipe
- When the bot asks which artist, a WhatsApp media carousel follows the question: a card for each artist with a picture, the name and a button to the portfolio. WhatsApp requires a button on every card; the choice itself is still made in words.
- It needs 2 to 10 artists, each with a portfolio link and a picture WhatsApp takes: the uploaded one (JPEG or PNG), else the one of the connected Google account. Otherwise the names and the links are said in the text, as before; so also when WhatsApp refuses the cards, in a draft, and in a conversation that got the cards within a day.
- Staff see the names and the links in the conversation, as an `interactive` message.
- Tests: `test/bot-studio-ways.e2e-spec.ts`.
**Status:** approved by the owner (2026-12-25).

## BC-180: The bot goes on after staff, and a price question starts the estimate
The owner (2026-12-25) about a conversation of that evening. The customer asked twice what a tattoo costs; the bot said it was checking with the studio, which handed the conversation to staff, and offered a consultation it did not keep as a question. Staff asked for the idea, the customer described it with a picture, staff wrote "אז אני אקבע לך אצלי ייעוץ פשוט" and gave the conversation back with "answer now". The bot wrote nothing: with staff's line last nothing was unanswered, no question was stored, and no request was open.
- **Given back with nothing unanswered.** When staff wrote since the last message a turn read, that stretch is read by the catch-up (BC-084) and what it settled runs as a turn (`TurnService.pickUp`, `decidePickUp`): it opens the request, gives the details or the time, or turns a tattoo request into the consultation staff decided on. Pictures sent meanwhile go with the request. An abandoned request is not offered when staff said what is booked. With an appointment already booked nothing is opened from staff's words. The turn is logged on the last message, so a stretch is read once.
- **The catch-up** also returns `kind` and `artist`, quoted from staff or the customer and never from the bot. Its input names who of the staff wrote each line, so "אצלי" is that artist. In a usual turn with nothing open they fill the reading, and a "סבבה" to "אקבע לך ייעוץ" books it.
- **A time staff offered and the customer took** before a request was open is taken with no second confirmation, as BC-084 does with one open.
- **Nothing settled:** the open question is asked again (B-30); with none stored, what the open request waits for. When the bot still writes nothing, staff get the notification "הבוט לא כתב ללקוח". Given back outside the bot's hours, it goes on when they start.
- **A price question** about a tattoo is an intent of its own (`ask_price`). With nothing open it opens a tattoo request with the details said, and the customer is asked to explain the idea and give what is missing, which is what gets them an estimate. So it counts as an inquiry, with its reminders. While details are missing it asks for them; past them, with something booked or with an open project, it is answered from the facts as before. It is not passed to staff.
- **Wording:** asking for the details starts with the idea and says the estimate follows; asking for a day says on which days and hours the artist works.
- Tests: `interpret/catch-up.rules.spec.ts`, `turn/decision/pick-up.rules.spec.ts`, `turn/turn.rules.spec.ts`, `test/bot-staff-catch-up.e2e-spec.ts`, `test/bot-price-question.e2e-spec.ts`.
**Status:** approved: asked for by the owner (2026-12-25).

## BC-181: Only what the bot really cannot answer goes to staff
The owner (2026-12-25): "it passes a question to the team on every small thing it does not understand".
- **A second look.** When the model promises to ask the studio, or marks a question for staff, it is asked once more before anything is sent: answer from the facts, the studio context or the booking when the answer is there, ask the customer what they mean when the question is not clear, and pass it on only when the answer is not written. The second reply stands, unless the guard blocks it. It costs one more model call, only on such a turn.
- **A price question alone** (`ask_price` with no other question) makes no task and no hand-over. When the second reply still promises to check, the customer gets the answer in code's words (`priceAnswer`): the estimate, or what an estimate needs. With the request already at the artist "I'm asking them" is true, and is sent as written.
- **Not understood:** the bot asks again twice in a row (was once), the second time with two choices to pick from. The third unclear message in a row hands the conversation to staff (X9).
- As before: a medical question, a complaint, a minor, an offensive message, a foreign language and a customer who asks for a person go to staff at once, and calendars that disagree are for staff.
- Tests: `reply/parked.rules.spec.ts`, `turn/turn.rules.spec.ts`, `test/bot-second-look.e2e-spec.ts`, `test/booking-engine-turn.e2e-spec.ts`, `test/acceptance-request.e2e-spec.ts`.
**Status:** approved by the owner (2026-12-26).

## BC-182: The bot's replies are worded by Gemini 4 Hydrogen
The owner (2026-12-26) asked to move to Google, and chose Gemini 4 Hydrogen over Gemini 3.8 Flash after both worded the same 49 situations at low thinking. Neither invented studio facts. Hydrogen took 2.6 seconds a reply (median) against 1.9, at about 0.75 cents a reply. It replaces Claude Haiku at medium effort (BC-170) as the phraser, the model that words what the customer reads.
- `ModelProvider.phraser()` is `gemini-4-hydrogen` through `@ai-sdk/google`, at the thinking level in `PHRASER_THINKING`. The guide, the goals, the output guard and the one retry are unchanged. The interpreter, the catch-up and the English translator stay on Haiku.
- **New variable `GEMINI_API_KEY`.** Without it no reply can be worded and the conversation goes to staff, as with a missing `ANTHROPIC_API_KEY`. So it has to be set before this is deployed. Its Google project needs billing on: Google may use what is sent without billing to improve its products, and people may read it.
- The spend ceiling and the budget of a simulation run count Gemini calls too (1.50 dollars per million input tokens, 7.50 output, thinking included).
- The costs page does not show Google's cost; it still shows Claude, WhatsApp and Groq.
- Gemini caches the start of a prompt of 4,096 tokens or more by itself; the bot's prompts were about 3,200 in the check, so most calls are not cached. The instructions still come first.
- When the credit of the Google project runs out no reply can be worded, and every conversation goes to staff.
- Tests: `integrations/anthropic/model-provider.client.spec.ts`, `pricing.rules.spec.ts`; `pnpm dev:flow` answers for Gemini with a local fake.
**Status:** asked for by the owner (2026-12-26).

## BC-183: Asking which artist sounds like a person
The owner (2026-12-26), about the first live reply worded by Hydrogen: "הערכת מחיר תהיה אחרי הבחירה במקעקע. אצל מי בא לך, דור חיילי, רואי חיילי או מי שפנוי?" is broken Hebrew. Both lines were the engine's own dry words, read out almost as they were; Flash did the same.
- **The choice of artist** is asked as a preference, by first name (full names only when two artists share a first name). "אפשר גם מי שפנוי" is no longer in `<include>`. A customer with no preference says so, and is read as before (`any`). The list code writes itself, when the model left a name out, still says it.
- **A price asked at that step:** it depends on the size and the design, and the artist gives an estimate.
- **Waiting for the estimate** is said as how much it costs and how long it takes, not "an estimate of price and time". **One artist** is introduced by asking whether the customer liked the style.
- **"It is expensive"** is answered with what stands behind the estimate: the size of the sketch and how long the artist thinks it will take, that the range is not final, and that the final price goes by the size and the actual work time. No other price is agreed to, and no cheaper version is offered. Then comes one question, whether to set an appointment, with no days or hours (the owner: "תשאל אותו פשוט אם הוא מעוניין לקבוע מועד לפגישה"). It is asked when choosing a time is what is left (question `want_slot`) or when nothing is open; while details or the artist's estimate are waited for, or a time already waits for a yes, the price is only explained. A yes offers the day talked about before, or the nearest free times; a no is let be and the request stays open.
- **An artist the studio does not have** is answered by code, in the owner's words, with every artist and their link: "אין לנו דניאל בסטודיו, הנה המקעקעים שכרגע עובדים אצלנו:". The name the customer wrote is said back only when it looks like a name. The artists' cards (BC-179) still follow when they can go out.
- **Free hours** in a row are "בין השעות 10:00-12:00", and a single hour beside them "בנוסף גם שעה 16:00 פנויה", in what the model gets, in the guide and in the list code writes.
- The guide has an example of choosing an artist.
- Tests: `reply/wording/include.rules.spec.ts`, `reply/text.rules.spec.ts`, `reply/reply.rules.spec.ts`, `reply/parked.rules.spec.ts`, `turn/turn.rules.spec.ts`, `test/bot-price-question.e2e-spec.ts`.
**Status:** approved by the owner (2026-12-26).

## BC-184: Examples for every situation
The owner (2026-12-26): "אין לו דוגמאות קונקרטיות", and then his own edit of 78 short conversations with "אשמח שנכניס את כל הדוגמאות האלה".
- **`prompts/examples.md`** has 22 situations the engine knows by the goal of the reply (`reply/wording/examples.rules.ts`), at least three conversations each. The phraser gets only those of its goals, in `<examples>` of its message, so they vary, stay few, and the cached guide does not change between replies.
- **`prompts/voice.md`** has the four situations the engine cannot tell apart from its goal: a question without an answer, a question about tattoos, a joke, a customer who is late. Every reply reads them. The ten single conversations that were there are now the first of their situation.
- **A goal without examples** (the waitlist, thanks, "it is expensive" while details are still missing) is worded by the guide, which says so.
- **The guide** says what to take from an example (the tone, the length, the way to say it) and what not (names, days, prices, a question or a promise that is not among the goals). "אצלנו" is now allowed, as in the owner's sentences.
- **An artist's name** in the examples is never one of the studio's.
- **"I am late", "I am already downstairs"**: the examples answer "אומר למאיה", so it has to be true. The guide marks it for staff like a question the bot cannot answer, and the line "את זה אני שואל בסטודיו" is not added to it. A message that is clear but asks nothing (a joke, an update) is answered instead of being asked about.
- **"אשמח לפרטים"** is answered with what can be booked (a meeting to fit a sketch, with a deposit, or a tattoo appointment for a ready sketch), in the owner's words, instead of "what would you like?".
- **"ב־11:00 תפוס, יש ברביעי ב־9:00"**, the way the examples say it, is no longer read as offering 11:00 on that day, which blocked the reply when 11:00 was free on another day.
- Checked on the real model with 26 situations (2026-12-26).
- Tests: `reply/wording/examples.rules.spec.ts`, `reply/wording/include.rules.spec.ts`, `reply/phrasing.rules.spec.ts`, `test/bot-examples.e2e-spec.ts`.
**Status:** approved by the owner (2026-12-26).

## BC-185: Every conversation opens with a welcome
The owner (2026-12-26): "כל הודעת פתיחה שלו צריכה להתחיל ב'ברוך הבא לINKMIND קעקועים' ואז הודעת המשך".
- **The welcome is a text of code** (`reply/wording/welcome.rules.ts`), sent as a message of its own before the reply, so it is always the same. "ברוכה הבאה" only for a customer whose own Hebrew says she is a woman; "Welcome to INKMIND Tattoos" in an English conversation.
- **An opening** is the first reply in a conversation where nobody of the studio wrote yet: not the bot, not staff, not a template. A complaint is not welcomed.
- **The model** is told that the welcome was sent and says no hello of its own; one it writes anyway is taken off. It writes at most two messages after the welcome (three in all, as before). ✨ is no longer used in replies.
- Tests: `reply/wording/welcome.rules.spec.ts`, `test/bot-reply-messages.e2e-spec.ts`; the tests that read a first reply expect the welcome.
**Status:** approved by the owner (2026-12-26).

## BC-186: A companion, and card or installments
The owner (2026-12-26): "כן מלווה אפשר. כן אפשר לשלם באשראי או בתשלומים במקום". Two FAQ entries, added by migration and skipped where the studio already has the question, so the bot answers by itself instead of asking staff. "בסטודיו" is in the payment answer because the deposit is still paid ahead, as the payment text says. The example of a question without an answer that was about installments is now about music.
- Tests: `test/faq.e2e-spec.ts`.
**Status:** approved by the owner (2026-12-26).

## BC-187: A later hour settled with staff moves the appointment
The owner (2026-12-26) asked whether, when a customer says they are late and settles it with a representative, the bot updates the appointment by the delay. It did not: staff had to move it in the app.
- From a day before a confirmed appointment until three hours after its start, each message of its conversation (whoever controls it, five seconds after the last one) is read by a model of its own for two things: the customer saying they are late, and a later hour the same day that one side said and the other agreed to. The bot's words count for neither.
- Code keeps only quotes that are in the lines, with the yes after the hour and from the other side. The appointment moves with its length; Google Calendar, the reminders and the timers follow; staff get "התור הוזז בגלל איחור".
- An hour that runs into the artist's next appointment moves nothing, and staff are told to decide.
- An agreement is carried out once: staff who put the hour back are not overruled by the old words.
- Tests: `arrival/late.rules.spec.ts`, `test/bot-late-arrival.e2e-spec.ts`.
**Status:** approved by the owner (2026-12-26).

## BC-188: A customer who did not come is offered a new time
The owner (2026-12-26): "איחור של חצי שעה ומעלה שלא עדכנו עליו מראש מסמן שהלקוח לא הגיע והבוט יציע פגישה חדשה", and then, asked how the bot knows: "הצוות מאשר בלחיצה".
- Thirty minutes after the start of a confirmed appointment, unless the customer said they are late, staff get a notice and a card "הגיע / לא הגיע". The card leaves the list when it is answered, when the appointment is closed or moved, or after a day.
- "לא הגיע" marks the appointment. The customer is told they missed it and is offered the artist's nearest free times from the next day on, as after a cancellation by the studio (A20). The same happens when staff mark it in the calendar. Said once for an appointment, and never for one that began more than 24 hours ago.
- The deposit still waits for staff's decision, and the new appointment asks for its own.
- At boot the timers of the confirmed appointments ahead are set again, so those confirmed before this change have the question too.
- Tests: `test/bot-late-arrival.e2e-spec.ts`, `timers/timer.rules.spec.ts`.
**Status:** approved by the owner (2026-12-26).

## BC-189: A picture goes on with the booking
The owner (2026-12-26), on a live conversation: a customer asked for a Goku on the arm and sent a picture with "כזה". The bot answered "אחלה, שמרתי את התמונה והמקעקע יראה אותה" and nothing else. No artist had been chosen, no size was asked, and staff got no card.
- While the details are collected, a picture with no words to act on is an answer: the bot says it was kept and asks for what is missing. After that one question it goes on to the artist, as decided on 2026-12-18.
- With another question open the bot says the picture was kept and goes back to the question. While the artist estimates it only says so.
- "The artist will see it" is said only with an artist settled.
- "כזה" read as "by the picture" does not replace the idea already given.
- A reply is dropped when the customer writes while it is being worded. What it decided stays; now a turn that only answered is read again with the new message, and a question about missing details that never went out counts as not asked. A dropped turn no longer counts as "not understood".
- Tests: `test/bot-picture.e2e-spec.ts`, `inbound/runner.restart.spec.ts`, `turn/turn.rules.spec.ts`.
**Status:** approved (a fix for what the owner reported on 2026-12-26; told to him in the thread before it was built).

## BC-190: A project shows the pictures of the booking that opened it
The owner (2026-12-26): "אין דרך אמיתית לראות היום תמונות השראה חוץ מללכת לשיחה עם הלקוח עצמו", on the project of a Goku tattoo whose picture he had seen on the estimate card.
- BC-072 looked for requests by `projectId`, which only a move or a next session has. The request of a first booking opens its project with the appointment and holds just `appointmentId`, so its pictures never reached the project. Its test wrote `projectId` by hand and missed it.
- `ProjectFilesService` now takes the requests of the project's appointments, and those not booked yet that name the project. Nothing is stored anew, so projects booked before this change show their pictures too. An appointment moved to another project takes its pictures along.
- Tests: `test/bot-picture.e2e-spec.ts`, `test/projects.e2e-spec.ts`.
**Status:** approved (asked for by the owner on 2026-12-26).

## BC-191: The Google Calendar event links to the project
The owner (2026-12-26): "אפשר להוסיף לשורה ביומן גוגל כאשר נקבע תור חדש קישור עמוק לאפליקציה שיפתח את מסך הפרויקט המדובר שכל הנתונים יהיו לנציג מול העיניים".
- The first line of the event's description is `לפרויקט באפליקציה: <APP_URL>/projects/<id>`. Every appointment has a project (BC-002), a consultation too, so there is always one to link to.
- An event written before this gets the line the next time its appointment is pushed (a change, or the retry).
- `/projects/*` is listed for iOS universal links. An iPhone opens the link in Safari where the studio uses the web app from the Home Screen: iOS hands links only to native apps.
- Tests: `test/google-calendar.e2e-spec.ts`, `test/well-known.e2e-spec.ts`, `platform/links/app-links.service.spec.ts`.
**Status:** approved (asked for by the owner on 2026-12-26).

## BC-192: "Your appointment is booked", whoever books it
The owner (2026-12-26) asked whether approved templates go out when an appointment is booked. None did: the bot said it as free text, which reaches the customer only inside WhatsApp's 24 hours, and an appointment staff booked was not said at all. He approved the wording and both cases (2026-12-27).
- **The template** `appointment_booked` (Hebrew and English, Utility) carries the day, the hour, the artist and the address.
- **The bot booked it**: inside the 24 hours the studio texts go out as before. After them the template does, also when a staff decision (a verified deposit, an approved form) is what closed the booking. Such a decision used to end with an error and an unaware customer.
- **Staff booked it**: a `confirmed` appointment ahead, new or one that waited, is told to the customer like a booking of the bot, also while staff hold the conversation. Once for an appointment, and again when it comes back from a cancellation.
- Nothing is said about an appointment in the past, to a customer with no WhatsApp conversation, or while the bot is off, paused or blocked for the conversation. A template that does not go out is told to staff ("הודעה ללקוח לא נשלחה").
- Tests: `test/booked-message.e2e-spec.ts`, `reply/template.rules.spec.ts`.
**Status:** approved by the owner (2026-12-27).

## BC-193: From a consultation to an estimate and a session, in one project
The owner (2026-12-26): "עשיתי באפליקציה השלמת ייעוץ. איך אני עכשיו ממשיך איתה לקביעת תור חדש ולתת ללקוח הצעת מחיר?". There was no way: BC-056 removed the route that sent a price, and a customer who asked the bot for the tattoo started from nothing in a new project, with the consultation's deposit left on the old one. Of the options shown he chose "הערכה, והבוט קובע" (2026-12-27).
- **`POST /projects/{id}/estimate`** takes the same terms as an estimate card. The customer gets the same fixed text, the conversation goes back to the bot, and a request opens at choosing the slot: in this project, with its artist, and with the description, the pictures, the place and the size from the consultation's request.
- **What was paid counts.** `depositPaid` is the part of the estimate's deposit that the project's verified payments already cover. The text says it, and only the rest is asked for with the session. Money of a forfeited or unsettled deposit does not count.
- **The project is "quoted"** once the customer was told (`ProjectsService.recordQuote`, which had no caller since BC-056), also when an estimate card of an existing project is answered.
- **Sent again** before a time was picked, it replaces the estimate. A request the bot only began for this customer (before any estimate) is closed and its details join; one that is further along stands, with 409 `customer_has_open_request`. An estimate card already open for the project is answered.
- **After the 24 hours** the template `tattoo_estimate` goes out, for a card's estimate too. While Meta has not approved it, sending from a project is refused before anything is saved.
- **A customer who asks by themselves** after the consultation is asked about the tattoo of that project (R4 now covers `consultation_done`), and on "yes" the artist gets an estimate card with what is known, or the last estimate given for it is used.
- Tests: `test/project-estimate.e2e-spec.ts`.
**Status:** approved by the owner (2026-12-27).

## BC-194: The map comes with the booking
The owner (2026-12-27), on a conversation where the address was said with "התור נקבע" and the pin only after "אפשר מיקום?": "שאני לא אשאל אותו אם אפשר מיקום הוא צריך לשלוח את המפה מההתחלה".
- Whenever the customer is told that an appointment is booked, by the bot or by staff, the studio's location pin follows as the last message. Before this it followed only an answer about the address (BC-178).
- The place is the one of the FAQ's address entry (the oldest entry that has one). With none, no pin is sent.
- After WhatsApp's 24 hours only the template goes out, and it says the address: WhatsApp takes no pin then.
- Tests: `test/booked-message.e2e-spec.ts`.
**Status:** approved (asked for by the owner on 2026-12-27).

## BC-195: A new studio starts with how it is paid
The owner (2026-12-27) asked that a studio being set up start with the payment text he uses (Bit, PayBox, bank transfer), instead of an empty field.
- The text comes from the variable `STUDIO_PAYMENT_INSTRUCTIONS` and not from a migration, as the other defaults do: it holds a phone number and a bank account, and this repository is public.
- It is written once, when the `settings` row is created, and the setup step "payment" then counts as done. A studio that exists keeps what it has, also when the field is empty: settings are never overwritten at startup.
- Without the variable the field starts empty, as before.
- Tests: `test/settings.e2e-spec.ts`.
**Status:** approved (asked for by the owner on 2026-12-27).

## BC-196: The costs page counts Google, not Claude
The owner (2026-12-27), a day after the bot's replies moved to Gemini (BC-182): "צריך לעדכן את העלויות החודשיות שלא ימשכו אז את הAPI של קלוד, לבטל משם את מפתחות הAPI ולהשתמש בגוגל". Since that move the page missed most of what the bot costs. Replaces the Claude part of BC-074.
- **No route to read.** Google shows what a project spent only in AI Studio and in the Cloud Billing console, and has no route for it that takes the Gemini key. So the server counts: `ModelMeter` tells of every finished call, and `model_usage` keeps, for each UTC day and model, the calls, the tokens and the cost at the list price of that moment (`pricing.rules.ts`). The card is marked `estimated`, like Groq's.
- **Both makers.** Only the wording of replies runs on Gemini. Reading a message, catching up after staff, being late and the English translation still run on Claude Haiku, so their cost is a line of the same card. `ANTHROPIC_API_KEY` stays for them.
- **What is not counted:** a call that was cut after its 15 seconds or failed, which the provider may still charge for.
- **Removed:** `ANTHROPIC_ADMIN_KEY` and the client of Anthropic's cost report. What it gave for earlier days moves into `model_usage` by the migration, so past months keep their figures. Counting starts with the deploy: Gemini calls from 2026-12-26 until then are not on the page.
- **The API:** the provider `claude` is now `google`, and the setting `claudeBudget` is `botBudget` (the saved value stays). The app and the server go out together.
- Tests: `test/costs.e2e-spec.ts`, `domain/costs/cards/cards.rules.spec.ts`, `integrations/anthropic/model-meter.client.spec.ts`.
**Status:** approved (asked for by the owner on 2026-12-27).

## BC-197: Unread, archive, pin and mute
The owner (2026-12-27) asked for the gestures of WhatsApp on the rows of the inbox, chose the design, and with it the list of what the server lacked for them.
- **One route,** `PATCH /conversations/{id}/marks`, changes only what is sent and answers with the row. Unread and archived are the studio's, like `seen`; pinned and muted are the caller's own, kept in `conversation_preferences`. Every row carries `pinnedBy` and `mutedBy` as staff ids, so the live stream sends all the apps the same row.
- **Unread** is a mark (`markedUnread`), not a message set back to unseen: `unreadCount` keeps counting what nobody saw. `POST /seen` takes it off.
- **Archived** leaves the inbox for everyone. A message of the customer or of staff brings it back, and so does a call of the bot to staff. The bot's own messages (a reminder) do not, and a blocked customer stays where they were put. `ConversationStatus.closed`, which nothing ever set, is not used for it.
- **Pinned:** up to 3 for each member (409 `pin_limit_reached`), as in WhatsApp. An archived conversation keeps its pin and takes no place meanwhile.
- **Muted:** the customer's messages do not ring for that member, by push or on a device that raises its own alerts. What the bot asks of staff in that conversation still rings, and the notifications list still shows everything.
- Tests: `test/conversation-marks.e2e-spec.ts`.
**Status:** approved (the owner chose the design on 2026-12-27; the details of what brings a conversation back and what a mute leaves on are ours, told to the owner with the pull request).

## BC-198: Reactions and quotes
Part of the same design: pulling a message to answer it with a quote, and an emoji on a message.
- **`PUT /conversations/messages/{messageId}/reaction`** sends one emoji, or takes it back with null. WhatsApp keeps one reaction for the business number, whoever of the staff chose it. It answers nothing: the bot keeps the conversation, and the row stays where it was in the inbox. Refused before sending after the 24 hours, for a message older than 30 days (Meta's limit), and for one that never reached the customer (409 `message_not_reactable`).
- **A customer's reaction** was kept as a message of its own (BC-078), a second one stood beside the first, and one taken back stayed. It is now `customerReaction` on the message it points at, as it is now. One that points at a message we never stored is dropped. The migration moves the last reaction of each message; the old rows stay in the table and are not listed.
- **From the WhatsApp Business app** a reaction is `studioReaction` too. It was stored as a staff message "[reaction]" that took the conversation from the bot.
- **`quoted`** on a message is what it answers (who, what kind, the text), so the quote shows also when that message is on an earlier page. `replyToWamid` was there and stays.
- Tests: `test/message-reactions.e2e-spec.ts`, `test/whatsapp-platform-cases.e2e-spec.ts`.
**Status:** approved (the owner chose the design on 2026-12-27).

## BC-199: The customer hears when staff change their appointment
The owner (2026-12-28): "הודעה שמידעת לקוח שהזיזו לו את התור", "הודעה שמידעת לקוח על זה שהחליפו לו מקעקע ושואלת אם זה בסדר", sent by itself, as a template after the 24 hours and as a regular message inside them: "בכל עדכון של התור זה אמור לבדוק מה קרה ובהתאם לזה לשלוח את התבנית הנכונה במידת הצורך". Until now a move in the calendar told the customer nothing, and a change of artist only with a switch that was off, and only inside the 24 hours (BC-131).
- **What happened is read from the appointment before and after the edit** (`moveNews`): another artist in place of the one they had sends `appointment_artist_changed`, also when the time changed with it (the hour is then marked as new); another time alone sends `appointment_moved`. One message, never both.
- **Nothing is said** when neither changed for the customer (notes, length, price, a first artist where there was none), about an appointment that is over, a cancelled, completed or missed one, or one the same edit confirms for the first time ("your appointment is booked" of BC-192 says it all). The customer's own moves with the bot, and an hour settled with staff in the chat (BC-187), are answered in the conversation as before.
- **The same words inside the 24 hours and after them.** It goes out also while staff hold the conversation and while the bot is off or paused: the studio changed something the customer counts on. Not to a blocked customer, nor to one with no WhatsApp conversation. A message that does not go out is told to staff ("הודעה ללקוח לא נשלחה"), and the move stands.
- **The question.** While the bot holds the conversation and is on, "is that OK?" is kept as the open question `artist_change`. A yes is thanked, and staff get a notice. A no, asking for someone else or giving up hands the conversation to staff with the reason; the appointment stays until they settle it. With staff in the conversation they read the answer themselves.
- **The switch.** `notifyCustomer` is now on unless sent as `false`, on the edit too (the owner's switch of BC-131, turned the other way by this request). The app sends it either way. A version of the app from before this change leaves it out when its switch is off, so the app goes out first.
- **A project handed over** with its appointments tells the customer once, about the nearest one that moved. With none ahead, the text of BC-131 says who has the project now, inside the 24 hours only.
- Until Meta approves the two templates, a change after the 24 hours is not sent and staff are told.
- Tests: `test/appointment-changes.e2e-spec.ts`, `test/artist-move.e2e-spec.ts`, `move-message.rules.spec.ts`, `turn.rules.spec.ts`.
**Status:** approved (asked for by the owner on 2026-12-28, who approved the wording of both templates; the switch staying in the app, on by default, is ours and was told to him).

## BC-201: The follow-up after a consultation in English
The follow-up a few days after a consultation with nothing booked always went out in Hebrew, also to a customer the bot speaks English with.
- The text and the template that stands in for it after the 24 hours follow `Conversation.language`. A customer with no conversation gets Hebrew, and so does a job that was queued before this change.
- The template `consultation_followup` was sent to Meta in both languages with a wording the owner approved (`docs/runbooks/whatsapp-templates.md`). Until Meta approves it the follow-up does not arrive after the 24 hours, as before.
- Tests: `test/lifecycle.e2e-spec.ts`.
**Status:** approved (the owner chose it on a card on 2026-12-28).

## BC-202: Past WhatsApp chats, brought in from a file
The owner (2026-12-28): a studio starts with nothing of what it has in WhatsApp, and WhatsApp's API does not give past chats. A step of the setup takes a file made by a tool on the computer: "המטרה לכרגע היא נטו שתהיה היסטוריית שיחות רלוונטית מחודש מסויים בעבר! השמות לאנשי הקשר ינתנו לפי השם באיש קשר בוואצאפ. ניתן לחדש שיחה באמצעות תבנית". He chose the archive as their place.
- **Kept apart.** `past_chats` and `past_messages` hold them, not customers and conversations: a customer row for each would fill the customer list and count as new customers in the analytics, and old messages stored as new ones would be answered by the bot.
- **The app reads the file** and sends only the chats staff chose, in parts (`POST /past-chats/import`, owner and admins). Sending the same again adds nothing twice. Text and captions only; a picture or a voice note is kept as its kind. A chat with no phone number is not brought in: nobody could be written to.
- **`GET /past-chats`** lists the ones that did not become a conversation, with search by name and number; `GET /past-chats/{id}/messages` pages through one. An owner or an admin can delete one, or take back the whole import.
- **Becoming a conversation.** When the person writes, or staff write to them (`POST /conversations/start-with-template`, or from the WhatsApp Business app), the past chat is joined to the conversation: the row carries `pastChatId`, and the app shows the old messages above the new ones. A customer who has a conversation already gets it at once, and that conversation goes on as it was. It is deleted with the customer.
- **No bot on them.** The owner: "הבוט לא יהיה עליהן, הן ישבו פשוט בארכיון היסטוריה. אם הלקוח מהשיחה הזו עוד פעם ישלח הודעה, השיחה תצא מארכיון ההיסטוריה למסך השיחות הראשי וכן תישלח התראה". The conversation opens in the hands of staff, who are told of the message as of any other, and the bot sends nothing, not even the "staff have it" line of BC-088. Staff can give it to the bot like any conversation.
- **The name** is the one the studio saved the contact under, kept as written. Someone who was not saved shows by the name they gave themselves in WhatsApp (`profileName`), when the file has it.
- **A setup step** `past_chats` (stage 3, can be skipped), done once a chat was brought in.
- **Resuming** takes any approved template, as opening any conversation does; there is none of its own for it.
- Tests: `test/past-chats.e2e-spec.ts`.
**Status:** approved (asked for by the owner on 2026-12-28, who chose the archive on a card; that the bot stays off them and that any template resumes a chat are his too; separate storage and text only were told to him before the work began, and he did not object).
