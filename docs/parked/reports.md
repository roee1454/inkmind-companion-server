# Reports (analytics, leads, customer overview), parked

Removed from the build on 2026-11-30 (BC-022). The git tag **`parked/reports`** points at the last commit that has them.

## What they were

Three read-only views in `src/domain/views/`, about 940 lines, no tables of their own:

- `analytics/`: `GET /analytics/studio` (revenue, booked customers, leads by source, tattoo styles).
- `leads/`: `GET /leads`.
- `customer-overview/`: `GET /customers/:id/overview` (a customer's projects and payments in one response).

The project chip (`project-chip/`) stays in `domain/views`; it is not a report.

## Bring them back

1. Restore the files from the tag:
   ```bash
   git checkout parked/reports -- src/domain/views/analytics src/domain/views/leads src/domain/views/customer-overview \
     test/analytics.e2e-spec.ts test/customer-overview.e2e-spec.ts test/leads.e2e-spec.ts
   ```
2. In `src/domain/views/views.module.ts`, import `CustomersModule`, and add the three controllers and `AnalyticsService`, `CustomerOverviewService`, `LeadsService` back to `controllers` and `providers` (the tag's version of the file shows how).
3. Put back the dev-flow steps from the tag (`scripts/dev-flow/scenarios/session.mjs` and `customers.mjs`).
4. Run `pnpm openapi:export` and `pnpm client:dart`, run `pnpm verify`, and record it as a new BC.
