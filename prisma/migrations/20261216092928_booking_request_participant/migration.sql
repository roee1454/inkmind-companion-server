-- B-28 (BC-060): a request can be for another person the customer books for. One open request per customer
-- and participant: the customer's own (participant NULL) and one for each person they book for.
ALTER TABLE "booking_requests" ADD COLUMN "participant" TEXT;
ALTER TABLE "appointments" ADD COLUMN "participant" TEXT;

DROP INDEX "booking_requests_one_open_per_customer";
CREATE UNIQUE INDEX "booking_requests_one_open_per_participant" ON "booking_requests"("customerId", COALESCE("participant", ''))
  WHERE "state" NOT IN ('approved', 'cancelled', 'abandoned');
