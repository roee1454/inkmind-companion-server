-- BC-001: `kind` is the only appointment type; BC-002: every appointment belongs to a project.

-- Report what the backfill is about to decide. `kind` wins where both are set.
DO $$
DECLARE
  disagree integer;
  no_kind integer;
  no_project integer;
  unpriced integer;
BEGIN
  SELECT count(*) INTO disagree FROM "appointments"
   WHERE "kind" IS NOT NULL
     AND (("type" = 'sketch' AND "kind" <> 'consultation')
       OR ("type" = 'tattoo' AND "kind" = 'consultation'));
  SELECT count(*) INTO no_kind FROM "appointments" WHERE "kind" IS NULL;
  SELECT count(*) INTO no_project FROM "appointments" WHERE "projectId" IS NULL;
  SELECT count(*) INTO unpriced FROM "appointments"
   WHERE "status" = 'completed' AND "finalPrice" IS NULL AND NOT "chargeWaived"
     AND coalesce("kind"::text, CASE WHEN "type" = 'sketch' THEN 'consultation' ELSE 'session' END) <> 'consultation';
  RAISE NOTICE 'appointments where type and kind disagree (kind is kept): %', disagree;
  RAISE NOTICE 'appointments without a kind (sketch -> consultation, tattoo -> session): %', no_kind;
  RAISE NOTICE 'appointments without a project (each gets a project of its own): %', no_project;
  RAISE NOTICE 'completed sessions or touch-ups without a price, kept as they are: %', unpriced;
END $$;

-- The price check is enforced on every UPDATE, even for rows it never validated. Rows from before
-- it existed may be completed without a price; the backfill below must not be refused because of
-- them, so the check is dropped for its duration and put back exactly as it was.
ALTER TABLE "appointments" DROP CONSTRAINT "appointments_completed_has_price";

UPDATE "appointments"
   SET "kind" = (CASE WHEN "type" = 'sketch' THEN 'consultation' ELSE 'session' END)::"AppointmentKind"
 WHERE "kind" IS NULL;

-- One project per appointment that has none, then point the appointment at it.
CREATE TEMPORARY TABLE "orphan_projects" ON COMMIT DROP AS
  SELECT "id" AS "appointmentId", gen_random_uuid()::text AS "projectId"
    FROM "appointments" WHERE "projectId" IS NULL;

INSERT INTO "projects" ("id", "customerId", "title", "primaryStaffId", "updatedAt")
SELECT o."projectId", a."customerId",
       left(coalesce(nullif(a."tattooDescription", ''), 'פרויקט חדש'), 200),
       a."staffId", now()
  FROM "orphan_projects" o JOIN "appointments" a ON a."id" = o."appointmentId";

UPDATE "appointments" a SET "projectId" = o."projectId"
  FROM "orphan_projects" o WHERE a."id" = o."appointmentId";

ALTER TABLE "appointments" ALTER COLUMN "kind" SET NOT NULL;
ALTER TABLE "appointments" ALTER COLUMN "projectId" SET NOT NULL;
ALTER TABLE "appointments" DROP COLUMN "type";
DROP TYPE "AppointmentType";

ALTER TABLE "appointments" ADD CONSTRAINT "appointments_completed_has_price" CHECK (
  "status" <> 'completed'
  OR COALESCE("kind"::text, '') <> ALL (ARRAY['session', 'touch_up'])
  OR "finalPrice" IS NOT NULL
  OR "chargeWaived"
) NOT VALID;
