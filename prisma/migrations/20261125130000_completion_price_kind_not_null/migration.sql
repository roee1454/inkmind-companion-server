-- `kind` is never NULL any more, so the check no longer needs to tolerate a missing kind.
ALTER TABLE "appointments" DROP CONSTRAINT "appointments_completed_has_price";
ALTER TABLE "appointments"
  ADD CONSTRAINT "appointments_completed_has_price"
  CHECK (
    status <> 'completed'
    OR kind::text NOT IN ('session', 'touch_up')
    OR "finalPrice" IS NOT NULL
    OR "chargeWaived"
  )
  NOT VALID;
