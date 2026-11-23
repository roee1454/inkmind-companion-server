-- Invariants the database can enforce by itself, in addition to the service checks
-- (docs/migration-plan.md §6). NOT VALID: they apply to every new write but do not re-check
-- historical rows; `migrate-from-pocketbase` reports offenders, then VALIDATE CONSTRAINT runs.

-- A completed appointment has a final price or an explicit "no charge" (was pb_hooks/payments-ledger).
ALTER TABLE "appointments"
  ADD CONSTRAINT "appointments_completed_has_price"
  CHECK (status <> 'completed' OR "finalPrice" IS NOT NULL OR "chargeWaived")
  NOT VALID;

-- A quote range is ordered.
ALTER TABLE "projects"
  ADD CONSTRAINT "projects_quote_range_ordered"
  CHECK ("quoteMin" IS NULL OR "quoteMax" IS NULL OR "quoteMin" <= "quoteMax")
  NOT VALID;
