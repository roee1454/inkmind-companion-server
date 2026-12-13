-- AlterTable
ALTER TABLE "appointments" ADD COLUMN     "quotedAt" TIMESTAMPTZ;

-- Holds already priced: the quote is the last write we know of, so the clock starts no earlier than it did.
UPDATE "appointments" SET "quotedAt" = "updatedAt" WHERE "status" = 'pending' AND "depositAmount" IS NOT NULL;
