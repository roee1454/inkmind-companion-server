-- The completion-price rule only covers billable kinds (sessions and touch-ups), as the old
-- payments-ledger hook did: a consultation completes without a price. The first version of this
-- CHECK (20261122205439_invariants) applied to every appointment and would have rejected that.
-- COALESCE: a NULL kind (legacy row) is not billable until the service derives it.
ALTER TABLE "appointments" DROP CONSTRAINT "appointments_completed_has_price";
ALTER TABLE "appointments"
  ADD CONSTRAINT "appointments_completed_has_price"
  CHECK (
    status <> 'completed'
    OR COALESCE(kind::text, '') NOT IN ('session', 'touch_up')
    OR "finalPrice" IS NOT NULL
    OR "chargeWaived"
  )
  NOT VALID;
