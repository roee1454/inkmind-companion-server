# Data deletion, parked

Removed from the build on 2026-11-30 (BC-023). The git tag **`parked/data-deletion`** points at the last commit that has it. Notes from the refactor: `data-deletion-module-notes.md` in this folder.

## What it was

`src/flows/data-deletion` (10 files, about 700 lines): `GET /database/delete-impact` previewed what deleting a customer, appointment or conversation would remove and what blocked it (for example payment history), and `POST /database/delete` did it in one transaction, with the Google event cleanup queued through the outbox.

## What stopped

- **There is no API to delete a customer, appointment or conversation.** Handle a privacy request by hand in the database until this returns. The `DeletionLog` table and `recordDeletion` stay, so staff deletion is still logged.
- Nothing deletes appointments, so the `gcal_delete_event` outbox job has no producer. Its handler and retries are still tested directly.

## Bring it back

1. Restore from the tag:
   ```bash
   git checkout parked/data-deletion -- src/flows/data-deletion test/database.e2e-spec.ts
   ```
2. Import `DataDeletionModule` in `src/app.module.ts`.
3. Restore the two outbox tests in `test/google-calendar.e2e-spec.ts` and the deletion step in `scripts/dev-flow/scenarios/smoke.mjs` from the tag.
4. Run `pnpm openapi:export` and `pnpm client:dart`, run `pnpm verify`, and record it as a new BC.
