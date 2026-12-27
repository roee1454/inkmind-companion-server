-- BC-187, BC-188: what the customer said about being late, and the question to staff whether they arrived.
ALTER TABLE "appointments" ADD COLUMN "lateReadAt" TIMESTAMPTZ;
ALTER TABLE "appointments" ADD COLUMN "lateNoticeAt" TIMESTAMPTZ;
ALTER TABLE "appointments" ADD COLUMN "arrivalAskedAt" TIMESTAMPTZ;
