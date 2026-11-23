# Parity with the old app

Moving to a new server must not lose behavior. Two lists make that checkable instead of a matter of trust.

| File | What it tracks |
|---|---|
| `mapping.tsv` → `matrix.md` | Every server function, API route and exported helper of the old app (200 rows for the surface checked so far) and what became of it: **done** (target named), **merged** into another endpoint, **dropped** on purpose (reason), or **pending:Pn** (scheduled phase). |
| `tests.tsv` | Every old test file (165) and its fate: **ported** (where), **companion** (UI logic that belongs to the Kotlin app), **dropped** (reason), or **pending:Pn**. The phase is a first guess from the folder; decide per file when its phase starts. |

## Rules
1. **Before starting a phase**, run `pnpm parity` (needs the old repo at `../../InkmindHITM`, or pass another path to `node scripts/parity-check.mjs --old <path> --write`). It fails if the old code has anything without a row, or a row points at something that is gone. Add the files of the coming phase to `HELPER_FILES` in the script so their helpers are covered too.
2. **Port the old tests with the code**, in the same change: open the module's old test files from `tests.tsv`, port the ones that describe behavior (domain logic, validation rules and their messages, integration scenarios) to unit or e2e tests, and only then add new ones. Mark them `ported` with where.
3. **Pure logic is copied, not rewritten.** Copy the file and its test, change only types and imports. Only the data-access layer is rewritten.
4. **Any intentional difference gets a row note and a line in `docs/migration-plan.md`** (§12.x of its phase). "Dropped" and "merged" rows say why.
5. UI logic found in old tests moves to the Companion's backlog, not to the server.

## Differences accepted so far (beyond what the rows say)
- `passwordConfirm` is not a server field (accept invite, reset, bootstrap). The app checks that the two entries match.
- `APP_URL` is required; the old request-header and `localhost:3101` fallbacks are gone.
- Tokens for invite and reset are stored hashed and shown once.
- Closing the portfolio link or other onboarding fields is not possible; see the staff README.
