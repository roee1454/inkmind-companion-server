# Refactor spec

Status: **approved by the owner on 2026-11-24** (BC-001 to BC-006 approved, BC-007 and BC-008 deferred; `dependency-cruiser` approved as a dev dependency). Implementation is starting; until a module's turn comes, its code has not moved. Everything here was derived from the code, not from the older docs in `docs/`, which this spec does not use.

Goal: simplicity, so the owner can understand the code again, and a structure an agent can follow without inventing files, abstractions or folders.

## How to read this

| File | What it is |
|---|---|
| [rulebook.md](rulebook.md) | The rules for new code, one line each, with the check that enforces it. |
| [modules/](modules/) | One page per module, same fields on every page: today vs proposed. |
| [platform-and-integrations.md](platform-and-integrations.md) | The two areas that are not modules. |
| [behavior-changes.md](behavior-changes.md) | Every change in behavior, schema, route or timing. Each waits for approval. |
| [../adr/0001-flat-layered-modules.md](../adr/0001-flat-layered-modules.md) | Why modules are flat and layered, not an ownership tree. |
| [../../GLOSSARY.md](../../GLOSSARY.md) | The domain terms that were settled. |

Module pages: domain
[auth](modules/domain-auth.md),
[closures](modules/domain-closures.md),
[faq](modules/domain-faq.md),
[time-blocks](modules/domain-time-blocks.md),
[waitlist](modules/domain-waitlist.md),
[staff](modules/domain-staff.md),
[notifications](modules/domain-notifications.md),
[settings](modules/domain-settings.md),
[conversations](modules/domain-conversations.md),
[whatsapp](modules/domain-whatsapp.md),
[projects](modules/domain-projects.md),
[customers](modules/domain-customers.md),
[payments](modules/domain-payments.md),
[appointments](modules/domain-appointments.md),
[views](modules/domain-views.md). Flows:
[bot](modules/flows-bot.md),
[assistant](modules/flows-assistant.md),
[staff-actions](modules/flows-staff-actions.md),
[lifecycle](modules/flows-lifecycle.md),
[health-declaration](modules/flows-health-declaration.md),
[whatsapp-webhook](modules/flows-whatsapp-webhook.md),
[data-deletion](modules/flows-data-deletion.md),
[onboarding](modules/flows-onboarding.md),
[google-sync](modules/flows-google-sync.md).

Nothing marked `BC-xxx` is applied until its status in `behavior-changes.md` says `approved`. Moves marked `preserving` change no behavior and need no approval beyond this spec, but each commit is reviewed.

## What is wrong today (measured)

| Measure | Today |
|---|---|
| Modules in `src/modules` | 31, plus `integrations/` and `infra/` |
| Import pairs that call each other (mutual) between domain modules | 7, inside one cluster: appointments, projects, payments, scheduling, conversation-state |
| Workarounds that exist only to hide those cycles | `scheduling-core` module, `FreedSlotRelay`, `GoogleBusyPort`, `BotTurnRunner`, `TurnStateModule` |
| Write calls (`create`, `update`, `delete`...) into a table another module owns | 85 |
| Reads of another module's table | 175 |
| Imports that break the proposed order if files are placed where this spec puts them | 53: the 51 in the module pages, plus `projects.module` and `payments.module` importing the `scheduling-core` module that is deleted (all resolved by the moves) |
| Entry points (controller, AI tool, worker, webhook) that use Prisma | 20 |
| Source files without a role suffix in modules | 59 (61 until `google-busy.port.ts` and `freed-slot.relay.ts` are deleted) |
| Source files over 300 lines | 12 (largest: `bot-appointments.service.ts`, 865) |
| `integrations/ai` | 2,642 lines of bot logic labeled as an integration |

`node scripts/check-structure.mjs --measure` reproduces these numbers. It counts every call site, including the ones written over several lines, which the first count by hand missed (writes 67 to 85, reads 171 to 175).

Most "cycles" are not service loops. They are pure code in the wrong module (a DTO schema, a mapper, a balance rule) imported by a module that sits below its owner. Moving that code down removes them.

## The shape

```
src/
  platform/       prisma, config, storage, mail, event bus, outbox, history, health, auth guards, shared helpers
  integrations/   whatsapp, anthropic, google-calendar, hebcal, audio, web-push   (vendor clients, no studio knowledge)
  domain/         15 modules in tiers, files grouped by concept
  flows/          9 modules that act across domain modules
```

Dependencies point down only: `flows` -> `domain` -> `platform`, with `integrations` usable from `domain` and `flows`. Nothing imports a flow.

### Domain order (a module may import only from tiers below it)

| Tier | Modules |
|---|---|
| T0 | `closures`, `faq`, `time-blocks`, `waitlist` |
| T1 | `staff`, `notifications` |
| T2 | `settings`, `conversations`, `auth` |
| T3 | `whatsapp` |
| T4 | `projects` |
| T5 | `customers`, `payments` |
| T6 | `appointments` |
| T7 | `views` |

### Inside a module

The root keeps the `*.module.ts` and the module's own service, controller, DTO and rules. Every other file sits in a sub-folder named after one concept (`conversations/state/`, `customers/intake/`). At most 10 files sit directly in a folder (rulebook 22). Each module page in `modules/` shows its layout.

### Flows

`bot`, `assistant`, `staff-actions`, `lifecycle`, `health-declaration`, `whatsapp-webhook`, `data-deletion`, `onboarding`, `google-sync`.

## Where this spec differs from what was discussed

Three places where reading the code forced a change from the earlier conversation. Each is flagged so it can be rejected.

1. **`waitlist` matching stays in `flows/assistant`.** The module `waitlist` owns the table, the status rules and the release-on-delete rule. The matcher that offers a freed slot creates assistant approvals, so it cannot live below the assistant. It is triggered by an event (BC-003). The earlier plan put the matcher in `waitlist`.
2. **`auth` sits at T2, above `staff`, not at T0.** `auth` creates and updates staff rows, so it must be able to import `staff`. `staff` revokes tokens through an event instead (BC-006).
3. **`customers` sits at T5, above `projects`.** The customer list and detail include a lifecycle derived from projects. Only the overview moves to `views`.

One rule from the earlier plan is relaxed: the table owner map the single-writer check needs is a short table inside the check script (about 25 lines), not a config file elsewhere. A new table must be added there, and the review of that line is the review of its owner.

## Scope

In: structure, rules, moves, the changes listed in `behavior-changes.md`.
Out: redesigning the conversation state machine (BC-008, listed only), any change to what the bot says or decides.

## Order of work after approval

Bottom-up, one commit per group, each passing the full gate (`typecheck`, `lint`, `test`, `test:e2e`, `openapi:check`, the boundary checks), with a stop for review after each:

1. Checks and gate (`verify.mjs` extended, `dependency-cruiser` after you approve installing it).
2. `platform/` and `integrations/` (renames and the new `history`).
3. T0 to T2 domain.
4. T3 to T5 domain.
5. `appointments` (the largest move), then `views`.
6. Flows, one at a time.
7. Cleanup: delete the `pragmatic-refactor` skill and `audit-modules.mjs`, `scripts/legacy-placement.mjs` and the legacy severities of the checks (`LEGACY_PATH` in `scripts/layers.mjs`), the 24 module READMEs, reduce `CLAUDE.md` to a pointer plus commands.

Done: all seven steps are applied. The module READMEs went with each module's move; `CLAUDE.md` keeps the pointers, the commands and the conventions that neither the code nor the config shows; the checks fail on any violation, in every folder.

The older docs in `docs/` are left alone until this spec is approved.
