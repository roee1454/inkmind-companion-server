/*
  Warnings:

  - Made the column `durationMinutes` on table `appointments` required. This step will fail if there are existing NULL values in that column.

*/
UPDATE "appointments" SET "durationMinutes" = 120 WHERE "durationMinutes" IS NULL;

-- AlterTable
ALTER TABLE "appointments" ALTER COLUMN "durationMinutes" SET NOT NULL,
ALTER COLUMN "durationMinutes" SET DEFAULT 120;
