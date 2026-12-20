-- BC-085: a free time the bot answered before the slot stage is kept quietly for the customer.
ALTER TABLE "booking_requests" ADD COLUMN "quietHoldStart" TIMESTAMPTZ,
ADD COLUMN "quietHoldStaffId" TEXT,
ADD COLUMN "quietHoldUntil" TIMESTAMPTZ;

CREATE INDEX "booking_requests_quietHoldStaffId_quietHoldStart_idx" ON "booking_requests"("quietHoldStaffId", "quietHoldStart");

-- A quiet hold is a start, an artist and an end, or nothing.
ALTER TABLE "booking_requests" ADD CONSTRAINT "booking_requests_quiet_hold_whole" CHECK (
  ("quietHoldStart" IS NULL AND "quietHoldStaffId" IS NULL AND "quietHoldUntil" IS NULL)
  OR ("quietHoldStart" IS NOT NULL AND "quietHoldStaffId" IS NOT NULL AND "quietHoldUntil" IS NOT NULL)
);
