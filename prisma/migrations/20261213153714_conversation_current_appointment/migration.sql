-- AlterTable
ALTER TABLE "conversations" ADD COLUMN     "currentAppointmentId" TEXT;

-- AddForeignKey
ALTER TABLE "conversations" ADD CONSTRAINT "conversations_currentAppointmentId_fkey" FOREIGN KEY ("currentAppointmentId") REFERENCES "appointments"("id") ON DELETE SET NULL ON UPDATE CASCADE;
