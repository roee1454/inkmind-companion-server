-- CreateEnum
CREATE TYPE "BlacklistReason" AS ENUM ('no_show', 'abusive', 'unpleasant', 'other');

-- CreateEnum
CREATE TYPE "BlacklistSource" AS ENUM ('staff', 'bot');

-- AlterEnum
ALTER TYPE "StateEntity" ADD VALUE 'customers';

-- AlterTable
ALTER TABLE "customers" ADD COLUMN     "blacklistNote" TEXT,
ADD COLUMN     "blacklistReason" "BlacklistReason",
ADD COLUMN     "blacklistSource" "BlacklistSource",
ADD COLUMN     "blacklistedAt" TIMESTAMPTZ,
ADD COLUMN     "blacklistedByStaffId" TEXT;

-- CreateIndex
CREATE INDEX "customers_blacklistedAt_idx" ON "customers"("blacklistedAt");

-- AddForeignKey
ALTER TABLE "customers" ADD CONSTRAINT "customers_blacklistedByStaffId_fkey" FOREIGN KEY ("blacklistedByStaffId") REFERENCES "staff"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- BC-102: the blacklist fields are set together and cleared together. Each test is on IS NULL, so a NULL skips none.
ALTER TABLE "customers" ADD CONSTRAINT "customers_blacklist_whole" CHECK (
  ("blacklistedAt" IS NULL) = ("blacklistReason" IS NULL)
  AND ("blacklistedAt" IS NULL) = ("blacklistSource" IS NULL)
  AND ("blacklistedAt" IS NOT NULL OR ("blacklistNote" IS NULL AND "blacklistedByStaffId" IS NULL))
);

-- The bot's mark names no staff member.
ALTER TABLE "customers" ADD CONSTRAINT "customers_blacklist_bot_names_no_staff" CHECK (
  COALESCE("blacklistSource"::text, '') <> 'bot' OR "blacklistedByStaffId" IS NULL
);

-- "Another reason" says what the reason is.
ALTER TABLE "customers" ADD CONSTRAINT "customers_blacklist_other_has_note" CHECK (
  COALESCE("blacklistReason"::text, '') <> 'other' OR COALESCE(btrim("blacklistNote"), '') <> ''
);
