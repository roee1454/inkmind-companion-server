-- AlterTable
ALTER TABLE "booking_requests" ADD COLUMN     "replacesAppointmentId" TEXT;

-- AddForeignKey
ALTER TABLE "booking_requests" ADD CONSTRAINT "booking_requests_replacesAppointmentId_fkey" FOREIGN KEY ("replacesAppointmentId") REFERENCES "appointments"("id") ON DELETE SET NULL ON UPDATE CASCADE;
