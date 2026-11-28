# dev flow

`pnpm dev:flow` runs journeys through HTTP against a real server on a throwaway database. A journey is a chain of scenarios (`scenarios/*.mjs`); each scenario is a named list of steps that shares state with the ones it needs. It is the check for what crosses modules; per-endpoint validation and permission matrices stay in `pnpm test:e2e`.

```
studio-setup → customers → ai-agent → booking → session → smoke
```

| Scenario | Story |
|---|---|
| `studio-setup` | first owner, onboarding wizard, payment policy, an artist, closures, FAQ, time blocks |
| `customers` | three customers from different sources, search, VIP, duplicate phone |
| `ai-agent` | AI off → on, a lead writes, the bot answers, staff take over, resume |
| `booking` | appointment, price quote, deposit, confirmation, 3-day reminder |
| `session` | close the session, payments, project completed, analytics and customer card agree |
| `smoke` | events, devices, assistant, integrations, deletion rules, staff deactivation |

## Commands

```bash
pnpm dev:flow                              # everything (about 1 minute: the bot's 10 s debounce is real)
pnpm dev:flow --until booking              # booking and what it needs
pnpm dev:flow --from booking               # restore the database as it was after `booking`, run what comes after
pnpm dev:flow --until booking --stop-at "price quote"   # pause before that step, leave everything running
pnpm dev:flow --until customers --keep     # leave the server up with three customers in it
pnpm dev:flow --until customers --keep --db inkmind_demo   # …in a database that later runs do not replace
pnpm dev:flow --list                       # the scenarios
pnpm dev:flow --clean                      # drop every database the flow made
```

## What is real and what is fake

The server is the compiled app (`dist/`) on port 3100 (`FLOW_PORT`), on the database `inkmind_flow` (dropped and recreated each run; never your dev database) and Redis database 9. It starts without SMTP, Google, VAPID and Groq. Mail goes to `/tmp/dev-flow/runs/<time>/mail/` as JSON files (`MAIL_OUTBOX_DIR`), which is where sign-in codes are read: `ctx.signIn(role)` does what the app does (ask for a code, read it, verify it) and `ctx.mailedCode(email)` returns the newest code mailed to an address. WhatsApp and the model are **fakes running inside the runner**: the server's `WHATSAPP_GRAPH_URL` and `ANTHROPIC_BASE_URL` point at them, so every outbound message is captured (`ctx.whatsapp.sent`) and every model answer is scripted (`ctx.model.script`). Nothing leaves the machine.

## When a step fails

The runner prints the failing request and response, the server log lines from that step, and where to replay it. Each run writes `/tmp/dev-flow/runs/<time>/` (also `/tmp/dev-flow/latest`) with:

- `http.log` and `http-client.env.json`: every request as an IntelliJ HTTP Client request, headed `### scenario / step`. Open it and re-run from the step you want; the tokens in it come from the sign-in requests (a code is only valid for 10 minutes, so request a fresh one first).
- `server.log`: the server's output, including how the process ended.

A snapshot of the database is saved after every passing scenario (`inkmind_flow_snap_<scenario>`); `--from` restores one. A snapshot is stale, and refused, once the migrations, the runner or a scenario that ran before it changes.

## Adding a case

Copy `scenarios/_template.mjs` to `scenarios/<name>.mjs`. Set `needs` and a higher `order`, write steps against `ctx`, and put fixed data in `fixtures.mjs`. The template lists the context and a few edge cases worth writing. A defect that exists today goes in as `{ knownBug, run }`: it shows as KNOWN until it is fixed, and then fails the run so the marker comes out.
