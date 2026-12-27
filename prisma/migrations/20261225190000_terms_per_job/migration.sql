-- BC-174: the length and the deposit of a tattoo come only from its own estimate.
-- An estimate already given keeps the deposit its customer would have been asked for.
UPDATE "booking_requests" r
SET "estimate" = r."estimate" || jsonb_build_object(
  'deposit',
  LEAST(
    COALESCE((SELECT CASE WHEN r."kind" = 'touch_up' THEN s."depositTouchUp" ELSE s."depositSession" END FROM "settings" s LIMIT 1), 0),
    COALESCE((r."estimate"->>'priceMax')::int, 2147483647)
  )
)
WHERE jsonb_typeof(r."estimate") = 'object' AND NOT r."estimate" ? 'deposit';

-- An open move books by the appointment it moves.
UPDATE "booking_requests" r
SET "estimate" = jsonb_build_object(
  'priceMin', a."priceMin",
  'priceMax', COALESCE(a."priceMax", a."priceMin"),
  'durationMinutes', COALESCE(a."durationMinutes", 120),
  'deposit', COALESCE((SELECT d."amount" FROM "deposits" d WHERE d."appointmentId" = a."id"), 0),
  'sessions', 1
)
FROM "appointments" a
WHERE a."id" = r."replacesAppointmentId"
  AND r."kind" IN ('session', 'touch_up')
  AND (r."estimate" IS NULL OR jsonb_typeof(r."estimate") = 'null')
  AND r."state" NOT IN ('approved', 'cancelled', 'abandoned');

-- Any other open tattoo that reached a slot without an estimate goes to the artist for one.
UPDATE "booking_requests"
SET "state" = 'awaiting_estimate', "proposedStart" = NULL, "softHold" = false, "version" = "version" + 1
WHERE "kind" IN ('session', 'touch_up')
  AND ("estimate" IS NULL OR jsonb_typeof("estimate") = 'null')
  AND "state" IN ('choosing_slot', 'confirming_slot', 'awaiting_staff');

ALTER TABLE "settings" DROP CONSTRAINT "settings_deposit_per_kind_positive";
ALTER TABLE "settings" DROP COLUMN "depositSession", DROP COLUMN "depositTouchUp";
ALTER TABLE "settings" ADD CONSTRAINT "settings_deposit_consultation_positive" CHECK (COALESCE("depositConsultation", 1) > 0);
