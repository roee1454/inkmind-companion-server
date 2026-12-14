-- AlterTable
ALTER TABLE "waitlist_entries" ADD COLUMN     "wantedStart" TIMESTAMPTZ,
ADD COLUMN     "window" JSONB;
