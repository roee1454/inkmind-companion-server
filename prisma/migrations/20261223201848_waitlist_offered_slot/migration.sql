-- BC-160: an entry keeps the freed slot it is offered (artist, length), since staff may move the appointment that freed it.
-- AlterTable
ALTER TABLE "waitlist_entries" ADD COLUMN     "offeredMinutes" INTEGER,
ADD COLUMN     "offeredStaffId" TEXT;

-- AddForeignKey
ALTER TABLE "waitlist_entries" ADD CONSTRAINT "waitlist_entries_offeredStaffId_fkey" FOREIGN KEY ("offeredStaffId") REFERENCES "staff"("id") ON DELETE SET NULL ON UPDATE CASCADE;
