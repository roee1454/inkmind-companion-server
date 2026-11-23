/*
  Warnings:

  - Made the column `aiTemperature` on table `settings` required. This step will fail if there are existing NULL values in that column.
  - Made the column `cancellationCutoffHours` on table `settings` required. This step will fail if there are existing NULL values in that column.
  - Made the column `healthDeclarationValidityMonths` on table `settings` required. This step will fail if there are existing NULL values in that column.

*/
-- AlterTable
ALTER TABLE "settings" ALTER COLUMN "aiEnabled" SET DEFAULT false,
ALTER COLUMN "aiTemperature" SET NOT NULL,
ALTER COLUMN "aiTemperature" SET DEFAULT 0.4,
ALTER COLUMN "cancellationCutoffHours" SET NOT NULL,
ALTER COLUMN "cancellationCutoffHours" SET DEFAULT 48,
ALTER COLUMN "healthDeclarationValidityMonths" SET NOT NULL,
ALTER COLUMN "healthDeclarationValidityMonths" SET DEFAULT 6;

-- A required deposit has an amount (was a check in onboarding only). NOT VALID: new writes only,
-- historical rows are reported by the data migration first.
ALTER TABLE "settings"
  ADD CONSTRAINT "settings_deposit_has_amount"
  CHECK (NOT "depositRequired" OR "depositAmount" > 0)
  NOT VALID;
