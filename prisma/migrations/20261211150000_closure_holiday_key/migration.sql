-- AlterTable
ALTER TABLE "studio_closures" ADD COLUMN "holidayKey" TEXT;

-- CreateIndex
CREATE UNIQUE INDEX "studio_closures_holidayKey_date_key" ON "studio_closures"("holidayKey", "date");
