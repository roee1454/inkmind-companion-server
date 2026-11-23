/*
  Warnings:

  - You are about to drop the column `type` on the `appointments` table. All the data in the column will be lost.
  - Made the column `kind` on table `appointments` required. This step will fail if there are existing NULL values in that column.

*/
-- A row without a kind takes it from the legacy type (sketch was a consultation).
UPDATE "appointments"
SET "kind" = CASE WHEN "type" = 'sketch' THEN 'consultation'::"AppointmentKind" ELSE 'session'::"AppointmentKind" END
WHERE "kind" IS NULL;

-- AlterTable
ALTER TABLE "appointments" DROP COLUMN "type",
ALTER COLUMN "kind" SET NOT NULL,
ALTER COLUMN "kind" SET DEFAULT 'session';

-- DropEnum
DROP TYPE "AppointmentType";
