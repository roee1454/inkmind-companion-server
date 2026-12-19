# Calling the API from IntelliJ

Every route of the server as a ready request, in the format of IntelliJ's built-in HTTP Client (`.http` files). The requests come from `openapi.json`, one file per tag, so the names, paths, required fields and query parameters match the contract.

RestPilot (IntelliJ plugin) does not read `.http` files: it imports Postman collections, OpenAPI documents or cURL commands. Import `openapi.json` from the repo root (`pnpm openapi:export` rebuilds it) to get the same routes; the server runs at `http://localhost:3000/v1` and protected routes need the bearer token from `google exchange`. The `.http` files here are for IntelliJ's built-in HTTP Client.

## Setup (once)

1. `pnpm db:up`, then `pnpm start:dev`. The API is at `http://localhost:3000/v1` (Swagger UI at `http://localhost:3000/docs`).
2. Open this folder in IntelliJ. In the editor's environment selector (top right of any `.http` file) choose **local**.
3. Fill in `http-client.private.env.json`: the `email` of a member of your database. It is git-ignored, so credentials never reach the repo. A fresh database has no member: set `OWNER_EMAIL` in `.env`, and the first Google sign-in with that address creates the owner.
4. Run `google start` in `auth.http`, open the url it returns, sign in, copy the `code` from the address you land on and run `google exchange` with it and your PKCE verifier. Its response handler stores `token` and `refreshToken`; every other request sends `Authorization: Bearer {{token}}`.

## Files

| File                                                                                                                     | What it calls                                                            |
| ------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------ |
| `auth.http`                                                                                                              | bootstrap, request code, verify code, refresh, logout, me, invites       |
| `customers.http`, `leads.http`, `analytics.http`                                                                         | customers, the leads board, studio analytics                             |
| `appointments.http`, `projects.http`, `payments.http`                                                                    | bookings, projects and their pipeline, the payments ledger               |
| `conversations.http`, `conversation-actions.http`                                                                        | inbox, messages, take over or resume the bot, confirm deposit or booking |
| `settings.http`, `staff.http`, `faq.http`, `closures.http`, `time-blocks.http`                                           | studio configuration                                                     |
| `whatsapp.http`, `google-calendar.http`, `webhooks.http`                                                                 | integrations (the webhook needs a signed body: Meta's, not yours)        |
| `assistant.http`                                                                                                         | the staff assistant conversations                                        |
| `notifications.http`, `devices.http`, `events.http`, `onboarding.http`, `lifecycle.http`, `database.http`, `health.http` | the rest                                                                 |

## Variables

Defined in `http-client.env.json` (shared) and `http-client.private.env.json` (yours).

| Variable                                                                     | Meaning                                                                                                                                  |
| ---------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------- |
| `host`                                                                       | API base including `/v1`                                                                                                                 |
| `email`, `code`                                                              | the member `request code` mails a code to, and the code to verify                                                                        |
| `token`, `refreshToken`                                                      | set by `verify code` and `refresh` at run time; do not fill in                                                                           |
| `customerId`, `conversationId`, `appointmentId`, `projectId`, `staffId`, ... | path parameters. Copy an id from a list response into the private env file, or add a `client.global.set(...)` line to a response handler |

## Reading responses

- Success bodies follow the DTOs in Swagger. Errors are `application/problem+json` with a stable machine `code` (`validation_failed`, `not_found`, ...) and a Hebrew `detail`; validation errors list the failing `path`s.
- A request shows `# optional fields:` and `# optional query:` above it: the body holds only the required fields, so copy the optional ones in when you need them.
- `401` means the token expired: run `refresh` (or `verify code`) again. Writes by an artist on another artist's data return `403`.
- `events.http` opens the SSE stream; stop it from the run tool window.

## Keeping it current

The files were generated from `openapi.json` on 2026-11-24. After a contract change (`pnpm openapi:export`), add or edit the affected request by hand: keep the names `### <what it does>`, the `{{host}}` prefix and the `Authorization: Bearer {{token}}` header on protected routes.
